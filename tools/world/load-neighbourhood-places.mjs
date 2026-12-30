// Role in Fibre: Reads authored `data/world/places/<city>/[<sub-city>/]<neighbourhood>.json`
// files (`fibre.neighbourhood-places.v1`) and admits their shared sub-cities,
// neighbourhoods, and common places into a World SQLite database (life-around
// design, N0). Also upgrades pre-N0 local rehearsal copies so neighbours share
// one `kind: "neighbourhood"` ref and learn their neighbourhood's common places.
//
// CLI usage:
//   node tools/world/load-neighbourhood-places.mjs --db <world.sqlite> [--recorded-at <iso>]
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import {
  getWorldPublicPlace,
  setWorldPublicPlaceDiscovery,
} from "#services/world-kernel/src/live-world-geography.mjs";
import {
  admitNeighbourhoodCommonPlaces,
  NEIGHBOURHOOD_PLACES_SCHEMA,
  neighbourhoodSlug,
  teachAdmittedNeighbourhoodCommonPlaces,
  upgradeThreadNeighbourhoodToShared,
} from "#services/world-kernel/src/neighbourhood-places.mjs";
import { resolveLocalityGeography } from "#core/src/locality-geography.mjs";

const DEFAULT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

export function neighbourhoodPlacesFilePath({ root = DEFAULT_ROOT, locality, subCity = null, neighbourhood }) {
  const citySlug = neighbourhoodSlug(locality);
  const subSlug = typeof subCity === "string" && subCity.trim() !== "" ? neighbourhoodSlug(subCity) : "";
  const hoodSlug = neighbourhoodSlug(neighbourhood);
  if (!citySlug || !hoodSlug) return null;
  return path.join(root, "data/world/places", citySlug, ...(subSlug ? [subSlug] : []), `${hoodSlug}.json`);
}

export function readNeighbourhoodPlacesFile({ root = DEFAULT_ROOT, locality, subCity = null, neighbourhood }) {
  const file = neighbourhoodPlacesFilePath({ root, locality, subCity, neighbourhood });
  if (file === null || !existsSync(file)) return null;
  const parsed = JSON.parse(readFileSync(file, "utf8"));
  if (parsed?.schema !== NEIGHBOURHOOD_PLACES_SCHEMA) return null;
  return parsed;
}

// Uses structured fields only (`home.neighbourhoodName`, `home.subCityName ??
// strata.subCity`, and `resolveLocalityGeography(birthPlace)`) — never parses
// prose `home.neighbourhood` or comma-splits `birthPlace`.
export function readNeighbourhoodPlacesForCandidate(candidate, { root = DEFAULT_ROOT } = {}) {
  const neighbourhood = typeof candidate?.household?.home?.neighbourhoodName === "string"
    ? candidate.household.home.neighbourhoodName.trim()
    : "";
  const rawSubCity = (candidate?.household?.home?.subCityName ?? candidate?.household?.strata?.subCity ?? "").trim() || null;
  const birthPlace = candidate?.civil?.birthPlace ?? candidate?.birthPlace ?? "";
  const city = resolveLocalityGeography(birthPlace);
  const locality = city?.city ?? null;
  if (!neighbourhood || !locality) return null;
  const subCity = rawSubCity && rawSubCity.toLowerCase() !== neighbourhood.toLowerCase()
    ? rawSubCity
    : null;
  return readNeighbourhoodPlacesFile({ root, locality, subCity, neighbourhood });
}

function collectNeighbourhoodJsonFiles(dir, out) {
  for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      collectNeighbourhoodJsonFiles(fullPath, out);
    } else if (entry.isFile() && entry.name.endsWith(".json")) {
      const parsed = JSON.parse(readFileSync(fullPath, "utf8"));
      if (parsed?.schema === NEIGHBOURHOOD_PLACES_SCHEMA) {
        out.push({ file: fullPath, record: parsed });
      }
    }
  }
}

export function listNeighbourhoodPlacesFiles({ root = DEFAULT_ROOT } = {}) {
  const base = path.join(root, "data/world/places");
  if (!existsSync(base)) return [];
  const records = [];
  // Only walk city subdirectories under `data/world/places/`; top-level
  // `data/world/places/*.json` files are city-wide venues, not neighbourhood packs.
  for (const entry of readdirSync(base, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    if (!entry.isDirectory()) continue;
    collectNeighbourhoodJsonFiles(path.join(base, entry.name), records);
  }
  return records;
}

// Admit every `data/world/places/<city>/[<sub-city>/]<neighbourhood>.json` file into `database`.
export function loadNeighbourhoodPlacesIntoDatabase({
  database,
  root = DEFAULT_ROOT,
  recordedAt = null,
} = {}) {
  const files = listNeighbourhoodPlacesFiles({ root });
  const admitted = [];
  for (const { file, record } of files) {
    const res = admitNeighbourhoodCommonPlaces({ database, record, recordedAt });
    admitted.push({
      file,
      subCity: res.subCity?.displayName ?? null,
      subCityRef: res.subCity?.ref ?? null,
      neighbourhood: res.neighbourhood.displayName,
      neighbourhoodRef: res.neighbourhood.ref,
      commonPlacesCount: res.commonPlaces.length,
    });
  }
  return Object.freeze(admitted);
}

// For a local cohort (e.g. `world:fast-forward` rehearsal on an existing lab
// copy): ensure every Thread's neighbourhood uses the shared `kind: "neighbourhood"`
// ref, admit the neighbourhood's authored common places from `data/world/places/`,
// and teach each resident its neighbourhood's common places via `learnPublicPlace`.
// The sub-city of each lab candidate, from its structured fields, for
// upgrading a pre-N0 lab copy that never admitted sub-cities.
export function labSubCities(labDir) {
  const file = labDir ? path.join(labDir, "candidates.json") : null;
  if (file === null || !existsSync(file)) return new Map();
  const raw = JSON.parse(readFileSync(file, "utf8"));
  const candidates = Array.isArray(raw) ? raw : raw?.candidates ?? [];
  return new Map(candidates.filter((c) => typeof c?.threadId === "string")
    .map((c) => [c.threadId, (c.household?.home?.subCityName ?? c.household?.strata?.subCity ?? "").trim() || null]));
}

// Sync curated city-wide venue discovery metadata (`data/world/places/*.discovery.json`,
// including grounded schedules and programmes, M1) onto already-admitted public
// places in `database`. Skips venues not yet admitted in this World copy.
export function syncCityDiscoveryFilesIntoDatabase({ database, root = DEFAULT_ROOT } = {}) {
  const base = path.join(root, "data/world/places");
  if (!existsSync(base)) return Object.freeze([]);
  const synced = [];
  for (const entry of readdirSync(base, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    if (!entry.isFile() || !entry.name.endsWith(".discovery.json")) continue;
    const raw = JSON.parse(readFileSync(path.join(base, entry.name), "utf8"));
    if (typeof raw?.placeRef !== "string" || !raw?.discovery) continue;
    const existing = getWorldPublicPlace(database, raw.placeRef);
    if (existing === null) continue;
    setWorldPublicPlaceDiscovery(database, { placeRef: raw.placeRef, discovery: raw.discovery });
    synced.push(Object.freeze({ file: entry.name, placeRef: raw.placeRef }));
  }
  return Object.freeze(synced);
}

export function ensureCohortNeighbourhoodPlaces({
  database,
  livedNowStore,
  threadIds,
  root = DEFAULT_ROOT,
  recordedAt = null,
  labDir = null,
  subCities = labSubCities(labDir),
} = {}) {
  syncCityDiscoveryFilesIntoDatabase({ database, root });
  const results = [];
  const loadedByKey = new Map();
  for (const threadId of threadIds ?? []) {
    const up = upgradeThreadNeighbourhoodToShared({ database, livedNowStore, threadId, subCity: subCities.get(threadId) ?? null });
    const hood = up.neighbourhood;
    if (hood === null || !hood.locality) {
      results.push({ threadId, subCity: null, neighbourhood: null, upgraded: false, commonPlacesLearned: 0 });
      continue;
    }
    const subCity = hood.subCity ?? null;
    const key = [
      neighbourhoodSlug(hood.locality),
      subCity ? neighbourhoodSlug(subCity) : "",
      neighbourhoodSlug(hood.displayName),
    ].join("/");
    if (!loadedByKey.has(key)) {
      const record = readNeighbourhoodPlacesFile({
        root,
        locality: hood.locality,
        subCity,
        neighbourhood: hood.displayName,
      });
      if (record !== null) {
        admitNeighbourhoodCommonPlaces({ database, record, threadIds: [threadId], recordedAt });
        loadedByKey.set(key, true);
      } else {
        loadedByKey.set(key, false);
      }
    }
    const learned = teachAdmittedNeighbourhoodCommonPlaces(database, threadId, hood.ref);
    results.push({
      threadId,
      subCity,
      neighbourhood: hood.displayName,
      neighbourhoodRef: hood.ref,
      upgraded: up.upgraded,
      reparented: up.reparented,
      commonPlacesLearned: learned.length,
    });
  }
  return Object.freeze(results);
}

function main(argv) {
  const arg = (name, fallback = null) => {
    const i = argv.indexOf(name);
    return i < 0 ? fallback : argv[i + 1];
  };
  const dbPath = arg("--db");
  if (!dbPath) {
    throw new Error("usage: node tools/world/load-neighbourhood-places.mjs --db <world.sqlite> [--recorded-at <iso>]");
  }
  const database = new DatabaseSync(path.resolve(dbPath));
  try {
    const loaded = loadNeighbourhoodPlacesIntoDatabase({
      database,
      recordedAt: arg("--recorded-at"),
    });
    for (const item of loaded) {
      console.log(`admitted ${item.neighbourhood} (${item.neighbourhoodRef.slice(0, 14)}): ${item.commonPlacesCount} common places`);
    }
  } finally {
    database.close();
  }
}

if (process.argv[1] && import.meta.url === new URL(`file://${path.resolve(process.argv[1])}`).href) {
  main(process.argv.slice(2));
}
