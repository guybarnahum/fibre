// Role in Fibre: $0 dry run of venues with a life of their own: programs at their hours, what they teach, the tellings that follow, and Thread-to-Thread co-presence.
// G, Dec 14: "More venues means less thread-to-thread encounters, so let's
// make sure we have the world events that happen in the venue to generate
// meaningful experiences (even if no other Threads are there; how?)".
// Before any build (docs/validation/mechanism-dry-run.md), this checks:
//   - whether more listed places thin out Threads meeting Threads;
//   - whether a place's own program (what it does at its hours: azmari music
//     at night, weavers at their looms by day) gives a Thread alone something
//     to live and learn, and draws Threads to the same place at the same hour;
//   - whether telling others of it brings them (heard of, then went);
//   - whether a place's own people (the weaver, the singer; World-voiced,
//     unnamed) become known faces through the one encounters path;
//   - whether temperament, by the cohort's genes, sends Threads to different
//     places (G5.1), and whether livelihood places keep their hold.
// Grounded in staging (Dec 14 snapshot, Oct 22 – Dec 11, 32 days with all 8
// living): each Thread's hours out in public by local hour and its places
// (Abrehot Library about 75% of public hours, Unity Park about 23%, Entoto
// Park, Tomoca, the Museum and Merkato nearly never, though all six are listed);
// stays reconsidered about every two hours; Thread pairs co-present about
// 80 pair-hours a day, almost all in the library.
// Programs are stand-ins for evidence still to be gathered per place (hours
// and what happens), never authored as fact; the build admits each from
// evidence as places are. Cognition stand-in: each hour out, a Thread keeps
// its place or reconsiders (softmax over habit, a program on now that it knows
// of, a friend's telling, its sensory genes against the place's ambience).
//
// Calibrated (habit 8, explore 0, 8 Threads) so "today" matches staging: about
// 98% of public hours in the two livelihood places, 2–3 places used per Thread.
// How strongly cognition answers a program on now is not known; PROGRAM
// sweeps it (results: claude/venue-life-dry-run.md).
//
// Cohort: universal across any Thread population (`tools/dry-run/cohort.mjs`):
// pass `--snapshot <world.sqlite> --lived-since 2026-11-10 --city "Addis Ababa"`
// for real living Threads, or run offline over a synthetic birth cohort.
//
//   npm run dry-run:venue-life [-- --days 28] [--seeds 30] [--snapshot <world.sqlite>] [--lived-since <iso>] [--city <name>] [--json]
//   HABIT=8 EXPLORE=0 PROGRAM=6 npm run dry-run:venue-life
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { saturate } from "#core/src/body-level.mjs";
import {
  feltOf,
  loadDryRunCohort,
  locusAxis,
  locusOrientation,
  mulberry32,
  parseFlagNumber,
  spearmanRho,
  syntheticCohort,
} from "./cohort.mjs";

export const DEFAULT_COHORT = syntheticCohort({ count: 8, seed: "venue-life-cohort" });

// Hours out in public by local hour (Addis, UTC+3, zero overnight), summed over
// living days in the Oct 22 – Dec 11 staging window, and place shares of those
// hours — anonymized as 8 urban diurnal profiles and assigned across the cohort.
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

// Staging's pair-hours together a day, for calibration (2984 over ~37 days with >=2 living).
export const STAGING_PAIR_HOURS_PER_DAY = 80;

// Places: how loud and crowded (stand-ins in the World's ambience words,
// 0–1), whether listed today or new, and whether a place's own people address
// those present (azmari singers, a guide) or are only seen at work (stand-ins).
// Opening hours and programs are not authored here: they are the World's own
// facts, read from the curated place records in data/world/places (their
// evidence: claude/venue-programs-evidence.md). A place with no record has
// none; one held for lack of evidence (Shiro Meda, Entoto) is open and quiet.
const PLACE_RECORDS = {
  abrehot: "addis-ababa-abrehot-library", unity: "addis-ababa-unity-park", entoto: null,
  tomoca: "addis-ababa-tomoca-coffee-piassa", museum: "addis-ababa-national-museum-of-ethiopia",
  merkato: "addis-ababa-merkato", shiroMeda: "addis-ababa-shiro-meda-weaving-market",
  fendika: "addis-ababa-fendika-at-hyatt-regency",
};
const STAND_INS = {
  abrehot: { listed: true, loud: 0.2, crowd: 0.5, people: "librarian", addressed: false },
  unity: { listed: true, loud: 0.4, crowd: 0.5, people: "guide", addressed: true },
  entoto: { listed: true, loud: 0.15, crowd: 0.3, people: "walkers", addressed: false },
  tomoca: { listed: true, loud: 0.6, crowd: 0.7, people: "barista", addressed: true },
  museum: { listed: true, loud: 0.2, crowd: 0.4, people: "attendant", addressed: false },
  merkato: { listed: true, loud: 0.85, crowd: 0.9, people: "traders", addressed: true },
  shiroMeda: { listed: false, loud: 0.5, crowd: 0.5, people: "weavers", addressed: true },
  fendika: { listed: false, loud: 0.9, crowd: 0.85, people: "azmari singers", addressed: true },
};
const hourOf = (clock) => { const [h, m] = clock.split(":").map(Number); return h + m / 60; };
// A window in the sim's own terms: local weekdays, from and to in hours (to
// past 24 when it runs past midnight), and the week of the month when given.
const windowOf = (item) => {
  const from = hourOf(item.from), to = hourOf(item.to);
  return { days: Array.isArray(item.days) ? item.days : [], from, to: to > from ? to : to + 24, weekOfMonth: item.weekOfMonth ?? null };
};
function recordOf(file) {
  if (file === null) return {};
  const path = fileURLToPath(new URL(`../../data/world/places/${file}.discovery.json`, import.meta.url));
  return existsSync(path) ? JSON.parse(readFileSync(path, "utf8")).discovery ?? {} : {};
}
export const PLACES = Object.fromEntries(Object.entries(STAND_INS).map(([id, stand]) => {
  const record = recordOf(PLACE_RECORDS[id]);
  return [id, { ...stand,
    openingHours: Array.isArray(record.openingHours) ? record.openingHours.map(windowOf) : null,
    programs: Array.isArray(record.programs) ? record.programs.map((item) => ({ ...windowOf(item), teaches: item.what })) : [] }];
}));
// A window on at a local weekday and hour of a date (day of month), past midnight included.
export function windowOn(window, weekday, hour, dayOfMonth) {
  const sameDay = window.days.includes(weekday) && hour >= window.from && hour < window.to
    && (window.weekOfMonth === null || Math.ceil(dayOfMonth / 7) === window.weekOfMonth);
  const fromYesterday = window.to > 24 && window.days.includes((weekday + 6) % 7) && hour + 24 < window.to
    && (window.weekOfMonth === null || Math.ceil(Math.max(1, dayOfMonth - 1) / 7) === window.weekOfMonth);
  return sameDay || fromYesterday;
}
export const openAt = (place, weekday, hour, dayOfMonth) =>
  place.openingHours === null || place.openingHours.some((w) => windowOn(w, weekday, hour, dayOfMonth));
// Hours a week a place's programs run between 06:00 and 24:00 (what the sim lives).
export const weeklyProgramHours = (place) => place.programs.reduce((sum, w) =>
  sum + w.days.length * (Math.min(24, w.to) - Math.max(6, w.from)) / (w.weekOfMonth === null ? 1 : 4.35), 0);

// Stand-in weights (cognition is not known yet; the weights are the knobs).
export const SPECIES = {
  stay: 0.55,            // chance a stay is kept an hour without reconsidering (median staging stay ~2.5 h when out)
  habit: +(process.env.HABIT ?? 8),  // pull of a Thread's own places, by their share of its hours (calibrated: today ≈ staging)
  explore: +(process.env.EXPLORE ?? 0), // pull of a known place it has not made its own, by its exploration-of-places gain
  program: +(process.env.PROGRAM ?? 4), // pull of a program on now that it knows of, by its interest in what it teaches
  heard: 1.2,            // extra pull while a friend's telling of it is fresh
  heardDays: 7,
  ambience: 1.5,         // press of loudness or crowding on a sensitive Body (sensory orientation and gain)
  temperature: 1,        // softmax temperature
  tell: 0.35,            // chance a program attended is told to a friend met that day
  teaches: 3,            // sittings of a program that still teach something new
  guideShows: 6,         // the city guide shows this many listed places, chosen anew each week
  knowingScale: 4, seen: 0.5, addressed: 1.2,   // encounters: depth of seeing a place's own people at work, or being addressed by them
  known: 0.5,            // knowing at which a face is known
};

// A Body's press from a place's ambience: quiet Bodies by loudness, those
// wanting space or less motion by crowding; the stronger the gain, the more.
export function ambiencePress(member, place) {
  // Which load presses is its inherited direction (the World's feeder); how
  // much, and from where it is felt, is the core's (inheritedFelt).
  const orientation = locusOrientation(member, "sensory_load", "undirected");
  const load = orientation === "quiet" ? Math.max(0, place.loud - 0.4)
    : orientation === "space" || orientation === "reduced_motion" ? Math.max(0, place.crowd - 0.6) : 0;
  return feltOf(member, "sensory_load", load);
}
// The program on at a place now, if any: by its hours, or spread over the day
// at the same weekly total (the unscheduled arm).
const programNow = (p, weekday, hour, dayOfMonth, random) => {
  if (p.programs.length === 0) return null;
  if (p.spread !== undefined) return random() < p.spread ? p.programs[0] : null;
  return p.programs.find((w) => windowOn(w, weekday, hour, dayOfMonth)) ?? null;
};

export function live({ days = 28, seed = 1, arm, k = SPECIES, cohort = DEFAULT_COHORT }) {
  const random = mulberry32(seed * 2654435761);
  const names = cohort.map((m) => m.name);
  const byName = Object.fromEntries(cohort.map((m) => [m.name, m]));
  const profileByName = Object.fromEntries(cohort.map((m, i) => [m.name, DIURNAL_PROFILES[i % DIURNAL_PROFILES.length]]));
  const places = Object.fromEntries(Object.entries(PLACES).map(([id, p]) => [id, {
    ...p, listed: p.listed || arm.newPlaces,
    programs: arm.programs ? p.programs : [],
    ...(arm.programs && arm.unscheduled && p.programs.length > 0
      ? { spread: Math.min(1, weeklyProgramHours(p) / (13 * 7)) } : {}),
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
    return o === "places" ? feltOf(byName[n], "exploration", 1) : 0.15;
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
    const weekday = (4 + day) % 7;                    // day 0 a Thursday, the 3rd of a month
    const dayOfMonth = ((2 + day) % 30) + 1;
    const week = Math.floor(day / 7);
    // The city guide: listed places, a few chosen anew each week; a place shown becomes known of.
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
        // A closed place is not somewhere to be (its opening hours are World fact).
        const options = [...knownOf[n]].filter((id) => places[id].listed && openAt(places[id], weekday, hour, dayOfMonth));
        if (options.length === 0) { where[n] = null; continue; }
        const pulls = options.map((id) => {
          const p = places[id];
          const on = programNow(p, weekday, hour, dayOfMonth, random) !== null;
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
      // What each lived this hour, and with whom.
      for (const n of names) {
        const id = where[n];
        if (id === null) continue;
        tally.hoursAt[n][id] += 1;
        const p = places[id];
        const others = names.filter((m) => m !== n && where[m] === id);
        for (const m of others) seenToday[n].add(m);
        const on = programNow(p, weekday, hour, dayOfMonth, random) !== null;
        if (on) {
          tally.programHours += 1;
          if (others.length === 0) tally.programHoursAlone += 1; else tally.programHoursWithThread += 1;
          const count = (sittings[n][id] = (sittings[n][id] ?? 0) + 1);
          if (count <= k.teaches) tally.learned[n] += 1;
          attendedToday[n].add(id);
          faces[n][id] = (faces[n][id] ?? 0) + (p.addressed ? k.addressed : k.seen);
        }
      }
      for (let i = 0; i < names.length; i += 1) for (let j = i + 1; j < names.length; j += 1) {
        if (where[names[i]] !== null && where[names[i]] === where[names[j]]) {
          tally.pairHours += 1;
          if (!PLACES[where[names[i]]].listed) tally.pairHoursNew += 1;
        }
      }
    }
    // Tellings at day's end: a program lived today, told to one Thread met
    // today, now and then; a fresh hearing of the same place is one hearing.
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
  const knownFaces = names.map((n) => Object.values(faces[n]).filter((depth) => saturate(depth, k.knowingScale) >= k.known).length);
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
  const loaded = loadDryRunCohort({ argv, count: 8, seed: "venue-life-cohort", calibratedFor: 8 });
  const cohort = loaded.threads;
  const results = Object.fromEntries(Object.entries(ARMS).map(([name, arm]) => [name, measure(arm, { days, seeds, cohort })]));
  if (argv.includes("--json")) { console.log(JSON.stringify({ source: loaded.source, cohortSize: cohort.length, warning: loaded.warning, results }, null, 2)); return; }
  const f = (v) => (Math.abs(v) >= 10 ? v.toFixed(0) : v.toFixed(2));
  const rows = Object.keys(results.today);
  console.log(`Venues with a life of their own: ${cohort.length} Threads (${loaded.source}), ${days} days, ${seeds} seeds (staging pair-hours a day: ${STAGING_PAIR_HOURS_PER_DAY})\n`);
  console.log(`${"measure".padEnd(28)}${Object.keys(ARMS).map((a) => a.padStart(12)).join("")}`);
  for (const row of rows) console.log(`${row.padEnd(28)}${Object.values(results).map((r) => f(r[row]).padStart(12)).join("")}`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) main(process.argv.slice(2));
