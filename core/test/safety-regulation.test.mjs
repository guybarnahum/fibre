import assert from "node:assert/strict";
import test from "node:test";
import { evaluateIntrinsicRegulation } from "../src/intrinsic-regulation.mjs";
import { URGE_FAMILY_BY_NAME } from "../src/inherited-urges.mjs";
import { DEFAULT_ORGANISM_POLICY } from "../src/organism-policy.mjs";

// Exploration-and-caution design, E2: the same hurt, felt where the Thread is,
// eased the way its own inheritance eases it.
const policy = { ...DEFAULT_ORGANISM_POLICY };
const locus = (variantId) => {
  const family = URGE_FAMILY_BY_NAME.get("safety_threat");
  const variant = family.variants.find((item) => item.variantId === variantId);
  return { family: family.family, kind: family.kind, orientation: variant.orientation, positions: variant.positions };
};
const felt = (variantId, safety) => evaluateIntrinsicRegulation({ organismPolicy: policy, urgeProjection: [locus(variantId)],
  perceptFrame: { asOf: "2026-12-24T18:00:00.000Z", evidenceRefs: ["live:hurt_1"], safety: { threat: 0.8, evidenceRefs: ["live:hurt_1"], ...safety } } })
  .drives.find((item) => item.family === "safety_threat" && item.targetRef === "self:safety");

test("the same threat, a warm home and a cold one: a Body that seeks shelter is eased at home only as far as it is close to who is there", () => {
  const warm = felt("safety_threat_02", { atHome: true, homeBond: 1, distance: 1 });
  const cold = felt("safety_threat_02", { atHome: true, homeBond: 0.2, distance: 1 });
  const out = felt("safety_threat_02", { atHome: false, homeBond: 0, distance: 1 });
  assert.equal(warm.pressure, 0, "a warm home is a refuge");
  assert.ok(cold.pressure > warm.pressure && out.pressure > cold.pressure, `${warm.pressure} < ${cold.pressure} < ${out.pressure}`);
  assert.equal(warm.attained, true, "the relief of being home is felt");
  assert.equal(out.attained, false);
  assert.equal(warm.easedBy, "shelter");
});

test("each inheritance eases it its own way: a known helper near, or distance from where it happened", () => {
  const helped = felt("safety_threat_03", { atHome: false, helperBond: 0.9, distance: 0 });
  const alone = felt("safety_threat_03", { atHome: false, helperBond: 0, distance: 1 });
  assert.ok(helped.pressure < alone.pressure, "help from a known person eases it; mere distance does not");
  const away = felt("safety_threat_01", { atHome: false, distance: 1 });
  const there = felt("safety_threat_01", { atHome: true, homeBond: 1, distance: 0 });
  assert.ok(away.pressure < there.pressure, "a Body that keeps its distance is eased by being away, not by home");
});

test("no threat, no drive: an unhurt life feels nothing here", () => {
  const frame = evaluateIntrinsicRegulation({ organismPolicy: policy, urgeProjection: [locus("safety_threat_02")],
    perceptFrame: { asOf: "2026-12-24T18:00:00.000Z", evidenceRefs: ["x"] } });
  assert.equal(frame.drives.some((item) => item.targetRef === "self:safety"), false);
});
