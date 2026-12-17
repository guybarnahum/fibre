import assert from "node:assert/strict";
import test from "node:test";
import { civilMoment, civilMomentText, civilParts, instantOfLocal, isTimeZone, zoneOffsetMs } from "../src/civil-time.mjs";

// Civil time is read one way everywhere: a place's own clock, never the wall clock.
test("an instant is read in a place's own clock, across offsets and daylight saving", () => {
  assert.deepEqual(civilMoment("2026-12-18T18:00:00.000Z", "Africa/Addis_Ababa"), { date: "2026-12-18", time: "21:00", weekday: "Friday" });
  assert.equal(civilMomentText("2026-12-18T18:00:00.000Z", "Africa/Addis_Ababa"), "Friday 2026-12-18 21:00");
  assert.equal(civilParts("2026-12-18T23:30:00.000Z", "Africa/Addis_Ababa").hour, "02");
  assert.equal(zoneOffsetMs("Africa/Addis_Ababa", Date.parse("2026-12-18T00:00:00Z")), 3 * 3_600_000);
  assert.equal(zoneOffsetMs("America/New_York", Date.parse("2026-07-01T12:00:00Z")), -4 * 3_600_000);
  assert.equal(zoneOffsetMs("America/New_York", Date.parse("2026-12-01T12:00:00Z")), -5 * 3_600_000);
  assert.equal(instantOfLocal("2026-12-18T21:00", "Africa/Addis_Ababa"), "2026-12-18T18:00:00.000Z");
  assert.equal(instantOfLocal("2026-07-01T09:00", "America/New_York"), "2026-07-01T13:00:00.000Z");
  assert.equal(instantOfLocal("not a time", "UTC"), null);
  assert.equal(isTimeZone("Africa/Addis_Ababa"), true);
  assert.equal(isTimeZone("Mars/Olympus"), false);
  assert.equal(isTimeZone(""), false);
});
