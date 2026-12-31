// Role in Fibre: Pure smoke and Day-1 checkpoint gate evaluators, genome-spread
// smoke cohort selector, and additive expectation parser for layered fast-forward
// rehearsals (tool-layer only; never reads wall clock as World time).
import { DatabaseSync } from "node:sqlite";
import { threadLifeEpoch } from "#services/world-kernel/src/world-state-storage.mjs";
import { measureMomentsAndM1 } from "../validation/social-moments-metrics.mjs";

export const DEFAULT_SMOKE_MODEL = "openai:gpt-5.6-terra";
export const DEFAULT_SMOKE_HOURS = 8;
export const DEFAULT_SMOKE_THREADS = 2;
export const DEFAULT_SMOKE_MAX_COST = 0.5;
export const DEFAULT_CHECKPOINT_DAY = 1;
export const DEFAULT_MAX_DAY1_COST = 0.42;

// Runaway safety guards per Thread-day (not quality targets).
export const RUNAWAY_JOB_CAPS = Object.freeze({
  "experience.livelihood-formation": 2,
  "interior.flight-plan": 5,
  "experience.consolidation": 12,
  "body.interoception": 18,
});

// Prompt-cache sanity floors: warnings on Layer 1 smoke (since smaller models
// can have different provider cache floors), hard halts on Layer 2 checkpoint.
export const CACHE_SANITY_FLOORS = Object.freeze({
  "world.happening": Object.freeze({ minCalls: 5, minHitRate: 0.4 }),
  "interior.flight-plan": Object.freeze({ minCalls: 5, minHitRate: 0.2 }),
});

export const EXPECTATION_METRICS = Object.freeze([
  "proposals",
  "agreed",
  "kept",
  "liveTurns",
  "pairsMet",
  "warmPairs",
  "toldAbout",
  "friendLearned",
  "friendVisited",
  "meanFelt",
  "occasionMoments",
  "talkMoments",
  "sharedMoments",
  "costPerThreadDay",
  "bids",
  "contracts",
  "accepted",
]);

const EXPECTATION_METRIC_SET = new Set(EXPECTATION_METRICS);
const DAY_MS = 86_400_000;

function urgeOrientation(genome, family) {
  const loci = Array.isArray(genome?.urgeProjection)
    ? genome.urgeProjection
    : (Array.isArray(genome?.urgeProjection?.loci) ? genome.urgeProjection.loci : []);
  const found = loci.find((locus) => locus?.family === family);
  return typeof found?.orientation === "string" && found.orientation.trim() !== ""
    ? found.orientation.trim()
    : "unspecified";
}

// Deterministically select up to `maxCount` Threads spread across distinct
// social_contact and exploration urge orientations from their genomes, without
// using Thread names. Returns chosen orientations for the smoke summary.
export function selectSmokeCohort(threads, { maxCount = DEFAULT_SMOKE_THREADS } = {}) {
  if (!Array.isArray(threads)) throw new TypeError("selectSmokeCohort requires an array of Threads");
  if (!Number.isSafeInteger(maxCount) || maxCount < 1) {
    throw new TypeError("selectSmokeCohort maxCount must be a positive integer");
  }
  const normalized = threads
    .map((item) => ({
      threadId: item.threadId,
      social: urgeOrientation(item.genome, "social_contact"),
      exploration: urgeOrientation(item.genome, "exploration"),
    }))
    .sort((a, b) => String(a.threadId).localeCompare(String(b.threadId)));

  if (normalized.length <= maxCount) {
    return Object.freeze({
      selectedIds: Object.freeze(normalized.map((t) => t.threadId)),
      restedIds: Object.freeze([]),
      orientations: Object.freeze(normalized.map((t) => `social_contact=${t.social}, exploration=${t.exploration}`)),
    });
  }

  const remaining = [...normalized];
  const chosen = [];
  const seenPairs = new Set();
  const seenSocial = new Set();
  const seenExploration = new Set();

  while (chosen.length < maxCount && remaining.length > 0) {
    let bestIndex = 0;
    let bestScore = -1;
    for (let i = 0; i < remaining.length; i += 1) {
      const cand = remaining[i];
      const pair = `${cand.social}|${cand.exploration}`;
      let score = 0;
      if (!seenPairs.has(pair)) score += 4;
      if (!seenSocial.has(cand.social)) score += 2;
      if (!seenExploration.has(cand.exploration)) score += 2;
      if (score > bestScore) {
        bestScore = score;
        bestIndex = i;
      }
    }
    const [picked] = remaining.splice(bestIndex, 1);
    chosen.push(picked);
    seenPairs.add(`${picked.social}|${picked.exploration}`);
    seenSocial.add(picked.social);
    seenExploration.add(picked.exploration);
  }

  const selectedSet = new Set(chosen.map((t) => t.threadId));
  return Object.freeze({
    selectedIds: Object.freeze(chosen.map((t) => t.threadId)),
    restedIds: Object.freeze(normalized.filter((t) => !selectedSet.has(t.threadId)).map((t) => t.threadId)),
    orientations: Object.freeze(chosen.map((t) => `social_contact=${t.social}, exploration=${t.exploration}`)),
  });
}

// Parse repeatable `--expect-day1` expressions like "proposals>=1" or "costPerThreadDay<=0.38".
export function parseExpectations(expressions = []) {
  const list = Array.isArray(expressions) ? expressions : [expressions];
  return list.map((raw) => {
    const text = String(raw ?? "").trim();
    const match = /^([A-Za-z][A-Za-z0-9_]*)\s*(>=|<=|==|>|<|=)\s*(-?\d+(?:\.\d+)?)$/u.exec(text);
    if (!match) {
      throw new TypeError(`invalid --expect-day1 expression "${text}": expected <metric><op><number> (e.g. proposals>=1)`);
    }
    const [, metric, rawOp, rawVal] = match;
    if (!EXPECTATION_METRIC_SET.has(metric)) {
      throw new TypeError(`unknown --expect-day1 metric "${metric}"; allowed: ${EXPECTATION_METRICS.join(", ")}`);
    }
    const op = rawOp === "=" ? "==" : rawOp;
    const target = Number(rawVal);
    if (!Number.isFinite(target)) {
      throw new TypeError(`invalid --expect-day1 threshold in "${text}"`);
    }
    return Object.freeze({ raw: text, metric, op, target });
  });
}

function compareMetric(actual, op, target) {
  if (!Number.isFinite(actual)) return false;
  if (op === ">=") return actual >= target;
  if (op === "<=") return actual <= target;
  if (op === ">") return actual > target;
  if (op === "<") return actual < target;
  if (op === "==") return Math.abs(actual - target) < 1e-9;
  return false;
}

export function cacheStatsFromCalls(modelCalls = []) {
  const buckets = new Map();
  for (const call of modelCalls) {
    if (call?.inputTokens === undefined || call?.inputTokens === null) continue;
    const job = String(call.prompt ?? call.kind ?? "unknown").split("@")[0];
    let row = buckets.get(job);
    if (!row) {
      row = { calls: 0, inputTokens: 0, cachedInputTokens: 0, hitRate: 0 };
      buckets.set(job, row);
    }
    row.calls += 1;
    row.inputTokens += Number(call.inputTokens ?? 0);
    row.cachedInputTokens += Number(call.cachedInputTokens ?? 0);
  }
  const out = {};
  for (const [job, row] of buckets.entries()) {
    row.hitRate = row.inputTokens > 0 ? row.cachedInputTokens / row.inputTokens : 0;
    out[job] = Object.freeze({ ...row });
  }
  return Object.freeze(out);
}

function tableExists(db, name) {
  return Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(name));
}

// Read checkpoint/smoke metrics directly from the rehearsal's World SQLite DB
// and in-memory telemetry. Strictly virtual World time (`from`..`to`).
export function collectCheckpointMetrics({
  sqlitePath,
  from,
  to,
  living = [],
  jobs = {},
  cost = 0,
  failures = 0,
  bodyFaults = 0,
  wallClockReads = [],
  modelCalls = [],
  economySummary = null,
}) {
  const livingIds = living.map((item) => typeof item === "string" ? item : item.threadId);
  const livingRows = living.map((item) => typeof item === "string" ? { threadId: item, name: item } : item);
  const awakeThreads = livingIds.length;
  const elapsedDays = Math.max(0.01, (Date.parse(to) - Date.parse(from)) / DAY_MS);
  const threadDays = Math.max(0.01, awakeThreads * elapsedDays);

  const db = new DatabaseSync(sqlitePath, { readOnly: true });
  let plansByThread = {};
  let situationsByThread = {};
  let livelihoodsFormed = 0;
  let hasLivelihoodTable = false;
  let meanFelt = 0;
  let measuredExperiences = 0;
  let social = null;

  try {
    const hasPlans = tableExists(db, "lived_now_plans");
    const hasSits = tableExists(db, "current_situation_records");
    hasLivelihoodTable = tableExists(db, "thread_livelihood");
    const hasExps = tableExists(db, "thread_encounter_experiences");

    for (const threadId of livingIds) {
      const ep = threadLifeEpoch(db, threadId) ?? "";
      const floor = ep > from ? ep : from;
      plansByThread[threadId] = hasPlans
        ? Number(db.prepare("SELECT COUNT(*) AS n FROM lived_now_plans WHERE subject_thread_id=? AND plan_kind='personal' AND authored_at>=? AND authored_at<=?").get(threadId, floor, to)?.n ?? 0)
        : 0;
      situationsByThread[threadId] = hasSits
        ? Number(db.prepare("SELECT COUNT(*) AS n FROM current_situation_records WHERE thread_id=? AND established_at>=? AND established_at<=?").get(threadId, floor, to)?.n ?? 0)
        : 0;
      if (hasLivelihoodTable) {
        const hasLive = Number(db.prepare("SELECT COUNT(*) AS n FROM thread_livelihood WHERE thread_id=? AND as_of>=?").get(threadId, floor)?.n ?? 0) > 0;
        if (hasLive) livelihoodsFormed += 1;
      }
    }

    if (hasExps && livingIds.length > 0) {
      const placeholders = livingIds.map(() => "?").join(",");
      const row = db.prepare(`
        SELECT COUNT(*) AS n, AVG(felt_intensity) AS avg_felt
        FROM thread_encounter_experiences
        WHERE thread_id IN (${placeholders}) AND occurred_at>=? AND occurred_at<=? AND felt_intensity IS NOT NULL
      `).get(...livingIds, from, to);
      measuredExperiences = Number(row?.n ?? 0);
      meanFelt = measuredExperiences > 0 && Number.isFinite(Number(row?.avg_felt))
        ? Math.round(Number(row.avg_felt) * 1000) / 1000
        : 0;
    }

    // Hydrate co-present partners from encounter_story_thread_presence so
    // pairsMet counts every living pair that actually met in [from, to], even
    // before any moment row is written.
    const partnersByThread = new Map(livingIds.map((id) => [id, new Set()]));
    if (livingIds.length > 1 && tableExists(db, "encounter_story_thread_presence") && tableExists(db, "encounter_story_records")) {
      const rows = db.prepare(`
        SELECT p.encounter_ref, p.thread_id
        FROM encounter_story_thread_presence p
        JOIN encounter_story_records s ON s.encounter_id = p.encounter_ref
        WHERE s.occurred_at > ? AND s.occurred_at <= ?
      `).all(from, to);
      const byEnc = new Map();
      for (const row of rows) {
        if (!partnersByThread.has(row.thread_id)) continue;
        let list = byEnc.get(row.encounter_ref);
        if (!list) { list = []; byEnc.set(row.encounter_ref, list); }
        list.push(row.thread_id);
      }
      for (const ids of byEnc.values()) {
        if (ids.length < 2) continue;
        for (const a of ids) {
          for (const b of ids) {
            if (a !== b) partnersByThread.get(a).add(b);
          }
        }
      }
    }
    const livingWithPartners = livingRows.map((row) => ({
      ...row,
      partners: [...(partnersByThread.get(row.threadId) ?? [])],
    }));

    social = measureMomentsAndM1({ db, living: livingWithPartners, from, to, costUsd: cost });
  } finally {
    db.close();
  }

  const cacheStats = cacheStatsFromCalls(modelCalls);
  const judgeCost = Number(jobs["economic.buyer-judge"]?.cost ?? 0);
  const threadCost = Math.max(0, Number(cost) - judgeCost);
  const costPerThreadDay = awakeThreads > 0 ? Math.round((threadCost / threadDays) * 10000) / 10000 : 0;

  return Object.freeze({
    from,
    to,
    elapsedDays: Math.round(elapsedDays * 100) / 100,
    awakeThreads,
    threadDays: Math.round(threadDays * 100) / 100,
    cost: Math.round(Number(cost) * 10000) / 10000,
    costPerThreadDay,
    failures: Number(failures ?? 0),
    bodyFaults: Number(bodyFaults ?? 0),
    wallClockReads: Array.isArray(wallClockReads) ? wallClockReads.length : Number(wallClockReads ?? 0),
    jobs,
    cacheStats,
    plansByThread,
    situationsByThread,
    hasLivelihoodTable,
    livelihoodsFormed,
    measuredExperiences,
    meanFelt,
    proposals: social?.appointments?.proposeBeats ?? 0,
    agreed: social?.appointments?.agreed ?? 0,
    kept: social?.appointments?.kept ?? 0,
    liveTurns: Number(jobs["social.live-turn"]?.calls ?? 0),
    pairsMet: social?.warmth?.pairsMet ?? 0,
    warmPairs: social?.warmth?.warmPositive ?? 0,
    toldAbout: social?.toldAbout?.felt ?? 0,
    friendLearned: social?.friendVenues?.learned ?? 0,
    friendVisited: social?.friendVenues?.visited ?? 0,
    occasionMoments: social?.moments?.occasions ?? 0,
    talkMoments: social?.moments?.talk ?? 0,
    sharedMoments: social?.moments?.shared ?? 0,
    bids: Number(economySummary?.bids ?? 0),
    contracts: Number(economySummary?.contracts ?? 0),
    accepted: Number(economySummary?.verdicts?.accepted ?? 0),
  });
}

function buildStructuralChecks(metrics, { cacheAsWarning }) {
  const checks = [];
  const add = (name, ok, detail, { warnOnly = false } = {}) => {
    checks.push(Object.freeze({
      name,
      status: ok ? "pass" : (warnOnly ? "warn" : "fail"),
      detail,
    }));
  };

  add("failures", metrics.failures === 0, `failures=${metrics.failures} (expected 0)`);
  add("bodyFaults", metrics.bodyFaults === 0, `bodyFaults=${metrics.bodyFaults} (expected 0)`);
  add("wallClockReads", metrics.wallClockReads === 0, `wallClockReads=${metrics.wallClockReads} (expected 0)`);

  const planEntries = Object.entries(metrics.plansByThread ?? {});
  const zeroPlanCount = planEntries.filter(([, count]) => count < 1).length;
  add("allThreadsPlanned", zeroPlanCount === 0, `${planEntries.length - zeroPlanCount}/${planEntries.length} Threads formed >=1 plan`);

  const sitEntries = Object.entries(metrics.situationsByThread ?? {});
  const zeroSitCount = sitEntries.filter(([, count]) => count < 1).length;
  add("allThreadsEnacted", zeroSitCount === 0, `${sitEntries.length - zeroSitCount}/${sitEntries.length} Threads enacted >=1 situation`);

  // On sub-day smoke runs (e.g. 8h), floor the denominator at 1 day per awake
  // Thread so fixed once-at-startup jobs (formative livelihood, initial plan)
  // never false-halt while genuine runaway loops still trip immediately.
  const rawThreadDays = Math.max(0.25, Number(metrics.threadDays ?? 1));
  const rateThreadDays = metrics.elapsedDays < 1 && metrics.awakeThreads > 0
    ? Math.max(metrics.awakeThreads, rawThreadDays)
    : rawThreadDays;
  for (const [job, capPerThreadDay] of Object.entries(RUNAWAY_JOB_CAPS)) {
    const calls = Number(metrics.jobs?.[job]?.calls ?? 0);
    const rate = calls / rateThreadDays;
    add(
      `runaway:${job}`,
      rate <= capPerThreadDay,
      `${job}=${calls} (${rate.toFixed(1)}/Thread-day, cap <=${capPerThreadDay})`,
    );
  }

  for (const [job, rule] of Object.entries(CACHE_SANITY_FLOORS)) {
    const stat = metrics.cacheStats?.[job];
    if (!stat || stat.calls < rule.minCalls) continue;
    const pct = Math.round(stat.hitRate * 100);
    const minPct = Math.round(rule.minHitRate * 100);
    add(
      `cache:${job}`,
      stat.hitRate >= rule.minHitRate,
      `${job} cache=${pct}% over ${stat.calls} calls (floor >=${minPct}%)`,
      { warnOnly: cacheAsWarning },
    );
  }

  return checks;
}

// Layer 1 Smoke Gate: model-independent structural invariants only.
// Prompt-cache checks are warnings (never halts) because smaller smoke models
// can have different provider cache floors than production models.
export function evaluateSmokeGate(metrics) {
  const checks = buildStructuralChecks(metrics, { cacheAsWarning: true });
  const failed = checks.filter((c) => c.status === "fail").map((c) => `${c.name}: ${c.detail}`);
  const warnings = checks.filter((c) => c.status === "warn").map((c) => `${c.name}: ${c.detail}`);
  return Object.freeze({
    layer: "smoke",
    at: metrics.to ?? null,
    verdict: failed.length === 0 ? "pass" : "fail",
    failed: Object.freeze(failed),
    warnings: Object.freeze(warnings),
    checks: Object.freeze(checks),
  });
}

// Layer 2 Day-1 Checkpoint Gate: structural + cache + cost + basic pulse,
// plus any optional caller-supplied `--expect-day1` checks.
export function evaluateCheckpointGate(metrics, {
  day = DEFAULT_CHECKPOINT_DAY,
  maxDay1Cost = DEFAULT_MAX_DAY1_COST,
  expectations = [],
} = {}) {
  const checks = buildStructuralChecks(metrics, { cacheAsWarning: false });
  const add = (name, ok, detail) => {
    checks.push(Object.freeze({ name, status: ok ? "pass" : "fail", detail }));
  };

  add(
    "costPerThreadDay",
    metrics.costPerThreadDay <= maxDay1Cost,
    `cost=$${Number(metrics.costPerThreadDay).toFixed(3)}/Thread-day (cap <=$${Number(maxDay1Cost).toFixed(2)})`,
  );
  add("meanFelt", Number(metrics.meanFelt) > 0, `meanFelt=${Number(metrics.meanFelt).toFixed(3)} (expected >0)`);
  if (metrics.hasLivelihoodTable && metrics.awakeThreads > 0) {
    add(
      "livelihoods",
      metrics.livelihoodsFormed >= metrics.awakeThreads,
      `livelihoods=${metrics.livelihoodsFormed}/${metrics.awakeThreads}`,
    );
  }
  if (metrics.awakeThreads >= 4) {
    add("pairsMet", Number(metrics.pairsMet) >= 1, `pairsMet=${metrics.pairsMet} (expected >=1)`);
  }

  for (const exp of expectations) {
    const actual = Number(metrics[exp.metric]);
    const ok = compareMetric(actual, exp.op, exp.target);
    add(`expect:${exp.raw}`, ok, `${exp.metric}=${Number.isFinite(actual) ? actual : "n/a"} (expected ${exp.op}${exp.target})`);
  }

  const failed = checks.filter((c) => c.status === "fail").map((c) => `${c.name}: ${c.detail}`);
  const warnings = checks.filter((c) => c.status === "warn").map((c) => `${c.name}: ${c.detail}`);
  return Object.freeze({
    layer: "checkpoint",
    day,
    at: metrics.to ?? null,
    verdict: failed.length === 0 ? "pass" : "fail",
    failed: Object.freeze(failed),
    warnings: Object.freeze(warnings),
    checks: Object.freeze(checks),
    metrics: Object.freeze({
      awakeThreads: metrics.awakeThreads,
      costPerThreadDay: metrics.costPerThreadDay,
      meanFelt: metrics.meanFelt,
      livelihoodsFormed: metrics.livelihoodsFormed,
      pairsMet: metrics.pairsMet,
      proposals: metrics.proposals,
      liveTurns: metrics.liveTurns,
    }),
  });
}

export function formatGateReport(title, result) {
  const tag = result.verdict === "pass" ? "PASS" : "FAIL";
  const lines = [`${title}: ${tag}${result.at ? ` (at ${result.at.slice(0, 16)}Z)` : ""}`];
  if (result.metrics) {
    const m = result.metrics;
    const liv = m.awakeThreads ? `${m.livelihoodsFormed}/${m.awakeThreads}` : `${m.livelihoodsFormed}`;
    lines.push(`  cost=$${Number(m.costPerThreadDay).toFixed(2)}/Td · meanFelt=${Number(m.meanFelt).toFixed(2)} · livelihoods=${liv} · pairsMet=${m.pairsMet} · liveTurns=${m.liveTurns} · proposals=${m.proposals}`);
  }
  for (const line of result.failed) lines.push(`  [FAIL] ${line}`);
  for (const line of result.warnings) lines.push(`  [WARN] ${line}`);
  if (result.verdict === "pass" && result.warnings.length === 0) {
    lines.push(`  all ${result.checks.length} checks passed`);
  }
  return lines.join("\n");
}
