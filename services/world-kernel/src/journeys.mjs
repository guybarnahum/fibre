// Role in Fibre: how long it takes a Thread to get from one place to another,
// from what knows, never a guessed constant (open-world plan, slice O6; G, Dec 26).
//   where:  each end is the innermost place World can locate: a venue at its
//           address, a neighbourhood where the routing service placed it;
//   route:  a routing service times the route by its class (foot, road), once
//           per pair and class, kept as a World fact with its source;
//   way:    the city's own way of going (data/world/ways.json) adds what no
//           service knows: stops and changes (timeFactor) and the wait;
//   near:   two ends in one neighbourhood are a walk around it, as the city's
//           ways say.
// Unknown stays unknown (null): the plan then keeps the Thread's own timing.
// Configured once per runtime (the Worker, a rehearsal); unconfigured, World
// times nothing, as before.
import waysData from "#data/world/ways.json" with { type: "json" };
import { invalidFlightPlanTravel } from "./lived-now.mjs";
import { placeChain } from "./place-containment.mjs";

const MINUTE = 60_000;
let configured = Object.freeze({ facts: null, route: null, ways: waysData });

export function configureJourneys({ facts = null, route = null, ways = waysData } = {}) {
  if (route !== null && typeof route !== "function") throw new TypeError("journey route must be a function");
  configured = Object.freeze({ facts, route, ways });
}

// How people get around a city, or null when no one has said.
export function waysOfGoing(location, ways = configured.ways) {
  const cities = ways?.cities ?? {}, name = location?.locality ?? location?.city ?? null;
  const city = cities[`${location?.countryCode}/${name}`]
    ?? (location?.countryCode ? null : Object.entries(cities).find(([key]) => key.slice(key.indexOf("/") + 1) === name)?.[1]);
  return city ? Object.freeze({ ...city, ways: Object.freeze(city.ways.map((way) => Object.freeze({ ...way }))) }) : null;
}

const located = (place) => Number.isFinite(place?.lat) && Number.isFinite(place?.long)
  && !["city", "neighbourhood"].includes(place.mapPrecision ?? "address");

// The innermost place World can locate for an end: known coordinates, or a
// neighbourhood (a place directly in a city) the routing service can place.
export function locatedEnd({ threadId, ref, livedNowStore, facts = configured.facts, cache = null }) {
  const chain = placeChain({ threadId, ref, livedNowStore, cache });
  for (let i = 0; i < chain.length; i += 1) {
    const { ref: at, place } = chain[i];
    const learned = facts?.location?.(at) ?? null;
    if (learned !== null) return Object.freeze({ ref: at, lat: learned.lat, long: learned.long });
    if (located(place)) return Object.freeze({ ref: at, lat: place.lat, long: place.long });
    const parent = chain[i + 1]?.place;
    if (place?.placeKind === "neighbourhood" && place.displayName) {
      const subCity = place.subCity ?? (parent?.placeKind === "sub_city" ? parent.displayName : null);
      return Object.freeze({
        ref: at,
        address: [place.displayName, subCity, place.locality, place.country].filter(Boolean).join(", "),
        neighbourhood: true,
      });
    }
    if (place && parent?.placeKind === "city" && place.displayName) {
      return Object.freeze({ ref: at, address: [place.displayName, parent.displayName ?? place.locality, place.country].filter(Boolean).join(", "), neighbourhood: true });
    }
  }
  return null;
}

// The journey by one of the city's ways, or null when World cannot know it.
export async function journeyBy({ threadId, fromRef, toRef, way, city, at, livedNowStore, cache = null,
  facts = configured.facts, route = configured.route }) {
  if (fromRef === toRef || !way || !city || facts === null) return null;
  const from = locatedEnd({ threadId, ref: fromRef, livedNowStore, facts, cache });
  const to = locatedEnd({ threadId, ref: toRef, livedNowStore, facts, cache });
  if (from === null || to === null) return null;
  const wait = (way.waitMinutes ?? 0) * MINUTE;
  if (from.ref === to.ref) {
    const near = city.aroundNeighbourhood?.footMinutes;
    return Number.isFinite(near) ? Object.freeze({ ms: near * MINUTE, way: way.name, near: true, source: { data: "ways", city: city.evidence ?? null } }) : null;
  }
  let fact = facts.journey(from.ref, to.ref, way.class);
  if (fact === null && route !== null) {
    let answer = null;
    try {
      answer = await route({ from, to, way: way.class });
    } catch {
      return null;
    }
    if (answer === null) return null;
    facts.recordJourney({ fromRef: from.ref, toRef: to.ref, wayClass: way.class, ms: answer.ms, distanceM: answer.distanceM ?? null,
      source: answer.source, askedAt: at });
    for (const [end, point] of [[from, answer.from], [to, answer.to]]) {
      if (end.neighbourhood && point) facts.recordLocation({ placeRef: end.ref, lat: point.lat, long: point.long, precision: "neighbourhood",
        source: answer.source, locatedAt: at });
    }
    fact = { ms: answer.ms, source: answer.source };
  }
  if (fact === null) return null;
  return Object.freeze({ ms: Math.round(fact.ms * (way.timeFactor ?? 1) + wait), way: way.name, near: false, source: fact.source });
}

const minutes = (ms) => Math.max(1, Math.round(ms / MINUTE));
// The agreed meeting a stop is there for: at the stop's place, starting no
// later than the stop ends; the earliest such (Gemini's audit, Jan 1: a morning
// stop at the same place must not name an afternoon meeting).
export const agreedMeetingAt = (appointments = []) => (stop) => appointments
  .filter((item) => item.placeRef === stop.physicalPlaceRef && Date.parse(item.startsAt) <= Date.parse(stop.endAt))
  .sort((a, b) => a.startsAt.localeCompare(b.startsAt))[0] ?? null;
const meetingThere = (n, item) => item === null || item === undefined ? ""
  : `Stop ${n} is at ${item.placeName}, where the Thread agreed to meet ${item.with} at ${item.startsAt}. `;

// World enacts each journey the plan names: the Thread sets off when the stop
// before ends and the next stop starts on arrival, unless it left more time.
// A stop the journey would swallow is refused, with the time it takes, for the
// Thread to replan. A way the city does not have, or a journey World cannot
// time, leaves the Thread's own timing as it was.
// A stop held to its time (accepted work) is never moved: a journey that would
// make it late is refused the same way. A refusal also says when to leave to
// arrive as the stop starts, and names a meeting the Thread agreed to there
// (m1 appointment probe, Jan 1: told only "leave earlier", the replan dropped it).
export async function enactJourneys({ threadId, stops, ways, city, at, livedNowStore, cache = null, folds = () => false, fixed = () => false,
  meeting = () => null }) {
  if (city === null) return stops;
  for (let i = 1; i < stops.length; i += 1) {
    const previous = stops[i - 1], next = stops[i];
    if (previous.physicalPlaceRef === next.physicalPlaceRef || folds(previous, next)) continue;
    const way = city.ways.find((item) => item.name === ways[i]) ?? null;
    if (way === null) continue;
    const journey = await journeyBy({ threadId, fromRef: previous.physicalPlaceRef, toRef: next.physicalPlaceRef, way, city, at, livedNowStore, cache });
    if (journey === null) continue;
    const arrives = Date.parse(previous.endAt) + journey.ms;
    // A stop planned to be there by an agreed meeting that the journey would
    // make late is refused like held work: moved silently, the Thread never
    // learns it is late (m1-gate-8: planned 07:00, walked in at 07:36).
    const meets = meeting(next) ?? null;
    const lateForMeeting = meets !== null && Date.parse(next.startAt) <= Date.parse(meets.startsAt) && arrives > Date.parse(meets.startsAt);
    const late = lateForMeeting || (fixed(next) ? arrives > Date.parse(next.startAt) : arrives >= Date.parse(next.endAt));
    if (late) {
      const by = lateForMeeting ? meets.startsAt : next.startAt;
      throw invalidFlightPlanTravel(`Getting from stop ${i} to stop ${i + 1} ${way.name} takes about ${minutes(journey.ms)} minutes, `
        + `so leaving at ${previous.endAt} the Thread would arrive at ${new Date(arrives).toISOString()}, `
        + `${lateForMeeting ? `after the meeting there starts at ${meets.startsAt}`
          : fixed(next) ? `after stop ${i + 1} must start at ${next.startAt}` : `after stop ${i + 1} ends at ${next.endAt}`}. `
        + `To arrive by ${by}, it would leave by ${new Date(Date.parse(by) - journey.ms).toISOString()}. `
        + meetingThere(i + 1, meets)
        + "Leave earlier, go another way, or stay where you are.");
    }
    if (arrives > Date.parse(next.startAt)) next.startAt = new Date(arrives).toISOString();
    next.travelFromPrevious ??= `${way.name.charAt(0).toUpperCase()}${way.name.slice(1)}, about ${minutes(journey.ms)} minutes.`;
  }
  return stops;
}
