// Role in Fibre: Offline Library reader and CLI loader for real, open-licence
// wider-world news (Global Voices CC BY 3.0 -> world_city_news, Slice W1).
// Reads `works` + `editions` from `.fibre/library/library.sqlite` read-only at
// $0 model cost and publishes country/regional (narrowest-to-broadest fallback)
// and world items through ingestWiderWorldWorks.
//
// CLI usage:
//   node tools/world/load-wider-world-news.mjs --db <world.sqlite> --library <library.sqlite> --at <iso> [--country ET] [--allow-stale-anchor]
import { existsSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { assertIsoTimestamp } from "#services/world-kernel/src/persistence-common.mjs";
import { ingestWiderWorldWorks } from "#services/world-kernel/src/wider-world-news.mjs";
import { openLivedExperienceStore } from "#services/world-kernel/src/lived-experience-store.mjs";
import { worldTableExists } from "#services/world-kernel/src/world-state-storage.mjs";
import { localWorldStateStorage } from "../shared/local-world-state.mjs";

const ISO_COUNTRY_RX = /^[A-Z]{2}$/u;

function decodeEditionBody(row) {
  if (!(row?.bytes instanceof Uint8Array)) return "";
  const raw = Buffer.from(row.bytes.buffer, row.bytes.byteOffset, row.bytes.byteLength);
  const start = Math.max(0, Number(row.body_start ?? 0));
  const end = Math.min(raw.length, Number(row.body_end ?? raw.length));
  return end > start ? raw.subarray(start, end).toString("utf8") : "";
}

function parseJsonArray(jsonText) {
  try {
    const parsed = JSON.parse(String(jsonText ?? "[]"));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

// Read real news works + plain UTF-8 edition text from an offline Library
// SQLite store, strictly published on or before `before` (chronological guard).
export function readGlobalVoicesWorksFromLibrary(libraryPath, { before, limit = 120 } = {}) {
  assertIsoTimestamp("library news before", before);
  const resolved = path.resolve(libraryPath);
  if (!existsSync(resolved)) {
    throw new Error(`Library store not found: ${resolved}`);
  }
  const db = new DatabaseSync(resolved, { readOnly: true });
  try {
    const hasWorks = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='works'").get();
    if (!hasWorks) return Object.freeze([]);
    const maxRows = Math.max(1, Math.min(500, Number(limit) || 120));
    const rows = db.prepare(`
      SELECT
        w.ref, w.source, w.kind, w.title, w.byline, w.language,
        w.published_at, w.license, w.attribution, w.url, w.topics_json,
        e.bytes, e.body_start, e.body_end
      FROM works w
      LEFT JOIN editions e ON e.edition_id = w.edition_id
      WHERE w.kind = 'news' AND w.published_at IS NOT NULL AND w.published_at <= ?
      ORDER BY w.published_at DESC, w.ref DESC
      LIMIT ?
    `).all(before, maxRows);
    return Object.freeze(rows.map((row) => Object.freeze({
      ref: row.ref,
      source: row.source,
      kind: row.kind,
      title: row.title,
      byline: row.byline ?? null,
      language: row.language ?? "en",
      publishedAt: row.published_at,
      license: row.license,
      attribution: row.attribution,
      url: row.url,
      topics: Object.freeze(parseJsonArray(row.topics_json)),
      text: decodeEditionBody(row),
    })));
  } finally {
    db.close();
  }
}

// Discover distinct ISO-2 country codes present in a World database (from
// living Threads' homes/places or public venues) without hardcoding any city.
export function cohortCountryCodesFromWorld(database, { threadIds = null } = {}) {
  const codes = new Set();
  const collect = (value) => {
    const code = typeof value === "string" ? value.trim().toUpperCase() : "";
    if (ISO_COUNTRY_RX.test(code)) codes.add(code);
  };
  if (worldTableExists(database, "world_places")) {
    const rows = Array.isArray(threadIds) && threadIds.length > 0
      ? database.prepare(`
          SELECT DISTINCT json_extract(record_json, '$.countryCode') AS cc
          FROM world_places
          WHERE thread_id IN (${threadIds.map(() => "?").join(",")})
        `).all(...threadIds)
      : database.prepare("SELECT DISTINCT json_extract(record_json, '$.countryCode') AS cc FROM world_places").all();
    for (const row of rows) collect(row?.cc);
  }
  if (codes.size === 0 && worldTableExists(database, "world_public_places")) {
    const rows = database.prepare("SELECT DISTINCT country_code AS cc FROM world_public_places").all();
    for (const row of rows) collect(row?.cc);
  }
  return Object.freeze([...codes].sort());
}

// Load real, open-licence wider-world news from an offline Library SQLite store
// into a World's `world_city_news` table for the given countries + world scope.
export function loadWiderWorldNewsFromLibrary({
  experienceStore,
  libraryPath,
  countryCodes = [],
  at,
  shelfHours = 72,
  countryLookbackDays = 14,
  worldLookbackDays = 7,
  maxCountry = 2,
  maxWorld = 2,
  allowStaleAnchor = false,
  limit = 120,
} = {}) {
  assertIsoTimestamp("loadWiderWorldNewsFromLibrary at", at);
  const works = readGlobalVoicesWorksFromLibrary(libraryPath, { before: at, limit });
  const uniqueCountries = [...new Set(
    (countryCodes ?? [])
      .map((code) => String(code ?? "").trim().toUpperCase())
      .filter((code) => ISO_COUNTRY_RX.test(code)),
  )].sort();

  const countryPublished = [];
  const worldPublished = [];
  let rejected = [];
  let anchorAt = at;
  let staleAnchored = false;

  if (uniqueCountries.length === 0) {
    const res = ingestWiderWorldWorks({
      experienceStore,
      works,
      countryCode: null,
      at,
      shelfHours,
      countryLookbackDays,
      worldLookbackDays,
      maxCountry: 0,
      maxWorld,
      allowStaleAnchor,
    });
    worldPublished.push(...res.worldPublished);
    rejected = res.rejected;
    anchorAt = res.anchorAt;
    staleAnchored = res.staleAnchored;
  } else {
    for (let i = 0; i < uniqueCountries.length; i += 1) {
      const res = ingestWiderWorldWorks({
        experienceStore,
        works,
        countryCode: uniqueCountries[i],
        at,
        shelfHours,
        countryLookbackDays,
        worldLookbackDays,
        maxCountry,
        maxWorld: i === 0 ? maxWorld : 0,
        allowStaleAnchor,
      });
      countryPublished.push(...res.countryPublished);
      if (i === 0) {
        worldPublished.push(...res.worldPublished);
        rejected = res.rejected;
        anchorAt = res.anchorAt;
        staleAnchored = res.staleAnchored;
      }
    }
  }

  const insertedCount = [...countryPublished, ...worldPublished].filter((item) => item.inserted).length;
  return Object.freeze({
    libraryPath: path.resolve(libraryPath),
    worksScanned: works.length,
    countryCodes: Object.freeze(uniqueCountries),
    countryPublished: Object.freeze(countryPublished),
    worldPublished: Object.freeze(worldPublished),
    insertedCount,
    rejected: Object.freeze(rejected),
    anchorAt,
    staleAnchored,
  });
}

function parseCli(argv) {
  const args = { db: null, library: null, at: null, countries: [], shelfHours: 72, allowStaleAnchor: false };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === "--db") args.db = argv[++i];
    else if (a === "--library") args.library = argv[++i];
    else if (a === "--at") args.at = argv[++i];
    else if (a === "--country") args.countries.push(argv[++i]);
    else if (a === "--shelf-hours") args.shelfHours = Number(argv[++i]);
    else if (a === "--allow-stale-anchor") args.allowStaleAnchor = true;
    else throw new Error(`unknown option: ${a}`);
  }
  if (!args.db || !args.library || !args.at) {
    throw new Error("usage: node tools/world/load-wider-world-news.mjs --db <world.sqlite> --library <library.sqlite> --at <iso> [--country ET] [--shelf-hours 72] [--allow-stale-anchor]");
  }
  return args;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = parseCli(process.argv.slice(2));
  const storage = localWorldStateStorage(path.resolve(args.db), { driverId: "sqlite-load-wider-world-news" });
  const experienceStore = openLivedExperienceStore(storage);
  const countries = args.countries.length > 0
    ? args.countries
    : storage.withDatabase((database) => cohortCountryCodesFromWorld(database));
  const summary = loadWiderWorldNewsFromLibrary({
    experienceStore,
    libraryPath: args.library,
    countryCodes: countries,
    at: args.at,
    shelfHours: args.shelfHours,
    allowStaleAnchor: args.allowStaleAnchor,
  });
  console.log(JSON.stringify(summary, null, 2));
}
