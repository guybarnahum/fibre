import assert from "node:assert/strict";
import test from "node:test";

import {
  buildFibreCivilRegistration,
  fibreIdentityNumberFromPayload,
} from "#core/src/fibre-civil-identity.mjs";
import { createMemoryInfraDriver } from "#infra/providers/local";
import { createThreadPresentationServer } from "#services/world-kernel/src/thread-presentation-server.mjs";
import { projectNewbornThreadPresentation } from "#services/thread-presentation/src/newborn-presentation-projector.mjs";
import { createGenesisPresentationWriteApi } from "#services/thread-presentation/src/http/genesis-write-api.mjs";

const TOKEN = "private-test-token";

function birth() {
  const threadId = "thr_genesis_write_001";
  const genesisId = "gen_genesis_write_001";
  const worldRef = "world_genesis_write_001";
  const publishedAt = "2026-08-30T04:00:00Z";
  const civilRegistration = buildFibreCivilRegistration({
    threadId,
    fibreIdentityNumber: fibreIdentityNumberFromPayload("7K3M2Q8W5"),
    registeredAt: publishedAt,
    birthEventRef: "evt_seed_genesis_write_001",
    worldRef,
  });
  const thread = {
    threadId,
    status: "frozen",
    identity: {
      name: "Ari Vale",
      selfDescription: "I notice concrete details, keep commitments, and revise my view when evidence changes.",
    },
  };
  const manifest = {
    genesisId,
    threadId,
    worldSpecRef: worldRef,
    publication: { status: "published", publishedAt, civilRegistration },
  };
  return {
    genesisId,
    publicationDigest: `sha256:${"a".repeat(64)}`,
    bundle: projectNewbornThreadPresentation({ thread, manifest, civilRegistration }),
  };
}

function request(body) {
  return new Request("https://presentation.local/internal/genesis/presentations", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-fibre-private-token": TOKEN,
    },
    body: JSON.stringify(body),
  });
}

test("private Genesis write API persists a real newborn presentation and reuses an identical retry", async () => {
  const infra = createMemoryInfraDriver();
  const presentationServer = createThreadPresentationServer({ infra });
  const api = createGenesisPresentationWriteApi({ presentationServer, privateToken: TOKEN });
  const input = birth();

  const created = await api.fetch(request(input));
  assert.equal(created.status, 201);
  const first = await created.json();
  assert.equal(first.ok, true);
  assert.equal(first.reused, false);
  assert.equal(first.threadId, input.bundle.presentation.manifest.threadId);

  const retried = await api.fetch(request(input));
  assert.equal(retried.status, 200);
  const second = await retried.json();
  assert.equal(second.reused, true);
  assert.equal(second.snapshotDigest, first.snapshotDigest);

  const catalog = await infra.catalog.get(first.channelId);
  assert.equal(catalog.publiclyVisible, true);
  assert.equal(catalog.genesisId, input.genesisId);
  assert.equal(catalog.publicationDigest, input.publicationDigest);
  assert.equal(catalog.projectionKind, "genesis_birth");
});

test("private Genesis retry accepts a later Presentation snapshot from the same Genesis lineage", async () => {
  const infra = createMemoryInfraDriver();
  const presentationServer = createThreadPresentationServer({ infra });
  const api = createGenesisPresentationWriteApi({ presentationServer, privateToken: TOKEN });
  const input = birth();

  const created = await api.fetch(request(input));
  assert.equal(created.status, 201);
  const first = await created.json();
  const current = await presentationServer.getSnapshot(first.channelId);

  const evolved = structuredClone(current.snapshot);
  evolved.presentation.subject.displayName = "Ari Vale Current";
  evolved.presentation.manifest.generatedAt = "2026-08-30T04:05:00.000Z";
  const published = await presentationServer.publishSnapshot({
    channelId:first.channelId,
    objectRef:"snapshot_world_identity_test",
    snapshotVersion:"world-identity-test",
    bundle:{
      presentation:evolved.presentation,
      media:evolved.media,
      provenance:evolved.provenance,
    },
    expectedSequence:current.pointer.sequence,
    catalog:{ projectionKind:"world_identity_reconciliation" },
  });

  const retried = await api.fetch(request(input));
  assert.equal(retried.status, 200);
  const retry = await retried.json();
  assert.equal(retry.reused, true);
  assert.equal(retry.superseded, true);
  assert.equal(retry.snapshotDigest, published.pointer.snapshotDigest);

  const stillCurrent = await presentationServer.getSnapshot(first.channelId);
  assert.equal(stillCurrent.snapshot.presentation.subject.displayName, "Ari Vale Current");
  assert.equal(stillCurrent.pointer.snapshotDigest, published.pointer.snapshotDigest);
});

test("a different Genesis lineage cannot replace an existing Thread Presentation", async () => {
  const infra = createMemoryInfraDriver();
  const presentationServer = createThreadPresentationServer({ infra });
  const api = createGenesisPresentationWriteApi({ presentationServer, privateToken: TOKEN });
  const input = birth();

  const created = await api.fetch(request(input));
  const first = await created.json();
  const original = await presentationServer.getSnapshot(first.channelId);

  const conflicting = structuredClone(input);
  conflicting.publicationDigest = `sha256:${"b".repeat(64)}`;
  conflicting.bundle.presentation.introduction.summary = "Different birth projection.";
  const response = await api.fetch(request(conflicting));
  const conflict = await response.json();

  assert.equal(response.status, 409);
  assert.equal(conflict.code, "GENESIS_PRESENTATION_LINEAGE_CONFLICT");
  assert.equal(conflict.retryable, false);
  assert.match(conflict.detail, /different Genesis publication lineage/);

  const stillCurrent = await presentationServer.getSnapshot(first.channelId);
  assert.equal(stillCurrent.pointer.snapshotDigest, original.pointer.snapshotDigest);
});
