// Role in Fibre: where new experience tends to happen for this Thread
// (exploration-and-caution design, E4c). New is a proxy: the urge is for
// growth through new experience, and like fishing it goes where the fish
// have been, and tries a new spot because there might be fish there. For
// each place it could go, its experience potential, by flavour: how often
// its own stays there have brought it something new, with what the World
// knows of the place (what it could bring, E4) as the prior that a place with
// few stays is judged by. Old catches and old stays fade at the half-life of
// its inherited exploration persistence, so a spot that has gone quiet stops
// pulling, and one that surprises it again pulls again.
//
// Key invariants (for humans & AI):
//   - Only the Thread's own record: its readings of what was new (occasions,
//     talk turns, book sittings) and its firsts of people met and pursuits
//     done, each counted at the stay it fell in (by time). A first visit is
//     not a catch: what was new there was the place itself (the prior's).
//   - Reads: one stays read per plan; readings and firsts are the Body's own.
//   - The Body feels it (feltOnPlaces); nothing here sends a Thread anywhere.
import { HOUR_MS, inheritedHalfLife } from "#core/src/body-level.mjs";

const FLAVOURS = Object.freeze(["places", "people", "ideas", "making"]);
const WINDOW_HOURS = 168;
const HALF_LIFE_HOURS = 72;
// A catch: something new, read as such (new) or partly (some_new), or a
// person first met or a pursuit first done.
const CATCH = Object.freeze({ new: 1, some_new: 0.5 });
const READING_FLAVOUR = Object.freeze({ occasion: "places", occasion_with_people: "people", turn: "people", sitting: "ideas" });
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

// Per place ref: { places, people, ideas, making } in [0, 1], and how many
// (faded) stays it is learned from.
export function experiencePotentialAt({ threadId, livedNowStore, experienceStore, placeRefs, at, persistence = 0, couldBring = new Map() }) {
  const since = new Date(Date.parse(at) - WINDOW_HOURS * HOUR_MS).toISOString();
  const stays = typeof livedNowStore?.listRecentPlaceStays === "function"
    ? livedNowStore.listRecentPlaceStays(threadId, { since, before: at, limit: 96 }) : [];
  const halfLife = inheritedHalfLife(HALF_LIFE_HOURS * HOUR_MS, persistence);
  const fade = (when) => 2 ** (-Math.max(0, Date.parse(at) - Date.parse(when)) / halfLife);
  const stayOf = (when) => stays.find((stay) => stay.startAt <= when && when < stay.endAt) ?? null;
  const catches = new Map();
  const add = (when, flavour, size) => {
    const stay = stayOf(when);
    if (stay === null || flavour === undefined) return;
    const byFlavour = catches.get(stay.placeRef) ?? Object.fromEntries(FLAVOURS.map((item) => [item, 0]));
    byFlavour[flavour] += size * fade(when);
    catches.set(stay.placeRef, byFlavour);
  };
  for (const item of experienceStore?.listEngagementReadings?.(threadId, { since, until: at, limit: 96 }) ?? []) {
    if (CATCH[item.reading] !== undefined) add(item.at, READING_FLAVOUR[item.sourceKind], CATCH[item.reading]);
  }
  const firsts = experienceStore?.listRecentFirstsByFlavour?.(threadId, { since, until: at, limit: 48 }) ?? null;
  for (const item of [...(firsts?.people ?? []), ...(firsts?.making ?? [])]) add(item.at, item.kind === "doing" ? "making" : "people", 1);
  const stayed = new Map();
  for (const stay of stays) stayed.set(stay.placeRef, (stayed.get(stay.placeRef) ?? 0) + fade(stay.startAt));
  return new Map([...new Set(placeRefs)].map((ref) => {
    const prior = priorOf(couldBring.get(ref) ?? []);
    const caught = catches.get(ref) ?? {};
    const weight = stayed.get(ref) ?? 0;
    const potential = Object.fromEntries(FLAVOURS.map((flavour) => [flavour,
      round(Math.min(1, ((caught[flavour] ?? 0) + prior[flavour] * PRIOR_WEIGHT) / (weight + PRIOR_WEIGHT)))]));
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
