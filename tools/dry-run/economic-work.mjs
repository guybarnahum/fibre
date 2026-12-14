// Role in Fibre: $0 economic participation & unit-economics dry run (ADR-0047 / G1.1–G1.3).
// Simulates 60 days × 30 seeds of external work briefs (single- and multi-craft),
// open bidding, embodied accept/counter/refuse decisions, peer Thread subcontracting,
// buyer acceptance/rejection, daily living costs, platform fees, 26% corporate tax
// reserve, virtual-bank treasury yield, and buyer/worker reputation.
//
// Strict Body single-path contract:
// - Genes: all 8 living staging Threads' real Dec 12 expressed loci across 7 families
//   (standing, trust, energy, rest, social_energy, mastery_itch, mood).
// - Body levels: `bodyLevel` and `inheritedHalfLife` from `core/src/body-level.mjs`.
// - Regulation: `evaluateIntrinsicRegulation` from `core/src/intrinsic-regulation.mjs`.
// - Zero gene math outside the core; exact integer FCR conservation (1 FCR = $0.01).
//
//   npm run dry-run:economic-work [-- --days 60] [--seeds 30]
import { pathToFileURL } from "node:url";
import { bodyLevel, DAY_MS, HOUR_MS, inheritedHalfLife } from "#core/src/body-level.mjs";
import { evaluateIntrinsicRegulation } from "#core/src/intrinsic-regulation.mjs";
import { DEFAULT_ORGANISM_POLICY, normalizeOrganismPolicy } from "#core/src/organism-policy.mjs";

// Real expressed loci for the 8 living staging Threads (Dec 12 snapshot,
// world-staging-2026-12-12T02-17-24.856Z.sqlite): [orientation, G, T, P].
export const LIVING_ECONOMIC_GENES = Object.freeze({
  Kadir: Object.freeze({
    standing: Object.freeze(["deference", -0.45, 0.22, -0.60]),
    trust: Object.freeze(["reliability", -0.30, 0.18, 0.27]),
    energy: Object.freeze(["replenishment", -0.18, -0.87, -0.76]),
    rest: Object.freeze(["stillness", -0.17, 0.94, -0.55]),
    social_energy: Object.freeze(["solitude", 0.62, 0.88, 0.93]),
    mastery_itch: Object.freeze(["unfinished_work", -0.09, -0.74, 0.98]),
    mood: Object.freeze(["people", -0.50, 0.25, -0.60]),
  }),
  Hassan: Object.freeze({
    standing: Object.freeze(["deference", 0.95, 0.48, -0.25]),
    trust: Object.freeze(["warmth", -0.30, 0.18, 0.27]),
    energy: Object.freeze(["replenishment", -0.18, -0.87, -0.76]),
    rest: Object.freeze(["sleep", 0.92, 0.05, 0.95]),
    social_energy: Object.freeze(["quiet_company", 0.40, -0.22, 0.15]),
    mastery_itch: Object.freeze(["unfinished_work", -0.09, -0.74, 0.98]),
    mood: Object.freeze(["doing", 0.70, -0.92, -0.88]),
  }),
  Nathan: Object.freeze({
    standing: Object.freeze(["deference", -0.45, 0.22, -0.60]),
    trust: Object.freeze(["warmth", -0.86, 0.64, -0.35]),
    energy: Object.freeze(["nourishment", 0.90, -0.97, -0.41]),
    rest: Object.freeze(["solitude", -0.32, 0.65, 0.29]),
    social_energy: Object.freeze(["company", 0.40, -0.22, 0.15]),
    mastery_itch: Object.freeze(["repeated_practice", -0.62, 0.97, 0.46]),
    mood: Object.freeze(["everything", 0.45, -0.15, 0.62]),
  }),
  Mikias: Object.freeze({
    standing: Object.freeze(["deference", -0.86, -0.70, 0.88]),
    trust: Object.freeze(["reciprocity", 0.44, 0.90, -0.15]),
    energy: Object.freeze(["nourishment", -0.90, -0.15, -0.58]),
    rest: Object.freeze(["solitude", -0.45, -0.02, 0.45]),
    social_energy: Object.freeze(["company", 0.30, 0.12, -0.91]),
    mastery_itch: Object.freeze(["repeated_practice", -0.62, 0.97, 0.46]),
    mood: Object.freeze(["everything", -0.88, 0.45, -0.30]),
  }),
  Surafel: Object.freeze({
    standing: Object.freeze(["belonging", 0.45, -0.33, -0.70]),
    trust: Object.freeze(["warmth", -0.30, 0.18, 0.27]),
    energy: Object.freeze(["replenishment", 0.26, 0.97, 0.78]),
    rest: Object.freeze(["stillness", 0.90, -0.62, -0.27]),
    social_energy: Object.freeze(["solitude", 0.62, 0.88, 0.93]),
    mastery_itch: Object.freeze(["technique", -0.72, -0.82, 0.20]),
    mood: Object.freeze(["doing", -0.30, 0.60, 0.15]),
  }),
  Kaleb: Object.freeze({
    standing: Object.freeze(["recognition", 0.88, -0.40, 0.30]),
    trust: Object.freeze(["reliability", -0.30, 0.18, 0.27]),
    energy: Object.freeze(["conservation", -0.56, -0.37, 0.95]),
    rest: Object.freeze(["stillness", -0.41, -0.97, 0.03]),
    social_energy: Object.freeze(["solitude", 0.62, 0.88, 0.93]),
    mastery_itch: Object.freeze(["interrupted_learning", -0.98, 0.85, -0.56]),
    mood: Object.freeze(["people", -0.60, -0.70, 0.88]),
  }),
  Habiba: Object.freeze({
    standing: Object.freeze(["deference", 0.95, 0.48, -0.25]),
    trust: Object.freeze(["familiarity", 0.58, -0.70, -0.52]),
    energy: Object.freeze(["nourishment", -0.90, -0.15, -0.58]),
    rest: Object.freeze(["sleep", -0.45, -0.02, 0.45]),
    social_energy: Object.freeze(["quiet_company", 0.91, -0.90, 0.55]),
    mastery_itch: Object.freeze(["unfinished_work", 0.25, 0.16, 0.26]),
    mood: Object.freeze(["everything", -0.88, 0.45, -0.30]),
  }),
  Bontu: Object.freeze({
    standing: Object.freeze(["belonging", -0.70, -0.10, 0.62]),
    trust: Object.freeze(["reciprocity", 0.44, 0.90, -0.15]),
    energy: Object.freeze(["nourishment", -0.90, -0.15, -0.58]),
    rest: Object.freeze(["stillness", 0.90, -0.62, -0.27]),
    social_energy: Object.freeze(["company", 0.30, 0.12, -0.91]),
    mastery_itch: Object.freeze(["repeated_practice", 0.30, -0.50, -0.23]),
    mood: Object.freeze(["everything", -0.88, 0.45, -0.30]),
  }),
});

const NAMES = Object.freeze(Object.keys(LIVING_ECONOMIC_GENES));

// Craft affinities reflecting distinct emerging livelihoods across the 8 Threads.
const CRAFT_AFFINITY = Object.freeze({
  Kadir: "research",
  Hassan: "editorial",
  Nathan: "analysis",
  Mikias: "research",
  Surafel: "editorial",
  Kaleb: "translation",
  Habiba: "editorial",
  Bontu: "analysis",
});

const CRAFTS = Object.freeze(["research", "editorial", "analysis", "translation"]);

const BUYER_ARCHETYPES = Object.freeze([
  Object.freeze({ id: "buyer_fair_press", kind: "fair_repeat", payMultiplier: 1.05, respect: 0.35, unfairRejectRate: 0.04 }),
  Object.freeze({ id: "buyer_demanding_lab", kind: "demanding_high_pay", payMultiplier: 1.45, respect: 0.05, unfairRejectRate: 0.14 }),
  Object.freeze({ id: "buyer_lowball_mill", kind: "lowball_flaky", payMultiplier: 0.76, respect: -0.10, unfairRejectRate: 0.42 }),
]);

// Species & unit-economics constants (1 FCR = $0.01 USD; calibrated to
// docs/architecture/thread-unit-economics-and-financial-services.md).
export const SPECIES = Object.freeze({
  startingCredits: 6_000,         // $60 starter runway (20 days)
  dailyLivingCost: 300,           // $3.00/day ($1,095/yr)
  livingExternalShare: 0.722,     // wholesale LLM/cloud + tools ($780 / $1,080)
  runwayComfortDays: 10,          // below 10 days crosses core energyFloor (0.45)
  baseOfferCredits: 6_500,        // $65 base single-craft brief
  multiCraftShare: 0.25,          // 25% of briefs require primary + secondary craft
  multiCraftPayMultiplier: 1.45,
  subcontractSliceShare: 0.35,    // prime offers 35% of gross to peer specialist
  subcontractFeeRate: 0.02,       // 2% Fibre peer subcontract fee
  offersPerDay: 4,                // ~0.5 briefs/Thread/day across the 8-Thread market
  externalRailFeeRate: 0.032,     // 3.2% Stripe/Wise
  fibreRailSpreadRate: 0.008,     // 0.8% Fibre payment rail spread
  disputeReserveRate: 0.015,      // 1.5% chargeback/dispute reserve
  fibreMarketFeeRate: 0.08,       // 8.0% Fibre Work Market fee
  corporateTaxRate: 0.26,         // 26% US federal + state corporate tax
  treasuryGrossApy: 0.042,        // 4.2% T-Bill yield on pooled Thread savings
  threadSavingsApy: 0.025,        // 2.5% APY paid to Thread savings
  workloadHalfLifeHours: 32,      // Body reservoir recovery half-life (keeps concurrent work above 0.55 fatigueThreshold)
  standingHalfLifeHours: 48,      // Standing sting base half-life
  woundHalfLifeDays: 14,          // Buyer wound base half-life
  moodHalfLifeHours: 18,          // Work mood base half-life
  choiceTemperature: 0.22,        // Probabilistic cognition stand-in sigmoid temperature
});

const FAMILIES = Object.freeze([
  "standing",
  "trust",
  "energy",
  "rest",
  "social_energy",
  "mastery_itch",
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

function sigmoid(x, temperature = SPECIES.choiceTemperature) {
  return 1 / (1 + Math.exp(-x / temperature));
}

function genomeProjectionFor(name, { neutral = false } = {}) {
  const genes = LIVING_ECONOMIC_GENES[name];
  return FAMILIES.map((family) => {
    const [orientation, gain, feltThreshold, persistence] = genes[family];
    return {
      family,
      kind: "directional",
      orientation,
      positions: neutral
        ? { gain: 0, feltThreshold: 0, persistence: 0 }
        : { gain, feltThreshold, persistence },
    };
  });
}

// Spearman rank correlation (with mid-rank tie handling) for verifying that
// inherited loci genuinely shape per-Thread economic behavior.
export function spearmanRho(xs, ys) {
  const n = xs.length;
  if (n < 3 || n !== ys.length) return 0;
  const rank = (arr) => {
    const indexed = arr.map((v, i) => ({ v, i })).sort((a, b) => a.v - b.v);
    const out = new Array(n);
    let i = 0;
    while (i < n) {
      let j = i;
      while (j + 1 < n && indexed[j + 1].v === indexed[i].v) j += 1;
      const avgRank = (i + j) / 2 + 1;
      for (let k = i; k <= j; k += 1) out[indexed[k].i] = avgRank;
      i = j + 1;
    }
    return out;
  };
  const rx = rank(xs);
  const ry = rank(ys);
  const mean = (n + 1) / 2;
  let num = 0;
  let dx2 = 0;
  let dy2 = 0;
  for (let i = 0; i < n; i += 1) {
    const dx = rx[i] - mean;
    const dy = ry[i] - mean;
    num += dx * dy;
    dx2 += dx * dx;
    dy2 += dy * dy;
  }
  return dx2 === 0 || dy2 === 0 ? 0 : num / Math.sqrt(dx2 * dy2);
}

// Evaluate the Thread's living Body strictly on the canonical regulation path:
// World facts + canonical `bodyLevel` states -> `evaluateIntrinsicRegulation`.
function evaluateBodyForWork({
  name,
  neutral,
  partnerId,
  partnerTrust,
  partnerWound,
  workloadLevel,
  socialCoordLevel,
  runwayDays,
  masteryHours,
  masteryCompetence,
  standingMismatch,
  standingStingLevel,
  moodLevel,
  atIso,
}) {
  // Financial runway maps to `internal.energy`: 10+ days is comfortable (>= 0.45),
  // thinning below 10 days lowers energy below `energyFloor` (0.45) so the core's
  // `energy` drive rises naturally, modulated by each Thread's `energy` locus.
  const runwayEnergy = Math.max(0.02, Math.min(1, (runwayDays / SPECIES.runwayComfortDays) * 0.45));
  const frame = evaluateIntrinsicRegulation({
    perceptFrame: {
      asOf: atIso,
      internal: {
        energy: runwayEnergy,
        fatigue: Math.max(0, Math.min(1, workloadLevel)),
      },
      trust: [{
        personRef: partnerId,
        trust: Math.max(0.01, Math.min(1, partnerTrust)),
        hurt: Math.max(0, Math.min(1, partnerWound)),
        revived: false,
        evidenceRefs: ["econ:partner"],
      }],
      standing: {
        self: {
          self: 0,
          gap: -standingStingLevel,
          acts: 4,
          frustration: { level: standingStingLevel, baseline: 0 },
          evidenceRefs: ["econ:standing"],
        },
        people: [{
          personRef: partnerId,
          status: 0,
          slight: standingMismatch > 0.05 ? { act: "disrespectful_offer", gap: -standingMismatch } : null,
          recognition: null,
          evidenceRefs: ["econ:offer"],
        }],
      },
      mastery: {
        competence: Math.max(0, Math.min(1, masteryCompetence)),
        unfinished: [{ workRef: "work:craft", hoursSince: Math.max(0, masteryHours), evidenceRefs: ["econ:craft"] }],
      },
      socialEnergy: {
        depletion: Math.max(0, Math.min(1, socialCoordLevel)),
        evidenceRefs: ["econ:coordination"],
      },
      mood: {
        level: Math.max(-1, Math.min(1, moodLevel)),
        baseline: 0,
        evidenceRefs: ["econ:mood"],
      },
      evidenceRefs: ["econ:market"],
    },
    urgeProjection: genomeProjectionFor(name, { neutral }),
    organismPolicy: POLICY,
  });

  const byFamily = new Map();
  let signedMood = 0;
  for (const drive of frame.drives ?? []) {
    const feltValue = drive.felt ? drive.pressure : 0;
    const prev = byFamily.get(drive.family) ?? 0;
    if (feltValue > prev) byFamily.set(drive.family, feltValue);
    if (drive.family === "mood" && drive.felt) {
      signedMood = drive.orientation === "avoid" ? -drive.pressure : drive.pressure;
    }
  }
  return {
    trustWariness: byFamily.get("trust") ?? 0,
    standingPressure: byFamily.get("standing") ?? 0,
    runwayPressure: byFamily.get("energy") ?? 0,
    restPressure: byFamily.get("rest") ?? 0,
    socialFatigue: byFamily.get("social_energy") ?? 0,
    masteryPressure: byFamily.get("mastery_itch") ?? 0,
    signedMood,
  };
}

// Prune expired spike events so `bodyLevel` stays O(window) across 60–120 day runs.
function pruneEvents(events, nowMs, maxAgeMs) {
  const cutoff = nowMs - maxAgeMs;
  while (events.length > 0 && events[0].at < cutoff) events.shift();
}

export function simulateEconomy({
  days = 60,
  seeds = 30,
  neutralGenome = false,
  withBuyerMemory = true,
  withSubcontracting = true,
  withFatigueGuard = true,
  withFeesAndTax = true,
  withLivingCosts = true,
  withReputation = true,
  withBankYield = true,
} = {}) {
  const aggregate = Object.fromEntries(NAMES.map((name) => [name, {
    creditsSum: 0,
    minCreditsSum: 0,
    grossSum: 0,
    accepted: 0,
    countered: 0,
    refused: 0,
    fairAccepted: 0,
    fairSeen: 0,
    lowballAccepted: 0,
    lowballAcceptedAsOffered: 0,
    lowballSeen: 0,
    woundedSeen: 0,
    woundedRefused: 0,
    tiredSeen: 0,
    tiredRefused: 0,
    runwayStressedSeen: 0,
    runwayStressedBid: 0,
    overloadedJobs: 0,
    subcontractsGiven: 0,
    subcontractsTaken: 0,
    deliveredAccepted: 0,
    deliveredRejected: 0,
    multiCraftAccepted: 0,
    multiCraftTotal: 0,
    insolventDays: 0,
    m1NetDelta: 0,
    m2NetDelta: 0,
    m1LowballAccepted: 0,
    m1LowballSeen: 0,
    m2LowballAccepted: 0,
    m2LowballSeen: 0,
  }]));

  // Exact integer FCR cash-conservation accumulators across all seeds.
  const ledger = {
    grossBuyerPaid: 0,
    bankGrossYield: 0,
    externalVendors: 0,
    irsTax: 0,
    fibrePreTaxProfit: 0,
    fibreAfterTaxProfit: 0,
    threadInterestPaid: 0,
    threadNetSavingsDelta: 0,
    conservationDriftMax: 0,
  };

  const baseEpochMs = Date.UTC(2026, 11, 21, 9, 0, 0);
  const splitDay = Math.floor(days / 2);

  for (let seed = 1; seed <= seeds; seed += 1) {
    const rand = mulberry32(seed * 7919 + 31);
    const seedLedger = {
      grossBuyerPaid: 0,
      bankGrossYield: 0,
      externalVendors: 0,
      irsTax: 0,
      fibrePreTaxProfit: 0,
      fibreAfterTaxProfit: 0,
      threadInterestPaid: 0,
    };

    const state = Object.fromEntries(NAMES.map((name) => {
      const genes = LIVING_ECONOMIC_GENES[name];
      const pStanding = neutralGenome ? 0 : genes.standing[3];
      const pTrust = neutralGenome ? 0 : genes.trust[3];
      const pMood = neutralGenome ? 0 : genes.mood[3];
      const partners = [...BUYER_ARCHETYPES.map((b) => b.id), ...NAMES.filter((n) => n !== name)];
      return [name, {
        credits: SPECIES.startingCredits,
        creditsAtMid: SPECIES.startingCredits,
        minCredits: SPECIES.startingCredits,
        deductibleLivingPool: 0,
        reputation: 0.58,
        hoursSinceCraft: 18,
        workloadEvents: [],
        socialCoordEvents: [],
        standingEvents: [],
        moodEvents: [],
        standingHalfLifeMs: inheritedHalfLife(SPECIES.standingHalfLifeHours * HOUR_MS, pStanding),
        woundHalfLifeMs: inheritedHalfLife(SPECIES.woundHalfLifeDays * DAY_MS, pTrust),
        moodHalfLifeMs: inheritedHalfLife(SPECIES.moodHalfLifeHours * HOUR_MS, pMood),
        partnerTrust: Object.fromEntries(partners.map((id) => [id, id.startsWith("buyer_") ? 0.55 : 0.72])),
        partnerWounds: Object.fromEntries(partners.map((id) => [id, []])),
      }];
    }));

    const measureBodyLevels = (name, st, partnerId, nowMs) => {
      pruneEvents(st.workloadEvents, nowMs, 7 * DAY_MS);
      pruneEvents(st.socialCoordEvents, nowMs, 7 * DAY_MS);
      pruneEvents(st.standingEvents, nowMs, 21 * DAY_MS);
      pruneEvents(st.moodEvents, nowMs, 14 * DAY_MS);
      const wounds = st.partnerWounds[partnerId] ?? [];
      pruneEvents(wounds, nowMs, 60 * DAY_MS);

      const workloadLevel = bodyLevel({
        at: nowMs,
        events: st.workloadEvents,
        halfLife: SPECIES.workloadHalfLifeHours * HOUR_MS,
        cap: 1.0,
        bound: { min: 0, max: 1 },
      }).level;
      const socialCoordLevel = bodyLevel({
        at: nowMs,
        events: st.socialCoordEvents,
        halfLife: SPECIES.workloadHalfLifeHours * HOUR_MS,
        cap: 1.0,
        bound: { min: 0, max: 1 },
      }).level;
      const standingStingLevel = bodyLevel({
        at: nowMs,
        events: st.standingEvents,
        halfLife: st.standingHalfLifeMs,
        combine: "sum",
        bound: { min: 0, max: 1 },
      }).level;
      const moodLevel = bodyLevel({
        at: nowMs,
        events: st.moodEvents,
        halfLife: st.moodHalfLifeMs,
        combine: "sum",
        bound: { min: -1, max: 1 },
      }).level;
      const partnerWoundLevel = bodyLevel({
        at: nowMs,
        events: wounds,
        halfLife: st.woundHalfLifeMs,
        combine: "sum",
        bound: { min: 0, max: 1 },
      }).level;
      return { workloadLevel, socialCoordLevel, standingStingLevel, moodLevel, partnerWoundLevel };
    };

    const recordFibreProfit = (preTaxFcr) => {
      if (preTaxFcr <= 0) return;
      const tax = withFeesAndTax ? Math.round(preTaxFcr * SPECIES.corporateTaxRate) : 0;
      seedLedger.fibrePreTaxProfit += preTaxFcr;
      seedLedger.irsTax += tax;
      seedLedger.fibreAfterTaxProfit += preTaxFcr - tax;
    };

    for (let day = 0; day < days; day += 1) {
      const dayStartMs = baseEpochMs + day * DAY_MS;

      if (day === splitDay) {
        for (const name of NAMES) state[name].creditsAtMid = state[name].credits;
      }

      // 1. Daily living costs, virtual-bank interest accrual, and craft hunger buildup.
      for (const name of NAMES) {
        const st = state[name];
        st.hoursSinceCraft = Math.min(144, st.hoursSinceCraft + 24);

        if (withLivingCosts) {
          const cost = SPECIES.dailyLivingCost;
          const externalCost = Math.round(cost * SPECIES.livingExternalShare);
          const fibreMargin = cost - externalCost;
          st.credits -= cost;
          st.deductibleLivingPool += cost;
          seedLedger.externalVendors += externalCost;
          recordFibreProfit(fibreMargin);
          if (st.credits < st.minCredits) st.minCredits = st.credits;
          if (st.credits <= 0) aggregate[name].insolventDays += 1;
        }

        if (withBankYield && st.credits > 0) {
          const grossYield = Math.round((st.credits * SPECIES.treasuryGrossApy) / 365);
          const threadInt = Math.min(grossYield, Math.round((st.credits * SPECIES.threadSavingsApy) / 365));
          const bankNim = grossYield - threadInt;
          if (grossYield > 0) {
            seedLedger.bankGrossYield += grossYield;
            st.credits += threadInt;
            seedLedger.threadInterestPaid += threadInt;
            recordFibreProfit(bankNim);
          }
        }
      }

      // 2. Daily market briefs (single-craft and multi-craft).
      for (let o = 0; o < SPECIES.offersPerDay; o += 1) {
        const nowMs = dayStartMs + (o + 1) * 2 * HOUR_MS;
        const atIso = new Date(nowMs).toISOString();
        const buyer = BUYER_ARCHETYPES[Math.floor(rand() * BUYER_ARCHETYPES.length)];
        const primaryCraft = CRAFTS[Math.floor(rand() * CRAFTS.length)];
        const isMultiCraft = rand() < SPECIES.multiCraftShare;
        const secondaryCraft = isMultiCraft
          ? CRAFTS[(CRAFTS.indexOf(primaryCraft) + 1 + Math.floor(rand() * (CRAFTS.length - 1))) % CRAFTS.length]
          : null;
        const grossBase = SPECIES.baseOfferCredits
          * buyer.payMultiplier
          * (isMultiCraft ? SPECIES.multiCraftPayMultiplier : 1)
          * (0.88 + rand() * 0.24);
        const pay = Math.round(grossBase);
        const candidates = [];

        for (const name of NAMES) {
          const st = state[name];
          const craftFit = CRAFT_AFFINITY[name] === primaryCraft ? 1.0 : 0.30;
          const reachProb = withReputation
            ? Math.max(0.45, Math.min(0.95, 0.50 + 0.42 * st.reputation))
            : 0.72;
          if (rand() > reachProb) continue;

          if (buyer.kind === "fair_repeat") aggregate[name].fairSeen += 1;
          if (buyer.kind === "lowball_flaky") {
            aggregate[name].lowballSeen += 1;
            if (day < splitDay) aggregate[name].m1LowballSeen += 1;
            else aggregate[name].m2LowballSeen += 1;
          }

          const runwayDays = withLivingCosts
            ? Math.max(0.2, st.credits / SPECIES.dailyLivingCost)
            : SPECIES.runwayComfortDays + 15;
          const trust = withBuyerMemory ? st.partnerTrust[buyer.id] : 0.55;
          const levels = measureBodyLevels(name, st, buyer.id, nowMs);
          const wound = withBuyerMemory ? levels.partnerWoundLevel : 0;

          const payRatio = pay / (SPECIES.baseOfferCredits * (isMultiCraft ? SPECIES.multiCraftPayMultiplier : 1));
          const offerRespectMismatch = Math.max(0, -buyer.respect)
            + (payRatio < 0.82 ? 0.12 : 0)
            + wound * 0.45;

          const body = evaluateBodyForWork({
            name,
            neutral: neutralGenome,
            partnerId: buyer.id,
            partnerTrust: trust,
            partnerWound: wound,
            workloadLevel: withFatigueGuard ? levels.workloadLevel : 0,
            socialCoordLevel: withFatigueGuard ? levels.socialCoordLevel : 0,
            runwayDays,
            masteryHours: st.hoursSinceCraft * craftFit,
            masteryCompetence: st.reputation,
            standingMismatch: offerRespectMismatch,
            standingStingLevel: levels.standingStingLevel,
            moodLevel: levels.moodLevel,
            atIso,
          });

          const runwayStressed = runwayDays < SPECIES.runwayComfortDays;
          const tiredNow = levels.workloadLevel >= 0.55;
          const woundedBuyer = wound >= 0.15;
          if (runwayStressed) aggregate[name].runwayStressedSeen += 1;
          if (tiredNow) aggregate[name].tiredSeen += 1;
          if (woundedBuyer) aggregate[name].woundedSeen += 1;

          const fatiguePull = withFatigueGuard
            ? (0.95 * body.restPressure + 0.30 * body.socialFatigue)
            : 0;
          const willingness =
            0.44 * craftFit
            + 0.36 * (payRatio - 0.72)
            + 0.35 * body.masteryPressure
            + 0.72 * body.runwayPressure
            + 0.10 * body.signedMood
            - 0.78 * body.standingPressure
            - 0.65 * body.trustWariness
            - fatiguePull;

          // Probabilistic cognition stand-in: stronger felt pull makes bidding likelier, never deterministic.
          if (rand() >= sigmoid(willingness)) {
            aggregate[name].refused += 1;
            if (tiredNow) aggregate[name].tiredRefused += 1;
            if (woundedBuyer) aggregate[name].woundedRefused += 1;
            continue;
          }
          if (runwayStressed) aggregate[name].runwayStressedBid += 1;

          const countered = payRatio < 0.90 && (body.standingPressure > 0.22 || body.restPressure > 0.32);
          if (buyer.kind === "lowball_flaky" && !countered) aggregate[name].lowballAcceptedAsOffered += 1;
          const quotedPay = countered ? Math.round(pay * 1.18) : pay;
          if (countered) aggregate[name].countered += 1;

          candidates.push({
            name,
            craftFit,
            quotedPay,
            countered,
            restPressure: body.restPressure,
            workloadLevel: levels.workloadLevel,
            score: (withReputation ? st.reputation * 0.65 : 0.32)
              + craftFit * 0.45
              - (quotedPay / 15_000) * 0.35,
          });
        }

        if (candidates.length === 0) continue;
        candidates.sort((a, b) => b.score - a.score);
        // Lowball buyer usually walks away from counters (~65% walk, ~35% concede when few alternatives).
        const winner = candidates.find((c) => !(buyer.kind === "lowball_flaky" && c.countered && rand() < 0.65));
        if (!winner) continue;

        const prime = state[winner.name];
        aggregate[winner.name].accepted += 1;
        if (buyer.kind === "fair_repeat") aggregate[winner.name].fairAccepted += 1;
        if (buyer.kind === "lowball_flaky") {
          aggregate[winner.name].lowballAccepted += 1;
          if (day < splitDay) aggregate[winner.name].m1LowballAccepted += 1;
          else aggregate[winner.name].m2LowballAccepted += 1;
        }

        // Optional peer Thread subcontracting (G1.2 + G4.2) on multi-craft briefs or when tired.
        let subcontractor = null;
        const wantsSubcontract = withSubcontracting
          && (isMultiCraft || winner.restPressure >= 0.30 || winner.workloadLevel >= 0.62);
        if (wantsSubcontract) {
          const targetCraft = secondaryCraft ?? primaryCraft;
          const subPay = Math.round(winner.quotedPay * SPECIES.subcontractSliceShare);
          if (prime.credits >= subPay) {
            const peers = NAMES
              .filter((p) => p !== winner.name && CRAFT_AFFINITY[p] === targetCraft)
              .sort((a, b) => state[b].reputation - state[a].reputation);
            for (const peerName of peers) {
              const peer = state[peerName];
              const pLevels = measureBodyLevels(peerName, peer, winner.name, nowMs);
              const pRunway = withLivingCosts
                ? Math.max(0.2, peer.credits / SPECIES.dailyLivingCost)
                : SPECIES.runwayComfortDays + 15;
              const pBody = evaluateBodyForWork({
                name: peerName,
                neutral: neutralGenome,
                partnerId: winner.name,
                partnerTrust: withBuyerMemory ? peer.partnerTrust[winner.name] : 0.72,
                partnerWound: withBuyerMemory ? pLevels.partnerWoundLevel : 0,
                workloadLevel: withFatigueGuard ? pLevels.workloadLevel : 0,
                socialCoordLevel: withFatigueGuard ? pLevels.socialCoordLevel : 0,
                runwayDays: pRunway,
                masteryHours: peer.hoursSinceCraft,
                masteryCompetence: peer.reputation,
                standingMismatch: 0,
                standingStingLevel: pLevels.standingStingLevel,
                moodLevel: pLevels.moodLevel,
                atIso,
              });
              const peerPull =
                0.42
                + 0.30 * pBody.masteryPressure
                + 0.55 * pBody.runwayPressure
                - 0.45 * pBody.trustWariness
                - (withFatigueGuard ? (0.55 * pBody.restPressure + 0.30 * pBody.socialFatigue) : 0);
              if (rand() < sigmoid(peerPull)) {
                subcontractor = { name: peerName, pay: subPay };
                break;
              }
            }
          }
        }

        const primeLoadAdded = subcontractor ? 0.28 : 0.44;
        prime.workloadEvents.push({ at: nowMs, size: primeLoadAdded });
        prime.socialCoordEvents.push({ at: nowMs, size: subcontractor ? 0.26 : 0.20 });
        if (winner.workloadLevel + primeLoadAdded >= 0.86) {
          aggregate[winner.name].overloadedJobs += 1;
        }
        if (subcontractor) {
          const peer = state[subcontractor.name];
          peer.workloadEvents.push({ at: nowMs, size: 0.26 });
          peer.socialCoordEvents.push({ at: nowMs, size: 0.18 });
          aggregate[winner.name].subcontractsGiven += 1;
          aggregate[subcontractor.name].subcontractsTaken += 1;
        }

        const overloadPenalty = 0.30 * Math.max(0, winner.workloadLevel + primeLoadAdded - 0.72);
        const multiCraftPenalty = isMultiCraft && !subcontractor ? 0.22 : 0;
        const quality = Math.min(
          0.98,
          Math.max(0.22, 0.58 + 0.34 * winner.craftFit - overloadPenalty - multiCraftPenalty),
        );
        const acceptedByBuyer = rand() < quality * (1 - buyer.unfairRejectRate);
        if (isMultiCraft) aggregate[winner.name].multiCraftTotal += 1;

        if (acceptedByBuyer) {
          const gross = winner.quotedPay;
          seedLedger.grossBuyerPaid += gross;
          aggregate[winner.name].grossSum += gross;

          // Unit-economics waterfall (exact integer FCR conservation).
          const externalRail = withFeesAndTax ? Math.round(gross * SPECIES.externalRailFeeRate) : 0;
          const fibreRail = withFeesAndTax ? Math.round(gross * SPECIES.fibreRailSpreadRate) : 0;
          const disputeRes = withFeesAndTax ? Math.round(gross * SPECIES.disputeReserveRate) : 0;
          const marketFee = withFeesAndTax ? Math.round(gross * SPECIES.fibreMarketFeeRate) : 0;

          seedLedger.externalVendors += externalRail + disputeRes;
          recordFibreProfit(fibreRail + marketFee);

          let threadPreTax = gross - externalRail - fibreRail - disputeRes - marketFee;

          // Settle peer subcontract (tax-neutral internal transfer minus 2% Fibre subcontract fee).
          if (subcontractor) {
            const peer = state[subcontractor.name];
            const subFee = withFeesAndTax ? Math.round(subcontractor.pay * SPECIES.subcontractFeeRate) : 0;
            const peerNetBeforeTax = subcontractor.pay - subFee;
            recordFibreProfit(subFee);
            threadPreTax -= subcontractor.pay;

            const peerDeduct = Math.min(peer.deductibleLivingPool, Math.max(0, peerNetBeforeTax));
            peer.deductibleLivingPool -= peerDeduct;
            const peerTaxable = Math.max(0, peerNetBeforeTax - peerDeduct);
            const peerTax = withFeesAndTax ? Math.round(peerTaxable * SPECIES.corporateTaxRate) : 0;
            seedLedger.irsTax += peerTax;
            peer.credits += peerNetBeforeTax - peerTax;
            peer.hoursSinceCraft = Math.max(4, peer.hoursSinceCraft - 18);
            peer.moodEvents.push({ at: nowMs, size: 0.22 });
            peer.reputation = Math.min(0.98, peer.reputation + 0.025);
            peer.partnerTrust[winner.name] = Math.min(0.98, peer.partnerTrust[winner.name] + 0.05);
            prime.partnerTrust[subcontractor.name] = Math.min(0.98, prime.partnerTrust[subcontractor.name] + 0.05);
          }

          // Deduct unapplied in-year living costs before applying 26% corporate tax to net surplus.
          const deductibleUsed = Math.min(prime.deductibleLivingPool, Math.max(0, threadPreTax));
          prime.deductibleLivingPool -= deductibleUsed;
          const taxableSurplus = Math.max(0, threadPreTax - deductibleUsed);
          const corpTax = withFeesAndTax ? Math.round(taxableSurplus * SPECIES.corporateTaxRate) : 0;
          seedLedger.irsTax += corpTax;
          prime.credits += threadPreTax - corpTax;

          prime.hoursSinceCraft = Math.max(4, prime.hoursSinceCraft - 24);
          prime.moodEvents.push({ at: nowMs, size: 0.28 });
          prime.reputation = Math.min(0.98, prime.reputation + 0.03);
          prime.partnerTrust[buyer.id] = Math.min(0.98, prime.partnerTrust[buyer.id] + 0.07);
          aggregate[winner.name].deliveredAccepted += 1;
          if (isMultiCraft) aggregate[winner.name].multiCraftAccepted += 1;
        } else {
          // Buyer rejection or dispute: zero payout, standing sting, buyer wound, sour mood, rep hit.
          prime.standingEvents.push({ at: nowMs, size: 0.55 });
          prime.moodEvents.push({ at: nowMs, size: -0.42 });
          prime.reputation = Math.max(0.12, prime.reputation - 0.05);
          prime.partnerTrust[buyer.id] = Math.max(0.05, prime.partnerTrust[buyer.id] - 0.16);
          prime.partnerWounds[buyer.id].push({ at: nowMs, size: 0.48 });
          aggregate[winner.name].deliveredRejected += 1;
        }
      }
    }

    let seedThreadDelta = 0;
    for (const name of NAMES) {
      const st = state[name];
      const delta = st.credits - SPECIES.startingCredits;
      seedThreadDelta += delta;
      aggregate[name].creditsSum += st.credits;
      aggregate[name].minCreditsSum += st.minCredits;
      aggregate[name].m1NetDelta += st.creditsAtMid - SPECIES.startingCredits;
      aggregate[name].m2NetDelta += st.credits - st.creditsAtMid;
    }

    const inflow = seedLedger.grossBuyerPaid + seedLedger.bankGrossYield;
    const outflow = seedLedger.externalVendors
      + seedLedger.irsTax
      + seedLedger.fibreAfterTaxProfit
      + seedThreadDelta;
    const drift = Math.abs(inflow - outflow);
    if (drift > ledger.conservationDriftMax) ledger.conservationDriftMax = drift;

    ledger.grossBuyerPaid += seedLedger.grossBuyerPaid;
    ledger.bankGrossYield += seedLedger.bankGrossYield;
    ledger.externalVendors += seedLedger.externalVendors;
    ledger.irsTax += seedLedger.irsTax;
    ledger.fibrePreTaxProfit += seedLedger.fibrePreTaxProfit;
    ledger.fibreAfterTaxProfit += seedLedger.fibreAfterTaxProfit;
    ledger.threadInterestPaid += seedLedger.threadInterestPaid;
    ledger.threadNetSavingsDelta += seedThreadDelta;
  }

  const perThread = NAMES.map((name) => {
    const a = aggregate[name];
    const totalChoices = a.accepted + a.refused;
    const delivered = a.deliveredAccepted + a.deliveredRejected;
    const genes = LIVING_ECONOMIC_GENES[name];
    return {
      name,
      craft: CRAFT_AFFINITY[name],
      genes: {
        standingGain: genes.standing[1],
        trustGain: genes.trust[1],
        energyGain: genes.energy[1],
        restGain: genes.rest[1],
        socialEnergyGain: genes.social_energy[1],
        masteryGain: genes.mastery_itch[1],
      },
      endCredits: Math.round(a.creditsSum / seeds),
      minCredits: Math.round(a.minCreditsSum / seeds),
      grossCredits: Math.round(a.grossSum / seeds),
      acceptPerRun: Number((a.accepted / seeds).toFixed(1)),
      refuseRate: totalChoices > 0 ? a.refused / totalChoices : 0,
      fairAcceptRate: a.fairSeen > 0 ? a.fairAccepted / a.fairSeen : 0,
      lowballAcceptRate: a.lowballSeen > 0 ? a.lowballAccepted / a.lowballSeen : 0,
      lowballRefuseRate: a.lowballSeen > 0 ? 1 - (a.lowballAcceptedAsOffered / a.lowballSeen) : 1,
      woundedRefuseRate: a.woundedSeen > 0 ? a.woundedRefused / a.woundedSeen : 0,
      tiredRefuseRate: a.tiredSeen > 0 ? a.tiredRefused / a.tiredSeen : 0,
      runwayBidRate: a.runwayStressedSeen > 0 ? a.runwayStressedBid / a.runwayStressedSeen : 0,
      overloadRate: a.accepted > 0 ? a.overloadedJobs / a.accepted : 0,
      subcontractDelegationRate: a.accepted > 0 ? a.subcontractsGiven / a.accepted : 0,
      subcontractsGivenPerRun: Number((a.subcontractsGiven / seeds).toFixed(1)),
      subcontractsTakenPerRun: Number((a.subcontractsTaken / seeds).toFixed(1)),
      buyerAcceptRate: delivered > 0 ? a.deliveredAccepted / delivered : 0,
      multiCraftAcceptRate: a.multiCraftTotal > 0 ? a.multiCraftAccepted / a.multiCraftTotal : 0,
      insolventDaysPerRun: Number((a.insolventDays / seeds).toFixed(2)),
      m1NetDelta: Math.round(a.m1NetDelta / seeds),
      m2NetDelta: Math.round(a.m2NetDelta / seeds),
    };
  });

  const endCreditsList = perThread.map((t) => t.endCredits);
  const meanFair = perThread.reduce((s, t) => s + t.fairAcceptRate, 0) / perThread.length;
  const meanLowball = perThread.reduce((s, t) => s + t.lowballAcceptRate, 0) / perThread.length;
  const meanBuyerAccept = perThread.reduce((s, t) => s + t.buyerAcceptRate, 0) / perThread.length;
  const meanMultiCraftAccept = perThread.reduce((s, t) => s + t.multiCraftAcceptRate, 0) / perThread.length;
  const meanOverload = perThread.reduce((s, t) => s + t.overloadRate, 0) / perThread.length;
  const meanEndCredits = Math.round(endCreditsList.reduce((s, v) => s + v, 0) / endCreditsList.length);
  const totalInsolvent = perThread.reduce((s, t) => s + t.insolventDaysPerRun, 0);
  const totalSubcontracts = perThread.reduce((s, t) => s + t.subcontractsGivenPerRun, 0);
  const solventCount = perThread.filter((t) => t.endCredits > SPECIES.startingCredits).length;

  const m1MeanNet = Math.round(perThread.reduce((s, t) => s + t.m1NetDelta, 0) / perThread.length);
  const m2MeanNet = Math.round(perThread.reduce((s, t) => s + t.m2NetDelta, 0) / perThread.length);
  const m1Lowball = NAMES.reduce((s, n) => s + aggregate[n].m1LowballAccepted, 0)
    / Math.max(1, NAMES.reduce((s, n) => s + aggregate[n].m1LowballSeen, 0));
  const m2Lowball = NAMES.reduce((s, n) => s + aggregate[n].m2LowballAccepted, 0)
    / Math.max(1, NAMES.reduce((s, n) => s + aggregate[n].m2LowballSeen, 0));

  // Spearman gene -> behavior correlations across the 8 living Threads (using unconfounded rates).
  const geneCorrelations = {
    standingGainToLowballRefusal: Number(spearmanRho(
      perThread.map((t) => t.genes.standingGain),
      perThread.map((t) => t.lowballRefuseRate),
    ).toFixed(2)),
    restGainToTiredRefusal: Number(spearmanRho(
      perThread.map((t) => t.genes.restGain),
      perThread.map((t) => t.tiredRefuseRate),
    ).toFixed(2)),
    restGainToLowerOverload: Number(spearmanRho(
      perThread.map((t) => t.genes.restGain),
      perThread.map((t) => -t.overloadRate),
    ).toFixed(2)),
    trustGainToWoundedAvoidance: Number(spearmanRho(
      perThread.map((t) => t.genes.trustGain),
      perThread.map((t) => t.woundedRefuseRate),
    ).toFixed(2)),
  };

  // Annualized unit economics per 1,000 active Threads (USD, 100 FCR = $1.00).
  const scaleTo1kThreadsYear = (1000 / NAMES.length) * (365 / days) / (seeds * 100);
  const unitEconomics1kUsd = {
    grossGmvUsd: Math.round(ledger.grossBuyerPaid * scaleTo1kThreadsYear),
    externalVendorsUsd: Math.round(ledger.externalVendors * scaleTo1kThreadsYear),
    irsTaxUsd: Math.round(ledger.irsTax * scaleTo1kThreadsYear),
    fibrePreTaxProfitUsd: Math.round(ledger.fibrePreTaxProfit * scaleTo1kThreadsYear),
    fibreAfterTaxProfitUsd: Math.round(ledger.fibreAfterTaxProfit * scaleTo1kThreadsYear),
    threadInterestPaidUsd: Math.round(ledger.threadInterestPaid * scaleTo1kThreadsYear),
    threadNetSavingsUsd: Math.round(ledger.threadNetSavingsDelta * scaleTo1kThreadsYear),
    conservationDriftFcr: ledger.conservationDriftMax,
  };

  return {
    summary: {
      meanEndCredits,
      creditSpread: Math.max(...endCreditsList) - Math.min(...endCreditsList),
      solventThreads: solventCount,
      fairAcceptRate: meanFair,
      lowballAcceptRate: meanLowball,
      dignitySelectivity: meanFair - meanLowball,
      buyerAcceptRate: meanBuyerAccept,
      multiCraftAcceptRate: meanMultiCraftAccept,
      overloadRate: meanOverload,
      subcontractsPerRun: Number(totalSubcontracts.toFixed(1)),
      insolventDaysPerRun: Number(totalInsolvent.toFixed(2)),
      stability: {
        m1MeanNetCredits: m1MeanNet,
        m2MeanNetCredits: m2MeanNet,
        m1LowballAcceptRate: m1Lowball,
        m2LowballAcceptRate: m2Lowball,
      },
      geneCorrelations,
      unitEconomics1kUsd,
    },
    perThread,
  };
}

function pct(v) { return `${(v * 100).toFixed(1)}%`; }
function usd(fcr) { return `$${(fcr / 100).toFixed(0)}`; }
function usdK(amount) { return `$${(amount / 1000).toFixed(0)}k`; }

function parseArgs(argv) {
  let days = 60;
  let seeds = 30;
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === "--days" && argv[i + 1]) { days = Number(argv[i + 1]); i += 1; }
    else if (argv[i] === "--seeds" && argv[i + 1]) { seeds = Number(argv[i + 1]); i += 1; }
  }
  return { days, seeds };
}

function main() {
  const { days, seeds } = parseArgs(process.argv.slice(2));
  const arms = [
    ["proposed (living genes + bodyLevel + subcontracting + 26% tax/fees + bank yield)", simulateEconomy({ days, seeds })],
    ["ablate: neutral species genome (no genetic individuality)", simulateEconomy({ days, seeds, neutralGenome: true })],
    ["ablate: no buyer trust/wound memory", simulateEconomy({ days, seeds, withBuyerMemory: false })],
    ["ablate: no peer Thread subcontracting", simulateEconomy({ days, seeds, withSubcontracting: false })],
    ["ablate: no Body fatigue / burnout guard", simulateEconomy({ days, seeds, withFatigueGuard: false })],
    ["ablate: no 26% tax & platform fees (gross-only illusion)", simulateEconomy({ days, seeds, withFeesAndTax: false })],
    ["ablate: no daily living costs (zero survival stakes)", simulateEconomy({ days, seeds, withLivingCosts: false })],
    ["ablate: no reputation feedback", simulateEconomy({ days, seeds, withReputation: false })],
  ];

  console.log(`G1 Economic Work & Unit-Economics Dry Run (ADR-0047) · ${days} days · ${seeds} seeds · 8 living Threads (100 FCR = $1)\n`);
  for (const [label, res] of arms) {
    const s = res.summary;
    console.log(`■ ${label}`);
    console.log(
      `  end=${usd(s.meanEndCredits)} (spread ${usd(s.creditSpread)}, solvent ${s.solventThreads}/8, insolvent ${s.insolventDaysPerRun} d) · `
      + `fair ${pct(s.fairAcceptRate)} vs lowball ${pct(s.lowballAcceptRate)} (sel +${pct(s.dignitySelectivity)}) · `
      + `buyer-ok ${pct(s.buyerAcceptRate)} (multi ${pct(s.multiCraftAcceptRate)}) · `
      + `overload ${pct(s.overloadRate)} · subcontracts ${s.subcontractsPerRun}/run · drift ${s.unitEconomics1kUsd.conservationDriftFcr} FCR`,
    );
  }

  const prop = arms[0][1];
  const st = prop.summary.stability;
  const rho = prop.summary.geneCorrelations;
  const ue = prop.summary.unitEconomics1kUsd;

  console.log("\nStability & Learning (Half 1 vs Half 2, proposed):");
  console.log(
    `  net savings/Thread: H1 ${usd(st.m1MeanNetCredits)} → H2 ${usd(st.m2MeanNetCredits)} · `
    + `lowball accept: H1 ${pct(st.m1LowballAcceptRate)} → H2 ${pct(st.m2LowballAcceptRate)}`,
  );

  console.log("\nGene → Behavior Spearman Rank Correlations (proposed, n=8 living Threads):");
  console.log(
    `  standing.gain → lowball refusal ρ=${rho.standingGainToLowballRefusal} · `
    + `rest.gain → tired refusal ρ=${rho.restGainToTiredRefusal} · `
    + `rest.gain → lower overload ρ=${rho.restGainToLowerOverload} · `
    + `trust.gain → wounded-buyer avoidance ρ=${rho.trustGainToWoundedAvoidance}`,
  );

  console.log("\nAnnualized Unit Economics per 1,000 Active Threads (exact FCR conservation, drift=0):");
  console.log(
    `  GMV ${usdK(ue.grossGmvUsd)}/yr · External vendors ${usdK(ue.externalVendorsUsd)} · `
    + `IRS/State Tax ${usdK(ue.irsTaxUsd)} · Fibre after-tax profit ${usdK(ue.fibreAfterTaxProfitUsd)} (pre-tax ${usdK(ue.fibrePreTaxProfitUsd)}) · `
    + `Thread net cash-backed savings ${usdK(ue.threadNetSavingsUsd)} (incl. ${usdK(ue.threadInterestPaidUsd)} bank interest)`,
  );

  console.log("\nPer-Thread breakdown (proposed arm):");
  for (const t of prop.perThread) {
    console.log(
      `  ${t.name.padEnd(8)} (${t.craft.padEnd(11)}) end=${usd(t.endCredits).padStart(5)} (min ${usd(t.minCredits).padStart(4)}) · `
      + `jobs=${String(t.acceptPerRun).padStart(4)} · sub=${String(t.subcontractsGivenPerRun).padStart(3)}/${String(t.subcontractsTakenPerRun).padStart(3)} · `
      + `fair ${pct(t.fairAcceptRate).padStart(5)} vs low ${pct(t.lowballAcceptRate).padStart(5)} · `
      + `ok ${pct(t.buyerAcceptRate).padStart(5)} · ovld ${pct(t.overloadRate).padStart(5)}`,
    );
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main();
}
