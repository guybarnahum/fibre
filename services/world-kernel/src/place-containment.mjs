// Role in Fibre: places hold places (G, Dec 24). A home holds its rooms,
// yard and cooking corner; a museum its galleries and cafeteria; a station
// its halls and platforms. A Thread in the yard is at home. Moving inside a
// place takes real time, set by the smallest place that holds both ends and
// how large it is; it is never zero and never a journey across town.
// Read from World's place tree (parentRef) and its facts; no model, no write.
// Design: docs/operations/lived-at-home-and-alone-design.md (D).

// How long a walk inside a place takes, by how large the place is (World's
// physics, not a gene). A place states its scale when admitted; a home is a
// dwelling and a public venue a building unless it says otherwise.
export const MOVE_MS = Object.freeze({ dwelling: 30_000, compound: 90_000, building: 180_000, complex: 360_000 });
// A move shorter than World's smallest lived step is part of the next stop
// (its first moments are the walk), not a situation of its own.
export const FOLD_MS = 5 * 60_000;
const DEPTH = 6;

function scaleOf({ threadId, ref, place, livedNowStore }) {
  if (place?.scale && MOVE_MS[place.scale]) return place.scale;
  const own = livedNowStore.getPrivatePlace?.(threadId, ref) ?? null;
  if (own !== null && own !== undefined) return "dwelling";
  if (place?.physicalVenue || place?.placeKind === "public_venue") return "building";
  // A neighbourhood or a city holds places but is not walked within.
  return null;
}

// This place and the places holding it, innermost first.
export function placeChain({ threadId, ref, livedNowStore }) {
  const chain = [];
  for (let at = ref, i = 0; typeof at === "string" && i < DEPTH && !chain.some((item) => item.ref === at); i += 1) {
    const place = livedNowStore.getWorldPlace?.(threadId, at, { required: false }) ?? null;
    chain.push({ ref: at, place, scale: scaleOf({ threadId, ref: at, place, livedNowStore }) });
    at = place?.parentRef ?? null;
  }
  return chain;
}

// The walk from one place to another inside the smallest place holding both,
// or null when they are not in one walkable place (a journey).
export function moveWithin({ threadId, fromRef, toRef, livedNowStore }) {
  if (fromRef === toRef) return { containerRef: fromRef, scale: null, ms: 0 };
  const from = placeChain({ threadId, ref: fromRef, livedNowStore });
  const to = new Map(placeChain({ threadId, ref: toRef, livedNowStore }).map((item) => [item.ref, item]));
  const common = from.find((item) => to.has(item.ref));
  if (common === undefined || common.scale === null) return null;
  return Object.freeze({ containerRef: common.ref, scale: common.scale, ms: MOVE_MS[common.scale] });
}

// A walk short enough to fold into the next stop without its own transit
// situation; returns the move descriptor when it folds, or null otherwise.
// Shared by checkPlanTravel (planner) and LivedNowStore.#requireFeasibleTravel
// so planning and persistence always agree.
export function walkFolds({ threadId, fromRef, toRef, availableMs, livedNowStore }) {
  if (availableMs < 0 || !livedNowStore) return null;
  const walk = moveWithin({ threadId, fromRef, toRef, livedNowStore });
  return walk !== null && walk.ms < FOLD_MS ? walk : null;
}

// What holds a place, as a Thread knows it: its home, or the venue it is in.
export function partOf({ threadId, ref, livedNowStore }) {
  const [, holder] = placeChain({ threadId, ref, livedNowStore });
  if (holder === undefined || holder.scale === null) return null;
  const isHome = holder.scale === "dwelling" || (livedNowStore.getPrivatePlace?.(threadId, holder.ref) ?? null) !== null;
  return isHome ? "your home" : holder.place?.physicalVenue?.displayName ?? holder.place?.displayName ?? null;
}
