// Role in Fibre: SQLite DDL and head-maintenance triggers for Thread
// descriptive semantic states.
import { BUILTIN_SEMANTIC_DIMENSIONS } from "./semantic-state.mjs";

// The current-head projection is bounded by live semantic slots, not history.
// These definitions are shared by new databases and the operator migration.
export function createSemanticStateHeadsTable(database,name="semantic_state_current_heads") {
  database.exec(`CREATE TABLE IF NOT EXISTS "${name}" (
    thread_id TEXT NOT NULL,
    state_id TEXT NOT NULL,
    state_digest TEXT NOT NULL,
    as_of TEXT NOT NULL,
    PRIMARY KEY (thread_id,state_id),
    FOREIGN KEY (state_id) REFERENCES semantic_state_records(state_id),
    FOREIGN KEY (thread_id) REFERENCES threads(thread_id)
  ) STRICT, WITHOUT ROWID`);
}

export function installSemanticStateHeadTrigger(database) {
  database.exec(`
    CREATE TRIGGER IF NOT EXISTS semantic_state_current_head_insert
      AFTER INSERT ON semantic_state_records
      BEGIN
        DELETE FROM semantic_state_current_heads
          WHERE thread_id=NEW.thread_id AND state_id=NEW.supersedes_state_id;
        INSERT INTO semantic_state_current_heads(thread_id,state_id,state_digest,as_of)
          SELECT NEW.thread_id,NEW.state_id,NEW.state_digest,NEW.as_of
          WHERE NEW.staleness='current';
      END;
  `);
}

export function createSemanticStateTables(database) {
  database.exec(`
    CREATE TABLE IF NOT EXISTS semantic_state_dimensions (
      domain TEXT NOT NULL CHECK (domain IN ('emotion','need','relationship_attitude','situation_attitude')),
      dimension TEXT NOT NULL,
      semantics TEXT NOT NULL,
      behavioral_relevance TEXT NOT NULL,
      registered_by TEXT NOT NULL,
      registered_at TEXT NOT NULL,
      PRIMARY KEY (domain, dimension)
    ) STRICT;

    CREATE TABLE IF NOT EXISTS semantic_state_records (
      state_id TEXT PRIMARY KEY CHECK (length(state_id)=68 AND substr(state_id,1,4)='sst_' AND substr(state_id,5) NOT GLOB '*[^0-9a-f]*'),
      thread_id TEXT NOT NULL,
      domain TEXT NOT NULL CHECK (domain IN ('emotion','need','relationship_attitude','situation_attitude')),
      dimension TEXT NOT NULL,
      target_json TEXT CHECK (target_json IS NULL OR json_valid(target_json)),
      state_text TEXT NOT NULL,
      evidence_refs_json TEXT NOT NULL CHECK (json_valid(evidence_refs_json)),
      as_of TEXT NOT NULL,
      supersedes_state_id TEXT,
      provenance_json TEXT NOT NULL CHECK (json_valid(provenance_json)),
      visibility TEXT NOT NULL CHECK (visibility='restricted'),
      staleness TEXT NOT NULL CHECK (staleness IN ('current','stale')),
      state_digest TEXT NOT NULL CHECK (length(state_digest)=71 AND substr(state_digest,1,7)='sha256:' AND substr(state_digest,8) NOT GLOB '*[^0-9a-f]*'),
      FOREIGN KEY (thread_id) REFERENCES threads(thread_id),
      FOREIGN KEY (domain, dimension) REFERENCES semantic_state_dimensions(domain, dimension),
      FOREIGN KEY (supersedes_state_id) REFERENCES semantic_state_records(state_id)
    ) STRICT;

    CREATE INDEX IF NOT EXISTS idx_semantic_state_thread_current
      ON semantic_state_records(thread_id,domain,dimension,as_of,state_id);
    CREATE INDEX IF NOT EXISTS idx_semantic_state_supersedes
      ON semantic_state_records(supersedes_state_id);

    CREATE TRIGGER IF NOT EXISTS semantic_state_dimensions_no_update
      BEFORE UPDATE ON semantic_state_dimensions
      BEGIN SELECT RAISE(ABORT,'semantic_state_dimensions is append-only'); END;
    CREATE TRIGGER IF NOT EXISTS semantic_state_dimensions_no_delete
      BEFORE DELETE ON semantic_state_dimensions
      BEGIN SELECT RAISE(ABORT,'semantic_state_dimensions is append-only'); END;
    CREATE TRIGGER IF NOT EXISTS semantic_state_records_no_update
      BEFORE UPDATE ON semantic_state_records
      BEGIN SELECT RAISE(ABORT,'semantic_state_records is append-only'); END;
    CREATE TRIGGER IF NOT EXISTS semantic_state_records_no_delete
      BEFORE DELETE ON semantic_state_records
      BEGIN SELECT RAISE(ABORT,'semantic_state_records is append-only'); END;

  `);

  createSemanticStateHeadsTable(database);
  installSemanticStateHeadTrigger(database);
  // Historical backfills are operator-only: installWorldSchemas performs them
  // before store construction, not on ordinary World opens.

  const insert = database.prepare(`
    INSERT OR IGNORE INTO semantic_state_dimensions(
      domain,dimension,semantics,behavioral_relevance,registered_by,registered_at
    ) VALUES (?,?,?,?,?,?)
  `);
  for (const definition of BUILTIN_SEMANTIC_DIMENSIONS) {
    insert.run(
      definition.domain,
      definition.dimension,
      definition.semantics,
      definition.behavioralRelevance,
      "fibre_builtin_registry_v1",
      "2026-08-07T00:00:00.000Z",
    );
  }
}
