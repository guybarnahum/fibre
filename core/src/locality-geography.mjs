// Role in Fibre: Canonical real-world locality, country-code, coordinate,
// and distance registry grounding Thread birthplaces and travel.
import localityGeographyData from "#data/world/locality-geography.json" with { type: "json" };

const COUNTRY_CODES = Object.freeze({ ...localityGeographyData.countryCodes });
const LOCALITY_COORDINATES = Object.freeze(
  Object.fromEntries(
    Object.entries(localityGeographyData.localityCoordinates).map(([place, coords]) => [
      place,
      Object.freeze({ lat: coords.lat, long: coords.long }),
    ]),
  ),
);

export function countryCodeForCountry(value) {
  const country = typeof value === "string" ? value.trim() : "";
  return COUNTRY_CODES[country] ?? null;
}

function normalized(value) {
  return typeof value === "string"
    ? value.trim().toLocaleLowerCase("en-US").replace(/,+/gu, " ").replace(/\s+/gu, " ")
    : "";
}

function entry(place, coordinates, displayName = null) {
  const slash = place.indexOf("/");
  const country = place.slice(0, slash);
  const city = place.slice(slash + 1);
  return Object.freeze({
    place,
    country,
    countryCode: countryCodeForCountry(country),
    city,
    displayName: displayName ?? `${city}, ${country}`,
    lat: coordinates.lat,
    long: coordinates.long,
  });
}

export const FIBRE_LOCALITY_GEOGRAPHY = Object.freeze(
  Object.entries(LOCALITY_COORDINATES).map(([place, coordinates]) => entry(place, coordinates)),
);

const ALIASES = new Map();
for (const place of FIBRE_LOCALITY_GEOGRAPHY) {
  ALIASES.set(normalized(place.place), place);
  ALIASES.set(normalized(place.displayName), place);
}
const byCity = new Map();
for (const place of FIBRE_LOCALITY_GEOGRAPHY) {
  const key = normalized(place.city);
  const matches = byCity.get(key) ?? [];
  matches.push(place);
  byCity.set(key, matches);
}
for (const [city, matches] of byCity) {
  if (matches.length === 1) ALIASES.set(city, matches[0]);
}
for (const [alias, place] of localityGeographyData.aliases) {
  const resolved = FIBRE_LOCALITY_GEOGRAPHY.find((candidate) => candidate.place === place);
  if (resolved) ALIASES.set(normalized(alias), resolved);
}

export function resolveLocalityGeography(value) {
  return ALIASES.get(normalized(value)) ?? null;
}

function regexEscape(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
}

const UNIQUE_CITY_MENTIONS = Object.freeze(
  [...byCity.entries()]
    .filter(([, matches]) => matches.length === 1)
    .map(([city, [place]]) => Object.freeze({
      place,
      pattern: new RegExp(
        `(^|[^\\p{L}\\p{N}])${regexEscape(city)}([^\\p{L}\\p{N}]|$)`,
        "iu",
      ),
    }))
    .sort((left, right) => right.place.city.length - left.place.city.length),
);

export function resolveMentionedLocalityGeography(value) {
  if (typeof value !== "string" || value.trim() === "") return null;
  const normalizedValue = normalized(value);
  const matches = UNIQUE_CITY_MENTIONS
    .filter(({ pattern }) => pattern.test(normalizedValue))
    .map(({ place }) => place);
  const unique = [...new Map(matches.map((place) => [place.place, place])).values()];
  return unique.length === 1 ? unique[0] : null;
}

export function resolveLocalityGeographyEvidence(values) {
  const matches = [];
  for (const value of Array.isArray(values) ? values : [values]) {
    if (typeof value !== "string" || value.trim() === "") continue;
    const exact = resolveLocalityGeography(value);
    if (exact !== null) matches.push(exact);
    const mentioned = resolveMentionedLocalityGeography(value);
    if (mentioned !== null) matches.push(mentioned);
  }
  const unique = [...new Map(matches.map((place) => [place.place, place])).values()];
  return unique.length === 1 ? unique[0] : null;
}

// Catalog positions are lookup aids, not replacements for a verified birthplace.
export function distanceKm(left, right) {
  const degrees = (value) => value * Math.PI / 180;
  const latitude = degrees(right.lat - left.lat);
  const longitude = degrees(right.long - left.long);
  const arc = Math.sin(latitude / 2) ** 2
    + Math.cos(degrees(left.lat)) * Math.cos(degrees(right.lat))
    * Math.sin(longitude / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(arc));
}

export function birthGeographyNeedsRecovery(place, recovered) {
  if (recovered === null) return false;
  if (!place || typeof place !== "object" || Array.isArray(place)
      || typeof place.country !== "string" || !place.country.trim()
      || typeof place.city !== "string" || !place.city.trim()
      || !Number.isFinite(place.lat) || !Number.isFinite(place.long)
      || Math.abs(place.lat) > 90 || Math.abs(place.long) > 180) return true;
  if (place.country !== recovered.country) return true;
  const locality = resolveLocalityGeography(`${place.country}/${place.city}`)
    ?? (typeof place.displayName === "string"
      ? resolveLocalityGeography(place.displayName) : null);
  return (locality !== null && locality.place !== recovered.place)
    || distanceKm(place, recovered) > 30;
}

export function localityCoordinates(place) {
  const resolved = resolveLocalityGeography(place);
  return resolved === null ? null : Object.freeze({ lat: resolved.lat, long: resolved.long });
}
