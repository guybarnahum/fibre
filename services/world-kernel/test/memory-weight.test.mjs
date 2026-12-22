import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { installedWorldStateStorage } from "./support/world-state-storage-fixture.mjs";
import { openWorldStore } from "../src/persistence.mjs";
import { openLivedExperienceStore } from "../src/lived-experience-store.mjs";
import { createEncounterVisualization } from "../src/lived-encounter-visualization.mjs";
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

test("feltIntensity stamped on thread_encounter_experiences round-trips through getThreadExperience and drives bodySalience", () => {
  const dir = mkdtempSync(join(tmpdir(), "fibre-memory-weight-"));
  const storage = installedWorldStateStorage(join(dir, "world.sqlite"));
  const world = openWorldStore(storage);
  const experience = openLivedExperienceStore(storage);
  try {
    const seed = JSON.parse(readFileSync(new URL("../../../fixtures/threads/mina.thread.json", import.meta.url), "utf8"));
    seed.threadId = "thr_memory_weight_live";
    seed.provenance.lastEventId = "evt_memory_weight_live";
    world.seedThread(seed);

    const record = (at, text, feltIntensity) => {
      const story = { storyVersion: "encounter-story-v0.1", beats: [{ actorThreadId: seed.threadId, kind: "action", text }] };
      const enc = experience.recordEncounterStory({
        occurredAt: at,
        story,
        threadPresence: [{ threadId: seed.threadId, situationId: "sit_weight_01" }],
        visualization: createEncounterVisualization({
          occurredAt: at,
          story,
          scene: "At the workshop.",
          sourceReferences: ["sit_weight_01"],
          depictedThreadRefs: [],
        }),
      });
      const att = experience.recordThreadEncounterAttention({
        threadId: seed.threadId,
        encounterRef: enc.encounterId,
        situationId: "sit_weight_01",
        occurredAt: at,
        outcome: "noticed",
        experienceText: text,
        ...(feltIntensity === undefined ? {} : { feltIntensity }),
      });
      experience.queueThreadExperienceConsolidation({ experienceId: att.experience.experienceId, queuedAt: at });
      return att;
    };

    const stamped = record("2026-12-21T10:00:00.000Z", "A sharp sting during the talk.", 0.84);
    const unstamped = record("2026-12-21T10:05:00.000Z", "An ordinary pause afterwards.");

    const readStamped = experience.getThreadExperience(stamped.experience.experienceId);
    const readUnstamped = experience.getThreadExperience(unstamped.experience.experienceId);
    assert.equal(readStamped.feltIntensity, 0.84);
    assert.equal(readUnstamped.feltIntensity, null);
    assert.equal(experience.getThreadEncounterAttention(seed.threadId, stamped.encounterRef).experience.feltIntensity, 0.84);

    const queued = experience.listUnclaimedExperienceConsolidationCandidates({ limit: 8 });
    assert.equal(queued.find((q) => q.experienceId === readStamped.experienceId)?.feltIntensity, 0.84);
    assert.equal(queued.find((q) => q.experienceId === readUnstamped.experienceId)?.feltIntensity, null);

    // Consolidation uses the stamped feltIntensity directly without needing to recompute regulation.
    assert.equal(
      bodySalience({ thread: seed, livedNowStore: unread, experiences: [readStamped, readUnstamped], durableMeaning: false }),
      0.84,
    );
  } finally {
    experience.close();
    world.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
