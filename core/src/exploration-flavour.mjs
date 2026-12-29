// Role in Fibre: what is new to this Body, by its own inherited flavour of
// exploration (exploration-and-caution design, E1; ADR-0052: the weighting is
// the core's). The World measures novelty apart for places, people, ideas and
// making (firsts, surprises, discoveries); a Body inherited to explore places
// takes a new street fully and a new idea in part, and so on for each flavour,
// as company eases each Body by its own inherited want. Species-level and pure.
const FLAVOURS = Object.freeze(["places", "people", "ideas", "making"]);
// How much of what is new in another flavour reaches a Body (its own: all).
export const OTHER_FLAVOUR_SHARE = 0.5;

// The one novelty level the exploration urge reads, from novelty by flavour
// and this Body's own orientation (null: no inheritance, every flavour alike).
export function noveltyForBody(byFlavour, orientation = null) {
  if (byFlavour === null || byFlavour === undefined) return undefined;
  const own = FLAVOURS.includes(orientation) ? orientation : null;
  let level = 0;
  for (const flavour of FLAVOURS) {
    const value = byFlavour[flavour] ?? 0;
    level = Math.max(level, own === null || flavour === own ? value : OTHER_FLAVOUR_SHARE * value);
  }
  return Math.round(level * 1e6) / 1e6;
}

// The percept with its novelty resolved for this Body; untouched without a
// flavour reading (the World's single novelty stands); with one, it replaces
// the single novelty, which counts every flavour alike.
export function withFlavouredNovelty(percept, urgeProjection = null, policy = null) {
  const byFlavour = percept.exploration.noveltyByFlavour;
  if (byFlavour === null || byFlavour === undefined) return percept;
  const gene = policy?.inheritedSpread === 0 ? null : (urgeProjection ?? []).find((item) => item.family === "exploration") ?? null;
  const novelty = noveltyForBody(byFlavour, gene?.orientation ?? null);
  return { ...percept, exploration: { ...percept.exploration, novelty } };
}
