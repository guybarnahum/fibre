import assert from "node:assert/strict";
import test from "node:test";
import { evaluateIntrinsicRegulation } from "#core/src/intrinsic-regulation.mjs";
import { URGE_FAMILY_BY_NAME } from "#core/src/inherited-urges.mjs";
import { DEFAULT_ORGANISM_POLICY } from "#core/src/organism-policy.mjs";
import { feltSocialBody, liveTurnSocialBody } from "../src/interoceptive-cognition.mjs";

// What the world did to the Thread itself reaches its Mind in words (E2):
// shaken where nothing eases it, steadied where its own inheritance does.
const locus = (variantId) => {
  const family = URGE_FAMILY_BY_NAME.get("safety_threat");
  const variant = family.variants.find((item) => item.variantId === variantId);
  return { family: family.family, kind: family.kind, orientation: variant.orientation, positions: variant.positions };
};
const body = (safety) => feltSocialBody(evaluateIntrinsicRegulation({ organismPolicy: DEFAULT_ORGANISM_POLICY,
  urgeProjection: [locus("safety_threat_02")],
  perceptFrame: { asOf: "2026-12-24T18:00:00.000Z", evidenceRefs: ["live:hurt_1"],
    safety: { threat: 0.8, evidenceRefs: ["live:hurt_1"], ...safety } } }));

test("a Thread the world hurt feels unsafe away from home, and steadied at a home it is close to", () => {
  const away = body({ atHome: false, homeBond: 0, distance: 1 });
  const home = body({ atHome: true, homeBond: 1, distance: 1 });
  assert.ok(away.some((line) => /do not feel safe|still shaken/u.test(line)), away.join(" | "));
  assert.ok(!home.some((line) => /on edge|do not feel safe|still shaken/u.test(line)), home.join(" | "));
  assert.ok(home.includes("Being home with them steadies you."), home.join(" | "));
  const live = liveTurnSocialBody([...away, "You feel at ease with your place among these people.",
    "People value you more.", "Something new you came across has lifted you.", "Going further in what you know warms you."]);
  assert.ok(live.some((line) => /do not feel safe|still shaken/u.test(line)), "being unsafe outranks warmer lines in a live turn");
});
