// Role in Fibre: Read-only Thread Observatory and location-projection builders
// for Cloudflare World Kernel (`/internal/threads/:id/observatory?view=...`).
//
// Where this sits in Fibre:
//   Layer 7 (Infrastructure & Deployments — Cloudflare World Kernel host).
//   Pure inspection projections over read-only World stores (`*InspectionStore`).
//   Never mutates Thread or World state, and never runs cognition.
//
// Key invariants (for humans & AI):
//   - Every opened read-only inspection store MUST be closed in a `finally` block
//     to avoid leaking SQLite cursors across Durable Object requests.
//   - Views are intentionally scoped to keep K5 Durable Object row-reads small:
//       * `current`: present situation + latest personal plan only (default light check)
//       * `origins`: bounded genesis publication prefix (64 episodes) + recent memories
//       * `body`   : derived social Body trajectory, felt words, and ADR-0041 knowledge
//       * `full`   : complete operator dossier (bounded slices, never unbounded scans)
//   - `privatelyKnownCurrentPlace`, `operatorCurrentPlace`, and `disclosures` are
//     operator-only god-view evidence; never leak them into public directory views.
import { openAutobiographicalMemoryInspectionStore } from "#services/world-kernel/src/autobiographical-memory-store.mjs";
import { openContactInspectionStore } from "#services/world-kernel/src/contact-store.mjs";
import {
  projectCurrentThreadLocation,
  projectOperatorCurrentPlace,
  genesisContextLocations,
  isModernGenesisPlace,
  isModernGenesisWorldPlace,
} from "#services/world-kernel/src/current-thread-location.mjs";
import { openLivedExperienceInspectionStore } from "#services/world-kernel/src/lived-experience-store.mjs";
import { openInformationDisclosureStore } from "#services/world-kernel/src/information-disclosure-store.mjs";
import { knowledgeMeasures } from "#services/world-kernel/src/knowledge.mjs";
import { openLivedNowInspectionStore } from "#services/world-kernel/src/lived-now-store.mjs";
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

// Tolerates reading optional lived tables against older snapshots before their
// first writable schema install; rethrows all non-missing-table errors.
export function optionalLivedRead(read, fallback) {
  try { return read(); }
  catch (error) {
    if (/no such table:/iu.test(error?.message ?? String(error))) return fallback;
    throw error;
  }
}

export function projectedCurrentLocation(livedNow, threadId, {
  currentSituation, privatePlace = null, worldPlaces = [], placeEpisodes = [],
}) {
  const direct = projectCurrentThreadLocation({
    currentSituation, privatePlace, worldPlaces, placeEpisodes,
  });
  // A direct private visibility decision wins over sibling-context inference.
  if (direct !== null || privatePlace !== null
    || !(placeEpisodes.some(isModernGenesisPlace)
      || worldPlaces.some(isModernGenesisWorldPlace))) return direct;
  // A personal place may be a sibling of a previously located modern
  // Genesis context. Resolve only that shared, attested context, not birth.
  return projectCurrentThreadLocation({
    currentSituation,
    privatePlace,
    worldPlaces,
    placeEpisodes,
    contextLocations: genesisContextLocations(
      placeEpisodes,
      livedNow.listLocatedGenesisContexts([threadId]),
      { worldPlaces, threadId },
    ),
  });
}

export function projectedOperatorLocation(livedNow, threadId, {
  currentSituation, privatePlace = null, placeEpisodes = [], worldPlaces = [],
  currentLocation = null,
}) {
  const direct = projectOperatorCurrentPlace({
    currentSituation, privatePlace, worldPlaces,
  });
  if (direct !== null || currentLocation !== null
    || !(placeEpisodes.some(isModernGenesisPlace)
      || worldPlaces.some(isModernGenesisWorldPlace))) return direct;
  return projectOperatorCurrentPlace({
    currentSituation,
    privatePlace,
    placeEpisodes,
    worldPlaces,
    privateContextLocations: genesisContextLocations(
      placeEpisodes,
      livedNow.listLocatedGenesisContexts([threadId]),
      { privatePerspective: true, worldPlaces, threadId },
    ),
  });
}

// ---------------------------------------------------------------------------
// Scoped Observatory views: origins, body, current, and full
// ---------------------------------------------------------------------------

// A deliberately selected Origins read has a bounded publication-prefix
// query, separate from normal current life and from all-time event replay.
export function originsThreadObservatory(runtime, threadId) {
  const thread = runtime.worldStore.getThread(threadId, { required: false });
  if (thread === null) return null;
  const episodes = runtime.genesisStore.listGenesisLifeEpisodes(threadId, { limit: 64 });
  const publication = runtime.genesisStore.getGenesisPublicationSeed(threadId);
  const memory = openAutobiographicalMemoryInspectionStore(runtime.worldStorage);
  let memories;
  try { memories = memory.listCurrentMemories(threadId, { newestFirst: true, limit: 24 }); }
  finally { memory.close(); }
  return Object.freeze({
    threadId,
    memories: structuredClone(memories),
    origin: {
      admitted: true,
      publication,
      scannedSequenceThrough: 129,
      limit: 64,
      truncated: episodes.length === 64,
      genesisEpisodes: episodes.map((event) => Object.freeze({
        eventId: event.eventId,
        sequence: event.sequence,
        occurredAt: event.occurredAt,
        ageAtEvent: event.payload?.ageAtEvent ?? null,
        observableAction: event.payload?.observableAction ?? null,
        episodeId: event.payload?.episodeId ?? null,
        genesisId: event.provenance?.genesisId ?? null,
        placeRef: event.payload?.placeRef ?? null,
        participantRefs: event.payload?.participantRefs ?? [],
      })),
    },
  });
}

// The Body panel: the social Body over the last day and the genes shaping
// it, derived on request from World records (body levels).
export function bodyThreadObservatory(runtime, threadId) {
  const thread = runtime.worldStore.getThread(threadId, { required: false });
  if (thread === null) return null;
  const experience = openLivedExperienceInspectionStore(runtime.worldStorage);
  const livedNow = openLivedNowInspectionStore(runtime.worldStorage);
  const memory = openAutobiographicalMemoryInspectionStore(runtime.worldStorage);
  const situatedLife = openSituatedLifeInspectionStore(runtime.worldStorage);
  try {
    const at = new Date().toISOString();
    // The Threads it has relations with, whom it may be missing.
    const apart = situatedLife.listCurrentLifeRelations(threadId)
      .filter((relation) => relation.relatedParty?.kind === "thread")
      .map((relation) => relation.relatedParty.partyId);
    // The moments it chose something (arriving somewhere, a conversation), and
    // whom it met then, so what it felt can be read against what it did.
    const glances = experience.listThreadGlances(threadId, { limit: 24 });
    const talks = experience.listEncounterStories(threadId, { limit: 24 });
    const body = bodyObservatory({
      thread,
      experienceStore: experience,
      memoryStore: memory,
      at,
      apart,
      moments: [...glances.map((glance) => glance.occurredAt), ...talks.map((story) => story.occurredAt)],
      present: glances.flatMap((glance) => glance.items.filter((item) => item.kind === "person").map((item) => item.ref)),
      nameOf: (id) => runtime.worldStore.getThread(id, { required: false })?.identity?.name ?? null,
    });
    const currentSituation = livedNow.getCurrentSituation(threadId);
    // What the Thread reads of its social Body now, in its own words.
    const felt = currentSituation === null ? [] : [...feltSocialBody(livedRegulationForLivedHistory({
      thread,
      livedNowStore: livedNow,
      currentSituation,
      experienceStore: experience,
      memoryStore: memory,
      asOf: at,
    }))];
    // What it has come to know (ADR-0041), for the operator only: subjects
    // held with how often met, and width and depth as measures.
    const held = experience.subjectsHeld(threadId);
    const knowledge = {
      measures: knowledgeMeasures(held),
      subjects: [...held.values()].sort((a, b) => b.encounters - a.encounters).slice(0, 40),
    };
    return Object.freeze({ threadId, body: { ...body, felt, knowledge } });
  } finally {
    experience.close();
    livedNow.close();
    memory.close();
    situatedLife.close();
  }
}

// The default operator view needs present life, not a lifetime dossier.
// Detailed memories, genomes, and social evidence are requested separately.
export function currentThreadObservatory(runtime, threadId) {
  const thread = runtime.worldStore.getThread(threadId, { required: false });
  if (thread === null) return null;
  const livedNow = openLivedNowInspectionStore(runtime.worldStorage);
  try {
    const currentSituation = livedNow.getCurrentSituation(threadId);
    const currentRefs = currentSituation?.location?.kind === "place"
      ? [currentSituation.location.placeRef]
      : currentSituation?.location?.kind === "transit"
        ? [currentSituation.location.fromPlaceRef, currentSituation.location.toPlaceRef] : [];
    const privatePlace = currentSituation?.location?.kind === "place"
      ? livedNow.getPrivatePlace(threadId, currentSituation.location.placeRef) : null;
    const worldPlaces = currentRefs.filter((ref) => ref.startsWith("wpl_"))
      .map((ref) => livedNow.getWorldPlace(threadId, ref, { required: false })).filter(Boolean);
    let placeEpisodes = [];
    // Nearly all current locations already have city-level World authority.
    // Only legacy situated places without it need one indexed history-head read.
    if (currentRefs.some((ref) => ref.startsWith("per:") && ref !== privatePlace?.placeRef)) {
      const situatedLife = openSituatedLifeInspectionStore(runtime.worldStorage);
      try { placeEpisodes = situatedLife.listCurrentPlaceEpisodes(threadId); }
      finally { situatedLife.close(); }
    }
    const currentLocation = projectedCurrentLocation(livedNow, threadId, {
      currentSituation, privatePlace, worldPlaces, placeEpisodes,
    });
    const recentSituations = livedNow.listRecentSituations(threadId, { limit: 8 });
    const currentPersonalPlan = (currentSituation?.sourcePlanRefs ?? [])
      .map((ref) => livedNow.getPlan(threadId, ref))
      .find((plan) => plan?.kind === "personal") ?? null;
    return Object.freeze({
      threadId,
      thread: structuredClone(thread),
      livedNow: {
        currentSituation: structuredClone(currentSituation),
        currentLocation,
        operatorCurrentPlace: projectedOperatorLocation(livedNow, threadId, {
          currentSituation, privatePlace, placeEpisodes, worldPlaces, currentLocation,
        }),
        recentSituations: structuredClone(recentSituations),
        currentPersonalPlan: structuredClone(currentPersonalPlan),
        nextAutonomousBoundary: structuredClone(livedNow.inspectLivedBoundary(threadId)),
        worldContext: structuredClone(livedNow.getWorldContext(threadId, { required: false })),
        privatelyKnownCurrentPlace: structuredClone(privatePlace),
      },
    });
  } finally {
    livedNow.close();
  }
}

function readDisclosures(runtime, threadId) {
  const store = openInformationDisclosureStore(runtime.worldStorage, { readOnly: true });
  try { return structuredClone(store.list(threadId)); } finally { store.close(); }
}

// Its own account of its life and skills, and the World fact of where it
// actually was: hours at the place of its livelihood over the last day.
function livelihoodView({ experience, livedNow, threadId }) {
  const current = experience.getCurrentLivelihood(threadId);
  const to = new Date().toISOString();
  const from = new Date(Date.parse(to) - 86_400_000).toISOString();
  return Object.freeze({
    current: structuredClone(current),
    skills: structuredClone(experience.listCurrentSkills(threadId)),
    attendedHoursLastDay: current === null ? 0 : attendedHours({
      situations: livedNow.listSituationsDuring(threadId, from, to),
      placeRef: current.placeRef,
      from,
      to,
    }),
  });
}

export function threadObservatory(runtime, threadId) {
  const thread = runtime.worldStore.getThread(threadId, { required: false });
  if (thread === null) return null;
  const registration = runtime.civilRegistryStore.getCivilRegistrationByThreadId(threadId, { required: false });
  const embodiments = runtime.embodimentStore.listCurrent(threadId);
  const symbolicGenomes = runtime.symbolicGenomeStore.listThreadGenomes(threadId);
  const memory = openAutobiographicalMemoryInspectionStore(runtime.worldStorage);
  const experience = openLivedExperienceInspectionStore(runtime.worldStorage);
  const contact = openContactInspectionStore(runtime.worldStorage);
  const livedNow = openLivedNowInspectionStore(runtime.worldStorage);
  const semanticState = openSemanticStateInspectionStore(runtime.worldStorage);
  const situatedLife = openSituatedLifeInspectionStore(runtime.worldStorage);
  try {
    const encounterStories = experience.inspectRecentEncounterStories(threadId, { limit: 24 });
    const currentSituation = livedNow.getCurrentSituation(threadId);
    const previousSituation = currentSituation === null
      ? null
      : livedNow.getPreviousSituation(threadId, currentSituation.establishedAt);
    const explorationContinuity = currentSituation === null
      ? Object.freeze({ grounded: false, reason: "missing_situation" })
      : explorationContinuityForLivedHistory({
        livedNowStore: livedNow,
        currentSituation,
      });
    const explorationInteroception = currentSituation === null
      ? null
      : explorationInteroceptionForLivedHistory({
        thread,
        livedNowStore: livedNow,
        currentSituation,
      });
    const currentPersonalPlan = (currentSituation?.sourcePlanRefs ?? [])
      .map((ref) => livedNow.getPlan(threadId, ref))
      .find((plan) => plan?.kind === "personal") ?? null;
    const currentPersonalPlanWitness = currentPersonalPlan === null
      ? null
      : Object.freeze({
        planId: currentPersonalPlan.planId,
        authoredAt: currentPersonalPlan.authoredAt,
        horizonStart: currentPersonalPlan.horizonStart,
        horizonEnd: currentPersonalPlan.horizonEnd,
        stops: structuredClone(currentPersonalPlan.stops),
        sourceReferences: structuredClone(currentPersonalPlan.sourceReferences),
        cognition: structuredClone(currentPersonalPlan.cognition),
      });
    // Read-only operator projection: distinguish a public place referenced
    // by an actual personal plan from a privately instantiated WorldSpec place.
    // A plan is not evidence that its destination was ever visited.
    const legacyPlaces = livedNow.listWorldPlaces(threadId);
    const recentSituations = livedNow.listRecentSituations(threadId, { limit: 8 });
    // Keep the personal intention behind recent enacted scenes inspectable
    // after a Thread has moved on to a new Flight Plan. No full-history scan.
    const recentPersonalPlans = [...new Set(recentSituations.flatMap(
      (situation) => situation.sourcePlanRefs ?? [],
    ))].map((ref) => livedNow.getPlan(threadId, ref))
      .filter((plan) => plan?.kind === "personal").slice(0, 4);
    const publicPlaceRefs = new Set([
      ...(currentSituation?.location?.kind === "place"
        ? [currentSituation.location.placeRef] : []),
      ...(currentPersonalPlan?.stops ?? []).map((stop) => stop.physicalPlaceRef),
      ...recentSituations.flatMap((situation) =>
        situation.location?.kind === "place" ? [situation.location.placeRef] : []),
    ].filter((ref) => ref.startsWith("wpl_")));
    const publicPlaces = [...publicPlaceRefs]
      .map((ref) => livedNow.getPublicPlace(ref)).filter(Boolean);
    const privatePlace = currentSituation?.location?.kind === "place"
      ? livedNow.getPrivatePlace(threadId, currentSituation.location.placeRef) : null;
    const placeEpisodes = situatedLife.listCurrentPlaceEpisodes(threadId);
    const worldPlaces = [...legacyPlaces, ...publicPlaces];
    const currentLocation = projectedCurrentLocation(livedNow, threadId, {
      currentSituation, privatePlace, worldPlaces, placeEpisodes,
    });
    return Object.freeze({
      threadId,
      fibreIdentityNumber: registration?.fibreIdentityNumber ?? null,
      thread: structuredClone(thread),
      civilRegistration: registration === null ? null : structuredClone(registration),
      embodiments: structuredClone(embodiments),
      symbolicGenomes: structuredClone(symbolicGenomes),
      identityView: structuredClone(runtime.identityStore.getCurrentIdentityView(threadId)),
      semanticStates: structuredClone(semanticState.listCurrentState(threadId)),
      lifeRelations: structuredClone(situatedLife.listCurrentLifeRelations(threadId)),
      livedNow: Object.freeze({
        currentSituation: structuredClone(currentSituation),
        currentLocation,
        operatorCurrentPlace: projectedOperatorLocation(livedNow, threadId, {
          currentSituation, privatePlace, placeEpisodes, worldPlaces, currentLocation,
        }),
        // Internal operator evidence only. Never added to public directory.
        privatelyKnownCurrentPlace: structuredClone(privatePlace),
        // God-view of disclosure (ADR-0040): what the public knows of where it
        // is, and every telling with its audience, extent, form and reason.
        publicWhereabouts: structuredClone(livedNow.publicWhereabouts(threadId)),
        disclosures: readDisclosures(runtime, threadId),
        previousSituation: structuredClone(previousSituation),
        recentSituations: structuredClone(recentSituations),
        recentPersonalPlans: structuredClone(recentPersonalPlans),
        nextAutonomousBoundary: structuredClone(livedNow.inspectLivedBoundary(threadId)),
        explorationContinuity: structuredClone(explorationContinuity),
        explorationInteroception: structuredClone(explorationInteroception),
        currentPersonalPlan: currentPersonalPlanWitness,
        worldContext: structuredClone(livedNow.getWorldContext(threadId, { required: false })),
        worldPlaces: structuredClone(worldPlaces),
        placeEpisodes: structuredClone(placeEpisodes),
      }),
      memories: structuredClone(memory.listCurrentMemories(threadId, { newestFirst: true, limit: 24 })),
      memoryAvailability: Object.fromEntries(memory.memoryAvailability(threadId)),
      socialInteractions: structuredClone(experience.listSocialInteractions(threadId, {
        newestFirst: true,
        limit: 24,
      })),
      encounterStories: Object.freeze(encounterStories),
      environmentalOpportunities: structuredClone(
        experience.inspectEnvironmentalOpportunities(threadId, { limit: 12 }),
      ),
      socialOpportunities: structuredClone(
        experience.inspectSocialOpportunities(threadId, { limit: 12 }),
      ),
      experienceJournalEntries: structuredClone(experience.listThreadExperienceJournal(threadId, { limit: 24 })),
      experienceConsolidation: structuredClone(
        experience.inspectThreadExperienceConsolidation(threadId, { limit: 12 }),
      ),
      interests: structuredClone(experience.inspectThreadInterests(threadId, { limit: 24 })),
      livelihood: livelihoodView({ experience, livedNow, threadId }),
      socialMoments: structuredClone(experience.listSocialMoments(threadId, { limit: 24 })),
      appointments: structuredClone(experience.listAppointments(threadId, { limit: 24 })),
      readings: structuredClone(experience.listThreadReadings(threadId, { limit: 24 })),
      glances: experience.listThreadGlances(threadId, { limit: 24 }).map((glance) => ({
        ...glance,
        items: glance.items.map((item) => item.kind === "book"
          ? (({ work } = {}) => ({ ...item, title: work?.title ?? null, subjects: (work?.subjects ?? []).slice(0, 6) }))(
            experience.getVenueHolding(item.ref) ?? undefined,
          ) : item),
      })),
      contactOutreach: structuredClone(
        contact.inspectThreadContact(threadId, { limit: 12 }),
      ),
      contactReceptions: structuredClone(
        contact.inspectContactReceptions(threadId, { limit: 12 }),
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
