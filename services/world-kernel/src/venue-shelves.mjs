// Role in Fibre: What a venue keeps to read (ADR-0042 venue shelves) as a
// World fact on the place: its shelves, each one of the Library's shelf
// profiles, never guessed from what people do there. A place with shelves
// holds reading; a library shelf brings the display, the topic shelf, the
// returns cart and the modern corners; any other shelf brings its own rack.
import venueShelvesData from "#data/library/venue-shelves.json" with { type: "json" };

export const SHELF_PROFILES = Object.freeze(Object.fromEntries(Object.entries(venueShelvesData.profiles)
  .map(([id, profile]) => [id, Object.freeze({ id, where: profile.where, kinds: Object.freeze([...profile.kinds]) })])));
export const LIBRARY_SHELF = "library";

// The canonical shelves, or throws: known profiles, distinct, at least one.
export function normalizeShelves(value) {
  if (!Array.isArray(value) || value.length === 0 || value.length > Object.keys(SHELF_PROFILES).length) {
    throw new TypeError("shelves must list one or more of the Library's shelf profiles");
  }
  for (const id of value) {
    if (typeof id !== "string" || SHELF_PROFILES[id] === undefined) throw new TypeError(`unknown venue shelf ${id}`);
  }
  if (new Set(value).size !== value.length) throw new TypeError("shelves must be distinct");
  return [...value];
}

// Before every venue carries the fact: what the old reading of its
// affordances gave (a reading place keeps a library; a café adds its rack).
// Logged where used, to be retired.
function legacyShelves(affordances) {
  if (!affordances.includes("Reading")) return [];
  return affordances.includes("Coffee") ? [LIBRARY_SHELF, "cafe"] : [LIBRARY_SHELF, "fiction"];
}

// The shelves a place keeps: its own fact, or (logged) the legacy reading.
export function shelvesOf(place, { log = null } = {}) {
  if (typeof place?.physicalVenue?.ref !== "string") return [];
  const own = place.discovery?.shelves ?? place.shelves;
  if (Array.isArray(own)) return own;
  const legacy = legacyShelves(place.affordances ?? []);
  if (legacy.length > 0) log?.(JSON.stringify({ event: "venue-shelves-fallback", venueRef: place.physicalVenue.ref }));
  return legacy;
}
