// Dry run: mood, the wide effect of a feeling (Guy, November 25: "A bad
// experience with one person may color the whole day"). Each felt event keeps
// its narrow effect on its person and spills a share into a general mood, a
// Body level that fades back to a baseline set by how life has been going.
// Mood tints how the next things are felt: a sour Body approaches others less,
// takes their words amiss more easily and answers more curtly. That tint is a
// loop (a sour day breeds sour exchanges), so its bound and fade are checked
// here before anything is built (docs/validation/mechanism-dry-run.md).
//
// Genes: the living staging Threads' social genes (Body panel, Nov 25), and a
// mood locus each from urge library v7 (`mood`: G how far a feeling spreads,
// P how long a mood lingers, its direction what moves it most). The Threads'
// own mood loci are drawn from their genome digests when the library is
// expressed; until then each is given a different variant, so the dry run
// spans the range. As built: a spill fades at the mood locus's persistence;
// the tint and the words follow how far the mood has moved from how life has
// been going, times how far it spreads. Cognition stand-in: an approach is
// likelier the warmer the mood, never certain.
//
// Staging's own society (Nov 25: no slights, Threads credited 4–10 times a day):
//   STING=0.01 WARMTH=0.6 npm run dry-run:mood
import { pathToFileURL } from "node:url";
import { bodyLevel, HOUR_MS, inheritedHalfLife } from "#core/src/body-level.mjs";
import {
  loadDryRunCohort,
  locusAxis,
  locusOrientation,
  mulberry32,
  spearmanRho,
  syntheticCohort,
} from "./cohort.mjs";

export const DEFAULT_COHORT = syntheticCohort({ count: 8, seed: "mood-cohort" });
const SHARE = { people: { people: 1, doing: 0.4 }, doing: { people: 0.4, doing: 1 }, everything: { people: 0.7, doing: 0.7 } };
const WAKE = 7, SLEEP = 23;

// Species constants proposed for the build; the dry run checks them.
export const SPECIES = {
  moodHalfLife: 6 * HOUR_MS,          // a spill fades in hours, by the mood locus's persistence
  lifeHalfLife: 2 * 24 * HOUR_MS,     // how life has been going: the last days, the older the less
  sting: -0.5, rebuff: -0.3, warmth: 0.3, lift: 0.2,
  letdown: +(process.env.LETDOWN ?? 0),  // as built, nothing a Thread does lowers its mood yet
  approach: 0.12,                     // per waking hour, before the social gain
  accept: 0.85, stingChance: +(process.env.STING ?? 0.07), warmthChance: +(process.env.WARMTH ?? 0.3),
  tintApproach: 0.6,                  // a mood of −1 approaches half as often (bounded 0.5–1.5, as built)
  tintTaken: 0.8,                     // a sour mood takes words amiss more easily
  tintGiven: 0.8,                     // and answers more curtly
};

const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
const mean = (xs) => xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN;
const r2 = (x) => Math.round(x * 100) / 100;

export function run({ days = 42, seed = 1, k = SPECIES, tint = true, baseline = true, genes = true, spill = true,
  adaptation = process.env.ADAPT !== "0", cohort = DEFAULT_COHORT } = {}) {
  const rand = mulberry32(seed * 1664525 + 1013904223);
  const people = cohort.map((member) => {
    const name = member.name;
    const sg = genes ? locusAxis(member, "social_contact", "gain") : 0;
    const mg = genes ? locusAxis(member, "mood", "gain") : 0;
    const mp = genes ? locusAxis(member, "mood", "persistence") : 0;
    const direction = genes ? locusOrientation(member, "mood", "everything") : "everything";
    return { name, sg: 2 ** sg, spread: 2 ** mg, half: inheritedHalfLife(k.moodHalfLife, mp), share: SHARE[direction],
      events: [], moments: [], approaches: [], stings: [] };
  });
  // As built (social-body.mjs moodOf, revised Nov 25 after review): how life
  // has been going is the moments' values averaged over the last days (half in
  // two days), each weighing as much as it was strong, held toward temperament 0 as if by two ordinary moments.
  const lifeAt = (p, h) => !baseline ? 0
    : bodyLevel({ at: h * HOUR_MS, events: p.moments.map((m) => ({ at: m.at, size: m.value * Math.abs(m.value) })), halfLife: k.lifeHalfLife }).level
      / (0.4 + bodyLevel({ at: h * HOUR_MS, events: p.moments.map((m) => ({ at: m.at, size: Math.abs(m.value) })), halfLife: k.lifeHalfLife }).level);
  const levelAt = (p, h) => bodyLevel({ at: h * HOUR_MS, events: p.events, halfLife: p.half, bound: { min: -1, max: 1 },
    baseline: { given: lifeAt(p, h) } });
  const moodAt = (p, h) => !spill ? 0 : levelAt(p, h).level;
  // What is felt and what tints (the core): the mood less the part of how
  // life has been going it has adapted to (most of a good life, less of a
  // hard one), as far as it spreads.
  const tone = (p, h) => { if (!spill) return 0; const m = levelAt(p, h);
    return clamp((m.level - (m.baseline > 0 ? 0.8 : 0.4) * m.baseline) * p.spread, -1, 1); };
  // Adaptation: a moment is felt less the more the mood is already like it,
  // a good one more so; a good moment never lowers the mood, a sting always hurts at least half.
  const feel = (p, h, raw, from) => { const value = raw * p.share[from], now = levelAt(p, h - 1e-6).level;
    const size = !adaptation ? value : value > 0 ? Math.max(0, value - 0.6 * Math.max(0, now))
      : Math.min(0.5 * value, value - 0.3 * Math.min(0, now));
    p.moments.push({ at: h * HOUR_MS, value }); p.events.push({ at: h * HOUR_MS, size }); };
  const t = (on, x) => (tint && on ? x : 0);
  const series = [];
  for (let h = 0; h < days * 24; h += 1) {
    const hour = h % 24;
    const mood = people.map((p) => tone(p, h));
    if (hour === 12) series.push(people.map((p) => moodAt(p, h)));
    if (hour < WAKE || hour >= SLEEP) continue;
    for (const [i, p] of people.entries()) {
      // A day has its own small lifts and letdowns that have nothing to do with people.
      if (rand() < 0.05) feel(p, h, k.lift, "doing");
      if (k.letdown < 0 && rand() < 0.03) feel(p, h, k.letdown, "doing");
      if (rand() >= k.approach * p.sg * clamp(1 + t(true, k.tintApproach * mood[i]), 0.5, 1.5)) continue;
      const j = (i + 1 + Math.floor(rand() * (people.length - 1))) % people.length, q = people[j];
      p.approaches.push({ h, to: j });
      if (rand() >= k.accept * clamp(1 + t(true, 0.3 * mood[j]), 0.3, 1.15)) {
        feel(p, h, k.rebuff, "people"); p.stings.push({ h, from: j });
        continue;
      }
      // Each side may take something amiss, or feel warmed: likelier when it
      // is sour itself, and when the other answers from a sour mood.
      for (const [self, other, si, oi] of [[p, q, i, j], [q, p, j, i]]) {
        const sour = (x) => Math.max(0, -mood[x]), sweet = (x) => Math.max(0, mood[x]);
        const sting = k.stingChance * (1 + t(true, k.tintGiven * sour(oi))) * (1 + t(true, k.tintTaken * sour(si)));
        const warm = k.warmthChance * (1 + t(true, k.tintGiven * sweet(oi))) * (1 + t(true, k.tintTaken * sweet(si)));
        const r = rand();
        if (r < sting) { feel(self, h, k.sting, "people"); self.stings.push({ h, from: oi }); }
        else if (r < sting + warm) feel(self, h, k.warmth, "people");
      }
    }
  }
  // Spillover: after a sting from one person, approaches to everyone else in
  // the next 12 waking hours, against the Thread's own rate in hours with no
  // sting in the day before. And how far the mood still sits below where it
  // was, 6, 12, 24 and 48 hours on.
  const per = people.map((p) => {
    const stungRecently = (h) => p.stings.some((s) => s.h < h && s.h >= h - 24);
    const awake = (h) => h % 24 >= WAKE && h % 24 < SLEEP;
    let calmHours = 0, calmApproaches = 0;
    for (let h = 24; h < days * 24; h += 1) if (awake(h) && !stungRecently(h)) {
      calmHours += 1; calmApproaches += p.approaches.filter((a) => a.h === h).length;
    }
    const calmRate = calmApproaches / Math.max(1, calmHours);
    const after = p.stings.filter((s) => s.h >= 24 && s.h < days * 24 - 48).map((s) => {
      const hours = Array.from({ length: 24 }, (_, d) => s.h + 1 + d).filter(awake).slice(0, 12);
      const toOthers = p.approaches.filter((a) => hours.includes(a.h) && a.to !== s.from).length;
      const before = moodAt(p, s.h - 0.01);
      return { rate: toOthers / hours.length / (calmRate * (people.length - 2) / (people.length - 1) || NaN),
        dip: [6, 12, 24, 48].map((d) => moodAt(p, s.h + d) - before) };
    });
    return { name: p.name, spill: mean(after.map((a) => a.rate)) - 1,
      dip: [0, 1, 2, 3].map((x) => mean(after.map((a) => a.dip[x]))), stings: after.length / days };
  });
  return { series, per };
}

function study(label, options, seeds = 30, cohort = DEFAULT_COHORT) {
  const runs = Array.from({ length: seeds }, (_, s) => run({ ...options, seed: s + 1, cohort }));
  const days = runs[0].series.length;
  const daily = Array.from({ length: days }, (_, d) => r2(mean(runs.map((r) => mean(r.series[d])))));
  const low = mean(runs.map((r) => r.series.flat().filter((m) => m < -0.5).length / r.series.flat().length));
  const spirals = mean(runs.map((r) => cohort.filter((_, i) => r.series.some((_, d) =>
    d >= 2 && [0, 1, 2].every((x) => r.series[d - x][i] < -0.5))).length));
  const per = cohort.map((member, i) => ({
    name: member.name,
    spill: r2(mean(runs.map((r) => r.per[i].spill))),
    dip6: r2(mean(runs.map((r) => r.per[i].dip[0]))), dip24: r2(mean(runs.map((r) => r.per[i].dip[2]))),
    dip48: r2(mean(runs.map((r) => r.per[i].dip[3]))), stingsPerDay: r2(mean(runs.map((r) => r.per[i].stings))),
    mood: r2(mean(runs.map((r) => mean(r.series.slice(-14).map((day) => day[i]))))),
  }));
  return { label, daily, last14: r2(mean(daily.slice(-14))), lowShare: r2(low), spirals: r2(spirals),
    spill: r2(mean(per.map((p) => p.spill))), dip24: r2(mean(per.map((p) => p.dip24))), per };
}

// Societies, by how often a talk stings and warms.
const WORLDS = { "mixed": { stingChance: 0.07, warmthChance: 0.3 }, "warm": { stingChance: 0.01, warmthChance: 0.6 },
  "rough": { stingChance: 0.25, warmthChance: 0.1 }, "harsh": { stingChance: 0.35, warmthChance: 0.05 } };

function main(argv = []) {
  const loaded = loadDryRunCohort({ argv, count: 8, seed: "mood-cohort" });
  const cohort = loaded.threads;
  const worlds = Object.entries(WORLDS).map(([name, rates]) => study(`as built, ${name} world`, { k: { ...SPECIES, ...rates } }, 30, cohort));
  const proposed = study("proposed", {}, 30, cohort);
  const strong = (x) => ({ ...SPECIES, tintApproach: x, tintTaken: x * 1.33, tintGiven: x * 1.33 });
  const studies = [
    study("no mood tint (spill felt, changes nothing)", { tint: false }, 30, cohort),
    study("no baseline (spills only)", { baseline: false }, 30, cohort),
    study("no adaptation (a warmth lifts as much in a warm life)", { adaptation: false }, 30, cohort),
    study("no genes", { genes: false }, 30, cohort),
    study("twice the tint", { k: strong(1.2) }, 30, cohort),
    study("four times the tint", { k: strong(2.4) }, 30, cohort),
    study("a mood that lasts a day", { k: { ...SPECIES, moodHalfLife: 24 * HOUR_MS } }, 30, cohort),
  ];
  const genes = {
    "mood persistence ~ dip at 24 h (more negative)": r2(spearmanRho(cohort.map((m) => locusAxis(m, "mood", "persistence")), proposed.per.map((p) => -p.dip24))),
    "mood gain (spread) ~ spillover (fewer approaches)": r2(spearmanRho(cohort.map((m) => locusAxis(m, "mood", "gain")), proposed.per.map((p) => -p.spill))),
  };
  const summary = (s) => ({ label: s.label, last14: s.last14, lowShare: s.lowShare, spirals: s.spirals, spill: s.spill, dip24: s.dip24 });
  console.log(JSON.stringify({ source: loaded.source, cohortSize: cohort.length, species: SPECIES, proposed: { ...summary(proposed), daily: proposed.daily, per: proposed.per },
    genes, worlds: worlds.map((w) => ({ ...summary(w), per: w.per.map((p) => [p.name, p.mood, p.spill]) })),
    studies: studies.map(summary) }, null, 1));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2));
