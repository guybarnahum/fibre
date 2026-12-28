import assert from "node:assert/strict";
import test from "node:test";
import { PLACES_SCHEMA, checkedPlaces } from "./author-neighbourhood-places.mjs";

const place = (displayName, extra = {}) => ({ displayName, kind: "market", description: "Stalls of grain, spices and used clothes along the lane.",
  affordances: ["Food shopping", "Talk"], openingHours: [{ days: [1, 2, 3, 4, 5, 6], from: "07:00", to: "19:00" }], programs: [],
  properName: false, evidenceRef: null, ...extra });

test("a neighbourhood's common places are checked as World will check them: no repeats, real hours, no evidence without a proper name", () => {
  const places = checkedPlaces({ places: [place("the Kirkos market"), place("the neighbourhood's Orthodox church", { kind: "church",
    openingHours: [{ days: [0], from: "05:00", to: "12:00" }], programs: [{ what: "Sunday liturgy", days: [0], from: "06:00", to: "10:00" }] })] },
  { neighbourhood: "Kirkos" });
  assert.deepEqual(places.map((item) => [item.displayName, item.neighbourhood, item.programs?.[0]?.what ?? null]),
    [["the Kirkos market", "Kirkos", null], ["the neighbourhood's Orthodox church", "Kirkos", "Sunday liturgy"]]);
  assert.throws(() => checkedPlaces({ places: [place("the Kirkos market"), place("The Kirkos Market")] }, { neighbourhood: "Kirkos" }), /repeats/u);
  assert.throws(() => checkedPlaces({ places: [place("a café", { evidenceRef: "https://example.org" })] }, { neighbourhood: "Kirkos" }), /no proper name/u);
  assert.throws(() => checkedPlaces({ places: [place("a café", { openingHours: [{ days: [1], from: "25:00", to: "26:00" }] })] }, { neighbourhood: "Kirkos" }), /HH:MM/u);
  assert.equal(PLACES_SCHEMA.properties.places.minItems, 4);
});

test("the neighbourhoods are the ones Fibre's lives were born into, from structured fields, each once, with the city from Fibre's locality data", async () => {
  const { neighbourhoodsOf } = await import("./author-neighbourhood-places.mjs");
  const born = (neighbourhoodName, birthPlace) => ({ civil: { birthPlace }, household: { home: { neighbourhoodName } } });
  assert.deepEqual(neighbourhoodsOf([born("Kirkos", "Addis Ababa, Ethiopia"), born("Kirkos", "Addis Ababa, Ethiopia"), born("Lideta", "Addis Ababa, Ethiopia"),
    born("Nowhere", "Atlantis, Sea"), { civil: { birthPlace: "Addis Ababa, Ethiopia" }, household: { home: {} } }]),
  [{ neighbourhood: "Kirkos", locality: "Addis Ababa", country: "Ethiopia", countryCode: "ET" },
    { neighbourhood: "Lideta", locality: "Addis Ababa", country: "Ethiopia", countryCode: "ET" }]);
});
