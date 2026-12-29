import assert from "node:assert/strict";
import test from "node:test";
import { experiencePotentialAt, potentialFor } from "../src/experience-potential.mjs";

// Where the fish are (E4c): a place where its stays have often brought it
// something new keeps its pull; one where nothing new came loses it; a spot
// never tried is judged by what the World knows of it.
const at = "2026-12-24T18:00:00.000Z";
const hoursAgo = (h) => new Date(Date.parse(at) - h * 3_600_000).toISOString();
const stay = (placeRef, fromH, toH) => ({ placeRef, startAt: hoursAgo(fromH), endAt: hoursAgo(toH), situationIds: ["sit"] });
const livedNowStore = { listRecentPlaceStays: () => [
  stay("wpl_cafe", 70, 68), stay("wpl_market", 60, 58), stay("wpl_cafe", 46, 44), stay("wpl_market", 34, 32),
  stay("wpl_cafe", 22, 20), stay("wpl_market", 10, 8),
] };
const experienceStore = {
  listEngagementReadings: () => [
    { reading: "new", sourceKind: "turn", at: hoursAgo(69) },
    { reading: "some_new", sourceKind: "occasion_with_people", at: hoursAgo(45) },
    { reading: "new", sourceKind: "turn", at: hoursAgo(21) },
    { reading: "nothing_new", sourceKind: "occasion", at: hoursAgo(9) },
    { reading: "new", sourceKind: "reflection", at: hoursAgo(9) },
  ],
  listRecentFirstsByFlavour: () => ({ people: [{ kind: "person", at: hoursAgo(21) }], making: [], places: [], ideas: [], all: [] }),
};
const couldBring = new Map([["wpl_cafe", ["people_there"]], ["wpl_market", ["people_there"]], ["wpl_far", ["never_been"]]]);
const potential = experiencePotentialAt({ threadId: "thr_x", livedNowStore, experienceStore, at, couldBring,
  placeRefs: ["wpl_cafe", "wpl_market", "wpl_far", "place.home"] });

test("a place where new experience has often come its way keeps its pull; a quiet one loses it", () => {
  const cafe = potential.get("wpl_cafe"), market = potential.get("wpl_market");
  assert.ok(cafe.people >= 0.5 && cafe.stays > 1, JSON.stringify(cafe));
  assert.ok(market.people < 0.15, `three quiet stays brought its pull below the prior: ${JSON.stringify(market)}`);
  assert.ok(market.ideas < 0.05 && cafe.ideas < 0.05, "a reflection is not tied to where it was thought");
});

test("a spot never tried is judged by what the World knows of it, and home by its quiet", () => {
  assert.equal(potential.get("wpl_far").places, 0.6);
  assert.equal(potential.get("wpl_far").stays, 0);
  assert.ok(potentialFor(potential.get("place.home"), "people") < 0.1);
  assert.ok(potentialFor(potential.get("wpl_far"), "people") === 0.3, "another flavour's chance counts at half");
  assert.equal(potentialFor(potential.get("wpl_far"), null), 0, "a sated Body feels no pull");
});

test("old catches fade, more slowly for a persistent Body", () => {
  const later = (persistence) => experiencePotentialAt({ threadId: "thr_x", livedNowStore: { listRecentPlaceStays: () => [stay("wpl_cafe", 160, 158)] },
    experienceStore: { listEngagementReadings: () => [{ reading: "new", sourceKind: "turn", at: hoursAgo(159) }] },
    at, couldBring: new Map(), placeRefs: ["wpl_cafe"], persistence }).get("wpl_cafe").people;
  const fresh = experiencePotentialAt({ threadId: "thr_x", livedNowStore: { listRecentPlaceStays: () => [stay("wpl_cafe", 3, 1)] },
    experienceStore: { listEngagementReadings: () => [{ reading: "new", sourceKind: "turn", at: hoursAgo(2) }] },
    at, couldBring: new Map(), placeRefs: ["wpl_cafe"] }).get("wpl_cafe").people;
  assert.ok(fresh > later(0), `${fresh} > ${later(0)}`);
  assert.ok(later(1) >= later(0));
});
