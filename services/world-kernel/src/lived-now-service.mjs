// Role in Fibre: Continuous lived-time enactment engine (LivedNow).
// Advances each awake Thread's Flight Plan into enacted CurrentSituations across
// bounded catch-up horizons, maintaining continuity without visitors or cron lag.
import {
  assertExactKeys,
  assertId,
  assertIsoTimestamp,
  assertPlainObject,
  canonicalJson,
} from "./persistence-common.mjs";
import { formPersonalLivedPlan } from "./lived-plan-cognition.mjs";
import { appointmentsForPlanning } from "./appointments.mjs";
import { WORLD_LIFE_CONTINUITY_POLICY } from "./world-life-continuity-policy.mjs";
import {
  ambienceOnPlaces,
  livedRegulationForLivedHistory,
  runLivedNowRegulationPulse,
} from "./lived-now-regulation.mjs";
import { feltOnPlaces, feltSocialBody, projectInteroception } from "./interoceptive-cognition.mjs";
import {
  livedSituationId,
  plannedPositionAt,
  resolveCurrentSituation,
  FLIGHT_PLAN_TRAVEL_INFEASIBLE,
} from "./lived-now.mjs";
import { placeEpisodeRevisionRef } from "./situated-life-evidence.mjs";
import {authoredGenesisPlaceLocality,genesisContextLocations,isModernGenesisPlace,isModernGenesisWorldPlace} from "./current-thread-location.mjs";
import { booksToContinueAt } from "./scene-glance.mjs";
import { livelihoodForPlanning } from "./thread-livelihood.mjs";
import { unboundContext } from "./live-world-place.mjs";

const DAY_MS = 24 * 60 * 60 * 1000;
const FORWARD_PLAN_MS = 12 * 60 * 60 * 1000;
const MAX_RETROSPECTIVE_WINDOWS = 4;
// Alarm delivery is not exact to the millisecond. A brief post-horizon lag
// should renew forward life, not fabricate a retrospective Flight Plan.
const BOUNDARY_DELIVERY_GRACE_MS = 60_000;

export class LivedNowCoverageError extends Error {}

function requireMethod(owner, name) {
  if (!owner || typeof owner[name] !== "function") {
    throw new TypeError(`${name} is required for LivedNow reconciliation`);
  }
}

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

function observationFromPlan(plan, at) {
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
    ...(position.outwardActivity===undefined?{}:{outwardActivity:position.outwardActivity}),
    wakefulness: position.wakefulness,
    reason: position.reason,
    participantRefs: [...position.participantRefs],
    evidenceRefs: [...plan.sourceReferences],
  };
}

function planForEnactment(personalPlan, carePlan, at) {
  if (carePlan?.authority?.constraint === "required" && plannedPositionAt(carePlan, at) !== null) {
    return carePlan;
  }
  return personalPlan;
}

function planCovers(plan, at) {
  return plan !== null && plannedPositionAt(plan, at) !== null;
}

function sceneFacts(situation) {
  return {
    phase:situation.phase,
    location:situation.phase === "in_transit"
      ? {
          kind:"transit",
          fromPlaceRef:situation.location.fromPlaceRef,
          toPlaceRef:situation.location.toPlaceRef,
        }
      : structuredClone(situation.location),
    mediatedContext:situation.mediatedContext,
    activity:situation.activity,
    outwardActivity:situation.outwardActivity??null,
    wakefulness:situation.wakefulness??"unknown",
    participantRefs:[...situation.participantRefs].sort(),
  };
}

export function sameEnactedScene(left, right) {
  return canonicalJson(sceneFacts(left)) === canonicalJson(sceneFacts(right));
}

function plannedScene(position) {
  return {
    phase:position.kind,
    location:structuredClone(position.location),
    mediatedContext:position.mediatedContext,
    activity:position.activity,
    outwardActivity:position.outwardActivity??null,
    wakefulness:position.wakefulness,
    participantRefs:[...position.participantRefs].sort(),
  };
}

function samePlannedScene(left, right) {
  return canonicalJson(plannedScene(left)) === canonicalJson(plannedScene(right));
}

function currentSituationNeedsReconciliation(livedNowStore, situation, at) {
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
    ||crossesStopBoundary(personalPlan,situation.establishedAt,at)
    ||crossesStopBoundary(carePlan,situation.establishedAt,at);
}

// A plan stop boundary is a real temporal transition even when consecutive
// stops happen to have identical observable activities.
function crossesStopBoundary(plan,from,to){
  const start=Date.parse(from),end=Date.parse(to);
  return plan?.stops.some(stop=>[stop.startAt,stop.endAt]
    .some(time=>Date.parse(time)>start&&Date.parse(time)<=end))??false;
}

function unchangedPlannedPresent(current,personalPlan,carePlan,at){
  if(crossesStopBoundary(carePlan,current.establishedAt,at))return false;
  const governing=planForEnactment(personalPlan,carePlan,at);
  const candidate=resolveCurrentSituation({
    situationId:current.situationId,establishedAt:at,
    personalPlan,carePlan,observation:observationFromPlan(governing,at),
  });
  return canonicalJson({...candidate,establishedAt:current.establishedAt})
    ===canonicalJson(current);
}

function enact(livedNowStore, threadId, at, { materialization = null } = {}) {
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

function dormantWindows(from, to) {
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
  const discovered=livedNowStore.listKnownPlaces?.(threadId).map(place=>place.ref)??[];
  const told=livedNowStore.listKnownPublicPlaces?.(threadId).map(place=>place.ref)??[];
  return [...new Set([...situated,...shared,...discovered,...told])];
}

// A Thread can discover real local destinations from its own situated city.
// Reuse the same grounded sibling-context evidence as World God-view; never
// substitute birthplace or a guessed residence for an unlocated current place.
export function planningLocalityForPlace({livedNowStore,placeEpisodes,threadId,placeRef}={}){
  const direct=livedNowStore.getPrivatePlace?.(threadId,placeRef)
    ??livedNowStore.getPublicPlace?.(placeRef)??null;
  if(direct)return direct;
  const episode=placeEpisodes?.find(item=>
    placeEpisodeRevisionRef(item)===placeRef)??null;
  const worldPlace=placeRef?.startsWith("wpl_")
    ?livedNowStore.getWorldPlace?.(threadId,placeRef,{required:false})??null:null;
  if(worldPlace?.authority==="world-place-v1"&&worldPlace.locality&&worldPlace.countryCode){
    return {locality:worldPlace.locality,countryCode:worldPlace.countryCode};
  }
  const authored=authoredGenesisPlaceLocality(episode)
    ??authoredGenesisPlaceLocality(worldPlace);
  if(authored!==null)return {locality:authored.city,countryCode:authored.countryCode};
  if(!(isModernGenesisPlace(episode)||isModernGenesisWorldPlace(worldPlace))
    ||typeof livedNowStore.listLocatedGenesisContexts!=="function")return null;
  const context=genesisContextLocations(
    episode?[episode]:[],livedNowStore.listLocatedGenesisContexts([threadId]),
    {privatePerspective:true,worldPlaces:worldPlace?[worldPlace]:[],threadId},
  ).find(item=>item.placeRef===placeRef)?.geography??null;
  return context===null?null
    :{locality:context.city,countryCode:context.countryCode};
}

// One indexed locality read; no extra cognition, retrospective listings or
// implicit presence. The same World venue identity serves planning and meeting.
export function planningPublicDiscoveries(livedNowStore,location,at){
  if(!location||typeof livedNowStore?.listDiscoverablePublicPlaces!=="function")return [];
  return livedNowStore.listDiscoverablePublicPlaces({
    locality:location.locality,countryCode:location.countryCode,limit:6,
  }).filter(place=>place.discovery?.listed===true
    &&place.discovery.lastRecommendedAt<=at.slice(0,10))
    .map(place=>({
      ref:place.ref,description:place.discovery.description,
      activities:place.affordances,
      source:{directory:"World-attested venue",url:place.evidenceRef},
      lastRecommendedAt:place.discovery.lastRecommendedAt,
    }));
}

function latestGroundedPlaceRef(situatedLifeStore, threadId, at) {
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

function fibreBirthAt(worldStore, threadId) {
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

function personalPlanForSituation(livedNowStore, situation) {
  // A situation cites its governing plan. Resolve those bounded references,
  // not the Thread's entire accumulated planning history.
  return situation.sourcePlanRefs
    .map((ref)=>livedNowStore.getPlan(situation.threadId,ref))
    .filter((plan)=>plan?.kind==="personal")
    .sort((a,b)=>a.authoredAt.localeCompare(b.authoredAt)
      ||a.planId.localeCompare(b.planId))[0]??null;
}

function atPlaceRef(plan, at) {
  const position = plannedPositionAt(plan, at);
  if (position?.kind !== "at_place") {
    throw new LivedNowCoverageError("Dormant catch-up requires an at-place continuity boundary");
  }
  return position.location.placeRef;
}

function startingPlaceRef(situation) {
  if (situation.phase !== "at_place") {
    throw new LivedNowCoverageError("Dormant catch-up requires an at-place lived anchor");
  }
  return situation.location.placeRef;
}

function advanceThroughExistingPlan(livedNowStore, current, requestedAt) {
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

function requireCatchUpDependencies({
  worldStore,
  identityStore,
  semanticStateStore,
  memoryStore,
  situatedLifeStore,
  modelAdapter,
}) {
  requireMethod(worldStore, "getThread");
  requireMethod(worldStore, "listEvents");
  requireMethod(identityStore, "getCurrentIdentityView");
  requireMethod(semanticStateStore, "listCurrentState");
  requireMethod(memoryStore, "listCurrentMemories");
  requireMethod(situatedLifeStore, "listCurrentPlaceEpisodes");
  requireMethod(situatedLifeStore, "listCurrentLifeRelations");
  requireMethod(modelAdapter, "invoke");
}

function planningInteroception({
  livedNowStore,
  worldStore,
  experienceStore,
  threadId,
  startAt,
}) {
  const current = livedNowStore.getCurrentSituation(threadId);
  if(current===null)return null;
  const age=Date.parse(startAt)-Date.parse(current.establishedAt);
  // A recent enacted state is evidence for renewal, not a fabricated
  // observation at the future boundary or across a dormant interval.
  if(!Number.isFinite(age)||age<0||age>FORWARD_PLAN_MS)return null;
  const thread = worldStore.getThread(threadId, { required:false });
  if (thread === null) return null;
  return livedRegulationForLivedHistory({
    thread,
    livedNowStore,
    currentSituation:current,
    experienceStore,
  });
}

// The Body as the day is planned (Body-drives plan C3): its signals, its
// own words, and how each place it could go is felt, from where World has
// enacted it lately.
function planningBody({frame,livedNowStore,threadId,placeRefs}){
  if(frame===null)return {interoception:null,body:[],placesFelt:new Map()};
  const visits=new Map();
  for(const situation of livedNowStore.listRecentSituations?.(threadId,{limit:16})??[]){
    const ref=situation.location?.kind==="place"?situation.location.placeRef:null;
    if(ref!==null)visits.set(ref,(visits.get(ref)??0)+1);
  }
  return {interoception:projectInteroception(frame),body:feltSocialBody(frame),
    placesFelt:feltOnPlaces(frame,{places:placeRefs,visits})};
}

async function formPlan({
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

  const placeEpisodes=situatedLifeStore.listCurrentPlaceEpisodes(threadId);
  const ordinaryPlaceRefs=knownPlaceRefsAt(livedNowStore,placeEpisodes,threadId,startAt);
  // A forward-looking Thread may learn of nearby editorial possibilities.
  // Do not retroactively insert today's recommendations into a lived past.
  const currentLocation=materializedAt===null
    ?planningLocalityForPlace({livedNowStore,placeEpisodes,threadId,placeRef:startingPlace})
    :null;
  // Today's curated World venues are offered only to future planning.
  const guidePlaces=materializedAt===null
    ?planningPublicDiscoveries(livedNowStore,currentLocation,startAt):[];
  // Appointments this Thread agreed to in this horizon, and where they are.
  const agreedAppointments=materializedAt===null&&experienceStore
    ?appointmentsForPlanning({experienceStore,livedNowStore,situatedLifeStore,
      worldReader:worldStore,threadId,from:startAt,to:endAt}):[];
  // Its life now and where those days are spent; whether to go is its own.
  const livelihood=materializedAt===null&&experienceStore
    ?livelihoodForPlanning({experienceStore,livedNowStore,threadId}):null;
  const knownRefs=[...new Set([
    ...ordinaryPlaceRefs,startingPlace,...guidePlaces.map(place=>place.ref),
    ...agreedAppointments.map(item=>item.placeRef),
    ...(livelihood?.placeRef?[livelihood.placeRef]:[]),
  ])];
  // Books it has been reading and means to go on with, at the known places
  // where they are kept: whether to go back to one is its own choice.
  const booksToContinue=materializedAt===null&&experienceStore
    ?booksToContinueAt({experienceStore,livedNowStore,threadId,placeRefs:knownRefs}):[];
  const placeRefs=knownRefs;
  if (placeRefs.length === 0) {
    throw new LivedNowCoverageError("Dormant catch-up has no grounded place available at the lived time");
  }
  if (!placeRefs.includes(startingPlace)) {
    throw new LivedNowCoverageError("Dormant catch-up cannot continue from an ungrounded prior place");
  }

  // The already-authoritative current place may supply local civil time.
  // Only reconstruct shared World context when that time-zone fallback is needed.
  const worldTimeZone=livedNowStore.currentLocationTimeZone?.(threadId)
    ??livedNowStore.getWorldContext(threadId,{required:false})?.timeZone??null;
  const {interoception,body,placesFelt:feltLately} = planningBody({frame:planningInteroception({
    livedNowStore,
    worldStore,
    experienceStore,
    threadId,
    startAt,
  }),livedNowStore,threadId,placeRefs});
  // How each place has felt to the senses at each part of the day (ambience,
  // when the organism policy feels it), beside how often it has been there.
  const feltAmbience=materializedAt===null&&experienceStore?ambienceOnPlaces({
    thread:worldStore.getThread(threadId,{required:false}),experienceStore,livedNowStore,placeRefs,asOf:startAt,timeZone:worldTimeZone,
  }):new Map();
  const placesFelt=new Map([...feltLately,...[...feltAmbience].map(([ref,line])=>
    [ref,feltLately.has(ref)?`${feltLately.get(ref)} ${line}`:line])]);
  const sourceEventRef=latestEventRefAt(worldStore,threadId,startAt);
  // The last execution failure is World evidence, not Thread memory.
  // Reuse it only while the failed frontier still belongs to the current scene.
  const frontier=materializedAt===null
    ?livedNowStore.inspectLivedBoundary?.(threadId):null;
  const lastRecoveryFailure=frontier?.blockedReason
    &&frontier.situationId===livedNowStore.getCurrentSituation(threadId)?.situationId
    ?frontier.blockedReason:null;
  const propose=async(planningRejection)=>{
    const plan=await formPersonalLivedPlan({
      threadId,
      authoredAt:startAt,
      horizonEnd:endAt,
      availablePlaceRefs:placeRefs,
      cityGuidePlaces:guidePlaces,
      agreedAppointments,
      booksToContinue,
      livelihood,
      sourceReferences:[sourceEventRef],
      sourceStores:{
        worldStore,identityStore,semanticStateStore,memoryStore,
        situatedLifeStore,livedNowStore,
        ...(experienceStore===null||experienceStore===undefined?{}:{experienceStore}),
      },
      modelAdapter,resolveDestinationGeography,
      startingPlaceRef:startingPlace,
      startingSituationId:materializedAt===null
        ?livedNowStore.getCurrentSituation(threadId)?.situationId??null
        :null,
      worldTimeZone,
      ...(interoception===null?{}:{interoception}),
      ...(body.length===0?{}:{body}),
      ...(placesFelt.size===0?{}:{placesFelt}),
      ...(materializedAt===null?{}:{materializedAt}),
      ...(planningRejection===null?{}:{planningRejection}),
      ...(lastRecoveryFailure===null?{}:{lastRecoveryFailure}),
      ...(unobservedSince===null?{}:{unobservedSince}),
    });
    return livedNowStore.recordPlan(plan);
  };
  try{
    return await propose(null);
  }catch(error){
    // Travel is a Thread-authored choice; World may reject impossible timing.
    // Offer the exact rejection to that same Thread once, not a fabricated gap
    // or three blind alarm retries. Other failures remain visible.
    if(error?.fibreReason!==FLIGHT_PLAN_TRAVEL_INFEASIBLE)throw error;
    return propose(error.message);
  }
}

async function catchUpDormantInterval({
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
  current,
  at,
}) {
  requireCatchUpDependencies({
    worldStore,
    identityStore,
    semanticStateStore,
    memoryStore,
    situatedLifeStore,
    modelAdapter,
  });

  const priorPlan=personalPlanForSituation(livedNowStore,current);
  const sinceHorizon=Date.parse(at)-Date.parse(priorPlan?.horizonEnd??"");
  // Even after an hour without enacted scenes, a Flight Plan delivered only
  // seconds after its horizon still has an admitted destination. Honor that
  // final boundary rather than treating ordinary alarm latency as an outage.
  const timelyHorizon=sinceHorizon>0&&sinceHorizon<=BOUNDARY_DELIVERY_GRACE_MS;
  const unobservedGap=!timelyHorizon
    &&Date.parse(at)-Date.parse(current.establishedAt)
      >WORLD_LIFE_CONTINUITY_POLICY.unobservedGapMs;
  // A long outage is missing life, not permission to invent elapsed history.
  // Resume from the last enacted place; preserve the unobserved interval.
  // A last-observed transit can still resolve through its admitted final stop.
  let anchor=unobservedGap&&current.phase==="at_place"
    ?current:advanceThroughExistingPlan(livedNowStore,current,at);
  let placeRef=startingPlaceRef(anchor);
  const boundaryDelivery=anchor.establishedAt===priorPlan?.horizonEnd
    &&timelyHorizon;
  const windows=unobservedGap||boundaryDelivery
    ?[]:dormantWindows(anchor.establishedAt,at);
  let finalRetrospectivePlan = null;

  for (let index = 0; index < windows.length; index += 1) {
    const window = windows[index];
    const plan = await formPlan({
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
      startAt: window.startAt,
      endAt: window.endAt,
      startingPlace: placeRef,
      materializedAt: at,
    });
    finalRetrospectivePlan = plan;
    placeRef = atPlaceRef(plan, window.endAt);

    if (index < windows.length - 1) {
      anchor = enact(livedNowStore, threadId, window.endAt, {
        materialization: {
          mode: "retrospective",
          materializedAt: at,
        },
      });
    }
  }

  if (finalRetrospectivePlan !== null) {
    placeRef = atPlaceRef(finalRetrospectivePlan, at);
  }

  const futureEnd = new Date(Date.parse(at) + FORWARD_PLAN_MS).toISOString();
  await formPlan({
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
    startAt: at,
    endAt: futureEnd,
    startingPlace: placeRef,
    unobservedSince:unobservedGap?current.establishedAt:null,
  });
}

async function establishFirstLivedNow({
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
  at,
}) {
  requireCatchUpDependencies({
    worldStore,
    identityStore,
    semanticStateStore,
    memoryStore,
    situatedLifeStore,
    modelAdapter,
  });
  const bornAt = fibreBirthAt(worldStore, threadId);
  if (Date.parse(at) < Date.parse(bornAt)) {
    throw new LivedNowCoverageError("LivedNow cannot be established before the Thread entered Fibre");
  }

  // Birth is historical authority; the first *realized* present starts at
  // its actual admission. A delayed first life must not invent an elapsed
  // autobiography or impersonate cognition at the original birth timestamp.
  const placeRef = latestGroundedPlaceRef(situatedLifeStore, threadId, at);
  const firstHorizonEnd = new Date(Date.parse(at) + FORWARD_PLAN_MS).toISOString();
  await formPlan({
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
    startAt: at,
    endAt: firstHorizonEnd,
    startingPlace: placeRef,
  });
  return enact(livedNowStore, threadId, at);
}

export function createLivedNowService({
  livedNowStore,
  worldStore = null,
  identityStore = null,
  semanticStateStore = null,
  memoryStore = null,
  situatedLifeStore = null,
  modelAdapter = null,
  experienceStore = null,
  onSituationEnacted = null,
  onSituationResolved = null,
  resolveDestinationGeography = null,
} = {}) {
  requireMethod(livedNowStore, "getSituation");
  requireMethod(livedNowStore, "getCurrentSituation");
  requireMethod(livedNowStore, "latestPlan");
  requireMethod(livedNowStore, "listPlans");
  requireMethod(livedNowStore, "getPlan");
  requireMethod(livedNowStore, "recordPlan");
  requireMethod(livedNowStore, "enactCurrentSituation");
  requireMethod(livedNowStore, "ensureWorldPlaces");
  requireMethod(livedNowStore, "getWorldContext");
  requireMethod(livedNowStore, "threadLifeRests");

  if(resolveDestinationGeography!==null&&typeof resolveDestinationGeography!=="function"){
    throw new TypeError("LivedNow destination resolver must be a function");
  }
  if(onSituationEnacted!==null&&typeof onSituationEnacted!=="function"){
    throw new TypeError("LivedNow onSituationEnacted must be a function");
  }
  if(onSituationResolved!==null&&typeof onSituationResolved!=="function"){
    throw new TypeError("LivedNow onSituationResolved must be a function");
  }

  const regulationReady = worldStore !== null &&
    semanticStateStore !== null &&
    modelAdapter !== null &&
    typeof semanticStateStore.recordState === "function";

  async function finalizePresent(previousSituation, currentSituation) {
    if(regulationReady){
      await runLivedNowRegulationPulse({
        threadId:currentSituation.threadId,
        previousSituation,
        currentSituation,
        worldStore,
        livedNowStore,
        semanticStateStore,
        modelAdapter,
        experienceStore,
      });
    }
    const sameJourney=previousSituation?.location?.kind==="transit"
      &&currentSituation.location?.kind==="transit"
      &&previousSituation.location.fromPlaceRef===currentSituation.location.fromPlaceRef
      &&previousSituation.location.toPlaceRef===currentSituation.location.toPlaceRef;
    // A new governing plan is a new lived opportunity even if the person
    // remains in a familiar place; refreshing the same plan's timestamp is not.
    const newPlan=previousSituation!==null
      &&canonicalJson(previousSituation.sourcePlanRefs)
        !==canonicalJson(currentSituation.sourcePlanRefs);
    if(previousSituation===null||newPlan
      ||(!sameJourney&&!sameEnactedScene(previousSituation,currentSituation))){
      await onSituationEnacted?.(currentSituation,previousSituation);
    }
    // Even a plan stop whose outward activity did not change can have a
    // meaningful next boundary. Re-arm from the admitted plan, never a tick.
    await onSituationResolved?.(currentSituation);
    return currentSituation;
  }

  const api = {
    async ensure(input) {
      assertPlainObject("ensure LivedNow input", input);
      assertExactKeys("ensure LivedNow input", input, ["threadId", "at"]);
      assertId("ensure LivedNow input.threadId", input.threadId);
      assertIsoTimestamp("ensure LivedNow input.at", input.at);
      // A resting life is neither advanced nor begun, whoever asks; its
      // records stay readable. Waking resumes from the actual present.
      if (livedNowStore.threadLifeRests(input.threadId)) {
        throw new LivedNowCoverageError("This Thread's life is resting");
      }

      // Existing admitted plans already resolved their World-place authority
      // when authored. Only new planning needs Genesis place admission.
      const current = livedNowStore.getCurrentSituation(input.threadId);
      if (current !== null) {
        if (current.establishedAt === input.at) return current;
        if (Date.parse(current.establishedAt) > Date.parse(input.at)) {
          throw new LivedNowCoverageError("LivedNow cannot move backward behind the authoritative present");
        }
      }

      const personalPlan = livedNowStore.latestPlan(input.threadId, "personal", { at: input.at });
      if (planCovers(personalPlan, input.at)) {
        // A new plan or a real personal stop boundary must enact. Avoid
        // extra care-plan reads on that ordinary World boundary path.
        if(current!==null
          &&current.sourcePlanRefs.includes(personalPlan.planId)
          &&!crossesStopBoundary(personalPlan,current.establishedAt,input.at)){
          const carePlan=livedNowStore.latestPlan(input.threadId,"care",{at:input.at});
          if(unchangedPlannedPresent(current,personalPlan,carePlan,input.at)){
            // Time can change felt regulation without changing the World
            // scene. Evaluate at the requested time, as before, without
            // minting a fictitious CurrentSituation for that evaluation.
            if(regulationReady)await runLivedNowRegulationPulse({
              threadId:current.threadId,previousSituation:current,
              currentSituation:{...current,establishedAt:input.at},
              worldStore,livedNowStore,semanticStateStore,modelAdapter,
              experienceStore,
            });
            return current;
          }
        }
        return finalizePresent(
          current,
          enact(livedNowStore, input.threadId, input.at),
        );
      }

      if (
        worldStore === null ||
        identityStore === null ||
        semanticStateStore === null ||
        memoryStore === null ||
        situatedLifeStore === null ||
        modelAdapter === null
      ) {
        throw new LivedNowCoverageError(
          current === null
            ? "Initial LivedNow requires World, situated-life and cognition authorities"
            : "LivedNow requires retrospective catch-up before the requested time",
        );
      }
      if (current === null) {
        const established = await establishFirstLivedNow({
          livedNowStore,
          worldStore,
          identityStore,
          semanticStateStore,
          memoryStore,
          situatedLifeStore,
          modelAdapter,
          experienceStore,
          resolveDestinationGeography,
          threadId: input.threadId,
          at: input.at,
        });
        return finalizePresent(null, established);
      }

      await catchUpDormantInterval({
        livedNowStore,
        worldStore,
        identityStore,
        semanticStateStore,
        memoryStore,
        situatedLifeStore,
        modelAdapter,
        experienceStore,
        resolveDestinationGeography,
        threadId: input.threadId,
        current,
        at: input.at,
      });
      return finalizePresent(
        current,
        enact(livedNowStore, input.threadId, input.at),
      );
    },

    async validateDisplayedSituation(input) {
      assertPlainObject("displayed situation validation input", input);
      assertExactKeys("displayed situation validation input", input, ["threadId", "situationId", "at"]);
      assertId("displayed situation validation input.threadId", input.threadId);
      assertId("displayed situation validation input.situationId", input.situationId);
      assertIsoTimestamp("displayed situation validation input.at", input.at);

      const displayed = livedNowStore.getSituation(input.situationId, { required:false });
      if (displayed === null || displayed.threadId !== input.threadId) {
        throw new LivedNowCoverageError("Displayed situation is not part of this Thread's lived history");
      }
      if (Date.parse(input.at) < Date.parse(displayed.establishedAt)) {
        throw new LivedNowCoverageError("Displayed situation cannot be validated before it was established");
      }

      let current = livedNowStore.getCurrentSituation(input.threadId);
      if (current === null) {
        throw new LivedNowCoverageError("Displayed situation has no authoritative current life");
      }
      if (Date.parse(current.establishedAt) > Date.parse(input.at)) {
        throw new LivedNowCoverageError("Displayed situation cannot be validated behind the authoritative present");
      }

      if (!sameEnactedScene(displayed, current)) {
        return Object.freeze({ applies:false, currentSituation:current });
      }

      if (currentSituationNeedsReconciliation(livedNowStore, current, input.at)) {
        current = await api.ensure({ threadId:input.threadId, at:input.at });
      }

      return Object.freeze({
        applies:sameEnactedScene(displayed, current),
        currentSituation:current,
      });
    },
  };

  return Object.freeze(api);
}
