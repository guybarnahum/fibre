import assert from "node:assert/strict";
import test from "node:test";
import { feltTowardPeople } from "../src/interoceptive-cognition.mjs";

// Being taken notice of warms as much as it satisfied the Body: a faint
// recognition (after inherited gains) is not felt (Gemini's adult audit, Dec 21).
const frame = (progressError) => ({ drives: [{ family: "standing", targetRef: "person:thr_yared", attained: true, progressError,
  pressure: 0, felt: true, status: 0, inheritedDirection: "recognition" }] });

test("recognition is felt only as strongly as it satisfied this Body", () => {
  assert.deepEqual(feltTowardPeople(frame(0.3)).get("thr_yared"), ["It warms you that they took notice of what you bring."]);
  assert.equal(feltTowardPeople(frame(0.1)).get("thr_yared"), undefined);
});
