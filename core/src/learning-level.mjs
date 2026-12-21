// Role in Fibre: the Body levels learning moves (ADR-0041), one shape for
// every life that lives them: the World's present (world-kernel knowledge)
// and a childhood being lived at Genesis (ADR-0053) read the same levels.
//
// Pure and species-level. Persistence is the inherited exploration or mastery
// locus's, passed in; gains and thresholds stay the regulation core's.
import { bodyLevel, HOUR_MS, inheritedHalfLife } from "./body-level.mjs";

export const NOVELTY_HALF_LIFE_HOURS = 12;
export const COMPETENCE_HALF_LIFE_HOURS = 8;
// What something new adds: a subject new to it the most; an exchange read as
// new half that, one read as somewhat new a quarter (Nov 23).
export const NOVELTY_OF = Object.freeze({ discovery: 1, new: 0.5, some_new: 0.25 });
const round6 = (value) => Math.round(value * 1e6) / 1e6;

// How fresh something new is, as a level for the exploration urge: events
// [{ at, size }], fading with the hours, more slowly the more persistent the
// inherited exploration.
export function noveltyFrom({ at, events = [], persistence = 0 }) {
  return round6(bodyLevel({ at, events, bound: { saturate: 1 },
    halfLife: inheritedHalfLife(NOVELTY_HALF_LIFE_HOURS * HOUR_MS, persistence) }).level);
}

// How much going deeper has lately satisfied it, as a level for the mastery
// urge: each event [{ at }] is one going-deeper.
export function competenceFrom({ at, events = [], persistence = 0 }) {
  return round6(bodyLevel({ at, events: events.map((item) => ({ at: item.at, size: 1 })), bound: { saturate: 1 },
    halfLife: inheritedHalfLife(COMPETENCE_HALF_LIFE_HOURS * HOUR_MS, persistence) }).level);
}
