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

const SCRIPT_TARGET_RE = /\b((?:tools|services|infra|core|integrations)\/[^\s"']+\.m?js)\b/g;
const TEST_HYGIENE_ROOTS = Object.freeze(["core", "services", "infra", "integrations", "apps", "tools"]);
const TEST_SKIP_DIRS = new Set(["node_modules", ".git", "dist", "build", ".fibre"]);
const TEST_ONLY_OR_SKIP_RE = /\b(?:test|it)\.(?:only|skip)\b|\b(?:only|skip)\s*:\s*true\b/g;
const TEST_NON_THEMATIC_FILE_RE = /(?:^|[-_/])(?:slice[-_]?[a-z0-9]*|stage[-_]?\d+|pass[-_][a-z]|pre[-_]g|phase[-_]?\d+|step[-_]?\d+|v\d+|e(?!2e(?:[-_.]|$))\d+(?:\.\d+)?[a-z]?|[mnsrakug]\d+(?:\.\d+)?[a-z]?)(?:[-_.]|$)/i;
const TEST_CALL_TITLE_RE = /\b(?:test|it)\s*\(\s*(["'`])((?:\\.|(?!\1)[\s\S])*?)\1/g;
const TEST_MILESTONE_TITLE_RE = /\b(?:Slice\s+[A-Z0-9]+|Stage\s+\d+|Phase\s+\d+|Step\s+\d+|Pass[-\s]+[A-D]\b|pre-G\b|M\d+(?:\.\d+)?|N\d+(?:\.\d+)?[a-z]?|E\d+(?:\.\d+)?[a-z]?|A\d+(?:\/A\d+)?|R[134]|K\d+|S\d+[a-z]?|U\d+[a-z]?|P\d+|cloudflare-v\d+)\b|(?:^|:\s*)R2\b|#\d+\b/;

function checkPackageScriptTargets(rootDir) {
  const pkgPath = path.join(rootDir, "package.json");
  if (!existsSync(pkgPath)) return [];
  const scripts = JSON.parse(readFileSync(pkgPath, "utf8")).scripts ?? {};
  const broken = [];
  for (const [name, cmd] of Object.entries(scripts)) {
    SCRIPT_TARGET_RE.lastIndex = 0;
    let match;
    while ((match = SCRIPT_TARGET_RE.exec(String(cmd))) !== null) {
      if (!existsSync(path.join(rootDir, match[1]))) {
        broken.push(Object.freeze({ script: name, target: match[1] }));
      }
    }
  }
  return broken;
}

function walkTestFiles(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (TEST_SKIP_DIRS.has(entry.name)) continue;
      walkTestFiles(full, out);
    } else if (entry.isFile() && /\.test\.(?:m?js|ts)$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

export function checkTestSuiteHygiene(rootDir = process.cwd()) {
  const files = [];
  for (const rel of TEST_HYGIENE_ROOTS) walkTestFiles(path.join(rootDir, rel), files);
  files.sort();
  const flagged = [];
  const nonThematicNames = [];
  const milestoneTitles = [];
  for (const absPath of files) {
    const rel = path.relative(rootDir, absPath).replaceAll("\\", "/");
    if (TEST_NON_THEMATIC_FILE_RE.test(path.basename(rel))) {
      nonThematicNames.push(rel);
    }
    const raw = readFileSync(absPath, "utf8");
    const code = raw.replace(/\/\/[^\n]*/g, "");
    TEST_ONLY_OR_SKIP_RE.lastIndex = 0;
    let match;
    while ((match = TEST_ONLY_OR_SKIP_RE.exec(code)) !== null) {
      const line = code.slice(0, match.index).split("\n").length;
      flagged.push(Object.freeze({ file: rel, line, snippet: match[0] }));
    }
    TEST_CALL_TITLE_RE.lastIndex = 0;
    let titleMatch;
    while ((titleMatch = TEST_CALL_TITLE_RE.exec(code)) !== null) {
      const title = titleMatch[2].replace(/\s+/g, " ");
      const hit = title.match(TEST_MILESTONE_TITLE_RE);
      if (hit) {
        const line = code.slice(0, titleMatch.index).split("\n").length;
        milestoneTitles.push(Object.freeze({ file: rel, line, label: hit[0], title }));
      }
    }
  }
  return Object.freeze({
    totalTestFiles: files.length,
    skippedOrFocused: Object.freeze(flagged),
    nonThematicNames: Object.freeze(nonThematicNames),
    milestoneTitles: Object.freeze(milestoneTitles),
  });
}

const QUALITY_SCAN_ROOTS = Object.freeze(["core/src", "services", "infra", "integrations"]);
const QUALITY_SKIP_DIRS = new Set(["test", "tests", "node_modules", "generated", "public", "dist", "build"]);
const LARGE_MODULE_LINE_THRESHOLD = 400;
const MIN_LARGE_MODULE_COMMENT_LINES = 6;
const EMPTY_CATCH_RE = /\bcatch\s*(?:\([^)]*\))?\s*\{\s*\}/g;
const EMPTY_DOT_CATCH_RE = /\.catch\s*\(\s*(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*=>\s*\{\s*\}\s*\)/g;
const NULL_DOT_CATCH_RE = /\.catch\s*\(\s*(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*=>\s*(?:null|undefined)\s*\)/g;
const DIRECT_MAP_CALL_RE = /\.map\(\s*([A-Za-z_$][\w$]*)\s*\)/g;
const UNSAFE_PRIVATE_TOKEN_COMPARE_RE = /headers\.get\(\s*["']x-fibre-private-token["']\s*\)\s*(?:===|!==)\s*(?!null\b|undefined\b|""|'')([A-Za-z_$][\w$.?]*)/g;
const INDEX_PARAM_RE = /^(?:index|idx|i|ordinal|pos|position)\b/i;
const ARRAY_PARAM_RE = /^(?:array|arr|items|list|all|values)\b/i;

function splitTopLevelParams(paramList) {
  const params = [];
  let depth = 0;
  let current = "";
  for (const ch of paramList) {
    if (ch === "{" || ch === "[" || ch === "(") depth += 1;
    else if (ch === "}" || ch === "]" || ch === ")") depth = Math.max(0, depth - 1);
    if (ch === "," && depth === 0) {
      if (current.trim()) params.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  if (current.trim()) params.push(current.trim());
  return params;
}

function findUnsafeMapCallbacks(text, relPath) {
  const hits = [];
  // Strip single-line comments while preserving newlines so line numbers stay exact
  // and explanatory comments referencing `.map(fn)` are not treated as code.
  const code = text.replace(/\/\/[^\n]*/g, "");
  DIRECT_MAP_CALL_RE.lastIndex = 0;
  let match;
  while ((match = DIRECT_MAP_CALL_RE.exec(code)) !== null) {
    const fnName = match[1];
    const defMatch = code.match(new RegExp(`\\bfunction\\s+${fnName}\\s*\\(([^)]*)\\)`));
    if (!defMatch) continue;
    const params = splitTopLevelParams(defMatch[1]);
    if (params.length < 2) continue;
    const secondOk = INDEX_PARAM_RE.test(params[1]);
    const thirdOk = params.length < 3 || ARRAY_PARAM_RE.test(params[2]);
    if (!secondOk || !thirdOk) {
      const line = code.slice(0, match.index).split("\n").length;
      hits.push(Object.freeze({
        file: relPath,
        line,
        fn: fnName,
        params: params.join(", "),
      }));
    }
  }
  return hits;
}

function isCheckedJsonBodyCatch(lines, lineIndex, columnIndex) {
  const line = lines[lineIndex] ?? "";
  const before = line.slice(0, columnIndex);
  const jsonMatch = before.match(/([A-Za-z_$][\w$]*)\s*\.\s*json\s*\(\s*\)\s*$/);
  if (!jsonMatch) return false;
  // Direct pass into a parser/validator call on the same line, e.g. command(await request.json().catch(() => null), ...).
  if (/[A-Za-z_$][\w$]*\s*\(\s*await\s+[^()]*\.json\s*\(\s*\)\s*$/.test(before)) return true;
  // Variable assignment followed by an explicit null/shape/status check or error throw within the surrounding window.
  const assignMatch = before.match(/\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*await\s+/);
  if (!assignMatch) return false;
  const variable = assignMatch[1];
  const respVar = jsonMatch[1];
  const escaped = variable.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const escapedResp = respVar.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const afterText = lines.slice(lineIndex + 1, lineIndex + 13).join("\n");
  const beforeText = lines.slice(Math.max(0, lineIndex - 2), lineIndex).join("\n");
  const varCheckRe = new RegExp(
    `(?:!\\s*${escaped}\\b|\\b${escaped}\\s*(?:===|!==|==|!=|\\?\\.|&&|\\|\\||\\?\\?|\\?)|\\btypeof\\s+${escaped}\\b|\\bArray\\.isArray\\(\\s*${escaped}\\b)`,
  );
  if (varCheckRe.test(afterText)) return true;
  const statusCheckRe = new RegExp(`\\b${escapedResp}\\.ok\\b`);
  if (statusCheckRe.test(afterText)) return true;
  const errorBranchThrowRe = new RegExp(`\\bthrow\\b[^;\\n]*\\b${escaped}\\b`);
  if (statusCheckRe.test(beforeText) && errorBranchThrowRe.test(afterText)) return true;
  return false;
}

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
  const unsafeMapCallbacks = [];
  const unsafeTokenComparisons = [];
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
    for (const pattern of [EMPTY_CATCH_RE, EMPTY_DOT_CATCH_RE, NULL_DOT_CATCH_RE]) {
      pattern.lastIndex = 0;
      let match;
      while ((match = pattern.exec(text)) !== null) {
        const prefix = text.slice(0, match.index);
        const lastNewline = prefix.lastIndexOf("\n");
        const line = prefix.split("\n").length;
        const column = match.index - (lastNewline + 1);
        if (pattern === NULL_DOT_CATCH_RE && isCheckedJsonBodyCatch(lines, line - 1, column)) continue;
        unexplainedSilentCatches.push(Object.freeze({
          file: rel,
          line,
          snippet: match[0],
        }));
      }
    }
    unsafeMapCallbacks.push(...findUnsafeMapCallbacks(text, rel));
    UNSAFE_PRIVATE_TOKEN_COMPARE_RE.lastIndex = 0;
    let tokenMatch;
    while ((tokenMatch = UNSAFE_PRIVATE_TOKEN_COMPARE_RE.exec(text)) !== null) {
      const line = text.slice(0, tokenMatch.index).split("\n").length;
      unsafeTokenComparisons.push(Object.freeze({
        file: rel,
        line,
        snippet: tokenMatch[0],
      }));
    }
  }
  return Object.freeze({
    scannedFiles: files.length,
    unexplainedSilentCatches: Object.freeze(unexplainedSilentCatches),
    lowCommentLargeModules: Object.freeze(lowCommentLargeModules),
    unsafeMapCallbacks: Object.freeze(unsafeMapCallbacks),
    unsafeTokenComparisons: Object.freeze(unsafeTokenComparisons),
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
  const brokenNpmScripts = checkPackageScriptTargets(rootDir);
  const testHygiene = checkTestSuiteHygiene(rootDir);
  const nonSchemaLargeModules = census.monoliths.filter((m) => !m.path.endsWith("-schema.mjs"));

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
    && nonSchemaLargeModules.length === 0
    && dependencyViolations.length === 0
    && persistenceViolations.length === 0
    && PRIVATE_SERVICE_MIGRATION_EDGES.length === 0
    && RUNTIME_NAME_DEBT_PATHS.length === 0
    && readmeScriptDrift.length === 0
    && brokenNpmScripts.length === 0
    && testHygiene.skippedOrFocused.length === 0
    && testHygiene.nonThematicNames.length === 0
    && testHygiene.milestoneTitles.length === 0
    && quality.unexplainedSilentCatches.length === 0
    && quality.lowCommentLargeModules.length === 0
    && quality.unsafeMapCallbacks.length === 0
    && quality.unsafeTokenComparisons.length === 0
    && (k5 === null || k5.unindexed.length === 0);

  return Object.freeze({
    ok,
    modules: Object.freeze({
      totalFiles: census.totalFiles,
      totalLines: census.totalLines,
      withHeaders: census.withHeaders,
      headerPct: Number(((census.withHeaders / Math.max(1, census.totalFiles)) * 100).toFixed(1)),
      largeModules: census.monoliths.length,
      nonSchemaLargeModules: nonSchemaLargeModules.length,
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
      brokenNpmScripts: Object.freeze(brokenNpmScripts),
    }),
    tests: testHygiene,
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
    `  Modules    : ${report.modules.totalFiles} active runtime files (${report.modules.totalLines.toLocaleString("en-US")} lines) · headers ${report.modules.withHeaders}/${report.modules.totalFiles} (${report.modules.headerPct}%) · >=800L hotspots: ${report.modules.nonSchemaLargeModules} logic / ${report.modules.largeModules} total`,
    `  Boundaries : dependency violations=${report.boundaries.dependencyViolations} · persistence violations=${report.boundaries.persistenceViolations} · cross-service debt=${report.boundaries.privateServiceDebt} · naming debt=${report.boundaries.runtimeNamingDebt}`,
    `  Quality    : silent catches=${report.quality.unexplainedSilentCatches.length} · low-comment >=400L modules=${report.quality.lowCommentLargeModules.length} · unsafe .map(fn)=${report.quality.unsafeMapCallbacks.length} · unsafe token compare=${report.quality.unsafeTokenComparisons.length}`,
    `  Docs/Tests : stale README scripts=${report.docs.staleReadmeScripts.length} · broken npm scripts=${report.docs.brokenNpmScripts.length} · test files=${report.tests.totalTestFiles} (skipped/only=${report.tests.skippedOrFocused.length}, non-thematic=${report.tests.nonThematicNames.length}, milestone-titles=${report.tests.milestoneTitles.length})`,
  ];
  for (const hit of report.quality.unexplainedSilentCatches) {
    lines.push(`    [SILENT CATCH] ${hit.file}:${hit.line} ${hit.snippet}`);
  }
  for (const mod of report.quality.lowCommentLargeModules) {
    lines.push(`    [LOW COMMENTS] ${mod.file} (${mod.lines}L, ${mod.comments} comment lines)`);
  }
  for (const trap of report.quality.unsafeMapCallbacks) {
    lines.push(`    [UNSAFE .map()] ${trap.file}:${trap.line} .map(${trap.fn}) -> (${trap.params})`);
  }
  for (const tok of report.quality.unsafeTokenComparisons) {
    lines.push(`    [UNSAFE TOKEN] ${tok.file}:${tok.line} ${tok.snippet}`);
  }
  for (const bad of report.docs.staleReadmeScripts) {
    lines.push(`    [STALE SCRIPT] ${bad.file}: npm run ${bad.script}`);
  }
  for (const bad of report.docs.brokenNpmScripts) {
    lines.push(`    [BROKEN SCRIPT] package.json "${bad.script}" -> missing ${bad.target}`);
  }
  for (const bad of report.tests.skippedOrFocused) {
    lines.push(`    [SKIP/ONLY TEST] ${bad.file}:${bad.line} ${bad.snippet}`);
  }
  for (const bad of report.tests.nonThematicNames) {
    lines.push(`    [NON-THEMATIC TEST FILE] ${bad}`);
  }
  for (const bad of report.tests.milestoneTitles) {
    lines.push(`    [MILESTONE TEST TITLE] ${bad.file}:${bad.line} [${bad.label}] ${bad.title}`);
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
