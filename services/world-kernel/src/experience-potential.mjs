// Role in Fibre: where life tends to happen for this Thread (exploration-
// and-caution design, E4c). Like fishing: the fish are meaningful
// experiences, not new things; new places, people not yet met, something on
// are where one looks for fish, because there might be some there. For each
// place it could go: how much its own stays there have given it to live,
// each experience counted by how much it moved its Body (its felt
// intensity), with what the World knows of the place (where to look, by
// flavour: what it could bring, E4) as the prior that a place with few stays
// is judged by. Old stays and old experiences fade at the half-life of its
// inherited exploration persistence: a spot gone quiet stops pulling, one
// where life comes again pulls again. An old place full of life is good.
//
// Key invariants (for humans & AI):
//   - The catch is the Thread's own lived experience at the place (noticed
//     occasions, talk, arrivals), by its Body's own measure; never whether
//     it was new or a first (that is where to look, the prior's).
//   - Reads: one stays read and one covering-index read of what it lived.
//   - The Body feels it (places-felt.mjs); nothing here sends a Thread anywhere.
import { HOUR_MS, inheritedHalfLife } from "#core/src/body-level.mjs";
import { cachedExperienceStore, cachedRecentPlaceStays } from "./body-read-cache.mjs";

const FLAVOURS = Object.freeze(["places", "people", "ideas", "making"]);
const WINDOW_HOURS = 168;
const HALF_LIFE_HOURS = 72;
// An experience whose Body was not read counts as one noticed in passing.
const UNREAD_INTENSITY = 0.2;
// The prior: as much as one stay's worth of belief, by what the World knows.
const PRIOR_WEIGHT = 1;
const PRIOR = Object.freeze({ fresh: 0.6, alive: 0.3, quiet: 0.05 });
const FRESH = Object.freeze({ places: ["never_been"], people: ["people_not_met"], ideas: ["on_today"], making: ["not_done"] });
const ALIVE = Object.freeze({ places: [], people: ["people_there"], ideas: ["books_not_read"], making: ["pursuits_here"] });
const round = (value) => Math.round(value * 1000) / 1000;

function priorOf(kinds) {
  return Object.fromEntries(FLAVOURS.map((flavour) => [flavour,
    FRESH[flavour].some((kind) => kinds.includes(kind)) ? PRIOR.fresh
      : ALIVE[flavour].some((kind) => kinds.includes(kind)) ? PRIOR.alive : PRIOR.quiet]));
}

// Per place ref: { places, people, ideas, making } in [0, 1] (what it has
// lived there, plus where to look by flavour), and how many (faded) stays it
// is learned from.
export function experiencePotentialAt({ threadId, livedNowStore, experienceStore, placeRefs, at, persistence = 0, couldBring = new Map(), readCache = null }) {
  const since = new Date(Date.parse(at) - WINDOW_HOURS * HOUR_MS).toISOString();
  const stays = cachedRecentPlaceStays(livedNowStore, threadId, { since, before: at, limit: 96 }, readCache);
  const expStore = readCache ? cachedExperienceStore(experienceStore, readCache) : experienceStore;
  const halfLife = inheritedHalfLife(HALF_LIFE_HOURS * HOUR_MS, persistence);
  const fade = (when) => 2 ** (-Math.max(0, Date.parse(at) - Date.parse(when)) / halfLife);
  const stayOf = new Map(stays.flatMap((stay) => stay.situationIds.map((id) => [id, stay.placeRef])));
  const lived = new Map();
  for (const item of expStore?.listLivedExperiences?.(threadId, { since, until: at, limit: 192 }) ?? []) {
    const ref = stayOf.get(item.situationId);
    if (ref !== undefined) lived.set(ref, (lived.get(ref) ?? 0) + (item.feltIntensity ?? UNREAD_INTENSITY) * fade(item.occurredAt));
  }
  const stayed = new Map();
  for (const stay of stays) stayed.set(stay.placeRef, (stayed.get(stay.placeRef) ?? 0) + fade(stay.startAt));
  return new Map([...new Set(placeRefs)].map((ref) => {
    const prior = priorOf(couldBring.get(ref) ?? []);
    const caught = lived.get(ref) ?? 0;
    const weight = stayed.get(ref) ?? 0;
    // What it has lived there answers any hunger; where to look is by flavour.
    const potential = Object.fromEntries(FLAVOURS.map((flavour) => [flavour,
      round(Math.min(1, (caught + prior[flavour] * PRIOR_WEIGHT) / (weight + PRIOR_WEIGHT)))]));
    return [ref, Object.freeze({ ...potential, stays: round(weight) })];
  }));
}

// How strongly a Body hungry in one flavour feels a place: its own flavour
// fully, the others at half (as novelty itself is weighed); hungry for
// anything, the best of them.
export function potentialFor(entry, hungry) {
  if (!entry || hungry === null) return 0;
  if (!FLAVOURS.includes(hungry)) return Math.max(...FLAVOURS.map((flavour) => entry[flavour]));
  return Math.max(entry[hungry], 0.5 * Math.max(...FLAVOURS.filter((flavour) => flavour !== hungry).map((flavour) => entry[flavour])));
}
