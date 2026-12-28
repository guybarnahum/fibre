// Role in Fibre: Shared city & wider-world news and per-Thread situated hearing
// tables. `world_city_news` holds ordinary civic items (`scope: 'city'`) and
// verified open-licence country/regional or world reporting (`scope: 'country'
// | 'world'`, strictly `live_feed`, `is_real: 1`, with attribution, license,
// and URL). `thread_heard_news` holds what each Thread actually heard, where,
// and from whom (private to the listener, clamped on re-genesis by
// recorded_at >= thread_life_epochs.started_at). Install-only
// (createLivedExperienceTables); both tables are append-only, STRICT, and
// WITHOUT ROWID.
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
      scope TEXT NOT NULL DEFAULT 'city' CHECK (scope IN ('city','country','world')),
      attribution TEXT CHECK (attribution IS NULL OR length(attribution) BETWEEN 1 AND 240),
      license TEXT CHECK (license IS NULL OR length(license) BETWEEN 1 AND 60),
      url TEXT CHECK (url IS NULL OR length(url) BETWEEN 1 AND 400),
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
      scope TEXT NOT NULL DEFAULT 'city' CHECK (scope IN ('city','country','world')),
      is_real INTEGER NOT NULL DEFAULT 0 CHECK (is_real IN (0, 1)),
      attribution TEXT CHECK (attribution IS NULL OR length(attribution) BETWEEN 1 AND 240),
      license TEXT CHECK (license IS NULL OR length(license) BETWEEN 1 AND 60),
      url TEXT CHECK (url IS NULL OR length(url) BETWEEN 1 AND 400),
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

const WORLD_CITY_NEWS_MIGRATIONS = Object.freeze([
  ["scope", "TEXT NOT NULL DEFAULT 'city' CHECK (scope IN ('city','country','world'))"],
  ["attribution", "TEXT CHECK (attribution IS NULL OR length(attribution) BETWEEN 1 AND 240)"],
  ["license", "TEXT CHECK (license IS NULL OR length(license) BETWEEN 1 AND 60)"],
  ["url", "TEXT CHECK (url IS NULL OR length(url) BETWEEN 1 AND 400)"],
]);

const THREAD_HEARD_NEWS_MIGRATIONS = Object.freeze([
  ["scope", "TEXT NOT NULL DEFAULT 'city' CHECK (scope IN ('city','country','world'))"],
  ["is_real", "INTEGER NOT NULL DEFAULT 0 CHECK (is_real IN (0, 1))"],
  ["attribution", "TEXT CHECK (attribution IS NULL OR length(attribution) BETWEEN 1 AND 240)"],
  ["license", "TEXT CHECK (license IS NULL OR length(license) BETWEEN 1 AND 60)"],
  ["url", "TEXT CHECK (url IS NULL OR length(url) BETWEEN 1 AND 400)"],
]);

function addMissingColumns(database, table, migrations) {
  const existing = new Set(database.prepare(`PRAGMA table_info(${table})`).all().map((row) => row.name));
  for (const [column, declaration] of migrations) {
    if (!existing.has(column)) {
      database.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${declaration}`);
    }
  }
}

export function createCityNewsTables(database) {
  database.exec(CITY_NEWS_TABLES_SQL);
  addMissingColumns(database, "world_city_news", WORLD_CITY_NEWS_MIGRATIONS);
  addMissingColumns(database, "thread_heard_news", THREAD_HEARD_NEWS_MIGRATIONS);
}
