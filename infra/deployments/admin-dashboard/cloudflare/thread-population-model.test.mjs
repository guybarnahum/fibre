import assert from "node:assert/strict";
import test from "node:test";

import {
  activeBirthStageCounts,
  birthCenterSummaryText,
  birthGeographyRepairs,
  birthStage,
  compareThreads,
  computeBirthPollIntervalMs,
  elapsedText,
  isActiveBirth,
  pendingStatusText,
  summarizePopulation,
} from "#apps/admin-dashboard/thread-population-model.mjs";

test("thread population model sorts, summarizes, and selects fieldless birth geography repairs", () => {
  const threads = [
    {
      threadId:"thr_b",
      identity:{ name:"Selamawit", sex:"female", birthDate:"2001-05-01" },
      health:"healthy",
      reconciliation:{ state:"complete" },
      lastActivityAt:"2026-12-14T08:00:00.000Z",
      lifeContinuity:null,
      findings:[{
        code:"BIRTH_GEOGRAPHY_RECOVERABLE",
        identityAction:{ id:"repair_birth_geography", fixed:{ birthPlace:"Addis Ababa, Ethiopia" } },
      }],
    },
    {
      threadId:"thr_a",
      identity:{ name:"Dawit", sex:"male", birthDate:"1998-04-12" },
      health:"migration_required",
      reconciliation:{ state:"dead_letter", lastError:{ code:"timeout" } },
      lastActivityAt:"2026-12-14T10:00:00.000Z",
      lifeContinuity:null,
      findings:[{
        code:"BIRTH_PLACE",
        identityAction:{ id:"repair_birth_geography", fields:[{ name:"birthPlace" }] },
      }],
    },
  ];

  const byActivity = [...threads].sort((l, r) => compareThreads(l, r, "lastActivity", "desc"));
  assert.deepEqual(byActivity.map((t) => t.threadId), ["thr_a", "thr_b"]);

  const summary = summarizePopulation(threads, [{ threadId:"thr_sb" }]);
  assert.equal(summary.total, 2);
  assert.equal(summary.female, 1);
  assert.equal(summary.male, 1);
  assert.equal(summary.attention, 1);
  assert.equal(summary.deadLetter, 1);
  assert.equal(summary.migrationsAvailable, 1);
  assert.equal(summary.stillborn, 1);

  const repairs = birthGeographyRepairs(threads);
  assert.deepEqual(
    repairs.map((entry) => entry.thread.threadId),
    ["thr_b"],
    "batch geography repair must include only zero-field unambiguous repairs",
  );
});

test("Birth Center model classifies stages, paused/backed-off polling intervals, and elapsed durations", () => {
  const nowMs = Date.parse("2026-12-16T12:00:00.000Z");
  const births = [
    { requestId:"b1", stage:"queued", status:"running" },
    { requestId:"b2", stage:"developing", status:"running" },
    { requestId:"b3", stage:"publishing", status:"running" },
    { requestId:"b4", stage:"complete", status:"complete", threadId:"thr_4" },
    { requestId:"b5", stage:"developing", status:"failed", failureRetryable:true, nextAttemptAt:null },
  ];

  assert.equal(birthStage(births[0]), "genesis");
  assert.equal(birthStage(births[1]), "developing");
  assert.equal(birthStage(births[2]), "emerging");
  assert.equal(birthStage(births[3]), "in-world");
  assert.equal(isActiveBirth(births[3]), false);
  assert.equal(isActiveBirth(births[4]), false, "paused birth awaiting manual resume must not keep polling");
  assert.equal(pendingStatusText(births[4]), "paused · Resume required");
  assert.deepEqual(activeBirthStageCounts(births), { genesis:1, developing:2, emerging:1 });
  assert.match(birthCenterSummaryText(births), /4 active · 1 recent outcomes/u);

  const backedOffOnly = [
    { requestId:"b6", stage:"developing", status:"failed", failureRetryable:true, nextAttemptAt:nowMs + 180_000 },
  ];
  assert.equal(computeBirthPollIntervalMs(backedOffOnly, nowMs), 180_000);
  assert.equal(computeBirthPollIntervalMs(births, nowMs), 30_000);
  assert.equal(computeBirthPollIntervalMs([births[3]], nowMs), null);
  assert.equal(elapsedText("2026-12-16T10:45:00.000Z", nowMs), "1h 15m ago");
});
