// Role in Fibre: how much life this Thread has lived out in the world lately,
// by its own Body's measure: what its exploration urge, the pull outward, is
// eased by (Constitution, Article XIV: the catch, not the search; exploration
// and caution design, E4c). Each experience it lived away from its own home
// (a public place, or someone else's home) counts by how much it moved its
// Body, its felt intensity, fading at the novelty half-life its inherited
// exploration persistence sets. Whether it was new, or a first, does not
// enter: that is where to look, never the value. Life at home eases other
// urges (closeness, shelter), never this one, so a warm home never holds the
// pull outward back.
//
// Key invariants (for humans & AI):
//   - Only the Thread's own lived record (experiences, by situation) and
//     World facts about places (whether a place is a public venue, and whose).
//   - Reads: one stays read (indexed), the lived experiences (covering index,
//     read-cached), one place lookup per distinct place in the window.
import { bodyLevel, HOUR_MS } from "#core/src/body-level.mjs";
import { noveltyFrom } from "#core/src/learning-level.mjs";
import { cachedPlaceOut, cachedRecentPlaceStays } from "./body-read-cache.mjs";

const WINDOW_HOURS = 72;
// An experience whose Body was not read counts as one noticed in passing.
const UNREAD_INTENSITY = 0.2;

// Out in the world: a public venue, or a private place that is someone else's.
const outInTheWorld = (place, threadId) => place !== null
  && ((place.physicalVenue ?? null) !== null || (place.ownerThreadId != null && place.ownerThreadId !== threadId));

// The last hours only, for a fresh lift (what is told), at this half-life.
const FRESH_HALF_LIFE_HOURS = 3;

// The exploration level the Body reads (0..1), or undefined where the World
// cannot tell where it has been; with `fresh`, the same life lived over the
// last hours only.
export function livedOutLevel(input) {
  return livedOut(input)?.level;
}
export function livedOut({ experienceStore, livedNowStore, threadId, at, persistence = 0, readCache = null }) {
  if (typeof livedNowStore?.listRecentPlaceStays !== "function" || typeof experienceStore?.listLivedExperiences !== "function") return undefined;
  const since = new Date(Date.parse(at) - WINDOW_HOURS * HOUR_MS).toISOString();
  const stays = cachedRecentPlaceStays(livedNowStore, threadId, { since, before: at, limit: 96 }, readCache);
  const out = new Map();
  for (const ref of new Set(stays.map((stay) => stay.placeRef))) {
    out.set(ref, cachedPlaceOut(threadId, ref, () =>
      outInTheWorld(livedNowStore.getWorldPlace?.(threadId, ref, { required: false }) ?? null, threadId), readCache));
  }
  const where = new Map(stays.flatMap((stay) => stay.situationIds.map((id) => [id, stay.placeRef])));
  const events = experienceStore.listLivedExperiences(threadId, { since, until: at, limit: 192 })
    .filter((item) => out.get(where.get(item.situationId)) === true)
    .map((item) => ({ at: item.occurredAt, size: item.feltIntensity ?? UNREAD_INTENSITY }));
  return Object.freeze({ level: noveltyFrom({ at, events, persistence }),
    fresh: round6(bodyLevel({ at, events, bound: { saturate: 1 }, halfLife: FRESH_HALF_LIFE_HOURS * HOUR_MS }).level) });
}
const round6 = (value) => Math.round(value * 1e6) / 1e6;
