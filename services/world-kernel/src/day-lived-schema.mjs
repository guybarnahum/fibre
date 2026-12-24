// Role in Fibre: the days waiting to be lived back as a Thread falls asleep
// (lived-at-home-and-alone design, C): one row per sleep, from the moment it
// is enacted until its day is recorded, then removed. Pending work only; what
// was lived is the Encounter Story and the Experience it leaves.
// Install-only (createLivedExperienceTables).
export const DAY_LIVED_TABLE_SQL = `
    CREATE TABLE IF NOT EXISTS world_day_lived_pending (
      situation_id TEXT NOT NULL PRIMARY KEY,
      thread_id TEXT NOT NULL,
      due_at TEXT NOT NULL,
      FOREIGN KEY (thread_id) REFERENCES threads(thread_id)
    ) STRICT, WITHOUT ROWID;
`;

export function createDayLivedTable(database) {
  database.exec(DAY_LIVED_TABLE_SQL);
}
