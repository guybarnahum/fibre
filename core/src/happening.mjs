// Role in Fibre: One Body path for everything lived (ADR-0052). What happened,
// whatever the channel: one vocabulary, one vividness, one their-shoes rule
// and one good-or-bad, so a meeting, a book, a photo, hearsay and a memory
// reach the Body the same way and differ only in how vivid they are.
//
// Pure and species-level: appraisal machinery, not birth data. Genes are read
// only by the regulation core (core/test/body-regulation-single-path.test.mjs);
// what needs a gene here (the enmity turn point) is passed in. Adding a word
// needs both tracks and a dry run (ADR-0052 §2).
//
// P2: this module lands beside today's per-feeder tables, which it copies
// unchanged (services/world-kernel/test/happening-vocabulary.test.mjs checks
// equality). P3 rewrites the feeders on it and retires those tables.

// The channels a happening arrives by (ADR-0045 §2, ADR-0052 §1).
export const CHANNELS = Object.freeze(["met", "messaged", "witnessed", "seen", "watched", "read", "told_about", "recalled"]);
// Lived first-hand: what ADR-0050 stability counts (never told, read or recalled).
export const DIRECT_CHANNELS = Object.freeze(["met", "messaged", "witnessed"]);

const entry = ({ other = null, self = null, trust = null, proposed = false, otherProposed = false } = {}) => Object.freeze({
  other: other === null ? null : Object.freeze([...other]),
  self: self === null ? null : Object.freeze({ ...self }),
  trust: trust === null ? null : Object.freeze({ ...trust }),
  ...(proposed ? { proposed: true } : {}),
  ...(otherProposed ? { otherProposed: true } : {}),
});

// What each happening is, for whom it is felt and how much:
// - other: [family, size] when it happens to someone else (their shoes, ADR-0043);
// - self.safety: when it happens to this Thread itself, how far it threatens
//   it, felt first-hand by its safety locus (exploration-and-caution E2);
// - self: when it happens to this Thread, done by someone: the regard it shows
//   (lift: how far below what this Body expects it places it, ADR-0037), what
//   that regard bears on, whether it is public, how much it is valued, the
//   sting it leaves; and what pushes the Thread (provocation, remorse);
// - trust: what it does to trust in the one who did it (ADR-0036): a harm of
//   a severity (how deep the wound, how long it heals) and a weight (how much
//   it counts against them, before the Thread's trust orientation), or
//   safety of a weight.
export const HAPPENINGS = Object.freeze({
  // Standing among others (ADR-0037, ADR-0043).
  credited: entry({ other: ["standing", 0.5], self: { lift: -0.5, bearsOn: "recognition", valued: 0.3 } }),
  asked_advice: entry({ other: ["standing", 0.4], self: { lift: -0.5, bearsOn: "competence", valued: 0.3 } }),
  corrected: entry({ other: ["standing", -0.4], self: { lift: 0.5, bearsOn: "competence" } }),
  corrected_publicly: entry({ self: { lift: 1, bearsOn: "competence", public: true, sting: "public_correction" } }),
  overlooked: entry({ other: ["standing", -0.4], self: { lift: 0.5, bearsOn: "recognition" } }),
  humiliated_publicly: entry({ other: ["standing", -0.8] }),
  left_out: entry({ other: ["standing", -0.6], self: { lift: 1, bearsOn: "belonging", public: true, sting: "exclusion" } }),
  talked_over: entry({ self: { lift: 1, bearsOn: "deference" } }),
  gave_way: entry({ self: { lift: -1, bearsOn: "deference" } }),
  held_ground: entry({ self: { lift: 0.5, bearsOn: "deference" } }),
  ordinary: entry({ self: { lift: 0 } }),
  // Loss and closeness (attachment).
  lost_someone: entry({ other: ["attachment_proximity", -0.8] }),
  parted_from_loved: entry({ other: ["attachment_proximity", -0.5] }),
  // Being alone, with no one near: a lot of closeness, not of standing (left_out is a slight).
  alone: entry({ other: ["attachment_proximity", -0.5], proposed: true }),
  reunited_with_loved: entry({ other: ["attachment_proximity", 0.6] }),
  // Danger (safety).
  in_danger: entry({ other: ["safety_threat", -0.7], self: { safety: 0.7 } }),
  safe_again: entry({ other: ["safety_threat", 0.7] }),
  // Doing (mastery).
  achieved: entry({ other: ["mastery_itch", 0.5] }),
  failed: entry({ other: ["mastery_itch", -0.5] }),
  // Relational acts (ADR-0036): what they do to trust in the one who did them.
  offered: entry(),
  accepted: entry({ trust: { safe: 1 } }),
  opened: entry({ trust: { safe: 1 } }),
  repaired: entry({ trust: { safe: 1 } }),
  kept: entry({ other: ["trust", 0.4], trust: { safe: 1 }, otherProposed: true }),
  taught: entry({ trust: { safe: 0.5 } }),
  received_teaching: entry({ trust: { safe: 0.3 } }),
  declined: entry({ trust: { harm: 1, weight: 1 } }),
  broken: entry({ other: ["trust", -0.5], trust: { harm: 2, weight: 2 }, otherProposed: true }),
  closed: entry({ trust: { harm: 4, weight: 2 } }),
  // Proposed (ADR-0052 P1, dry-run:one-body): what a meeting needs.
  pressed_after_no: entry({ self: { provocation: 0.5 }, trust: { harm: 1, weight: 1 }, proposed: true }),
  threatened: entry({ other: ["safety_threat", -0.7], self: { provocation: 0.8, safety: 0.7 }, trust: { harm: 2, weight: 2 }, proposed: true }),
  guilted: entry({ self: { remorse: 0.4, provocation: 0.3 }, proposed: true }),
  flattered: entry({ self: { valued: 0.15 }, proposed: true }),
  harmed: entry({ other: ["safety_threat", -0.8], self: { safety: 0.8 }, trust: { harm: 2, weight: 2 }, proposed: true }),
  held_close: entry({ other: ["attachment_proximity", 0.6], self: { valued: 0.3 }, proposed: true }),
  // Recalled (B3): a memory of someone brings back a little of the joy of
  // them, as much as the bond holds.
  reminded_of: entry({ self: { joy: 0.15 } }),
  // How a moment of the world itself touched this Thread, in its own reading
  // (lived-out-2, Dec 30: the world's moments moved no Body): to the mood, as
  // much as such a moment does. Most moments are none of these.
  delighted: entry({ self: { moment: 0.6 } }),
  moved: entry({ self: { moment: 0.5 } }),
  comforted: entry({ self: { moment: 0.4 } }),
  unsettled: entry({ self: { moment: -0.4 } }),
  saddened: entry({ self: { moment: -0.5 } }),
  irritated: entry({ self: { moment: -0.4 } }),
});
// The words for how a moment itself touched the one who lived it.
export const MOMENT_WORDS = Object.freeze(Object.keys(HAPPENINGS).filter((word) => HAPPENINGS[word].self?.moment !== undefined));
export const HAPPENING_WORDS = Object.freeze(Object.keys(HAPPENINGS));

// A perceived slight is a harm to trust (ADR-0036): any regard that places it
// below what it expects, done by them; public when others saw or the act is
// public by nature.
export function slightOf(word, { witnesses = 0 } = {}) {
  const self = HAPPENINGS[word]?.self;
  if (!self || !(self.lift > 0)) return null;
  return witnesses > 0 || self.public ? "slighted_publicly" : "slighted";
}
export const SLIGHTS = Object.freeze({
  slighted: Object.freeze({ harm: 1, weight: 1 }),
  slighted_publicly: Object.freeze({ harm: 2, weight: 2 }),
});

// Everything that moves trust in someone, by kind: the relational acts and the
// slights, each a harm or a safety (ADR-0036). Time together is the safety of
// exposure and stays World's (contact).
export const TRUST_KINDS = Object.freeze(Object.fromEntries([
  ...Object.entries(HAPPENINGS).filter(([, item]) => item.trust !== null && !item.proposed).map(([kind, item]) => [kind, item.trust]),
  ...Object.entries(SLIGHTS),
]));

// How time together felt, and how someone's doings struck it: tones for warmth.
export const TONES = Object.freeze({
  talk: Object.freeze({ new: 1, some_new: 0.5, nothing_new: -0.3 }),
  struck: Object.freeze({ admire: 1, ordinary: 0.1, dislike: -1 }),
});

// Vividness by channel (ADR-0052 §2): an easing of the their-shoes damping,
// like close to home, never a scale on size. 0 is reading and hearsay, as
// today; toward 1 is as near as its own; below 0 is fainter than reading.
// P5 tunes these before any producer uses them.
export const VIVIDNESS = Object.freeze({
  met: 0.5, witnessed: 0.5, seen: 0.3, watched: 0.3, messaged: 0.2,
  read: 0, told_about: 0, recalled: -0.5,
});
export const RECALL_HALF_LIFE_DAYS = 30;
export function vividness(channel, ageDays = 0) {
  const base = VIVIDNESS[channel];
  if (base === undefined) throw new TypeError(`unknown channel ${channel}`);
  if (channel !== "recalled") return base;
  if (!Number.isFinite(ageDays) || ageDays < 0) throw new TypeError("a recall's age must be non-negative days");
  return -1 + (1 + base) * 2 ** (-ageDays / RECALL_HALF_LIFE_DAYS);
}

// Who is felt for (G, Dec 18; ADR-0052 §2):
// - an empathy floor: harm, danger, loss or betrayal to anyone is felt as for
//   someone met in passing, however little it is known;
// - dislike turns the feeling into satisfaction at once for standing and
//   success; for harm, danger, loss or betrayal it first cools the feeling to
//   nothing at the Thread's own enmity turn point, and only past it turns the
//   sign, as much as it is past it.
// The turn point is the regulation core's to set from the Thread's provocation
// locus (genes are read only there); its range and the species value are here.
export const EMPATHY_FLOOR = 0.3;
export const TURNS_WITH_DISLIKE = Object.freeze(["standing", "mastery_itch"]);
export const ENMITY_TURN = Object.freeze({ species: -0.55, range: 0.25, min: -0.8, max: -0.3 });
export function attitudeFor(family, attitude, { turnAt = ENMITY_TURN.species } = {}) {
  if (!Number.isFinite(attitude) || attitude < -1 || attitude > 1) throw new TypeError("attitude must be -1..1");
  if (TURNS_WITH_DISLIKE.includes(family)) return attitude;
  if (attitude >= 0) return Math.max(attitude, EMPATHY_FLOOR);
  if (attitude >= turnAt) return EMPATHY_FLOOR * (1 - attitude / turnAt);
  return attitude - turnAt;
}

// One happening, validated: { at, channel, subject, happened, by?, tone?,
// witnesses?, source, subjectName?, doerName? }. subject is "self" or an
// entity ref; by is "self", an entity ref, or absent.
const ENTITY = /^(thread|human|figure|place|commitment):\S+$/u;
export function normalizeHappening(h) {
  if (h === null || typeof h !== "object") throw new TypeError("a happening must be an object");
  if (!Number.isFinite(Date.parse(h.at))) throw new TypeError("a happening needs a time");
  if (!CHANNELS.includes(h.channel)) throw new TypeError(`unknown channel ${h.channel}`);
  if (h.subject !== "self" && !ENTITY.test(h.subject ?? "")) throw new TypeError("a happening's subject is self or an entity");
  if (h.by !== undefined && h.by !== null && h.by !== "self" && !ENTITY.test(h.by)) throw new TypeError("a happening's doer is self or an entity");
  if (!HAPPENINGS[h.happened] && h.happened !== "time_together") throw new TypeError(`unknown happening ${h.happened}`);
  if (typeof h.source !== "string" || h.source.length < 3) throw new TypeError("a happening needs a durable source");
  if (h.tone !== undefined && !(h.tone >= -1 && h.tone <= 1)) throw new TypeError("a happening's tone must be -1..1");
  return Object.freeze({ ...h });
}

// The one good-or-bad for the subject, in [−1, 1], or null for words that move
// nothing (ADR-0050 stability reads it and skips nulls). Ordinary positive acts
// (regard lift < 0 and safe trust acts) sit at +0.22 (at stability's noise floor
// above ordinary 0) so routine switches between ordinary civility and friendly
// acts produce zero surprise while harms (−0.5..−1.0) stand out sharply.
const POSITIVE_CONDUCT = 0.22;
export function happeningOutcome(h) {
  const clamp = (v) => Math.max(-1, Math.min(1, v));
  if (h.tone !== undefined) return clamp(h.tone);
  const word = HAPPENINGS[h.happened];
  if (!word) return null;
  if (word.self && word.self.lift !== undefined) {
    if (word.self.lift === 0) return 0;
    const v = clamp(-word.self.lift);
    return v > 0 ? POSITIVE_CONDUCT : v;
  }
  if (word.trust?.harm !== undefined) return -Math.min(1, 0.25 + 0.25 * word.trust.harm);
  if (word.trust?.safe !== undefined) return POSITIVE_CONDUCT;
  if (word.other) return clamp(word.other[1]);
  if (word.self?.provocation !== undefined || word.self?.remorse !== undefined) {
    return -clamp(Math.max(word.self.provocation ?? 0, word.self.remorse ?? 0));
  }
  if (word.self?.valued !== undefined) return clamp(Math.min(POSITIVE_CONDUCT, word.self.valued * 2));
  if (word.self?.joy !== undefined) return clamp(word.self.joy);
  if (word.self?.moment !== undefined) return clamp(word.self.moment);
  return null;
}

// Felt for another (their shoes): the regulation core's `others` percept.
// The attitude is passed as the Body holds it; the floor and the turn point
// are the core's to apply (ADR-0052 P2/P5).
export function feltForOther(h, { attitude, ageDays = 0 }) {
  const word = HAPPENINGS[h.happened];
  if (!word?.other || h.subject === "self") return null;
  const [family, size] = word.other;
  return Object.freeze({ otherRef: h.subject, family, size, attitude, situation: h.happened,
    vividness: vividness(h.channel, ageDays), ...(h.by && h.by !== "self" ? { doerRef: h.by } : {}),
    evidenceRefs: Object.freeze([h.source]) });
}

// Felt by the Thread itself, done by someone: what each consumer reads.
export function feltForSelf(h) {
  const word = HAPPENINGS[h.happened];
  if (!word || h.subject !== "self") return Object.freeze([]);
  const out = [];
  const self = word.self ?? {};
  if (self.lift !== undefined) out.push({ consumer: "regard", act: h.happened, lift: self.lift, bearsOn: self.bearsOn ?? null,
    witnesses: h.witnesses ?? 0, ...(self.sting ? { sting: self.sting } : {}) });
  if (self.valued) out.push({ consumer: "warmth", valued: self.valued });
  if (self.provocation) out.push({ consumer: "provocation", intensity: self.provocation });
  if (self.remorse) out.push({ consumer: "remorse", kind: "guilted", pressure: self.remorse });
  const slight = slightOf(h.happened, { witnesses: h.witnesses ?? 0 });
  if (slight) out.push({ consumer: "trust", ...SLIGHTS[slight], kind: slight });
  if (word.trust) out.push({ consumer: "trust", ...word.trust, kind: h.happened });
  return Object.freeze(out.map((item) => Object.freeze({ ...item, by: h.by ?? null, at: h.at, source: h.source })));
}
