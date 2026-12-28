// Role in Fibre: who of a Thread's household is home at a moment, derived
// from the household World admitted with its childhood (ADR-0053): each
// member's role and occupation, read against the local hour and day. World
// attests who is there; it never authors what they say or do (the household
// are not acting persons yet). No table, no model call, no write.
// Design: docs/operations/lived-at-home-and-alone-design.md (A).
import { canonicalJson, sha256 } from "./persistence-common.mjs";

const fact = (relation, key) => {
  const line = (relation.relationshipFacts ?? []).find((item) => typeof item === "string" && item.startsWith(`${key}:`));
  return line === undefined ? null : line.slice(key.length + 1).trim();
};

// What takes a member out of the house by day. Genesis states it as a fact
// (daily_schedule, Dec 24); for lives admitted before, it is read from the
// occupation: at home (retired, a homemaker, none), at school only, or else
// at work, whatever the trade (Gemini's catch: a pharmacist, a hairdresser).
const SCHEDULES = new Set(["home", "works", "studies"]);
export function dayOf(occupation) {
  const text = String(occupation ?? "").toLowerCase().trim();
  if (text === "" || /retired|homemaker|housewife|unemployed|not working|\bnone\b|infant|toddler|baby|too young|disabled|\bill\b/u.test(text)) return "home";
  if (/student|school|pupil|college|university/u.test(text) && !/work|job|sell|assist|help|labou?r|earn|trade|shop|stall/u.test(text)) return "studies";
  return "works";
}

// Whether a member lives at this home now. Genesis records where each lives
// (lives_at), usually as an area of the city: one who grew up here but whose
// area is not the home's (an adult sibling moved across town) is not home.
// With no lives_at, having lived with it as a child decides.
const plain = (text) => String(text ?? "").toLowerCase().normalize("NFKD").replace(/[^a-z0-9 ]+/gu, " ").replace(/\s+/gu, " ").trim();
function livesHere(livesAt, homeNames) {
  if (livesAt === null) return true;
  if (/\b(family|our|the) (home|flat|house|compound|room|rooms)\b/iu.test(livesAt)) return true;
  const area = plain(livesAt.split(",")[0].replace(/\b(area|sub city|subcity|neighbou?rhood|quarter)\b/giu, ""));
  return area.length >= 3 && homeNames.some((name) => ` ${plain(name)} `.includes(` ${area} `));
}

// The household now: the people of its childhood who were alive when it
// entered the World and live at this home (v4 facts). A parent living separately is not home. Relations without these
// facts (v3) are left out.
// Genesis states whether each lives at this home now (lives_at_home, Dec 24);
// for lives admitted before, it is read from lives_at.
const livesAtHome = (relation, homeNames) => {
  const stated = fact(relation, "lives_at_home");
  if (stated === "yes" || stated === "no") return stated === "yes";
  return fact(relation, "lived_with_child") === "yes"
    && (homeNames.length === 0 || livesHere(fact(relation, "lives_at"), homeNames));
};
export function householdOf(relations = [], { homeNames = [] } = {}) {
  return Object.freeze(relations.filter((relation) => fact(relation, "alive_at_entry") === "yes"
    && livesAtHome(relation, homeNames)
    && typeof relation.relatedParty?.partyId === "string")
    .map((relation) => Object.freeze({
      partyId: relation.relatedParty.partyId,
      name: relation.relatedParty.displayName ?? null,
      role: fact(relation, "role") ?? relation.relationKind,
      day: SCHEDULES.has(fact(relation, "daily_schedule")) ? fact(relation, "daily_schedule") : dayOf(fact(relation, "occupation")),
      relationRef: relation.relationId,
    })));
}

function localTime(at, timeZone) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-GB", {
    timeZone, hour: "2-digit", minute: "2-digit", weekday: "short", year: "numeric", month: "2-digit", day: "2-digit", hourCycle: "h23",
  }).formatToParts(new Date(at)).map((part) => [part.type, part.value]));
  return { minutes: Number(parts.hour) * 60 + Number(parts.minute), weekday: parts.weekday, date: `${parts.year}-${parts.month}-${parts.day}` };
}

// About one day in seven, a worker stays home: drawn from the member and the
// local date, so every reading of that day finds the same.
const STAYS_HOME = 1 / 7;
const staysHome = (partyId, date) => parseInt(sha256(canonicalJson({ partyId, date, draw: "stays-home" })).slice(0, 8), 16) / 0x100000000 < STAYS_HOME;

export function membersHomeAt(members, { at, timeZone }) {
  const { minutes, weekday, date } = localTime(at, timeZone);
  const night = minutes < 6 * 60 || minutes >= 19 * 60;
  return Object.freeze(members.filter((member) => {
    if (night || member.day === "home") return true;
    if (member.day === "works") return weekday === "Sun" || minutes < 7 * 60 || minutes >= 18 * 60 || staysHome(member.partyId, date);
    return weekday === "Sat" || weekday === "Sun" || minutes < 7 * 60 || minutes >= 13 * 60;
  }));
}

// Its home, where it is: its private place, or a part of it (a yard, a
// cooking corner) admitted as a child of that place. Null elsewhere.
export function homeOf({ threadId, placeRef, livedNowStore }) {
  if (typeof livedNowStore?.getPrivatePlace !== "function") return null;
  const own = livedNowStore.getPrivatePlace(threadId, placeRef);
  if (own !== null && own !== undefined) return { ref: placeRef, private: own };
  const parentRef = livedNowStore.getWorldPlace?.(threadId, placeRef, { required: false })?.parentRef ?? null;
  const parent = parentRef === null ? null : livedNowStore.getPrivatePlace(threadId, parentRef);
  return parent === null || parent === undefined ? null : { ref: parentRef, private: parent };
}

// What a pass reads once per Thread and place (Gemini's rows-read audit,
// Dec 25: about 100 rows a frame without it): where its home is from each
// place, and its household. A BodyReadCache carries these for a whole pass.
export const createHouseholdReads = () => ({ homes: new Map(), household: new Map() });

// Who of its household is home with this Thread, where it is at `at`: only
// at its own home, awake.
export function householdHomeWith({ threadId, situation, at, livedNowStore, cache = null }) {
  if (situation?.location?.kind !== "place" || situation.wakefulness === "asleep") return [];
  if (typeof livedNowStore?.listHousehold !== "function") return [];
  const reads = cache?.homes instanceof Map && cache?.household instanceof Map ? cache : createHouseholdReads();
  const homeKey = `${threadId}\0${situation.location.placeRef}`;
  if (!reads.homes.has(homeKey)) reads.homes.set(homeKey, homeOf({ threadId, placeRef: situation.location.placeRef, livedNowStore }));
  const home = reads.homes.get(homeKey);
  if (home === null || typeof home.private.timeZone !== "string") return [];
  // Prefer `world_people` when this home has admitted household World people
  // (one source of truth across P0/P1 and Body regulation); fall back to legacy
  // `life_relation_records` only for pre-P0 lives.
  if (typeof livedNowStore.listWorldPeopleAtHere === "function"
    && typeof livedNowStore.listPresentWorldPeople === "function") {
    const anchored = livedNowStore.listWorldPeopleAtHere({
      hereRef: home.ref,
      viewerThreadId: threadId,
      at,
      cache,
    });
    if (anchored.length > 0) {
      return Object.freeze(livedNowStore.listPresentWorldPeople({
        hereRef: home.ref,
        at,
        timeZone: home.private.timeZone,
        viewerThreadId: threadId,
        includeFacts: false,
        cache,
      }).map((person) => Object.freeze({
        partyId: person.sourcePartyId ?? person.personId,
        personId: person.personId,
        entityRef: person.entityRef,
        name: person.displayName,
        role: person.role,
        relationRef: person.sourceRelationId,
        presenceSource: person.presenceSource,
        holds: person.holds,
      })));
    }
  }
  const membersKey = `${threadId}\0${home.ref}`;
  let members = reads.household.get(membersKey);
  if (members === undefined) {
    const place = livedNowStore.getWorldPlace?.(threadId, home.ref, { required: false }) ?? null;
    const area = place?.parentRef ? livedNowStore.getWorldPlace?.(threadId, place.parentRef, { required: false }) : null;
    const homeNames = [place?.displayName, area?.displayName, home.private.specificPlace].filter((name) => typeof name === "string");
    members = householdOf(livedNowStore.listHousehold(threadId), { homeNames });
    reads.household.set(membersKey, members);
  }
  return membersHomeAt(members, { at, timeZone: home.private.timeZone });
}
