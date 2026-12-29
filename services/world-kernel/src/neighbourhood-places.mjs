// Role in Fibre: Shared neighbourhood common-place admission and teaching (N0,
// docs/operations/life-around-design.md). Admits `fibre.neighbourhood-places.v1`
// data records into `world_public_places` (physicalVenue, parentRef = shared
// neighbourhood, discovery.listed = false, mapPrecision = "neighbourhood") so
// neighbours share one neighbourhood geography and can meet at its common
// places through existing indexed co-presence (`listCurrentVenueSituations`).
// Provider-neutral and Cloudflare DO safe (no filesystem reads or wall-clock).
import {
  assertId,
  assertNonEmpty,
  assertPlainObject,
  canonicalJson,
  sha256,
} from "./persistence-common.mjs";
import { resolveLocalityGeography } from "#core/src/locality-geography.mjs";
import {
  admitWorldPublicPlace,
  learnWorldPublicPlace,
  resolveWorldPlace,
  setWorldPublicPlaceDiscovery,
  supersedeWorldPlace,
} from "./live-world-geography.mjs";
import { worldTableExists } from "./world-state-storage.mjs";

export const NEIGHBOURHOOD_PLACES_SCHEMA = "fibre.neighbourhood-places.v1";

// Slug convention matching `tools/world/author-neighbourhood-places.mjs`.
export function neighbourhoodSlug(text) {
  return String(text ?? "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-|-$/gu, "");
}

export function neighbourhoodVenueIdentity({ countryCode, locality, subCity = null, neighbourhood, displayName }) {
  const sub = typeof subCity === "string" && subCity.trim() !== "" ? neighbourhoodSlug(subCity) : null;
  return [
    "neighbourhood",
    neighbourhoodSlug(countryCode),
    neighbourhoodSlug(locality),
    ...(sub ? [sub] : []),
    neighbourhoodSlug(neighbourhood),
    neighbourhoodSlug(displayName),
  ].join(":");
}

function lookupCityTimeZone(database, { locality, countryCode, threadIds = [] }) {
  if (worldTableExists(database, "world_places")) {
    const cityRow = database.prepare(`
      SELECT json_extract(record_json, '$.timeZone') AS tz
      FROM world_places
      WHERE json_extract(record_json, '$.placeKind') = 'city'
        AND json_extract(record_json, '$.locality') = ? COLLATE NOCASE
        AND (? IS NULL OR json_extract(record_json, '$.countryCode') = ?)
        AND json_extract(record_json, '$.timeZone') IS NOT NULL
      LIMIT 1
    `).get(locality, countryCode ?? null, countryCode ?? null);
    if (typeof cityRow?.tz === "string" && cityRow.tz.trim() !== "") return cityRow.tz.trim();
  }
  if (worldTableExists(database, "world_public_places")) {
    const pub = database.prepare(`
      SELECT json_extract(record_json, '$.timeZone') AS tz
      FROM world_public_places
      WHERE country_code = ? AND locality = ? COLLATE NOCASE
        AND json_extract(record_json, '$.timeZone') IS NOT NULL
      LIMIT 1
    `).get(countryCode, locality);
    if (typeof pub?.tz === "string" && pub.tz.trim() !== "") return pub.tz.trim();
  }
  if (
    threadIds.length > 0
    && worldTableExists(database, "fibre_civil_registrations")
    && worldTableExists(database, "live_world_contexts")
  ) {
    for (const threadId of threadIds) {
      const ctx = database.prepare(`
        SELECT c.time_zone AS tz
        FROM fibre_civil_registrations r
        JOIN live_world_contexts c ON c.source_world_ref = r.world_ref
        WHERE r.thread_id = ? AND c.time_zone IS NOT NULL
        LIMIT 1
      `).get(threadId);
      if (typeof ctx?.tz === "string" && ctx.tz.trim() !== "") return ctx.tz.trim();
    }
  }
  return null;
}

function resolveNeighbourhoodGeography(database, { locality, country, countryCode, geography = null, threadIds = [] }) {
  if (geography !== null && geography !== undefined) {
    const tz = typeof geography.timeZone === "string" && geography.timeZone.trim() !== ""
      ? geography.timeZone.trim()
      : lookupCityTimeZone(database, {
        locality: geography.locality ?? locality,
        countryCode: geography.countryCode ?? countryCode,
        threadIds,
      });
    if (!tz) {
      throw new TypeError(`neighbourhood places require a city timeZone for ${locality}, ${country}`);
    }
    return tz === geography.timeZone ? geography : Object.freeze({ ...geography, timeZone: tz });
  }
  const known = resolveLocalityGeography(`${country}/${locality}`);
  if (known === null) {
    throw new TypeError(`neighbourhood places city geography not found for ${locality}, ${country}`);
  }
  const timeZone = known.timeZone ?? lookupCityTimeZone(database, {
    locality: known.city,
    countryCode: countryCode ?? known.countryCode,
    threadIds,
  });
  if (!timeZone) {
    throw new TypeError(`neighbourhood places require a city timeZone for ${locality}, ${country}`);
  }
  return Object.freeze({
    locality: known.city,
    country: known.country,
    countryCode: known.countryCode,
    lat: known.lat,
    long: known.long,
    timeZone,
    evidenceRef: `fibre:locality-catalog:${known.countryCode}/${known.city}`,
  });
}

function recommendationDateFor(record, recordedAt) {
  if (typeof recordedAt === "string" && /^\d{4}-\d{2}-\d{2}/u.test(recordedAt)) {
    return recordedAt.slice(0, 10);
  }
  throw new TypeError("admitNeighbourhoodCommonPlaces requires recordedAt (ISO date/timestamp)");
}

export function validateNeighbourhoodPlacesRecord(record) {
  assertPlainObject("neighbourhood places record", record);
  if (record.schema !== NEIGHBOURHOOD_PLACES_SCHEMA) {
    throw new TypeError(`neighbourhood places schema must be ${NEIGHBOURHOOD_PLACES_SCHEMA}`);
  }
  assertNonEmpty("neighbourhood places neighbourhood", record.neighbourhood);
  if (record.subCity !== undefined && record.subCity !== null) {
    assertNonEmpty("neighbourhood places subCity", record.subCity);
  }
  assertNonEmpty("neighbourhood places locality", record.locality);
  assertNonEmpty("neighbourhood places country", record.country);
  assertNonEmpty("neighbourhood places countryCode", record.countryCode);
  assertNonEmpty("neighbourhood places evidence", record.evidence);
  if (record.mapPrecision !== "neighbourhood") {
    throw new TypeError('neighbourhood places mapPrecision must be "neighbourhood"');
  }
  if (!Array.isArray(record.places) || record.places.length === 0) {
    throw new TypeError("neighbourhood places must include at least one place");
  }
  return record;
}

// Admit one `fibre.neighbourhood-places.v1` record into World SQLite:
// - shared city (`kind: "city"`), optional shared sub-city (`kind: "sub_city"`),
//   and shared neighbourhood (`kind: "neighbourhood"`, keyed by city + sub-city +
//   neighbourhood) in `world_places`
// - each common place in `world_public_places` with `physicalVenue`, `parentRef` =
//   shared neighbourhood, `mapPrecision: "neighbourhood"`, and `discovery.listed: false`
// - taught to every resident in `threadIds` via `learnWorldPublicPlace`.
export function admitNeighbourhoodCommonPlaces({
  database,
  record,
  threadIds = [],
  recordedAt = null,
  geography = null,
} = {}) {
  if (!database || typeof database.prepare !== "function") {
    throw new TypeError("admitNeighbourhoodCommonPlaces requires a World database");
  }
  validateNeighbourhoodPlacesRecord(record);
  const residents = [...new Set((Array.isArray(threadIds) ? threadIds : []).filter(Boolean))];
  for (const id of residents) assertId("neighbourhood resident threadId", id);

  const subCityName = typeof record.subCity === "string" && record.subCity.trim() !== ""
    ? record.subCity.trim()
    : null;
  const neighbourhoodName = record.neighbourhood.trim();

  const geo = resolveNeighbourhoodGeography(database, {
    locality: record.locality.trim(),
    country: record.country.trim(),
    countryCode: record.countryCode.trim(),
    geography,
    threadIds: residents,
  });

  const city = resolveWorldPlace(database, {
    threadId: residents[0] ?? null,
    name: geo.locality,
    country: geo.country,
    kind: "city",
    geography: geo,
  });
  const subCity = subCityName === null
    ? null
    : resolveWorldPlace(database, {
      threadId: residents[0] ?? null,
      name: subCityName,
      city: geo.locality,
      country: geo.country,
      kind: "sub_city",
      geography: geo,
      parentRef: city.ref,
    });
  const neighbourhood = resolveWorldPlace(database, {
    threadId: residents[0] ?? null,
    name: neighbourhoodName,
    city: geo.locality,
    subCity: subCityName,
    country: geo.country,
    kind: "neighbourhood",
    geography: geo,
    parentRef: subCity?.ref ?? city.ref,
  });

  for (const id of residents) {
    resolveWorldPlace(database, {
      threadId: id,
      name: geo.locality,
      country: geo.country,
      kind: "city",
      geography: geo,
    });
    if (subCityName !== null) {
      resolveWorldPlace(database, {
        threadId: id,
        name: subCityName,
        city: geo.locality,
        country: geo.country,
        kind: "sub_city",
        geography: geo,
        parentRef: city.ref,
      });
    }
    resolveWorldPlace(database, {
      threadId: id,
      name: neighbourhoodName,
      city: geo.locality,
      subCity: subCityName,
      country: geo.country,
      kind: "neighbourhood",
      geography: geo,
      parentRef: subCity?.ref ?? city.ref,
    });
  }

  const lastRecommendedAt = recommendationDateFor(record, recordedAt);
  const streetAddress = [neighbourhoodName, subCityName, geo.locality].filter(Boolean).join(", ");
  const commonPlaces = [];
  for (const item of record.places) {
    assertPlainObject("neighbourhood common place", item);
    const displayName = String(item.displayName ?? "").trim();
    const description = String(item.description ?? "").trim();
    assertNonEmpty("neighbourhood common place displayName", displayName);
    assertNonEmpty("neighbourhood common place description", description);
    const venueIdentity = neighbourhoodVenueIdentity({
      countryCode: geo.countryCode,
      locality: geo.locality,
      subCity: subCityName,
      neighbourhood: neighbourhoodName,
      displayName,
    });
    const evidenceRef = typeof item.evidenceRef === "string" && item.evidenceRef.trim() !== ""
      ? item.evidenceRef.trim()
      : record.evidence.trim();

    const admitted = admitWorldPublicPlace(database, {
      venueIdentity,
      displayName,
      streetAddress,
      locality: geo.locality,
      country: geo.country,
      countryCode: geo.countryCode,
      lat: geo.lat,
      long: geo.long,
      timeZone: geo.timeZone,
      evidenceRef,
      affordances: item.affordances,
      parentRef: neighbourhood.ref,
      mapPrecision: "neighbourhood",
    });

    const withDiscovery = setWorldPublicPlaceDiscovery(database, {
      placeRef: admitted.ref,
      discovery: {
        listed: false,
        description,
        lastRecommendedAt,
        openingHours: item.openingHours,
        ...(typeof item.kind === "string" && item.kind.trim() ? { kind: item.kind.trim() } : {}),
        ...(Array.isArray(item.pursuits) ? { pursuits: item.pursuits } : {}),
        ...(Array.isArray(item.programs) && item.programs.length > 0 ? { programs: item.programs } : {}),
      },
    });
    for (const id of residents) {
      learnWorldPublicPlace(database, id, withDiscovery.ref);
    }
    commonPlaces.push(withDiscovery);
  }

  return Object.freeze({
    city,
    subCity,
    neighbourhood,
    commonPlaces: Object.freeze(commonPlaces),
  });
}

// Teach a resident Thread every already-admitted common place under its shared
// neighbourhood (`world_public_places` with `parentRef === neighbourhoodRef`).
// Works inside Cloudflare DO with zero filesystem access.
export function teachAdmittedNeighbourhoodCommonPlaces(database, threadId, neighbourhoodRef) {
  assertId("neighbourhood resident threadId", threadId);
  assertId("neighbourhood placeRef", neighbourhoodRef);
  if (!worldTableExists(database, "world_public_places")) return Object.freeze([]);
  const rows = database.prepare(`
    SELECT place_ref FROM world_public_places
    WHERE json_extract(record_json, '$.parentRef') = ?
    ORDER BY place_ref LIMIT 24
  `).all(neighbourhoodRef);
  const learned = [];
  for (const row of rows) {
    learnWorldPublicPlace(database, threadId, row.place_ref);
    learned.push(row.place_ref);
  }
  return Object.freeze(learned);
}

// Rehearsal/migration helper for pre-N0 local lab copies: promotes a Thread's
// legacy per-Thread `kind: "place"` neighbourhood (parent = city, holding the
// Thread's home) to the shared `kind: "neighbourhood"` ref and reparents the
// Thread's owned children under it without deleting any prior row. A pre-N0
// lab never admitted the sub-city, so the caller passes it from the lab's
// candidate (home.subCityName or strata.subCity); without it a three-scale
// neighbourhood would get a ref its authored common places never match.
export function upgradeThreadNeighbourhoodToShared({ database, livedNowStore, threadId, subCity = null }) {
  assertId("upgrade neighbourhood threadId", threadId);
  const known = livedNowStore.listKnownPlaces(threadId, { limit: 64 });
  const byRef = new Map(known.map((place) => [place.ref, place]));

  const existingShared = known.find((place) => place.placeKind === "neighbourhood");
  if (existingShared !== undefined) {
    return Object.freeze({ neighbourhood: existingShared, upgraded: false, reparented: 0 });
  }

  // Locate a per-Thread neighbourhood: `kind: "place"` directly under a `city`
  // that holds at least one private child (e.g. the Thread's home).
  const legacyHood = known.find((place) => {
    if (place.placeKind !== "place" || !place.parentRef) return false;
    const parent = byRef.get(place.parentRef);
    if (parent?.placeKind !== "city") return false;
    return known.some((child) => child.parentRef === place.ref);
  });
  if (legacyHood === undefined || !legacyHood.locality || !legacyHood.country) {
    return Object.freeze({ neighbourhood: null, upgraded: false, reparented: 0 });
  }

  const city = byRef.get(legacyHood.parentRef);
  const geo = resolveNeighbourhoodGeography(database, {
    locality: legacyHood.locality,
    country: legacyHood.country,
    countryCode: legacyHood.countryCode ?? city?.countryCode ?? null,
    threadIds: [threadId],
  });
  const subCityName = typeof subCity === "string" && subCity.trim() !== ""
    && subCity.trim().toLowerCase() !== legacyHood.displayName.trim().toLowerCase()
    && subCity.trim().toLowerCase() !== geo.locality.trim().toLowerCase()
    ? subCity.trim() : null;
  const sharedSubCity = subCityName === null ? null : resolveWorldPlace(database, {
    threadId,
    name: subCityName,
    city: geo.locality,
    country: geo.country,
    kind: "sub_city",
    geography: geo,
    parentRef: city.ref,
  });
  const shared = resolveWorldPlace(database, {
    threadId,
    name: legacyHood.displayName,
    city: geo.locality,
    subCity: subCityName,
    country: geo.country,
    kind: "neighbourhood",
    geography: geo,
    parentRef: sharedSubCity?.ref ?? city.ref,
  });

  let reparented = 0;
  for (const child of known) {
    if (child.placeKind !== "place" || child.ownerThreadId !== threadId) continue;
    if (child.parentRef !== legacyHood.ref) continue;
    resolveWorldPlace(database, {
      threadId,
      name: child.displayName,
      city: child.locality,
      country: child.country,
      kind: "place",
      geography: geo,
      parentRef: shared.ref,
      scale: child.scale ?? null,
    });
    reparented += 1;
  }
  supersedeWorldPlace(database, legacyHood.ref, shared.ref);

  return Object.freeze({
    neighbourhood: shared,
    upgraded: true,
    reparented,
    digest: sha256(canonicalJson({ threadId, from: legacyHood.ref, to: shared.ref })),
  });
}
