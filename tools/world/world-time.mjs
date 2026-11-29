// World time for a rehearsal (world:fast-forward): a clock the World's
// processes read instead of the wall, an alarm that only records when the World
// wants to wake, and a loop that jumps straight to that moment. The World
// itself is unchanged: it runs exactly as on staging, only time is skipped.
import { INFRA_DRIVER_VERSION } from "../../infra/infra-driver.mjs";
import { SCHEDULER_VERSION } from "../../infra/scheduler.mjs";

// Between passes World time stands still and jumps; during a pass it flows
// with real time, as on staging, where a pass that waits on minds for a
// minute ends a minute later and whoever left meanwhile has left (review,
// Nov 28: a frozen pass made every chance arrive on time).
export function worldClock(startIso) {
  let ms = Date.parse(startIso), flowingSince = null;
  if (!Number.isFinite(ms)) throw new TypeError("World clock needs a start time");
  const now = () => flowingSince === null ? ms : ms + Math.floor(performance.now() - flowingSince);
  return Object.freeze({
    ms: now,
    iso: () => new Date(now()).toISOString(),
    advanceTo: (to) => { ms = Math.max(now(), to); if (flowingSince !== null) flowingSince = performance.now(); },
    flow: () => { if (flowingSince === null) flowingSince = performance.now(); },
    hold: () => { ms = now(); flowingSince = null; },
  });
}

// An alarm that never fires by itself: the loop reads it and moves time there.
export function virtualAlarmDriver() {
  const scheduled = new Map();
  const scheduler = Object.freeze({
    schedulerVersion: SCHEDULER_VERSION,
    async get(scopeId) { return scheduled.get(scopeId) ?? null; },
    async schedule(scopeId, scheduledTimeMs) { scheduled.set(scopeId, scheduledTimeMs); return Object.freeze({ scopeId, scheduledTimeMs }); },
    async cancel(scopeId) { return scheduled.delete(scopeId); },
  });
  return Object.freeze({ driverId: "world-fast-forward", driverVersion: INFRA_DRIVER_VERSION, capabilities: ["scheduler"], scheduler });
}

// Runs the World from its clock's time to `endMs`: each pass at the moment the
// World last asked to wake. Stops early when told to (a spending cap), when
// nothing is left to wake for, or when a moment repeats without end.
export async function fastForward({ runtime, alarm, clock, endMs, scopeId = "world",
  shouldStop = () => null, onPass = () => {}, maxPassesAtOneMoment = 40, flowing = true }) {
  let passes = 0, sameMoment = 0, lastMs = null, stopped = null;
  const pass = async () => {
    if (flowing) clock.flow();
    try { await runtime.runNow(); } finally { clock.hold(); }
  };
  await pass();
  passes += 1;
  onPass({ passes, at: clock.iso() });
  for (;;) {
    stopped = shouldStop();
    if (stopped) break;
    const next = await alarm.scheduler.get(scopeId);
    if (next === null) { stopped = "nothing left to wake for"; break; }
    if (next >= endMs) { clock.advanceTo(endMs); break; }
    clock.advanceTo(next);
    sameMoment = clock.ms() === lastMs ? sameMoment + 1 : 0;
    lastMs = clock.ms();
    // Work that keeps saying it is due now without settling would hold time
    // still forever; let a minute pass, as a real World's next alarm would.
    if (sameMoment >= maxPassesAtOneMoment) { clock.advanceTo(clock.ms() + 60_000); sameMoment = 0; }
    await pass();
    passes += 1;
    onPass({ passes, at: clock.iso() });
  }
  return { passes, endedAt: clock.iso(), stopped };
}
