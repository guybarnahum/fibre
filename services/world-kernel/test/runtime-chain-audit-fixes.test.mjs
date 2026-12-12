import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { evaluateIntrinsicRegulation } from "#core/src/intrinsic-regulation.mjs";
import { DEFAULT_ORGANISM_POLICY } from "#core/src/organism-policy.mjs";
import { othersInMind } from "../src/vicarious.mjs";
import { latelyLearned } from "../src/knowledge.mjs";
import { feltSocialBody, learningFelt } from "../src/interoceptive-cognition.mjs";
import { livedRegulationForLivedHistory } from "../src/lived-now-regulation.mjs";
import { installedWorldStateStorage } from "./support/world-state-storage-fixture.mjs";

test("hearsay vicarious feelings deduplicate per entity and never leak opaque Thread IDs into felt Body words", () => {
  const at = "2026-12-12T12:00:00.000Z";
  const opaqueEntity = "thread:thr_0d3f276016a51d102e04976ba1b8a206055f8f52";
  const experienceStore = {
    storyPeopleRead() { return []; },
    heardEncounters() {
      return [
        { entity: opaqueEntity, happened: "credited", tone: 0.6, at: "2026-12-12T11:30:00.000Z", sourceRef: "enc_1" },
        { entity: opaqueEntity, happened: "achieved", tone: 0.7, at: "2026-12-12T11:45:00.000Z", sourceRef: "enc_2" },
        { entity: "figure:marta_bekele", happened: "in_danger", tone: 0.8, at: "2026-12-12T11:50:00.000Z", sourceRef: "enc_3" },
      ];
    },
    encountersOf() { return []; },
    listSharedContact() { return []; },
    listPairActs() { return []; },
    listRegard() { return []; },
  };
  const others = othersInMind({ experienceStore, threadId: "thr_self", at });
  assert.equal(others.length, 2, "two hearsay items about the same entity must deduplicate to one");
  const threadItem = others.find((o) => o.otherRef === `heard:${opaqueEntity}`);
  const figureItem = others.find((o) => o.otherRef === "heard:figure:marta_bekele");
  assert.ok(threadItem);
  assert.equal(threadItem.who, "someone you heard about");
  assert.ok(!threadItem.who.includes("thr_"));
  assert.equal(figureItem.who, "marta bekele");
});

test("peer-taught (heard) discoveries stay on the Thread's mind instead of being erased by latelyLearned", () => {
  const at = "2026-12-12T12:00:00.000Z";
  const experienceStore = {
    listLearning() {
      return [
        { learning: "discovery", sourceKind: "book", sourceRef: "book:old", subjects: ["history"], at: "2026-12-12T08:00:00.000Z" },
        { learning: "discovery", sourceKind: "heard", sourceRef: "thread:thr_habiba", subjects: ["coffee roasting", "Addis markets"], at: "2026-12-12T11:30:00.000Z" },
      ];
    },
  };
  const lately = latelyLearned({ experienceStore, threadId: "thr_kaleb", at, readings: [] });
  assert.ok(lately, "heard discovery must not return null");
  assert.equal(lately.heard, true);
  assert.deepEqual(lately.subjects, ["coffee roasting", "Addis markets"]);

  const frame = evaluateIntrinsicRegulation({
    perceptFrame: {
      asOf: at,
      evidenceRefs: ["enc_heard_1"],
      exploration: { novelty: 0.9 },
    },
    runtimeBaselines: {},
    urgeProjection: null,
    organismPolicy: DEFAULT_ORGANISM_POLICY,
  });
  const felt = learningFelt({ ...frame, lately });
  assert.ok(felt.onMind?.includes("What you heard lately is on your mind: coffee roasting, Addis markets."));
});

test("burning closure question on an older book outside top-8 readings still reaches feltSocialBody", () => {
  const at = "2026-12-12T12:00:00.000Z";
  const thread = { threadId: "thr_habiba", genome: { runtimeBaselines: {}, urgeProjection: null } };
  const currentSituation = {
    situationId: "sit_1",
    threadId: "thr_habiba",
    establishedAt: at,
    location: { kind: "place", placeRef: "pl_home" },
    activity: "resting",
    participantRefs: [],
    evidenceRefs: ["sit_1"],
  };
  const livedNowStore = {
    getPreviousSituation() { return null; },
    listRecentSituations() { return [currentSituation]; },
  };
  const experienceStore = {
    listLearning() { return []; },
    listEngagementReadings() { return []; },
    listThreadReadings() { return []; },
    getThreadReading(_tid, workRef) {
      return workRef === "wk_alice" ? { workRef: "wk_alice", title: "Alice in Wonderland" } : null;
    },
    heldQuestions() {
      return [{ questionId: "q_1", workRef: "wk_alice", question: "Why did the clock stop at six?", openedAt: "2026-12-11T10:00:00.000Z" }];
    },
    questionsAnswered() { return []; },
    readingContacts() { return [{ at: "2026-12-11T10:00:00.000Z", tone: 0.6 }]; },
    listSocialInteractions() { return []; },
    listAcceptedHumanMeetings() { return []; },
    listReciprocalConversations() { return []; },
    listSocialExposures() { return []; },
    listSocialMessages() { return []; },
    listEncounterStories() { return []; },
    listStoriesForThread() { return []; },
    listSharedContact() { return []; },
    listRegard() { return []; },
    listPairActs() { return []; },
    listRecentMeetings() { return []; },
    listPresence() { return []; },
    listSocialTurns() { return []; },
    listContactMessages() { return []; },
    listAmbience() { return []; },
    storyPeopleRead() { return []; },
    heardEncounters() { return []; },
    encountersOf() { return []; },
  };
  const frame = livedRegulationForLivedHistory({
    thread,
    livedNowStore,
    currentSituation,
    experienceStore,
    asOf: at,
  });
  assert.ok(frame?.openQuestions?.["work:wk_alice"]);
  assert.equal(frame?.bookTitles?.["work:wk_alice"], "Alice in Wonderland");
  const lines = feltSocialBody(frame);
  assert.ok(lines.some((line) => line.includes("Alice in Wonderland") && line.includes("clock stop at six")));
});

test("K5 hot live-tick due-queue queries use partial/composite indexes without full-table SCANs", () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "fibre-k5-index-"));
  const dbPath = path.join(dir, "world.sqlite");
  try {
    installedWorldStateStorage(dbPath);
    const db = new DatabaseSync(dbPath, { readOnly: true });
    try {
      const checks = [
        ["contact receptions due queue", "SELECT message_id,due_at FROM thread_contact_receptions WHERE completed_at IS NULL AND blocked_reason IS NULL AND due_at<=? ORDER BY due_at LIMIT 1"],
        ["contact messages pair lookup", "SELECT message_id,sent_at FROM thread_contact_messages WHERE sender_thread_id=? AND recipient_party_id=? ORDER BY sent_at DESC LIMIT 8"],
        ["arrival opportunities due queue", "SELECT situation_id,due_at FROM world_environment_opportunities WHERE completed_at IS NULL AND due_at<=? ORDER BY due_at LIMIT 1"],
        ["stay opportunities due queue", "SELECT situation_id,due_at FROM world_environment_stay_opportunities WHERE completed_at IS NULL AND due_at<=? ORDER BY due_at LIMIT 1"],
        ["ambient scene due queue", "SELECT scene_ref,due_at FROM world_ambient_scene_frontier WHERE completed_at IS NULL AND due_at<=? ORDER BY due_at LIMIT 1"],
      ];
      for (const [label, sql] of checks) {
        const plan = db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all().map((p) => p.detail).join(" | ");
        assert.ok(plan.includes("SEARCH ") && plan.includes("USING INDEX"), `${label} should use an index SEARCH, got: ${plan}`);
      }
    } finally {
      db.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
