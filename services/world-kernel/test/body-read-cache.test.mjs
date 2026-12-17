import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { cachedExperienceStore, createBodyReadCache } from "../src/body-read-cache.mjs";
import {
  bodyTowardPeople,
  livedRegulationForLivedHistory,
  socialBodyBeforeTalk,
} from "../src/lived-now-regulation.mjs";
import { installWorldSchemas } from "../src/world-schema-installation.mjs";
import { openWorldStore } from "../src/persistence.mjs";
import { openLivedNowStore } from "../src/lived-now-store.mjs";
import { openLivedExperienceStore } from "../src/lived-experience-store.mjs";
import { createEncounterVisualization } from "../src/lived-encounter-visualization.mjs";
import { livedPlanId, livedSituationId } from "../src/lived-now.mjs";
import { localWorldStateStorage } from "./support/world-state-storage-fixture.mjs";

const baseSeed = JSON.parse(readFileSync(
  new URL("../../../fixtures/threads/mina.thread.json", import.meta.url),
  "utf8",
));

function countedStore(store) {
  const counts = new Map();
  const proxy = new Proxy(store, {
    get(target, prop) {
      const value = Reflect.get(target, prop, target);
      if (typeof value !== "function") return value;
      return (...args) => {
        counts.set(prop, (counts.get(prop) ?? 0) + 1);
        return value.apply(target, args);
      };
    },
  });
  return { proxy, counts };
}

test("cachedExperienceStore reuses wider engagement-reading ranges safely and falls through on boundary ties", () => {
  let calls = 0;
  const allRows = Object.freeze([
    Object.freeze({ reading: "new", sourceKind: "turn", sourceRef: "enc_3", at: "2026-12-10T12:00:00.000Z", note: null }),
    Object.freeze({ reading: "some_new", sourceKind: "turn", sourceRef: "enc_2", at: "2026-12-08T12:00:00.000Z", note: null }),
    Object.freeze({ reading: "nothing_new", sourceKind: "turn", sourceRef: "enc_1", at: "2026-12-05T12:00:00.000Z", note: null }),
  ]);
  const backing = {
    listEngagementReadings(_threadId, { since, until, limit = 48 }) {
      calls += 1;
      return Object.freeze(allRows.filter((row) => row.at >= since && row.at < until).slice(0, limit));
    },
  };
  const store = cachedExperienceStore(backing, createBodyReadCache());

  // Wide range hits backing once
  const wide = store.listEngagementReadings("thr_a", {
    since: "2026-12-01T00:00:00.000Z",
    until: "2026-12-11T00:00:00.000Z",
    limit: 96,
  });
  assert.equal(calls, 1);
  assert.equal(wide.length, 3);

  // Narrower range inside the cached window reuses cached rows with zero extra calls
  const narrow = store.listEngagementReadings("thr_a", {
    since: "2026-12-07T00:00:00.000Z",
    until: "2026-12-11T00:00:00.000Z",
    limit: 96,
  });
  assert.equal(calls, 1);
  assert.deepEqual(narrow.map((row) => row.sourceRef), ["enc_3", "enc_2"]);

  // Earlier since falls through cleanly
  const earlier = store.listEngagementReadings("thr_a", {
    since: "2026-11-25T00:00:00.000Z",
    until: "2026-12-11T00:00:00.000Z",
    limit: 96,
  });
  assert.equal(calls, 2);
  assert.equal(earlier.length, 3);

  // Full-limit page ending on an exact timestamp tie falls through conservatively
  const tieStore = cachedExperienceStore(backing, createBodyReadCache());
  tieStore.listEngagementReadings("thr_a", {
    since: "2026-12-01T00:00:00.000Z",
    until: "2026-12-11T00:00:00.000Z",
    limit: 2,
  });
  assert.equal(calls, 3);
  tieStore.listEngagementReadings("thr_a", {
    since: "2026-12-08T12:00:00.000Z",
    until: "2026-12-11T00:00:00.000Z",
    limit: 2,
  });
  assert.equal(calls, 4);
});

test("pass-scoped Body read cache produces bit-for-bit identical regulation frames while halving duplicate pair reads", () => {
  const dir = mkdtempSync(join(tmpdir(), "fibre-body-cache-"));
  let world = null;
  let livedNow = null;
  let experience = null;
  try {
    const dbPath = join(dir, "world.sqlite");
    const storage = localWorldStateStorage(dbPath);
    installWorldSchemas(storage);
    world = openWorldStore(storage);
    livedNow = openLivedNowStore(storage);
    experience = openLivedExperienceStore(storage);

    const makeThread = (threadId, name) => {
      const seed = structuredClone(baseSeed);
      seed.threadId = threadId;
      seed.identity.name = name;
      return seed;
    };
    const threadA = makeThread("thr_cache_a", "Abebe");
    const threadB = makeThread("thr_cache_b", "Selamawit");
    world.seedThread(threadA, { commandId: "cmd_seed_a", occurredAt: "2026-12-01T08:00:00.000Z" });
    world.seedThread(threadB, { commandId: "cmd_seed_b", occurredAt: "2026-12-01T08:00:00.000Z" });
    const seededA = world.getThread(threadA.threadId);
    const seededB = world.getThread(threadB.threadId);

    const venue = livedNow.admitPublicPlace({
      venueIdentity: "fixture:body-cache-cafe",
      displayName: "Addis Cafe",
      streetAddress: "12 Churchill Ave",
      locality: "Addis Ababa",
      country: "Ethiopia",
      countryCode: "ET",
      lat: 9.03,
      long: 38.75,
      timeZone: "Africa/Addis_Ababa",
      evidenceRef: "https://example.org/body-cache-cafe",
      affordances: ["Reading", "Conversation"],
    });

    for (const seeded of [seededA, seededB]) {
      livedNow.recordPlan({
        planId: livedPlanId({ threadId: seeded.threadId, kind: "personal", authoredAt: "2026-12-10T08:00:00.000Z" }),
        kind: "personal",
        subjectThreadId: seeded.threadId,
        owner: { partyId: seeded.threadId, kind: "thread" },
        authoredAt: "2026-12-10T08:00:00.000Z",
        horizonStart: "2026-12-10T08:00:00.000Z",
        horizonEnd: "2026-12-10T20:00:00.000Z",
        stops: [{
          startAt: "2026-12-10T08:00:00.000Z",
          endAt: "2026-12-10T20:00:00.000Z",
          physicalPlaceRef: venue.ref,
          mediatedContext: null,
          activity: "Morning break at Addis Cafe.",
          outwardActivity: "having coffee",
          wakefulness: "awake",
          purpose: "Morning break.",
          companionRefs: [],
          travelFromPrevious: null,
        }],
        sourceReferences: [seeded.provenance.lastEventId, venue.ref],
        cognition: { provider: "fixture", modelId: "body-cache-test", providerRequestId: null },
      });
    }

    const sitA = livedNow.enactCurrentSituation({
      threadId: threadA.threadId,
      situationId: livedSituationId({ threadId: threadA.threadId, at: "2026-12-10T09:00:00.000Z" }),
      establishedAt: "2026-12-10T09:00:00.000Z",
      observation: {
        phase: "at_place",
        location: { kind: "place", placeRef: venue.ref },
        mediatedContext: null,
        activity: "Having coffee.",
        outwardActivity: "having coffee",
        wakefulness: "awake",
        reason: "Morning break.",
        participantRefs: [],
        evidenceRefs: [seededA.provenance.lastEventId, venue.ref],
      },
    });
    const sitB = livedNow.enactCurrentSituation({
      threadId: threadB.threadId,
      situationId: livedSituationId({ threadId: threadB.threadId, at: "2026-12-10T09:00:00.000Z" }),
      establishedAt: "2026-12-10T09:00:00.000Z",
      observation: {
        phase: "at_place",
        location: { kind: "place", placeRef: venue.ref },
        mediatedContext: null,
        activity: "Reading by the window.",
        outwardActivity: "reading",
        wakefulness: "awake",
        reason: "Quiet reading.",
        participantRefs: [],
        evidenceRefs: [seededB.provenance.lastEventId, venue.ref],
      },
    });

    const story = {
      storyVersion: "encounter-story-v0.1",
      beats: [
        { actorThreadId: threadA.threadId, kind: "utterance", text: "Good morning Selamawit." },
        { actorThreadId: threadB.threadId, kind: "utterance", text: "Good morning Abebe." },
      ],
    };
    const enc = experience.recordEncounterStory({
      occurredAt: "2026-12-10T10:00:00.000Z",
      threadPresence: [
        { threadId: threadA.threadId, situationId: sitA.situationId },
        { threadId: threadB.threadId, situationId: sitB.situationId },
      ],
      story,
      visualization: createEncounterVisualization({
        occurredAt: "2026-12-10T10:00:00.000Z",
        story,
        scene: "At Cache Cafe.",
        sourceReferences: [venue.ref],
        depictedThreadRefs: [],
      }),
    });
    experience.recordEngagementReading({
      threadId: threadA.threadId,
      reading: "new",
      sourceKind: "turn",
      sourceRef: enc.encounterId,
      at: "2026-12-10T10:00:00.000Z",
    });
    experience.recordPerceivedRegard({
      regardId: "reg_cache_1",
      threadId: threadA.threadId,
      personThreadId: threadB.threadId,
      act: "credited",
      actorThreadId: threadB.threadId,
      account: "Selamawit credited my note.",
      evidenceRefs: [enc.encounterId],
      sourceRef: enc.encounterId,
      asOf: "2026-12-10T10:05:00.000Z",
    });

    const asOf = "2026-12-10T11:00:00.000Z";
    const people = [{ threadId: threadB.threadId, evidenceRef: sitB.situationId }];

    // Baseline: separate calls without sharing a pass cache
    const uncached = countedStore(experience);
    const frameUncached = livedRegulationForLivedHistory({
      thread: threadA,
      livedNowStore: livedNow,
      currentSituation: sitA,
      experienceStore: uncached.proxy,
      asOf,
      perceivedPeople: people,
    });
    const towardUncached = bodyTowardPeople({
      thread: threadA,
      people,
      experienceStore: uncached.proxy,
      asOf,
    });
    const talkUncached = socialBodyBeforeTalk({
      thread: threadA,
      otherThreadId: threadB.threadId,
      experienceStore: uncached.proxy,
      asOf,
    });

    // Shared pass-scoped cache across the same synchronous evaluation
    const cached = countedStore(experience);
    const readCache = createBodyReadCache();
    const frameCached = livedRegulationForLivedHistory({
      thread: threadA,
      livedNowStore: livedNow,
      currentSituation: sitA,
      experienceStore: cached.proxy,
      asOf,
      perceivedPeople: people,
      readCache,
    });
    const towardCached = bodyTowardPeople({
      thread: threadA,
      people,
      experienceStore: cached.proxy,
      asOf,
      readCache,
    });
    const talkCached = socialBodyBeforeTalk({
      thread: threadA,
      otherThreadId: threadB.threadId,
      experienceStore: cached.proxy,
      asOf,
      readCache,
    });

    // Bit-for-bit identical Body outputs
    assert.deepEqual(frameCached, frameUncached);
    assert.deepEqual(towardCached, towardUncached);
    assert.deepEqual(talkCached, talkUncached);

    // Zero duplicate reads for the same pair or self-standing within the pass
    assert.equal(cached.counts.get("listSharedContact"), 1);
    assert.equal(cached.counts.get("listPerceivedRegard"), 1);
    assert.equal(cached.counts.get("listPairActs"), 1);
    assert.equal(cached.counts.get("listRecentPerceivedRegard"), 1);
    assert.ok(
      (uncached.counts.get("listSharedContact") ?? 0) >= 3,
      "separate uncached calls should have queried shared contact multiple times",
    );
    assert.ok(
      (cached.counts.get("listEngagementReadings") ?? 0) < (uncached.counts.get("listEngagementReadings") ?? 0),
      "cached pass should issue strictly fewer engagement reading queries",
    );
  } finally {
    experience?.close();
    livedNow?.close();
    world?.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
