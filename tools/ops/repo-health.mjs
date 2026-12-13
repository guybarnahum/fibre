// Role in Fibre: Unified $0 repository & organism health cockpit (`npm run ops:health`).
// Aggregates module census & header coverage, architectural boundary/naming/persistence
// policies, K5 hot due-queue EXPLAIN QUERY PLAN checks on the latest staging snapshot,
// prompt-cache audit summary (when local runs exist), and G0 Goal Scorecard status.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";

import { buildModuleCensus } from "#tools/ops/module-map.mjs";
import {
  PRIVATE_SERVICE_MIGRATION_EDGES,
  validateRuntimeDependencyPolicy,
} from "#tools/repository/runtime-dependency-policy.mjs";
import { validateProductionPersistencePolicy } from "#tools/repository/production-persistence-policy.mjs";
import { RUNTIME_NAME_DEBT_PATHS } from "#tools/repository/runtime-name-policy.mjs";
import { auditRun, findLatestUsableRun } from "#tools/ops/token-audit.mjs";

const K5_HOT_QUERIES = Object.freeze([
  ["contact_receptions_due", "SELECT message_id,due_at FROM thread_contact_receptions WHERE completed_at IS NULL AND blocked_reason IS NULL AND due_at<=? ORDER BY due_at LIMIT 1"],
  ["contact_messages_pair", "SELECT message_id,sent_at FROM thread_contact_messages WHERE sender_thread_id=? AND recipient_party_id=? ORDER BY sent_at DESC LIMIT 8"],
  ["env_arrival_due", "SELECT situation_id,due_at FROM world_environment_opportunities WHERE completed_at IS NULL AND due_at<=? ORDER BY due_at LIMIT 1"],
  ["env_stay_due", "SELECT situation_id,due_at FROM world_environment_stay_opportunities WHERE completed_at IS NULL AND due_at<=? ORDER BY due_at LIMIT 1"],
  ["env_scene_due", "SELECT scene_ref,due_at FROM world_ambient_scene_frontier WHERE completed_at IS NULL AND due_at<=? ORDER BY due_at LIMIT 1"],
]);

function latestSnapshotPath(rootDir) {
  const snapDir = path.join(rootDir, ".fibre", "snapshots");
  if (!existsSync(snapDir)) return null;
  const files = readdirSync(snapDir)
    .filter((f) => f.endsWith(".sqlite"))
    .sort()
    .reverse();
  return files.length > 0 ? path.join(snapDir, files[0]) : null;
}

function checkK5HotQueries(snapshotPath) {
  if (!snapshotPath || !existsSync(snapshotPath)) return null;
  const db = new DatabaseSync(snapshotPath, { readOnly: true });
  try {
    const scans = [];
    for (const [name, sql] of K5_HOT_QUERIES) {
      try {
        const plan = db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all().map((r) => r.detail).join(" | ");
        if (!plan.includes("USING INDEX")) scans.push({ name, plan });
      } catch (error) {
        scans.push({ name, plan: `error: ${error.message}` });
      }
    }
    return Object.freeze({
      snapshot: path.basename(snapshotPath),
      checked: K5_HOT_QUERIES.length,
      unindexed: scans,
    });
  } finally {
    db.close();
  }
}

function checkReadmeNpmScripts(rootDir) {
  const pkgPath = path.join(rootDir, "package.json");
  if (!existsSync(pkgPath)) return [];
  const scripts = new Set(Object.keys(JSON.parse(readFileSync(pkgPath, "utf8")).scripts ?? {}));
  const candidates = [
    "README.md",
    "docs/operations/daily-operations.md",
    "services/README.md",
    "infra/README.md",
    "integrations/README.md",
    "tools/README.md",
    "apps/README.md",
    "core/README.md",
  ];
  for (const parent of ["services", "apps"]) {
    const dir = path.join(rootDir, parent);
    if (!existsSync(dir)) continue;
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) candidates.push(`${parent}/${entry.name}/README.md`);
    }
  }
  const stale = [];
  for (const rel of candidates) {
    const full = path.join(rootDir, rel);
    if (!existsSync(full)) continue;
    const text = readFileSync(full, "utf8");
    const re = /\bnpm run ([a-zA-Z0-9:_-]+)/g;
    let match;
    while ((match = re.exec(text)) !== null) {
      if (!scripts.has(match[1])) stale.push(Object.freeze({ file: rel, script: match[1] }));
    }
  }
  return stale;
}

const QUALITY_SCAN_ROOTS = Object.freeze(["core/src", "services", "infra", "integrations"]);
const QUALITY_SKIP_DIRS = new Set(["test", "tests", "node_modules", "generated", "public", "dist", "build"]);
const LARGE_MODULE_LINE_THRESHOLD = 400;
const MIN_LARGE_MODULE_COMMENT_LINES = 6;
const EMPTY_CATCH_RE = /\bcatch\s*(?:\([^)]*\))?\s*\{\s*\}/g;
const EMPTY_DOT_CATCH_RE = /\.catch\s*\(\s*(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*=>\s*\{\s*\}\s*\)/g;

function walkRuntimeFiles(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (QUALITY_SKIP_DIRS.has(entry.name)) continue;
      walkRuntimeFiles(full, out);
    } else if (entry.isFile() && /\.(mjs|ts)$/.test(entry.name) && !entry.name.endsWith(".test.mjs")) {
      out.push(full);
    }
  }
  return out;
}

export function checkRuntimeQualityGuardrails(rootDir = process.cwd()) {
  const files = [];
  for (const rel of QUALITY_SCAN_ROOTS) {
    walkRuntimeFiles(path.join(rootDir, rel), files);
  }
  files.sort();

  const unexplainedSilentCatches = [];
  const lowCommentLargeModules = [];
  for (const absPath of files) {
    const rel = path.relative(rootDir, absPath).replaceAll("\\", "/");
    const text = readFileSync(absPath, "utf8");
    const lines = text.split("\n");
    const commentLines = lines.filter((line) => /^\s*(?:\/\/|\/\*|\*)/.test(line)).length;
    if (lines.length >= LARGE_MODULE_LINE_THRESHOLD && commentLines < MIN_LARGE_MODULE_COMMENT_LINES) {
      lowCommentLargeModules.push(Object.freeze({
        file: rel,
        lines: lines.length,
        comments: commentLines,
      }));
    }
    for (const pattern of [EMPTY_CATCH_RE, EMPTY_DOT_CATCH_RE]) {
      pattern.lastIndex = 0;
      let match;
      while ((match = pattern.exec(text)) !== null) {
        const line = text.slice(0, match.index).split("\n").length;
        unexplainedSilentCatches.push(Object.freeze({
          file: rel,
          line,
          snippet: match[0],
        }));
      }
    }
  }
  return Object.freeze({
    scannedFiles: files.length,
    unexplainedSilentCatches: Object.freeze(unexplainedSilentCatches),
    lowCommentLargeModules: Object.freeze(lowCommentLargeModules),
  });
}

export function buildRepoHealthReport(rootDir = process.cwd()) {
  const census = buildModuleCensus(rootDir);
  const dependencyViolations = validateRuntimeDependencyPolicy({ root: rootDir });
  const persistenceViolations = validateProductionPersistencePolicy({ root: rootDir });
  const quality = checkRuntimeQualityGuardrails(rootDir);

  const snapshot = latestSnapshotPath(rootDir);
  const k5 = checkK5HotQueries(snapshot);

  const readmeScriptDrift = checkReadmeNpmScripts(rootDir);

  const latestRun = findLatestUsableRun(path.join(rootDir, ".fibre", "fast-forward"));
  const tokenAudit = latestRun ? auditRun(latestRun) : null;

  let goalSummary = null;
  const baselinePath = path.join(rootDir, "docs/validation/goal-tree-baseline.json");
  if (existsSync(baselinePath)) {
    try {
      const parsed = JSON.parse(readFileSync(baselinePath, "utf8"));
      goalSummary = {
        label: parsed.label ?? parsed.environment ?? "baseline",
        updatedAt: parsed.updatedAt ?? parsed.asOf ?? null,
      };
    } catch { /* Baseline JSON is optional informational metadata. */ }
  }

  const ok = census.withHeaders === census.totalFiles
    && dependencyViolations.length === 0
    && persistenceViolations.length === 0
    && PRIVATE_SERVICE_MIGRATION_EDGES.length === 0
    && RUNTIME_NAME_DEBT_PATHS.length === 0
    && readmeScriptDrift.length === 0
    && quality.unexplainedSilentCatches.length === 0
    && quality.lowCommentLargeModules.length === 0
    && (k5 === null || k5.unindexed.length === 0);

  return Object.freeze({
    ok,
    modules: Object.freeze({
      totalFiles: census.totalFiles,
      totalLines: census.totalLines,
      withHeaders: census.withHeaders,
      headerPct: Number(((census.withHeaders / Math.max(1, census.totalFiles)) * 100).toFixed(1)),
      largeModules: census.monoliths.length,
    }),
    boundaries: Object.freeze({
      dependencyViolations: dependencyViolations.length,
      persistenceViolations: persistenceViolations.length,
      privateServiceDebt: PRIVATE_SERVICE_MIGRATION_EDGES.length,
      runtimeNamingDebt: RUNTIME_NAME_DEBT_PATHS.length,
    }),
    quality,
    docs: Object.freeze({
      staleReadmeScripts: Object.freeze(readmeScriptDrift),
    }),
    k5,
    tokenAudit: tokenAudit ? Object.freeze({
      run: path.basename(latestRun),
      calls: tokenAudit.totals.completedCalls,
      inputTokens: tokenAudit.totals.inputTokens,
      cachedPct: Number((tokenAudit.totals.cacheHitRate * 100).toFixed(1)),
    }) : null,
    goalSummary,
  });
}

function formatReport(report) {
  const lines = [
    `FIBRE REPO HEALTH · ${report.ok ? "GREEN" : "ATTENTION REQUIRED"}`,
    `  Modules    : ${report.modules.totalFiles} active runtime files (${report.modules.totalLines.toLocaleString("en-US")} lines) · headers ${report.modules.withHeaders}/${report.modules.totalFiles} (${report.modules.headerPct}%) · >=800L hotspots: ${report.modules.largeModules}`,
    `  Boundaries : dependency violations=${report.boundaries.dependencyViolations} · persistence violations=${report.boundaries.persistenceViolations} · cross-service debt=${report.boundaries.privateServiceDebt} · naming debt=${report.boundaries.runtimeNamingDebt}`,
    `  Quality    : silent catches=${report.quality.unexplainedSilentCatches.length} · low-comment >=400L modules=${report.quality.lowCommentLargeModules.length}`,
    `  Docs       : stale README npm scripts=${report.docs.staleReadmeScripts.length}`,
  ];
  for (const hit of report.quality.unexplainedSilentCatches) {
    lines.push(`    [SILENT CATCH] ${hit.file}:${hit.line} ${hit.snippet}`);
  }
  for (const mod of report.quality.lowCommentLargeModules) {
    lines.push(`    [LOW COMMENTS] ${mod.file} (${mod.lines}L, ${mod.comments} comment lines)`);
  }
  for (const bad of report.docs.staleReadmeScripts) {
    lines.push(`    [STALE SCRIPT] ${bad.file}: npm run ${bad.script}`);
  }
  if (report.k5) {
    lines.push(`  K5 Indexes : ${report.k5.checked - report.k5.unindexed.length}/${report.k5.checked} hot due-queue queries indexed (${report.k5.snapshot})`);
    for (const bad of report.k5.unindexed) lines.push(`    [UNINDEXED] ${bad.name}: ${bad.plan}`);
  } else {
    lines.push("  K5 Indexes : skipped (no local .fibre/snapshots/*.sqlite)");
  }
  if (report.tokenAudit) {
    lines.push(`  Token Audit: ${report.tokenAudit.run} · ${report.tokenAudit.calls} calls · ${report.tokenAudit.inputTokens.toLocaleString("en-US")} in · ${report.tokenAudit.cachedPct}% cached`);
  } else {
    lines.push("  Token Audit: skipped (no local .fibre/fast-forward runs)");
  }
  return lines.join("\n");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const report = buildRepoHealthReport(process.cwd());
  if (process.argv.includes("--json")) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(formatReport(report));
  }
  if (!report.ok) process.exit(1);
}
