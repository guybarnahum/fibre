import assert from "node:assert/strict";
import test from "node:test";
import { livedOutLevel } from "../src/lived-out.mjs";
import { evaluateIntrinsicRegulation } from "#core/src/intrinsic-regulation.mjs";
import { DEFAULT_ORGANISM_POLICY } from "#core/src/organism-policy.mjs";

// The pull outward is eased by life lived out in the world, by its own Body's
// measure (Article XIV): never by whether it was new, and never by life at
// home, which eases closeness and shelter instead.
const at = "2026-12-24T18:00:00.000Z";
const hoursAgo = (h) => new Date(Date.parse(at) - h * 3_600_000).toISOString();
const places = {
  "wpl_cafe": { physicalVenue: { ref: "venue_cafe" } },
  "place.home": { ownerThreadId: "thr_x" },
  "place.friend": { ownerThreadId: "thr_friend" },
};
const livedNowStore = {
  listRecentPlaceStays: () => [
    { placeRef: "place.home", startAt: hoursAgo(10), endAt: hoursAgo(6), situationIds: ["h1"] },
    { placeRef: "wpl_cafe", startAt: hoursAgo(6), endAt: hoursAgo(4), situationIds: ["c1"] },
    { placeRef: "place.friend", startAt: hoursAgo(4), endAt: hoursAgo(2), situationIds: ["f1"] },
  ],
  getWorldPlace: (threadId, ref) => places[ref] ?? null,
};
const level = (lived) => livedOutLevel({ livedNowStore, threadId: "thr_x", at,
  experienceStore: { listLivedExperiences: () => lived } });

test("what was lived out in the world eases the pull outward; a full evening at home does not", () => {
  const atHome = level([{ situationId: "h1", occurredAt: hoursAgo(8), feltIntensity: 0.9 }, { situationId: "h1", occurredAt: hoursAgo(7), feltIntensity: 0.9 }]);
  const out = level([{ situationId: "c1", occurredAt: hoursAgo(5), feltIntensity: 0.7 }, { situationId: "f1", occurredAt: hoursAgo(3), feltIntensity: 0.6 }]);
  assert.equal(atHome, 0, "a warm home never holds the pull outward back");
  assert.ok(out > 0.5, `${out}`);
  const frame = (lived) => evaluateIntrinsicRegulation({ organismPolicy: DEFAULT_ORGANISM_POLICY,
    perceptFrame: { asOf: at, evidenceRefs: ["x"], exploration: { lived } } })
    .drives.find((item) => item.targetRef === "world:novelty");
  assert.ok(frame(atHome).pressure > 0 && !frame(atHome).attained, "with little lived out, the Body is hungry");
  assert.ok(frame(out).attained, "a full day out answers it");
});

test("where the World cannot tell where it has been, it says nothing", () => {
  assert.equal(livedOutLevel({ livedNowStore: {}, experienceStore: {}, threadId: "thr_x", at }), undefined);
});
