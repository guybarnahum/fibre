import assert from "node:assert/strict";
import test from "node:test";
import { fastForward, virtualAlarmDriver, worldClock } from "./world-time.mjs";
import { traceWallClock } from "./wall-clock-trace.mjs";

// A rehearsal skips the time between the moments the World asks to wake, and
// runs each pass at that moment, as a deployed World's alarm would.
test("World time jumps to each wake the World asks for, and no further than the end", async () => {
  const clock = worldClock("2026-11-28T17:30:00.000Z"), alarm = virtualAlarmDriver();
  const seen = [];
  const runtime = { runNow: async () => {
    seen.push(clock.iso());
    if (seen.length < 4) await alarm.scheduler.schedule("world", clock.ms() + 3 * 3_600_000);
    else await alarm.scheduler.cancel("world");
  } };
  const result = await fastForward({ runtime, alarm, clock, endMs: Date.parse("2026-11-30T00:00:00.000Z"), flowing: false });
  assert.deepEqual(seen, ["2026-11-28T17:30:00.000Z", "2026-11-28T20:30:00.000Z", "2026-11-28T23:30:00.000Z", "2026-11-29T02:30:00.000Z"]);
  assert.equal(result.stopped, "nothing left to wake for");
  const far = worldClock("2026-11-28T17:30:00.000Z");
  await fastForward({ runtime: { runNow: async () => alarm.scheduler.schedule("world", far.ms() + 86_400_000) },
    alarm, clock: far, endMs: Date.parse("2026-11-28T20:00:00.000Z"), flowing: false });
  assert.equal(far.iso(), "2026-11-28T20:00:00.000Z", "a wake past the end carried time beyond it");
});

test("work that never settles cannot hold World time still", async () => {
  const clock = worldClock("2026-11-28T17:30:00.000Z"), alarm = virtualAlarmDriver();
  const runtime = { runNow: async () => alarm.scheduler.schedule("world", clock.ms()) };
  await fastForward({ runtime, alarm, clock, endMs: Date.parse("2026-11-28T17:35:00.000Z"), maxPassesAtOneMoment: 3, flowing: false });
  assert.equal(clock.iso(), "2026-11-28T17:35:00.000Z", "time stood still on unsettled work");
});

test("during a pass World time flows with the time the World spends thinking, and stands still between passes", async () => {
  const clock = worldClock("2026-11-28T17:30:00.000Z"), alarm = virtualAlarmDriver();
  const seen = [];
  const runtime = { runNow: async () => {
    const start = clock.ms();
    await new Promise((done) => setTimeout(done, 60));
    seen.push(clock.ms() - start);
    await alarm.scheduler.schedule("world", start + 3_600_000);
  } };
  await fastForward({ runtime, alarm, clock, endMs: Date.parse("2026-11-28T18:00:00.000Z") });
  assert.ok(seen[0] >= 50, `a pass that thought for 60 ms took ${seen[0]} ms of World time`);
  const held = clock.ms();
  await new Promise((done) => setTimeout(done, 30));
  assert.equal(clock.ms(), held, "World time moved between passes");
});

test("a read of the wall clock by World code is noticed and its value left alone", () => {
  const trace = traceWallClock({ roots: ["world-time.test.mjs"] });
  try {
    const before = Date.now();
    const made = new Date();
    assert.ok(made instanceof Date && Math.abs(made.getTime() - before) < 1000, "the traced clock changed what it read");
    assert.equal(new Date("2026-11-28T00:00:00.000Z").toISOString(), "2026-11-28T00:00:00.000Z");
    assert.equal(trace.sites().reduce((sum, site) => sum + site.reads, 0), 2, "a read of the wall clock went unnoticed");
  } finally { trace.restore(); }
});
