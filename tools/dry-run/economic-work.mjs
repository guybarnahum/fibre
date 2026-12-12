// Role in Fibre: $0 economic participation dry run (ADR-0047 / G1.1–G1.3).
// Simulates 60 days of external work offers, multi-Thread bidding, embodied
// accept/counter/refuse decisions, buyer acceptance/rejection, credit balance
// with daily operating costs, and buyer/Thread reputation using the 8 living
// staging Threads' real genes through core evaluateIntrinsicRegulation.
//
//   npm run dry-run:economic-work [-- --days 60] [--seeds 25]
import { pathToFileURL } from "node:url";
import { evaluateIntrinsicRegulation } from "#core/src/intrinsic-regulation.mjs";
import { DEFAULT_ORGANISM_POLICY, normalizeOrganismPolicy } from "#core/src/organism-policy.mjs";
import { GENES } from "./their-shoes.mjs";
import { LIVING_MOOD_LOCI } from "./mood-feeders.mjs";

const NAMES = Object.keys(GENES);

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

const BUYER_ARCHETYPES = Object.freeze([
  { id: "buyer_fair_press", kind: "fair_repeat", payMultiplier: 1.05, respect: 0.35, unfairRejectRate: 0.04 },
  { id: "buyer_demanding_lab", kind: "demanding_high_pay", payMultiplier: 1.45, respect: 0.05, unfairRejectRate: 0.14 },
  { id: "buyer_lowball_mill", kind: "lowball_flaky", payMultiplier: 0.72, respect: -0.15, unfairRejectRate: 0.42 },
]);

const CRAFTS = Object.freeze(["research", "editorial", "analysis", "translation"]);

export const SPECIES = Object.freeze({
  startingCredits: 200,
  dailyLivingCost: 8,
  runwayComfortDays: 10,
  baseOfferCredits: 45,
  offersPerDay: 3,
  workEffortHours: 4,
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

function genomeProjectionFor(name, { neutral = false } = {}) {
  const g = GENES[name];
  const m = LIVING_MOOD_LOCI[name];
  const locus = (family, tuple) => ({
    family,
    kind: "directional",
    orientation: tuple[0],
    positions: neutral
      ? { gain: 0, feltThreshold: 0, persistence: 0 }
      : { gain: tuple[1], feltThreshold: tuple[2], persistence: tuple[3] },
  });
  return [
    locus("standing", g.standing),
    locus("trust", ["familiar_person", g.safety[1], g.safety[2], g.safety[3]]),
    locus("mastery_itch", g.mastery),
    locus("social_energy", ["quiet_company", -g.attachment[1] * 0.5, g.attachment[2] * 0.5, g.attachment[3]]),
    locus("mood", m),
  ];
}

const POLICY = normalizeOrganismPolicy({
  ...DEFAULT_ORGANISM_POLICY,
  enabledFamilies: ["standing", "trust", "mastery_itch", "social_energy", "mood"],
});

function evaluateBodyForWork({
  name,
  neutral,
  buyerId,
  buyerTrust,
  buyerWound,
  workload,
  masteryHours,
  masteryCompetence,
  standingMismatch,
  standingSting,
  moodValence,
  atIso,
}) {
  const frame = evaluateIntrinsicRegulation({
    perceptFrame: {
      asOf: atIso,
      trust: [{ personRef: buyerId, trust: buyerTrust, hurt: buyerWound, revived: false, evidenceRefs: ["econ:buyer"] }],
      standing: {
        self: {
          self: 0,
          gap: -standingSting,
          acts: 4,
          frustration: { level: standingSting, baseline: 0 },
          evidenceRefs: ["econ:standing"],
        },
        people: [{
          personRef: buyerId,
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
        depletion: Math.max(0, Math.min(1, workload / 1.4)),
        evidenceRefs: ["econ:workload"],
      },
      mood: {
        level: Math.max(-1, Math.min(1, moodValence)),
        baseline: 0,
        evidenceRefs: ["econ:mood"],
      },
      evidenceRefs: ["econ:market"],
    },
    urgeProjection: genomeProjectionFor(name, { neutral }),
    organismPolicy: POLICY,
  });
  const byFamily = new Map();
  for (const drive of frame.drives ?? []) {
    const feltValue = drive.felt ? drive.pressure : 0;
    const prev = byFamily.get(drive.family) ?? 0;
    if (feltValue > prev) byFamily.set(drive.family, feltValue);
  }
  return {
    trustWariness: byFamily.get("trust") ?? 0,
    standingPressure: byFamily.get("standing") ?? 0,
    masteryPressure: byFamily.get("mastery_itch") ?? 0,
    fatiguePressure: byFamily.get("social_energy") ?? 0,
    moodPressure: byFamily.get("mood") ?? 0,
  };
}

export function simulateEconomy({
  days = 60,
  seeds = 20,
  neutralGenome = false,
  withBuyerMemory = true,
  withLivingCosts = true,
  withReputation = true,
} = {}) {
  const aggregate = Object.fromEntries(NAMES.map((name) => [name, {
    creditsSum: 0,
    minCreditsSum: 0,
    accepted: 0,
    countered: 0,
    refused: 0,
    fairAccepted: 0,
    fairSeen: 0,
    lowballAccepted: 0,
    lowballSeen: 0,
    deliveredAccepted: 0,
    deliveredRejected: 0,
    insolventDays: 0,
  }]));

  for (let seed = 1; seed <= seeds; seed += 1) {
    const rand = mulberry32(seed * 7919 + 17);
    const state = Object.fromEntries(NAMES.map((name) => [name, {
      credits: SPECIES.startingCredits,
      minCredits: SPECIES.startingCredits,
      workload: 0,
      reputation: 0.55,
      masteryItch: 0.45,
      standingSting: 0,
      mood: 0.05,
      buyerTrust: Object.fromEntries(BUYER_ARCHETYPES.map((b) => [b.id, 0.5])),
      buyerWound: Object.fromEntries(BUYER_ARCHETYPES.map((b) => [b.id, 0])),
    }]));

    for (let day = 0; day < days; day += 1) {
      const atIso = new Date(Date.UTC(2026, 11, 21 + day, 10, 0, 0)).toISOString();
      // Daily living cost & natural recovery of workload / sting / mood
      for (const name of NAMES) {
        const st = state[name];
        if (withLivingCosts) {
          st.credits -= SPECIES.dailyLivingCost;
          if (st.credits < st.minCredits) st.minCredits = st.credits;
          if (st.credits <= 0) aggregate[name].insolventDays += 1;
        }
        st.workload = Math.max(0, st.workload - 0.55);
        st.standingSting *= 0.72;
        st.mood *= 0.8;
        st.masteryItch = Math.min(0.85, st.masteryItch + 0.06);
        for (const b of BUYER_ARCHETYPES) st.buyerWound[b.id] *= 0.94;
      }

      // Present daily market offers to eligible Threads
      for (let o = 0; o < SPECIES.offersPerDay; o += 1) {
        const buyer = BUYER_ARCHETYPES[Math.floor(rand() * BUYER_ARCHETYPES.length)];
        const craft = CRAFTS[Math.floor(rand() * CRAFTS.length)];
        const pay = Math.round(SPECIES.baseOfferCredits * buyer.payMultiplier * (0.85 + rand() * 0.3));
        const candidates = [];

        for (const name of NAMES) {
          const st = state[name];
          const craftFit = CRAFT_AFFINITY[name] === craft ? 1.0 : 0.35;
          // Reputation governs market visibility when enabled
          const reachProb = withReputation
            ? Math.max(0.2, Math.min(0.95, 0.25 + 0.7 * st.reputation))
            : 0.65;
          if (rand() > reachProb) continue;

          if (buyer.kind === "fair_repeat") aggregate[name].fairSeen += 1;
          if (buyer.kind === "lowball_flaky") aggregate[name].lowballSeen += 1;

          const runwayDays = withLivingCosts
            ? Math.max(0, st.credits / SPECIES.dailyLivingCost)
            : SPECIES.runwayComfortDays + 5;
          const trust = withBuyerMemory ? st.buyerTrust[buyer.id] : 0.5;
          const wound = withBuyerMemory ? st.buyerWound[buyer.id] : 0;

          // Respectful vs disrespectful offer presses standing through the core
          const offerRespectMismatch = Math.max(0, -buyer.respect) + wound * 0.6 + st.standingSting * 0.4;
          const runwayUrgency = runwayDays >= SPECIES.runwayComfortDays
            ? 0
            : Math.max(0, Math.min(1, (SPECIES.runwayComfortDays - runwayDays) / SPECIES.runwayComfortDays));
          const body = evaluateBodyForWork({
            name,
            neutral: neutralGenome,
            buyerId: buyer.id,
            buyerTrust: trust,
            buyerWound: wound,
            workload: st.workload,
            masteryHours: st.masteryItch * craftFit * 48,
            masteryCompetence: st.reputation,
            standingMismatch: offerRespectMismatch,
            standingSting: st.standingSting,
            moodValence: st.mood,
            atIso,
          });

          // Embodied appraisal: craft mastery + fair pay + runway urgency vs standing sting + buyer wariness + fatigue
          const payRatio = pay / SPECIES.baseOfferCredits;
          const willingness =
            0.40 * craftFit
            + 0.35 * (payRatio - 0.75)
            + 0.40 * body.masteryPressure
            + 0.65 * runwayUrgency
            - 0.65 * body.standingPressure
            - 0.55 * body.trustWariness
            - 0.45 * body.fatiguePressure;

          if (willingness < 0.05) {
            aggregate[name].refused += 1;
            continue;
          }
          // Counter-bid when standing or workload pushes back on thin pay
          const countered = payRatio < 1.0 && body.standingPressure > 0.12;
          const quotedPay = countered ? Math.round(pay * 1.25) : pay;
          if (countered) aggregate[name].countered += 1;
          candidates.push({
            name,
            craftFit,
            quotedPay,
            countered,
            score: (withReputation ? st.reputation * 0.6 : 0.3) + craftFit * 0.5 - (quotedPay / 120) * 0.4,
          });
        }

        if (candidates.length === 0) continue;
        // Buyer picks best value bid; flaky lowball buyer rejects counters
        candidates.sort((a, b) => b.score - a.score);
        const winner = candidates.find((c) => !(buyer.kind === "lowball_flaky" && c.countered));
        if (!winner) continue;

        const st = state[winner.name];
        aggregate[winner.name].accepted += 1;
        if (buyer.kind === "fair_repeat") aggregate[winner.name].fairAccepted += 1;
        if (buyer.kind === "lowball_flaky") aggregate[winner.name].lowballAccepted += 1;
        st.workload = Math.min(1.6, st.workload + 0.65);

        // Delivery quality depends on craft fit & not being overloaded
        const quality = Math.min(0.98, Math.max(0.25, 0.55 + 0.35 * winner.craftFit - 0.25 * Math.max(0, st.workload - 0.8)));
        const acceptedByBuyer = rand() < quality * (1 - buyer.unfairRejectRate);

        if (acceptedByBuyer) {
          st.credits += winner.quotedPay;
          st.masteryItch = Math.max(0.05, st.masteryItch - 0.35);
          st.mood = Math.min(1, st.mood + 0.25);
          st.reputation = Math.min(0.98, st.reputation + 0.035);
          st.buyerTrust[buyer.id] = Math.min(0.98, st.buyerTrust[buyer.id] + 0.08);
          aggregate[winner.name].deliveredAccepted += 1;
        } else {
          // Buyer rejection or dispute: no payout, standing sting, wound on buyer, reputation hit
          st.standingSting = Math.min(1, st.standingSting + 0.55);
          st.mood = Math.max(-1, st.mood - 0.35);
          st.reputation = Math.max(0.1, st.reputation - 0.05);
          st.buyerTrust[buyer.id] = Math.max(0.05, st.buyerTrust[buyer.id] - 0.16);
          st.buyerWound[buyer.id] = Math.min(1, st.buyerWound[buyer.id] + 0.45);
          aggregate[winner.name].deliveredRejected += 1;
        }
      }
    }

    for (const name of NAMES) {
      aggregate[name].creditsSum += state[name].credits;
      aggregate[name].minCreditsSum += state[name].minCredits;
    }
  }

  const perThread = NAMES.map((name) => {
    const a = aggregate[name];
    const totalChoices = a.accepted + a.refused;
    return {
      name,
      craft: CRAFT_AFFINITY[name],
      endCredits: Math.round(a.creditsSum / seeds),
      minCredits: Math.round(a.minCreditsSum / seeds),
      acceptPerRun: Number((a.accepted / seeds).toFixed(1)),
      refuseRate: totalChoices > 0 ? a.refused / totalChoices : 0,
      fairAcceptRate: a.fairSeen > 0 ? a.fairAccepted / a.fairSeen : 0,
      lowballAcceptRate: a.lowballSeen > 0 ? a.lowballAccepted / a.lowballSeen : 0,
      buyerAcceptRate: (a.deliveredAccepted + a.deliveredRejected) > 0
        ? a.deliveredAccepted / (a.deliveredAccepted + a.deliveredRejected)
        : 0,
      insolventDaysPerRun: Number((a.insolventDays / seeds).toFixed(2)),
    };
  });

  const endCreditsList = perThread.map((t) => t.endCredits);
  const spread = Math.max(...endCreditsList) - Math.min(...endCreditsList);
  const meanFair = perThread.reduce((s, t) => s + t.fairAcceptRate, 0) / perThread.length;
  const meanLowball = perThread.reduce((s, t) => s + t.lowballAcceptRate, 0) / perThread.length;
  const meanBuyerAccept = perThread.reduce((s, t) => s + t.buyerAcceptRate, 0) / perThread.length;
  const meanEndCredits = Math.round(endCreditsList.reduce((s, v) => s + v, 0) / endCreditsList.length);
  const totalInsolvent = perThread.reduce((s, t) => s + t.insolventDaysPerRun, 0);

  return {
    summary: {
      meanEndCredits,
      creditSpread: spread,
      fairAcceptRate: meanFair,
      lowballAcceptRate: meanLowball,
      dignitySelectivity: meanFair - meanLowball,
      buyerAcceptRate: meanBuyerAccept,
      insolventDaysPerRun: Number(totalInsolvent.toFixed(2)),
    },
    perThread,
  };
}

function pct(v) { return `${(v * 100).toFixed(1)}%`; }

function parseArgs(argv) {
  let days = 60;
  let seeds = 25;
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === "--days" && argv[i + 1]) { days = Number(argv[i + 1]); i += 1; }
    else if (argv[i] === "--seeds" && argv[i + 1]) { seeds = Number(argv[i + 1]); i += 1; }
  }
  return { days, seeds };
}

function main() {
  const { days, seeds } = parseArgs(process.argv.slice(2));
  const arms = [
    ["proposed (living genes + buyer memory + living costs + reputation)", simulateEconomy({ days, seeds })],
    ["ablate: neutral species genome (no genetic individuality)", simulateEconomy({ days, seeds, neutralGenome: true })],
    ["ablate: no buyer trust/wound memory", simulateEconomy({ days, seeds, withBuyerMemory: false })],
    ["ablate: no daily living costs (zero economic pressure)", simulateEconomy({ days, seeds, withLivingCosts: false })],
    ["ablate: no reputation feedback", simulateEconomy({ days, seeds, withReputation: false })],
  ];

  console.log(`Economic participation dry run (ADR-0047 / G1) · ${days} days · ${seeds} seeds · 8 living Threads\n`);
  for (const [label, res] of arms) {
    const s = res.summary;
    console.log(`■ ${label}`);
    console.log(
      `  end credits: mean ${s.meanEndCredits} (spread ${s.creditSpread}) · insolvent days/run: ${s.insolventDaysPerRun} · `
      + `fair accept ${pct(s.fairAcceptRate)} vs lowball ${pct(s.lowballAcceptRate)} (selectivity +${pct(s.dignitySelectivity)}) · `
      + `delivery accepted ${pct(s.buyerAcceptRate)}`,
    );
  }

  console.log("\nPer-Thread breakdown (proposed arm):");
  for (const t of arms[0][1].perThread) {
    console.log(
      `  ${t.name.padEnd(8)} (${t.craft.padEnd(11)}) end=${String(t.endCredits).padStart(4)} cr (min ${String(t.minCredits).padStart(3)}) · `
      + `jobs=${String(t.acceptPerRun).padStart(4)} · fair ${pct(t.fairAcceptRate).padStart(5)} vs lowball ${pct(t.lowballAcceptRate).padStart(5)} · `
      + `buyer-ok ${pct(t.buyerAcceptRate)}`,
    );
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main();
}
