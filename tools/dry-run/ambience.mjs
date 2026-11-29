// Dry run: ambience, how a place affects the Body (Guy, November 26: "how
// ambience affects the body: calms it, makes it tense, alleviates loneliness;
// we should get ambience for free"). World events v3/v4 record each place's
// ambience as World fact (sound, crowding, light, warmth). The core already
// takes sound, crowding, light and temperature as percepts, and the urges that
// answer them exist (sensory_load, thermal_comfort, social_contact's ambient
// company, the social_energy battery), but nothing feeds them. This checks,
// before any wiring, that feeding them moves where Threads go as their genes
// say, without trapping anyone at home, splitting the society, or stopping the
// people who are eased by a crowd from talking to anyone
// (docs/validation/mechanism-dry-run.md; plan amended after review, Nov 26).
//
// Genes: the eight living staging Threads' sensory_load, social_contact,
// social_energy and thermal_comfort loci (snapshot of Nov 29, 01:11 UTC).
// Worlds: staging's own (the ambience the World recorded on Nov 28, by place
// and part of the day) and a wider stand-in city (a reading room that is quiet
// but busy, a café, a market, a park; a home that rain makes loud). Cognition
// stand-in: every two waking hours a Thread chooses where to be, likelier the
// stronger the felt pull (softmax), never certain. Arms: ambience felt or not,
// all else equal; the lens cure's felt places are on in both.
//
//   npm run dry-run:ambience [-- --world staging|wide] [--days 14] [--seeds 30]
import { pathToFileURL } from "node:url";
import { fade, HOUR_MS, inheritedHalfLife } from "#core/src/body-level.mjs";

// [orientation, G, T, P] per family, from the snapshot (Body panel genetics).
export const GENES = {
  Kadir: { sensory: ["reduced_motion", 0.99, -0.25, -0.91], contact: ["familiar_person", 0.12], energy: ["solitude", 0.62, 0.93], thermal: ["cooling", 0.52] },
  Hassan: { sensory: ["dimness", 0.56, -0.03, 0.99], contact: ["ambient_company", 0.94], energy: ["quiet_company", 0.4, 0.15], thermal: ["shelter", -0.35] },
  Nathan: { sensory: ["quiet", -0.93, -0.92, 0.32], contact: ["familiar_person", 0.12], energy: ["company", 0.4, 0.15], thermal: ["shelter", -0.35] },
  Mikias: { sensory: ["quiet", 0.56, -0.03, 0.99], contact: ["closeness", -0.14], energy: ["company", 0.3, -0.91], thermal: ["warmth", -0.92] },
  Surafel: { sensory: ["space", 0.83, 0.16, -0.33], contact: ["closeness", 0.3], energy: ["solitude", 0.62, 0.93], thermal: ["warmth", 0.9] },
  Kaleb: { sensory: ["quiet", 0.56, -0.03, 0.99], contact: ["familiar_person", -0.49], energy: ["solitude", 0.62, 0.93], thermal: ["shelter", 0.65] },
  Habiba: { sensory: ["quiet", 0.56, -0.03, 0.99], contact: ["closeness", -0.14], energy: ["quiet_company", 0.91, 0.55], thermal: ["cooling", 0.52] },
  Bontu: { sensory: ["reduced_motion", 0.99, -0.25, -0.91], contact: ["ambient_company", 0.35], energy: ["company", 0.3, -0.91], thermal: ["shelter", -0.35] },
};
const NAMES = Object.keys(GENES);
const RESTORES_ALONE = new Set(["solitude"]);

// The World's ambience words as percepts (the core's 0–1 channels, °C).
const SOUND = { silent: 0.05, quiet: 0.2, murmur: 0.4, lively: 0.65, loud: 0.85 };
const CROWD = { alone: 0, few: 0.2, some: 0.45, busy: 0.7, crowded: 0.9 };
const LIGHT = { dark: 0.03, dim: 0.15, soft: 0.45, bright: 0.8, glaring: 0.97 };
const WARM = { cold: 8, cool: 15, mild: 21, warm: 28, hot: 34 };

// Proposed for the build, checked here.
export const SPECIES = {
  comfort: { sound: 0.65, crowding: 0.75, light: 0.95 },  // the core's species limits
  // An inherited direction makes its own channel the sensitive one: a "quiet"
  // Body is pressed by a murmur, not only by a din (review, Nov 26).
  // "Bright" is the World's word for ordinary daylight (31 of 35 library
  // mornings): only glare presses a dimness Body.
  // A murmur is ordinary even to a quiet Body; "lively" presses it. "Some"
  // people are ordinary; "busy" presses a Body that wants space or less motion.
  sensitive: { sound: +(process.env.SOUND_LIMIT ?? 0.45), crowding: +(process.env.CROWD_LIMIT ?? 0.6), light: 0.85 },
  // How strongly a felt press turns a choice away (the cognition stand-in's
  // one free weight: how much Sol acts on a felt line is not known yet).
  sensoryWeight: +(process.env.SENSORY_WEIGHT ?? 1),
  own: { quiet: ["sound"], dimness: ["light"], space: ["crowding"], reduced_motion: ["crowding", "bustle"] },
  loadHalfLife: 2 * HOUR_MS,        // what a place leaves in the Body fades in hours, by persistence
  ambientEase: 0.55,                // a crowd eases an ambient-company Body only partly
  crowdDrain: { solitude: 0.08, quiet_company: 0.04, company: 0, doing: 0.04 },
  thermal: [18, 27, 10],            // the core's comfort band and shoulder
  feltThreshold: 0.05,              // the core's species threshold, 2 octaves by T
  temperature: 0.3,                 // softmax over pulls
  study: { library: 0.6, park: 0.2, cafe: 0.25, market: 0.05 },  // livelihoods are all reading (Nov 28)
  // Home's own pull, set so the control arm spends as much of the waking day
  // at home as staging's Threads did on Nov 21–23 (35–58% outside travel).
  homeBase: +(process.env.HOME_BASE ?? 0.75),
  restoreAlone: +(process.env.RESTORE_ALONE ?? 0.3),  // a run-down solitude battery's pull home
};

const WORLDS = {
  // Staging, Nov 28: what the World recorded, by place and part of the day.
  staging: {
    venues: { library: { indoor: true }, park: { indoor: false } },
    ambience: {
      home: { morning: { s: { quiet: 7 }, c: { alone: 7 }, l: { soft: 7 }, w: { cool: 6, mild: 1 } },
        afternoon: { s: { quiet: 11 }, c: { alone: 11 }, l: { soft: 7, bright: 4 }, w: { mild: 10, warm: 1 } },
        evening: { s: { quiet: 18 }, c: { alone: 17, few: 1 }, l: { dim: 11, soft: 6, bright: 1 }, w: { cool: 11, mild: 7 } } },
      library: { morning: { s: { quiet: 35 }, c: { few: 4, some: 31 }, l: { soft: 4, bright: 31 }, w: { cool: 6, mild: 29 } },
        afternoon: { s: { murmur: 6, quiet: 4 }, c: { busy: 9, some: 1 }, l: { bright: 10 }, w: { mild: 10 } },
        evening: { s: { quiet: 7 }, c: { some: 7 }, l: { bright: 7 }, w: { mild: 3, cool: 4 } } },
      park: { morning: { s: { murmur: 1 }, c: { some: 1 }, l: { bright: 1 }, w: { mild: 1 } },
        afternoon: { s: { murmur: 9 }, c: { busy: 9 }, l: { bright: 9 }, w: { mild: 9 } },
        evening: { s: { murmur: 1 }, c: { few: 1 }, l: { soft: 1 }, w: { cool: 1 } } },
    },
  },
  // A wider city: sound and crowding apart, more than one quiet place.
  wide: {
    venues: { library: { indoor: true }, park: { indoor: false }, cafe: { indoor: true }, market: { indoor: false } },
    ambience: {
      home: { morning: { s: { quiet: 8, lively: 2 }, c: { alone: 10 }, l: { soft: 8, dim: 2 }, w: { cool: 7, mild: 3 } },
        afternoon: { s: { quiet: 7, loud: 1, murmur: 2 }, c: { alone: 9, few: 1 }, l: { soft: 6, bright: 4 }, w: { mild: 8, warm: 2 } },
        evening: { s: { quiet: 8, lively: 2 }, c: { alone: 8, few: 2 }, l: { dim: 7, soft: 3 }, w: { cool: 7, mild: 3 } } },
      library: { morning: { s: { quiet: 9, silent: 1 }, c: { some: 5, busy: 5 }, l: { soft: 5, bright: 5 }, w: { mild: 10 } },
        afternoon: { s: { quiet: 8, murmur: 2 }, c: { busy: 7, crowded: 3 }, l: { bright: 10 }, w: { mild: 8, warm: 2 } },
        evening: { s: { quiet: 10 }, c: { few: 6, some: 4 }, l: { soft: 6, bright: 4 }, w: { mild: 10 } } },
      cafe: { morning: { s: { lively: 6, murmur: 4 }, c: { busy: 6, some: 4 }, l: { bright: 6, soft: 4 }, w: { warm: 5, mild: 5 } },
        afternoon: { s: { lively: 7, loud: 3 }, c: { busy: 6, crowded: 4 }, l: { bright: 10 }, w: { warm: 6, mild: 4 } },
        evening: { s: { lively: 5, murmur: 5 }, c: { some: 6, busy: 4 }, l: { dim: 5, soft: 5 }, w: { mild: 10 } } },
      market: { morning: { s: { loud: 7, lively: 3 }, c: { crowded: 6, busy: 4 }, l: { bright: 8, glaring: 2 }, w: { mild: 6, warm: 4 } },
        afternoon: { s: { lively: 6, loud: 4 }, c: { busy: 7, crowded: 3 }, l: { glaring: 4, bright: 6 }, w: { warm: 6, hot: 4 } },
        evening: { s: { murmur: 6, lively: 4 }, c: { some: 6, few: 4 }, l: { soft: 6, dim: 4 }, w: { mild: 6, cool: 4 } } },
      park: { morning: { s: { quiet: 6, murmur: 4 }, c: { few: 6, some: 4 }, l: { bright: 10 }, w: { cool: 5, mild: 5 } },
        afternoon: { s: { murmur: 6, lively: 4 }, c: { some: 5, busy: 5 }, l: { bright: 7, glaring: 3 }, w: { mild: 5, warm: 5 } },
        evening: { s: { quiet: 6, murmur: 4 }, c: { few: 7, alone: 3 }, l: { soft: 5, dim: 5 }, w: { cool: 6, mild: 4 } } },
    },
  },
};

function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32); }
const clamp = (x, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, x));
const mean = (xs) => xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN;
const r2 = (x) => Math.round(x * 100) / 100;
const excess = (x, limit) => clamp((x - limit) / (1 - limit));
const partOf = (hour) => hour < 12 ? "morning" : hour < 18 ? "afternoon" : "evening";
function draw(rand, counts) {
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  let x = rand() * total;
  for (const [word, n] of Object.entries(counts)) if ((x -= n) < 0) return word;
  return Object.keys(counts)[0];
}
function ambienceAt(rand, world, place, hour) {
  const a = world.ambience[place][partOf(hour)];
  const s = SOUND[draw(rand, a.s)], c = CROWD[draw(rand, a.c)];
  return { sound: s, crowding: c, light: LIGHT[draw(rand, a.l)], temperatureC: WARM[draw(rand, a.w)], bustle: (s + c) / 2 };
}

// What a place presses on this Body now: its own channels at the sensitive
// limit, every other channel at the species limit (direction-aware). Blind:
// every channel at the sensitive limit, the worst of them, as the core does
// today with its one maximum.
export function sensoryExposure(ambience, direction, { k = SPECIES, blind = false } = {}) {
  const own = new Set(k.own[direction] ?? []);
  const channel = (name, value, upper) => {
    if (value === undefined) return 0;
    const sensitive = blind || own.has(name);
    if (name === "light") return excess(value, sensitive ? k.sensitive.light : k.comfort.light);
    return excess(value, sensitive ? k.sensitive[upper] : k.comfort[upper]);
  };
  return Math.max(channel("sound", ambience.sound, "sound"), channel("crowding", ambience.crowding, "crowding"),
    channel("light", ambience.light, "light"), own.has("bustle") || blind ? channel("bustle", ambience.bustle, "crowding") : 0);
}

export function run({ world = "staging", days = 14, seed = 1, k = SPECIES, felt = true, blind = false,
  fullEase = false, restingSettle = false, crowdDrain = true, lens = true } = {}) {
  const rand = rng(seed), W = WORLDS[world], venues = Object.keys(W.venues);
  const people = NAMES.map((name) => {
    const g = GENES[name];
    return { name, g, load: 0, loadHalf: inheritedHalfLife(k.loadHalfLife, g.sensory[3]), contactNeed: 4 * rand(), battery: 0.6 + 0.3 * rand(),
      where: "home", recent: [], memory: {}, log: [], meetings: [], settled: 0, approaches: 0 };
  });
  const feltAt = (p, pressure) => pressure > k.feltThreshold * 2 ** (2 * p.g.sensory[2]);
  for (let day = 0; day < days; day += 1) {
    for (let hour = 0; hour < 24; hour += 1) {
      const awake = hour >= 6 && hour < 22;
      // Where each is: every two waking hours a choice; asleep at home.
      if (!awake) for (const p of people) p.where = "home";
      else if ((hour - 6) % 2 === 0) for (const p of people) choose(p, hour);
      // The hour as lived: the place's ambience, and who else is there.
      const here = {};
      for (const p of people) (here[p.where] ??= []).push(p);
      const hourAmbience = {};
      for (const place of ["home", ...venues]) hourAmbience[place] = ambienceAt(rand, W, place, hour);
      for (const p of people) {
        const a = p.where === "home" ? ambienceAt(rand, W, "home", hour) : hourAmbience[p.where];
        // What it last found there at this part of the day: a library is
        // known to be calm in the morning and busy after lunch.
        p.memory[`${p.where}|${partOf(hour)}`] = a;
        const exposure = felt && awake ? sensoryExposure(a, p.g.sensory[0], { k, blind }) : 0;
        const before = p.load;
        p.load = fade(p.load, HOUR_MS, p.loadHalf) + exposure;
        if (felt && before > 0.05 && exposure === 0 && p.load < before) p.settled += 1;  // relief while a load drains
        const others = p.where === "home" ? [] : here[p.where].filter((q) => q !== p);
        // The need for company: builds hourly, eased by people around as this Body inherited.
        const ease = ["ambient_company", "familiar_person", "closeness"].includes(p.g.contact[0]) ? 1 : 0.25;
        const crowdEase = felt && p.g.contact[0] === "ambient_company" && p.where !== "home" && a.crowding >= CROWD.some
          ? (fullEase ? 1 : k.ambientEase) : 0;
        if (awake) p.contactNeed = p.contactNeed + 1 - (others.length > 0 ? ease : crowdEase);
        p.contactNeed = Math.max(0, p.contactNeed);
        // Talk: a chance each hour with someone here, by the need and the social gain.
        if (awake && others.length > 0 && rand() < clamp(0.15 * 2 ** p.g.contact[1] * Math.min(1, p.contactNeed / 4))) {
          const q = others[Math.floor(rand() * others.length)];
          p.approaches += 1;
          if (rand() < 0.85) {
            p.meetings.push(q.name); q.meetings.push(p.name);
            p.contactNeed = 0; q.contactNeed = Math.max(0, q.contactNeed - 3);
            for (const x of [p, q]) x.battery = clamp(x.battery + (x.g.energy[0] === "company" ? 0.05 : -0.12 * 2 ** x.g.energy[1]));
          }
        }
        // The battery: a crowd drains it by this Body's direction; rest restores it.
        if (crowdDrain && felt && p.where !== "home") p.battery = clamp(p.battery - a.crowding * k.crowdDrain[p.g.energy[0]] * 2 ** p.g.energy[1]);
        if (p.where === "home") p.battery = clamp(p.battery + (RESTORES_ALONE.has(p.g.energy[0]) ? 0.08 : 0.04));
        else if (p.g.energy[0] === "quiet_company" && others.length > 0) p.battery = clamp(p.battery + 0.05);
        if (awake) p.log.push({ day, hour, where: p.where, exposure, load: p.load, sound: a.sound, crowding: a.crowding });
      }
    }
  }
  function choose(p, hour) {
    const options = ["home", ...venues];
    const pull = (place) => {
      let u = place === "home" ? k.homeBase : (k.study[place] ?? 0);
      const expected = p.memory[`${place}|${partOf(hour)}`] ?? null;
      if (place !== "home") {
        // Company: the felt need toward people, where people might be.
        u += Math.min(1, p.contactNeed / 8) * 2 ** p.g.contact[1] * 0.5;
        // The lens cure's felt places: worn by again and again, drawn by not lately.
        if (lens) { const n = p.recent.filter((x) => x === place).length; u += n >= 3 ? -0.25 : n === 0 ? 0.1 : 0; }
        // A battery run down: a crowd costs this Body as its direction says.
        if (felt && crowdDrain && expected) u -= (1 - p.battery) * expected.crowding * k.crowdDrain[p.g.energy[0]] * 2 ** p.g.energy[1] * 6;
      } else {
        u += (1 - p.battery) * (RESTORES_ALONE.has(p.g.energy[0]) ? k.restoreAlone : 0.25);
      }
      if (felt) {
        // What the place pressed last time, as this Body feels it now.
        const pressure = expected ? sensoryExposure(expected, p.g.sensory[0], { k, blind }) * 2 ** p.g.sensory[1] : 0;
        if (feltAt(p, pressure)) u -= k.sensoryWeight * pressure;
        // Settling: a loaded Body is drawn to a calm place while the load drains.
        const calm = expected ? sensoryExposure(expected, p.g.sensory[0], { k, blind }) === 0 : place === "home";
        const loaded = p.load * 2 ** p.g.sensory[1];
        if (calm && (restingSettle ? true : loaded > k.feltThreshold)) u += restingSettle ? 0.4 * 2 ** p.g.sensory[1] : Math.min(0.6, loaded);
        // Warmth: a cold place presses an inherited shelter or warmth more.
        if (expected) {
          const [lo, hi, shoulder] = k.thermal, t = expected.temperatureC;
          const off = t < lo ? (lo - t) / shoulder : t > hi ? (t - hi) / shoulder : 0;
          const wants = t < lo ? ["warmth", "shelter"] : ["cooling", "shelter"];
          if (wants.includes(p.g.thermal[0])) u -= clamp(off) * 2 ** p.g.thermal[1] * 0.4 * (W.venues[place]?.indoor === false ? 1 : 0.3);
        }
      }
      return u;
    };
    const utilities = options.map(pull), top = Math.max(...utilities);
    const weights = utilities.map((u) => Math.exp((u - top) / k.temperature)), total = weights.reduce((a, b) => a + b, 0);
    let x = rand() * total, chosen = options[0];
    for (let i = 0; i < options.length; i += 1) if ((x -= weights[i]) < 0) { chosen = options[i]; break; }
    if (p.where !== chosen && chosen !== "home") p.recent = [...p.recent, chosen].slice(-16);
    p.where = chosen;
  }
  return people;
}

// Spearman's ρ.
function rho(xs, ys) {
  const rank = (v) => { const s = v.map((x, i) => [x, i]).sort((a, b) => a[0] - b[0]); const r = []; s.forEach(([, i], j) => { r[i] = j; }); return r; };
  const a = rank(xs), b = rank(ys), ma = mean(a), mb = mean(b);
  const num = a.reduce((s, x, i) => s + (x - ma) * (b[i] - mb), 0);
  const den = Math.sqrt(a.reduce((s, x) => s + (x - ma) ** 2, 0) * b.reduce((s, x) => s + (x - mb) ** 2, 0));
  return den === 0 ? 0 : num / den;
}

// Days 2 onward, per Thread, averaged over seeds.
export function measure(options, seeds) {
  const per = Object.fromEntries(NAMES.map((n) => [n, { home: [], busy: [], exposure: [], meetings: [], cross: [], venues: [], settled: [], approaches: [], camp: [] }]));
  for (let seed = 1; seed <= seeds; seed += 1) {
    for (const p of run({ ...options, seed })) {
      const log = p.log.filter((h) => h.day >= 1), days = (options.days ?? 14) - 1;
      const m = per[p.name];
      m.home.push(log.filter((h) => h.where === "home").length / log.length);
      m.busy.push(log.filter((h) => h.where !== "home" && h.crowding >= CROWD.busy).length / log.length);
      m.exposure.push(mean(log.map((h) => h.exposure)));
      m.meetings.push(p.meetings.length / (options.days ?? 14));
      const unlike = p.meetings.filter((q) => RESTORES_ALONE.has(GENES[q].energy[0]) !== RESTORES_ALONE.has(p.g.energy[0]));
      m.cross.push(p.meetings.length ? unlike.length / p.meetings.length : NaN);
      const byDay = {};
      for (const h of log) if (h.where !== "home") (byDay[h.day] ??= new Set()).add(h.where);
      m.venues.push(Object.values(byDay).reduce((s, v) => s + v.size, 0) / days);
      m.settled.push(p.settled / (options.days ?? 14));
      // Camping: the share of its public hours spent at its one most-used venue.
      const out = log.filter((h) => h.where !== "home"), counts = {};
      for (const h of out) counts[h.where] = (counts[h.where] ?? 0) + 1;
      m.camp.push(out.length ? Math.max(...Object.values(counts)) / out.length : NaN);
      m.approaches.push(p.approaches / (options.days ?? 14));
    }
  }
  return Object.fromEntries(Object.entries(per).map(([n, m]) => [n, Object.fromEntries(Object.entries(m).map(([key, v]) => [key, mean(v.filter((x) => !Number.isNaN(x)))]))]));
}

function args(argv) {
  const o = { world: "staging", days: 14, seeds: 30 };
  for (let i = 0; i < argv.length; i += 1) {
    const [name, inline] = argv[i].split("=", 2), value = inline ?? argv[++i];
    if (name === "--world") o.world = value; else if (name === "--days") o.days = Number(value);
    else if (name === "--seeds") o.seeds = Number(value); else throw new Error(`unknown option ${name}`);
  }
  if (!WORLDS[o.world]) throw new Error(`world is one of ${Object.keys(WORLDS).join(", ")}`);
  return o;
}

function report({ world, days, seeds }) {
  const base = { world, days };
  const control = measure({ ...base, felt: false }, seeds), felt = measure({ ...base, felt: true }, seeds);
  const pct = (x) => `${Math.round(x * 100)}%`;
  console.log(`\nAmbience dry run · ${world} world · ${days} days × ${seeds} seeds · days 2+ · control (not felt) → felt`);
  console.log("Thread    sensory          contact          energy          home        busy public   meetings/day   met unlike   venues/day  settled/day");
  for (const n of NAMES) {
    const c = control[n], f = felt[n], g = GENES[n];
    console.log(`${n.padEnd(9)} ${`${g.sensory[0]} ${g.sensory[1]}`.padEnd(16)} ${g.contact[0].padEnd(16)} ${g.energy[0].padEnd(15)} `
      + `${pct(c.home).padStart(4)}→${pct(f.home).padEnd(5)}  ${pct(c.busy).padStart(4)}→${pct(f.busy).padEnd(6)}  `
      + `${r2(c.meetings).toFixed(2).padStart(5)}→${r2(f.meetings).toFixed(2).padEnd(6)}  ${pct(c.cross).padStart(4)}→${pct(f.cross).padEnd(5)}  `
      + `${r2(c.venues).toFixed(2)}→${r2(f.venues).toFixed(2)}   ${r2(f.settled).toFixed(2)}`);
  }
  // The checks (plan, Nov 26, and review, Nov 28).
  const shift = (n, key) => felt[n][key] - control[n][key];
  const sens = NAMES.map((n) => GENES[n].sensory[1]), busyShift = NAMES.map((n) => shift(n, "busy"));
  const ambient = NAMES.filter((n) => GENES[n].contact[0] === "ambient_company");
  const alone = NAMES.filter((n) => RESTORES_ALONE.has(GENES[n].energy[0]));
  const checks = [
    ["genes shape it: the more sensitive, the less time in busy places once felt (ρ sensory gain vs shift)", rho(sens, busyShift) < -0.3, `ρ ${r2(rho(sens, busyShift))}`],
    ["a crowd-eased Body still meets people (meetings within 30% of control)", ambient.every((n) => felt[n].meetings >= 0.7 * control[n].meetings),
      ambient.map((n) => `${n} ${r2(control[n].meetings)}→${r2(felt[n].meetings)}`).join(", ")],
    ["no one is trapped at home (felt home share ≤ 75% and ≤ control + 15 points)", NAMES.every((n) => felt[n].home <= 0.75 && shift(n, "home") <= 0.15),
      alone.map((n) => `${n} ${pct(control[n].home)}→${pct(felt[n].home)}`).join(", ")],
    ["no sealed sub-societies (those restored alone still meet the others: ≥ 25% of meetings)", alone.every((n) => felt[n].cross >= 0.25),
      alone.map((n) => `${n} ${pct(felt[n].cross)}`).join(", ")],
    ["no one camps in one venue despite \"again and again\" (≤ 80% of public hours in one venue)", NAMES.every((n) => felt[n].camp <= 0.8),
      NAMES.map((n) => `${n} ${pct(control[n].camp)}→${pct(felt[n].camp)}`).join(", ")],
  ];
  console.log("");
  for (const [what, ok, detail] of checks) console.log(`${ok ? "pass" : "FAIL"}  ${what}${detail ? ` · ${detail}` : ""}`);
  return { control, felt, checks };
}

function ablations({ world, days, seeds }) {
  console.log(`\nAblations · ${world} world (felt arm, change in busy-public share vs control, per Thread)`);
  const control = measure({ world, days, felt: false }, seeds);
  for (const [label, opts] of [["as proposed", {}], ["direction-blind (every channel sensitive)", { blind: true }],
    ["a crowd eases fully", { fullEase: true }], ["settling as a resting state", { restingSettle: true }],
    ["no crowd drain on the battery", { crowdDrain: false }], ["without the lens's felt places", { lens: false }]]) {
    const f = measure({ world, days, felt: true, ...opts }, seeds);
    console.log(`  ${label.padEnd(44)} ${NAMES.map((n) => `${n.slice(0, 4)} ${(f[n].busy - control[n].busy >= 0 ? "+" : "")}${Math.round((f[n].busy - control[n].busy) * 100)}`).join("  ")}`
      + `  · home ${NAMES.map((n) => Math.round(f[n].home * 100)).join("/")} · meetings ${r2(mean(NAMES.map((n) => f[n].meetings)))}`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const o = args(process.argv.slice(2));
  report(o);
  ablations(o);
}
