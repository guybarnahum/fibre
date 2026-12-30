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

test("livedOutLevel memoizes listRecentPlaceStays and outInTheWorld place lookups on BodyReadCache across repeat and +1 ms frames", async () => {
  const { createBodyReadCache, invalidateBodyReadCache } = await import("../src/body-read-cache.mjs");
  const { experiencePotentialAt } = await import("../src/experience-potential.mjs");
  let stayCalls = 0;
  let placeCalls = 0;
  const countingNow = {
    listRecentPlaceStays: (threadId, opts) => {
      stayCalls += 1;
      return livedNowStore.listRecentPlaceStays(threadId, opts);
    },
    getWorldPlace: (threadId, ref) => {
      placeCalls += 1;
      return livedNowStore.getWorldPlace(threadId, ref);
    },
  };
  const expStore = {
    listLivedExperiences: () => [{ situationId: "c1", occurredAt: hoursAgo(5), feltIntensity: 0.7 }],
  };
  const cache = createBodyReadCache();

  // Flight Plan 168 h read populates cache.placeStays; subsequent 72 h livedOutLevel reuses it with 0 extra stay reads!
  experiencePotentialAt({ threadId: "thr_x", livedNowStore: countingNow, experienceStore: expStore, placeRefs: ["wpl_cafe"], at, readCache: cache });
  assert.equal(stayCalls, 1);

  const first = livedOutLevel({ livedNowStore: countingNow, experienceStore: expStore, threadId: "thr_x", at, readCache: cache });
  assert.equal(stayCalls, 1, "72 h livedOutLevel reuses cached 168 h Flight Plan stays");
  assert.equal(placeCalls, 3, "each distinct place checked once");

  const second = livedOutLevel({ livedNowStore: countingNow, experienceStore: expStore, threadId: "thr_x", at, readCache: cache });
  assert.equal(second, first);
  assert.equal(stayCalls, 1);
  assert.equal(placeCalls, 3, "placeOut memoized on BodyReadCache");

  // Across a +1 ms post-occasion shift, unchanged stays and places stay cached.
  const afterAt = new Date(Date.parse(at) + 1).toISOString();
  invalidateBodyReadCache(cache, { regard: true, reuseUnchangedFrom: { from: at, to: afterAt } });
  livedOutLevel({ livedNowStore: countingNow, experienceStore: expStore, threadId: "thr_x", at: afterAt, readCache: cache });
  assert.equal(stayCalls, 1, "stays reused across +1 ms shift");
  assert.equal(placeCalls, 3, "placeOut reused across +1 ms shift");
});
