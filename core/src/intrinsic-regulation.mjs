// Role in Fibre: The single Body regulation core (ADR-0030/0036/0037/0038/0043).
// Evaluates normalized World percepts (`percept-frame-normalization.mjs`) against
// a Thread's inherited genome loci (gain, felt threshold, persistence, direction)
// and emits felt urges/drives.
// No other module in Fibre may compute felt needs, satisfactions, or rewards.
import { withoutFaults } from "./regulation-faults.mjs";
import {URGE_FAMILY_BY_NAME,SPECIES_STANDARD_ORIENTATION} from "./inherited-urges.mjs";
import {normalizeOrganismPolicy,organismPolicyDigest,legacySensitivity} from "./organism-policy.mjs";
import {ENMITY_TURN,attitudeFor} from "./happening.mjs";
import { finite, isAllowedTriggerKind, normalizePerceptFrame, plainObject } from "./percept-frame-normalization.mjs";
import { normalizeTarget, presenceDrive, socialResonance } from "./presence-regulation.mjs";
import { safetyDrives } from "./safety-regulation.mjs";

export { normalizePerceptFrame };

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

function clamp01(value) {
  return Math.max(0, Math.min(1, value));
}

function round(value) {
  return Math.round(clamp01(value) * 1_000_000) / 1_000_000;
}

// Never -0 (m1-gate-5, Jan 1: -0 failed World's finite-number check, blocking a plan).
function roundSigned(value) {
  return Math.round(Math.max(-1, Math.min(1, value)) * 1_000_000) / 1_000_000 || 0;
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

// What a place's temperature presses on the skin: how far outside species
// comfort, and only on the side of warmth this Body inherited to turn from.
export function thermalExposure(environment, direction = null) {
  const temperatureC = environment?.temperatureC;
  if (temperatureC === undefined) return null;
  const [low, high] = THREAD_SPECIES_PROFILE.thermalComfortC;
  if ((direction === "warmth" && temperatureC > high) || (direction === "cooling" && temperatureC < low)) return 0;
  return outsideBand(temperatureC, low, high, THREAD_SPECIES_PROFILE.thermalShoulderC);
}

// A place felt by the direction this Body inherited (ambience, Nov 30): its
// own sensory channels at the sensitive limits, and only the side of warmth
// it turns from. A calm place while what earlier places left drains is
// settling, felt as relief by how much is draining.
const STABILITY_DOMAIN_FOR = Object.freeze({ person: "people", place: "places", commitment: "commitments" });
const PROVOCATION_TURN_WEIGHT = Object.freeze({ confront: 1, deflect: 0, withdraw: 0, appease: -1 });

// Genetic enmity turn point (ADR-0052 P2; G, Dec 18): derived strictly inside
// the regulation core from the Thread's provocation locus. Confront turns
// sooner (toward -0.3), appease holds compassion longer (toward -0.8); neutral
// -0.55 when inheritedSpread is 0 or no provocation locus is present.
function enmityTurnAt(urgeProjection, policy) {
  if (policy === null || policy.inheritedSpread === 0) return ENMITY_TURN.species;
  const locus = (urgeProjection ?? []).find((item) => item.family === "provocation") ?? null;
  if (locus === null) return ENMITY_TURN.species;
  const orient = PROVOCATION_TURN_WEIGHT[locus.orientation] ?? 0;
  const gain = locus.positions?.gain ?? 0;
  const raw = ENMITY_TURN.species + ENMITY_TURN.range * (0.5 * orient + 0.5 * gain) * policy.inheritedSpread;
  return Math.max(ENMITY_TURN.min, Math.min(ENMITY_TURN.max, raw));
}

function inheritedPlacePressure(item,direction,percept,sensitivity){
  if(percept===null||direction===null)return item.pressure;
  if(item.family==="sensory_load")return (sensoryExposure(percept.environment,direction)??0)*sensitivity.sensory;
  if(item.family==="thermal_comfort")return (thermalExposure(percept.environment,direction)??0)*sensitivity.thermal;
  if(item.family==="stability"){
    return item.pressure*(STABILITY_DOMAIN_FOR[item.targetKind]===direction?1.15:0.85);
  }
  return item.pressure;
}

// How a locus scales a pressure (gain) and where it starts to be felt (threshold), by inherited spread; dry runs read it here.
export function inheritedFelt({pressure,positions=null,inheritedSpread=1}){
  const s=THREAD_SPECIES_PROFILE,gain=positions===null?1:2**((positions.gain??0)*inheritedSpread);
  const threshold=Math.min(s.speciesFeltThresholdCeiling,s.speciesFeltThreshold*2**(-s.speciesFeltThresholdOctaves*(positions?.feltThreshold??0)*inheritedSpread));
  return Object.freeze({gain,threshold,pressure:pressure*gain,pressing:pressure*gain>=threshold});
}

// Development (core/src/development.mjs): how far lived moments moved a
// locus, on top of what was inherited; the genome itself is never edited.
const unit=value=>Math.max(-1,Math.min(1,value));
const developed=(positions,offset)=>!offset?positions:{...positions,gain:unit((positions?.gain??0)+offset.gain),
  feltThreshold:unit((positions?.feltThreshold??0)+offset.feltThreshold),persistence:unit((positions?.persistence??0)+offset.persistence)};

const LIFE_UNKNOWN_WEIGHT=0.6,LIKED_FULL=0.3; // liking: warmth at which time with someone was fully good (D, Dec 30)
const DRAWN_TO_LIFE=new Set(["closeness","familiar_person"]);
function feltUrges({drives,policy,urgeProjection,previousUrges=[],asOf,percept=null,sensitivity=DEFAULT_SENSITIVITY,development=null}){
  const projection=new Map((urgeProjection??[]).map(item=>[item.family,item]));
  const elapsed=(at,since)=>Math.max(0,(Date.parse(at)-Date.parse(since))/1000);
  return drives.map(item=>{
    if(!URGE_FAMILY_BY_NAME.has(item.family))return item;
    const family=URGE_FAMILY_BY_NAME.get(item.family);
    const gene=projection.get(item.family)??null;
    const inherited=gene!==null&&policy.inheritedSpread!==0;
    const triggerKind=item.triggerKind??null;
    const matched=inherited&&(family.kind==="directional"||gene.orientation===triggerKind||item.anyOrientation===true);
    const position=developed(matched?gene.positions:null,development?.[item.family]);
    const {gain,threshold}=inheritedFelt({pressure:0,positions:position,inheritedSpread:policy.inheritedSpread});
    const halfLife=THREAD_SPECIES_PROFILE.speciesPersistenceHalfLifeSeconds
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
    // One species threshold (genome-off matches legacy). Attainment is felt even at zero pressure,
    // but only what passes this Body's own threshold is pressing.
    const felt=pressure>=threshold||item.attained||settling;
    // Satisfaction shaped by inheritance (organism policy satisfactionByGain):
    // the same gain that scales a pressure scales what satisfies it.
    const satisfied=policy.satisfactionByGain===true&&item.attained===true&&item.progressError>0
      ?{progressError:roundSigned(Math.min(1,item.progressError*gain))}:{};
    // Wanting to know someone's life is felt by a Body inherited to seek
    // people, or to seek closeness with the familiar (social_contact).
    const drawnToLife=item.knowLittle===true&&(direction==="people"||DRAWN_TO_LIFE.has(projection.get("social_contact")?.orientation));
    return {...item,...satisfied,pressure,urgency:Math.max(item.urgency,pressure),
      inheritedDirection:direction,...(drawnToLife?{drawnToLife}:{}),
      targetAvailability:family.kind==="directional"?"unknown":"available",
      ...(settling?{attained:true,progressError:roundSigned(load)}:{}),
      felt,pressing:pressure>=threshold,
    };
  });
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

function basalDrives(percept, profile, { theirShoesAttitude = false, turnAt = ENMITY_TURN.species } = {}) {
  const species = THREAD_SPECIES_PROFILE;
  const { environment, internal, exploration, evidenceRefs } = percept;
  const drives = [];

  const thermal = thermalExposure(environment);
  if (thermal !== null) {
    const thermalPressure = thermal * profile.sensitivity.thermal;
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

  // Life lived out in the world (the percept's `novelty` slot, Article XIV)
  // below the floor is hunger for it; at or above it, what was lived has
  // answered it (ADR-0041), felt as how far above.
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
  // A fresh lift is told (`livedFresh`, the last hours), not the standing
  // level of a full life (lived-out-2, Dec 30: the pull to tell pinned).
  const freshLift = exploration.livedFresh ?? exploration.novelty;
  const lifted = Math.max(
    freshLift !== undefined && freshLift > noveltyFloor ? (freshLift - noveltyFloor) / (1 - noveltyFloor) : 0,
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
  // So, too, is someone met often whose life it still knows little of: what
  // eases it is what they have told of themselves, not time spent near them.
  for (const person of exploration.unfamiliarPeople) {
    const life = LIFE_UNKNOWN_WEIGHT * person.lifeUnknown;
    // Not knowing someone is one thing however read: the strongest, never a sum.
    const unknown = Math.min(1, Math.max(person.unfamiliarity, 0.5 * person.staleness, life));
    const allure = 0.5 * Math.min(1, unknown + person.promise) * profile.sensitivity.exploration;
    drives.push({...drive({
      family:"exploration",
      targetRef:`person:${person.personRef}`,
      orientation:"approach",
      pressure:allure,
      urgency:allure,
      evidenceRefs:[...new Set([...evidenceRefs,...person.evidenceRefs])],
    }), ...(life >= 0.2 && person.lifeUnknown > person.unfamiliarity && life > 0.5 * person.staleness ? {knowLittle:true} : {}),
    ...(person.promise > unknown ? {promising:true} : 0.5 * person.staleness > person.unfamiliarity ? {catchingUp:true} : {})});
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

  // In their shoes (ADR-0043 / ADR-0052): what happens to someone else is felt
  // as if it were happening to it, damped (it is not), through the same family
  // and inherited genes. Vividness (-1..1, default 0) eases or damps how near
  // the channel feels; at vividness 0 this reproduces today's damping exactly.
  // When organismPolicy.theirShoesAttitude is on (P5+), attitudeFor applies the
  // empathy floor and genetic enmity turn point.
  for (const other of percept.others) {
    const effectiveAttitude = theirShoesAttitude
      ? attitudeFor(other.family, other.attitude, { turnAt })
      : other.attitude;
    const damping = (VICARIOUS_DAMPING + (1 - VICARIOUS_DAMPING) * Math.max(other.closeToHome, Math.max(other.vividness, 0)))
      * (1 + Math.min(other.vividness, 0));
    const pressure = Math.min(1, Math.abs(other.size) * Math.abs(effectiveAttitude) * damping);
    const valence = Math.sign(other.size) * Math.sign(effectiveAttitude);
    drives.push({...drive({
      family:other.family,
      targetRef:`other:${other.otherRef}`,
      orientation:"maintain",
      pressure,
      urgency:pressure,
      progressError:valence * pressure,
      evidenceRefs:[...new Set([...evidenceRefs,...other.evidenceRefs])],
    }), vicarious:true, attitude:effectiveAttitude, situation:other.situation,
      ...(other.open ? {open:true} : {}),
      ...(other.closeToHome > 0 ? {closeToHome:other.closeToHome} : {}),
      ...(other.vividness !== 0 ? {vividness:other.vividness} : {}),
      ...(other.doerRef !== null ? {doerRef:other.doerRef} : {})});
  }

  // Self-provocation (ADR-0052 P2): being pushed, pressed past "no", threatened,
  // or guilted by a person; inherited orientation (confront/withdraw/appease/
  // deflect) and gain/threshold are shaped in feltUrges.
  for (const item of percept.provocation) {
    drives.push({...drive({
      family:"provocation",
      targetRef:`person:${item.personRef}`,
      orientation:"maintain",
      pressure:item.intensity,
      urgency:item.intensity,
      evidenceRefs:[...new Set([...evidenceRefs,...item.evidenceRefs])],
    }), ...(item.kind === null ? {} : {provocationKind:item.kind})});
  }

  // Stability (ADR-0050): predictability of known people, places, or commitments.
  // Unknown is not unstable: fewer than 3 observations emit zero pressure.
  // Steady known targets (>= 4 observations, instability <= 0.18) emit attained.
  // Never rescales trust or any other drive in core.
  for (const item of percept.stability) {
    const known = item.observations >= 3;
    const attained = item.observations >= 4 && item.instability <= 0.18;
    const pressure = !known || attained ? 0 : item.instability;
    drives.push({...drive({
      family:"stability",
      targetRef:`${item.targetKind}:${item.targetRef}`,
      orientation:"maintain",
      pressure,
      urgency:pressure,
      progressError:attained ? 1 - item.instability : 0,
      attained,
      evidenceRefs:[...new Set([...evidenceRefs,...item.evidenceRefs])],
    }), targetKind:item.targetKind, observations:item.observations});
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
  // never itself a feeling, semantic loneliness, or a consent decision. It has
  // an object in the people time with whom has been good for it (liking, D,
  // Dec 30); with one of them here, it is glad of them rather than wanting.
  const want = percept.contact === null ? 0 : Math.min(1, percept.contact.observedUnmetHours / 24) * 0.8 * profile.sensitivity.social;
  if (percept.contact !== null) drives.push(drive({family:"social_contact",targetRef:"self:connection",orientation:"approach",
    pressure:want,urgency:want,evidenceRefs:[...new Set([...evidenceRefs,...percept.contact.evidenceRefs])]}));
  for (const person of percept.liked) {
    const share = Math.min(1, person.warmth / LIKED_FULL), pull = person.present ? 0 : want * share;
    drives.push({...drive({family:"social_contact",targetRef:`person:${person.personRef}`,orientation:"approach",pressure:pull,
      urgency:pull,progressError:person.present ? share : 0,attained:person.present,
      evidenceRefs:[...new Set([...evidenceRefs,...person.evidenceRefs])]}),liked:true});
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
  organismPolicy=null,previousUrges=[],development=null,
}) {
  if (!Array.isArray(targets)) throw new TypeError("targets must be an array");
  const normalizedTargets = targets.map(normalizeTarget);
  if (new Set(normalizedTargets.map((target) => target.targetId)).size !== normalizedTargets.length) {
    throw new TypeError("targets must have unique targetId values");
  }

  const policy=organismPolicy===null?null:normalizeOrganismPolicy(organismPolicy);
  const percept=normalizePerceptFrame(perceptFrame);
  const v2=Array.isArray(urgeProjection)&&urgeProjection.length>0;
  const baselines=policy===null?runtimeBaselines:Object.fromEntries(
    Object.entries(runtimeBaselines).map(([key,value])=>[
      key,key.startsWith("regulator")
        ?v2?1:legacySensitivity(value,policy.inheritedSpread)
        :value,
    ]),
  );
  const profile=threadRegulatorProfile(baselines);
  const turnAt=enmityTurnAt(urgeProjection,policy);
  const basal=[
    ...basalDrives(percept, profile, { theirShoesAttitude: policy?.theirShoesAttitude === true, turnAt }),
    ...normalizedTargets.map((target) => presenceDrive(target, percept, profile, drive)),
    ...safetyDrives({ percept, urgeProjection, policy, drive }),
  ];
  const triggered=policy===null?[]:percept.urgeTriggers.map(event=>drive({
    family:event.family,targetRef:event.personRef===null?`self:urge:${event.family}:${event.kind}`:`person:${event.personRef}`,
    orientation:"maintain",pressure:event.pressure,urgency:event.pressure,
    evidenceRefs:event.evidenceRefs,
  })).map((item,index)=>{
    const event=percept.urgeTriggers[index];
    return {
      ...item,
      triggerKind:event.kind,
      ...(event.family==="remorse"&&event.kind==="guilted"?{anyOrientation:true}:{}),
    };
  });
  const rememberedTriggers=policy===null?[]:previousUrges
    .filter(previous=>{
      const family=URGE_FAMILY_BY_NAME.get(previous?.family);
      return isAllowedTriggerKind(family,previous?.triggerKind)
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
      ...(previous.family==="remorse"&&previous.triggerKind==="guilted"?{anyOrientation:true}:{}),
    }));
  const untinted=policy===null?basal:basal.concat(triggered,rememberedTriggers)
    .filter(item=>policy.enabledFamilies.includes(item.family));
  // Mood colours how everything else is felt (mood-congruent appraisal), by
  // how far it spreads in this Body, noticed or not.
  const moodDrive=untinted.find(item=>item.family==="mood")??null;
  const spread=moodDrive===null?null:policy===null?moodDrive
    :feltUrges({drives:[moodDrive],policy,urgeProjection,asOf:percept.asOf,development})[0];
  const enabled=spread===null?untinted:moodTinted(untinted,Math.sign(spread.progressError)*Math.min(1,spread.pressure));
  const drives=policy===null?enabled:feltUrges({
    drives:enabled,policy,urgeProjection,previousUrges,asOf:percept.asOf,percept,sensitivity:profile.sensitivity,development,
  }).map(item=>{
    const family=URGE_FAMILY_BY_NAME.get(item.family);
    if(family?.kind!=="directional")return item;
    const availability=percept.urgeAvailability[item.family]?.[item.inheritedDirection];
    return {...item,targetAvailability:availability?.state??"unknown"};
  });

  const shared=policy?.satisfactionByGain===true?sharedAsFelt(drives,{percept,policy,urgeProjection,development}):drives;
  return regulationFrameOf({percept,profile,policy,drives:shared});
}

// Good news is told as it was felt (organism policy satisfactionByGain;
// Gemini's adult audit, Dec 21): the pull to tell follows the lift as this
// Body felt it, after its own gains, so a lift damped to nothing is not told.
// The social gain then applies as it did.
function sharedAsFelt(drives,{percept,policy,urgeProjection,development=null}){
  const floor=THREAD_SPECIES_PROFILE.explorationNoveltyFloor;
  const attained=(family,targetRef)=>drives.find(item=>item.family===family&&item.targetRef===targetRef&&item.attained)?.progressError??0;
  const felt=Math.max(Math.max(0,attained("exploration","world:novelty"))/(1-floor),attained("mastery_itch","self:competence"),attained("closure","self:understanding"));
  // The lift the share was first sized by (basalDrives), before any gain.
  const fresh=percept.exploration.livedFresh??percept.exploration.novelty;
  const before=Math.max(fresh!==undefined&&fresh>floor?(fresh-floor)/(1-floor):0,percept.mastery.competence,percept.closure.understood);
  const gene=(urgeProjection??[]).find(item=>item.family==="social_contact")??null;
  const {threshold}=inheritedFelt({pressure:0,positions:developed(gene===null||policy.inheritedSpread===0?null:gene.positions,development?.social_contact),inheritedSpread:policy.inheritedSpread});
  return drives.map(item=>{
    if(item.family!=="social_contact"||item.targetRef!=="self:share"||before<=0)return item;
    // Damped as felt, never amplified past it: the social gain applies after.
    const pressure=round(Math.min(1,item.pressure*Math.min(1,Math.min(1,felt)/Math.min(1,before))));
    return {...item,pressure,urgency:pressure,felt:pressure>=threshold,pressing:pressure>=threshold};
  });
}

function regulationFrameOf({percept,profile,policy,drives:all}){
  // A drive that is not a number is left out and named (regulation-faults.mjs).
  const {drives,faults}=withoutFaults(all,percept);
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
    ...(faults.length===0?{}:{faults}),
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
