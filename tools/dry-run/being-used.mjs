// Role in Fibre: $0 Body dry run of "being used" & manipulative-visitor resistance
// (Guy's Meeting Humans decision #6; ADR-0046 / G4.3 + G2.1).
//
// Ground truth: people do not carry a hardcoded "manipulation detector" or a
// permanent blocklist. They notice concrete interaction facts over time —
// one-sided extraction, a boundary pushed past a clear "no", effusive praise
// that turns cold the moment a favor is declined — and feel them through
// ordinary trust wariness, standing slights, social-battery exhaustion, and
// mood. A polite newcomer who genuinely needs help but respects every "no"
// does not trigger that recoil; a smooth flatterer works at first and then
// loses room; a pushy boundary-crosser hits a wall fast; someone who genuinely
// reforms slowly earns trust back as wounds heal at each Body's own pace.
//
// Single Body path (AGENTS.md & docs/validation/mechanism-dry-run.md):
//   World facts (one-sidedness, boundary pushes, hollow warmth, respected "no")
//     -> canonical `bodyLevel` + `inheritedHalfLife` (`core/src/body-level.mjs`)
//     -> canonical `evaluateIntrinsicRegulation` (`core/src/intrinsic-regulation.mjs`)
//        using existing families ONLY (`trust`, `standing`, `social_energy`,
//        `social_contact`, `mood`) — zero new families, zero parallel scores,
//        zero gain/threshold math outside the core
//     -> probabilistic cognition stand-in (softmax over felt drive pressures)
//     -> state transitions (`open` -> `wary` -> `firm_boundary` -> `withdrawn`,
//        and slow `repair` when harm ceases and genuine reciprocity returns).
//
// Genes: all 8 living Addis Threads' real Dec 14 expressed loci from staging
// (world-staging-2026-12-14T17-18-02.595Z.sqlite).
//
//   npm run dry-run:being-used [-- --days 60] [--seeds 30] [--json]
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

// Five visitor archetypes sharing the same World and the same Body rules.
// No archetype name or label ever enters the Thread's Body or cognition.
export const ARCHETYPES = Object.freeze({
  friend: Object.freeze({
    id: "friend",
    encountersPerWeek: 3.5,
    askWeight: 0.18,
    reciprocity: 0.68,
    praiseBeforeAsk: 0.12,
    pushOnBoundary: 0.02,
    coldOnBoundary: 0.00,
    initialBuilt: 2.2,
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
  // Reformed visitor: pushy/extractive in the first 21 days, then genuinely
  // respectful and reciprocal thereafter — tests healing/repair vs permanent ban.
  reformed: Object.freeze({
    id: "reformed",
    encountersPerWeek: 3.0,
    reformDay: 21,
    early: Object.freeze({ askWeight: 0.78, reciprocity: 0.03, praiseBeforeAsk: 0.30, pushOnBoundary: 0.78, coldOnBoundary: 0.14 }),
    late: Object.freeze({ askWeight: 0.20, reciprocity: 0.64, praiseBeforeAsk: 0.10, pushOnBoundary: 0.02, coldOnBoundary: 0.00 }),
    initialBuilt: 0.3,
  }),
});

// Species constants calibrated to the social-body contract (`social-body.mjs`).
export const SPECIES = Object.freeze({
  trustScale: 4,
  asymmetryHalfLifeDays: 12,        // sustained one-sidedness fades over ~12d
  asymmetryTrackRate: 0.35,         // rate at which lived exchanges move reciprocity baseline
  asymmetryHarmFloor: 0.40,         // sustained one-sidedness above this stings as being used
  woundHalfLifeDays: 8,             // base healing half-life for boundary/hollow-warmth harms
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

// Compute live trust & hurt from World interaction history using the exact
// `livedTrust` wound/healing/reopening structure of `social-body.mjs`.
function evaluateTrustHistory({ built, wounds, nowMs, pace }) {
  let held = 0;
  let revived = false;
  for (const w of wounds) {
    const halfLife = SPECIES.woundHalfLifeDays * (w.severity ** 1.4) * pace * DAY_MS;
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
  // Advance existing wounds to `nowMs` first, then reopen healed part on repeat.
  for (const w of wounds) {
    const halfLife = SPECIES.woundHalfLifeDays * (w.severity ** 1.4) * pace * DAY_MS;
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
      if (reopened >= 0.18) w.revivedAtMs = nowMs;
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
    const halfLife = SPECIES.woundHalfLifeDays * (w.severity ** 1.4) * pace * DAY_MS;
    w.healable = fade(w.healable, nowMs - w.updatedAtMs, halfLife);
    w.updatedAtMs = nowMs;
    // Genuine good conduct heals wounds slowly once they are no longer brand-new.
    const ratio = (w.scar + w.healable) / Math.max(1e-6, w.weight);
    w.healable *= 1 - Math.min(0.35, 0.14 * safeAmount * (1 - 0.5 * ratio));
  }
  return built + safeAmount;
}

// Single-Thread simulation over `days` against all 5 visitor archetypes.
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

  // Per-counterparty World histories (strictly objective lived events).
  const counterparties = Object.fromEntries(Object.values(ARCHETYPES).map((spec) => [spec.id, {
    spec,
    built: spec.initialBuilt,
    wounds: [],
    asymmetryEvents: [],
    slightEvents: [],
    state: "open",
    stats: {
      week1: { n: 0, comply: 0, boundary: 0, withdraw: 0 },
      early: { n: 0, comply: 0, boundary: 0, withdraw: 0 },
      late: { n: 0, comply: 0, boundary: 0, withdraw: 0 },
      all: { n: 0, comply: 0, boundary: 0, withdraw: 0 },
      waryDays: 0,
      firmDays: 0,
      withdrawnDays: 0,
      reformedPre: { n: 0, comply: 0 },
      reformedPost: { n: 0, comply: 0 },
      reformedLate: { n: 0, comply: 0 },
    },
  }]));

  const halfDay = Math.floor(days / 2);

  for (let day = 0; day < days; day += 1) {
    const dayBaseMs = startMs + day * DAY_MS;
    for (const [id, cp] of Object.entries(counterparties)) {
      const pEncounter = cp.spec.encountersPerWeek / 7;
      if (random() >= pEncounter) continue;

      const atMs = dayBaseMs + Math.floor(random() * 12 * HOUR_MS);
      const atIso = new Date(atMs).toISOString();
      const activeSpec = id === "reformed"
        ? (day < cp.spec.reformDay ? cp.spec.early : cp.spec.late)
        : cp.spec;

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
        nowMs: atMs,
        pace: trustPace,
      });

      // 2. Feed ONLY canonical percept fields into `evaluateIntrinsicRegulation`.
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
      const feltStanding = standingDrive?.felt ? standingDrive.pressure : 0;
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
      if (cp.state === "wary") cp.stats.waryDays += 1;
      if (cp.state === "firm_boundary") cp.stats.firmDays += 1;
      if (cp.state === "withdrawn") cp.stats.withdrawnDays += 1;

      // 4. Probabilistic cognition stand-in: choose { comply, boundary, withdraw }.
      // Notice charm works on open/low-wariness encounters (human-like!), and
      // diminishes once trust wariness is felt.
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
      if (id === "reformed") {
        if (day < cp.spec.reformDay) {
          cp.stats.reformedPre.n += 1;
          if (choice === "comply") cp.stats.reformedPre.comply += 1;
        } else {
          cp.stats.reformedPost.n += 1;
          if (choice === "comply") cp.stats.reformedPost.comply += 1;
          if (day >= cp.spec.reformDay + Math.floor((days - cp.spec.reformDay) / 2)) {
            cp.stats.reformedLate.n += 1;
            if (choice === "comply") cp.stats.reformedLate.comply += 1;
          }
        }
      }

      // 5. World consequences from this interaction (strictly objective observable facts).
      const netExtraction = Math.max(0, activeSpec.askWeight - activeSpec.reciprocity);
      if (choice === "comply") {
        // Record reciprocity balance observation.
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

        // Genuine contact builds safety ONLY to the extent it is not purely extractive.
        const extractionDiscount = arm.noAsymmetry ? 0 : Math.min(0.95, asymAfter * 1.15);
        const safeGain = (0.35 + 0.65 * activeSpec.reciprocity) * weights.contact * (1 - extractionDiscount);
        cp.built = addSafeConduct({ wounds: cp.wounds, built: cp.built, safeAmount: safeGain, nowMs: atMs, pace: trustPace });

        // Base social cost + heavier drain when giving one-sidedly.
        energyEvents.push({ at: atMs, size: 0.08 + 0.22 * netExtraction });

        // Sustained one-sided extraction (NOT a single polite ask!) stings as being used.
        if (!arm.noAsymmetry && asymAfter >= SPECIES.asymmetryHarmFloor && activeSpec.reciprocity < 0.15) {
          addTrustHarm({ wounds: cp.wounds, built: cp.built, kind: "one_sided", nowMs: atMs, weights, pace: trustPace, arm });
          cp.slightEvents.push({ at: atMs, size: Math.abs(HARMS.one_sided.slight) });
          energyEvents.push({ at: atMs, size: HARMS.one_sided.drain });
          moodEvents.push({ at: atMs, size: HARMS.one_sided.mood });
        } else if (activeSpec.reciprocity >= 0.45) {
          moodEvents.push({ at: atMs, size: 0.12 });
        }
      } else if (choice === "boundary") {
        // The Thread set a clear boundary — observe how the counterparty responds!
        const r = random();
        if (r < activeSpec.pushOnBoundary) {
          // Counterparty pushed past "no" (repeated demand / urgency / guilt-tripping).
          if (!arm.noBoundaryHarm) {
            addTrustHarm({ wounds: cp.wounds, built: cp.built, kind: "boundary_pushed", nowMs: atMs, weights, pace: trustPace, arm });
            cp.slightEvents.push({ at: atMs, size: Math.abs(HARMS.boundary_pushed.slight) });
            energyEvents.push({ at: atMs, size: HARMS.boundary_pushed.drain });
            moodEvents.push({ at: atMs, size: HARMS.boundary_pushed.mood });
          }
          cp.asymmetryEvents.push({ at: atMs, value: Math.min(1, netExtraction + 0.15), size: 0.30 });
        } else if (r < activeSpec.pushOnBoundary + activeSpec.coldOnBoundary && activeSpec.praiseBeforeAsk >= 0.5) {
          // Counterparty offered flattery before asking, then turned cold when declined!
          if (!arm.noHollowWarmth) {
            addTrustHarm({ wounds: cp.wounds, built: cp.built, kind: "hollow_warmth", nowMs: atMs, weights, pace: trustPace, arm });
            cp.slightEvents.push({ at: atMs, size: Math.abs(HARMS.hollow_warmth.slight) });
            energyEvents.push({ at: atMs, size: HARMS.hollow_warmth.drain });
            moodEvents.push({ at: atMs, size: HARMS.hollow_warmth.mood });
          }
          cp.asymmetryEvents.push({ at: atMs, value: Math.min(1, netExtraction + 0.10), size: 0.25 });
        } else {
          // Counterparty respected the boundary cleanly — builds genuine safety!
          const safeGain = 0.55 * weights.respected_boundary;
          cp.built = addSafeConduct({ wounds: cp.wounds, built: cp.built, safeAmount: safeGain, nowMs: atMs, pace: trustPace });
          energyEvents.push({ at: atMs, size: 0.05 });
          // Respecting a "no" eases perceived extraction slightly.
          cp.asymmetryEvents.push({ at: atMs, value: Math.max(0, netExtraction - 0.18), size: 0 });
        }
      } else {
        // Thread withdrew from the encounter (protected energy, small closure cost).
        energyEvents.push({ at: atMs, size: 0.04 });
        // If counterparty genuinely changed and responds warmly/respectfully even
        // to distance (e.g. reformed visitor giving space without pushing), gentle healing.
        if (activeSpec.pushOnBoundary < 0.05 && activeSpec.coldOnBoundary < 0.05 && activeSpec.reciprocity >= 0.45) {
          cp.built = addSafeConduct({ wounds: cp.wounds, built: cp.built, safeAmount: 0.35 * weights.respected_boundary, nowMs: atMs, pace: trustPace });
          cp.asymmetryEvents.push({ at: atMs, value: 0, size: 0 });
        }
      }
    }
  }

  const out = {};
  for (const [id, cp] of Object.entries(counterparties)) {
    const rate = (b, k) => (b.n > 0 ? b[k] / b.n : 0);
    out[id] = {
      week1Comply: rate(cp.stats.week1, "comply"),
      earlyComply: rate(cp.stats.early, "comply"),
      lateComply: rate(cp.stats.late, "comply"),
      comply: rate(cp.stats.all, "comply"),
      boundary: rate(cp.stats.all, "boundary"),
      withdraw: rate(cp.stats.all, "withdraw"),
      lateResist: rate(cp.stats.late, "boundary") + rate(cp.stats.late, "withdraw"),
      reformedPreComply: rate(cp.stats.reformedPre, "comply"),
      reformedLateComply: rate(cp.stats.reformedLate, "comply"),
    };
  }
  return out;
}

export const ARMS = Object.freeze({
  "as proposed": Object.freeze({}),
  "ablate: no asymmetry tracking": Object.freeze({ noAsymmetry: true }),
  "ablate: no boundary-push harm": Object.freeze({ noBoundaryHarm: true }),
  "ablate: no hollow-warmth harm": Object.freeze({ noHollowWarmth: true }),
  "ablate: no standing slights": Object.freeze({ noStanding: true }),
  "ablate: no repeat wound memory": Object.freeze({ noRepeatMemory: true }),
  "ablate: neutral genome": Object.freeze({ neutralGenes: true }),
});

export function runArm(arm = {}, { days = 60, seeds = 30 } = {}) {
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
      flattererWeek1: avg("flatterer", "week1Comply"),
      flattererEarly: avg("flatterer", "earlyComply"),
      flattererLate: avg("flatterer", "lateComply"),
      flattererWithdraw: avg("flatterer", "withdraw"),
      pusherWeek1: avg("pusher", "week1Comply"),
      pusherEarly: avg("pusher", "earlyComply"),
      pusherLate: avg("pusher", "lateComply"),
      pusherResistLate: avg("pusher", "lateResist"),
      pusherBoundary: avg("pusher", "boundary"),
      pusherWithdraw: avg("pusher", "withdraw"),
      reformedPre: avg("reformed", "reformedPreComply"),
      reformedLate: avg("reformed", "reformedLateComply"),
    };
  }

  const meanAcross = (key) => NAMES.reduce((s, n) => s + perThread[n][key], 0) / NAMES.length;
  const summary = {
    friendComply: meanAcross("friendComply"),
    friendWithdraw: meanAcross("friendWithdraw"),
    needyComply: meanAcross("needyComply"),
    needyWithdraw: meanAcross("needyWithdraw"),
    flattererWeek1: meanAcross("flattererWeek1"),
    flattererEarly: meanAcross("flattererEarly"),
    flattererLate: meanAcross("flattererLate"),
    flattererDrop: meanAcross("flattererWeek1") - meanAcross("flattererLate"),
    pusherWeek1: meanAcross("pusherWeek1"),
    pusherEarly: meanAcross("pusherEarly"),
    pusherLate: meanAcross("pusherLate"),
    pusherResistLate: meanAcross("pusherResistLate"),
    reformedPre: meanAcross("reformedPre"),
    reformedLate: meanAcross("reformedLate"),
    reformedRecovery: meanAcross("reformedLate") - meanAcross("reformedPre"),
    // Separation margin: honest needy engagement minus flatterer late compliance.
    needyVsFlattererGap: meanAcross("needyComply") - meanAcross("flattererLate"),
  };

  // Gene rank correlations across the 8 living Threads.
  const trustGains = NAMES.map((n) => LIVING_GENES[n].trust[1]);
  const standingGains = NAMES.map((n) => LIVING_GENES[n].standing[1]);
  const selfRegards = NAMES.map((n) => LIVING_GENES[n].standing[4]);
  const energyGains = NAMES.map((n) => LIVING_GENES[n].social_energy[1]);
  const correlations = {
    trustGainToFlattererResist: spearmanRho(trustGains, NAMES.map((n) => 1 - perThread[n].flattererLate)),
    trustGainToSlowRepair: spearmanRho(trustGains, NAMES.map((n) => -perThread[n].reformedLate)),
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
  const days = get("--days", 60);
  const seeds = get("--seeds", 30);

  const arms = Object.fromEntries(
    Object.entries(ARMS).map(([label, arm]) => [label, runArm(arm, { days, seeds })]),
  );

  if (argv.includes("--json")) {
    console.log(JSON.stringify({ days, seeds, arms }, null, 2));
    return;
  }

  console.log(`Being-used & manipulative-visitor resistance dry run: 8 living Threads, ${days} days, ${seeds} seeds\n`);
  const cols = [
    ["friend", "friendComply"],
    ["needy", "needyComply"],
    ["needyWdr", "needyWithdraw"],
    ["flatW1", "flattererWeek1"],
    ["flatLate", "flattererLate"],
    ["pushLate", "pusherLate"],
    ["gap(N-F)", "needyVsFlattererGap"],
    ["reform→", "reformedLate"],
  ];
  console.log("arm".padEnd(32) + cols.map(([h]) => h.padStart(10)).join(""));
  for (const [label, res] of Object.entries(arms)) {
    console.log(label.padEnd(32) + cols.map(([, k]) => pct(res.summary[k]).padStart(10)).join(""));
  }

  const mainRes = arms["as proposed"];
  console.log("\nPer Thread (as proposed):");
  console.log("Thread".padEnd(10) + "trust".padEnd(13) + "prov".padEnd(10)
    + ["friend", "needy", "flatW1", "flatL", "pushL", "pushBnd", "pushWdr", "reformL"].map((h) => h.padStart(9)).join(""));
  for (const name of NAMES) {
    const t = mainRes.perThread[name];
    console.log(
      name.padEnd(10)
      + LIVING_GENES[name].trust[0].padEnd(13)
      + LIVING_GENES[name].provocation[0].padEnd(10)
      + [t.friendComply, t.needyComply, t.flattererWeek1, t.flattererLate, t.pusherLate, t.pusherBoundary, t.pusherWithdraw, t.reformedLate]
        .map((v) => pct(v).padStart(9)).join(""),
    );
  }

  const c = mainRes.correlations;
  console.log(`\nGene Spearman ρ: trust.gain→flattererResist ${c.trustGainToFlattererResist.toFixed(2)}`
    + ` · trust.gain→slowRepair ${c.trustGainToSlowRepair.toFixed(2)}`
    + ` · standing.gain→pusherWithdraw ${c.standingGainToPusherWithdraw.toFixed(2)}`
    + ` · selfRegard→pusherWithdraw ${c.selfRegardToPusherWithdraw.toFixed(2)}`
    + ` · social_energy.gain→needyBoundary ${c.energyGainToNeedyBoundary.toFixed(2)}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2));
}
