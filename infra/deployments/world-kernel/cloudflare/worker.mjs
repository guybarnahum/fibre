// Role in Fibre: Deployment composition (world-kernel / cloudflare) for worker (FibreWorldDurableObject).
// Wires provider-neutral Fibre services to concrete runtime bindings and secrets.
import { DurableObject } from "cloudflare:workers";

import { createCloudflareInfraDriver } from "#infra/providers/cloudflare";
import { createHumanAppearanceCalibrationRegistry } from "#services/population-lab/src/calibration-registry.mjs";
import { createAppearanceCoverageService } from "#services/world-kernel/src/appearance-coverage-service.mjs";
import { createThreadMigrationSummaryService } from "#services/world-kernel/src/thread-migration-summary-service.mjs";
import { openAutobiographicalMemoryInspectionStore } from "#services/world-kernel/src/autobiographical-memory-store.mjs";
import { openContactInspectionStore } from "#services/world-kernel/src/contact-store.mjs";
import { openEmbodimentInspectionStore } from "#services/world-kernel/src/embodiment-store.mjs";
import { projectCurrentThreadLocation,projectOperatorCurrentPlace,genesisContextLocations,isModernGenesisPlace,isModernGenesisWorldPlace } from "#services/world-kernel/src/current-thread-location.mjs";
import { openLivedExperienceInspectionStore, openLivedExperienceStore } from "#services/world-kernel/src/lived-experience-store.mjs";
import { keepLibraryBooks } from "#services/world-kernel/src/scene-glance.mjs";
import { fetchGutenbergText } from "#integrations/books/gutenberg-text.mjs";
import { composeWorldCatalogue, createRemoteLibraryCatalogue } from "#integrations/library/remote-library-client.mjs";
import {readWorldEventOverview} from "#services/world-kernel/src/world-event-observatory.mjs";
import {readWorldSnapshotPage} from "#services/world-kernel/src/world-snapshot.mjs";
import {readPublicSociety} from "#services/world-kernel/src/public-society.mjs";
import {openInformationDisclosureStore} from "#services/world-kernel/src/information-disclosure-store.mjs";
import {knowledgeMeasures} from "#services/world-kernel/src/knowledge.mjs";
import { openLivedNowStore,openLivedNowInspectionStore } from "#services/world-kernel/src/lived-now-store.mjs";
import { auditLivedContinuity } from "#services/world-kernel/src/lived-now-boundary.mjs";
import { openGenesisFirstLifeStore } from "#services/world-kernel/src/genesis-first-life-store.mjs";
import {
  explorationContinuityForLivedHistory,
  explorationInteroceptionForLivedHistory,
  livedRegulationForLivedHistory,
} from "#services/world-kernel/src/lived-now-regulation.mjs";
import { bodyObservatory } from "#services/world-kernel/src/body-observatory.mjs";
import { attendedHours } from "#services/world-kernel/src/thread-livelihood.mjs";
import { feltSocialBody } from "#services/world-kernel/src/interoceptive-cognition.mjs";
import { openSemanticStateInspectionStore } from "#services/world-kernel/src/semantic-state-store.mjs";
import { openSituatedLifeInspectionStore } from "#services/world-kernel/src/situated-life-store.mjs";
import { ThreadDirectoryStore,readThreadBirthCityNames } from "#services/world-kernel/src/thread-directory-store.mjs";
import { createThreadDirectoryService } from "#services/world-kernel/src/thread-directory-service.mjs";
import { ThreadHealthProjectionStore } from "#services/world-kernel/src/thread-health-projection-store.mjs";
import { createThreadHealthProjectionService } from "#services/world-kernel/src/thread-health-projection-service.mjs";
import { THREAD_REPAIR_CONTRACT } from "#services/world-kernel/src/thread-genesis-repair-api.mjs";
import { createCloudflareDurableObjectServiceRouter } from "#infra/deployments/cloudflare-do-service-router.mjs";
import { createWorldCloudflareRuntime } from "./runtime.mjs";
import cloudflareDeploymentYaml from "../../environments/cloudflare.yaml";
import { parseDeploymentManifest, resolveServiceDeployment } from "#infra/deployments/manifest.mjs";
import { modelProviderChecks, withModelProviders } from "#infra/deployments/model-provider-health.mjs";
import {installWorldSchemas} from "#services/world-kernel/src/world-schema-installation.mjs";
import {openWorldStateDatabase} from "#services/world-kernel/src/world-state-storage.mjs";
import {auditWorldIntegrityBatch} from "#services/world-kernel/src/world-integrity-audit.mjs";
import {reviveStaleWorldAlarm,WORLD_RECONCILIATION_SCOPE_ID} from "#services/world-kernel/src/world-reconciliation-process.mjs";
import {
  readWorldSchemaStatus,worldSchemaStatusError,
  deferAlarmForSchemaInstall,resumeAlarmAfterSchemaInstall,
  installWorldSchemaForRevision,
} from "./schema-lifecycle.mjs";

const WORLD_SCOPE_ID = "world";
const TOKEN_ENCODER = new TextEncoder();
const THREAD_IDENTITY_ROUTE = /^\/internal\/threads\/([A-Za-z0-9][A-Za-z0-9._:-]{0,255})\/identity$/u;
const THREAD_OBSERVATORY_ROUTE = /^\/internal\/threads\/([A-Za-z0-9][A-Za-z0-9._:-]{0,255})\/observatory$/u;
const THREAD_REPAIR_ROUTE = /^\/internal\/threads\/([A-Za-z0-9][A-Za-z0-9._:-]{0,255})\/repair$/u;
const THREAD_DIRECTORY_ROUTE = "/internal/thread-directory/search";
const THREAD_DIRECTORY_NAMES_ROUTE = "/internal/thread-directory/names";
const THREAD_DIRECTORY_ENTRIES_ROUTE = "/internal/thread-directory/entries";
const THREAD_DIRECTORY_PRESENCE_ROUTE = "/internal/thread-directory/presence";
const THREAD_DIRECTORY_ENTRY_ROUTE = /^\/internal\/thread-directory\/entry\/([A-Za-z0-9][A-Za-z0-9._:-]{0,255})$/u;
const APPEARANCE_COVERAGE_ROUTE = "/internal/appearance/coverage";
const APPEARANCE_CALIBRATIONS_ROUTE = "/internal/appearance/calibrations";
const THREAD_MIGRATIONS_ROUTE = "/internal/thread-migrations";
const THREAD_MIGRATION_ENTRY_ROUTE = /^\/internal\/thread-migrations\/([^/]+)$/u;

function constantTimeEqual(left, right) {
  if (typeof left !== "string" || typeof right !== "string") return false;
  const leftBytes = TOKEN_ENCODER.encode(left);
  const rightBytes = TOKEN_ENCODER.encode(right);
  const length = Math.max(leftBytes.length, rightBytes.length);
  let difference = leftBytes.length ^ rightBytes.length;
  for (let index = 0; index < length; index += 1) difference |= (leftBytes[index] ?? 0) ^ (rightBytes[index] ?? 0);
  return difference === 0;
}

function privateOperatorAuthorized(request, env) {
  return constantTimeEqual(request.headers.get("x-fibre-private-token"), env?.FIBRE_PRIVATE_TOKEN);
}

function repairJson(status, payload, cacheHit) {
  return Response.json(payload, {
    status,
    headers:{
      "cache-control":"no-store",
      "x-content-type-options":"nosniff",
      "content-security-policy":"default-src 'none'",
      "x-fibre-health-projection":cacheHit ? "hit" : "miss",
    },
  });
}

async function presentationSnapshotDigest(env, threadId) {
  const binding = env?.THREAD_PRESENTATION;
  if (!binding || typeof binding.fetch !== "function") return undefined;
  const response = await binding.fetch(new Request(
    `https://thread-presentation.internal/api/threads/${encodeURIComponent(threadId)}/snapshot`,
    { method:"HEAD", headers:{ Accept:"application/json" } },
  ));
  if (response.status === 404) return null;
  if (response.status === 405) return undefined;
  if (!response.ok) throw new Error(`Thread Presentation witness failed with HTTP ${response.status}`);
  const digest = response.headers.get("x-fibre-snapshot-digest");
  return typeof digest === "string" && digest !== "" ? digest : undefined;
}

function optionalLivedRead(read, fallback) {
  try { return read(); }
  catch (error) {
    if (/no such table:/iu.test(error?.message ?? String(error))) return fallback;
    throw error;
  }
}

function directorySearch(url) {
  const allowed = new Set(["q", "fin", "limit"]);
  for (const key of url.searchParams.keys()) {
    if (!allowed.has(key)) throw new TypeError(`unsupported Thread directory parameter ${key}`);
  }
  const limitText = url.searchParams.get("limit") ?? "50";
  if (!/^\d+$/u.test(limitText)) throw new TypeError("Thread directory limit is invalid");
  const limit = Number(limitText);
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 5000) throw new TypeError("Thread directory limit is invalid");
  const query = url.searchParams.get("q");
  const fin = url.searchParams.get("fin");
  if (query !== null && query.length > 240) throw new TypeError("Thread directory query is too long");
  if (fin !== null && fin.length > 64) throw new TypeError("Thread directory FIN is too long");
  return { query, fin, limit };
}

function stateCostDelta(before, after) {
  const labels = {};
  for (const label of new Set([...Object.keys(before.labels), ...Object.keys(after.labels)])) {
    const left = before.labels[label] ?? { rowsRead:0, rowsWritten:0, queries:0 };
    const right = after.labels[label] ?? { rowsRead:0, rowsWritten:0, queries:0 };
    const delta = {
      rowsRead:right.rowsRead - left.rowsRead,
      rowsWritten:right.rowsWritten - left.rowsWritten,
      queries:right.queries - left.queries,
    };
    if (delta.rowsRead !== 0 || delta.rowsWritten !== 0 || delta.queries !== 0) labels[label] = delta;
  }
  // The statements that read most in this operation, by text (K5): a few,
  // so a log line stays small; their sum over a day says where reads go.
  const statements = Object.entries(after.statements ?? {}).map(([statement, right]) => {
    const left = before.statements?.[statement] ?? { rowsRead:0, queries:0 };
    return { statement, rowsRead:right.rowsRead - left.rowsRead, queries:right.queries - left.queries };
  }).filter((item) => item.queries > 0).sort((a, b) => b.rowsRead - a.rowsRead).slice(0, STATEMENTS_LOGGED);
  return Object.freeze({
    rowsRead:after.rowsRead - before.rowsRead,
    rowsWritten:after.rowsWritten - before.rowsWritten,
    queries:after.queries - before.queries,
    labels:Object.freeze(labels),
    statements:Object.freeze(statements),
  });
}
const STATEMENTS_LOGGED = 8;

async function reconciliationState(runtime) {
  const scheduledTimeMs = await runtime.infraDriver.scheduler.get(WORLD_SCOPE_ID);
  return Object.freeze({
    scheduled: scheduledTimeMs !== null,
    scheduledTimeMs,
    running: runtime.reconciliationProcess.running,
  });
}

function reconciliationOutcome(result) {
  const names=[
    "presentation","visualPublication","experienceConsolidation",
    "contactOutreach","contactReception","firstLife","livedBoundary",
    "environmentEvolution","socialOpportunity",
  ];
  return Object.fromEntries(names.flatMap((name)=>{
    const entry=result[name];
    if(entry?.enabled!==true)return [];
    const work=entry.result??{};
    const counts=Object.fromEntries(
      ["attempted","failed","hasPending","hasDue","noticed","nextDueAt"]
        .filter(key=>work[key]!==undefined)
        .map(key=>[key,work[key]]),
    );
    if(name==="firstLife"&&Array.isArray(work.results)){
      counts.lives=work.results.slice(0,1).map(item=>({
        threadId:item.threadId,outcome:item.outcome,
        ...(item.message?{message:item.message}:{}),
      }));
    }
    if(name==="livedBoundary"&&Array.isArray(work.results)){
      counts.lives=work.results.slice(0,1).map(item=>({
        threadId:item.threadId,outcome:item.outcome,
        ...(item.message?{message:String(item.message).slice(0,180)}:{}),
      }));
    }
    if(name==="environmentEvolution"&&Array.isArray(work.results)){
      // The outcome is already durable; summarize it without inspecting
      // another World record or confusing no-change with absent attention.
      counts.decisions=Object.fromEntries(
        ["not_observable","no_change","changed","failed"].map(outcome=>[
          outcome,work.results.filter(item=>item.outcome===outcome).length,
        ]),
      );
    }
    return [[name,{
      ok:entry.ok,
      ...(entry.error?{error:String(entry.error.message).slice(0,180)}:{}),
      ...counts,
    }]];
  }));
}

function projectedCurrentLocation(livedNow,threadId,{
  currentSituation,privatePlace=null,worldPlaces=[],placeEpisodes=[],
}){
  const direct=projectCurrentThreadLocation({
    currentSituation,privatePlace,worldPlaces,placeEpisodes,
  });
  // A direct private visibility decision wins over sibling-context inference.
  if(direct!==null||privatePlace!==null
    ||!(placeEpisodes.some(isModernGenesisPlace)
      ||worldPlaces.some(isModernGenesisWorldPlace)))return direct;
  // A personal place may be a sibling of a previously located modern
  // Genesis context. Resolve only that shared, attested context, not birth.
  return projectCurrentThreadLocation({
    currentSituation,privatePlace,worldPlaces,placeEpisodes,
    contextLocations:genesisContextLocations(
      placeEpisodes,livedNow.listLocatedGenesisContexts([threadId]),
      {worldPlaces,threadId},
    ),
  });
}

function projectedOperatorLocation(livedNow,threadId,{
  currentSituation,privatePlace=null,placeEpisodes=[],worldPlaces=[],
  currentLocation=null,
}){
  const direct=projectOperatorCurrentPlace({
    currentSituation,privatePlace,worldPlaces,
  });
  if(direct!==null||currentLocation!==null
    ||!(placeEpisodes.some(isModernGenesisPlace)
      ||worldPlaces.some(isModernGenesisWorldPlace)))return direct;
  return projectOperatorCurrentPlace({
    currentSituation,privatePlace,placeEpisodes,worldPlaces,
    privateContextLocations:genesisContextLocations(
      placeEpisodes,livedNow.listLocatedGenesisContexts([threadId]),
      {privatePerspective:true,worldPlaces,threadId},
    ),
  });
}

// A deliberately selected Origins read has a bounded publication-prefix
// query, separate from normal current life and from all-time event replay.
function originsThreadObservatory(runtime,threadId){
  const thread=runtime.worldStore.getThread(threadId,{required:false});
  if(thread===null)return null;
  const episodes=runtime.genesisStore.listGenesisLifeEpisodes(threadId,{limit:64});
  const publication=runtime.genesisStore.getGenesisPublicationSeed(threadId);
  const memory=openAutobiographicalMemoryInspectionStore(runtime.worldStorage);
  let memories;
  try{memories=memory.listCurrentMemories(threadId,{newestFirst:true,limit:24});}
  finally{memory.close();}
  return Object.freeze({
    threadId,memories:structuredClone(memories),origin:{
      admitted:true,publication,
      scannedSequenceThrough:129,
      limit:64,truncated:episodes.length===64,
      genesisEpisodes:episodes.map(event=>Object.freeze({
        eventId:event.eventId,sequence:event.sequence,
        occurredAt:event.occurredAt,
        ageAtEvent:event.payload?.ageAtEvent??null,
        observableAction:event.payload?.observableAction??null,
        episodeId:event.payload?.episodeId??null,
        genesisId:event.provenance?.genesisId??null,
        placeRef:event.payload?.placeRef??null,
        participantRefs:event.payload?.participantRefs??[],
      })),
    },
  });
}

// The Body panel: the social Body over the last day and the genes shaping
// it, derived on request from World records (body levels).
function bodyThreadObservatory(runtime,threadId){
  const thread=runtime.worldStore.getThread(threadId,{required:false});
  if(thread===null)return null;
  const experience=openLivedExperienceInspectionStore(runtime.worldStorage);
  const livedNow=openLivedNowInspectionStore(runtime.worldStorage);
  const memory=openAutobiographicalMemoryInspectionStore(runtime.worldStorage);
  const situatedLife=openSituatedLifeInspectionStore(runtime.worldStorage);
  try{
    const at=new Date().toISOString();
    // The Threads it has relations with, whom it may be missing.
    const apart=situatedLife.listCurrentLifeRelations(threadId)
      .filter(relation=>relation.relatedParty?.kind==="thread").map(relation=>relation.relatedParty.partyId);
    // The moments it chose something (arriving somewhere, a conversation), and
    // whom it met then, so what it felt can be read against what it did.
    const glances=experience.listThreadGlances(threadId,{limit:24});
    const talks=experience.listEncounterStories(threadId,{limit:24});
    const body=bodyObservatory({thread,experienceStore:experience,memoryStore:memory,at,apart,
      moments:[...glances.map(glance=>glance.occurredAt),...talks.map(story=>story.occurredAt)],
      present:glances.flatMap(glance=>glance.items.filter(item=>item.kind==="person").map(item=>item.ref)),
      nameOf:(id)=>runtime.worldStore.getThread(id,{required:false})?.identity?.name??null});
    const currentSituation=livedNow.getCurrentSituation(threadId);
    // What the Thread reads of its social Body now, in its own words.
    const felt=currentSituation===null?[]:[...feltSocialBody(livedRegulationForLivedHistory({
      thread,livedNowStore:livedNow,currentSituation,experienceStore:experience,memoryStore:memory,asOf:at}))];
    // What it has come to know (ADR-0041), for the operator only: subjects
    // held with how often met, and width and depth as measures.
    const held=experience.subjectsHeld(threadId);
    const knowledge={measures:knowledgeMeasures(held),
      subjects:[...held.values()].sort((a,b)=>b.encounters-a.encounters).slice(0,40)};
    return Object.freeze({threadId,body:{...body,felt,knowledge}});
  }finally{experience.close();livedNow.close();memory.close();situatedLife.close();}
}

// The default operator view needs present life, not a lifetime dossier.
// Detailed memories, genomes, and social evidence are requested separately.
function currentThreadObservatory(runtime,threadId){
  const thread=runtime.worldStore.getThread(threadId,{required:false});
  if(thread===null)return null;
  const livedNow=openLivedNowInspectionStore(runtime.worldStorage);
  try{
    const currentSituation=livedNow.getCurrentSituation(threadId);
    const currentRefs=currentSituation?.location?.kind==="place"
      ?[currentSituation.location.placeRef]
      :currentSituation?.location?.kind==="transit"
        ?[currentSituation.location.fromPlaceRef,currentSituation.location.toPlaceRef]:[];
    const privatePlace=currentSituation?.location?.kind==="place"
      ?livedNow.getPrivatePlace(threadId,currentSituation.location.placeRef):null;
    const worldPlaces=currentRefs.filter(ref=>ref.startsWith("wpl_"))
      .map(ref=>livedNow.getWorldPlace(threadId,ref,{required:false})).filter(Boolean);
    let placeEpisodes=[];
    // Nearly all current locations already have city-level World authority.
    // Only legacy situated places without it need one indexed history-head read.
    if(currentRefs.some(ref=>ref.startsWith("per:")&&ref!==privatePlace?.placeRef)){
      const situatedLife=openSituatedLifeInspectionStore(runtime.worldStorage);
      try{placeEpisodes=situatedLife.listCurrentPlaceEpisodes(threadId);}
      finally{situatedLife.close();}
    }
    const currentLocation=projectedCurrentLocation(livedNow,threadId,{
      currentSituation,privatePlace,worldPlaces,placeEpisodes,
    });
    const recentSituations=livedNow.listRecentSituations(threadId,{limit:8});
    const currentPersonalPlan=(currentSituation?.sourcePlanRefs??[])
      .map(ref=>livedNow.getPlan(threadId,ref))
      .find(plan=>plan?.kind==="personal")??null;
    return Object.freeze({
      threadId,thread:structuredClone(thread),
      livedNow:{
        currentSituation:structuredClone(currentSituation),
        currentLocation,
        operatorCurrentPlace:projectedOperatorLocation(livedNow,threadId,{
          currentSituation,privatePlace,placeEpisodes,worldPlaces,currentLocation,
        }),
        recentSituations:structuredClone(recentSituations),
        currentPersonalPlan:structuredClone(currentPersonalPlan),
        nextAutonomousBoundary:structuredClone(livedNow.inspectLivedBoundary(threadId)),
        worldContext:structuredClone(livedNow.getWorldContext(threadId,{required:false})),
        privatelyKnownCurrentPlace:structuredClone(privatePlace),
      },
    });
  }finally{livedNow.close();}
}

function readDisclosures(runtime,threadId){
  const store=openInformationDisclosureStore(runtime.worldStorage,{readOnly:true});
  try{return structuredClone(store.list(threadId));}finally{store.close();}
}

function threadObservatory(runtime, threadId) {
  const thread = runtime.worldStore.getThread(threadId, { required:false });
  if (thread === null) return null;
  const registration = runtime.civilRegistryStore.getCivilRegistrationByThreadId(threadId, { required:false });
  const embodiments = runtime.embodimentStore.listCurrent(threadId);
  const symbolicGenomes = runtime.symbolicGenomeStore.listThreadGenomes(threadId);
  const memory = openAutobiographicalMemoryInspectionStore(runtime.worldStorage);
  const experience = openLivedExperienceInspectionStore(runtime.worldStorage);
  const contact = openContactInspectionStore(runtime.worldStorage);
  const livedNow = openLivedNowInspectionStore(runtime.worldStorage);
  const semanticState = openSemanticStateInspectionStore(runtime.worldStorage);
  const situatedLife = openSituatedLifeInspectionStore(runtime.worldStorage);
  try {
    const encounterStories=experience.inspectRecentEncounterStories(threadId,{limit:24});
    const currentSituation = livedNow.getCurrentSituation(threadId);
    const previousSituation = currentSituation === null
      ? null
      : livedNow.getPreviousSituation(threadId, currentSituation.establishedAt);
    const explorationContinuity = currentSituation === null
      ? Object.freeze({ grounded:false, reason:"missing_situation" })
      : explorationContinuityForLivedHistory({
          livedNowStore:livedNow,
          currentSituation,
        });
    const explorationInteroception = currentSituation === null
      ? null
      : explorationInteroceptionForLivedHistory({
          thread,
          livedNowStore:livedNow,
          currentSituation,
        });
    const currentPersonalPlan = (currentSituation?.sourcePlanRefs??[])
      .map(ref=>livedNow.getPlan(threadId,ref))
      .find(plan=>plan?.kind==="personal")??null;
    const currentPersonalPlanWitness = currentPersonalPlan === null
      ? null
      : Object.freeze({
          planId:currentPersonalPlan.planId,
          authoredAt:currentPersonalPlan.authoredAt,
          horizonStart:currentPersonalPlan.horizonStart,
          horizonEnd:currentPersonalPlan.horizonEnd,
          stops:structuredClone(currentPersonalPlan.stops),
          sourceReferences:structuredClone(currentPersonalPlan.sourceReferences),
          cognition:structuredClone(currentPersonalPlan.cognition),
        });
    // Read-only operator projection: distinguish a public place referenced
    // by an actual personal plan from a privately instantiated WorldSpec place.
    // A plan is not evidence that its destination was ever visited.
    const legacyPlaces=livedNow.listWorldPlaces(threadId);
    const recentSituations=livedNow.listRecentSituations(threadId,{limit:8});
    // Keep the personal intention behind recent enacted scenes inspectable
    // after a Thread has moved on to a new Flight Plan. No full-history scan.
    const recentPersonalPlans=[...new Set(recentSituations.flatMap(
      situation=>situation.sourcePlanRefs??[],
    ))].map(ref=>livedNow.getPlan(threadId,ref))
      .filter(plan=>plan?.kind==="personal").slice(0,4);
    const publicPlaceRefs=new Set([
      ...(currentSituation?.location?.kind==="place"
        ?[currentSituation.location.placeRef]:[]),
      ...(currentPersonalPlan?.stops??[]).map(stop=>stop.physicalPlaceRef),
      ...recentSituations.flatMap(situation=>
        situation.location?.kind==="place"?[situation.location.placeRef]:[]),
    ].filter(ref=>ref.startsWith("wpl_")));
    const publicPlaces=[...publicPlaceRefs]
      .map(ref=>livedNow.getPublicPlace(ref)).filter(Boolean);
    const privatePlace=currentSituation?.location?.kind==="place"
      ?livedNow.getPrivatePlace(threadId,currentSituation.location.placeRef):null;
    const placeEpisodes=situatedLife.listCurrentPlaceEpisodes(threadId);
    const worldPlaces=[...legacyPlaces,...publicPlaces];
    const currentLocation=projectedCurrentLocation(livedNow,threadId,{
      currentSituation,privatePlace,worldPlaces,placeEpisodes,
    });
    return Object.freeze({
      threadId,
      fibreIdentityNumber:registration?.fibreIdentityNumber ?? null,
      thread:structuredClone(thread),
      civilRegistration:registration === null ? null : structuredClone(registration),
      embodiments:structuredClone(embodiments),
      symbolicGenomes:structuredClone(symbolicGenomes),
      identityView:structuredClone(runtime.identityStore.getCurrentIdentityView(threadId)),
      semanticStates:structuredClone(semanticState.listCurrentState(threadId)),
      lifeRelations:structuredClone(situatedLife.listCurrentLifeRelations(threadId)),
      livedNow:Object.freeze({
        currentSituation:structuredClone(currentSituation),
        currentLocation,
        operatorCurrentPlace:projectedOperatorLocation(livedNow,threadId,{
          currentSituation,privatePlace,placeEpisodes,worldPlaces,currentLocation,
        }),
        // Internal operator evidence only. Never added to public directory.
        privatelyKnownCurrentPlace:structuredClone(privatePlace),
        // God-view of disclosure (ADR-0040): what the public knows of where it
        // is, and every telling with its audience, extent, form and reason.
        publicWhereabouts:structuredClone(livedNow.publicWhereabouts(threadId)),
        disclosures:readDisclosures(runtime,threadId),
        previousSituation:structuredClone(previousSituation),
        recentSituations:structuredClone(recentSituations),
        recentPersonalPlans:structuredClone(recentPersonalPlans),
        nextAutonomousBoundary:structuredClone(livedNow.inspectLivedBoundary(threadId)),
        explorationContinuity:structuredClone(explorationContinuity),
        explorationInteroception:structuredClone(explorationInteroception),
        currentPersonalPlan:currentPersonalPlanWitness,
        worldContext:structuredClone(livedNow.getWorldContext(threadId, { required:false })),
        worldPlaces:structuredClone(worldPlaces),
        placeEpisodes:structuredClone(placeEpisodes),
      }),
      memories:structuredClone(memory.listCurrentMemories(threadId, { newestFirst:true, limit:24 })),
      memoryAvailability:Object.fromEntries(memory.memoryAvailability(threadId)),
      socialInteractions:structuredClone(experience.listSocialInteractions(threadId, {
        newestFirst:true,
        limit:24,
      })),
      encounterStories:Object.freeze(encounterStories),
      environmentalOpportunities:structuredClone(
        experience.inspectEnvironmentalOpportunities(threadId,{limit:12}),
      ),
      socialOpportunities:structuredClone(
        experience.inspectSocialOpportunities(threadId,{limit:12}),
      ),
      experienceJournalEntries:structuredClone(experience.listThreadExperienceJournal(threadId,{limit:24})),
      experienceConsolidation:structuredClone(
        experience.inspectThreadExperienceConsolidation(threadId,{limit:12}),
      ),
      interests:structuredClone(experience.inspectThreadInterests(threadId,{limit:24})),
      livelihood:livelihoodView({experience,livedNow,threadId}),
      socialMoments:structuredClone(experience.listSocialMoments(threadId,{limit:24})),
      appointments:structuredClone(experience.listAppointments(threadId,{limit:24})),
      readings:structuredClone(experience.listThreadReadings(threadId,{limit:24})),
      glances:experience.listThreadGlances(threadId,{limit:24}).map(glance=>({...glance,
        items:glance.items.map(item=>item.kind==="book"
          ?(({work}={})=>({...item,title:work?.title??null,subjects:(work?.subjects??[]).slice(0,6)}))
            (experience.getVenueHolding(item.ref)??undefined):item)})),
      contactOutreach:structuredClone(
        contact.inspectThreadContact(threadId,{limit:12}),
      ),
      contactReceptions:structuredClone(
        contact.inspectContactReceptions(threadId,{limit:12}),
      ),
    });
  } finally {
    situatedLife.close();
    semanticState.close();
    livedNow.close();
    contact.close();
    experience.close();
    memory.close();
  }
}

// Its own account of its life and skills, and the World fact of where it
// actually was: hours at the place of its livelihood over the last day.
function livelihoodView({experience,livedNow,threadId}){
  const current=experience.getCurrentLivelihood(threadId);
  const to=new Date().toISOString(),from=new Date(Date.parse(to)-86_400_000).toISOString();
  return Object.freeze({current:structuredClone(current),
    skills:structuredClone(experience.listCurrentSkills(threadId)),
    attendedHoursLastDay:current===null?0:attendedHours({situations:livedNow.listSituationsDuring(threadId,from,to),
      placeRef:current.placeRef,from,to})});
}

export class FibreWorldDurableObject extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.runtime = null;
    this.infraDriver = createCloudflareInfraDriver({
      stateScopes:{[WORLD_SCOPE_ID]:ctx.storage},
      schedulerScopes:{[WORLD_RECONCILIATION_SCOPE_ID]:ctx.storage},
      runtimeSchemaGuard:env.FIBRE_RUNTIME_SCHEMA_GUARD??null,
    });
    this.worldStorage = Object.freeze({
      infraDriver:this.infraDriver,stateScopeId:WORLD_SCOPE_ID,schemaReady:true,
    });
    this.health = this.infraDriver.health;
    this.threadDirectoryStore = null;
    this.threadDirectory = null;
    this.calibrationRegistry = null;
    this.calibrationModel = null;
    this.appearanceCoverage = null;
    this.threadMigrationSummary = null;
    this.schemaStatus = null;
    this.lastStaleAlarmCheckAt=null;
    this.threadHealthProjectionStore = null;
    this.threadHealthProjection = null;
  }

  calibrationRegistryForRequest() {
    if(this.calibrationRegistry===null){
      const infra=createCloudflareInfraDriver({catalogDatabase:this.env?.PRESENTATION_CATALOG});
      this.calibrationRegistry=createHumanAppearanceCalibrationRegistry(infra);
    }
    return this.calibrationRegistry;
  }

  async refreshCalibrationModel() {
    this.calibrationModel=await this.calibrationRegistryForRequest().model();
    return this.calibrationModel;
  }

  worldSchemaStatus(){
    if(this.schemaStatus!==null)return this.schemaStatus;
    const status=readWorldSchemaStatus(()=>{
      const database=openWorldStateDatabase(this.worldStorage,{
        readOnly:true,storeName:"WorldSchemaStampRead",
      });
      try{
        try{
          const row=database.prepare(
            "SELECT installed_git_sha,installed_schema_digest FROM world_schema_installation WHERE id=1",
          ).get();
          return {installedGitSha:row?.installed_git_sha??null,
            installedSchemaDigest:row?.installed_schema_digest??null};
        }catch(error){
          if(!/no such column: installed_schema_digest/iu.test(String(error?.message??error)))
            throw error;
          // Previous World stamp schema, before this optimization.
          return {installedGitSha:database.prepare(
            "SELECT installed_git_sha FROM world_schema_installation WHERE id=1",
          ).get()?.installed_git_sha??null,installedSchemaDigest:null};
        }
      }finally{database.close();}
    },this.env.FIBRE_WORLD_SCHEMA_DIGEST??this.env.FIBRE_DEPLOYMENT_GIT_SHA??"local");
    // A transient storage outage must not be cached as schema absence.
    if(!status.unavailable)this.schemaStatus=status;
    return status;
  }

  runtimeForRequest() {
    if(!this.worldSchemaStatus().ready)
      throw new Error("WORLD_SCHEMA_NOT_INSTALLED");
    if (this.runtime === null) {
      this.runtime = createWorldCloudflareRuntime({
        storage:this.ctx.storage,
        env:this.env,
        calibrationModelProvider:()=>this.calibrationModel,
        schemaManaged:true,
      });
    }
    return this.runtime;
  }

  directoryForRequest() {
    if (this.threadDirectory === null) {
      this.threadDirectoryStore = new ThreadDirectoryStore(this.worldStorage);
      this.threadDirectory = createThreadDirectoryService({ directoryStore:this.threadDirectoryStore });
    }
    return this.threadDirectory;
  }

  appearanceCoverageForRequest() {
    if (this.appearanceCoverage === null) {
      this.directoryForRequest();
      this.appearanceCoverage = createAppearanceCoverageService({
        directoryStore:this.threadDirectoryStore,
        physicalGenomeMigrationStore:this.runtimeForRequest().threadPhysicalGenomeMigrationStore,
        calibrationModelProvider:()=>this.calibrationModel,
      });
    }
    return this.appearanceCoverage;
  }

  directoryPopulationForRequest(search) {
    const result = this.directoryForRequest().search(search);
    const livedNow = openLivedNowInspectionStore(this.worldStorage);
    let evidence;
    try {
      evidence = optionalLivedRead(
        () => livedNow.listCurrentLocationEvidence({ at:new Date().toISOString() }),
        [],
      );
    } finally {
      livedNow.close();
    }
    const byThread = new Map(evidence.map((entry) => [entry.threadId, entry]));
    return Object.freeze({
      ...result,
      threads:Object.freeze(result.threads.map((entry) => {
        const current = byThread.get(entry.threadId) ?? null;
        const situation=current?.currentSituation??null;
        const operatorCurrentPlace=projectOperatorCurrentPlace({
          ...current,worldPlaces:current?.worldPlaces??[],
          privateContextLocations:current?.privateContextLocations??[],
        });
        const currentLocation=projectCurrentThreadLocation({
          entry,currentSituation:situation,
          worldPlaces:current?.worldPlaces??[],
          placeEpisodes:current?.placeEpisodes??[],
          privatePlace:current?.privatePlace??null,
          contextLocations:current?.contextLocations??[],
        });
        const ref=situation?.location?.kind==="place"
          ?situation.location.placeRef:null;
        const world=(current?.worldPlaces??[]).find(place=>place.ref===ref);
        const episode=(current?.placeEpisodes??[]).find(place=>
          `per:${place.episodeId}:${place.revision}`===ref);
        return Object.freeze({
          ...entry,
          lifeContinuity:current?.lifeContinuity??null,
          operatorCurrentPlace,currentLocation,
          unlocatedPlace:ref!==null&&operatorCurrentPlace===null&&currentLocation===null
            ?{placeRef:ref,name:world?.displayName??episode?.place?.displayName??null}
            :null,
        });
      })),
    });
  }

  directoryEntryForRequest(threadId) {
    const entry = this.directoryForRequest().get(threadId);
    if (entry === null) return null;
    const livedNow = openLivedNowInspectionStore(this.worldStorage);
    const situatedLife = openSituatedLifeInspectionStore(this.worldStorage);
    try {
      const currentSituation=optionalLivedRead(() => livedNow.getCurrentSituation(threadId), null);
      const placeEpisodes=optionalLivedRead(()=>situatedLife.listCurrentPlaceEpisodes(threadId),[]);
      const worldPlaces=optionalLivedRead(()=>livedNow.listWorldPlaces(threadId),[]);
      const privatePlace=currentSituation?.location?.kind==="place"
        ?optionalLivedRead(()=>livedNow.getPrivatePlace(threadId,currentSituation.location.placeRef),null):null;
      const currentLocation=projectedCurrentLocation(livedNow,threadId,{
        currentSituation,worldPlaces,placeEpisodes,privatePlace,
      });
      const plan=currentSituation?.sourcePlanRefs
        ?.map(ref=>livedNow.getPlan(threadId,ref)).find(value=>value?.kind==="personal")??null;
      return Object.freeze({
        ...entry,
        lifeContinuity:currentSituation===null?null:{
          currentAt:currentSituation.establishedAt,
          planHorizonEnd:plan?.horizonEnd??null,
          nextAutonomousBoundary:livedNow.inspectLivedBoundary(threadId),
        },
        operatorCurrentPlace:projectedOperatorLocation(livedNow,threadId,{
          currentSituation,privatePlace,placeEpisodes,worldPlaces,currentLocation,
        }),
        currentLocation,
      });
    } finally {
      situatedLife.close();
      livedNow.close();
    }
  }

  migrationSummaryForRequest() {
    if (this.threadMigrationSummary === null) {
      const runtime=this.runtimeForRequest();
      this.threadMigrationSummary=createThreadMigrationSummaryService({
        appearanceCoverage:this.appearanceCoverageForRequest(),
        directoryStore:this.threadDirectoryStore,
        symbolicGenomeStore:runtime.symbolicGenomeStore,
        genesisBirthSexEvidence:runtime.genesisBirthSexEvidence,
      });
    }
    return this.threadMigrationSummary;
  }

  healthProjectionForRequest() {
    if (this.threadHealthProjection === null) {
      this.threadHealthProjectionStore = new ThreadHealthProjectionStore(this.worldStorage);
      this.threadHealthProjection = createThreadHealthProjectionService({
        projectionStore:this.threadHealthProjectionStore,
        presentationWitnessReader:{
          getSnapshotDigest:(threadId) => presentationSnapshotDigest(this.env, threadId),
        },
        diagnose:(threadId) => this.runtimeForRequest().repairService.diagnose(threadId),
        authorityWitness:()=>Object.freeze((this.calibrationModel?.admissions??[]).map(entry=>Object.freeze({
          id:entry.id,
          version:entry.version,
          approvalExperimentId:entry.evidence?.approvalExperimentId??null,
          admissionDigest:entry.evidence?.admissionDigest??null,
        }))),
      });
    }
    return this.threadHealthProjection;
  }

  async withStateCost(operation, run) {
    const state = this.infraDriver.state;
    if (typeof state.costSnapshot !== "function") return run();
    const before = state.costSnapshot(WORLD_SCOPE_ID);
    let response;
    try {
      response = await run();
      return response;
    } finally {
      const cost = stateCostDelta(before, state.costSnapshot(WORLD_SCOPE_ID));
      // A private Observatory inspection can measure its own SQL cost
      // without relying on sampled console tails or an extra DB query.
      if (response && (THREAD_OBSERVATORY_ROUTE.test(operation.path ?? "")
        ||operation.path==="/internal/integrity/audit"
        ||operation.path==="/internal/world-schema/migrate")) {
        response.headers.set("x-fibre-state-rows-read", String(cost.rowsRead));
        response.headers.set("x-fibre-state-rows-written", String(cost.rowsWritten));
        response.headers.set("x-fibre-state-queries", String(cost.queries));
        response.headers.set("x-fibre-state-top-stores", JSON.stringify(
          Object.entries(cost.labels)
            .sort(([,a],[,b])=>b.rowsRead-a.rowsRead||b.queries-a.queries)
            .slice(0,8)
            .map(([store,usage])=>({store,...usage})),
        ));
      }
      if (cost.queries !== 0 || cost.rowsRead !== 0 || cost.rowsWritten !== 0) {
        console.log(JSON.stringify({ event:"world-state-cost", ...operation, ...cost }));
      }
    }
  }

  async fetchWorldRequest(request, url) {
    if(url.pathname==="/internal/integrity/audit"){
      if(request.method!=="POST")return Response.json({error:{code:"METHOD_NOT_ALLOWED"}},{status:405});
      if(!privateOperatorAuthorized(request,this.env))
        return Response.json({error:{code:"PRIVATE_TOKEN_REQUIRED"}},{status:403});
      let input;
      try{
        input=await request.json();
        if(!input||typeof input!=="object"||Array.isArray(input))
          throw new TypeError("audit body must be an object");
        return Response.json(auditWorldIntegrityBatch(this.worldStorage,input));
      }catch(error){
        if(error instanceof TypeError)
          return Response.json({error:{code:"INVALID_AUDIT_REQUEST",message:error.message}},
            {status:400});
        throw error;
      }
    }
    // For Presentation's public society view: which of its public Threads rest,
    // and who met whom at a public venue lately (no words, nothing private).
    if(url.pathname==="/internal/public-society"){
      if(request.method!=="POST")return Response.json({error:"METHOD_NOT_ALLOWED"},{status:405});
      if(!privateOperatorAuthorized(request,this.env)){
        return Response.json({error:"PRIVATE_TOKEN_REQUIRED"},{status:403});
      }
      try{
        const input=await request.json();
        return Response.json(readPublicSociety(this.worldStorage,{threadIds:input?.threadIds}));
      }catch(error){
        if(error instanceof TypeError||error instanceof SyntaxError)
          return Response.json({error:"INVALID_PUBLIC_SOCIETY_REQUEST",message:error.message},{status:400});
        throw error;
      }
    }
    // For an operator: the library keeps its books now, a few at a time, so
    // readings never wait on the catalogue, and access is proven from here.
    if(url.pathname==="/internal/library/keep"){
      if(request.method!=="POST")return Response.json({error:"METHOD_NOT_ALLOWED"},{status:405});
      if(!privateOperatorAuthorized(request,this.env)){
        return Response.json({error:"PRIVATE_TOKEN_REQUIRED"},{status:403});
      }
      const body=await request.json().catch(()=>({}));
      const limit=Number.isSafeInteger(body?.limit)&&body.limit>=1&&body.limit<=12?body.limit:6;
      const experience=openLivedExperienceStore(this.worldStorage);
      const booksCatalogue={fetchText:(query)=>fetchGutenbergText(query)};
      const catalogue=this.env?.LIBRARY
        ?composeWorldCatalogue({
          books:booksCatalogue,
          library:createRemoteLibraryCatalogue({fetcher:this.env.LIBRARY}),
        })
        :booksCatalogue;
      try{
        return Response.json(await keepLibraryBooks({experienceStore:experience,limit,at:new Date().toISOString(),
          catalogue}));
      }finally{experience.close?.();}
    }
    // For an operator rehearsing the World locally (world:fast-forward): the
    // whole World, a table page at a time. Read-only and Thread-private.
    if(url.pathname==="/internal/world/snapshot"){
      if(request.method!=="GET")return Response.json({error:"METHOD_NOT_ALLOWED"},{status:405});
      if(!privateOperatorAuthorized(request,this.env)){
        return Response.json({error:"PRIVATE_TOKEN_REQUIRED"},{status:403});
      }
      const table=url.searchParams.get("table");
      if(table===null)return Response.json({at:new Date().toISOString(),
        schemaDigest:this.env.FIBRE_WORLD_SCHEMA_DIGEST??null,gitSha:this.env.FIBRE_DEPLOYMENT_GIT_SHA??null});
      const number=(name,fallback)=>url.searchParams.has(name)?Number(url.searchParams.get(name)):fallback;
      try{
        return Response.json(readWorldSnapshotPage(this.worldStorage,{table,
          after:number("after",null),offset:number("offset",null),limit:number("limit",500)}));
      }catch(error){
        if(error instanceof TypeError)return Response.json({error:"INVALID_WORLD_SNAPSHOT_REQUEST",message:error.message},{status:400});
        throw error;
      }
    }
    if(url.pathname==="/internal/world-events/overview"){
      if(request.method!=="GET")return Response.json({error:"METHOD_NOT_ALLOWED"},{status:405});
      if(!privateOperatorAuthorized(request,this.env)){
        return Response.json({error:"PRIVATE_TOKEN_REQUIRED"},{status:403});
      }
      const raw=url.searchParams.get("hours")??"24";
      if([...url.searchParams.keys()].some(key=>key!=="hours")
        ||!/^\d{1,3}$/u.test(raw)||Number(raw)<1||Number(raw)>168){
        return Response.json({error:"INVALID_WORLD_EVENT_WINDOW"},{status:400});
      }
      return Response.json(readWorldEventOverview(this.worldStorage,{
        hours:Number(raw),
      }));
    }
    if(url.pathname==="/internal/first-life/backlog"){
      if(request.method!=="GET")return Response.json({error:"METHOD_NOT_ALLOWED"},{status:405});
      if(!privateOperatorAuthorized(request,this.env)){
        return Response.json({error:"PRIVATE_TOKEN_REQUIRED"},{status:403});
      }
      const firstLife=openGenesisFirstLifeStore(this.worldStorage);
      try {
        return Response.json({
          contract:"fibre-first-life-backlog-v1",
          threads:firstLife.unstarted(),
        });
      } finally {
        firstLife.close();
      }
    }
    if(url.pathname==="/internal/first-life/recover"){
      if(request.method!=="POST")return Response.json({error:"METHOD_NOT_ALLOWED"},{status:405});
      if(!privateOperatorAuthorized(request,this.env)){
        return Response.json({error:"PRIVATE_TOKEN_REQUIRED"},{status:403});
      }
      const body=await request.json().catch(()=>null);
      if(!body||Object.keys(body).length!==1||!Array.isArray(body.threadIds)){
        return Response.json({error:"EXPECTED_THREAD_IDS"},{status:400});
      }
      const store=openGenesisFirstLifeStore(this.worldStorage);
      let result;
      try{
        result=store.enqueueMissing(body.threadIds,new Date().toISOString());
      }catch(error){
        return Response.json({error:"FIRST_LIFE_RECOVERY_REJECTED",
          detail:String(error.message??error).slice(0,180)},{status:409});
      }finally{store.close();}
      // The existing World alarm processes one durable birth obligation at a
      // time. This endpoint never invokes individual cognition or LivedNow.
      const wake=await this.runtimeForRequest().reconciliationRuntime.requestWake();
      return Response.json({ok:true,...result,wake});
    }
    if(url.pathname==="/internal/world-schema/migrate"){
      if(request.method!=="POST")return Response.json({error:"METHOD_NOT_ALLOWED"},{status:405});
      if(!privateOperatorAuthorized(request,this.env)){
        return Response.json({error:"PRIVATE_TOKEN_REQUIRED"},{status:403});
      }
      const input=await request.json().catch(()=>null);
      const deploymentGitSha=this.env.FIBRE_DEPLOYMENT_GIT_SHA??null;
      const result=installWorldSchemaForRevision({
        expectedGitSha:input?.expectedGitSha,deploymentGitSha,
        // Yield the 409 before aborting this obsolete in-memory instance.
        // Storage and its durable alarm are intentionally untouched.
        onSuperseded:expected=>this.ctx.waitUntil(new Promise(resolve=>
          setTimeout(resolve,0)).then(()=>this.ctx.abort(`superseded by ${expected.slice(0,7)}`))),
        expectedSchemaDigest:this.env.FIBRE_WORLD_SCHEMA_DIGEST
          ??deploymentGitSha,
        readInstalledSchemaDigest:()=>this.worldSchemaStatus().installedSchemaDigest,
        install:()=>installWorldSchemas({
          infraDriver:this.infraDriver,stateScopeId:WORLD_SCOPE_ID,
        },{deploymentGitSha,schemaDigest:this.env.FIBRE_WORLD_SCHEMA_DIGEST
          ??deploymentGitSha}),
      });
      if(result.body.installed){
        this.schemaStatus=null;
        await resumeAlarmAfterSchemaInstall(this.ctx.storage);
        // A running World can now reopen its installed, schema-ready stores.
        await this.runtime?.close();
        this.runtime=null;
      }
      return Response.json(result.body,{status:result.status});
    }
    if (url.pathname === APPEARANCE_COVERAGE_ROUTE) {
      if (url.search !== "") return Response.json({ error:{ code:"QUERY_NOT_SUPPORTED" } }, { status:400 });
      if (request.method !== "GET") return Response.json({ error:{ code:"METHOD_NOT_ALLOWED" } }, { status:405 });
      if (!privateOperatorAuthorized(request, this.env)) {
        return Response.json({ error:{ code:"PRIVATE_TOKEN_REQUIRED" } }, { status:403 });
      }
      await this.refreshCalibrationModel();
      return Response.json(this.appearanceCoverageForRequest().scan());
    }
    if (url.pathname === APPEARANCE_CALIBRATIONS_ROUTE) {
      if (url.search !== "") return Response.json({ error:{ code:"QUERY_NOT_SUPPORTED" } }, { status:400 });
      if (request.method !== "GET") return Response.json({ error:{ code:"METHOD_NOT_ALLOWED" } }, { status:405 });
      if (!privateOperatorAuthorized(request, this.env)) {
        return Response.json({ error:{ code:"PRIVATE_TOKEN_REQUIRED" } }, { status:403 });
      }
      const model=await this.refreshCalibrationModel();
      return Response.json({
        contract:"fibre-human-appearance-calibration-model-v0.1",
        model:model.calibrations(),
      });
    }
    if (url.pathname === THREAD_MIGRATIONS_ROUTE) {
      if (url.search !== "") return Response.json({ error:{ code:"QUERY_NOT_SUPPORTED" } }, { status:400 });
      if (request.method !== "GET") return Response.json({ error:{ code:"METHOD_NOT_ALLOWED" } }, { status:405 });
      if (!privateOperatorAuthorized(request, this.env)) {
        return Response.json({ error:{ code:"PRIVATE_TOKEN_REQUIRED" } }, { status:403 });
      }
      await this.refreshCalibrationModel();
      return Response.json(this.migrationSummaryForRequest().scan());
    }
    const migrationEntryMatch=THREAD_MIGRATION_ENTRY_ROUTE.exec(url.pathname);
    if(migrationEntryMatch!==null){
      if (url.search !== "") return Response.json({ error:{ code:"QUERY_NOT_SUPPORTED" } }, { status:400 });
      if (request.method !== "GET") return Response.json({ error:{ code:"METHOD_NOT_ALLOWED" } }, { status:405 });
      if (!privateOperatorAuthorized(request, this.env)) {
        return Response.json({ error:{ code:"PRIVATE_TOKEN_REQUIRED" } }, { status:403 });
      }
      await this.refreshCalibrationModel();
      const migration=this.migrationSummaryForRequest().inspect(decodeURIComponent(migrationEntryMatch[1]));
      if(migration===null)return Response.json({ error:{ code:"THREAD_NOT_FOUND" } }, { status:404 });
      return Response.json({
        contract:"fibre-thread-migration-summary-entry-v0.1",
        migration,
      });
    }
    if (url.pathname === THREAD_DIRECTORY_NAMES_ROUTE) {
      if (request.method !== "GET") return Response.json({error:{code:"METHOD_NOT_ALLOWED"}},{status:405});
      if (!privateOperatorAuthorized(request, this.env))
        return Response.json({error:{code:"PRIVATE_TOKEN_REQUIRED"}},{status:403});
      const birthCity=url.searchParams.get("birthCity");
      if(url.searchParams.size!==1 || birthCity===null || !birthCity.trim() || birthCity.length>240)
        return Response.json({error:{code:"INVALID_REQUEST",detail:"Exact birthCity is required"}},{status:400});
      return Response.json({
        contract:"fibre-world-birth-city-names-v0.1",birthCity,
        names:readThreadBirthCityNames(this.worldStorage,birthCity),
      });
    }
    if (url.pathname === THREAD_DIRECTORY_ROUTE) {
      if (request.method !== "GET") return Response.json({ error:{ code:"METHOD_NOT_ALLOWED" } }, { status:405 });
      if (!privateOperatorAuthorized(request, this.env)) {
        return Response.json({ error:{ code:"PRIVATE_TOKEN_REQUIRED" } }, { status:403 });
      }
      try {
        return Response.json({
          contract:"fibre-world-thread-registry-v0.2",
          ...this.directoryPopulationForRequest(directorySearch(url)),
        });
      } catch (error) {
        if (error instanceof TypeError) return Response.json({ error:{ code:"INVALID_REQUEST", detail:error.message } }, { status:400 });
        throw error;
      }
    }
    if (url.pathname === THREAD_DIRECTORY_ENTRIES_ROUTE) {
      if (url.search !== "") return Response.json({ error:{ code:"QUERY_NOT_SUPPORTED" } }, { status:400 });
      if (request.method !== "POST") return Response.json({ error:{ code:"METHOD_NOT_ALLOWED" } }, { status:405 });
      if (!privateOperatorAuthorized(request, this.env)) {
        return Response.json({ error:{ code:"PRIVATE_TOKEN_REQUIRED" } }, { status:403 });
      }
      try {
        const body = await request.json();
        if (!body || typeof body !== "object" || Array.isArray(body) || !Array.isArray(body.threadIds)) {
          throw new TypeError("Thread directory entries request requires threadIds");
        }
        return Response.json({
          contract:"fibre-world-thread-directory-entries-v0.1",
          ...this.directoryForRequest().entries(body.threadIds),
        });
      } catch (error) {
        if (error instanceof TypeError || error instanceof SyntaxError) {
          return Response.json({ error:{ code:"INVALID_REQUEST", detail:error.message } }, { status:400 });
        }
        throw error;
      }
    }

    if (url.pathname === THREAD_DIRECTORY_PRESENCE_ROUTE) {
      if (url.search !== "") return Response.json({ error:{ code:"QUERY_NOT_SUPPORTED" } }, { status:400 });
      if (request.method !== "POST") return Response.json({ error:{ code:"METHOD_NOT_ALLOWED" } }, { status:405 });
      if (!privateOperatorAuthorized(request, this.env)) {
        return Response.json({ error:{ code:"PRIVATE_TOKEN_REQUIRED" } }, { status:403 });
      }
      try {
        const body = await request.json();
        if (!body || typeof body !== "object" || Array.isArray(body) || !Array.isArray(body.threadIds)) {
          throw new TypeError("Thread presence request requires threadIds");
        }
        return Response.json({
          contract:"fibre-world-thread-presence-v0.1",
          ...this.directoryForRequest().presence(body.threadIds),
        });
      } catch (error) {
        if (error instanceof TypeError || error instanceof SyntaxError) {
          return Response.json({ error:{ code:"INVALID_REQUEST", detail:error.message } }, { status:400 });
        }
        throw error;
      }
    }
    const directoryEntryMatch = THREAD_DIRECTORY_ENTRY_ROUTE.exec(url.pathname);
    if (directoryEntryMatch !== null) {
      if (url.search !== "") return Response.json({ error:{ code:"QUERY_NOT_SUPPORTED" } }, { status:400 });
      if (request.method !== "GET") return Response.json({ error:{ code:"METHOD_NOT_ALLOWED" } }, { status:405 });
      if (!privateOperatorAuthorized(request, this.env)) {
        return Response.json({ error:{ code:"PRIVATE_TOKEN_REQUIRED" } }, { status:403 });
      }
      const thread = this.directoryEntryForRequest(decodeURIComponent(directoryEntryMatch[1]));
      if (thread === null) return Response.json({ error:{ code:"THREAD_NOT_FOUND" } }, { status:404 });
      return Response.json({
        contract:"fibre-world-thread-directory-entry-v0.1",
        thread,
      });
    }

    const identityMatch = THREAD_IDENTITY_ROUTE.exec(url.pathname);
    if (identityMatch !== null) {
      if (url.search !== "") return Response.json({ error:{ code:"QUERY_NOT_SUPPORTED" } }, { status:400 });
      if (request.method !== "GET") return Response.json({ error:{ code:"METHOD_NOT_ALLOWED" } }, { status:405 });
      const identity = this.directoryForRequest().get(decodeURIComponent(identityMatch[1]));
      if (identity === null) return Response.json({ error:{ code:"THREAD_NOT_FOUND" } }, { status:404 });
      const embodiments = openEmbodimentInspectionStore(this.worldStorage);
      let canonicalPortraits;
      try {
        canonicalPortraits = embodiments.listCurrent(identity.threadId)
          .filter(item => item.kind === "portrait" && item.visibility === "public"
            && item.status === "available" && item.asset?.referenceObjectRef)
          .map(({ embodimentId, revision, kind, status, visibility, asset }) => ({
            embodimentId, revision, kind, status, visibility,
            asset:{
              referenceObjectRef:asset.referenceObjectRef,
              sha256:asset.sha256,
              mediaType:asset.mediaType,
              width:asset.width,
              height:asset.height,
            },
          }));
      } finally {
        embodiments.close();
      }
      return Response.json({
        contract:"fibre-world-thread-identity-v0.3",
        identity:{ ...identity, embodiments:canonicalPortraits },
      });
    }
    const observatoryMatch = THREAD_OBSERVATORY_ROUTE.exec(url.pathname);
    if (observatoryMatch !== null) {
      const view=url.searchParams.get("view")??"full";
      if(!["full","current","origins","body"].includes(view)
        || [...url.searchParams.keys()].some(key=>key!=="view")){
        return Response.json({error:{code:"QUERY_NOT_SUPPORTED"}},{status:400});
      }
      if (request.method !== "GET") return Response.json({ error:{ code:"METHOD_NOT_ALLOWED" } }, { status:405 });
      if (!privateOperatorAuthorized(request, this.env)) {
        return Response.json({ error:{ code:"PRIVATE_TOKEN_REQUIRED" } }, { status:403 });
      }
      const threadId = decodeURIComponent(observatoryMatch[1]);
      const observatory=view==="current"
        ?currentThreadObservatory(this.runtimeForRequest(),threadId)
        :view==="body"
          ?bodyThreadObservatory(this.runtimeForRequest(),threadId)
        :view==="origins"
          ?originsThreadObservatory(this.runtimeForRequest(),threadId)
          :threadObservatory(this.runtimeForRequest(),threadId);
      if (observatory === null) return Response.json({ error:{ code:"THREAD_NOT_FOUND" } }, { status:404 });
      return Response.json({
        contract:"fibre-world-thread-observatory-v0.10",
        deploymentGitSha:typeof this.env?.FIBRE_DEPLOYMENT_GIT_SHA==="string"
          ?this.env.FIBRE_DEPLOYMENT_GIT_SHA
          :null,
        observatory,
      });
    }

    const repairMatch = THREAD_REPAIR_ROUTE.exec(url.pathname);
    if (repairMatch !== null && request.method === "GET") {
      if (url.search !== "") return repairJson(400, { error:{ code:"QUERY_NOT_SUPPORTED" } }, false);
      if (!privateOperatorAuthorized(request, this.env)) {
        return repairJson(403, { error:{ code:"PRIVATE_TOKEN_REQUIRED" } }, false);
      }
      const threadId = decodeURIComponent(repairMatch[1]);
      try {
        await this.refreshCalibrationModel();
        const health = await this.healthProjectionForRequest().inspect(threadId);
        return repairJson(health.diagnosis.exists ? 200 : 404, {
          contract:THREAD_REPAIR_CONTRACT,
          diagnosis:health.diagnosis,
          reconciliation:health.reconciliation,
        }, health.cacheHit);
      } catch (error) {
        console.error(JSON.stringify({
          event:"thread-health-projection-fallback",
          threadId,
          errorName:error?.constructor?.name ?? "Error",
          message:String(error?.message ?? error).slice(0,512),
        }));
        try {
          const response = await this.runtimeForRequest().repairApi.fetch(request);
          if (response !== null) return response;
          throw new Error("Thread repair fallback did not recognize the repair route");
        } catch (fallbackError) {
          console.error(JSON.stringify({
            event:"thread-repair-diagnosis-failed",
            threadId,
            errorName:fallbackError?.constructor?.name ?? "Error",
            message:String(fallbackError?.message ?? fallbackError).slice(0,512),
          }));
          return repairJson(503, {
            error:{
              code:"THREAD_REPAIR_DIAGNOSIS_FAILED",
              detail:fallbackError instanceof Error ? fallbackError.message : String(fallbackError),
              retryable:true,
            },
          }, false);
        }
      }
    }
    if(THREAD_REPAIR_ROUTE.test(url.pathname))await this.refreshCalibrationModel();
    if (url.pathname === "/internal/reconciliation/status") {
      if (url.search !== "") return Response.json({ error:{ code:"QUERY_NOT_SUPPORTED" } },{status:400});
      if (request.method !== "GET") return Response.json({ error:{ code:"METHOD_NOT_ALLOWED" } },{status:405});
      if (!privateOperatorAuthorized(request,this.env)) {
        return Response.json({ error:{ code:"PRIVATE_TOKEN_REQUIRED" } },{status:403});
      }
      const runtime=this.runtimeForRequest();
      const lived=openLivedNowInspectionStore(runtime.worldStorage);
      try{
        return Response.json({
          reconciliation:await reconciliationState(runtime),
          earliestLivedBoundaryAt:lived.nextLivedBoundaryAt(),
          continuityAuditDue:lived.continuityAuditDue(new Date().toISOString()),
        });
      }finally{lived.close();}
    }
    if (url.pathname === "/internal/reconciliation/continuity-audit") {
      if (url.search !== "") return Response.json({ error:{ code:"QUERY_NOT_SUPPORTED" } },{status:400});
      if (request.method !== "POST") return Response.json({ error:{ code:"METHOD_NOT_ALLOWED" } },{status:405});
      if (!privateOperatorAuthorized(request,this.env)) {
        return Response.json({ error:{ code:"PRIVATE_TOKEN_REQUIRED" } },{status:403});
      }
      const runtime=this.runtimeForRequest();
      const lived=openLivedNowStore(runtime.worldStorage);
      try {
        const at=new Date().toISOString();
        const result=await auditLivedContinuity({
          livedNowStore:lived,reconciliationRuntime:runtime.reconciliationRuntime,at,
        });
        return Response.json({ok:true,...result});
      }finally{lived.close();}
    }
    const runtime = this.runtimeForRequest();
    if (url.pathname === "/internal/reconciliation/stop" || url.pathname === "/internal/reconciliation/wake") {
      if (url.search !== "") return Response.json({ error: { code: "QUERY_NOT_SUPPORTED" } }, { status: 400 });
      if (request.method !== "POST") return Response.json({ error: { code: "METHOD_NOT_ALLOWED" } }, { status: 405 });
      if (!privateOperatorAuthorized(request, this.env)) {
        return Response.json({ error: { code: "PRIVATE_TOKEN_REQUIRED" } }, { status: 403 });
      }
      if (url.pathname.endsWith("/stop")) {
        // Pause, not shut down: the World must still answer the wake that
        // follows (Nov 28, a snapshot's stop left staging without an alarm).
        const cancelled = await runtime.reconciliationRuntime.pause();
        return Response.json({ ok: true, action: "stop", cancelled, reconciliation: await reconciliationState(runtime) });
      }
      const wake = await runtime.reconciliationRuntime.requestWake();
      return Response.json({ ok: true, action: "wake", wake, reconciliation: await reconciliationState(runtime) });
    }
    const repairResponse = await runtime.repairApi.fetch(request);
    if (repairResponse !== null) return repairResponse;
    const recoveryResponse = await runtime.visualRecoveryApi.fetch(request);
    if (recoveryResponse !== null) return recoveryResponse;
    const inspectionResponse = await runtime.inspectionApi.fetch(request);
    if (inspectionResponse !== null) return inspectionResponse;
    const birthResponse = await runtime.birthApi.fetch(request);
    if (birthResponse !== null) return birthResponse;
    return Response.json({ error: "not_found" }, { status: 404 });
  }

  async fetch(request) {
    const url=new URL(request.url);
    // Schema revision refusal must precede all World storage/scheduling work.
    if(url.pathname==="/internal/world-schema/migrate"
      &&request.method==="POST")
      return this.withStateCost({kind:"request",method:"POST",path:url.pathname},
        ()=>this.fetchWorldRequest(request,url));
    // Revive a stale alarm independently of World SQL availability.
    const at=Date.now();
    if(this.lastStaleAlarmCheckAt===null
      ||at-this.lastStaleAlarmCheckAt>=60_000){
      const previous=this.lastStaleAlarmCheckAt;
      this.lastStaleAlarmCheckAt=at;
      try{
        const recovery=await reviveStaleWorldAlarm({
          scheduler:this.infraDriver.scheduler,scopeId:WORLD_RECONCILIATION_SCOPE_ID,
          at,lastCheckedAt:previous,
          running:this.runtime?.reconciliationProcess?.running===true,
        });
        if(recovery.revived)console.warn(JSON.stringify({
          event:"world-stale-alarm-rearmed",staleAt:recovery.staleAt,
        }));
      }catch(error){
        console.warn(JSON.stringify({
          event:"world-stale-alarm-check-failed",
          message:String(error?.message??error).slice(0,240),
        }));
      }
    }
    const schema=this.worldSchemaStatus();
    if(schema!==null&&!schema.ready){
      const response={error:worldSchemaStatusError(schema)};
      if(url.pathname.startsWith("/internal/health/")){
        return Response.json({...response,ok:false,service:"world-kernel",
          deploymentGitSha:this.env.FIBRE_DEPLOYMENT_GIT_SHA??null,
          schema}, {status:503});
      }
      return Response.json(response,{status:503});
    }
    if (request.method === "GET"
      && (url.pathname === "/internal/health/state" || url.pathname === "/internal/health/infra")) {
      const storage = await this.health.check();
      // Infrastructure health includes the model providers the World thinks
      // with, as its deployment configures them; the state route does not.
      const health = url.pathname === "/internal/health/infra"
        ? withModelProviders(storage, await modelProviderChecks({ service:"world-kernel", environment:this.env,
          integrations:resolveServiceDeployment(parseDeploymentManifest(cloudflareDeploymentYaml),"world-kernel").integrations }))
        : storage;
      return Response.json({
        ok: storage.level === "normal",
        service: "world-kernel",
        provider: health.provider,
        stateScopeId: WORLD_SCOPE_ID,
        stateChecked: true,
        deploymentGitSha:this.env.FIBRE_DEPLOYMENT_GIT_SHA??null,
        capabilities:["state"],
        health,
      }, { status:storage.level === "normal" ? 200 : 503 });
    }
    return this.withStateCost(
      { kind:"request", method:request.method, path:url.pathname },
      () => this.fetchWorldRequest(request, url),
    );
  }

  async alarm(alarmInfo) {
    const schema=this.worldSchemaStatus();
    if(!schema.ready){
      console.warn(JSON.stringify({
        event:"world-reconciliation-schema-not-installed",
        expectedGitSha:schema.expectedGitSha,
      }));
      await deferAlarmForSchemaInstall(this.ctx.storage);
      return;
    }
    return this.withStateCost({ kind:"alarm", path:"world-reconciliation" }, async () => {
      const runtime = this.runtimeForRequest();
      console.log(JSON.stringify({
        event: "world-reconciliation-alarm-started",
        retryCount: alarmInfo?.retryCount ?? 0,
        isRetry: alarmInfo?.isRetry === true,
      }));
      try {
        const result = await runtime.reconciliationRuntime.handleWake();
        console.log(JSON.stringify({
          event: "world-reconciliation-alarm-completed",
          reconciliationPending: result.reconciliationPending,
          retryDelayMs: result.retryDelayMs,
          nextWakeAt:result.nextWakeAt??null,
          nextWakeStage:result.nextWakeAt==null?null:
            ["environmentEvolution","socialOpportunity",
              "livedBoundary","firstLife","contactReception"].find(stage=>
              result[stage]?.result?.nextDueAt===result.nextWakeAt)??null,
          stages:reconciliationOutcome(result),
        }));
        return result;
      } catch (error) {
        console.error(JSON.stringify({
          event: "world-reconciliation-alarm-failed",
          errorName: error?.constructor?.name ?? "Error",
          message: String(error?.message ?? error).slice(0, 512),
        }));
        throw error;
      }
    });
  }
}

export default createCloudflareDurableObjectServiceRouter({
  service: "world-kernel",
  bindingName: "WORLD_STATE",
  stateScopeId: WORLD_SCOPE_ID,
});
