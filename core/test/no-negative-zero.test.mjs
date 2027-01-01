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

test("a drive carrying -0 reaches the frame as 0, not as a fault and not as -0", async () => {
  const { withoutFaults } = await import("../src/regulation-faults.mjs");
  const { drives, faults } = withoutFaults([{ family:"mood", targetRef:"self:mood", pressure:0, urgency:0, progressError:-0, predictionError:0 }], {});
  assert.equal(faults.length, 0);
  assert.ok(Object.is(drives[0].progressError, 0));
});
