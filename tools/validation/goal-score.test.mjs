import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";

import { installedWorldStateStorage } from "../../services/world-kernel/test/support/world-state-storage-fixture.mjs";
import { openLivedNowStore } from "../../services/world-kernel/src/lived-now-store.mjs";
import { openLivedExperienceStore } from "../../services/world-kernel/src/lived-experience-store.mjs";
import { formatScorecardReport, scoreWorldRun } from "./goal-score.mjs";

test("goal:score computes G3-G5 leaves from World records and enforces the (R) 50% positive rehearsal cap", () => {
  const dir = mkdtempSync(join(tmpdir(), "fibre-goal-score-test-"));
  const dbPath = join(dir, "world.sqlite");
  try {
    const storage = installedWorldStateStorage(dbPath);
    const lived = openLivedNowStore(storage);
    const experience = openLivedExperienceStore(storage);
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
      JSON.stringify({ threadId: "thr_kadir", identity: { name: "Kadir" }, genome: { urgeProjection: [] } }),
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
