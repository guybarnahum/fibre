// Role in Fibre: World Kernel admission of ADR-0053 childhood home, neighbourhood,
// and recurring formative places into authoritative `world_places`,
// `thread_known_places`, `place_episode_records`, optional ADR-0051 place marks,
// and the new life epoch's starting CurrentSituation at the admitted home.
// Returning to an admitted childhood place cues recall through the normal World place path.
import { resolveLocalityGeography } from "#core/src/locality-geography.mjs";
import { MOVE_MS } from "./place-containment.mjs";
import {
  assertId,
  assertIsoTimestamp,
  assertNonEmpty,
  assertPlainObject,
  assertStringArray,
} from "./persistence-common.mjs";
import { resolveWorldPlace } from "./live-world-geography.mjs";
import {
  admitNeighbourhoodCommonPlaces,
  teachAdmittedNeighbourhoodCommonPlaces,
} from "./neighbourhood-places.mjs";
import { placeEpisodeId } from "./situated-life-domain.mjs";
import { livedPlanId, livedSituationId } from "./lived-now.mjs";
import { nextLivedBoundary } from "./lived-now-boundary.mjs";
import { worldTableExists } from "./world-state-storage.mjs";

const MAX_RECURRING_PLACES = 4;
const MIN_RECURRING_EPISODES = 2;

const normalizeKey = (value) => String(value ?? "").trim().replace(/\s+/gu, " ").toLowerCase();
const boundedLabel = (value, max = 140) => {
  const clean = String(value ?? "").trim().replace(/\s+/gu, " ");
  if (!clean) return "";
  return clean.length <= max ? clean : `${clean.slice(0, max - 1).trimEnd()}…`;
};

function parseBirthPlace(birthPlace) {
  if (typeof birthPlace === "string" && birthPlace.trim() !== "") {
    const parts = birthPlace.split(",").map((p) => p.trim()).filter(Boolean);
    if (parts.length >= 2) {
      return { city: parts.at(-2), country: parts.at(-1) };
    }
    return { city: parts[0], country: null };
  }
  if (birthPlace && typeof birthPlace === "object") {
    const city = typeof birthPlace.city === "string" ? birthPlace.city.trim()
      : typeof birthPlace.locality === "string" ? birthPlace.locality.trim() : null;
    const country = typeof birthPlace.country === "string" ? birthPlace.country.trim() : null;
    if (city) return { city, country };
  }
  throw new TypeError("birthPlace must specify a city");
}

// Condense descriptive neighbourhood prose (e.g. "A long-established Addis Ababa
// family in Akaki Kality, near minibus routes...") into a crisp place label
// ("Akaki Kality"), while leaving short named places ("Piassa") untouched.
export function conciseNeighbourhoodName(rawNeighbourhood, cityName = "") {
  const clean = String(rawNeighbourhood ?? "").trim().replace(/\s+/gu, " ");
  if (!clean) return "";
  const isProseSentence = clean.length > 42
    || /[.]/u.test(clean)
    || /^(?:a|an|the)\s+/iu.test(clean);
  if (!isProseSentence) return boundedLabel(clean, 60);

  const cityKey = normalizeKey(cityName);
  const notCity = (candidate) => {
    const trimmed = String(candidate ?? "").trim().replace(/[.,;:]+$/u, "");
    if (!trimmed) return null;
    if (cityKey && normalizeKey(trimmed) === cityKey) return null;
    if (/^(?:a|an|the|near|with|among|within|on|by|from|central|northern|southern|eastern|western)$/iu.test(trimmed)) {
      return null;
    }
    return trimmed;
  };

  // "near Kazanchis in Kirkos" -> "Kazanchis, Kirkos"
  const nearInMatch = /\bnear\s+([A-Z][\p{L}'’-]*(?:\s+[A-Z][\p{L}'’-]*){0,2})\s+in\s+([A-Z][\p{L}'’-]*(?:\s+[A-Z][\p{L}'’-]*){0,2})\b/u.exec(clean);
  if (nearInMatch) {
    const a = notCity(nearInMatch[1]);
    const b = notCity(nearInMatch[2]);
    if (a && b && normalizeKey(a) !== normalizeKey(b)) return boundedLabel(`${a}, ${b}`, 60);
    if (b) return boundedLabel(b, 60);
  }

  // "in Akaki Kality" / "of Kirkos" (skipping city name itself)
  for (const match of clean.matchAll(/\b(?:in|of)\s+([A-Z][\p{L}'’-]*(?:\s+[A-Z][\p{L}'’-]*){0,2})\b/gu)) {
    const candidate = notCity(match[1]);
    if (candidate) return boundedLabel(candidate, 60);
  }

  // "Gulele neighbourhood" / "Lideta quarter"
  const beforeKind = /\b([A-Z][\p{L}'’-]*(?:\s+[A-Z][\p{L}'’-]*){0,2})\s+(?:neighbourhood|neighborhood|quarter|district|sub-city|kebele|ward)\b/u.exec(clean);
  if (beforeKind) {
    const candidate = notCity(beforeKind[1]);
    if (candidate) return boundedLabel(candidate, 60);
  }

  // Fallback: leading clause before comma/preposition, capped cleanly.
  const lead = clean.split(/[,;.]|\s+(?:near|with|among|within|on)\s+/iu)[0].trim();
  return boundedLabel(lead || clean, 56);
}

// Condense long dwelling descriptions ("The family rents a modest two-room
// compound house with...") into a clean home label ("Home in Akaki Kality" or
// "Home flat in Kirkos") while keeping concise place labels untouched.
export function conciseHomeName(rawDwelling, neighbourhoodName) {
  const clean = String(rawDwelling ?? "").trim().replace(/\s+/gu, " ");
  const hood = boundedLabel(neighbourhoodName ?? "", 60);
  const isProse = !clean
    || clean.length > 56
    || /[.]/u.test(clean)
    || /\b(?:rents?|owns?|lives?|share|sharing|cook|cooking|corrugated|latrine|intermittent)\b/iu.test(clean);
  if (!isProse && normalizeKey(clean) !== normalizeKey(hood)) {
    return boundedLabel(clean, 60);
  }
  const noun = /\b(?:condominium|flat|apartment)\b/iu.test(clean)
    ? "Home flat"
    : "Home";
  return hood ? boundedLabel(`${noun} in ${hood}`, 60) : noun;
}

const GENERIC_HOME_ECHO_RE = /^(?:the\s+)?(?:(?:family(?:'s|’s)?|grandparents(?:'|’)?|childhood|rented|our)\s+)?(?:(?:two|three|one|small|modest|shared|old|ageing)(?:-?(?:room|bedroom))?\s+)?(?:rented\s+)?(?:[\p{L}'’-]+\s+)?(?:home|compound(?:\s+house|\s+rooms?)?|house|flat|apartment|rooms?)(?:\s+(?:in|near)\s+.+)?$/iu;

const OUTSIDE_HOME_RE = /\b(?:outside|behind|across|beside|opposite|next\s+to|down\s+the\s+lane|away\s+from)\b|\bnear\s+(?:the\s+)?(?:[\p{L}'’-]+\s+)?(?:family|household|compound|home|flat|house|condominium)\b/iu;
const OTHER_OWNER_RE = /\b(?:neighbou?r(?:'s|’s)?|uncle(?:'s|’s)?|aunt(?:'s|’s)?|friend(?:'s|’s)?|boss(?:'s|’s)?|teacher(?:'s|’s)?)\b/iu;
const POSSESSIVE_RE = /\b([a-z][\p{L}'’-]*)(?:'s|’s)\b/giu;
const HOME_ANCHOR_RE = /\b(?:family(?:'s|’s)?\s+(?:home|compound|flat|house)|grandparents(?:'|’)?\s+(?:home|compound|flat|house|rooms?)|our\s+(?:home|compound|flat|house)|household|condominium|compound)\b/iu;
const HOME_SUBSPACE_RE = /\b(?:cooking\s+(?:yard|area|corner)|sitting\s+room|living\s+room|shared\s+room|front\s+step|compound\s+gate|courtyard|yard|kitchen|balcony|veranda|porch|bedroom|doorstep|terrace|hallway|stairwell|corridor|table|gate|roof)\b/iu;

function hasExternalPossessive(text) {
  for (const match of text.matchAll(POSSESSIVE_RE)) {
    const owner = match[1].toLowerCase();
    if (owner !== "family" && owner !== "grandparent" && owner !== "grandparents") {
      return true;
    }
  }
  return false;
}

// Whether a recurring childhood place is an attached sub-space of the Thread's
// own home (e.g. "the shared cooking yard at the family home in Kirkos",
// "the sitting room of the family flat in Kirkos") rather than a separate
// neighbourhood venue. Admitted as a child of `home.ref` so `homeOf()` treats
// being there as home without attesting a second private place.
export function isHomeSubspace(rawName) {
  const clean = String(rawName ?? "").trim().replace(/\s+/gu, " ");
  if (!clean) return false;
  if (/\band\b/iu.test(clean)) return false;
  if (OUTSIDE_HOME_RE.test(clean) || OTHER_OWNER_RE.test(clean) || hasExternalPossessive(clean)) {
    return false;
  }
  return HOME_ANCHOR_RE.test(clean) && HOME_SUBSPACE_RE.test(clean);
}

// Prefer Birth Center's structured short labels (`subCityName`, `neighbourhoodName`,
// `shortLabel`); fall back to prose extraction only for older v4 candidates.
export function resolveChildhoodHomeLabels(home, cityName = "", strata = null) {
  const explicitHood = boundedLabel(home?.neighbourhoodName ?? "", 60);
  const neighbourhoodName = explicitHood || conciseNeighbourhoodName(home?.neighbourhood ?? "", cityName);
  const rawSubCity = boundedLabel(home?.subCityName ?? strata?.subCity ?? "", 60);
  const subCityName = rawSubCity
    && normalizeKey(rawSubCity) !== normalizeKey(neighbourhoodName)
    && normalizeKey(rawSubCity) !== normalizeKey(cityName)
    ? rawSubCity
    : null;
  const explicitHome = boundedLabel(home?.shortLabel ?? "", 60);
  const homeName = explicitHome || conciseHomeName(home?.dwelling ?? "", neighbourhoodName);
  return Object.freeze({ subCityName, neighbourhoodName, homeName });
}

// Extract up to MAX_RECURRING_PLACES childhood places that recurred across
// episodes, excluding duplicates or generic echoes of the home/neighbourhood.
// Prefers explicit `episode.atHome` (`boolean`) when Birth Center supplies it;
// falls back to `isHomeSubspace` only for older lab copies without `atHome`.
export function recurringChildhoodPlaces({ episodes = [], excludeNames = [] } = {}) {
  const excluded = new Set(excludeNames.map(normalizeKey).filter(Boolean));
  const counts = new Map();
  const display = new Map();
  const atHomeFlags = new Map();
  for (const ep of Array.isArray(episodes) ? episodes : []) {
    const raw = boundedLabel(ep?.place ?? "", 120);
    const key = normalizeKey(raw);
    if (!key || excluded.has(key)) continue;
    const explicitAtHome = typeof ep?.atHome === "boolean" ? ep.atHome : null;
    if (explicitAtHome !== false && !isHomeSubspace(raw) && !hasExternalPossessive(raw) && !OTHER_OWNER_RE.test(raw) && GENERIC_HOME_ECHO_RE.test(raw)) {
      continue;
    }
    counts.set(key, (counts.get(key) ?? 0) + 1);
    if (!display.has(key)) display.set(key, raw);
    if (explicitAtHome !== null) {
      const state = atHomeFlags.get(key) ?? { sawTrue: false, sawFalse: false };
      if (explicitAtHome) state.sawTrue = true;
      else state.sawFalse = true;
      atHomeFlags.set(key, state);
    }
  }
  return Object.freeze(
    [...counts.entries()]
      .filter(([, n]) => n >= MIN_RECURRING_EPISODES)
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, MAX_RECURRING_PLACES)
      .map(([key, count]) => {
        const name = display.get(key);
        const flag = atHomeFlags.get(key);
        const partOfHome = flag !== undefined
          ? (flag.sawTrue && !flag.sawFalse)
          : isHomeSubspace(name);
        return Object.freeze({ name, episodeCount: count, partOfHome });
      }),
  );
}

function recordEpisodeIfMissing({
  situatedLifeStore,
  threadId,
  slotKey,
  episodeKind,
  place,
  visibility,
  sourceReferences,
  startAt,
  endAt,
  recordedAt,
}) {
  const episodeId = placeEpisodeId({ threadId, slotKey, placeId: place.ref });
  const existing = situatedLifeStore.placeEpisodeHistory(threadId, episodeId, { required: false });
  if (existing.length > 0) return existing.at(-1);
  return situatedLifeStore.recordPlaceEpisode({
    episodeId,
    revision: 1,
    threadId,
    episodeKind,
    place: {
      placeId: place.ref,
      displayName: place.displayName,
      countryCode: place.countryCode ?? null,
      region: place.country ?? null,
      locality: place.locality ?? null,
      precision: "locality",
    },
    startAt,
    endAt,
    sourceReferences,
    visibility,
    status: "current",
    provenance: "genesis_created",
    recordedAt,
  });
}

function lookupLocalityTimeZone(database, { threadId = null, locality, countryCode } = {}) {
  if (!database || typeof database.prepare !== "function") return null;
  if (locality && worldTableExists(database, "world_places")) {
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
  if (locality && countryCode && worldTableExists(database, "world_public_places")) {
    const pub = database.prepare(`
      SELECT json_extract(record_json, '$.timeZone') AS tz
      FROM world_public_places
      WHERE country_code=? AND locality=? COLLATE NOCASE
        AND json_extract(record_json, '$.timeZone') IS NOT NULL
      LIMIT 1
    `).get(countryCode, locality);
    if (typeof pub?.tz === "string" && pub.tz.trim() !== "") return pub.tz.trim();
  }
  if (
    threadId
    && worldTableExists(database, "fibre_civil_registrations")
    && worldTableExists(database, "live_world_contexts")
  ) {
    const ctx = database.prepare(`
      SELECT c.time_zone AS tz
      FROM fibre_civil_registrations r
      JOIN live_world_contexts c ON c.source_world_ref=r.world_ref
      WHERE r.thread_id=? AND c.time_zone IS NOT NULL
      LIMIT 1
    `).get(threadId);
    if (typeof ctx?.tz === "string" && ctx.tz.trim() !== "") return ctx.tz.trim();
  }
  return null;
}

// Resolve canonical city geography (countryCode, centroid, IANA time zone) so
// admitted childhood places connect to local public venues and civil time.
export function resolveChildhoodCityGeography(
  database,
  { threadId = null, cityName, countryName, geography = null } = {},
) {
  if (geography !== null && geography !== undefined) return geography;
  if (!cityName || !countryName) return null;
  const known = resolveLocalityGeography(`${countryName}/${cityName}`);
  if (known === null) return null;
  const timeZone = known.timeZone
    ?? lookupLocalityTimeZone(database, { threadId, locality: known.city, countryCode: known.countryCode });
  return Object.freeze({
    locality: known.city,
    country: known.country,
    countryCode: known.countryCode,
    lat: known.lat,
    long: known.long,
    timeZone: timeZone ?? null,
    evidenceRef: `fibre:locality-catalog:${known.countryCode}/${known.city}`,
  });
}

// Hydrate any unlocated `world_places` known to a Thread (e.g. a pre-fix lab
// copy where childhood places were admitted with `countryCode: null`).
export function hydrateUnlocatedChildhoodPlaces(database, livedNowStore, threadId) {
  assertId("hydrate places threadId", threadId);
  const known = livedNowStore.listKnownPlaces(threadId, { limit: 64 });
  let updated = 0;
  for (const place of known) {
    if (place.authority !== "world-place-v1") continue;
    if (place.countryCode !== null && place.timeZone !== null) continue;
    if (!place.locality || !place.country) continue;
    const geo = resolveChildhoodCityGeography(database, {
      threadId,
      cityName: place.locality,
      countryName: place.country,
    });
    if (geo === null) continue;
    const name = place.placeKind === "city" ? place.locality : place.displayName;
    const next = resolveWorldPlace(database, {
      threadId,
      name,
      city: place.placeKind === "city" ? null : place.locality,
      subCity: place.subCity ?? null,
      country: place.country,
      kind: place.placeKind,
      geography: geo,
      parentRef: place.parentRef ?? null,
      scale: place.scale ?? null,
    });
    if (next.countryCode !== place.countryCode || next.timeZone !== place.timeZone) {
      updated += 1;
    }
  }
  return updated;
}

export function admitChildhoodPlaces({
  database,
  situatedLifeStore,
  experienceStore = null,
  threadId,
  birthPlace,
  household,
  episodes = [],
  marks = [],
  neighbourhoodPlaces = null,
  sourceReferences,
  startAt = null,
  endAt = null,
  recordedAt,
  geography = null,
} = {}) {
  if (!database || typeof database.prepare !== "function") {
    throw new TypeError("admitChildhoodPlaces requires a World database");
  }
  if (!situatedLifeStore || typeof situatedLifeStore.recordPlaceEpisode !== "function") {
    throw new TypeError("admitChildhoodPlaces requires situatedLifeStore");
  }
  assertId("childhood places threadId", threadId);
  assertPlainObject("childhood household", household);
  assertPlainObject("childhood household.home", household.home);
  const hasNeighbourhood = (typeof household.home.neighbourhoodName === "string" && household.home.neighbourhoodName.trim() !== "")
    || (typeof household.home.neighbourhood === "string" && household.home.neighbourhood.trim() !== "");
  if (!hasNeighbourhood) {
    assertNonEmpty("childhood household.home.neighbourhood", household.home.neighbourhood);
  }
  assertStringArray("childhood places sourceReferences", sourceReferences);
  if (sourceReferences.length === 0) throw new TypeError("sourceReferences must not be empty");
  assertIsoTimestamp("childhood places recordedAt", recordedAt);

  const { city: cityName, country: countryName } = parseBirthPlace(birthPlace);
  const resolvedGeography = resolveChildhoodCityGeography(database, {
    threadId,
    cityName,
    countryName,
    geography,
  });
  const city = resolveWorldPlace(database, {
    threadId,
    name: cityName,
    country: countryName,
    kind: "city",
    geography: resolvedGeography,
  });

  const { subCityName, neighbourhoodName, homeName } = resolveChildhoodHomeLabels(
    household.home,
    cityName,
    household.strata ?? null,
  );
  const subCity = subCityName
    ? resolveWorldPlace(database, {
      threadId,
      name: subCityName,
      city: cityName,
      country: countryName,
      kind: "sub_city",
      geography: resolvedGeography,
      parentRef: city.ref,
    })
    : null;
  const neighbourhood = resolveWorldPlace(database, {
    threadId,
    name: neighbourhoodName,
    city: cityName,
    subCity: subCityName,
    country: countryName,
    kind: "neighbourhood",
    geography: resolvedGeography,
    parentRef: subCity?.ref ?? city.ref,
  });

  const homeScale = typeof household.home.scale === "string" && Object.hasOwn(MOVE_MS, household.home.scale)
    ? household.home.scale
    : null;
  const home = resolveWorldPlace(database, {
    threadId,
    name: homeName,
    city: cityName,
    country: countryName,
    kind: "place",
    geography: resolvedGeography,
    parentRef: neighbourhood.ref,
    scale: homeScale,
  });

  const placeEpisodes = [];
  placeEpisodes.push(recordEpisodeIfMissing({
    situatedLifeStore,
    threadId,
    slotKey: "childhood_neighbourhood",
    episodeKind: "residence",
    place: neighbourhood,
    visibility: "restricted",
    sourceReferences,
    startAt,
    endAt,
    recordedAt,
  }));
  placeEpisodes.push(recordEpisodeIfMissing({
    situatedLifeStore,
    threadId,
    slotKey: "childhood_home",
    episodeKind: "residence",
    place: home,
    visibility: "private",
    sourceReferences,
    startAt,
    endAt,
    recordedAt,
  }));

  const recurring = recurringChildhoodPlaces({
    episodes,
    excludeNames: [
      cityName,
      ...(subCityName ? [subCityName, `${subCityName}, ${cityName}`] : []),
      neighbourhoodName,
      `${neighbourhoodName}, ${cityName}`,
      homeName,
    ],
  });
  const recurringPlaces = [];
  for (const item of recurring) {
    const place = resolveWorldPlace(database, {
      threadId,
      name: item.name,
      city: cityName,
      country: countryName,
      kind: "place",
      geography: resolvedGeography,
      parentRef: item.partOfHome ? home.ref : neighbourhood.ref,
    });
    recurringPlaces.push(place);
    placeEpisodes.push(recordEpisodeIfMissing({
      situatedLifeStore,
      threadId,
      slotKey: `childhood_place:${normalizeKey(item.name)}`,
      episodeKind: "formative_presence",
      place,
      visibility: item.partOfHome ? "private" : "restricted",
      sourceReferences,
      startAt,
      endAt,
      recordedAt,
    }));
  }

  // Optional lasting childhood marks on admitted childhood places (ADR-0051).
  const recordedMarks = [];
  if (experienceStore && typeof experienceStore.recordPlaceMark === "function" && Array.isArray(marks)) {
    const byKey = new Map([
      ["home", home.ref],
      ["neighbourhood", neighbourhood.ref],
      [normalizeKey(home.displayName), home.ref],
      [normalizeKey(neighbourhood.displayName), neighbourhood.ref],
      ...recurringPlaces.map((p) => [normalizeKey(p.displayName), p.ref]),
    ]);
    for (const entry of marks) {
      const targetRef = typeof entry?.placeRef === "string" && entry.placeRef.startsWith("wpl_")
        ? entry.placeRef
        : byKey.get(normalizeKey(entry?.place ?? "home")) ?? home.ref;
      const text = boundedLabel(entry?.mark ?? "", 200);
      if (!text) continue;
      recordedMarks.push(experienceStore.recordPlaceMark({
        placeRef: targetRef,
        mark: text,
        lasts: entry?.lasts ?? "weeks",
        leftAt: entry?.leftAt ?? recordedAt,
        sourceRef: entry?.sourceRef ?? sourceReferences[0],
      }));
    }
  }

  // Admit supplied neighbourhood common places (if provided) and teach this
  // resident every admitted common place under its shared neighbourhood (N0).
  const commonPlaces = [];
  if (neighbourhoodPlaces !== null && neighbourhoodPlaces !== undefined) {
    const records = Array.isArray(neighbourhoodPlaces) ? neighbourhoodPlaces : [neighbourhoodPlaces];
    for (const record of records) {
      if (!record || typeof record !== "object") continue;
      if (normalizeKey(record.neighbourhood) !== normalizeKey(neighbourhood.displayName)) continue;
      if (normalizeKey(record.locality) !== normalizeKey(city.locality ?? cityName)) continue;
      const recordSubCity = typeof record.subCity === "string" ? record.subCity.trim() : "";
      if (normalizeKey(recordSubCity) !== normalizeKey(subCityName ?? "")) continue;
      const admittedCommon = admitNeighbourhoodCommonPlaces({
        database,
        record,
        threadIds: [threadId],
        recordedAt,
        geography: resolvedGeography,
      });
      commonPlaces.push(...admittedCommon.commonPlaces);
    }
  }
  const learnedCommonPlaceRefs = teachAdmittedNeighbourhoodCommonPlaces(database, threadId, neighbourhood.ref);

  return Object.freeze({
    city,
    subCity,
    neighbourhood,
    home,
    recurringPlaces: Object.freeze(recurringPlaces),
    commonPlaces: Object.freeze(commonPlaces),
    learnedCommonPlaceRefs,
    placeEpisodes: Object.freeze(placeEpisodes),
    marks: Object.freeze(recordedMarks),
  });
}

function ensurePrivateHomeAttestation({ livedNowStore, threadId, homePlaceRef, anchorEventId }) {
  if (typeof livedNowStore.admitPrivatePlace !== "function") return;
  if (livedNowStore.getPrivatePlace?.(threadId, homePlaceRef) !== null) return;
  const homePlace = livedNowStore.getWorldPlace?.(threadId, homePlaceRef, { required: false }) ?? null;
  if (
    homePlace === null
    || !homePlace.locality
    || !homePlace.country
    || !homePlace.countryCode
    || !homePlace.timeZone
  ) {
    return;
  }
  livedNowStore.admitPrivatePlace({
    threadId,
    placeRef: homePlaceRef,
    specificPlace: homePlace.displayName,
    streetAddress: null,
    locality: homePlace.locality,
    country: homePlace.country,
    countryCode: homePlace.countryCode,
    lat: null,
    long: null,
    timeZone: homePlace.timeZone,
    evidenceRef: anchorEventId,
    publicGranularity: "city",
  });
}

// Establish a re-gen'd Thread's first authoritative CurrentSituation of its new
// life epoch at its admitted home, strictly append-only through LivedNowStore
// (recordPlan -> enactCurrentSituation -> scheduleNextLivedBoundary). Leaves all
// pre-epoch situations intact while advancing the frontier and wake queue so
// Day 1 Flight Plan cognition starts from the new v4 home rather than a
// retracted pre-epoch place episode. Idempotent across repeat admissions.
export function establishReGenesisStartingSituation({
  livedNowStore,
  database = null,
  threadId,
  homePlaceRef,
  anchorEventId,
  startAt,
  earliestEpochAt = startAt,
  horizonMs = 60_000,
} = {}) {
  if (!livedNowStore || typeof livedNowStore.recordPlan !== "function"
    || typeof livedNowStore.enactCurrentSituation !== "function") {
    throw new TypeError("establishReGenesisStartingSituation requires livedNowStore");
  }
  assertId("re-genesis starting situation threadId", threadId);
  assertId("re-genesis starting situation homePlaceRef", homePlaceRef);
  assertId("re-genesis starting situation anchorEventId", anchorEventId);
  assertIsoTimestamp("re-genesis starting situation startAt", startAt);
  assertIsoTimestamp("re-genesis starting situation earliestEpochAt", earliestEpochAt);
  if (!Number.isSafeInteger(horizonMs) || horizonMs < 1_000 || horizonMs > 3_600_000) {
    throw new TypeError("re-genesis starting situation horizonMs must be 1000-3600000");
  }

  if (database !== null) {
    hydrateUnlocatedChildhoodPlaces(database, livedNowStore, threadId);
  }

  const current = livedNowStore.getCurrentSituation(threadId);
  if (current !== null && Date.parse(current.establishedAt) >= Date.parse(earliestEpochAt)) {
    if (current.phase === "at_place" && current.location?.placeRef === homePlaceRef) {
      ensurePrivateHomeAttestation({ livedNowStore, threadId, homePlaceRef, anchorEventId });
    }
    const boundary = livedNowStore.inspectLivedBoundary?.(threadId) ?? null;
    if (boundary?.situationId !== current.situationId || boundary.dueAt === null) {
      const dueAt = nextLivedBoundary(livedNowStore, current);
      if (dueAt !== null) {
        livedNowStore.scheduleNextLivedBoundary({
          threadId,
          situationId: current.situationId,
          dueAt,
        });
      }
    }
    return Object.freeze({
      planId: current.sourcePlanRefs[0] ?? null,
      situationId: current.situationId,
      placeRef: current.location?.kind === "place" ? current.location.placeRef : null,
      establishedAt: current.establishedAt,
      nextBoundaryDueAt: livedNowStore.inspectLivedBoundary?.(threadId)?.dueAt ?? null,
      created: false,
    });
  }

  const horizonEnd = new Date(Date.parse(startAt) + horizonMs).toISOString();
  const sourceReferences = [...new Set([anchorEventId, homePlaceRef])];
  const planId = livedPlanId({
    kind: "pilot_re_genesis_v4",
    threadId,
    startAt,
    homePlaceRef,
  });
  const plan = livedNowStore.recordPlan({
    planId,
    kind: "personal",
    subjectThreadId: threadId,
    owner: { partyId: threadId, kind: "thread" },
    authoredAt: startAt,
    horizonStart: startAt,
    horizonEnd,
    stops: [{
      startAt,
      endAt: horizonEnd,
      physicalPlaceRef: homePlaceRef,
      mediatedContext: null,
      activity: "At home, beginning the day.",
      outwardActivity: "at home",
      wakefulness: "awake",
      purpose: "Beginning the day from home.",
      companionRefs: [],
      travelFromPrevious: null,
    }],
    sourceReferences,
    cognition: {
      provider: "fibre-birth-center-v4",
      modelId: "pilot_re_genesis",
      providerRequestId: null,
    },
  });

  const situationId = livedSituationId({
    kind: "pilot_re_genesis_v4",
    threadId,
    at: startAt,
    governingPlanRef: plan.planId,
  });
  const situation = livedNowStore.enactCurrentSituation({
    threadId,
    situationId,
    establishedAt: startAt,
    observation: {
      phase: "at_place",
      location: { kind: "place", placeRef: homePlaceRef },
      mediatedContext: null,
      activity: "At home, beginning the day.",
      outwardActivity: "at home",
      wakefulness: "awake",
      reason: "Beginning the day from home.",
      participantRefs: [],
      evidenceRefs: sourceReferences,
    },
  });

  ensurePrivateHomeAttestation({ livedNowStore, threadId, homePlaceRef, anchorEventId });

  const dueAt = nextLivedBoundary(livedNowStore, situation);
  if (dueAt !== null) {
    livedNowStore.scheduleNextLivedBoundary({
      threadId,
      situationId: situation.situationId,
      dueAt,
    });
  }

  return Object.freeze({
    planId: plan.planId,
    situationId: situation.situationId,
    placeRef: homePlaceRef,
    establishedAt: situation.establishedAt,
    nextBoundaryDueAt: dueAt,
    created: true,
  });
}
