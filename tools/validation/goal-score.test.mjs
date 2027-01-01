import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";

import { BASELINE_GOAL_SCORECARD, normalizeGoalScorecard } from "#apps/admin-dashboard/goal-scorecard-model.mjs";
import { installedWorldStateStorage } from "#services/world-kernel/test/support/world-state-storage-fixture.mjs";
import { openLivedNowStore } from "#services/world-kernel/src/lived-now-store.mjs";
import { openLivedExperienceStore } from "#services/world-kernel/src/lived-experience-store.mjs";
import { formatLivedCatchLines, formatReadingClosureLines, formatScorecardReport, measureLivedCatch, measureReadingLife, scoreWorldRun } from "./goal-score.mjs";

test("goal:score computes G3-G5 leaves from World records and enforces the (R) 50% positive rehearsal cap", () => {
  const dir = mkdtempSync(join(tmpdir(), "fibre-goal-score-test-"));
  const dbPath = join(dir, "world.sqlite");
  try {
    const storage = installedWorldStateStorage(dbPath);
    const lived = openLivedNowStore(storage);
    const experience = openLivedExperienceStore(storage);
    const tomoca = lived.admitPublicPlace({
      venueIdentity: "fixture:tomoca",
      displayName: "Tomoca Coffee",
      streetAddress: "Wavel Street",
      locality: "Addis Ababa",
      country: "Ethiopia",
      countryCode: "ET",
      lat: 9.033,
      long: 38.75,
      timeZone: "Africa/Addis_Ababa",
      evidenceRef: "https://example.org/tomoca",
      affordances: ["Coffee"],
    });
    lived.close?.();
    experience.close?.();
    storage.close?.();

    const db = new DatabaseSync(dbPath);
    const t0 = "2026-12-06T08:00:00.000Z";
    const t1 = "2026-12-06T12:00:00.000Z";
    const t2 = "2026-12-07T12:00:00.000Z";

    const sitJson = JSON.stringify({ situationId: "sit_1", phase: "at_place", wakefulness: "awake", location: { kind: "place", placeRef: "wpl_abrehot" } });
    const placeJson = JSON.stringify({ placeRef: "wpl_abrehot", displayName: "Abrehot Library", physicalVenue: { ref: "venue_abrehot", displayName: "Abrehot Library" } });

    db.prepare("INSERT INTO threads (thread_id, version, status, state_json, state_hash, last_event_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)").run(
      "thr_kadir", 1, "active",
      JSON.stringify({ threadId: "thr_kadir", identity: { name: "Abel" }, genome: { urgeProjection: [] } }),
      "sha256:state", "evt_1", t0, t0,
    );
    db.prepare("INSERT INTO current_situation_records (situation_id, thread_id, established_at, record_json, record_digest) VALUES (?, ?, ?, ?, ?)").run(
      "sit_1", "thr_kadir", t1, sitJson, "sha256:sit1",
    );
    db.prepare("INSERT INTO world_places (place_ref, record_json, record_digest) VALUES (?, ?, ?)").run(
      "wpl_abrehot", placeJson, "sha256:pl1",
    );
    db.prepare("INSERT INTO thread_known_places (thread_id, place_ref) VALUES (?, ?)").run(
      "thr_kadir", "wpl_abrehot",
    );
    db.prepare("INSERT INTO thread_livelihood (thread_id, revision, livelihood_json, evidence_refs_json, formed_by, source_ref, as_of) VALUES (?, ?, ?, ?, ?, ?, ?)").run(
      "thr_kadir", 2, JSON.stringify({ placeRef: "wpl_abrehot", place: "Abrehot Library" }), "[]", "consolidation", "con_1", t1,
    );
    db.prepare("INSERT INTO venue_holdings (holding_ref, venue_ref, section, position, work_json, recorded_at) VALUES (?, ?, ?, ?, ?, ?)").run(
      "hold_news_1", "venue_abrehot", "table:week-1", 0,
      JSON.stringify({ source: "global-voices", sourceId: "1", kind: "news", title: "Addis Microgrid" }),
      t0,
    );
    db.prepare("INSERT INTO venue_holdings (holding_ref, venue_ref, section, position, work_json, recorded_at) VALUES (?, ?, ?, ?, ?, ?)").run(
      "hold_book_1", "venue_abrehot", "shelf:history", 0,
      JSON.stringify({ source: "gutenberg", sourceId: "2", kind: "book", title: "History" }),
      t0,
    );
    db.prepare("INSERT INTO thread_readings (thread_id, work_ref, holding_ref, title, next_byte, status, last_read_at) VALUES (?, ?, ?, ?, ?, ?, ?)").run(
      "thr_kadir", "global-voices:1", "hold_news_1", "Addis Microgrid", null, "finished", t1,
    );
    db.prepare("INSERT INTO thread_readings (thread_id, work_ref, holding_ref, title, next_byte, status, last_read_at) VALUES (?, ?, ?, ?, ?, ?, ?)").run(
      "thr_kadir", "gutenberg:2", "hold_book_1", "History", null, "finished", t2,
    );
    db.prepare("INSERT INTO thread_knowledge_events (knowledge_id, thread_id, subject_key, subject, learning, source_kind, source_ref, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)").run(
      "kn_1", "thr_kadir", "microgrid", "microgrid", "discovery", "book", "global-voices:1", t1,
    );
    db.prepare("INSERT INTO thread_knowledge_events (knowledge_id, thread_id, subject_key, subject, learning, source_kind, source_ref, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)").run(
      "kn_2", "thr_kadir", "transit", "transit", "discovery", "heard", "enc_1", t2,
    );
    db.close();

    const scored = scoreWorldRun({
      sqlitePath: dbPath,
      from: t0,
      to: t2,
      rehearsal: true,
      gitSha: "a".repeat(40),
      label: "rehearsal:test",
    });

    assert.equal(scored.scorecard.leaves.length, 15);
    assert.equal(scored.diagnostics.discoveries, 2);
    assert.equal(scored.diagnostics.modernWorksRead, 1);
    assert.equal(scored.diagnostics.finishedBooks, 2);
    assert.equal(scored.diagnostics.peerTeachings, 1);

    // G3.2 raw = -0.25 + 0.10 + 0.30 = +0.15 -> rehearsal (R) 50% positive cap = +0.08
    const g32 = scored.scorecard.leaves.find((l) => l.id === "G3.2");
    assert.equal(g32.rehearsal, true);
    assert.equal(g32.score, 0.08);

    // G4.2 positive peer teaching is also capped 50% under rehearsal (R)
    const g42 = scored.scorecard.leaves.find((l) => l.id === "G4.2");
    assert.ok(g42.score > 0 && g42.score <= 0.25, `expected capped positive G4.2, got ${g42.score}`);

    const text = formatScorecardReport({ scorecard: scored.scorecard, diagnostics: scored.diagnostics });
    assert.match(text, /FIBRE GOAL SCORECARD/u);
    assert.match(text, /G0 North Star: [+-]?\d+\.\d{2}/u);
    assert.match(text, /\n\s+G3\s+[+-]?\d+\.\d{2}\s+min=/u);
    assert.doesNotMatch(text, /\bNaN\b/u);
    assert.match(text, /discoveries=2, modernWorksRead=1, finishedBooks=2, peerTeachings=1/u);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("goal:score reads reading closure questions, rereads, set_aside, and their-shoes people per Thread and formats A/B deltas", () => {
  const dir = mkdtempSync(join(tmpdir(), "fibre-goal-score-closure-test-"));
  const dbPath = join(dir, "world.sqlite");
  try {
    const storage = installedWorldStateStorage(dbPath);
    const lived = openLivedNowStore(storage);
    const experience = openLivedExperienceStore(storage);
    const tomoca = lived.admitPublicPlace({
      venueIdentity: "fixture:tomoca",
      displayName: "Tomoca Coffee",
      streetAddress: "Wavel Street",
      locality: "Addis Ababa",
      country: "Ethiopia",
      countryCode: "ET",
      lat: 9.033,
      long: 38.75,
      timeZone: "Africa/Addis_Ababa",
      evidenceRef: "https://example.org/tomoca",
      affordances: ["Coffee"],
    });
    lived.close?.();
    experience.close?.();
    storage.close?.();

    const db = new DatabaseSync(dbPath);
    const tBefore = "2026-11-20T08:00:00.000Z";
    const t0 = "2026-12-06T08:00:00.000Z";
    const t1 = "2026-12-06T12:00:00.000Z";
    const t2 = "2026-12-07T12:00:00.000Z";
    const t3 = "2026-12-08T12:00:00.000Z";

    db.prepare("INSERT INTO threads (thread_id, version, status, state_json, state_hash, last_event_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)").run(
      "thr_kaleb", 1, "active",
      JSON.stringify({ threadId: "thr_kaleb", identity: { name: "Dawit" }, genome: { urgeProjection: [] } }),
      "sha256:state", "evt_1", tBefore, tBefore,
    );
    db.prepare("INSERT INTO venue_holdings (holding_ref, venue_ref, section, position, work_json, recorded_at) VALUES (?, ?, ?, ?, ?, ?)").run(
      "hold_josephus", "venue_abrehot", "shelf:history", 0,
      JSON.stringify({ source: "gutenberg", sourceId: "2848", kind: "book", title: "Josephus" }),
      tBefore,
    );
    db.prepare("INSERT INTO venue_holdings (holding_ref, venue_ref, section, position, work_json, recorded_at) VALUES (?, ?, ?, ?, ?, ?)").run(
      "hold_old", "venue_abrehot", "shelf:history", 1,
      JSON.stringify({ source: "gutenberg", sourceId: "99", kind: "book", title: "Old Book" }),
      tBefore,
    );
    db.prepare("INSERT INTO venue_holdings (holding_ref, venue_ref, section, position, work_json, recorded_at) VALUES (?, ?, ?, ?, ?, ?)").run(
      "hold_news", "venue_abrehot", "table:week-1", 0,
      JSON.stringify({ source: "global-voices", sourceId: "860541", kind: "news", title: "Daily Dispatch" }),
      tBefore,
    );
    db.prepare("INSERT INTO thread_readings (thread_id, work_ref, holding_ref, title, next_byte, status, last_read_at) VALUES (?, ?, ?, ?, ?, ?, ?)").run(
      "thr_kaleb", "gutenberg:2848", "hold_josephus", "Josephus", null, "finished", t2,
    );
    db.prepare("INSERT INTO thread_readings (thread_id, work_ref, holding_ref, title, next_byte, status, last_read_at) VALUES (?, ?, ?, ?, ?, ?, ?)").run(
      "thr_kaleb", "global-voices:860541", "hold_news", "Daily Dispatch", null, "finished", t2,
    );
    // Letting go preserves last_read_at as the last real sitting (even before window `from`).
    db.prepare("INSERT INTO thread_readings (thread_id, work_ref, holding_ref, title, next_byte, status, last_read_at) VALUES (?, ?, ?, ?, ?, ?, ?)").run(
      "thr_kaleb", "gutenberg:99", "hold_old", "Old Book", 4000, "set_aside", tBefore,
    );

    // Sitting 1 finishes Josephus (next_byte IS NULL); Sitting 2 rereads Josephus (book) from start_byte = 0.
    // Sitting 3 finishes a news piece; Sitting 4 rereads that news piece from start_byte = 0.
    db.prepare(`INSERT INTO thread_reading_sittings (sitting_id, thread_id, work_ref, holding_ref, read_at, start_byte, next_byte, approx_pages, passages_json)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
      "sit_r1", "thr_kaleb", "gutenberg:2848", "hold_josephus", t1, 50000, null, 20, "[]",
    );
    db.prepare(`INSERT INTO thread_reading_sittings (sitting_id, thread_id, work_ref, holding_ref, read_at, start_byte, next_byte, approx_pages, passages_json)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
      "sit_r2", "thr_kaleb", "gutenberg:2848", "hold_josephus", t2, 0, 30000, 15, "[]",
    );
    db.prepare(`INSERT INTO thread_reading_sittings (sitting_id, thread_id, work_ref, holding_ref, read_at, start_byte, next_byte, approx_pages, passages_json)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
      "sit_n1", "thr_kaleb", "global-voices:860541", "hold_news", t1, 0, null, 3, "[]",
    );
    db.prepare(`INSERT INTO thread_reading_sittings (sitting_id, thread_id, work_ref, holding_ref, read_at, start_byte, next_byte, approx_pages, passages_json)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
      "sit_n2", "thr_kaleb", "global-voices:860541", "hold_news", t2, 0, null, 3, "[]",
    );

    // Closure questions: q1 opened at t1, worked_out at t2; q2 opened at t1, cold at t2; q3 opened at t2, held at end.
    const insQ = db.prepare(`INSERT INTO thread_reading_questions
      (question_id, event, thread_id, work_ref, sitting_id, at, question, about_json, answer, how)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    insQ.run("q1", "opened", "thr_kaleb", "gutenberg:2848", "sit_r1", t1, "Why did they flee?", "[]", "", null);
    insQ.run("q1", "answered", "thr_kaleb", "gutenberg:2848", "sit_r2", t2, "Why did they flee?", "[]", "Pharaoh pursued.", "worked_out");
    insQ.run("q2", "opened", "thr_kaleb", "gutenberg:2848", "sit_r1", t1, "What became of the scribe?", "[]", "", null);
    insQ.run("q2", "cold", "thr_kaleb", "gutenberg:2848", "sit_r2", t2, "What became of the scribe?", "[]", "", null);
    insQ.run("q3", "opened", "thr_kaleb", "gutenberg:2848", "sit_r2", t2, "How does the covenant hold?", "[]", "", null);

    // Their shoes: Moses admired & in_danger; Nimrod disliked & achieved.
    // (ADR-0052 §4: people read of in a story are happenings in thread_happenings.)
    const insP = db.prepare(`INSERT INTO thread_happenings
      (happening_id, thread_id, reading, channel, at, party, subject, subject_name, happened, appraisal, wants, fears,
        work_ref, who_key, source_ref, evidence_refs_json)
      VALUES (?, ?, 'story', 'read', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '[]')`);
    const person = (sitting, key, at, who, wants, fears, happened, struck) => insP.run(`${sitting}:${key}`, "thr_kaleb", at,
      `figure:gutenberg:2848:${key}`, `figure:gutenberg:2848:${key}`, who, happened, struck, wants, fears, "gutenberg:2848", key, sitting);
    person("sit_r1", "moses", t1, "Moses", "lead people to safety", "capture", "in_danger", "admire");
    person("sit_r2", "nimrod", t2, "Nimrod", "dominion", "revolt", "achieved", "dislike");

    const reading = measureReadingLife({
      db,
      living: [{ threadId: "thr_kaleb", name: "Dawit" }],
      from: t0,
      to: t3,
    });
    db.close();

    assert.equal(reading.totals.sittings, 4);
    assert.equal(reading.totals.rereads, 2);
    assert.equal(reading.totals.bookRereads, 1);
    assert.equal(reading.totals.newsRereads, 1);
    assert.equal(reading.totals.finished, 2);
    assert.equal(reading.totals.setAside, 1);
    assert.equal(reading.totals.questions.opened, 3);
    assert.equal(reading.totals.questions.heldAtEnd, 1);
    assert.equal(reading.totals.questions.meanHeld, 1.5);
    assert.equal(reading.totals.questions.answered, 1);
    assert.equal(reading.totals.questions.workedOut, 1);
    assert.equal(reading.totals.questions.told, 0);
    assert.equal(reading.totals.questions.cold, 1);
    assert.equal(reading.totals.storyPeople.total, 2);
    assert.equal(reading.totals.storyPeople.perSitting, 0.5);
    assert.deepEqual(reading.totals.storyPeople.struck, { admire: 1, ordinary: 0, dislike: 1 });
    assert.deepEqual(reading.totals.storyPeople.happened, { in_danger: 1, achieved: 1 });

    const controlReading = {
      totals: {
        sittings: 2, rereads: 4, bookRereads: 3, newsRereads: 1, finished: 1, setAside: 0, modernWorks: 0, peerTeachings: 0,
        questions: { opened: 0, heldAtEnd: 0, meanHeld: 0, answered: 0, workedOut: 0, told: 0, cold: 0, hanging: 0, forgotten: 0 },
        storyPeople: { total: 0, perSitting: 0, struck: { admire: 0, ordinary: 0, dislike: 0 }, happened: {} },
      },
      perThread: [],
    };
    const lines = formatReadingClosureLines(reading, controlReading).join("\n");
    assert.match(lines, /Reading, Their-Shoes & Closure \(A\/B: control -> treatment\):/u);
    assert.match(lines, /rereads 4 -> 2 \(-2\) \(books 3->1, news 1->1\)/u);
    assert.match(lines, /answered 0 -> 1 \(\+1\) \(worked 1 \/ told 0\)/u);
    assert.match(lines, /Dawit\s+4 \/  2 \/  2\[1:1\] \/  1 \/  1 \| Q 3\/1\(avg 1\.5\)\/1\[1:0\]\/1 \| P 2\[1:0:1\]/u);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("goal:score measures livedCatch (Article XIV) away vs home, day over day, epoch-clamped, with unread fallback", () => {
  const dir = mkdtempSync(join(tmpdir(), "fibre-goal-score-catch-test-"));
  const dbPath = join(dir, "world.sqlite");
  try {
    const storage = installedWorldStateStorage(dbPath);
    const lived = openLivedNowStore(storage);
    const experience = openLivedExperienceStore(storage);
    const tomoca = lived.admitPublicPlace({
      venueIdentity: "fixture:tomoca",
      displayName: "Tomoca Coffee",
      streetAddress: "Wavel Street",
      locality: "Addis Ababa",
      country: "Ethiopia",
      countryCode: "ET",
      lat: 9.033,
      long: 38.75,
      timeZone: "Africa/Addis_Ababa",
      evidenceRef: "https://example.org/tomoca",
      affordances: ["Coffee"],
    });
    lived.close?.();
    experience.close?.();
    storage.close?.();

    const db = new DatabaseSync(dbPath);
    const epoch = "2026-12-22T00:00:00.000Z";
    const from = "2026-12-21T00:00:00.000Z";
    const to = "2026-12-24T23:59:59.000Z";

    db.prepare("INSERT INTO threads (thread_id, version, status, state_json, state_hash, last_event_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)").run(
      "thr_dawit", 1, "active",
      JSON.stringify({ threadId: "thr_dawit", identity: { name: "Dawit Tesfaye" }, genome: { urgeProjection: [] } }),
      "sha256:state", "evt_1", "2026-12-01T00:00:00.000Z", "2026-12-01T00:00:00.000Z",
    );
    db.prepare("INSERT INTO thread_life_epochs (thread_id, started_at, reason, recorded_at) VALUES (?, ?, ?, ?)").run(
      "thr_dawit", epoch, "pilot_re_genesis", epoch,
    );
    db.prepare("INSERT INTO world_places (place_ref, record_json, record_digest) VALUES (?, ?, ?)").run(
      "wpl_home",
      JSON.stringify({ ref: "wpl_home", placeKind: "place", displayName: "Dawit's rooms", ownerThreadId: "thr_dawit", physicalVenue: null }),
      "sha256:home",
    );
    db.prepare("INSERT INTO world_places (place_ref, record_json, record_digest) VALUES (?, ?, ?)").run(
      "wpl_cafe",
      JSON.stringify({ ref: "wpl_cafe", placeKind: "public_venue", displayName: "Tomoca", physicalVenue: { ref: "venue_tomoca", displayName: "Tomoca" } }),
      "sha256:cafe",
    );
    db.prepare("INSERT INTO thread_known_places (thread_id, place_ref) VALUES (?, ?)").run("thr_dawit", "wpl_home");
    db.prepare("INSERT INTO thread_known_places (thread_id, place_ref) VALUES (?, ?)").run("thr_dawit", "wpl_cafe");
    const insSit = db.prepare("INSERT INTO current_situation_records (situation_id, thread_id, established_at, record_json, record_digest) VALUES (?, ?, ?, ?, ?)");
    const insStory = db.prepare(`INSERT INTO encounter_story_records
      (encounter_id, occurred_at, story_json, visualization_prompt, visualization_prompt_digest, visualization_source_refs_json, depicted_thread_refs_json, record_digest)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`);
    const insExp = db.prepare("INSERT INTO thread_encounter_experiences (experience_id, thread_id, encounter_ref, situation_id, occurred_at, experience_text, felt_intensity, record_digest) VALUES (?, ?, ?, ?, ?, ?, ?, ?)");

    const addExp = (id, sitId, placeRef, at, intensity, wakefulness = "awake") => {
      insSit.run(sitId, "thr_dawit", at, JSON.stringify({
        situationId: sitId, phase: "at_place", wakefulness, location: { kind: "place", placeRef },
      }), `sha256:${sitId}`);
      insStory.run(`enc_${id}`, at, JSON.stringify({ storyVersion: "encounter-story-v0.1", beats: [] }),
        "Scene.", `sha256:vis_${id}`, JSON.stringify([sitId]), "[]", `sha256:enc_${id}`);
      insExp.run(`exp_${id}`, "thr_dawit", `enc_${id}`, sitId, at, "Lived moment.", intensity, `sha256:exp_${id}`);
    };

    // Pre-epoch experience must be excluded by life-epoch clamp.
    addExp("pre", "sit_pre", "wpl_cafe", "2026-12-21T15:00:00.000Z", 0.90);
    // Day 1 (Dec 22): away 0.70 + home 0.30 = 1.00
    addExp("d1_away", "sit_d1a", "wpl_cafe", "2026-12-22T10:00:00.000Z", 0.70);
    addExp("d1_home", "sit_d1h", "wpl_home", "2026-12-22T19:00:00.000Z", 0.30);
    // Day 2 (Dec 23): away 0.80 + away unread (0.20) = 1.00
    addExp("d2_away1", "sit_d2a1", "wpl_cafe", "2026-12-23T11:00:00.000Z", 0.80);
    addExp("d2_away2", "sit_d2a2", "wpl_cafe", "2026-12-23T15:00:00.000Z", null);
    // Day 3 (Dec 24): away 0.60 + asleep summary 0.20 (other) = 0.80 -> day3/day2 = 0.80
    addExp("d3_away", "sit_d3a", "wpl_cafe", "2026-12-24T12:00:00.000Z", 0.60);
    addExp("d3_sleep", "sit_d3s", "wpl_home", "2026-12-24T22:00:00.000Z", 0.20, "asleep");
    db.close();

    const scored = scoreWorldRun({ sqlitePath: dbPath, from, to, rehearsal: true, label: "rehearsal:catch" });
    const lc = scored.diagnostics.livedCatch;
    assert.equal(lc.totals.experiences, 6, "pre-epoch experience excluded");
    assert.equal(lc.totals.measured, 5);
    assert.equal(lc.totals.unread, 1);
    assert.equal(lc.totals.catchTotal, 2.8);
    assert.equal(lc.totals.away.experiences, 4);
    assert.equal(lc.totals.away.catch, 2.3);
    assert.equal(lc.totals.home.experiences, 1);
    assert.equal(lc.totals.home.catch, 0.3);
    assert.equal(lc.totals.other.experiences, 1);
    assert.equal(lc.totals.other.catch, 0.2);
    assert.deepEqual(lc.byDay.map((d) => [d.day, d.catchTotal, d.away.catch, d.home.catch]), [
      ["2026-12-22", 1, 0.7, 0.3],
      ["2026-12-23", 1, 1, 0],
      ["2026-12-24", 0.8, 0.6, 0],
    ]);
    assert.equal(lc.retention.day3VsDay2, 0.8);
    assert.equal(lc.retention.lastVsPrev, 0.8);

    const rendered = formatScorecardReport({ scorecard: scored.scorecard, diagnostics: scored.diagnostics });
    assert.match(rendered, /Lived Catch \(Article XIV/u);
    assert.match(rendered, /away=2\.30 \(4 exp\) · home=0\.30 \(1 exp\)/u);
    assert.match(rendered, /day3\/day2=0\.80 \(target >= 0\.50\)/u);
    assert.match(formatLivedCatchLines(lc, { totals: { catchTotal: 1.5, away: { catch: 1.0 }, home: { catch: 0.5 }, other: { experiences: 0, catch: 0 } } }).join("\n"),
      /total 1\.50 -> 2\.80 \(\+1\.30\)/u);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("goal:score measures social moments, pair warmth, appointments, told_about hearings, and friend-learned venue visits", async () => {
  const { formatMomentsAndM1Lines } = await import("./social-moments-metrics.mjs");
  const dir = mkdtempSync(join(tmpdir(), "fibre-goal-score-m1-test-"));
  const dbPath = join(dir, "world.sqlite");
  try {
    const storage = installedWorldStateStorage(dbPath);
    const lived = openLivedNowStore(storage);
    const experience = openLivedExperienceStore(storage);
    const tomoca = lived.admitPublicPlace({
      venueIdentity: "fixture:tomoca",
      displayName: "Tomoca Coffee",
      streetAddress: "Wavel Street",
      locality: "Addis Ababa",
      country: "Ethiopia",
      countryCode: "ET",
      lat: 9.033,
      long: 38.75,
      timeZone: "Africa/Addis_Ababa",
      evidenceRef: "https://example.org/tomoca",
      affordances: ["Coffee"],
    });
    lived.close?.();
    experience.close?.();
    storage.close?.();

    const db = new DatabaseSync(dbPath);
    const from = "2026-12-22T00:00:00.000Z";
    const to = "2026-12-25T00:00:00.000Z";
    const insThread = db.prepare("INSERT INTO threads (thread_id, version, status, state_json, state_hash, last_event_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)");
    const insSit = db.prepare("INSERT INTO current_situation_records (situation_id, thread_id, established_at, record_json, record_digest) VALUES (?, ?, ?, ?, ?)");

    // Ensure friend-learned provenance columns exist even before Patch 1 is applied on the branch.
    const kCols = db.prepare("PRAGMA table_info(thread_known_places)").all().map((c) => c.name);
    if (!kCols.includes("learned_from_thread_id")) {
      db.exec("ALTER TABLE thread_known_places ADD COLUMN learned_from_thread_id TEXT");
      db.exec("ALTER TABLE thread_known_places ADD COLUMN source_ref TEXT");
      db.exec("ALTER TABLE thread_known_places ADD COLUMN learned_at TEXT");
    }

    const addThread = (id, name, sitAt, placeRef) => {
      insThread.run(id, 1, "active", JSON.stringify({ threadId: id, identity: { name }, genome: { urgeProjection: [] } }),
        `sha256:${id}`, `evt_${id}`, "2026-12-01T00:00:00.000Z", "2026-12-01T00:00:00.000Z");
      const sitId = `sit_${id}_1`;
      const recJson = JSON.stringify({
        situationId: sitId, threadId: id, establishedAt: sitAt, phase: "at_place", wakefulness: "awake", location: { kind: "place", placeRef },
      });
      insSit.run(sitId, id, sitAt, recJson, `sha256:${sitId}`);
    };

    addThread("thr_a", "Dawit Lemma", "2026-12-22T09:00:00.000Z", tomoca.ref);
    addThread("thr_b", "Selamawit Desta", "2026-12-23T15:00:00.000Z", tomoca.ref);
    // Continuous waking situations for thr_a so social_contact unmet hours build before the next-morning proposal.
    for (const [sitId, sitAt] of [["sit_thr_a_2", "2026-12-22T18:00:00.000Z"], ["sit_thr_a_3", "2026-12-23T03:00:00.000Z"]]) {
      insSit.run(sitId, "thr_a", sitAt, JSON.stringify({
        situationId: sitId, threadId: "thr_a", establishedAt: sitAt, phase: "at_place", wakefulness: "awake", location: { kind: "place", placeRef: tomoca.ref },
      }), `sha256:${sitId}`);
    }

    // Shared conversation story with PROPOSE + AGREE beats.
    const talkAt = "2026-12-22T10:00:00.000Z";
    db.prepare(`INSERT INTO encounter_story_records
      (encounter_id, occurred_at, story_json, visualization_prompt, visualization_prompt_digest, visualization_source_refs_json, depicted_thread_refs_json, record_digest)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(
      "enc_talk_1", talkAt,
      JSON.stringify({
        storyVersion: "encounter-story-v0.1",
        beats: [
          { actorThreadId: "thr_a", kind: "utterance", text: "Let us meet at Tomoca tomorrow.", proposesMeeting: true },
          { actorThreadId: "thr_b", kind: "utterance", text: "Yes, tomorrow afternoon.", agreesToMeet: true },
        ],
      }),
      "At the cafe.", "sha256:vis1", JSON.stringify(["sit_thr_a_1"]), JSON.stringify(["thr_a", "thr_b"]), "sha256:enc1",
    );
    db.prepare("INSERT INTO encounter_story_thread_presence (encounter_ref, thread_id, situation_id) VALUES (?, ?, ?)").run("enc_talk_1", "thr_a", "sit_thr_a_1");
    db.prepare("INSERT INTO encounter_story_thread_presence (encounter_ref, thread_id, situation_id) VALUES (?, ?, ?)").run("enc_talk_1", "thr_b", "sit_thr_b_1");
    db.prepare("INSERT INTO encounter_story_participation (encounter_ref, thread_id, utterances, interrupted, disclosed_name) VALUES (?, ?, 1, 0, NULL)").run("enc_talk_1", "thr_a");
    db.prepare("INSERT INTO encounter_story_participation (encounter_ref, thread_id, utterances, interrupted, disclosed_name) VALUES (?, ?, 1, 0, NULL)").run("enc_talk_1", "thr_b");

    // One agreed & kept appointment.
    db.prepare(`INSERT INTO thread_appointments
      (appointment_id, proposer_thread_id, partner_thread_id, place_ref, venue_ref, place_name, starts_at, agreed_at, encounter_ref)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
      "apt_1", "thr_a", "thr_b", tomoca.ref, tomoca.physicalVenue.ref, "Tomoca Coffee",
      "2026-12-23T15:00:00.000Z", talkAt, "enc_talk_1",
    );
    db.prepare("INSERT INTO thread_appointment_outcomes (appointment_id, outcome, absent_json, settled_at) VALUES (?, ?, ?, ?)").run(
      "apt_1", "kept", "[]", "2026-12-23T15:35:00.000Z",
    );

    // Moments (1 shared world occasion at enc_talk_1 + 1 talk moment) + 2 told_about hearings.
    db.prepare(`INSERT INTO thread_happenings
      (happening_id, thread_id, reading, channel, at, party, subject, happened, source_ref, evidence_refs_json)
      VALUES (?, ?, 'moment', 'witnessed', ?, 'world', 'self', 'delighted', 'enc_talk_1', '["exp_1"]')`).run(
      "mom_occ_1", "thr_a", "2026-12-22T11:00:00.000Z",
    );
    db.prepare(`INSERT INTO thread_happenings
      (happening_id, thread_id, reading, channel, at, party, subject, happened, source_ref, evidence_refs_json)
      VALUES (?, ?, 'moment', 'met', ?, 'thr_b', 'self', 'delighted', 'moment:thr_a:2026-12-22T10:00:00.000Z:0', '["sit_thr_a_1"]')`).run(
      "mom_talk_1", "thr_a", talkAt,
    );
    db.prepare(`INSERT INTO thread_happenings
      (happening_id, thread_id, reading, channel, at, party, subject, happened, via_ref, tone, source_ref, evidence_refs_json)
      VALUES (?, ?, 'heard', 'told_about', ?, 'figure:sam', 'figure:sam', 'credited', 'thread:thr_a', 0.5, 'enc_talk_1', '[]')`).run(
      "heard_1", "thr_b", "2026-12-22T10:05:00.000Z",
    );
    db.prepare(`INSERT INTO thread_happenings
      (happening_id, thread_id, reading, channel, at, party, subject, happened, via_ref, tone, source_ref, evidence_refs_json)
      VALUES (?, ?, 'heard', 'told_about', ?, 'figure:nina', 'figure:nina', 'helped', 'thread:thr_b', 0.4, 'enc_talk_1', '[]')`).run(
      "heard_2", "thr_a", "2026-12-22T10:06:00.000Z",
    );
    // Engagement readings so moments/turn and moments/occasion rates are computed.
    db.prepare(`INSERT INTO thread_engagement_readings (reading_id, thread_id, reading, source_kind, source_ref, at)
      VALUES ('er_1', 'thr_a', 'new', 'turn', 'live:thr_a:1', ?), ('er_2', 'thr_a', 'new', 'occasion', 'exp_1', ?)`).run(talkAt, "2026-12-22T11:00:00.000Z");

    // Also verify message proposals & agreements in thread_meeting_proposals count alongside live talk,
    // recording warmth and Body pull at that exact time and counting cold proposals (warmth < 0.1) separately.
    // enc_talk_1 (10:00Z) was thr_a's first meeting before any prior warmth (cold live proposal).
    // mprop_1 (next morning 06:00Z, 20h after talk) is thr_a -> thr_b AFTER thr_a's delighted talk & shared moments (warmth >= 0.1, Body pull > 0).
    // mprop_2 (next morning 07:00Z) is thr_b -> thr_a where thr_b has 0 warmth toward thr_a (cold message proposal).
    db.prepare(`INSERT INTO thread_meeting_proposals
      (proposal_id, proposer_thread_id, partner_thread_id, message_id, place_ref, venue_ref, place_name, starts_at, proposed_at, noticed_at, agreed_at, agreed_message_id, superseded_at)
      VALUES
      ('mprop_1', 'thr_a', 'thr_b', 'msg_1', ?, ?, 'Tomoca Coffee', '2026-12-23T18:00:00.000Z', '2026-12-23T06:00:00.000Z', '2026-12-23T06:05:00.000Z', '2026-12-23T06:10:00.000Z', 'msg_2', NULL),
      ('mprop_2', 'thr_b', 'thr_a', 'msg_3', ?, ?, 'Tomoca Coffee', '2026-12-23T19:00:00.000Z', '2026-12-23T07:00:00.000Z', NULL, NULL, NULL, NULL)`)
      .run(tomoca.ref, tomoca.physicalVenue.ref, tomoca.ref, tomoca.physicalVenue.ref);

    // Also seed reflection-opened and Body-opened contact decisions so readout tracks opened: reflection|body
    // and the Body-opened funnel (messaged, proposed, agreed, kept_private).
    db.prepare(`INSERT INTO thread_experience_consolidations (consolidation_id, thread_id, started_at, experience_refs_json, record_digest)
      VALUES ('cons_ref_1', 'thr_a', '2026-12-22T11:30:00.000Z', '[]', 'sha256:cons1')`).run();
    db.prepare(`INSERT INTO thread_contact_attempts (contact_attempt_id, thread_id, consolidation_id, opened_by, trigger_ref, trigger_partner_id, started_at, record_digest)
      VALUES
      ('cat_ref_1', 'thr_a', 'cons_ref_1', 'reflection', NULL, NULL, '2026-12-22T12:00:00.000Z', 'sha256:cat1'),
      ('cat_body_1', 'thr_a', NULL, 'body', 'body_pull:thr_a:thr_b:2026-12-23', 'thr_b', '2026-12-23T05:55:00.000Z', 'sha256:cat2'),
      ('cat_body_2', 'thr_b', NULL, 'body', 'body_pull:thr_b:thr_a:2026-12-23', 'thr_a', '2026-12-23T08:00:00.000Z', 'sha256:cat3')`).run();
    db.prepare(`INSERT INTO thread_contact_attempt_stages (contact_attempt_id, stage, recorded_at, payload_json, record_digest)
      VALUES
      ('cat_ref_1', 'decision', '2026-12-22T12:00:00.000Z', '{"openedBy":"reflection","decision":"keep_private","recipientPartyId":null}', 'sha256:st1'),
      ('cat_body_1', 'decision', '2026-12-23T05:56:00.000Z', '{"openedBy":"body","decision":"contact","recipientPartyId":"thr_b"}', 'sha256:st2'),
      ('cat_body_1', 'expression', '2026-12-23T05:58:00.000Z', '{"recipientPartyId":"thr_b","messageText":"Shall we meet at Tomoca?","meetingIntent":"propose"}', 'sha256:st2e'),
      ('cat_body_1', 'complete', '2026-12-23T06:00:00.000Z', '{"outcome":"delivered","recipientPartyId":"thr_b","messageId":"msg_1","proposalOutcome":"proposed"}', 'sha256:st2c'),
      ('cat_body_2', 'decision', '2026-12-23T08:01:00.000Z', '{"openedBy":"body","decision":"keep_private","recipientPartyId":null}', 'sha256:st3'),
      ('cat_body_2', 'expression', '2026-12-23T08:02:00.000Z', '{"recipientPartyId":"thr_a","messageText":"Coffee at 4?","meetingIntent":"propose"}', 'sha256:st3e'),
      ('cat_body_2', 'complete', '2026-12-23T08:03:00.000Z', '{"outcome":"delivered","recipientPartyId":"thr_a","messageId":"msg_drop_1","proposalOutcome":"unresolved","proposalDropReason":"time_too_soon"}', 'sha256:st3c')`).run();
    db.prepare(`INSERT INTO thread_contact_messages (message_id, contact_attempt_id, sender_thread_id, recipient_party_id, recipient_kind, sent_at, message_text, source_consolidation_id, record_digest)
      VALUES ('msg_1', 'cat_body_1', 'thr_a', 'thr_b', 'thread', '2026-12-23T06:00:00.000Z', 'Shall we meet at Tomoca?', NULL, 'sha256:msg1')`).run();

    // Habiba learned Tomoca from Kadir at 2026-12-22T10:00:00Z, and visited at 2026-12-23T15:00:00Z.
    db.prepare(`INSERT INTO thread_known_places (thread_id, place_ref, learned_from_thread_id, source_ref, learned_at)
      VALUES ('thr_b', ?, 'thr_a', 'enc_talk_1', ?)`).run(tomoca.ref, talkAt);
    db.close();

    const scored = scoreWorldRun({ sqlitePath: dbPath, from, to, rehearsal: true, label: "rehearsal:m1" });
    const m1 = scored.diagnostics.m1;
    assert.equal(m1.moments.occasions, 1);
    assert.equal(m1.moments.shared, 1);
    assert.equal(m1.moments.talk, 1);
    assert.equal(m1.moments.perTurn, 1);
    assert.equal(m1.warmth.pairsMet, 1);
    assert.equal(m1.warmth.pairs.find((p) => p.fromThreadId === "thr_a" && p.toThreadId === "thr_b")?.sharedMoments, 1);
    assert.ok(m1.warmth.max > 0, `expected positive pair warmth from delighted talk moment, got ${m1.warmth.max}`);
    assert.equal(m1.appointments.proposeBeats, 3, "must count live-talk and message proposals");
    assert.equal(m1.appointments.agreeBeats, 2, "must count live-talk and message agreements");
    assert.equal(m1.appointments.coldProposals, 2, "proposals with proposer warmth < 0.1 at that exact time must be counted separately as cold");
    assert.equal(m1.appointments.dropped, 1, "dropped message proposal must be counted");
    assert.equal(m1.appointments.dropReasons.time_too_soon, 1, "dropped message proposal must preserve structured drop reason");
    const warmProp = m1.appointments.proposals.find((p) => p.channel === "message" && p.actorThreadId === "thr_a");
    assert.ok(warmProp && warmProp.warmth >= 0.1 && warmProp.pull > 0, `warm message proposal must record positive warmth and Body pull, got ${JSON.stringify(warmProp)}`);
    const coldProp = m1.appointments.proposals.find((p) => p.channel === "message" && p.actorThreadId === "thr_b");
    assert.ok(coldProp && coldProp.warmth < 0.1 && coldProp.pull === 0, "cold message proposal must record warmth < 0.1 and zero pull");
    assert.equal(m1.appointments.agreed, 1);
    assert.equal(m1.appointments.kept, 1);
    assert.equal(m1.toldAbout.felt, 2);
    assert.equal(m1.friendVenues.learned, 1);
    assert.equal(m1.friendVenues.visited, 1);
    assert.equal(m1.contactDecisions.reflection.opened, 1);
    assert.equal(m1.contactDecisions.reflection.keptPrivate, 1);
    assert.equal(m1.contactDecisions.body.opened, 2);
    assert.equal(m1.contactDecisions.body.messaged, 1);
    assert.equal(m1.contactDecisions.body.proposed, 1);
    assert.equal(m1.contactDecisions.body.agreed, 1);
    assert.equal(m1.contactDecisions.body.keptPrivate, 1);

    const rendered = formatMomentsAndM1Lines(m1).join("\n");
    assert.match(rendered, /Moments & M1 Social Gate:/u);
    assert.match(rendered, /shared=1 \(delighted=1\)/u);
    assert.match(rendered, /sh=1/u);
    assert.match(rendered, /PROPOSE=3 \(cold=2\) AGREE=2 agreed=1\/2 kept=1\/1/u);
    assert.match(rendered, /Proposals: intended=4 admitted=3 dropped=1 \(time_too_soon=1\)/u);
    assert.match(rendered, /Proposal warmth:/u);
    assert.match(rendered, /Contact decisions: reflection=1 \(msg=0, prop=0, agr=0, priv=1\) · body=2 \(msg=1, prop=1, agr=1, priv=1\)/u);
    assert.match(rendered, /told_about=2\/2/u);
    assert.match(rendered, /friend-learned venues=1\/1/u);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("goal:score marks a checkpoint-halted rehearsal on its very first header line so partial runs are never mistaken for full ones", () => {
  const baseline = normalizeGoalScorecard(BASELINE_GOAL_SCORECARD);
  const report = formatScorecardReport({
    scorecard: baseline,
    baseline,
    diagnostics: {
      livingThreads: 8,
      discoveries: 0,
      modernWorksRead: 0,
      finishedBooks: 0,
      peerTeachings: 0,
      coping: { totalStressors: 0, distinctPatterns: 0 },
      checkpoint: {
        day: 1,
        verdict: "fail",
        failed: ["costPerThreadDay: cost=$0.550/Thread-day (cap <=$0.42)", "pairsMet: pairsMet=0 (expected >=1)"],
      },
    },
  });
  const firstLine = report.split("\n")[0];
  assert.match(firstLine, /^FIBRE GOAL SCORECARD .* \[HALTED day-1 checkpoint: costPerThreadDay:/u);
});
