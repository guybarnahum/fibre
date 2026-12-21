import assert from "node:assert/strict";
import test from "node:test";
import { evaluateIntrinsicRegulation } from "../src/intrinsic-regulation.mjs";
import { DEFAULT_ORGANISM_POLICY, normalizeOrganismPolicy } from "../src/organism-policy.mjs";

// Proposed (ADR-0053, Dec 21), off by default: what satisfies an urge is felt
// as strongly as its inherited gain makes it, as a pressure already is.
const explorer = (gain) => [{ family: "exploration", kind: "directional", orientation: "places", positions: { feltThreshold: 0, gain, persistence: 0 } }];
const lift = (policy, gain) => evaluateIntrinsicRegulation({ perceptFrame: { asOf: "2001-01-01T12:00:00.000Z", evidenceRefs: ["ep"], exploration: { novelty: 1 } },
  urgeProjection: explorer(gain), organismPolicy: policy }).drives.find((d) => d.family === "exploration" && d.targetRef === "world:novelty");

test("off (the World today): something new satisfies every Body alike", () => {
  assert.equal(lift(DEFAULT_ORGANISM_POLICY, 0.9).progressError, lift(DEFAULT_ORGANISM_POLICY, -0.9).progressError);
});

test("on: a Body inherited to seek the new is lit up more by it", () => {
  const on = normalizeOrganismPolicy({ ...DEFAULT_ORGANISM_POLICY, satisfactionByGain: true });
  const seeker = lift(on, 0.9), settled = lift(on, -0.9);
  assert.ok(seeker.attained && settled.attained);
  assert.ok(seeker.progressError > lift(DEFAULT_ORGANISM_POLICY, 0.9).progressError);
  assert.ok(settled.progressError < lift(DEFAULT_ORGANISM_POLICY, -0.9).progressError);
  assert.ok(seeker.progressError <= 1);
  assert.throws(() => normalizeOrganismPolicy({ ...DEFAULT_ORGANISM_POLICY, satisfactionByGain: "yes" }), /satisfactionByGain must be boolean/u);
});

test("on: good news is told as it was felt, so a lift damped to nothing is not told", () => {
  const on = normalizeOrganismPolicy({ ...DEFAULT_ORGANISM_POLICY, satisfactionByGain: true });
  const share = (policy, gain) => evaluateIntrinsicRegulation({ perceptFrame: { asOf: "2001-01-01T12:00:00.000Z", evidenceRefs: ["ep"], exploration: { novelty: 0.6 } },
    urgeProjection: explorer(gain), organismPolicy: policy }).drives.find((d) => d.targetRef === "self:share");
  assert.ok(share(on, -0.9).pressure < share(DEFAULT_ORGANISM_POLICY, -0.9).pressure, "a damped lift was told as loudly");
  assert.ok(share(on, 0.9).pressure >= share(DEFAULT_ORGANISM_POLICY, 0.9).pressure);
  assert.equal(share(DEFAULT_ORGANISM_POLICY, -0.9).pressure, share(DEFAULT_ORGANISM_POLICY, 0.9).pressure, "off changed");
});
