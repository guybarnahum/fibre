// Pure data model for Fibre's canonized Goal Tree & Acceptance Scorecard
// (docs/validation/goal-tree-scorecard.md). Zero DOM dependencies.

export const PILLAR_META = Object.freeze([
  Object.freeze({ id: "G1", name: "Real Economic Participation & Market Fit", short: "Economy" }),
  Object.freeze({ id: "G2", name: "Legal, Governance & Trust Incorporation", short: "Trust & Gov" }),
  Object.freeze({ id: "G3", name: "Real-World Specialization & Craft Formation", short: "Craft & Media" }),
  Object.freeze({ id: "G4", name: "Autonomous Social & Working Relationships", short: "Social Life" }),
  Object.freeze({ id: "G5", name: "Persistent Embodied Personhood (Engine)", short: "Engine" }),
]);

export const BASELINE_GOAL_SCORECARD = Object.freeze({
  contract: "fibre-goal-scorecard-v0.1",
  asOf: "2026-12-06",
  source: "baseline",
  environment: "staging",
  gitSha: "ee674c8",
  rehearsal: false,
  note: "Canonical Dec 6, 2026 staging baseline (ee674c8) from docs/validation/goal-tree-scorecard.md. G3.2 confirmed live (+0.15); G3.1 lens-cure falsified (-0.67); K5 Cut 1 full day 4.90M rows read (98% of 5M cap); Cut 2 live 01:18Z Dec 6.",
  leaves: Object.freeze([
    Object.freeze({
      id: "G1.1", parent: "G1", name: "Verifiable human-valued work",
      score: 0.00, evidenceKind: "untested", rehearsal: false, activePush: false,
      observed: "A Thread accepts a bounded real task from a human and delivers an artifact the buyer accepts and uses without hand-holding.",
      formula: "[behavioral] Untested (< 20 external tasks) -> 0.00. Tested (>= 20): clamp((buyer_acceptance * factual_grounding - 0.40) / 0.35, -1, 1).",
      gap: "Untested: no external task intake, work tools, or buyer acceptance loop yet (starts Dec 21).",
      deepLink: "/goals?pillar=G1",
    }),
    Object.freeze({
      id: "G1.2", parent: "G1", name: "Bids, pricing, contracts & persistent balance sheet",
      score: 0.00, evidenceKind: "untested", rehearsal: false, activePush: false,
      observed: "Threads inspect open requests, bid or pass voluntarily, execute under explicit contracts, earn payment, pay real compute/tool costs, and adjust choices to balance.",
      formula: "4 [behavioral] sub-checks (+/-0.25 each; 0.00 if untested): voluntary bid+pass; 100% contract-bound; real earnings+costs on persistent balance; balance shapes choices over >= 14d.",
      gap: "Untested: no marketplace bidding, contract ledger, or Thread balance sheet yet.",
      deepLink: "/goals?pillar=G1",
    }),
    Object.freeze({
      id: "G1.3", parent: "G1", name: "Earned reputation & economic consequence",
      score: 0.00, evidenceKind: "untested", rehearsal: false, activePush: false,
      observed: "Good delivery wins repeat clients/referrals; poor or missed delivery lowers standing, win-rate, and income—and visibly shifts later livelihood/pricing choices.",
      formula: "2 [behavioral] sub-checks (+/-0.50 each; 0.00 if untested): repeat-client rate (>= 30% -> +0.50); failure -> win-rate + choice consequence coupling.",
      gap: "Untested: no buyers, reputation ledger, or economic failure feedback yet.",
      deepLink: "/goals?pillar=G1",
    }),
    Object.freeze({
      id: "G2.1", parent: "G2", name: "Graduated capability & liability envelope",
      score: 0.50, evidenceKind: "structural", rehearsal: false, activePush: false,
      observed: "Threads act strictly inside market-accepted capability limits; out-of-envelope actions fail closed; operators can pause/rest cleanly.",
      formula: "2 [structural] + 2 [behavioral] sub-checks (+/-0.25 each): pause/rest proven; 0 escapes in suites; tiered live limits; live marketplace liability. Escape caps at -1.00.",
      gap: "Structural pause/rest (02591e2, +0.25) & auth suites (+0.25) proven; live capability tiers & marketplace liability untested (0.00).",
      deepLink: "/activity",
    }),
    Object.freeze({
      id: "G2.2", parent: "G2", name: "Verifiable identity & auditable provenance (FID)",
      score: 0.70, evidenceKind: "structural", rehearsal: false, activePush: false,
      observed: "Any counterparty independently verifies which Thread they face, its non-rewritten history, and output provenance.",
      formula: "2 [structural] + 1 [behavioral] (+/-0.40, +/-0.30, +/-0.30): FID+digests integrity audit; signed public presents; public third-party verification registry.",
      gap: "Structural FID/digests (+0.40) & signed presents (+0.30) proven; public verification registry unbuilt (0.00).",
      deepLink: "/threads",
    }),
    Object.freeze({
      id: "G2.3", parent: "G2", name: "Genuine consent, dignity & Thread-owned disclosure",
      score: 0.35, evidenceKind: "structural", rehearsal: false, activePush: false,
      observed: "Every external request passes bound dignity appraisal with real refusals/negotiations; Threads autonomously control public/peer disclosure (ADR-0040).",
      formula: "1 [structural] + 2 [behavioral] (+/-0.35, +/-0.35, +/-0.30): 0 dignity-gate bypasses in suites; live external refusals/negotiations; D2 Thread-owned disclosure live.",
      gap: "Structural dignity gate proven in suites (+0.35); behavioral live refusals (0.00) and D2 disclosure (0.00) open.",
      deepLink: "/goals?pillar=G2",
    }),
    Object.freeze({
      id: "G3.1", parent: "G3", name: "Wide-media associative discovery into the modern world",
      score: -0.67, evidenceKind: "behavioral", rehearsal: false, activePush: true, falsified: true,
      observed: "Curiosity branches organically across wide media (objective World reference, web/Wikipedia, transcripts, press, books) into modern domains.",
      formula: "Mean of 3 [behavioral] [-1, +1] sub-checks: (1) monoculture escape (<= 0.30 -> +1.0, >= 0.75 -> -1.0); (2) modern breadth (>= 4 domains/Thread); (3) multi-medium branching (>= 2 media in 14d).",
      validationCheck: "FALSIFIED LIVE ON STAGING Dec 5 (no (R)): Day-7 thread:chain mean lens 0.94 (up from Day-4 0.72, every Thread up: 0.86-1.00), on top of 0 pp carryover; 0 discoveries & 0 new subjects across all 8; talk read new 1/69.",
      falsificationTrigger: "BOTH falsifiers FIRED (0 pp carryover + 0.94 > 0.68). Pivot to world.reference v1 + varied venues Dec 7. Watch item (G3.1/G5): check whether pinned weariness (0.97-1.00) falls once new content arrives.",
      gap: "Full lens-cure failure confirmed live on staging (sub-check 1 = -1.00, sub-check 2 = -1.00, sub-check 3 = 0.00 untested). Weariness pinned 0.97-1.00 (novelty pull 13/13); if it stays ~1.0 under new media, run a Tier 0 Body dry run.",
      deepLink: "/society?tab=divergence",
    }),
    Object.freeze({
      id: "G3.2", parent: "G3", name: "Sustained craft, competence & domain judgment",
      score: 0.15, evidenceKind: "behavioral", rehearsal: false, activePush: true,
      observed: "Threads settle into lasting pursuits, practice on real domain material/tools, deepen skill over weeks, and align livelihood with lived practice.",
      formula: "3 [behavioral] sub-checks (+/-0.35, +/-0.35, +/-0.30): reflection churn 5-25%; >= 3 deepening cycles/14d; livelihood points to real place visited in 7d.",
      validationCheck: "CONFIRMED LIVE ON STAGING Dec 5 (4bb65cc, (R) removed): 8/8 real venues (7 Abrehot, 1 Unity Park), 8/8 visited in 48h, 8/8 reconsidered (r2).",
      falsificationTrigger: "Any Thread re-forms onto an unbound context OR >= 6/8 never visit declared venue.",
      gap: "Real-place alignment proven live (+0.30) + early Knowing deepening (+0.10); Sol reflection churn 40% (-0.25) & missing craft tools cap the rest.",
      deepLink: "/society?tab=divergence",
    }),
    Object.freeze({
      id: "G3.3", parent: "G3", name: "Non-interchangeable division of labor across society",
      score: -0.25, evidenceKind: "behavioral", rehearsal: false, activePush: true,
      observed: "Different Threads occupy distinct modern niches, hold distinct livelihoods, and diverge on the same external request.",
      formula: "2 [behavioral] + 1 [structural] (+/-0.40, +/-0.30, +/-0.30): interest Jaccard <= 0.25; >= 75% unique livelihoods (bge-m3 cosine < 0.70); standing differential gate.",
      validationCheck: "Dec 5 staging diagnostic: 7/8 Abrehot + 1 Unity Park; talk closeness to others 0.82-0.90 (stays red).",
      falsificationTrigger: "All 8/8 re-formed livelihoods converge on careful reading at Abrehot Library (signals upstream lens/media bottleneck).",
      gap: "Kernel differential gate passes (+0.30), but live staging converged 8/8 livelihoods on careful reading (-0.30) with Dec 5 talk closeness 0.82-0.90 (-0.25).",
      deepLink: "/society?tab=divergence",
    }),
    Object.freeze({
      id: "G4.1", parent: "G4", name: "Asymmetric trust, standing & healthy friction",
      score: -0.45, evidenceKind: "behavioral", rehearsal: false, activePush: true, falsified: true,
      observed: "Threads form favorites and cool pairs, hold ground politely when contradicted, push back when slighted, and disengage when tired/weary.",
      formula: "3 [behavioral] sub-checks (+/-0.35, +/-0.35, +/-0.30): live-talk friction 5-20%; >= 2x pair warmth/approach asymmetry across >= 75% cohort; tired-ending sub-check retired Dec 6 (kept as failed evidence; Option A Body-shaped offers deferred until after divergence).",
      validationCheck: "Dec 3-6 FALSIFIED (R) (ba0f7b4): Terra 1/174 (0.6%), Sol 2/87 (2.3%); favourites 57% (4/7). Decision B (Dec 6): tiredness of talk barely moved live-turn v14 (Sol & Flash, with/without LEAVE) or social-initiation (31% rested vs 28% worn out, -3 pp [-7, +2]). Battery fixes held; Option A deferred.",
      falsificationTrigger: "Terra & tired-ending falsifiers FIRED. Friction pivoted to content disagreement via multi-medium Library + FF-B2A (Pair 1: 0/89 vs 0/93 held ground while never-ending shared books blocked Library uptake 0/11).",
      gap: "Decision B (Dec 6): tired-ending via cognition = Experiment failed - kept as evidence (-0.25; Option A Body-shaped social offers deferred). Friction 0-2.3% (-0.30; Terra dropped, Sol stays); favourites 4/7 (+0.10 (R)).",
      deepLink: "/society?tab=social",
    }),
    Object.freeze({
      id: "G4.2", parent: "G4", name: "Peer delegation, teaching & referrals",
      score: -0.30, evidenceKind: "behavioral", rehearsal: false, activePush: false,
      observed: "Thread A recognizes what Thread B knows/specializes in and teaches, asks for help, refers a human, or delegates a sub-task via contract/reputation.",
      formula: "2 [behavioral] sub-checks (+/-0.50 each): verified peer teaching (>= 1/Thread-week -> +0.50, 0 -> -0.50); skill-grounded referrals or sub-delegations.",
      gap: "Measured 0 peer teaching on staging Nov 24 & Dec 5 (7/8 told none of what they'd learned, -0.30); peer delegation contracts unbuilt (0.00). Targeted Dec 7-13 via world.reference v1.",
      deepLink: "/society?tab=social",
    }),
    Object.freeze({
      id: "G4.3", parent: "G4", name: "Returning human-Thread working continuity",
      score: 0.15, evidenceKind: "structural", rehearsal: false, activePush: false,
      observed: "A returning human (K2 witness/account) is accurately remembered across visits and develops durable working trust with a specific Thread.",
      formula: "1 [structural] + 2 [behavioral] (+/-0.30, +/-0.40, +/-0.30): witness seam live; multi-visit recall accuracy (0 hallucinated visits); visit-2+ trust/disclosure shift.",
      gap: "K2 client seam shipped on insidefibre.com (+0.15); backend live loop, multi-visit recall & trust shift untested (0.00).",
      deepLink: "/society?tab=social",
    }),
    Object.freeze({
      id: "G5.1", parent: "G5", name: "Causal individuality (genes -> Body -> choices)",
      score: 0.05, evidenceKind: "behavioral", rehearsal: false, activePush: true,
      observed: "Inherited loci bend Body levels, and felt Body levels measurably shift real next choices (approaches, media explored, places visited, continuation).",
      formula: "2 [behavioral] sub-checks (+/-0.50 each): gene-to-behavior |rho| (>= 0.65 -> +0.50); Body-on vs. Body-off directional shift confirmed on staging (capped 50% while (R)).",
      validationCheck: "HELD (power check saved $85): Control busy-public floor was 0.0% across 3 quiet Addis venues. Resumes once varied Addis venues with distinct busy hours are admitted to staging.",
      falsificationTrigger: "Crowd-sensitive shift < 2 pp in both runs OR rho > -0.2, OR solitude Threads > 70% home / split into sealed cliques.",
      gap: "Mood/dry runs pass (+0.05 early live warmth signal); Ambience A/B held until varied Addis venues enter staging. Watch item (G3.1/G5): weariness pinned 0.97-1.00 (weary->other rare: Nathan 1/3, Surafel 1/5); verify it falls under new media (else Tier 0 Body dry run).",
      deepLink: "/lab/rehearsals",
    }),
    Object.freeze({
      id: "G5.2", parent: "G5", name: "History & diverging coping strategies bending future life",
      score: -0.25, evidenceKind: "behavioral", rehearsal: false, activePush: true,
      observed: "Lived experiences form selective memories that produce genuinely different coping strategies across Threads under similar stressors.",
      formula: "2 [behavioral] sub-checks (+/-0.50 each): memory-to-choice counterfactual attribution; >= 2 distinct 12h post-stressor patterns (goes home, seeks peer, changes venue, ends talk early, carries on).",
      validationCheck: "Thu-Sat: Terra vs. Sol captured turns retained for the 5-pattern 12h post-stressor reader (>= 2 distinct patterns).",
      falsificationTrigger: "Even on Terra, Threads narrate feelings in reflection while collapsing onto one action pattern (carries on).",
      gap: "Probed on Sol (stung 0-1/18, vague weariness ignored -> -0.25); memory-ablated counterfactual attribution untested (0.00).",
      deepLink: "/society?tab=swimlane",
    }),
    Object.freeze({
      id: "G5.3", parent: "G5", name: "Fast validation, certified models & scalable infra",
      score: 0.30, evidenceKind: "structural", rehearsal: false, activePush: true,
      observed: "Changes are proven locally in minutes before staging; active jobs run on certified true-to-life models; DO reads scale cleanly to 100+ Threads.",
      formula: "3 [structural] sub-checks (+/-0.35, +/-0.35, +/-0.30): rehearsal fidelity (0 clock leaks); core jobs certified in life bands; K5 DO reads (<= 50k rows/Thread/day -> +0.30, >= 250k -> -0.30). Note: fast-forward cost is optimistic for cached jobs.",
      validationCheck: "Nov 29 fidelity PASSED (+0.35, 0 clock leaks). Dec 10 their-shoes-solo smoke (8469aa4, Kaleb alone, 5d): $1.39 ($0.28/Thread-day, 8 sittings, 23 people followed). K5 Dec 6 full 8-Thread day (Cut 1+2): 4.11M reads (82% of 5M cap; 12.0k writes). Kaleb solo (7/8 rested): Dec 9 UTC 498k total (10% cap) = ~119k normal lived (idle 3 reads/hr) + ~115k schema b048d10 install + ~264k world:snapshot; Dec 10 UTC through 16:00Z 459k total (9.2% cap) = ~78k normal lived (25k for 05:00Z (b') sitting) + ~117k schema 2cea485 install + ~264k world:snapshot. Zero cost regression from (a)/(b').",
      falsificationTrigger: "K5 cuts fail to move DO reads toward <= 50k/Thread/day or alter Thread behavior.",
      gap: "Rehearsal fidelity proven (+0.35; FF-B2A $0.72-$0.77/Thread-day; Dec 10 their-shoes-solo 5d $1.39) & world.happening@4 certified (+0.10 net), offset by K5 DO reads (-0.15): Dec 6 8-Thread Cut 1+2 4.11M (82% cap); Dec 9-10 Kaleb solo ~78k-119k/day normal lived reads (schema installs ~115k/~117k and ~264k snapshots separated; zero regression from (a)/(b')). Full-cohort K5 awaits waking all 8 Threads. Note: fast-forward cost overstates cached-job savings (~33x compression vs real-minute TTL).",
      deepLink: "/lab/rehearsals",
    }),
  ]),
});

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
