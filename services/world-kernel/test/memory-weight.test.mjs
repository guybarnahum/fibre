import assert from "node:assert/strict";
import test from "node:test";
import { MEANING_FLOOR, bodySalience } from "../src/lived-experience-consolidation.mjs";

// The Living Loop (Guy, Dec 21): a memory weighs as much as its moments moved
// the Body; a moment the Thread found a lasting meaning in weighs at least the
// meaning floor, so it shapes it too.
const thread = { threadId: "thr_memory_weight" };
const lived = (...intensities) => intensities.map((feltIntensity, i) => ({ experienceId: `exp_${i}`, situationId: "sit_1",
  occurredAt: "2026-12-10T10:00:00.000Z", encounterRef: `enc_${i}`, feltIntensity }));
const unread = { getSituation: () => null };

test("a memory weighs as its most moving moment, as stamped when lived", () => {
  assert.equal(bodySalience({ thread, livedNowStore: unread, experiences: lived(0.2, 0.86, 0.4), durableMeaning: false }), 0.86);
  assert.equal(bodySalience({ thread, livedNowStore: unread, experiences: lived(0, 0), durableMeaning: false }), 0);
});

test("a quiet moment the Thread found a lasting meaning in weighs at least the meaning floor; a moving one keeps its weight", () => {
  assert.equal(bodySalience({ thread, livedNowStore: unread, experiences: lived(0.05), durableMeaning: true }), MEANING_FLOOR);
  assert.equal(bodySalience({ thread, livedNowStore: unread, experiences: lived(0.92), durableMeaning: true }), 0.92);
});

test("a moment never stamped and unreadable adds nothing", () => {
  const experiences = [{ experienceId: "exp_x", situationId: "sit_gone", occurredAt: "2026-12-10T10:00:00.000Z", encounterRef: "enc_x" }];
  assert.equal(bodySalience({ thread, livedNowStore: unread, experiences, durableMeaning: false }), 0);
});
