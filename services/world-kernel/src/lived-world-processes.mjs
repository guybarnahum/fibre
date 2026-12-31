// Role in Fibre: World Kernel runtime module for lived world processes (createLivedWorldProcesses).
// Supports authoritative World state, continuity, or operator inspection.
import { createExperienceConsolidationProcess } from "./lived-experience-consolidation.mjs";
import { createExperienceConsolidationWakeScheduler } from "./lived-experience-consolidation-scheduler.mjs";
import { createThreadContactProcess } from "./thread-contact-process.mjs";
import { createThreadContactPerception } from "./thread-contact-perception.mjs";
import { maybeOpenBodyLedContact } from "./body-contact-opening.mjs";
import { createSocialMeetingService } from "./lived-social-meeting.mjs";
import { createLivedNowService } from "./lived-now-service.mjs";
import { createLivedBoundaryProcess, nextLivedBoundary } from "./lived-now-boundary.mjs";
import { createGenesisFirstLifeProcess } from "./genesis-first-life-process.mjs";
import { createWorldEnvironmentEvolution } from "./world-environment-evolution.mjs";
import { combineWorldEnvironmentProcesses, createWorldEnvironmentOpportunity, worldAmbientScene } from "./world-environment-opportunity.mjs";
import { createWorldDayLived } from "./world-day-lived.mjs";
import { createWorldArrivalPerception } from "./world-arrival-perception.mjs";
import {
  createWorldSocialOpportunity, enqueueEnactedSocialReconsideration, enqueueArrivalWitnessSocialNeedBands,
} from "./world-social-opportunity.mjs";
import { createAppointmentProcess } from "./appointments.mjs";
import { enactedActorOccurrence, coPresentAtActorArrival } from "./world-occurrence.mjs";
import { holdsBooks } from "./scene-glance.mjs";
import { openLivedNowStore } from "./lived-now-store.mjs";
import { openLivedExperienceStore } from "./lived-experience-store.mjs";
import { openSemanticStateStore } from "./semantic-state-store.mjs";
import { openAutobiographicalMemoryStore } from "./autobiographical-memory-store.mjs";
import { openSituatedLifeStore } from "./situated-life-store.mjs";
import { openEmbodimentStore } from "./embodiment-store.mjs";
import { openIdentityStore } from "./identity-store.mjs";
import { openContactStore } from "./contact-store.mjs";
import { openGenesisFirstLifeStore } from "./genesis-first-life-store.mjs";

// The World's lived processes, as its reconciliation runs them: reflection,
// reaching out, receiving, a life's next moment, the World's own happenings,
// social chances and appointments. One wiring for the World as deployed and
// for its local rehearsal (world:fast-forward), so a rehearsal lives by the
// same machinery. `now`/`clock`, when given, are the World's time for every
// process; otherwise each keeps its own default (the wall clock).
export function createLivedWorldProcesses({
  worldStorage, worldStore, reconciliationRuntime, reconciliationProcess,
  reasoningFor, meaningEmbedder = () => null, resolveDestinationGeography = null, catalogue = null,
  // onPublicOccurrence(occurrence, livedNowStore): a Thread has just arrived
  // somewhere or left; an optional notice for viewers, never World history.
  // onPresentEnacted(situation): a Thread's present has changed in its own
  // life; the deployment publishes it to viewers (a lossy projection: a
  // failure never touches the life, and no image is drawn until a human looks,
  // ADR-0051). A rehearsal passes none.
  journalBook, onAfterthoughts = null, onConversationEnded = null, onPublicOccurrence = null, onPresentEnacted = null,
  onWakeScheduled = null, log = null, now = null, clock = null,
}) {
  const timed = now === null ? {} : { now };
  const clocked = clock === null ? {} : { clock };
  const ownedStores = [];
  const own = (store) => {
    if (store && typeof store.close === "function") ownedStores.push(store);
    return store;
  };
  let wakeScheduler = null;
  const wakes = () => wakeScheduler ??= createExperienceConsolidationWakeScheduler({
    reconciliationRuntime, ...(onWakeScheduled ? { onScheduled: onWakeScheduled } : {}),
  });
  // A model port whose adapter is made on first use.
  const lazily = (port) => { let adapter = null; return { invoke: (request) => (adapter ??= reasoningFor(port)).invoke(request) }; };
  const livedNowFor = ({ modelAdapter = reasoningFor("livedNow"), stores = {} } = {}) => createLivedNowService({
    resolveDestinationGeography,
    experienceStore: stores.experienceStore ?? own(openLivedExperienceStore(worldStorage)),
    onSituationEnacted: async (situation, previous, regulationFrame = null) => {
      await enqueueWorldOpportunity(situation, previous, regulationFrame);
      await publishPresent(situation);
    },
    onSituationResolved: (situation) => scheduleNextLivedBoundary(situation),
    livedNowStore: stores.livedNowStore ?? own(openLivedNowStore(worldStorage)),
    worldStore,
    identityStore: stores.identityStore ?? own(openIdentityStore(worldStorage)),
    semanticStateStore: stores.semanticStateStore ?? own(openSemanticStateStore(worldStorage)),
    memoryStore: stores.memoryStore ?? own(openAutobiographicalMemoryStore(worldStorage)),
    situatedLifeStore: stores.situatedLifeStore ?? own(openSituatedLifeStore(worldStorage)),
    modelAdapter,
  });

  async function scheduleNextLivedBoundary(situation) {
    const lived = openLivedNowStore(worldStorage);
    try {
      const dueAt = nextLivedBoundary(lived, situation);
      const result = lived.scheduleNextLivedBoundary({ threadId: situation.threadId, situationId: situation.situationId, dueAt });
      if (result.scheduled) await reconciliationRuntime.requestWakeAt(Date.parse(dueAt));
    } finally {
      lived.close();
    }
  }

  async function publishPresent(situation) {
    if (onPresentEnacted === null) return;
    try {
      await onPresentEnacted(situation);
    } catch (error) {
      log?.(JSON.stringify({ event: "present-publication-failed", threadId: situation.threadId,
        situationId: situation.situationId, message: String(error?.message ?? error).slice(0, 200) }));
    }
  }

  async function enqueueWorldOpportunity(situation, previous = null, regulationFrame = null) {
    // Actor action is already World history at the exact enacted time.
    // Plan renewals and activity refreshes are not fabricated arrivals.
    // Leaving a situation ends that stay: wake consolidation now if the ended
    // stay has unclaimed experiences waiting on the 60-minute window.
    if (previous !== null && previous.situationId !== situation.situationId) {
      const pending = openLivedExperienceStore(worldStorage);
      try {
        const unclaimed = pending.listUnclaimedExperienceConsolidationCandidates({ limit: 64 });
        if (unclaimed.some((item) => item.threadId === situation.threadId && item.situationId === previous.situationId)) {
          await reconciliationRuntime.requestWakeAt(Date.parse(situation.establishedAt));
        }
      } finally { pending.close(); }
    }
    // Falling asleep: the day just lived comes back to it (world-day-lived.mjs).
    if (situation.wakefulness === "asleep" && previous !== null && previous.wakefulness !== "asleep") {
      const days = openLivedExperienceStore(worldStorage);
      try {
        const queued = days.enqueueDayLived({ threadId: situation.threadId, situationId: situation.situationId, dueAt: situation.establishedAt });
        if (queued.inserted) await reconciliationRuntime.requestWakeAt(Date.parse(situation.establishedAt));
      } finally { days.close(); }
    }
    const occurrence = enactedActorOccurrence(previous, situation);
    const atPlace = situation.location?.kind === "place" && situation.wakefulness !== "asleep";
    if (occurrence === null && !atPlace) return;
    const lived = openLivedNowStore(worldStorage);
    let store = null;
    try {
      if (occurrence !== null) onPublicOccurrence?.(occurrence, lived);
      if (!atPlace) return;
      store = openLivedExperienceStore(worldStorage);
      const place = lived.getWorldPlace(situation.threadId, situation.location.placeRef, { required: false });
      const scene = worldAmbientScene({ situation, place, nextBoundaryAt: nextLivedBoundary(lived, situation) });
      if (scene !== null) {
        const later = store.enqueueSceneAmbientOpportunity({
          sceneRef: scene.sceneRef, threadId: situation.threadId, situationId: situation.situationId, dueAt: scene.dueAt,
        });
        if (later.inserted) await reconciliationRuntime.requestWakeAt(Date.parse(scene.dueAt));
      }
      const here = lived.hereOf?.(situation.threadId, situation.location.placeRef) ?? null;
      const venue = here?.hereRef ?? place?.physicalVenue?.ref ?? null;
      const visitorAtClosedDoor = here?.kind === "private"
        && situation.threadId !== here.ownerThreadId
        && !lived.isInsidePrivatePlace?.({
          placeRef: here.hereRef, ownerThreadId: here.ownerThreadId,
          threadId: situation.threadId, at: situation.establishedAt,
        });
      const thread = worldStore.getThread(situation.threadId, { required: false });
      // Pressing apart liked pull (social_contact person:<id>, liked:true,
      // !attained, pressing:true) opens a bounded Body-led contact decision
      // without adding any LLM call at the boundary.
      if (thread !== null) {
        const contactStore = openContactStore(worldStorage);
        const situatedLifeStore = openSituatedLifeStore(worldStorage);
        try {
          const opened = maybeOpenBodyLedContact({
            thread,
            situation,
            regulationFrame,
            livedNowStore: lived,
            experienceStore: store,
            contactStore,
            situatedLifeStore,
            worldReader: worldStore,
            at: situation.establishedAt,
          });
          if (opened?.opened) await reconciliationRuntime.requestWakeAt(Date.parse(situation.establishedAt));
        } finally {
          situatedLifeStore.close();
          contactStore.close();
        }
      }
      const reconsiderationWakes = enqueueEnactedSocialReconsideration({
        situation, previous, thread,
        livedNowStore: lived, experienceStore: store, nextBoundaryAt: nextLivedBoundary(lived, situation),
      });
      for (const dueAt of reconsiderationWakes) await reconciliationRuntime.requestWakeAt(Date.parse(dueAt));
      if (venue !== null && !visitorAtClosedDoor && occurrence?.kind === "arrival") {
        const witnesses = coPresentAtActorArrival(lived, occurrence, venue).slice(0, 2)
          .map((item) => ({ threadId: item.threadId, situationId: item.situationId }));
        // Empty venues do not manufacture company, but a library still has books.
        if (witnesses.length === 0 && !holdsBooks(place)) return;
        const perception = store.enqueueArrivalPerception({
          situationId: situation.situationId, venueRef: venue, dueAt: situation.establishedAt, witnesses,
        });
        const social = witnesses.length === 0 ? { inserted: false } : store.enqueueSocialOpportunity({
          threadId: situation.threadId, situationId: situation.situationId, dueAt: situation.establishedAt,
        });
        if (perception.inserted || social.inserted) await reconciliationRuntime.requestWakeAt(Date.parse(situation.establishedAt));
        const witnessWakes = enqueueArrivalWitnessSocialNeedBands({
          witnesses, at: situation.establishedAt, venueRef: venue,
          livedNowStore: lived, experienceStore: store, worldReader: worldStore,
        });
        for (const dueAt of witnessWakes) await reconciliationRuntime.requestWakeAt(Date.parse(dueAt));
      }
    } finally {
      store?.close();
      lived.close();
    }
  }

  const meetingService = ({ livedNow, stores }) => createSocialMeetingService({
    worldReader: worldStore, livedNow, livedNowStore: stores.livedNowStore,
    identityStore: stores.identityStore ?? own(openIdentityStore(worldStorage)),
    situatedLifeStore: stores.situatedLifeStore, semanticStateStore: stores.semanticStateStore,
    memoryStore: stores.memoryStore, experienceStore: stores.experienceStore,
    embodimentStore: stores.embodimentStore ?? own(openEmbodimentStore(worldStorage)),
    modelAdapter: reasoningFor("encounter", { lazy: true }),
    boundedVenueDiscovery: true, onExperienceQueued: wakes(),
    ...(onConversationEnded ? { onConversationEnded } : {}),
    embedder: meaningEmbedder(), log: log ?? undefined,
  });

  const built = {};
  const processes = Object.freeze({
    experienceConsolidation() {
      return built.consolidation ??= register("setExperienceConsolidationProcess", createExperienceConsolidationProcess({
        worldReader: worldStore,
        livedNowStore: own(openLivedNowStore(worldStorage)),
        semanticStateStore: own(openSemanticStateStore(worldStorage)),
        memoryStore: own(openAutobiographicalMemoryStore(worldStorage)),
        experienceStore: own(openLivedExperienceStore(worldStorage)),
        situatedLifeStore: own(openSituatedLifeStore(worldStorage)),
        embodimentStore: own(openEmbodimentStore(worldStorage)),
        identityStore: own(openIdentityStore(worldStorage)),
        journalBook: journalBook(),
        modelAdapter: reasoningFor("encounter"),
        ...(onAfterthoughts ? { onAfterthoughts } : {}),
        log: log ?? undefined, embedder: meaningEmbedder(), ...timed, ...clocked,
      }));
    },
    contactOutreach() {
      if (built.contactOutreach) return built.contactOutreach;
      const stores = {
        livedNowStore: own(openLivedNowStore(worldStorage)), situatedLifeStore: own(openSituatedLifeStore(worldStorage)),
        semanticStateStore: own(openSemanticStateStore(worldStorage)), memoryStore: own(openAutobiographicalMemoryStore(worldStorage)),
      };
      const livedNow = livedNowFor({ stores });
      const experienceStore = own(openLivedExperienceStore(worldStorage));
      const embodimentStore = own(openEmbodimentStore(worldStorage));
      return built.contactOutreach = register("setContactOutreachProcess", createThreadContactProcess({
        worldReader: worldStore, livedNow,
        situatedLifeStore: stores.situatedLifeStore, semanticStateStore: stores.semanticStateStore,
        memoryStore: stores.memoryStore, experienceStore,
        contactStore: own(openContactStore(worldStorage)), livedNowStore: stores.livedNowStore,
        modelAdapter: reasoningFor("encounter"), identityStore: own(openIdentityStore(worldStorage)),
        // Going over to someone here is the ordinary approach (presence).
        meetingService: meetingService({ livedNow, stores: { ...stores, experienceStore, embodimentStore } }),
        embodimentStore, embedder: meaningEmbedder(), log: log ?? undefined, ...timed,
      }));
    },
    contactReception() {
      if (built.contactReception) return built.contactReception;
      const stores = {
        livedNowStore: own(openLivedNowStore(worldStorage)), semanticStateStore: own(openSemanticStateStore(worldStorage)),
        memoryStore: own(openAutobiographicalMemoryStore(worldStorage)),
      };
      const livedNow = livedNowFor({ stores });
      return built.contactReception = register("setContactReceptionProcess", createThreadContactPerception({
        contactStore: own(openContactStore(worldStorage)), livedNow, livedNowStore: stores.livedNowStore,
        worldReader: worldStore, semanticStateStore: stores.semanticStateStore, memoryStore: stores.memoryStore,
        experienceStore: own(openLivedExperienceStore(worldStorage)),
        modelAdapter: lazily("encounter"), onExperienceQueued: wakes(), ...timed,
      }));
    },
    livedBoundary() {
      if (built.livedBoundary) return built.livedBoundary;
      const stores = { livedNowStore: own(openLivedNowStore(worldStorage)), situatedLifeStore: own(openSituatedLifeStore(worldStorage)) };
      const livedNow = livedNowFor({ stores, modelAdapter: lazily("livedNow") });
      built.firstLife = register("setFirstLifeProcess", createGenesisFirstLifeProcess({
        workStore: own(openGenesisFirstLifeStore(worldStorage)), livedNow,
        livedNowStore: stores.livedNowStore, situatedLifeStore: stores.situatedLifeStore, worldReader: worldStore, ...timed,
      }));
      return built.livedBoundary = register("setLivedBoundaryProcess", createLivedBoundaryProcess({
        livedNowStore: stores.livedNowStore, livedNow, log: log ?? null, ...timed,
      }));
    },
    environment() {
      if (built.environment) return built.environment;
      const shared = {
        experienceStore: own(openLivedExperienceStore(worldStorage)),
        livedNowStore: own(openLivedNowStore(worldStorage)),
        worldReader: worldStore,
        semanticStateStore: own(openSemanticStateStore(worldStorage)),
        memoryStore: own(openAutobiographicalMemoryStore(worldStorage)),
        situatedLifeStore: own(openSituatedLifeStore(worldStorage)),
        identityStore: own(openIdentityStore(worldStorage)),
        modelAdapter: reasoningFor("encounter"),
        onExperienceQueued: wakes(), ...timed,
      };
      return built.environment = register("setEnvironmentEvolutionProcess", combineWorldEnvironmentProcesses(
        createWorldEnvironmentOpportunity({ ...shared, log }),
        createWorldEnvironmentEvolution(shared),
        // A library's display is filled from the public-domain catalogue the
        // first time someone arrives in front of it.
        createWorldArrivalPerception({ ...shared, embodimentStore: own(openEmbodimentStore(worldStorage)),
          embedder: meaningEmbedder(), log: log ?? undefined, ...(catalogue ? { catalogue } : {}) }),
        // The day just lived, as a Thread falls asleep.
        createWorldDayLived(shared),
      ));
    },
    socialOpportunity() {
      if (built.socialOpportunity) return built.socialOpportunity;
      const stores = {
        livedNowStore: own(openLivedNowStore(worldStorage)), experienceStore: own(openLivedExperienceStore(worldStorage)),
        identityStore: own(openIdentityStore(worldStorage)), situatedLifeStore: own(openSituatedLifeStore(worldStorage)),
        semanticStateStore: own(openSemanticStateStore(worldStorage)), memoryStore: own(openAutobiographicalMemoryStore(worldStorage)),
      };
      // Quiet social opportunities need neither planning nor encounter inference.
      const livedNow = livedNowFor({ stores, modelAdapter: lazily("livedNow") });
      built.socialOpportunity = register("setSocialOpportunityProcess", createWorldSocialOpportunity({
        experienceStore: stores.experienceStore, livedNowStore: stores.livedNowStore,
        meetingService: meetingService({ livedNow, stores }), worldReader: worldStore, ...timed,
      }));
      // Whether each came to a meeting two Threads agreed to; no model call.
      built.appointments = register("setAppointmentProcess", createAppointmentProcess({
        experienceStore: stores.experienceStore, livedNowStore: stores.livedNowStore, worldReader: worldStore,
        situatedLifeStore: stores.situatedLifeStore, embodimentStore: own(openEmbodimentStore(worldStorage)),
        onExperienceQueued: wakes(), ...clocked,
      }));
      return built.socialOpportunity;
    },
    // Every process the reconciliation runs, registered with it.
    all() {
      for (const name of ["experienceConsolidation", "contactOutreach", "contactReception", "livedBoundary", "environment", "socialOpportunity"])
        processes[name]();
      return processes;
    },
    close() {
      while (ownedStores.length > 0) {
        const store = ownedStores.pop();
        try { store.close(); } catch { /* ignore already-closed store during teardown */ }
      }
    },
    wakes, livedNowFor, scheduleNextLivedBoundary, enqueueWorldOpportunity,
  });
  function register(setter, process) { reconciliationProcess[setter](process); return process; }
  return processes;
}
