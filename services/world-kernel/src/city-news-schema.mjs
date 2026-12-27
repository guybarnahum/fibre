// Role in Fibre: Shared city news and per-Thread situated hearing tables
// (Slice N1, Dec 26). `world_city_news` holds ordinary civic items circulating
// in a locality (1–2/day, 24–72 h shelf life); `thread_heard_news` holds what
// each Thread actually heard, where, and from whom (private to the listener,
// clamped on re-genesis by recorded_at >= thread_life_epochs.started_at).
// Install-only (createLivedExperienceTables); both tables are append-only,
// STRICT, and WITHOUT ROWID.
export const CITY_NEWS_TABLES_SQL = `
    CREATE TABLE IF NOT EXISTS world_city_news (
      locality TEXT NOT NULL CHECK (length(locality) BETWEEN 1 AND 120),
      published_at TEXT NOT NULL,
      news_id TEXT NOT NULL CHECK (length(news_id) BETWEEN 1 AND 120),
      expires_at TEXT NOT NULL,
      headline TEXT NOT NULL CHECK (length(headline) BETWEEN 1 AND 140),
      summary TEXT NOT NULL CHECK (length(summary) BETWEEN 1 AND 400),
      concerns_json TEXT NOT NULL CHECK (json_valid(concerns_json)),
      source_kind TEXT NOT NULL CHECK (source_kind IN ('world_bulletin','live_feed','operator_notice')),
      source_ref TEXT NOT NULL CHECK (length(source_ref) BETWEEN 1 AND 240),
      is_real INTEGER NOT NULL DEFAULT 0 CHECK (is_real IN (0, 1)),
      subject_name TEXT CHECK (subject_name IS NULL OR length(subject_name) BETWEEN 1 AND 120),
      happened TEXT CHECK (happened IS NULL OR length(happened) BETWEEN 1 AND 60),
      PRIMARY KEY (locality, published_at, news_id)
    ) STRICT, WITHOUT ROWID;
    CREATE TRIGGER IF NOT EXISTS world_city_news_no_update
      BEFORE UPDATE ON world_city_news BEGIN
        SELECT RAISE(ABORT, 'world_city_news is append-only');
      END;
    CREATE TRIGGER IF NOT EXISTS world_city_news_no_delete
      BEFORE DELETE ON world_city_news BEGIN
        SELECT RAISE(ABORT, 'world_city_news is append-only');
      END;

    CREATE TABLE IF NOT EXISTS thread_heard_news (
      thread_id TEXT NOT NULL,
      news_id TEXT NOT NULL CHECK (length(news_id) BETWEEN 1 AND 120),
      heard_at TEXT NOT NULL,
      what TEXT NOT NULL CHECK (length(what) BETWEEN 1 AND 240),
      heard_where TEXT NOT NULL CHECK (length(heard_where) BETWEEN 1 AND 180),
      heard_from TEXT NOT NULL CHECK (length(heard_from) BETWEEN 1 AND 180),
      source_ref TEXT NOT NULL CHECK (length(source_ref) BETWEEN 1 AND 180),
      recorded_at TEXT NOT NULL,
      subject_name TEXT CHECK (subject_name IS NULL OR length(subject_name) BETWEEN 1 AND 120),
      happened TEXT CHECK (happened IS NULL OR length(happened) BETWEEN 1 AND 60),
      PRIMARY KEY (thread_id, news_id),
      FOREIGN KEY (thread_id) REFERENCES threads(thread_id)
    ) STRICT, WITHOUT ROWID;
    CREATE TRIGGER IF NOT EXISTS thread_heard_news_no_update
      BEFORE UPDATE ON thread_heard_news BEGIN
        SELECT RAISE(ABORT, 'thread_heard_news is append-only');
      END;
    CREATE TRIGGER IF NOT EXISTS thread_heard_news_no_delete
      BEFORE DELETE ON thread_heard_news BEGIN
        SELECT RAISE(ABORT, 'thread_heard_news is append-only');
      END;
`;

export function createCityNewsTables(database) {
  database.exec(CITY_NEWS_TABLES_SQL);
}
