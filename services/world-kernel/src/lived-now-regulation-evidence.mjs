// Role in Fibre: Pure World-fact evidence collectors for exploration continuity
// and lived social-contact hours, extracted from `lived-now-regulation.mjs`.
// Reads no inherited urge positions (preserving the Body single-path contract).
import { createHouseholdReads, householdHomeWith } from "./household-presence.mjs";
import { bondOf, regardOfOther } from "./social-body.mjs";

const MIN_SUSTAINED_SAMENESS_MS = 20 * 60 * 1000;
const MAX_CONTINUITY_WITNESSES = 64;

function sameParticipants(left = [], right = []) {
  if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) return false;
  const a = [...left].sort();
  const b = [...right].sort();
  return a.every((value, index) => value === b[index]);
}

export function classifyExplorationContinuity(previousSituation, currentSituation) {
  if (previousSituation === null || currentSituation === null) {
    return Object.freeze({ grounded: false, reason: "missing_situation" });
  }
  if (previousSituation.location?.kind !== "place" || currentSituation.location?.kind !== "place") {
    return Object.freeze({ grounded: false, reason: "not_at_place" });
  }
  if (previousSituation.location.placeRef !== currentSituation.location.placeRef) {
    return Object.freeze({ grounded: false, reason: "place_changed" });
  }
  if ((previousSituation.mediatedContext ?? null) !== (currentSituation.mediatedContext ?? null)) {
    return Object.freeze({ grounded: false, reason: "mediated_context_changed" });
  }
  if (previousSituation.activity !== currentSituation.activity) {
    return Object.freeze({ grounded: false, reason: "activity_changed" });
  }
  if (!sameParticipants(previousSituation.participantRefs ?? [], currentSituation.participantRefs ?? [])) {
    return Object.freeze({ grounded: false, reason: "participants_changed" });
  }

  const elapsedMs = Date.parse(currentSituation.establishedAt) - Date.parse(previousSituation.establishedAt);
  if (!Number.isFinite(elapsedMs)) {
    return Object.freeze({ grounded: false, reason: "invalid_elapsed_time" });
  }
  if (elapsedMs < MIN_SUSTAINED_SAMENESS_MS) {
    return Object.freeze({ grounded: false, reason: "elapsed_too_short", elapsedMs });
  }
  return Object.freeze({
    grounded: true,
    reason: "sustained_sameness",
    elapsedMs,
    evidenceRefs: Object.freeze([
      previousSituation.situationId,
      currentSituation.situationId,
    ]),
  });
}

export function explorationContinuityForLivedHistory({
  livedNowStore,
  currentSituation,
  maxWitnesses = MAX_CONTINUITY_WITNESSES,
  notBefore = null,
}) {
  if (!livedNowStore || typeof livedNowStore.getPreviousSituation !== "function") {
    throw new TypeError("exploration continuity requires livedNowStore.getPreviousSituation()");
  }
  if (currentSituation === null) {
    return Object.freeze({ grounded: false, reason: "missing_situation" });
  }
  if (notBefore !== null && currentSituation.establishedAt < notBefore) {
    return Object.freeze({ grounded: false, reason: "before_life_epoch" });
  }
  if (!Number.isSafeInteger(maxWitnesses) || maxWitnesses < 1) {
    throw new TypeError("exploration continuity maxWitnesses must be positive");
  }

  let before = currentSituation.establishedAt;
  let last = Object.freeze({ grounded: false, reason: "missing_situation" });
  for (let index = 0; index < maxWitnesses; index += 1) {
    const previous = livedNowStore.getPreviousSituation(currentSituation.threadId, before);
    if (previous === null || (notBefore !== null && previous.establishedAt < notBefore)) {
      return last.reason === "elapsed_too_short"
        ? Object.freeze({ ...last, reason: "history_exhausted" })
        : last;
    }
    const classified = classifyExplorationContinuity(previous, currentSituation);
    if (classified.grounded) return classified;
    if (classified.reason !== "elapsed_too_short") return classified;
    last = classified;
    before = previous.establishedAt;
  }
  return Object.freeze({ ...last, grounded: false, reason: "history_limit" });
}

function requireMethod(owner, name) {
  if (!owner || typeof owner[name] !== "function") {
    throw new TypeError(`${name} is required for LivedNow regulation`);
  }
}

// What eases the need for company between real contact (presence), by what
// this Body inherited to want: time among people, and each message, as the
// share of what had built up that it takes away. "Known" means someone it
// knows must be there (any door open between them).
const EASE = Object.freeze({
  ambient_company: Object.freeze({ company: 1, message: 0, known: false }),
  familiar_person: Object.freeze({ company: 1, message: 0.5, known: true }),
  conversation: Object.freeze({ company: 0.25, message: 0.5, known: false }),
  closeness: Object.freeze({ company: 1, message: 0.25, known: true }),
});
const SPECIES_EASE = Object.freeze({ company: 0.5, message: 0.5, known: true });
const FAMILY_TOGETHER_MS = 30 * 60_000;
// Living in one home: time and place together, and care (as in childhood).
const HOME_DOORS = Object.freeze(["time", "place", "care"]);

// Bounded, provenance-bearing evidence of life without recorded reciprocal contact.
// This is not proof of subjective loneliness or a complete account of a person's social life.
export function collectSocialContactEvidence({
  threadId,
  currentSituation,
  livedNowStore,
  experienceStore,
  asOf = currentSituation?.establishedAt,
  orientation = null,
  ambienceEnabled = false,
  crowdingMap = {},
  ambientCrowd = 0.45,
  ambientEase = 0.55,
  notBefore = null,
  readCache = null,
}) {
  if (currentSituation === null || experienceStore === null || experienceStore === undefined) return null;
  if (currentSituation.threadId !== threadId) throw new TypeError("social contact situation belongs to another Thread");
  if (notBefore !== null && currentSituation.establishedAt < notBefore) return null;
  requireMethod(livedNowStore, "getPreviousSituation");
  requireMethod(experienceStore, "listSocialInteractions");
  requireMethod(experienceStore, "listAcceptedHumanMeetings");
  requireMethod(experienceStore, "listReciprocalConversations");
  requireMethod(experienceStore, "listSocialExposures");
  const end = Date.parse(asOf);
  if (!Number.isFinite(end) || end < Date.parse(currentSituation.establishedAt)) {
    throw new TypeError("regulation asOf precedes the enacted present");
  }
  let before = currentSituation.establishedAt;
  let observedStart = end;
  let firstRef = currentSituation.situationId;
  // The situations lived in the window, newest first, each until the next.
  const segments = [{ situation: currentSituation, start: Date.parse(currentSituation.establishedAt), until: end }];
  // An unobserved long gap cannot be silently counted as deprivation.
  for (let i = 0; i < 8; i++) {
    const prior = livedNowStore.getPreviousSituation(threadId, before);
    if (prior === null || (notBefore !== null && prior.establishedAt < notBefore)) break;
    const at = Date.parse(prior.establishedAt);
    if (!Number.isFinite(at) || at >= observedStart || observedStart - at > 12 * 3600_000) break;
    segments.push({ situation: prior, start: at, until: segments.at(-1).start });
    observedStart = at;
    firstRef = prior.situationId;
    before = prior.establishedAt;
  }
  if (end - observedStart < 2 * 3600_000) return null;
  const recent = experienceStore.listSocialInteractions(threadId, { limit: 8 })
    .filter((item) => item.responseDecision === "accept")
    .map((item) => ({ ref: item.interactionId, occurredAt: item.occurredAt }));
  const window = { since: new Date(observedStart).toISOString(), until: asOf };
  const human = experienceStore.listAcceptedHumanMeetings(threadId, { ...window, limit: 8 })
    .map((item) => ({ ref: item.encounterRef, occurredAt: item.occurredAt }));
  // A conversation the Thread actually took part in is lived reciprocal contact,
  // whether it began by invitation or by choosing to continue an exchange.
  const conversed = experienceStore.listReciprocalConversations(threadId, { ...window, limit: 1 })
    .map((item) => ({ ref: item.encounterRef, occurredAt: item.occurredAt }));
  const ease = orientation === null ? SPECIES_EASE : (EASE[orientation] ?? SPECIES_EASE);
  // Family at home is company (lived-at-home-and-alone design, B): someone of
  // its household home with it, at the start or the end of a stretch. Half an
  // hour or more of it is being together, as a talk is, for a Body eased by
  // company itself; one that wants talk is only eased while it lasts.
  const householdRefs = new Set();
  const household = readCache ?? createHouseholdReads();
  const familyHome = (segment) => {
    const family = [segment.start, segment.until - 1].flatMap((t) =>
      householdHomeWith({ threadId, situation: segment.situation, at: new Date(t).toISOString(), livedNowStore, cache: household }));
    for (const member of family) householdRefs.add(member.relationRef);
    return family.length > 0;
  };
  // A Body that wants closeness is eased at home only as far as it is close
  // to who is there (world-people design, bond-gated closeness): its bond
  // with each, read by the one social Body from their lives together (a
  // childhood record, then adult days). Not a reset by mere presence; no
  // threshold. Household people from before P0 (no World entity) ease as
  // before. Each bond is read once per evidence.
  const bonds = new Map();
  const bondWith = (member, at) => {
    if (typeof member.entityRef !== "string") return 1;
    if (!bonds.has(member.entityRef)) {
      const regard = regardOfOther({ experienceStore, livedNowStore, threadId, other: member.entityRef, at });
      bonds.set(member.entityRef, bondOf({ regard, doors: HOME_DOORS }));
    }
    return bonds.get(member.entityRef);
  };
  const closeAtHome = (segment) => Math.max(0, ...[segment.start, segment.until - 1].flatMap((t) =>
    householdHomeWith({ threadId, situation: segment.situation, at: new Date(t).toISOString(), livedNowStore, cache: household }))
    .map((member) => bondWith(member, asOf)));
  const together = ease.company < 1 ? null : segments.find((segment) =>
    segment.until - segment.start >= FAMILY_TOGETHER_MS && familyHome(segment)
    && (orientation !== "closeness" || closeAtHome(segment) >= 1));
  const family = together === undefined || together === null ? []
    : [{ ref: together.situation.situationId, occurredAt: new Date(together.until).toISOString() }];
  const contact = [...recent, ...human, ...conversed, ...family].filter((item) =>
    Date.parse(item.occurredAt) >= observedStart
    && Date.parse(item.occurredAt) <= end)
    .sort((a, b) => Date.parse(b.occurredAt) - Date.parse(a.occurredAt))[0] ?? null;
  const since = contact === null ? observedStart : Date.parse(contact.occurredAt);
  // A crowd of strangers partly eases a Body inherited to want people around.
  const crowdEases = ambienceEnabled && typeof experienceStore.listAmbience === "function"
    && orientation === "ambient_company";
  // Since then the need builds hour by hour, more slowly among people for a
  // Body that is eased by them; each message sent or received takes away its
  // share of what had built up.
  const company = (segment) => {
    const { situation } = segment;
    if (situation.location?.kind !== "place" || situation.wakefulness === "asleep") return false;
    if (familyHome(segment)) return orientation === "closeness" ? closeAtHome(segment) : true;
    const venueRef = livedNowStore.getWorldPlace?.(threadId, situation.location.placeRef, { required: false })
      ?.physicalVenue?.ref ?? null;
    if (venueRef === null || typeof livedNowStore.listCurrentVenueSituations !== "function") return false;
    const at = new Date(segment.until - 1).toISOString();
    const others = livedNowStore.listCurrentVenueSituations({ venueRef, at, limit: 8, excludeThreadId: threadId });
    return ease.known
      ? others.some((other) => (experienceStore.listOpenDoors?.(threadId, other.threadId, { before: at })?.length ?? 0) > 0)
      : others.length > 0;
  };
  const amongStrangers = (segment) => crowdEases && segment.situation.location?.kind === "place"
    && segment.situation.wakefulness !== "asleep"
    && livedNowStore.getWorldPlace?.(threadId, segment.situation.location.placeRef, { required: false })?.physicalVenue != null
    && experienceStore.listAmbience(threadId, {
      since: new Date(segment.start).toISOString(),
      until: new Date(segment.until).toISOString(),
      limit: 4,
    })
      .some((record) => record.situationId === segment.situation.situationId
        && (crowdingMap[record.crowding] ?? 0) >= ambientCrowd);
  // How fast the need builds in a stretch: company eases it by the share this
  // Body takes from company, scaled by how close it is to them (1 among
  // people a closeness-seeking Body is not close to eases nothing).
  const rateAmong = (among, segment) => among === false || among === 0
    ? (amongStrangers(segment) ? 1 - ambientEase : 1)
    : 1 - ease.company * (among === true ? 1 : among);
  const lived = segments.filter((segment) => segment.until > since).reverse()
    .map((segment) => ({
      start: Math.max(since, segment.start),
      until: segment.until,
      rate: rateAmong(company(segment), segment),
    }));
  const messages = experienceStore.listSocialExposures(threadId, { ...window, limit: 16 })
    .filter((item) => item.kind === "message" && Date.parse(item.at) > since)
    .sort((a, b) => a.at.localeCompare(b.at));
  let unmetMs = 0, clock = since;
  const advance = (to) => {
    for (const segment of lived) {
      unmetMs += Math.max(0, Math.min(to, segment.until) - Math.max(clock, segment.start)) * segment.rate;
    }
    clock = Math.max(clock, to);
  };
  for (const message of messages) {
    advance(Date.parse(message.at));
    unmetMs *= 1 - ease.message;
  }
  advance(end);
  return Object.freeze({
    observedUnmetHours: Math.min(96, Math.max(0, unmetMs / 3600_000)),
    // How fast it builds now, where this Thread is (1: as if alone).
    buildRate: lived.at(-1)?.rate ?? 1,
    evidenceRefs: Object.freeze([...new Set([
      firstRef, currentSituation.situationId,
      ...(contact === null ? [] : [contact.ref]),
      ...messages.slice(-2).map((message) => message.ref),
      ...[...householdRefs].slice(0, 2),
    ])]),
  });
}
