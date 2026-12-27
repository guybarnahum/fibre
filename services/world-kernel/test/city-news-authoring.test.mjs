import assert from "node:assert/strict";
import test from "node:test";
import { CITY_NEWS_SCHEMA, drawCityNewsSubject, ensureCityNews } from "../src/city-news-authoring.mjs";
import { IDENTITY_CONCERNS } from "../src/identity-provenance-domain.mjs";

test("Fibre draws the day's subject: the concern the city heard least of lately, and a place or the city at large, the same for the same day", () => {
  const recent = IDENTITY_CONCERNS.filter((concern) => concern !== "faith_and_belonging").flatMap((concern) => [{ concerns: [concern] }, { concerns: [concern] }]);
  const places = [{ displayName: "Addis Merkato" }, { displayName: "Unity Park" }];
  const days = Array.from({ length: 40 }, (_, i) => drawCityNewsSubject({ locality: "Addis Ababa", localDate: `2026-12-${String(i % 28 + 1).padStart(2, "0")}-${i}`, recent, places }));
  assert.ok(days.filter((day) => day.concern === "faith_and_belonging").length >= 12, "the concern heard least of was not favoured");
  assert.ok(new Set(days.map((day) => day.place?.name ?? "city")).size === 3, "the places and the city at large were not all drawn");
  assert.deepEqual(drawCityNewsSubject({ locality: "Addis Ababa", localDate: "2026-12-22", recent, places }),
    drawCityNewsSubject({ locality: "Addis Ababa", localDate: "2026-12-22", recent, places }));
});

test("a city's news is written once a local day, from the drawn subject, and published in the city's news", async () => {
  const published = [], asked = [];
  const experienceStore = {
    listRecentCityNews: () => published.map((item) => ({ ...item, sourceKind: "world_bulletin" })),
    publishCityNews(item) { published.push(item); return { newsId: `n${published.length}`, inserted: true }; },
  };
  const modelAdapter = { async invoke(request) {
    asked.push(request);
    return { output: { items: [{ headline: "Fares up on the Piassa line", summary: "Minibus conductors are asking two birr more since Monday.",
      concerns: ["money_and_property"], subjectName: null, happened: null, shelfHours: 48 }] } };
  } };
  const at = "2026-12-22T06:00:00.000Z";
  const both = await Promise.all([1, 2].map(() => ensureCityNews({ experienceStore, locality: "Addis Ababa", countryCode: "ET", timeZone: "Africa/Addis_Ababa", at, modelAdapter, places: [{ displayName: "Addis Merkato" }] })));
  assert.equal(asked.length, 1, "two arrivals wrote the day's news twice");
  assert.equal(both[0], both[1]);
  assert.ok(IDENTITY_CONCERNS.includes(asked[0].input.about.concern));
  assert.equal(published[0].expiresAt, "2026-12-24T06:00:00.000Z");
  assert.equal(published[0].sourceKind, "world_bulletin");
  await ensureCityNews({ experienceStore, locality: "Addis Ababa", countryCode: "ET", timeZone: "Africa/Addis_Ababa", at: "2026-12-22T15:00:00.000Z", modelAdapter, places: [] });
  assert.equal(asked.length, 1, "the same local day was written again");
  assert.deepEqual(CITY_NEWS_SCHEMA.properties.items.items.properties.happened.anyOf[0].enum.includes("left_out"), true);
});

test("a neighbourhood can be the day's place, and a place named lately is drawn less", () => {
  const places = [{ displayName: "Kirkos", neighbourhood: true }, { displayName: "National Museum of Ethiopia" }];
  const recent = Array.from({ length: 4 }, () => ({ concerns: ["work_and_craft"], sourceRef: "world.city-news:2026-12-20:National Museum of Ethiopia" }));
  const draws = Array.from({ length: 60 }, (_, i) => drawCityNewsSubject({ locality: "Addis Ababa", localDate: `day-${i}`, recent, places }));
  const museum = draws.filter((day) => day.place?.name === "National Museum of Ethiopia").length;
  const kirkos = draws.filter((day) => day.place?.name === "Kirkos");
  assert.ok(museum <= 4, `the museum, named four times lately, was drawn ${museum} of 60 days`);
  assert.ok(kirkos.length >= 10 && kirkos.every((day) => day.place.kind === "a neighbourhood of the city"));
});
