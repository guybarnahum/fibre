import baseWorker, { FibreWorldDurableObject as BaseWorldDurableObject } from "./worker.mjs";
import { createCloudflareActivityRecorder } from "../../cloudflare-activity.mjs";
import cloudflareDeploymentYaml from "../../environments/cloudflare.yaml";
import { parseDeploymentManifest, resolveServiceDeployment } from "../../manifest.mjs";
import { meteredReasoningIntegration,routedReasoningIntegration,selectMeaningIntegration } from "../../integration-selection.mjs";
import { createLivedEncounterWriteApi } from "#services/world-kernel/src/lived-encounter-write-api.mjs";
import { createEnvironmentalEncounterService } from "#services/world-kernel/src/lived-environmental-encounter.mjs";
import { createWorldEnvironmentEvolution } from "#services/world-kernel/src/world-environment-evolution.mjs";
import {
  combineWorldEnvironmentProcesses,
  createWorldEnvironmentOpportunity,
  worldAmbientScene,
} from "#services/world-kernel/src/world-environment-opportunity.mjs";
import { createEnvironmentalEncounterWriteApi } from "#services/world-kernel/src/lived-environmental-encounter-write-api.mjs";
import { createSocialMeetingService } from "#services/world-kernel/src/lived-social-meeting.mjs";
import {
  createWorldSocialOpportunity,
  enqueueEnactedSocialReconsideration,
  enqueueArrivalWitnessSocialNeedBands,
} from "#services/world-kernel/src/world-social-opportunity.mjs";
import { createAppointmentProcess } from "#services/world-kernel/src/appointments.mjs";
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
import { holdsBooks } from "#services/world-kernel/src/scene-glance.mjs";
import {
  nextLivedBoundary,
  createLivedBoundaryProcess,
} from "#services/world-kernel/src/lived-now-boundary.mjs";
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
import { createExperienceConsolidationProcess } from "#services/world-kernel/src/lived-experience-consolidation.mjs";
import { createExperienceConsolidationWakeScheduler } from "#services/world-kernel/src/lived-experience-consolidation-scheduler.mjs";
import { createLiveEncounterRegistry } from "#services/world-kernel/src/live-encounter-registry.mjs";
import { openContactStore } from "#services/world-kernel/src/contact-store.mjs";
import { createContactWriteApi } from "#services/world-kernel/src/contact-write-api.mjs";
import { createThreadContactProcess } from "#services/world-kernel/src/thread-contact-process.mjs";
import { createThreadContactPerception } from "#services/world-kernel/src/thread-contact-perception.mjs";
import { openLivedNowStore } from "#services/world-kernel/src/lived-now-store.mjs";
import { enactedActorOccurrence,coPresentAtActorArrival } from "#services/world-kernel/src/world-occurrence.mjs";
import { createWorldArrivalPerception } from "#services/world-kernel/src/world-arrival-perception.mjs";
import { openGenesisFirstLifeStore } from "#services/world-kernel/src/genesis-first-life-store.mjs";
import { createGenesisFirstLifeProcess } from "#services/world-kernel/src/genesis-first-life-process.mjs";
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

const DEPLOYMENT = parseDeploymentManifest(cloudflareDeploymentYaml);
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
    this.worldEnvironmentEvolutionProcess = null;
    this.livedNowApi = null;
    this.socialMeetingApi = null;
    this.worldSocialOpportunityProcess = null;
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
    this.experienceConsolidationProcess = null;
    this.experienceConsolidationWakeScheduler = null;
    this.contactOutreachProcess = null;
    this.contactReceptionProcess = null;
    this.contactReceptionModelAdapter = null;
    this.livedBoundaryProcess = null;
    this.firstLifeProcess = null;
    this.livedBoundaryModelAdapter = null;
    this.liveEncounterRegistry = createLiveEncounterRegistry();
  }

  // Every World model call is metered by deployment port and cognitive job,
  // and thinks with the model the manifest names for that job, else the
  // port's.
  reasoningFor(port,{lazy=false}={}) {
    const integrations=resolveServiceDeployment(DEPLOYMENT,"world-kernel").integrations;
    return meteredReasoningIntegration(routedReasoningIntegration(integrations,port,{lazy,environment:this.env}),{
      port,captureDepths:integrations[port]?.config?.captureDepths??[],
    });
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

  experienceConsolidationWakeSchedulerForRequest() {
    if(this.experienceConsolidationWakeScheduler===null){
      this.experienceConsolidationWakeScheduler=createExperienceConsolidationWakeScheduler({
        reconciliationRuntime:this.runtimeForRequest().reconciliationRuntime,
        onScheduled:({queued,wake})=>{
          console.log(JSON.stringify({
            event:"experience-consolidation-wake-requested",
            threadId:queued.threadId,
            experienceId:queued.experienceId,
            scheduledTimeMs:wake.scheduledTimeMs,
            reusedExistingAlarm:wake.existing===true,
          }));
        },
      });
    }
    return this.experienceConsolidationWakeScheduler;
  }

  experienceConsolidationProcessForRequest() {
    if(this.experienceConsolidationProcess===null){
      const runtime=this.runtimeForRequest();
      const deployment=resolveServiceDeployment(DEPLOYMENT,"world-kernel");
      this.experienceConsolidationProcess=createExperienceConsolidationProcess({
        worldReader:runtime.worldStore,
        livedNowStore:openLivedNowStore(runtime.worldStorage),
        semanticStateStore:openSemanticStateStore(runtime.worldStorage),
        memoryStore:openAutobiographicalMemoryStore(runtime.worldStorage),
        experienceStore:openLivedExperienceStore(runtime.worldStorage),
        situatedLifeStore:openSituatedLifeStore(runtime.worldStorage),
        embodimentStore:openEmbodimentStore(runtime.worldStorage),
        identityStore:openIdentityStore(runtime.worldStorage),
        journalBook:this.journalBookForRequest(),
        modelAdapter:this.reasoningFor("encounter"),
        onAfterthoughts:(event)=>this.liveEncounterRegistry.publishAfterthoughts(event),
        log:console.log,
        embedder:this.meaningEmbedder(),
      });
      runtime.reconciliationProcess.setExperienceConsolidationProcess(
        this.experienceConsolidationProcess,
      );
    }
    return this.experienceConsolidationProcess;
  }

  contactOutreachProcessForRequest() {
    if(this.contactOutreachProcess===null){
      const runtime=this.runtimeForRequest();
      const deployment=resolveServiceDeployment(DEPLOYMENT,"world-kernel");
      const livedNowStore=openLivedNowStore(runtime.worldStorage);
      const situatedLifeStore=openSituatedLifeStore(runtime.worldStorage);
      const semanticStateStore=openSemanticStateStore(runtime.worldStorage);
      const memoryStore=openAutobiographicalMemoryStore(runtime.worldStorage);
      const livedNow=createLivedNowService({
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
      const experienceStore=openLivedExperienceStore(runtime.worldStorage);
      const embodimentStore=openEmbodimentStore(runtime.worldStorage);
      this.contactOutreachProcess=createThreadContactProcess({
        worldReader:runtime.worldStore,
        livedNow,
        situatedLifeStore,
        semanticStateStore,
        memoryStore,
        experienceStore,
        contactStore:openContactStore(runtime.worldStorage),
        livedNowStore,
        modelAdapter:this.reasoningFor("encounter"),
        // Going over to someone here is the ordinary approach (presence).
        meetingService:createSocialMeetingService({
          worldReader:runtime.worldStore,livedNow,livedNowStore,
          identityStore:openIdentityStore(runtime.worldStorage),
          situatedLifeStore,semanticStateStore,memoryStore,experienceStore,embodimentStore,
          modelAdapter:this.reasoningFor("encounter",{lazy:true}),
          boundedVenueDiscovery:true,
          onExperienceQueued:this.experienceConsolidationWakeSchedulerForRequest(),
          onConversationEnded:logConversationEnded,
          embedder:this.meaningEmbedder(),log:console.log,
        }),
        embodimentStore,
        embedder:this.meaningEmbedder(),log:console.log,
      });
      runtime.reconciliationProcess.setContactOutreachProcess(
        this.contactOutreachProcess,
      );
    }
    return this.contactOutreachProcess;
  }

  contactReceptionProcessForRequest(){
    if(this.contactReceptionProcess===null){
      const runtime=this.runtimeForRequest();
      const deployment=resolveServiceDeployment(DEPLOYMENT,"world-kernel");
      const livedNowStore=openLivedNowStore(runtime.worldStorage);
      const semanticStateStore=openSemanticStateStore(runtime.worldStorage);
      const memoryStore=openAutobiographicalMemoryStore(runtime.worldStorage);
      const livedNow=createLivedNowService({
        resolveDestinationGeography:this.destinationGeographyResolver(),
        experienceStore:openLivedExperienceStore(runtime.worldStorage),
        onSituationEnacted:(situation,previous)=>this.enqueueWorldOpportunity(situation,previous),
        onSituationResolved:(situation)=>this.scheduleNextLivedBoundary(situation),
        livedNowStore,worldStore:runtime.worldStore,
        identityStore:openIdentityStore(runtime.worldStorage),
        semanticStateStore,memoryStore,
        situatedLifeStore:openSituatedLifeStore(runtime.worldStorage),
        modelAdapter:this.reasoningFor("livedNow"),
      });
      this.contactReceptionProcess=createThreadContactPerception({
        contactStore:openContactStore(runtime.worldStorage),
        livedNow,livedNowStore,worldReader:runtime.worldStore,
        semanticStateStore,memoryStore,
        experienceStore:openLivedExperienceStore(runtime.worldStorage),
        modelAdapter:{
          invoke:async(request)=>{
            this.contactReceptionModelAdapter??=this.reasoningFor("encounter");
            return this.contactReceptionModelAdapter.invoke(request);
          },
        },
        onExperienceQueued:this.experienceConsolidationWakeSchedulerForRequest(),
      });
      runtime.reconciliationProcess.setContactReceptionProcess(this.contactReceptionProcess);
    }
    return this.contactReceptionProcess;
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
    if(this.worldEnvironmentEvolutionProcess===null){
      const runtime=this.runtimeForRequest();
      const deployment=resolveServiceDeployment(DEPLOYMENT,"world-kernel");
      const shared={
        experienceStore:openLivedExperienceStore(runtime.worldStorage),
        livedNowStore:openLivedNowStore(runtime.worldStorage),
        worldReader:runtime.worldStore,
        semanticStateStore:openSemanticStateStore(runtime.worldStorage),
        memoryStore:openAutobiographicalMemoryStore(runtime.worldStorage),
        situatedLifeStore:openSituatedLifeStore(runtime.worldStorage),
        modelAdapter:this.reasoningFor("encounter"),
        onExperienceQueued:this.experienceConsolidationWakeSchedulerForRequest(),
      };
      this.worldEnvironmentEvolutionProcess=combineWorldEnvironmentProcesses(
        createWorldEnvironmentOpportunity(shared),
        createWorldEnvironmentEvolution(shared),
        createWorldArrivalPerception({
          ...shared,embodimentStore:openEmbodimentStore(runtime.worldStorage),
          embedder:this.meaningEmbedder(),log:console.log,
          // A library's display is filled from the public-domain catalogue
          // the first time someone arrives in front of it.
          catalogue:{listWorks:(query)=>listPublicDomainWorks(query),
            readPassage:(query)=>readGutenbergPassage(query),
            fetchText:(query)=>fetchGutenbergText(query)},
        }),
      );
      runtime.reconciliationProcess.setEnvironmentEvolutionProcess(
        this.worldEnvironmentEvolutionProcess,
      );
    }
    return this.worldEnvironmentEvolutionProcess;
  }

  worldSocialOpportunityProcessForRequest(){
    if(this.worldSocialOpportunityProcess===null){
      const runtime=this.runtimeForRequest();
      const deployment=resolveServiceDeployment(DEPLOYMENT,"world-kernel");
      const livedNowStore=openLivedNowStore(runtime.worldStorage);
      const experienceStore=openLivedExperienceStore(runtime.worldStorage);
      const identityStore=openIdentityStore(runtime.worldStorage);
      const situatedLifeStore=openSituatedLifeStore(runtime.worldStorage);
      const semanticStateStore=openSemanticStateStore(runtime.worldStorage);
      const memoryStore=openAutobiographicalMemoryStore(runtime.worldStorage);
      // Quiet social opportunities need neither planning nor encounter inference.
      let livedNowModelAdapter=null;
      const livedNow=createLivedNowService({
        resolveDestinationGeography:this.destinationGeographyResolver(),
        experienceStore,
        livedNowStore,worldStore:runtime.worldStore,
        identityStore,semanticStateStore,memoryStore,situatedLifeStore,
        modelAdapter:{
          invoke:(request)=>{
            livedNowModelAdapter??=this.reasoningFor("livedNow");
            return livedNowModelAdapter.invoke(request);
          },
        },
        onSituationEnacted:(situation,previous)=>this.enqueueWorldOpportunity(situation,previous),
        onSituationResolved:(situation)=>this.scheduleNextLivedBoundary(situation),
      });
      const meetingService=createSocialMeetingService({
        worldReader:runtime.worldStore,livedNow,livedNowStore,
        identityStore,situatedLifeStore,semanticStateStore,memoryStore,experienceStore,
        embodimentStore:openEmbodimentStore(runtime.worldStorage),
        modelAdapter:this.reasoningFor("encounter",{lazy:true}),
        boundedVenueDiscovery:true,
        onExperienceQueued:this.experienceConsolidationWakeSchedulerForRequest(),
        onConversationEnded:logConversationEnded,
        embedder:this.meaningEmbedder(),log:console.log,
      });
      this.worldSocialOpportunityProcess=createWorldSocialOpportunity({
        experienceStore,livedNowStore,meetingService,
        worldReader:runtime.worldStore,
      });
      runtime.reconciliationProcess.setSocialOpportunityProcess(
        this.worldSocialOpportunityProcess,
      );
      // Whether each came to a meeting two Threads agreed to; no model call.
      runtime.reconciliationProcess.setAppointmentProcess(createAppointmentProcess({
        experienceStore,livedNowStore,worldReader:runtime.worldStore,situatedLifeStore,
        embodimentStore:openEmbodimentStore(runtime.worldStorage),
        onExperienceQueued:this.experienceConsolidationWakeSchedulerForRequest(),
      }));
    }
    return this.worldSocialOpportunityProcess;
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
    const runtime=this.runtimeForRequest();
    const lived=openLivedNowStore(runtime.worldStorage);
    const dueAt=nextLivedBoundary(lived,situation);
    const result=lived.scheduleNextLivedBoundary({
      threadId:situation.threadId,situationId:situation.situationId,dueAt,
    });
    if(result.scheduled){
      await runtime.reconciliationRuntime.requestWakeAt(Date.parse(dueAt));
    }
  }

  livedBoundaryProcessForRequest(){
    if(this.livedBoundaryProcess===null){
      const runtime=this.runtimeForRequest();
      const deployment=resolveServiceDeployment(DEPLOYMENT,"world-kernel");
      const livedNowStore=openLivedNowStore(runtime.worldStorage);
      const situatedLifeStore=openSituatedLifeStore(runtime.worldStorage);
      const livedNow=createLivedNowService({
        resolveDestinationGeography:this.destinationGeographyResolver(),
        experienceStore:openLivedExperienceStore(runtime.worldStorage),
        livedNowStore,worldStore:runtime.worldStore,
        identityStore:openIdentityStore(runtime.worldStorage),
        semanticStateStore:openSemanticStateStore(runtime.worldStorage),
        memoryStore:openAutobiographicalMemoryStore(runtime.worldStorage),
        situatedLifeStore,
        modelAdapter:{
          invoke:async(request)=>{
            this.livedBoundaryModelAdapter??=this.reasoningFor("livedNow");
            return this.livedBoundaryModelAdapter.invoke(request);
          },
        },
        onSituationEnacted:(situation,previous)=>this.enqueueWorldOpportunity(situation,previous),
        onSituationResolved:(situation)=>this.scheduleNextLivedBoundary(situation),
      });
      this.livedBoundaryProcess=createLivedBoundaryProcess({
        livedNowStore,livedNow,log:console.log,
      });
      this.firstLifeProcess=createGenesisFirstLifeProcess({
        workStore:openGenesisFirstLifeStore(runtime.worldStorage),livedNow,
        livedNowStore,situatedLifeStore,worldReader:runtime.worldStore,
      });
      runtime.reconciliationProcess.setFirstLifeProcess(this.firstLifeProcess);
      runtime.reconciliationProcess.setLivedBoundaryProcess(this.livedBoundaryProcess);
    }
    return this.livedBoundaryProcess;
  }

  async enqueueWorldOpportunity(situation,previous=null){
    // Actor action is already World history at the exact enacted time.
    // Plan renewals and activity refreshes are not fabricated arrivals.
    const occurrence=enactedActorOccurrence(previous,situation);
    const atPlace=situation.location?.kind==="place"&&situation.wakefulness!=="asleep";
    if(occurrence===null&&!atPlace)return;
    const runtime=this.runtimeForRequest();
    const lived=openLivedNowStore(runtime.worldStorage);
    if(occurrence!==null){
      // World has already committed this movement. The notification is only
      // an optional browser invalidation, never another event or life action.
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
    }
    if(!atPlace)return;
    const store=openLivedExperienceStore(runtime.worldStorage);
    const place=lived.getWorldPlace(
      situation.threadId,situation.location.placeRef,{required:false},
    );
    const scene=worldAmbientScene({
      situation,place,nextBoundaryAt:nextLivedBoundary(lived,situation),
    });
    if(scene!==null){
      const later=store.enqueueSceneAmbientOpportunity({
        sceneRef:scene.sceneRef,threadId:situation.threadId,
        situationId:situation.situationId,dueAt:scene.dueAt,
      });
      if(later.inserted)await this.runtimeForRequest()
        .reconciliationRuntime.requestWakeAt(Date.parse(scene.dueAt));
    }
    const venue=lived.getWorldPlace(
      situation.threadId,situation.location.placeRef,{required:false},
    )?.physicalVenue?.ref??null;
    const reconsiderationWakes=enqueueEnactedSocialReconsideration({
      situation,previous,thread:runtime.worldStore.getThread(
        situation.threadId,{required:false},
      ),livedNowStore:lived,experienceStore:store,
      nextBoundaryAt:nextLivedBoundary(lived,situation),
    });
    for(const dueAt of reconsiderationWakes){
      await runtime.reconciliationRuntime.requestWakeAt(Date.parse(dueAt));
    }
    if(venue!==null&&occurrence?.kind==="arrival"){
      const witnesses=coPresentAtActorArrival(lived,occurrence,venue).slice(0,2)
        .map(item=>({threadId:item.threadId,situationId:item.situationId}));
      // Empty venues do not manufacture company, but a library still has books.
      if(witnesses.length===0&&!holdsBooks(place))return;
      const perception=store.enqueueArrivalPerception({
        situationId:situation.situationId,venueRef:venue,
        dueAt:situation.establishedAt,witnesses,
      });
      const social=witnesses.length===0?{inserted:false}:store.enqueueSocialOpportunity({
        threadId:situation.threadId,situationId:situation.situationId,
        dueAt:situation.establishedAt,
      });
      if(perception.inserted||social.inserted)await this.runtimeForRequest()
        .reconciliationRuntime.requestWakeAt(Date.parse(situation.establishedAt));
      const witnessWakes=enqueueArrivalWitnessSocialNeedBands({
        witnesses,at:situation.establishedAt,venueRef:venue,
        livedNowStore:lived,experienceStore:store,worldReader:runtime.worldStore,
      });
      for(const dueAt of witnessWakes){
        await runtime.reconciliationRuntime.requestWakeAt(Date.parse(dueAt));
      }
    }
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
    this.experienceConsolidationProcessForRequest();
    this.contactOutreachProcessForRequest();
    this.contactReceptionProcessForRequest();
    this.livedBoundaryProcessForRequest();
    this.worldEnvironmentEvolutionProcessForRequest();
    this.worldSocialOpportunityProcessForRequest();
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
