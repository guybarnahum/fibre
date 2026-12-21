// Role in Fibre: Birth Center v4 life course, deterministic half (ADR-0053).
// Fibre owns the facts of a childhood before any model realizes it: the entry
// age, the developmental windows from age 6 to entry, what the world offers in
// each window (EventStructurePool v4, across domains of life), which offers
// the child takes up (weighted by its inherited temperament, outside
// cognition, with a witness), and which pursuits come back in later windows.
// Historical cognition never sees the genome: it receives only what was
// taken. No model call here.
import { inheritedLeanings } from "#core/src/intrinsic-regulation.mjs";
import { GENESIS_EVENT_STRUCTURE_POOL_V4, canonicalJson, sampleEventStructuresV4, sha256 } from "./genesis-development-contracts.mjs";

export const CHILDHOOD_LIFE_COURSE_VERSION = "fibre-childhood-life-course-v1";
export const WINDOW_COUNT = 14;
export const HISTORY_START_AGE = 6;
export const ENTRY_AGE_RANGE = Object.freeze({ min: 18, max: 45 });
const OFFERS_PER_WINDOW = 9;
const TAKEN_PER_WINDOW = 4;
const unit = (seed) => parseInt(sha256(seed).slice(0, 12), 16) / 2 ** 48;
const round = (value) => Math.round(value * 1000) / 1000;

// Entry age: a Fibre fact per birth, spread over the stratum (deterministic by
// the Thread and the re-genesis instant).
export function entryAgeFor({ threadId, seed }) {
  const span = ENTRY_AGE_RANGE.max - ENTRY_AGE_RANGE.min + 1;
  return ENTRY_AGE_RANGE.min + Math.floor(unit(`${seed}:entry-age:${threadId}`) * span);
}

const isLeapYear = (year) => (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;

// The birth date for an entry age at the re-genesis instant, keeping the
// civil month and day (clamping Feb 29 to Feb 28 on non-leap years).
export function birthDateFor({ civilBirthDate = null, entryAge, reGenesisAt }) {
  const age = Math.trunc(Number(entryAge));
  if (!Number.isSafeInteger(age) || age < ENTRY_AGE_RANGE.min || age > ENTRY_AGE_RANGE.max) {
    throw new TypeError(`re-genesis entryAge must be an integer in ${ENTRY_AGE_RANGE.min}..${ENTRY_AGE_RANGE.max} (got ${entryAge})`);
  }
  const at = new Date(reGenesisAt);
  if (!Number.isFinite(at.getTime())) {
    throw new TypeError("reGenesisAt must be an ISO-8601 UTC timestamp");
  }
  const match = /^(\d{4})-(\d{2})-(\d{2})$/u.exec(String(civilBirthDate ?? ""));
  const month = match ? Number(match[2]) : at.getUTCMonth() + 1;
  const rawDay = match ? Number(match[3]) : Math.min(28, at.getUTCDate());
  const atYear = at.getUTCFullYear();
  const atMonth = at.getUTCMonth() + 1;
  const atDay = at.getUTCDate();
  const birthdayAlreadyPassed = month < atMonth || (month === atMonth && rawDay <= atDay);
  const year = atYear - age - (birthdayAlreadyPassed ? 0 : 1);
  const day = month === 2 && rawDay === 29 && !isLeapYear(year) ? 28 : rawDay;
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function lifeWindows(entryAge) {
  const span = entryAge - HISTORY_START_AGE;
  return Object.freeze(Array.from({ length: WINDOW_COUNT }, (_, index) => Object.freeze({
    windowId: `window_${String(index + 1).padStart(2, "0")}`,
    minAge: round(HISTORY_START_AGE + (index * span) / WINDOW_COUNT),
    maxAge: round(HISTORY_START_AGE + ((index + 1) * span) / WINDOW_COUNT - 0.001),
  })));
}

// Temperament meets circumstance: how much each inherited family draws the
// child toward each domain of life. Only the family gains are read; the
// weights stay within [0.4, 2]. The child's choices, not its history text,
// carry its genes.
const AFFINITY = Object.freeze({
  exploration: { pursuit: 0.6, art: 0.5, media: 0.4, kin_travel: 0.6, neighbourhood: 0.4, schooling: 0.3 },
  social_contact: { friendship: 0.6, celebration_humour: 0.5, music_dance: 0.4, love: 0.4, neighbourhood: 0.3 },
  attachment_proximity: { care: 0.6, household: 0.4, faith_festival: 0.4, food: 0.3, loss_illness: 0.2 },
  mastery_itch: { pursuit: 0.6, work: 0.5, schooling: 0.3, art: 0.3 },
  standing: { pursuit: 0.3, schooling: 0.4, work: 0.3, friendship: 0.2 },
  presence: { neighbourhood: 0.4, food: 0.3, music_dance: 0.3 },
});
export function temperamentOf(urgeProjection = []) {
  const weights = {};
  for (const [family, gain] of Object.entries(inheritedLeanings(urgeProjection))) {
    for (const [domain, size] of Object.entries(AFFINITY[family] ?? {})) weights[domain] = (weights[domain] ?? 0) + gain * size;
  }
  return Object.freeze(Object.fromEntries(Object.entries(weights).map(([domain, value]) =>
    [domain, round(Math.min(2, Math.max(0.4, 1 + value)))])));
}

const DOMAIN = new Map(GENESIS_EVENT_STRUCTURE_POOL_V4.map((item) => [item.structure.structureId, item.domain]));
const PURSUIT_START = new Set(["ges_v4_pursuit_first_try", "ges_v4_collection_or_hobby"]);
const PURSUIT_AGAIN = ["ges_v4_pursuit_practice_again", "ges_v4_pursuit_shown_to_others"];
const POOL = new Map(GENESIS_EVENT_STRUCTURE_POOL_V4.map((item) => [item.structure.structureId, item]));

// The whole deterministic life course: per window, the offer, the weights,
// what was taken, and the pursuits that carry on. Each pursuit a child takes
// up is offered again in later windows while it continues; whether it
// continues is drawn per window (mastery and exploration keep it longer).
export function planLifeCourse({ threadId, seed, entryAge, urgeProjection = [] }) {
  const temperament = temperamentOf(urgeProjection);
  const keep = Math.min(0.9, 0.6 + 0.2 * ((temperament.pursuit ?? 1) - 1));
  const pursuits = [];
  const windows = lifeWindows(entryAge).map((window) => {
    const windowSeed = `${seed}:${threadId}:${window.windowId}`;
    let offered = sampleEventStructuresV4(undefined, window, { seed: windowSeed, count: OFFERS_PER_WINDOW }).map((item) => item.structure.structureId);
    const live = pursuits.filter((pursuit) => pursuit.continuing);
    // A continuing pursuit is offered again, in place of the last-ranked offer.
    for (const pursuit of live) {
      const again = PURSUIT_AGAIN.find((id) => POOL.get(id).structure.developmentalRange.minAge <= window.maxAge && !offered.includes(id));
      if (again) offered = [...offered.slice(0, -1), again];
    }
    const weightOf = (id) => {
      const base = temperament[DOMAIN.get(id)] ?? 1;
      return round(PURSUIT_AGAIN.includes(id) && live.length > 0 ? base * 1.6 : base);
    };
    const weights = Object.fromEntries(offered.map((id) => [id, weightOf(id)]));
    // Weighted draw without replacement (Efraimidis–Spirakis keys).
    const taken = [...offered].map((id) => ({ id, key: unit(`${windowSeed}:take:${id}`) ** (1 / weights[id]) }))
      .sort((a, b) => b.key - a.key).slice(0, TAKEN_PER_WINDOW).map((item) => item.id);
    for (const id of taken) if (PURSUIT_START.has(id)) {
      pursuits.push({ pursuitRef: `pursuit_${pursuits.length + 1}`, startedIn: window.windowId, continuing: true });
    }
    for (const pursuit of pursuits) if (pursuit.continuing && pursuit.startedIn !== window.windowId) {
      pursuit.continuing = unit(`${windowSeed}:keep:${pursuit.pursuitRef}`) < keep;
    }
    const carried = taken.some((id) => PURSUIT_AGAIN.includes(id)) ? live.map((pursuit) => pursuit.pursuitRef) : [];
    return Object.freeze({ ...window, offered: Object.freeze(offered), weights: Object.freeze(weights),
      taken: Object.freeze(taken.map((id) => Object.freeze({ structureId: id, domain: DOMAIN.get(id),
        abstractSituation: POOL.get(id).structure.abstractSituation,
        ...(PURSUIT_START.has(id) ? { startsPursuit: pursuits.find((p) => p.startedIn === window.windowId)?.pursuitRef } : {}),
        ...(PURSUIT_AGAIN.includes(id) && carried.length > 0 ? { pursuitRefs: Object.freeze([...carried]) } : {}),
      }))) });
  });
  const witness = { version: CHILDHOOD_LIFE_COURSE_VERSION, threadId, seed, entryAge, temperament,
    windows: windows.map((w) => ({ windowId: w.windowId, offered: w.offered, weights: w.weights, taken: w.taken.map((t) => t.structureId) })) };
  return Object.freeze({ entryAge, temperament, windows: Object.freeze(windows),
    pursuits: Object.freeze(pursuits.map((pursuit) => Object.freeze({ ...pursuit }))),
    witnessDigest: `sha256:${sha256(canonicalJson(witness))}` });
}
