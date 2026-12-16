import assert from "node:assert/strict";
import test from "node:test";

import {
  parseArgs as parseRepairArgs,
  progressLine,
} from "./repair-thread.mjs";
import { parseArgs as parseVisualRecoverArgs } from "./recover-thread-visual.mjs";

test("thread:repair CLI parser validates environment, thread id, optional key, and progress formatting", () => {
  assert.deepEqual(
    parseRepairArgs(["--env", "staging", "--thread-id", "thr_kaleb", "--key", "rep_1", "--no-follow"]),
    { environment: "staging", threadId: "thr_kaleb", repairKey: "rep_1", follow: false },
  );
  assert.deepEqual(
    parseRepairArgs(["--env", "production", "--thread-id", "thr_kaleb"]),
    { environment: "production", threadId: "thr_kaleb", repairKey: null, follow: true },
  );
  assert.throws(() => parseRepairArgs(["--env", "dev", "--thread-id", "thr_kaleb"]), /staging or production/u);
  assert.throws(() => parseRepairArgs(["--env", "staging"]), /--thread-id/u);
  assert.throws(() => parseRepairArgs(["--env", "staging", "--thread-id", "thr_kaleb", "--bogus"]), /unsupported argument/u);

  assert.equal(progressLine({ findings: [] }), "REPAIR COMPLETE all diagnosed invariants healthy");
  assert.match(
    progressLine({ findings: [{ code: "PORTRAIT_MISSING", state: "repairable", visualState: "queued" }] }),
    /REPAIR PROGRESS PORTRAIT_MISSING\(queued\)/u,
  );
});

test("thread:visual:recover CLI parser requires explicit environment, thread id, and recovery key", () => {
  assert.deepEqual(
    parseVisualRecoverArgs(["--env", "staging", "--thread-id", "thr_kaleb", "--key", "rec_1"]),
    { environment: "staging", threadId: "thr_kaleb", recoveryKey: "rec_1" },
  );
  assert.throws(
    () => parseVisualRecoverArgs(["--env", "staging", "--thread-id", "thr_kaleb"]),
    /--key/u,
  );
  assert.throws(
    () => parseVisualRecoverArgs(["--env", "local", "--thread-id", "thr_kaleb", "--key", "rec_1"]),
    /staging or production/u,
  );
});
