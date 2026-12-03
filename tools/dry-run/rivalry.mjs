// Dry run: rivalry and mutual regard in the social Body (ADR-0037 extension,
// Guy, December 3: "Agreement is a proxy to respect, but does not override
// social tension and forces. If two Threads both think themselves superior,
// even agreement would not save them from friction. If both think themselves
// inferior, they should feel good about each other, so even disagreement
// would not harm that.")
//
// Staging (Nov 19 – Dec 3): the eight living Threads perceived 382 acts of
// credit, 409 ordinary, 48 giving way, 58 asking advice, and not one held
// ground, correction or talking over. Agreement is read as credit, credit
// lifts the one credited, so everyone feels valued above what they expect
// ("People value you more than you expected", 125 of 266 live turns) and no
// one contests anything: 2 of 87 spoken turns gave friction (Sol rehearsal).
//
// Proposed, checked here before any build:
//   1. Agreement alone reads `ordinary` (lift 0); `credited` only when merit
//      is attributed (a narrowing like asked_advice's, Nov 11).
//   2. Rivalry, per person: where the Thread holds them (held, C3b) below how
//      they carry themselves toward it (treated). Today that gap is pooled
//      over everyone into frustration; here it is also felt toward the one
//      person: "They carry themselves as if above you." Only being deferred to
//      discharges it, never agreement. Its mirror, holding someone above how
//      they carry themselves, is regard that a correction does not dent.
//   3. Rivalry is answered as the Body inherited (provocation, C4): confront
//      (hold ground, correct), withdraw (end the talk, seek them less),
//      appease (give way), deflect (let it pass).
//
// Genes: the eight living Threads' standing and provocation loci (snapshot of
// Dec 3, 01:14 UTC). Body levels: the core's bodyLevel (status tracks as in
// social-body.mjs C3b). Cognition stand-in: each heard turn's act is drawn
// from staging's own mix of acts, reweighted by what the speaker feels toward
// the listener (softmax, VOICE weight: how much the live-turn voice acts on a
// felt pull; on staging today it is near zero, and probing it comes after).
// World stand-in: conversations per pair at staging's rate (19 of 28 pairs,
// 1 to 11 a week), about five heard turns each.
//
//   npm run dry-run:rivalry [-- --days 21] [--seeds 30] [--voice 1]
//   (environment: DISAGREEMENT=0.05 adds disagreement about the matter itself;
//    AGREEMENT_SHARE, RIVALRY_SCALE sweep the proposal's two free constants)
import { pathToFileURL } from "node:url";
import { bodyLevel } from "#core/src/body-level.mjs";

// [orientation, gain, feltThreshold, persistence, selfRegard, stubbornness] on
// standing; [orientation, gain, feltThreshold] on provocation (Dec 3 snapshot).
export const GENES = {
  Kadir: { standing: ["deference", -0.45, 0.22, -0.6, -0.3, -0.3], provocation: ["appease", 0.5, -0.62] },
  Hassan: { standing: ["deference", 0.95, 0.48, -0.25, 0.88, -0.65], provocation: ["appease", -0.35, 0.3] },
  Nathan: { standing: ["deference", -0.45, 0.22, -0.6, -0.3, -0.3], provocation: ["appease", -0.35, 0.3] },
  Mikias: { standing: ["deference", -0.86, -0.7, 0.88, 0.15, 0.45], provocation: ["confront", -0.4, 0.6] },
  Surafel: { standing: ["belonging", 0.45, -0.33, -0.7, -0.1, 0.62], provocation: ["confront", -0.35, 0.3] },
  Kaleb: { standing: ["recognition", 0.88, -0.4, 0.3, 0.5, 0.86], provocation: ["withdraw", 0.55, 0.15] },
  Habiba: { standing: ["deference", 0.95, 0.48, -0.25, 0.88, -0.65], provocation: ["confront", 0.92, -0.85] },
  Bontu: { standing: ["belonging", -0.7, -0.1, 0.62, 0.15, -0.9], provocation: ["confront", 0.92, -0.85] },
};
const NAMES = Object.keys(GENES);

// social-body.mjs (C3b): each act lifts its actor above the other (+) or the
// other above its actor (−); treated moves a fifth of the way toward each
// act's lift, twice for the act this Body's standing orientation cares about.
const LIFT = { talked_over: 1, corrected: 0.5, held_ground: 0.5, ordinary: 0, gave_way: -1, credited: -0.5, asked_advice: -0.5 };
const BEARS_ON = { talked_over: "deference", held_ground: "deference", gave_way: "deference", corrected: "competence",
  asked_advice: "competence", credited: "recognition" };
const LEARNING = 0.2, SELF_VIEW = 0.4, REVISED_SPECIES = 0.5, REVISED_RANGE = 0.4;
const FRICTION = new Set(["talked_over", "corrected", "held_ground"]);
// The core's felt threshold (species 0.05, two octaves by position).
const felt = (pressure, gain, threshold) => pressure * 2 ** gain >= 0.05 * 2 ** (-2 * threshold);

// What a heard turn did, as staging's Threads perceived it (Nov 19 – Dec 3),
// with a little friction the dry run lets exist (staging's voice gives none).
const STAGING_MIX = { credited: 382, ordinary: 409, gave_way: 48, asked_advice: 58, held_ground: 4, corrected: 4 };
// Stances, and staging's odds of each when nothing is felt.
const STANCE_OF = { held_ground: "contest", corrected: "contest", talked_over: "contest", gave_way: "defer",
  credited: "along", ordinary: "along", asked_advice: "along" };
const STANCE = { contest: 8 / 905, defer: 48 / 905, along: 849 / 905 };
export const SPECIES = {
  // Share of what is read as `credited` today that is agreement only: under the
  // narrowing it reads `ordinary` (sweepable; the rest attributes merit).
  agreementShare: +(process.env.AGREEMENT_SHARE ?? 0.75),
  // Conversations a pair has a day, and heard turns in each (staging).
  pairRate: [0.0, 0.14, 0.29, 0.43, 0.57, 0.71, 0.86, 1.0, 1.14, 1.29, 1.43, 1.57],
  turns: 5,
  temperature: 0.5,
  // How much it matters that someone carries themselves above where one holds
  // them (the per-person gap, before inherited gain).
  rivalryScale: +(process.env.RIVALRY_SCALE ?? 1),
  // Disagreement about the matter itself, between people who see it
  // differently (staging: none; it needs different knowledge, not status).
  disagreement: +(process.env.DISAGREEMENT ?? 0),
};

function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32); }
const mean = (xs) => xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN;
const r2 = (x) => Math.round(x * 100) / 100;
function draw(rand, weights) {
  const total = Object.values(weights).reduce((a, b) => a + b, 0);
  let x = rand() * total;
  for (const [key, w] of Object.entries(weights)) if ((x -= w) < 0) return key;
  return Object.keys(weights)[0];
}

// One Body's view of one person (C3b): treated from their acts toward it,
// held from its self-view revised by treated as far as stubbornness allows.
function status(acts, g) {
  const [orientation, , , , selfRegard, stubbornness] = g.standing;
  const treated = bodyLevel({ at: Infinity, baseline: { track: { start: 0 } },
    events: acts.map((act, i) => ({ at: i, value: LIFT[act], rate: LEARNING * (BEARS_ON[act] === orientation ? 2 : 1) })) }).baseline;
  const revised = REVISED_SPECIES - REVISED_RANGE * stubbornness;
  const held = (1 - revised) * (-SELF_VIEW * selfRegard) + revised * treated;
  return { treated, held };
}

// What the speaker feels toward the listener: rivalry when it holds them
// below how they carry themselves, regard when it holds them above it; each
// felt by its standing gain and threshold.
export function feltToward(acts, g, { perPerson = true, k = SPECIES } = {}) {
  const { treated, held } = status(acts, g);
  const [, gain, threshold] = g.standing;
  const gap = k.rivalryScale * (treated - held);
  return { treated, held,
    rivalry: perPerson && gap > 0 && felt(gap, gain, threshold) ? gap * 2 ** gain : 0,
    regard: perPerson && gap < 0 && felt(-gap, gain, threshold) ? -gap * 2 ** gain : 0 };
}

export function run({ days = 21, seed = 1, k = SPECIES, voice = 1, narrowed = true, perPerson = true, stubborn = true,
  provocation = true } = {}) {
  const rand = rng(seed);
  const genes = Object.fromEntries(NAMES.map((n) => [n, stubborn ? GENES[n]
    : { ...GENES[n], standing: [...GENES[n].standing.slice(0, 5), 0] }]));
  // Acts each perceived from each, oldest first; pairs meet at staging's rates.
  const heard = Object.fromEntries(NAMES.map((a) => [a, Object.fromEntries(NAMES.filter((b) => b !== a).map((b) => [b, []]))]));
  const pairs = NAMES.flatMap((a, i) => NAMES.slice(i + 1).map((b) => [a, b]));
  const rate = new Map(pairs.map((pair) => [pair.join("|"), k.pairRate[Math.floor(rand() * k.pairRate.length)]]));
  const log = [], talks = new Map();
  const base = { ...STAGING_MIX };
  if (narrowed) { base.ordinary += base.credited * k.agreementShare; base.credited *= 1 - k.agreementShare; }
  for (let day = 0; day < days; day += 1) {
    for (const [a, b] of pairs) {
      // Seeking someone out: a withdrawing Body in rivalry seeks them less.
      const seek = (x, y) => { const f = feltToward(heard[x][y], genes[x], { perPerson, k });
        return provocation && genes[x].provocation[0] === "withdraw" && f.rivalry > 0 ? 1 - Math.min(0.8, f.rivalry) : 1; };
      const times = Math.floor(rate.get(`${a}|${b}`) * seek(a, b) * seek(b, a) + rand());
      if (day >= 7) talks.set(`${a}|${b}`, (talks.get(`${a}|${b}`) ?? 0) + times);
      for (let t = 0; t < times; t += 1) {
        let speaker = rand() < 0.5 ? a : b;
        for (let turn = 0; turn < k.turns; turn += 1) {
          const listener = speaker === a ? b : a, g = genes[speaker];
          const f = feltToward(heard[speaker][listener], g, { perPerson, k });
          // The voice takes a stance as the Body answers what it feels toward
          // this person (softmax over pulls, at staging's own odds when
          // nothing is felt), then an act of that stance in staging's mix.
          const answer = !provocation ? "confront" : g.provocation[0];
          const contest = answer === "confront" ? f.rivalry : answer === "deflect" ? 0.2 * f.rivalry : 0;
          const defer = (answer === "appease" ? f.rivalry : 0) + f.regard;
          const stance = draw(rand, { contest: (STANCE.contest + k.disagreement) * Math.exp(voice * contest / k.temperature),
            defer: STANCE.defer * Math.exp(voice * defer / k.temperature), along: STANCE.along });
          const act = draw(rand, Object.fromEntries(Object.entries(base).filter(([act]) => STANCE_OF[act] === stance)));
          heard[listener][speaker].push(act);
          log.push({ day, speaker, listener, act, rivalry: f.rivalry, regard: f.regard });
          // A withdrawing Body in rivalry ends the talk.
          if (provocation && answer === "withdraw" && f.rivalry > 0 && rand() < f.rivalry) break;
          speaker = listener;
        }
      }
    }
  }
  const final = Object.fromEntries(NAMES.map((a) => [a, Object.fromEntries(NAMES.filter((b) => b !== a)
    .map((b) => [b, feltToward(heard[a][b], genes[a], { perPerson, k })]))]));
  return { log, final, pairs, talks, rate };
}

// Spearman's ρ.
function rho(xs, ys) {
  const rank = (v) => { const s = v.map((x, i) => [x, i]).sort((a, b) => a[0] - b[0]); const r = []; s.forEach(([, i], j) => { r[i] = j; }); return r; };
  const a = rank(xs), b = rank(ys), ma = mean(a), mb = mean(b);
  const num = a.reduce((s, x, i) => s + (x - ma) * (b[i] - mb), 0);
  const den = Math.sqrt(a.reduce((s, x) => s + (x - ma) ** 2, 0) * b.reduce((s, x) => s + (x - mb) ** 2, 0));
  return den === 0 ? 0 : num / den;
}

// Week 2 onward, averaged over seeds.
export function measure(options, seeds) {
  const friction = [], rivalPairs = [], regardPairs = [], perThread = Object.fromEntries(NAMES.map((n) => [n, { friction: [], rivalry: [], gaveWay: [] }]));
  const pairRivalry = new Map(), rivalTalks = [], otherTalks = [];
  for (let seed = 1; seed <= seeds; seed += 1) {
    const { log, final, pairs, talks, rate } = run({ ...options, seed });
    // Talks a rival pair kept up, against what its rate would give.
    for (const [a, b] of pairs) {
      const expected = rate.get(`${a}|${b}`) * ((options.days ?? 21) - 7);
      if (expected === 0) continue;
      (final[a][b].rivalry > 0 && final[b][a].rivalry > 0 ? rivalTalks : otherTalks).push((talks.get(`${a}|${b}`) ?? 0) / expected);
    }
    const settled = log.filter((x) => x.day >= 7);
    friction.push(settled.filter((x) => FRICTION.has(x.act)).length / Math.max(1, settled.length));
    rivalPairs.push(pairs.filter(([a, b]) => final[a][b].rivalry > 0 && final[b][a].rivalry > 0).length);
    regardPairs.push(pairs.filter(([a, b]) => final[a][b].regard > 0 && final[b][a].regard > 0).length);
    for (const [a, b] of pairs) {
      const key = `${a}–${b}`;
      if (!pairRivalry.has(key)) pairRivalry.set(key, []);
      pairRivalry.get(key).push(Math.min(final[a][b].rivalry, final[b][a].rivalry));
    }
    for (const n of NAMES) {
      const mine = settled.filter((x) => x.speaker === n);
      perThread[n].friction.push(mine.filter((x) => FRICTION.has(x.act)).length / Math.max(1, mine.length));
      perThread[n].gaveWay.push(mine.filter((x) => x.act === "gave_way").length / Math.max(1, mine.length));
      perThread[n].rivalry.push(mean(NAMES.filter((m) => m !== n).map((m) => final[n][m].rivalry)));
    }
  }
  return { friction: mean(friction), rivalPairs: mean(rivalPairs), regardPairs: mean(regardPairs),
    rivalTalks: mean(rivalTalks), otherTalks: mean(otherTalks),
    pairRivalry: Object.fromEntries([...pairRivalry].map(([key, v]) => [key, mean(v)])),
    perThread: Object.fromEntries(Object.entries(perThread).map(([n, m]) => [n, Object.fromEntries(Object.entries(m).map(([key, v]) => [key, mean(v)]))])) };
}

function args(argv) {
  const o = { days: 21, seeds: 30, voice: 1 };
  for (let i = 0; i < argv.length; i += 1) {
    const [name, inline] = argv[i].split("=", 2), value = inline ?? argv[++i];
    if (name === "--days") o.days = Number(value); else if (name === "--seeds") o.seeds = Number(value);
    else if (name === "--voice") o.voice = Number(value); else throw new Error(`unknown option ${name}`);
  }
  return o;
}

function report({ days, seeds, voice }) {
  const m = measure({ days, voice }, seeds);
  const pct = (x) => `${(100 * x).toFixed(1)}%`;
  console.log(`\nRivalry dry run · ${days} days × ${seeds} seeds · voice weight ${voice} · week 2 onward`);
  console.log("Thread    standing (G T P self stub)            provocation   friction given  gave way   rivalry felt");
  for (const n of NAMES) {
    const g = GENES[n], t = m.perThread[n];
    console.log(`${n.padEnd(9)} ${`${g.standing[0]} ${g.standing.slice(1).join(" ")}`.padEnd(38)} ${g.provocation[0].padEnd(12)}  `
      + `${pct(t.friction).padStart(6)}          ${pct(t.gaveWay).padStart(6)}    ${r2(t.rivalry).toFixed(2)}`);
  }
  const top = Object.entries(m.pairRivalry).sort((a, b) => b[1] - a[1]).slice(0, 6);
  console.log(`  mutual rivalries (both feel it) per seed: ${r2(m.rivalPairs)} of 28 · mutual regard: ${r2(m.regardPairs)} of 28`);
  console.log(`  strongest mutual rivalries: ${top.map(([key, v]) => `${key} ${r2(v)}`).join(" · ")}`);
  console.log(`  talks kept up (share of the pair's usual rate): rival pairs ${r2(m.rivalTalks)} · other pairs ${r2(m.otherTalks)}`);
  const self = NAMES.map((n) => GENES[n].standing[4]);
  const rivalry = NAMES.map((n) => m.perThread[n].rivalry);
  const confront = NAMES.filter((n) => GENES[n].provocation[0] === "confront"), appease = NAMES.filter((n) => GENES[n].provocation[0] === "appease");
  const pairSelf = Object.keys(m.pairRivalry).map((key) => { const [a, b] = key.split("–"); return Math.min(GENES[a].standing[4], GENES[b].standing[4]); });
  const checks = [
    ["friction in heard turns within 5–20% (G4.1 band)", m.friction >= 0.05 && m.friction <= 0.2, pct(m.friction)],
    ["no runaway: mutual deference stays a minority (≤ 14 of 28 pairs)", m.regardPairs <= 14, r2(m.regardPairs)],
    ["some mutual rivalries, not everyone (1–8 of 28 pairs)", m.rivalPairs >= 1 && m.rivalPairs <= 8, r2(m.rivalPairs)],
    ["genes: rivalry felt rises with self-regard (ρ > 0.3)", rho(self, rivalry) > 0.3, `ρ ${r2(rho(self, rivalry))}`],
    ["genes: a pair's rivalry rises with its lower self-regard (ρ > 0.3)", rho(pairSelf, Object.values(m.pairRivalry)) > 0.3,
      `ρ ${r2(rho(pairSelf, Object.values(m.pairRivalry)))}`],
    // Stubbornness only keeps a high self-view from being revised away: among
    // Bodies that hold themselves high, the most stubborn feels most rivalry.
    ["genes: among high self-regard (≥ 0.5), the most stubborn feels most rivalry",
      (() => { const high = NAMES.filter((n) => GENES[n].standing[4] >= 0.5).sort((a, b) => GENES[b].standing[5] - GENES[a].standing[5]);
        return high.length > 1 && high.every((n) => m.perThread[high[0]].rivalry >= m.perThread[n].rivalry); })(),
      NAMES.filter((n) => GENES[n].standing[4] >= 0.5).map((n) => `${n} stub ${GENES[n].standing[5]} → ${r2(m.perThread[n].rivalry)}`).join(", ")],
    ["those who hold each other above stay out of rivalry (no mutual rivalry in a pair below 0.5 self-regard)",
      Object.entries(m.pairRivalry).every(([key, v]) => { const [a, b] = key.split("–"); return Math.min(GENES[a].standing[4], GENES[b].standing[4]) >= 0.5 || v < 0.05; }),
      Object.entries(m.pairRivalry).filter(([key, v]) => { const [a, b] = key.split("–"); return Math.min(GENES[a].standing[4], GENES[b].standing[4]) < 0.5 && v >= 0.05; }).map(([key]) => key).join(", ") || "none"],
    ["genes: confronting Bodies give more friction than appeasing ones", mean(confront.map((n) => m.perThread[n].friction)) > mean(appease.map((n) => m.perThread[n].friction)),
      `${pct(mean(confront.map((n) => m.perThread[n].friction)))} vs ${pct(mean(appease.map((n) => m.perThread[n].friction)))}`],
  ];
  console.log("");
  for (const [what, ok, detail] of checks) console.log(`${ok ? "pass" : "FAIL"}  ${what} · ${detail}`);
  return m;
}

function ablations({ days, seeds, voice }) {
  console.log(`\nAblations (friction in heard turns · mutual rivalries · mutual regard, of 28)`);
  for (const [label, opts] of [["as proposed", {}], ["agreement still read as credit (today)", { narrowed: false }],
    ["no per-person rivalry (pooled only, today)", { perPerson: false }], ["no stubbornness (everyone revises halfway)", { stubborn: false }],
    ["every Body confronts (no provocation answer)", { provocation: false }], ["voice ignores the Body (staging today)", { voice: 0 }],
    ["voice weight 0.5", { voice: 0.5 }], ["voice weight 2", { voice: 2 }]]) {
    const m = measure({ days, voice, ...opts }, seeds);
    console.log(`  ${label.padEnd(46)} ${(100 * m.friction).toFixed(1).padStart(5)}%  ${r2(m.rivalPairs).toFixed(2).padStart(5)}  ${r2(m.regardPairs).toFixed(2).padStart(5)}`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const o = args(process.argv.slice(2));
  report(o);
  ablations(o);
}
