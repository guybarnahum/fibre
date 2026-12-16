import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import {
  buildRepoHealthReport,
  checkRuntimeQualityGuardrails,
  checkTestSuiteHygiene,
} from "./repo-health.mjs";

test("ops:health reports 100% headers and zero architectural, persistence, naming, or quality debt on current repository", () => {
  const report = buildRepoHealthReport(process.cwd());
  assert.equal(report.modules.headerPct, 100);
  assert.equal(report.modules.nonSchemaLargeModules, 0);
  assert.equal(report.boundaries.dependencyViolations, 0);
  assert.equal(report.boundaries.persistenceViolations, 0);
  assert.equal(report.boundaries.privateServiceDebt, 0);
  assert.equal(report.boundaries.runtimeNamingDebt, 0);
  assert.deepEqual(report.docs.brokenNpmScripts, []);
  assert.deepEqual(report.tests.skippedOrFocused, []);
  assert.deepEqual(report.tests.nonThematicNames, []);
  assert.deepEqual(report.tests.milestoneTitles, []);
  assert.deepEqual(report.quality.unexplainedSilentCatches, []);
  assert.deepEqual(report.quality.lowCommentLargeModules, []);
  assert.deepEqual(report.quality.unsafeMapCallbacks, []);
  assert.deepEqual(report.quality.unsafeTokenComparisons, []);
  if (report.k5 !== null) {
    assert.deepEqual(report.k5.unindexed, []);
  }
  assert.equal(report.ok, true);
});

test("runtime quality guardrails detect unexplained silent catches, uncommented large modules, and unsafe .map(fn) callbacks", () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "fibre-quality-guard-"));
  try {
    mkdirSync(path.join(dir, "core/src"), { recursive: true });
    writeFileSync(
      path.join(dir, "core/src/bad-catches.mjs"),
      [
        "// Role in Fibre: fixture",
        "function parseRow(row, trusted = false) { return trusted ? row : row; }",
        "function normalizeItem(item, index, prefix = 'x') { return `${prefix}[${index}]`; }",
        "function safeIndex(item, index) { return [item, index]; }",
        "function safeDestructured({ a, b }) { return [a, b]; }",
        "export async function run(fn, rows, request, secret) {",
        "  if (request.headers.get('x-fibre-private-token') !== secret) return [];",
        "  try { await fn(); } catch {}",
        "  await fn().catch(() => {});",
        "  await fn().catch(() => null);",
        "  const unchecked = await request.json().catch(() => null);",
        "  const checked = await request.json().catch(() => null);",
        "  if (!checked) return [unchecked];",
        "  try { await fn(); } catch { /* intentional documented swallow */ }",
        "  return [rows.map(parseRow), rows.map(normalizeItem), rows.map(safeIndex), rows.map(safeDestructured)];",
        "}",
      ].join("\n"),
    );
    writeFileSync(
      path.join(dir, "core/src/big-sparse.mjs"),
      ["// Role in Fibre: large fixture", ...Array.from({ length: 405 }, (_, i) => `export const v${i} = ${i};`)].join("\n"),
    );

    const result = checkRuntimeQualityGuardrails(dir);
    assert.equal(result.scannedFiles, 2);
    assert.equal(
      result.unexplainedSilentCatches.length,
      4,
      "must flag empty catch {}, .catch(() => {}), .catch(() => null), and unchecked .json().catch(() => null) while allowing checked JSON parses and commented catches",
    );
    assert.equal(result.lowCommentLargeModules.length, 1);
    assert.equal(result.lowCommentLargeModules[0].file, "core/src/big-sparse.mjs");
    assert.deepEqual(
      result.unsafeMapCallbacks.map((hit) => hit.fn),
      ["parseRow", "normalizeItem"],
      "must flag .map(fn) with non-index 2nd arg or non-array 3rd arg while allowing (item, index) and destructured 1-arg callbacks",
    );
    assert.equal(
      result.unsafeTokenComparisons.length,
      1,
      "must flag non-constant-time === / !== comparisons against x-fibre-private-token",
    );
    mkdirSync(path.join(dir, "tools/sample"), { recursive: true });
    writeFileSync(
      path.join(dir, "tools/sample/bad.test.mjs"),
      [
        `test.${"skip"}('ignored', () => {});`,
        `// test.${"only"} in comment is ignored`,
        `test('focused', { ${"only"}: true }, () => {});`,
      ].join("\n"),
    );
    writeFileSync(
      path.join(dir, "tools/sample/feature-slice-e.test.mjs"),
      [
        `test('${"Slice"} E legacy title', () => {});`,
        `test('Cloudflare D1 and R2 storage remain allowed', () => {});`,
      ].join("\n"),
    );
    writeFileSync(
      path.join(dir, "tools/sample/flow-e2e.test.mjs"),
      `test('end-to-end flow stays thematic', () => {});\n`,
    );
    const hygiene = checkTestSuiteHygiene(dir);
    assert.equal(hygiene.skippedOrFocused.length, 2, "must flag skipped/focused tests outside comments");
    assert.deepEqual(
      hygiene.nonThematicNames,
      ["tools/sample/feature-slice-e.test.mjs"],
      "must flag slice/stage/pass test filenames while allowing -e2e.test.mjs",
    );
    assert.equal(
      hygiene.milestoneTitles.length,
      1,
      "must flag milestone/slice test titles while allowing Cloudflare D1/R2 titles",
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
