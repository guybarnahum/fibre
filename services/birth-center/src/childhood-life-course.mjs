// Role in Fibre: Birth Center v4 life course, deterministic half (ADR-0053).
// Fibre owns the facts of a childhood before any model realizes it: the entry
// age, the birth date, the developmental windows from age 6 to entry, the
// household's strata, and what the world offers in each window
// (EventStructurePool v4, across domains of life). Which of it the child
// takes up is lived, not drawn here: its cognition realizes what it did, and
// its own Body feels how it went (childhood-body.mjs). Historical cognition
// never sees the genome. No model call here.
import { GENESIS_EVENT_STRUCTURE_POOL_V4, sampleEventStructuresV4, sha256 } from "./genesis-development-contracts.mjs";

export const CHILDHOOD_LIFE_COURSE_VERSION = "fibre-childhood-life-course-v2";
export const WINDOW_COUNT = 14;
export const HISTORY_START_AGE = 6;
export const ENTRY_AGE_RANGE = Object.freeze({ min: 18, max: 45 });
const OFFERS_PER_WINDOW = 8;
const unit = (seed) => parseInt(sha256(seed).slice(0, 12), 16) / 2 ** 48;
const round = (value) => Math.round(value * 1000) / 1000;

// Entry age: a Fibre fact per birth, spread over the stratum (deterministic by
// the Thread and the re-genesis instant).
export function entryAgeFor({ threadId, seed }) {
  const span = ENTRY_AGE_RANGE.max - ENTRY_AGE_RANGE.min + 1;
  return ENTRY_AGE_RANGE.min + Math.floor(unit(`${seed}:entry-age:${threadId}`) * span);
}

const MONTH_DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

// The birth date for an entry age at the re-genesis instant. A clean start
// (ADR-0053 §7) is a new life: its birthday is drawn by seed per Thread over
// the year, never carried from the earlier birth (48 of the 88 staging
// Threads shared one, Dec 21).
export function birthDateFor({ threadId, seed, entryAge, reGenesisAt }) {
  const age = Math.trunc(Number(entryAge));
  if (!Number.isSafeInteger(age) || age < ENTRY_AGE_RANGE.min || age > ENTRY_AGE_RANGE.max) {
    throw new TypeError(`re-genesis entryAge must be an integer in ${ENTRY_AGE_RANGE.min}..${ENTRY_AGE_RANGE.max} (got ${entryAge})`);
  }
  const at = new Date(reGenesisAt);
  if (!Number.isFinite(at.getTime())) {
    throw new TypeError("reGenesisAt must be an ISO-8601 UTC timestamp");
  }
  let dayOfYear = Math.floor(unit(`${seed}:birthday:${threadId}`) * 365);
  let month = 0;
  while (dayOfYear >= MONTH_DAYS[month]) { dayOfYear -= MONTH_DAYS[month]; month += 1; }
  const day = dayOfYear + 1;
  const atMonth = at.getUTCMonth() + 1, atDay = at.getUTCDate();
  const birthdayAlreadyPassed = month + 1 < atMonth || (month + 1 === atMonth && day <= atDay);
  const year = at.getUTCFullYear() - age - (birthdayAlreadyPassed ? 0 : 1);
  return `${String(year).padStart(4, "0")}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function lifeWindows(entryAge) {
  const span = entryAge - HISTORY_START_AGE;
  return Object.freeze(Array.from({ length: WINDOW_COUNT }, (_, index) => Object.freeze({
    windowId: `window_${String(index + 1).padStart(2, "0")}`,
    minAge: round(HISTORY_START_AGE + (index * span) / WINDOW_COUNT),
    maxAge: round(HISTORY_START_AGE + ((index + 1) * span) / WINDOW_COUNT - 0.001),
  })));
}

export const DOMAIN = new Map(GENESIS_EVENT_STRUCTURE_POOL_V4.map((item) => [item.structure.structureId, item.domain]));
const POOL = new Map(GENESIS_EVENT_STRUCTURE_POOL_V4.map((item) => [item.structure.structureId, item]));

// What the world offers a child in one window: abstract situations across
// the domains of life, drawn by seed (deterministic, witnessed). The child
// does not take them by any weight of Fibre's; it lives what it does.
export function offersFor({ threadId, seed, window }) {
  return Object.freeze(sampleEventStructuresV4(undefined, window, { seed: `${seed}:${threadId}:${window.windowId}`, count: OFFERS_PER_WINDOW })
    .map((item) => Object.freeze({ structureId: item.structure.structureId, domain: DOMAIN.get(item.structure.structureId),
      abstractSituation: POOL.get(item.structure.structureId).structure.abstractSituation })));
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
