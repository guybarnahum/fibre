// Role in Fibre: what each place a Thread could go to could bring it that
// would be new to it (exploration-and-caution design, E4). The hunger is for
// new experience, not for new places: a known place can bring people not yet
// met, books not yet read, something on today; one never been to brings
// itself. World facts only, measured against this Thread's own record, as
// kinds (never names, never prose); the Body decides which are felt (its
// hunger, by its inherited flavour), the Mind whether to go.
//
// Key invariants (for humans & AI):
//   - A kind is offered only where the World can tell it truly: people not
//     met only when the World can say whom this Thread has met; never-done
//     only when it can say what this Thread has done.
//   - Reads: one `hereOf` and at most one indexed `here_ref` read per place,
//     memoized per plan in `cache`.
import { programSittings } from "./venue-schedule.mjs";
import { shelvesOf } from "./venue-shelves.mjs";
import { pursuitsOf } from "./live-world-geography.mjs";
import { hereOf } from "./place-presence.mjs";

// What each kind feeds, by the exploration flavour it answers.
export const COULD_BRING_FLAVOUR = Object.freeze({
  never_been: "places",
  people_not_met: "people",
  books_not_read: "ideas",
  on_today: "ideas",
  not_done: "making",
  // Alive, though nothing in it is new to it yet (E4c prior, Gemini's
  // refinement): regulars there in the horizon, things to pursue there.
  people_there: "people",
  pursuits_here: "making",
});

const slug = (text) => String(text).toLowerCase().normalize("NFKD").replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/gu, "");
// The key a doing first is kept under: the place's own affordance, as authored.
export const doingKey = (affordance) => `doing:${slug(affordance)}`;

// Whether one of its regulars is there at some time in the horizon (their
// own presence windows, as the World holds them; none held, as ever there).
const PRESENT_ENOUGH_MS = 30 * 60_000;
function thereDuring(person, { startAt, endAt, timeZone }) {
  const windows = person.presenceWindows ?? [];
  if (windows.length === 0 || endAt === null || typeof timeZone !== "string") return true;
  return programSittings(windows.map((window) => ({ ...window, what: "there" })), { startAt, endAt }, timeZone,
    { minimumMs: PRESENT_ENOUGH_MS }).length > 0;
}

// Per place ref, the kinds of new experience it could bring this Thread in
// the horizon (an absent ref brings nothing known to be new). Reuses
// `readCache.placePeople` (or a per-call map) so `listWorldPeopleAtHere`
// hits SQLite at most once per distinct `hereRef`.
export function couldBringAt({ threadId, livedNowStore, placeRefs, startAt, endAt = null, neverBeen = () => false, cache = new Map(), readCache = null }) {
  const visited = new Set();
  const peopleCache = readCache?.placePeople instanceof Map ? readCache : { placePeople: new Map() };
  const met = typeof livedNowStore?.metPeopleKeys === "function" ? livedNowStore.metPeopleKeys(threadId) : null;
  const done = typeof livedNowStore?.doneDoingKeys === "function" ? livedNowStore.doneDoingKeys(threadId) : null;
  const found = new Map();
  for (const ref of placeRefs) {
    if (visited.has(ref)) continue;
    visited.add(ref);
    const here = cache.has(ref) ? cache.get(ref) : hereOf(livedNowStore, threadId, ref);
    cache.set(ref, here);
    const place = here?.kind === "public" ? here.place ?? null : null;
    const kinds = [];
    if (neverBeen({ ref })) kinds.push("never_been");
    if (place !== null) {
      if (typeof livedNowStore.listWorldPeopleAtHere === "function") {
        const regulars = livedNowStore.listWorldPeopleAtHere({ hereRef: here.hereRef, cache: peopleCache })
          .filter((person) => person.visibility === "public" && thereDuring(person, { startAt, endAt, timeZone: place.timeZone }));
        if (regulars.length > 0) kinds.push("people_there");
        if (met !== null && regulars.some((person) => !met.has(`world_person:${person.personId}`))) kinds.push("people_not_met");
      }
      if (shelvesOf(place).length > 0) kinds.push("books_not_read");
      const programs = place.discovery?.programs ?? null;
      if (programs && endAt !== null && typeof place.timeZone === "string"
        && programSittings(programs, { startAt, endAt }, place.timeZone).length > 0) kinds.push("on_today");
      if (pursuitsOf(place).length > 0) kinds.push("pursuits_here");
      if (done !== null && pursuitsOf(place).some((item) => !done.has(doingKey(item)))) kinds.push("not_done");
    }
    if (kinds.length > 0) found.set(ref, Object.freeze(kinds));
  }
  return found;
}
