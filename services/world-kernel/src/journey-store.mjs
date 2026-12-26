// Role in Fibre: World facts about getting around (open-world plan, slice O6):
// how long a journey between two located places takes by a class of way, and
// where a place is when World learned it later than its admission (a
// neighbourhood placed by the routing service). Each fact keeps its source and
// is asked once: never a guessed constant, never asked again.
import { openWorldStateDatabase, worldTableExists } from "./world-state-storage.mjs";

export const JOURNEY_TABLES = Object.freeze(["world_journeys", "world_place_locations"]);

export function createJourneyTables(database) {
  database.exec(`
    CREATE TABLE IF NOT EXISTS world_journeys (
      from_ref TEXT NOT NULL,
      to_ref TEXT NOT NULL,
      way_class TEXT NOT NULL,
      duration_ms INTEGER NOT NULL CHECK (duration_ms >= 0),
      distance_m INTEGER,
      source_json TEXT NOT NULL,
      asked_at TEXT NOT NULL,
      PRIMARY KEY (from_ref, to_ref, way_class)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS world_place_locations (
      place_ref TEXT PRIMARY KEY,
      lat REAL NOT NULL,
      long REAL NOT NULL,
      precision TEXT NOT NULL,
      source_json TEXT NOT NULL,
      located_at TEXT NOT NULL
    ) STRICT;
  `);
}

// Over an open World database (tests, tools) or a storage binding (runtime).
export function journeyFacts(database) {
  const journeyAt = database.prepare("SELECT duration_ms, distance_m, source_json FROM world_journeys WHERE from_ref=? AND to_ref=? AND way_class=?");
  const placeAt = database.prepare("SELECT lat, long, precision, source_json FROM world_place_locations WHERE place_ref=?");
  return Object.freeze({
    journey(fromRef, toRef, wayClass) {
      const row = journeyAt.get(fromRef, toRef, wayClass);
      return row === undefined ? null : Object.freeze({ ms: Number(row.duration_ms), distanceM: row.distance_m === null ? null : Number(row.distance_m),
        source: JSON.parse(row.source_json) });
    },
    recordJourney({ fromRef, toRef, wayClass, ms, distanceM = null, source, askedAt }) {
      if (!Number.isFinite(ms) || ms < 0) throw new TypeError("journey duration must be a non-negative number");
      database.prepare(`INSERT INTO world_journeys(from_ref,to_ref,way_class,duration_ms,distance_m,source_json,asked_at)
        VALUES(?,?,?,?,?,?,?) ON CONFLICT DO NOTHING`)
        .run(fromRef, toRef, wayClass, Math.round(ms), distanceM === null ? null : Math.round(distanceM), JSON.stringify(source), askedAt);
    },
    location(placeRef) {
      const row = placeAt.get(placeRef);
      return row === undefined ? null : Object.freeze({ lat: row.lat, long: row.long, precision: row.precision, source: JSON.parse(row.source_json) });
    },
    recordLocation({ placeRef, lat, long, precision, source, locatedAt }) {
      if (!Number.isFinite(lat) || !Number.isFinite(long)) throw new TypeError("a place location needs coordinates");
      database.prepare(`INSERT INTO world_place_locations(place_ref,lat,long,precision,source_json,located_at)
        VALUES(?,?,?,?,?,?) ON CONFLICT DO NOTHING`).run(placeRef, lat, long, precision, JSON.stringify(source), locatedAt);
    },
  });
}

// Null in a runtime World whose schema predates these facts (until its next
// deploy installs them): World then times no journeys, as before.
export function openJourneyStore(storage) {
  const database = openWorldStateDatabase(storage, { storeName: "WorldJourneyStore" });
  try {
    if (!storage.schemaReady) createJourneyTables(database);
    else if (!worldTableExists(database, "world_journeys")) { database.close(); return null; }
  } catch (error) {
    database.close();
    throw error;
  }
  return Object.freeze({ ...journeyFacts(database), close() { database.close(); } });
}
