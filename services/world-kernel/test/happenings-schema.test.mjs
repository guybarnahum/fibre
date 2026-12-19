import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import { openWorldStore } from "../src/persistence.mjs";
import { openLivedExperienceStore } from "../src/lived-experience-store.mjs";
import { installedWorldStateStorage } from "./support/world-state-storage-fixture.mjs";

// ADR-0052 §4: people in stories and hearsay move once into thread_happenings,
// counted, and their tables are dropped; the store reads them as before.
test("people in stories and hearsay in their old tables move once into the one store and read as before", () => {
  const directory = mkdtempSync(join(tmpdir(), "fibre-happenings-migration-"));
  const path = join(directory, "world.sqlite");
  try {
    const world = openWorldStore(installedWorldStateStorage(path));
    const seed = JSON.parse(readFileSync(new URL("../../../fixtures/threads/mina.thread.json", import.meta.url), "utf8"));
    world.seedThread({ ...seed, threadId: "thr_a" });
    world.close();
    const before = new DatabaseSync(path);
    before.exec(`PRAGMA foreign_keys=OFF;
      CREATE TABLE thread_story_people (sitting_id TEXT NOT NULL, who_key TEXT NOT NULL, thread_id TEXT NOT NULL, work_ref TEXT NOT NULL,
        read_at TEXT NOT NULL, who TEXT NOT NULL, wants TEXT NOT NULL, fears TEXT NOT NULL, happened TEXT NOT NULL, struck TEXT NOT NULL,
        PRIMARY KEY (sitting_id, who_key)) STRICT;
      INSERT INTO thread_story_people VALUES ('sit_1','moses','thr_a','book:exodus','2026-12-01T10:00:00.000Z','Moses','lead','pharaoh','in_danger','admire');
      CREATE TABLE thread_heard_encounters (heard_id TEXT PRIMARY KEY, thread_id TEXT NOT NULL, entity TEXT NOT NULL, teller_thread_id TEXT NOT NULL,
        disclosure_ref TEXT, at TEXT NOT NULL, tone REAL NOT NULL, happened TEXT NOT NULL, source_ref TEXT NOT NULL) STRICT;
      INSERT INTO thread_heard_encounters VALUES ('heard_1','thr_a','figure:marta_bekele','thr_b',NULL,'2026-12-02T10:00:00.000Z',0.6,'credited','enc_1');`);
    before.close();
    const storage = installedWorldStateStorage(path);
    installedWorldStateStorage(path);
    const exp = openLivedExperienceStore(storage);
    assert.deepEqual(exp.storyPeopleRead("thr_a", { since: "2026-11-01T00:00:00.000Z", until: "2026-12-05T00:00:00.000Z" }),
      [{ workRef: "book:exodus", whoKey: "moses", who: "Moses", happened: "in_danger", struck: "admire", at: "2026-12-01T10:00:00.000Z", sittingId: "sit_1" }]);
    assert.deepEqual(exp.heardEncounters("thr_a", { until: "2026-12-05T00:00:00.000Z" }).map((item) => ({ ...item })),
      [{ heardId: "heard_1", entity: "figure:marta_bekele", tellerThreadId: "thr_b", disclosureRef: null, at: "2026-12-02T10:00:00.000Z",
        tone: 0.6, happened: "credited", sourceRef: "enc_1" }]);
    exp.close?.();
    const after = new DatabaseSync(path);
    assert.deepEqual(after.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name IN ('thread_story_people','thread_heard_encounters')").all(), []);
    assert.equal(after.prepare("SELECT COUNT(*) AS n FROM thread_happenings").get().n, 2, "installed twice, moved once");
    after.close();
  } finally { rmSync(directory, { recursive: true, force: true }); }
});
