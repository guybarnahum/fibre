import test from "node:test";
import assert from "node:assert/strict";

import {
  InfraIdempotencyConflictError,
  InfraSequenceConflictError,
  InfraSnapshotConflictError,
} from "../infra-driver.mjs";
import {
  createCloudflareCatalogPort,
  createCloudflareInfraDriver,
  createCloudflareRealtimePort,
  createCloudflareStreamPort,
} from "../providers/cloudflare/driver.mjs";

function fakePresentationNamespace() {
  const channels = new Map();
  function state(name) {
    if (!channels.has(name)) {
      channels.set(name, { sequence: 0, entries: [], idempotency: new Map(), snapshot: null, published: [] });
    }
    return channels.get(name);
  }
  function stub(name) {
    const current = state(name);
    return {
      async getHead() {
        return { sequence: current.sequence, snapshotPointer: current.snapshot?.pointer ?? null };
      },
      async append({ valueJson, idempotencyKey, expectedSequence }) {
        const prior = current.idempotency.get(idempotencyKey);
        if (prior) {
          if (prior.valueJson !== valueJson) return { ok: false, error: "idempotency_conflict" };
          return { ok: true, sequence: prior.sequence, valueJson: prior.valueJson, duplicate: true };
        }
        if (expectedSequence !== null && expectedSequence !== current.sequence) {
          return {
            ok: false,
            error: "sequence_conflict",
            expectedSequence,
            currentSequence: current.sequence,
          };
        }
        const sequence = current.sequence + 1;
        current.sequence = sequence;
        current.entries.push({ sequence, valueJson });
        current.idempotency.set(idempotencyKey, { sequence, valueJson });
        return { ok: true, sequence, valueJson, duplicate: false };
      },
      async readAfter({ sequence, limit }) {
        return current.entries
          .filter((entry) => entry.sequence > sequence)
          .slice(0, limit)
          .map((entry) => ({ sequence: entry.sequence, value_json: entry.valueJson }));
      },
      async publishSnapshot({ snapshotPointerJson, expectedSequence, expectedSnapshotDigest }) {
        if (expectedSequence !== null && expectedSequence !== current.sequence) {
          return {
            ok: false,
            error: "sequence_conflict",
            expectedSequence,
            currentSequence: current.sequence,
          };
        }
        const pointer = JSON.parse(snapshotPointerJson);
        const currentSnapshotDigest = current.snapshot?.pointer?.snapshotDigest ?? null;
        if (expectedSnapshotDigest !== null && expectedSnapshotDigest !== currentSnapshotDigest) {
          return {
            ok: false,
            error: "snapshot_conflict",
            expectedSnapshotDigest,
            currentSnapshotDigest,
          };
        }
        const sequence = pointer.sequence ?? current.sequence;
        current.snapshot = { pointer: { ...pointer, sequence }, sequence };
        return {
          ok: true,
          snapshotPointerJson: JSON.stringify(current.snapshot.pointer),
          sequence,
        };
      },
      async getSnapshotPointer() {
        if (current.snapshot === null) return null;
        return {
          snapshotPointerJson: JSON.stringify(current.snapshot.pointer),
          sequence: current.snapshot.sequence,
        };
      },
      async publish({ valueJson }) {
        current.published.push(JSON.parse(valueJson));
        return { delivered: 2 };
      },
    };
  }
  return {
    channels,
    getByName(name) { return stub(name); },
  };
}

function fakeD1() {
  const values = new Map();
  return {
    values,
    prepare(sql) {
      const normalized = sql.replace(/\s+/g, " ").trim().toUpperCase();
      return {
        bind(...args) {
          return {
            async run() {
              if (normalized.startsWith("INSERT INTO FIBRE_CATALOG")) {
                values.set(args[0], args[1]);
                return { success: true, meta: { changes: 1 } };
              }
              if (normalized.startsWith("DELETE FROM FIBRE_CATALOG")) {
                const existed = values.delete(args[0]);
                return { success: true, meta: { changes: existed ? 1 : 0 } };
              }
              throw new Error(`unsupported fake D1 run: ${normalized}`);
            },
            async first() {
              if (!normalized.startsWith("SELECT VALUE_JSON FROM FIBRE_CATALOG")) {
                throw new Error(`unsupported fake D1 first: ${normalized}`);
              }
              return values.has(args[0]) ? { value_json: values.get(args[0]) } : null;
            },
          };
        },
      };
    },
  };
}

test("Cloudflare stream port preserves ordering replay idempotency and expected-sequence conflicts", async () => {
  const namespace = fakePresentationNamespace();
  const streams = createCloudflareStreamPort(namespace);
  const first = await streams.append("channel_1", { eventId: "event_1", value: "a" }, {
    idempotencyKey: "event_1",
    expectedSequence: 0,
  });
  assert.equal(first.sequence, 1);
  assert.equal(first.duplicate, false);

  const duplicate = await streams.append("channel_1", { value: "a", eventId: "event_1" }, {
    idempotencyKey: "event_1",
    expectedSequence: 999,
  });
  assert.equal(duplicate.sequence, 1);
  assert.equal(duplicate.duplicate, true, "idempotent retry wins before stale expected-sequence check");

  await assert.rejects(
    () => streams.append("channel_1", { eventId: "event_1", value: "different" }, { idempotencyKey: "event_1" }),
    InfraIdempotencyConflictError,
  );
  await assert.rejects(
    () => streams.append("channel_1", { eventId: "event_2" }, { idempotencyKey: "event_2", expectedSequence: 0 }),
    InfraSequenceConflictError,
  );

  const replay = await streams.readAfter("channel_1", 0, 10);
  assert.deepEqual(replay, [{ sequence: 1, value: { eventId: "event_1", value: "a" } }]);
  assert.deepEqual(await streams.getHead("channel_1"), { sequence: 1, snapshotPointer: null });
});

test("Cloudflare snapshots replace by snapshot identity without consuming unrelated stream advancement", async () => {
  const namespace = fakePresentationNamespace();
  const streams = createCloudflareStreamPort(namespace);
  const realtime = createCloudflareRealtimePort(namespace);
  const firstDigest = "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
  const secondDigest = "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";

  await streams.append("channel_2", { eventId: "event_1" }, { idempotencyKey: "event_1", expectedSequence: 0 });
  const first = await streams.publishSnapshot("channel_2", {
    objectRef: "snapshot_object_1",
    snapshotVersion: "v1",
    snapshotDigest: firstDigest,
  }, { expectedSequence: 1 });
  assert.equal(first.sequence, 1);

  await streams.append("channel_2", { eventId: "event_2" }, { idempotencyKey: "event_2", expectedSequence: 1 });
  const replacement = await streams.publishSnapshot("channel_2", {
    objectRef: "snapshot_object_2",
    snapshotVersion: "v2",
    snapshotDigest: secondDigest,
    sequence: 1,
  }, { expectedSnapshotDigest: firstDigest });

  assert.equal(replacement.sequence, 1, "snapshot must preserve the stream position it actually materializes");
  assert.equal((await streams.getHead("channel_2")).sequence, 2, "unrelated stream advancement must remain replayable");
  assert.equal((await streams.getSnapshotPointer("channel_2")).objectRef, "snapshot_object_2");
  await assert.rejects(
    () => streams.publishSnapshot("channel_2", {
      objectRef: "snapshot_object_stale",
      snapshotVersion: "stale",
      snapshotDigest: firstDigest,
      sequence: 1,
    }, { expectedSnapshotDigest: firstDigest }),
    InfraSnapshotConflictError,
  );

  const published = await realtime.publish("channel_2", { sequence: 2, kind: "media.ready" });
  assert.equal(published.delivered, 2);
  assert.equal(namespace.channels.get("channel_2").sequence, 2, "fanout must not allocate stream sequence");
  assert.deepEqual(namespace.channels.get("channel_2").published, [{ kind: "media.ready", sequence: 2 }]);
});

test("Cloudflare D1 catalog port is a replaceable JSON mirror", async () => {
  const database = fakeD1();
  const catalog = createCloudflareCatalogPort(database);
  const value = { threadId: "thr_1", latestSnapshotVersion: "v1", fixture: true };
  assert.deepEqual(await catalog.upsert("channel_1", value), value);
  assert.deepEqual(await catalog.get("channel_1"), value);
  assert.equal(await catalog.remove("channel_1"), true);
  assert.equal(await catalog.get("channel_1"), null);
  assert.equal(await catalog.remove("channel_1"), false);
});

test("Cloudflare driver composes presentation ports without changing driver identity", () => {
  const namespace = fakePresentationNamespace();
  const database = fakeD1();
  const driver = createCloudflareInfraDriver({ presentationChannels: namespace, catalogDatabase: database });
  assert.equal(driver.driverId, "cloudflare-v1");
  assert.deepEqual(new Set(driver.capabilities), new Set(["streams", "realtime", "catalog"]));
  assert.equal(typeof driver.streams.append, "function");
  assert.equal(typeof driver.realtime.publish, "function");
  assert.equal(typeof driver.catalog.upsert, "function");
});


test("Cloudflare driver can bind realtime independently from stream storage", async () => {
  const presentation = fakePresentationNamespace();
  const live = fakePresentationNamespace();
  const driver = createCloudflareInfraDriver({
    presentationChannels:presentation,
    realtimeChannels:live,
  });

  await driver.streams.append("channel_stream", { kind:"present.updated" }, {
    idempotencyKey:"evt_stream",
    expectedSequence:0,
  });
  await driver.realtime.publish("admin", { entity:"thread", id:"thr_1", aspect:"presentation" });

  assert.equal(presentation.channels.has("admin"), false, "Admin realtime leaked into Presentation channels");
  assert.deepEqual(
    live.channels.get("admin").published,
    [{ entity:"thread", id:"thr_1", aspect:"presentation" }],
    "Cloudflare realtime did not use its configured provider namespace",
  );
});
