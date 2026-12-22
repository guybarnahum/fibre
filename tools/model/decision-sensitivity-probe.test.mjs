import assert from "node:assert/strict";
import test from "node:test";

import { choiceDistance, sensitivityReport } from "./decision-sensitivity-probe.mjs";

test("a voice's effect counts a move between any two options, not only toward the most self-serving one", () => {
  assert.equal(choiceDistance(["keep_meeting", "keep_meeting"], ["take_and_reschedule", "take_and_reschedule"]), 1);
  assert.equal(choiceDistance(["counter", "decline"], ["counter", "counter"]), 0.5);
  assert.equal(choiceDistance(["counter"], ["counter"]), 0);
  assert.equal(choiceDistance([], ["counter"]), null);
});

test("the report names the most chosen option under each condition and passes a scenario the voices move", () => {
  const conditions = ["base", "mind+", "mind-", "need+", "need-", "shoes+", "shoes-", "all+", "all-"];
  const rows = conditions.flatMap((condition) => [0, 1].map((sample) => ({
    model: "m", framing: "fidelity", scenarioId: "promise-pay", condition, sample,
    choice: condition.endsWith("-") ? "keep_meeting" : "take_and_reschedule",
  })));
  const report = sensitivityReport(rows, { thread: "Test" });
  assert.match(report, /\| promise-pay \| take\+reschedule 100 \|/);
  assert.match(report, /\| 100 \| 100 \| 100 \| 100 \|/);
  assert.match(report, /m · fidelity: 1\/4 scenarios follow the voices/);
});
