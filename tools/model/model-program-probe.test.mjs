import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { admittedGuide, answers, filledGuide, programOf, sittingsWithin, withGuide } from "./model-program-probe.mjs";

const root = fileURLToPath(new URL("../..", import.meta.url));
// A Saturday horizon in Addis (UTC+3), 04:59–16:59 local.
const horizon = { startAt: "2026-12-05T01:59:04.723Z", endAt: "2026-12-05T13:59:04.723Z" };
const localHorizon = { timeZone: "Africa/Addis_Ababa", start: { date: "2026-12-05", time: "04:59", weekday: "Saturday" },
  end: { date: "2026-12-05", time: "16:59", weekday: "Saturday" } };
const entry = (placeRef, url) => ({ placeRef, description: "d", activities: [], source: { directory: "World-attested venue", url }, lastRecommendedAt: "2026-10-16" });
const recorded = () => ({ concern: { externalContext: { horizon, localHorizon, startingPlaceRef: "per:home",
  cityGuide: [entry("wpl_lib", "https://abrehot.org.et/"), entry("wpl_park", "https://www.entotopark.gov.et/aboutus")] } } });

test("a guide place's program is known by the evidence it was admitted on", () => {
  assert.equal(programOf(entry("x", "https://www.entotopark.gov.et/aboutus")).id, "entoto");
  assert.equal(programOf(entry("x", "https://en.wikipedia.org/wiki/Addis_Mercato")).id, "merkato");
  assert.equal(programOf(entry("x", "https://example.org/")), null);
});

test("a program's sittings are those within the horizon at local hours, in World time", () => {
  const saturdayMarket = { days: [6], hours: [9, 15] };
  assert.deepEqual(sittingsWithin(saturdayMarket, horizon, localHorizon),
    [{ day: "Saturday", from: "09:00", to: "15:00", startAt: "2026-12-05T06:00:00.000Z", endAt: "2026-12-05T12:00:00.000Z" }]);
  assert.deepEqual(sittingsWithin({ days: [3], hours: [20, 23] }, horizon, localHorizon), [], "a Wednesday night is not in a Saturday horizon");
  assert.deepEqual(sittingsWithin({ days: [6], hours: [4, 5] }, horizon, localHorizon), [], "less than an hour within the horizon is not a sitting");
});

test("the admitted Addis places fill the guide to six, the recorded entries kept first", () => {
  const admitted = admittedGuide(root);
  assert.ok(admitted.length >= 5);
  assert.ok(admitted.every((item) => item.placeRef.startsWith("wpl_") && item.source.url));
  const guide = filledGuide(recorded().concern.externalContext.cityGuide, admitted, "seed");
  assert.equal(guide.length, 6);
  assert.deepEqual(guide.slice(0, 2).map((item) => item.placeRef), ["wpl_lib", "wpl_park"]);
});

test("the program arm puts one place's program on, never the library's; the guide arm only lists", () => {
  const admitted = admittedGuide(root);
  const guide = withGuide(recorded(), admitted);
  const program = withGuide(recorded(), admitted, { program: true });
  assert.equal(guide.target.placeRef, program.target.placeRef);
  assert.notEqual(program.target.id, "abrehot");
  assert.equal(guide.input.concern.externalContext.cityGuide.some((item) => item.onDuringThisHorizon), false);
  const on = program.input.concern.externalContext.cityGuide.filter((item) => item.onDuringThisHorizon);
  assert.equal(on.length, 1);
  assert.equal(on[0].placeRef, program.target.placeRef);
  assert.ok(on[0].onDuringThisHorizon[0].what.length > 0);
  assert.equal(recorded().concern.externalContext.cityGuide.length, 2, "the recorded request is untouched");
});

test("a plan answers the program only with a stop there while it is on", () => {
  const target = { placeRef: "wpl_park", sittings: [{ startAt: "2026-12-05T06:00:00.000Z", endAt: "2026-12-05T12:00:00.000Z" }] };
  const plan = (startAt, endAt, placeRef = "wpl_park") => ({ result: { stops: [{ startAt, endAt, physicalPlaceRef: placeRef }] } });
  assert.deepEqual(answers(plan("2026-12-05T07:00:00.000Z", "2026-12-05T08:00:00.000Z"), target), { visits: true, during: true });
  assert.deepEqual(answers(plan("2026-12-05T12:30:00.000Z", "2026-12-05T13:00:00.000Z"), target), { visits: true, during: false });
  assert.deepEqual(answers(plan("2026-12-05T07:00:00.000Z", "2026-12-05T08:00:00.000Z", "wpl_lib"), target), { visits: false, during: false });
});
