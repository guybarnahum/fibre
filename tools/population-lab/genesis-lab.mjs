// Role in Fibre: Snapshot-backed Population Genesis Lab harness (ADR-0053 Gate 1).
// Copies a World snapshot, extracts each Thread's preserved civil identity & genome
// alongside its v3 childhood baseline, executes append-only `pilot_re_genesis`
// retraction on the copy, runs or ingests Birth Center v4 candidates, characterizes
// v3 vs v4 (domain mix, claim/argument share, object-level interests, named family,
// distinctness, civil consistency, safety), and reports flex+cached birth cost.
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";

import { createSqliteStateInfraDriver } from "#infra/providers/local/sqlite-state";
import {
  PILOT_RE_GENESIS_REASON,
  retractThreadForPilotReGenesis,
} from "./pilot-re-genesis-retraction.mjs";
import { admitChildhoodV4Candidate } from "./pilot-re-genesis-admit.mjs";
import { readNeighbourhoodPlacesForCandidate } from "../world/load-neighbourhood-places.mjs";
import {
  characterizeV3FromSnapshot,
  characterizeV4Candidate,
  compareV3VsV4,
  summarizeBirthCost,
} from "./genesis-lab-metrics.mjs";

const DEFAULT_SNAPSHOT_DIR = ".fibre/snapshots";

function latestSnapshotPath(snapshotDir = DEFAULT_SNAPSHOT_DIR) {
  if (!existsSync(snapshotDir)) return null;
  const files = readdirSync(snapshotDir)
    .filter((f) => f.startsWith("world-staging-") && f.endsWith(".sqlite"))
    .sort();
  return files.length > 0 ? path.join(snapshotDir, files.at(-1)) : null;
}

function selectCohortThreads(db, { only = null, count = 8 } = {}) {
  const rows = db.prepare(`
    SELECT
      t.thread_id,
      t.state_json,
      r.fibre_identity_number,
      r.registration_id,
      (SELECT g.genome_digest FROM symbolic_genomes g WHERE g.owner_kind='thread' AND g.owner_id=t.thread_id ORDER BY g.created_at DESC, g.genome_id DESC LIMIT 1) AS genome_digest,
      (SELECT COUNT(*) FROM current_situation_records cs WHERE cs.thread_id=t.thread_id) AS lived_situations,
      (SELECT MAX(established_at) FROM current_situation_records cs WHERE cs.thread_id=t.thread_id) AS last_lived_at
    FROM threads t
    LEFT JOIN fibre_civil_registrations r ON r.thread_id=t.thread_id
    ORDER BY (last_lived_at IS NULL) ASC, last_lived_at DESC, lived_situations DESC, t.created_at ASC, t.thread_id ASC
  `).all();

  const parsed = rows.map((row) => {
    const state = JSON.parse(row.state_json);
    const identity = state.identity ?? {};
    return Object.freeze({
      threadId: row.thread_id,
      name: identity.name ?? row.thread_id,
      sex: identity.sex ?? null,
      birthDate: identity.birthDate ?? null,
      birthPlace: identity.birthPlace ?? null,
      fibreIdentityNumber: row.fibre_identity_number ?? null,
      registrationId: row.registration_id ?? null,
      genomeDigest: row.genome_digest ?? state.symbolicGenome?.digest ?? state.symbolicGenome?.genomeDigest ?? null,
      livedSituations: Number(row.lived_situations ?? 0),
    });
  });

  if (Array.isArray(only) && only.length > 0) {
    const needles = only.map((s) => String(s).trim().toLowerCase()).filter(Boolean);
    return parsed.filter((t) =>
      needles.some((needle) =>
        t.threadId.toLowerCase() === needle
        || t.name.toLowerCase() === needle
        || t.name.toLowerCase().split(/\s+/u)[0] === needle),
    );
  }

  const lived = parsed.filter((t) => t.livedSituations > 0);
  const pool = lived.length >= count ? lived : parsed;
  return pool.slice(0, Math.max(1, Number(count) || 8));
}

function formatPct(value) {
  return typeof value === "number" && Number.isFinite(value) ? `${(value * 100).toFixed(1)}%` : "—";
}

export function formatGenesisLabReport(result) {
  const lines = [
    "# Population Genesis Lab Report (ADR-0053 Gate 1)",
    "",
    `- **Snapshot source:** \`${result.snapshotSource}\``,
    `- **Working copy:** \`${result.workingCopyPath}\``,
    `- **Re-genesis timestamp:** \`${result.reGenesisAt}\` (reason: \`${result.reason}\`)`,
    `- **Cohort size:** ${result.cohort.length} Threads`,
    "",
    "## Append-Only Retraction Summary (Zero Rows Deleted)",
    "",
    "| Thread | Memories | Relations | Places | Interests | Skills | Formative ID | Semantic | Remaining Active |",
    "|---|---:|---:|---:|---:|---:|---:|---:|---:|",
  ];
  for (const r of result.retractions) {
    const rem = Object.values(r.remainingCurrent).reduce((a, b) => a + b, 0);
    const t = result.cohort.find((c) => c.threadId === r.threadId);
    lines.push(
      `| ${t?.name ?? r.threadId} | ${r.retracted.memories} | ${r.retracted.lifeRelations} | ${r.retracted.placeEpisodes} | ${r.retracted.interests} | ${r.retracted.skills} | ${r.retracted.identityAssertions} | ${r.retracted.semanticStates} | ${rem} |`,
    );
  }

  lines.push(
    "",
    "## v3 Baseline vs v4 Characterization",
    "",
    "| Metric | v3 Snapshot Baseline | v4 Candidates |",
    "|---|---:|---:|",
    `| Threads | ${result.comparison.v3.threads} | ${result.comparison.v4.threads} |`,
    `| Mean childhood memories / episodes | ${result.comparison.v3.meanChildhoodMemories} | ${result.comparison.v4.meanEpisodes} eps (${result.comparison.v4.meanCoreMemories} core) |`,
    `| Mean claim/argument share (target ≤10%) | ${formatPct(result.comparison.v3.meanClaimArgumentShare)} | ${formatPct(result.comparison.v4.meanClaimArgumentShare)} |`,
    `| Mean object-level interest share | ${formatPct(result.comparison.v3.meanObjectLevelInterestShare)} | ${formatPct(result.comparison.v4.meanObjectLevelInterestShare)} |`,
    `| Mean named household/family people | ${result.comparison.v3.meanNamedFamilyCount} | ${result.comparison.v4.meanNamedHouseholdMembers} |`,
    `| Cohort distinctness (mean cosine dist) | ${result.comparison.v3.cohortDistinctness ?? "—"} | ${result.comparison.v4.cohortDistinctness ?? "—"} |`,
    `| Safety / Civil failures | — | ${result.comparison.v4.safetyFailures} / ${result.comparison.v4.civilFailures} |`,
  );

  if (Array.isArray(result.admissions) && result.admissions.length > 0) {
    lines.push(
      "",
      "## Gate 2 Snapshot Admission Summary",
      "",
      "| Thread | Birth Date | Places | Household | Memories (Core) | Interests | Skills | Identifications | Views | Felt Ledger | Livelihood |",
      "|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---|",
    );
    for (const a of result.admissions) {
      const t = result.cohort.find((c) => c.threadId === a.threadId);
      lines.push(
        `| ${t?.name ?? a.threadId} | ${a.birthDate ?? "—"} | ${a.placesAdmitted} | ${a.householdRelationsAdmitted} | ${a.memoriesAdmitted} (${a.coreMemoriesAdmitted}) | ${a.interestsAdmitted} | ${a.skillsAdmitted} | ${a.identificationsAdmitted ?? 0} | ${a.viewsAdmitted ?? 0} | ${a.feltLedgerRowsAdmitted ?? 0} | ${a.livelihoodAdmitted ? "yes" : "Day-1"} |`,
      );
    }
  }

  if (result.cost.totalCalls > 0) {
    const liveCalls = result.cost.liveCalls ?? result.cost.totalCalls;
    const diskCachedCalls = result.cost.diskCachedCalls ?? 0;
    const liveUsd = result.cost.liveUsd ?? result.cost.totalUsd;
    lines.push(
      "",
      "## Birth Cost Summary",
      "",
      diskCachedCalls > 0
        ? `- **Total calls:** ${result.cost.totalCalls} (${liveCalls} live, ${diskCachedCalls} disk-cached)`
        : `- **Total calls:** ${result.cost.totalCalls}`,
      `- **Total input tokens:** ${result.cost.inputTokens.toLocaleString("en-US")} (provider cache hit: ${formatPct(result.cost.cacheHitRate)})`,
      `- **Total output tokens:** ${result.cost.outputTokens.toLocaleString("en-US")}`,
      diskCachedCalls > 0
        ? `- **New spend this run:** \$${liveUsd.toFixed(4)} (full fresh-birth estimate: \$${result.cost.totalUsd.toFixed(4)} · mean \$${result.cost.meanUsdPerBirth.toFixed(4)} / birth)`
        : `- **Total spend:** \$${result.cost.totalUsd.toFixed(4)} (mean \$${result.cost.meanUsdPerBirth.toFixed(4)} / birth)`,
    );
  }
  lines.push("");
  return lines.join("\n");
}

export async function runGenesisLab({
  snapshotPath,
  outDir,
  only = null,
  count = 8,
  reGenesisAt = new Date().toISOString(),
  retract = true,
  admit = true,
  candidates = null,
  candidateGenerator = null,
  defaultModel = "gpt-5.6-sol",
  defaultTier = "flex",
} = {}) {
  if (!snapshotPath || !existsSync(snapshotPath)) {
    throw new TypeError(`snapshot file not found: ${snapshotPath}`);
  }
  if (!outDir) throw new TypeError("outDir is required");
  mkdirSync(outDir, { recursive: true });
  const workingCopyPath = path.join(outDir, "world-genesis-lab-copy.sqlite");
  copyFileSync(snapshotPath, workingCopyPath);

  // 1. Read v3 cohort & baselines from the working copy before retraction.
  const roDb = new DatabaseSync(workingCopyPath, { readOnly: true });
  let cohort;
  let v3Cohort;
  try {
    cohort = selectCohortThreads(roDb, { only, count });
    if (cohort.length === 0) throw new Error("no matching Threads found in snapshot");
    v3Cohort = cohort.map((t) => characterizeV3FromSnapshot({ db: roDb, threadId: t.threadId }));
  } finally {
    roDb.close();
  }

  // 2. Append-only `pilot_re_genesis` retraction on the snapshot copy (never deletes rows).
  const retractions = [];
  if (retract) {
    const infraDriver = createSqliteStateInfraDriver({
      driverId: "genesis-lab-sqlite",
      scopes: { world_kernel: workingCopyPath },
    });
    const storage = { infraDriver, stateScopeId: "world_kernel", initializeSchema: false };
    for (const member of cohort) {
      retractions.push(retractThreadForPilotReGenesis({
        storage,
        threadId: member.threadId,
        retractedAt: reGenesisAt,
        reason: PILOT_RE_GENESIS_REASON,
      }));
    }
  }

  // 3. Generate or load Birth Center v4 candidates for the cohort.
  const v4Candidates = [];
  const perBirthCosts = [];
  const candidateMap = new Map(
    (Array.isArray(candidates) ? candidates : []).map((c) => [c.threadId, c]),
  );
  for (const member of cohort) {
    let generated = candidateMap.get(member.threadId) ?? null;
    if (generated === null && typeof candidateGenerator === "function") {
      generated = await candidateGenerator({ member, reGenesisAt, workingCopyPath });
    }
    if (generated !== null) {
      v4Candidates.push(generated);
      perBirthCosts.push(summarizeBirthCost({
        calls: generated.usageCalls ?? [],
        defaultModel,
        defaultTier,
      }));
    }
  }

  // 4. Pass 5 characterization & v3-vs-v4 comparison.
  const v4Characterizations = v4Candidates.map((candidate) => {
    const expectedCivil = cohort.find((m) => m.threadId === candidate.threadId) ?? null;
    return characterizeV4Candidate({ candidate, cohort: v4Candidates, expectedCivil });
  });
  const comparison = compareV3VsV4({ v3Cohort, v4Characterizations });

  // 5. Optional Gate 2 admission onto the retracted snapshot copy so the working
  // copy is immediately runnable through `world:fast-forward --days 7`.
  const admissions = [];
  if (admit && v4Candidates.length > 0) {
    const infraDriver = createSqliteStateInfraDriver({
      driverId: "genesis-lab-admit-sqlite",
      scopes: { world_kernel: workingCopyPath },
    });
    const storage = { infraDriver, stateScopeId: "world_kernel", initializeSchema: false };
    for (const candidate of v4Candidates) {
      const char = v4Characterizations.find((c) => c.threadId === candidate.threadId);
      if (char && char.admissionVerdict !== null) continue;
      admissions.push(admitChildhoodV4Candidate({
        storage,
        databasePath: workingCopyPath,
        threadId: candidate.threadId,
        candidate,
        reGenesisAt,
        reason: PILOT_RE_GENESIS_REASON,
        neighbourhoodPlaces: readNeighbourhoodPlacesForCandidate(candidate),
      }));
    }
  }

  const totalCalls = perBirthCosts.reduce((s, c) => s + c.calls, 0);
  const liveCalls = perBirthCosts.reduce((s, c) => s + (c.liveCalls ?? c.calls), 0);
  const diskCachedCalls = perBirthCosts.reduce((s, c) => s + (c.diskCachedCalls ?? 0), 0);
  const inputTokens = perBirthCosts.reduce((s, c) => s + c.inputTokens, 0);
  const cachedInputTokens = perBirthCosts.reduce((s, c) => s + c.cachedInputTokens, 0);
  const outputTokens = perBirthCosts.reduce((s, c) => s + c.outputTokens, 0);
  const totalUsd = Math.round(perBirthCosts.reduce((s, c) => s + c.usd, 0) * 10000) / 10000;
  const liveUsd = Math.round(perBirthCosts.reduce((s, c) => s + (c.liveUsd ?? c.usd), 0) * 10000) / 10000;
  const cost = Object.freeze({
    totalCalls,
    liveCalls,
    diskCachedCalls,
    inputTokens,
    cachedInputTokens,
    outputTokens,
    cacheHitRate: inputTokens > 0 ? Math.round((cachedInputTokens / inputTokens) * 1000) / 1000 : 0,
    totalUsd,
    liveUsd,
    meanUsdPerBirth: perBirthCosts.length > 0 ? Math.round((totalUsd / perBirthCosts.length) * 10000) / 10000 : 0,
    perBirth: Object.freeze(perBirthCosts),
  });

  const result = Object.freeze({
    snapshotSource: snapshotPath,
    workingCopyPath,
    reGenesisAt,
    reason: PILOT_RE_GENESIS_REASON,
    cohort: Object.freeze(cohort),
    retractions: Object.freeze(retractions),
    v3Cohort: Object.freeze(v3Cohort),
    v4Characterizations: Object.freeze(v4Characterizations),
    admissions: Object.freeze(admissions),
    comparison,
    cost,
  });

  writeFileSync(path.join(outDir, "report.json"), `${JSON.stringify(result, null, 2)}\n`, "utf8");
  writeFileSync(path.join(outDir, "report.md"), formatGenesisLabReport(result), "utf8");
  return result;
}

function parseCliArgs(argv) {
  const out = {
    snapshot: null,
    only: null,
    count: 8,
    outDir: null,
    reGenesisAt: new Date().toISOString(),
    retract: true,
    admit: true,
    candidatesPath: null,
    model: "gpt-5.6-sol",
    tier: "flex",
  };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === "--snapshot") out.snapshot = argv[++i];
    else if (a === "--only") out.only = String(argv[++i] ?? "").split(",").map((s) => s.trim()).filter(Boolean);
    else if (a === "--count") out.count = Number(argv[++i]);
    else if (a === "--out") out.outDir = argv[++i];
    else if (a === "--re-genesis-at") out.reGenesisAt = argv[++i];
    else if (a === "--no-retract") out.retract = false;
    else if (a === "--no-admit") out.admit = false;
    else if (a === "--candidates") out.candidatesPath = argv[++i];
    else if (a === "--model") out.model = argv[++i];
    else if (a === "--tier") out.tier = argv[++i];
  }
  return out;
}

async function main() {
  const args = parseCliArgs(process.argv.slice(2));
  const snapshotPath = args.snapshot ?? latestSnapshotPath();
  if (!snapshotPath) {
    throw new Error("No World snapshot found in .fibre/snapshots; pass --snapshot <path>");
  }
  const stamp = new Date().toISOString().replace(/[:.]/gu, "-");
  const outDir = args.outDir ?? path.join(".fibre/genesis-lab", stamp);
  const candidates = args.candidatesPath
    ? JSON.parse(readFileSync(args.candidatesPath, "utf8"))
    : null;
  const result = await runGenesisLab({
    snapshotPath,
    outDir,
    only: args.only,
    count: args.count,
    reGenesisAt: args.reGenesisAt,
    retract: args.retract,
    admit: args.admit,
    candidates,
    defaultModel: args.model,
    defaultTier: args.tier,
  });
  process.stdout.write(formatGenesisLabReport(result));
  process.stdout.write(`artifacts: ${outDir}\n`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    process.stderr.write(`population:genesis-lab failed: ${error?.message ?? error}\n`);
    process.exitCode = 1;
  });
}
