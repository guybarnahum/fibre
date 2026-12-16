// Pure data model for Fibre's canonical Goal Tree & Acceptance Scorecard
// (docs/validation/goal-tree-scorecard.md). Zero DOM dependencies.
// Baseline data is generated from docs/validation/goal-tree-scorecard.md via
// npm run scorecard:sync (never hand-edited here).

import {
  BASELINE_GOAL_SCORECARD,
  PILLAR_META,
} from "./generated/goal-scorecard.mjs";

export { BASELINE_GOAL_SCORECARD, PILLAR_META };

const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
const round2 = (value) => Math.round(value * 100) / 100;

// Enforce the (R) rehearsal rule: rehearsal-only positive scores are capped at 50%.
export function effectiveLeafScore(rawScore, { rehearsal = false, alreadyCapped = false } = {}) {
  const numeric = Number(rawScore);
  if (!Number.isFinite(numeric)) return 0;
  const bounded = clamp(numeric, -1, 1);
  if (rehearsal && !alreadyCapped && bounded > 0) return round2(bounded * 0.5);
  return round2(bounded);
}

export function normalizeGoalScorecard(raw = BASELINE_GOAL_SCORECARD) {
  const input = raw && typeof raw === "object" ? raw : BASELINE_GOAL_SCORECARD;
  const baselineById = new Map(BASELINE_GOAL_SCORECARD.leaves.map((leaf) => [leaf.id, leaf]));
  const incomingLeaves = Array.isArray(input.leaves) ? input.leaves : [];
  const incomingById = new Map(incomingLeaves.map((leaf) => [leaf.id, leaf]));
  const mergedRaw = BASELINE_GOAL_SCORECARD.leaves.map((base) => {
    const patch = incomingById.get(base.id);
    return patch ? { ...base, ...patch } : base;
  });
  for (const extra of incomingLeaves) {
    if (!baselineById.has(extra.id)) mergedRaw.push(extra);
  }
  const rawLeaves = incomingLeaves.length ? mergedRaw : BASELINE_GOAL_SCORECARD.leaves;
  const globalRehearsal = Boolean(input.rehearsal);

  const leaves = rawLeaves.map((entry) => {
    const base = baselineById.get(entry.id) ?? {};
    const patch = incomingById.get(entry.id);
    const rehearsal = Boolean(patch ? (patch.rehearsal ?? globalRehearsal) : entry.rehearsal);
    const score = effectiveLeafScore(entry.score ?? base.score ?? 0, {
      rehearsal,
      alreadyCapped: Boolean(entry.capped ?? entry.alreadyCapped),
    });
    const evidenceKind = entry.evidenceKind
      ?? (score === 0 ? "untested" : (base.evidenceKind ?? "behavioral"));
    return Object.freeze({
      id: String(entry.id ?? base.id ?? "G?.?"),
      parent: String(entry.parent ?? base.parent ?? String(entry.id ?? "").split(".")[0]),
      name: String(entry.name ?? base.name ?? entry.id ?? "Goal"),
      score,
      rawScore: round2(clamp(Number(entry.score ?? base.score ?? 0) || 0, -1, 1)),
      rehearsal,
      evidenceKind,
      activePush: Boolean(entry.activePush ?? base.activePush ?? false),
      observed: entry.observed ?? base.observed ?? "",
      formula: entry.formula ?? base.formula ?? "",
      validationCheck: entry.validationCheck ?? base.validationCheck ?? null,
      falsificationTrigger: entry.falsificationTrigger ?? base.falsificationTrigger ?? null,
      falsified: Boolean(entry.falsified),
      gap: entry.gap ?? base.gap ?? "",
      subChecks: Array.isArray(entry.subChecks) ? entry.subChecks : null,
      deepLink: entry.deepLink ?? base.deepLink ?? "/goals",
    });
  });

  const pillars = PILLAR_META.map((meta) => {
    const group = leaves.filter((leaf) => leaf.parent === meta.id);
    const mean = group.length ? round2(group.reduce((sum, item) => sum + item.score, 0) / group.length) : 0;
    const minLeaf = group.length ? group.reduce((best, item) => (item.score < best.score ? item : best), group[0]) : null;
    const tested = group.filter((item) => item.score !== 0).length;
    const behavioralTested = group.filter((item) => item.score !== 0 && item.evidenceKind === "behavioral").length;
    const atTarget = group.filter((item) => item.score >= 1).length;
    const rehearsalCount = group.filter((item) => item.rehearsal && item.score > 0).length;
    const structuralOnly = tested > 0 && behavioralTested === 0;
    return Object.freeze({
      ...meta,
      mean,
      minLeafScore: minLeaf?.score ?? 0,
      minLeafId: minLeaf?.id ?? null,
      tested,
      total: group.length,
      behavioralTested,
      atTarget,
      rehearsalCount,
      structuralOnly,
      leaves: Object.freeze(group),
    });
  });

  const allScores = leaves.map((leaf) => leaf.score);
  const g0Mean = allScores.length ? round2(allScores.reduce((a, b) => a + b, 0) / allScores.length) : 0;
  const g0Min = leaves.length ? leaves.reduce((best, item) => (item.score < best.score ? item : best), leaves[0]) : null;
  const northStar = Object.freeze({
    id: "G0",
    name: "Well-incorporated digital economic entities",
    mean: g0Mean,
    minLeafScore: g0Min?.score ?? 0,
    minLeafId: g0Min?.id ?? null,
    tested: leaves.filter((leaf) => leaf.score !== 0).length,
    total: leaves.length,
    behavioralTested: leaves.filter((leaf) => leaf.score !== 0 && leaf.evidenceKind === "behavioral").length,
    atTarget: leaves.filter((leaf) => leaf.score >= 1).length,
    rehearsalCount: leaves.filter((leaf) => leaf.rehearsal && leaf.score > 0).length,
  });

  return Object.freeze({
    contract: input.contract ?? "fibre-goal-scorecard-v0.1",
    asOf: input.asOf ?? new Date().toISOString().slice(0, 10),
    source: input.source ?? "loaded",
    environment: input.environment ?? (globalRehearsal ? "rehearsal" : "staging"),
    gitSha: input.gitSha ?? null,
    rehearsal: globalRehearsal,
    note: input.note ?? null,
    northStar,
    pillars: Object.freeze(pillars),
    leaves: Object.freeze(leaves),
  });
}

export function compareScorecards(primary, comparison) {
  if (!comparison) return new Map();
  const baseById = new Map(primary.leaves.map((leaf) => [leaf.id, leaf]));
  const deltas = new Map();
  for (const leaf of comparison.leaves) {
    const prior = baseById.get(leaf.id);
    if (!prior) continue;
    deltas.set(leaf.id, Object.freeze({
      before: prior.score,
      after: leaf.score,
      delta: round2(leaf.score - prior.score),
      rehearsal: leaf.rehearsal,
    }));
  }
  return deltas;
}

export function formatScore(score) {
  const value = Number(score ?? 0);
  if (!Number.isFinite(value) || value === 0) return "0.00";
  return `${value > 0 ? "+" : ""}${value.toFixed(2)}`;
}

// Pure SVG geometry for a centered [-1, +1] bipolar score bar (CSP-safe).
export function bipolarBarGeometry(score, { width = 120, height = 12 } = {}) {
  const value = clamp(Number(score ?? 0) || 0, -1, 1);
  const mid = width / 2;
  const span = Math.abs(value) * mid;
  const x = value >= 0 ? mid : mid - span;
  const tone = value > 0 ? "pos" : value < 0 ? "neg" : "zero";
  return Object.freeze({
    width,
    height,
    mid,
    barX: Math.round(x * 10) / 10,
    barWidth: Math.round(span * 10) / 10,
    tone,
  });
}
