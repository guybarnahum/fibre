// Role in Fibre: World Kernel persistence & schema module for the legacy thread memory table (createThreadMemoryTables) and the retirement of the M1–M3 court tables (retireCourtTables).
// Maintains append-only World state, migrations, and storage boundaries.
import { IntegrityError } from "./persistence-common.mjs";

// The M1–M3 court's tables (participation authorization, runtime sessions,
// actor runs, guardian audits, freeze reports, disclosure strategies,
// obligations, withdrawal closures, private request appraisals and stances,
// guardian cognition). The court was retired under ADR-0046; nothing has
// written to these since, and on staging every one was empty (Dec 14
// snapshot). Children before parents, so each drop leaves no dangling key.
export const RETIRED_COURT_TABLES = Object.freeze([
  "structured_authority_withdrawal_closures",
  "structured_obligation_discharges",
  "obligation_applicability_decisions",
  "legacy_obligation_tombstones",
  "obligation_records",
  "dignity_guardian_assessments",
  "semantic_guardian_inputs",
  "audience_participation_responses",
  "disclosure_strategies",
  "runtime_abandons",
  "freeze_reports",
  "authorization_consumptions",
  "goal_guardian_audits",
  "actor_runs",
  "runtime_sessions",
  "thaw_leases",
  "participation_authorizations",
  "private_participation_stances",
  "request_appraisals",
  "activation_requests",
]);

const THREAD_MEMORIES = `
  CREATE TABLE IF NOT EXISTS thread_memories (
    memory_id TEXT PRIMARY KEY CHECK (length(memory_id)=68 AND substr(memory_id,1,4)='mem_' AND substr(memory_id,5) NOT GLOB '*[^0-9a-f]*'),
    thread_id TEXT NOT NULL,
    event_id TEXT NOT NULL,
    session_id TEXT NOT NULL,
    summary TEXT NOT NULL,
    evidence_refs_json TEXT NOT NULL CHECK (json_valid(evidence_refs_json)),
    created_at TEXT NOT NULL,
    memory_digest TEXT NOT NULL CHECK (length(memory_digest)=71 AND substr(memory_digest,1,7)='sha256:' AND substr(memory_digest,8) NOT GLOB '*[^0-9a-f]*'),
    FOREIGN KEY (thread_id) REFERENCES threads(thread_id),
    FOREIGN KEY (event_id) REFERENCES thread_events(event_id)
  ) STRICT;
  CREATE INDEX IF NOT EXISTS idx_thread_memories_thread_event
    ON thread_memories(thread_id,event_id,memory_id);
  CREATE TRIGGER IF NOT EXISTS thread_memories_no_update
    BEFORE UPDATE ON thread_memories
    BEGIN SELECT RAISE(ABORT,'thread_memories is append-only'); END;
  CREATE TRIGGER IF NOT EXISTS thread_memories_no_delete
    BEFORE DELETE ON thread_memories
    BEGIN SELECT RAISE(ABORT,'thread_memories is append-only'); END;
`;

const tableExists = (database, name) => database.prepare(
  "SELECT 1 AS present FROM sqlite_master WHERE type='table' AND name=?",
).get(name) !== undefined;
const rowsIn = (database, name) => Number(database.prepare(`SELECT COUNT(*) AS count FROM "${name}"`).get().count);

// Drops each retired court table that still exists, only while it is empty:
// a table holding any row is refused, never dropped, so no history is lost.
export function retireCourtTables(database) {
  const present = RETIRED_COURT_TABLES.filter((name) => tableExists(database, name));
  const holding = present.filter((name) => rowsIn(database, name) > 0);
  if (holding.length > 0) {
    throw new IntegrityError(`retired court tables still hold rows (${holding.join(", ")}); refusing to drop them`);
  }
  for (const name of present) database.exec(`DROP TABLE "${name}"`);
  return Object.freeze({ dropped: present });
}

// Thread memories (identity's legacy memory references) once named a court
// runtime session as a foreign key; an empty table is rebuilt without it.
export function createThreadMemoryTables(database) {
  if (tableExists(database, "thread_memories")) {
    const keys = database.prepare("PRAGMA foreign_key_list(thread_memories)").all();
    if (keys.some((key) => key.table === "runtime_sessions")) {
      if (rowsIn(database, "thread_memories") > 0) {
        throw new IntegrityError("thread_memories holds rows that cite court runtime sessions; refusing to rebuild it");
      }
      database.exec("DROP TABLE thread_memories");
    }
  }
  database.exec(THREAD_MEMORIES);
}
