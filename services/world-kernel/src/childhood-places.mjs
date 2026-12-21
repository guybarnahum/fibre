// Role in Fibre: World Kernel admission of ADR-0053 childhood home, neighbourhood,
// and recurring formative places into authoritative `world_places`,
// `thread_known_places`, `place_episode_records`, and optional ADR-0051 place marks.
// Returning to an admitted childhood place cues recall through the normal World place path.
import {
  assertId,
  assertIsoTimestamp,
  assertNonEmpty,
  assertPlainObject,
  assertStringArray,
} from "./persistence-common.mjs";
import { resolveWorldPlace } from "./live-world-geography.mjs";
import { placeEpisodeId } from "./situated-life-domain.mjs";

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

// Extract up to MAX_RECURRING_PLACES childhood places that recurred across
// episodes, excluding duplicates of the home dwelling or neighbourhood itself.
export function recurringChildhoodPlaces({ episodes = [], excludeNames = [] } = {}) {
  const excluded = new Set(excludeNames.map(normalizeKey).filter(Boolean));
  const counts = new Map();
  const display = new Map();
  for (const ep of Array.isArray(episodes) ? episodes : []) {
    const raw = boundedLabel(ep?.place ?? "", 120);
    const key = normalizeKey(raw);
    if (!key || excluded.has(key)) continue;
    counts.set(key, (counts.get(key) ?? 0) + 1);
    if (!display.has(key)) display.set(key, raw);
  }
  return Object.freeze(
    [...counts.entries()]
      .filter(([, n]) => n >= MIN_RECURRING_EPISODES)
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, MAX_RECURRING_PLACES)
      .map(([key, count]) => Object.freeze({ name: display.get(key), episodeCount: count })),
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

export function admitChildhoodPlaces({
  database,
  situatedLifeStore,
  experienceStore = null,
  threadId,
  birthPlace,
  household,
  episodes = [],
  marks = [],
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
  assertNonEmpty("childhood household.home.neighbourhood", household.home.neighbourhood);
  assertStringArray("childhood places sourceReferences", sourceReferences);
  if (sourceReferences.length === 0) throw new TypeError("sourceReferences must not be empty");
  assertIsoTimestamp("childhood places recordedAt", recordedAt);

  const { city: cityName, country: countryName } = parseBirthPlace(birthPlace);
  const city = resolveWorldPlace(database, {
    threadId,
    name: cityName,
    country: countryName,
    kind: "city",
    geography,
  });

  const neighbourhoodName = boundedLabel(household.home.neighbourhood, 120);
  const neighbourhood = resolveWorldPlace(database, {
    threadId,
    name: neighbourhoodName,
    city: cityName,
    country: countryName,
    kind: "place",
    geography,
    parentRef: city.ref,
  });

  const dwellingRaw = boundedLabel(household.home.dwelling ?? "", 120);
  const homeName = dwellingRaw && normalizeKey(dwellingRaw) !== normalizeKey(neighbourhoodName)
    ? dwellingRaw
    : `Childhood home in ${neighbourhoodName}`;
  const home = resolveWorldPlace(database, {
    threadId,
    name: homeName,
    city: cityName,
    country: countryName,
    kind: "place",
    geography,
    parentRef: neighbourhood.ref,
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
    excludeNames: [cityName, neighbourhoodName, homeName],
  });
  const recurringPlaces = [];
  for (const item of recurring) {
    const place = resolveWorldPlace(database, {
      threadId,
      name: item.name,
      city: cityName,
      country: countryName,
      kind: "place",
      geography,
      parentRef: neighbourhood.ref,
    });
    recurringPlaces.push(place);
    placeEpisodes.push(recordEpisodeIfMissing({
      situatedLifeStore,
      threadId,
      slotKey: `childhood_place:${normalizeKey(item.name)}`,
      episodeKind: "formative_presence",
      place,
      visibility: "restricted",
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

  return Object.freeze({
    city,
    neighbourhood,
    home,
    recurringPlaces: Object.freeze(recurringPlaces),
    placeEpisodes: Object.freeze(placeEpisodes),
    marks: Object.freeze(recordedMarks),
  });
}
