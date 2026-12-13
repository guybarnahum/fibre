// Dry run: mood feeders — memory joy (ADR-0038 B3), vicarious fate & story
// feelings (ADR-0043), and closure answer joy (ADR-0044) feeding `moodOf`
// (ADR-0038 B5).
//
// Chain Audit found `mood:self:mood` Inert in rehearsals (mean 0.16, max 0.37,
// never >= 0.60) because `moodFor` currently receives only standing acts
// (mostly small in a warm society) and small learning lifts (+0.2 discovery,
// +0.1 depth), with zero negative doing/reading moments and none of the three
// already-accepted ADR mood feeders wired yet.
//
// This dry run tests the exact chain before building:
//   genes (living staging `mood` loci) -> World facts (standing, learning,
//   recalled memories of bonded people, story people & open-fate closures,
//   answered burning questions) -> `moodOf` (social-body.mjs) -> core
//   `evaluateIntrinsicRegulation` (intrinsic-regulation.mjs) -> felt mood
//   pressure, bright/sour balance, and bounded stability.
//
//   npm run dry-run:mood-feeders [-- --days 60] [--seeds 30]
//   npm run dry-run:mood-feeders -- --run <fast-forward dir>
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { bodyLevel, DAY_MS, HOUR_MS, inheritedHalfLife } from "#core/src/body-level.mjs";
import { evaluateIntrinsicRegulation } from "#core/src/intrinsic-regulation.mjs";
import { normalizeOrganismPolicy } from "#core/src/organism-policy.mjs";
import { moodOf, selfStanding, regardOfOther } from "#services/world-kernel/src/social-body.mjs";
import { HAPPENED } from "#services/world-kernel/src/vicarious.mjs";
import { learningMoments } from "#services/world-kernel/src/knowledge.mjs";
import { openWorldStore } from "#services/world-kernel/src/persistence.mjs";
import { openLivedExperienceStore } from "#services/world-kernel/src/lived-experience-store.mjs";
import { socialBodyLoci } from "#services/world-kernel/src/lived-now-regulation.mjs";
import { localWorldStateStorage } from "../shared/local-world-state.mjs";
import { parseJsonc } from "../deployment/cloudflare-operator.mjs";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const USAGE = "usage: dry-run:mood-feeders [-- --days 60] [--seeds 30] [--run <fast-forward dir>]";

// The eight living staging Threads' real expressed `mood` loci (Dec 11 snapshot):
// [orientation, G, T, P]. Gain and threshold enter only through
// `evaluateIntrinsicRegulation` inside core/src/intrinsic-regulation.mjs.
export const LIVING_MOOD_LOCI = Object.freeze({
  Kadir: Object.freeze(["people", -0.5, 0.25, -0.6]),
  Hassan: Object.freeze(["doing", 0.7, -0.92, -0.88]),
  Nathan: Object.freeze(["everything", 0.45, -0.15, 0.62]),
  Mikias: Object.freeze(["everything", -0.88, 0.45, -0.3]),
  Surafel: Object.freeze(["doing", -0.3, 0.6, 0.15]),
  Kaleb: Object.freeze(["people", -0.6, -0.7, 0.88]),
  Habiba: Object.freeze(["everything", -0.88, 0.45, -0.3]),
  Bontu: Object.freeze(["everything", -0.88, 0.45, -0.3]),
});
const NEUTRAL_MOOD_LOCUS = Object.freeze(["everything", 0, 0, 0]);
const NAMES = Object.keys(LIVING_MOOD_LOCI);
const projectionOf = ([orientation, G, T, P]) => ([{
  family: "mood", kind: "directional", orientation,
  positions: { feltThreshold: T, gain: G, persistence: P },
}]);

// Species parameters calibrated to accepted ADRs and Dec 5–11 staging/probe rates.
export const SPECIES = Object.freeze({
  // Existing feeders (as built)
  creditedPerDay: 0.45,          // staging warm talk credit rate (post v15 plain-agreement fix)
  creditedValue: 0.25,
  slightPerDay: 0.04,            // staging low-friction baseline
  slightValue: -0.5,
  discoveryPerDay: 1.0,          // reading + exploration discovery rate
  discoveryValue: 0.2,
  depthPerDay: 0.35,
  depthValue: 0.1,
  // Feeder 1: Memory joy (ADR-0038 B3, Guy Dec 8: +0.15 * bond on recall)
  memoryRecallsPerDay: 0.6,
  memoryJoyWeight: 0.15,
  bonds: Object.freeze([0.1, 0.17, 0.3, 0.5, 0.74]),
  // Feeder 2: Vicarious story & open-fate settlement (ADR-0043)
  vicariousMomentsPerDay: 0.85,  // 0.71/sitting * ~1.2 sittings/day
  vicariousScale: 0.5,           // ADR-0043 half-strength damping
  fateCloseScale: 0.75,          // settling an open danger fate (relief/grief) hits slightly harder, still < 1st-person
  fateClosuresPerDay: 0.12,      // ~7 open fates settled per 60 days (their-shoes dry run)
  // Feeder 3: Closure answer joy (ADR-0044: tension * (worked_out ? 1.5 : 1))
  closureAnswersPerDay: 0.48,    // 29 answers per 60 days (closure dry run)
  closureTension: 0.3,
  closureWorkedOutMultiplier: 1.5,
  closureWorkedOutShare: 0.5,
  // Optional Feeder 4: Reunion joy (ADR-0038 B5 deferred row)
  reunionsPerDay: 0.35,
  reunionScale: 0.5,
  // Feeder 5 (Candidate): Lived engagement mood — talk peak-end tone into `people`
  // and reading-sitting engagement tone into `doing`, reusing the exact same
  // `talksOf` peak-end + engagement readings that already drive `warmthOf`.
  talksPerDay: 2.2,
  talkMoodScale: 0.45,
  talkDullTone: -0.55,          // all-nothing_new talk feels flat/tedious (-0.55 * 0.45 = -0.25)
  sittingsPerDay: 1.1,
  sittingMoodScale: 0.30,
  sittingDullTone: -0.45,       // dull reading sitting feels mildly flat (-0.45 * 0.30 = -0.14)
});

const ENGAGEMENT_TONE = Object.freeze({ new: 1, some_new: 0.5, nothing_new: -0.55 });
const SITTING_TONE = Object.freeze({ new: 1, some_new: 0.4, nothing_new: -0.45 });
const TALK_GAP_MS = 2 * HOUR_MS;

function talkMomentsFromReadings(rows, scale) {
  if (!scale || rows.length === 0) return [];
  const talks = [];
  for (const r of rows) {
    const tone = ENGAGEMENT_TONE[r.reading];
    if (tone === undefined) continue;
    const t = Date.parse(r.at);
    const last = talks.at(-1);
    if (last && t - last.endMs <= TALK_GAP_MS) {
      last.endMs = t;
      last.at = r.at;
      last.vals.push(tone);
    } else {
      talks.push({ endMs: t, at: r.at, vals: [tone] });
    }
  }
  return talks.map((tk) => {
    const peak = Math.max(...tk.vals);
    const end = tk.vals.at(-1);
    return { at: tk.at, value: r3(((peak + end) / 2) * scale) };
  }).filter((m) => m.value !== 0);
}

function sittingMomentsFromReadings(rows, scale) {
  if (!scale || rows.length === 0) return [];
  return rows
    .filter((r) => SITTING_TONE[r.reading] !== undefined)
    .map((r) => ({ at: r.at, value: r3(SITTING_TONE[r.reading] * scale) }))
    .filter((m) => m.value !== 0);
}

// Probe-calibrated story outcomes (their-shoes / reading-bundle-dec11 mix).
const STORY_OUTCOMES = Object.freeze([
  ["in_danger", -0.7], ["safe_again", 0.7], ["lost_someone", -0.8],
  ["humiliated_publicly", -0.8], ["failed", -0.5], ["achieved", 0.5],
  ["credited", 0.5], ["corrected", -0.4], ["reunited_with_loved", 0.6],
]);
const FATE_CLOSURES = Object.freeze([
  ["safe_again", 0.7], ["lost_someone", -0.8], ["failed", -0.5],
]);

function rng(seed) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}
const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const r2 = (x) => Math.round(x * 100) / 100;
const r3 = (x) => Math.round(x * 1000) / 1000;

function spearman(xs, ys) {
  if (xs.length < 2) return 0;
  const rank = (v) => {
    const s = [...v].sort((a, b) => a - b);
    return v.map((x) => (s.indexOf(x) + s.lastIndexOf(x)) / 2);
  };
  const a = rank(xs), b = rank(ys), ma = mean(a), mb = mean(b);
  const den = Math.sqrt(a.reduce((s, x) => s + (x - ma) ** 2, 0) * b.reduce((s, y) => s + (y - mb) ** 2, 0));
  return den === 0 ? 0 : a.reduce((sum, x, i) => sum + (x - ma) * (b[i] - mb), 0) / den;
}

function loadPolicy() {
  const wrangler = parseJsonc(readFileSync(join(ROOT, "infra/deployments/world-kernel/cloudflare/wrangler.jsonc"), "utf8"));
  return normalizeOrganismPolicy(JSON.parse(wrangler.vars.FIBRE_ORGANISM_POLICY));
}

const feltCache = new Map();
function evalMoodDrive({ mood, locus, policy, asOf }) {
  if (mood.level === 0 && mood.baseline === 0) {
    return { pressure: 0, progressError: 0, felt: false };
  }
  const [orientation, G, T] = locus;
  const key = `${orientation}:${G}:${T}:${Math.round(mood.level * 200)}:${Math.round(mood.baseline * 200)}`;
  let hit = feltCache.get(key);
  if (hit === undefined) {
    const frame = evaluateIntrinsicRegulation({
      perceptFrame: { asOf, evidenceRefs: ["dry-run:mood"], mood: { level: mood.level, baseline: mood.baseline, evidenceRefs: ["dry-run:mood"] } },
      runtimeBaselines: {},
      urgeProjection: projectionOf(locus),
      organismPolicy: policy,
    });
    const drive = frame.drives.find((d) => d.family === "mood") ?? null;
    hit = {
      pressure: drive?.pressure ?? 0,
      progressError: drive?.progressError ?? 0,
      felt: Boolean(drive?.felt),
    };
    feltCache.set(key, hit);
  }
  return hit;
}

const MOOD_HALF_LIFE_MS = 6 * HOUR_MS, LIFE_HALF_LIFE_MS = 2 * DAY_MS, TEMPERAMENT_WEIGHT = 0.4;
const ADAPTS = Object.freeze({ good: 0.6, bad: 0.3 });
const MOOD_SHARE = Object.freeze({ people: { people: 1, doing: 0.4 }, doing: { people: 0.4, doing: 1 }, everything: { people: 0.7, doing: 0.7 } });

export function simulateArm({
  days = 60,
  seed = 1,
  policy,
  memoryJoy = true,
  vicarious = true,
  closureJoy = true,
  reunionJoy = false,
  talkMood = false,
  sittingMood = false,
  dullTalks = false,
  rough = false,
  genes = true,
  k = SPECIES,
} = {}) {
  const rand = rng(seed);
  const slightRate = rough ? 0.65 : k.slightPerDay;
  const creditRate = rough ? 0.15 : k.creditedPerDay;

  const per = NAMES.map((name) => {
    const locus = genes ? LIVING_MOOD_LOCI[name] : NEUTRAL_MOOD_LOCUS;
    const [orientation, G, , P] = locus;
    const share = MOOD_SHARE[orientation] ?? MOOD_SHARE.everything;
    const halfLife = inheritedHalfLife(MOOD_HALF_LIFE_MS, P);
    const moments = [];
    const spikes = [];
    const dailyLevels = [];
    let samples = 0, felt = 0, bright = 0, sour = 0, strong40 = 0, strong60 = 0;
    let peak = 0, sumPressure = 0;
    const bigShifts = [];

    const moodAt = (ms) => {
      const cutoff = ms - 7 * DAY_MS;
      const lived = moments.filter((m) => m.at <= ms && m.at >= cutoff);
      const values = bodyLevel({ at: ms, events: lived.map((m) => ({ at: m.at, size: m.value * Math.abs(m.value) })), halfLife: LIFE_HALF_LIFE_MS }).level;
      const weight = bodyLevel({ at: ms, events: lived.map((m) => ({ at: m.at, size: Math.abs(m.value) })), halfLife: LIFE_HALF_LIFE_MS }).level;
      const baseline = values / (TEMPERAMENT_WEIGHT + weight);
      const recentSpikes = spikes.filter((s) => s.at <= ms && s.at >= cutoff);
      return bodyLevel({ at: ms, events: recentSpikes, halfLife, baseline: { given: baseline }, bound: { min: -1, max: 1 } });
    };
    const feel = (ms, raw, channel) => {
      const value = share[channel] * raw;
      if (value === 0) return;
      const now = moodAt(ms - 1).level;
      const size = value > 0 ? Math.max(0, value - ADAPTS.good * Math.max(0, now))
        : Math.min(0.5 * value, value - ADAPTS.bad * Math.min(0, now));
      moments.push({ at: ms, value });
      spikes.push({ at: ms, size });
    };

    for (let d = 0; d < days; d += 1) {
      for (let hour = 8; hour <= 22; hour += 1) {
        const ms = (d * 24 + hour) * HOUR_MS;
        const dt = 1 / 15;
        if (rand() < creditRate * dt) feel(ms, k.creditedValue, "people");
        if (rand() < slightRate * dt) {
          feel(ms, k.slightValue, "people");
          bigShifts.push({ atMs: ms, sign: -1 });
        }
        if (rand() < k.discoveryPerDay * dt) feel(ms, k.discoveryValue, "doing");
        if (rand() < k.depthPerDay * dt) feel(ms, k.depthValue, "doing");

        if (memoryJoy && rand() < k.memoryRecallsPerDay * dt) {
          const bond = k.bonds[Math.floor(rand() * k.bonds.length)];
          feel(ms, r3(k.memoryJoyWeight * bond), "people");
        }

        if (vicarious && rand() < k.vicariousMomentsPerDay * dt) {
          const [, rawSize] = STORY_OUTCOMES[Math.floor(rand() * STORY_OUTCOMES.length)];
          const admired = rand() < 0.67;
          const attitude = (admired ? 1 : -1) * (0.35 + 0.5 * rand());
          const val = r3(rawSize * attitude * k.vicariousScale);
          feel(ms, val, "people");
          if (Math.abs(val) >= 0.25) bigShifts.push({ atMs: ms, sign: Math.sign(val) });
        }
        if (vicarious && rand() < k.fateClosuresPerDay * dt) {
          const [, rawSize] = FATE_CLOSURES[Math.floor(rand() * FATE_CLOSURES.length)];
          const attitude = 0.45 + 0.45 * rand();
          const val = r3(rawSize * attitude * k.fateCloseScale);
          feel(ms, val, "people");
          bigShifts.push({ atMs: ms, sign: Math.sign(val) });
        }

        if (closureJoy && rand() < k.closureAnswersPerDay * dt) {
          const warmth = 0.1 + 0.7 * rand();
          const workedOut = rand() < k.closureWorkedOutShare;
          const val = r3(Math.min(0.85, k.closureTension * (1 + warmth) * (workedOut ? k.closureWorkedOutMultiplier : 1)));
          feel(ms, val, "doing");
          bigShifts.push({ atMs: ms, sign: 1 });
        }

        if (reunionJoy && rand() < k.reunionsPerDay * dt) {
          const bond = k.bonds[Math.floor(rand() * k.bonds.length)];
          feel(ms, r3(k.reunionScale * bond * (0.5 + 0.5 * rand())), "people");
        }

        if (talkMood && rand() < k.talksPerDay * dt) {
          // Mixed society: 25% new, 45% some_new, 30% nothing_new;
          // Dull society (staging reading-bundle-dec11): 4% new, 16% some_new, 80% nothing_new.
          const turns = 2 + Math.floor(rand() * 3);
          const vals = [];
          for (let ti = 0; ti < turns; ti += 1) {
            const u = rand();
            if (dullTalks) {
              vals.push(u < 0.04 ? 1 : u < 0.20 ? 0.5 : k.talkDullTone);
            } else {
              vals.push(u < 0.25 ? 1 : u < 0.70 ? 0.5 : k.talkDullTone);
            }
          }
          const peak = Math.max(...vals);
          const end = vals.at(-1);
          const val = r3(((peak + end) / 2) * k.talkMoodScale);
          if (val !== 0) {
            feel(ms, val, "people");
            if (Math.abs(val) >= 0.2) bigShifts.push({ atMs: ms, sign: Math.sign(val) });
          }
        }

        if (sittingMood && rand() < k.sittingsPerDay * dt) {
          // Calibrated to reading probe (new 31%, some_new 55%, nothing_new 14%).
          const u = rand();
          const tone = u < 0.31 ? 1 : u < 0.86 ? 0.4 : k.sittingDullTone;
          const val = r3(tone * k.sittingMoodScale);
          if (val !== 0) {
            feel(ms, val, "doing");
            if (Math.abs(val) >= 0.2) bigShifts.push({ atMs: ms, sign: Math.sign(val) });
          }
        }

        if (d >= 7 && (hour === 10 || hour === 15 || hour === 20)) {
          const mood = moodAt(ms);
          const ev = evalMoodDrive({ mood, locus, policy, asOf: "2026-12-15T12:00:00.000Z" });
          samples += 1;
          sumPressure += ev.pressure;
          if (ev.pressure > peak) peak = ev.pressure;
          if (ev.felt) {
            felt += 1;
            if (ev.progressError > 0) bright += 1;
            else if (ev.progressError < 0) sour += 1;
          }
          if (ev.pressure >= 0.4) strong40 += 1;
          if (ev.pressure >= 0.6) strong60 += 1;
          if (hour === 15) dailyLevels.push(mood.level);
        }
      }
    }

    let sourSpiral = false, brightPin = false;
    for (let i = 2; i < dailyLevels.length; i += 1) {
      if (dailyLevels[i] < -0.5 && dailyLevels[i - 1] < -0.5 && dailyLevels[i - 2] < -0.5) sourSpiral = true;
      if (dailyLevels[i] > 0.6 && dailyLevels[i - 1] > 0.6 && dailyLevels[i - 2] > 0.6) brightPin = true;
    }

    const linger = [];
    for (const shift of bigShifts.slice(-20)) {
      const m0 = moodAt(shift.atMs + 10);
      const m12 = moodAt(shift.atMs + 12 * HOUR_MS);
      if (Math.abs(m0.level - m0.baseline) > 0.08) {
        linger.push(Math.max(0, (m12.level - m12.baseline) * shift.sign) / Math.abs(m0.level - m0.baseline));
      }
    }

    return {
      name,
      orientation,
      gain: G,
      persistence: P,
      meanLevel: mean(dailyLevels.slice(-14)),
      meanPressure: sumPressure / Math.max(1, samples),
      peak,
      feltShare: felt / Math.max(1, samples),
      brightShare: bright / Math.max(1, samples),
      sourShare: sour / Math.max(1, samples),
      strong40Share: strong40 / Math.max(1, samples),
      strong60Share: strong60 / Math.max(1, samples),
      sourSpiral: sourSpiral ? 1 : 0,
      brightPin: brightPin ? 1 : 0,
      linger12h: mean(linger),
    };
  });
  return per;
}

function study(label, opts, seeds, policy) {
  const runs = Array.from({ length: seeds }, (_, s) => simulateArm({ ...opts, seed: s + 1, policy }));
  const per = NAMES.map((name, i) => ({
    name,
    orientation: LIVING_MOOD_LOCI[name][0],
    meanLevel: r2(mean(runs.map((r) => r[i].meanLevel))),
    meanPressure: r2(mean(runs.map((r) => r[i].meanPressure))),
    peak: r2(mean(runs.map((r) => r[i].peak))),
    feltPct: r2(100 * mean(runs.map((r) => r[i].feltShare))),
    brightPct: r2(100 * mean(runs.map((r) => r[i].brightShare))),
    sourPct: r2(100 * mean(runs.map((r) => r[i].sourShare))),
    strong40Pct: r2(100 * mean(runs.map((r) => r[i].strong40Share))),
    strong60Pct: r2(100 * mean(runs.map((r) => r[i].strong60Share))),
    spirals: r2(mean(runs.map((r) => r[i].sourSpiral))),
    brightPins: r2(mean(runs.map((r) => r[i].brightPin))),
    linger12h: r2(mean(runs.map((r) => r[i].linger12h))),
  }));
  return {
    label,
    meanLevel: r2(mean(per.map((p) => p.meanLevel))),
    meanPressure: r2(mean(per.map((p) => p.meanPressure))),
    peak: r2(Math.max(...per.map((p) => p.peak))),
    meanPeak: r2(mean(per.map((p) => p.peak))),
    feltPct: r2(mean(per.map((p) => p.feltPct))),
    brightPct: r2(mean(per.map((p) => p.brightPct))),
    sourPct: r2(mean(per.map((p) => p.sourPct))),
    strong40Pct: r2(mean(per.map((p) => p.strong40Pct))),
    strong60Pct: r2(mean(per.map((p) => p.strong60Pct))),
    threadsReach60: per.filter((p) => p.peak >= 0.6).length,
    spirals: r2(per.reduce((s, p) => s + p.spirals, 0)),
    brightPins: r2(per.reduce((s, p) => s + p.brightPins, 0)),
    per,
  };
}

// Replay mode: measure as-built vs proposed feeders on an actual fast-forward world.sqlite.
function replayRun(dir, policy) {
  const report = JSON.parse(readFileSync(join(dir, "report.json"), "utf8"));
  const sqlitePath = join(dir, "world.sqlite");
  const storage = localWorldStateStorage(sqlitePath, { driverId: "sqlite-mood-dry-run" });
  const world = openWorldStore(storage, { readOnly: true });
  const exp = openLivedExperienceStore(storage, { readOnly: true });
  const db = new DatabaseSync(sqlitePath, { readOnly: true });
  try {
    const fromMs = Date.parse(report.from), toMs = Date.parse(report.to);

  const summary = {
    asBuilt: { samples: 0, felt: 0, strong40: 0, strong60: 0, bright: 0, sour: 0, maxP: 0, sumP: 0 },
    proposed: { samples: 0, felt: 0, strong40: 0, strong60: 0, bright: 0, sour: 0, maxP: 0, sumP: 0 },
    withEngagement: { samples: 0, felt: 0, strong40: 0, strong60: 0, bright: 0, sour: 0, maxP: 0, sumP: 0 },
  };
  const perThread = [];

  for (const { threadId, name } of report.threads) {
    const thread = world.getThread(threadId, { required: false });
    if (!thread) continue;
    const loci = socialBodyLoci(thread);
    const storyRows = db.prepare("SELECT sitting_id, work_ref, read_at, who, who_key, happened, struck FROM thread_story_people WHERE thread_id = ? ORDER BY read_at").all(threadId);
    const answeredRows = db.prepare("SELECT question_id, work_ref, at, how FROM thread_reading_questions WHERE thread_id = ? AND event = 'answered' ORDER BY at").all(threadId);
    const turnRows = db.prepare("SELECT at, reading FROM thread_engagement_readings WHERE thread_id = ? AND source_kind = 'turn' ORDER BY at").all(threadId);
    const sitRows = db.prepare("SELECT at, reading FROM thread_engagement_readings WHERE thread_id = ? AND source_kind = 'sitting' ORDER BY at").all(threadId);
    const talkMoments = talkMomentsFromReadings(turnRows, SPECIES.talkMoodScale);
    const sitMoments = sittingMomentsFromReadings(sitRows, SPECIES.sittingMoodScale);

    // Precompute vicarious & closure mood moments from the run's actual records
    const seenDanger = new Set();
    const vicariousMoments = [];
    for (const row of storyRows) {
      const key = `${row.work_ref}\u0000${row.who_key}`;
      const entry = HAPPENED[row.happened];
      if (!entry) continue;
      const afterRead = new Date(Date.parse(row.read_at) + 1).toISOString();
      const regard = regardOfOther({ experienceStore: exp, threadId, other: { kind: "story", workRef: row.work_ref, who: row.who }, at: afterRead, attachmentLocus: loci.attachment });
      const attitude = regard.warmth;
      if (attitude === 0) continue;
      const closingDanger = seenDanger.has(key) && (row.happened === "safe_again" || row.happened === "lost_someone" || row.happened === "failed");
      if (row.happened === "in_danger") seenDanger.add(key);
      if (closingDanger) seenDanger.delete(key);
      const scale = closingDanger ? SPECIES.fateCloseScale : SPECIES.vicariousScale;
      vicariousMoments.push({ at: row.read_at, value: r3(entry[1] * attitude * scale) });
    }
    const closureMoments = answeredRows.map((row) => {
      const { warmth } = regardOfOther({ experienceStore: exp, threadId, other: { kind: "work", workRef: row.work_ref }, at: row.at, attachmentLocus: loci.attachment });
      const val = Math.min(0.85, SPECIES.closureTension * (1 + Math.max(0, warmth)) * (row.how === "worked_out" ? SPECIES.closureWorkedOutMultiplier : 1));
      return { at: row.at, value: r3(val) };
    });

    let baseMax = 0, propMax = 0, engMax = 0, baseFelt = 0, propFelt = 0, engFelt = 0, engSour = 0, n = 0;
    for (let ms = fromMs + HOUR_MS; ms <= toMs; ms += HOUR_MS) {
      const at = new Date(ms).toISOString();
      const self = selfStanding({ experienceStore: exp, threadId, at, standingLocus: loci.standing });
      const doingBase = learningMoments({ experienceStore: exp, threadId, at });
      const baseMood = moodOf({ people: self?.felt ?? [], doing: doingBase, at, moodLocus: loci.mood });
      const propMood = moodOf({
        people: [...(self?.felt ?? []), ...vicariousMoments.filter((m) => m.at <= at)],
        doing: [...doingBase, ...closureMoments.filter((m) => m.at <= at)],
        at,
        moodLocus: loci.mood,
      });
      const engMood = moodOf({
        people: [...(self?.felt ?? []), ...vicariousMoments.filter((m) => m.at <= at), ...talkMoments.filter((m) => m.at <= at)],
        doing: [...doingBase, ...closureMoments.filter((m) => m.at <= at)],
        at,
        moodLocus: loci.mood,
      });
      const evalOne = (m, acc) => {
        const frame = evaluateIntrinsicRegulation({
          perceptFrame: { asOf: at, evidenceRefs: ["dry-run:replay"], ...(m.level === 0 && m.baseline === 0 ? {} : { mood: { level: m.level, baseline: m.baseline, evidenceRefs: ["dry-run:replay"] } }) },
          runtimeBaselines: thread.genome?.runtimeBaselines ?? {},
          urgeProjection: thread.genome?.urgeProjection ?? null,
          organismPolicy: policy,
        });
        const d = frame.drives.find((x) => x.family === "mood") ?? { pressure: 0, progressError: 0, felt: false };
        acc.samples += 1; acc.sumP += d.pressure;
        if (d.pressure > acc.maxP) acc.maxP = d.pressure;
        if (d.felt) { acc.felt += 1; if (d.progressError > 0) acc.bright += 1; else if (d.progressError < 0) acc.sour += 1; }
        if (d.pressure >= 0.4) acc.strong40 += 1;
        if (d.pressure >= 0.6) acc.strong60 += 1;
        return d;
      };
      const db1 = evalOne(baseMood, summary.asBuilt);
      const dp1 = evalOne(propMood, summary.proposed);
      const de1 = evalOne(engMood, summary.withEngagement);
      if (db1.pressure > baseMax) baseMax = db1.pressure;
      if (dp1.pressure > propMax) propMax = dp1.pressure;
      if (de1.pressure > engMax) engMax = de1.pressure;
      if (db1.felt) baseFelt += 1;
      if (dp1.felt) propFelt += 1;
      if (de1.felt) { engFelt += 1; if (de1.progressError < 0) engSour += 1; }
      n += 1;
    }
    perThread.push({
      name: name.split(" ")[0],
      vicarious: vicariousMoments.length,
      closure: closureMoments.length,
      talks: talkMoments.length,
      sittings: sitMoments.length,
      baseMax: r2(baseMax),
      propMax: r2(propMax),
      engMax: r2(engMax),
      baseFeltPct: r2(100 * baseFelt / Math.max(1, n)),
      propFeltPct: r2(100 * propFelt / Math.max(1, n)),
      engFeltPct: r2(100 * engFelt / Math.max(1, n)),
      engSourPct: r2(100 * engSour / Math.max(1, n)),
    });
  }
    return { label: report.label, summary, perThread };
  } finally {
    db.close();
    exp.close();
    world.close();
  }
}

function parseArgs(argv) {
  const o = { days: 60, seeds: 30, run: null };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === "--days") o.days = Number(argv[++i]);
    else if (a === "--seeds") o.seeds = Number(argv[++i]);
    else if (a === "--run") o.run = resolve(argv[++i]);
    else throw new TypeError(USAGE);
  }
  return o;
}

function printArm(s) {
  console.log(
    `  ${s.label.padEnd(36)} meanP=${s.meanPressure.toFixed(2)} peak=${s.peak.toFixed(2)} (avgPeak ${s.meanPeak.toFixed(2)}) · ` +
    `felt ${s.feltPct.toFixed(1)}% (bright ${s.brightPct.toFixed(1)}% / sour ${s.sourPct.toFixed(1)}%) · ` +
    `>=0.40 ${s.strong40Pct.toFixed(1)}% · >=0.60 ${s.strong60Pct.toFixed(1)}% (${s.threadsReach60}/8 Threads) · ` +
    `spirals=${s.spirals} brightPins=${s.brightPins}`
  );
}

function main() {
  const o = parseArgs(process.argv.slice(2));
  const policy = loadPolicy();

  if (o.run) {
    const rep = replayRun(o.run, policy);
    const fmt = (a) => `meanP=${(a.sumP / Math.max(1, a.samples)).toFixed(2)} maxP=${a.maxP.toFixed(2)} felt=${(100 * a.felt / Math.max(1, a.samples)).toFixed(1)}% (bright ${(100 * a.bright / Math.max(1, a.samples)).toFixed(1)}% / sour ${(100 * a.sour / Math.max(1, a.samples)).toFixed(1)}%) >=0.40=${(100 * a.strong40 / Math.max(1, a.samples)).toFixed(1)}% >=0.60=${(100 * a.strong60 / Math.max(1, a.samples)).toFixed(1)}%`;
    console.log(`Mood feeders replay · ${rep.label}`);
    console.log(`  pre-Dec11 : ${fmt(rep.summary.asBuilt)}`);
    console.log(`  main      : ${fmt(rep.summary.proposed)}`);
    console.log(`  +engaged  : ${fmt(rep.summary.withEngagement)}`);
    for (const t of rep.perThread) {
      console.log(`    ${t.name.padEnd(10)} vic=${t.vicarious} clos=${t.closure} talks=${t.talks} sits=${t.sittings} · maxP ${t.propMax.toFixed(2)} -> ${t.engMax.toFixed(2)} · felt ${t.propFeltPct.toFixed(0)}% -> ${t.engFeltPct.toFixed(0)}% (sour ${t.engSourPct.toFixed(0)}%)`);
    }
    return;
  }

  console.log(`Mood feeders dry run · ${o.days} days · ${o.seeds} seeds · 8 living staging mood loci (core evaluateIntrinsicRegulation)\n`);
  const arms = [
    study("pre-Dec11 (standing + learning)", { days: o.days, memoryJoy: false, vicarious: false, closureJoy: false }, o.seeds, policy),
    study("main (memory + vicarious + closure)", { days: o.days, memoryJoy: true, vicarious: true, closureJoy: true }, o.seeds, policy),
    study("candidate (main + talk mood)", { days: o.days, memoryJoy: true, vicarious: true, closureJoy: true, talkMood: true, sittingMood: false }, o.seeds, policy),
    study("plus: + sitting mood (ablate/cut)", { days: o.days, memoryJoy: true, vicarious: true, closureJoy: true, talkMood: true, sittingMood: true }, o.seeds, policy),
    study("ablate: main - closure joy", { days: o.days, memoryJoy: true, vicarious: true, closureJoy: false }, o.seeds, policy),
    study("safety: dull talks (80% nothing_new)", { days: o.days, memoryJoy: true, vicarious: true, closureJoy: true, talkMood: true, sittingMood: false, dullTalks: true }, o.seeds, policy),
    study("safety: rough society (25% stings)", { days: o.days, memoryJoy: true, vicarious: true, closureJoy: true, talkMood: true, sittingMood: false, rough: true }, o.seeds, policy),
    study("ablate: candidate - genes (neutral)", { days: o.days, memoryJoy: true, vicarious: true, closureJoy: true, talkMood: true, sittingMood: false, genes: false }, o.seeds, policy),
  ];

  for (const arm of arms) printArm(arm);

  const prop = arms[2];
  const gains = NAMES.map((n) => LIVING_MOOD_LOCI[n][1]);
  const thresholds = NAMES.map((n) => LIVING_MOOD_LOCI[n][2]);
  const pers = NAMES.map((n) => LIVING_MOOD_LOCI[n][3]);
  const rhoGainPeak = r2(spearman(gains, prop.per.map((p) => p.peak)));
  const rhoThreshFelt = r2(spearman(thresholds, prop.per.map((p) => p.feltPct)));
  const rhoPersLinger = r2(spearman(pers, prop.per.map((p) => p.linger12h)));

  console.log("\nPer Thread (candidate: main + talk mood):");
  for (const p of prop.per) {
    console.log(
      `  ${p.name.padEnd(10)} (${p.orientation.padEnd(10)}) meanLvl=${p.meanLevel.toFixed(2)} meanP=${p.meanPressure.toFixed(2)} peak=${p.peak.toFixed(2)} · ` +
      `felt ${p.feltPct.toFixed(1)}% (bright ${p.brightPct.toFixed(1)}% / sour ${p.sourPct.toFixed(1)}%) · >=0.60 ${p.strong60Pct.toFixed(1)}% · linger12h=${p.linger12h.toFixed(2)}`
    );
  }
  console.log(`\nGene rank correlations (candidate):`);
  console.log(`  mood gain (G) ~ peak pressure:       rho = ${rhoGainPeak}`);
  console.log(`  mood feltThreshold (T) ~ felt %:     rho = ${rhoThreshFelt}`);
  console.log(`  mood persistence (P) ~ 12h hold:     rho = ${rhoPersLinger}`);

  const defaultRun = join(ROOT, ".fibre/fast-forward/2026-12-11T16-21-11.410Z-reading-bundle-dec11");
  if (existsSync(join(defaultRun, "world.sqlite"))) {
    console.log("\nReal-run replay (reading-bundle-dec11):");
    const rep = replayRun(defaultRun, policy);
    const fmt = (a) => `meanP=${(a.sumP / Math.max(1, a.samples)).toFixed(2)} maxP=${a.maxP.toFixed(2)} felt=${(100 * a.felt / Math.max(1, a.samples)).toFixed(1)}% (bright ${(100 * a.bright / Math.max(1, a.samples)).toFixed(1)}% / sour ${(100 * a.sour / Math.max(1, a.samples)).toFixed(1)}%)`;
    console.log(`  pre-Dec11 : ${fmt(rep.summary.asBuilt)}`);
    console.log(`  main      : ${fmt(rep.summary.proposed)}`);
    console.log(`  +engaged  : ${fmt(rep.summary.withEngagement)}`);
    for (const t of rep.perThread) {
      console.log(`    ${t.name.padEnd(10)} vic=${t.vicarious} clos=${t.closure} talks=${t.talks} sits=${t.sittings} · maxP ${t.propMax.toFixed(2)} -> ${t.engMax.toFixed(2)} · felt ${t.propFeltPct.toFixed(0)}% -> ${t.engFeltPct.toFixed(0)}% (sour ${t.engSourPct.toFixed(0)}%)`);
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
