import test from "node:test";
import assert from "node:assert/strict";
import {
  actionSpec,
  adoptionEvidence,
  adoptionLabel,
  adoptionTone,
  appearanceCoverageTopSummaryFromSnapshot,
  chainText,
  comparisonDelta,
  comparisonImageUrl,
  comparisonNumber,
  coverageTone,
  defaultMigrationInputFromFields,
  experimentReportUrl,
  experimentStatus,
  experimentSummary,
  eyeAlignmentAvailability,
  historyChanges,
  human,
  isRecalibrationCandidate,
  mergePendingMigrationCandidates,
  migrationOrigin,
  migrationReason,
  normalizeImportedShadowProposal,
  numericalExperimentReportUrl,
  parseShadowObject,
  reviewStatus,
  visualComparisonSampleSize,
  visualProgress,
  visualStatus,
} from "../../../../apps/admin-dashboard/appearance-coverage-model.mjs";

test("status, coverage tone, and progress helpers classify Population Lab states accurately", () => {
  assert.equal(human("dependency_snapshot_missing"), "Dependency Snapshot Missing");
  assert.equal(human("eyeSpacing"), "Eye Spacing");
  assert.equal(coverageTone("missing"), "bad");
  assert.equal(coverageTone("fallback"), "bad");
  assert.equal(coverageTone("broad"), "warn");
  assert.equal(coverageTone("specific"), "good");

  assert.deepEqual(experimentStatus("completed"), { label: "Experiment Defined", tone: "good", active: false });
  assert.deepEqual(experimentStatus("running"), { label: "Experiment Running", tone: "warn", active: true });
  assert.deepEqual(visualStatus("completed"), { label: "Images Generated", tone: "good", active: false });
  assert.equal(visualStatus(null), null);
  assert.deepEqual(reviewStatus({ decision: "supports_candidate" }), { label: "Accepted", tone: "good", active: false });
  assert.equal(reviewStatus({}), null);

  assert.equal(
    experimentSummary({ summary: { people: 24, warnings: 1, images: 8 } }),
    "24 people · 1 warning · 8 portraits",
  );
  assert.equal(experimentSummary({}), "No summary yet");

  assert.equal(experimentReportUrl("exp/1"), "/api/appearance/experiments/exp%2F1/report");
  assert.equal(numericalExperimentReportUrl("exp/1"), "/api/appearance/experiments/exp%2F1/report?kind=numerical");
  assert.equal(comparisonImageUrl("exp/1", 2, "portrait"), "/api/appearance/experiments/exp%2F1/image/002/portrait");

  assert.deepEqual(
    visualProgress({
      visual: { sampleSize: 4 },
      images: [{ role: "geometry" }, { role: "geometry" }, { role: "portrait" }],
    }),
    { sampleSize: 4, geometry: 2, portraits: 1, completed: 3, total: 8 },
  );
  assert.equal(visualProgress({}), null);
});

test("shadow proposal parsing and import validation enforce population and baseline boundaries", () => {
  assert.deepEqual(parseShadowObject('{"noseWidth": 0.42}', "Value changes"), { noseWidth: 0.42 });
  assert.throws(() => parseShadowObject("[1, 2]", "Value changes"), /must be a JSON object/);
  assert.throws(() => parseShadowObject("{bad", "Value changes"), /must be valid JSON/);

  const base = { experimentId: "exp-1", summary: { referencePopulation: "horn_of_africa" } };
  const imported = normalizeImportedShadowProposal(JSON.stringify({
    referencePopulation: "horn_of_africa",
    baseExperimentId: "exp-1",
    rationale: "Tighten nose bridge prior",
    evidence: "doi:10.1000/a\n doi:10.1000/b ",
    values: { noseBridge: 0.55 },
    variation: {},
  }), base);
  assert.deepEqual(imported, {
    rationale: "Tighten nose bridge prior",
    evidence: ["doi:10.1000/a", "doi:10.1000/b"],
    values: { noseBridge: 0.55 },
    variation: {},
  });

  assert.throws(
    () => normalizeImportedShadowProposal({ referencePopulation: "east_asia" }, base),
    /targets east_asia, not horn_of_africa/,
  );
  assert.throws(
    () => normalizeImportedShadowProposal({ baseExperimentId: "exp-other" }, base),
    /different baseline experiment/,
  );
});

test("comparison numbers, deltas, visual readiness, and eye alignment guards work deterministically", () => {
  assert.equal(comparisonNumber(-0.0001), "0");
  assert.equal(comparisonNumber(0.4567), "0.457");
  assert.equal(comparisonNumber(3.7, { integer: true }), "4");
  assert.equal(comparisonNumber(Number.NaN), "—");

  assert.deepEqual(comparisonDelta(0.5, 0.5001), { text: "0", different: false });
  assert.deepEqual(comparisonDelta(0.5, 0.525), { text: "+0.025", different: true });
  assert.deepEqual(comparisonDelta(5, 3, { integer: true }), { text: "-2", different: true });

  const completed4 = { visual: { status: "completed", sampleSize: 4 } };
  const completed6 = { visual: { status: "completed", sampleSize: 6 } };
  assert.equal(visualComparisonSampleSize({ sameCohort: true }, completed4, completed4), 4);
  assert.equal(visualComparisonSampleSize({ sameCohort: false }, completed4, completed4), 0);
  assert.equal(visualComparisonSampleSize({ sameCohort: true }, completed4, completed6), 0);

  assert.equal(eyeAlignmentAvailability({ changes: [{ kind: "value", parameter: "noseWidth" }] }).allowed, true);
  assert.equal(eyeAlignmentAvailability({ changes: [{ kind: "variation", parameter: "sd" }] }).allowed, false);
  assert.equal(eyeAlignmentAvailability({ changes: [{ kind: "value", parameter: "eyeSpacing" }] }).allowed, false);
});

test("adoption, history, recalibration candidates, and top summary aggregate calibration state", () => {
  assert.equal(adoptionTone("converged"), "good");
  assert.equal(adoptionTone("affected"), "warn");
  assert.equal(adoptionLabel("admission_required"), "Admission required");
  assert.equal(adoptionLabel("converged"), "A5 complete");

  const evidence = adoptionEvidence({
    experimentId: "exp-2",
    referencePopulation: "horn_of_africa",
    fromVersion: 1,
    toVersion: 2,
    currentVersion: 2,
    projectedThreadIds: ["t1"],
    projectedThreadCount: 1,
    remainingThreadIds: [],
    remainingThreadCount: 0,
    state: "converged",
  }, "2026-12-16T12:00:00.000Z");
  assert.equal(evidence.contract, "fibre-population-lab-adoption-evidence-v0.1");
  assert.equal(evidence.observedAt, "2026-12-16T12:00:00.000Z");

  assert.deepEqual(
    historyChanges({ changes: { values: { cheek: 0.4 }, variation: { spread: 0.12 } } }),
    ["cheek 0.4", "spread 0.12"],
  );
  assert.equal(chainText({ dependencyChain: [{ id: "root", version: 1 }, { id: "horn", version: 2 }] }), "root@1 → horn@2");
  assert.equal(chainText(null), "—");

  const spec = actionSpec("research", {
    key: "k1",
    referencePopulation: "horn_of_africa",
    coverage: "broad",
    populations: ["amhara"],
    threadIds: ["t1"],
    places: [],
    calibration: { version: 1 },
  }, "2026-12-16T12:00:00.000Z");
  assert.equal(spec.action, "research");
  assert.equal(spec.requestedAt, "2026-12-16T12:00:00.000Z");

  const stale = { threadId: "t2", threadName: "Bontu", reason: "calibration_dependencies_changed", physicalOrigins: { summary: ["Oromo"] } };
  const other = { threadId: "t3", threadName: "Other", reason: "unrelated_reason" };
  const pendingOnly = { threadId: "t1", threadName: "Abebe", reason: "dependency_snapshot_missing" };
  assert.equal(isRecalibrationCandidate(stale), true);
  assert.equal(isRecalibrationCandidate(other), false);
  assert.match(migrationReason(stale), /differ from the current resolved chain/);
  assert.equal(migrationOrigin(stale), "Oromo");
  assert.equal(migrationOrigin({}), "Recorded physical ancestry");

  const merged = mergePendingMigrationCandidates(
    { migrationCandidates: [stale, other] },
    new Map([["t1", { candidate: pendingOnly }]]),
  );
  assert.deepEqual(merged.map((item) => item.threadId), ["t1", "t2"]);

  assert.deepEqual(
    defaultMigrationInputFromFields([
      { name: "mode", default: "canonical", required: true },
      { name: "note", default: "", required: false },
    ]),
    { mode: "canonical" },
  );
  assert.throws(
    () => defaultMigrationInputFromFields([{ name: "reason", label: "Reason", required: true }]),
    /Migration requires operator input: Reason/,
  );

  assert.deepEqual(
    appearanceCoverageTopSummaryFromSnapshot({
      holes: [{ key: "h1" }, { key: "h2" }],
      migrationCandidates: [stale, other],
      lineageCount: 14,
    }),
    { holes: 2, migrations: 1, lineages: 14 },
  );
});
