-- Fibre Library Service D1 catalog schema (ADR-0042 Slice L-1).
-- Manifest metadata lives in D1; immutable edition bytes live in R2 (LIBRARY_OBJECTS).

CREATE TABLE IF NOT EXISTS works (
  ref TEXT PRIMARY KEY,
  source TEXT NOT NULL,
  source_id TEXT NOT NULL,
  form TEXT NOT NULL,
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  byline TEXT,
  language TEXT NOT NULL,
  published_at TEXT,
  fetched_at TEXT NOT NULL,
  license TEXT NOT NULL,
  attribution TEXT NOT NULL,
  url TEXT NOT NULL,
  topics_json TEXT NOT NULL,
  leads_json TEXT NOT NULL,
  edition_id TEXT
);

CREATE INDEX IF NOT EXISTS idx_library_works_kind_published_at
  ON works (kind, published_at);

CREATE TABLE IF NOT EXISTS editions (
  edition_id TEXT PRIMARY KEY,
  work_ref TEXT NOT NULL REFERENCES works(ref),
  digest TEXT NOT NULL,
  size INTEGER NOT NULL,
  body_start INTEGER NOT NULL,
  body_end INTEGER NOT NULL,
  r2_key TEXT NOT NULL
);

CREATE TRIGGER IF NOT EXISTS editions_no_update
BEFORE UPDATE ON editions
BEGIN
  SELECT RAISE(ABORT, 'editions are immutable');
END;

CREATE TABLE IF NOT EXISTS fetch_log (
  at TEXT NOT NULL,
  source TEXT NOT NULL,
  url TEXT NOT NULL,
  status INTEGER NOT NULL,
  bytes INTEGER NOT NULL,
  note TEXT
);
