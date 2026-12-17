// Role in Fibre: $0 dry run of venues with a life of their own: programs at their hours, what they teach, the tellings that follow, and Thread-to-Thread co-presence.
// Guy, Dec 14: "More venues means less thread-to-thread encounters, so let's
// make sure we have the world events that happen in the venue to generate
// meaningful experiences (even if no other Threads are there; how?)".
// Cohort: universal across any Thread population (`tools/dry-run/cohort.mjs`):
// pass `--snapshot <world.sqlite>` for real living Threads, or run offline
// over a deterministic synthetic birth cohort.
//
//   npm run dry-run:venue-life [-- --days 28] [--seeds 30] [--snapshot <world.sqlite>] [--count 8] [--json]
//   HABIT=8 EXPLORE=0 PROGRAM=6 npm run dry-run:venue-life
import { pathToFileURL } from "node:url";
import {
  loadDryRunCohort,
  locusAxis,
  locusOrientation,
  mulberry32,
  parseFlagNumber,
  spearmanRho,
  syntheticCohort,
} from "./cohort.mjs";

export const DEFAULT_COHORT = syntheticCohort({ count: 8, seed: "venue-life-cohort" });

// Anonymized urban daytime public-hour profiles (UTC+3 local hours, zero overnight),
// assigned cyclically to any cohort member.
export const DIURNAL_PROFILES = Object.freeze([
  Object.freeze({ days: 48, byHour: [0, 0, 0, 0, 0.8, 1, 0.3, 1.5, 17.3, 41, 43.3, 68.3, 36.5, 21, 31.3, 40.3, 31.8, 30.5, 25.3, 17.5, 4, 1.3, 1, 0], places: { abrehot: 263, unity: 54.1, tomoca: 2.3 } }),
  Object.freeze({ days: 43, byHour: [0, 0, 0, 0, 0, 0, 0, 2.5, 6.3, 25.5, 55, 43.5, 34.8, 33.5, 21.5, 22.5, 12.8, 7.5, 25.3, 27.3, 14.3, 0.3, 0, 0], places: { abrehot: 168.9, unity: 105 } }),
  Object.freeze({ days: 35, byHour: [0, 0, 0, 0, 0, 0, 0, 0.5, 1, 15.3, 32, 34.3, 34, 30.8, 15.5, 6.5, 1.5, 2, 23.3, 26, 19.8, 2.5, 0, 0], places: { abrehot: 214.5, unity: 15.4 } }),
  Object.freeze({ days: 36, byHour: [0, 0, 0, 0, 0, 0, 0, 9, 24.3, 37.5, 46.8, 39, 26.8, 27, 27.8, 26.5, 17.5, 13.5, 10.8, 7, 2.8, 0, 0, 0], places: { abrehot: 185.9, unity: 77.8 } }),
  Object.freeze({ days: 35, byHour: [0, 0, 0, 0, 0, 0, 0, 1, 10.3, 23.3, 28.3, 28.5, 28.3, 20.3, 21.8, 14.5, 17.8, 21.3, 23.3, 19.5, 3.8, 0, 0, 0], places: { abrehot: 199.7, unity: 42.3, entoto: 2 } }),
  Object.freeze({ days: 35, byHour: [0, 0, 0, 0, 0, 0, 0, 0, 0.5, 2.3, 32.8, 42.5, 30, 26.5, 24.3, 17, 14.3, 10.3, 17.3, 17.3, 11.8, 1.5, 0, 0], places: { abrehot: 151.3, unity: 42.8, entoto: 1.8 } }),
  Object.freeze({ days: 34, byHour: [0, 0, 0, 0, 0, 0, 0, 0, 7.3, 11.5, 31.3, 31.8, 28, 21.5, 15.8, 10.8, 7.5, 9.8, 26.5, 24.8, 14.8, 2.3, 0, 0], places: { abrehot: 123, unity: 78, entoto: 20 } }),
  Object.freeze({ days: 34, byHour: [0, 0, 0, 0, 0, 0, 0.8, 1.8, 17.5, 32.8, 29.5, 30, 24, 20.8, 22.8, 23.8, 15.5, 8.8, 7.5, 4.5, 0, 0, 0, 0], places: { abrehot: 147.2, unity: 67.8 } }),
]);

export const STAGING_PAIR_HOURS_PER_DAY = 80;

export const PLACES = {
  abrehot: { listed: true, loud: 0.2, crowd: 0.5, program: null },
  unity: { listed: true, loud: 0.4, crowd: 0.5,
    program: { days: [2, 3, 4, 5, 6, 0], hours: [10, 14], teaches: "the palace grounds' history (guided walk)", people: "guide", addressed: true } },
  entoto: { listed: true, loud: 0.15, crowd: 0.3,
    program: { days: [0, 6], hours: [7, 10], teaches: "Entoto's history as the old capital (weekend walkers, church)", people: "walkers", addressed: false } },
  tomoca: { listed: true, loud: 0.6, crowd: 0.7,
    program: { days: [1, 2, 3, 4, 5, 6], hours: [7, 9], teaches: "how the coffee is roasted and drunk here (the morning rush)", people: "barista", addressed: true } },
  museum: { listed: true, loud: 0.2, crowd: 0.4,
    program: { days: [0, 1, 2, 3, 4, 5, 6], hours: [9, 17], teaches: "Lucy and the paleontology galleries", people: "attendant", addressed: false } },
  merkato: { listed: true, loud: 0.85, crowd: 0.9,
    program: { days: [6], hours: [9, 15], teaches: "Saturday trade: spices, cloth, bargaining", people: "traders", addressed: true } },
  shiroMeda: { listed: false, loud: 0.5, crowd: 0.5,
    program: { days: [1, 2, 3, 4, 5, 6], hours: [9, 17], teaches: "hand-weaving shemma and gabi at the looms", people: "weavers", addressed: true } },
  fendika: { listed: false, loud: 0.9, crowd: 0.85,
    program: { days: [3, 4, 5, 6, 0], hours: [20, 23], teaches: "azmari song: verse made up on the spot, wax and gold", people: "azmari singers", addressed: true } },
};

export const SPECIES = {
  stay: 0.55,
  habit: +(process.env.HABIT ?? 8),
  explore: +(process.env.EXPLORE ?? 0),
  program: +(process.env.PROGRAM ?? 4),
  heard: 1.2,
  heardDays: 7,
  ambience: 1.5,
  temperature: 1,
  tell: 0.35,
  teaches: 3,
  guideShows: 6,
  knowingScale: 4, seen: 0.5, addressed: 1.2,
  known: 0.5,
};

// A Body's press from a place's ambience: quiet Bodies by loudness, those
// wanting space or less motion by crowding; the stronger the gain, the more.
export function ambiencePress(member, place) {
  const orientation = locusOrientation(member, "sensory_load", "undirected");
  const gain = locusAxis(member, "sensory_load", "gain");
  const strength = Math.max(0, 0.5 + gain / 2);
  if (orientation === "quiet") return strength * Math.max(0, place.loud - 0.4);
  if (orientation === "space" || orientation === "reduced_motion") return strength * Math.max(0, place.crowd - 0.6);
  return 0;
}
const programOn = (program, weekday, hour) => program !== null && program.days.includes(weekday) && hour >= program.hours[0] && hour < program.hours[1];

export function live({ days = 28, seed = 1, arm, k = SPECIES, cohort = DEFAULT_COHORT }) {
  const random = mulberry32(seed * 2654435761);
  const names = cohort.map((m) => m.name);
  const byName = Object.fromEntries(cohort.map((m) => [m.name, m]));
  const profileByName = Object.fromEntries(cohort.map((m, i) => [m.name, DIURNAL_PROFILES[i % DIURNAL_PROFILES.length]]));
  const places = Object.fromEntries(Object.entries(PLACES).map(([id, p]) => [id, {
    ...p, listed: p.listed || arm.newPlaces,
    program: !arm.programs || p.program === null ? null
      : arm.unscheduled ? { ...p.program, days: [0, 1, 2, 3, 4, 5, 6], hours: [8, 21], spread: (p.program.hours[1] - p.program.hours[0]) * p.program.days.length / (13 * 7) }
        : p.program,
  }]));
  const ids = Object.keys(places);
  const habit = Object.fromEntries(names.map((n) => {
    const prof = profileByName[n];
    const total = Object.values(prof.places).reduce((a, b) => a + b, 0);
    return [n, Object.fromEntries(ids.map((id) => [id, (prof.places[id] ?? 0) / total]))];
  }));
  const interest = Object.fromEntries(names.map((n) => [n, Object.fromEntries(ids.map((id) => [id, random()]))]));
  const exploreGain = (n) => {
    const o = locusOrientation(byName[n], "exploration", "undirected");
    const G = locusAxis(byName[n], "exploration", "gain");
    return o === "places" ? Math.max(0, 0.5 + G / 2) : 0.15;
  };
  const knownOf = Object.fromEntries(names.map((n) => [n, new Set(Object.keys(profileByName[n].places))]));
  const heardUntil = Object.fromEntries(names.map((n) => [n, {}]));
  const sittings = Object.fromEntries(names.map((n) => [n, {}]));
  const faces = Object.fromEntries(names.map((n) => [n, {}]));
  const where = Object.fromEntries(names.map((n) => [n, null]));
  const tally = {
    pairHours: 0, pairHoursNew: 0, hoursAt: Object.fromEntries(names.map((n) => [n, Object.fromEntries(ids.map((id) => [id, 0]))])),
    programHours: 0, programHoursAlone: 0, programHoursWithThread: 0, learned: Object.fromEntries(names.map((n) => [n, 0])),
    tellings: 0, heardThenWent: 0, heardTotal: 0,
  };
  const seenToday = Object.fromEntries(names.map((n) => [n, new Set()]));
  const heardFrom = Object.fromEntries(names.map((n) => [n, {}]));
  const wentAfterHearing = new Set();
  const attendedToday = Object.fromEntries(names.map((n) => [n, new Set()]));
  for (let day = 0; day < days; day += 1) {
    const weekday = (4 + day) % 7;
    const week = Math.floor(day / 7);
    const listed = ids.filter((id) => places[id].listed);
    const shown = listed.map((id) => [id, Math.sin(seed * 97 + week * 31 + id.length * 7 + id.charCodeAt(0))]).sort((a, b) => a[1] - b[1]).slice(0, k.guideShows).map(([id]) => id);
    for (const n of names) for (const id of shown) knownOf[n].add(id);
    for (const n of names) { seenToday[n].clear(); attendedToday[n].clear(); where[n] = null; }
    for (let hour = 6; hour < 24; hour += 1) {
      for (const n of names) {
        const prof = profileByName[n];
        const out = random() < prof.byHour[hour] / prof.days;
        if (!out) { where[n] = null; continue; }
        if (where[n] !== null && random() < k.stay) continue;
        const options = [...knownOf[n]].filter((id) => places[id].listed);
        const pulls = options.map((id) => {
          const p = places[id];
          const on = p.program && (p.program.spread === undefined ? programOn(p.program, weekday, hour) : random() < p.program.spread);
          const fresh = (heardUntil[n][id] ?? -1) >= day;
          return k.habit * habit[n][id] + k.explore * exploreGain(n) * (habit[n][id] === 0 ? 1 : 0)
            + (on ? k.program * interest[n][id] : 0) + (on && fresh && arm.tellings ? k.heard : 0) - k.ambience * ambiencePress(byName[n], p);
        });
        const weights = pulls.map((v) => Math.exp(v / k.temperature));
        let r = random() * weights.reduce((a, b) => a + b, 0), chosen = options.at(-1);
        for (let i = 0; i < options.length; i += 1) { r -= weights[i]; if (r < 0) { chosen = options[i]; break; } }
        if (where[n] !== chosen && (heardUntil[n][chosen] ?? -1) >= day && arm.tellings) wentAfterHearing.add(`${n}|${chosen}|${heardFrom[n][chosen]}`);
        where[n] = chosen;
      }
      for (const n of names) {
        const id = where[n];
        if (id === null) continue;
        tally.hoursAt[n][id] += 1;
        const p = places[id];
        const others = names.filter((m) => m !== n && where[m] === id);
        for (const m of others) seenToday[n].add(m);
        const on = p.program && (p.program.spread === undefined ? programOn(p.program, weekday, hour) : random() < p.program.spread);
        if (on) {
          tally.programHours += 1;
          if (others.length === 0) tally.programHoursAlone += 1; else tally.programHoursWithThread += 1;
          const count = (sittings[n][id] = (sittings[n][id] ?? 0) + 1);
          if (count <= k.teaches) tally.learned[n] += 1;
          attendedToday[n].add(id);
          faces[n][id] = (faces[n][id] ?? 0) + (p.program.addressed ? k.addressed : k.seen);
        }
      }
      for (let i = 0; i < names.length; i += 1) for (let j = i + 1; j < names.length; j += 1) {
        if (where[names[i]] !== null && where[names[i]] === where[names[j]]) {
          tally.pairHours += 1;
          if (!PLACES[where[names[i]]].listed) tally.pairHoursNew += 1;
        }
      }
    }
    if (arm.tellings) for (const n of names) for (const id of attendedToday[n]) {
      const met = [...seenToday[n]];
      if (met.length === 0 || random() >= k.tell) continue;
      const m = met[Math.floor(random() * met.length)];
      tally.tellings += 1;
      if ((heardUntil[m][id] ?? -1) < day) { tally.heardTotal += 1; heardFrom[m][id] = day; }
      knownOf[m].add(id);
      heardUntil[m][id] = day + k.heardDays;
    }
  }
  const knownFaces = names.map((n) => Object.values(faces[n]).filter((depth) => 1 - 2 ** (-depth / k.knowingScale) >= k.known).length);
  tally.heardThenWent = wentAfterHearing.size;
  return { days, tally, knownFaces, hoursAt: tally.hoursAt };
}

export const ARMS = {
  today: { newPlaces: false, programs: false, tellings: false },
  places: { newPlaces: true, programs: false, tellings: false },
  programs: { newPlaces: true, programs: true, tellings: false },
  tellings: { newPlaces: true, programs: true, tellings: true },
  unscheduled: { newPlaces: true, programs: true, tellings: true, unscheduled: true },
};

export function measure(arm, { days = 28, seeds = 30, k = SPECIES, cohort = DEFAULT_COHORT } = {}) {
  const runs = Array.from({ length: seeds }, (_, i) => live({ days, seed: i + 1, arm, k, cohort }));
  const names = cohort.map((m) => m.name);
  const mean = (f) => runs.reduce((a, r) => a + f(r), 0) / runs.length;
  const share = (r, ids) => {
    const all = names.reduce((a, n) => a + Object.values(r.hoursAt[n]).reduce((x, y) => x + y, 0), 0);
    return names.reduce((a, n) => a + ids.reduce((x, id) => x + r.hoursAt[n][id], 0), 0) / Math.max(1, all);
  };
  const quiet = cohort.map((m) => ambiencePress(m, { loud: 1, crowd: 0 }));
  const loudHours = (r) => names.map((n) => (r.hoursAt[n].fendika + r.hoursAt[n].merkato + r.hoursAt[n].tomoca)
    / Math.max(1, Object.values(r.hoursAt[n]).reduce((x, y) => x + y, 0)));
  const placesUsed = (r) => names.reduce((a, n) => a + Object.values(r.hoursAt[n]).filter((h) => h >= 2).length, 0) / names.length;
  return {
    pairHoursPerDay: mean((r) => r.tally.pairHours / r.days),
    pairHoursNewPerDay: mean((r) => r.tally.pairHoursNew / r.days),
    livelihoodShare: mean((r) => share(r, ["abrehot", "unity"])),
    placesUsed: mean(placesUsed),
    programHoursPerThreadWeek: mean((r) => r.tally.programHours / names.length / (r.days / 7)),
    programAloneShare: mean((r) => r.tally.programHoursAlone / Math.max(1, r.tally.programHours)),
    learnedPerThread: mean((r) => Object.values(r.tally.learned).reduce((a, b) => a + b, 0) / names.length),
    tellingsPerWeek: mean((r) => r.tally.tellings / (r.days / 7)),
    heardThenWentShare: mean((r) => r.tally.heardThenWent / Math.max(1, r.tally.heardTotal)),
    knownFacesPerThread: mean((r) => r.knownFaces.reduce((a, b) => a + b, 0) / names.length),
    quietVsLoudRho: mean((r) => spearmanRho(quiet, loudHours(r))),
  };
}

function main(argv) {
  const days = parseFlagNumber(argv, "--days", 28);
  const seeds = parseFlagNumber(argv, "--seeds", 30);
  const loaded = loadDryRunCohort({ argv, count: 8, seed: "venue-life-cohort" });
  const cohort = loaded.threads;
  const results = Object.fromEntries(Object.entries(ARMS).map(([name, arm]) => [name, measure(arm, { days, seeds, cohort })]));
  if (argv.includes("--json")) { console.log(JSON.stringify({ source: loaded.source, cohortSize: cohort.length, results }, null, 2)); return; }
  const f = (v) => (Math.abs(v) >= 10 ? v.toFixed(0) : v.toFixed(2));
  const rows = Object.keys(results.today);
  console.log(`Venues with a life of their own: ${cohort.length} Threads (${loaded.source}), ${days} days, ${seeds} seeds\n`);
  console.log(`${"measure".padEnd(28)}${Object.keys(ARMS).map((a) => a.padStart(12)).join("")}`);
  for (const row of rows) console.log(`${row.padEnd(28)}${Object.values(results).map((r) => f(r[row]).padStart(12)).join("")}`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) main(process.argv.slice(2));
