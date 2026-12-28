import assert from "node:assert/strict";
import test from "node:test";
import { PEOPLE_SCHEMA, checkedPeople } from "./author-neighbourhood-people.mjs";

const coffeeRoom = { displayName: "the Kazanchis coffee rooms", openingHours: [{ days: [1, 2, 3, 4, 5, 6], from: "06:00", to: "20:00" }] };
const person = (displayName, extra = {}) => ({ placeDisplayName: "the Kazanchis coffee rooms", displayName, role: "keeps the coffee room",
  manner: "Quick with a joke and slow with credit.", occupation: "coffee seller", birthYear: 1971,
  presenceWindows: [{ days: [1, 2, 3, 4, 5], from: "06:30", to: "14:00" }], holds: [], ...extra });

test("a neighbourhood's regulars are checked as World will admit them: at one of its places, within its hours, each once", () => {
  const people = checkedPeople({ people: [person("Almaz Tadesse"), person("Yonas Bekele", { role: "a regular at the window table" })] }, { places: [coffeeRoom] });
  assert.deepEqual(people.map((p) => [p.displayName, p.placeDisplayName]), [["Almaz Tadesse", "the Kazanchis coffee rooms"], ["Yonas Bekele", "the Kazanchis coffee rooms"]]);
  assert.throws(() => checkedPeople({ people: [person("Almaz Tadesse", { placeDisplayName: "Meskel Square" })] }, { places: [coffeeRoom] }), /not one of the neighbourhood's places/u);
  assert.throws(() => checkedPeople({ people: [person("Almaz Tadesse"), person("almaz tadesse")] }, { places: [coffeeRoom] }), /repeats/u);
  assert.throws(() => checkedPeople({ people: [person("Almaz Tadesse", { presenceWindows: [{ days: [0], from: "08:00", to: "10:00" }] })] },
    { places: [coffeeRoom] }), /outside its hours/u);
  assert.equal(PEOPLE_SCHEMA.properties.people.items.properties.holds.maxItems, 2);
  assert.throws(() => checkedPeople({ people: [person("Fatuma Ali")] }, { places: [coffeeRoom], avoidNames: ["fatuma ali"] }), /already someone else/u);
});

test("a rejected attempt is told back once; a second defect gives up on that neighbourhood", async () => {
  const { authorNeighbourhoodPeople } = await import("./author-neighbourhood-people.mjs");
  const record = { neighbourhood: "Kazanchis", subCity: "Kirkos", locality: "Addis Ababa", country: "Ethiopia", countryCode: "ET", places: [coffeeRoom] };
  const inputs = [];
  const answers = [[person("Almaz Tadesse", { presenceWindows: [{ days: [0], from: "08:00", to: "10:00" }] })], [person("Almaz Tadesse")]];
  const adapter = { invoke: async (request) => { inputs.push(request.input); return { output: { people: answers[inputs.length - 1] } }; } };
  const people = await authorNeighbourhoodPeople({ record, avoidNames: ["Hawa Kedir"], adapter });
  assert.equal(people[0].displayName, "Almaz Tadesse");
  assert.equal(inputs[0].previousAttemptRejected, undefined);
  assert.match(inputs[1].previousAttemptRejected, /outside its hours/u);
  assert.deepEqual(inputs[1].avoidNames, ["Hawa Kedir"]);
  const never = { invoke: async () => ({ output: { people: answers[0] } }) };
  await assert.rejects(authorNeighbourhoodPeople({ record, adapter: never }), /outside its hours/u);
});
