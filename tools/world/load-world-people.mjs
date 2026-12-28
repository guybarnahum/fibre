// Role in Fibre: Node filesystem loader for World people data files
// (`data/world/places/<city>/[<sub-city>/]<neighbourhood>.people.json`, schema
// `fibre.neighbourhood-people.v1`) plus $0 rehearsal backfill for household
// World people from a childhood-lab `candidates.json` (world-people-design, P0/P1).
//
// CLI usage:
//   node tools/world/load-world-people.mjs --db <world.sqlite> --recorded-at <iso>
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import {
  assertIsoTimestamp,
  assertNonEmpty,
  assertPlainObject,
} from "#services/world-kernel/src/persistence-common.mjs";
import {
  admitHouseholdWorldPeople,
  admitWorldPerson,
  NEIGHBOURHOOD_PEOPLE_SCHEMA,
  placePersonId,
  windowsWithinOpeningHours,
} from "#services/world-kernel/src/world-people-store.mjs";
import { neighbourhoodSlug, neighbourhoodVenueIdentity } from "#services/world-kernel/src/neighbourhood-places.mjs";
import { getWorldPublicPlace } from "#services/world-kernel/src/live-world-geography.mjs";
import { canonicalJson, sha256 } from "#services/world-kernel/src/persistence-common.mjs";

const DEFAULT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

export function neighbourhoodPeopleFilePath({ root = DEFAULT_ROOT, locality, subCity = null, neighbourhood }) {
  const citySlug = neighbourhoodSlug(locality);
  const subSlug = typeof subCity === "string" && subCity.trim() !== "" ? neighbourhoodSlug(subCity) : "";
  const hoodSlug = neighbourhoodSlug(neighbourhood);
  if (!citySlug || !hoodSlug) return null;
  return path.join(root, "data/world/places", citySlug, ...(subSlug ? [subSlug] : []), `${hoodSlug}.people.json`);
}

function collectPeopleFiles(dir, out) {
  for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      collectPeopleFiles(fullPath, out);
    } else if (entry.isFile() && entry.name.endsWith(".people.json")) {
      const parsed = JSON.parse(readFileSync(fullPath, "utf8"));
      if (parsed?.schema === NEIGHBOURHOOD_PEOPLE_SCHEMA) {
        out.push({ file: fullPath, record: parsed });
      }
    }
  }
}

export function listNeighbourhoodPeopleFiles({ root = DEFAULT_ROOT } = {}) {
  const base = path.join(root, "data/world/places");
  if (!existsSync(base)) return [];
  const records = [];
  for (const entry of readdirSync(base, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    if (!entry.isDirectory()) continue;
    collectPeopleFiles(path.join(base, entry.name), records);
  }
  return records;
}

export function validateNeighbourhoodPeopleRecord(record) {
  assertPlainObject("neighbourhood people record", record);
  if (record.schema !== NEIGHBOURHOOD_PEOPLE_SCHEMA) {
    throw new TypeError(`neighbourhood people schema must be ${NEIGHBOURHOOD_PEOPLE_SCHEMA}`);
  }
  assertNonEmpty("neighbourhood people neighbourhood", record.neighbourhood);
  if (record.subCity !== undefined && record.subCity !== null) {
    assertNonEmpty("neighbourhood people subCity", record.subCity);
  }
  assertNonEmpty("neighbourhood people locality", record.locality);
  assertNonEmpty("neighbourhood people country", record.country);
  assertNonEmpty("neighbourhood people countryCode", record.countryCode);
  assertNonEmpty("neighbourhood people evidence", record.evidence);
  if (!Array.isArray(record.people)) {
    throw new TypeError("neighbourhood people must include a people array");
  }
  return record;
}

function resolvePlaceForRegular(database, record, person) {
  if (typeof person.placeRef === "string" && person.placeRef.startsWith("wpl_")) {
    return getWorldPublicPlace(database, person.placeRef);
  }
  const displayName = typeof person.placeDisplayName === "string" ? person.placeDisplayName.trim() : "";
  if (!displayName) return null;
  const venueIdentity = neighbourhoodVenueIdentity({
    countryCode: record.countryCode.trim(),
    locality: record.locality.trim(),
    subCity: record.subCity ?? null,
    neighbourhood: record.neighbourhood.trim(),
    displayName,
  });
  const venueRef = `venue_${sha256(canonicalJson({ identity: venueIdentity, country: record.country.trim() }))}`;
  const placeRef = `wpl_${sha256(canonicalJson({ venueRef }))}`;
  return getWorldPublicPlace(database, placeRef);
}

// Admit one `fibre.neighbourhood-people.v1` file into `world_people`, validating
// each regular's `presenceWindows` against the target place's `openingHours`.
export function admitNeighbourhoodPeopleRecord({ database, record, recordedAt }) {
  if (!database || typeof database.prepare !== "function") {
    throw new TypeError("admitNeighbourhoodPeopleRecord requires a World database");
  }
  validateNeighbourhoodPeopleRecord(record);
  assertIsoTimestamp("admitNeighbourhoodPeopleRecord recordedAt", recordedAt);

  const admitted = [];
  for (const item of record.people) {
    assertPlainObject("neighbourhood regular", item);
    const place = resolvePlaceForRegular(database, record, item);
    if (place === null || !place.physicalVenue?.ref) {
      throw new TypeError(`regular ${item.displayName ?? "(unnamed)"} references unknown place ${item.placeDisplayName ?? item.placeRef}`);
    }
    const openingHours = place.discovery?.openingHours;
    if (Array.isArray(openingHours) && openingHours.length > 0) {
      if (!windowsWithinOpeningHours(item.presenceWindows, openingHours)) {
        throw new TypeError(`regular ${item.displayName} has presenceWindows outside ${place.displayName} openingHours`);
      }
    }
    const hereRef = place.physicalVenue.ref;
    const personId = placePersonId({ hereRef, name: item.displayName, role: item.role });
    const row = admitWorldPerson(database, {
      scopeRef: `place:${hereRef}`,
      personId,
      hereRef,
      visibility: "public",
      ownerThreadId: null,
      displayName: item.displayName,
      role: item.role,
      manner: item.manner ?? null,
      presenceWindows: item.presenceWindows,
      presenceSource: "authored",
      absenceRate: typeof item.absenceRate === "number" ? item.absenceRate : 0,
      occupation: item.occupation ?? null,
      birthYear: Number.isSafeInteger(item.birthYear) ? item.birthYear : null,
      holds: item.holds ?? [],
      sourceReferences: [record.evidence.trim(), place.ref],
      recordedAt,
    });
    admitted.push(row);
  }
  return Object.freeze(admitted);
}

export function loadNeighbourhoodPeopleIntoDatabase({ database, root = DEFAULT_ROOT, recordedAt } = {}) {
  assertIsoTimestamp("loadNeighbourhoodPeopleIntoDatabase recordedAt", recordedAt);
  const files = listNeighbourhoodPeopleFiles({ root });
  const loaded = [];
  for (const { file, record } of files) {
    const people = admitNeighbourhoodPeopleRecord({ database, record, recordedAt });
    loaded.push({
      file,
      neighbourhood: record.neighbourhood,
      subCity: record.subCity ?? null,
      peopleCount: people.length,
    });
  }
  return Object.freeze(loaded);
}

// Rehearsal backfill for pre-P0 lab copies: admits each cohort Thread's
// household World people (carrying `holds` and authored or derived-backfill
// `presenceWindows`) from `labDir/candidates.json`, plus any authored
// `*.people.json` files present under `data/world/places/`.
export function ensureCohortHouseholdWorldPeople({
  database,
  situatedLifeStore,
  labDir = null,
  threadIds = [],
  root = DEFAULT_ROOT,
  recordedAt,
} = {}) {
  assertIsoTimestamp("ensureCohortHouseholdWorldPeople recordedAt", recordedAt);
  const byThreadId = new Map();
  const file = labDir ? path.join(labDir, "candidates.json") : null;
  if (file !== null && existsSync(file)) {
    const raw = JSON.parse(readFileSync(file, "utf8"));
    const candidates = Array.isArray(raw) ? raw : raw?.candidates ?? [];
    for (const candidate of candidates) {
      if (typeof candidate?.threadId === "string") byThreadId.set(candidate.threadId, candidate);
    }
  }

  const results = [];
  for (const threadId of threadIds ?? []) {
    const candidate = byThreadId.get(threadId);
    if (!candidate?.household?.members?.length) continue;
    const homeEpisode = situatedLifeStore.listCurrentPlaceEpisodes(threadId)
      .find((ep) => ep.episodeKind === "residence" && ep.visibility === "private");
    const homePlaceRef = homeEpisode?.place?.placeId ?? null;
    if (!homePlaceRef || !homePlaceRef.startsWith("wpl_")) continue;
    const relations = situatedLifeStore.listCurrentLifeRelations(threadId);
    const admitted = admitHouseholdWorldPeople({
      database,
      threadId,
      homePlaceRef,
      household: candidate.household,
      householdRelations: relations,
      sourceReferences: [homePlaceRef],
      recordedAt,
    });
    results.push({
      threadId,
      homePlaceRef,
      peopleTotal: admitted.people.length,
      created: admitted.created,
      updated: admitted.updated,
    });
  }
  const neighbourhoodPeople = loadNeighbourhoodPeopleIntoDatabase({ database, root, recordedAt });
  return Object.freeze({
    households: Object.freeze(results),
    neighbourhoodPeople,
  });
}

function main(argv) {
  const arg = (name, fallback = null) => {
    const i = argv.indexOf(name);
    return i < 0 ? fallback : argv[i + 1];
  };
  const dbPath = arg("--db");
  const recordedAt = arg("--recorded-at");
  if (!dbPath || !recordedAt) {
    throw new Error("usage: node tools/world/load-world-people.mjs --db <world.sqlite> --recorded-at <iso>");
  }
  const database = new DatabaseSync(path.resolve(dbPath));
  try {
    const loaded = loadNeighbourhoodPeopleIntoDatabase({ database, recordedAt });
    for (const item of loaded) {
      console.log(`admitted ${item.neighbourhood}: ${item.peopleCount} regulars`);
    }
  } finally {
    database.close();
  }
}

if (process.argv[1] && import.meta.url === new URL(`file://${path.resolve(process.argv[1])}`).href) {
  main(process.argv.slice(2));
}
