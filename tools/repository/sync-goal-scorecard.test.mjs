import assert from "node:assert/strict";
import test from "node:test";

import { BASELINE_GOAL_SCORECARD } from "#apps/admin-dashboard/goal-scorecard-model.mjs";
import {
  expectedGoalScorecardProjections,
  parseGoalTreeScorecardMarkdown,
} from "./sync-goal-scorecard.mjs";

test("committed goal-tree scorecard JSON and Admin data module match canonical Markdown", () => {
  const projections = expectedGoalScorecardProjections();
  assert.equal(projections.length, 2);
  for (const item of projections) {
    assert.equal(
      item.actual,
      item.expected,
      `${item.path} drifted from docs/validation/goal-tree-scorecard.md; run npm run scorecard:sync`,
    );
  }
  assert.equal(BASELINE_GOAL_SCORECARD.asOf, "2026-12-14");
  assert.equal(BASELINE_GOAL_SCORECARD.leaves.length, 15);
  assert.match(
    BASELINE_GOAL_SCORECARD.leaves.find((leaf) => leaf.id === "G2.1")?.name ?? "",
    /Liability, solvency & conduct/u,
    "Admin scorecard must reflect canonical ADR-0048 text rather than a frozen copy",
  );
  assert.match(
    BASELINE_GOAL_SCORECARD.leaves.find((leaf) => leaf.id === "G5.1")?.formula ?? "",
    /\|ρ\|/u,
    "pipes inside backticks must not break Markdown table parsing",
  );
});

test("scorecard parser preserves structural, rehearsal (R), and falsified flags", () => {
  const sample = [
    "---",
    "id: sample-scorecard",
    "status: accepted",
    "last-reviewed: 2026-12-16",
    "---",
    "## Pillar Roll-Up (Current: Dec 16, 2026 · staging `abc1234`)",
    "| ID | Pillar | Mean | Min | Tested | At +1 | Readout |",
    "|---|---|---:|---:|---:|---:|---|",
    "| **G1** | Real Economic Participation | **+0.25** | +0.25 | 1 / 1 | 0 / 1 | Early rehearsal |",
    "| **G0** | **North Star** | **+0.25** | **+0.25** | **1 / 1** | **0 / 1** | **One leaf active** |",
    "## Leaf Acceptance Table",
    "| ID | Parent | Goal | Observed | Formula | Score | Gap |",
    "|---|---|---|---|---|---:|---|",
    "| **G1.1** | G1 | **Test goal** | Obs `a | b` | Formula | **+0.40** *(structural)* `(R)` | Gap text |",
    "## Active Push Validation Targets",
    "| Goal | Score | Ceiling | Check | Trigger |",
    "|---|---:|---:|---|---|",
    "| **G1.1** | +0.40 | +0.50 | **FALSIFIED:** check | stop |",
  ].join("\n");

  const parsed = parseGoalTreeScorecardMarkdown(sample);
  assert.equal(parsed.asOf, "2026-12-16");
  assert.equal(parsed.gitSha, "abc1234");
  assert.equal(parsed.leaves.length, 1);
  const [leaf] = parsed.leaves;
  assert.equal(leaf.score, 0.4);
  assert.equal(leaf.evidenceKind, "structural");
  assert.equal(leaf.rehearsal, true);
  assert.equal(leaf.activePush, true);
  assert.equal(leaf.falsified, true);
  assert.equal(leaf.observed, "Obs a | b");
});
