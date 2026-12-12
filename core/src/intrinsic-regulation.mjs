// Role in Fibre: The single Body regulation core (ADR-0030/0036/0037/0038/0043).
// Evaluates normalized World percepts against a Thread's inherited genome loci
// (gain, felt threshold, persistence, direction) and emits felt urges/drives.
// No other module in Fibre may compute felt needs, satisfactions, or rewards.
import {URGE_FAMILY_BY_NAME,SPECIES_STANDARD_ORIENTATION} from "./inherited-urges.mjs";
import {normalizeOrganismPolicy,organismPolicyDigest,legacySensitivity} from "./organism-policy.mjs";
const ORIENTATIONS = new Set(["approach", "avoid", "maintain"]);
const TARGET_KINDS = new Set(["place", "entity", "mediated", "activity", "obligation"]);
const PRESENCE_RELATIONS = new Set([
  "at",
  "with",
  "near",
  "away_from",
  "connected_to",
  "available_for",
]);

const DEFAULT_SENSITIVITY = Object.freeze({
  thermal: 1,
  energy: 1,
  rest: 1,
  sensory: 1,
  presence: 1,
  social: 1,
  exploration: 1,
});

export const THREAD_SPECIES_PROFILE = Object.freeze({
  species: "thread",
  thermalComfortC: Object.freeze([18, 27]),
  thermalShoulderC: 10,
  energyFloor: 0.45,
  fatigueThreshold: 0.65,
  sensoryComfort: Object.freeze({
    soundLoad: 0.65,
    crowding: 0.75,
    lightMin: 0.08,
    lightMax: 0.95,
    opennessMin: 0.08,
    // What a Body inherited to turn from presses it sooner (ambience dry run,
    // Nov 29): a "quiet" Body is pressed by a lively room, not only a din;
    // only glare presses a "dimness" Body; "busy" presses "space".
    sensitive: Object.freeze({ soundLoad: 0.45, crowding: 0.6, lightMax: 0.85 }),
  }),
  explorationNoveltyFloor: 0.35,
  // The itch of unfinished learning (ADR-0041): it builds over these hours
  // after stopping, holds, and after a week lets go by half each week.
  masteryItchBuildHours: 12,
  masteryItchHoldHours: 168,
  // At the earliest grounded 2-hour social gap pressure is 0.8*2/24 = 0.0667.
  // The same 0.05 awareness baseline applies to every Thread, regardless of birth version.
  speciesFeltThreshold: 0.05,
  speciesFeltThresholdOctaves: 2,
  speciesFeltThresholdCeiling: 0.85,
  speciesPersistenceHalfLifeSeconds: 3600,
  sensitivityEnvelope: Object.freeze([0.85, 1.15]),
});

const BASELINE_KEYS = Object.freeze({
  regulatorThermalSensitivity: "thermal",
  regulatorEnergySensitivity: "energy",
  regulatorRestSensitivity: "rest",
  regulatorSensorySensitivity: "sensory",
  regulatorPresenceSensitivity: "presence",
  regulatorSocialSensitivity: "social",
  regulatorExplorationSensitivity: "exploration",
});

function plainObject(name, value) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new TypeError(`${name} must be an object`);
  }
  return value;
}

function finite(name, value) {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new TypeError(`${name} must be a finite number`);
  }
  return value;
}

function unit(name, value) {
  finite(name, value);
  if (value < 0 || value > 1) throw new TypeError(`${name} must be between 0 and 1`);
  return value;
}

function nonEmpty(name, value) {
  if (typeof value !== "string" || value.trim() === "") {
    throw new TypeError(`${name} must be a non-empty string`);
  }
  return value;
}

function isoTimestamp(name, value) {
  nonEmpty(name, value);
  if (Number.isNaN(Date.parse(value))) throw new TypeError(`${name} must be an ISO timestamp`);
  return value;
}

function clamp01(value) {
  return Math.max(0, Math.min(1, value));
}

function round(value) {
  return Math.round(clamp01(value) * 1_000_000) / 1_000_000;
}

function roundSigned(value) {
  return Math.round(Math.max(-1, Math.min(1, value)) * 1_000_000) / 1_000_000;
}

function excess(value, comfort) {
  if (value <= comfort) return 0;
  return (value - comfort) / Math.max(0.000001, 1 - comfort);
}

// Which of a place's channels each inherited sensory direction is sensitive
// to; "bustle" is sound and crowding together, motion felt as both.
const SENSORY_OWN = Object.freeze({
  quiet: Object.freeze(["sound"]), dimness: Object.freeze(["light"]),
  space: Object.freeze(["crowding"]), reduced_motion: Object.freeze(["crowding", "bustle"]),
});

// What a place presses on the senses: the worst of its channels, each past
// its comfort limit. With an inherited direction, that direction's own
// channels are judged at the sensitive limits; with none, every channel at
// the species limits, as the Body has always felt it.
export function sensoryExposure(environment, direction = null) {
  const comfort = THREAD_SPECIES_PROFILE.sensoryComfort;
  const own = new Set(SENSORY_OWN[direction] ?? []);
  const limit = (channel, species, sensitive) => own.has(channel) ? sensitive : species;
  const { soundLoad, crowding, lightLevel, openness } = environment;
  const signals = [];
  if (soundLoad !== undefined) signals.push(excess(soundLoad, limit("sound", comfort.soundLoad, comfort.sensitive.soundLoad)));
  if (crowding !== undefined) signals.push(excess(crowding, limit("crowding", comfort.crowding, comfort.sensitive.crowding)));
  if (own.has("bustle") && soundLoad !== undefined && crowding !== undefined)
    signals.push(excess((soundLoad + crowding) / 2, comfort.sensitive.crowding));
  if (lightLevel !== undefined) {
    const lightMax = limit("light", comfort.lightMax, comfort.sensitive.lightMax);
    signals.push(clamp01(lightLevel < comfort.lightMin ? (comfort.lightMin - lightLevel) / comfort.lightMin
      : lightLevel > lightMax ? (lightLevel - lightMax) / (1 - lightMax) : 0));
  }
  if (openness !== undefined)
    signals.push(clamp01(openness < comfort.opennessMin ? (comfort.opennessMin - openness) / comfort.opennessMin : 0));
  return signals.length === 0 ? null : clamp01(Math.max(...signals));
}

function outsideBand(value, low, high, shoulder) {
  if (value < low) return clamp01((low - value) / shoulder);
  if (value > high) return clamp01((value - high) / shoulder);
  return 0;
}

function normalizeRefs(name, value) {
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
    novelty: optionalUnit("perceptFrame.exploration.novelty", value.novelty),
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
        evidenceRefs: normalizeRefs(`${name}.evidenceRefs`, person.evidenceRefs),
      };
    }),
  };
}


function normalizeUrgeAvailability(value={}){
  plainObject("perceptFrame.urgeAvailability",value);
  for(const [family,orientations] of Object.entries(value)){
    if(!URGE_FAMILY_BY_NAME.has(family))throw new TypeError("unknown urge availability family");
    plainObject("urge availability family",orientations);
    for(const [orientation,item] of Object.entries(orientations)){
      if(!URGE_FAMILY_BY_NAME.get(family).orientations.includes(orientation)
        ||!item||!["available","absent","unknown"].includes(item.state))
        throw new TypeError("urge availability evidence is invalid");
      normalizeRefs("urge availability evidenceRefs",item.evidenceRefs??[]);
      if(item.state!=="unknown"&&(!item.evidenceRefs||item.evidenceRefs.length===0))
        throw new TypeError("known availability needs evidence");
    }
  }
  return value;
}

function normalizeUrgeTriggers(value=[]){
  if(!Array.isArray(value))throw new TypeError("urge triggers must be an array");
  return value.map(item=>{
    const family=URGE_FAMILY_BY_NAME.get(item?.family);
    if(family?.kind!=="triggered"||!family.orientations.includes(item.kind))
      throw new TypeError("urge trigger family/kind invalid");
    const pressure=unit("urge trigger pressure",item.pressure);
    const evidenceRefs=normalizeRefs("urge trigger evidenceRefs",item.evidenceRefs);
    if(evidenceRefs.length===0)throw new TypeError("urge trigger must cite admitted evidence");
    // A trigger may point at the person who caused it.
    const personRef=item.personRef===undefined?null:nonEmpty("urge trigger personRef",item.personRef);
    return {family:item.family,kind:item.kind,pressure,evidenceRefs,personRef};
  });
}

// A place felt by the direction this Body inherited (ambience, Nov 30): its
// own sensory channels at the sensitive limits, and only the side of warmth
// it turns from. A calm place while what earlier places left drains is
// settling, felt as relief by how much is draining.
function inheritedPlacePressure(item,direction,percept,sensitivity){
  if(percept===null||direction===null)return item.pressure;
  if(item.family==="sensory_load")return (sensoryExposure(percept.environment,direction)??0)*sensitivity.sensory;
  if(item.family==="thermal_comfort"){
    const t=percept.environment.temperatureC,[low,high]=THREAD_SPECIES_PROFILE.thermalComfortC;
    if((direction==="warmth"&&t>high)||(direction==="cooling"&&t<low))return 0;
  }
  return item.pressure;
}

function feltUrges({drives,policy,urgeProjection,previousUrges=[],asOf,percept=null,sensitivity=DEFAULT_SENSITIVITY}){
  const projection=new Map((urgeProjection??[]).map(item=>[item.family,item]));
  const elapsed=(at,since)=>Math.max(0,(Date.parse(at)-Date.parse(since))/1000);
  return drives.map(item=>{
    if(!URGE_FAMILY_BY_NAME.has(item.family))return item;
    const family=URGE_FAMILY_BY_NAME.get(item.family);
    const gene=projection.get(item.family)??null;
    const inherited=gene!==null&&policy.inheritedSpread!==0;
    const triggerKind=item.triggerKind??null;
    const matched=inherited&&(family.kind==="directional"||gene.orientation===triggerKind||item.anyOrientation===true);
    const position=matched?gene.positions:null;
    const gain=position===null?1:2**(position.gain*policy.inheritedSpread);
    const species=THREAD_SPECIES_PROFILE;
    const threshold=Math.min(species.speciesFeltThresholdCeiling,
      species.speciesFeltThreshold*2**(-species.speciesFeltThresholdOctaves
        *(position?.feltThreshold??0)*policy.inheritedSpread));
    const halfLife=species.speciesPersistenceHalfLifeSeconds
      *(2**((position?.persistence??0)*policy.inheritedSpread));
    const previous=previousUrges.find(w=>w.family===item.family
      &&(w.triggerKind??null)===triggerKind
      &&w.targetRef===item.targetRef
      &&w.asOf&&Date.parse(w.asOf)<=Date.parse(asOf)
      &&w.partiallySatisfied===true
      &&Number.isFinite(w.pressure)
      &&Array.isArray(w.evidenceRefs)&&w.evidenceRefs.length>0)??null;
    const residual=previous===null?0:previous.pressure*2**(-elapsed(asOf,previous.asOf)/halfLife);
    const base=inheritedPlacePressure(item,matched?gene.orientation:null,percept,sensitivity);
    const pressure=round(Math.max(base*gain,residual));
    const direction=family.kind==="triggered"?(matched?gene.orientation:"all"):
      inherited?gene.orientation:SPECIES_STANDARD_ORIENTATION[item.family];
    // Settling: nothing here presses, and what earlier places left is felt
    // draining (ambience dry run: relief while a load drains).
    const load=item.family==="sensory_load"?Math.min(1,(percept?.internal.sensoryLoad??0)*gain):0;
    const settling=pressure===0&&load>=threshold;
    // One species threshold: position zero and genome-off match legacy
    // exactly. Attainment remains a positive signal even at zero pressure.
    const felt=pressure>=threshold||item.attained||settling;
    return {...item,pressure,urgency:Math.max(item.urgency,pressure),
      inheritedDirection:direction,
      targetAvailability:family.kind==="directional"?"unknown":"available",
      ...(settling?{attained:true,progressError:roundSigned(load)}:{}),
      felt,
    };
  });
}

// What this Thread is waiting to understand (closure, ADR-0044), as World
// measured it: the pull of each work's open questions, eased while it is set
// down, and the joy of a question lately answered (from 0 to 1).
function normalizeClosure(value) {
  if (value === undefined) return { works: [], understood: 0, evidenceRefs: [] };
  plainObject("perceptFrame.closure", value);
  const works = value.works ?? [];
  if (!Array.isArray(works) || works.length > 3) throw new TypeError("perceptFrame.closure.works must list at most three");
  return {
    works: works.map((item, index) => {
      const name = `perceptFrame.closure.works[${index}]`;
      plainObject(name, item);
      return { workRef: nonEmpty(`${name}.workRef`, item.workRef), pull: unit(`${name}.pull`, item.pull),
        evidenceRefs: normalizeRefs(`${name}.evidenceRefs`, item.evidenceRefs) };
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
    return { workRef: nonEmpty(`${name}.workRef`, item.workRef), hoursSince: hours,
      evidenceRefs: normalizeRefs(`${name}.evidenceRefs`, item.evidenceRefs) };
  }) };
}

function normalizeContact(value) {
  if (value === undefined) return null; // Unknown is not social deprivation.
  plainObject("perceptFrame.contact", value);
  const hours=finite("perceptFrame.contact.observedUnmetHours", value.observedUnmetHours);
  if(hours<0||hours>96)throw new TypeError("contact observedUnmetHours must be 0-96");
  return {
    observedUnmetHours:hours,
    evidenceRefs:normalizeRefs("perceptFrame.contact.evidenceRefs",value.evidenceRefs),
  };
}

// How spent the Body is by social exposure, as World measured it from lived
// talk and messages (0 rested, 1 exhausted). Unknown is not exhaustion.
function normalizeSocialEnergy(value) {
  if (value === undefined) return null;
  plainObject("perceptFrame.socialEnergy", value);
  return {
    depletion:unit("perceptFrame.socialEnergy.depletion", value.depletion),
    evidenceRefs:normalizeRefs("perceptFrame.socialEnergy.evidenceRefs", value.evidenceRefs),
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

// Others this Thread has in mind (their shoes, ADR-0043): what is happening
// or just happened to someone it knows of, as World measured it, felt
// through the family its own life would feel it through; the size is signed
// (good or bad for them), the attitude is its warmth toward them. An open
// fate is someone it left in danger, eased as missing eases.
const VICARIOUS_FAMILIES = Object.freeze(["safety_threat", "standing", "attachment_proximity", "mastery_itch"]);
function normalizeOthers(value) {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > 4) throw new TypeError("perceptFrame.others must list at most four");
  return value.map((other, index) => {
    const name = `perceptFrame.others[${index}]`;
    plainObject(name, other);
    if (!VICARIOUS_FAMILIES.includes(other.family)) throw new TypeError(`${name}.family is not felt for others`);
    const signed = (field) => { const v = finite(`${name}.${field}`, other[field]); if (v < -1 || v > 1) throw new TypeError(`${name}.${field} must be -1..1`); return v; };
    return {
      otherRef: nonEmpty(`${name}.otherRef`, other.otherRef),
      family: other.family,
      size: signed("size"),
      attitude: signed("attitude"),
      situation: nonEmpty(`${name}.situation`, other.situation),
      open: other.open === true,
      closeToHome: optionalUnit(`${name}.closeToHome`, other.closeToHome) ?? 0,
      evidenceRefs: normalizeRefs(`${name}.evidenceRefs`, other.evidenceRefs),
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
        return { level: unit("perceptFrame.standing.self.frustration.level", value.self.frustration.level),
          baseline: unit("perceptFrame.standing.self.frustration.baseline", value.self.frustration.baseline) };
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
  const signed = (name, x) => { const v = finite(name, x); if (v < -1 || v > 1) throw new TypeError(`${name} must be -1..1`); return v; };
  return { level:signed("perceptFrame.mood.level", value.level), baseline:signed("perceptFrame.mood.baseline", value.baseline),
    evidenceRefs:normalizeRefs("perceptFrame.mood.evidenceRefs", value.evidenceRefs) };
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
    standing: normalizeStanding(value.standing),
    others: normalizeOthers(value.others),
    mood: normalizeMood(value.mood),
    urgeAvailability:normalizeUrgeAvailability(value.urgeAvailability??{}),
    urgeTriggers:normalizeUrgeTriggers(value.urgeTriggers??[]),
    social: social.map(normalizeSocialCue),
    evidenceRefs: normalizeRefs("perceptFrame.evidenceRefs", value.evidenceRefs),
  };
}

export function threadRegulatorProfile(runtimeBaselines = {}) {
  plainObject("runtimeBaselines", runtimeBaselines);
  const sensitivity = { ...DEFAULT_SENSITIVITY };
  const [minimum, maximum] = THREAD_SPECIES_PROFILE.sensitivityEnvelope;

  for (const [baselineKey, regulatorKey] of Object.entries(BASELINE_KEYS)) {
    if (!(baselineKey in runtimeBaselines)) continue;
    const value = finite(`runtimeBaselines.${baselineKey}`, runtimeBaselines[baselineKey]);
    if (value < minimum || value > maximum) {
      throw new TypeError(
        `runtimeBaselines.${baselineKey} must remain within the Thread species envelope ${minimum}-${maximum}`,
      );
    }
    sensitivity[regulatorKey] = value;
  }

  return { species: THREAD_SPECIES_PROFILE.species, sensitivity };
}

function normalizeTarget(value, index) {
  const name = `targets[${index}]`;
  plainObject(name, value);
  const targetKind = nonEmpty(`${name}.targetKind`, value.targetKind);
  if (!TARGET_KINDS.has(targetKind)) throw new TypeError(`${name}.targetKind is invalid`);
  const orientation = nonEmpty(`${name}.orientation`, value.orientation);
  if (!ORIENTATIONS.has(orientation)) throw new TypeError(`${name}.orientation is invalid`);
  const relation = nonEmpty(`${name}.relation`, value.relation);
  if (!PRESENCE_RELATIONS.has(relation)) throw new TypeError(`${name}.relation is invalid`);

  const actualSatisfaction = value.actualSatisfaction === undefined || value.actualSatisfaction === null
    ? null
    : unit(`${name}.actualSatisfaction`, value.actualSatisfaction);
  if (actualSatisfaction === null && targetKind !== "entity") {
    throw new TypeError(`${name}.actualSatisfaction is required unless presence is sensed from an entity`);
  }
  const predictedSatisfaction = value.predictedSatisfaction === undefined || value.predictedSatisfaction === null
    ? null
    : unit(`${name}.predictedSatisfaction`, value.predictedSatisfaction);

  return {
    targetId: nonEmpty(`${name}.targetId`, value.targetId),
    family: "presence",
    targetKind,
    targetRef: nonEmpty(`${name}.targetRef`, value.targetRef),
    relation,
    orientation,
    actualSatisfaction,
    expectedSatisfaction: unit(`${name}.expectedSatisfaction`, value.expectedSatisfaction),
    predictedSatisfaction,
    urgency: unit(`${name}.urgency`, value.urgency),
    evidenceRefs: normalizeRefs(`${name}.evidenceRefs`, value.evidenceRefs),
  };
}

function drive({ family, targetRef, orientation, pressure, urgency, progressError = 0, predictionError = 0, attained = false, evidenceRefs }) {
  return {
    family,
    targetRef,
    orientation,
    pressure: round(pressure),
    urgency: round(urgency),
    progressError: roundSigned(progressError),
    predictionError: roundSigned(predictionError),
    attained,
    evidenceRefs: [...evidenceRefs],
  };
}

function basalDrives(percept, profile) {
  const species = THREAD_SPECIES_PROFILE;
  const { environment, internal, exploration, evidenceRefs } = percept;
  const drives = [];

  if (environment.temperatureC !== undefined) {
    const thermalPressure = outsideBand(
      environment.temperatureC,
      species.thermalComfortC[0],
      species.thermalComfortC[1],
      species.thermalShoulderC,
    ) * profile.sensitivity.thermal;
    drives.push({...drive({
      family:"thermal_comfort",
      targetRef:"self:thermal-comfort",
      orientation:"maintain",
      pressure:thermalPressure,
      urgency:thermalPressure,
      evidenceRefs,
    }),thermalSide:environment.temperatureC<species.thermalComfortC[0]?"cold":"hot"});
  }

  if (internal.energy !== undefined) {
    const energyPressure = internal.energy >= species.energyFloor
      ? 0
      : ((species.energyFloor - internal.energy) / species.energyFloor) * profile.sensitivity.energy;
    drives.push(drive({
      family:"energy",
      targetRef:"self:energy",
      orientation:"maintain",
      pressure:energyPressure,
      urgency:energyPressure,
      evidenceRefs,
    }));
  }

  if (internal.fatigue !== undefined) {
    const restPressure = internal.fatigue <= species.fatigueThreshold
      ? 0
      : ((internal.fatigue - species.fatigueThreshold) / (1 - species.fatigueThreshold)) * profile.sensitivity.rest;
    drives.push(drive({
      family:"rest",
      targetRef:"self:recovery",
      orientation:"maintain",
      pressure:restPressure,
      urgency:restPressure,
      evidenceRefs,
    }));
  }

  const exposure = sensoryExposure(environment);
  if (exposure !== null) {
    const sensoryPressure = exposure * profile.sensitivity.sensory;
    drives.push(drive({
      family:"sensory_load",
      targetRef:"environment:sensory-load",
      orientation:"avoid",
      pressure:sensoryPressure,
      urgency:sensoryPressure,
      evidenceRefs,
    }));
  }

  // Novelty below the floor is hunger for something new; at or above it,
  // something new has just answered it (ADR-0041), felt as how far above.
  if (exploration.novelty !== undefined) {
    const floor = species.explorationNoveltyFloor;
    const explorationPressure = exploration.novelty >= floor
      ? 0
      : 0.5 * ((floor - exploration.novelty) / floor) * profile.sensitivity.exploration;
    drives.push(drive({
      family:"exploration",
      targetRef:"world:novelty",
      orientation:"approach",
      pressure:explorationPressure,
      urgency:explorationPressure,
      progressError:exploration.novelty >= floor ? exploration.novelty - floor : 0,
      attained:exploration.novelty >= floor,
      evidenceRefs,
    }));
  }

  // Having had enough of the same: a pull toward something new, in whatever
  // direction this Body is inherited to seek it.
  if (exploration.weariness > 0) {
    const restless = 0.5 * exploration.weariness * profile.sensitivity.exploration;
    drives.push(drive({
      family:"exploration",
      targetRef:"self:weariness",
      orientation:"approach",
      pressure:restless,
      urgency:restless,
      evidenceRefs,
    }));
  }

  // The itch of learning left unfinished (ADR-0041): a book it began and has
  // not gone back to stays on its mind. It builds over the first day or two
  // after it stopped, holds, and after a week or so it slowly lets go, as an
  // interrupted task does. Reading on stills it.
  for (const book of percept.mastery.unfinished) {
    const builds = 1 - 2 ** (-book.hoursSince / species.masteryItchBuildHours);
    const lettingGo = 2 ** (-Math.max(0, book.hoursSince - species.masteryItchHoldHours) / species.masteryItchHoldHours);
    const itch = 0.5 * builds * lettingGo;
    drives.push(drive({
      family:"mastery_itch",
      targetRef:`work:${book.workRef}`,
      orientation:"approach",
      pressure:itch,
      urgency:itch,
      evidenceRefs:[...new Set([...evidenceRefs, ...book.evidenceRefs])],
    }));
  }

  // Good news seeks company (ADR-0041): a fresh lift, from something new or
  // from going deeper, is a pull toward someone to tell, as strong at its
  // height as the hunger for company. Whom is the bond's and warmth's to
  // decide; whether to tell, and how much, what foresight imagines.
  const noveltyFloor = species.explorationNoveltyFloor;
  // So is something it has been wondering about coming clear (ADR-0044).
  const lifted = Math.max(
    exploration.novelty !== undefined && exploration.novelty > noveltyFloor ? (exploration.novelty - noveltyFloor) / (1 - noveltyFloor) : 0,
    percept.mastery.competence, percept.closure.understood);
  if (lifted > 0) {
    const share = 0.8 * lifted * profile.sensitivity.social;
    drives.push(drive({
      family:"social_contact",
      targetRef:"self:share",
      orientation:"approach",
      pressure:share,
      urgency:share,
      evidenceRefs,
    }));
  }

  // Closure (ADR-0044): a question a work has left it holding pulls toward
  // the work, felt by this Body's own closure locus whatever it is most
  // inclined to close; an answer come lately is that urge attained.
  for (const work of percept.closure.works) {
    drives.push({...drive({
      family:"closure",
      targetRef:`work:${work.workRef}`,
      orientation:"approach",
      pressure:work.pull,
      urgency:work.pull,
      evidenceRefs:[...new Set([...evidenceRefs, ...work.evidenceRefs])],
    }), anyOrientation:true});
  }
  if (percept.closure.understood > 0) {
    drives.push({...drive({
      family:"closure",
      targetRef:"self:understanding",
      orientation:"approach",
      pressure:0,
      urgency:0,
      progressError:percept.closure.understood,
      attained:true,
      evidenceRefs:[...new Set([...evidenceRefs, ...percept.closure.evidenceRefs])],
    }), anyOrientation:true});
  }

  // Going deeper in what it knows has just satisfied it (ADR-0041): the
  // mastery urge attained, felt as how much.
  if (percept.mastery.competence > 0) {
    drives.push(drive({
      family:"mastery_itch",
      targetRef:"self:competence",
      orientation:"approach",
      pressure:0,
      urgency:0,
      progressError:percept.mastery.competence,
      attained:true,
      evidenceRefs,
    }));
  }

  // Someone new is interesting in their own right: their ways are not yet
  // known. So, less, is someone known whose life has moved on since. The
  // pull is a Body signal; whether it draws this Thread toward that person,
  // or toward new places, ideas or making, is its inherited orientation, and
  // whether it acts on it is its own.
  // So, too, is someone who lately brought it something new (ADR-0041): the
  // same appetite for the new, turned toward a person who feeds it.
  for (const person of exploration.unfamiliarPeople) {
    const unknown = Math.min(1, person.unfamiliarity + 0.5 * person.staleness);
    const allure = 0.5 * Math.min(1, unknown + person.promise) * profile.sensitivity.exploration;
    drives.push({...drive({
      family:"exploration",
      targetRef:`person:${person.personRef}`,
      orientation:"approach",
      pressure:allure,
      urgency:allure,
      evidenceRefs:[...new Set([...evidenceRefs,...person.evidenceRefs])],
    }), ...(person.promise > unknown ? {promising:true}
      : 0.5 * person.staleness > person.unfamiliarity ? {catchingUp:true} : {})});
  }

  // Wariness: the harm still expected of a person, sharper the less they
  // are trusted. A stranger meets some guard, a trusted friend none, and one
  // who hurt it is guarded again, as long as the hurt lasts. It is a Body
  // signal, never a judgment of the person or a refusal.
  for (const person of percept.trust) {
    const wariness = 0.5 * (1 - person.trust) ** 2;
    drives.push({...drive({
      family:"trust",
      targetRef:`person:${person.personRef}`,
      orientation:"avoid",
      pressure:wariness,
      urgency:wariness,
      evidenceRefs:[...new Set([...evidenceRefs,...person.evidenceRefs])],
    }), ...(person.hurt > 0 ? {hurt:person.hurt} : {}), ...(person.revived ? {revived:true} : {})});
  }

  // Missing a person this Thread is bonded to: longing while apart, and the
  // joy of relief when they are here again (attained), in proportion to the
  // bond and to how much they were missed. A stranger is never missed. So,
  // too, a book it has come to know and warm to.
  for (const person of percept.bonds) {
    const felt = (person.present ? person.joy : person.longing) * profile.sensitivity.social;
    drives.push({...drive({
      family:"attachment_proximity",
      targetRef:person.workRef === undefined ? `person:${person.personRef}` : `work:${person.workRef}`,
      orientation:"approach",
      pressure:felt,
      urgency:felt,
      attained:person.present && person.joy > 0,
      evidenceRefs:[...new Set([...evidenceRefs,...person.evidenceRefs])],
    }), ...(person.reminded && !person.present ? {reminded:true} : {})});
  }

  // A place among others (ADR-0037). Toward oneself: frustration when the
  // regard shown lately falls short of what this Body expects, calm (the
  // drive attained) when it matches or exceeds it. Toward a person: a pull to
  // hold one's own with someone who stands above, or who just treated it as
  // less than it expects; attained when they showed it more regard.
  const CALM = 0.15;
  if (percept.standing.self !== null) {
    const { self, gap, acts, frustration: level } = percept.standing.self;
    const known = gap !== null && acts >= 3;
    // Frustration: World's Body level when it measured one, else the gap alone.
    const frustration = level !== null ? level.level : known && gap < -CALM ? Math.min(1, -2 * gap) : 0;
    drives.push({...drive({
      family:"standing",
      targetRef:"self:standing",
      orientation:"approach",
      pressure:frustration * profile.sensitivity.social,
      urgency:frustration,
      progressError:gap ?? 0,
      attained:known && gap >= -CALM && frustration < CALM,
      evidenceRefs:[...new Set([...evidenceRefs,...percept.standing.self.evidenceRefs])],
    }), standingSelf:self, ...(level === null ? {} : { frustration:level })});
  }
  for (const person of percept.standing.people) {
    const pull = (0.4 * Math.max(0, person.status) + Math.max(0, -(person.slight?.gap ?? 0))) * profile.sensitivity.social;
    drives.push({...drive({
      family:"standing",
      targetRef:`person:${person.personRef}`,
      orientation:"approach",
      pressure:pull,
      urgency:pull,
      progressError:person.recognition?.gap ?? person.slight?.gap ?? 0,
      attained:person.recognition !== null,
      evidenceRefs:[...new Set([...evidenceRefs,...person.evidenceRefs])],
    }), status:person.status, ...(person.slight===null?{}:{slight:person.slight.act}),
      ...(person.recognition===null?{}:{recognition:person.recognition.act})});
  }

  // In their shoes (ADR-0043): what happens to someone else is felt as if it
  // were happening to it, damped (it is not), through the same family and
  // the same inherited genes; a liked one's pain is its pain, a disliked
  // one's fall satisfies (the sign turns with attitude). When the Thread has
  // lately lived the same family itself ("close to home", ADR-0043 row 4 /
  // ADR-0045 §6.2), damping eases smoothly from 1/2 toward 1 without ever
  // exceeding first-person intensity. Never attained: it is not its own need met.
  for (const other of percept.others) {
    const damping = VICARIOUS_DAMPING + (1 - VICARIOUS_DAMPING) * other.closeToHome;
    const pressure = Math.min(1, Math.abs(other.size) * Math.abs(other.attitude) * damping);
    const valence = Math.sign(other.size) * Math.sign(other.attitude);
    drives.push({...drive({
      family:other.family,
      targetRef:`other:${other.otherRef}`,
      orientation:"maintain",
      pressure,
      urgency:pressure,
      progressError:valence * pressure,
      evidenceRefs:[...new Set([...evidenceRefs,...other.evidenceRefs])],
    }), vicarious:true, attitude:other.attitude, situation:other.situation,
      ...(other.open ? {open:true} : {}),
      ...(other.closeToHome > 0 ? {closeToHome:other.closeToHome} : {})});
  }

  // A mood is the Body's general tone, felt as sour or light whatever caused
  // it, less the part of how life has been going it has adapted to: most of
  // a good life, less of a hard one (people adapt to good fortune more fully
  // than to hardship; review, Nov 25). A long hardship is still felt.
  if (percept.mood !== null) {
    const { level, baseline } = percept.mood;
    const moved = level - (baseline > 0 ? MOOD_ADAPTED.good : MOOD_ADAPTED.bad) * baseline;
    drives.push({...drive({
      family:"mood",
      targetRef:"self:mood",
      orientation:moved < 0 ? "avoid" : "approach",
      pressure:Math.abs(moved),
      urgency:Math.abs(moved),
      progressError:moved,
      evidenceRefs:[...new Set([...evidenceRefs,...percept.mood.evidenceRefs])],
    }), mood:{ level:percept.mood.level, baseline:percept.mood.baseline }});
  }

  // Time-supported lack of observed reciprocal contact is a Body signal,
  // never itself a feeling, semantic loneliness, or a consent decision.
  if (percept.contact !== null) {
    const contactPressure = Math.min(1, percept.contact.observedUnmetHours / 24)
      * 0.8 * profile.sensitivity.social;
    drives.push(drive({
      family:"social_contact",
      targetRef:"self:connection",
      orientation:"approach",
      pressure:contactPressure,
      urgency:contactPressure,
      evidenceRefs:[...new Set([...evidenceRefs,...percept.contact.evidenceRefs])],
    }));
  }

  // The social battery: depletion is a Body signal from lived exposure, never
  // itself a feeling or a decision to stop talking.
  if (percept.socialEnergy !== null) {
    const depletion = percept.socialEnergy.depletion;
    drives.push(drive({
      family:"social_energy",
      targetRef:"self:social-energy",
      orientation:"maintain",
      pressure:depletion,
      urgency:depletion,
      evidenceRefs:[...new Set([...evidenceRefs,...percept.socialEnergy.evidenceRefs])],
    }));
  }

  return drives;
}

function sensedEntityPresence(target, percept) {
  const cue = percept.social.find((item) => item.entityRef === target.targetRef);
  if (cue === undefined) {
    return {
      satisfaction: target.relation === "away_from" ? 1 : 0,
      evidenceRefs: [],
    };
  }
  let satisfaction;
  if (target.relation === "away_from") satisfaction = 1 - cue.proximity;
  else if (target.relation === "with") satisfaction = Math.max(cue.proximity, cue.contact);
  else satisfaction = cue.proximity;
  return { satisfaction, evidenceRefs: cue.evidenceRefs };
}

function presenceDrive(target, percept, profile) {
  const sensed = target.targetKind === "entity" ? sensedEntityPresence(target, percept) : null;
  const actualSatisfaction = target.actualSatisfaction ?? sensed?.satisfaction;
  const predictedSatisfaction = target.predictedSatisfaction ?? actualSatisfaction;
  const currentGap = 1 - actualSatisfaction;
  const futureGap = 1 - predictedSatisfaction;
  const progressError = actualSatisfaction - target.expectedSatisfaction;
  const predictionError = predictedSatisfaction - 1;
  const behindPenalty = Math.max(0, -progressError);
  const urgencyWeight = 0.5 + (0.5 * target.urgency);
  const pressure = (
    (0.4 * currentGap) +
    (0.4 * futureGap) +
    (0.2 * behindPenalty)
  ) * urgencyWeight * profile.sensitivity.presence;

  return drive({
    family: target.family,
    targetRef: target.targetRef,
    orientation: target.orientation,
    pressure,
    urgency: target.urgency,
    progressError,
    predictionError,
    attained: actualSatisfaction >= 0.95,
    evidenceRefs: [...new Set([...target.evidenceRefs, ...(sensed?.evidenceRefs ?? [])])],
  });
}

function socialResonance(percept, profile) {
  let activation = 0;
  let affiliative = 0;
  let distress = 0;
  const evidenceRefs = new Set();

  for (const cue of percept.social) {
    cue.evidenceRefs.forEach((ref) => evidenceRefs.add(ref));
    const closeness = 0.35 + (0.65 * cue.proximity);
    const familiarWeight = 0.6 + (0.4 * cue.familiarity);
    activation = Math.max(
      activation,
      Math.max(cue.agitation, cue.crying * 0.8, cue.laughter * 0.45) * closeness,
    );
    affiliative = Math.max(
      affiliative,
      Math.max(cue.laughter, cue.calm * 0.6, cue.contact) * closeness * familiarWeight,
    );
    distress = Math.max(
      distress,
      Math.max(cue.crying, cue.agitation) * closeness,
    );
  }

  return {
    activation: round(activation * profile.sensitivity.social),
    affiliative: round(affiliative * profile.sensitivity.social),
    distress: round(distress * profile.sensitivity.social),
    evidenceRefs: [...evidenceRefs],
  };
}

// Mood-congruent appraisal (ADR-0038 B5): a sour mood makes people and the
// new less inviting and others' guardedness weigh more; a good one the
// reverse. It scales the pulls toward people and the new, and wariness the
// other way; never a need it does not touch, and never past half again or
// below half (npm run dry-run:mood: a stronger tint breeds sour spells).
const MOOD_TINT=0.6;
// How much of what happens to another is felt (ADR-0043): it is not happening to it.
const VICARIOUS_DAMPING=0.5;
const MOOD_ADAPTED=Object.freeze({good:0.8,bad:0.4});
function moodTinted(drives,mood){
  const toward=Math.min(1.5,Math.max(0.5,1+MOOD_TINT*mood)),wary=Math.min(1.5,Math.max(0.5,1-MOOD_TINT*mood));
  const scaled=(item,factor)=>({...item,pressure:round(Math.min(1,item.pressure*factor)),
    urgency:round(Math.min(1,item.urgency*factor))});
  return drives.map(item=>{
    if(item.family==="trust"&&item.targetRef.startsWith("person:"))return scaled(item,wary);
    if(item.attained||item.orientation!=="approach")return item;
    if(["attachment_proximity","social_contact"].includes(item.family)
      ||(item.family==="exploration"&&(item.targetRef.startsWith("person:")||item.targetRef==="world:novelty")))
      return scaled(item,toward);
    return item;
  });
}

export function evaluateIntrinsicRegulation({
  perceptFrame,targets=[],runtimeBaselines={},urgeProjection=null,
  organismPolicy=null,previousUrges=[],
}) {
  const percept = normalizePerceptFrame(perceptFrame);
  if (!Array.isArray(targets)) throw new TypeError("targets must be an array");
  const normalizedTargets = targets.map(normalizeTarget);
  if (new Set(normalizedTargets.map((target) => target.targetId)).size !== normalizedTargets.length) {
    throw new TypeError("targets must have unique targetId values");
  }

  const policy=organismPolicy===null?null:normalizeOrganismPolicy(organismPolicy);
  const v2=Array.isArray(urgeProjection)&&urgeProjection.length>0;
  const baselines=policy===null?runtimeBaselines:Object.fromEntries(
    Object.entries(runtimeBaselines).map(([key,value])=>[
      key,key.startsWith("regulator")
        ?v2?1:legacySensitivity(value,policy.inheritedSpread)
        :value,
    ]),
  );
  const profile=threadRegulatorProfile(baselines);
  const basal=[
    ...basalDrives(percept, profile),
    ...normalizedTargets.map((target) => presenceDrive(target, percept, profile)),
  ];
  const triggered=policy===null?[]:percept.urgeTriggers.map(event=>drive({
    family:event.family,targetRef:event.personRef===null?`self:urge:${event.family}:${event.kind}`:`person:${event.personRef}`,
    orientation:"maintain",pressure:event.pressure,urgency:event.pressure,
    evidenceRefs:event.evidenceRefs,
  })).map((item,index)=>({...item,triggerKind:percept.urgeTriggers[index].kind}));
  const rememberedTriggers=policy===null?[]:previousUrges
    .filter(previous=>{
      const family=URGE_FAMILY_BY_NAME.get(previous?.family);
      return family?.kind==="triggered"
        &&family.orientations.includes(previous.triggerKind)
        &&previous.partiallySatisfied===true
        &&Number.isFinite(previous.pressure)
        &&previous.pressure>0
        &&Array.isArray(previous.evidenceRefs)
        &&previous.evidenceRefs.length>0
        &&typeof previous.asOf==="string"
        &&Number.isFinite(Date.parse(previous.asOf))
        &&Date.parse(previous.asOf)<=Date.parse(percept.asOf)
        &&!percept.urgeTriggers.some(event=>event.family===previous.family&&event.kind===previous.triggerKind);
    }).map(previous=>({
      ...drive({family:previous.family,targetRef:previous.targetRef,
        orientation:"maintain",pressure:0,urgency:0,
        evidenceRefs:previous.evidenceRefs}),
      triggerKind:previous.triggerKind,
    }));
  const untinted=policy===null?basal:basal.concat(triggered,rememberedTriggers)
    .filter(item=>policy.enabledFamilies.includes(item.family));
  // Mood colours how everything else is felt (mood-congruent appraisal), by
  // how far it spreads in this Body, noticed or not.
  const moodDrive=untinted.find(item=>item.family==="mood")??null;
  const spread=moodDrive===null?null:policy===null?moodDrive
    :feltUrges({drives:[moodDrive],policy,urgeProjection,asOf:percept.asOf})[0];
  const enabled=spread===null?untinted:moodTinted(untinted,Math.sign(spread.progressError)*Math.min(1,spread.pressure));
  const drives=policy===null?enabled:feltUrges({
    drives:enabled,policy,urgeProjection,previousUrges,asOf:percept.asOf,percept,sensitivity:profile.sensitivity,
  }).map(item=>{
    const family=URGE_FAMILY_BY_NAME.get(item.family);
    if(family?.kind!=="directional")return item;
    const availability=percept.urgeAvailability[item.family]?.[item.inheritedDirection];
    return {...item,targetAvailability:availability?.state??"unknown"};
  });

  const active = drives.filter((item) => item.pressure > 0);
  const maxPressure = active.reduce((maximum, item) => Math.max(maximum, item.pressure), 0);
  const approachPull = drives
    .filter((item) => item.orientation === "approach")
    .reduce((maximum, item) => Math.max(maximum, item.pressure), 0);
  const avoidancePush = drives
    .filter((item) => item.orientation === "avoid")
    .reduce((maximum, item) => Math.max(maximum, item.pressure), 0);
  const attainment = drives.some((item) => item.attained) ? 1 : 0;
  const sensoryLoad = drives.find((item) => item.family === "sensory_load")?.pressure ?? 0;
  const resonance = socialResonance(percept, profile);

  return {
    asOf: percept.asOf,
    species: profile.species,
    ...(policy===null?{}:{organismPolicyVersion:policy.version,organismPolicyDigest:organismPolicyDigest(policy)}),
    drives,
    intrinsicAffect: {
      activation: round(Math.max(maxPressure, resonance.activation)),
      sensoryLoad: round(sensoryLoad),
      approachPull: round(approachPull),
      avoidancePush: round(avoidancePush),
      attainment,
      socialResonance: resonance,
    },
  };
}
