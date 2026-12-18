import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";

import { normalizeVenueSchedule, programSittings } from "../src/venue-schedule.mjs";
import {
  admitWorldPublicPlace, createLiveWorldGeographyTables, listDiscoverableWorldPublicPlaces,
  setWorldPublicPlaceDiscovery,
} from "../src/live-world-geography.mjs";
import { planningPublicDiscoveries } from "../src/lived-now-service.mjs";

const azmari = { what: "azmari song", days: [0, 1, 2, 3, 4, 5, 6], from: "21:00", to: "03:00" };

test("a venue schedule is bounded, local and canonical", () => {
  assert.deepEqual(normalizeVenueSchedule({}), {});
  assert.deepEqual(normalizeVenueSchedule({ openingHours: [{ days: [6, 2], from: "09:00", to: "16:00" }] }),
    { openingHours: [{ days: [2, 6], from: "09:00", to: "16:00" }] });
  assert.equal(normalizeVenueSchedule({ programs: [{ ...azmari, what: "  azmari song " }] }).programs[0].what, "azmari song");
  for (const bad of [
    { openingHours: [] },
    { openingHours: [{ days: [7], from: "09:00", to: "16:00" }] },
    { openingHours: [{ days: [1, 1], from: "09:00", to: "16:00" }] },
    { openingHours: [{ days: [1], from: "9:00", to: "16:00" }] },
    { openingHours: [{ days: [1], from: "09:00", to: "09:00" }] },
    { openingHours: [{ days: [1], from: "09:00", to: "16:00", note: "x" }] },
    { programs: [{ days: [1], from: "09:00", to: "16:00" }] },
    { programs: [{ ...azmari, weekOfMonth: 6 }] },
    { programs: [{ ...azmari, evidenceRef: "http://insecure.example" }] },
  ]) assert.throws(() => normalizeVenueSchedule(bad), TypeError, JSON.stringify(bad));
});

test("program sittings are read in the venue's own clock, overnight included", () => {
  // Addis Ababa is UTC+3: 21:00 local Friday is 18:00Z; it runs to 00:00Z Saturday.
  const friday = programSittings([azmari], { startAt: "2026-12-18T15:00:00Z", endAt: "2026-12-19T03:00:00Z" }, "Africa/Addis_Ababa");
  assert.deepEqual(friday, [{ day: "Friday", from: "21:00", to: "03:00", what: "azmari song",
    startAt: "2026-12-18T18:00:00.000Z", endAt: "2026-12-19T00:00:00.000Z" }]);
  // A horizon that begins after midnight still sees the sitting begun the evening before.
  const late = programSittings([azmari], { startAt: "2026-12-18T21:00:00Z", endAt: "2026-12-19T06:00:00Z" }, "Africa/Addis_Ababa");
  assert.equal(late[0].day, "Friday");
  // Less than an hour of overlap is not offered.
  assert.deepEqual(programSittings([azmari], { startAt: "2026-12-18T23:30:00Z", endAt: "2026-12-19T08:00:00Z" }, "Africa/Addis_Ababa")
    .filter((s) => s.day === "Friday"), []);
  // A first-Saturday program is on only in the month's first week.
  const poets = { what: "poetry", days: [6], weekOfMonth: 1, from: "14:00", to: "17:00" };
  assert.equal(programSittings([poets], { startAt: "2027-01-02T08:00:00Z", endAt: "2027-01-02T16:00:00Z" }, "Africa/Addis_Ababa").length, 1);
  assert.equal(programSittings([poets], { startAt: "2027-01-09T08:00:00Z", endAt: "2027-01-09T16:00:00Z" }, "Africa/Addis_Ababa").length, 0);
});

test("a listed venue's programs reach the City Guide only for the horizon they fall in", () => {
  const db = new DatabaseSync(":memory:");
  try {
    createLiveWorldGeographyTables(db);
    const place = admitWorldPublicPlace(db, {
      venueIdentity: "music-house-witness", displayName: "A music house", streetAddress: "Meskel Square, Addis Ababa",
      locality: "Addis Ababa", country: "Ethiopia", countryCode: "ET", lat: 9.01, long: 38.76,
      timeZone: "Africa/Addis_Ababa", evidenceRef: "https://example.org/music-house", affordances: ["Live music"],
    });
    const stored = setWorldPublicPlaceDiscovery(db, { placeRef: place.ref, discovery: {
      listed: true, description: "Azmari nights", lastRecommendedAt: "2026-12-01",
      openingHours: [{ days: [0, 1, 2, 3, 4, 5, 6], from: "19:00", to: "03:00" }],
      programs: [{ ...azmari, evidenceRef: "https://example.org/schedule" }],
    } });
    assert.equal(stored.discovery.programs[0].evidenceRef, "https://example.org/schedule");
    assert.throws(() => setWorldPublicPlaceDiscovery(db, { placeRef: place.ref, discovery: {
      listed: true, description: "x", lastRecommendedAt: "2026-12-01", rating: 5 } }), TypeError);
    // What it keeps to read is a fact the same way (audit C3), checked against the Library's shelves.
    assert.throws(() => setWorldPublicPlaceDiscovery(db, { placeRef: place.ref, discovery: {
      listed: true, description: "x", lastRecommendedAt: "2026-12-01", shelves: ["bookshop"] } }), TypeError);
    const store = { listDiscoverablePublicPlaces: (input) => listDiscoverableWorldPublicPlaces(db, input) };
    const where = { locality: "Addis Ababa", countryCode: "ET" };
    const [evening] = planningPublicDiscoveries(store, where, "2026-12-18T15:00:00Z", "2026-12-19T03:00:00Z");
    assert.deepEqual(evening.onDuringThisHorizon, [{ day: "Friday", from: "21:00", to: "03:00", what: "azmari song" }]);
    const [morning] = planningPublicDiscoveries(store, where, "2026-12-18T05:00:00Z", "2026-12-18T12:00:00Z");
    assert.equal(morning.onDuringThisHorizon, undefined, "a program off this horizon was offered");
    const [noEnd] = planningPublicDiscoveries(store, where, "2026-12-18T15:00:00Z");
    assert.equal(noEnd.onDuringThisHorizon, undefined);
  } finally { db.close(); }
});
