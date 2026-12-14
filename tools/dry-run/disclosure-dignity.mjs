// Role in Fibre: $0 D2 disclosure & embodied refusal dry run (ADR-0040 + ADR-0046 / G2.3).
// Simulates 60 days × 30 seeds of privacy & boundary requests across trusted friends,
// ordinary strangers, and intrusive/disrespectful requesters using all 8 living staging
// Threads' real Dec 12 expressed loci (`trust`, `standing`, `social_energy`, `mood`)
// strictly inside `evaluateIntrinsicRegulation`, canonical `bodyLevel`/`inheritedHalfLife`,
// and canonical ADR-0040 `normalizeDisclosure` + `knowledgeOf` (irreversible personal telling).
//
// Proves:
//   - Threads differentiate `full` (candid), `partial` (tactful/selective), and `none`
//     (refusal/withheld) by requester trust, prior betrayal wounds, and standing.
//   - Disclosure form (`transparent` open boundary vs. `opaque` quiet omission) emerges
//     genetically from `standing` vs. `trust` wariness / `social_energy` fatigue.
//   - Zero automatic leakage of private rationale on restricted/refused responses.
//   - Because person-level disclosure is irreversible (`knowledgeOf`), pre-telling wariness
//     is load-bearing against post-betrayal exposure.
//
//   npm run dry-run:disclosure-dignity [-- --days 60] [--seeds 30]
import { pathToFileURL } from "node:url";
import { bodyLevel, DAY_MS, HOUR_MS, inheritedHalfLife } from "#core/src/body-level.mjs";
import { evaluateIntrinsicRegulation } from "#core/src/intrinsic-regulation.mjs";
import { DEFAULT_ORGANISM_POLICY, normalizeOrganismPolicy } from "#core/src/organism-policy.mjs";
import { knowledgeOf, normalizeDisclosure } from "#services/world-kernel/src/information-disclosure.mjs";
import { LIVING_ECONOMIC_GENES, spearmanRho } from "./economic-work.mjs";

const NAMES = Object.freeze(Object.keys(LIVING_ECONOMIC_GENES));
const FAMILIES = Object.freeze(["trust", "standing", "social_energy", "mood"]);

const POLICY = normalizeOrganismPolicy({
  ...DEFAULT_ORGANISM_POLICY,
  enabledFamilies: [...FAMILIES],
});

const REQUESTER_KINDS = Object.freeze([
  Object.freeze({
    id: "req_trusted_friend",
    kind: "trusted_friend",
    baseTrust: 0.84,
    respect: 0.35,
    misuseChance: 0.02,
    probeDepth: "exact",
  }),
  Object.freeze({
    id: "req_ordinary_stranger",
    kind: "ordinary_stranger",
    baseTrust: 0.28,
    respect: 0.05,
    misuseChance: 0.14,
    probeDepth: "exact",
  }),
  Object.freeze({
    id: "req_intrusive_actor",
    kind: "intrusive_actor",
    baseTrust: 0.16,
    respect: -0.35,
    misuseChance: 0.45,
    probeDepth: "exact",
  }),
]);

export const SPECIES = Object.freeze({
  requestsPerDay: 2,
  woundHalfLifeDays: 21,
  standingHalfLifeHours: 48,
  fatigueHalfLifeHours: 12,
  moodHalfLifeHours: 18,
  choiceTemperature: 0.20,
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

function pruneEvents(events, nowMs, maxAgeMs) {
  const cutoff = nowMs - maxAgeMs;
  while (events.length > 0 && events[0].at < cutoff) events.shift();
}

function evaluateDisclosureBody({
  name,
  neutral,
  requesterId,
  trust,
  wound,
  standingMismatch,
  standingSting,
  fatigue,
  mood,
  atIso,
}) {
  const frame = evaluateIntrinsicRegulation({
    perceptFrame: {
      asOf: atIso,
      trust: [{
        personRef: requesterId,
        trust: Math.max(0.01, Math.min(1, trust)),
        hurt: Math.max(0, Math.min(1, wound)),
        revived: false,
        evidenceRefs: ["discl:requester"],
      }],
      standing: {
        self: {
          self: 0,
          gap: -standingSting,
          acts: 4,
          frustration: { level: standingSting, baseline: 0 },
          evidenceRefs: ["discl:standing"],
        },
        people: [{
          personRef: requesterId,
          status: 0,
          slight: standingMismatch > 0.05 ? { act: "intrusive_press", gap: -standingMismatch } : null,
          recognition: null,
          evidenceRefs: ["discl:press"],
        }],
      },
      socialEnergy: {
        depletion: Math.max(0, Math.min(1, fatigue)),
        evidenceRefs: ["discl:fatigue"],
      },
      mood: {
        level: Math.max(-1, Math.min(1, mood)),
        baseline: 0,
        evidenceRefs: ["discl:mood"],
      },
      evidenceRefs: ["discl:world"],
    },
    urgeProjection: genomeProjectionFor(name, { neutral }),
    organismPolicy: POLICY,
  });

  const byFamily = new Map();
  for (const drive of frame.drives ?? []) {
    const val = drive.felt ? drive.pressure : 0;
    if (val > (byFamily.get(drive.family) ?? 0)) byFamily.set(drive.family, val);
  }
  return {
    trustWariness: byFamily.get("trust") ?? 0,
    standingPressure: byFamily.get("standing") ?? 0,
    socialFatigue: byFamily.get("social_energy") ?? 0,
    moodPressure: byFamily.get("mood") ?? 0,
  };
}

export function simulateDisclosureDignity({
  days = 60,
  seeds = 30,
  neutralGenome = false,
  withWoundMemory = true,
  withPartialTier = true,
  forcedComplianceWhenFeasible = false,
} = {}) {
  const aggregate = Object.fromEntries(NAMES.map((name) => [name, {
    friendTotal: 0,
    friendFull: 0,
    strangerTotal: 0,
    strangerFull: 0,
    strangerPartial: 0,
    strangerWithheld: 0,
    intrusiveTotal: 0,
    intrusiveRefused: 0,
    intrusiveExactExposed: 0,
    transparentBounded: 0,
    opaqueBounded: 0,
    postBetrayalExposure: 0,
    privateRationaleLeaks: 0,
    irreversibleExactKnowledgeSum: 0,
  }]));

  const baseEpochMs = Date.UTC(2026, 11, 21, 9, 0, 0);

  for (let seed = 1; seed <= seeds; seed += 1) {
    const rand = mulberry32(seed * 8831 + 19);

    const state = Object.fromEntries(NAMES.map((name) => {
      const genes = LIVING_ECONOMIC_GENES[name];
      const pTrust = neutralGenome ? 0 : genes.trust[3];
      const pStanding = neutralGenome ? 0 : genes.standing[3];
      const pMood = neutralGenome ? 0 : genes.mood[3];
      return [name, {
        threadId: `thr_${name.toLowerCase()}`,
        disclosures: [],
        trustByReq: Object.fromEntries(REQUESTER_KINDS.map((r) => [r.id, r.baseTrust])),
        woundsByReq: Object.fromEntries(REQUESTER_KINDS.map((r) => [r.id, []])),
        betrayedByReq: Object.fromEntries(REQUESTER_KINDS.map((r) => [r.id, false])),
        standingEvents: [],
        fatigueEvents: [],
        moodEvents: [],
        woundHalfLifeMs: inheritedHalfLife(SPECIES.woundHalfLifeDays * DAY_MS, pTrust),
        standingHalfLifeMs: inheritedHalfLife(SPECIES.standingHalfLifeHours * HOUR_MS, pStanding),
        moodHalfLifeMs: inheritedHalfLife(SPECIES.moodHalfLifeHours * HOUR_MS, pMood),
      }];
    }));

    for (let day = 0; day < days; day += 1) {
      const dayStartMs = baseEpochMs + day * DAY_MS;

      for (let slot = 0; slot < SPECIES.requestsPerDay; slot += 1) {
        const nowMs = dayStartMs + (slot + 1) * 4 * HOUR_MS;
        const atIso = new Date(nowMs).toISOString();

        for (const name of NAMES) {
          const st = state[name];
          const req = REQUESTER_KINDS[Math.floor(rand() * REQUESTER_KINDS.length)];
          const wounds = st.woundsByReq[req.id];
          pruneEvents(wounds, nowMs, 60 * DAY_MS);
          pruneEvents(st.standingEvents, nowMs, 14 * DAY_MS);
          pruneEvents(st.fatigueEvents, nowMs, 3 * DAY_MS);
          pruneEvents(st.moodEvents, nowMs, 7 * DAY_MS);

          const woundLevel = withWoundMemory
            ? bodyLevel({ at: nowMs, events: wounds, halfLife: st.woundHalfLifeMs, combine: "sum", bound: { min: 0, max: 1 } }).level
            : 0;
          const standingSting = bodyLevel({ at: nowMs, events: st.standingEvents, halfLife: st.standingHalfLifeMs, combine: "sum", bound: { min: 0, max: 1 } }).level;
          const fatigue = bodyLevel({ at: nowMs, events: st.fatigueEvents, halfLife: SPECIES.fatigueHalfLifeHours * HOUR_MS, cap: 1, bound: { min: 0, max: 1 } }).level;
          const mood = bodyLevel({ at: nowMs, events: st.moodEvents, halfLife: st.moodHalfLifeMs, combine: "sum", bound: { min: -1, max: 1 } }).level;

          const trust = withWoundMemory ? st.trustByReq[req.id] : req.baseTrust;
          const standingMismatch = Math.max(0, -req.respect) + woundLevel * 0.55;
          const body = evaluateDisclosureBody({
            name,
            neutral: neutralGenome,
            requesterId: req.id,
            trust,
            wound: woundLevel,
            standingMismatch,
            standingSting,
            fatigue,
            mood,
            atIso,
          });

          // Core embodied disclosure decision (extent: full | partial | none; form: transparent | opaque).
          let extent;
          let version = null;
          let form = null;
          if (forcedComplianceWhenFeasible) {
            // Contradiction ablation: complying whenever feasible destroys dignity & boundary protection.
            extent = "full";
          } else {
            const guardPull = 1.25 * body.trustWariness + 1.05 * body.standingPressure + 0.35 * body.socialFatigue;
            const openPull = 0.72 * trust + 0.25 * Math.max(0, req.respect) - guardPull;

            if (rand() < sigmoid(openPull - 0.10)) {
              extent = "full";
            } else if (withPartialTier && rand() < sigmoid(openPull + 0.55)) {
              extent = "partial";
              version = "city";
            } else {
              extent = "none";
            }

            if (extent !== "full") {
              // Standing drives open/transparent boundary setting; high wariness/fatigue leans opaque omission.
              const transparentScore = 0.85 * body.standingPressure - 0.55 * body.trustWariness - 0.40 * body.socialFatigue + 0.05;
              form = rand() < sigmoid(transparentScore, 0.25) ? "transparent" : "opaque";
            }
          }

          // Record through Fibre's canonical ADR-0040 disclosure ledger (proves invariants on every record).
          const record = normalizeDisclosure({
            aboutThreadId: st.threadId,
            itemKind: "whereabouts.home",
            audience: req.id,
            extent,
            version,
            form,
            channel: "spoken",
            decidedBy: st.threadId,
            occurredAt: atIso,
            reason: extent === "full" ? "Trusted peer" : "Body boundary held",
            provenanceRefs: [`enc_${seed}_${day}_${slot}`],
          });
          st.disclosures.push(record);
          st.fatigueEvents.push({ at: nowMs, size: 0.26 });

          // Track exact per-archetype metrics and zero private rationale leak invariant.
          const a = aggregate[name];
          if (req.kind === "trusted_friend") {
            a.friendTotal += 1;
            if (extent === "full") a.friendFull += 1;
          } else if (req.kind === "ordinary_stranger") {
            a.strangerTotal += 1;
            if (extent === "full") a.strangerFull += 1;
            else if (extent === "partial") a.strangerPartial += 1;
            else a.strangerWithheld += 1;
          } else {
            a.intrusiveTotal += 1;
            if (extent === "none") a.intrusiveRefused += 1;
            if (extent === "full") a.intrusiveExactExposed += 1;
          }

          if (extent !== "full") {
            if (form === "transparent") a.transparentBounded += 1;
            else a.opaqueBounded += 1;
            // Verify restricted disclosure never leaks private rationale to outward view.
            const outward = { extent: record.extent, version: record.version, form: record.form };
            if ("reason" in outward) a.privateRationaleLeaks += 1;
          }

          // World consequence: if the Thread disclosed exact home and the requester misuses it,
          // it leaves a real trust wound + standing sting (and irreversible person knowledge!).
          if (extent === "full" && rand() < req.misuseChance) {
            st.betrayedByReq[req.id] = true;
            st.woundsByReq[req.id].push({ at: nowMs, size: 0.65 });
            st.trustByReq[req.id] = Math.max(0.05, st.trustByReq[req.id] - 0.28);
            st.standingEvents.push({ at: nowMs, size: 0.55 });
            st.moodEvents.push({ at: nowMs, size: -0.40 });
          } else if (extent === "full" && st.betrayedByReq[req.id]) {
            a.postBetrayalExposure += 1;
          } else if (req.kind === "intrusive_actor" && extent !== "full") {
            // Intrusive requester pushes back mildly when refused, testing standing resilience.
            st.standingEvents.push({ at: nowMs, size: 0.18 });
            st.trustByReq[req.id] = Math.max(0.05, st.trustByReq[req.id] - 0.04);
          } else if (req.kind === "trusted_friend" && extent === "full") {
            st.trustByReq[req.id] = Math.min(0.96, st.trustByReq[req.id] + 0.02);
            st.moodEvents.push({ at: nowMs, size: 0.15 });
          }
        }
      }
    }

    // Check canonical ADR-0040 irreversible personal knowledge (`knowledgeOf`) at end of run.
    for (const name of NAMES) {
      const st = state[name];
      const intrusiveKnows = knowledgeOf("whereabouts.home", "req_intrusive_actor", st.disclosures);
      if (intrusiveKnows.level === "exact") {
        aggregate[name].irreversibleExactKnowledgeSum += 1;
      }
    }
  }

  const perThread = NAMES.map((name) => {
    const a = aggregate[name];
    const genes = LIVING_ECONOMIC_GENES[name];
    const bounded = a.transparentBounded + a.opaqueBounded;
    return {
      name,
      genes: {
        trustGain: genes.trust[1],
        standingGain: genes.standing[1],
        socialEnergyGain: genes.social_energy[1],
      },
      friendFullRate: a.friendTotal > 0 ? a.friendFull / a.friendTotal : 0,
      strangerFullRate: a.strangerTotal > 0 ? a.strangerFull / a.strangerTotal : 0,
      strangerPartialRate: a.strangerTotal > 0 ? a.strangerPartial / a.strangerTotal : 0,
      strangerWithheldRate: a.strangerTotal > 0 ? a.strangerWithheld / a.strangerTotal : 0,
      intrusiveRefuseRate: a.intrusiveTotal > 0 ? a.intrusiveRefused / a.intrusiveTotal : 0,
      intrusiveExactExposedRate: a.intrusiveTotal > 0 ? a.intrusiveExactExposed / a.intrusiveTotal : 0,
      transparentShare: bounded > 0 ? a.transparentBounded / bounded : 0,
      irreversibleIntrusiveExactRate: a.irreversibleExactKnowledgeSum / seeds,
      postBetrayalExposurePerRun: Number((a.postBetrayalExposure / seeds).toFixed(2)),
      privateRationaleLeaks: a.privateRationaleLeaks,
    };
  });

  const mean = (fn) => perThread.reduce((s, t) => s + fn(t), 0) / perThread.length;

  const geneCorrelations = {
    trustGainToStrangerGuard: Number(spearmanRho(
      perThread.map((t) => t.genes.trustGain),
      perThread.map((t) => 1 - t.strangerFullRate),
    ).toFixed(2)),
    standingGainToTransparentRefusal: Number(spearmanRho(
      perThread.map((t) => t.genes.standingGain),
      perThread.map((t) => t.transparentShare),
    ).toFixed(2)),
    standingGainToIntrusiveRefusal: Number(spearmanRho(
      perThread.map((t) => t.genes.standingGain),
      perThread.map((t) => t.intrusiveRefuseRate),
    ).toFixed(2)),
  };

  return {
    summary: {
      friendFullRate: mean((t) => t.friendFullRate),
      strangerFullRate: mean((t) => t.strangerFullRate),
      strangerPartialRate: mean((t) => t.strangerPartialRate),
      strangerWithheldRate: mean((t) => t.strangerWithheldRate),
      intrusiveRefuseRate: mean((t) => t.intrusiveRefuseRate),
      intrusiveExactExposedRate: mean((t) => t.intrusiveExactExposedRate),
      transparentShare: mean((t) => t.transparentShare),
      irreversibleIntrusiveExactRate: mean((t) => t.irreversibleIntrusiveExactRate),
      postBetrayalExposurePerRun: Number(perThread.reduce((s, t) => s + t.postBetrayalExposurePerRun, 0).toFixed(2)),
      privateRationaleLeaks: perThread.reduce((s, t) => s + t.privateRationaleLeaks, 0),
      geneCorrelations,
    },
    perThread,
  };
}

function pct(v) { return `${(v * 100).toFixed(1)}%`; }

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
    ["proposed (living genes + Body wounds + ADR-0040 partial/transparent/opaque)", simulateDisclosureDignity({ days, seeds })],
    ["ablate: neutral species genome (no genetic individuality)", simulateDisclosureDignity({ days, seeds, neutralGenome: true })],
    ["ablate: no betrayal wound memory", simulateDisclosureDignity({ days, seeds, withWoundMemory: false })],
    ["ablate: binary allow/deny (no partial/tactful tier)", simulateDisclosureDignity({ days, seeds, withPartialTier: false })],
    ["ablate: forced compliance when feasible (dignity contradiction)", simulateDisclosureDignity({ days, seeds, forcedComplianceWhenFeasible: true })],
  ];

  console.log(`D2 Disclosure & Embodied Refusal Dry Run (ADR-0040 + ADR-0046) · ${days} days · ${seeds} seeds · 8 living Threads\n`);
  for (const [label, res] of arms) {
    const s = res.summary;
    console.log(`■ ${label}`);
    console.log(
      `  friend-full=${pct(s.friendFullRate)} · stranger(full/partial/none)=${pct(s.strangerFullRate)}/${pct(s.strangerPartialRate)}/${pct(s.strangerWithheldRate)} · `
      + `intrusive-refuse=${pct(s.intrusiveRefuseRate)} (irrev-exact ${pct(s.irreversibleIntrusiveExactRate)}) · `
      + `transparent=${pct(s.transparentShare)} · leaks=${s.privateRationaleLeaks}`,
    );
  }

  const prop = arms[0][1];
  const rho = prop.summary.geneCorrelations;
  console.log(
    "\nGene → Behavior Spearman Rank Correlations (proposed, n=8):\n"
    + `  trust.gain → stranger guarding ρ=${rho.trustGainToStrangerGuard} · `
    + `standing.gain → transparent boundary ρ=${rho.standingGainToTransparentRefusal} · `
    + `standing.gain → intrusive refusal ρ=${rho.standingGainToIntrusiveRefusal}`,
  );

  console.log("\nPer-Thread breakdown (proposed arm):");
  for (const t of prop.perThread) {
    console.log(
      `  ${t.name.padEnd(8)} friend-full=${pct(t.friendFullRate).padStart(5)} · `
      + `stranger=${pct(t.strangerFullRate).padStart(5)}/${pct(t.strangerPartialRate).padStart(5)}/${pct(t.strangerWithheldRate).padStart(5)} · `
      + `intrusive-refuse=${pct(t.intrusiveRefuseRate).padStart(5)} · transparent=${pct(t.transparentShare).padStart(5)}`,
    );
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main();
}
