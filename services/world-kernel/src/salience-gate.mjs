// Role in Fibre: Evaluates whether a situated opportunity crosses a Thread
// salience threshold given its current Body regulation frame.
import {
  assertId,
  assertNonEmpty,
  assertPlainObject,
} from "./persistence-common.mjs";

// Glad of someone liked from this far toward full (as GLAD_FROM in interoceptive-cognition).
const GLAD_FROM = 0.3;

function observedEventInvolves(event, subjectRefs) {
  if (typeof event?.counterpartyThreadId === "string") {
    return subjectRefs.has(event.counterpartyThreadId);
  }
  if (Array.isArray(event?.counterpartyThreadIds)) {
    return event.counterpartyThreadIds.some((threadId) => subjectRefs.has(threadId));
  }
  return false;
}

export function evaluateSalience({ opportunity, situatedPercept, regulationFrame = null }) {
  assertPlainObject("salience opportunity", opportunity);
  assertNonEmpty("salience opportunity.kind", opportunity.kind);
  if (!Array.isArray(opportunity.subjectRefs) || opportunity.subjectRefs.length === 0) {
    throw new TypeError("salience opportunity.subjectRefs must not be empty");
  }
  const subjectRefs = new Set();
  for (const ref of opportunity.subjectRefs) {
    assertId("salience opportunity.subjectRef", ref);
    subjectRefs.add(ref);
  }
  if (subjectRefs.size !== opportunity.subjectRefs.length) {
    throw new TypeError("salience opportunity.subjectRefs must be unique");
  }

  assertPlainObject("salience Situated Percept", situatedPercept);
  assertId("salience Situated Percept.observerThreadId", situatedPercept.observerThreadId);
  assertPlainObject("salience Situated Percept.setting", situatedPercept.setting);
  if (regulationFrame !== null) {
    assertPlainObject("salience RegulationFrame", regulationFrame);
    if (!Array.isArray(regulationFrame.drives)) {
      throw new TypeError("salience RegulationFrame.drives must be an array");
    }
  }

  const anchors = [];
  const observableCues = opportunity.observableCues ?? [];
  if (!Array.isArray(observableCues)) {
    throw new TypeError("salience opportunity.observableCues must be an array");
  }
  for (const cue of observableCues) {
    if (cue !== "unexpected_observable") {
      throw new TypeError("salience opportunity.observableCues contains an unsupported cue");
    }
  }
  if (observableCues.includes("unexpected_observable")) {
    anchors.push("unexpected_observable");
  }

  if (situatedPercept.setting.mode === "mediated") {
    anchors.push("mediated_shared_context");
  }

  const participantRefs = new Set(situatedPercept.setting.participantRefs ?? []);
  if ([...subjectRefs].some((ref) => participantRefs.has(ref))) {
    anchors.push("planned_presence");
  }

  if ((situatedPercept.recentEvents ?? []).some((event) =>
    observedEventInvolves(event, subjectRefs))) {
    anchors.push("recent_observable_history");
  }
  if((situatedPercept.observed??[]).some(person=>
    subjectRefs.has(person.threadId)&&person.familiarity?.noticedBeforeCount>0)){
    anchors.push("recognized_person");
  }

  // What the Body itself presses with decides (core marks each drive
  // `pressing` by that family's inherited threshold); the gate names no
  // family's number. Frames from before carry no `pressing` and are read as
  // they always were.
  const drives = regulationFrame?.drives ?? [];
  const personOf = (drive) => drive.targetRef?.startsWith("person:") ? drive.targetRef.slice("person:".length) : null;
  // Where an inherited direction names a kind of target (or none), a pull
  // toward a person is this Body's only when that kind is people.
  const TARGET_KINDS = new Set(["people", "places", "ideas", "things", "work", "world", "undirected"]);
  const directedAtPeople = (drive) => !TARGET_KINDS.has(drive.inheritedDirection) || drive.inheritedDirection === "people";

  // Restlessness channelled to someone new just noticed (a percept and a felt urge together).
  const exploration = drives.find((drive) => drive.family === "exploration" && personOf(drive) === null
    && drive.pressure > 0);
  const novelNoticedPerson=(situatedPercept.observed??[]).some(person=>
    subjectRefs.has(person.threadId)&&person.name===null
    &&(situatedPercept.recentEvents??[]).some(event=>
      event.kind==="encounter"
      &&event.noticedArrivalThreadIds?.includes(person.threadId)));
  if(exploration!==undefined&&novelNoticedPerson){
    anchors.push("novel_person_under_exploration_pressure");
  }
  // A pull toward someone here that presses, by any family that draws this
  // Body to people (curiosity about them, missing them, where it stands with
  // them): worth considering, never an obligation to approach. Wariness keeps
  // away and earns nothing here.
  // Someone it likes, here: glad of them, which presses nothing (liking, D;
  // Gemini's audit, Dec 30) yet is worth noticing as any pull is.
  const legacyPull = (drive) => drive.attained ? drive.pressure >= 0.05 : drive.felt !== false && drive.pressure > 0;
  const gladOf = (drive) => drive.liked === true && drive.attained === true && drive.felt !== false && (drive.progressError ?? 0) >= GLAD_FROM;
  const towardPresent = drives.filter((drive) => subjectRefs.has(personOf(drive))
    && drive.orientation === "approach" && directedAtPeople(drive)
    && (gladOf(drive) || (drive.pressing === undefined ? legacyPull(drive) : drive.pressing)));
  if (towardPresent.length > 0) anchors.push("felt_toward_person");
  // Its own need for company, when it presses.
  const socialContact = drives.find((drive) => drive.family === "social_contact"
    && drive.orientation === "approach" && personOf(drive) === null && drive.attained !== true
    && (drive.pressing === undefined ? drive.pressure >= 0.4 : drive.pressing));
  if (socialContact !== undefined) {
    anchors.push("social_contact_pressure");
  }

  const regulationRefs = [
    ...(exploration?.evidenceRefs ?? []),
    ...(socialContact?.evidenceRefs ?? []),
    ...towardPresent.flatMap((drive) => drive.evidenceRefs ?? []),
  ];
  // Preserve the actual mechanical inputs even when cognition was skipped.
  // Null means unavailable; an empty drive list means no relevant drive was present.
  const bodyAtGate=regulationFrame===null?null:Object.freeze({
    asOf:regulationFrame.asOf??null,
    drives:Object.freeze(drives
      .filter(drive=>["social_contact","exploration"].includes(drive.family)||subjectRefs.has(personOf(drive)))
      .map(drive=>Object.freeze({
        family:drive.family,orientation:drive.orientation,
        pressure:drive.pressure,
        ...(drive.targetRef===undefined?{}:{targetRef:drive.targetRef}),
        ...(drive.pressing===undefined?{}:{pressing:drive.pressing}),
        evidenceRefs:Object.freeze([...(drive.evidenceRefs??[])]),
      }))),
  });
  return Object.freeze({
    outcome:anchors.length === 0 ? "background" : "salient",
    opportunityKind:opportunity.kind,
    subjectRefs:Object.freeze([...subjectRefs]),
    anchors:Object.freeze(anchors),
    bodyAtGate,
    sourceReferences:Object.freeze([
      ...new Set([...(situatedPercept.sourceReferences ?? []), ...regulationRefs]),
    ]),
  });
}
