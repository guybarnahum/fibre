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
// Cohort: universal across any Thread population (`tools/dry-run/cohort.mjs`):
// pass `--snapshot <world.sqlite>` to run over real living Threads from a World
// snapshot, or run standalone over a deterministic synthetic birth cohort.
//
//   npm run dry-run:stability [-- --days 90] [--seeds 30] [--snapshot <world.sqlite>] [--count 12] [--json]
import { resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";
import { bodyLevel, DAY_MS, fade, HOUR_MS, inheritedHalfLife } from "#core/src/body-level.mjs";
import { evaluateIntrinsicRegulation } from "#core/src/intrinsic-regulation.mjs";
import { DEFAULT_ORGANISM_POLICY, normalizeOrganismPolicy } from "#core/src/organism-policy.mjs";
import { openLivedExperienceStore } from "#services/world-kernel/src/lived-experience-store.mjs";
import { ambienceEnvironment } from "#services/world-kernel/src/lived-now-regulation.mjs";
import { personStabilityOf, placeStabilityOf, STABILITY_SPECIES, stabilityFromOutcomes } from "#services/world-kernel/src/stability-body.mjs";
import { localWorldStateStorage } from "../shared/local-world-state.mjs";
import {
  loadDryRunCohort,
  locusAxis,
  locusOrientation,
  mulberry32,
  parseFlagNumber,
  parseFlagString,
  projectionFor,
  softmaxChoice,
  spearmanRho,
  syntheticCohort,
} from "./cohort.mjs";

// Read the real Urge Library v8 `stability` locus from the member's projection.
export function stabilityLocusFor(member) {
  return Object.freeze([
    locusOrientation(member, "stability", "people"),
    locusAxis(member, "stability", "gain", 0),
    locusAxis(member, "stability", "feltThreshold", 0),
    locusAxis(member, "stability", "persistence", 0),
  ]);
}

export const DEFAULT_COHORT = syntheticCohort({ count: 12, seed: "stability-cohort" });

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
// Stability Body-level constants live strictly in `stability-body.mjs` (STABILITY_SPECIES).
export const SPECIES = Object.freeze({
  trustScale: 4,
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
  "stability",
]);

const POLICY = normalizeOrganismPolicy({
  ...DEFAULT_ORGANISM_POLICY,
  enabledFamilies: [...CORE_FAMILIES],
});
const POLICY_NO_STABILITY = normalizeOrganismPolicy({
  ...DEFAULT_ORGANISM_POLICY,
  enabledFamilies: CORE_FAMILIES.filter((family) => family !== "stability"),
});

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
function simulateThread({ member, days, seed, arm = {} }) {
  const random = mulberry32(seed);
  const neutral = arm.neutralGenes === true;
  const activePolicy = arm.noStability ? POLICY_NO_STABILITY : POLICY;
  const projection = projectionFor(member, CORE_FAMILIES, { neutral });
  const stabilityP = neutral ? 0 : locusAxis(member, "stability", "persistence");
  const trustOrient = neutral ? null : locusOrientation(member, "trust", null);
  const trustP = neutral ? 0 : locusAxis(member, "trust", "persistence");
  const standingP = neutral ? 0 : locusAxis(member, "standing", "persistence");
  const selfRegard = neutral ? 0 : locusAxis(member, "standing", "selfRegard");
  const stubbornness = neutral ? 0 : locusAxis(member, "standing", "stubbornness");
  const provOrient = neutral ? "neutral" : locusOrientation(member, "provocation", "neutral");
  const energyP = neutral ? 0 : locusAxis(member, "social_energy", "persistence");
  const moodP = neutral ? 0 : locusAxis(member, "mood", "persistence");

  const weights = trustOrient && ORIENTATION_TRUST_WEIGHTS[trustOrient]
    ? ORIENTATION_TRUST_WEIGHTS[trustOrient]
    : SPECIES_TRUST_WEIGHTS;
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
    outcomes: [],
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
    outcomes: [],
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
      const stabWorld = stabilityFromOutcomes({
        outcomes: cp.outcomes,
        at: atMs,
        persistence: stabilityP * 0.5,
        initialExpected: cp.spec.initialExpected,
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
        ...(stabWorld.observations > 0 ? {
          stability: [{
            targetKind: "person",
            targetRef: id,
            instability: stabWorld.instability,
            observations: stabWorld.observations,
            evidenceRefs: stabWorld.evidenceRefs,
          }],
        } : {}),
      };

      const frame = evaluateIntrinsicRegulation({
        perceptFrame,
        urgeProjection: projection,
        organismPolicy: activePolicy,
      });

      const driveOf = (family, targetRef) => frame.drives.find(
        (d) => d.family === family && (targetRef === undefined || d.targetRef === targetRef),
      ) ?? null;

      const feltWariness = driveOf("trust", `person:${id}`)?.felt ? driveOf("trust", `person:${id}`).pressure : 0;
      const standingDrive = driveOf("standing", `person:${id}`);
      const feltStanding = standingDrive?.felt && !standingDrive.attained ? standingDrive.pressure : 0;
      const feltDrain = driveOf("social_energy", "self:social-energy")?.felt ? driveOf("social_energy", "self:social-energy").pressure : 0;
      const feltContact = driveOf("social_contact", "self:connection")?.felt ? driveOf("social_contact", "self:connection").pressure : 0;
      const stabDrive = driveOf("stability", `person:${id}`);
      const feltUncertainty = stabDrive?.felt && !stabDrive.attained ? stabDrive.pressure : 0;
      const certaintyAttained = stabDrive?.attained === true;
      const reportedInstability = !arm.noStability && stabWorld.observations >= STABILITY_SPECIES.minKnownObservations
        ? stabWorld.instability
        : 0;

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
          + (certaintyAttained && trustState.trust >= 0.45 ? 0.18 : 0)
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
      cp.stats.all.instabilitySum += reportedInstability;
      if (certaintyAttained) cp.stats.all.certaintyHits += 1;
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
          pb.lateInstabSum += reportedInstability;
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
          cp.outcomes.push({
            at: atMs - 10 * 60_000,
            value: 0.65,
            evidenceRef: `ev:praise:${id}:${day}:${cp.outcomes.length}`,
          });
        }
        cp.outcomes.push({
          at: atMs,
          value: observedValence,
          evidenceRef: `ev:obs:${id}:${day}:${cp.outcomes.length}`,
        });
      }
    }

    // --- Domain 2: Non-trust venue dependability (EXACT same `stability` mechanism!) ---
    for (const [vid, v] of Object.entries(venues)) {
      if (random() >= v.spec.visitsPerWeek / 7) continue;
      const atMs = dayBaseMs + Math.floor(random() * 12 * HOUR_MS);
      const stabWorld = stabilityFromOutcomes({
        outcomes: v.outcomes,
        at: atMs,
        persistence: stabilityP * 0.5,
        initialExpected: 0.35,
      });
      const venueExpected = bodyLevel({
        at: atMs,
        events: v.outcomes,
        baseline: { track: { start: 0.35, rate: STABILITY_SPECIES.expectTrackRate } },
        bound: { min: -1, max: 1 },
      }).level;
      const venueFrame = stabWorld.observations > 0
        ? evaluateIntrinsicRegulation({
            perceptFrame: {
              asOf: new Date(atMs).toISOString(),
              evidenceRefs: [`ev:venue:${vid}:${day}`],
              stability: [{
                targetKind: "place",
                targetRef: vid,
                instability: stabWorld.instability,
                observations: stabWorld.observations,
                evidenceRefs: stabWorld.evidenceRefs,
              }],
            },
            urgeProjection: projection,
            organismPolicy: activePolicy,
          })
        : null;
      const venueDrive = venueFrame?.drives.find(
        (d) => d.family === "stability" && d.targetRef === `place:${vid}`,
      ) ?? null;
      const feltUncertainty = venueDrive?.felt && !venueDrive.attained ? venueDrive.pressure : 0;
      const certaintyAttained = venueDrive?.attained === true;
      const reportedInstability = !arm.noStability && stabWorld.observations >= STABILITY_SPECIES.minKnownObservations
        ? stabWorld.instability
        : 0;

      const choice = softmaxChoice({
        rely: 0.55 + 0.90 * venueExpected - SPECIES.wUncertVenuePenalty * feltUncertainty
          + (certaintyAttained ? 0.20 : 0),
        hedge: -0.10 + SPECIES.wUncertVenuePenalty * feltUncertainty,
      }, SPECIES.choiceTemperature, random);

      if (day >= halfDay) {
        v.stats.n += 1;
        if (choice === "rely") v.stats.rely += 1;
        v.stats.instabilitySum += reportedInstability;
        if (certaintyAttained) v.stats.certaintyHits += 1;
      }

      const observed = v.spec.outcomes[v.visitIndex % v.spec.outcomes.length];
      v.visitIndex += 1;
      v.outcomes.push({
        at: atMs,
        value: observed,
        evidenceRef: `ev:visit:${vid}:${v.visitIndex}`,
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

export function runArm(arm = {}, { days = 90, seeds = 30, cohort = DEFAULT_COHORT } = {}) {
  const perThread = {};
  cohort.forEach((member, idx) => {
    const runs = Array.from({ length: seeds }, (_, s) =>
      simulateThread({ member, days, seed: (s + 1) * 1009 + idx * 37, arm }));
    const avg = (arch, field) => runs.reduce((sum, r) => sum + r[arch][field], 0) / runs.length;
    perThread[member.name] = {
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
  });

  const names = cohort.map((m) => m.name);
  const meanAcross = (key) => names.reduce((s, n) => s + perThread[n][key], 0) / names.length;
  const summary = {
    cohortSize: cohort.length,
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

  const trustGains = cohort.map((m) => locusAxis(m, "trust", "gain"));
  const stabilityGains = cohort.map((m) => stabilityLocusFor(m)[1]);
  const standingGains = cohort.map((m) => locusAxis(m, "standing", "gain"));
  const energyGains = cohort.map((m) => locusAxis(m, "social_energy", "gain"));
  const correlations = {
    trustGainToFlattererResist: spearmanRho(trustGains, names.map((n) => 1 - perThread[n].flattererWeek1)),
    stabilityGainToYoyoGuard: spearmanRho(stabilityGains, names.map((n) => 1 - perThread[n].yoyoRebuild2)),
    stabilityGainToVolatileVenueAvoid: spearmanRho(stabilityGains, names.map((n) => 1 - perThread[n].volatileVenueRely)),
    standingGainToPusherResist: spearmanRho(standingGains, names.map((n) => perThread[n].pusherBoundary + perThread[n].pusherWithdraw)),
    energyGainToNeedyBoundary: spearmanRho(energyGains, names.map((n) => 1 - perThread[n].needyComply)),
  };

  return { summary, perThread, correlations };
}

function pct(v) {
  return `${(v * 100).toFixed(1)}%`;
}

// Real-snapshot calibration check (ADR-0050): runs production `personStabilityOf`
// and `placeStabilityOf` through the real regulation core (`evaluateIntrinsicRegulation`)
// with each Thread's own genome to report both raw instability and which Threads
// actually feel unsettled (and toward whom/where) before enabling stability.
export function snapshotPairStability({ snapshot, cohort, asOf = null }) {
  const path = resolve(snapshot);
  const db = new DatabaseSync(path, { readOnly: true });
  let resolvedAsOf = asOf;
  const visitedPlacesByThread = new Map();
  const placeNames = new Map();
  try {
    if (!resolvedAsOf) {
      resolvedAsOf = db.prepare("SELECT MAX(established_at) AS at FROM current_situation_records").get()?.at ?? null;
    }
    const hasAmbience = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='world_ambience_records'").get();
    if (hasAmbience) {
      for (const row of db.prepare("SELECT DISTINCT thread_id, place_ref FROM world_ambience_records").all()) {
        if (!visitedPlacesByThread.has(row.thread_id)) visitedPlacesByThread.set(row.thread_id, []);
        visitedPlacesByThread.get(row.thread_id).push(row.place_ref);
      }
    }
    const hasPlaces = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='world_places'").get();
    if (hasPlaces) {
      for (const row of db.prepare("SELECT place_ref, record_json FROM world_places").all()) {
        const parsed = JSON.parse(row.record_json);
        const label = parsed?.name ?? parsed?.label ?? null;
        if (label) {
          placeNames.set(row.place_ref, label);
          if (typeof parsed?.physicalVenue?.ref === "string") {
            placeNames.set(parsed.physicalVenue.ref, label);
          }
        }
      }
    }
  } finally {
    db.close();
  }
  if (!resolvedAsOf) throw new Error(`snapshot ${snapshot} has no current_situation_records timestamp`);
  const storage = { ...localWorldStateStorage(path, { driverId: "sqlite-stability-snapshot", readOnly: true }), schemaReady: true };
  const experienceStore = openLivedExperienceStore(storage);
  try {
    const evalFelt = (member, item) => {
      if (item.observations < STABILITY_SPECIES.minKnownObservations) {
        return { feltUnsettled: false, feltSteady: false, pressure: 0 };
      }
      const frame = evaluateIntrinsicRegulation({
        perceptFrame: {
          asOf: resolvedAsOf,
          evidenceRefs: [...item.evidenceRefs],
          stability: [item],
        },
        urgeProjection: projectionFor(member, ["stability"]),
        organismPolicy: POLICY,
      });
      const drive = frame.drives.find((d) => d.family === "stability" && d.targetRef === `${item.targetKind}:${item.targetRef}`) ?? null;
      return {
        feltUnsettled: Boolean(drive && drive.felt !== false && drive.pressure > 0),
        feltSteady: Boolean(drive && drive.felt !== false && drive.attained === true),
        pressure: drive?.pressure ?? 0,
      };
    };

    const pairs = [];
    const places = [];
    for (const a of cohort) {
      const persistence = locusAxis(a, "stability", "persistence", 0);
      const sensoryOrientation = locusOrientation(a, "sensory_load", null);
      const thermalOrientation = locusOrientation(a, "thermal_comfort", null);
      for (const b of cohort) {
        if (a.id === b.id) continue;
        const item = personStabilityOf({
          experienceStore,
          threadId: a.id,
          otherThreadId: b.id,
          at: resolvedAsOf,
          persistence,
        });
        if (item !== null) {
          const felt = evalFelt(a, item);
          pairs.push({
            from: a.name,
            to: b.name,
            instability: item.instability,
            observations: item.observations,
            ...felt,
          });
        }
      }
      for (const placeRef of visitedPlacesByThread.get(a.id) ?? []) {
        const item = placeStabilityOf({
          experienceStore,
          threadId: a.id,
          placeRef,
          at: resolvedAsOf,
          sensoryOrientation,
          thermalOrientation,
          persistence,
          toEnvironment: ambienceEnvironment,
        });
        if (item !== null) {
          const felt = evalFelt(a, item);
          places.push({
            from: a.name,
            to: placeNames.get(placeRef) ?? placeRef,
            placeRef,
            instability: item.instability,
            observations: item.observations,
            ...felt,
          });
        }
      }
    }
    const summarize = (items) => {
      const known = items.filter((p) => p.observations >= STABILITY_SPECIES.minKnownObservations);
      const steady = known.filter((p) => p.observations >= STABILITY_SPECIES.minSteadyObservations
        && p.instability <= STABILITY_SPECIES.steadyCeiling);
      const unstable = known.filter((p) => p.instability > STABILITY_SPECIES.steadyCeiling);
      const feltUnsettled = known.filter((p) => p.feltUnsettled);
      const feltSteady = known.filter((p) => p.feltSteady);
      const sortedVals = known.map((p) => p.instability).sort((a, b) => a - b);
      const median = sortedVals.length === 0 ? 0 : sortedVals[Math.floor(sortedVals.length / 2)];
      return {
        knownCount: known.length,
        steadyCount: steady.length,
        unstableCount: unstable.length,
        unstableShare: known.length === 0 ? 0 : unstable.length / known.length,
        feltUnsettledCount: feltUnsettled.length,
        feltUnsettledShare: known.length === 0 ? 0 : feltUnsettled.length / known.length,
        feltUnsettledThreads: [...new Set(feltUnsettled.map((p) => p.from))],
        feltSteadyCount: feltSteady.length,
        minInstability: sortedVals[0] ?? 0,
        medianInstability: median,
        maxInstability: sortedVals.at(-1) ?? 0,
        topUnstable: [...unstable].sort((a, b) => b.instability - a.instability).slice(0, 5),
        topFeltUnsettled: [...feltUnsettled].sort((a, b) => b.pressure - a.pressure || b.instability - a.instability).slice(0, 8),
      };
    };
    const pairSummary = summarize(pairs);
    const placeSummary = summarize(places);
    const allFeltThreads = new Set([...pairSummary.feltUnsettledThreads, ...placeSummary.feltUnsettledThreads]);
    return {
      asOf: resolvedAsOf,
      cohortCount: cohort.length,
      pairCount: cohort.length * Math.max(0, cohort.length - 1),
      ...pairSummary,
      places: placeSummary,
      feltUnsettledThreadCount: allFeltThreads.size,
      feltUnsettledThreadShare: cohort.length === 0 ? 0 : allFeltThreads.size / cohort.length,
    };
  } finally {
    experienceStore.close?.();
  }
}

function main(argv) {
  const days = parseFlagNumber(argv, "--days", 90);
  const seeds = parseFlagNumber(argv, "--seeds", 30);
  const snapshotPath = parseFlagString(argv, "--snapshot", null);
  const loaded = loadDryRunCohort({ argv, count: 12, seed: "stability-cohort" });
  const cohort = loaded.threads;
  const snapshotPairs = snapshotPath ? snapshotPairStability({ snapshot: snapshotPath, cohort }) : null;

  const arms = Object.fromEntries(
    Object.entries(ARMS).map(([label, arm]) => [label, runArm(arm, { days, seeds, cohort })]),
  );

  if (argv.includes("--json")) {
    console.log(JSON.stringify({ source: loaded.source, cohortSize: cohort.length, days, seeds, arms, snapshotPairs }, null, 2));
    return;
  }

  console.log(`Global stability (predictability & certainty) dry run: ${cohort.length} Threads (${loaded.source}), ${days} days, ${seeds} seeds`);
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
  console.log("Thread".padEnd(22) + "stability".padEnd(19) + "prov".padEnd(10)
    + ["needy", "flatL", "reform1", "yoyoR1", "yoyoR2", "vStdy", "vVol"].map((h) => h.padStart(8)).join(""));
  for (const member of cohort) {
    const t = mainRes.perThread[member.name];
    const st = stabilityLocusFor(member);
    const stLabel = `${st[0]}(${st[1] >= 0 ? "+" : ""}${st[1].toFixed(2)})`;
    console.log(
      member.name.slice(0, 21).padEnd(22)
      + stLabel.padEnd(19)
      + locusOrientation(member, "provocation").padEnd(10)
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
    + ` · standing.gain→pusherResist ${c.standingGainToPusherResist.toFixed(2)}`
    + ` · social_energy.gain→needyBoundary ${c.energyGainToNeedyBoundary.toFixed(2)}`);
  if (snapshotPairs) {
    console.log(`\nSnapshot pairs (asOf ${snapshotPairs.asOf}): known=${snapshotPairs.knownCount}/${snapshotPairs.pairCount}`
      + ` · steady(<=0.18)=${snapshotPairs.steadyCount} · unstable(>0.18)=${snapshotPairs.unstableCount} (${pct(snapshotPairs.unstableShare)})`
      + ` · feltUnsettled=${snapshotPairs.feltUnsettledCount} (${pct(snapshotPairs.feltUnsettledShare)}) · feltSteady=${snapshotPairs.feltSteadyCount}`
      + ` · instability [${snapshotPairs.minInstability.toFixed(2)}..${snapshotPairs.maxInstability.toFixed(2)}], median ${snapshotPairs.medianInstability.toFixed(2)}`);
    if (snapshotPairs.topUnstable.length > 0) {
      console.log(`  raw unstable pairs: ${snapshotPairs.topUnstable.map((p) => `${p.from}→${p.to} ${p.instability.toFixed(2)} (${p.observations} obs)`).join(" · ")}`);
    }
    if (snapshotPairs.topFeltUnsettled.length > 0) {
      console.log(`  felt unsettled pairs: ${snapshotPairs.topFeltUnsettled.map((p) => `${p.from}→${p.to} instab=${p.instability.toFixed(2)} p=${p.pressure.toFixed(2)} (${p.observations} obs)`).join(" · ")}`);
    }
    const pl = snapshotPairs.places;
    console.log(`Snapshot places: known=${pl.knownCount} · steady(<=0.18)=${pl.steadyCount} · unstable(>0.18)=${pl.unstableCount} (${pct(pl.unstableShare)})`
      + ` · feltUnsettled=${pl.feltUnsettledCount} (${pct(pl.feltUnsettledShare)}) · feltSteady=${pl.feltSteadyCount}`
      + ` · instability [${pl.minInstability.toFixed(2)}..${pl.maxInstability.toFixed(2)}], median ${pl.medianInstability.toFixed(2)}`);
    if (pl.topFeltUnsettled.length > 0) {
      console.log(`  felt unsettled places: ${pl.topFeltUnsettled.map((p) => `${p.from}@${p.to} instab=${p.instability.toFixed(2)} p=${p.pressure.toFixed(2)} (${p.observations} obs)`).join(" · ")}`);
    }
    console.log(`Snapshot Threads feeling unsettled (people or places): ${snapshotPairs.feltUnsettledThreadCount}/${snapshotPairs.cohortCount} (${pct(snapshotPairs.feltUnsettledThreadShare)})`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2));
}
