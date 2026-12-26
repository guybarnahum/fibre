import assert from "node:assert/strict";
import test from "node:test";
import { homesOf, venuesOf } from "./journey-probe.mjs";

test("the lab's home neighbourhoods, once each, and its city's located venues", () => {
  const candidates = [{ civil: { birthPlace: "Addis Ababa, Ethiopia" }, household: { home: { neighbourhoodName: "Kirkos" } } },
    { civil: { birthPlace: "Addis Ababa, Ethiopia" }, household: { home: { neighbourhoodName: "Kirkos" } } },
    { civil: { birthPlace: "Addis Ababa, Ethiopia" }, household: { home: { neighbourhoodName: "Yeka" } } },
    { civil: { birthPlace: "Addis Ababa, Ethiopia" }, household: { home: {} } }];
  assert.deepEqual(homesOf(candidates).map((home) => home.address), ["Kirkos, Addis Ababa, Ethiopia", "Yeka, Addis Ababa, Ethiopia"]);
  const venues = venuesOf([{ displayName: "Merkato", locality: "Addis Ababa", lat: 9.03, long: 38.74 },
    { displayName: "Barbican", locality: "London", lat: 51.5, long: -0.09 }, { displayName: "Nowhere", locality: "Addis Ababa" }], "Addis Ababa, Ethiopia", 6);
  assert.deepEqual(venues.map((venue) => venue.name), ["Merkato"]);
});
