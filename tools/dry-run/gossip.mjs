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
// Genes: the eight living Addis Threads' loci (Dec 14 snapshot):
// social_contact and standing (the reward: closeness, being the one who
// knows), exploration of people (appetite to hear), remorse (its orientation
// names the harm it weighs: broken_faith a confidence, harshness a hurtful
// telling, exclusion talk that sets someone apart) and trust (reliability
// weighs being found unreliable). [orientation, gain, threshold, persistence].
// Who meets whom: staging's pair-hours together (Oct 22 – Dec 11).
// Cognition stand-in: in a conversation the teller weighs each thing it knows
// of someone absent; it tells with a chance rising with felt reward less felt
// risk (logistic; the bias is the one free knob, set so about half of talks
// carry something of someone absent, as people's talk does).
//
//   npm run dry-run:gossip [-- --days 42] [--seeds 30] [--json]
import { pathToFileURL } from "node:url";

export const GENES = {
  Kaleb: { contact: ["familiar_person", -0.49, 0.19], explore: ["places", 0.06], standing: ["recognition", 0.88, -0.4], trust: ["reliability", -0.3], remorse: ["harshness", 0.7, 0.9, 0.1] },
  Surafel: { contact: ["closeness", 0.3, -0.94], explore: ["places", -0.23], standing: ["belonging", 0.45, -0.33], trust: ["warmth", -0.3], remorse: ["broken_faith", -0.5, -0.88, 0.6] },
  Habiba: { contact: ["closeness", -0.14, -0.57], explore: ["ideas", -0.23], standing: ["deference", 0.95, 0.48], trust: ["familiarity", 0.58], remorse: ["broken_faith", 0.3, 0.15, 0.92] },
  Hassan: { contact: ["ambient_company", 0.94, -0.77], explore: ["people", 0.97], standing: ["deference", 0.95, 0.48], trust: ["warmth", -0.3], remorse: ["harshness", -0.25, -0.3, -0.65] },
  Bontu: { contact: ["ambient_company", 0.35, 0.26], explore: ["people", 0.97], standing: ["belonging", -0.7, -0.1], trust: ["reciprocity", 0.44], remorse: ["broken_faith", -0.5, -0.88, 0.6] },
  Kadir: { contact: ["familiar_person", 0.12, -0.1], explore: ["people", -0.92], standing: ["deference", -0.45, 0.22], trust: ["reliability", -0.3], remorse: ["harshness", -0.86, -0.15, 0.45] },
  Nathan: { contact: ["familiar_person", 0.12, -0.1], explore: ["places", 0.87], standing: ["deference", -0.45, 0.22], trust: ["warmth", -0.86], remorse: ["exclusion", 0.55, -0.6, -0.88] },
  Mikias: { contact: ["closeness", -0.14, -0.57], explore: ["people", -0.92], standing: ["deference", -0.86, -0.7], trust: ["reciprocity", 0.44], remorse: ["exclusion", -0.25, -0.3, -0.65] },
};
const NAMES = Object.keys(GENES);
// Staging pair-hours together, Oct 22 – Dec 11 (Dec 14 snapshot).
export const PAIR_HOURS = {
  "Hassan-Mikias": 154.5, "Bontu-Kaleb": 147.8, "Bontu-Hassan": 139.2, "Hassan-Kaleb": 138.3, "Habiba-Hassan": 131, "Habiba-Kadir": 126.9,
  "Bontu-Habiba": 124.5, "Habiba-Surafel": 123.8, "Nathan-Surafel": 121.6, "Kaleb-Mikias": 120.6, "Habiba-Kaleb": 115.5, "Bontu-Mikias": 113.2,
  "Hassan-Kadir": 109.6, "Kaleb-Surafel": 109.3, "Habiba-Mikias": 108.7, "Hassan-Surafel": 103.8, "Bontu-Surafel": 102.3, "Habiba-Nathan": 97.7,
  "Mikias-Surafel": 91.8, "Bontu-Kadir": 88.9, "Kadir-Kaleb": 87.7, "Mikias-Nathan": 84.8, "Kadir-Surafel": 80.2, "Hassan-Nathan": 77.3,
  "Kadir-Mikias": 77.2, "Bontu-Nathan": 71.3, "Kadir-Nathan": 70.5, "Kaleb-Nathan": 65.9,
};
const pairKey = (a, b) => [a, b].sort().join("-");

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
  remorseHalfLifeDays: 7,      // a remorse lasts, by persistence (2^P octaves)
  burn: 1.5, burnHalfLifeDays: 30,   // having been found out: weighs on later tellings, fading over weeks by persistence
  garble: 0.12,                // chance a retelling bends what happened
  dislikedPairs: 3,            // pairs who dislike each other (stand-in; staging shows little friction)
};

function seeded(seed) {
  let s = seed >>> 0 || 1;
  return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return (s >>> 0) / 4_294_967_296; };
}
const felt = (pressure, gain, threshold = 0) => (pressure * 2 ** gain >= 0.05 * 2 ** (-2 * threshold) ? pressure * 2 ** gain : 0);
const logistic = (x) => 1 / (1 + Math.exp(-x));

// What one telling is worth to this Body, and what it costs it, as felt.
export function weigh(name, { item, about, listener, warmth, remorseNow, burned = 0 }, { k = SPECIES, genes = true, shoes = true } = {}) {
  const g = genes ? GENES[name] : { contact: ["", 0, 0], explore: ["", 0], standing: ["", 0, 0], trust: ["", 0], remorse: ["", 0, 0, 0] };
  const L = genes ? GENES[listener] : g;
  const [cOrient, cGain, cT] = g.contact;
  const [sOrient, sGain, sT] = g.standing;
  const closenessPull = felt(k.reward.closeness, cGain, cT) * (cOrient === "closeness" || cOrient === "familiar_person" ? 1.2 : 1);
  const knowingPull = sOrient === "recognition" ? felt(k.reward.recognition, sGain, sT)
    : sOrient === "belonging" ? felt(k.reward.belonging, sGain, sT) : 0;
  const appetite = L.explore[0] === "people" ? k.reward.appetite * 2 ** L.explore[1] : 0;
  const reward = closenessPull + knowingPull + appetite;
  const [rOrient, rGain, rT] = g.remorse;
  const harm = (item.private ? 1 : 0) + (item.valence === "trouble" ? 1 : 0);
  const weighs = (rOrient === "broken_faith" && item.private) || (rOrient === "harshness" && item.valence === "trouble")
    || (rOrient === "exclusion" && item.valence === "trouble");
  const own = weighs ? felt(rOrient === "broken_faith" ? k.risk.confidence : rOrient === "harshness" ? k.risk.hurtful : k.risk.apart, rGain, rT) : 0;
  // Their shoes: how it would land on them, felt as much as one cares for them.
  const landing = shoes && harm > 0 ? k.risk.shoes * Math.max(0, warmth) * harm : 0;
  // Being found out: weighed by a Body that prizes being reliable, and more
  // after it has been found out before (lived, fading over weeks).
  const traced = harm > 0 ? k.risk.traced * (g.trust[0] === "reliability" ? 2 ** g.trust[1] : 0.5) * (1 + k.burn * burned) : 0;
  return { reward, risk: own + landing + traced + remorseNow * harm };
}

export function live({ days = 42, seed = 1, arm = {}, k = SPECIES }) {
  const random = seeded(seed);
  const maxHours = Math.max(...Object.values(PAIR_HOURS));
  const warmth = {}, trust = {};
  for (const a of NAMES) for (const b of NAMES) if (a !== b) {
    warmth[`${a}>${b}`] = 0.2 + 0.6 * PAIR_HOURS[pairKey(a, b)] / maxHours;
    trust[`${a}>${b}`] = 0.5 + 0.4 * PAIR_HOURS[pairKey(a, b)] / maxHours;
  }
  const pairs = Object.keys(PAIR_HOURS);
  for (let i = 0; i < k.dislikedPairs; i += 1) {
    const [a, b] = pairs[Math.floor(random() * pairs.length)].split("-");
    warmth[`${a}>${b}`] = -0.3; warmth[`${b}>${a}`] = -0.3;
  }
  const knows = Object.fromEntries(NAMES.map((n) => [n, []]));    // {id, about, valence, private, truth, hops, from}
  const remorse = Object.fromEntries(NAMES.map((n) => [n, 0]));
  const burned = Object.fromEntries(NAMES.map((n) => [n, 0]));
  let nextId = 0;
  const reach = {};                                                // item id → Threads who hold it (beyond its subject)
  const t = { talks: 0, talksWithTelling: 0, tellings: Object.fromEntries(NAMES.map((n) => [n, 0])), byKind: { good: 0, ordinary: 0, trouble: 0 },
    privateTold: 0, troubleAboutFriend: 0, troubleAboutDisliked: 0, troubleKnownAboutFriend: 0, troubleKnownAboutDisliked: 0,
    traced: 0, trustLost: 0, early: Object.fromEntries(NAMES.map((n) => [n, 0])), late: Object.fromEntries(NAMES.map((n) => [n, 0])),
    considered: { early: Object.fromEntries(NAMES.map((n) => [n, 0])), late: Object.fromEntries(NAMES.map((n) => [n, 0])) },
    daily: Object.fromEntries(NAMES.map((n) => [n, {}])), traceDays: [],
    tracedWho: new Set(), heardTrue: 0, heard: 0, closeness: 0 };
  const remember = (n, item) => { if (!knows[n].some((x) => x.id === item.id)) knows[n].push(item); (reach[item.id] ??= new Set()).add(n); };
  for (let day = 0; day < days; day += 1) {
    for (const n of NAMES) {
      const P = arm.genes === false ? 0 : GENES[n].remorse[3];
      remorse[n] *= 2 ** (-1 / (k.remorseHalfLifeDays * 2 ** P));
      burned[n] *= 2 ** (-1 / (k.burnHalfLifeDays * 2 ** P));
    }
    // Seen in public: something about another, ordinary or good mostly.
    for (const n of NAMES) if (random() < k.witness) {
      const about = NAMES.filter((m) => m !== n)[Math.floor(random() * 7)];
      const valence = random() < 0.15 ? "trouble" : random() < 0.5 ? "good" : "ordinary";
      remember(n, { id: nextId++, about, valence, private: false, truth: valence, hops: 0 });
    }
    for (const key of pairs) {
      if (random() >= k.talkPerPairDay * PAIR_HOURS[key] / maxHours) continue;
      const [a, b] = key.split("-");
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
          const { reward, risk } = weigh(teller, { item, about: item.about, listener, warmth: w, remorseNow: remorse[teller], burned: arm.burn === false ? 0 : burned[teller] },
            { k, genes: arm.genes !== false, shoes: arm.shoes !== false });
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
            remorse[teller] = Math.min(2, remorse[teller] + 2 ** (arm.genes === false ? 0 : GENES[teller].remorse[1]) * Math.max(0.2, w));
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

export function measure(arm, { days = 42, seeds = 30, k = SPECIES } = {}) {
  const runs = Array.from({ length: seeds }, (_, i) => live({ days, seed: i + 1, arm, k }));
  const mean = (f) => runs.reduce((a, r) => a + f(r), 0) / runs.length;
  const sum = (o) => Object.values(o).reduce((a, b) => a + b, 0);
  return {
    talksWithTelling: mean((r) => r.t.talksWithTelling / Math.max(1, r.t.talks)),
    tellingsPerThreadWeek: mean((r) => sum(r.t.tellings) / NAMES.length / (days / 7)),
    troubleShare: mean((r) => r.t.byKind.trouble / Math.max(1, sum(r.t.byKind))),
    confidenceShare: mean((r) => r.t.privateTold / Math.max(1, sum(r.t.tellings))),
    troubleToldFriend: mean((r) => r.t.troubleAboutFriend / Math.max(1, r.t.troubleKnownAboutFriend)),
    troubleToldDisliked: mean((r) => r.t.troubleAboutDisliked / Math.max(1, r.t.troubleKnownAboutDisliked)),
    tracedPerWeek: mean((r) => r.t.traced / (days / 7)),
    // After being found out: of the risky things it could tell in the 14 days after, how many it told, over the 14 days before.
    riskyAfterFoundOut: (() => { let before = [0, 0], after = [0, 0];
      for (const r of runs) for (const [n, day] of r.t.traceDays) for (let d = day - 14; d <= day + 14; d += 1) {
        if (d === day) continue; const x = r.t.daily[n][d]; if (!x) continue; const side = d < day ? before : after; side[0] += x[0]; side[1] += x[1]; }
      return (after[1] / Math.max(1, after[0])) / Math.max(1e-6, before[1] / Math.max(1, before[0])); })(),
    heardTrueAfterTwoHops: mean((r) => r.t.heardTrue / Math.max(1, r.t.heard)),
    confidenceReachMean: mean((r) => r.confidences.reduce((a, b) => a + b, 0) / Math.max(1, r.confidences.length)),
    confidenceReachAll: mean((r) => r.confidences.filter((c) => c >= NAMES.length - 1).length / Math.max(1, r.confidences.length)),
  };
}

// Who tells most, and of what, by Thread (one arm), to read against the genes.
export function byThread(arm, { days = 42, seeds = 30, k = SPECIES } = {}) {
  const runs = Array.from({ length: seeds }, (_, i) => live({ days, seed: i + 1, arm, k }));
  return Object.fromEntries(NAMES.map((n) => [n, runs.reduce((a, r) => a + r.t.tellings[n], 0) / runs.length / (days / 7)]));
}

function main(argv) {
  const get = (name, fallback) => { const i = argv.indexOf(name); return i >= 0 ? Number(argv[i + 1]) : fallback; };
  const days = get("--days", 42), seeds = get("--seeds", 30);
  const results = Object.fromEntries(Object.entries(ARMS).map(([name, arm]) => [name, measure(arm, { days, seeds })]));
  const who = byThread({}, { days, seeds });
  if (argv.includes("--json")) { console.log(JSON.stringify({ results, who }, null, 2)); return; }
  const f = (v) => (Math.abs(v) >= 10 ? v.toFixed(0) : v.toFixed(2));
  console.log(`Gossip dry run: 8 living Threads' genes, staging's pairs, ${days} days, ${seeds} seeds\n`);
  const names = Object.keys(ARMS);
  console.log(`${"measure".padEnd(22)}${names.map((a) => a.slice(0, 18).padStart(20)).join("")}`);
  for (const row of Object.keys(results[names[0]])) console.log(`${row.padEnd(22)}${names.map((a) => f(results[a][row]).padStart(20)).join("")}`);
  console.log(`\ntellings a week, by Thread: ${Object.entries(who).map(([n, v]) => `${n} ${v.toFixed(1)}`).join(" · ")}`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) main(process.argv.slice(2));
