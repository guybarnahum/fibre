import assert from "node:assert/strict";
import test from "node:test";
import { evaluateIntrinsicRegulation } from "../src/intrinsic-regulation.mjs";
import { DEFAULT_ORGANISM_POLICY } from "../src/organism-policy.mjs";

test("a Body signal that rounds to nothing is 0, never -0", () => {
  const frame = evaluateIntrinsicRegulation({
    perceptFrame:{ asOf:"2027-01-01T12:00:00.000Z", evidenceRefs:["sit_now"],
      mood:{ level:-1e-9, baseline:0, evidenceRefs:["mood"] } },
    runtimeBaselines:{}, urgeProjection:null, organismPolicy:DEFAULT_ORGANISM_POLICY,
  });
  for (const drive of frame.drives) {
    for (const key of ["pressure", "urgency", "progressError", "predictionError"]) {
      assert.ok(!Object.is(drive[key], -0), `${drive.family} ${key} is -0`);
    }
  }
});
