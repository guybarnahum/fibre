import assert from "node:assert/strict";
import test from "node:test";
import { withoutFaults } from "../src/regulation-faults.mjs";

// A Body signal that is not a number never reaches a frame; it is named with
// what fed it (rehearsal regenesis-lived-day, Dec 24).
test("a drive that is not a number is left out and named with the drive's numbers and its percept slice", () => {
  const drives = [
    { family:"standing", targetRef:"self:standing", pressure:0, urgency:0, progressError:NaN, predictionError:0, attained:true },
    { family:"mood", targetRef:"self:mood", pressure:0.1, urgency:0.1, progressError:-0.1, predictionError:0 },
  ];
  const { drives:sound, faults } = withoutFaults(drives, { standing:{ self:{ gap:0.2, acts:4 } } });
  assert.deepEqual(sound.map((d) => d.family), ["mood"]);
  assert.equal(faults.length, 1);
  assert.deepEqual(faults[0].fields, ["progressError"]);
  assert.equal(faults[0].values.progressError, "NaN");
  assert.equal(faults[0].input, "standing");
  assert.match(faults[0].percept, /"gap":0.2/u, "the fault does not carry what fed the drive");
});
