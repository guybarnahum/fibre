// Role in Fibre: Shared city news and per-Thread situated hearing methods for
// LivedExperienceStore (city-news-schema.mjs, Slice N1). Publishes ordinary
// civic items per locality, queries active / unheard / 14-day history, records
// each Thread's situated hearing ({ what, where, from, when }), and bridges
// person/group-affected civic items into thread_happenings via the existing
// told_about hearsay path (ADR-0052). Private hearings are epoch-clamped on
// recorded_at >= threadLifeEpoch without deleting rows.
import { HAPPENINGS, TONES } from "#core/src/happening.mjs";
import { IDENTITY_CONCERNS, MAX_IDENTITY_CONCERNS } from "./identity-provenance-domain.mjs";
import { assertId, assertIsoTimestamp, assertNonEmpty, canonicalJson, sha256 } from "./persistence-common.mjs";
import { threadLifeEpoch, worldTableExists } from "./world-state-storage.mjs";

export const CITY_NEWS_SOURCE_KINDS = Object.freeze(["world_bulletin", "live_feed", "operator_notice"]);
const HOUR_MS = 3_600_000;
const WORLD_CITY_NEWS_TELLER = "world_city_news";

const plain = (text) => String(text ?? "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const cleanLine = (value, max) => String(value ?? "").trim().replace(/\s+/gu, " ").slice(0, max);

function validateCivicHappening(happened) {
  if (happened === null || happened === undefined || happened === "") return null;
  const word = String(happened).trim();
  const entry = HAPPENINGS[word];
  if (!entry || entry.other === null) {
    throw new TypeError(`city news happened "${word}" must be an other-bearing core happening`);
  }
  return word;
}

function figureEntityFor(subjectName) {
  const slug = cleanLine(subjectName, 120)
    .toLowerCase()
    .replace(/[^a-z0-9]+/gu, "_")
    .replace(/^_+|_+$/gu, "")
    .slice(0, 120);
  if (slug.length < 2) return null;
  return `figure:${slug}`;
}

function newsRowToItem(row) {
  return Object.freeze({
    newsId: row.news_id,
    locality: row.locality,
    publishedAt: row.published_at,
    expiresAt: row.expires_at,
    headline: row.headline,
    summary: row.summary,
    concerns: Object.freeze(JSON.parse(row.concerns_json)),
    sourceKind: row.source_kind,
    sourceRef: row.source_ref,
    isReal: row.is_real === 1,
    subjectName: row.subject_name ?? null,
    happened: row.happened ?? null,
  });
}

function heardRowToItem(row) {
  return Object.freeze({
    newsId: row.news_id,
    what: row.what,
    where: row.heard_where,
    from: row.heard_from,
    when: row.heard_at,
    sourceRef: row.source_ref,
    recordedAt: row.recorded_at,
    subjectName: row.subject_name ?? null,
    happened: row.happened ?? null,
  });
}

export function createCityNewsStoreMethods(database, store = null) {
  const newsReady = () => worldTableExists(database, "world_city_news");
  const heardReady = () => worldTableExists(database, "thread_heard_news");

  return {
    // Publish one ordinary civic news item for a locality (append-only, idempotent).
    // Only live_feed items are marked isReal=true (labelled real with their source).
    publishCityNews({
      locality,
      publishedAt,
      expiresAt,
      headline,
      summary,
      concerns = [],
      sourceKind = "world_bulletin",
      sourceRef,
      subjectName = null,
      happened = null,
    }) {
      assertNonEmpty("city news locality", locality);
      assertIsoTimestamp("city news publishedAt", publishedAt);
      assertIsoTimestamp("city news expiresAt", expiresAt);
      if (Date.parse(expiresAt) <= Date.parse(publishedAt)) {
        throw new TypeError("city news expiresAt must be after publishedAt");
      }
      assertNonEmpty("city news headline", headline);
      assertNonEmpty("city news summary", summary);
      if (!CITY_NEWS_SOURCE_KINDS.includes(sourceKind)) {
        throw new TypeError(`city news sourceKind "${sourceKind}" is invalid`);
      }
      assertNonEmpty("city news sourceRef", sourceRef);
      const validHappened = validateCivicHappening(happened);
      const cleanSubject = subjectName === null || subjectName === undefined || String(subjectName).trim() === ""
        ? null : cleanLine(subjectName, 120);
      if (validHappened !== null && cleanSubject === null) {
        throw new TypeError("city news with happened requires subjectName");
      }
      const cleanLocality = cleanLine(locality, 120);
      const cleanHeadline = cleanLine(headline, 140);
      const cleanSummary = cleanLine(summary, 400);
      const cleanSourceRef = cleanLine(sourceRef, 240);
      const cleanConcerns = Array.isArray(concerns)
        ? [...new Set(concerns.filter((c) => IDENTITY_CONCERNS.includes(c)))].slice(0, MAX_IDENTITY_CONCERNS)
        : [];
      const isReal = sourceKind === "live_feed" ? 1 : 0;
      const newsId = `cnews_${sha256(canonicalJson({
        locality: cleanLocality.toLowerCase(),
        publishedAt,
        headline: plain(cleanHeadline),
      })).slice(0, 24)}`;

      const inserted = database.prepare(`
        INSERT INTO world_city_news(
          locality,published_at,news_id,expires_at,headline,summary,concerns_json,
          source_kind,source_ref,is_real,subject_name,happened
        ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT DO NOTHING
      `).run(
        cleanLocality, publishedAt, newsId, expiresAt, cleanHeadline, cleanSummary,
        canonicalJson(cleanConcerns), sourceKind, cleanSourceRef, isReal, cleanSubject, validHappened,
      ).changes === 1;

      return Object.freeze({ newsId, inserted, isReal: isReal === 1 });
    },

    // Active civic news circulating in `locality` at `at`, newest first.
    listActiveCityNews(locality, { at, limit = 6 } = {}) {
      assertNonEmpty("city news locality", locality);
      assertIsoTimestamp("city news at", at);
      if (!newsReady()) return Object.freeze([]);
      const cleanLocality = cleanLine(locality, 120);
      const rows = database.prepare(`
        SELECT * FROM world_city_news
        WHERE locality=? AND published_at<=? AND expires_at>?
        ORDER BY published_at DESC, news_id DESC LIMIT ?
      `).all(cleanLocality, at, at, Math.max(1, Math.min(24, limit)));
      return Object.freeze(rows.map(newsRowToItem));
    },

    // Recent civic news history for a city (e.g. last 14 days for N2 anti-repeat).
    listRecentCityNews(locality, { since, until, limit = 30 } = {}) {
      assertNonEmpty("city news locality", locality);
      assertIsoTimestamp("city news since", since);
      assertIsoTimestamp("city news until", until);
      if (!newsReady()) return Object.freeze([]);
      const cleanLocality = cleanLine(locality, 120);
      const rows = database.prepare(`
        SELECT * FROM world_city_news
        WHERE locality=? AND published_at>=? AND published_at<=?
        ORDER BY published_at DESC, news_id DESC LIMIT ?
      `).all(cleanLocality, since, until, Math.max(1, Math.min(60, limit)));
      return Object.freeze(rows.map(newsRowToItem));
    },

    // Active civic news in `locality` at `at` that this Thread has not yet heard
    // in its current life epoch, newest first.
    listUnheardCityNews(threadId, locality, { at, limit = 2 } = {}) {
      assertId("city news threadId", threadId);
      assertNonEmpty("city news locality", locality);
      assertIsoTimestamp("city news at", at);
      if (!newsReady()) return Object.freeze([]);
      const cleanLocality = cleanLine(locality, 120);
      if (!heardReady()) return this.listActiveCityNews(cleanLocality, { at, limit });
      const epoch = threadLifeEpoch(database, threadId) ?? "";
      const rows = database.prepare(`
        SELECT n.* FROM world_city_news n
        WHERE n.locality=? AND n.published_at<=? AND n.expires_at>?
          AND NOT EXISTS (
            SELECT 1 FROM thread_heard_news h
            WHERE h.thread_id=? AND h.news_id=n.news_id AND h.recorded_at>=?
          )
        ORDER BY n.published_at DESC, n.news_id DESC LIMIT ?
      `).all(cleanLocality, at, at, threadId, epoch, Math.max(1, Math.min(12, limit)));
      return Object.freeze(rows.map(newsRowToItem));
    },

    // Record that this Thread heard one civic item, with where and from whom.
    // Once per Thread per news_id; when the item carries a person/group and an
    // other-bearing core happening, bridges into thread_happenings via the
    // existing told_about hearsay path (ADR-0052).
    recordHeardCityNews({
      threadId,
      newsId,
      heardAt,
      what,
      where,
      from,
      sourceRef,
      recordedAt = heardAt,
      tellerThreadId = null,
      subjectName = null,
      happened = null,
    }) {
      assertId("heard news threadId", threadId);
      assertId("heard news newsId", newsId);
      assertIsoTimestamp("heard news heardAt", heardAt);
      assertIsoTimestamp("heard news recordedAt", recordedAt);
      assertNonEmpty("heard news what", what);
      assertNonEmpty("heard news where", where);
      assertNonEmpty("heard news from", from);
      assertNonEmpty("heard news sourceRef", sourceRef);
      const validHappened = validateCivicHappening(happened);
      const cleanSubject = subjectName === null || subjectName === undefined || String(subjectName).trim() === ""
        ? null : cleanLine(subjectName, 120);
      const cleanWhat = cleanLine(what, 240);
      const cleanWhere = cleanLine(where, 180);
      const cleanFrom = cleanLine(from, 180);
      const cleanSource = cleanLine(sourceRef, 180);

      const inserted = database.prepare(`
        INSERT INTO thread_heard_news(
          thread_id,news_id,heard_at,what,heard_where,heard_from,source_ref,recorded_at,subject_name,happened
        ) VALUES (?,?,?,?,?,?,?,?,?,?) ON CONFLICT DO NOTHING
      `).run(
        threadId, newsId, heardAt, cleanWhat, cleanWhere, cleanFrom, cleanSource,
        recordedAt, cleanSubject, validHappened,
      ).changes === 1;

      let happeningId = null;
      if (inserted && validHappened !== null && cleanSubject !== null && typeof store?.recordHeardEncounter === "function") {
        const entity = figureEntityFor(cleanSubject);
        if (entity !== null) {
          happeningId = store.recordHeardEncounter({
            threadId,
            entity,
            tellerThreadId: tellerThreadId ?? WORLD_CITY_NEWS_TELLER,
            at: heardAt,
            tone: TONES.struck.ordinary,
            happened: validHappened,
            sourceRef: `cnews:${newsId}`,
          });
        }
      }

      return Object.freeze({ newsId, inserted, happeningId });
    },

    // What this Thread has heard lately in the city (default 48 h, max 2 items),
    // clamped at threadLifeEpoch. Newest first.
    listHeardCityNews(threadId, { at, windowHours = 48, limit = 2 } = {}) {
      assertId("heard news threadId", threadId);
      assertIsoTimestamp("heard news at", at);
      if (!heardReady()) return Object.freeze([]);
      const epoch = threadLifeEpoch(database, threadId) ?? "";
      const cutoff = new Date(Date.parse(at) - Math.max(1, windowHours) * HOUR_MS).toISOString();
      const rows = database.prepare(`
        SELECT * FROM thread_heard_news
        WHERE thread_id=? AND recorded_at>=? AND heard_at>=? AND heard_at<=?
        ORDER BY heard_at DESC, news_id DESC LIMIT ?
      `).all(threadId, epoch, cutoff, at, Math.max(1, Math.min(12, limit)));
      return Object.freeze(rows.map(heardRowToItem));
    },

    // Active heard-news summary for this Thread (epoch-clamped on recorded_at;
    // used by re-genesis retraction inspection and post-apply verification).
    inspectActiveHeardCityNews(threadId) {
      assertId("heard news threadId", threadId);
      if (!heardReady()) return Object.freeze({ count: 0, latestRecordedAt: null });
      const epoch = threadLifeEpoch(database, threadId) ?? "";
      const row = database.prepare(`
        SELECT count(*) AS n, max(recorded_at) AS latest_recorded_at
        FROM thread_heard_news
        WHERE thread_id=? AND recorded_at>=?
      `).get(threadId, epoch);
      return Object.freeze({
        count: row?.n ?? 0,
        latestRecordedAt: row?.latest_recorded_at ?? null,
      });
    },
  };
}
