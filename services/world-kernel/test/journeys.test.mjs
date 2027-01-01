import assert from "node:assert/strict";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import { createJourneyTables, journeyFacts } from "../src/journey-store.mjs";
import { agreedMeetingAt, enactJourneys, journeyBy, locatedEnd, waysOfGoing } from "../src/journeys.mjs";

// A city, two neighbourhoods in it, a home and a stall in one of them, and a
// venue at its address (as childhood admission and the City Guide make them).
const PLACES = {
  wpl_city: { placeKind: "city", displayName: "Addis Ababa", locality: "Addis Ababa", country: "Ethiopia", lat: 9.03, long: 38.74, mapPrecision: "city" },
  wpl_kirkos: { placeKind: "place", displayName: "Kirkos", locality: "Addis Ababa", country: "Ethiopia", lat: 9.03, long: 38.74, mapPrecision: "city", parentRef: "wpl_city" },
  wpl_home: { placeKind: "place", displayName: "the family's two rooms in Kirkos", locality: "Addis Ababa", country: "Ethiopia", lat: 9.03, long: 38.74, mapPrecision: "city", parentRef: "wpl_kirkos", scale: "compound" },
  wpl_stall: { placeKind: "place", displayName: "the radio stall at the market", locality: "Addis Ababa", country: "Ethiopia", lat: 9.03, long: 38.74, mapPrecision: "city", parentRef: "wpl_kirkos" },
  wpl_merkato: { placeKind: "public_venue", displayName: "Addis Merkato", locality: "Addis Ababa", country: "Ethiopia", lat: 9.0319, long: 38.738 },
};
const livedNowStore = { getWorldPlace: (_t, ref) => PLACES[ref] ?? null, getPrivatePlace: (_t, ref) => (ref === "wpl_home" ? { ref } : null) };
const city = waysOfGoing({ countryCode: "ET", locality: "Addis Ababa" });
const way = (name) => city.ways.find((item) => item.name === name);
function facts() { const database = new DatabaseSync(":memory:"); createJourneyTables(database); return journeyFacts(database); }
const AT = "2026-12-22T05:00:00.000Z";

test("the city's ways, found by code and locality or by city name; none for a city no one described", () => {
  assert.ok(city.ways.some((item) => item.name === "minibus taxi" && item.class === "road"));
  assert.equal(waysOfGoing({ city: "Addis Ababa", country: "Ethiopia" }).ways.length, city.ways.length);
  assert.equal(waysOfGoing({ countryCode: "GE", locality: "Tbilisi" }), null);
});

test("an end is located at its venue's address, or at its neighbourhood for the routing service to place", () => {
  assert.deepEqual({ ...locatedEnd({ threadId: "t", ref: "wpl_merkato", livedNowStore, facts: facts() }) }, { ref: "wpl_merkato", lat: 9.0319, long: 38.738 });
  assert.deepEqual({ ...locatedEnd({ threadId: "t", ref: "wpl_stall", livedNowStore, facts: facts() }) },
    { ref: "wpl_kirkos", address: "Kirkos, Addis Ababa, Ethiopia", neighbourhood: true });
});

test("a journey is asked once, kept with its source, places the neighbourhood, and adds the way's stops and wait", async () => {
  const known = facts(), asked = [];
  const route = async (ask) => { asked.push(ask); return { ms: 22 * 60_000, distanceM: 6000, from: { lat: 9.0025, long: 38.763 }, to: { lat: 9.0319, long: 38.738 }, source: { provider: "google-routes", travelMode: "DRIVE" } }; };
  const first = await journeyBy({ threadId: "t", fromRef: "wpl_home", toRef: "wpl_merkato", way: way("minibus taxi"), city, at: AT, livedNowStore, facts: known, route });
  assert.equal(first.ms, Math.round(22 * 60_000 * 1.4 + 10 * 60_000));
  assert.equal(asked.length, 1);
  assert.deepEqual(asked[0].from, { ref: "wpl_kirkos", address: "Kirkos, Addis Ababa, Ethiopia", neighbourhood: true });
  assert.equal(asked[0].way, "road");
  assert.deepEqual({ ...known.location("wpl_kirkos") }, { lat: 9.0025, long: 38.763, precision: "neighbourhood", source: { provider: "google-routes", travelMode: "DRIVE" } });
  const again = await journeyBy({ threadId: "t", fromRef: "wpl_home", toRef: "wpl_merkato", way: way("bajaj"), city, at: AT, livedNowStore, facts: known, route });
  assert.equal(asked.length, 1, "the same route was asked again");
  assert.equal(again.ms, Math.round(22 * 60_000 * 1.15 + 3 * 60_000));
});

test("within one neighbourhood it is a walk around it; with no answer World knows nothing", async () => {
  const near = await journeyBy({ threadId: "t", fromRef: "wpl_home", toRef: "wpl_stall", way: way("on foot"), city, at: AT, livedNowStore, facts: facts(), route: async () => { throw new Error("not asked"); } });
  assert.equal(near.ms, city.aroundNeighbourhood.footMinutes * 60_000);
  assert.equal(await journeyBy({ threadId: "t", fromRef: "wpl_home", toRef: "wpl_merkato", way: way("on foot"), city, at: AT, livedNowStore, facts: facts(), route: async () => null }), null);
  assert.equal(await journeyBy({ threadId: "t", fromRef: "wpl_home", toRef: "wpl_merkato", way: way("on foot"), city, at: AT, livedNowStore, facts: facts(), route: async () => { throw new Error("quota"); } }), null);
});

test("World enacts the journey: the next stop starts on arrival; a stop it would swallow, or work it would make late, is refused for the Thread to replan", async () => {
  const known = facts();
  known.recordJourney({ fromRef: "wpl_kirkos", toRef: "wpl_merkato", wayClass: "foot", ms: 75 * 60_000, source: { provider: "google-routes" }, askedAt: AT });
  const stop = (ref, startAt, endAt) => ({ physicalPlaceRef: ref, startAt, endAt, travelFromPrevious: null });
  const ride = async (stops, ways, fixed) => {
    const { configureJourneys } = await import("../src/journeys.mjs");
    configureJourneys({ facts: known, route: null });
    try { return await enactJourneys({ threadId: "t", stops, ways, city, at: AT, livedNowStore, fixed }); } finally { configureJourneys({}); }
  };
  const day = [stop("wpl_home", "2026-12-22T02:30:00.000Z", "2026-12-22T05:00:00.000Z"), stop("wpl_merkato", "2026-12-22T05:00:00.000Z", "2026-12-22T09:00:00.000Z")];
  await ride(day, ["", "on foot"]);
  assert.equal(day[1].startAt, "2026-12-22T06:15:00.000Z");
  assert.equal(day[1].travelFromPrevious, "On foot, about 75 minutes.");
  const later = [stop("wpl_home", "2026-12-22T02:30:00.000Z", "2026-12-22T05:00:00.000Z"), stop("wpl_merkato", "2026-12-22T07:00:00.000Z", "2026-12-22T09:00:00.000Z")];
  await ride(later, ["", "on foot"]);
  assert.equal(later[1].startAt, "2026-12-22T07:00:00.000Z", "a Thread that set off later was moved");
  const short = [stop("wpl_home", "2026-12-22T02:30:00.000Z", "2026-12-22T05:00:00.000Z"), stop("wpl_merkato", "2026-12-22T05:00:00.000Z", "2026-12-22T06:00:00.000Z")];
  await assert.rejects(ride(short, ["", "on foot"]), (error) => error.fibreReason === "flight_plan_travel_infeasible" && /about 75 minutes/u.test(error.message));
  await assert.rejects(ride([stop("wpl_home", "2026-12-22T02:30:00.000Z", "2026-12-22T05:00:00.000Z"), stop("wpl_merkato", "2026-12-22T05:30:00.000Z", "2026-12-22T09:00:00.000Z")],
    ["", "on foot"], () => true), /must start at/u);
  const unnamed = [stop("wpl_home", "2026-12-22T02:30:00.000Z", "2026-12-22T05:00:00.000Z"), stop("wpl_merkato", "2026-12-22T05:00:00.000Z", "2026-12-22T09:00:00.000Z")];
  await ride(unnamed, ["", "a flying carpet"]);
  assert.equal(unnamed[1].startAt, "2026-12-22T05:00:00.000Z", "a way the city does not have was timed");
});

test("a refused journey says when to leave to arrive, and names a meeting agreed there", async () => {
  const known = facts();
  known.recordJourney({ fromRef: "wpl_kirkos", toRef: "wpl_merkato", wayClass: "foot", ms: 75 * 60_000, source: { provider: "google-routes" }, askedAt: AT });
  const stop = (ref, startAt, endAt) => ({ physicalPlaceRef: ref, startAt, endAt, travelFromPrevious: null });
  const { configureJourneys } = await import("../src/journeys.mjs");
  configureJourneys({ facts: known, route: null });
  const short = () => [stop("wpl_home", "2026-12-22T02:30:00.000Z", "2026-12-22T05:00:00.000Z"), stop("wpl_merkato", "2026-12-22T05:00:00.000Z", "2026-12-22T06:00:00.000Z")];
  try {
    await assert.rejects(enactJourneys({ threadId: "t", stops: short(), ways: ["", "on foot"], city, at: AT, livedNowStore }),
      (error) => /To arrive by 2026-12-22T05:00:00.000Z, it would leave by 2026-12-22T03:45:00.000Z\./u.test(error.message)
        && !/agreed to meet/u.test(error.message));
    const meeting = (next) => next.physicalPlaceRef === "wpl_merkato"
      ? { placeName: "the market café", with: "a friend", startsAt: "2026-12-22T05:00:00.000Z" } : null;
    await assert.rejects(enactJourneys({ threadId: "t", stops: short(), ways: ["", "on foot"], city, at: AT, livedNowStore, meeting }),
      (error) => /Stop 2 is at the market café, where the Thread agreed to meet a friend at 2026-12-22T05:00:00.000Z\. Leave earlier/u.test(error.message));
  } finally { configureJourneys({}); }
});

test("a journey that would make the Thread late for a meeting it planned to be on time for is refused, not moved", async () => {
  const known = facts();
  known.recordJourney({ fromRef: "wpl_kirkos", toRef: "wpl_merkato", wayClass: "foot", ms: 36 * 60_000, source: { provider: "google-routes" }, askedAt: AT });
  const stop = (ref, startAt, endAt) => ({ physicalPlaceRef: ref, startAt, endAt, travelFromPrevious: null });
  const meeting = (next) => next.physicalPlaceRef === "wpl_merkato"
    ? { placeName: "the market café", with: "a friend", startsAt: "2026-12-22T07:00:00.000Z" } : null;
  const day = (startAt) => [stop("wpl_home", "2026-12-22T05:00:00.000Z", "2026-12-22T07:00:00.000Z"), stop("wpl_merkato", startAt, "2026-12-22T09:30:00.000Z")];
  const { configureJourneys } = await import("../src/journeys.mjs");
  configureJourneys({ facts: known, route: null });
  try {
    await assert.rejects(enactJourneys({ threadId: "t", stops: day("2026-12-22T07:00:00.000Z"), ways: ["", "on foot"], city, at: AT, livedNowStore, meeting }),
      (error) => error.fibreReason === "flight_plan_travel_infeasible"
        && /would arrive at 2026-12-22T07:36:00\.000Z, after the meeting there starts at 2026-12-22T07:00:00\.000Z\. To arrive by 2026-12-22T07:00:00\.000Z, it would leave by 2026-12-22T06:24:00\.000Z\./u.test(error.message));
    const late = day("2026-12-22T07:40:00.000Z");
    await enactJourneys({ threadId: "t", stops: late, ways: ["", "on foot"], city, at: AT, livedNowStore, meeting });
    assert.equal(late[1].startAt, "2026-12-22T07:40:00.000Z", "a Thread that chose to come late is its own choice");
    const plain = day("2026-12-22T07:00:00.000Z");
    await enactJourneys({ threadId: "t", stops: plain, ways: ["", "on foot"], city, at: AT, livedNowStore });
    assert.equal(plain[1].startAt, "2026-12-22T07:36:00.000Z", "with no meeting there, the stop starts on arrival as before");
  } finally { configureJourneys({}); }
});

test("a stop is there for the earliest agreed meeting at its place that starts before it ends", () => {
  const at = (placeRef, startsAt) => ({ placeRef, startsAt, placeName: "p", with: "w" });
  const find = agreedMeetingAt([at("wpl_cafe", "2026-12-22T12:00:00.000Z"), at("wpl_cafe", "2026-12-22T09:00:00.000Z"), at("wpl_park", "2026-12-22T06:00:00.000Z")]);
  const stop = (physicalPlaceRef, startAt, endAt) => ({ physicalPlaceRef, startAt, endAt });
  assert.equal(find(stop("wpl_cafe", "2026-12-22T05:00:00.000Z", "2026-12-22T06:00:00.000Z")), null, "a morning stop named an afternoon meeting");
  assert.equal(find(stop("wpl_cafe", "2026-12-22T08:30:00.000Z", "2026-12-22T13:00:00.000Z")).startsAt, "2026-12-22T09:00:00.000Z");
  assert.equal(find(stop("wpl_park", "2026-12-22T06:00:00.000Z", "2026-12-22T07:00:00.000Z")).startsAt, "2026-12-22T06:00:00.000Z");
  assert.equal(find(stop("wpl_home", "2026-12-22T06:00:00.000Z", "2026-12-22T07:00:00.000Z")), null);
  assert.equal(agreedMeetingAt()(stop("wpl_cafe", "2026-12-22T06:00:00.000Z", "2026-12-22T13:00:00.000Z")), null);
});
