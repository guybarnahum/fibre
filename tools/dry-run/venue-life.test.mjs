import assert from "node:assert/strict";
import { test } from "node:test";
import { locusAxis, locusOrientation, syntheticCohort } from "./cohort.mjs";
import { ARMS, DIURNAL_PROFILES, PLACES, ambiencePress, live, measure } from "./venue-life.mjs";

const opts = { days: 21, seeds: 6 };

test("today is baseline: the two livelihood places hold nearly all public hours", () => {
  const today = measure(ARMS.today, opts);
  assert.ok(today.livelihoodShare >= 0.95, `livelihood share ${today.livelihoodShare}`);
  assert.ok(today.placesUsed <= 3, `places used ${today.placesUsed}`);
});

test("listing more places alone changes neither where Threads go nor whom they meet", () => {
  const today = measure(ARMS.today, opts), places = measure(ARMS.places, opts);
  assert.ok(Math.abs(places.pairHoursPerDay - today.pairHoursPerDay) / today.pairHoursPerDay < 0.05);
  assert.equal(places.programHoursPerThreadWeek, 0);
});

test("programs give Threads something to live and learn, and keep the livelihood places' hold", () => {
  const programs = measure(ARMS.programs, opts);
  assert.ok(programs.programHoursPerThreadWeek > 2);
  assert.ok(programs.learnedPerThread > 2);
  assert.ok(programs.livelihoodShare >= 0.9, `livelihood share ${programs.livelihoodShare}`);
});

test("a program's fixed hours bring Threads together: fewer program hours lived alone than when spread out", () => {
  const scheduled = measure(ARMS.tellings, opts), spread = measure(ARMS.unscheduled, opts);
  assert.ok(scheduled.programAloneShare < spread.programAloneShare - 0.2,
    `alone ${scheduled.programAloneShare} vs ${spread.programAloneShare}`);
});

test("a telling brings some who hear of it, and none without tellings", () => {
  assert.ok(measure(ARMS.tellings, opts).heardThenWentShare > 0.3);
  assert.equal(measure(ARMS.programs, opts).tellingsPerWeek, 0);
});

test("a quiet Body is pressed by a loud place, not a quiet one; a dimness Body by neither", () => {
  const pool = syntheticCohort({ count: 24, seed: "venue-sensory-check" });
  const quietBody = pool.find((m) => locusOrientation(m, "sensory_load") === "quiet" && locusAxis(m, "sensory_load", "gain") > 0);
  const dimnessBody = pool.find((m) => locusOrientation(m, "sensory_load") === "dimness");
  assert.ok(quietBody && dimnessBody, "canonical birth library spans quiet and dimness sensory orientations");
  assert.ok(ambiencePress(quietBody, PLACES.fendika) > 0.2);
  assert.equal(ambiencePress(quietBody, PLACES.abrehot), 0);
  assert.equal(ambiencePress(dimnessBody, PLACES.fendika), 0);
});

test("a run is fixed by its seed, and diurnal profiles stay quiet overnight", () => {
  const a = live({ days: 7, seed: 3, arm: ARMS.tellings }), b = live({ days: 7, seed: 3, arm: ARMS.tellings });
  assert.deepEqual(a.hoursAt, b.hoursAt);
  for (const profile of DIURNAL_PROFILES) assert.equal(profile.byHour[2], 0);
});
