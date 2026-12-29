import assert from "node:assert/strict";
import test from "node:test";
import { OTHER_FLAVOUR_SHARE, noveltyForBody } from "../src/exploration-flavour.mjs";
import { evaluateIntrinsicRegulation } from "../src/intrinsic-regulation.mjs";
import { URGE_FAMILY_BY_NAME } from "../src/inherited-urges.mjs";
import { DEFAULT_ORGANISM_POLICY } from "../src/organism-policy.mjs";

// Exploration-and-caution design, E1: what is new reaches each Body by its own flavour.
const locus = (orientation) => {
  const family = URGE_FAMILY_BY_NAME.get("exploration");
  const variant = family.variants.find((item) => item.orientation === orientation);
  return { family: family.family, kind: family.kind, orientation, positions: variant.positions };
};
const hunger = (orientation, noveltyByFlavour) => evaluateIntrinsicRegulation({ organismPolicy: DEFAULT_ORGANISM_POLICY,
  urgeProjection: [locus(orientation)],
  perceptFrame: { asOf: "2026-12-24T18:00:00.000Z", evidenceRefs: ["x"], exploration: { novelty: 0, noveltyByFlavour } } })
  .drives.find((item) => item.family === "exploration" && item.targetRef === "world:novelty");

test("a new street satisfies a Body born to explore places; to one born for ideas it is only half as new", () => {
  const streets = { places: 0.8, people: 0, ideas: 0, making: 0 };
  assert.equal(noveltyForBody(streets, "places"), 0.8);
  assert.equal(noveltyForBody(streets, "ideas"), 0.8 * OTHER_FLAVOUR_SHARE);
  assert.equal(noveltyForBody(streets, null), 0.8, "without inheritance every flavour alike");
  assert.equal(hunger("places", streets).attained, true, "the places-explorer's hunger is met");
  assert.equal(hunger("ideas", streets).attained, true, "half of it still lifts an ideas-explorer a little");
  const familiarWeek = { places: 0, people: 0.2, ideas: 0, making: 0 };
  assert.ok(hunger("places", familiarWeek).pressure > hunger("people", familiarWeek).pressure,
    "a week of talk with no new place leaves the places-explorer hungrier");
});
