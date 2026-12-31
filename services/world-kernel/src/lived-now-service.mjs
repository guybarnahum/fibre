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
import { WORLD_LIFE_CONTINUITY_POLICY } from "./world-life-continuity-policy.mjs";
import { runLivedNowRegulationPulse } from "./lived-now-regulation.mjs";
import {
  FORWARD_PLAN_MS,
  LivedNowCoverageError,
  advanceThroughExistingPlan,
  atPlaceRef,
  crossesStopBoundary,
  currentSituationNeedsReconciliation,
  dormantWindows,
  enact,
  fibreBirthAt,
  formPlan,
  latestGroundedPlaceRef,
  personalPlanForSituation,
  planCovers,
  planningLocalityForPlace,
  planningPublicDiscoveries,
  sameEnactedScene,
  startingPlaceRef,
  unchangedPlannedPresent,
} from "./lived-now-planning.mjs";

export {
  LivedNowCoverageError,
  sameEnactedScene,
  planningLocalityForPlace,
  planningPublicDiscoveries,
};

// Alarm delivery is not exact to the millisecond. A brief post-horizon lag
// should renew forward life, not fabricate a retrospective Flight Plan.
const BOUNDARY_DELIVERY_GRACE_MS = 60_000;
const UNCHANGED_INTEROCEPTION_COOLDOWN_MS = 60 * 60_000;

function latestInteroceptionAtMs(semanticStateStore, threadId, cachedMs = null) {
  let latest = Number.isFinite(cachedMs) ? cachedMs : null;
  for (const state of semanticStateStore?.listCurrentState?.(threadId) ?? []) {
    if (state.provenance?.policyId !== "intrinsic_regulation_interpretation") continue;
    const atMs = Date.parse(state.asOf);
    if (Number.isFinite(atMs) && (latest === null || atMs > latest)) latest = atMs;
  }
  return latest;
}

function requireMethod(owner, name) {
  if (!owner || typeof owner[name] !== "function") {
    throw new TypeError(`${name} is required for LivedNow reconciliation`);
  }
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
  const lastInteroceptionAt = new Map();

  async function finalizePresent(previousSituation, currentSituation) {
    let regulationFrame = null;
    if(regulationReady){
      const pulse = await runLivedNowRegulationPulse({
        threadId:currentSituation.threadId,
        previousSituation,
        currentSituation,
        worldStore,
        livedNowStore,
        semanticStateStore,
        modelAdapter,
        experienceStore,
      });
      regulationFrame = pulse?.currentFrame ?? null;
      if(pulse?.interpretation?.cognition){
        lastInteroceptionAt.set(currentSituation.threadId, Date.parse(currentSituation.establishedAt));
      }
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
      await onSituationEnacted?.(currentSituation,previousSituation,regulationFrame);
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
            // scene. Within a 60-minute cooldown on an unchanged stay, only a
            // drive newly crossing its threshold triggers body.interoception.
            if(regulationReady){
              const atMs=Date.parse(input.at);
              const stayStartMs=Date.parse(current.establishedAt);
              const lastMs=latestInteroceptionAtMs(
                semanticStateStore,current.threadId,lastInteroceptionAt.get(current.threadId)??null,
              );
              const prevAtMs=lastMs!==null&&lastMs>stayStartMs&&lastMs<atMs?lastMs:stayStartMs;
              const inCooldown=lastMs!==null&&atMs>=lastMs&&(atMs-lastMs)<UNCHANGED_INTEROCEPTION_COOLDOWN_MS;
              const pulse=await runLivedNowRegulationPulse({
                threadId:current.threadId,
                previousSituation:{...current,establishedAt:new Date(prevAtMs).toISOString()},
                currentSituation:{...current,establishedAt:input.at},
                worldStore,livedNowStore,semanticStateStore,modelAdapter,
                experienceStore,thresholdOnly:inCooldown,
              });
              if(pulse?.interpretation?.cognition)lastInteroceptionAt.set(current.threadId,atMs);
            }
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
