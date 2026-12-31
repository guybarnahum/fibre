import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import { openWorldStore } from "../src/persistence.mjs";
import { openLivedExperienceStore } from "../src/lived-experience-store.mjs";
import { cachedExperienceStore, createBodyReadCache, invalidateBodyReadCache } from "../src/body-read-cache.mjs";
import { createEncounterVisualization } from "../src/lived-encounter-visualization.mjs";
import { HAPPENINGS_TABLE_SQL } from "../src/happenings-schema.mjs";
import { LIVE_SELF_WORDS, admitLive, keptLive, readingSchema } from "../src/happening-readings.mjs";
import { meetingHappenings, recordMoment } from "../src/happenings.mjs";
import { recordOwnHurt } from "../src/lived-encounter-attention.mjs";
import { ownHurts } from "../src/safety-body.mjs";
import { formVisitorMeetingStance } from "../src/lived-meeting-cognition.mjs";
import { installedWorldStateStorage } from "./support/world-state-storage-fixture.mjs";

// ADR-0052 P5a: a Thread perceives what happens in a meeting with a visitor,
// on the stance call it already makes, and it joins the one store.
const item = (who, happened, by = "them") => ({ who, happened, by, account: `${who} ${happened}.` });

test("a meeting's reading keeps only what can happen to whom, once each, at most three", () => {
  // Being put in danger or harmed oneself is felt first-hand too (exploration-and-caution E2).
  assert.deepEqual([...LIVE_SELF_WORDS], ["in_danger", "pressed_after_no", "threatened", "guilted", "flattered", "harmed", "held_close"]);
  assert.ok(readingSchema("live").items.properties.happened.enum.includes("alone"));
  const kept = keptLive([
    item("me", "pressed_after_no"),
    item("me", "in_danger"),
    item("them", "alone", "none"),
    item("me", "flattered", "none"),
  ]);
  assert.deepEqual(kept.map((h) => `${h.who}:${h.happened}`), ["me:pressed_after_no", "me:in_danger", "them:alone"]);
  assert.deepEqual(keptLive([item("Sam", "in_danger", "none"), item("sam", "in_danger", "none"), item("Sam", "harmed", "Sam")])
    .map((h) => h.who), ["Sam"]);
  assert.equal(keptLive([item("them", "alone"), item("them", "failed"), item("them", "achieved"), item("them", "harmed")]).length, 3);
  assert.deepEqual(keptLive([item("me", "flattered", "none"), item("me", "guilted", "me")]), []);
  assert.deepEqual(keptLive(null), []);
});

test("the stance call asks a visitor's meeting what happened, and keeps the reading", async () => {
  const calls = [];
  const thread = { threadId: "thr_live_reading_001", version: 1, identity: { name: "Abeba" }, currentState: { selfModel: "", unresolvedIntentions: [] } };
  const stance = await formVisitorMeetingStance({
    threadId: thread.threadId, at: "2026-12-19T19:00:00.000Z", plan: null,
    situation: { situationId: "sit_live_001", threadId: thread.threadId, establishedAt: "2026-12-19T18:00:00.000Z",
      location: { kind: "place", placeRef: "wpl_cafe" }, activity: "Reading", outwardActivity: "reading", wakefulness: "awake", presenceMode: "physical" },
    requestText: "Please, I already asked. Just say yes.",
    visitorPrincipal: "person_liveread01",
    sourceStores: {
      worldStore: { getThread: () => thread },
      identityStore: { getCurrentIdentityView: () => ({ threadId: thread.threadId, assertions: [] }) },
      semanticStateStore: { listCurrentState: () => [] },
      memoryStore: { listCurrentMemories: () => [] },
      situatedLifeStore: { listCurrentLifeRelations: () => [] },
      experienceStore: { listCurrentInterests: () => [], getCurrentLivelihood: () => null, listCurrentSkills: () => [] },
    },
    modelAdapter: { async invoke(call) {
      calls.push(call);
      return { output: { result: { decision: "decline", expression: "No, thank you.", suggestedAt: null, reason: "Pushed.",
        happenings: [item("me", "pressed_after_no"), item("me", "in_danger")] }, evidenceRefs: [], conflictingMotives: [], uncertainty: null },
      provenance: { provider: "test", modelId: "test-model" } };
    } },
  });
  assert.ok(calls[0].responseSchema.properties.result.required.includes("happenings"));
  assert.deepEqual(stance.happenings.map((h) => h.happened), ["pressed_after_no", "in_danger"]);
});

test("a store made before the live reading is rebuilt with every row, and admits a meeting's happenings once", () => {
  const directory = mkdtempSync(join(tmpdir(), "fibre-live-happenings-"));
  const path = join(directory, "world.sqlite");
  try {
    const world = openWorldStore(installedWorldStateStorage(path));
    const seed = JSON.parse(readFileSync(new URL("../../../fixtures/threads/mina.thread.json", import.meta.url), "utf8"));
    world.seedThread({ ...seed, threadId: "thr_a" });
    world.close();
    const before = new DatabaseSync(path);
    before.exec(`PRAGMA foreign_keys=OFF; DROP TABLE thread_happenings;
      ${HAPPENINGS_TABLE_SQL.replace("'heard','live','moment'", "'heard'")}
      INSERT INTO thread_happenings(happening_id,thread_id,reading,channel,at,party,subject,happened,by_ref,account,source_ref,evidence_refs_json)
        VALUES ('reg_1','thr_a','regard','met','2026-12-01T10:00:00.000Z','thr_b','self','credited','thread:thr_b','They credited me.','ref_1','["enc_1"]');`);
    assert.throws(() => before.exec(`INSERT INTO thread_happenings(happening_id,thread_id,reading,channel,at,party,subject,happened,source_ref,evidence_refs_json)
      VALUES ('x','thr_a','live','met','2026-12-01T10:00:00.000Z','p','self','threatened','s','[]')`));
    before.close();
    const exp = openLivedExperienceStore(installedWorldStateStorage(path));
    const admit = () => admitLive({ experienceStore: exp, threadId: "thr_a", visitorPrincipal: "person_liveread01",
      happenings: keptLive([item("me", "pressed_after_no"), item("them", "alone", "none"), item("Dana", "parted_from_loved", "none")]),
      sourceRef: "visit_turn_req_1", evidenceRefs: ["sit_1"], at: "2026-12-19T19:00:00.000Z" });
    assert.equal(admit().length, 3);
    assert.equal(admit().length, 0);
    const rows = exp.listLiveHappenings("thr_a", "person_liveread01", { since: "2026-12-19T18:00:00.000Z", before: "2026-12-19T20:00:00.000Z" });
    assert.deepEqual(rows.map((row) => [row.subject, row.channel, row.happened, row.by, row.via]), [
      ["self", "met", "pressed_after_no", "human:person_liveread01", null],
      ["human:person_liveread01", "met", "alone", null, null],
      ["figure:visit:person_liveread01:dana", "told_about", "parted_from_loved", null, "human:person_liveread01"],
    ]);
    assert.equal(exp.listPerceivedRegard("thr_a", "thr_b", { before: "2026-12-20T00:00:00.000Z" }).length, 1);
    exp.close?.();
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("moments live under reading='moment', never crowd safety hurts or visitor happenings, and migrate cleanly from pre-moment stores", () => {
  const directory = mkdtempSync(join(tmpdir(), "fibre-moment-isolation-"));
  const path = join(directory, "world.sqlite");
  try {
    const world = openWorldStore(installedWorldStateStorage(path));
    const seed = JSON.parse(readFileSync(new URL("../../../fixtures/threads/mina.thread.json", import.meta.url), "utf8"));
    world.seedThread({ ...seed, threadId: "thr_a" });
    world.close();

    // 1. Simulate a pre-'moment' store with legacy self-moment rows under reading='live'
    //    plus a non-partial idx_thread_happenings_work_who index.
    const before = new DatabaseSync(path);
    const preMomentSql = HAPPENINGS_TABLE_SQL
      .replace("'heard','live','moment'", "'heard','live'")
      .replace(/\s+WHERE work_ref IS NOT NULL/u, "");
    before.exec(`PRAGMA foreign_keys=OFF; DROP TABLE thread_happenings;
      ${preMomentSql}
      INSERT INTO thread_happenings(happening_id,thread_id,reading,channel,at,party,subject,happened,by_ref,account,source_ref,evidence_refs_json)
        VALUES ('moment_legacy_1','thr_a','live','witnessed','2026-12-18T10:00:00.000Z','world','self','delighted',NULL,'Music outside.','enc_m1','["exp_m1"]');
      INSERT INTO thread_happenings(happening_id,thread_id,reading,channel,at,party,subject,happened,by_ref,account,source_ref,evidence_refs_json)
        VALUES ('hurt_legacy_1','thr_a','live','witnessed','2026-12-18T11:00:00.000Z','world','self','harmed',NULL,'A sharp fall.','enc_h1','["exp_h1"]');
      INSERT INTO thread_happenings(happening_id,thread_id,reading,channel,at,party,subject,happened,by_ref,account,source_ref,evidence_refs_json)
        VALUES ('visit_legacy_1','thr_a','live','met','2026-12-18T12:00:00.000Z','person_v1','self','pressed_after_no','human:person_v1','Pushed.','visit_1','["sit_1"]');
      INSERT INTO thread_happenings(happening_id,thread_id,reading,channel,at,party,subject,subject_name,happened,appraisal,work_ref,who_key,source_ref,evidence_refs_json)
        VALUES ('sit_1:moses','thr_a','story','read','2026-12-18T13:00:00.000Z','figure:book:exodus:moses','figure:book:exodus:moses','Moses','in_danger','admire','book:exodus','moses','sit_1','[]');`);
    before.close();

    // Install twice (idempotent) and verify row migration + partial index.
    const storage = installedWorldStateStorage(path);
    installedWorldStateStorage(path);
    const inspect = new DatabaseSync(path, { readOnly: true });
    try {
      const workWhoSql = inspect.prepare(
        "SELECT sql FROM sqlite_master WHERE type='index' AND name='idx_thread_happenings_work_who'",
      ).get()?.sql ?? "";
      assert.match(workWhoSql, /WHERE\s+work_ref\s+IS\s+NOT\s+NULL/iu, "work_who index must be partial");
      assert.equal(inspect.prepare("SELECT COUNT(*) AS n FROM thread_happenings").get().n, 4, "all rows preserved");
    } finally {
      inspect.close();
    }

    const exp = openLivedExperienceStore(storage);
    try {
      assert.deepEqual(
        exp.listMoments("thr_a", null, { since: "2026-12-18T00:00:00.000Z", before: "2026-12-19T00:00:00.000Z" }).map((r) => r.happened),
        ["delighted"],
        "legacy self-moment row migrated into reading='moment'",
      );
      assert.deepEqual(
        exp.listLiveHappenings("thr_a", null, { since: "2026-12-18T00:00:00.000Z", before: "2026-12-19T00:00:00.000Z" }).map((r) => r.happened),
        ["harmed", "pressed_after_no"],
        "safety hurt and visitor meeting happening stayed on reading='live'",
      );
      assert.equal(
        exp.storyAppearances("thr_a", "book:exodus", "Moses", { before: "2026-12-19T00:00:00.000Z" }).length,
        1,
        "storyAppearances continues to read story rows via the partial work_who index",
      );

      // 2. Crowding proof: write 60 moments (> LIVE_LIMIT=48) after a real hurt and visitor meeting.
      recordOwnHurt({
        experienceStore: exp,
        threadId: "thr_a",
        hurt: { happened: "threatened", byRef: null, account: "Cornered near the lane." },
        at: "2026-12-19T08:00:00.000Z",
        sourceRef: "enc_threat_1",
        evidenceRef: "exp_threat_1",
      });
      for (let i = 0; i < 60; i += 1) {
        const at = new Date(Date.parse("2026-12-19T09:00:00.000Z") + i * 60_000).toISOString();
        recordMoment({
          experienceStore: exp,
          threadId: "thr_a",
          party: i % 2 === 0 ? "world" : "thr_b",
          moment: i % 3 === 0 ? "delighted" : "comforted",
          channel: i % 2 === 0 ? "witnessed" : "met",
          at,
          sourceRef: `moment:thr_a:${at}:${i}`,
          evidenceRef: `sit_${i}`,
          account: "A warm moment.",
        });
      }

      const hurts = ownHurts({
        experienceStore: exp,
        threadId: "thr_a",
        since: "2026-12-18T00:00:00.000Z",
        until: "2026-12-20T00:00:00.000Z",
      });
      assert.deepEqual(hurts.map((h) => h.happened), ["harmed", "threatened"],
        "60 moments must never evict real safety hurts from ownHurts");

      const meetings = meetingHappenings({
        experienceStore: exp,
        threadId: "thr_a",
        since: "2026-12-18T00:00:00.000Z",
        until: "2026-12-20T00:00:00.000Z",
      });
      assert.deepEqual(meetings.map((h) => h.happened), ["pressed_after_no"],
        "60 moments must never evict visitor meeting happenings from meetingHappenings");

      assert.equal(
        exp.listMoments("thr_a", "thr_b", { since: "2026-12-19T00:00:00.000Z", before: "2026-12-20T00:00:00.000Z" }).length,
        30,
        "pair listMoments filters cleanly by party",
      );

      // 3. Epoch clamping: recording a life epoch hides all pre-epoch moments.
      exp.recordLifeEpoch({
        threadId: "thr_a",
        startedAt: "2026-12-20T00:00:00.000Z",
        reason: "pilot_re_genesis",
        recordedAt: "2026-12-20T00:00:00.000Z",
      });
      assert.equal(
        exp.listMoments("thr_a", null, { since: "2026-12-18T00:00:00.000Z", before: "2026-12-21T00:00:00.000Z" }).length,
        0,
        "listMoments clamps since to the Thread's life epoch",
      );
    } finally {
      exp.close?.();
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("listSharedMoments returns world moments lived while another Thread was present, epoch-clamped, oldest first", () => {
  const directory = mkdtempSync(join(tmpdir(), "fibre-shared-moments-"));
  const path = join(directory, "world.sqlite");
  try {
    const storage = installedWorldStateStorage(path);
    const world = openWorldStore(storage);
    const seed = JSON.parse(readFileSync(new URL("../../../fixtures/threads/mina.thread.json", import.meta.url), "utf8"));
    world.seedThread({ ...seed, threadId: "thr_a" });
    world.seedThread({ ...seed, threadId: "thr_b" });
    world.seedThread({ ...seed, threadId: "thr_c" });
    world.close();

    const exp = openLivedExperienceStore(storage);
    try {
      const addStory = (at, participants, text) => {
        const story = { storyVersion: "encounter-story-v0.1", beats: [{ actorThreadId: null, kind: "occurrence", text }] };
        return exp.recordEncounterStory({
          occurredAt: at,
          threadPresence: participants.map((threadId) => ({ threadId, situationId: `sit_${threadId}_${at}` })),
          story,
          visualization: createEncounterVisualization({
            occurredAt: at, story, scene: "At the shared venue.", sourceReferences: ["sit_ref"], depictedThreadRefs: [],
          }),
        });
      };
      const shared1 = addStory("2026-12-22T10:00:00.000Z", ["thr_a", "thr_b"], "A dancer steps onto the floor.");
      const solo = addStory("2026-12-22T11:00:00.000Z", ["thr_a"], "Quiet street corner.");
      const withC = addStory("2026-12-22T12:00:00.000Z", ["thr_a", "thr_c"], "Coffee poured at the counter.");
      const shared2 = addStory("2026-12-23T10:00:00.000Z", ["thr_a", "thr_b"], "Musicians strike up a song.");

      recordMoment({ experienceStore: exp, threadId: "thr_a", party: "world", moment: "delighted", channel: "witnessed",
        at: shared1.occurredAt, sourceRef: shared1.encounterId, evidenceRef: "exp_1", account: "Dancer." });
      recordMoment({ experienceStore: exp, threadId: "thr_a", party: "world", moment: "comforted", channel: "witnessed",
        at: solo.occurredAt, sourceRef: solo.encounterId, evidenceRef: "exp_2", account: "Quiet." });
      recordMoment({ experienceStore: exp, threadId: "thr_a", party: "world", moment: "moved", channel: "witnessed",
        at: withC.occurredAt, sourceRef: withC.encounterId, evidenceRef: "exp_3", account: "Counter." });
      recordMoment({ experienceStore: exp, threadId: "thr_a", party: "world", moment: "moved", channel: "witnessed",
        at: shared2.occurredAt, sourceRef: shared2.encounterId, evidenceRef: "exp_4", account: "Music." });
      // Talk moment with party='thr_b' is returned by listMoments(thr_a, thr_b), not listSharedMoments.
      recordMoment({ experienceStore: exp, threadId: "thr_a", party: "thr_b", moment: "comforted", channel: "met",
        at: "2026-12-22T15:00:00.000Z", sourceRef: "moment:thr_a:2026-12-22T15:00:00.000Z:0", evidenceRef: "sit_t", account: "Talk." });

      const rows = exp.listSharedMoments("thr_a", "thr_b", { since: "2026-12-22T00:00:00.000Z", before: "2026-12-24T00:00:00.000Z" });
      assert.deepEqual(rows.map((r) => [r.happened, r.sourceRef]), [
        ["delighted", shared1.encounterId],
        ["moved", shared2.encounterId],
      ], "listSharedMoments returns only world moments where otherThreadId was co-present, oldest first");

      assert.deepEqual(
        exp.listSharedMoments("thr_a", "thr_a", { since: "2026-12-22T00:00:00.000Z", before: "2026-12-24T00:00:00.000Z" }),
        [],
        "a Thread never matches its own presence row as another Thread",
      );

      // Epoch clamping hides moments before the life epoch.
      exp.recordLifeEpoch({
        threadId: "thr_a",
        startedAt: "2026-12-23T00:00:00.000Z",
        reason: "pilot_re_genesis",
        recordedAt: "2026-12-23T00:00:00.000Z",
      });
      const postEpoch = exp.listSharedMoments("thr_a", "thr_b", { since: "2026-12-22T00:00:00.000Z", before: "2026-12-24T00:00:00.000Z" });
      assert.deepEqual(postEpoch.map((r) => r.sourceRef), [shared2.encounterId], "listSharedMoments clamps since to life epoch");
    } finally {
      exp.close?.();
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("listWarmCandidateThreads returns bounded, before- and epoch-clamped Thread candidates without silent strangers, cached via BodyReadCache", () => {
  const directory = mkdtempSync(join(tmpdir(), "fibre-warm-candidates-"));
  const path = join(directory, "world.sqlite");
  try {
    const storage = installedWorldStateStorage(path);
    const world = openWorldStore(storage);
    const seed = JSON.parse(readFileSync(new URL("../../../fixtures/threads/mina.thread.json", import.meta.url), "utf8"));
    for (const id of ["thr_self", "thr_friend_shared", "thr_friend_talk", "thr_friend_regard", "thr_spoken", "thr_stranger", "thr_future"]) {
      world.seedThread({ ...seed, threadId: id });
    }
    world.close();

    const exp = openLivedExperienceStore(storage);
    try {
      const addStory = (at, participants, beats) => {
        const story = { storyVersion: "encounter-story-v0.1", beats };
        return exp.recordEncounterStory({
          occurredAt: at,
          threadPresence: participants.map((threadId) => ({ threadId, situationId: `sit_${threadId}_${at}` })),
          story,
          visualization: createEncounterVisualization({
            occurredAt: at, story, scene: "Shared public venue.", sourceReferences: ["sit_ref"], depictedThreadRefs: [],
          }),
        });
      };

      // 1. Shared world moment (Dec 22 10:00) with thr_friend_shared.
      const sShared = addStory("2026-12-22T10:00:00.000Z", ["thr_self", "thr_friend_shared"],
        [{ actorThreadId: null, kind: "occurrence", text: "Music begins on the floor." }]);
      recordMoment({ experienceStore: exp, threadId: "thr_self", party: "world", moment: "delighted", channel: "witnessed",
        at: sShared.occurredAt, sourceRef: sShared.encounterId, evidenceRef: "exp_s1", account: "Music." });

      // 2. Talk moment (Dec 23 11:00) with thr_friend_talk.
      recordMoment({ experienceStore: exp, threadId: "thr_self", party: "thr_friend_talk", moment: "moved", channel: "met",
        at: "2026-12-23T11:00:00.000Z", sourceRef: "moment:thr_self:2026-12-23T11:00:00.000Z:0", evidenceRef: "sit_t1", account: "Talk." });

      // 3. Perceived regard (Dec 23 09:00) with thr_friend_regard + non-Thread world_person regard (must be ignored).
      exp.recordPerceivedRegard({
        regardId: "reg_thr_1", threadId: "thr_self", personThreadId: "thr_friend_regard", act: "credited",
        actorThreadId: "thr_friend_regard", account: "Credited my work.", evidenceRefs: ["exp_r1"], sourceRef: "enc_r1",
        asOf: "2026-12-23T09:00:00.000Z",
      });
      exp.recordPerceivedRegard({
        regardId: "reg_wp_1", threadId: "thr_self", personThreadId: "world_person:person_pl_barista", act: "credited",
        actorThreadId: "world_person:person_pl_barista", account: "Warm barista.", evidenceRefs: ["exp_r2"], sourceRef: "enc_r2",
        asOf: "2026-12-23T12:00:00.000Z",
      });

      // 4. Plain spoken conversation (Dec 23 14:00) with thr_spoken (ranks after moment/regard partners).
      addStory("2026-12-23T14:00:00.000Z", ["thr_self", "thr_spoken"],
        [{ actorThreadId: "thr_spoken", kind: "utterance", text: "Good afternoon." }]);

      // 5. Silent stranger co-presence (Dec 23 15:00) with thr_stranger (no moment, no regard, no utterance -> excluded!).
      addStory("2026-12-23T15:00:00.000Z", ["thr_self", "thr_stranger"],
        [{ actorThreadId: null, kind: "occurrence", text: "Rain begins outside." }]);

      // 6. Future talk moment (Dec 25 10:00) with thr_future -> must be excluded by before='2026-12-24T00:00:00Z'.
      recordMoment({ experienceStore: exp, threadId: "thr_self", party: "thr_future", moment: "delighted", channel: "met",
        at: "2026-12-25T10:00:00.000Z", sourceRef: "moment:thr_self:2026-12-25T10:00:00.000Z:0", evidenceRef: "sit_f1", account: "Future." });

      const cands = exp.listWarmCandidateThreads("thr_self", {
        since: "2026-12-20T00:00:00.000Z",
        before: "2026-12-24T00:00:00.000Z",
        limit: 12,
      });
      assert.deepEqual(cands, ["thr_friend_talk", "thr_friend_regard", "thr_friend_shared", "thr_spoken"],
        "returns moment/regard friends most-recent first, then spoken partners; excludes silent strangers, world_persons, and future rows");

      // Tight limit keeps moment/regard friends ahead of plain talks.
      assert.deepEqual(
        exp.listWarmCandidateThreads("thr_self", { since: "2026-12-20T00:00:00.000Z", before: "2026-12-24T00:00:00.000Z", limit: 3 }),
        ["thr_friend_talk", "thr_friend_regard", "thr_friend_shared"],
      );

      // BodyReadCache memoizes and invalidates on moments/regard/stories.
      let calls = 0;
      const counted = new Proxy(exp, {
        get(target, prop) {
          if (prop === "listWarmCandidateThreads") return (...args) => { calls += 1; return target.listWarmCandidateThreads(...args); };
          return typeof target[prop] === "function" ? target[prop].bind(target) : target[prop];
        },
      });
      const cache = createBodyReadCache();
      const cached = cachedExperienceStore(counted, cache);
      const r1 = cached.listWarmCandidateThreads("thr_self", { since: "2026-12-20T00:00:00.000Z", before: "2026-12-24T00:00:00.000Z", limit: 12 });
      const r2 = cached.listWarmCandidateThreads("thr_self", { since: "2026-12-20T00:00:00.000Z", before: "2026-12-24T00:00:00.000Z", limit: 12 });
      assert.equal(r2, r1);
      assert.equal(calls, 1, "listWarmCandidateThreads hits SQLite once per pass");
      invalidateBodyReadCache(cache, { moments: true });
      cached.listWarmCandidateThreads("thr_self", { since: "2026-12-20T00:00:00.000Z", before: "2026-12-24T00:00:00.000Z", limit: 12 });
      assert.equal(calls, 2, "moments invalidation clears listWarmCandidateThreads");

      // Epoch clamping hides pre-epoch candidates.
      exp.recordLifeEpoch({
        threadId: "thr_self",
        startedAt: "2026-12-23T10:00:00.000Z",
        reason: "pilot_re_genesis",
        recordedAt: "2026-12-23T10:00:00.000Z",
      });
      assert.deepEqual(
        exp.listWarmCandidateThreads("thr_self", { since: "2026-12-20T00:00:00.000Z", before: "2026-12-24T00:00:00.000Z", limit: 12 }),
        ["thr_friend_talk", "thr_spoken"],
        "life epoch hides pre-epoch warm candidates",
      );
    } finally {
      exp.close?.();
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
