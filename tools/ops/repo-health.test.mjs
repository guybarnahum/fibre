import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { buildRepoHealthReport, checkRuntimeQualityGuardrails } from "./repo-health.mjs";

test("ops:health reports 100% headers and zero architectural, persistence, naming, or quality debt on current repository", () => {
  const report = buildRepoHealthReport(process.cwd());
  assert.equal(report.modules.headerPct, 100);
  assert.equal(report.boundaries.dependencyViolations, 0);
  assert.equal(report.boundaries.persistenceViolations, 0);
  assert.equal(report.boundaries.privateServiceDebt, 0);
  assert.equal(report.boundaries.runtimeNamingDebt, 0);
  assert.deepEqual(report.quality.unexplainedSilentCatches, []);
  assert.deepEqual(report.quality.lowCommentLargeModules, []);
  if (report.k5 !== null) {
    assert.deepEqual(report.k5.unindexed, []);
  }
  assert.equal(report.ok, true);
});

test("runtime quality guardrails detect unexplained silent catches and uncommented large modules", () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "fibre-quality-guard-"));
  try {
    mkdirSync(path.join(dir, "core/src"), { recursive: true });
    writeFileSync(
      path.join(dir, "core/src/bad-catches.mjs"),
      [
        "// Role in Fibre: fixture",
        "export async function run(fn) {",
        "  try { await fn(); } catch {}",
        "  await fn().catch(() => {});",
        "  try { await fn(); } catch { /* intentional documented swallow */ }",
        "}",
      ].join("\n"),
    );
    writeFileSync(
      path.join(dir, "core/src/big-sparse.mjs"),
      ["// Role in Fibre: large fixture", ...Array.from({ length: 405 }, (_, i) => `export const v${i} = ${i};`)].join("\n"),
    );

    const result = checkRuntimeQualityGuardrails(dir);
    assert.equal(result.scannedFiles, 2);
    assert.equal(result.unexplainedSilentCatches.length, 2, "must flag both empty catch {} and .catch(() => {}) while allowing commented catches");
    assert.equal(result.lowCommentLargeModules.length, 1);
    assert.equal(result.lowCommentLargeModules[0].file, "core/src/big-sparse.mjs");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
