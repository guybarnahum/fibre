// Role in Fibre: Deployment composition (world-kernel / cloudflare) for encounter worker (FibreWorldDurableObject).
// Wires provider-neutral Fibre services to concrete runtime bindings and secrets.
import baseWorker, { FibreWorldDurableObject as BaseWorldDurableObject } from "./worker.mjs";
import { createCloudflareActivityRecorder } from "#infra/deployments/cloudflare/activity.mjs";
import { CLOUDFLARE_DEPLOYMENT_MANIFEST } from "#infra/deployments/environments/bundled.mjs";
import { resolveServiceDeployment } from "#infra/deployments/manifest.mjs";
import { meteredReasoningIntegration,selectMeaningIntegration } from "#infra/deployments/routing/integration-selection.mjs";
import { createLiveOverrideCache,liveOverrideReaderFromEnv,liveRoutedReasoningIntegration } from "#infra/deployments/routing/live-overrides.mjs";
import { createLivedEncounterWriteApi } from "#services/world-kernel/src/lived-encounter-write-api.mjs";
import { createEnvironmentalEncounterService } from "#services/world-kernel/src/lived-environmental-encounter.mjs";
import { createEnvironmentalEncounterWriteApi } from "#services/world-kernel/src/lived-environmental-encounter-write-api.mjs";
import { createSocialMeetingService } from "#services/world-kernel/src/lived-social-meeting.mjs";
import { createSocialMeetingWriteApi } from "#services/world-kernel/src/lived-social-meeting-write-api.mjs";
import { createLivedCommonsService } from "#services/world-kernel/src/lived-commons.mjs";
import { createLivedCommonsWriteApi } from "#services/world-kernel/src/lived-commons-write-api.mjs";
import { createThreadJournalBook } from "#services/world-kernel/src/thread-journal-book.mjs";
import { createThreadJournalReadApi } from "#services/world-kernel/src/thread-journal-read-api.mjs";
import { createLivedNowPublicationService } from "#services/world-kernel/src/lived-now-publication-service.mjs";
import { createLivedNowService } from "#services/world-kernel/src/lived-now-service.mjs";
import { worldAlarmNeedsRevival } from "#services/world-kernel/src/world-reconciliation-process.mjs";
import { resolveGeoNamesLocality } from "#integrations/geography/geonames.mjs";
import { listPublicDomainWorks } from "#integrations/books/gutendex.mjs";
import { fetchGutenbergText, readGutenbergPassage } from "#integrations/books/gutenberg-text.mjs";
import { composeWorldCatalogue, createRemoteLibraryCatalogue } from "#integrations/library/remote-library-client.mjs";
import { createLivedNowWriteApi } from "#services/world-kernel/src/lived-now-write-api.mjs";
import { createInsideFibreAvailabilityService } from "#services/world-kernel/src/inside-fibre-availability.mjs";
import { createInsideFibreWorkService } from "#services/world-kernel/src/inside-fibre-work.mjs";
import { createInsideFibreWorkWriteApi } from "#services/world-kernel/src/inside-fibre-work-write-api.mjs";
import { openInsideFibreWorkStore } from "#services/world-kernel/src/inside-fibre-work-store.mjs";
import { openFibreCreditStore } from "#services/world-kernel/src/fibre-credit-store.mjs";
import { createInsideFibreVisitorMeetingService } from "#services/world-kernel/src/inside-fibre-visitor-meeting.mjs";
import { createInsideFibreVisitorMeetingWriteApi } from "#services/world-kernel/src/inside-fibre-visitor-meeting-write-api.mjs";
import { createPublicVisitorEncounterService } from "#services/world-kernel/src/public-visitor-encounter.mjs";
import { createPublicVisitorEncounterWriteApi } from "#services/world-kernel/src/public-visitor-encounter-write-api.mjs";
import { createLiveEncounterRegistry } from "#services/world-kernel/src/live-encounter-registry.mjs";
import { createLivedWorldProcesses } from "#services/world-kernel/src/lived-world-processes.mjs";
import { openContactStore } from "#services/world-kernel/src/contact-store.mjs";
import { createContactWriteApi } from "#services/world-kernel/src/contact-write-api.mjs";
import { openLivedNowStore } from "#services/world-kernel/src/lived-now-store.mjs";
import { createWorldVenueWriteApi } from "#services/world-kernel/src/live-world-venue-write-api.mjs";
import { openIdentityStore } from "#services/world-kernel/src/identity-store.mjs";
import { openSemanticStateStore } from "#services/world-kernel/src/semantic-state-store.mjs";
import { openLivedExperienceStore } from "#services/world-kernel/src/lived-experience-store.mjs";
import { openAutobiographicalMemoryStore } from "#services/world-kernel/src/autobiographical-memory-store.mjs";
import { openSituatedLifeStore } from "#services/world-kernel/src/situated-life-store.mjs";
import { openEmbodimentStore } from "#services/world-kernel/src/embodiment-store.mjs";
import { openThreadLifeRestStore } from "#services/world-kernel/src/thread-life-rest-store.mjs";
import { createThreadLifeRestWriteApi } from "#services/world-kernel/src/thread-life-rest-write-api.mjs";
import { GENOME_EXPRESSION_ROUTE, createThreadGenomeExpressionApi } from "#services/world-kernel/src/thread-genome-expression-api.mjs";
import { ThreadGenomeExpressionStore } from "#services/world-kernel/src/thread-genome-expression-store.mjs";
import { createRelationshipInspectionApi,openRelationshipInspectionStore } from "#services/world-kernel/src/relationship-inspection.mjs";
import { createThreadPresentationPublisher } from "../service-boundaries.mjs";

const DEPLOYMENT = CLOUDFLARE_DEPLOYMENT_MANIFEST;
const LIVED_ENCOUNTER_ROUTE = "/internal/lived-encounter";
const ENVIRONMENTAL_ENCOUNTER_ROUTE = "/internal/environmental-encounter";
const LIVED_NOW_ROUTE = "/internal/lived-now/ensure";
const WORLD_VENUE_ROUTE = "/internal/world-venues/bind";
const WORLD_PUBLIC_PLACE_ROUTE = "/internal/world-venues/admit-public";
const WORLD_PRIVATE_PLACE_ROUTE = "/internal/world-venues/locate-private";
const WORLD_PUBLIC_LIST_ROUTE = "/internal/world-venues/places";
const WORLD_DISCOVERY_ROUTE = "/internal/world-venues/discovery";
const WORLD_APPEARANCE_ROUTE = "/internal/world-venues/appearance";
const SOCIAL_MEETING_ROUTE = "/internal/social-meeting";
const LIVED_COMMONS_ROUTE = "/internal/lived-commons";
const INSIDE_FIBRE_WORK_OFFER_ROUTE = "/internal/inside-fibre/work-offer";
const INSIDE_FIBRE_WORK_STATE_ROUTE = "/internal/inside-fibre/work-state";
const INSIDE_FIBRE_MEETING_ENTRY_ROUTE = "/internal/inside-fibre/meeting-entry";
const INSIDE_FIBRE_VISITOR_ENCOUNTER_ROUTE = "/internal/inside-fibre/visitor-encounter";
const PUBLIC_VISITOR_ENCOUNTER_ROUTE = "/internal/public-visitor-encounter";
const PUBLIC_VISITOR_INTERRUPT_ROUTE = "/internal/public-visitor-encounter/interrupt";
const PERSON_CONTACT_CAPABILITY_ROUTE = "/internal/contact/person-capability";
const PERSON_CONTACT_REVOKE_ROUTE = "/internal/contact/person-capability/revoke";
const PERSON_CONTACT_INBOX_ROUTE = "/internal/contact/inbox";
const THREAD_JOURNAL_ROUTE = /^\/internal\/threads\/[^/]+\/journal$/u;
const THREAD_LIFE_ROUTES = new Set(["/internal/thread-life","/internal/thread-life/rest","/internal/thread-life/wake"]);
const RELATIONSHIPS_ROUTE = "/internal/relationships";

function bindingFetch(binding) {
  return (input, init) => binding.fetch(input instanceof Request ? input : new Request(input, init));
}

// Operator telemetry: how each live conversation ended; no words.
const logConversationEnded=(ending)=>console.log(JSON.stringify({event:"live-social-encounter-ended",...ending}));

export class FibreWorldDurableObject extends BaseWorldDurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.livedEncounterApi = null;
    this.environmentalEncounterApi = null;
    this.livedNowApi = null;
    this.socialMeetingApi = null;
    this.livedCommonsApi = null;
    this.insideFibreWorkApi = null;
    this.insideFibreMeetingApi = null;
    this.publicVisitorEncounterApi = null;
    this.contactApi = null;
    this.threadJournalApi = null;
    this.worldVenueApi = null;
    this.threadLifeApi = null;
    this.genomeExpressionApi = null;
    this.relationshipsApi = null;
    this.threadJournalBook = null;
    this.livedWorld = null;
    this.presentPublication = null;
    this.liveEncounterRegistry = createLiveEncounterRegistry();
    this.liveOverrides = createLiveOverrideCache({ readOverrides: liveOverrideReaderFromEnv(env) });
  }

  // Every World model call is metered by deployment port and cognitive job,
  // and thinks with the model the manifest (plus certified live overrides) names.
  reasoningFor(port,{lazy=false}={}) {
    const integrations=resolveServiceDeployment(DEPLOYMENT,"world-kernel").integrations;
    return meteredReasoningIntegration(liveRoutedReasoningIntegration({
      manifest:DEPLOYMENT,serviceId:"world-kernel",port,cache:this.liveOverrides,lazy,environment:this.env,
    }),{ port,captureDepths:integrations[port]?.config?.captureDepths??[] });
  }

  // Meaning (S5b repair): World's embedding port, or null to measure by words.
  meaningEmbedder() {
    const integration=resolveServiceDeployment(DEPLOYMENT,"world-kernel").integrations.meaning;
    return selectMeaningIntegration(integration??null,{environment:this.env});
  }

  journalBookForRequest() {
    if (this.threadJournalBook === null) {
      const storage=this.runtimeForRequest().worldStorage;
      this.threadJournalBook = createThreadJournalBook({
        storage,
        experienceStore:openLivedExperienceStore(storage),
      });
    }
    return this.threadJournalBook;
  }

  // The World's lived processes, one wiring shared with its local rehearsal
  // (world:fast-forward): lived-world-processes.mjs.
  livedWorldForRequest() {
    if(this.livedWorld===null){
      const runtime=this.runtimeForRequest();
      const booksCatalogue={
        listWorks:(query)=>listPublicDomainWorks(query),
        readPassage:(query)=>readGutenbergPassage(query),
        fetchText:(query)=>fetchGutenbergText(query),
      };
      const catalogue=this.env?.LIBRARY
        ?composeWorldCatalogue({
          books:booksCatalogue,
          library:createRemoteLibraryCatalogue({fetcher:this.env.LIBRARY}),
        })
        :booksCatalogue;
      this.livedWorld=createLivedWorldProcesses({
        worldStorage:runtime.worldStorage,worldStore:runtime.worldStore,
        reconciliationRuntime:runtime.reconciliationRuntime,
        reconciliationProcess:runtime.reconciliationProcess,
        reasoningFor:(port,options)=>this.reasoningFor(port,options),
        meaningEmbedder:()=>this.meaningEmbedder(),
        resolveDestinationGeography:this.destinationGeographyResolver(),
        catalogue,
        journalBook:()=>this.journalBookForRequest(),
        onAfterthoughts:(event)=>this.liveEncounterRegistry.publishAfterthoughts(event),
        onConversationEnded:logConversationEnded,
        // World has already committed this movement. The notification is only
        // an optional browser invalidation, never another event or life action.
        onPublicOccurrence:(occurrence,lived)=>{
          try{
            if(lived.getPublicPlace(occurrence.placeRef)!==null
              &&runtime.infraDriver?.realtime?.publish){
              this.ctx.waitUntil(runtime.infraDriver.realtime.publish("admin",{
                entity:"world",id:"events",aspect:"occurrence",
              }).catch(error=>console.warn(JSON.stringify({
                event:"world-admin-invalidation-failed",
                message:error instanceof Error?error.message:String(error),
              }))));
            }
          }catch(error){
            console.warn(JSON.stringify({
              event:"world-admin-invalidation-failed",
              message:error instanceof Error?error.message:String(error),
            }));
          }
        },
        // A life's new present reaches viewers in order; no image until a human looks (ADR-0051).
        onPresentEnacted:(situation)=>this.presentPublicationForRequest().publishCurrentSituation(situation),
        onWakeScheduled:({queued,wake})=>{
          console.log(JSON.stringify({
            event:"experience-consolidation-wake-requested",
            threadId:queued.threadId,
            experienceId:queued.experienceId,
            scheduledTimeMs:wake.scheduledTimeMs,
            reusedExistingAlarm:wake.existing===true,
          }));
        },
        log:console.log,
      });
    }
    return this.livedWorld;
  }

  presentPublicationForRequest() {
    const { worldStorage } = this.runtimeForRequest();
    return this.presentPublication ??= createLivedNowPublicationService({
      livedNowStore:openLivedNowStore(worldStorage), situatedLifeStore:openSituatedLifeStore(worldStorage),
      presentationPublisher:createThreadPresentationPublisher({ baseUrl:"https://thread-presentation.internal",
        privateToken:this.env.FIBRE_PRIVATE_TOKEN, fetchImpl:bindingFetch(this.env.THREAD_PRESENTATION) }),
    });
  }

  experienceConsolidationWakeSchedulerForRequest() {
    return this.livedWorldForRequest().wakes();
  }

  experienceConsolidationProcessForRequest() {
    return this.livedWorldForRequest().experienceConsolidation();
  }

  contactOutreachProcessForRequest() {
    return this.livedWorldForRequest().contactOutreach();
  }

  contactReceptionProcessForRequest(){
    return this.livedWorldForRequest().contactReception();
  }

  encounterApiForRequest() {
    if (this.livedEncounterApi === null) {
      const runtime = this.runtimeForRequest();
      const deployment = resolveServiceDeployment(DEPLOYMENT, "world-kernel");
      this.livedEncounterApi = createLivedEncounterWriteApi({
        worldReader: runtime.worldStore,
        livedNowStore: openLivedNowStore(runtime.worldStorage),
        semanticStateStore: openSemanticStateStore(runtime.worldStorage),
        experienceStore: openLivedExperienceStore(runtime.worldStorage),
        memoryStore: openAutobiographicalMemoryStore(runtime.worldStorage),
        modelAdapter: this.reasoningFor("encounter"),
        activityRecorder: createCloudflareActivityRecorder({ env: this.env, service: "world-kernel" }),
        onExperienceQueued:this.experienceConsolidationWakeSchedulerForRequest(),
        privateToken: this.env.FIBRE_PRIVATE_TOKEN,
      });
    }
    return this.livedEncounterApi;
  }

  worldEnvironmentEvolutionProcessForRequest(){
    return this.livedWorldForRequest().environment();
  }

  worldSocialOpportunityProcessForRequest(){
    return this.livedWorldForRequest().socialOpportunity();
  }

  environmentalEncounterApiForRequest() {
    if (this.environmentalEncounterApi === null) {
      const runtime = this.runtimeForRequest();
      const deployment = resolveServiceDeployment(DEPLOYMENT, "world-kernel");
      const livedNowStore = openLivedNowStore(runtime.worldStorage);
      const situatedLifeStore = openSituatedLifeStore(runtime.worldStorage);
      const semanticStateStore = openSemanticStateStore(runtime.worldStorage);
      const memoryStore = openAutobiographicalMemoryStore(runtime.worldStorage);
      const experienceStore = openLivedExperienceStore(runtime.worldStorage);
      const livedNow = createLivedNowService({
        resolveDestinationGeography:this.destinationGeographyResolver(),
        experienceStore:openLivedExperienceStore(runtime.worldStorage),
        onSituationEnacted:(situation,previous)=>this.enqueueWorldOpportunity(situation,previous),
        onSituationResolved:(situation)=>this.scheduleNextLivedBoundary(situation),
        livedNowStore,
        worldStore:runtime.worldStore,
        identityStore:openIdentityStore(runtime.worldStorage),
        semanticStateStore,
        memoryStore,
        situatedLifeStore,
        modelAdapter:this.reasoningFor("livedNow"),
      });
      const encounterService = createEnvironmentalEncounterService({
        worldReader:runtime.worldStore,
        livedNow,
        livedNowStore,
        situatedLifeStore,
        semanticStateStore,
        memoryStore,
        experienceStore,
        embodimentStore:openEmbodimentStore(runtime.worldStorage),
        modelAdapter:this.reasoningFor("encounter"),
        onExperienceQueued:this.experienceConsolidationWakeSchedulerForRequest(),
        onWorldFollowupQueued:({dueAt})=>{
          const delayMs=Math.max(0,Math.min(3_600_000,Date.parse(dueAt)-Date.now()));
          return runtime.reconciliationRuntime.requestWakeAfter(delayMs);
        },
      });
      this.environmentalEncounterApi = createEnvironmentalEncounterWriteApi({
        encounterService,
        privateToken:this.env.FIBRE_PRIVATE_TOKEN,
      });
    }
    return this.environmentalEncounterApi;
  }

  socialMeetingApiForRequest() {
    if (this.socialMeetingApi === null) {
      const runtime = this.runtimeForRequest();
      const deployment = resolveServiceDeployment(DEPLOYMENT, "world-kernel");
      const livedNowStore = openLivedNowStore(runtime.worldStorage);
      const identityStore = openIdentityStore(runtime.worldStorage);
      const situatedLifeStore = openSituatedLifeStore(runtime.worldStorage);
      const semanticStateStore = openSemanticStateStore(runtime.worldStorage);
      const memoryStore = openAutobiographicalMemoryStore(runtime.worldStorage);
      const experienceStore = openLivedExperienceStore(runtime.worldStorage);
      const livedNow = createLivedNowService({
        resolveDestinationGeography:this.destinationGeographyResolver(),
        experienceStore:openLivedExperienceStore(runtime.worldStorage),
        onSituationEnacted:(situation,previous)=>this.enqueueWorldOpportunity(situation,previous),
        onSituationResolved:(situation)=>this.scheduleNextLivedBoundary(situation),
        livedNowStore,
        worldStore:runtime.worldStore,
        identityStore,
        semanticStateStore,
        memoryStore,
        situatedLifeStore,
        modelAdapter:this.reasoningFor("livedNow"),
      });
      const meetingService = createSocialMeetingService({
        worldReader:runtime.worldStore,
        livedNow,
        livedNowStore,
        identityStore,
        situatedLifeStore,
        semanticStateStore,
        memoryStore,
        experienceStore,
        modelAdapter:this.reasoningFor("encounter"),
        liveEncounterRegistry:this.liveEncounterRegistry,
        onExperienceQueued:this.experienceConsolidationWakeSchedulerForRequest(),
        onConversationEnded:logConversationEnded,
        embedder:this.meaningEmbedder(),log:console.log,
      });
      this.socialMeetingApi = createSocialMeetingWriteApi({
        meetingService,
        privateToken:this.env.FIBRE_PRIVATE_TOKEN,
      });
    }
    return this.socialMeetingApi;
  }

  livedCommonsApiForRequest() {
    if (this.livedCommonsApi === null) {
      const runtime = this.runtimeForRequest();
      const deployment = resolveServiceDeployment(DEPLOYMENT, "world-kernel");
      const livedNowStore = openLivedNowStore(runtime.worldStorage);
      const identityStore = openIdentityStore(runtime.worldStorage);
      const semanticStateStore = openSemanticStateStore(runtime.worldStorage);
      const memoryStore = openAutobiographicalMemoryStore(runtime.worldStorage);
      const situatedLifeStore = openSituatedLifeStore(runtime.worldStorage);
      const livedNow = createLivedNowService({
        resolveDestinationGeography:this.destinationGeographyResolver(),
        experienceStore:openLivedExperienceStore(runtime.worldStorage),
        onSituationEnacted:(situation,previous)=>this.enqueueWorldOpportunity(situation,previous),
        onSituationResolved:(situation)=>this.scheduleNextLivedBoundary(situation),
        livedNowStore,
        worldStore:runtime.worldStore,
        identityStore,
        semanticStateStore,
        memoryStore,
        situatedLifeStore,
        modelAdapter:this.reasoningFor("livedNow"),
      });
      const commonsService = createLivedCommonsService({
        worldReader:runtime.worldStore,
        livedNow,
        livedNowStore,
        identityStore,
        semanticStateStore,
        memoryStore,
        situatedLifeStore,
        modelAdapter:this.reasoningFor("encounter"),
      });
      this.livedCommonsApi = createLivedCommonsWriteApi({
        commonsService,
        privateToken:this.env.FIBRE_PRIVATE_TOKEN,
      });
    }
    return this.livedCommonsApi;
  }

  insideFibreWorkApiForRequest() {
    if (this.insideFibreWorkApi === null) {
      const runtime = this.runtimeForRequest();
      const deployment = resolveServiceDeployment(DEPLOYMENT, "world-kernel");
      const livedNowStore = openLivedNowStore(runtime.worldStorage);
      const identityStore = openIdentityStore(runtime.worldStorage);
      const semanticStateStore = openSemanticStateStore(runtime.worldStorage);
      const memoryStore = openAutobiographicalMemoryStore(runtime.worldStorage);
      const situatedLifeStore = openSituatedLifeStore(runtime.worldStorage);
      const workStore = openInsideFibreWorkStore(runtime.worldStorage);
      const fibreCreditStore = openFibreCreditStore(runtime.worldStorage, {
        worldReader:runtime.worldStore,
      });
      const workService = createInsideFibreWorkService({
        worldReader:runtime.worldStore,
        livedNowStore,
        identityStore,
        semanticStateStore,
        memoryStore,
        situatedLifeStore,
        workStore,
        fibreCreditStore,
        modelAdapter:this.reasoningFor("livedNow"),
      });
      this.insideFibreWorkApi = createInsideFibreWorkWriteApi({
        workService,
        workStore,
        fibreCreditStore,
        privateToken:this.env.FIBRE_PRIVATE_TOKEN,
      });
    }
    return this.insideFibreWorkApi;
  }

  insideFibreMeetingApiForRequest() {
    if (this.insideFibreMeetingApi === null) {
      const runtime = this.runtimeForRequest();
      const deployment = resolveServiceDeployment(DEPLOYMENT, "world-kernel");
      const livedNowStore = openLivedNowStore(runtime.worldStorage);
      const identityStore = openIdentityStore(runtime.worldStorage);
      const semanticStateStore = openSemanticStateStore(runtime.worldStorage);
      const memoryStore = openAutobiographicalMemoryStore(runtime.worldStorage);
      const situatedLifeStore = openSituatedLifeStore(runtime.worldStorage);
      const experienceStore = openLivedExperienceStore(runtime.worldStorage);
      const workStore = openInsideFibreWorkStore(runtime.worldStorage);
      const fibreCreditStore = openFibreCreditStore(runtime.worldStorage, {
        worldReader:runtime.worldStore,
      });
      const livedNow = createLivedNowService({
        resolveDestinationGeography:this.destinationGeographyResolver(),
        experienceStore:openLivedExperienceStore(runtime.worldStorage),
        onSituationEnacted:(situation,previous)=>this.enqueueWorldOpportunity(situation,previous),
        onSituationResolved:(situation)=>this.scheduleNextLivedBoundary(situation),
        livedNowStore,
        worldStore:runtime.worldStore,
        identityStore,
        semanticStateStore,
        memoryStore,
        situatedLifeStore,
        modelAdapter:this.reasoningFor("livedNow"),
      });
      const availability = createInsideFibreAvailabilityService({
        livedNow,
        livedNowStore,
        workStore,
      });
      const meetingService = createInsideFibreVisitorMeetingService({
        availability,
        worldReader:runtime.worldStore,
        livedNowStore,
        semanticStateStore,
        memoryStore,
        experienceStore,
        workStore,
        fibreCreditStore,
        modelAdapter:this.reasoningFor("encounter"),
        onExperienceQueued:this.experienceConsolidationWakeSchedulerForRequest(),
      });
      const publication = createLivedNowPublicationService({
        livedNowStore,
        situatedLifeStore,
        presentationPublisher:createThreadPresentationPublisher({
          baseUrl:"https://thread-presentation.internal",
          privateToken:this.env.FIBRE_PRIVATE_TOKEN,
          fetchImpl:bindingFetch(this.env.THREAD_PRESENTATION),
        }),
      });
      this.insideFibreMeetingApi = createInsideFibreVisitorMeetingWriteApi({
        meetingService,
        publication,
        privateToken:this.env.FIBRE_PRIVATE_TOKEN,
      });
    }
    return this.insideFibreMeetingApi;
  }

  publicVisitorEncounterApiForRequest() {
    if (this.publicVisitorEncounterApi === null) {
      const runtime = this.runtimeForRequest();
      const deployment = resolveServiceDeployment(DEPLOYMENT, "world-kernel");
      const livedNowStore = openLivedNowStore(runtime.worldStorage);
      const identityStore = openIdentityStore(runtime.worldStorage);
      const semanticStateStore = openSemanticStateStore(runtime.worldStorage);
      const memoryStore = openAutobiographicalMemoryStore(runtime.worldStorage);
      const situatedLifeStore = openSituatedLifeStore(runtime.worldStorage);
      const experienceStore = openLivedExperienceStore(runtime.worldStorage);
      const modelAdapter = this.reasoningFor("encounter");
      // Observe the real hot-path cost without adding cognition or persisting a transcript.
      const measuredModelAdapter = {
        ...modelAdapter,
        async invoke(request) {
          const started = Date.now();
          let invocation;
          try {
            invocation = await modelAdapter.invoke(request);
            return invocation;
          } finally {
            const id = request.clientRequestId;
            const stage = id.startsWith("interior_") ? "participation"
              : id.startsWith("lived-encounter_") ? "expression"
                : id.startsWith("encounter-experience_") ? "experience" : "other";
            console.log(JSON.stringify({
              event:"public-encounter-model-usage",
              stage,
              outcome:invocation === undefined ? "failed" : "completed",
              elapsedMs:Date.now() - started,
              provider:invocation?.provenance?.provider ?? modelAdapter.provider,
              modelId:invocation?.provenance?.modelId ?? modelAdapter.modelId,
              attempts:invocation?.provenance?.invocationAttempts ?? null,
              usage:invocation?.provenance?.usage ?? null,
            }));
          }
        },
      };
      const livedNow = createLivedNowService({
        resolveDestinationGeography:this.destinationGeographyResolver(),
        experienceStore:openLivedExperienceStore(runtime.worldStorage),
        onSituationEnacted:(situation,previous)=>this.enqueueWorldOpportunity(situation,previous),
        onSituationResolved:(situation)=>this.scheduleNextLivedBoundary(situation),
        livedNowStore,
        worldStore:runtime.worldStore,
        identityStore,
        semanticStateStore,
        memoryStore,
        situatedLifeStore,
        modelAdapter:this.reasoningFor("livedNow"),
      });
      const encounterService = createPublicVisitorEncounterService({
        worldReader:runtime.worldStore,
        livedNow,
        livedNowStore,
        identityStore,
        situatedLifeStore,
        semanticStateStore,
        memoryStore,
        experienceStore,
        modelAdapter:measuredModelAdapter,
        onExperienceQueued:this.experienceConsolidationWakeSchedulerForRequest(),
      });
      this.publicVisitorEncounterApi = createPublicVisitorEncounterWriteApi({
        encounterService,
        privateToken:this.env.FIBRE_PRIVATE_TOKEN,
      });
    }
    return this.publicVisitorEncounterApi;
  }

  contactApiForRequest() {
    if(this.contactApi===null){
      const runtime=this.runtimeForRequest();
      this.contactApi=createContactWriteApi({
        contactStore:openContactStore(runtime.worldStorage),
        privateToken:this.env.FIBRE_PRIVATE_TOKEN,
        onRouteChanged:()=>runtime.reconciliationRuntime.requestWake(),
      });
    }
    return this.contactApi;
  }

  journalApiForRequest() {
    if (this.threadJournalApi === null) {
      this.threadJournalApi = createThreadJournalReadApi({
        journalBook:this.journalBookForRequest(),
        privateToken:this.env.FIBRE_PRIVATE_TOKEN,
      });
    }
    return this.threadJournalApi;
  }

  // Geocoding is invoked only after the Thread selects a genuinely unknown
  // locality; ordinary waking and planning never query an external provider.
  destinationGeographyResolver(){
    const username=this.env?.GEONAMES_USERNAME;
    return typeof username==="string"&&username.trim()
      ?(destination)=>resolveGeoNamesLocality({...destination,username})
      :null;
  }

  livedNowApiForRequest() {
    if (this.livedNowApi === null) {
      const runtime = this.runtimeForRequest();
      const deployment = resolveServiceDeployment(DEPLOYMENT, "world-kernel");
      const livedNowStore = openLivedNowStore(runtime.worldStorage);
      const situatedLifeStore = openSituatedLifeStore(runtime.worldStorage);
      const livedNow = createLivedNowService({
        resolveDestinationGeography:this.destinationGeographyResolver(),
        experienceStore:openLivedExperienceStore(runtime.worldStorage),
        onSituationEnacted:(situation,previous)=>this.enqueueWorldOpportunity(situation,previous),
        onSituationResolved:(situation)=>this.scheduleNextLivedBoundary(situation),
        livedNowStore,
        worldStore: runtime.worldStore,
        identityStore: openIdentityStore(runtime.worldStorage),
        semanticStateStore: openSemanticStateStore(runtime.worldStorage),
        memoryStore: openAutobiographicalMemoryStore(runtime.worldStorage),
        situatedLifeStore,
        modelAdapter: this.reasoningFor("livedNow"),

      });
      const presentation = createLivedNowPublicationService({
        livedNowStore,
        situatedLifeStore,
        presentationPublisher: createThreadPresentationPublisher({
          baseUrl: "https://thread-presentation.internal",
          privateToken: this.env.FIBRE_PRIVATE_TOKEN,
          fetchImpl: bindingFetch(this.env.THREAD_PRESENTATION),
        }),
      });
      this.livedNowApi = createLivedNowWriteApi({
        livedNow,
        publication: presentation,
        privateToken: this.env.FIBRE_PRIVATE_TOKEN,
      });
    }
    return this.livedNowApi;
  }

  async scheduleNextLivedBoundary(situation){
    return this.livedWorldForRequest().scheduleNextLivedBoundary(situation);
  }

  livedBoundaryProcessForRequest(){
    return this.livedWorldForRequest().livedBoundary();
  }

  async enqueueWorldOpportunity(situation,previous=null){
    return this.livedWorldForRequest().enqueueWorldOpportunity(situation,previous);
  }

  threadLifeApiForRequest(){
    if(this.threadLifeApi===null){
      const runtime=this.runtimeForRequest();
      this.threadLifeApi=createThreadLifeRestWriteApi({
        restStore:openThreadLifeRestStore(runtime.worldStorage),
        privateToken:this.env.FIBRE_PRIVATE_TOKEN,
        onWake:()=>runtime.reconciliationRuntime.requestWake(),
      });
    }
    return this.threadLifeApi;
  }

  genomeExpressionApiForRequest(){
    this.genomeExpressionApi??=createThreadGenomeExpressionApi({
      expressionStore:new ThreadGenomeExpressionStore(this.runtimeForRequest().worldStorage),
      privateToken:this.env.FIBRE_PRIVATE_TOKEN,
    });
    return this.genomeExpressionApi;
  }

  relationshipsApiForRequest(){
    if(this.relationshipsApi===null){
      this.relationshipsApi=createRelationshipInspectionApi({
        inspectionStore:openRelationshipInspectionStore(this.runtimeForRequest().worldStorage),
        privateToken:this.env.FIBRE_PRIVATE_TOKEN,
      });
    }
    return this.relationshipsApi;
  }

  worldVenueApiForRequest(){
    if(this.worldVenueApi===null){
      this.worldVenueApi=createWorldVenueWriteApi({
        livedNowStore:openLivedNowStore(this.runtimeForRequest().worldStorage),
        privateToken:this.env.FIBRE_PRIVATE_TOKEN,
      });
    }
    return this.worldVenueApi;
  }

  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname !== LIVED_ENCOUNTER_ROUTE
      && url.pathname !== ENVIRONMENTAL_ENCOUNTER_ROUTE
      && url.pathname !== LIVED_NOW_ROUTE
      && url.pathname !== WORLD_VENUE_ROUTE
      && url.pathname !== WORLD_PUBLIC_PLACE_ROUTE
      && url.pathname !== WORLD_PRIVATE_PLACE_ROUTE
      && url.pathname !== WORLD_PUBLIC_LIST_ROUTE
      && url.pathname !== WORLD_DISCOVERY_ROUTE
      && url.pathname !== WORLD_APPEARANCE_ROUTE
      && url.pathname !== SOCIAL_MEETING_ROUTE
      && url.pathname !== LIVED_COMMONS_ROUTE
      && url.pathname !== INSIDE_FIBRE_WORK_OFFER_ROUTE
      && url.pathname !== INSIDE_FIBRE_WORK_STATE_ROUTE
      && url.pathname !== INSIDE_FIBRE_MEETING_ENTRY_ROUTE
      && url.pathname !== INSIDE_FIBRE_VISITOR_ENCOUNTER_ROUTE
      && url.pathname !== PUBLIC_VISITOR_ENCOUNTER_ROUTE
      && url.pathname !== PUBLIC_VISITOR_INTERRUPT_ROUTE
      && url.pathname !== PERSON_CONTACT_CAPABILITY_ROUTE
      && url.pathname !== PERSON_CONTACT_REVOKE_ROUTE
      && url.pathname !== PERSON_CONTACT_INBOX_ROUTE
      && !THREAD_LIFE_ROUTES.has(url.pathname)
      && url.pathname !== GENOME_EXPRESSION_ROUTE
      && url.pathname !== RELATIONSHIPS_ROUTE
      && !THREAD_JOURNAL_ROUTE.test(url.pathname)) {
      return super.fetch(request);
    }
    return this.withStateCost(
      { kind:"request", method:request.method, path:url.pathname },
      () => (url.pathname === WORLD_VENUE_ROUTE
        || url.pathname === WORLD_PUBLIC_PLACE_ROUTE
        || url.pathname === WORLD_PRIVATE_PLACE_ROUTE
        || url.pathname === WORLD_PUBLIC_LIST_ROUTE
        || url.pathname === WORLD_DISCOVERY_ROUTE
        || url.pathname === WORLD_APPEARANCE_ROUTE)
        ? this.worldVenueApiForRequest().fetch(request)
        : url.pathname === LIVED_NOW_ROUTE
        ? this.livedNowApiForRequest().fetch(request)
        : THREAD_LIFE_ROUTES.has(url.pathname)
        ? this.threadLifeApiForRequest().fetch(request)
        : url.pathname === GENOME_EXPRESSION_ROUTE
        ? this.genomeExpressionApiForRequest().fetch(request)
        : url.pathname === RELATIONSHIPS_ROUTE
        ? this.relationshipsApiForRequest().fetch(request)
        : url.pathname === LIVED_ENCOUNTER_ROUTE
          ? this.encounterApiForRequest().fetch(request)
          : url.pathname === ENVIRONMENTAL_ENCOUNTER_ROUTE
            ? this.environmentalEncounterApiForRequest().fetch(request)
            : url.pathname === SOCIAL_MEETING_ROUTE
              ? this.socialMeetingApiForRequest().fetch(request)
              : url.pathname === LIVED_COMMONS_ROUTE
                ? this.livedCommonsApiForRequest().fetch(request)
                : url.pathname === INSIDE_FIBRE_WORK_OFFER_ROUTE
                  || url.pathname === INSIDE_FIBRE_WORK_STATE_ROUTE
                  ? this.insideFibreWorkApiForRequest().fetch(request)
                  : url.pathname === INSIDE_FIBRE_MEETING_ENTRY_ROUTE
                  || url.pathname === INSIDE_FIBRE_VISITOR_ENCOUNTER_ROUTE
                  ? this.insideFibreMeetingApiForRequest().fetch(request)
                  : url.pathname === PUBLIC_VISITOR_ENCOUNTER_ROUTE
                  || url.pathname === PUBLIC_VISITOR_INTERRUPT_ROUTE
                    ? this.publicVisitorEncounterApiForRequest().fetch(request)
                    : url.pathname === PERSON_CONTACT_CAPABILITY_ROUTE
                      || url.pathname === PERSON_CONTACT_REVOKE_ROUTE
                      || url.pathname === PERSON_CONTACT_INBOX_ROUTE
                      ? this.contactApiForRequest().fetch(request)
                      : this.journalApiForRequest().fetch(request),
    );
  }

  async alarm(alarmInfo) {
    this.livedWorldForRequest().all();
    return super.alarm(alarmInfo);
  }
}

// A single hourly watchdog repairs a missing World alarm without polling
// individual Threads. Ordinary life remains driven by admitted Flight Plans.
export default Object.freeze({
  ...baseWorker,
  async scheduled(_controller,env){
    try{
    const world=env.WORLD_STATE.getByName("world");
    const headers={"x-fibre-private-token":env.FIBRE_PRIVATE_TOKEN};
    const base="https://world.internal/internal/reconciliation/";
    const status=await world.fetch(new Request(base+"status",{headers}));
    if(!status.ok)throw new Error("World continuity watchdog could not inspect reconciliation");
    let state=await status.json();
    if(state.continuityAuditDue===true){
      const audit=await world.fetch(new Request(base+"continuity-audit",{
        method:"POST",headers,
      }));
      if(!audit.ok)throw new Error("World continuity watchdog could not audit life obligations");
      const result=await audit.json();
      if(result.audited===true)console.log(JSON.stringify({
        event:"world-life-continuity-audit",
        repaired:result.repaired,hasMore:result.hasMore,
        earliestLifeWakeAt:result.earliestLifeWakeAt,
        nextAuditAt:result.nextAuditAt,
      }));
      // The audit may have repaired the very alarm this status read saw
      // missing. Check its new state before requesting an extra wake.
      const updated=await world.fetch(new Request(base+"status",{headers}));
      if(!updated.ok)throw new Error("World continuity watchdog could not verify scheduling");
      state=await updated.json();
    }
    if(!worldAlarmNeedsRevival({
      scheduledTimeMs:state.reconciliation?.scheduledTimeMs??null,
      earliestLivedBoundaryAt:state.earliestLivedBoundaryAt??null,
    }))return;
    const wake=await world.fetch(new Request(base+"wake",{method:"POST",headers}));
    if(!wake.ok)throw new Error("World continuity watchdog could not re-arm reconciliation");
    }catch(error){
      console.error(JSON.stringify({
        event:"world-continuity-watchdog-failed",
        message:String(error?.message??error).slice(0,240),
      }));
      throw error;
    }
  },
});
