import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { openWorldStore } from "../src/persistence.mjs";
import { RETIRED_COURT_TABLES } from "../src/thread-memories-schema.mjs";
import { localWorldStateStorage } from "./support/world-state-storage-fixture.mjs";

// The M1–M3 court was retired under ADR-0046; its tables, empty on staging,
// are dropped when a World is opened, and a table holding any row is refused.
function withWorld(work) {
  const dir = mkdtempSync(join(tmpdir(), "fibre-court-retirement-"));
  const path = join(dir, "world.sqlite");
  try { return work(path); } finally { rmSync(dir, { recursive: true, force: true }); }
}
const tables = (path) => {
  const db = new DatabaseSync(path, { readOnly: true });
  try { return new Set(db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((row) => row.name)); }
  finally { db.close(); }
};
const open = (path) => openWorldStore(localWorldStateStorage(path)).close();

// An older World: some court tables, and thread memories keyed to a runtime session.
function ageWorld(path, { sessionRow = false } = {}) {
  const db = new DatabaseSync(path);
  try {
    db.exec(`
      CREATE TABLE runtime_sessions (session_id TEXT PRIMARY KEY) STRICT;
      CREATE TABLE actor_runs (actor_run_id TEXT PRIMARY KEY, session_id TEXT REFERENCES runtime_sessions(session_id)) STRICT;
      CREATE TABLE obligation_records (obligation_id TEXT PRIMARY KEY) STRICT;
      DROP TABLE thread_memories;
      CREATE TABLE thread_memories (
        memory_id TEXT PRIMARY KEY, thread_id TEXT NOT NULL, event_id TEXT NOT NULL, session_id TEXT NOT NULL,
        summary TEXT NOT NULL, evidence_refs_json TEXT NOT NULL, created_at TEXT NOT NULL, memory_digest TEXT NOT NULL,
        FOREIGN KEY (session_id) REFERENCES runtime_sessions(session_id)
      ) STRICT;
    `);
    if (sessionRow) db.prepare("INSERT INTO runtime_sessions(session_id) VALUES (?)").run("ses_kept");
  } finally { db.close(); }
}

test("a new World has none of the court's tables, and keeps thread memories", () => withWorld((path) => {
  open(path);
  const present = tables(path);
  assert.deepEqual(RETIRED_COURT_TABLES.filter((name) => present.has(name)), []);
  assert.ok(present.has("thread_memories") && present.has("threads") && present.has("commands"));
}));

test("an older World's empty court tables are dropped when it is opened, and thread memories lose the session key", () => withWorld((path) => {
  open(path);
  ageWorld(path);
  open(path);
  const present = tables(path);
  for (const name of ["runtime_sessions", "actor_runs", "obligation_records"]) assert.equal(present.has(name), false, name);
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    const keys = db.prepare("PRAGMA foreign_key_list(thread_memories)").all().map((key) => key.table);
    assert.equal(keys.includes("runtime_sessions"), false);
    assert.ok(keys.includes("threads"));
  } finally { db.close(); }
  open(path);
}));

test("a court table holding a row is never dropped: opening the World is refused", () => withWorld((path) => {
  open(path);
  ageWorld(path, { sessionRow: true });
  assert.throws(() => open(path), /hold rows|cite court runtime sessions/u);
  assert.ok(tables(path).has("runtime_sessions"));
}));
