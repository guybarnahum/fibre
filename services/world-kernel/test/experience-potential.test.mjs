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
