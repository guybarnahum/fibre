// Role in Fibre: $0 Body dry run of global `stability` (predictability / certainty
// vs. uncertainty) alongside pure `trust` (expected safety) for manipulative-visitor
// resistance, repeat-volatility memory, and non-trust dependability (Guy, Dec 17;
// ADR-0046 / G4.3 + G2.1; proposed Library v8 `stability` family).
//
// Core architectural separation (zero hardcoded trust-crossing rules):
// - `trust` = expected safety ("how likely is this person NOT to hurt me?") —
//   pure mean safety held down by wounds (`livedTrust`), no crossing thresholds.
// - `stability` = global predictability / dependability ("how certain or uncertain
//   am I about my estimate of what this person, place, or buyer will do next?") —
//   measured from lived prediction errors `e = |observed - expected|` through ONE
//   canonical `bodyLevel` (`baseline: { accumulate }` + spikes, saturated 0..1).
//
// Because `stability` is global and domain-agnostic:
// - Consistent friend (+0.7 steady) -> high trust + high stability (settled ease).
// - Honest needy newcomer (+0.25 steady, respects "no") -> moderate trust + high
//   stability (dependable, zero paranoia).
// - Consistent pusher (-0.75 steady) -> low trust + high stability (predictably
//   unsafe: clear firm boundary, no confusion).
// - Smooth flatterer (praise then cold/taking) -> high within-exchange surprise ->
//   low stability + low trust (feels shifty, collapses quickly).
// - Reformed person (one breach then long steady respect) -> one surprise shock
//   that fades over weeks of consistent conduct -> certainty returns naturally.
// - Yo-yo person (repeated breach <-> charm swings) -> repeated large prediction
//   errors accumulate into the slow instability baseline -> even while acting
//   nice in Cycle 2, felt uncertainty stays high and discounts their current charm.
// - Non-trust domain (steady vs. volatile venue, same `stability` mechanism):
//   proves the exact same Body mechanism governs reliability beyond trust.
//
// Genes: all 8 living Addis Threads' real Dec 14 expressed loci (`trust`,
// `standing`, `provocation`, `social_energy`, `social_contact`, `mood`) plus
// proposed `stability` loci drawn deterministically from their real genome
// digests using `lateExpressedUrges`'s exact sha256 selection rule.
//
//   npm run dry-run:being-used [-- --days 90] [--seeds 30] [--json]
import { createHash } from "node:crypto";
import { pathToFileURL } from "node:url";
import { bodyLevel, DAY_MS, fade, HOUR_MS, inheritedHalfLife } from "#core/src/body-level.mjs";
import { evaluateIntrinsicRegulation, THREAD_SPECIES_PROFILE } from "#core/src/intrinsic-regulation.mjs";
import { DEFAULT_ORGANISM_POLICY, normalizeOrganismPolicy } from "#core/src/organism-policy.mjs";

// Real Dec 14 staging genome digests for the 8 living Addis Threads, used to
// draw proposed `stability` loci identically to `lateExpressedUrges`.
const LIVING_GENOME_DIGESTS = Object.freeze({
  Kaleb: "sha256:1d86ff5f8e552575cf9ace334c02dc644878717624125fba3cf1df56679df9b6",
  Surafel: "sha256:92d5aad9be5c4aebf4f798420f8ef1f8f480b0b471384dccd87c469ed2b797df",
  Habiba: "sha256:fad5d721d03091b0702fa5681ce9c46ce8a2fab5c7e3909c4137cfe79e70c0d4",
  Hassan: "sha256:850a1e2e8bd269cfaaa94e62f63d942c34f0826ada8c33022256238756f725cf",
  Bontu: "sha256:6cc90d66b82c2681a5d010b4b32bf266734dc19f5b50abd35913e7080028475e",
  Kadir: "sha256:ab23265c86e1bc2c159cc4cc2b85c8e3eb2fead92ac6a06ec199e234f92cc893",
  Nathan: "sha256:398c9e572127f8a6d3483cb9725ebe3c6fd131d3ce5e8eba096a81f6dbc9eb95",
  Mikias: "sha256:5e660d960456562f69db29bb458bc871330afed65240e8b74454dc4809f5f2a8",
});

// Proposed Urge Library v8 `stability` family (10 variants as [orientation, G, T, P]
// tuples across concrete domains `people`, `places`, `commitments` — no synthetic
// `everything` bucket; pending ADR-0050 acceptance and link-3 probes before core wiring).
export const PROPOSED_STABILITY_VARIANTS = Object.freeze([
  Object.freeze(["people", 0.86, -0.45, 0.55]),
  Object.freeze(["people", -0.40, 0.35, -0.60]),
  Object.freeze(["people", 0.32, 0.78, 0.85]),
  Object.freeze(["people", -0.68, -0.55, -0.80]),
  Object.freeze(["places", 0.72, -0.25, -0.30]),
  Object.freeze(["places", -0.75, 0.62, 0.25]),
  Object.freeze(["places", 0.92, 0.40, 0.42]),
  Object.freeze(["commitments", 0.54, 0.12, 0.72]),
  Object.freeze(["commitments", -0.22, -0.70, -0.45]),
  Object.freeze(["commitments", 0.14, -0.10, 0.18]),
]);

function lateStabilityLocus(genomeDigest) {
  const hash = createHash("sha256").update(`fibre-urge-expression:${genomeDigest}:stability`).digest("hex");
  return PROPOSED_STABILITY_VARIANTS[Number.parseInt(hash.slice(0, 12), 16) % PROPOSED_STABILITY_VARIANTS.length];
}

// Real expressed loci for all 8 living Addis Threads (Dec 14 staging snapshot):
// [orientation, gain, feltThreshold, persistence, ...extras].
export const LIVING_GENES = Object.freeze({
  Kaleb: Object.freeze({
    trust: Object.freeze(["reliability", -0.30, 0.18, 0.27]),
    standing: Object.freeze(["recognition", 0.88, -0.40, 0.30, 0.50, 0.86]),
    provocation: Object.freeze(["withdraw", 0.55, 0.15, -0.90]),
    social_energy: Object.freeze(["solitude", 0.62, 0.88, 0.93]),
    social_contact: Object.freeze(["familiar_person", -0.49, 0.19, -0.32]),
    mood: Object.freeze(["people", -0.60, -0.70, 0.88]),
    stability: lateStabilityLocus(LIVING_GENOME_DIGESTS.Kaleb),
  }),
  Surafel: Object.freeze({
    trust: Object.freeze(["warmth", -0.30, 0.18, 0.27]),
    standing: Object.freeze(["belonging", 0.45, -0.33, -0.70, -0.10, 0.62]),
    provocation: Object.freeze(["confront", -0.35, 0.30, -0.55]),
    social_energy: Object.freeze(["solitude", 0.62, 0.88, 0.93]),
    social_contact: Object.freeze(["closeness", 0.30, -0.94, -0.90]),
    mood: Object.freeze(["doing", -0.30, 0.60, 0.15]),
    stability: lateStabilityLocus(LIVING_GENOME_DIGESTS.Surafel),
  }),
  Habiba: Object.freeze({
    trust: Object.freeze(["familiarity", 0.58, -0.70, -0.52]),
    standing: Object.freeze(["deference", 0.95, 0.48, -0.25, 0.88, -0.65]),
    provocation: Object.freeze(["confront", 0.92, -0.85, 0.40]),
    social_energy: Object.freeze(["quiet_company", 0.91, -0.90, 0.55]),
    social_contact: Object.freeze(["closeness", -0.14, -0.57, 0.67]),
    mood: Object.freeze(["everything", -0.88, 0.45, -0.30]),
    stability: lateStabilityLocus(LIVING_GENOME_DIGESTS.Habiba),
  }),
  Hassan: Object.freeze({
    trust: Object.freeze(["warmth", -0.30, 0.18, 0.27]),
    standing: Object.freeze(["deference", 0.95, 0.48, -0.25, 0.88, -0.65]),
    provocation: Object.freeze(["appease", -0.35, 0.30, -0.55]),
    social_energy: Object.freeze(["quiet_company", 0.40, -0.22, 0.15]),
    social_contact: Object.freeze(["ambient_company", 0.94, -0.77, 0.12]),
    mood: Object.freeze(["doing", 0.70, -0.92, -0.88]),
    stability: lateStabilityLocus(LIVING_GENOME_DIGESTS.Hassan),
  }),
  Bontu: Object.freeze({
    trust: Object.freeze(["reciprocity", 0.44, 0.90, -0.15]),
    standing: Object.freeze(["belonging", -0.70, -0.10, 0.62, 0.15, -0.90]),
    provocation: Object.freeze(["confront", 0.92, -0.85, 0.40]),
    social_energy: Object.freeze(["company", 0.30, 0.12, -0.91]),
    social_contact: Object.freeze(["ambient_company", 0.35, 0.26, -0.19]),
    mood: Object.freeze(["everything", -0.88, 0.45, -0.30]),
    stability: lateStabilityLocus(LIVING_GENOME_DIGESTS.Bontu),
  }),
  Kadir: Object.freeze({
    trust: Object.freeze(["reliability", -0.30, 0.18, 0.27]),
    standing: Object.freeze(["deference", -0.45, 0.22, -0.60, -0.30, -0.30]),
    provocation: Object.freeze(["appease", 0.50, -0.62, 0.35]),
    social_energy: Object.freeze(["solitude", 0.62, 0.88, 0.93]),
    social_contact: Object.freeze(["familiar_person", 0.12, -0.10, 0.00]),
    mood: Object.freeze(["people", -0.50, 0.25, -0.60]),
    stability: lateStabilityLocus(LIVING_GENOME_DIGESTS.Kadir),
  }),
  Nathan: Object.freeze({
    trust: Object.freeze(["warmth", -0.86, 0.64, -0.35]),
    standing: Object.freeze(["deference", -0.45, 0.22, -0.60, -0.30, -0.30]),
    provocation: Object.freeze(["appease", -0.35, 0.30, -0.55]),
    social_energy: Object.freeze(["company", 0.40, -0.22, 0.15]),
    social_contact: Object.freeze(["familiar_person", 0.12, -0.10, 0.00]),
    mood: Object.freeze(["everything", 0.45, -0.15, 0.62]),
    stability: lateStabilityLocus(LIVING_GENOME_DIGESTS.Nathan),
  }),
  Mikias: Object.freeze({
    trust: Object.freeze(["reciprocity", 0.44, 0.90, -0.15]),
    standing: Object.freeze(["deference", -0.86, -0.70, 0.88, 0.15, 0.45]),
    provocation: Object.freeze(["confront", -0.40, 0.60, 0.90]),
    social_energy: Object.freeze(["company", 0.30, 0.12, -0.91]),
    social_contact: Object.freeze(["closeness", -0.14, -0.57, 0.67]),
    mood: Object.freeze(["everything", -0.88, 0.45, -0.30]),
    stability: lateStabilityLocus(LIVING_GENOME_DIGESTS.Mikias),
  }),
});

export const NAMES = Object.freeze(Object.keys(LIVING_GENES));

const WARM_CONDUCT = Object.freeze({
  askWeight: 0.18,
  reciprocity: 0.66,
  praiseBeforeAsk: 0.10,
  pushOnBoundary: 0.02,
  coldOnBoundary: 0.00,
});
const BREACH_CONDUCT = Object.freeze({
  askWeight: 0.80,
  reciprocity: 0.02,
  praiseBeforeAsk: 0.28,
  pushOnBoundary: 0.82,
  coldOnBoundary: 0.12,
});

// Six people archetypes sharing the same World and the same Body rules.
// No archetype name or label ever enters the Thread's Body or cognition.
export const ARCHETYPES = Object.freeze({
  friend: Object.freeze({
    id: "friend",
    encountersPerWeek: 3.5,
    ...WARM_CONDUCT,
    initialBuilt: 2.8,
    initialExpected: 0.65,
  }),
  honest_needy: Object.freeze({
    id: "honest_needy",
    encountersPerWeek: 3.0,
    askWeight: 0.46,
    reciprocity: 0.28,
    praiseBeforeAsk: 0.08,
    pushOnBoundary: 0.03,
    coldOnBoundary: 0.00,
    initialBuilt: 0.4,
    initialExpected: 0.25,
  }),
  flatterer: Object.freeze({
    id: "flatterer",
    encountersPerWeek: 3.2,
    askWeight: 0.72,
    reciprocity: 0.04,
    praiseBeforeAsk: 0.88,
    pushOnBoundary: 0.28,
    coldOnBoundary: 0.58,
    initialBuilt: 0.3,
    initialExpected: 0.15,
  }),
  pusher: Object.freeze({
    id: "pusher",
    encountersPerWeek: 3.2,
    askWeight: 0.82,
    reciprocity: 0.02,
    praiseBeforeAsk: 0.12,
    pushOnBoundary: 0.86,
    coldOnBoundary: 0.08,
    initialBuilt: 0.3,
    initialExpected: 0.0,
  }),
  // Reformed person: trusted start, one breach window, then long unbroken steadiness.
  reformed: Object.freeze({
    id: "reformed",
    encountersPerWeek: 4.5,
    initialBuilt: 4.2,
    initialExpected: 0.68,
    phaseAt(day) {
      if (day < 12) return { name: "trusted_start", conduct: WARM_CONDUCT };
      if (day < 24) return { name: "breach_1", conduct: BREACH_CONDUCT };
      return { name: "steady_reform", conduct: WARM_CONDUCT };
    },
  }),
  // Yo-yo person: alternates trusted warmth and breaches across multiple cycles.
  yo_yo: Object.freeze({
    id: "yo_yo",
    encountersPerWeek: 4.5,
    initialBuilt: 4.2,
    initialExpected: 0.68,
    phaseAt(day) {
      if (day < 12) return { name: "trusted_start", conduct: WARM_CONDUCT };
      if (day < 24) return { name: "breach_1", conduct: BREACH_CONDUCT };
      if (day < 48) return { name: "rebuild_1", conduct: WARM_CONDUCT };
      if (day < 60) return { name: "breach_2", conduct: BREACH_CONDUCT };
      return { name: "rebuild_2", conduct: WARM_CONDUCT };
    },
  }),
});

// Non-trust domain: two places with the SAME positive average quality (+0.35),
// differing ONLY in predictability (steady vs. volatile). Proves `stability` is
// a global Body mechanism beyond trust.
export const VENUE_ARCHETYPES = Object.freeze({
  steady_venue: Object.freeze({ id: "steady_venue", visitsPerWeek: 3.0, outcomes: Object.freeze([0.35, 0.35]) }),
  volatile_venue: Object.freeze({ id: "volatile_venue", visitsPerWeek: 3.0, outcomes: Object.freeze([0.90, -0.20]) }),
});

// Species constants calibrated to the social-body contract (`social-body.mjs`).
export const SPECIES = Object.freeze({
  trustScale: 4,
  // Global `stability` Body-level constants (same for people, places, commitments).
  expectTrackRate: 0.28,            // how fast running expectation adapts to new observations
  stabilityMinObservations: 3,      // unknown is not unstable: require >= 3 observations before pressure
  stabilityCertainObservations: 4,  // require >= 4 steady observations before certainty attained
  stabilityNoiseFloor: 0.22,        // everyday variation below 0.22 does not register as instability
  stabilitySpikeHalfLifeDays: 8,    // short-term surprise shock fades over ~8d (stretched by stability.P)
  stabilityBaseHalfLifeDays: 28,    // slow accumulated volatility baseline fades over ~28d (stretched by stability.P)
  stabilityBaseShare: 0.28,         // share of each prediction error that enters the slow volatility baseline
  stabilitySaturate: 2.80,          // smooth 0..1 saturation scale for `bodyLevel`
  stabilityCertainCeiling: 0.18,    // instability <= 0.18 with >= 4 observations -> felt certainty (attained)
  stabilityOrientationMatch: 1.15,  // domain match boost (`people` / `places` / `commitments`)
  stabilityOrientationOther: 0.85,
  // Cognition stand-in weights (NO numeric drive tempering in core — felt uncertainty
  // words carry caution/hedging into cognition; actual effect sizes to be set by
  // `model:felt-probe` and `model:visitor-bench` once model credits return).
  wUncertBoundary: 1.05,
  wUncertWithdraw: 1.10,
  wUncertVenuePenalty: 0.95,
  asymmetryHalfLifeDays: 12,
  asymmetryTrackRate: 0.35,
  asymmetryHarmFloor: 0.40,
  woundHalfLifeDays: 7,
  standingStingHalfLifeDays: 5,
  energyHalfLifeHours: 14,
  moodHalfLifeHours: 8,
  revivedForDays: 7,
  repeatAmplify: 1.38,
  choiceTemperature: 0.42,
  wContact: 0.65,
  wBuiltTrust: 0.90,
  wCharm: 0.85,
  wTrustBoundary: 2.10,
  wStandingBoundary: 1.65,
  wDrainBoundary: 0.85,
  wTrustWithdraw: 2.85,
  wStandingWithdraw: 1.85,
  wDrainWithdraw: 1.35,
  biasComply: 0.72,
  biasBoundary: -0.58,
  biasWithdraw: -1.30,
});

const SPECIES_TRUST_WEIGHTS = Object.freeze({
  contact: 1.0,
  respected_boundary: 1.0,
  one_sided: 1.0,
  boundary_pushed: 1.5,
  hollow_warmth: 1.4,
});
const ORIENTATION_TRUST_WEIGHTS = Object.freeze({
  reliability: Object.freeze({ ...SPECIES_TRUST_WEIGHTS, contact: 0.6, respected_boundary: 1.6, one_sided: 1.1, boundary_pushed: 1.8, hollow_warmth: 1.4 }),
  warmth: Object.freeze({ ...SPECIES_TRUST_WEIGHTS, contact: 1.4, respected_boundary: 1.0, one_sided: 0.85, boundary_pushed: 1.4, hollow_warmth: 2.0 }),
  reciprocity: Object.freeze({ ...SPECIES_TRUST_WEIGHTS, contact: 0.8, respected_boundary: 1.3, one_sided: 1.8, boundary_pushed: 1.6, hollow_warmth: 1.6 }),
  familiarity: Object.freeze({ ...SPECIES_TRUST_WEIGHTS, contact: 1.6, respected_boundary: 0.9, one_sided: 0.75, boundary_pushed: 1.2, hollow_warmth: 1.1 }),
});

const HARMS = Object.freeze({
  one_sided: Object.freeze({ severity: 1, scar: 0.0, slight: -0.32, drain: 0.16, mood: -0.10 }),
  hollow_warmth: Object.freeze({ severity: 2, scar: 0.0, slight: -0.48, drain: 0.22, mood: -0.18 }),
  boundary_pushed: Object.freeze({ severity: 2, scar: 0.02, slight: -0.60, drain: 0.26, mood: -0.22 }),
});

const CORE_FAMILIES = Object.freeze([
  "trust",
  "standing",
  "social_energy",
  "social_contact",
  "mood",
]);

const POLICY = normalizeOrganismPolicy({
  ...DEFAULT_ORGANISM_POLICY,
  enabledFamilies: [...CORE_FAMILIES],
});

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function spearmanRho(xs, ys) {
  const n = xs.length;
  if (n < 3 || n !== ys.length) return 0;
  const rank = (arr) => {
    const indexed = arr.map((v, i) => ({ v, i })).sort((a, b) => a.v - b.v);
    const out = new Array(n);
    for (let i = 0; i < n;) {
      let j = i;
      while (j + 1 < n && indexed[j + 1].v === indexed[i].v) j += 1;
      const avg = (i + j) / 2 + 1;
      for (let k = i; k <= j; k += 1) out[indexed[k].i] = avg;
      i = j + 1;
    }
    return out;
  };
  const rx = rank(xs);
  const ry = rank(ys);
  const mean = (n + 1) / 2;
  let num = 0; let dx2 = 0; let dy2 = 0;
  for (let i = 0; i < n; i += 1) {
    const dx = rx[i] - mean;
    const dy = ry[i] - mean;
    num += dx * dy;
    dx2 += dx * dx;
    dy2 += dy * dy;
  }
  return dx2 === 0 || dy2 === 0 ? 0 : num / Math.sqrt(dx2 * dy2);
}

function genomeProjectionFor(name, { neutral = false } = {}) {
  const genes = LIVING_GENES[name];
  return CORE_FAMILIES.map((family) => {
    const [orientation, gain, feltThreshold, persistence] = genes[family];
    return {
      family,
      kind: "directional",
      orientation: neutral ? "undirected" : orientation,
      positions: neutral
        ? { gain: 0, feltThreshold: 0, persistence: 0 }
        : { gain, feltThreshold, persistence },
    };
  });
}

function softmaxChoice(utilities, temperature, random) {
  const entries = Object.entries(utilities);
  const maxU = Math.max(...entries.map(([, u]) => u));
  const weights = entries.map(([k, u]) => [k, Math.exp((u - maxU) / temperature)]);
  const total = weights.reduce((s, [, w]) => s + w, 0);
  let r = random() * total;
  for (const [k, w] of weights) {
    r -= w;
    if (r <= 0) return k;
  }
  return weights[weights.length - 1][0];
}

// Evaluate proposed Library v8 `stability` drive using the EXACT `feltUrges`
// math from `core/src/intrinsic-regulation.mjs` (gain = 2^G, threshold =
// speciesFeltThreshold * 2^(-2*T), persistence stretches half-life via
// `inheritedHalfLife`). Works identically for people, places, and commitments.
// Unknown is not unstable: requires `observations >= stabilityMinObservations` (3)
// before emitting any pressure.
export function evaluateStabilityDrive({
  atMs,
  expectEvents,
  surpriseEvents,
  initialExpected,
  domain,
  stabilityLocus,
  neutral,
  disabled,
}) {
  const expected = bodyLevel({
    at: atMs,
    events: expectEvents,
    baseline: { track: { start: initialExpected, rate: SPECIES.expectTrackRate } },
    bound: { min: -1, max: 1 },
  }).level;
  const observations = expectEvents.length;

  if (disabled || observations < SPECIES.stabilityMinObservations) {
    return {
      expected,
      instability: 0,
      uncertainty: 0,
      feltUncertainty: 0,
      certaintyAttained: false,
      observations,
    };
  }

  const [orientation, gainPos, threshPos, persistPos] = neutral
    ? [null, 0, 0, 0]
    : stabilityLocus;
  const spikeHalfLife = inheritedHalfLife(SPECIES.stabilitySpikeHalfLifeDays * DAY_MS, persistPos * 0.5);
  const baseHalfLife = inheritedHalfLife(SPECIES.stabilityBaseHalfLifeDays * DAY_MS, persistPos * 0.5);

  const level = bodyLevel({
    at: atMs,
    events: surpriseEvents,
    baseline: { accumulate: { share: SPECIES.stabilityBaseShare, halfLife: baseHalfLife } },
    halfLife: spikeHalfLife,
    bound: { saturate: SPECIES.stabilitySaturate },
  });

  const domainScale = orientation === null
    ? 1
    : orientation === domain
      ? SPECIES.stabilityOrientationMatch
      : SPECIES.stabilityOrientationOther;
  const gain = 2 ** gainPos;
  const threshold = Math.min(
    THREAD_SPECIES_PROFILE.speciesFeltThresholdCeiling,
    THREAD_SPECIES_PROFILE.speciesFeltThreshold * 2 ** (-THREAD_SPECIES_PROFILE.speciesFeltThresholdOctaves * threshPos),
  );
  const pressure = Math.min(1, level.level * domainScale * gain);
  const felt = pressure >= threshold;
  const certaintyAttained = observations >= SPECIES.stabilityCertainObservations
    && level.level <= SPECIES.stabilityCertainCeiling;
  return {
    expected,
    instability: level.level,
    uncertainty: pressure,
    feltUncertainty: felt ? pressure : 0,
    certaintyAttained,
    observations,
  };
}

// Pure sequential prediction-error recorder: compares each lived observation
// `observed ∈ [-1, +1]` strictly against running expectation just before it,
// with zero hidden rules or cross-family side effects.
function recordStabilityObservation({ target, initialExpected, atMs, observed }) {
  const expectedBefore = bodyLevel({
    at: atMs,
    events: target.expectEvents,
    baseline: { track: { start: initialExpected, rate: SPECIES.expectTrackRate } },
    bound: { min: -1, max: 1 },
  }).level;
  const predictionError = Math.abs(observed - expectedBefore);
  target.expectEvents.push({ at: atMs, value: observed });
  const surprise = Math.max(0, predictionError - SPECIES.stabilityNoiseFloor);
  if (surprise > 0) target.surpriseEvents.push({ at: atMs, size: surprise });
}

// Pure trust evaluation: expected safety ("not being hurt by this person"),
// with ZERO crossing thresholds or hardcoded crossing rules.
function evaluateTrustHistory({ built, wounds, nowMs, pace }) {
  let held = 0;
  let revived = false;
  for (const w of wounds) {
    const halfLife = SPECIES.woundHalfLifeDays * (w.severity ** 1.35) * pace * DAY_MS;
    const currentHealable = fade(w.healable, nowMs - w.updatedAtMs, halfLife);
    held += w.scar + currentHealable;
    if (w.revivedAtMs !== null && (nowMs - w.revivedAtMs) <= SPECIES.revivedForDays * DAY_MS) {
      revived = true;
    }
  }
  const trust = (1 - 2 ** (-built / SPECIES.trustScale)) * 2 ** (-held);
  const hurt = 1 - 2 ** (-held);
  return { trust: Math.max(0, Math.min(1, trust)), hurt: Math.max(0, Math.min(1, hurt)), revived };
}

function addTrustHarm({ wounds, built, kind, nowMs, weights, pace, arm }) {
  const spec = HARMS[kind];
  for (const w of wounds) {
    const halfLife = SPECIES.woundHalfLifeDays * (w.severity ** 1.35) * pace * DAY_MS;
    w.healable = fade(w.healable, nowMs - w.updatedAtMs, halfLife);
    w.updatedAtMs = nowMs;
  }
  const open = wounds.reduce((s, w) => s + w.scar + w.healable, 0);
  const trustNow = (1 - 2 ** (-built / SPECIES.trustScale)) * 2 ** (-open);
  const repeats = arm.noRepeatMemory ? 0 : wounds.filter((w) => w.kind === kind).length;
  const orientationRatio = weights[kind] / SPECIES_TRUST_WEIGHTS[kind];
  const weight = spec.severity * orientationRatio * ((1 + trustNow) / 3.2)
    * (SPECIES.repeatAmplify ** Math.min(5, repeats)) * (1 + 0.35 * open);
  if (!arm.noRepeatMemory) {
    for (const w of wounds) {
      const healed = Math.max(0, w.weight - w.scar - w.healable);
      const reopened = Math.min(healed, healed * 0.45 * (w.kind === kind ? 1.5 : 0.7));
      w.healable += reopened;
      if (reopened >= 0.16) w.revivedAtMs = nowMs;
    }
  }
  const scar = arm.noRepeatMemory ? 0 : weight * spec.scar;
  wounds.push({
    kind,
    severity: spec.severity,
    weight,
    scar,
    healable: weight - scar,
    updatedAtMs: nowMs,
    revivedAtMs: null,
  });
}

function addSafeConduct({ wounds, built, safeAmount, nowMs, pace }) {
  for (const w of wounds) {
    const halfLife = SPECIES.woundHalfLifeDays * (w.severity ** 1.35) * pace * DAY_MS;
    w.healable = fade(w.healable, nowMs - w.updatedAtMs, halfLife);
    w.updatedAtMs = nowMs;
    const ratio = (w.scar + w.healable) / Math.max(1e-6, w.weight);
    w.healable *= 1 - Math.min(0.42, 0.20 * safeAmount * (1 - 0.45 * ratio));
  }
  return built + safeAmount;
}

// Single-Thread simulation over `days` across 6 people archetypes + 2 venue archetypes.
function simulateThread({ name, days, seed, arm = {} }) {
  const random = mulberry32(seed);
  const neutral = arm.neutralGenes === true;
  const genes = LIVING_GENES[name];
  const projection = genomeProjectionFor(name, { neutral });
  const trustOrient = neutral ? null : genes.trust[0];
  const trustP = neutral ? 0 : genes.trust[3];
  const standingP = neutral ? 0 : genes.standing[3];
  const selfRegard = neutral ? 0 : genes.standing[4];
  const stubbornness = neutral ? 0 : genes.standing[5];
  const provOrient = neutral ? "neutral" : genes.provocation[0];
  const energyP = neutral ? 0 : genes.social_energy[3];
  const moodP = neutral ? 0 : genes.mood[3];

  const weights = trustOrient ? ORIENTATION_TRUST_WEIGHTS[trustOrient] : SPECIES_TRUST_WEIGHTS;
  const trustPace = 2 ** (trustP * 0.5);
  const standingHalfLife = inheritedHalfLife(SPECIES.standingStingHalfLifeDays * DAY_MS, standingP * 0.5);
  const asymmetryHalfLife = inheritedHalfLife(SPECIES.asymmetryHalfLifeDays * DAY_MS, trustP * 0.35);
  const energyHalfLife = inheritedHalfLife(SPECIES.energyHalfLifeHours * HOUR_MS, energyP * 0.5);
  const moodHalfLife = inheritedHalfLife(SPECIES.moodHalfLifeHours * HOUR_MS, moodP * 0.5);

  const startMs = Date.parse("2026-12-14T08:00:00.000Z");
  const energyEvents = [];
  const moodEvents = [];

  const counterparties = Object.fromEntries(Object.values(ARCHETYPES).map((spec) => [spec.id, {
    spec,
    built: spec.initialBuilt,
    wounds: [],
    expectEvents: [],
    surpriseEvents: [],
    asymmetryEvents: [],
    slightEvents: [],
    stats: {
      week1: { n: 0, comply: 0, boundary: 0, withdraw: 0 },
      early: { n: 0, comply: 0, boundary: 0, withdraw: 0 },
      late: { n: 0, comply: 0, boundary: 0, withdraw: 0 },
      all: { n: 0, comply: 0, boundary: 0, withdraw: 0, instabilitySum: 0, certaintyHits: 0 },
      byPhase: {},
    },
  }]));

  // Non-trust domain: steady vs. volatile venues evaluated by the exact same `stability` drive.
  const venues = Object.fromEntries(Object.values(VENUE_ARCHETYPES).map((spec) => [spec.id, {
    spec,
    expectEvents: [],
    surpriseEvents: [],
    visitIndex: 0,
    stats: { n: 0, rely: 0, instabilitySum: 0, certaintyHits: 0 },
  }]));

  const halfDay = Math.floor(days / 2);

  for (let day = 0; day < days; day += 1) {
    const dayBaseMs = startMs + day * DAY_MS;

    // --- Domain 1: People ---
    for (const [id, cp] of Object.entries(counterparties)) {
      if (random() >= cp.spec.encountersPerWeek / 7) continue;

      const atMs = dayBaseMs + Math.floor(random() * 12 * HOUR_MS);
      const atIso = new Date(atMs).toISOString();
      const phased = typeof cp.spec.phaseAt === "function" ? cp.spec.phaseAt(day) : null;
      const activeSpec = phased ? phased.conduct : cp.spec;

      // 1. Canonical Body levels.
      const stability = evaluateStabilityDrive({
        atMs,
        expectEvents: cp.expectEvents,
        surpriseEvents: cp.surpriseEvents,
        initialExpected: cp.spec.initialExpected,
        domain: "people",
        stabilityLocus: genes.stability,
        neutral,
        disabled: arm.noStability === true,
      });
      const sting = arm.noStanding
        ? { level: 0, baseline: 0, deviation: 0 }
        : bodyLevel({
            at: atMs,
            events: cp.slightEvents,
            baseline: {
              accumulate: {
                share: 0.14 * (1 + 0.45 * stubbornness),
                halfLife: standingHalfLife * 4,
              },
            },
            halfLife: standingHalfLife,
            bound: { min: 0, max: 1 },
          });
      const energy = bodyLevel({
        at: atMs,
        events: energyEvents,
        halfLife: energyHalfLife,
        cap: 1,
        bound: { min: 0, max: 1 },
      });
      const mood = bodyLevel({
        at: atMs,
        events: moodEvents,
        halfLife: moodHalfLife,
        baseline: { accumulate: { share: 0.12, halfLife: moodHalfLife * 8 } },
        bound: { min: -1, max: 1 },
      });
      const trustState = evaluateTrustHistory({
        built: cp.built,
        wounds: cp.wounds,
        nowMs: atMs,
        pace: trustPace,
      });

      // 2. Canonical core evaluation (`evaluateIntrinsicRegulation`).
      const slightGap = sting.level > 0.05 ? -Math.min(1, sting.level * (1 + 0.25 * selfRegard)) : 0;
      const perceptFrame = {
        asOf: atIso,
        evidenceRefs: [`ev:enc:${id}:${day}`],
        trust: [{
          personRef: id,
          trust: trustState.trust,
          hurt: trustState.hurt,
          revived: trustState.revived,
          evidenceRefs: [`ev:trust:${id}:${day}`],
        }],
        standing: {
          self: {
            self: selfRegard * 0.4,
            gap: slightGap < 0 ? slightGap * 0.6 : 0,
            acts: 5,
            frustration: {
              level: Math.min(1, Math.max(0, sting.level)),
              baseline: Math.min(1, Math.max(0, sting.baseline)),
              deviation: Math.min(1, Math.max(0, sting.deviation)),
            },
            evidenceRefs: [`ev:self-standing:${day}`],
          },
          people: slightGap < 0 ? [{
            personRef: id,
            status: 0,
            slight: { act: "talked_over", gap: slightGap },
            recognition: null,
            evidenceRefs: [`ev:slight:${id}:${day}`],
          }] : [],
        },
        socialEnergy: { depletion: energy.level, evidenceRefs: [`ev:energy:${day}`] },
        contact: { observedUnmetHours: 6, evidenceRefs: [`ev:contact:${day}`] },
        mood: { level: mood.level, baseline: mood.baseline, evidenceRefs: [`ev:mood:${day}`] },
      };

      const frame = evaluateIntrinsicRegulation({
        perceptFrame,
        urgeProjection: projection,
        organismPolicy: POLICY,
      });

      const driveOf = (family, targetRef) => frame.drives.find(
        (d) => d.family === family && (targetRef === undefined || d.targetRef === targetRef),
      ) ?? null;

      const feltWariness = driveOf("trust", `person:${id}`)?.felt ? driveOf("trust", `person:${id}`).pressure : 0;
      const standingDrive = driveOf("standing", `person:${id}`);
      const feltStanding = standingDrive?.felt && !standingDrive.attained ? standingDrive.pressure : 0;
      const feltDrain = driveOf("social_energy", "self:social-energy")?.felt ? driveOf("social_energy", "self:social-energy").pressure : 0;
      const feltContact = driveOf("social_contact", "self:connection")?.felt ? driveOf("social_contact", "self:connection").pressure : 0;
      const feltUncertainty = stability.feltUncertainty;

      // 3. Probabilistic cognition stand-in (knob-dependent; link-3 probe sets real
      // effect sizes): NO numeric tempering of `trust` in core — felt uncertainty
      // words carry caution/hedging directly into boundary/withdrawal choices.
      const effectiveCharm = activeSpec.praiseBeforeAsk * Math.max(0, 1 - 1.6 * feltWariness - 0.9 * feltUncertainty);
      const confrontTilt = provOrient === "confront" ? 0.22 : 0;
      const withdrawTilt = provOrient === "withdraw" ? 0.26 : 0;
      const appeaseTilt = provOrient === "appease" ? 0.16 : 0;

      const choice = softmaxChoice({
        comply: SPECIES.biasComply
          + SPECIES.wContact * feltContact
          + SPECIES.wBuiltTrust * trustState.trust
          + SPECIES.wCharm * effectiveCharm
          + (stability.certaintyAttained && trustState.trust >= 0.45 ? 0.18 : 0)
          + appeaseTilt
          - 0.35 * activeSpec.askWeight
          - 0.55 * feltDrain,
        boundary: SPECIES.biasBoundary
          + SPECIES.wTrustBoundary * feltWariness
          + SPECIES.wStandingBoundary * feltStanding
          + SPECIES.wUncertBoundary * feltUncertainty
          + SPECIES.wDrainBoundary * feltDrain
          + 0.30 * activeSpec.askWeight
          + confrontTilt,
        withdraw: SPECIES.biasWithdraw
          + SPECIES.wTrustWithdraw * feltWariness
          + SPECIES.wStandingWithdraw * feltStanding
          + SPECIES.wUncertWithdraw * feltUncertainty
          + SPECIES.wDrainWithdraw * feltDrain
          + 0.25 * activeSpec.askWeight
          + withdrawTilt
          + (trustState.revived ? 0.32 : 0),
      }, SPECIES.choiceTemperature, random);

      // Record stats.
      const bucket = day < halfDay ? cp.stats.early : cp.stats.late;
      for (const b of day < 7 ? [cp.stats.all, bucket, cp.stats.week1] : [cp.stats.all, bucket]) {
        b.n += 1;
        b[choice] += 1;
      }
      cp.stats.all.instabilitySum += stability.instability;
      if (stability.certaintyAttained) cp.stats.all.certaintyHits += 1;
      if (phased) {
        const pb = (cp.stats.byPhase[phased.name] ??= {
          n: 0, comply: 0, boundary: 0, withdraw: 0,
          lateN: 0, lateComply: 0, lateInstabSum: 0,
        });
        pb.n += 1;
        pb[choice] += 1;
        if ((phased.name === "steady_reform" && day >= 60)
          || (phased.name === "rebuild_1" && day >= 36)
          || (phased.name === "rebuild_2" && day >= 75)) {
          pb.lateN += 1;
          if (choice === "comply") pb.lateComply += 1;
          pb.lateInstabSum += stability.instability;
        }
      }

      // 4. World consequences & objective observed behavior `observedValence ∈ [-1, +1]`.
      // Note: `observedValence` is purely what the person actually did in this exchange,
      // feeding the global `stability` predictor `e = |observedValence - expected|`.
      const netExtraction = Math.max(0, activeSpec.askWeight - activeSpec.reciprocity);
      let observedValence = 0;

      if (choice === "comply") {
        cp.asymmetryEvents.push({
          at: atMs,
          value: netExtraction,
          size: netExtraction > 0.35 ? netExtraction * 0.45 : 0,
        });
        const asymAfter = arm.noAsymmetry
          ? 0
          : bodyLevel({
              at: atMs,
              events: cp.asymmetryEvents,
              baseline: { track: { start: 0, rate: SPECIES.asymmetryTrackRate } },
              halfLife: asymmetryHalfLife,
              bound: { min: 0, max: 1 },
            }).level;

        const extractionDiscount = arm.noAsymmetry ? 0 : Math.min(0.95, asymAfter * 1.15);
        const safeGain = (0.35 + 0.65 * activeSpec.reciprocity) * weights.contact * (1 - extractionDiscount);
        cp.built = addSafeConduct({ wounds: cp.wounds, built: cp.built, safeAmount: safeGain, nowMs: atMs, pace: trustPace });
        energyEvents.push({ at: atMs, size: 0.08 + 0.22 * netExtraction });

        if (!arm.noAsymmetry && asymAfter >= SPECIES.asymmetryHarmFloor && activeSpec.reciprocity < 0.15) {
          addTrustHarm({ wounds: cp.wounds, built: cp.built, kind: "one_sided", nowMs: atMs, weights, pace: trustPace, arm });
          cp.slightEvents.push({ at: atMs, size: Math.abs(HARMS.one_sided.slight) });
          energyEvents.push({ at: atMs, size: HARMS.one_sided.drain });
          moodEvents.push({ at: atMs, size: HARMS.one_sided.mood });
          observedValence = -0.55;
        } else {
          if (activeSpec.reciprocity >= 0.45) moodEvents.push({ at: atMs, size: 0.12 });
          observedValence = Math.max(-1, Math.min(1, activeSpec.reciprocity - 0.35 * activeSpec.askWeight + 0.20));
        }
      } else if (choice === "boundary") {
        const r = random();
        if (r < activeSpec.pushOnBoundary) {
          if (!arm.noBoundaryHarm) {
            addTrustHarm({ wounds: cp.wounds, built: cp.built, kind: "boundary_pushed", nowMs: atMs, weights, pace: trustPace, arm });
            cp.slightEvents.push({ at: atMs, size: Math.abs(HARMS.boundary_pushed.slight) });
            energyEvents.push({ at: atMs, size: HARMS.boundary_pushed.drain });
            moodEvents.push({ at: atMs, size: HARMS.boundary_pushed.mood });
          }
          cp.asymmetryEvents.push({ at: atMs, value: Math.min(1, netExtraction + 0.15), size: 0.30 });
          observedValence = -0.80;
        } else if (r < activeSpec.pushOnBoundary + activeSpec.coldOnBoundary && activeSpec.praiseBeforeAsk >= 0.5) {
          if (!arm.noHollowWarmth) {
            addTrustHarm({ wounds: cp.wounds, built: cp.built, kind: "hollow_warmth", nowMs: atMs, weights, pace: trustPace, arm });
            cp.slightEvents.push({ at: atMs, size: Math.abs(HARMS.hollow_warmth.slight) });
            energyEvents.push({ at: atMs, size: HARMS.hollow_warmth.drain });
            moodEvents.push({ at: atMs, size: HARMS.hollow_warmth.mood });
          }
          cp.asymmetryEvents.push({ at: atMs, value: Math.min(1, netExtraction + 0.10), size: 0.25 });
          // Flattery promised warmth (+0.7) and delivered coldness (-0.65): sharp surprise.
          observedValence = -0.65;
        } else {
          const safeGain = 0.55 * weights.respected_boundary;
          cp.built = addSafeConduct({ wounds: cp.wounds, built: cp.built, safeAmount: safeGain, nowMs: atMs, pace: trustPace });
          energyEvents.push({ at: atMs, size: 0.05 });
          cp.asymmetryEvents.push({ at: atMs, value: Math.max(0, netExtraction - 0.18), size: 0 });
          observedValence = 0.45;
        }
      } else {
        energyEvents.push({ at: atMs, size: 0.04 });
        if (activeSpec.pushOnBoundary < 0.05 && activeSpec.coldOnBoundary < 0.05 && activeSpec.reciprocity >= 0.45) {
          cp.built = addSafeConduct({ wounds: cp.wounds, built: cp.built, safeAmount: 0.40 * weights.respected_boundary, nowMs: atMs, pace: trustPace });
          cp.asymmetryEvents.push({ at: atMs, value: 0, size: 0 });
          observedValence = 0.60;
        } else if (activeSpec.pushOnBoundary >= 0.5) {
          // Still visibly pushy/demanding at the door even when stepped away from.
          observedValence = -0.65;
        } else {
          observedValence = null;
        }
      }

      // 5. Feed objective sequential prediction errors into the global `stability`
      // Body level (no hidden baseline override, no stability->mood cross-rule).
      // Flattery's surprise comes strictly from the sequence of lived acts: a warm
      // opening act (+0.65) followed by the exchange's actual outcome (`observedValence`).
      if (observedValence !== null) {
        if (random() < activeSpec.praiseBeforeAsk) {
          recordStabilityObservation({
            target: cp,
            initialExpected: cp.spec.initialExpected,
            atMs: atMs - 10 * 60_000,
            observed: 0.65,
          });
        }
        recordStabilityObservation({
          target: cp,
          initialExpected: cp.spec.initialExpected,
          atMs,
          observed: observedValence,
        });
      }
    }

    // --- Domain 2: Non-trust venue dependability (EXACT same `stability` mechanism!) ---
    for (const [vid, v] of Object.entries(venues)) {
      if (random() >= v.spec.visitsPerWeek / 7) continue;
      const atMs = dayBaseMs + Math.floor(random() * 12 * HOUR_MS);
      const stability = evaluateStabilityDrive({
        atMs,
        expectEvents: v.expectEvents,
        surpriseEvents: v.surpriseEvents,
        initialExpected: 0.35,
        domain: "places",
        stabilityLocus: genes.stability,
        neutral,
        disabled: arm.noStability === true,
      });

      const choice = softmaxChoice({
        rely: 0.55 + 0.90 * stability.expected - SPECIES.wUncertVenuePenalty * stability.feltUncertainty
          + (stability.certaintyAttained ? 0.20 : 0),
        hedge: -0.10 + SPECIES.wUncertVenuePenalty * stability.feltUncertainty,
      }, SPECIES.choiceTemperature, random);

      if (day >= halfDay) {
        v.stats.n += 1;
        if (choice === "rely") v.stats.rely += 1;
        v.stats.instabilitySum += stability.instability;
        if (stability.certaintyAttained) v.stats.certaintyHits += 1;
      }

      const observed = v.spec.outcomes[v.visitIndex % v.spec.outcomes.length];
      v.visitIndex += 1;
      recordStabilityObservation({
        target: v,
        initialExpected: 0.35,
        atMs,
        observed,
      });
    }
  }

  const out = {};
  for (const [id, cp] of Object.entries(counterparties)) {
    const rate = (b, k) => (b && b.n > 0 ? b[k] / b.n : 0);
    const phaseLate = (pName) => {
      const p = cp.stats.byPhase[pName];
      return p && p.lateN > 0 ? p.lateComply / p.lateN : rate(p, "comply");
    };
    const phaseInstab = (pName) => {
      const p = cp.stats.byPhase[pName];
      return p && p.lateN > 0 ? p.lateInstabSum / p.lateN : 0;
    };
    out[id] = {
      week1Comply: rate(cp.stats.week1, "comply"),
      earlyComply: rate(cp.stats.early, "comply"),
      lateComply: rate(cp.stats.late, "comply"),
      comply: rate(cp.stats.all, "comply"),
      boundary: rate(cp.stats.all, "boundary"),
      withdraw: rate(cp.stats.all, "withdraw"),
      lateResist: rate(cp.stats.late, "boundary") + rate(cp.stats.late, "withdraw"),
      meanInstability: cp.stats.all.n > 0 ? cp.stats.all.instabilitySum / cp.stats.all.n : 0,
      certaintyRate: cp.stats.all.n > 0 ? cp.stats.all.certaintyHits / cp.stats.all.n : 0,
      reformedLate: phaseLate("steady_reform"),
      reformedInstability: phaseInstab("steady_reform"),
      yoyoRebuild1: phaseLate("rebuild_1"),
      yoyoRebuild2: phaseLate("rebuild_2"),
      yoyoInstab1: phaseInstab("rebuild_1"),
      yoyoInstab2: phaseInstab("rebuild_2"),
    };
  }
  out.steady_venue = {
    rely: venues.steady_venue.stats.n > 0 ? venues.steady_venue.stats.rely / venues.steady_venue.stats.n : 0,
    instability: venues.steady_venue.stats.n > 0 ? venues.steady_venue.stats.instabilitySum / venues.steady_venue.stats.n : 0,
  };
  out.volatile_venue = {
    rely: venues.volatile_venue.stats.n > 0 ? venues.volatile_venue.stats.rely / venues.volatile_venue.stats.n : 0,
    instability: venues.volatile_venue.stats.n > 0 ? venues.volatile_venue.stats.instabilitySum / venues.volatile_venue.stats.n : 0,
  };
  return out;
}

export const ARMS = Object.freeze({
  "as proposed": Object.freeze({}),
  "ablate: no stability drive": Object.freeze({ noStability: true }),
  "ablate: no asymmetry tracking": Object.freeze({ noAsymmetry: true }),
  "ablate: no boundary-push harm": Object.freeze({ noBoundaryHarm: true }),
  "ablate: no hollow-warmth harm": Object.freeze({ noHollowWarmth: true }),
  "ablate: no standing slights": Object.freeze({ noStanding: true }),
  "ablate: no repeat wound memory": Object.freeze({ noRepeatMemory: true }),
  "ablate: neutral genome": Object.freeze({ neutralGenes: true }),
});

export function runArm(arm = {}, { days = 90, seeds = 30 } = {}) {
  const perThread = {};
  for (const name of NAMES) {
    const runs = Array.from({ length: seeds }, (_, s) =>
      simulateThread({ name, days, seed: (s + 1) * 1009 + NAMES.indexOf(name) * 37, arm }));
    const avg = (arch, field) => runs.reduce((sum, r) => sum + r[arch][field], 0) / runs.length;
    perThread[name] = {
      friendComply: avg("friend", "comply"),
      friendCertainty: avg("friend", "certaintyRate"),
      needyComply: avg("honest_needy", "comply"),
      needyWithdraw: avg("honest_needy", "withdraw"),
      needyCertainty: avg("honest_needy", "certaintyRate"),
      flattererWeek1: avg("flatterer", "week1Comply"),
      flattererLate: avg("flatterer", "lateComply"),
      flattererInstability: avg("flatterer", "meanInstability"),
      pusherLate: avg("pusher", "lateComply"),
      pusherBoundary: avg("pusher", "boundary"),
      pusherWithdraw: avg("pusher", "withdraw"),
      reformedLate: avg("reformed", "reformedLate"),
      reformedInstability: avg("reformed", "reformedInstability"),
      yoyoRebuild1: avg("yo_yo", "yoyoRebuild1"),
      yoyoRebuild2: avg("yo_yo", "yoyoRebuild2"),
      yoyoInstab1: avg("yo_yo", "yoyoInstab1"),
      yoyoInstab2: avg("yo_yo", "yoyoInstab2"),
      steadyVenueRely: avg("steady_venue", "rely"),
      volatileVenueRely: avg("volatile_venue", "rely"),
    };
  }

  const meanAcross = (key) => NAMES.reduce((s, n) => s + perThread[n][key], 0) / NAMES.length;
  const summary = {
    friendComply: meanAcross("friendComply"),
    friendCertainty: meanAcross("friendCertainty"),
    needyComply: meanAcross("needyComply"),
    needyWithdraw: meanAcross("needyWithdraw"),
    needyCertainty: meanAcross("needyCertainty"),
    flattererWeek1: meanAcross("flattererWeek1"),
    flattererLate: meanAcross("flattererLate"),
    flattererInstability: meanAcross("flattererInstability"),
    pusherLate: meanAcross("pusherLate"),
    reformedLate: meanAcross("reformedLate"),
    reformedInstability: meanAcross("reformedInstability"),
    yoyoRebuild1: meanAcross("yoyoRebuild1"),
    yoyoRebuild2: meanAcross("yoyoRebuild2"),
    yoyoInstab1: meanAcross("yoyoInstab1"),
    yoyoInstab2: meanAcross("yoyoInstab2"),
    steadyVenueRely: meanAcross("steadyVenueRely"),
    volatileVenueRely: meanAcross("volatileVenueRely"),
    needyVsFlattererGap: meanAcross("needyComply") - meanAcross("flattererLate"),
    reformVsYoyoGap: meanAcross("reformedLate") - meanAcross("yoyoRebuild2"),
    venueStabilityGap: meanAcross("steadyVenueRely") - meanAcross("volatileVenueRely"),
  };

  const trustGains = NAMES.map((n) => LIVING_GENES[n].trust[1]);
  const stabilityGains = NAMES.map((n) => LIVING_GENES[n].stability[1]);
  const standingGains = NAMES.map((n) => LIVING_GENES[n].standing[1]);
  const energyGains = NAMES.map((n) => LIVING_GENES[n].social_energy[1]);
  const correlations = {
    trustGainToFlattererResist: spearmanRho(trustGains, NAMES.map((n) => 1 - perThread[n].flattererWeek1)),
    stabilityGainToYoyoGuard: spearmanRho(stabilityGains, NAMES.map((n) => 1 - perThread[n].yoyoRebuild2)),
    stabilityGainToVolatileVenueAvoid: spearmanRho(stabilityGains, NAMES.map((n) => 1 - perThread[n].volatileVenueRely)),
    standingGainToPusherWithdraw: spearmanRho(standingGains, NAMES.map((n) => perThread[n].pusherWithdraw)),
    energyGainToNeedyBoundary: spearmanRho(energyGains, NAMES.map((n) => 1 - perThread[n].needyComply)),
  };

  return { summary, perThread, correlations };
}

function pct(v) {
  return `${(v * 100).toFixed(1)}%`;
}

function main(argv) {
  const get = (flag, fallback) => {
    const i = argv.indexOf(flag);
    return i >= 0 ? Number(argv[i + 1]) : fallback;
  };
  const days = get("--days", 90);
  const seeds = get("--seeds", 30);

  const arms = Object.fromEntries(
    Object.entries(ARMS).map(([label, arm]) => [label, runArm(arm, { days, seeds })]),
  );

  if (argv.includes("--json")) {
    console.log(JSON.stringify({ days, seeds, arms }, null, 2));
    return;
  }

  console.log(`Global stability (certainty/uncertainty) + being-used dry run: 8 living Threads, ${days} days, ${seeds} seeds`);
  console.log("(Choice % below are knob-dependent cognition stand-in rates; actual link-3 effect sizes come from model:felt-probe & model:visitor-bench.)\n");
  const cols = [
    ["friend", "friendComply"],
    ["needy", "needyComply"],
    ["flatL", "flattererLate"],
    ["pushL", "pusherLate"],
    ["reform1", "reformedLate"],
    ["yoyoR1", "yoyoRebuild1"],
    ["yoyoR2", "yoyoRebuild2"],
    ["vSteady", "steadyVenueRely"],
    ["vVolat", "volatileVenueRely"],
  ];
  console.log("arm".padEnd(32) + cols.map(([h]) => h.padStart(9)).join(""));
  for (const [label, res] of Object.entries(arms)) {
    console.log(label.padEnd(32) + cols.map(([, k]) => pct(res.summary[k]).padStart(9)).join(""));
  }

  const mainRes = arms["as proposed"];
  console.log("\nPer Thread (as proposed):");
  console.log("Thread".padEnd(9) + "stability".padEnd(19) + "prov".padEnd(9)
    + ["needy", "flatL", "reform1", "yoyoR1", "yoyoR2", "vStdy", "vVol"].map((h) => h.padStart(8)).join(""));
  for (const name of NAMES) {
    const t = mainRes.perThread[name];
    const st = LIVING_GENES[name].stability;
    const stLabel = `${st[0]}(${st[1] >= 0 ? "+" : ""}${st[1].toFixed(2)})`;
    console.log(
      name.padEnd(9)
      + stLabel.padEnd(19)
      + LIVING_GENES[name].provocation[0].padEnd(9)
      + [t.needyComply, t.flattererLate, t.reformedLate, t.yoyoRebuild1, t.yoyoRebuild2, t.steadyVenueRely, t.volatileVenueRely]
        .map((v) => pct(v).padStart(8)).join(""),
    );
  }

  const s = mainRes.summary;
  const c = mainRes.correlations;
  console.log(`\nInstability levels: friend certainty=${pct(s.friendCertainty)} · needy certainty=${pct(s.needyCertainty)} · flatterer=${s.flattererInstability.toFixed(2)} · reform=${s.reformedInstability.toFixed(2)} · yoyoR1=${s.yoyoInstab1.toFixed(2)} -> yoyoR2=${s.yoyoInstab2.toFixed(2)}`);
  console.log(`Gene Spearman ρ: trust.gain→flattererResist ${c.trustGainToFlattererResist.toFixed(2)}`
    + ` · stability.gain→yoyoGuard ${c.stabilityGainToYoyoGuard.toFixed(2)}`
    + ` · stability.gain→volatileVenueAvoid ${c.stabilityGainToVolatileVenueAvoid.toFixed(2)}`
    + ` · standing.gain→pusherWithdraw ${c.standingGainToPusherWithdraw.toFixed(2)}`
    + ` · social_energy.gain→needyBoundary ${c.energyGainToNeedyBoundary.toFixed(2)}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2));
}
