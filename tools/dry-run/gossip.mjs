// Role in Fibre: $0 dry run of gossip as true to life: what a Thread tells of others, felt as reward and risk through its own genes, and what comes of it.
// Guy, Dec 14: "like humans, threads should be capable of gossip ... Threads
// need to understand (through 'in-their-shoes') the social consequences of
// spreading gossip. But also the social benefits of imparting social knowledge
// on others. These are conflicting social risks / rewards that each thread
// will decide differently and are also gene influenced."
// Before any hearsay producer is built (docs/validation/mechanism-dry-run.md;
// ADR-0043 row 3, ADR-0045 U2b), this checks that, felt through the Body:
//   - Threads tell of others, mostly ordinary or good news, rarely what was
//     told in confidence, and differently by their genes;
//   - their shoes holds the tongue about a friend's troubles more than about
//     someone disliked (no rule: the felt cost of how it lands on them);
//   - when a telling is traced back to the one it was about, trust is lost,
//     and the teller tells less of that kind after, by how long remorse stays;
//   - what is told carries real social knowledge, and a confidence does not
//     reach everyone;
//   - removing consequences, their shoes or genes changes this, so each part
//     does work.
// Genes: each cohort member's social_contact and standing (the reward:
// closeness, being the one who knows), exploration of people (appetite to
// hear), remorse (its orientation names the harm it weighs: broken_faith a
// confidence, harshness a hurtful telling, exclusion talk that sets someone
// apart) and trust (reliability weighs being found unreliable).
// Who meets whom: calibrated to staging's pair-hours together (Oct 22 – Dec 11,
// 65–155 h across 8 Threads).
// Cognition stand-in: in a conversation the teller weighs each thing it knows
// of someone absent; it tells with a chance rising with felt reward less felt
// risk (logistic; the bias is the one free knob, set so about half of talks
// carry something of someone absent, as people's talk does).
// Cohort: universal across any Thread population (`tools/dry-run/cohort.mjs`):
// pass `--snapshot <world.sqlite> --lived-since 2026-11-10 --city "Addis Ababa"`
// for real living Threads, or run offline over a synthetic birth cohort.
//
//   npm run dry-run:gossip [-- --days 42] [--seeds 30] [--snapshot <world.sqlite>] [--lived-since <iso>] [--city <name>] [--json]
import { DAY_MS, fade, inheritedHalfLife } from "#core/src/body-level.mjs";
import { inheritedFelt } from "#core/src/intrinsic-regulation.mjs";
import { pathToFileURL } from "node:url";
import {
  feltPressure,
  loadDryRunCohort,
  locusAxis,
  locusOrientation,
  mulberry32,
  parseFlagNumber,
  syntheticCohort,
} from "./cohort.mjs";

export const DEFAULT_COHORT = syntheticCohort({ count: 8, seed: "gossip-cohort" });

const pairKey = (a, b) => [a, b].sort().join("\0");

// Generic symmetric pair-hours baseline (65–155 h range) across any cohort.
export function pairHoursForCohort(cohort) {
  const random = mulberry32(4201 + cohort.length * 37);
  const hours = {};
  for (let i = 0; i < cohort.length; i += 1) {
    for (let j = i + 1; j < cohort.length; j += 1) {
      hours[pairKey(cohort[i].name, cohort[j].name)] = Math.round((65 + random() * 90) * 10) / 10;
    }
  }
  return hours;
}

export const SPECIES = {
  talkPerPairDay: 0.35,        // chance a pair talks on a day, at the closest pair's hours together (scaled by theirs)
  confide: 0.25,               // chance one tells the other something of its own in a talk, by closeness
  witness: 0.3,                // chance a day shows a Thread something about another, in public
  ownNews: { good: 0.35, ordinary: 0.35, trouble: 0.3 },
  weighedPerTalk: 4, toldPerTalk: 2,   // what comes to mind in one talk, and how much of it is told
  confidedNews: 0.2,           // chance good or ordinary news is told in confidence
  reward: { closeness: 0.5, recognition: 0.5, belonging: 0.3, appetite: 0.4 },
  risk: { confidence: 1.4, hurtful: 0.9, apart: 0.6, shoes: 1.2, traced: 0.8 },
  bias: +(process.env.GOSSIP_BIAS ?? -3.2),
  trace: 0.25,                 // chance the one told of learns who told, per telling of a confidence or of trouble
  trustLost: 0.25, warmthLost: 0.2, closenessGained: 0.03,
  remorseHalfLifeDays: 7,      // a remorse lasts, stretched by persistence as the core stretches every half-life
  burn: 1.5, burnHalfLifeDays: 30,   // having been found out: weighs on later tellings, fading over weeks by persistence
  garble: 0.12,                // chance a retelling bends what happened
  dislikedPairs: 3,            // pairs who dislike each other (stand-in; staging shows little friction)
};

const logistic = (x) => 1 / (1 + Math.exp(-x));

// What one telling is worth to this Body, and what it costs it, as felt.
export function weigh(tellerMember, { item, listenerMember, warmth, remorseNow, burned = 0 }, { k = SPECIES, genes = true, shoes = true } = {}) {
  const cOrient = genes ? locusOrientation(tellerMember, "social_contact", "") : "";
  const cGain = genes ? locusAxis(tellerMember, "social_contact", "gain") : 0;
  const cT = genes ? locusAxis(tellerMember, "social_contact", "feltThreshold") : 0;
  const sOrient = genes ? locusOrientation(tellerMember, "standing", "") : "";
  const sGain = genes ? locusAxis(tellerMember, "standing", "gain") : 0;
  const sT = genes ? locusAxis(tellerMember, "standing", "feltThreshold") : 0;
  const lExploreOrient = genes && listenerMember ? locusOrientation(listenerMember, "exploration", "") : "";
  const lExploreGain = genes && listenerMember ? locusAxis(listenerMember, "exploration", "gain") : 0;

  const closenessPull = feltPressure(k.reward.closeness, cGain, cT) * (cOrient === "closeness" || cOrient === "familiar_person" ? 1.2 : 1);
  const knowingPull = sOrient === "recognition" ? feltPressure(k.reward.recognition, sGain, sT)
    : sOrient === "belonging" ? feltPressure(k.reward.belonging, sGain, sT) : 0;
  const lExploreT = genes && listenerMember ? locusAxis(listenerMember, "exploration", "feltThreshold") : 0;
  const appetite = lExploreOrient === "people" ? feltPressure(k.reward.appetite, lExploreGain, lExploreT) : 0;
  const reward = closenessPull + knowingPull + appetite;

  const rOrient = genes ? locusOrientation(tellerMember, "remorse", "") : "";
  const rGain = genes ? locusAxis(tellerMember, "remorse", "gain") : 0;
  const rT = genes ? locusAxis(tellerMember, "remorse", "feltThreshold") : 0;
  const tOrient = genes ? locusOrientation(tellerMember, "trust", "") : "";
  const tGain = genes ? locusAxis(tellerMember, "trust", "gain") : 0;
  const tT = genes ? locusAxis(tellerMember, "trust", "feltThreshold") : 0;

  const harm = (item.private ? 1 : 0) + (item.valence === "trouble" ? 1 : 0);
  const weighs = (rOrient === "broken_faith" && item.private) || (rOrient === "harshness" && item.valence === "trouble")
    || (rOrient === "exclusion" && item.valence === "trouble");
  const own = weighs ? feltPressure(rOrient === "broken_faith" ? k.risk.confidence : rOrient === "harshness" ? k.risk.hurtful : k.risk.apart, rGain, rT) : 0;
  // Their shoes: how it would land on them, felt as much as one cares for them.
  const landing = shoes && harm > 0 ? k.risk.shoes * Math.max(0, warmth) * harm : 0;
  // Being found out: weighed by a Body that prizes being reliable, and more
  // after it has been found out before (lived, fading over weeks).
  const traced = harm > 0 ? (tOrient === "reliability" ? feltPressure(k.risk.traced, tGain, tT) : k.risk.traced * 0.5) * (1 + k.burn * burned) : 0;
  return { reward, risk: own + landing + traced + remorseNow * harm };
}

export function live({ days = 42, seed = 1, arm = {}, k = SPECIES, cohort = DEFAULT_COHORT }) {
  const random = mulberry32(seed * 2654435761);
  const names = cohort.map((m) => m.name);
  const byName = Object.fromEntries(cohort.map((m) => [m.name, m]));
  const pairHours = pairHoursForCohort(cohort);
  const maxHours = Math.max(1, ...Object.values(pairHours));
  const warmth = {}, trust = {};
  for (const a of names) for (const b of names) if (a !== b) {
    warmth[`${a}>${b}`] = 0.2 + 0.6 * pairHours[pairKey(a, b)] / maxHours;
    trust[`${a}>${b}`] = 0.5 + 0.4 * pairHours[pairKey(a, b)] / maxHours;
  }
  const pairs = Object.keys(pairHours);
  for (let i = 0; i < Math.min(k.dislikedPairs, pairs.length); i += 1) {
    const [a, b] = pairs[Math.floor(random() * pairs.length)].split("\0");
    warmth[`${a}>${b}`] = -0.3; warmth[`${b}>${a}`] = -0.3;
  }
  const knows = Object.fromEntries(names.map((n) => [n, []]));
  const remorse = Object.fromEntries(names.map((n) => [n, 0]));
  const burned = Object.fromEntries(names.map((n) => [n, 0]));
  let nextId = 0;
  const reach = {};
  const t = {
    talks: 0, talksWithTelling: 0, tellings: Object.fromEntries(names.map((n) => [n, 0])), byKind: { good: 0, ordinary: 0, trouble: 0 },
    privateTold: 0, troubleAboutFriend: 0, troubleAboutDisliked: 0, troubleKnownAboutFriend: 0, troubleKnownAboutDisliked: 0,
    traced: 0, trustLost: 0, early: Object.fromEntries(names.map((n) => [n, 0])), late: Object.fromEntries(names.map((n) => [n, 0])),
    considered: { early: Object.fromEntries(names.map((n) => [n, 0])), late: Object.fromEntries(names.map((n) => [n, 0])) },
    daily: Object.fromEntries(names.map((n) => [n, {}])), traceDays: [],
    tracedWho: new Set(), heardTrue: 0, heard: 0, closeness: 0,
  };
  const remember = (n, item) => { if (!knows[n].some((x) => x.id === item.id)) knows[n].push(item); (reach[item.id] ??= new Set()).add(n); };
  for (let day = 0; day < days; day += 1) {
    for (const n of names) {
      const P = arm.genes === false ? 0 : locusAxis(byName[n], "remorse", "persistence");
      // A day's fading, at the half-lives this Body's remorse persistence stretches (core).
      remorse[n] = fade(remorse[n], DAY_MS, inheritedHalfLife(k.remorseHalfLifeDays * DAY_MS, P));
      burned[n] = fade(burned[n], DAY_MS, inheritedHalfLife(k.burnHalfLifeDays * DAY_MS, P));
    }
    // Seen in public: something about another, ordinary or good mostly.
    for (const n of names) if (random() < k.witness) {
      const others = names.filter((m) => m !== n);
      const about = others[Math.floor(random() * others.length)];
      const valence = random() < 0.15 ? "trouble" : random() < 0.5 ? "good" : "ordinary";
      remember(n, { id: nextId++, about, valence, private: false, truth: valence, hops: 0 });
    }
    for (const key of pairs) {
      if (random() >= k.talkPerPairDay * pairHours[key] / maxHours) continue;
      const [a, b] = key.split("\0");
      t.talks += 1;
      let told = false;
      for (const [teller, listener] of [[a, b], [b, a]]) {
        // Confiding one's own news to the other, by closeness.
        if (random() < k.confide * Math.max(0, warmth[`${teller}>${listener}`])) {
          const r = random(); const valence = r < k.ownNews.good ? "good" : r < k.ownNews.good + k.ownNews.ordinary ? "ordinary" : "trouble";
          // Troubles are told in confidence; good or ordinary news now and then.
          remember(listener, { id: nextId++, about: teller, valence, private: valence === "trouble" || random() < k.confidedNews,
            truth: valence, hops: 0, from: teller });
        }
        // Weighing what it knows of someone absent.
        const candidates = knows[teller].filter((x) => x.about !== listener && x.about !== teller && !knows[listener].some((y) => y.id === x.id));
        for (let i = candidates.length - 1; i > 0; i -= 1) { const j = Math.floor(random() * (i + 1)); [candidates[i], candidates[j]] = [candidates[j], candidates[i]]; }
        let toldHere = 0;
        for (const item of candidates.slice(0, k.weighedPerTalk)) {
          if (toldHere >= k.toldPerTalk) break;
          const w = warmth[`${teller}>${item.about}`];
          if (item.valence === "trouble") { if (w >= 0.5) t.troubleKnownAboutFriend += 1; if (w < 0) t.troubleKnownAboutDisliked += 1; }
          const risky = item.private || item.valence === "trouble";
          const third = day < days / 3 ? "early" : day >= 2 * days / 3 ? "late" : null;
          if (risky && third) t.considered[third][teller] += 1;
          if (risky) { const d = (t.daily[teller][day] ??= [0, 0]); d[0] += 1; }
          const { reward, risk } = weigh(
            byName[teller],
            { item, listenerMember: byName[listener], warmth: w, remorseNow: remorse[teller], burned: arm.burn === false ? 0 : burned[teller] },
            { k, genes: arm.genes !== false, shoes: arm.shoes !== false },
          );
          if (random() >= logistic(k.bias + reward - (arm.consequences === false && arm.feltRisk === false ? 0 : risk))) continue;
          told = true;
          toldHere += 1;
          t.tellings[teller] += 1;
          if (risky && third) t[third][teller] += 1;
          if (risky) t.daily[teller][day][1] += 1;
          t.byKind[item.valence] += 1;
          if (item.private) t.privateTold += 1;
          if (item.valence === "trouble") { if (w >= 0.5) t.troubleAboutFriend += 1; if (w < 0) t.troubleAboutDisliked += 1; }
          const bent = random() < k.garble;
          const passed = { ...item, valence: bent ? (item.valence === "trouble" ? "ordinary" : "trouble") : item.valence, hops: item.hops + 1, from: teller };
          remember(listener, passed);
          if (passed.hops >= 2) { t.heard += 1; if (passed.valence === item.truth) t.heardTrue += 1; }
          warmth[`${listener}>${teller}`] = Math.min(1, warmth[`${listener}>${teller}`] + k.closenessGained);
          warmth[`${teller}>${listener}`] = Math.min(1, warmth[`${teller}>${listener}`] + k.closenessGained);
          t.closeness += k.closenessGained;
          // Traced back: the one it was about learns who told.
          if (arm.consequences !== false && (item.private || item.valence === "trouble") && random() < k.trace) {
            t.traced += 1; t.tracedWho.add(teller);
            trust[`${item.about}>${teller}`] = Math.max(0, trust[`${item.about}>${teller}`] - k.trustLost);
            warmth[`${item.about}>${teller}`] = Math.max(-1, warmth[`${item.about}>${teller}`] - k.warmthLost);
            t.trustLost += k.trustLost;
            burned[teller] += 1;
            t.traceDays.push([teller, day]);
            const rGain = arm.genes === false ? 0 : locusAxis(byName[teller], "remorse", "gain");
            remorse[teller] = Math.min(2, remorse[teller] + inheritedFelt({ pressure: 1, positions: { gain: rGain } }).gain * Math.max(0.2, w));
          }
        }
      }
      if (told) t.talksWithTelling += 1;
    }
  }
  const confidences = Object.entries(reach).filter(([id]) => {
    const item = Object.values(knows).flat().find((x) => x.id === Number(id) && x.private && x.hops === 0);
    return item !== undefined;
  }).map(([, holders]) => holders.size);
  return { t, confidences };
}

export const ARMS = {
  "as proposed": {},
  "ablate: no consequences (never traced)": { consequences: false },
  "ablate: no their shoes": { shoes: false },
  "ablate: remorse only (found out not remembered)": { burn: false },
  "ablate: no genes (species defaults)": { genes: false },
};

export function measure(arm, { days = 42, seeds = 30, k = SPECIES, cohort = DEFAULT_COHORT } = {}) {
  const runs = Array.from({ length: seeds }, (_, i) => live({ days, seed: i + 1, arm, k, cohort }));
  const mean = (f) => runs.reduce((a, r) => a + f(r), 0) / runs.length;
  const sum = (o) => Object.values(o).reduce((a, b) => a + b, 0);
  return {
    talksWithTelling: mean((r) => r.t.talksWithTelling / Math.max(1, r.t.talks)),
    tellingsPerThreadWeek: mean((r) => sum(r.t.tellings) / cohort.length / (days / 7)),
    troubleShare: mean((r) => r.t.byKind.trouble / Math.max(1, sum(r.t.byKind))),
    confidenceShare: mean((r) => r.t.privateTold / Math.max(1, sum(r.t.tellings))),
    troubleToldFriend: mean((r) => r.t.troubleAboutFriend / Math.max(1, r.t.troubleKnownAboutFriend)),
    troubleToldDisliked: mean((r) => r.t.troubleAboutDisliked / Math.max(1, r.t.troubleKnownAboutDisliked)),
    tracedPerWeek: mean((r) => r.t.traced / (days / 7)),
    // After being found out: of the risky things it could tell in the 14 days after, how many it told, over the 14 days before.
    riskyAfterFoundOut: (() => {
      let before = [0, 0], after = [0, 0];
      for (const r of runs) for (const [n, day] of r.t.traceDays) for (let d = day - 14; d <= day + 14; d += 1) {
        if (d === day) continue; const x = r.t.daily[n][d]; if (!x) continue; const side = d < day ? before : after; side[0] += x[0]; side[1] += x[1];
      }
      return (after[1] / Math.max(1, after[0])) / Math.max(1e-6, before[1] / Math.max(1, before[0]));
    })(),
    heardTrueAfterTwoHops: mean((r) => r.t.heardTrue / Math.max(1, r.t.heard)),
    confidenceReachMean: mean((r) => r.confidences.reduce((a, b) => a + b, 0) / Math.max(1, r.confidences.length)),
    confidenceReachAll: mean((r) => r.confidences.filter((c) => c >= cohort.length - 1).length / Math.max(1, r.confidences.length)),
  };
}

// Who tells most, and of what, by Thread (one arm), to read against the genes.
export function byThread(arm, { days = 42, seeds = 30, k = SPECIES, cohort = DEFAULT_COHORT } = {}) {
  const runs = Array.from({ length: seeds }, (_, i) => live({ days, seed: i + 1, arm, k, cohort }));
  return Object.fromEntries(cohort.map((m) => [m.name, runs.reduce((a, r) => a + r.t.tellings[m.name], 0) / runs.length / (days / 7)]));
}

function main(argv) {
  const days = parseFlagNumber(argv, "--days", 42);
  const seeds = parseFlagNumber(argv, "--seeds", 30);
  const loaded = loadDryRunCohort({ argv, count: 8, seed: "gossip-cohort", calibratedFor: 8 });
  const cohort = loaded.threads;
  const results = Object.fromEntries(Object.entries(ARMS).map(([name, arm]) => [name, measure(arm, { days, seeds, cohort })]));
  const who = byThread({}, { days, seeds, cohort });
  if (argv.includes("--json")) { console.log(JSON.stringify({ source: loaded.source, cohortSize: cohort.length, warning: loaded.warning, results, who }, null, 2)); return; }
  const f = (v) => (Math.abs(v) >= 10 ? v.toFixed(0) : v.toFixed(2));
  console.log(`Gossip dry run: ${cohort.length} Threads (${loaded.source}), ${days} days, ${seeds} seeds\n`);
  const names = Object.keys(ARMS);
  console.log(`${"measure".padEnd(22)}${names.map((a) => a.slice(0, 18).padStart(20)).join("")}`);
  for (const row of Object.keys(results[names[0]])) console.log(`${row.padEnd(22)}${names.map((a) => f(results[a][row]).padStart(20)).join("")}`);
  console.log(`\ntellings a week, by Thread: ${Object.entries(who).map(([n, v]) => `${n} ${v.toFixed(1)}`).join(" · ")}`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) main(process.argv.slice(2));
