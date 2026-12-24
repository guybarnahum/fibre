// Role in Fibre: what others have told a Thread about their own lives
// (talk-life probe, Dec 23): family, home, where they come from, work, what
// is happening for them, as the listening Thread heard it in a talk, one row
// per thing told. Append-only and private to the listener; clamped on
// re-genesis by recorded_at >= thread_life_epochs.started_at. It is what
// makes someone known beyond their face: the listener's curiosity about
// their life eases as it fills (lived-now-regulation.mjs), and the next
// meeting can pick up from it. Install-only (createLivedExperienceTables).
export const TOLD_OF_LIFE_TABLE_SQL = `
    CREATE TABLE IF NOT EXISTS thread_told_of_life (
      thread_id TEXT NOT NULL,
      person_ref TEXT NOT NULL CHECK (length(person_ref) BETWEEN 1 AND 180),
      told_id TEXT NOT NULL,
      at TEXT NOT NULL,
      what TEXT NOT NULL CHECK (length(what) BETWEEN 1 AND 240),
      source_ref TEXT NOT NULL CHECK (length(source_ref) BETWEEN 1 AND 180),
      recorded_at TEXT NOT NULL,
      PRIMARY KEY (thread_id, person_ref, told_id),
      FOREIGN KEY (thread_id) REFERENCES threads(thread_id)
    ) STRICT, WITHOUT ROWID;
    CREATE TRIGGER IF NOT EXISTS thread_told_of_life_no_update
      BEFORE UPDATE ON thread_told_of_life BEGIN
        SELECT RAISE(ABORT, 'thread_told_of_life is append-only');
      END;
    CREATE TRIGGER IF NOT EXISTS thread_told_of_life_no_delete
      BEFORE DELETE ON thread_told_of_life BEGIN
        SELECT RAISE(ABORT, 'thread_told_of_life is append-only');
      END;
`;

export function createToldOfLifeTable(database) {
  database.exec(TOLD_OF_LIFE_TABLE_SQL);
}
