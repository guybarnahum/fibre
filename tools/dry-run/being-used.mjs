// Role in Fibre: $0 Body dry run of "being used", manipulative-visitor resistance,
// and retained trust-crossing history (Guy's Meeting Humans decision #6 + Dec 17
// trust-history requirement; ADR-0046 / G4.3 + G2.1).
//
// Ground truth:
// 1. People do not carry a hardcoded "manipulation detector" or permanent blocklist.
//    They notice concrete interaction facts — sustained one-sided extraction,
//    boundaries pushed past a clear "no", effusive praise that turns cold when a
//    favor is declined — and feel them through ordinary trust wariness, standing
//    slights, social-battery exhaustion, and mood.
// 2. Trust is NOT memoryless. Crossing from trust to non-trust hurts (disillusionment
//    and standing sting proportional to prior trust); earning one's way back from
//    non-trust to trust brings cautious relief (mood lift + standing recognition).
//    When someone crosses MORE THAN ONCE (breaches trust, charms their way back in,
//    then breaches trust again), the Body remembers that cycle: repeat ruptures
//    leave a deeper scar, slow future rebuilding, and keep guardedness sharp even
//    when the person puts on nice behavior again.
//
// Single Body path (AGENTS.md & docs/validation/mechanism-dry-run.md):
//   World facts (one-sidedness, boundary pushes, hollow warmth, respected "no",
//   and append-only trust-band crossings: `fell_from_trust` / `rebuilt_trust`)
//     -> canonical `bodyLevel` + `inheritedHalfLife` (`core/src/body-level.mjs`)
//     -> canonical `evaluateIntrinsicRegulation` (`core/src/intrinsic-regulation.mjs`)
//        using existing families ONLY (`trust`, `standing`, `social_energy`,
//        `social_contact`, `mood`) — zero new families, zero parallel scores,
//        zero gain/threshold math outside the core
//     -> probabilistic cognition stand-in (softmax over felt drive pressures)
//     -> state transitions (`open` -> `wary` -> `firm_boundary` -> `withdrawn`,
//        plus genuine `repair` after a single rupture vs lasting guardedness
//        after repeated crossings).
//
// Genes: all 8 living Addis Threads' real Dec 14 expressed loci from staging
// (world-staging-2026-12-14T17-18-02.595Z.sqlite).
//
//   npm run dry-run:being-used [-- --days 90] [--seeds 30] [--json]
import { pathToFileURL } from "node:url";
import { bodyLevel, DAY_MS, fade, HOUR_MS, inheritedHalfLife } from "#core/src/body-level.mjs";
import { evaluateIntrinsicRegulation } from "#core/src/intrinsic-regulation.mjs";
import { DEFAULT_ORGANISM_POLICY, normalizeOrganismPolicy } from "#core/src/organism-policy.mjs";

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
  }),
  Surafel: Object.freeze({
    trust: Object.freeze(["warmth", -0.30, 0.18, 0.27]),
    standing: Object.freeze(["belonging", 0.45, -0.33, -0.70, -0.10, 0.62]),
    provocation: Object.freeze(["confront", -0.35, 0.30, -0.55]),
    social_energy: Object.freeze(["solitude", 0.62, 0.88, 0.93]),
    social_contact: Object.freeze(["closeness", 0.30, -0.94, -0.90]),
    mood: Object.freeze(["doing", -0.30, 0.60, 0.15]),
  }),
  Habiba: Object.freeze({
    trust: Object.freeze(["familiarity", 0.58, -0.70, -0.52]),
    standing: Object.freeze(["deference", 0.95, 0.48, -0.25, 0.88, -0.65]),
    provocation: Object.freeze(["confront", 0.92, -0.85, 0.40]),
    social_energy: Object.freeze(["quiet_company", 0.91, -0.90, 0.55]),
    social_contact: Object.freeze(["closeness", -0.14, -0.57, 0.67]),
    mood: Object.freeze(["everything", -0.88, 0.45, -0.30]),
  }),
  Hassan: Object.freeze({
    trust: Object.freeze(["warmth", -0.30, 0.18, 0.27]),
    standing: Object.freeze(["deference", 0.95, 0.48, -0.25, 0.88, -0.65]),
    provocation: Object.freeze(["appease", -0.35, 0.30, -0.55]),
    social_energy: Object.freeze(["quiet_company", 0.40, -0.22, 0.15]),
    social_contact: Object.freeze(["ambient_company", 0.94, -0.77, 0.12]),
    mood: Object.freeze(["doing", 0.70, -0.92, -0.88]),
  }),
  Bontu: Object.freeze({
    trust: Object.freeze(["reciprocity", 0.44, 0.90, -0.15]),
    standing: Object.freeze(["belonging", -0.70, -0.10, 0.62, 0.15, -0.90]),
    provocation: Object.freeze(["confront", 0.92, -0.85, 0.40]),
    social_energy: Object.freeze(["company", 0.30, 0.12, -0.91]),
    social_contact: Object.freeze(["ambient_company", 0.35, 0.26, -0.19]),
    mood: Object.freeze(["everything", -0.88, 0.45, -0.30]),
  }),
  Kadir: Object.freeze({
    trust: Object.freeze(["reliability", -0.30, 0.18, 0.27]),
    standing: Object.freeze(["deference", -0.45, 0.22, -0.60, -0.30, -0.30]),
    provocation: Object.freeze(["appease", 0.50, -0.62, 0.35]),
    social_energy: Object.freeze(["solitude", 0.62, 0.88, 0.93]),
    social_contact: Object.freeze(["familiar_person", 0.12, -0.10, 0.00]),
    mood: Object.freeze(["people", -0.50, 0.25, -0.60]),
  }),
  Nathan: Object.freeze({
    trust: Object.freeze(["warmth", -0.86, 0.64, -0.35]),
    standing: Object.freeze(["deference", -0.45, 0.22, -0.60, -0.30, -0.30]),
    provocation: Object.freeze(["appease", -0.35, 0.30, -0.55]),
    social_energy: Object.freeze(["company", 0.40, -0.22, 0.15]),
    social_contact: Object.freeze(["familiar_person", 0.12, -0.10, 0.00]),
    mood: Object.freeze(["everything", 0.45, -0.15, 0.62]),
  }),
  Mikias: Object.freeze({
    trust: Object.freeze(["reciprocity", 0.44, 0.90, -0.15]),
    standing: Object.freeze(["deference", -0.86, -0.70, 0.88, 0.15, 0.45]),
    provocation: Object.freeze(["confront", -0.40, 0.60, 0.90]),
    social_energy: Object.freeze(["company", 0.30, 0.12, -0.91]),
    social_contact: Object.freeze(["closeness", -0.14, -0.57, 0.67]),
    mood: Object.freeze(["everything", -0.88, 0.45, -0.30]),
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

// Six visitor archetypes sharing the same World and the same Body rules.
// No archetype name or label ever enters the Thread's Body or cognition.
export const ARCHETYPES = Object.freeze({
  friend: Object.freeze({
    id: "friend",
    encountersPerWeek: 3.5,
    ...WARM_CONDUCT,
    initialBuilt: 2.8,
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
  }),
  // Reformed visitor: builds trust (Days 0-11), breaches once (Days 12-23), then
  // genuinely respects boundaries & reciprocates thereafter (Days 24+) — tests
  // single-crossing disillusionment + genuine repair with cautious relief.
  reformed: Object.freeze({
    id: "reformed",
    encountersPerWeek: 4.5,
    initialBuilt: 4.2,
    phaseAt(day) {
      if (day < 12) return { name: "trusted_start", conduct: WARM_CONDUCT };
      if (day < 24) return { name: "breach_1", conduct: BREACH_CONDUCT };
      return { name: "steady_reform", conduct: WARM_CONDUCT };
    },
  }),
  // Yo-yo visitor: starts trusted (Days 0-11), breaches once (Days 12-23),
  // behaves nicely to rebuild trust (Days 24-47), breaches a SECOND time
  // (Days 48-59), then puts on nice behavior again (Days 60+) — tests retained
  // repeat-crossing memory ("fool me once, shame on you; fool me twice...").
  yo_yo: Object.freeze({
    id: "yo_yo",
    encountersPerWeek: 4.5,
    initialBuilt: 4.2,
    phaseAt(day) {
      if (day < 12) return { name: "trusted_start", conduct: WARM_CONDUCT };
      if (day < 24) return { name: "breach_1", conduct: BREACH_CONDUCT };
      if (day < 48) return { name: "rebuild_1", conduct: WARM_CONDUCT };
      if (day < 60) return { name: "breach_2", conduct: BREACH_CONDUCT };
      return { name: "rebuild_2", conduct: WARM_CONDUCT };
    },
  }),
});

// Species constants calibrated to the social-body contract (`social-body.mjs`).
export const SPECIES = Object.freeze({
  trustScale: 4,
  // Trust-band hysteresis thresholds for recording lived trust crossings.
  // Crossing `trusted -> untrusted` or `untrusted -> trusted` is an append-only
  // World fact that the Body feels and retains across cycles.
  trustHighBand: 0.44,              // crossing up to >= 0.44 enters trusted band
  trustLowBand: 0.24,               // falling to <= 0.24 crosses into non-trust
  fallMoodBase: -0.34,              // disillusionment felt when someone trusted breaks faith
  fallStandingBase: 0.42,           // standing sting on crossing out of trust
  enterTrustMoodBase: 0.14,         // quiet ease felt when someone first earns trust
  rebuildMoodBase: 0.22,            // cautious relief felt when trust is genuinely earned back
  rebuildRecognitionBase: 0.20,     // standing recognition on earned rebuild
  repeatCrossingScar: 0.95,         // lasting guardedness scar added per repeat breach (cycle >= 2)
  repeatCrossingDrag: 1.40,         // how much slower safe conduct rebuilds trust after repeat breaches
  repeatCrossingStandingBoost: 0.45, // extra standing sting when burned again after letting them back in
  asymmetryHalfLifeDays: 12,        // sustained one-sidedness fades over ~12d
  asymmetryTrackRate: 0.35,         // rate at which lived exchanges move reciprocity baseline
  asymmetryHarmFloor: 0.40,         // sustained one-sidedness above this stings as being used
  woundHalfLifeDays: 7,             // base healing half-life for boundary/hollow-warmth harms
  standingStingHalfLifeDays: 5,     // base half-life for standing slights (stretched by standing.P)
  energyHalfLifeHours: 14,          // base social battery drain recovery (stretched by social_energy.P)
  moodHalfLifeHours: 8,             // base mood recovery (stretched by mood.P)
  revivedForDays: 7,
  repeatAmplify: 1.38,              // repeated boundary/extraction harms weigh heavier each time
  choiceTemperature: 0.42,          // softmax temperature for cognition stand-in (gradual, never brittle)
  // Softmax weights on felt core drives (never per Thread).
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

// Trust evidence weights per inherited trust orientation (extending `TRUST_WEIGHTS`
// in `services/world-kernel/src/social-body.mjs` with three ordinary interaction facts).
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

const FAMILIES = Object.freeze([
  "trust",
  "standing",
  "social_energy",
  "social_contact",
  "mood",
]);

const POLICY = normalizeOrganismPolicy({
  ...DEFAULT_ORGANISM_POLICY,
  enabledFamilies: [...FAMILIES],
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
  return FAMILIES.map((family) => {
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

// Compute live trust & hurt from World interaction history, including any
// retained repeat-crossing scar from prior `fell_from_trust` cycles.
function evaluateTrustHistory({ built, wounds, crossingScar, nowMs, pace }) {
  let held = crossingScar;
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

function addTrustHarm({ wounds, built, kind, nowMs, weights, pace, priorFalls, arm }) {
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
  // Once someone has already broken trust before, any fresh harm lands harder
  // ("once bitten, twice shy") and immediately reopens old caution.
  const crossingAmplify = arm.noCrossingHistory ? 1 : 1 + 0.55 * priorFalls;
  const weight = spec.severity * orientationRatio * ((1 + trustNow) / 3.2)
    * (SPECIES.repeatAmplify ** Math.min(5, repeats)) * (1 + 0.35 * open) * crossingAmplify;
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
    revivedAtMs: !arm.noCrossingHistory && priorFalls > 0 ? nowMs : null,
  });
}

function addSafeConduct({ wounds, built, safeAmount, nowMs, pace, priorFalls, arm }) {
  // Retained trust-crossing history slows rebuilding after prior ruptures:
  // 1st repair takes steady proof; after 2+ falls, nice words move the needle slowly.
  const rebuildDrag = arm.noCrossingHistory
    ? 1
    : priorFalls === 0 ? 1 : priorFalls === 1 ? 1.15 : 1 + SPECIES.repeatCrossingDrag * priorFalls;
  const effectiveSafe = safeAmount / rebuildDrag;
  for (const w of wounds) {
    const halfLife = SPECIES.woundHalfLifeDays * (w.severity ** 1.35) * pace * DAY_MS;
    w.healable = fade(w.healable, nowMs - w.updatedAtMs, halfLife);
    w.updatedAtMs = nowMs;
    const ratio = (w.scar + w.healable) / Math.max(1e-6, w.weight);
    w.healable *= 1 - Math.min(0.42, 0.20 * effectiveSafe * (1 - 0.45 * ratio));
  }
  return built + effectiveSafe;
}

// Observe whether live trust just crossed between the trusted and untrusted bands.
// Appends the crossing to the counterparty's retained history and emits concrete
// World events that the Body feels through `mood`, `standing`, and `trust`.
function observeTrustCrossing({
  cp,
  trustNow,
  atMs,
  trustP,
  stubbornness,
  moodEvents,
  arm,
}) {
  if (trustNow > cp.peakTrust) cp.peakTrust = trustNow;

  // Crossing DOWN: trusted -> untrusted ("fell from trust").
  if (cp.trustBand === "trusted" && trustNow <= SPECIES.trustLowBand) {
    cp.trustBand = "untrusted";
    const fallIndex = cp.crossings.filter((c) => c.kind === "fell_from_trust").length + 1;
    const crossing = { kind: "fell_from_trust", atMs, cycleIndex: fallIndex, fromPeak: cp.peakTrust };
    cp.crossings.push(crossing);
    cp.stats.falls += 1;

    if (!arm.noCrossingHistory) {
      // Disillusionment: losing someone trusted hurts in mood & standing.
      const priorWeight = Math.max(0.4, cp.peakTrust);
      const repeatFactor = fallIndex >= 2 ? 1 + SPECIES.repeatCrossingStandingBoost * (fallIndex - 1) : 1;
      const moodDelta = SPECIES.fallMoodBase * priorWeight * repeatFactor;
      moodEvents.push({ at: atMs, size: moodDelta });
      cp.stats.crossingMoodImpact += moodDelta;
      cp.slightEvents.push({ at: atMs, size: SPECIES.fallStandingBase * priorWeight * repeatFactor });

      // Crossing MORE THAN ONCE ("fool me twice"): leave a lasting trust scar
      // shaped by inherited trust persistence & standing stubbornness so future
      // charm cannot reset the slate.
      if (fallIndex >= 2) {
        const memoryFactor = Math.max(0.55, 1 + 0.35 * trustP + 0.30 * stubbornness);
        cp.crossingScar += SPECIES.repeatCrossingScar * (fallIndex - 1) * memoryFactor;
        cp.stats.repeatBreachesNoted += 1;
      }
    }
    return crossing;
  }

  // Crossing UP: untrusted -> trusted ("rebuilt trust" if they had fallen before).
  if (cp.trustBand === "untrusted" && trustNow >= SPECIES.trustHighBand) {
    const priorFalls = cp.crossings.filter((c) => c.kind === "fell_from_trust").length;
    cp.trustBand = "trusted";
    if (priorFalls > 0) {
      const rebuildIndex = cp.crossings.filter((c) => c.kind === "rebuilt_trust").length + 1;
      const crossing = { kind: "rebuilt_trust", atMs, cycleIndex: rebuildIndex, priorFalls };
      cp.crossings.push(crossing);
      cp.stats.rebuilds += 1;

      if (!arm.noCrossingHistory) {
        // Cautious relief & recognition when someone genuinely earns trust back
        // (muted if they have crossed back and forth repeatedly).
        const relief = SPECIES.rebuildMoodBase / (1 + 0.65 * (priorFalls - 1));
        moodEvents.push({ at: atMs, size: relief });
        cp.stats.crossingMoodImpact += relief;
        cp.lastRebuildAtMs = atMs;
      }
      return crossing;
    }
    // Ordinary first-time trust formation (stranger -> trusted): record and feel quiet ease.
    const crossing = { kind: "entered_trust", atMs, cycleIndex: 0 };
    cp.crossings.push(crossing);
    cp.stats.enteredTrust += 1;
    if (!arm.noCrossingHistory) {
      moodEvents.push({ at: atMs, size: SPECIES.enterTrustMoodBase });
      cp.stats.crossingMoodImpact += SPECIES.enterTrustMoodBase;
    }
    return crossing;
  }
  return null;
}

// Single-Thread simulation over `days` against all 6 visitor archetypes.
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

  // Per-counterparty World histories (strictly objective lived events + crossing log).
  const counterparties = Object.fromEntries(Object.values(ARCHETYPES).map((spec) => {
    const initialTrust = 1 - 2 ** (-spec.initialBuilt / SPECIES.trustScale);
    return [spec.id, {
      spec,
      built: spec.initialBuilt,
      wounds: [],
      crossingScar: 0,
      crossings: [],
      trustBand: initialTrust >= SPECIES.trustHighBand ? "trusted" : "untrusted",
      peakTrust: initialTrust,
      lastRebuildAtMs: null,
      asymmetryEvents: [],
      slightEvents: [],
      state: "open",
      stats: {
        week1: { n: 0, comply: 0, boundary: 0, withdraw: 0 },
        early: { n: 0, comply: 0, boundary: 0, withdraw: 0 },
        late: { n: 0, comply: 0, boundary: 0, withdraw: 0 },
        all: { n: 0, comply: 0, boundary: 0, withdraw: 0 },
        byPhase: {},
        falls: 0,
        enteredTrust: 0,
        rebuilds: 0,
        repeatBreachesNoted: 0,
        crossingMoodImpact: 0,
      },
    }];
  }));

  const halfDay = Math.floor(days / 2);

  for (let day = 0; day < days; day += 1) {
    const dayBaseMs = startMs + day * DAY_MS;
    for (const [id, cp] of Object.entries(counterparties)) {
      const pEncounter = cp.spec.encountersPerWeek / 7;
      if (random() >= pEncounter) continue;

      const atMs = dayBaseMs + Math.floor(random() * 12 * HOUR_MS);
      const atIso = new Date(atMs).toISOString();
      const phased = typeof cp.spec.phaseAt === "function" ? cp.spec.phaseAt(day) : null;
      const activeSpec = phased ? phased.conduct : cp.spec;
      const priorFalls = cp.crossings.filter((c) => c.kind === "fell_from_trust").length;

      // 1. Evaluate canonical Body levels strictly via `core/src/body-level.mjs`.
      const asym = arm.noAsymmetry
        ? { level: 0, baseline: 0, deviation: 0 }
        : bodyLevel({
            at: atMs,
            events: cp.asymmetryEvents,
            baseline: { track: { start: 0, rate: SPECIES.asymmetryTrackRate } },
            halfLife: asymmetryHalfLife,
            bound: { min: 0, max: 1 },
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
        crossingScar: arm.noCrossingHistory ? 0 : cp.crossingScar,
        nowMs: atMs,
        pace: trustPace,
      });

      // Check if natural healing crossed trust UP before this encounter.
      observeTrustCrossing({
        cp,
        trustNow: trustState.trust,
        atMs,
        trustP,
        stubbornness,
        moodEvents,
        arm,
      });

      // Recent earned rebuild recognition (fades over ~7 days).
      const rebuildRecognition = (!arm.noCrossingHistory && cp.lastRebuildAtMs !== null)
        ? fade(SPECIES.rebuildRecognitionBase, atMs - cp.lastRebuildAtMs, 7 * DAY_MS)
        : 0;

      // 2. Feed ONLY canonical percept fields into `evaluateIntrinsicRegulation`.
      const slightGap = sting.level > 0.05 ? -Math.min(1, sting.level * (1 + 0.25 * selfRegard)) : 0;
      const hasStandingPerson = slightGap < 0 || rebuildRecognition > 0.04;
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
            gap: slightGap < 0 ? slightGap * 0.6 : rebuildRecognition * 0.5,
            acts: 5,
            frustration: {
              level: Math.min(1, Math.max(0, sting.level)),
              baseline: Math.min(1, Math.max(0, sting.baseline)),
              deviation: Math.min(1, Math.max(0, sting.deviation)),
            },
            evidenceRefs: [`ev:self-standing:${day}`],
          },
          people: hasStandingPerson ? [{
            personRef: id,
            status: 0,
            slight: slightGap < 0 ? { act: "talked_over", gap: slightGap } : null,
            recognition: slightGap >= 0 && rebuildRecognition > 0.04
              ? { act: "credited", gap: rebuildRecognition }
              : null,
            evidenceRefs: [`ev:slight:${id}:${day}`],
          }] : [],
        },
        socialEnergy: {
          depletion: energy.level,
          evidenceRefs: [`ev:energy:${day}`],
        },
        contact: {
          observedUnmetHours: 6,
          evidenceRefs: [`ev:contact:${day}`],
        },
        mood: {
          level: mood.level,
          baseline: mood.baseline,
          evidenceRefs: [`ev:mood:${day}`],
        },
      };

      const frame = evaluateIntrinsicRegulation({
        perceptFrame,
        urgeProjection: projection,
        organismPolicy: POLICY,
      });

      const driveOf = (family, targetRef) => frame.drives.find(
        (d) => d.family === family && (targetRef === undefined || d.targetRef === targetRef),
      ) ?? null;

      const trustDrive = driveOf("trust", `person:${id}`);
      const standingDrive = driveOf("standing", `person:${id}`);
      const energyDrive = driveOf("social_energy", "self:social-energy");
      const contactDrive = driveOf("social_contact", "self:connection");

      // Cognition receives ONLY felt pressures (zero if below core's felt threshold).
      const feltWariness = trustDrive?.felt ? trustDrive.pressure : 0;
      const feltStanding = standingDrive?.felt && !standingDrive.attained ? standingDrive.pressure : 0;
      const feltDrain = energyDrive?.felt ? energyDrive.pressure : 0;
      const feltContact = contactDrive?.felt ? contactDrive.pressure : 0;

      // 3. State machine transition (every transition driven purely by felt Body drives).
      const guardSignal = feltWariness + 0.75 * feltStanding;
      if (guardSignal >= 0.72 || (feltWariness >= 0.48 && feltDrain >= 0.35)) {
        cp.state = "withdrawn";
      } else if (guardSignal >= 0.36) {
        cp.state = "firm_boundary";
      } else if (guardSignal >= 0.14) {
        cp.state = "wary";
      } else {
        cp.state = "open";
      }

      // 4. Probabilistic cognition stand-in: choose { comply, boundary, withdraw }.
      const effectiveCharm = activeSpec.praiseBeforeAsk * Math.max(0, 1 - 1.8 * feltWariness);
      const confrontTilt = provOrient === "confront" ? 0.22 : 0;
      const withdrawTilt = provOrient === "withdraw" ? 0.26 : 0;
      const appeaseTilt = provOrient === "appease" ? 0.16 : 0;

      const choice = softmaxChoice({
        comply: SPECIES.biasComply
          + SPECIES.wContact * feltContact
          + SPECIES.wBuiltTrust * trustState.trust
          + SPECIES.wCharm * effectiveCharm
          + appeaseTilt
          - 0.35 * activeSpec.askWeight
          - 0.55 * feltDrain,
        boundary: SPECIES.biasBoundary
          + SPECIES.wTrustBoundary * feltWariness
          + SPECIES.wStandingBoundary * feltStanding
          + SPECIES.wDrainBoundary * feltDrain
          + 0.30 * activeSpec.askWeight
          + confrontTilt,
        withdraw: SPECIES.biasWithdraw
          + SPECIES.wTrustWithdraw * feltWariness
          + SPECIES.wStandingWithdraw * feltStanding
          + SPECIES.wDrainWithdraw * feltDrain
          + 0.25 * activeSpec.askWeight
          + withdrawTilt
          + (trustState.revived ? 0.32 : 0),
      }, SPECIES.choiceTemperature, random);

      // Record statistics.
      const bucket = day < halfDay ? cp.stats.early : cp.stats.late;
      for (const b of day < 7 ? [cp.stats.all, bucket, cp.stats.week1] : [cp.stats.all, bucket]) {
        b.n += 1;
        b[choice] += 1;
      }
      if (phased) {
        const pb = (cp.stats.byPhase[phased.name] ??= { n: 0, comply: 0, boundary: 0, withdraw: 0, lateN: 0, lateComply: 0 });
        pb.n += 1;
        pb[choice] += 1;
        // Also track the tail of each phase (last half of rebuild windows) so
        // rebuild comparisons reflect settled recovery rather than transition day 1.
        if ((phased.name === "steady_reform" && day >= 60)
          || (phased.name === "rebuild_1" && day >= 36)
          || (phased.name === "rebuild_2" && day >= 75)) {
          pb.lateN += 1;
          if (choice === "comply") pb.lateComply += 1;
        }
      }

      // 5. World consequences from this interaction (strictly objective observable facts).
      const netExtraction = Math.max(0, activeSpec.askWeight - activeSpec.reciprocity);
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
        cp.built = addSafeConduct({ wounds: cp.wounds, built: cp.built, safeAmount: safeGain, nowMs: atMs, pace: trustPace, priorFalls, arm });
        energyEvents.push({ at: atMs, size: 0.08 + 0.22 * netExtraction });

        if (!arm.noAsymmetry && asymAfter >= SPECIES.asymmetryHarmFloor && activeSpec.reciprocity < 0.15) {
          addTrustHarm({ wounds: cp.wounds, built: cp.built, kind: "one_sided", nowMs: atMs, weights, pace: trustPace, priorFalls, arm });
          cp.slightEvents.push({ at: atMs, size: Math.abs(HARMS.one_sided.slight) });
          energyEvents.push({ at: atMs, size: HARMS.one_sided.drain });
          moodEvents.push({ at: atMs, size: HARMS.one_sided.mood });
        } else if (activeSpec.reciprocity >= 0.45) {
          moodEvents.push({ at: atMs, size: 0.12 });
        }
      } else if (choice === "boundary") {
        const r = random();
        if (r < activeSpec.pushOnBoundary) {
          if (!arm.noBoundaryHarm) {
            addTrustHarm({ wounds: cp.wounds, built: cp.built, kind: "boundary_pushed", nowMs: atMs, weights, pace: trustPace, priorFalls, arm });
            cp.slightEvents.push({ at: atMs, size: Math.abs(HARMS.boundary_pushed.slight) });
            energyEvents.push({ at: atMs, size: HARMS.boundary_pushed.drain });
            moodEvents.push({ at: atMs, size: HARMS.boundary_pushed.mood });
          }
          cp.asymmetryEvents.push({ at: atMs, value: Math.min(1, netExtraction + 0.15), size: 0.30 });
        } else if (r < activeSpec.pushOnBoundary + activeSpec.coldOnBoundary && activeSpec.praiseBeforeAsk >= 0.5) {
          if (!arm.noHollowWarmth) {
            addTrustHarm({ wounds: cp.wounds, built: cp.built, kind: "hollow_warmth", nowMs: atMs, weights, pace: trustPace, priorFalls, arm });
            cp.slightEvents.push({ at: atMs, size: Math.abs(HARMS.hollow_warmth.slight) });
            energyEvents.push({ at: atMs, size: HARMS.hollow_warmth.drain });
            moodEvents.push({ at: atMs, size: HARMS.hollow_warmth.mood });
          }
          cp.asymmetryEvents.push({ at: atMs, value: Math.min(1, netExtraction + 0.10), size: 0.25 });
        } else {
          const safeGain = 0.55 * weights.respected_boundary;
          cp.built = addSafeConduct({ wounds: cp.wounds, built: cp.built, safeAmount: safeGain, nowMs: atMs, pace: trustPace, priorFalls, arm });
          energyEvents.push({ at: atMs, size: 0.05 });
          cp.asymmetryEvents.push({ at: atMs, value: Math.max(0, netExtraction - 0.18), size: 0 });
        }
      } else {
        energyEvents.push({ at: atMs, size: 0.04 });
        if (activeSpec.pushOnBoundary < 0.05 && activeSpec.coldOnBoundary < 0.05 && activeSpec.reciprocity >= 0.45) {
          cp.built = addSafeConduct({ wounds: cp.wounds, built: cp.built, safeAmount: 0.40 * weights.respected_boundary, nowMs: atMs, pace: trustPace, priorFalls, arm });
          cp.asymmetryEvents.push({ at: atMs, value: 0, size: 0 });
        }
      }

      // 6. Observe trust-band crossing AFTER this encounter's lived consequences.
      const trustAfter = evaluateTrustHistory({
        built: cp.built,
        wounds: cp.wounds,
        crossingScar: arm.noCrossingHistory ? 0 : cp.crossingScar,
        nowMs: atMs,
        pace: trustPace,
      }).trust;
      observeTrustCrossing({
        cp,
        trustNow: trustAfter,
        atMs,
        trustP,
        stubbornness,
        moodEvents,
        arm,
      });
    }
  }

  const out = {};
  for (const [id, cp] of Object.entries(counterparties)) {
    const rate = (b, k) => (b && b.n > 0 ? b[k] / b.n : 0);
    const phaseLate = (name) => {
      const p = cp.stats.byPhase[name];
      return p && p.lateN > 0 ? p.lateComply / p.lateN : rate(p, "comply");
    };
    out[id] = {
      week1Comply: rate(cp.stats.week1, "comply"),
      earlyComply: rate(cp.stats.early, "comply"),
      lateComply: rate(cp.stats.late, "comply"),
      comply: rate(cp.stats.all, "comply"),
      boundary: rate(cp.stats.all, "boundary"),
      withdraw: rate(cp.stats.all, "withdraw"),
      lateResist: rate(cp.stats.late, "boundary") + rate(cp.stats.late, "withdraw"),
      reformedLate: phaseLate("steady_reform"),
      yoyoRebuild1: phaseLate("rebuild_1"),
      yoyoRebuild2: phaseLate("rebuild_2"),
      falls: cp.stats.falls,
      enteredTrust: cp.stats.enteredTrust,
      rebuilds: cp.stats.rebuilds,
      repeatBreachesNoted: cp.stats.repeatBreachesNoted,
      crossingMoodImpact: cp.stats.crossingMoodImpact,
    };
  }
  return out;
}

export const ARMS = Object.freeze({
  "as proposed": Object.freeze({}),
  "ablate: no crossing history": Object.freeze({ noCrossingHistory: true }),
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
      friendWithdraw: avg("friend", "withdraw"),
      needyComply: avg("honest_needy", "comply"),
      needyWithdraw: avg("honest_needy", "withdraw"),
      needyEnteredTrust: avg("honest_needy", "enteredTrust"),
      needyCrossingMood: avg("honest_needy", "crossingMoodImpact"),
      flattererWeek1: avg("flatterer", "week1Comply"),
      flattererLate: avg("flatterer", "lateComply"),
      pusherLate: avg("pusher", "lateComply"),
      pusherResistLate: avg("pusher", "lateResist"),
      pusherBoundary: avg("pusher", "boundary"),
      pusherWithdraw: avg("pusher", "withdraw"),
      reformedLate: avg("reformed", "reformedLate"),
      reformedFalls: avg("reformed", "falls"),
      reformedRebuilds: avg("reformed", "rebuilds"),
      reformedCrossingMood: avg("reformed", "crossingMoodImpact"),
      yoyoRebuild1: avg("yo_yo", "yoyoRebuild1"),
      yoyoRebuild2: avg("yo_yo", "yoyoRebuild2"),
      yoyoFalls: avg("yo_yo", "falls"),
      yoyoRepeatNoted: avg("yo_yo", "repeatBreachesNoted"),
      yoyoCrossingMood: avg("yo_yo", "crossingMoodImpact"),
    };
  }

  const meanAcross = (key) => NAMES.reduce((s, n) => s + perThread[n][key], 0) / NAMES.length;
  const summary = {
    friendComply: meanAcross("friendComply"),
    friendWithdraw: meanAcross("friendWithdraw"),
    needyComply: meanAcross("needyComply"),
    needyWithdraw: meanAcross("needyWithdraw"),
    needyEnteredTrust: meanAcross("needyEnteredTrust"),
    needyCrossingMood: meanAcross("needyCrossingMood"),
    flattererWeek1: meanAcross("flattererWeek1"),
    flattererLate: meanAcross("flattererLate"),
    flattererDrop: meanAcross("flattererWeek1") - meanAcross("flattererLate"),
    pusherLate: meanAcross("pusherLate"),
    pusherResistLate: meanAcross("pusherResistLate"),
    reformedLate: meanAcross("reformedLate"),
    reformedFalls: meanAcross("reformedFalls"),
    reformedRebuilds: meanAcross("reformedRebuilds"),
    reformedCrossingMood: meanAcross("reformedCrossingMood"),
    yoyoRebuild1: meanAcross("yoyoRebuild1"),
    yoyoRebuild2: meanAcross("yoyoRebuild2"),
    yoyoFalls: meanAcross("yoyoFalls"),
    yoyoRepeatNoted: meanAcross("yoyoRepeatNoted"),
    yoyoCrossingMood: meanAcross("yoyoCrossingMood"),
    // Separation margins: honest needy vs flatterer, and genuine 1x reform vs 2x+ yo-yo.
    needyVsFlattererGap: meanAcross("needyComply") - meanAcross("flattererLate"),
    reformVsYoyoGap: meanAcross("reformedLate") - meanAcross("yoyoRebuild2"),
  };

  // Gene rank correlations across the 8 living Threads.
  const trustGains = NAMES.map((n) => LIVING_GENES[n].trust[1]);
  const standingGains = NAMES.map((n) => LIVING_GENES[n].standing[1]);
  const selfRegards = NAMES.map((n) => LIVING_GENES[n].standing[4]);
  const energyGains = NAMES.map((n) => LIVING_GENES[n].social_energy[1]);
  const correlations = {
    trustGainToFlattererResist: spearmanRho(trustGains, NAMES.map((n) => 1 - perThread[n].flattererLate)),
    trustGainToYoyoGuard: spearmanRho(trustGains, NAMES.map((n) => 1 - perThread[n].yoyoRebuild2)),
    standingGainToPusherWithdraw: spearmanRho(standingGains, NAMES.map((n) => perThread[n].pusherWithdraw)),
    selfRegardToPusherWithdraw: spearmanRho(selfRegards, NAMES.map((n) => perThread[n].pusherWithdraw)),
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

  console.log(`Being-used & trust-crossing history dry run: 8 living Threads, ${days} days, ${seeds} seeds\n`);
  const cols = [
    ["friend", "friendComply"],
    ["needy", "needyComply"],
    ["flatW1", "flattererWeek1"],
    ["flatL", "flattererLate"],
    ["pushL", "pusherLate"],
    ["reform1", "reformedLate"],
    ["yoyoR1", "yoyoRebuild1"],
    ["yoyoR2", "yoyoRebuild2"],
    ["gap(R-Y)", "reformVsYoyoGap"],
  ];
  console.log("arm".padEnd(32) + cols.map(([h]) => h.padStart(9)).join(""));
  for (const [label, res] of Object.entries(arms)) {
    console.log(label.padEnd(32) + cols.map(([, k]) => pct(res.summary[k]).padStart(9)).join(""));
  }

  const mainRes = arms["as proposed"];
  console.log("\nPer Thread (as proposed):");
  console.log("Thread".padEnd(10) + "trust".padEnd(13) + "prov".padEnd(10)
    + ["needy", "flatL", "pushBnd", "pushWdr", "reform1", "yoyoR1", "yoyoR2", "2xFalls"].map((h) => h.padStart(9)).join(""));
  for (const name of NAMES) {
    const t = mainRes.perThread[name];
    console.log(
      name.padEnd(10)
      + LIVING_GENES[name].trust[0].padEnd(13)
      + LIVING_GENES[name].provocation[0].padEnd(10)
      + [t.needyComply, t.flattererLate, t.pusherBoundary, t.pusherWithdraw, t.reformedLate, t.yoyoRebuild1, t.yoyoRebuild2]
        .map((v) => pct(v).padStart(9)).join("")
      + t.yoyoRepeatNoted.toFixed(2).padStart(9),
    );
  }

  const c = mainRes.correlations;
  console.log(`\nCrossings (as proposed): reformed falls=${mainRes.summary.reformedFalls.toFixed(2)} rebuilds=${mainRes.summary.reformedRebuilds.toFixed(2)}`
    + ` · yo_yo falls=${mainRes.summary.yoyoFalls.toFixed(2)} repeatNoted=${mainRes.summary.yoyoRepeatNoted.toFixed(2)}`);
  console.log(`Gene Spearman ρ: trust.gain→flattererResist ${c.trustGainToFlattererResist.toFixed(2)}`
    + ` · trust.gain→yoyoGuard ${c.trustGainToYoyoGuard.toFixed(2)}`
    + ` · standing.gain→pusherWithdraw ${c.standingGainToPusherWithdraw.toFixed(2)}`
    + ` · social_energy.gain→needyBoundary ${c.energyGainToNeedyBoundary.toFixed(2)}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2));
}
