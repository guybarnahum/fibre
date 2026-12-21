// Role in Fibre: Birth Center v4 childhood lived through the Body (ADR-0052,
// ADR-0053). A childhood is not simulated beside the Body; it is felt by it.
// Each episode the child lives is a moment: what happened in it (happenings,
// in core's one vocabulary) reaches the child's own Body through the same
// percept shapes and the same regulation core as a Thread's present, with its
// own genes. What the Body did with it is the felt result: the Body's own
// words (the same renderers as the present) and how strongly it was moved.
//
// Key invariants (for humans & AI):
//   - Genes are read only by the regulation core (evaluateIntrinsicRegulation);
//     nothing here maps a gene, a disposition or a circumstance to a domain, a
//     choice or a passion.
//   - The facts Fibre adds are World facts: whether the child had done this
//     before (something new), and whether doing it well again went deeper.
//   - What it felt is the Body's, never the model's: the memory's weight is
//     how strongly the Body was moved; cognition only writes the words.
import { evaluateIntrinsicRegulation } from "#core/src/intrinsic-regulation.mjs";
import { DEFAULT_ORGANISM_POLICY } from "#core/src/organism-policy.mjs";
import { HAPPENINGS, TONES, feltForOther, normalizeHappening } from "#core/src/happening.mjs";
import { NOVELTY_OF, competenceFrom, noveltyFrom } from "#core/src/learning-level.mjs";
import { standingPercept } from "#core/src/regard.mjs";
import { feltForOthers, feltSocialBody, feltTowardPeople } from "fibre/world-kernel/lived-now-contracts";

// What may happen in a childhood episode, in core's vocabulary (ADR-0052 §2),
// with the plain sense the realizing cognition is given. Toward the child
// ("self"): the regard others show it, and its own doing. Toward someone
// else: what befalls them, felt by the child in their shoes.
export const CHILDHOOD_HAPPENINGS = Object.freeze({
  credited: "was praised or given credit",
  asked_advice: "was asked for help or advice",
  corrected: "was corrected",
  corrected_publicly: "was corrected or shamed in front of others",
  overlooked: "was passed over or ignored",
  left_out: "was left out",
  talked_over: "was talked over",
  gave_way: "gave way to someone",
  held_ground: "held their ground",
  ordinary: "was treated ordinarily",
  achieved: "did something well",
  failed: "failed at something",
  lost_someone: "lost someone to death (to: self, by: the one who died; or to: someone else who lost someone)",
  parted_from_loved: "was parted from someone they love (to: self, by: the one who left; or to: someone else)",
  reunited_with_loved: "was reunited with someone they love (to: self, by: the one who came back; or to: someone else)",
  in_danger: "was in danger",
  safe_again: "was safe again",
  harmed: "was harmed",
  threatened: "was threatened",
  humiliated_publicly: "was humiliated in front of others",
  kept: "kept a promise or stood by someone",
  broken: "broke a promise or let someone down",
  taught: "taught someone",
  received_teaching: "was taught by someone",
  held_close: "was held close, comforted",
});
export const CHILDHOOD_HAPPENING_WORDS = Object.freeze(Object.keys(CHILDHOOD_HAPPENINGS));
const STRUCK = Object.freeze(Object.keys(TONES.struck));

// The child's own name in a happening is "self"; household members and others
// it knows become figure refs (non-live persons, ADR-0053 §1).
export const personRef = (name) => `figure:${String(name).toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/gu, "_").replace(/^_|_$/gu, "") || "someone"}`;
export const doingKey = (doing) => String(doing ?? "").toLowerCase().normalize("NFKD").replace(/[^\p{L}\p{N}]+/gu, " ").trim();

const round = (value) => Math.round(value * 1000) / 1000;
// How strongly the Body was moved in this moment: the strongest felt drive,
// as satisfaction (attained) or as pressure. The standing hunger for
// something new is the Body's between moments, not this moment's doing.
// Missing someone not in this moment is the Body between moments too.
export function intensityOf(frame, concerned = new Set()) {
  let peak = 0;
  for (const item of frame.drives) {
    if (item.felt === false) continue;
    if (item.family === "exploration" && item.targetRef === "world:novelty" && !item.attained) continue;
    if (item.targetRef === "self:weariness") continue;
    if (item.family === "attachment_proximity" && !item.attained && item.targetRef?.startsWith("person:")
      && !concerned.has(item.targetRef.slice("person:".length))) continue;
    // Satisfaction is carried as progress past the set point, or, for the joy
    // of someone here again, as the pressure the core gives it.
    peak = Math.max(peak, item.pressure, item.attained ? item.progressError : 0);
  }
  return round(Math.min(1, peak));
}

// The child's Body in one lived moment.
//   happenings: [{ happened, to: "self" | name, by: "self" | name | null, struck?: admire|ordinary|dislike }]
//   present: the names of the people there (witnesses of what is done to it).
//   firstTime: the child had not done this before (World fact); deeper: it did
//   well again at something it had done before (World fact).
//   social: what the shared social Body holds of the people in it and of those
//   it misses (childhood-bonds.mjs), read just before the moment.
export function livedMoment({ at, episodeRef, happenings = [], present = [], firstTime = false, deeper = false,
  genome = {}, organismPolicy = DEFAULT_ORGANISM_POLICY, social = null }) {
  const lived = happenings.filter((h) => HAPPENINGS[h?.happened]).map((h) => normalizeHappening({
    at, channel: "met", happened: h.happened, source: episodeRef,
    subject: h.to === "self" || !h.to ? "self" : personRef(h.to),
    ...(h.by === "self" ? { by: "self" } : h.by ? { by: personRef(h.by) } : {}),
  }));
  const names = new Map([...(social?.names ?? []),
    ...happenings.flatMap((h) => [h.to, h.by]).filter((n) => n && n !== "self").map((n) => [personRef(n), n])]);
  const held = social?.standing ?? new Map();
  const witnesses = Math.max(0, present.length - 1);
  // Regard shown it, by whom (ADR-0037), through core's standing percept.
  const regards = new Map();
  for (const h of lived) {
    if (h.subject !== "self" || !h.by || h.by === "self" || HAPPENINGS[h.happened].self?.lift === undefined) continue;
    if (!regards.has(h.by)) regards.set(h.by, []);
    regards.get(h.by).push({ act: h.happened, witnesses, at });
  }
  const standing = standingPercept({ at, self: null, bonds: [...held].map(([ref, item]) => ({ personRef: ref, bond: item.bond })),
    regards: [...regards].map(([ref, lately]) => ({ person: { threadId: ref, evidenceRef: episodeRef },
      regard: { status: held.get(ref)?.status ?? 0, expectedFrom: held.get(ref)?.expectedFrom ?? 0, lately } })) });
  // What befalls others, felt in their shoes, through how they struck it.
  const struckOf = new Map(happenings.filter((h) => h?.to && h.to !== "self").map((h) => [personRef(h.to), STRUCK.includes(h.struck) ? h.struck : "ordinary"]));
  const others = lived.map((h) => feltForOther(h, { attitude: TONES.struck[struckOf.get(h.subject) ?? "ordinary"] }))
    .filter(Boolean).sort((a, b) => Math.abs(b.size) - Math.abs(a.size)).slice(0, 4);
  const perceptFrame = {
    asOf: at, evidenceRefs: [episodeRef],
    exploration: { novelty: noveltyFrom({ at, events: firstTime ? [{ at, size: NOVELTY_OF.discovery }] : [] }) },
    ...(deeper ? { mastery: { competence: competenceFrom({ at, events: [{ at }] }), unfinished: [] } } : {}),
    ...(standing.people.length > 0 ? { standing: { people: standing.people } } : {}),
    ...(standing.triggers.length > 0 ? { urgeTriggers: standing.triggers } : {}),
    ...(others.length > 0 ? { others } : {}),
    ...(social?.bonds?.length > 0 ? { bonds: social.bonds } : {}),
    ...(social?.trust?.length > 0 ? { trust: social.trust } : {}),
  };
  const frame = evaluateIntrinsicRegulation({ perceptFrame, runtimeBaselines: genome.runtimeBaselines ?? {},
    urgeProjection: genome.urgeProjection ?? null, organismPolicy });
  const concerned = new Set([...present.map(personRef), ...(social?.lost ?? []),
    ...(social?.bonds ?? []).filter((b) => b.present).map((b) => b.personRef)]);
  return Object.freeze({ frame, felt: feltWords(frame, names), intensity: intensityOf(frame, concerned) });
}

// The Body's words for the moment, by the present's own renderers: lines of
// its own, and lines toward each person, named.
function feltWords(frame, names) {
  const named = { ...frame, otherNames: Object.fromEntries([...names].map(([ref, who]) => [`other:${ref}`, { who }])) };
  const toward = feltTowardPeople(named);
  const forOthers = feltForOthers(named);
  const rest = [...feltSocialBody(named)];
  for (const line of [...[...toward.values()].flat(), ...forOthers]) {
    const index = rest.indexOf(line);
    if (index >= 0) rest.splice(index, 1);
  }
  return Object.freeze([...rest, ...forOthers,
    ...[...toward].flatMap(([ref, lines]) => lines.map((line) => `${names.get(ref) ?? "Someone"}: ${line}`))]);
}

// How the Body is between moments, at the start of a stretch of years: what
// it is hungry for, as it is inherited to be (nothing new has come lately).
export function bodyBetween({ at, genome = {}, organismPolicy = DEFAULT_ORGANISM_POLICY }) {
  const frame = evaluateIntrinsicRegulation({ perceptFrame: { asOf: at, evidenceRefs: ["self:between"], exploration: { novelty: 0 } },
    runtimeBaselines: genome.runtimeBaselines ?? {}, urgeProjection: genome.urgeProjection ?? null, organismPolicy });
  return Object.freeze(feltSocialBody(frame));
}
