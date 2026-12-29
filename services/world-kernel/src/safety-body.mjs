// Role in Fibre: what the world did to this Thread itself, still with it now,
// and what where it is eases it (exploration-and-caution design, E2): the
// first-hand safety percept core reads (core/src/safety-regulation.mjs).
// Being threatened, harmed or put in danger, as the Thread itself read it
// (its own live happenings: in a meeting, a talk, or an occasion it noticed),
// builds a threat that fades over days with its own persistence. What eases
// it is measured, not decided: whether it is at home and how bonded it is to
// who is home (the same bond the closeness ease reads), a known helper near,
// and whether it is away from where it happened. Read only when there is a
// threat, so an unthreatened life costs one bounded query.
import { DAY_MS, bodyLevel, inheritedHalfLife } from "#core/src/body-level.mjs";
import { HAPPENINGS } from "#core/src/happening.mjs";
import { homeOf, householdHomeWith } from "./household-presence.mjs";
import { bondOf, regardOfOther } from "./social-body.mjs";

const HALF_LIFE_MS = 2 * DAY_MS;
const HALF_LIVES_KEPT = 5;
const FELT_AT_LEAST = 0.02;
const READ = 48;
const HOME_DOORS = Object.freeze(["time", "place", "care"]);
const NEAR_DOORS = Object.freeze(["place", "conversation"]);
const round = (value) => Math.round(value * 1e6) / 1e6;

// The Thread's own hurts in the window, oldest first.
export function ownHurts({ experienceStore, threadId, since, until }) {
  if (typeof experienceStore?.listLiveHappenings !== "function") return [];
  return experienceStore.listLiveHappenings(threadId, null, { since, before: until, limit: READ })
    .filter((row) => row.subject === "self" && HAPPENINGS[row.happened]?.self?.safety > 0);
}

// The first-hand safety percept at `at`, or null when nothing threatens it.
export function safetyPercept({ experienceStore, livedNowStore, threadId, currentSituation, at, persistence = 0, readCache = null }) {
  const halfLife = inheritedHalfLife(HALF_LIFE_MS, persistence);
  const since = new Date(Date.parse(at) - HALF_LIVES_KEPT * halfLife).toISOString();
  const hurts = ownHurts({ experienceStore, threadId, since, until: at });
  if (hurts.length === 0) return null;
  const threat = bodyLevel({ at, halfLife, bound: { min: 0, max: 1 },
    events: hurts.map((row) => ({ at: row.at, size: HAPPENINGS[row.happened].self.safety })) }).level;
  if (!(threat >= FELT_AT_LEAST)) return null;
  const placeRef = currentSituation?.location?.kind === "place" ? currentSituation.location.placeRef : null;
  const home = placeRef === null ? null : homeOf({ threadId, placeRef, livedNowStore });
  const bondWith = (ref, doors) => bondOf({ regard: regardOfOther({ experienceStore, livedNowStore, threadId, other: ref, at }), doors });
  // Who of its household is home with it, and how bonded it is to them.
  const household = home === null ? [] : householdHomeWith({ threadId, situation: currentSituation, at, livedNowStore, cache: readCache });
  const homeBond = Math.max(0, ...household.filter((m) => typeof m.entityRef === "string").map((m) => bondWith(m.entityRef, HOME_DOORS)));
  // Anyone known here who could help: at home its household; elsewhere the
  // people of this place it has come to know.
  const venueRef = home === null && placeRef !== null ? livedNowStore.getWorldPlace?.(threadId, placeRef, { required: false })?.physicalVenue?.ref ?? null : null;
  const near = venueRef === null || typeof livedNowStore.listPresentWorldPeople !== "function" ? []
    : livedNowStore.listPresentWorldPeople({ hereRef: venueRef, at, viewerThreadId: threadId, includeFacts: false, limit: 4 });
  const helperBond = home !== null ? homeBond : Math.max(0, ...near.map((person) => bondWith(person.entityRef, NEAR_DOORS)));
  // Away from where the latest hurt happened.
  const latest = hurts.at(-1);
  const then = livedNowStore.getPreviousSituation?.(threadId, new Date(Date.parse(latest.at) + 1).toISOString()) ?? null;
  const thenRef = then?.location?.kind === "place" ? then.location.placeRef : null;
  const distance = thenRef === null || placeRef === null ? 0 : thenRef === placeRef ? 0 : 1;
  return Object.freeze({ threat: round(threat), atHome: home !== null, homeBond: round(homeBond), helperBond: round(helperBond), distance,
    evidenceRefs: Object.freeze([...new Set(hurts.slice(-3).map((row) => `live:${row.happeningId}`))]) });
}
