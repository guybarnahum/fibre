import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";

import { DEFAULT_ORGANISM_POLICY } from "../../../core/src/organism-policy.mjs";
import { inheritedLocus } from "../../../core/src/inherited-locus.mjs";
import { openWorldStore } from "../src/persistence.mjs";
import { openLivedNowStore } from "../src/lived-now-store.mjs";
import { openLivedExperienceStore } from "../src/lived-experience-store.mjs";
import { openSituatedLifeStore } from "../src/situated-life-store.mjs";
import { admitChildhoodPlaces } from "../src/childhood-places.mjs";
import { admitHouseholdWorldPeople } from "../src/world-people-store.mjs";
import { resolveWorldPlace } from "../src/live-world-geography.mjs";
import { admitNeighbourhoodCommonPlaces } from "../src/neighbourhood-places.mjs";
import { createBodyReadCache, cachedExperienceStore } from "../src/body-read-cache.mjs";
import { couldBringAt, doingKey } from "../src/could-bring.mjs";
import { createEncounterVisualization } from "../src/lived-encounter-visualization.mjs";
import { livedPlanId, livedSituationId } from "../src/lived-now.mjs";
import { configureWorldOrganismPolicy, livedRegulationForLivedHistory } from "../src/lived-now-regulation.mjs";
import { createThreadFirstsTables } from "../src/thread-firsts-store.mjs";
import { retractThreadForPilotReGenesis } from "../src/thread-re-genesis-retraction.mjs";
import { installedWorldStateStorage } from "./support/world-state-storage-fixture.mjs";
import { admitNeighbourhoodPeopleRecord } from "../../../tools/world/load-world-people.mjs";
import { SYNTHETIC_THREAD_ROSTER } from "../../../tools/test-infra/synthetic-threads.mjs";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const MINA = JSON.parse(readFileSync(path.join(REPO_ROOT, "fixtures/threads/mina.thread.json"), "utf8"));
const AT = "2026-12-22T08:00:00.000Z";
const ADDIS_GEO = Object.freeze({
  locality: "Addis Ababa",
  country: "Ethiopia",
  countryCode: "ET",
  lat: 9.03,
  long: 38.74,
  timeZone: "Africa/Addis_Ababa",
  evidenceRef: "fixture:addis-city",
});

function seedThread(worldStore, threadId, name) {
  const thread = structuredClone(MINA);
  thread.threadId = threadId;
  thread.identity.name = name;
  thread.provenance.lastEventId = `evt_${threadId}`;
  worldStore.seedThread(thread);
  return worldStore.getThread(threadId);
}

function enactAt(livedNow, thread, placeRef, { startAt, endAt, activity = "Spending time.", doing = undefined }) {
  const planId = livedPlanId({ subjectThreadId: thread.threadId, kind: "personal", authoredAt: startAt });
  livedNow.recordPlan({
    planId,
    kind: "personal",
    subjectThreadId: thread.threadId,
    owner: { partyId: thread.threadId, kind: "thread" },
    authoredAt: startAt,
    horizonStart: startAt,
    horizonEnd: endAt,
    sourceReferences: [thread.provenance.lastEventId, placeRef],
    cognition: { provider: "fixture", modelId: "firsts-test", providerRequestId: null },
    stops: [{
      startAt,
      endAt,
      physicalPlaceRef: placeRef,
      mediatedContext: null,
      activity,
      outwardActivity: activity.toLowerCase(),
      ...(doing === undefined ? {} : { doing }),
      wakefulness: "awake",
      purpose: "Visit.",
      companionRefs: [],
      travelFromPrevious: null,
    }],
  });
  return livedNow.enactCurrentSituation({
    situationId: livedSituationId({ threadId: thread.threadId, at: startAt }),
    threadId: thread.threadId,
    establishedAt: startAt,
    observation: {
      phase: "at_place",
      location: { kind: "place", placeRef },
      mediatedContext: null,
      activity,
      outwardActivity: activity.toLowerCase(),
      ...(doing === undefined ? {} : { doing }),
      wakefulness: "awake",
      reason: "Visit.",
      participantRefs: [],
      evidenceRefs: [thread.provenance.lastEventId, placeRef],
    },
  });
}

test("inheritedLocus applies clamped developmental persistence offsets without exposing gain or feltThreshold", () => {
  const urgeProjection = [
    { family: "trust", orientation: "reliability", positions: { gain: 0.2, feltThreshold: -0.3, persistence: 0.7 } },
    { family: "exploration", orientation: "places", positions: { gain: 0.4, feltThreshold: 0.1, persistence: -0.6 } },
  ];
  const policy = { inheritedSpread: 1 };
  const base = inheritedLocus({ urgeProjection, family: "trust", organismPolicy: policy });
  assert.equal(base.persistence, 0.7);
  assert.equal(base.gain, undefined);
  assert.equal(base.feltThreshold, undefined);

  const developed = inheritedLocus({
    urgeProjection,
    family: "trust",
    organismPolicy: policy,
    development: { trust: { gain: 0.4, feltThreshold: 0.4, persistence: 0.5 } },
  });
  assert.equal(developed.persistence, 1, "persistence clamps cleanly at +1");
  assert.equal(developed.gain, undefined);
  assert.equal(developed.feltThreshold, undefined);

  const scaled = inheritedLocus({
    urgeProjection,
    family: "exploration",
    organismPolicy: { inheritedSpread: 0.5 },
    development: { exploration: { gain: -0.2, feltThreshold: -0.2, persistence: -0.8 } },
  });
  assert.equal(scaled.persistence, -0.5, "clamped -1 * inheritedSpread 0.5 = -0.5");
  assert.equal(inheritedLocus({ urgeProjection, family: "trust", organismPolicy: { inheritedSpread: 0 }, development: { trust: { persistence: 0.5 } } }), null);
});

test("daily development snapshots short-circuit at plasticity 0, persist across cold wakes, and invalidate on day, policy, or epoch changes", () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "fibre-dev-snapshots-"));
  const dbPath = path.join(dir, "world.sqlite");
  const storage = installedWorldStateStorage(dbPath);
  const worldStore = openWorldStore(storage);
  const experience = openLivedExperienceStore(storage);

  try {
    const thread = seedThread(worldStore, "thr_dev_1", SYNTHETIC_THREAD_ROSTER[0].name);
    // Establish a re-genesis epoch so childhood rows (at < epoch) and adult rows (at >= epoch) both exist.
    retractThreadForPilotReGenesis({
      storage,
      threadId: thread.threadId,
      retractedAt: "2026-12-22T00:00:00.000Z",
    });
    experience.appendFeltLedgerRows(thread.threadId, [
      { at: "2010-06-01T12:00:00.000Z", family: "safety_threat", triggerKind: "shelter", targetKind: "self", valence: "pressed", strength: 0.9, channel: "lived", sourceRef: "ep_ch_1" },
      { at: "2012-08-15T12:00:00.000Z", family: "safety_threat", triggerKind: "shelter", targetKind: "self", valence: "pressed", strength: 0.85, channel: "lived", sourceRef: "ep_ch_2" },
      { at: "2026-12-22T06:00:00.000Z", family: "exploration", triggerKind: "places", targetKind: "world", valence: "satisfied", strength: 0.8, channel: "lived", sourceRef: "exp_ad_1" },
    ], { recordedAt: "2026-12-22T06:00:00.000Z" });

    // 1. At plasticity 0, returns {} with 0 snapshot writes.
    const off = experience.getDevelopmentOffsets(thread.threadId, {
      birthDate: "2002-05-06",
      at: "2026-12-22T10:00:00.000Z",
      timeZone: "Africa/Addis_Ababa",
      policy: { plasticity: 0, plasticityHalfLifeDays: 30 },
    });
    assert.deepEqual(off, {});
    assert.equal(experience.getDevelopmentSnapshot(thread.threadId), null);

    // 2. At plasticity 0.5, computes offsets from childhood + adult rows and persists 1 daily row.
    const policyA = { plasticity: 0.5, plasticityHalfLifeDays: 30 };
    const cache = createBodyReadCache();
    const cached = cachedExperienceStore(experience, cache);
    const day1 = cached.getDevelopmentOffsets(thread.threadId, {
      birthDate: "2002-05-06",
      at: "2026-12-22T10:00:00.000Z",
      timeZone: "Africa/Addis_Ababa",
      policy: policyA,
    });
    assert.ok((day1.safety_threat?.persistence ?? 0) > 0, "strong childhood safety rows sensitize safety_threat");
    assert.ok((day1.exploration?.persistence ?? 0) > 0, "strong adult exploration joy sensitizes exploration");
    const snap1 = experience.getDevelopmentSnapshot(thread.threadId);
    assert.equal(snap1.asOfDay, "2026-12-22");
    assert.equal(snap1.ledgerCount, 3);

    // 3. Same local day after appending another row: persisted snapshot still serves cached offsets until next day.
    experience.appendFeltLedgerRows(thread.threadId, [
      { at: "2026-12-22T12:00:00.000Z", family: "trust", triggerKind: "reliability", targetKind: "person", valence: "pressed", strength: 0.95, channel: "lived", sourceRef: "exp_ad_2" },
    ], { recordedAt: "2026-12-22T12:00:00.000Z" });
    const coldWakeSameDay = experience.getDevelopmentOffsets(thread.threadId, {
      birthDate: "2002-05-06",
      at: "2026-12-22T15:00:00.000Z",
      timeZone: "Africa/Addis_Ababa",
      policy: policyA,
    });
    assert.deepEqual(coldWakeSameDay, day1, "cold wake on same local day reads 1-row persisted snapshot");

    // 4. Next local day rebuilds automatically and picks up the new trust row.
    const day2 = experience.getDevelopmentOffsets(thread.threadId, {
      birthDate: "2002-05-06",
      at: "2026-12-23T09:00:00.000Z",
      timeZone: "Africa/Addis_Ababa",
      policy: policyA,
    });
    assert.ok((day2.trust?.persistence ?? 0) > 0, "next local day rebuild incorporates new adult trust hurt");
    assert.equal(experience.getDevelopmentSnapshot(thread.threadId).asOfDay, "2026-12-23");
    assert.equal(experience.getDevelopmentSnapshot(thread.threadId).ledgerCount, 4);

    // 5. Policy change invalidates immediately; new re-genesis epoch clamps old ledger rows cleanly.
    const stronger = experience.getDevelopmentOffsets(thread.threadId, {
      birthDate: "2002-05-06",
      at: "2026-12-23T10:00:00.000Z",
      timeZone: "Africa/Addis_Ababa",
      policy: { plasticity: 0.8, plasticityHalfLifeDays: 30 },
    });
    assert.ok(stronger.safety_threat.persistence > day2.safety_threat.persistence);

    retractThreadForPilotReGenesis({
      storage,
      threadId: thread.threadId,
      retractedAt: "2026-12-24T00:00:00.000Z",
    });
    const afterEpoch = experience.getDevelopmentOffsets(thread.threadId, {
      birthDate: "2002-05-06",
      at: "2026-12-24T09:00:00.000Z",
      timeZone: "Africa/Addis_Ababa",
      policy: policyA,
    });
    assert.deepEqual(afterEpoch, {}, "new life epoch invalidates prior snapshot and clamps prior ledger rows");
  } finally {
    experience.close();
    worldStore.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("thread_firsts tracks arrival and meeting firsts by flavour, excludes own home and household, lists unvisited known places, and clamps at life epoch", () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "fibre-thread-firsts-"));
  const dbPath = path.join(dir, "world.sqlite");
  const storage = installedWorldStateStorage(dbPath);
  const worldStore = openWorldStore(storage);
  const livedNow = openLivedNowStore(storage);
  const experience = openLivedExperienceStore(storage);
  const situatedLife = openSituatedLifeStore(storage);
  const db = new DatabaseSync(dbPath);

  try {
    const tA = seedThread(worldStore, "thr_first_a", SYNTHETIC_THREAD_ROSTER[1].name);
    const tB = seedThread(worldStore, "thr_first_b", SYNTHETIC_THREAD_ROSTER[2].name);
    resolveWorldPlace(db, { name: "Addis Ababa", country: "Ethiopia", kind: "city", geography: ADDIS_GEO });

    // Admit home + household for tA and two neighbourhood public venues.
    const childhood = admitChildhoodPlaces({
      database: db,
      situatedLifeStore: situatedLife,
      experienceStore: experience,
      threadId: tA.threadId,
      birthPlace: "Addis Ababa, Ethiopia",
      household: {
        strata: { subCity: "Kirkos" },
        home: { subCityName: "Kirkos", neighbourhoodName: "Kazanchis", shortLabel: "the rooms in Kazanchis", scale: "dwelling" },
      },
      sourceReferences: [tA.provenance.lastEventId],
      recordedAt: AT,
    });
    const [mother] = admitHouseholdWorldPeople({
      database: db,
      threadId: tA.threadId,
      homePlaceRef: childhood.home.ref,
      household: {
        members: [{ name: "Almaz Kebede", role: "mother", aliveAtEntry: true, livesAtHome: true, dailySchedule: "home" }],
      },
      sourceReferences: [childhood.home.ref],
      recordedAt: AT,
    }).people;

    const admittedPlaces = admitNeighbourhoodCommonPlaces({
      database: db,
      recordedAt: AT,
      threadIds: [tA.threadId, tB.threadId],
      record: {
        schema: "fibre.neighbourhood-places.v1",
        neighbourhood: "Kazanchis",
        subCity: "Kirkos",
        locality: "Addis Ababa",
        country: "Ethiopia",
        countryCode: "ET",
        mapPrecision: "neighbourhood",
        evidence: "fixture:kazanchis-firsts",
        places: [
          {
            displayName: "Kazanchis buna corner",
            kind: "coffee house",
            neighbourhood: "Kazanchis",
            description: "Brazier and benches.",
            affordances: ["drink coffee"],
            openingHours: [{ days: [0, 1, 2, 3, 4, 5, 6], from: "07:00", to: "20:00" }],
            properName: false,
            evidenceRef: null,
          },
          {
            displayName: "Kazanchis bookshop",
            kind: "bookshop",
            neighbourhood: "Kazanchis",
            description: "Shelves of paperbacks.",
            affordances: ["browse books"],
            openingHours: [{ days: [0, 1, 2, 3, 4, 5, 6], from: "08:00", to: "19:00" }],
            properName: false,
            evidenceRef: null,
          },
        ],
      },
    });
    const buna = admittedPlaces.commonPlaces.find((p) => p.displayName === "Kazanchis buna corner");
    const bookshop = admittedPlaces.commonPlaces.find((p) => p.displayName === "Kazanchis bookshop");
    const [regular] = admitNeighbourhoodPeopleRecord({
      database: db,
      recordedAt: AT,
      record: {
        schema: "fibre.neighbourhood-people.v1",
        neighbourhood: "Kazanchis",
        subCity: "Kirkos",
        locality: "Addis Ababa",
        country: "Ethiopia",
        countryCode: "ET",
        evidence: "fixture:kazanchis-buna-regular",
        people: [{
          placeDisplayName: "Kazanchis buna corner",
          displayName: "Tigist Bekele",
          role: "coffee roaster",
          presenceWindows: [{ days: [0, 1, 2, 3, 4, 5, 6], from: "07:00", to: "19:00" }],
        }],
      },
    });

    // 1. Before visiting any public venue, both known neighbourhood venues are unvisited.
    assert.equal(livedNow.listUnvisitedKnownPlaces(tA.threadId).length, 2);

    // 2. Arriving at own private home records 0 firsts (home base is not a new discovery).
    const homeSit = enactAt(livedNow, tA, childhood.home.ref, {
      startAt: "2026-12-22T08:00:00.000Z",
      endAt: "2026-12-22T09:00:00.000Z",
      activity: "At home.",
    });
    assert.equal(livedNow.visitedPlaceKeys(tA.threadId).size, 0);

    // 3. Arriving at Kazanchis buna corner records place + neighbourhood + place_kind once; unvisited list drops it.
    const bunaSit = enactAt(livedNow, tA, buna.ref, {
      startAt: "2026-12-22T09:30:00.000Z",
      endAt: "2026-12-22T11:00:00.000Z",
      activity: "Drinking coffee.",
    });
    const afterBuna = livedNow.listUnvisitedKnownPlaces(tA.threadId);
    assert.equal(afterBuna.length, 1);
    assert.equal(afterBuna[0].ref, bookshop.ref);

    // Revisiting buna records 0 duplicate firsts.
    enactAt(livedNow, tA, buna.ref, {
      startAt: "2026-12-22T12:00:00.000Z",
      endAt: "2026-12-22T13:00:00.000Z",
      activity: "Back for coffee.",
    });

    // 4. Talking to own household mother does NOT record a first person; talking to a regular, another Thread, or human DOES.
    const makeTalkStory = (occurredAt, presence, beats) => experience.recordEncounterStory({
      occurredAt,
      threadPresence: presence,
      story: { storyVersion: "encounter-story-v0.1", beats },
      visualization: createEncounterVisualization({
        occurredAt,
        scene: "Conversation.",
        story: { storyVersion: "encounter-story-v0.1", beats },
        sourceReferences: [bunaSit.situationId],
        depictedThreadRefs: [],
      }),
    });

    makeTalkStory("2026-12-22T08:30:00.000Z", [{ threadId: tA.threadId, situationId: homeSit.situationId }], [
      { actorThreadId: null, kind: "occurrence", text: "Almaz poured tea.", featuring: [mother.entityRef] },
      { actorThreadId: tA.threadId, kind: "utterance", text: "Thank you.", spokenText: "Thank you." },
    ]);
    makeTalkStory("2026-12-22T10:00:00.000Z", [{ threadId: tA.threadId, situationId: bunaSit.situationId }], [
      { actorThreadId: null, kind: "occurrence", text: "The roaster asked how he takes it.", featuring: [regular.entityRef] },
      { actorThreadId: tA.threadId, kind: "utterance", text: "Black with a little sugar.", spokenText: "Black with a little sugar." },
    ]);
    const sitB = enactAt(livedNow, tB, buna.ref, {
      startAt: "2026-12-22T10:15:00.000Z",
      endAt: "2026-12-22T11:30:00.000Z",
      activity: "Drinking coffee.",
    });
    const encAB = makeTalkStory("2026-12-22T10:30:00.000Z", [
      { threadId: tA.threadId, situationId: bunaSit.situationId },
      { threadId: tB.threadId, situationId: sitB.situationId },
    ], [
      { actorThreadId: tA.threadId, kind: "utterance", text: "Good morning.", spokenText: "Good morning." },
      { actorThreadId: tB.threadId, kind: "utterance", text: "Good morning to you.", spokenText: "Good morning to you." },
    ]);
    experience.recordHumanEncounter({
      threadId: tA.threadId,
      visitorPrincipal: "person_visitor_01",
      encounterRef: encAB.encounterId,
      situationId: bunaSit.situationId,
      occurredAt: "2026-12-22T10:45:00.000Z",
    });
    livedNow.recordThreadFirst({
      threadId: tA.threadId,
      kind: "doing",
      targetKey: "roast_coffee",
      firstAt: "2026-12-22T11:00:00.000Z",
      sourceRef: bunaSit.situationId,
    });

    // 5. thread_firsts has no secondary time index (B1) and serves PK-only where-to-look sets.
    assert.equal(livedNow.visitedPlaceKeys(tA.threadId).size, 1, "buna visited once (no own home, no duplicate revisit)");
    assert.deepEqual(
      [...livedNow.metPeopleKeys(tA.threadId)].sort(),
      ["human:person_visitor_01", `thread:${tB.threadId}`, mother.entityRef, regular.entityRef].sort(),
      "regular + Thread + human visitor recorded; own household included via world_people",
    );
    assert.deepEqual([...livedNow.doneDoingKeys(tA.threadId)], ["roast_coffee"]);

    // Legacy DBs that previously had idx_thread_firsts_time drop it cleanly on install.
    db.exec("CREATE INDEX IF NOT EXISTS idx_thread_firsts_time ON thread_firsts (thread_id, first_at DESC, kind);");
    createThreadFirstsTables(db);
    assert.equal(
      db.prepare("SELECT 1 FROM sqlite_master WHERE type='index' AND name='idx_thread_firsts_time'").get(),
      undefined,
      "idx_thread_firsts_time must be dropped on install (B1)",
    );

    const visitedPlan = db.prepare(`
      EXPLAIN QUERY PLAN
      SELECT DISTINCT target_key FROM thread_firsts
      WHERE thread_id=? AND kind='place' AND +first_at>=?
    `).all(tA.threadId, "").map((r) => r.detail).join(" | ");
    assert.match(visitedPlan, /USING PRIMARY KEY/u);
    assert.doesNotMatch(visitedPlan, /TEMP B-TREE/u);

    // 6. Append-only triggers & re-genesis epoch clamping + re-discovery in new life epoch.
    assert.throws(
      () => db.prepare("DELETE FROM thread_firsts WHERE thread_id=?").run(tA.threadId),
      /append-only/u,
    );
    retractThreadForPilotReGenesis({
      storage,
      threadId: tA.threadId,
      retractedAt: "2026-12-23T00:00:00.000Z",
    });
    assert.equal(livedNow.listUnvisitedKnownPlaces(tA.threadId).length, 2, "post-epoch life treats prior-life places as unvisited");
    assert.equal(livedNow.visitedPlaceKeys(tA.threadId).size, 0);
    assert.equal(livedNow.doneDoingKeys(tA.threadId).size, 0);
    enactAt(livedNow, tA, buna.ref, {
      startAt: "2026-12-23T09:00:00.000Z",
      endAt: "2026-12-23T10:00:00.000Z",
      activity: "First visit in new life.",
    });
    assert.equal(livedNow.listUnvisitedKnownPlaces(tA.threadId).length, 1, "can rediscover same venue in new life epoch");
  } finally {
    db.close();
    situatedLife.close();
    experience.close();
    livedNow.close();
    worldStore.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("livedRegulationForLivedHistory passes local timeZone to getDevelopmentOffsets so snapshots roll at local midnight (B3)", () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "fibre-dev-tz-"));
  const dbPath = path.join(dir, "world.sqlite");
  const storage = installedWorldStateStorage(dbPath);
  const worldStore = openWorldStore(storage);
  const livedNow = openLivedNowStore(storage);
  const experience = openLivedExperienceStore(storage);
  const situatedLife = openSituatedLifeStore(storage);
  const db = new DatabaseSync(dbPath);

  try {
    const thread = seedThread(worldStore, "thr_dev_tz", SYNTHETIC_THREAD_ROSTER[3].name);
    resolveWorldPlace(db, { name: "Addis Ababa", country: "Ethiopia", kind: "city", geography: ADDIS_GEO });
    const childhood = admitChildhoodPlaces({
      database: db,
      situatedLifeStore: situatedLife,
      experienceStore: experience,
      threadId: thread.threadId,
      birthPlace: "Addis Ababa, Ethiopia",
      household: {
        strata: { subCity: "Kirkos" },
        home: { subCityName: "Kirkos", neighbourhoodName: "Kazanchis", shortLabel: "rooms in Kazanchis", scale: "dwelling" },
      },
      sourceReferences: [thread.provenance.lastEventId],
      recordedAt: "2026-12-22T08:00:00.000Z",
    });
    experience.appendFeltLedgerRows(thread.threadId, [
      { at: "2026-12-22T10:00:00.000Z", family: "safety_threat", triggerKind: "shelter", targetKind: "self", valence: "pressed", strength: 0.9, channel: "lived", sourceRef: "exp_tz_1" },
    ], { recordedAt: "2026-12-22T10:00:00.000Z" });
    const sit = enactAt(livedNow, thread, childhood.home.ref, {
      startAt: "2026-12-22T20:00:00.000Z",
      endAt: "2026-12-22T23:00:00.000Z",
      activity: "Resting at home.",
    });

    configureWorldOrganismPolicy({ ...DEFAULT_ORGANISM_POLICY, plasticity: 0.5 });

    // 20:30Z is 23:30 in Africa/Addis_Ababa (UTC+3) -> local day 2026-12-22.
    const cache1 = createBodyReadCache();
    livedRegulationForLivedHistory({
      thread,
      livedNowStore: livedNow,
      currentSituation: sit,
      experienceStore: experience,
      asOf: "2026-12-22T20:30:00.000Z",
      readCache: cache1,
    });
    assert.equal(experience.getDevelopmentSnapshot(thread.threadId)?.asOfDay, "2026-12-22");
    assert.equal(cache1.timeZones.size, 1, "local timeZone cached on BodyReadCache.timeZones");

    // 21:30Z is 00:30 next day in Africa/Addis_Ababa (still 2026-12-22 in UTC!) -> must roll to 2026-12-23.
    const cache2 = createBodyReadCache();
    livedRegulationForLivedHistory({
      thread,
      livedNowStore: livedNow,
      currentSituation: sit,
      experienceStore: experience,
      asOf: "2026-12-22T21:30:00.000Z",
      readCache: cache2,
    });
    assert.equal(experience.getDevelopmentSnapshot(thread.threadId)?.asOfDay, "2026-12-23",
      "snapshot rolled at Africa/Addis_Ababa local midnight (21:00Z), not UTC midnight");
  } finally {
    configureWorldOrganismPolicy(DEFAULT_ORGANISM_POLICY);
    db.close();
    situatedLife.close();
    experience.close();
    livedNow.close();
    worldStore.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("metPeopleKeys and doneDoingKeys unify epoch-clamped meeting and doing history with indexed queries and drive couldBringAt", () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "fibre-e4b-"));
  const dbPath = path.join(dir, "world.sqlite");
  const storage = installedWorldStateStorage(dbPath);
  const worldStore = openWorldStore(storage);
  const livedNow = openLivedNowStore(storage);
  const experience = openLivedExperienceStore(storage);
  const db = new DatabaseSync(dbPath);

  try {
    const tA = seedThread(worldStore, "thr_e4b_a", "Kaleb");
    const tB = seedThread(worldStore, "thr_e4b_b", "Bontu");

    const cafe = livedNow.admitPublicPlace({
      venueIdentity: "fixture:e4b-cafe",
      displayName: "Kazanchis Buna House",
      streetAddress: "9 Kazanchis St",
      locality: "Addis Ababa",
      country: "Ethiopia",
      countryCode: "ET",
      lat: 9.016,
      long: 38.767,
      timeZone: "Africa/Addis_Ababa",
      evidenceRef: "https://example.org/e4b-cafe",
      affordances: ["Drink coffee", "Play chess"],
    });
    const venueRef = cafe.physicalVenue.ref;

    const mother = livedNow.admitWorldPerson({
      personId: "person_hh_e4b_mother",
      scopeRef: `household:${tA.threadId}`,
      visibility: "private",
      ownerThreadId: tA.threadId,
      hereRef: venueRef,
      displayName: "Tigist",
      role: "mother",
      presenceWindows: [{ days: [0, 1, 2, 3, 4, 5, 6], from: "06:00", to: "22:00" }],
      sourceReferences: [tA.provenance.lastEventId],
      recordedAt: "2026-12-22T00:00:00.000Z",
    });
    const regName = livedNow.admitWorldPerson({
      personId: "person_pl_e4b_named",
      scopeRef: `place:${venueRef}`,
      visibility: "public",
      hereRef: venueRef,
      displayName: "Dawit",
      role: "roaster",
      presenceWindows: [{ days: [0, 1, 2, 3, 4, 5, 6], from: "07:00", to: "19:00" }],
      sourceReferences: [cafe.ref],
      recordedAt: "2026-12-22T00:00:00.000Z",
    });
    const regTone = livedNow.admitWorldPerson({
      personId: "person_pl_e4b_toned",
      scopeRef: `place:${venueRef}`,
      visibility: "public",
      hereRef: venueRef,
      displayName: "Mekdes",
      role: "regular",
      presenceWindows: [{ days: [0, 1, 2, 3, 4, 5, 6], from: "07:00", to: "19:00" }],
      sourceReferences: [cafe.ref],
      recordedAt: "2026-12-22T00:00:00.000Z",
    });
    const regRegard = livedNow.admitWorldPerson({
      personId: "person_pl_e4b_regard",
      scopeRef: `place:${venueRef}`,
      visibility: "public",
      hereRef: venueRef,
      displayName: "Yohannes",
      role: "chess player",
      presenceWindows: [{ days: [0, 1, 2, 3, 4, 5, 6], from: "07:00", to: "19:00" }],
      sourceReferences: [cafe.ref],
      recordedAt: "2026-12-22T00:00:00.000Z",
    });
    const regUnmet = livedNow.admitWorldPerson({
      personId: "person_pl_e4b_unmet",
      scopeRef: `place:${venueRef}`,
      visibility: "public",
      hereRef: venueRef,
      displayName: "Selam",
      role: "student",
      presenceWindows: [{ days: [0, 1, 2, 3, 4, 5, 6], from: "07:00", to: "19:00" }],
      sourceReferences: [cafe.ref],
      recordedAt: "2026-12-22T00:00:00.000Z",
    });

    // Record one meeting per source channel (learned name, tone, regard, person firsts).
    livedNow.learnWorldPersonName({
      threadId: tA.threadId,
      entityRef: regName.entityRef,
      learnedAt: "2026-12-22T09:00:00.000Z",
      sourceRef: "enc_e4b_name",
    });
    experience.recordWorldPersonTone({
      threadId: tA.threadId,
      entityRef: regTone.entityRef,
      at: "2026-12-22T09:10:00.000Z",
      struck: "admire",
      sourceRef: "enc_e4b_tone",
    });
    experience.recordPerceivedRegard({
      regardId: "regard_e4b_chess",
      threadId: tA.threadId,
      personThreadId: regRegard.entityRef,
      act: "credited",
      actorThreadId: regRegard.entityRef,
      account: "He praised my opening move.",
      evidenceRefs: ["exp_e4b_chess"],
      sourceRef: "enc_e4b_regard",
      asOf: "2026-12-22T09:20:00.000Z",
    });
    livedNow.recordThreadFirst({
      threadId: tA.threadId,
      kind: "person",
      targetKey: `thread:${tB.threadId}`,
      firstAt: "2026-12-22T09:30:00.000Z",
      sourceRef: "enc_e4b_thread",
    });

    const met = livedNow.metPeopleKeys(tA.threadId);
    assert.ok(met.has(mother.entityRef), "own household member counts as met");
    assert.ok(met.has(regName.entityRef), "learned name counts as met");
    assert.ok(met.has(regTone.entityRef), "recorded tone counts as met");
    assert.ok(met.has(regRegard.entityRef), "perceived regard counts as met");
    assert.ok(met.has(`thread:${tB.threadId}`), "first Thread meeting counts as met");
    assert.equal(met.has(regUnmet.entityRef), false, "unmet regular is not in metPeopleKeys");

    // Doing firsts recorded end-to-end via enactCurrentSituation (situation.doing) match doingKey(affordance) in couldBringAt.
    const sitCoffee = enactAt(livedNow, tA, cafe.ref, {
      startAt: "2026-12-22T09:40:00.000Z",
      endAt: "2026-12-22T10:30:00.000Z",
      activity: "Having morning coffee.",
      doing: "Drink coffee",
    });
    assert.equal(sitCoffee.doing, "Drink coffee");
    const done = livedNow.doneDoingKeys(tA.threadId);
    assert.deepEqual([...done], [doingKey("Drink coffee")]);

    const readCache = createBodyReadCache();
    const brings = couldBringAt({
      threadId: tA.threadId,
      livedNowStore: livedNow,
      placeRefs: [cafe.ref],
      startAt: "2026-12-22T10:00:00.000Z",
      readCache,
    });
    assert.deepEqual([...brings.get(cafe.ref)], ["people_there", "people_not_met", "pursuits_here", "not_done"],
      "unmet regular + undone Play chess surface in couldBringAt");
    assert.equal(readCache.placePeople.has(venueRef), true, "couldBringAt caches regulars in readCache.placePeople");

    // Meet the remaining regular and do the remaining affordance -> both clear.
    livedNow.learnWorldPersonName({
      threadId: tA.threadId,
      entityRef: regUnmet.entityRef,
      learnedAt: "2026-12-22T11:00:00.000Z",
      sourceRef: "enc_e4b_unmet",
    });
    enactAt(livedNow, tA, cafe.ref, {
      startAt: "2026-12-22T11:10:00.000Z",
      endAt: "2026-12-22T12:00:00.000Z",
      activity: "Playing chess.",
      doing: "Play chess",
    });
    const afterAll = couldBringAt({
      threadId: tA.threadId,
      livedNowStore: livedNow,
      placeRefs: [cafe.ref],
      startAt: "2026-12-22T12:00:00.000Z",
      readCache,
    });
    assert.deepEqual([...(afterAll.get(cafe.ref) ?? [])].filter((kind) => kind === "people_not_met" || kind === "not_done"), [],
      "once all regulars are met and affordances done, neither kind appears");

    // Verify all E4b index plans stay off table scans and temp B-trees.
    const plans = [
      db.prepare("EXPLAIN QUERY PLAN SELECT DISTINCT target_key FROM thread_firsts WHERE thread_id=? AND kind='doing' AND +first_at>=?").all(tA.threadId, ""),
      db.prepare("EXPLAIN QUERY PLAN SELECT DISTINCT person_id FROM thread_known_world_person_names WHERE thread_id=? AND +learned_at>=?").all(tA.threadId, ""),
      db.prepare("EXPLAIN QUERY PLAN SELECT DISTINCT person_id FROM thread_world_person_tones WHERE thread_id=? AND +at>=?").all(tA.threadId, ""),
      db.prepare("EXPLAIN QUERY PLAN SELECT DISTINCT party FROM thread_happenings WHERE thread_id=? AND reading='regard' AND +at>=?").all(tA.threadId, ""),
    ].map((rows) => rows.map((r) => r.detail).join(" | "));
    for (const plan of plans) {
      assert.doesNotMatch(plan, /\bSCAN\b/u, `E4b query must not full-scan: ${plan}`);
      assert.doesNotMatch(plan, /TEMP B-TREE/u, `E4b query must not use TEMP B-TREE: ${plan}`);
    }

    // Re-genesis epoch clamps metPeopleKeys and doneDoingKeys cleanly.
    retractThreadForPilotReGenesis({
      storage,
      threadId: tA.threadId,
      retractedAt: "2026-12-23T00:00:00.000Z",
    });
    assert.equal(livedNow.metPeopleKeys(tA.threadId).size, 0, "prior-life meetings clamped at life epoch");
    assert.equal(livedNow.doneDoingKeys(tA.threadId).size, 0, "prior-life doings clamped at life epoch");
  } finally {
    db.close();
    experience.close();
    livedNow.close();
    worldStore.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("only curated pursuits record making doing-firsts, and listRecentPlaceStays collapses awake stays with indexed epoch-clamped queries", () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "fibre-pursuits-stays-"));
  const dbPath = path.join(dir, "world.sqlite");
  const storage = installedWorldStateStorage(dbPath);
  const worldStore = openWorldStore(storage);
  const livedNow = openLivedNowStore(storage);
  const db = new DatabaseSync(dbPath);

  try {
    const tA = seedThread(worldStore, "thr_ps_a", "Surafel");
    const workshop = livedNow.admitPublicPlace({
      venueIdentity: "fixture:ps-workshop",
      displayName: "Roadside Workshop",
      streetAddress: "4 Gulele Rd",
      locality: "Addis Ababa",
      country: "Ethiopia",
      countryCode: "ET",
      lat: 9.05,
      long: 38.74,
      timeZone: "Africa/Addis_Ababa",
      evidenceRef: "https://example.org/ps-workshop",
      affordances: ["Chat with neighbours", "Repair a vehicle"],
    });
    livedNow.setPublicPlaceDiscovery({
      placeRef: workshop.ref,
      discovery: {
        listed: false,
        description: "Small roadside mechanics and metalwork row.",
        lastRecommendedAt: "2026-12-22",
        pursuits: ["Repair a vehicle"],
      },
    });
    assert.throws(
      () => livedNow.setPublicPlaceDiscovery({
        placeRef: workshop.ref,
        discovery: { listed: false, description: "Bad pursuit.", lastRecommendedAt: "2026-12-22", pursuits: ["Fly a plane"] },
      }),
      /not one of this place's affordances/u,
    );

    const busStop = livedNow.admitPublicPlace({
      venueIdentity: "fixture:ps-bus",
      displayName: "Main Road Minibus Stop",
      streetAddress: "1 Gulele Rd",
      locality: "Addis Ababa",
      country: "Ethiopia",
      countryCode: "ET",
      lat: 9.051,
      long: 38.741,
      timeZone: "Africa/Addis_Ababa",
      evidenceRef: "https://example.org/ps-bus",
      affordances: ["Catch a minibus"],
    });
    livedNow.setPublicPlaceDiscovery({
      placeRef: busStop.ref,
      discovery: { listed: false, description: "Busy minibus stop.", lastRecommendedAt: "2026-12-22", pursuits: [] },
    });

    // Everyday doings on curated venues do NOT record making firsts; pursuits DO.
    enactAt(livedNow, tA, busStop.ref, {
      startAt: "2026-12-22T08:00:00.000Z",
      endAt: "2026-12-22T08:30:00.000Z",
      activity: "Catching a minibus.",
      doing: "Catch a minibus",
    });
    assert.equal(livedNow.doneDoingKeys(tA.threadId).size, 0, "everyday transit activity does not record a doing first");

    // Two consecutive awake stops at workshop collapse into one stay; first is everyday, second is a pursuit.
    enactAt(livedNow, tA, workshop.ref, {
      startAt: "2026-12-22T09:00:00.000Z",
      endAt: "2026-12-22T10:00:00.000Z",
      activity: "Chatting outside.",
      doing: "Chat with neighbours",
    });
    assert.equal(livedNow.doneDoingKeys(tA.threadId).size, 0, "everyday chatting at workshop does not record a doing first");

    enactAt(livedNow, tA, workshop.ref, {
      startAt: "2026-12-22T10:00:00.000Z",
      endAt: "2026-12-22T12:00:00.000Z",
      activity: "Helping fix an alternator.",
      doing: "Repair a vehicle",
    });
    assert.deepEqual([...livedNow.doneDoingKeys(tA.threadId)], [doingKey("Repair a vehicle")],
      "curated pursuit records doing first");

    // Asleep situation is excluded from awake place stays.
    const sleepPlanId = livedPlanId({ subjectThreadId: tA.threadId, kind: "personal", authoredAt: "2026-12-22T22:00:00.000Z" });
    livedNow.recordPlan({
      planId: sleepPlanId,
      kind: "personal",
      subjectThreadId: tA.threadId,
      owner: { partyId: tA.threadId, kind: "thread" },
      authoredAt: "2026-12-22T22:00:00.000Z",
      horizonStart: "2026-12-22T22:00:00.000Z",
      horizonEnd: "2026-12-23T06:00:00.000Z",
      sourceReferences: [tA.provenance.lastEventId, workshop.ref],
      cognition: { provider: "fixture", modelId: "firsts-test", providerRequestId: null },
      stops: [{
        startAt: "2026-12-22T22:00:00.000Z",
        endAt: "2026-12-23T06:00:00.000Z",
        physicalPlaceRef: workshop.ref,
        mediatedContext: null,
        activity: "Sleeping.",
        outwardActivity: "sleeping",
        wakefulness: "asleep",
        purpose: "Rest.",
        companionRefs: [],
        travelFromPrevious: null,
      }],
    });
    livedNow.enactCurrentSituation({
      situationId: livedSituationId({ threadId: tA.threadId, at: "2026-12-22T22:00:00.000Z" }),
      threadId: tA.threadId,
      establishedAt: "2026-12-22T22:00:00.000Z",
      observation: {
        phase: "at_place",
        location: { kind: "place", placeRef: workshop.ref },
        mediatedContext: null,
        activity: "Sleeping.",
        outwardActivity: "sleeping",
        wakefulness: "asleep",
        reason: "Rest.",
        participantRefs: [],
        evidenceRefs: [tA.provenance.lastEventId, workshop.ref],
      },
    });

    const stays = livedNow.listRecentPlaceStays(tA.threadId, {
      since: "2026-12-22T00:00:00.000Z",
      before: "2026-12-23T06:00:00.000Z",
    });
    assert.equal(stays.length, 2, "busStop (1 stay) + two consecutive workshop stops collapsed (1 stay); asleep excluded");
    assert.equal(stays[0].placeRef, busStop.ref);
    assert.equal(stays[1].placeRef, workshop.ref);
    assert.equal(stays[1].situationIds.length, 2);
    assert.equal(stays[1].startAt, "2026-12-22T09:00:00.000Z");
    assert.equal(stays[1].endAt, "2026-12-22T22:00:00.000Z");

    const stayPlan = db.prepare(`
      EXPLAIN QUERY PLAN
      SELECT situation_id,thread_id,established_at,record_json,record_digest
      FROM current_situation_records
      WHERE thread_id=? AND established_at>=? AND established_at<=?
      ORDER BY established_at DESC,situation_id DESC LIMIT 64
    `).all(tA.threadId, "2026-12-22T00:00:00.000Z", "2026-12-23T06:00:00.000Z").map((r) => r.detail).join(" | ");
    assert.doesNotMatch(stayPlan, /\bSCAN\b/u);
    assert.doesNotMatch(stayPlan, /TEMP B-TREE/u);

    // Re-genesis epoch clamps stays cleanly.
    retractThreadForPilotReGenesis({ storage, threadId: tA.threadId, retractedAt: "2026-12-23T06:00:01.000Z" });
    assert.equal(
      livedNow.listRecentPlaceStays(tA.threadId, { since: "2026-12-22T00:00:00.000Z", before: "2026-12-23T12:00:00.000Z" }).length,
      0,
      "prior-life stays are clamped at life epoch",
    );
  } finally {
    db.close();
    livedNow.close();
    worldStore.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
