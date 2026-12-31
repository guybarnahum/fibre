// Role in Fibre: Stateless percept-frame validation and normalization for the
// Body regulation core (`intrinsic-regulation.mjs`).
// Validates World-measured percept inputs (environment, internal, exploration,
// mastery, closure, contact, social energy, trust, bonds, vicarious others,
// standing, mood, urge availability/triggers, social cues) without ever reading
// or applying inherited genome positions.
import { URGE_FAMILY_BY_NAME } from "./inherited-urges.mjs";

export function plainObject(name, value) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new TypeError(`${name} must be an object`);
  }
  return value;
}

export function finite(name, value) {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new TypeError(`${name} must be a finite number`);
  }
  return value;
}

export function unit(name, value) {
  finite(name, value);
  if (value < 0 || value > 1) throw new TypeError(`${name} must be between 0 and 1`);
  return value;
}

export function nonEmpty(name, value) {
  if (typeof value !== "string" || value.trim() === "") {
    throw new TypeError(`${name} must be a non-empty string`);
  }
  return value;
}

export function isoTimestamp(name, value) {
  nonEmpty(name, value);
  if (Number.isNaN(Date.parse(value))) throw new TypeError(`${name} must be an ISO timestamp`);
  return value;
}

export function normalizeRefs(name, value) {
  if (!Array.isArray(value)) throw new TypeError(`${name} must be an array`);
  const refs = value.map((item, index) => nonEmpty(`${name}[${index}]`, item));
  if (new Set(refs).size !== refs.length) throw new TypeError(`${name} must contain unique values`);
  return refs;
}

function optionalFinite(name, value) {
  return value === undefined ? undefined : finite(name, value);
}

function optionalUnit(name, value) {
  return value === undefined ? undefined : unit(name, value);
}

function normalizeEnvironment(value = {}) {
  plainObject("perceptFrame.environment", value);
  return {
    temperatureC: optionalFinite("perceptFrame.environment.temperatureC", value.temperatureC),
    lightLevel: optionalUnit("perceptFrame.environment.lightLevel", value.lightLevel),
    soundLoad: optionalUnit("perceptFrame.environment.soundLoad", value.soundLoad),
    crowding: optionalUnit("perceptFrame.environment.crowding", value.crowding),
    openness: optionalUnit("perceptFrame.environment.openness", value.openness),
  };
}

function normalizeInternal(value = {}) {
  plainObject("perceptFrame.internal", value);
  return {
    energy: optionalUnit("perceptFrame.internal.energy", value.energy),
    fatigue: optionalUnit("perceptFrame.internal.fatigue", value.fatigue),
    // What the places it has been lately have left on its senses, a Body
    // level World measured (0 none, toward 1); it drains in calm.
    sensoryLoad: optionalUnit("perceptFrame.internal.sensoryLoad", value.sensoryLoad),
  };
}

function normalizeExploration(value = {}) {
  plainObject("perceptFrame.exploration", value);
  const people = value.unfamiliarPeople ?? [];
  if (!Array.isArray(people) || people.length > 4) {
    throw new TypeError("perceptFrame.exploration.unfamiliarPeople must list at most four people");
  }
  return {
    // Life lived out in the world lately, by its own Body's measure: what the
    // exploration urge is eased by (Constitution, Article XIV: the catch, not
    // the search). `novelty` is its older name, still accepted.
    novelty: optionalUnit("perceptFrame.exploration.lived", value.lived ?? value.novelty),
    // The same life lived, the last hours only: a fresh lift, what is told.
    livedFresh: optionalUnit("perceptFrame.exploration.livedFresh", value.livedFresh),
    // Weariness of what this Thread has been going over, from its own
    // readings of how its recent exchanges held it.
    weariness: optionalUnit("perceptFrame.exploration.weariness", value.weariness) ?? 0,
    // People present whom this Thread hardly knows, or knew and is now out
    // of date with, as World measured it.
    unfamiliarPeople: people.map((person, index) => {
      const name = `perceptFrame.exploration.unfamiliarPeople[${index}]`;
      plainObject(name, person);
      return {
        personRef: nonEmpty(`${name}.personRef`, person.personRef),
        unfamiliarity: unit(`${name}.unfamiliarity`, person.unfamiliarity),
        staleness: optionalUnit(`${name}.staleness`, person.staleness) ?? 0,
        // How much they lately brought it something new (ADR-0041).
        promise: optionalUnit(`${name}.promise`, person.promise) ?? 0,
        // Known by face but not by life: how familiar they are, times how
        // little they have told it of their own life (talk-life probe, Dec 23).
        lifeUnknown: optionalUnit(`${name}.lifeUnknown`, person.lifeUnknown) ?? 0,
        evidenceRefs: normalizeRefs(`${name}.evidenceRefs`, person.evidenceRefs),
      };
    }),
  };
}

function normalizeUrgeAvailability(value = {}) {
  plainObject("perceptFrame.urgeAvailability", value);
  for (const [family, orientations] of Object.entries(value)) {
    if (!URGE_FAMILY_BY_NAME.has(family)) throw new TypeError("unknown urge availability family");
    plainObject("urge availability family", orientations);
    for (const [orientation, item] of Object.entries(orientations)) {
      if (!URGE_FAMILY_BY_NAME.get(family).orientations.includes(orientation)
        || !item || !["available", "absent", "unknown"].includes(item.state)) {
        throw new TypeError("urge availability evidence is invalid");
      }
      normalizeRefs("urge availability evidenceRefs", item.evidenceRefs ?? []);
      if (item.state !== "unknown" && (!item.evidenceRefs || item.evidenceRefs.length === 0)) {
        throw new TypeError("known availability needs evidence");
      }
    }
  }
  return value;
}

// Extra species-level trigger kinds that do not alter frozen urge library
// orientations (ADR-0052 P2: guilted presses remorse across all orientations).
export const EXTRA_TRIGGER_KINDS = Object.freeze({
  remorse: Object.freeze(["guilted"]),
});

export function isAllowedTriggerKind(family, kind) {
  if (family?.kind !== "triggered") return false;
  return family.orientations.includes(kind) || (EXTRA_TRIGGER_KINDS[family.family]?.includes(kind) ?? false);
}

function normalizeUrgeTriggers(value = []) {
  if (!Array.isArray(value)) throw new TypeError("urge triggers must be an array");
  return value.map((item) => {
    const family = URGE_FAMILY_BY_NAME.get(item?.family);
    if (!isAllowedTriggerKind(family, item?.kind)) {
      throw new TypeError("urge trigger family/kind invalid");
    }
    const pressure = unit("urge trigger pressure", item.pressure);
    const evidenceRefs = normalizeRefs("urge trigger evidenceRefs", item.evidenceRefs);
    if (evidenceRefs.length === 0) throw new TypeError("urge trigger must cite admitted evidence");
    // A trigger may point at the person who caused it.
    const personRef = item.personRef === undefined ? null : nonEmpty("urge trigger personRef", item.personRef);
    return { family: item.family, kind: item.kind, pressure, evidenceRefs, personRef };
  });
}

// Open questions left burning by books this Thread is reading (ADR-0044), as
// World measured it: the pull of each work's open questions, eased while it is
// set down, and the joy of a question lately answered (from 0 to 1).
function normalizeClosure(value) {
  if (value === undefined) return { works: [], understood: 0, evidenceRefs: [] };
  plainObject("perceptFrame.closure", value);
  const works = value.works ?? [];
  if (!Array.isArray(works) || works.length > 3) throw new TypeError("perceptFrame.closure.works must list at most three");
  return {
    works: works.map((item, index) => {
      const name = `perceptFrame.closure.works[${index}]`;
      plainObject(name, item);
      return {
        workRef: nonEmpty(`${name}.workRef`, item.workRef),
        pull: unit(`${name}.pull`, item.pull),
        evidenceRefs: normalizeRefs(`${name}.evidenceRefs`, item.evidenceRefs),
      };
    }),
    understood: optionalUnit("perceptFrame.closure.understood", value.understood) ?? 0,
    evidenceRefs: normalizeRefs("perceptFrame.closure.evidenceRefs", value.evidenceRefs ?? []),
  };
}

// Learning this Thread began and has not gone back to (ADR-0041): each a
// book in progress, how many hours since it last read on, and the evidence.
function normalizeMastery(value) {
  if (value === undefined) return { competence: 0, unfinished: [] };
  plainObject("perceptFrame.mastery", value);
  const unfinished = value.unfinished ?? [];
  if (!Array.isArray(unfinished) || unfinished.length > 3) {
    throw new TypeError("perceptFrame.mastery.unfinished must list at most three");
  }
  return {
    // How much going deeper in what it knows has lately satisfied it, as a
    // Body level World measured (0 none, toward 1).
    competence: optionalUnit("perceptFrame.mastery.competence", value.competence) ?? 0,
    unfinished: unfinished.map((item, index) => {
      const name = `perceptFrame.mastery.unfinished[${index}]`;
      plainObject(name, item);
      const hours = finite(`${name}.hoursSince`, item.hoursSince);
      if (hours < 0) throw new TypeError(`${name}.hoursSince must not be negative`);
      return {
        workRef: nonEmpty(`${name}.workRef`, item.workRef),
        hoursSince: hours,
        evidenceRefs: normalizeRefs(`${name}.evidenceRefs`, item.evidenceRefs),
      };
    }),
  };
}

function normalizeContact(value) {
  if (value === undefined) return null; // Unknown is not social deprivation.
  plainObject("perceptFrame.contact", value);
  const hours = finite("perceptFrame.contact.observedUnmetHours", value.observedUnmetHours);
  if (hours < 0 || hours > 96) throw new TypeError("contact observedUnmetHours must be 0-96");
  return {
    observedUnmetHours: hours,
    evidenceRefs: normalizeRefs("perceptFrame.contact.evidenceRefs", value.evidenceRefs),
  };
}

// How spent the Body is by social exposure, as World measured it from lived
// talk and messages (0 rested, 1 exhausted). Unknown is not exhaustion.
function normalizeSocialEnergy(value) {
  if (value === undefined) return null;
  plainObject("perceptFrame.socialEnergy", value);
  return {
    depletion: unit("perceptFrame.socialEnergy.depletion", value.depletion),
    evidenceRefs: normalizeRefs("perceptFrame.socialEnergy.evidenceRefs", value.evidenceRefs),
  };
}

// How far this Thread trusts each person it is with or perceives, as World
// measured it from their lived contact and relational acts (0 a stranger);
// how much of that is held down by what they did to it (hurt), and whether a
// new harm has just brought an older one back (revived).
function normalizeTrust(value) {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > 4) throw new TypeError("perceptFrame.trust must list at most four people");
  return value.map((person, index) => {
    const name = `perceptFrame.trust[${index}]`;
    plainObject(name, person);
    return {
      personRef: nonEmpty(`${name}.personRef`, person.personRef),
      trust: unit(`${name}.trust`, person.trust),
      hurt: optionalUnit(`${name}.hurt`, person.hurt) ?? 0,
      revived: person.revived === true,
      evidenceRefs: normalizeRefs(`${name}.evidenceRefs`, person.evidenceRefs),
    };
  });
}

// People this Thread is bonded to, as World measured it from knowing, trust
// and the doors open between them: how much each matters (bond), how much
// they are missed (longing), and whether they are here now. A book it reads
// is bonded the same way (book life, Dec 8), named by its work instead.
function normalizeBonds(value) {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > 7) throw new TypeError("perceptFrame.bonds must list at most four people and three works");
  return value.map((person, index) => {
    const name = `perceptFrame.bonds[${index}]`;
    plainObject(name, person);
    if (typeof person.present !== "boolean") throw new TypeError(`${name}.present must be boolean`);
    if ((person.personRef === undefined) === (person.workRef === undefined)) throw new TypeError(`${name} names one person or one work`);
    return {
      ...(person.workRef === undefined ? { personRef: nonEmpty(`${name}.personRef`, person.personRef) }
        : { workRef: nonEmpty(`${name}.workRef`, person.workRef) }),
      bond: unit(`${name}.bond`, person.bond),
      longing: unit(`${name}.longing`, person.longing),
      joy: person.joy === undefined ? 0 : unit(`${name}.joy`, person.joy),
      reminded: person.reminded === true,
      present: person.present,
      evidenceRefs: normalizeRefs(`${name}.evidenceRefs`, person.evidenceRefs),
    };
  });
}

// People time with whom has been good for this Thread (liking, D, Dec 30),
// as World measured it: its warmth toward each (damped by any hurt), and
// whether they are here now.
function normalizeLiked(value) {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > 8) throw new TypeError("perceptFrame.liked must list at most eight people");
  return value.map((person, index) => {
    const name = `perceptFrame.liked[${index}]`;
    plainObject(name, person);
    if (typeof person.present !== "boolean") throw new TypeError(`${name}.present must be boolean`);
    return { personRef: nonEmpty(`${name}.personRef`, person.personRef), warmth: unit(`${name}.warmth`, person.warmth),
      present: person.present, evidenceRefs: normalizeRefs(`${name}.evidenceRefs`, person.evidenceRefs) };
  });
}

// Others this Thread has in mind (their shoes, ADR-0043 / ADR-0052): what is
// happening or just happened to someone it knows of, as World measured it, felt
// through the family its own life would feel it through; the size is signed
// (good or bad for them), the attitude is its warmth toward them, vividness
// (-1..1, default 0) eases or damps how near the channel feels, and optional
// doerRef names the third party who did it (e.g. vicarious trust / G4).
const VICARIOUS_FAMILIES = Object.freeze(["safety_threat", "standing", "attachment_proximity", "mastery_itch", "trust"]);
function normalizeOthers(value) {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > 4) throw new TypeError("perceptFrame.others must list at most four");
  return value.map((other, index) => {
    const name = `perceptFrame.others[${index}]`;
    plainObject(name, other);
    if (!VICARIOUS_FAMILIES.includes(other.family)) throw new TypeError(`${name}.family is not felt for others`);
    const signed = (field) => {
      const v = finite(`${name}.${field}`, other[field]);
      if (v < -1 || v > 1) throw new TypeError(`${name}.${field} must be -1..1`);
      return v;
    };
    const vividness = other.vividness === undefined ? 0 : signed("vividness");
    const doerRef = other.doerRef === undefined || other.doerRef === null
      ? null
      : nonEmpty(`${name}.doerRef`, other.doerRef);
    return {
      otherRef: nonEmpty(`${name}.otherRef`, other.otherRef),
      family: other.family,
      size: signed("size"),
      attitude: signed("attitude"),
      situation: nonEmpty(`${name}.situation`, other.situation),
      open: other.open === true,
      closeToHome: optionalUnit(`${name}.closeToHome`, other.closeToHome) ?? 0,
      vividness,
      doerRef,
      evidenceRefs: normalizeRefs(`${name}.evidenceRefs`, other.evidenceRefs),
    };
  });
}

// Self-provocation (ADR-0052 P2): being pushed, pressed past "no", threatened,
// or guilted by a person, felt through this Body's provocation locus.
function normalizeProvocation(value) {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > 4) throw new TypeError("perceptFrame.provocation must list at most four");
  return value.map((item, index) => {
    const name = `perceptFrame.provocation[${index}]`;
    plainObject(name, item);
    const evidenceRefs = normalizeRefs(`${name}.evidenceRefs`, item.evidenceRefs);
    if (evidenceRefs.length === 0) throw new TypeError(`${name}.evidenceRefs must cite admitted evidence`);
    return {
      personRef: nonEmpty(`${name}.personRef`, item.personRef),
      intensity: unit(`${name}.intensity`, item.intensity),
      kind: item.kind === undefined || item.kind === null ? null : nonEmpty(`${name}.kind`, item.kind),
      evidenceRefs,
    };
  });
}

// First-hand safety (exploration-and-caution design, E2): what the world did
// to this Thread itself that is still with it (threat), and what here eases
// it: home and the bond with who is there, a known helper near, distance
// from where it happened.
function normalizeSafety(value) {
  if (value === undefined || value === null) return null;
  plainObject("perceptFrame.safety", value);
  const evidenceRefs = normalizeRefs("perceptFrame.safety.evidenceRefs", value.evidenceRefs);
  if (evidenceRefs.length === 0) throw new TypeError("perceptFrame.safety.evidenceRefs must cite admitted evidence");
  if (typeof value.atHome !== "boolean") throw new TypeError("perceptFrame.safety.atHome must be a boolean");
  return {
    threat: unit("perceptFrame.safety.threat", value.threat),
    atHome: value.atHome,
    homeBond: unit("perceptFrame.safety.homeBond", value.homeBond ?? 0),
    helperBond: unit("perceptFrame.safety.helperBond", value.helperBond ?? 0),
    distance: unit("perceptFrame.safety.distance", value.distance ?? 0),
    evidenceRefs,
  };
}

// Stability (ADR-0050): predictability of known people, places, or commitments
// measured by World via sequential prediction errors. `expected` stays strictly
// inside World and is never passed into core.
const STABILITY_TARGET_KINDS = Object.freeze(["person", "place", "commitment"]);
function normalizeStability(value) {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > 4) throw new TypeError("perceptFrame.stability must list at most four targets");
  const seen = new Set();
  return value.map((item, index) => {
    const name = `perceptFrame.stability[${index}]`;
    plainObject(name, item);
    if (!STABILITY_TARGET_KINDS.includes(item.targetKind)) {
      throw new TypeError(`${name}.targetKind must be person, place, or commitment`);
    }
    const targetRef = nonEmpty(`${name}.targetRef`, item.targetRef);
    const key = `${item.targetKind}:${targetRef}`;
    if (seen.has(key)) throw new TypeError(`${name} duplicates stability target ${key}`);
    seen.add(key);
    if (!Number.isSafeInteger(item.observations) || item.observations < 0) {
      throw new TypeError(`${name}.observations must be a non-negative integer`);
    }
    const evidenceRefs = normalizeRefs(`${name}.evidenceRefs`, item.evidenceRefs);
    if (evidenceRefs.length === 0) throw new TypeError(`${name}.evidenceRefs must cite admitted evidence`);
    return {
      targetKind: item.targetKind,
      targetRef,
      instability: unit(`${name}.instability`, item.instability),
      observations: item.observations,
      evidenceRefs,
    };
  });
}

// Where this Thread feels it stands (ADR-0037), as World measured it from the
// regard it perceived: in general (self, from -1 to 1, and gap, how the
// regard it has been shown lately compares with what it expects, null when
// too little was shown), and toward each person (status, from -1 below it to
// 1 above it, with the regard gap of a recent slight or recognition).
function normalizeStanding(value) {
  if (value === undefined) return { self: null, people: [] };
  plainObject("perceptFrame.standing", value);
  const signed = (name, x) => {
    if (typeof x !== "number" || !Number.isFinite(x) || x < -2 || x > 2) throw new TypeError(`${name} must be a bounded number`);
    return x;
  };
  const act = (name, x) => x === null || x === undefined ? null
    : (plainObject(name, x), { act: nonEmpty(`${name}.act`, x.act), gap: signed(`${name}.gap`, x.gap) });
  const self = value.self === undefined ? null : (() => {
    plainObject("perceptFrame.standing.self", value.self);
    return {
      self: signed("perceptFrame.standing.self.self", value.self.self),
      gap: value.self.gap === null ? null : signed("perceptFrame.standing.self.gap", value.self.gap),
      acts: value.self.acts,
      // Frustration as a Body level (body levels B2): its baseline, the gap it
      // will not reconcile, and the level now with recent spikes on it.
      frustration: value.self.frustration === undefined ? null : (() => {
        plainObject("perceptFrame.standing.self.frustration", value.self.frustration);
        return {
          level: unit("perceptFrame.standing.self.frustration.level", value.self.frustration.level),
          baseline: unit("perceptFrame.standing.self.frustration.baseline", value.self.frustration.baseline),
        };
      })(),
      evidenceRefs: normalizeRefs("perceptFrame.standing.self.evidenceRefs", value.self.evidenceRefs),
    };
  })();
  const people = value.people ?? [];
  if (!Array.isArray(people) || people.length > 4) throw new TypeError("perceptFrame.standing.people must list at most four people");
  return {
    self,
    people: people.map((person, index) => {
      const name = `perceptFrame.standing.people[${index}]`;
      plainObject(name, person);
      return {
        personRef: nonEmpty(`${name}.personRef`, person.personRef),
        status: signed(`${name}.status`, person.status),
        slight: act(`${name}.slight`, person.slight),
        recognition: act(`${name}.recognition`, person.recognition),
        evidenceRefs: normalizeRefs(`${name}.evidenceRefs`, person.evidenceRefs),
      };
    }),
  };
}

function normalizeSocialCue(value, index) {
  const name = `perceptFrame.social[${index}]`;
  plainObject(name, value);
  return {
    entityRef: nonEmpty(`${name}.entityRef`, value.entityRef),
    proximity: unit(`${name}.proximity`, value.proximity),
    familiarity: unit(`${name}.familiarity`, value.familiarity),
    laughter: unit(`${name}.laughter`, value.laughter ?? 0),
    crying: unit(`${name}.crying`, value.crying ?? 0),
    agitation: unit(`${name}.agitation`, value.agitation ?? 0),
    calm: unit(`${name}.calm`, value.calm ?? 0),
    contact: unit(`${name}.contact`, value.contact ?? 0),
    evidenceRefs: normalizeRefs(`${name}.evidenceRefs`, value.evidenceRefs ?? []),
  };
}

// Mood (ADR-0038 B5), as World measured it: its level and how life has been
// going, each from -1 (sour) to 1 (good spirits). Unknown is no mood.
function normalizeMood(value) {
  if (value === undefined) return null;
  plainObject("perceptFrame.mood", value);
  const signed = (name, x) => {
    const v = finite(name, x);
    if (v < -1 || v > 1) throw new TypeError(`${name} must be -1..1`);
    return v;
  };
  return {
    level: signed("perceptFrame.mood.level", value.level),
    baseline: signed("perceptFrame.mood.baseline", value.baseline),
    evidenceRefs: normalizeRefs("perceptFrame.mood.evidenceRefs", value.evidenceRefs),
  };
}

export function normalizePerceptFrame(value) {
  plainObject("perceptFrame", value);
  const social = value.social ?? [];
  if (!Array.isArray(social)) throw new TypeError("perceptFrame.social must be an array");
  return {
    asOf: isoTimestamp("perceptFrame.asOf", value.asOf),
    internal: normalizeInternal(value.internal ?? {}),
    environment: normalizeEnvironment(value.environment ?? {}),
    exploration: normalizeExploration(value.exploration ?? {}),
    mastery: normalizeMastery(value.mastery),
    closure: normalizeClosure(value.closure),
    contact: normalizeContact(value.contact),
    socialEnergy: normalizeSocialEnergy(value.socialEnergy),
    trust: normalizeTrust(value.trust),
    bonds: normalizeBonds(value.bonds),
    liked: normalizeLiked(value.liked),
    standing: normalizeStanding(value.standing),
    others: normalizeOthers(value.others),
    provocation: normalizeProvocation(value.provocation),
    safety: normalizeSafety(value.safety),
    stability: normalizeStability(value.stability),
    mood: normalizeMood(value.mood),
    urgeAvailability: normalizeUrgeAvailability(value.urgeAvailability ?? {}),
    urgeTriggers: normalizeUrgeTriggers(value.urgeTriggers ?? []),
    social: social.map(normalizeSocialCue),
    evidenceRefs: normalizeRefs("perceptFrame.evidenceRefs", value.evidenceRefs),
  };
}
