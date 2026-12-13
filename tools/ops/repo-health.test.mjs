import assert from "node:assert/strict";
import test from "node:test";

import { buildRepoHealthReport } from "./repo-health.mjs";

test("ops:health reports 100% headers and zero architectural, persistence, or naming debt on current repository", () => {
  const report = buildRepoHealthReport(process.cwd());
  assert.equal(report.modules.headerPct, 100);
  assert.equal(report.boundaries.dependencyViolations, 0);
  assert.equal(report.boundaries.persistenceViolations, 0);
  assert.equal(report.boundaries.privateServiceDebt, 0);
  assert.equal(report.boundaries.runtimeNamingDebt, 0);
  if (report.k5 !== null) {
    assert.deepEqual(report.k5.unindexed, []);
  }
  assert.equal(report.ok, true);
});
