// Role in Fibre: Birth Center v4 life course, deterministic half (ADR-0053).
// Fibre owns the facts of a childhood before any model realizes it: the entry
// age, the developmental windows from age 6 to entry, what the world offers in
// each window (EventStructurePool v4, across domains of life), which offers
// the child takes up (weighted by its inherited temperament, outside
// cognition, with a witness), and which pursuits come back in later windows.
// Historical cognition never sees the genome: it receives only what was
// taken. No model call here.
import { inheritedLeanings, pursuitPull } from "#core/src/intrinsic-regulation.mjs";
import { affordanceTried } from "./childhood-affordances.mjs";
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
// A pursuit comes back while the Body still pulls the child to it; one left
// unpractised for this many windows fades.
const KEEP_PULL = -0.1;
const FADES_AFTER = 3;
export const REGARD_SEEN = Object.freeze({ praised: "credited", ignored: "overlooked", corrected_publicly: "corrected_publicly", nobody: null });

// The life course, window by window: Fibre offers, the child takes up by its
// leanings, and after each window the outcomes of its pursuits (how they went,
// how others met them) set, through the Body (core `pursuitPull`), whether
// each pursuit comes back. Pursuits start from what is actually around the
// child (childhood-affordances.mjs). Deterministic by seed and outcomes.
export function createLifeCourse({ threadId, seed, entryAge, urgeProjection = [], around = [] }) {
  const temperament = temperamentOf(urgeProjection);
  const leanings = inheritedLeanings(urgeProjection);
  const pursuits = [];
  const record = [];
  const windows = lifeWindows(entryAge);
  return Object.freeze({
    entryAge, temperament, windows,
    next(window) {
      const windowSeed = `${seed}:${threadId}:${window.windowId}`;
      let offered = sampleEventStructuresV4(undefined, window, { seed: windowSeed, count: OFFERS_PER_WINDOW }).map((item) => item.structure.structureId);
      const live = pursuits.filter((pursuit) => pursuit.continuing).sort((a, b) => b.pull - a.pull);
      for (const pursuit of live) {
        const again = PURSUIT_AGAIN.find((id) => POOL.get(id).structure.developmentalRange.minAge <= window.maxAge && !offered.includes(id));
        if (again) offered = [...offered.slice(0, -1), again];
      }
      const strongest = live[0]?.pull ?? 0;
      const weights = Object.fromEntries(offered.map((id) => [id,
        round((temperament[DOMAIN.get(id)] ?? 1) * (PURSUIT_AGAIN.includes(id) && live.length > 0 ? 1 + Math.max(0, strongest) + 0.3 : 1))]));
      const takenIds = [...offered].map((id) => ({ id, key: unit(`${windowSeed}:take:${id}`) ** (1 / weights[id]) }))
        .sort((a, b) => b.key - a.key).slice(0, TAKEN_PER_WINDOW).map((item) => item.id);
      const assigned = new Set();
      const taken = takenIds.map((id) => {
        const item = { structureId: id, domain: DOMAIN.get(id), abstractSituation: POOL.get(id).structure.abstractSituation };
        if (PURSUIT_START.has(id)) {
          const affordance = affordanceTried({ around, leanings, tried: pursuits.map((p) => p.what), seed: windowSeed });
          if (affordance) {
            const pursuit = { pursuitRef: `pursuit_${pursuits.length + 1}`, what: affordance.what, startedIn: window.windowId,
              lastIn: window.windowId, outcomes: [], pull: 0, continuing: true };
            pursuits.push(pursuit);
            return Object.freeze({ ...item, pursuit: Object.freeze({ pursuitRef: pursuit.pursuitRef, what: pursuit.what, startsNow: true }) });
          }
        }
        if (PURSUIT_AGAIN.includes(id)) {
          const pursuit = live.find((p) => !assigned.has(p.pursuitRef));
          if (pursuit) {
            assigned.add(pursuit.pursuitRef);
            pursuit.lastIn = window.windowId;
            return Object.freeze({ ...item, pursuit: Object.freeze({ pursuitRef: pursuit.pursuitRef, what: pursuit.what, startsNow: false }) });
          }
        }
        return Object.freeze(item);
      });
      record.push({ windowId: window.windowId, offered, weights, taken: takenIds });
      return Object.freeze({ ...window, offered: Object.freeze(offered), weights: Object.freeze(weights), taken: Object.freeze(taken) });
    },
    // outcomes: [{ pursuitRef, progress: 1|0|-1, regard: core regard word | null }]
    settle(window, outcomes = []) {
      const index = windows.findIndex((w) => w.windowId === window.windowId);
      for (const pursuit of pursuits) {
        const now = outcomes.filter((o) => o.pursuitRef === pursuit.pursuitRef);
        if (now.length > 0) {
          pursuit.outcomes.push(...now.map(({ progress, regard }) => ({ progress, regard: regard ?? null })));
          pursuit.pull = pursuitPull({ outcomes: pursuit.outcomes, urgeProjection });
          pursuit.continuing = pursuit.pull > KEEP_PULL;
        } else if (pursuit.continuing && index - windows.findIndex((w) => w.windowId === pursuit.lastIn) >= FADES_AFTER) {
          pursuit.continuing = false;
        }
      }
    },
    pursuits() { return Object.freeze(pursuits.map((p) => Object.freeze({ ...p, outcomes: Object.freeze([...p.outcomes]) }))); },
    witnessDigest() {
      return `sha256:${sha256(canonicalJson({ version: CHILDHOOD_LIFE_COURSE_VERSION, threadId, seed, entryAge, temperament,
        around: around.map((a) => a.what), windows: record, pursuits: pursuits.map((p) => ({ ref: p.pursuitRef, what: p.what, outcomes: p.outcomes })) }))}`;
    },
  });
}

// The whole course with no outcomes yet (every pursuit holds while practised):
// what Fibre offers and the child takes up, for dry runs and checks.
export function planLifeCourse({ threadId, seed, entryAge, urgeProjection = [], around = [] }) {
  const course = createLifeCourse({ threadId, seed, entryAge, urgeProjection, around });
  const windows = course.windows.map((window) => { const planned = course.next(window); course.settle(window, []); return planned; });
  return Object.freeze({ entryAge, temperament: course.temperament, windows: Object.freeze(windows), pursuits: course.pursuits(),
    witnessDigest: course.witnessDigest() });
}

// The household's strata, fixed by Fibre before any model writes the
// household (ADR-0053 §1): faith (in Addis proportions, consistent with the
// naming tradition of the given name), class, family structure, sub-city,
// migration, siblings and birth order, and the parents' occupations by class.
// Drawn by seed per Thread, so a cohort spreads as a city does.
const MUSLIM_NAMES = new Set(["habiba", "hassan", "kadir", "kedir", "ahmed", "mohammed", "muhammad", "abdi", "abdullahi", "fatuma",
  "hawa", "ibrahim", "yusuf", "aisha", "ayesha", "omar", "mariam", "salma", "ali", "hamza", "nasir", "zahra", "jemal", "seid",
  "nuria", "rahma", "sumeya", "jibril", "khadija", "amina", "anwar", "mustafa", "redwan", "hanan", "kemal", "zeyneb"]);
const CHRISTIAN_NAMES = new Set(["nathan", "kaleb", "mikias", "surafel", "dawit", "yonas", "selam", "selamawit", "mekdes", "samuel",
  "daniel", "yohannes", "ruth", "hana", "marta", "abel", "kidus", "tsion", "bethlehem", "eyerusalem", "mihret", "henok", "natnael"]);
const pick = (seed, table) => {
  const total = table.reduce((sum, [, weight]) => sum + weight, 0);
  let roll = unit(seed) * total;
  for (const [value, weight] of table) { roll -= weight; if (roll <= 0) return value; }
  return table.at(-1)[0];
};
const SUBCITIES = ["Addis Ketema", "Akaki Kality", "Arada", "Bole", "Gulele", "Kirkos", "Kolfe Keranio", "Lemi Kura", "Lideta", "Nifas Silk-Lafto", "Yeka"];
const OCCUPATIONS = Object.freeze({
  poor: ["daily labourer", "laundry worker", "street vendor", "night guard", "porter", "domestic worker", "shoe shiner"],
  working: ["minibus driver", "mechanic", "tailor", "market trader", "construction worker", "cook in a restaurant", "hairdresser", "weaver"],
  lower_middle: ["primary school teacher", "nurse", "government clerk", "small shop owner", "police officer", "bank teller", "electrician"],
  middle: ["civil engineer", "accountant", "NGO programme officer", "doctor", "university lecturer", "pharmacist"],
  comfortable: ["owner of an import business", "senior civil servant", "owner of a construction firm", "hotel owner", "surgeon"],
});
export function householdStrataFor({ threadId, seed, name, languages = [] }) {
  const s = (key) => `${seed}:strata:${key}:${threadId}`;
  const given = String(name ?? "").split(/\s+/u)[0].toLowerCase();
  const faith = MUSLIM_NAMES.has(given) ? pick(s("faith"), [["Muslim", 85], ["Ethiopian Orthodox", 10], ["Protestant (P'ente)", 5]])
    : CHRISTIAN_NAMES.has(given) ? pick(s("faith"), [["Ethiopian Orthodox", 70], ["Protestant (P'ente)", 25], ["Catholic", 5]])
      : pick(s("faith"), [["Ethiopian Orthodox", 55], ["Protestant (P'ente)", 22], ["Muslim", 20], ["Catholic", 3]]);
  const klass = pick(s("class"), [["poor", 25], ["working", 35], ["lower_middle", 22], ["middle", 13], ["comfortable", 5]]);
  const structure = pick(s("structure"), [["two parents", 50], ["single mother", 15], ["single father", 3], ["raised by grandparents", 10],
    ["large extended household", 12], ["blended family", 5], ["a parent working abroad", 5]]);
  const region = languages.some((l) => /oromo/iu.test(l)) ? "Oromia" : languages.some((l) => /tigrinya/iu.test(l)) ? "Tigray"
    : pick(s("region"), [["Amhara", 40], ["Gurage zone", 25], ["Sidama", 15], ["Wolaita", 10], ["Harar", 10]]);
  const migration = pick(s("migration"), [["Addis Ababa family for generations", 55], [`parents came to Addis from ${region} before the child was born`, 35],
    [`the family lived some years in ${region} during the child's childhood`, 10]]);
  const siblings = pick(s("siblings"), [[0, 10], [1, 18], [2, 22], [3, 20], [4, 14], [5, 9], [6, 7]]);
  const birthOrder = siblings === 0 ? "only child" : pick(s("order"), [["eldest", 1], ["middle", siblings > 1 ? 1 : 0], ["youngest", 1]]);
  const jobs = OCCUPATIONS[klass];
  const father = jobs[Math.floor(unit(s("father")) * jobs.length)];
  const others = jobs.filter((job) => job !== father);
  const mother = unit(s("mother-home")) < 0.3 ? "homemaker" : others[Math.floor(unit(s("mother")) * others.length)];
  return Object.freeze({ faith, class: klass.replace("_", " "), structure, subCity: SUBCITIES[Math.floor(unit(s("subcity")) * SUBCITIES.length)],
    migration, siblings, birthOrder, parentsOccupations: Object.freeze({ father, mother }) });
}
