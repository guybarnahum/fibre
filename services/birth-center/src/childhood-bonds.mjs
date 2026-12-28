// Role in Fibre: the people of a childhood as its Body comes to hold them
// (ADR-0036, ADR-0053): who it knows, trusts, is bonded to, misses and meets
// again, read by the World's own social Body (`regardOf`, `bondOf`,
// `longingOf`, `reunionJoy`) over the child's lived record, exactly as a
// Thread's present is read over the World's. A parent is bonded by years of
// living together; their death is missed as the attachment locus makes it,
// and keeps being missed in later years as much as the bond keeps.
//
// Key invariants (for humans & AI):
//   - Only World facts are recorded here: who lived with the child (the
//     household author fixes it), who was there in each episode, what they
//     did (core happening words), and who was lost, left or came back.
//   - What those facts mean to the Body (knowing, trust, bond, longing, joy)
//     is computed only by the shared social Body and felt only through the
//     regulation core; the inherited loci come from the one accessor.
import { DAY_MS } from "#core/src/body-level.mjs";
import { HAPPENINGS, TONES } from "#core/src/happening.mjs";
import { inheritedLocus } from "#core/src/inherited-locus.mjs";
import { bondOf, longingOf, regardOf, reunionJoy } from "fibre/world-kernel/lived-now-contracts";
import { personRef } from "./childhood-body.mjs";

const CHILD = "child";
const STRUCK = Object.freeze(Object.keys(TONES.struck));
const WEEK_MS = 7 * DAY_MS;
// A loss is lived over the days that follow it: its episode is felt at the
// end of the first week apart, when missing has risen (the social Body's
// missing holds a week before it eases).
const MOURNING_MS = 7 * DAY_MS;
export const LOSS_WORDS = Object.freeze(["lost_someone", "parted_from_loved"]);
const PAIR_ACTS = new Set(["accepted", "opened", "repaired", "kept", "taught", "received_teaching", "declined", "broken", "closed"]);
// The doors open between them (ADR-0036 R2), as World facts: living in one
// home is time and place together and care; family elsewhere, contact and
// care; anyone else met in episodes, talk and shared places.
const DOORS = Object.freeze({ home: ["time", "place", "care"], family: ["contact", "care"], met: ["conversation", "place"] });
const iso = (ms) => new Date(ms).toISOString();

export function createChildhoodSocialLife({ members = [], birthDate, genome = {}, organismPolicy }) {
  const locus = (family) => inheritedLocus({ urgeProjection: genome.urgeProjection ?? null, family, organismPolicy });
  const loci = { trust: locus("trust"), standing: locus("standing"), attachment: locus("attachment_proximity") };
  const born = Date.parse(`${birthDate}T12:00:00Z`);
  const people = new Map();
  const know = (name, member = null) => {
    const ref = personRef(name);
    if (!people.has(ref)) people.set(ref, { ref, name, member, stays: [], met: [], regard: [], acts: [], felt: [] });
    return people.get(ref);
  };
  for (const m of members) {
    const person = know(m.name, m);
    if (m.livedWithChild) person.stays.push({ from: Math.max(born, Date.parse(`${m.birthYear}-01-01T12:00:00Z`)), to: null });
  }
  const home = (person, at) => person.stays.some((s) => s.from <= at && (s.to === null || s.to > at));
  const contactsOf = (person, before) => {
    const cut = Date.parse(before);
    const weekly = person.stays.flatMap((s) => {
      const out = [];
      for (let t = s.from; t < Math.min(s.to ?? cut, cut); t += WEEK_MS) out.push({ at: iso(t), kind: "conversation", turns: 3 });
      return out;
    });
    return [...weekly, ...person.met.filter((c) => c.at < before)].sort((a, b) => a.at.localeCompare(b.at));
  };
  // The World's experience-store reads the social Body makes, answered from
  // this childhood's lived record.
  const store = {
    listSharedContact: (_self, other, { before }) => contactsOf(people.get(other), before),
    listPerceivedRegard: (_self, other, { before }) => people.get(other).regard.filter((r) => r.asOf < before),
    listPairActs: (_self, other, { before }) => people.get(other).acts.filter((a) => a.occurredAt < before),
  };
  const regardAt = (person, at) => regardOf({ experienceStore: store, threadId: CHILD, otherThreadId: person.ref, at,
    trustLocus: loci.trust, standingLocus: loci.standing, attachmentLocus: loci.attachment });
  const doorsOf = (person) => DOORS[person.member ? (person.member.livedWithChild ? "home" : "family") : "met"];

  // One lived moment: what the Body holds of the people in it and of those
  // it misses, read just before the moment (so a reunion meets the time
  // apart), then the moment is recorded.
  function live({ at, episodeRef, present = [], happenings = [] }) {
    const now = Date.parse(at);
    const lost = new Set(), back = new Set();
    for (const h of happenings) {
      if (h?.to !== "self" || !h.by || h.by === "self") continue;
      const person = know(h.by);
      if (LOSS_WORDS.includes(h.happened)) {
        for (const s of person.stays) if (s.to === null && s.from <= now - MOURNING_MS) s.to = now - MOURNING_MS;
        person.gone = now - MOURNING_MS;
        lost.add(person.ref);
      } else if (h.happened === "reunited_with_loved") back.add(person.ref);
    }
    // One lost or gone in this moment is not here, though the episode names
    // them (a deathbed, a goodbye): from now they are missed (lab run 6).
    const here = new Set(present.map((name) => know(name).ref).filter((ref) => !lost.has(ref)));
    const bonds = [], trust = [], standing = new Map();
    for (const person of people.values()) {
      const regard = regardAt(person, at);
      if (regard.knowing === 0) continue;
      const bond = bondOf({ regard, doors: doorsOf(person) });
      standing.set(person.ref, { status: regard.status, expectedFrom: regard.expectedFrom, bond });
      const evidenceRefs = [episodeRef];
      if (back.has(person.ref)) {
        const longing = longingOf({ bond, regard, orientation: loci.attachment?.orientation ?? null,
          persistence: loci.attachment?.persistence ?? 0, keeps: organismPolicy?.missingKeeps ?? 1, at }).level;
        bonds.push({ personRef: person.ref, bond, longing, joy: reunionJoy({ bond, regard, longing }), present: true, evidenceRefs });
      } else if (bond > 0 && !here.has(person.ref) && !home(person, now)) {
        const longing = longingOf({ bond, regard, orientation: loci.attachment?.orientation ?? null,
          persistence: loci.attachment?.persistence ?? 0, keeps: organismPolicy?.missingKeeps ?? 1, at }).level;
        if (longing > 0) bonds.push({ personRef: person.ref, bond, longing, present: false, evidenceRefs });
      }
      if (here.has(person.ref)) trust.push({ personRef: person.ref, trust: regard.trust, hurt: regard.hurt, revived: regard.revived, evidenceRefs, knowing: regard.knowing });
    }
    // Record the moment: time together, the regard shown, the acts between them.
    for (const ref of here) people.get(ref).met.push({ at, kind: "conversation", turns: 5 });
    for (const ref of back) {
      const person = people.get(ref);
      delete person.gone;
      if (person.member?.livedWithChild) person.stays.push({ from: now, to: null });
    }
    happenings.forEach((h, index) => {
      const other = h?.to === "self" ? h.by : h?.by === "self" ? h.to : null;
      if (!other || other === "self" || !HAPPENINGS[h.happened]) return;
      const person = know(other);
      const actor = h.to === "self" ? person.ref : CHILD;
      if (HAPPENINGS[h.happened].self?.lift !== undefined) person.regard.push({ asOf: at, act: h.happened, actorThreadId: actor,
        personThreadId: person.ref, witnesses: Math.max(0, present.length - 1), regardId: `${episodeRef}:${index}` });
      if (PAIR_ACTS.has(h.happened)) person.acts.push({ occurredAt: at, actorThreadId: actor, kind: h.happened, door: "care", source: `${episodeRef}:${index}` });
      // How the child was struck by them in it (the episode's own reading:
      // admire, ordinary, dislike): what time with them felt like, kept so
      // warmth toward them is lived, not given.
      if (typeof h.struck === "string" && STRUCK.includes(h.struck)) person.felt.push({ at, struck: h.struck });
    });
    return Object.freeze({
      bonds: bonds.sort((a, b) => Math.max(b.longing, b.joy ?? 0) - Math.max(a.longing, a.joy ?? 0)).slice(0, 4),
      trust: trust.sort((a, b) => b.knowing - a.knowing).slice(0, 4).map(({ knowing, ...item }) => item),
      standing, lost: [...lost], names: new Map([...people.values()].map((p) => [p.ref, p.name])),
    });
  }
  // The lived record of one person of the childhood, as the World keeps it
  // for its household's World people (P2b, Gemini Dec 28): the years they
  // lived together, the moments they were there, the regard shown, the acts
  // between them, by whom ("self": the child, "them": the person), and how
  // the child was struck by them in each moment (felt).
  // Nothing derived (no knowing, trust or bond): the World's social Body
  // reads these on day one as it read them here, and adult life continues.
  function historyOf(name, { until }) {
    const person = people.get(personRef(name));
    if (person === undefined) return null;
    const cut = Date.parse(until);
    const by = (actor) => (actor === CHILD ? "self" : "them");
    return Object.freeze({
      stays: person.stays.filter((s) => s.from < cut).map((s) => ({ from: iso(s.from), to: s.to === null || s.to > cut ? until : iso(s.to) })),
      met: person.met.filter((m) => m.at < until).map((m) => ({ at: m.at, turns: m.turns })),
      regard: person.regard.filter((r) => r.asOf < until).map((r) => ({ at: r.asOf, act: r.act, by: by(r.actorThreadId), witnesses: r.witnesses })),
      acts: person.acts.filter((a) => a.occurredAt < until).map((a) => ({ at: a.occurredAt, act: a.kind, by: by(a.actorThreadId), door: a.door })),
      felt: person.felt.filter((f) => f.at < until).map((f) => ({ at: f.at, struck: f.struck })),
    });
  }
  return Object.freeze({ live, loci, historyOf });
}
