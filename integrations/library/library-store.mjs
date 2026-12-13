// Offline Library store (ADR-0042 L-3): exact D1 STRICT layout on disk
// (.fibre/library/library.sqlite) plus read-only libraryCatalogue(path) for
// world:fast-forward rehearsals. Thread-blind: knows works, content-addressed
// editions, and bounded UTF-8 passages, never Threads or venue holdings.
import { createHash } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import {
  isAdmittedOpenLicense,
  LIBRARY_FORMS,
  LIBRARY_KINDS,
  MAX_PASSAGE_CHARS,
  SHELF_ADMITTED_KINDS,
  sliceEditionPassage as slicePassageBytes,
} from "./passage-slice.mjs";
import {
  applyVenueShelfRanking,
  parseKindsFilter,
  resolveVenueShelf,
  VENUE_SHELF_IDS,
  VENUE_SHELF_PROFILES,
} from "./venue-shelves.mjs";

export {
  isAdmittedOpenLicense,
  LIBRARY_FORMS,
  LIBRARY_KINDS,
  MAX_PASSAGE_CHARS,
  SHELF_ADMITTED_KINDS,
  VENUE_SHELF_IDS,
  VENUE_SHELF_PROFILES,
};
const PAGE_SIZE = 32;

export const LIBRARY_SCHEMA_SQL = `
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
) STRICT;

CREATE INDEX IF NOT EXISTS idx_works_kind_published_at
  ON works (kind, published_at);

CREATE TABLE IF NOT EXISTS editions (
  edition_id TEXT PRIMARY KEY,
  work_ref TEXT NOT NULL REFERENCES works(ref),
  digest TEXT NOT NULL,
  size INTEGER NOT NULL,
  body_start INTEGER NOT NULL,
  body_end INTEGER NOT NULL,
  bytes BLOB NOT NULL
) STRICT;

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
) STRICT;
`;

export function sha256Hex(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

function assertNonEmptyString(label, value) {
  if (typeof value !== "string" || !value.trim()) throw new TypeError(`${label} must be a non-empty string`);
  return value.trim();
}

function normalizeLeads(leads) {
  if (!Array.isArray(leads)) return [];
  const seen = new Set();
  const out = [];
  for (const item of leads) {
    const title = typeof item === "string" ? item.trim() : String(item?.title ?? "").trim();
    if (!title) continue;
    const key = title.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const ref = typeof item === "object" && item !== null && typeof item.ref === "string" && item.ref.trim()
      ? item.ref.trim()
      : null;
    out.push({ title, ref });
  }
  return out;
}

function normalizeTopics(topics) {
  if (!Array.isArray(topics)) return [];
  const seen = new Set();
  const out = [];
  for (const raw of topics) {
    const text = String(raw ?? "").trim();
    if (!text) continue;
    const key = text.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(text);
  }
  return out;
}

// Read one bounded UTF-8 passage from plain edition bytes inside [bodyStart, bodyEnd),
// ending at a paragraph, then sentence, then word boundary near maxChars (<= 1,500).
// Supports both full-edition buffers and windowed kept.read(from, len) slices via
// baseOffset / totalLength.
export function sliceEditionPassage({
  bytes,
  bodyStart = 0,
  bodyEnd = null,
  fromByte = null,
  maxChars = MAX_PASSAGE_CHARS,
  baseOffset = 0,
  totalLength = null,
  editionId = null,
}) {
  if (fromByte !== null && fromByte !== undefined && (!Number.isSafeInteger(fromByte) || fromByte < 0)) {
    throw new TypeError("reading position must be a non-negative integer byte offset");
  }
  const sliced = slicePassageBytes({ bytes, bodyStart, bodyEnd, fromByte, maxChars, baseOffset, totalLength });
  return Object.freeze({
    ...sliced,
    digest: sha256Hex(Buffer.from(sliced.text, "utf8")),
    ...(editionId ? { editionId } : {}),
  });
}

function hydrateWorkRow(row) {
  const topics = JSON.parse(row.topics_json);
  const leads = JSON.parse(row.leads_json);
  const authorName = row.byline?.trim() || (row.source === "wikipedia" ? "Wikipedia contributors" : "Unknown");
  return Object.freeze({
    // World catalogue contract (matches recordVenueHoldings and bookItem unchanged)
    source: row.source,
    sourceId: row.source_id,
    title: row.title,
    authors: Object.freeze([Object.freeze({ name: authorName })]),
    languages: Object.freeze([row.language]),
    subjects: Object.freeze(topics.slice(0, 6)),
    textUrl: null,
    evidenceRef: row.url,
    // Modern Library work metadata (ADR-0042)
    kind: row.kind,
    publishedAt: row.published_at ?? null,
    license: row.license,
    attribution: row.attribution,
    editionId: row.edition_id ?? null,
    leads: Object.freeze(leads.map((lead) => Object.freeze({ title: lead.title, ref: lead.ref ?? null }))),
    // Canonical store fields
    ref: row.ref,
    form: row.form,
    byline: row.byline ?? null,
    language: row.language,
    fetchedAt: row.fetched_at,
    url: row.url,
    topics: Object.freeze(topics),
  });
}

export function openLibraryStore(path, { readOnly = false } = {}) {
  if (!readOnly && path !== ":memory:") {
    mkdirSync(dirname(path), { recursive: true });
  }
  const db = new DatabaseSync(path, { readOnly });
  try {
    db.exec("PRAGMA foreign_keys = ON;");
    if (!readOnly) db.exec(LIBRARY_SCHEMA_SQL);
  } catch (error) {
    db.close();
    throw error;
  }

  function inTransaction(fn) {
    db.exec("BEGIN IMMEDIATE");
    try {
      const result = fn();
      db.exec("COMMIT");
      return result;
    } catch (error) {
      try { db.exec("ROLLBACK"); } catch { /* Best-effort rollback; preserve primary write error. */ }
      throw error;
    }
  }

  const upsertWorkStmt = readOnly ? null : db.prepare(`
    INSERT INTO works (
      ref, source, source_id, form, kind, title, byline, language,
      published_at, fetched_at, license, attribution, url,
      topics_json, leads_json, edition_id
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(ref) DO UPDATE SET
      title = excluded.title,
      byline = excluded.byline,
      language = excluded.language,
      published_at = excluded.published_at,
      fetched_at = excluded.fetched_at,
      license = excluded.license,
      attribution = excluded.attribution,
      url = excluded.url,
      topics_json = excluded.topics_json,
      leads_json = excluded.leads_json,
      edition_id = COALESCE(excluded.edition_id, works.edition_id)
  `);
  const insertEditionStmt = readOnly ? null : db.prepare(`
    INSERT OR IGNORE INTO editions (
      edition_id, work_ref, digest, size, body_start, body_end, bytes
    ) VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  const updateWorkEditionStmt = readOnly ? null : db.prepare(`UPDATE works SET edition_id = ? WHERE ref = ?`);
  const insertFetchLogStmt = readOnly ? null : db.prepare(`
    INSERT INTO fetch_log (at, source, url, status, bytes, note) VALUES (?, ?, ?, ?, ?, ?)
  `);

  function recordWorkAndEdition(work, plainText) {
    if (readOnly) throw new Error("Library store is open read-only");
    const source = assertNonEmptyString("work.source", work.source);
    const sourceId = assertNonEmptyString("work.sourceId", String(work.sourceId ?? ""));
    const ref = assertNonEmptyString("work.ref", work.ref ?? `${source}:${sourceId}`);
    if (ref !== `${source}:${sourceId}`) {
      throw new TypeError(`work.ref (${ref}) must equal source:sourceId (${source}:${sourceId})`);
    }
    const form = assertNonEmptyString("work.form", work.form ?? "text");
    const kind = assertNonEmptyString("work.kind", work.kind);
    if (!LIBRARY_FORMS.includes(form)) throw new TypeError(`unsupported work form: ${form}`);
    if (!LIBRARY_KINDS.includes(kind)) throw new TypeError(`unsupported work kind: ${kind}`);
    const title = assertNonEmptyString("work.title", work.title);
    const language = assertNonEmptyString("work.language", work.language ?? "en");
    const fetchedAt = assertNonEmptyString("work.fetchedAt", work.fetchedAt);
    const license = assertNonEmptyString("work.license", work.license);
    if (!isAdmittedOpenLicense(license)) {
      throw new Error(`work rejected by open-licence admission rule: ${license}`);
    }
    const attribution = assertNonEmptyString("work.attribution", work.attribution);
    const url = assertNonEmptyString("work.url", work.url);
    const bytes = typeof plainText === "string"
      ? Buffer.from(plainText, "utf8")
      : Buffer.from(plainText ?? "");
    if (bytes.length === 0) throw new Error(`edition bytes for ${ref} must be non-empty`);

    const digest = sha256Hex(bytes);
    const editionId = `ed_${digest}`;
    const bodyStart = Math.max(0, Math.min(bytes.length, Number(work.bodyStart ?? 0)));
    const bodyEnd = work.bodyEnd === undefined || work.bodyEnd === null
      ? bytes.length
      : Math.max(bodyStart, Math.min(bytes.length, Number(work.bodyEnd)));
    const topics = normalizeTopics(work.topics);
    const leads = normalizeLeads(work.leads);

    return inTransaction(() => {
      upsertWorkStmt.run(
        ref, source, sourceId, form, kind, title, work.byline ?? null, language,
        work.publishedAt ?? null, fetchedAt, license, attribution, url,
        JSON.stringify(topics), JSON.stringify(leads), null,
      );
      insertEditionStmt.run(editionId, ref, digest, bytes.length, bodyStart, bodyEnd, bytes);
      updateWorkEditionStmt.run(editionId, ref);
      return Object.freeze({ ref, editionId, digest, size: bytes.length });
    });
  }

  function resolveStoredLeads() {
    if (readOnly) throw new Error("Library store is open read-only");
    return inTransaction(() => {
      const rows = db.prepare("SELECT ref, source, title, leads_json FROM works").all();
      const bySourceTitle = new Map();
      const byTitle = new Map();
      const refs = new Set(rows.map((r) => r.ref));
      for (const row of rows) {
        bySourceTitle.set(`${row.source}:${row.title.toLowerCase()}`, row.ref);
        if (!byTitle.has(row.title.toLowerCase())) byTitle.set(row.title.toLowerCase(), row.ref);
      }
      const updateLeads = db.prepare("UPDATE works SET leads_json = ? WHERE ref = ?");
      let resolved = 0;
      let unheld = 0;
      for (const row of rows) {
        const leads = JSON.parse(row.leads_json);
        const next = leads.map((lead) => {
          const key = String(lead.title ?? "").trim().toLowerCase();
          const ref = lead.ref && refs.has(lead.ref)
            ? lead.ref
            : (bySourceTitle.get(`${row.source}:${key}`) ?? byTitle.get(key) ?? null);
          if (ref !== null) resolved += 1;
          else unheld += 1;
          return { title: lead.title, ref };
        });
        updateLeads.run(JSON.stringify(next), row.ref);
      }
      return Object.freeze({ resolved, unheld });
    });
  }

  function recordFetchLog({ at, source, url, status, bytes = 0, note = null }) {
    if (readOnly) throw new Error("Library store is open read-only");
    insertFetchLogStmt.run(
      assertNonEmptyString("fetch_log.at", at),
      assertNonEmptyString("fetch_log.source", source),
      assertNonEmptyString("fetch_log.url", url),
      Number(status) || 0,
      Number(bytes) || 0,
      note ?? null,
    );
  }

  function listWorks({
    page = 1,
    topic = null,
    language = null,
    kind = null,
    kinds = null,
    shelf = null,
    before = null,
    since = null,
    pageSize = PAGE_SIZE,
  } = {}) {
    const shelfProfile = shelf ? resolveVenueShelf(shelf) : null;
    if (shelf && !shelfProfile) return [];
    const clauses = ["edition_id IS NOT NULL"];
    const params = [];
    if (typeof language === "string" && language.trim()) {
      clauses.push("language = ?");
      params.push(language.trim());
    }
    if (typeof kind === "string" && kind.trim()) {
      clauses.push("kind = ?");
      params.push(kind.trim());
    }
    const kindList = parseKindsFilter(kinds);
    if (kindList) {
      clauses.push(`kind IN (${kindList.map(() => "?").join(", ")})`);
      params.push(...kindList);
    }
    if (typeof before === "string" && before.trim()) {
      clauses.push("(published_at IS NULL OR published_at <= ?)");
      params.push(before.trim());
    }
    if (typeof since === "string" && since.trim()) {
      clauses.push("(published_at IS NOT NULL AND published_at >= ?)");
      params.push(since.trim());
    }
    const sql = `SELECT * FROM works WHERE ${clauses.join(" AND ")} ORDER BY published_at DESC, ref ASC`;
    let rows = db.prepare(sql).all(...params);
    if (shelfProfile) {
      rows = applyVenueShelfRanking(rows, { shelf: shelfProfile, before });
    }
    if (typeof topic === "string" && topic.trim()) {
      const needle = topic.trim().toLowerCase();
      rows = rows.filter((row) => `${row.title} ${row.topics_json}`.toLowerCase().includes(needle));
    }
    if (rows.length === 0) return [];
    const safePage = Math.max(1, Number(page) || 1);
    const start = ((safePage - 1) * 7) % rows.length;
    const rotated = [...rows.slice(start), ...rows.slice(0, start)].slice(0, pageSize);
    return rotated.map(hydrateWorkRow);
  }

  function listShelves({ language = "en", before = null } = {}) {
    const clauses = ["edition_id IS NOT NULL"];
    const params = [];
    if (typeof language === "string" && language.trim()) {
      clauses.push("language = ?");
      params.push(language.trim());
    }
    if (typeof before === "string" && before.trim()) {
      clauses.push("(published_at IS NULL OR published_at <= ?)");
      params.push(before.trim());
    }
    const rows = db.prepare(`SELECT ref, kind, title, topics_json, published_at FROM works WHERE ${clauses.join(" AND ")}`).all(...params);
    return Object.freeze(VENUE_SHELF_IDS.map((id) => {
      const profile = VENUE_SHELF_PROFILES[id];
      const ranked = applyVenueShelfRanking(rows, { shelf: profile, before });
      return Object.freeze({
        ...profile,
        totalWorks: ranked.length,
      });
    }));
  }

  function getWork(ref) {
    const row = db.prepare("SELECT * FROM works WHERE ref = ?").get(ref);
    return row ? hydrateWorkRow(row) : null;
  }

  function findEditionRow({ editionId = null, workRef = null, source = null, sourceId = null, textUrl = null } = {}) {
    if (editionId) {
      return db.prepare("SELECT * FROM editions WHERE edition_id = ?").get(editionId) ?? null;
    }
    if (workRef) {
      return db.prepare("SELECT e.* FROM editions e JOIN works w ON w.edition_id = e.edition_id WHERE w.ref = ?").get(workRef) ?? null;
    }
    if (source && sourceId !== null && sourceId !== undefined) {
      return db.prepare("SELECT e.* FROM editions e JOIN works w ON w.edition_id = e.edition_id WHERE w.ref = ?").get(`${source}:${sourceId}`) ?? null;
    }
    if (sourceId !== null && sourceId !== undefined) {
      return db.prepare("SELECT e.* FROM editions e JOIN works w ON w.edition_id = e.edition_id WHERE w.source_id = ?").get(String(sourceId)) ?? null;
    }
    if (typeof textUrl === "string" && textUrl.trim()) {
      return db.prepare("SELECT e.* FROM editions e JOIN works w ON w.edition_id = e.edition_id WHERE w.url = ?").get(textUrl.trim()) ?? null;
    }
    return null;
  }

  function getEdition(editionId) {
    const row = findEditionRow({ editionId });
    return row ? Object.freeze({
      editionId: row.edition_id,
      workRef: row.work_ref,
      digest: row.digest,
      size: row.size,
      bodyStart: row.body_start,
      bodyEnd: row.body_end,
      bytes: row.bytes,
    }) : null;
  }

  function fetchEditionText(query = {}) {
    const row = findEditionRow(query);
    if (!row) return null;
    return Object.freeze({
      bytes: new Uint8Array(row.bytes.buffer, row.bytes.byteOffset, row.bytes.byteLength).slice(),
      fetchedFrom: `library:${row.edition_id}`,
    });
  }

  function readEditionPassage({ editionId = null, workRef = null, source = null, sourceId = null, textUrl = null, fromByte = null, maxChars = MAX_PASSAGE_CHARS } = {}) {
    const row = findEditionRow({ editionId, workRef, source, sourceId, textUrl });
    if (!row) return null;
    return sliceEditionPassage({
      bytes: row.bytes,
      bodyStart: row.body_start,
      bodyEnd: row.body_end,
      fromByte,
      maxChars,
      editionId: row.edition_id,
    });
  }

  function stats() {
    const byKind = db.prepare("SELECT kind, COUNT(*) AS count FROM works GROUP BY kind ORDER BY kind").all();
    const editions = db.prepare("SELECT COUNT(*) AS count, COALESCE(SUM(size), 0) AS bytes FROM editions").get();
    const fetches = db.prepare("SELECT COUNT(*) AS count FROM fetch_log").get();
    return Object.freeze({
      worksByKind: Object.fromEntries(byKind.map((r) => [r.kind, r.count])),
      totalWorks: byKind.reduce((sum, r) => sum + r.count, 0),
      totalEditions: editions.count,
      totalEditionBytes: editions.bytes,
      fetchLogEntries: fetches.count,
    });
  }

  return Object.freeze({
    db,
    recordWorkAndEdition,
    resolveStoredLeads,
    recordFetchLog,
    listWorks,
    listShelves,
    getWork,
    getEdition,
    fetchEditionText,
    readEditionPassage,
    stats,
    close: () => db.close(),
  });
}

// Read-only offline catalogue backed by .fibre/library/library.sqlite (ADR-0042 L-3).
// Matches the World's existing catalogue contract (listWorks, fetchText, readPassage):
// never fetches over the network, enforces before (published_at <= World now) and
// kind, and reads from kept when given, else the offline store.
export function libraryCatalogue(path, { includeScreenings = false } = {}) {
  const store = openLibraryStore(path, { readOnly: true });
  const heldKinds = Object.keys(store.stats().worksByKind);
  const kinds = Object.freeze(includeScreenings ? heldKinds : heldKinds.filter((k) => k !== "screening"));
  return Object.freeze({
    kinds,
    shelves: VENUE_SHELF_IDS,
    listWorks: async ({ language = "en", page = 1, topic = null, kind = null, kinds: kindsArg = null, shelf = null, before = null, since = null } = {}) => {
      if (!includeScreenings && kind === "screening") return [];
      const works = store.listWorks({ language, page, topic, kind, kinds: kindsArg, shelf, before, since });
      return includeScreenings ? works : works.filter((w) => w.kind !== "screening");
    },
    listShelves: async ({ language = "en", before = null } = {}) => store.listShelves({ language, before }),
    fetchText: async ({ source = null, sourceId = null, textUrl = null, workRef = null, editionId = null } = {}) => {
      const result = store.fetchEditionText({ source, sourceId, textUrl, workRef, editionId });
      if (result === null) throw new Error(`library edition not held for ${workRef ?? sourceId ?? editionId ?? textUrl}`);
      return result;
    },
    readPassage: async ({ source = null, sourceId = null, textUrl = null, workRef = null, editionId = null, fromByte = null, maxChars = MAX_PASSAGE_CHARS, kept = null } = {}) => {
      if (kept !== null && typeof kept?.read === "function") {
        const from = fromByte ?? 0;
        const boundedMax = Math.max(1, Math.min(MAX_PASSAGE_CHARS, Number(maxChars) || MAX_PASSAGE_CHARS));
        const bytes = kept.read(from, boundedMax * 4);
        const sliced = sliceEditionPassage({
          bytes,
          bodyStart: 0,
          bodyEnd: bytes.length,
          fromByte: from,
          maxChars: boundedMax,
          baseOffset: from,
          totalLength: typeof kept.length === "number" ? kept.length : null,
        });
        return Object.freeze({ text: sliced.text, startByte: sliced.startByte, nextByte: sliced.nextByte });
      }
      const fromStore = store.readEditionPassage({ editionId, workRef, source, sourceId, textUrl, fromByte, maxChars });
      if (fromStore === null) return null;
      return Object.freeze({ text: fromStore.text, startByte: fromStore.startByte, nextByte: fromStore.nextByte });
    },
    getWork: (ref) => store.getWork(ref),
    stats: () => store.stats(),
    close: () => store.close(),
  });
}
