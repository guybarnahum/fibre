// Role in Fibre: Stateless target-presence and social-resonance helpers for the
// Body regulation core (`intrinsic-regulation.mjs`).
// Normalizes presence targets and evaluates predictive presence gaps and
// observable social-cue resonance without reading inherited genome positions.
import {
  nonEmpty,
  normalizeRefs,
  plainObject,
  unit,
} from "./percept-frame-normalization.mjs";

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

function round(value) {
  return Math.round(Math.max(0, Math.min(1, value)) * 1_000_000) / 1_000_000;
}

export function normalizeTarget(value, index) {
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

export function presenceDrive(target, percept, profile, buildDrive) {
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

  return buildDrive({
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

export function socialResonance(percept, profile) {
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
