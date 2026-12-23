// Role in Fibre: the Living Loop's decision records (design §3.1 of the
// implementation plan): one row per decision a Thread made (or left open),
// with the options it had, the voices it heard and what it chose, and the
// World records its choice later led to. A decision about a World subject (an
// offer, a contract) carries its Thread-private subjectRef, so outcomes link
// inside the World Kernel and no service ever sees a decision id (§12.2). Append-only and Thread-private;
// clamped on re-genesis by recorded_at >= thread_life_epochs.started_at.
// Install-only (createLivedExperienceTables).
export const DECISION_RECORD_TABLES_SQL = `
    CREATE TABLE IF NOT EXISTS thread_decision_records (
      decision_id TEXT PRIMARY KEY,
      thread_id TEXT NOT NULL,
      call_kind TEXT NOT NULL CHECK (length(call_kind) BETWEEN 1 AND 40),
      situation_key TEXT NOT NULL CHECK (length(situation_key) BETWEEN 1 AND 200),
      subject_ref TEXT CHECK (subject_ref IS NULL OR length(subject_ref) BETWEEN 1 AND 200),
      at TEXT NOT NULL,
      tier TEXT NOT NULL CHECK (tier IN ('habit','light','full')),
      options_json TEXT NOT NULL,
      voices_json TEXT NOT NULL,
      choice TEXT CHECK (choice IS NULL OR length(choice) BETWEEN 1 AND 80),
      why TEXT CHECK (why IS NULL OR length(why) <= 600),
      status TEXT NOT NULL CHECK (status IN ('decided','open','let_go','closed')),
      recorded_at TEXT NOT NULL,
      FOREIGN KEY (thread_id) REFERENCES threads(thread_id)
    ) STRICT;
    CREATE INDEX IF NOT EXISTS idx_thread_decision_records_situation
      ON thread_decision_records(thread_id, situation_key, at);
    CREATE INDEX IF NOT EXISTS idx_thread_decision_records_subject
      ON thread_decision_records(thread_id, subject_ref, at);
    CREATE TRIGGER IF NOT EXISTS thread_decision_records_no_update
      BEFORE UPDATE ON thread_decision_records BEGIN
        SELECT RAISE(ABORT, 'thread_decision_records is append-only');
      END;
    CREATE TRIGGER IF NOT EXISTS thread_decision_records_no_delete
      BEFORE DELETE ON thread_decision_records BEGIN
        SELECT RAISE(ABORT, 'thread_decision_records is append-only');
      END;
    CREATE TABLE IF NOT EXISTS thread_decision_outcomes (
      decision_id TEXT NOT NULL,
      outcome_ref TEXT NOT NULL CHECK (length(outcome_ref) BETWEEN 1 AND 200),
      at TEXT NOT NULL,
      recorded_at TEXT NOT NULL,
      PRIMARY KEY (decision_id, outcome_ref),
      FOREIGN KEY (decision_id) REFERENCES thread_decision_records(decision_id)
    ) STRICT;
    CREATE TRIGGER IF NOT EXISTS thread_decision_outcomes_no_update
      BEFORE UPDATE ON thread_decision_outcomes BEGIN
        SELECT RAISE(ABORT, 'thread_decision_outcomes is append-only');
      END;
    CREATE TRIGGER IF NOT EXISTS thread_decision_outcomes_no_delete
      BEFORE DELETE ON thread_decision_outcomes BEGIN
        SELECT RAISE(ABORT, 'thread_decision_outcomes is append-only');
      END;
`;

export function createDecisionRecordTables(database) {
  database.exec(DECISION_RECORD_TABLES_SQL);
}
