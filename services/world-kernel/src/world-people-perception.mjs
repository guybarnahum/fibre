// Role in Fibre: the World people a Thread can see where it is (world-people
// design, P2 "seen"): the regulars of a public place or the household at
// home, as Gemini's presence physics puts them here now, offered to the
// place's happening call (world.happening, which already runs at every stop)
// so an occasion may come from one of them. No extra model calls and no
// behaviour in code: who they are and what they hold is authored data, what
// they do is the World's happening, and how it lands is the Thread's own.
//
// Bounded reads: the people present (≤ PEOPLE), and the Thread's own recent
// Encounter Stories, read once per call and shared with the 24-hour lately.
import { viewsOf } from "./decision-voices.mjs";

const PEOPLE = 4;
export const STORIES_READ = 24;
const LATELY_DAYS = 14;
const WITH_THEM_LATELY = 3;
const FEATURING_MAX = 2;
const DAY_MS = 86_400_000;
const ENTITY = /^world_person:[A-Za-z0-9][A-Za-z0-9._:-]{0,200}$/u;

// What the World showed of each World person to this Thread in the last two
// weeks, from the featuring of its own occurrence beats, oldest first.
export function featuredLately({ stories, at }) {
  const byPerson = new Map();
  for (const story of stories) {
    if (story === null || Date.parse(story.occurredAt) > Date.parse(at)
      || Date.parse(at) - Date.parse(story.occurredAt) > LATELY_DAYS * DAY_MS) continue;
    for (const beat of story.story?.beats ?? []) {
      for (const ref of beat.featuring ?? []) {
        byPerson.set(ref, [...(byPerson.get(ref) ?? []), { at: story.occurredAt, text: String(beat.text).slice(0, 200) }]);
      }
    }
  }
  for (const [ref, seen] of byPerson) byPerson.set(ref, seen.sort((a, b) => Date.parse(a.at) - Date.parse(b.at)));
  return byPerson;
}

// The people here now, as the happening is told of them, each under a short
// key, and the World entity each key stands for. A name is given only where
// the Thread knows it: its own household. Anyone else it sees as anyone
// would (the woman at the counter) until it learns their name from them,
// never by a count of visits. What a person holds comes in only when it
// touches a view this Thread holds itself (concern-gated: not every visit is
// an argument). Shared (more than one Thread could perceive it): nothing one
// Thread privately knows or holds shapes the scene (Gemini's audit, Dec 28).
export function peopleHere({ livedNowStore, identityStore = null, stories = [], viewerThreadId, hereRef, at, timeZone, shared = false }) {
  const none = Object.freeze({ input: Object.freeze([]), refs: new Map() });
  if (typeof hereRef !== "string" || typeof timeZone !== "string" || typeof livedNowStore?.listPresentWorldPeople !== "function") return none;
  const present = livedNowStore.listPresentWorldPeople({ hereRef, at, timeZone, viewerThreadId, includeFacts: true }).slice(0, PEOPLE);
  if (present.length === 0) return none;
  const ownConcerns = new Set(viewsOf(identityStore?.getCurrentIdentityView?.(viewerThreadId))
    .flatMap((view) => view.concerns ?? []));
  const featured = featuredLately({ stories, at });
  const refs = new Map();
  const input = present.map((person, index) => {
    const key = `p${index + 1}`;
    refs.set(key, Object.freeze({ entityRef: person.entityRef, name: person.displayName, holds: (person.holds ?? []).map((hold) => hold.claim) }));
    const seen = featured.get(person.entityRef) ?? [];
    const holds = shared ? [] : (person.holds ?? []).filter((hold) => (hold.concerns ?? []).some((concern) => ownConcerns.has(concern)))
      .map((hold) => hold.claim);
    const life = (person.recentFacts ?? []).map((fact) => fact.fact).filter((fact) => typeof fact === "string" && fact.trim() !== "");
    const ownHousehold = person.visibility === "private" && person.ownerThreadId === viewerThreadId;
    // A name it learned from them in talk (P3), as the World keeps it.
    const named = ownHousehold || person.nameKnownToViewer === true;
    return Object.freeze({
      key, ...(named && !shared ? { name: person.displayName } : {}), ...(ownHousehold && !shared ? { household: true } : {}),
      ...(person.visibility === "private" && !ownHousehold ? { theirHousehold: true } : {}),
      role: person.role,
      ...(person.manner ? { manner: person.manner } : {}),
      ...(life.length > 0 ? { lifeLately: life } : {}),
      ...(holds.length > 0 ? { holds } : {}),
      ...(shared ? {} : { seenBefore: seen.length }),
      ...(shared || seen.length === 0 ? {} : { withThisPersonLately: seen.slice(-WITH_THEM_LATELY).map((item) => item.text) }),
    });
  });
  return Object.freeze({ input: Object.freeze(input), refs });
}

// The World entities a happening came from, from the keys it returned; an
// unknown or repeated key is the model's error, never guessed at.
export function featuringOf(keys, refs) {
  if (keys === undefined || keys === null) return Object.freeze([]);
  if (!Array.isArray(keys) || keys.length > FEATURING_MAX) throw new TypeError("World happening featuring is invalid");
  const entities = keys.map((key) => {
    const ref = refs.get(key);
    if (ref === undefined) throw new TypeError("World happening featured someone not here");
    return ref.entityRef;
  });
  if (new Set(entities).size !== entities.length) throw new TypeError("World happening featured someone twice");
  return Object.freeze(entities);
}

export const isWorldPersonEntity = (ref) => typeof ref === "string" && ENTITY.test(ref);
