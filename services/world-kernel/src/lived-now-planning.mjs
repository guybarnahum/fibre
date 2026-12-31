// Role in Fibre: Flight Plan formation, scene comparison, locality discovery, and
// enacted-situation resolution helpers extracted from `LivedNow` (`lived-now-service.mjs`).
//
// Invariants enforced here:
// - A Thread's Flight Plan only sees places, appointments, books, livelihood, and World
//   venues grounded in its own lived history and current locality — never retrospective
//   insertions into past intervals.
// - Body regulation enters planning strictly through `livedRegulationForLivedHistory`
//   -> `feltSocialBody` / `feltOnPlaces` / `projectInteroception` + `ambienceOnPlaces`.
// - Impossible travel timing is rejected by World and offered back to the Thread once.
import { canonicalJson } from "./persistence-common.mjs";
import { formPersonalLivedPlan, neverBeenHereFor } from "./lived-plan-cognition.mjs";
import { couldBringAt } from "./could-bring.mjs";
import { experiencePotentialAt } from "./experience-potential.mjs";
import { appointmentsForPlanning } from "./appointments.mjs";
import {
  ambienceOnPlaces,
  createBodyReadCache,
  livedRegulationForLivedHistory,
  socialBodyLoci,
} from "./lived-now-regulation.mjs";
import { feltOnPlaces, feltSocialBody, projectInteroception } from "./interoceptive-cognition.mjs";
import {
  livedSituationId,
  plannedPositionAt,
  resolveCurrentSituation,
  FLIGHT_PLAN_TRAVEL_INFEASIBLE,
} from "./lived-now.mjs";
import { placeEpisodeRevisionRef } from "./situated-life-evidence.mjs";
import {
  authoredGenesisPlaceLocality,
  genesisContextLocations,
  isModernGenesisPlace,
  isModernGenesisWorldPlace,
} from "./current-thread-location.mjs";
import { booksToContinueAt } from "./scene-glance.mjs";
import { programSittings } from "./venue-schedule.mjs";
import { livelihoodForPlanning } from "./thread-livelihood.mjs";
import { unboundContext } from "./live-world-place.mjs";
import { wantedPeople, whereSeenAgain } from "./wanted-people.mjs";

export const DAY_MS = 24 * 60 * 60 * 1000;
export const FORWARD_PLAN_MS = 12 * 60 * 60 * 1000;
export const MAX_RETROSPECTIVE_WINDOWS = 4;

export class LivedNowCoverageError extends Error {}

function transitProgress(plan, at, position) {
  const instant = Date.parse(at);
  for (let index = 1; index < plan.stops.length; index += 1) {
    const previous = plan.stops[index - 1];
    const next = plan.stops[index];
    if (
      previous.physicalPlaceRef !== position.location.fromPlaceRef ||
      next.physicalPlaceRef !== position.location.toPlaceRef
    ) {
      continue;
    }
    const start = Date.parse(previous.endAt);
    const end = Date.parse(next.startAt);
    if (start <= instant && instant < end) {
      return end === start ? 1 : Math.max(0, Math.min(1, (instant - start) / (end - start)));
    }
  }
  throw new LivedNowCoverageError("Flight Plan has no enacted transit interval at the requested time");
}

export function observationFromPlan(plan, at) {
  const position = plannedPositionAt(plan, at);
  if (position === null) {
    throw new LivedNowCoverageError("Flight Plan has no lived position at the requested time");
  }

  return {
    phase: position.kind,
    location: position.kind === "at_place"
      ? structuredClone(position.location)
      : {
          ...structuredClone(position.location),
          progress: transitProgress(plan, at, position),
        },
    mediatedContext: position.mediatedContext,
    activity: position.activity,
    ...(position.outwardActivity === undefined ? {} : { outwardActivity: position.outwardActivity }),
    ...(position.doing === undefined ? {} : { doing: position.doing }),
    wakefulness: position.wakefulness,
    reason: position.reason,
    participantRefs: [...position.participantRefs],
    evidenceRefs: [...plan.sourceReferences],
  };
}

export function planForEnactment(personalPlan, carePlan, at) {
  if (carePlan?.authority?.constraint === "required" && plannedPositionAt(carePlan, at) !== null) {
    return carePlan;
  }
  return personalPlan;
}

export function planCovers(plan, at) {
  return plan !== null && plannedPositionAt(plan, at) !== null;
}

function sceneFacts(situation) {
  return {
    phase: situation.phase,
    location: situation.phase === "in_transit"
      ? {
          kind: "transit",
          fromPlaceRef: situation.location.fromPlaceRef,
          toPlaceRef: situation.location.toPlaceRef,
        }
      : structuredClone(situation.location),
    mediatedContext: situation.mediatedContext,
    activity: situation.activity,
    outwardActivity: situation.outwardActivity ?? null,
    doing: situation.doing ?? null,
    wakefulness: situation.wakefulness ?? "unknown",
    participantRefs: [...situation.participantRefs].sort(),
  };
}

export function sameEnactedScene(left, right) {
  return canonicalJson(sceneFacts(left)) === canonicalJson(sceneFacts(right));
}

function plannedScene(position) {
  return {
    phase: position.kind,
    location: structuredClone(position.location),
    mediatedContext: position.mediatedContext,
    activity: position.activity,
    outwardActivity: position.outwardActivity ?? null,
    doing: position.doing ?? null,
    wakefulness: position.wakefulness,
    participantRefs: [...position.participantRefs].sort(),
  };
}

function samePlannedScene(left, right) {
  return canonicalJson(plannedScene(left)) === canonicalJson(plannedScene(right));
}

// A plan stop boundary is a real temporal transition even when consecutive
// stops happen to have identical observable activities.
export function crossesStopBoundary(plan, from, to) {
  const start = Date.parse(from), end = Date.parse(to);
  return plan?.stops.some((stop) => [stop.startAt, stop.endAt]
    .some((time) => Date.parse(time) > start && Date.parse(time) <= end)) ?? false;
}

export function currentSituationNeedsReconciliation(livedNowStore, situation, at) {
  if (at === situation.establishedAt) return false;

  const personalPlan = livedNowStore.latestPlan(situation.threadId, "personal", { at });
  if (personalPlan === null) return true;
  const carePlan = livedNowStore.latestPlan(situation.threadId, "care", { at });
  const carePosition = carePlan === null ? null : plannedPositionAt(carePlan, at);
  const sourcePlanRefs = carePosition === null
    ? [personalPlan.planId]
    : [personalPlan.planId, carePlan.planId];
  if (canonicalJson(sourcePlanRefs) !== canonicalJson(situation.sourcePlanRefs)) return true;

  const governingPlan = situation.resolution.governingPlanRef === personalPlan.planId
    ? personalPlan
    : carePlan?.planId === situation.resolution.governingPlanRef
      ? carePlan
      : null;
  if (governingPlan === null) return true;

  const before = plannedPositionAt(governingPlan, situation.establishedAt);
  const now = plannedPositionAt(governingPlan, at);
  return before === null || now === null || !samePlannedScene(before, now)
    || crossesStopBoundary(personalPlan, situation.establishedAt, at)
    || crossesStopBoundary(carePlan, situation.establishedAt, at);
}

export function unchangedPlannedPresent(current, personalPlan, carePlan, at) {
  if (crossesStopBoundary(carePlan, current.establishedAt, at)) return false;
  const governing = planForEnactment(personalPlan, carePlan, at);
  const candidate = resolveCurrentSituation({
    situationId: current.situationId,
    establishedAt: at,
    personalPlan,
    carePlan,
    observation: observationFromPlan(governing, at),
  });
  return canonicalJson({ ...candidate, establishedAt: current.establishedAt })
    === canonicalJson(current);
}

export function enact(livedNowStore, threadId, at, { materialization = null } = {}) {
  const personalPlan = livedNowStore.latestPlan(threadId, "personal", { at });
  if (!planCovers(personalPlan, at)) {
    throw new LivedNowCoverageError("LivedNow requires personal Flight Plan coverage at the requested time");
  }
  const carePlan = livedNowStore.latestPlan(threadId, "care", { at });
  const governingPlan = planForEnactment(personalPlan, carePlan, at);
  const observation = observationFromPlan(governingPlan, at);

  return livedNowStore.enactCurrentSituation({
    threadId,
    situationId: livedSituationId({
      kind: materialization === null ? "ensure_lived_now_v1" : "retrospective_lived_now_v1",
      threadId,
      at,
      governingPlanRef: governingPlan.planId,
      ...(materialization === null ? {} : { materializedAt: materialization.materializedAt }),
    }),
    establishedAt: at,
    observation,
    ...(materialization === null ? {} : { materialization }),
  });
}

export function dormantWindows(from, to) {
  const start = Date.parse(from);
  const end = Date.parse(to);
  const duration = end - start;
  if (duration <= 0) return [];

  const count = Math.min(
    MAX_RETROSPECTIVE_WINDOWS,
    Math.max(1, Math.ceil(duration / DAY_MS)),
  );
  const windows = [];
  let cursor = from;
  for (let index = 0; index < count; index += 1) {
    const endAt = index === count - 1
      ? to
      : new Date(start + Math.round((duration * (index + 1)) / count)).toISOString();
    windows.push({ startAt: cursor, endAt });
    cursor = endAt;
  }
  return windows;
}

function knownPlaceRefsAt(livedNowStore, episodes, threadId, at) {
  const instant = Date.parse(at);
  const situated = episodes
    .filter((episode) => Date.parse(episode.startAt) <= instant)
    .map(placeEpisodeRevisionRef);
  // Genesis contexts with no real venue are not new destinations: a Thread
  // in one may begin there (its starting place), never set out for one.
  const shared = livedNowStore.ensureWorldPlaces(threadId, { recordedAt: at })
    .filter((place) => !unboundContext(place)).map((place) => place.ref);
  const discovered = livedNowStore.listKnownPlaces?.(threadId).map((place) => place.ref) ?? [];
  const told = livedNowStore.listKnownPublicPlaces?.(threadId).map((place) => place.ref) ?? [];
  return [...new Set([...situated, ...shared, ...discovered, ...told])];
}

// A Thread can discover real local destinations from its own situated city.
// Reuse the same grounded sibling-context evidence as World God-view; never
// substitute birthplace or a guessed residence for an unlocated current place.
export function planningLocalityForPlace({ livedNowStore, placeEpisodes, threadId, placeRef } = {}) {
  const direct = livedNowStore.getPrivatePlace?.(threadId, placeRef)
    ?? livedNowStore.getPublicPlace?.(placeRef) ?? null;
  if (direct) return direct;
  const episode = placeEpisodes?.find((item) =>
    placeEpisodeRevisionRef(item) === placeRef) ?? null;
  const worldPlace = placeRef?.startsWith("wpl_")
    ? livedNowStore.getWorldPlace?.(threadId, placeRef, { required: false }) ?? null : null;
  if (worldPlace?.authority === "world-place-v1" && worldPlace.locality && worldPlace.countryCode) {
    return { locality: worldPlace.locality, countryCode: worldPlace.countryCode };
  }
  const authored = authoredGenesisPlaceLocality(episode)
    ?? authoredGenesisPlaceLocality(worldPlace);
  if (authored !== null) return { locality: authored.city, countryCode: authored.countryCode };
  if (!(isModernGenesisPlace(episode) || isModernGenesisWorldPlace(worldPlace))
    || typeof livedNowStore.listLocatedGenesisContexts !== "function") return null;
  const context = genesisContextLocations(
    episode ? [episode] : [], livedNowStore.listLocatedGenesisContexts([threadId]),
    { privatePerspective: true, worldPlaces: worldPlace ? [worldPlace] : [], threadId },
  ).find((item) => item.placeRef === placeRef)?.geography ?? null;
  return context === null ? null
    : { locality: context.city, countryCode: context.countryCode };
}

// One indexed locality read; no extra cognition, retrospective listings or
// implicit presence. The same World venue identity serves planning and meeting.
// With the horizon's end, a listed place's programs on during the horizon are
// shown with it, in its own clock (what is on, not whether to go), and venues
// with a programme on during the horizon go first (M1).
export function planningPublicDiscoveries(livedNowStore, location, at, horizonEnd = null) {
  if (!location || typeof livedNowStore?.listDiscoverablePublicPlaces !== "function") return [];
  const entries = livedNowStore.listDiscoverablePublicPlaces({
    locality: location.locality, countryCode: location.countryCode, limit: 12, at,
  }).filter((place) => place.discovery?.listed === true
    && place.discovery.lastRecommendedAt <= at.slice(0, 10))
    .map((place) => ({
      ref: place.ref,
      description: place.discovery.description,
      activities: place.affordances,
      source: { directory: "World-attested venue", url: place.evidenceRef },
      lastRecommendedAt: place.discovery.lastRecommendedAt,
      ...onDuring(place, at, horizonEnd),
    }));
  if (horizonEnd !== null) {
    entries.sort((a, b) => Number(Boolean(b.onDuringThisHorizon?.length)) - Number(Boolean(a.onDuringThisHorizon?.length)));
  }
  return entries.slice(0, 6);
}

function onDuring(place, at, horizonEnd) {
  if (horizonEnd === null || !place.discovery.programs || typeof place.timeZone !== "string") return {};
  const sittings = programSittings(place.discovery.programs, { startAt: at, endAt: horizonEnd }, place.timeZone);
  return sittings.length === 0 ? {}
    : { onDuringThisHorizon: sittings.slice(0, 8).map(({ day, from, to, what }) => ({ day, from, to, what })) };
}

export function latestGroundedPlaceRef(situatedLifeStore, threadId, at) {
  const instant = Date.parse(at);
  const candidates = situatedLifeStore.listCurrentPlaceEpisodes(threadId)
    .filter((episode) => Date.parse(episode.startAt) <= instant)
    .sort((left, right) => {
      const leftObserved = Math.min(
        instant,
        left.endAt === null ? instant : Date.parse(left.endAt),
      );
      const rightObserved = Math.min(
        instant,
        right.endAt === null ? instant : Date.parse(right.endAt),
      );
      return rightObserved - leftObserved ||
        Date.parse(right.startAt) - Date.parse(left.startAt) ||
        right.episodeId.localeCompare(left.episodeId);
    });
  if (candidates.length === 0) {
    throw new LivedNowCoverageError("Initial LivedNow requires at least one grounded place from admitted life");
  }
  return placeEpisodeRevisionRef(candidates[0]);
}

function latestEventRefAt(worldStore, threadId, at) {
  const instant = Date.parse(at);
  const event = worldStore.listEvents(threadId)
    .filter((candidate) => Date.parse(candidate.occurredAt) <= instant)
    .sort((left, right) =>
      Date.parse(left.occurredAt) - Date.parse(right.occurredAt) ||
      left.sequence - right.sequence)
    .at(-1);
  if (event === undefined) {
    throw new LivedNowCoverageError("Dormant catch-up has no prior Thread-event witness");
  }
  return event.eventId;
}

export function fibreBirthAt(worldStore, threadId) {
  const seed = worldStore.listEvents(threadId)
    .find((event) => event.eventType === "THREAD_SEEDED");
  if (seed === undefined) {
    throw new LivedNowCoverageError("Initial LivedNow requires the canonical Thread birth event");
  }
  return seed.occurredAt;
}

function retrospectivePlan(livedNowStore, threadId, startAt, endAt, materializedAt) {
  return livedNowStore.listPlans(threadId, { kind: "personal" }).find((plan) =>
    plan.authoredAt === startAt &&
    plan.horizonStart === startAt &&
    plan.horizonEnd === endAt &&
    plan.materialization?.mode === "retrospective" &&
    plan.materialization.materializedAt === materializedAt) ?? null;
}

function forwardPlan(livedNowStore, threadId, at) {
  const plan = livedNowStore.latestPlan(threadId, "personal", { at });
  if (
    planCovers(plan, at) &&
    plan.materialization === undefined &&
    Date.parse(plan.horizonEnd) > Date.parse(at)
  ) {
    return plan;
  }
  return null;
}

export function personalPlanForSituation(livedNowStore, situation) {
  // A situation cites its governing plan. Resolve those bounded references,
  // not the Thread's entire accumulated planning history.
  return situation.sourcePlanRefs
    .map((ref) => livedNowStore.getPlan(situation.threadId, ref))
    .filter((plan) => plan?.kind === "personal")
    .sort((a, b) => a.authoredAt.localeCompare(b.authoredAt)
      || a.planId.localeCompare(b.planId))[0] ?? null;
}

export function atPlaceRef(plan, at) {
  const position = plannedPositionAt(plan, at);
  if (position?.kind !== "at_place") {
    throw new LivedNowCoverageError("Dormant catch-up requires an at-place continuity boundary");
  }
  return position.location.placeRef;
}

export function startingPlaceRef(situation) {
  if (situation.phase !== "at_place") {
    throw new LivedNowCoverageError("Dormant catch-up requires an at-place lived anchor");
  }
  return situation.location.placeRef;
}

export function advanceThroughExistingPlan(livedNowStore, current, requestedAt) {
  const plan = personalPlanForSituation(livedNowStore, current);
  if (plan === null) return current;
  if (
    Date.parse(plan.horizonEnd) <= Date.parse(current.establishedAt) ||
    Date.parse(plan.horizonEnd) >= Date.parse(requestedAt) ||
    plannedPositionAt(plan, plan.horizonEnd) === null
  ) {
    return current;
  }
  return enact(livedNowStore, current.threadId, plan.horizonEnd, {
    materialization: {
      mode: "retrospective",
      materializedAt: requestedAt,
    },
  });
}

function planningInteroception({
  livedNowStore,
  worldStore,
  experienceStore,
  threadId,
  startAt,
  readCache = null,
}) {
  const current = livedNowStore.getCurrentSituation(threadId);
  if (current === null) return null;
  const age = Date.parse(startAt) - Date.parse(current.establishedAt);
  // A recent enacted state is evidence for renewal, not a fabricated
  // observation at the future boundary or across a dormant interval.
  if (!Number.isFinite(age) || age < 0 || age > FORWARD_PLAN_MS) return null;
  const thread = worldStore.getThread(threadId, { required: false });
  if (thread === null) return null;
  return livedRegulationForLivedHistory({
    thread,
    livedNowStore,
    currentSituation: current,
    experienceStore,
    readCache,
  });
}

const explorationPersistence = (thread) => thread === null ? 0 : socialBodyLoci(thread).exploration?.persistence ?? 0;

// The Body as the day is planned (Body-drives plan C3): its signals, its
// own words, and how each place it could go is felt, from where World has
// enacted it lately.
function planningBody({ frame, livedNowStore, threadId, placeRefs, couldBring, potential, liveliness = new Map(), seenAgain = new Map() }) {
  if (frame === null) return { interoception: null, body: [], placesFelt: new Map() };
  const visits = new Map();
  for (const situation of livedNowStore.listRecentSituations?.(threadId, { limit: 16 }) ?? []) {
    const ref = situation.location?.kind === "place" ? situation.location.placeRef : null;
    if (ref !== null) visits.set(ref, (visits.get(ref) ?? 0) + 1);
  }
  return {
    interoception: projectInteroception(frame),
    body: feltSocialBody(frame),
    placesFelt: feltOnPlaces(frame, { places: placeRefs, visits, couldBring, potential, liveliness, seenAgain }),
  };
}

export async function formPlan({
  livedNowStore,
  worldStore,
  identityStore,
  semanticStateStore,
  memoryStore,
  situatedLifeStore,
  modelAdapter,
  experienceStore,
  resolveDestinationGeography,
  threadId,
  startAt,
  endAt,
  startingPlace,
  materializedAt = null,
  unobservedSince = null,
}) {
  const existing = materializedAt === null
    ? forwardPlan(livedNowStore, threadId, startAt)
    : retrospectivePlan(livedNowStore, threadId, startAt, endAt, materializedAt);
  if (existing !== null) return existing;

  const placeEpisodes = situatedLifeStore.listCurrentPlaceEpisodes(threadId);
  const ordinaryPlaceRefs = knownPlaceRefsAt(livedNowStore, placeEpisodes, threadId, startAt);
  // A forward-looking Thread may learn of nearby editorial possibilities.
  // Do not retroactively insert today's recommendations into a lived past.
  const currentLocation = materializedAt === null
    ? planningLocalityForPlace({ livedNowStore, placeEpisodes, threadId, placeRef: startingPlace })
    : null;
  // Today's curated World venues are offered only to future planning.
  const guidePlaces = materializedAt === null
    ? planningPublicDiscoveries(livedNowStore, currentLocation, startAt, endAt) : [];
  // Appointments this Thread agreed to in this horizon, and where they are.
  const agreedAppointments = materializedAt === null && experienceStore
    ? appointmentsForPlanning({
      experienceStore, livedNowStore, situatedLifeStore,
      worldReader: worldStore, threadId, from: startAt, to: endAt,
    }) : [];
  // Its life now and where those days are spent; whether to go is its own.
  const livelihood = materializedAt === null && experienceStore
    ? livelihoodForPlanning({ experienceStore, livedNowStore, threadId }) : null;
  // Its Body as it plans, and, when it wants company, whom it would like to
  // see again and where it has itself seen them (liking, D): those places are
  // always among its own, as its livelihood is (Gemini's audit, Dec 31).
  const readCache = createBodyReadCache();
  const frame = planningInteroception({ livedNowStore, worldStore, experienceStore, threadId, startAt, readCache });
  const wantsCompany = (frame?.drives ?? []).some((item) => item.targetRef === "self:connection" && item.felt !== false && item.pressure > 0);
  const planner = materializedAt === null && experienceStore && wantsCompany ? worldStore.getThread(threadId, { required: false }) : null;
  const wanted = planner === null ? new Map() : wantedPeople({ thread: planner, livedNowStore, experienceStore,
    currentSituation: livedNowStore.getCurrentSituation(threadId), at: startAt, readCache });
  const seenAgain = whereSeenAgain({ experienceStore, threadId, wanted, at: startAt });
  const knownRefs = [...new Set([
    ...ordinaryPlaceRefs, startingPlace, ...guidePlaces.map((place) => place.ref),
    ...agreedAppointments.map((item) => item.placeRef),
    ...(livelihood?.placeRef ? [livelihood.placeRef] : []),
    ...seenAgain.keys(),
  ])];
  // Books it has been reading and means to go on with, at the known places
  // where they are kept: whether to go back to one is its own choice.
  const booksToContinue = materializedAt === null && experienceStore
    ? booksToContinueAt({ experienceStore, livedNowStore, threadId, placeRefs: knownRefs }) : [];
  const placeRefs = knownRefs;
  if (placeRefs.length === 0) {
    throw new LivedNowCoverageError("Dormant catch-up has no grounded place available at the lived time");
  }
  if (!placeRefs.includes(startingPlace)) {
    throw new LivedNowCoverageError("Dormant catch-up cannot continue from an ungrounded prior place");
  }

  // The already-authoritative current place may supply local civil time.
  // Only reconstruct shared World context when that time-zone fallback is needed.
  const worldTimeZone = livedNowStore.currentLocationTimeZone?.(threadId)
    ?? livedNowStore.getWorldContext(threadId, { required: false })?.timeZone ?? null;
  // What each place could bring it that would be new to it (E4), World facts.
  // Share one BodyReadCache across couldBringAt (placePeople) and planningInteroception,
  // and read physicalVenue.ref from couldBringAt's own hereCache (0 extra getPublicPlace reads).
  const hereCache = new Map();
  const visitedPlaces = materializedAt === null ? livedNowStore.visitedPlaceKeys?.(threadId) ?? null : null;
  const couldBring = materializedAt === null
    ? couldBringAt({
      threadId, livedNowStore, placeRefs, startAt, endAt, cache: hereCache, readCache,
      neverBeen: visitedPlaces === null ? neverBeenHereFor({ threadId, livedNowStore })
        : ({ ref }) => {
          const venue = hereCache.get(ref)?.place?.physicalVenue?.ref ?? null;
          return venue !== null && !visitedPlaces.has(venue) && !visitedPlaces.has(ref);
        },
    }) : new Map();
  // Where new experience has tended to come its way, and might (E4c).
  const liveliness = materializedAt === null && typeof livedNowStore.publicVenueLiveliness === "function"
    ? livedNowStore.publicVenueLiveliness({
      placeRefs,
      since: new Date(Date.parse(startAt) - 72 * 3_600_000).toISOString(),
      until: startAt,
      cache: readCache,
    }) : new Map();
  const potential = materializedAt === null && experienceStore
    ? experiencePotentialAt({ threadId, livedNowStore, experienceStore, placeRefs, at: startAt, couldBring,
      persistence: explorationPersistence(worldStore.getThread(threadId, { required: false })), readCache }) : new Map();
  const { interoception, body, placesFelt: feltLately } = planningBody({
    couldBring, potential, liveliness, seenAgain, frame,
    livedNowStore,
    threadId,
    placeRefs,
  });
  // How each place has felt to the senses at each part of the day (ambience,
  // when the organism policy feels it), beside how often it has been there.
  const feltAmbience = materializedAt === null && experienceStore ? ambienceOnPlaces({
    thread: worldStore.getThread(threadId, { required: false }),
    experienceStore,
    livedNowStore,
    placeRefs,
    asOf: startAt,
    timeZone: worldTimeZone,
  }) : new Map();
  const placesFelt = new Map([...feltLately, ...[...feltAmbience].map(([ref, line]) =>
    [ref, feltLately.has(ref) ? `${feltLately.get(ref)} ${line}` : line])]);
  const sourceEventRef = latestEventRefAt(worldStore, threadId, startAt);
  // The last execution failure is World evidence, not Thread memory.
  // Reuse it only while the failed frontier still belongs to the current scene.
  const frontier = materializedAt === null
    ? livedNowStore.inspectLivedBoundary?.(threadId) : null;
  const lastRecoveryFailure = frontier?.blockedReason
    && frontier.situationId === livedNowStore.getCurrentSituation(threadId)?.situationId
    ? frontier.blockedReason : null;
  const propose = async (planningRejection) => {
    const plan = await formPersonalLivedPlan({
      threadId,
      authoredAt: startAt,
      horizonEnd: endAt,
      availablePlaceRefs: placeRefs,
      cityGuidePlaces: guidePlaces,
      agreedAppointments,
      booksToContinue,
      livelihood,
      sourceReferences: [sourceEventRef],
      sourceStores: {
        worldStore, identityStore, semanticStateStore, memoryStore,
        situatedLifeStore, livedNowStore,
        ...(experienceStore === null || experienceStore === undefined ? {} : { experienceStore }),
      },
      modelAdapter,
      resolveDestinationGeography,
      startingPlaceRef: startingPlace,
      startingSituationId: materializedAt === null
        ? livedNowStore.getCurrentSituation(threadId)?.situationId ?? null
        : null,
      worldTimeZone,
      ...(interoception === null ? {} : { interoception }),
      ...(body.length === 0 ? {} : { body }),
      ...(placesFelt.size === 0 ? {} : { placesFelt }),
      ...(materializedAt === null ? {} : { materializedAt }),
      ...(planningRejection === null ? {} : { planningRejection }),
      ...(lastRecoveryFailure === null ? {} : { lastRecoveryFailure }),
      ...(unobservedSince === null ? {} : { unobservedSince }),
    });
    return livedNowStore.recordPlan(plan);
  };
  try {
    return await propose(null);
  } catch (error) {
    // Travel is a Thread-authored choice; World may reject impossible timing.
    // Offer the exact rejection to that same Thread once, not a fabricated gap
    // or three blind alarm retries. Other failures remain visible.
    if (error?.fibreReason !== FLIGHT_PLAN_TRAVEL_INFEASIBLE) throw error;
    return propose(error.message);
  }
}
