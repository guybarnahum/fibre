import assert from "node:assert/strict";
import test from "node:test";
import { experiencePotentialAt, potentialFor } from "../src/experience-potential.mjs";
import { feltOnPlaces } from "../src/places-felt.mjs";

// Where the fish are (E4c): the fish are what it lived, by how much it moved
// its Body; new places and people not yet met are where to look. An old place
// full of life keeps its pull; one where little happened loses it.
const at = "2026-12-24T18:00:00.000Z";
const hoursAgo = (h) => new Date(Date.parse(at) - h * 3_600_000).toISOString();
const stay = (placeRef, id, fromH, toH) => ({ placeRef, startAt: hoursAgo(fromH), endAt: hoursAgo(toH), situationIds: [id] });
const livedNowStore = { listRecentPlaceStays: () => [
  stay("wpl_cafe", "s1", 70, 68), stay("place.home", "s2", 60, 50), stay("wpl_cafe", "s3", 46, 44),
  stay("place.home", "s4", 34, 26), stay("wpl_cafe", "s5", 22, 20), stay("place.home", "s6", 10, 2),
] };
const lived = [
  { situationId: "s1", occurredAt: hoursAgo(69), feltIntensity: 0.6 },
  { situationId: "s3", occurredAt: hoursAgo(45), feltIntensity: 0.4 },
  { situationId: "s3", occurredAt: hoursAgo(44.5), feltIntensity: null },
  { situationId: "s5", occurredAt: hoursAgo(21), feltIntensity: 0.7 },
  { situationId: "s4", occurredAt: hoursAgo(30), feltIntensity: 0.05 },
];
const experienceStore = { listLivedExperiences: () => lived };
const couldBring = new Map([["wpl_cafe", ["people_there"]], ["wpl_far", ["never_been"]]]);
const potential = experiencePotentialAt({ threadId: "thr_x", livedNowStore, experienceStore, at, couldBring,
  placeRefs: ["wpl_cafe", "place.home", "wpl_far"] });

test("an old place full of life keeps its pull, by what it lived there; where little happens loses it", () => {
  const cafe = potential.get("wpl_cafe"), home = potential.get("place.home");
  assert.ok(cafe.people >= 0.5 && cafe.places >= 0.4 && cafe.stays > 1, JSON.stringify(cafe));
  assert.ok(home.people < 0.1, JSON.stringify(home));
});

test("a spot never tried is judged by where to look; a sated Body feels no pull", () => {
  assert.equal(potential.get("wpl_far").places, 0.6);
  assert.equal(potential.get("wpl_far").stays, 0);
  assert.equal(potentialFor(potential.get("wpl_far"), "people"), 0.3, "another flavour's place to look counts at half");
  assert.equal(potentialFor(potential.get("wpl_far"), null), 0);
});

test("old life fades, more slowly for a persistent Body", () => {
  const one = (fromH, persistence = 0) => experiencePotentialAt({ threadId: "thr_x", at, persistence, placeRefs: ["wpl_cafe"],
    livedNowStore: { listRecentPlaceStays: () => [stay("wpl_cafe", "s", fromH, fromH - 2)] },
    experienceStore: { listLivedExperiences: () => [{ situationId: "s", occurredAt: hoursAgo(fromH - 1), feltIntensity: 0.8 }] } })
    .get("wpl_cafe");
  assert.ok(one(3).people > one(160).people);
  assert.ok(one(160, 1).people >= one(160, 0).people);
});

test("felt on the place: where much has happened lately, or a good chance where it has little to go on", () => {
  const hungry = { drives: [{ family: "exploration", targetRef: "world:novelty", pressure: 0.4, felt: true, inheritedDirection: "people" }] };
  const entry = (people, stays) => ({ places: 0.05, people, ideas: 0.05, making: 0.05, stays });
  const felt = feltOnPlaces(hungry, { places: ["a", "b", "c", "d"],
    potential: new Map([["a", entry(0.7, 0.8)], ["b", entry(0.6, 0)], ["c", entry(0.3, 0)], ["d", entry(0.02, 4)]]) });
  assert.match(felt.get("a"), /A good deal has happened for you there lately/u);
  assert.match(felt.get("b"), /good chance/u);
  assert.equal(felt.has("c"), false, "a merely lively place is not singled out");
  assert.equal(felt.has("d"), false);
});

test("what it lived is read back by time from the World's own record", async () => {
  const { mkdtempSync, rmSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { DatabaseSync } = await import("node:sqlite");
  const { installedWorldStateStorage } = await import("./support/world-state-storage-fixture.mjs");
  const { openLivedExperienceStore } = await import("../src/lived-experience-store.mjs");
  const dir = mkdtempSync(join(tmpdir(), "fibre-lived-experiences-"));
  try {
    const store = openLivedExperienceStore(installedWorldStateStorage(join(dir, "world.sqlite")));
    assert.deepEqual([...store.listLivedExperiences("thr_x", { since: hoursAgo(168), until: at })], []);
    store.close();
    const db = new DatabaseSync(join(dir, "world.sqlite"));
    const plan = db.prepare("EXPLAIN QUERY PLAN SELECT situation_id,occurred_at,felt_intensity FROM thread_encounter_experiences WHERE thread_id=? AND occurred_at>=? AND occurred_at<=? ORDER BY occurred_at DESC LIMIT 9")
      .all("thr_x", hoursAgo(168), at).map((row) => row.detail).join(" ");
    db.close();
    assert.match(plan, /COVERING INDEX idx_thread_encounter_experiences_time/u, plan);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("a known place is felt by what was lived there, never by a chance of the new", () => {
  const hungry = { drives: [{ family: "exploration", targetRef: "world:novelty", pressure: 0.4, felt: true, inheritedDirection: "people" }] };
  const known = { places: 0.4, people: 0.4, ideas: 0.4, making: 0.4, stays: 2 };
  assert.equal(feltOnPlaces(hungry, { places: ["k"], potential: new Map([["k", known]]) }).has("k"), false);
});

test("feltOnPlaces caps unlearned chance cues to the top 3 ranked by potential, active programme, and public liveliness while keeping learned places uncapped", () => {
  const hungry = { drives: [{ family: "exploration", targetRef: "world:novelty", pressure: 0.5, felt: true, inheritedDirection: "people" }] };
  const unlearned = (people) => ({ places: 0.05, people, ideas: 0.05, making: 0.05, stays: 0 });
  const learned = (people) => ({ places: 0.05, people, ideas: 0.05, making: 0.05, stays: 1.5 });
  const potential = new Map([
    ["learned_1", learned(0.75)],
    ["learned_2", learned(0.65)],
    ["p_quiet_1", unlearned(0.6)],
    ["p_quiet_2", unlearned(0.6)],
    ["p_program", unlearned(0.6)],
    ["p_lively_hi", unlearned(0.6)],
    ["p_lively_mid", unlearned(0.6)],
    ["p_quiet_3", unlearned(0.6)],
  ]);
  const couldBring = new Map([
    ["p_program", ["people_not_met", "on_today"]],
    ["p_lively_hi", ["people_not_met"]],
    ["p_lively_mid", ["people_not_met"]],
    ["p_quiet_1", ["people_not_met"]],
  ]);
  const liveliness = new Map([
    ["p_lively_hi", { visits: 6, visitors: 3, presentNow: 1, regulars: 2, score: 0.92 }],
    ["p_lively_mid", { visits: 2, visitors: 1, presentNow: 0, regulars: 2, score: 0.63 }],
    ["p_quiet_1", { visits: 0, visitors: 0, presentNow: 0, regulars: 0, score: 0 }],
  ]);

  const felt = feltOnPlaces(hungry, {
    places: [...potential.keys()],
    couldBring,
    potential,
    liveliness,
  });

  // Both learned places stay felt (uncapped).
  assert.match(felt.get("learned_1"), /A good deal has happened/u);
  assert.match(felt.get("learned_2"), /A good deal has happened/u);

  // Only top 3 of the 6 unlearned places get CHANCE_VALUE: p_program (on_today), p_lively_hi, p_lively_mid.
  const chanceRefs = [...felt.entries()].filter(([, line]) => /good chance/u.test(line)).map(([ref]) => ref);
  assert.deepEqual(chanceRefs.sort(), ["p_lively_hi", "p_lively_mid", "p_program"]);
});

test("publicVenueLiveliness returns strictly anonymous aggregate counts for public venues only, uses indexes, and caches on BodyReadCache", async () => {
  const { mkdtempSync, readFileSync, rmSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { DatabaseSync } = await import("node:sqlite");
  const { installedWorldStateStorage } = await import("./support/world-state-storage-fixture.mjs");
  const { openWorldStore } = await import("../src/persistence.mjs");
  const { openLivedNowStore } = await import("../src/lived-now-store.mjs");
  const { livedPlanId, livedSituationId } = await import("../src/lived-now.mjs");
  const { createBodyReadCache } = await import("../src/body-read-cache.mjs");
  const { SYNTHETIC_THREAD_ROSTER } = await import("../../../tools/test-infra/synthetic-threads.mjs");

  const dir = mkdtempSync(join(tmpdir(), "fibre-venue-liveliness-"));
  const dbPath = join(dir, "world.sqlite");
  const storage = installedWorldStateStorage(dbPath);
  const world = openWorldStore(storage);
  const livedNow = openLivedNowStore(storage);
  const mina = JSON.parse(readFileSync(new URL("../../../fixtures/threads/mina.thread.json", import.meta.url), "utf8"));
  try {
    const seed = (id, name) => {
      const t = structuredClone(mina);
      t.threadId = id;
      t.identity.name = name;
      t.provenance.lastEventId = `evt_${id}`;
      world.seedThread(t);
      return world.getThread(id);
    };
    const tA = seed("thr_live_a", SYNTHETIC_THREAD_ROSTER[0].name);
    const tB = seed("thr_live_b", SYNTHETIC_THREAD_ROSTER[1].name);
    const cafe = livedNow.admitPublicPlace({
      venueIdentity: "fixture:lively-cafe", displayName: "Lively Cafe", streetAddress: "1 Bole",
      locality: "Addis Ababa", country: "Ethiopia", countryCode: "ET", lat: 9.01, long: 38.75,
      timeZone: "Africa/Addis_Ababa", evidenceRef: "https://example.org/lively-cafe", affordances: ["Conversation"],
    });
    const quiet = livedNow.admitPublicPlace({
      venueIdentity: "fixture:quiet-hall", displayName: "Quiet Hall", streetAddress: "2 Bole",
      locality: "Addis Ababa", country: "Ethiopia", countryCode: "ET", lat: 9.02, long: 38.76,
      timeZone: "Africa/Addis_Ababa", evidenceRef: "https://example.org/quiet-hall", affordances: ["Reading"],
    });
    livedNow.admitWorldPerson({
      personId: "person_pl_lively_barista",
      scopeRef: cafe.physicalVenue.ref,
      visibility: "public",
      ownerThreadId: null,
      hereRef: cafe.physicalVenue.ref,
      displayName: "Tigist",
      role: "barista",
      presenceWindows: [{ days: [0, 1, 2, 3, 4, 5, 6], from: "07:00", to: "20:00" }],
      sourceReferences: [cafe.ref],
      recordedAt: "2026-12-22T06:00:00.000Z",
    });
    const visit = (thread, placeRef, startAt, endAt) => {
      livedNow.recordPlan({
        planId: livedPlanId({ subjectThreadId: thread.threadId, kind: "personal", authoredAt: startAt }),
        kind: "personal", subjectThreadId: thread.threadId, owner: { partyId: thread.threadId, kind: "thread" },
        authoredAt: startAt, horizonStart: startAt, horizonEnd: endAt,
        stops: [{ startAt, endAt, physicalPlaceRef: placeRef, mediatedContext: null, activity: "Coffee.",
          outwardActivity: "having coffee", wakefulness: "awake", purpose: "Coffee.", companionRefs: [], travelFromPrevious: null }],
        sourceReferences: [thread.provenance.lastEventId, placeRef],
        cognition: { provider: "fixture", modelId: "fixture", providerRequestId: null },
      });
      livedNow.enactCurrentSituation({
        threadId: thread.threadId,
        situationId: livedSituationId({ threadId: thread.threadId, at: startAt }),
        establishedAt: startAt,
        observation: { phase: "at_place", location: { kind: "place", placeRef }, mediatedContext: null,
          activity: "Coffee.", outwardActivity: "having coffee", wakefulness: "awake", reason: "Coffee.",
          participantRefs: [], evidenceRefs: [thread.provenance.lastEventId, placeRef] },
      });
    };
    visit(tA, cafe.ref, "2026-12-22T09:00:00.000Z", "2026-12-22T12:00:00.000Z");
    visit(tB, cafe.ref, "2026-12-22T10:00:00.000Z", "2026-12-22T12:00:00.000Z");

    const cache = createBodyReadCache();
    const res = livedNow.publicVenueLiveliness({
      placeRefs: [cafe.ref, quiet.ref, "per:private-home"],
      since: "2026-12-19T11:00:00.000Z",
      until: "2026-12-22T11:00:00.000Z",
      cache,
    });
    assert.equal(res.has("per:private-home"), false, "private places are never returned");
    assert.deepEqual(Object.keys(res.get(cafe.ref)).sort(), ["presentNow", "regulars", "score", "visitors", "visits"],
      "strictly anonymous aggregate counts only — no Thread IDs or names");
    assert.equal(res.get(cafe.ref).visits, 2);
    assert.equal(res.get(cafe.ref).visitors, 2);
    assert.equal(res.get(cafe.ref).presentNow, 2);
    assert.equal(res.get(cafe.ref).regulars, 1);
    assert.ok(res.get(cafe.ref).score > res.get(quiet.ref).score && res.get(quiet.ref).score === 0);
    assert.equal(cache.venueLiveliness.size, 1, "recent aggregate cached on BodyReadCache.venueLiveliness");

    // Verify all queries use indexes (no full table scan on current_situation_records or world_people).
    const db = new DatabaseSync(dbPath, { readOnly: true });
    try {
      const recentPlan = db.prepare(`EXPLAIN QUERY PLAN
        SELECT thread_id, record_json FROM current_situation_records
        WHERE established_at >= ? AND established_at <= ? ORDER BY established_at DESC LIMIT 256`)
        .all("2026-12-19T11:00:00.000Z", "2026-12-22T11:00:00.000Z").map((r) => r.detail).join(" ");
      assert.match(recentPlan, /USING INDEX idx_current_situations_recent/u, recentPlan);
      const frontierPlan = db.prepare(`EXPLAIN QUERY PLAN
        SELECT place_ref, COUNT(*) AS n FROM current_situation_frontier
        WHERE place_ref IN (SELECT value FROM json_each(?)) AND wakefulness = 'awake' GROUP BY place_ref`)
        .all(JSON.stringify([cafe.ref])).map((r) => r.detail).join(" ");
      assert.match(frontierPlan, /USING INDEX idx_current_frontier_place/u, frontierPlan);
      const peoplePlan = db.prepare(`EXPLAIN QUERY PLAN
        SELECT here_ref, COUNT(*) AS n FROM world_people
        WHERE here_ref IN (SELECT value FROM json_each(?)) AND visibility = 'public' GROUP BY here_ref`)
        .all(JSON.stringify([cafe.physicalVenue.ref])).map((r) => r.detail).join(" ");
      assert.match(peoplePlan, /USING INDEX idx_world_people_here/u, peoplePlan);
    } finally { db.close(); }
  } finally {
    livedNow.close();
    world.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
