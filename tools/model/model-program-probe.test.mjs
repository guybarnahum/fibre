import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { admittedGuide, admittedNames, admittedPrograms, answers, filledGuide, withGuide } from "./model-program-probe.mjs";

const root = fileURLToPath(new URL("../..", import.meta.url));
const UNITY = "wpl_5bbf7f5260c45c5b5f2cb699ebc74b2cd75e3fcddc01228316cb540c9824e873";
// A Saturday horizon in Addis (UTC+3), 04:59–16:59 local; not the month's first Saturday (Fendika's poets).
const horizon = { startAt: "2026-12-12T01:59:04.723Z", endAt: "2026-12-12T13:59:04.723Z" };
const localHorizon = { timeZone: "Africa/Addis_Ababa", start: { date: "2026-12-12", time: "04:59", weekday: "Saturday" },
  end: { date: "2026-12-12", time: "16:59", weekday: "Saturday" } };
const entry = (placeRef, url) => ({ placeRef, description: "d", activities: [], source: { directory: "World-attested venue", url }, lastRecommendedAt: "2026-10-16" });
const recorded = () => ({ concern: { externalContext: { horizon, localHorizon, startingPlaceRef: "per:home",
  cityGuide: [entry("wpl_lib", "https://abrehot.org.et/"), entry(UNITY, "https://unitypark.et/")] } } });

test("programs are the World's own, read from the curated discovery records", () => {
  const programs = admittedPrograms(root);
  assert.ok(programs.has(UNITY), "Unity Park's tours are curated");
  assert.equal(admittedNames(root).get(UNITY), "unity-park");
  for (const list of programs.values()) assert.ok(list.every((p) => p.what && (p.days?.length || (p.month && p.dayOfMonth)) && p.evidenceRef));
});

test("the admitted Addis places fill the guide to six, the recorded entries kept first", () => {
  const admitted = admittedGuide(root);
  assert.ok(admitted.length >= 5);
  assert.ok(admitted.every((item) => item.placeRef.startsWith("wpl_") && item.source.url));
  const guide = filledGuide(recorded().concern.externalContext.cityGuide, admitted, "seed");
  assert.equal(guide.length, 6);
  assert.deepEqual(guide.slice(0, 2).map((item) => item.placeRef), ["wpl_lib", UNITY]);
});

test("the program arm puts one place's programs on as the planner sees them; the guide arm only lists", () => {
  const admitted = admittedGuide(root), programs = admittedPrograms(root);
  const guide = withGuide(recorded(), admitted, programs);
  const program = withGuide(recorded(), admitted, programs, { program: true });
  assert.equal(guide.target.placeRef, program.target.placeRef);
  assert.equal(guide.input.concern.externalContext.cityGuide.some((item) => item.onDuringThisHorizon), false);
  const on = program.input.concern.externalContext.cityGuide.filter((item) => item.onDuringThisHorizon);
  assert.equal(on.length, 1);
  assert.equal(on[0].placeRef, program.target.placeRef);
  // On a Saturday daytime horizon the chosen venue carries its Saturday sittings.
  assert.ok(programs.has(program.target.placeRef));
  assert.deepEqual(Object.keys(on[0].onDuringThisHorizon[0]), ["day", "from", "to", "what"]);
  assert.equal(on[0].onDuringThisHorizon[0].day, "Saturday");
  assert.equal(recorded().concern.externalContext.cityGuide.length, 2, "the recorded request is untouched");
});

test("a Monday horizon has no Unity Park tour: the park is closed", () => {
  const monday = recorded();
  monday.concern.externalContext.horizon = { startAt: "2026-12-07T05:00:00.000Z", endAt: "2026-12-07T13:00:00.000Z" };
  const out = withGuide(monday, admittedGuide(root), admittedPrograms(root), { program: true });
  assert.notEqual(out.target?.placeRef, UNITY);
});

test("a plan answers the program only with a stop there while it is on", () => {
  const target = { placeRef: "wpl_park", sittings: [{ startAt: "2026-12-12T06:00:00.000Z", endAt: "2026-12-12T12:00:00.000Z" }] };
  const plan = (startAt, endAt, placeRef = "wpl_park") => ({ result: { stops: [{ startAt, endAt, physicalPlaceRef: placeRef }] } });
  assert.deepEqual(answers(plan("2026-12-12T07:00:00.000Z", "2026-12-12T08:00:00.000Z"), target), { visits: true, during: true });
  assert.deepEqual(answers(plan("2026-12-12T12:30:00.000Z", "2026-12-12T13:00:00.000Z"), target), { visits: true, during: false });
  assert.deepEqual(answers(plan("2026-12-12T07:00:00.000Z", "2026-12-12T08:00:00.000Z", "wpl_lib"), target), { visits: false, during: false });
});
