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
  for (const search of ["https://www.openstreetmap.org/search?query=Balcha%20Hospital", "https://www.google.com/maps/search/?api=1&query=Zefmesh"]) {
    assert.throws(() => checkedPlaces({ places: [place("Balcha Hospital", { properName: true, evidenceRef: search })] }, { neighbourhood: "Balcha" }), /is a search/u);
  }
  assert.equal(checkedPlaces({ places: [place("Balcha Hospital", { properName: true, evidenceRef: "https://en.wikipedia.org/wiki/Balcha_Hospital" })] },
    { neighbourhood: "Balcha" })[0].evidenceRef, "https://en.wikipedia.org/wiki/Balcha_Hospital");
  assert.throws(() => checkedPlaces({ places: [place("a café", { openingHours: [{ days: [1], from: "25:00", to: "26:00" }] })] }, { neighbourhood: "Kirkos" }), /HH:MM/u);
  assert.throws(() => checkedPlaces({ places: [place("a workshop", { pursuits: ["invented activity"] })] }, { neighbourhood: "Kirkos" }), /not in affordances/u);
  assert.deepEqual(checkedPlaces({ places: [place("a workshop", { affordances: ["Chat", "Repair bicycles"], pursuits: ["Repair bicycles"] })] }, { neighbourhood: "Kirkos" })[0].pursuits, ["Repair bicycles"]);
  assert.equal(PLACES_SCHEMA.properties.places.minItems, 4);
});

test("the neighbourhoods are the ones Fibre's lives were born into, at three scales from structured fields, each once, never a sub-city named as a neighbourhood", async () => {
  const { neighbourhoodsOf } = await import("./author-neighbourhood-places.mjs");
  const born = (neighbourhoodName, subCityName, birthPlace = "Addis Ababa, Ethiopia") => ({ civil: { birthPlace }, household: { home: { neighbourhoodName, subCityName,
    neighbourhood: `lanes of ${neighbourhoodName}` } } });
  const fixedOnly = { civil: { birthPlace: "Addis Ababa, Ethiopia" }, household: { strata: { subCity: "Lideta" }, home: { neighbourhoodName: "Coca" } } };
  assert.deepEqual(neighbourhoodsOf([born("Kazanchis", "Kirkos"), born("Kazanchis", "Kirkos"), fixedOnly, born("Kirkos", "Kirkos"),
    born("Nowhere", null, "Atlantis, Sea"), { civil: { birthPlace: "Addis Ababa, Ethiopia" }, household: { home: {} } }]),
  [{ neighbourhood: "Kazanchis", subCity: "Kirkos", locality: "Addis Ababa", country: "Ethiopia", countryCode: "ET", residentsSay: ["lanes of Kazanchis"] },
    { neighbourhood: "Coca", subCity: "Lideta", locality: "Addis Ababa", country: "Ethiopia", countryCode: "ET", residentsSay: [] }]);
});

test("a neighbourhood's authoring is told the city's venues the World already holds, so it does not repeat them", async () => {
  const { cityVenuesOf } = await import("./author-neighbourhood-places.mjs");
  const root = new URL("../..", import.meta.url).pathname;
  const venues = await cityVenuesOf(root, { locality: "Addis Ababa", countryCode: "ET" });
  assert.ok(venues.some((venue) => /^Shiro Meda/u.test(venue)));
  assert.ok(venues.every((venue) => !/Tbilisi/u.test(venue)));
});
