import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { cachedExperienceStore, createBodyReadCache, invalidateBodyReadCache } from "../src/body-read-cache.mjs";
import { feltTowardPeople } from "../src/interoceptive-cognition.mjs";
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

    // Someone liked who is here is in the scene's Body as toward them (liking, D):
    // the same drives the Body toward people holds.
    const likedOf = (frame) => (frame?.drives ?? []).filter((item) => item.liked).map((item) => item.targetRef);
    assert.ok(likedOf(frameUncached).length > 0, "the fixture likes no one, so the check proves nothing");
    assert.deepEqual(likedOf(frameUncached), likedOf(towardUncached));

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

test("storage-level read trims memoize threadLifeEpoch with write invalidation, cache #requireThread, and avoid SCAN threads in venue occupancy", () => {
  const dir = mkdtempSync(join(tmpdir(), "fibre-storage-read-trims-"));
  let world = null;
  let livedNow = null;
  let experience = null;
  try {
    const dbPath = join(dir, "world.sqlite");
    const baseStorage = localWorldStateStorage(dbPath);
    installWorldSchemas(baseStorage);

    let epochQueries = 0;
    let threadCheckQueries = 0;
    const basePort = baseStorage.infraDriver.state;
    const meteredStorage = {
      ...baseStorage,
      infraDriver: {
        ...baseStorage.infraDriver,
        state: {
          ...basePort,
          open(scopeId, opts) {
            const db = basePort.open(scopeId, opts);
            return {
              ...db,
              prepare(sql) {
                const st = db.prepare(sql);
                const norm = String(sql).replace(/\s+/gu, " ").trim();
                const isEpoch = norm.includes("FROM thread_life_epochs WHERE thread_id=?");
                const isThreadCheck = norm === "SELECT created_at FROM threads WHERE thread_id=?";
                return Object.freeze({
                  run(...params) { return st.run(...params); },
                  get(...params) {
                    if (isEpoch) epochQueries += 1;
                    if (isThreadCheck) threadCheckQueries += 1;
                    return st.get(...params);
                  },
                  all(...params) { return st.all(...params); },
                });
              },
            };
          },
        },
      },
    };

    world = openWorldStore(meteredStorage);
    livedNow = openLivedNowStore(meteredStorage);
    experience = openLivedExperienceStore(meteredStorage);

    const seed = structuredClone(baseSeed);
    seed.threadId = "thr_read_trim_a";
    seed.identity.name = "Abebe";
    world.seedThread(seed, { commandId: "cmd_trim_a", occurredAt: "2026-12-01T08:00:00.000Z" });

    // 1. threadLifeEpoch memoizes across repeated reads and invalidates when recordLifeEpoch writes.
    assert.equal(experience.latestLifeEpoch(seed.threadId), null);
    assert.equal(experience.latestLifeEpoch(seed.threadId), null);
    assert.equal(epochQueries, 1, "repeated life-epoch reads hit SQLite once per storage session");

    experience.recordLifeEpoch({
      threadId: seed.threadId,
      startedAt: "2026-12-22T00:00:00.000Z",
      reason: "pilot_re_genesis",
      recordedAt: "2026-12-22T00:00:00.000Z",
    });
    assert.equal(experience.latestLifeEpoch(seed.threadId), "2026-12-22T00:00:00.000Z");
    assert.equal(experience.latestLifeEpoch(seed.threadId), "2026-12-22T00:00:00.000Z");
    assert.equal(epochQueries, 2, "recordLifeEpoch invalidates the memoized epoch immediately");

    // 2. LivedNowStore.#requireThread memoizes verified threads across repeated lookups.
    threadCheckQueries = 0;
    livedNow.listKnownPlaces(seed.threadId);
    livedNow.listKnownPlaces(seed.threadId);
    livedNow.listHousehold(seed.threadId);
    assert.equal(threadCheckQueries, 1, "verified threadId is checked once per LivedNowStore instance");

    // 3. Venue occupancy query uses correlated EXISTS on threads primary key rather than SCAN threads.
    const rawDb = basePort.open(baseStorage.stateScopeId, { readOnly: true });
    try {
      const plan = rawDb.prepare(`EXPLAIN QUERY PLAN
        SELECT s.situation_id,s.thread_id,s.established_at,s.record_json,s.record_digest
        FROM live_physical_venue_bindings v
        JOIN current_situation_frontier f ON f.thread_id=v.thread_id
        JOIN current_situation_records s ON s.situation_id=(
          CASE WHEN f.established_at<=? THEN f.situation_id
          ELSE (SELECT latest.situation_id FROM current_situation_records latest
            WHERE latest.thread_id=v.thread_id AND latest.established_at<=?
            ORDER BY latest.established_at DESC,latest.situation_id DESC LIMIT 1)
          END
        )
        WHERE v.venue_ref=?
          AND (? IS NULL OR v.thread_id<>?)
          AND json_extract(s.record_json,'$.location.kind')='place'
          AND json_extract(s.record_json,'$.location.placeRef')=v.context_place_ref
          AND COALESCE(json_extract(s.record_json,'$.wakefulness'),'unknown')<>'asleep'
          AND EXISTS (SELECT 1 FROM threads t WHERE t.thread_id=s.thread_id AND t.status<>'retired')
          AND NOT EXISTS (SELECT 1 FROM thread_life_rest life_rest WHERE life_rest.thread_id=s.thread_id)
        ORDER BY v.thread_id LIMIT ?
      `).all().map((r) => r.detail).join(" | ");
      assert.doesNotMatch(plan, /\bSCAN threads\b/u, `venue occupancy must not scan threads: ${plan}`);
    } finally {
      rawDb.close();
    }
  } finally {
    experience?.close();
    livedNow?.close();
    world?.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("world_person regard reaches the Body via regardWithDoors, and invalidateBodyReadCache drops only mutated slices", () => {
  const dir = mkdtempSync(join(tmpdir(), "fibre-world-person-regard-"));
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

    const thread = structuredClone(baseSeed);
    thread.threadId = "thr_wp_regard_a";
    thread.identity.name = "Abebe";
    world.seedThread(thread, { commandId: "cmd_seed_wp_a", occurredAt: "2026-12-01T08:00:00.000Z" });
    const seeded = world.getThread(thread.threadId);

    const home = livedNow.admitPublicPlace({
      venueIdentity: "fixture:wp-regard-home",
      displayName: "Kirkos Courtyard",
      streetAddress: "14 Kirkos Lane",
      locality: "Addis Ababa",
      country: "Ethiopia",
      countryCode: "ET",
      lat: 9.015,
      long: 38.768,
      timeZone: "Africa/Addis_Ababa",
      evidenceRef: "https://example.org/wp-regard-home",
      affordances: ["Conversation"],
    });

    const mother = livedNow.admitWorldPerson({
      personId: "person_hh_mother_regard_test",
      scopeRef: `household:${seeded.threadId}`,
      visibility: "private",
      ownerThreadId: seeded.threadId,
      hereRef: home.ref,
      displayName: "Almaz",
      role: "mother",
      manner: "steady and watchful",
      occupation: "weaver",
      presenceWindows: [{ days: [0, 1, 2, 3, 4, 5, 6], from: "00:00", to: "23:59" }],
      sourceReferences: [seeded.provenance.lastEventId],
      recordedAt: "2026-12-01T08:00:00.000Z",
      childhoodHistory: {
        stays: [{ from: "2025-01-01T00:00:00.000Z", to: "2026-12-01T00:00:00.000Z" }],
        met: [],
        regard: [],
        acts: [],
        felt: [
          { at: "2026-10-01T09:00:00.000Z", struck: "admire" },
          { at: "2026-11-15T09:00:00.000Z", struck: "admire" },
        ],
      },
    });

    livedNow.recordPlan({
      planId: livedPlanId({ threadId: seeded.threadId, kind: "personal", authoredAt: "2026-12-22T08:00:00.000Z" }),
      kind: "personal",
      subjectThreadId: seeded.threadId,
      owner: { partyId: seeded.threadId, kind: "thread" },
      authoredAt: "2026-12-22T08:00:00.000Z",
      horizonStart: "2026-12-22T08:00:00.000Z",
      horizonEnd: "2026-12-22T20:00:00.000Z",
      stops: [{
        startAt: "2026-12-22T08:00:00.000Z",
        endAt: "2026-12-22T20:00:00.000Z",
        physicalPlaceRef: home.ref,
        mediatedContext: null,
        activity: "Morning tea at home.",
        outwardActivity: "having tea",
        wakefulness: "awake",
        purpose: "Morning at home.",
        companionRefs: [],
        travelFromPrevious: null,
      }],
      sourceReferences: [seeded.provenance.lastEventId, home.ref],
      cognition: { provider: "fixture", modelId: "body-cache-test", providerRequestId: null },
    });

    const sit = livedNow.enactCurrentSituation({
      threadId: seeded.threadId,
      situationId: livedSituationId({ threadId: seeded.threadId, at: "2026-12-22T09:00:00.000Z" }),
      establishedAt: "2026-12-22T09:00:00.000Z",
      observation: {
        phase: "at_place",
        location: { kind: "place", placeRef: home.ref },
        mediatedContext: null,
        activity: "Having morning tea at home.",
        outwardActivity: "having tea",
        wakefulness: "awake",
        reason: "Morning at home.",
        participantRefs: [],
        evidenceRefs: [seeded.provenance.lastEventId, home.ref],
      },
    });

    const { proxy: countedExp, counts } = countedStore(experience);
    const cache = createBodyReadCache();
    const at = "2026-12-22T09:30:00.000Z";
    const person = { threadId: mother.entityRef, evidenceRef: "enc_morning_tea", present: true };

    const before = livedRegulationForLivedHistory({
      thread: seeded,
      livedNowStore: livedNow,
      currentSituation: sit,
      experienceStore: countedExp,
      asOf: at,
      perceivedPeople: [person],
      readCache: cache,
    });
    assert.ok(before.drives.some((d) => d.targetRef === `person:${mother.entityRef}`),
      "household World person enters the regulation frame through regardWithDoors");
    assert.equal(before.drives.some((d) => d.family === "standing_flare" && d.targetRef === `person:${mother.entityRef}`), false,
      "no standing flare before a slight");

    const learningBefore = counts.get("listLearning") ?? 0;
    const readingsBefore = counts.get("listThreadReadings") ?? 0;
    const engagementBefore = counts.get("listEngagementReadings") ?? 0;
    const regardBefore = counts.get("listPerceivedRegard") ?? 0;
    assert.ok(learningBefore >= 1 && regardBefore >= 1 && engagementBefore >= 1);

    // Record a public correction by the mother during the occasion, then selectively invalidate regard + live happenings.
    const afterAt = "2026-12-22T09:30:00.001Z";
    experience.recordPerceivedRegard({
      regardId: "regard_mother_public_correction",
      threadId: seeded.threadId,
      personThreadId: mother.entityRef,
      act: "corrected_publicly",
      actorThreadId: mother.entityRef,
      account: "She corrected me sharply in front of everyone.",
      evidenceRefs: [sit.situationId],
      sourceRef: "enc_morning_tea",
      asOf: at,
    });
    invalidateBodyReadCache(cache, {
      regard: true,
      liveHappenings: true,
      reuseUnchangedFrom: { from: at, to: afterAt },
    });

    const after = livedRegulationForLivedHistory({
      thread: seeded,
      livedNowStore: livedNow,
      currentSituation: sit,
      experienceStore: countedExp,
      asOf: afterAt,
      perceivedPeople: [person],
      readCache: cache,
    });
    assert.ok(after.drives.some((d) => d.family === "standing_flare" && d.targetRef === `person:${mother.entityRef}`),
      "selective regard invalidation lets the post-occasion frame feel the fresh standing sting toward the World person");
    assert.ok((feltTowardPeople(after).get(mother.entityRef) ?? []).length > 0,
      "feltTowardPeople renders lines for the World person");
    assert.equal(counts.get("listLearning"), learningBefore,
      "unchanged listLearning stays cached across +1 ms post-occasion reuse");
    assert.equal(counts.get("listThreadReadings"), readingsBefore,
      "unchanged listThreadReadings stays cached across selective invalidation");
    assert.equal(counts.get("listEngagementReadings"), engagementBefore,
      "unchanged listEngagementReadings stays cached across +1 ms post-occasion reuse");
    assert.ok((counts.get("listPerceivedRegard") ?? 0) > regardBefore,
      "invalidated perceived regard was re-read from SQLite");

    // bodyTowardPeople also accepts livedNowStore for World people.
    const toward = bodyTowardPeople({
      thread: seeded,
      people: [person],
      experienceStore: experience,
      livedNowStore: livedNow,
      asOf: "2026-12-22T09:30:00.001Z",
    });
    assert.ok(toward.drives.some((d) => d.family === "standing_flare" && d.targetRef === `person:${mother.entityRef}`));
  } finally {
    experience?.close();
    livedNow?.close();
    world?.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("BodyReadCache memoizes listLivedExperiences across +1 ms reuse and invalidates it with stories", () => {
  const dir = mkdtempSync(join(tmpdir(), "fibre-body-cache-lived-exp-"));
  const dbPath = join(dir, "world.sqlite");
  let world = null;
  let livedNow = null;
  let experience = null;
  try {
    const storage = localWorldStateStorage(dbPath);
    installWorldSchemas(storage);
    world = openWorldStore(storage);
    livedNow = openLivedNowStore(storage);
    experience = openLivedExperienceStore(storage);

    const seed = structuredClone(baseSeed);
    seed.threadId = "thr_lived_exp_cache";
    seed.identity.name = "Dawit Tesfaye";
    world.seedThread(seed, { commandId: "cmd_seed_lived_exp_cache", occurredAt: "2026-12-01T08:00:00.000Z" });
    const thread = world.getThread(seed.threadId);
    const home = livedNow.admitPublicPlace({
      venueIdentity: "fixture:lived-exp-cache-home",
      displayName: "Dawit's courtyard",
      streetAddress: "12 Bole Lane",
      locality: "Addis Ababa",
      country: "Ethiopia",
      countryCode: "ET",
      lat: 9.015,
      long: 38.768,
      timeZone: "Africa/Addis_Ababa",
      evidenceRef: "https://example.org/lived-exp-cache-home",
      affordances: ["Conversation"],
    });
    livedNow.recordPlan({
      planId: livedPlanId({ threadId: thread.threadId, kind: "personal", authoredAt: "2026-12-22T08:00:00.000Z" }),
      kind: "personal",
      subjectThreadId: thread.threadId,
      owner: { partyId: thread.threadId, kind: "thread" },
      authoredAt: "2026-12-22T08:00:00.000Z",
      horizonStart: "2026-12-22T08:00:00.000Z",
      horizonEnd: "2026-12-22T20:00:00.000Z",
      stops: [{
        startAt: "2026-12-22T08:00:00.000Z",
        endAt: "2026-12-22T20:00:00.000Z",
        physicalPlaceRef: home.ref,
        mediatedContext: null,
        activity: "Sitting with tea.",
        outwardActivity: "having tea",
        wakefulness: "awake",
        purpose: "Morning.",
        companionRefs: [],
        travelFromPrevious: null,
      }],
      sourceReferences: [thread.provenance.lastEventId, home.ref],
      cognition: { provider: "fixture", modelId: "body-cache-test", providerRequestId: null },
    });
    const sit = livedNow.enactCurrentSituation({
      threadId: thread.threadId,
      situationId: livedSituationId({ threadId: thread.threadId, at: "2026-12-22T09:00:00.000Z" }),
      establishedAt: "2026-12-22T09:00:00.000Z",
      observation: {
        phase: "at_place",
        location: { kind: "place", placeRef: home.ref },
        mediatedContext: null,
        activity: "Sitting with tea.",
        outwardActivity: "having tea",
        wakefulness: "awake",
        reason: "Morning.",
        participantRefs: [],
        evidenceRefs: [thread.provenance.lastEventId, home.ref],
      },
    });
    const recordOne = (at, text, feltIntensity) => {
      const storyPayload = {
        storyVersion: "encounter-story-v0.1",
        beats: [{ actorThreadId: null, kind: "occurrence", text }],
      };
      const story = experience.recordEncounterStory({
        occurredAt: at,
        threadPresence: [{ threadId: thread.threadId, situationId: sit.situationId }],
        story: storyPayload,
        visualization: createEncounterVisualization({
          occurredAt: at,
          story: storyPayload,
          scene: "Morning tea.",
          sourceReferences: [sit.situationId],
          depictedThreadRefs: [],
        }),
      });
      experience.recordThreadEncounterAttention({
        threadId: thread.threadId,
        encounterRef: story.encounterId,
        situationId: sit.situationId,
        occurredAt: at,
        outcome: "noticed",
        experienceText: text,
        feltIntensity,
      });
    };

    const t1 = "2026-12-22T09:10:00.000Z";
    const t2 = "2026-12-22T09:10:00.001Z";
    const t3 = "2026-12-22T09:11:00.000Z";
    recordOne(t1, "A warm exchange at the doorway.", 0.62);

    const { proxy: countedExp, counts } = countedStore(experience);
    const cache = createBodyReadCache();
    const cached = cachedExperienceStore(countedExp, cache);
    const since = "2026-12-15T09:10:00.000Z";

    const first = cached.listLivedExperiences(thread.threadId, { since, until: t1, limit: 192 });
    const second = cached.listLivedExperiences(thread.threadId, { since, until: t1, limit: 192 });
    assert.equal(first.length, 1);
    assert.equal(first[0].feltIntensity, 0.62);
    assert.equal(second, first);
    assert.equal(counts.get("listLivedExperiences"), 1, "repeat read hits BodyReadCache");

    // Non-story invalidation (regard only) keeps listLivedExperiences warm across +1 ms shift.
    invalidateBodyReadCache(cache, { regard: true, reuseUnchangedFrom: { from: t1, to: t2 } });
    const reused = cached.listLivedExperiences(thread.threadId, {
      since: "2026-12-15T09:10:00.001Z",
      until: t2,
      limit: 192,
    });
    assert.equal(reused.length, 1);
    assert.equal(counts.get("listLivedExperiences"), 1, "unchanged listLivedExperiences reuses across +1 ms");

    // Recording a new experience and invalidating stories forces a fresh read.
    recordOne(t3, "A second moving conversation.", 0.78);
    invalidateBodyReadCache(cache, { stories: true, reuseUnchangedFrom: { from: t2, to: t3 } });
    const afterStory = cached.listLivedExperiences(thread.threadId, {
      since: "2026-12-15T09:11:00.000Z",
      until: t3,
      limit: 192,
    });
    assert.equal(afterStory.length, 2, "invalidating stories exposes the newly recorded lived experience");
    assert.equal(counts.get("listLivedExperiences"), 2, "listLivedExperiences re-queried SQLite after stories invalidation");
  } finally {
    experience?.close();
    livedNow?.close();
    world?.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("BodyReadCache serves narrower 48h listMoments from cached 7d read, respects boundary ties, and invalidates on moments", () => {
  const rows = [
    { happeningId: "m_1", party: "world", channel: "witnessed", at: "2026-12-24T10:00:00.000Z", subject: "self", happened: "comforted" },
    { happeningId: "m_2", party: "thr_b", channel: "met", at: "2026-12-29T10:00:00.000Z", subject: "self", happened: "delighted" },
    { happeningId: "m_3", party: "world", channel: "witnessed", at: "2026-12-30T08:00:00.000Z", subject: "self", happened: "moved" },
  ];
  let calls = 0;
  const store = {
    listMoments(_threadId, party, { since, before, limit = 96 }) {
      calls += 1;
      const filtered = rows
        .filter((row) => (party === null || row.party === party) && row.at >= since && row.at < before);
      return Object.freeze(filtered.slice(-limit));
    },
  };
  const cache = createBodyReadCache();
  const cached = cachedExperienceStore(store, cache);
  const before = "2026-12-30T12:00:00.000Z";
  const since7d = "2026-12-23T12:00:00.000Z";
  const since48h = "2026-12-28T12:00:00.000Z";

  // 7d mood read warms cache; 48h weariness read reuses it with 0 extra store calls.
  const week = cached.listMoments("thr_a", null, { since: since7d, before, limit: 96 });
  assert.equal(week.length, 3);
  const recent = cached.listMoments("thr_a", null, { since: since48h, before, limit: 96 });
  assert.deepEqual(recent.map((r) => r.happeningId), ["m_2", "m_3"]);
  assert.equal(calls, 1, "48h moments window served from cached 7d read");

  // Pair query caches separately by party.
  const pair1 = cached.listMoments("thr_a", "thr_b", { since: since7d, before, limit: 96 });
  const pair2 = cached.listMoments("thr_a", "thr_b", { since: since7d, before, limit: 96 });
  assert.equal(pair1.length, 1);
  assert.equal(pair2, pair1);
  assert.equal(calls, 2, "pair listMoments hits store once");

  // Invalidate moments clears both range and pair entries.
  invalidateBodyReadCache(cache, { moments: true });
  cached.listMoments("thr_a", null, { since: since48h, before, limit: 96 });
  cached.listMoments("thr_a", "thr_b", { since: since7d, before, limit: 96 });
  assert.equal(calls, 4, "moments invalidation forces fresh reads for both null-party and pair queries");

  // Boundary exact-tie check: a full-limit cached page whose oldest row sits on `since` falls through.
  const tieCache = createBodyReadCache();
  let tieCalls = 0;
  const tieStore = {
    listMoments(_threadId, _party, { since, before: until, limit = 96 }) {
      tieCalls += 1;
      return Object.freeze(rows.filter((r) => r.at >= since && r.at < until).slice(-limit));
    },
  };
  const tieCached = cachedExperienceStore(tieStore, tieCache);
  tieCached.listMoments("thr_a", null, { since: since7d, before, limit: 2 }); // oldest kept is m_2 at 2026-12-29T10:00:00.000Z
  tieCached.listMoments("thr_a", null, { since: "2026-12-29T10:00:00.000Z", before, limit: 2 });
  assert.equal(tieCalls, 2, "full-limit cached page ending on exact since tie falls through safely");

  // listSharedMoments memoizes per pair and invalidates on moments or stories.
  let sharedCalls = 0;
  const sharedStore = {
    listSharedMoments(_t, _o, _opts) {
      sharedCalls += 1;
      return Object.freeze([rows[1]]);
    },
  };
  const sharedCache = createBodyReadCache();
  const sharedCached = cachedExperienceStore(sharedStore, sharedCache);
  const s1 = sharedCached.listSharedMoments("thr_a", "thr_b", { since: since7d, before, limit: 96 });
  const s2 = sharedCached.listSharedMoments("thr_a", "thr_b", { since: since7d, before, limit: 96 });
  assert.equal(s2, s1);
  assert.equal(sharedCalls, 1, "listSharedMoments hits store once per pass");
  invalidateBodyReadCache(sharedCache, { moments: true });
  sharedCached.listSharedMoments("thr_a", "thr_b", { since: since7d, before, limit: 96 });
  assert.equal(sharedCalls, 2, "moments invalidation clears listSharedMoments");
  invalidateBodyReadCache(sharedCache, { stories: true });
  sharedCached.listSharedMoments("thr_a", "thr_b", { since: since7d, before, limit: 96 });
  assert.equal(sharedCalls, 3, "stories invalidation clears listSharedMoments");

  // listObservedPublicPlacesOf memoizes and invalidates on stories.
  let obsCalls = 0;
  const obsStore = {
    listObservedPublicPlacesOf(_t, _others, _opts) {
      obsCalls += 1;
      return new Map([["thr_b", Object.freeze([{ placeRef: "wpl_cafe", displayName: "Cafe", count: 2, lastAt: before }])]]);
    },
  };
  const obsCache = createBodyReadCache();
  const obsCached = cachedExperienceStore(obsStore, obsCache);
  const o1 = obsCached.listObservedPublicPlacesOf("thr_a", ["thr_b"], { since: since7d, before, limit: 2 });
  const o2 = obsCached.listObservedPublicPlacesOf("thr_a", ["thr_b"], { since: since7d, before, limit: 2 });
  assert.equal(o2, o1);
  assert.equal(obsCalls, 1, "listObservedPublicPlacesOf hits store once per pass");
  invalidateBodyReadCache(obsCache, { stories: true });
  obsCached.listObservedPublicPlacesOf("thr_a", ["thr_b"], { since: since7d, before, limit: 2 });
  assert.equal(obsCalls, 2, "stories invalidation clears listObservedPublicPlacesOf");
});
