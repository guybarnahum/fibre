// Role in Fibre: regard as the Body perceives it (ADR-0037, ADR-0052), one
// shape for every life that lives it: the World's present (world-kernel
// social Body) and a childhood being lived at Genesis (ADR-0053) turn acts
// of regard into the same standing percept for the regulation core.
//
// Pure and species-level. The sting's persistence is the inherited standing
// locus's, passed in; gains and thresholds stay the regulation core's.
import { fade, HOUR_MS, inheritedHalfLife } from "./body-level.mjs";
import { HAPPENINGS } from "./happening.mjs";

// A slight is regard more than this below what is expected, recognition
// more than this above it.
export const SLIGHT_GAP = 0.25;
// A sting or a warmth (body levels B2) fades back at this Body's standing
// persistence: half of it in twelve hours for the species.
const STING_HALF_LIFE_MS = 12 * HOUR_MS;
export const stingHalfLife = (standingLocus) => inheritedHalfLife(STING_HALF_LIFE_MS, standingLocus?.persistence ?? 0);
const liftOf = (act) => HAPPENINGS[act]?.self?.lift;
// The sting an act leaves is the act's own (core/src/happening.mjs).
const stingOf = (act) => HAPPENINGS[act]?.self?.sting;
const rounded = (value) => Math.round(value * 1e6) / 1e6 || 0; // never -0 (m1-gate-5)

// The regard this Body expects from a person: more from one it feels below
// it, more from one it is close to, more when it feels it counts here.
export function expectedRegard({ status = 0, bond = 0, self = 0 }) {
  return 0.5 * (-status) + 0.3 * bond + 0.2 * self;
}
// The regard an act toward this Thread shows.
export const regardShown = (act) => -liftOf(act);

// The standing percept: for each person whose regard it lately lived, the
// worst slight and the best recognition against what it expected of them,
// faded by the time since; a sting (corrected before others, left out, or
// refused by someone close) flares at once.
//   regards: [{ person: { threadId, evidenceRef }, regard: { status, expectedFrom?, lately: [{ act, witnesses, at }], refusedAt? } }]
//   bonds:   [{ personRef, bond }]
export function standingPercept({ regards, bonds, self, at, standingLocus = null }) {
  const bondFor = (personRef) => bonds.find((item) => item.personRef === personRef)?.bond ?? 0;
  const halfLife = stingHalfLife(standingLocus);
  const since = (when) => Math.max(0, Date.parse(at) - Date.parse(when));
  const people = [], triggers = [];
  for (const { person, regard } of regards) {
    const bond = bondFor(person.threadId);
    const expected = expectedRegard({ status: regard.expectedFrom ?? regard.status ?? 0, bond, self: self?.self ?? 0 });
    const acts = (regard.lately ?? []).map((item) => ({ act: item.act, witnesses: item.witnesses ?? 0,
      gap: rounded(fade(regardShown(item.act) - expected, since(item.at ?? at), halfLife)) }));
    const slight = acts.filter((item) => item.gap < -SLIGHT_GAP).sort((a, b) => a.gap - b.gap)[0] ?? null;
    const recognition = acts.filter((item) => item.gap > SLIGHT_GAP).sort((a, b) => b.gap - a.gap)[0] ?? null;
    const evidenceRefs = [person.evidenceRef];
    if (slight !== null && stingOf(slight.act)) triggers.push({ family: "standing_flare", kind: stingOf(slight.act),
      personRef: person.threadId, pressure: Math.min(1, -slight.gap), evidenceRefs });
    const refusal = regard.refusedAt ? fade(bond, since(regard.refusedAt), halfLife) : 0;
    if (bond > 0.3 && refusal > SLIGHT_GAP) triggers.push({ family: "standing_flare", kind: "refusal_by_close_person",
      personRef: person.threadId, pressure: refusal, evidenceRefs });
    if ((regard.status ?? 0) !== 0 || slight !== null || recognition !== null)
      people.push({ personRef: person.threadId, status: regard.status ?? 0, slight, recognition, evidenceRefs });
  }
  return { people, triggers };
}
