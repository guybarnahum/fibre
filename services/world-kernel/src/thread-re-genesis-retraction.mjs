// Role in Fibre: Append-only World Kernel re-genesis retraction (ADR-0053 §5).
// Retracts a Thread's prior-epoch active views (memories, interests, skills,
// life relations, place episodes, formative identity assertions, semantic
// states, and lived Body history via an append-only life-epoch boundary)
// strictly through official World Kernel stores — preserving 100% of
// append-only history, civil identity, and genome.
import { openAutobiographicalMemoryStore } from "./autobiographical-memory-store.mjs";
import { openSituatedLifeStore } from "./situated-life-store.mjs";
import { openIdentityStore } from "./identity-store.mjs";
import { openSemanticStateStore } from "./semantic-state-store.mjs";
import { openLivedExperienceStore } from "./lived-experience-store.mjs";
import { identityAssertionId } from "./identity-provenance-domain.mjs";
import { semanticStateIdFor } from "./semantic-state.mjs";

export const PILOT_RE_GENESIS_REASON = "pilot_re_genesis";

// Only v3 formative/lived identity domains are revoked; civil identity
// (`passport_name`, `passport_origin`, `geography`) stays intact.
export const RETRACTABLE_IDENTITY_DOMAINS = new Set([
  "self_authored_identity",
  "upbringing_culture",
]);

function nextTimestamp(previousIso, requestedIso) {
  const prevMs = typeof previousIso === "string" ? Date.parse(previousIso) : Number.NaN;
  const reqMs = Date.parse(requestedIso);
  if (Number.isFinite(prevMs) && prevMs >= reqMs) {
    return new Date(prevMs + 1).toISOString();
  }
  return requestedIso;
}

const EPOCH_MIN_ISO = "1970-01-01T00:00:00.000Z";
const EPOCH_MAX_ISO = "9999-01-01T00:00:00.000Z";

function latestIso(timestamps) {
  let maxIso = null;
  let maxMs = Number.NEGATIVE_INFINITY;
  for (const iso of timestamps) {
    if (typeof iso !== "string") continue;
    const ms = Date.parse(iso);
    if (Number.isFinite(ms) && ms > maxMs) {
      maxMs = ms;
      maxIso = iso;
    }
  }
  return maxIso;
}

function isBeforeBoundary(iso, boundaryIso) {
  if (boundaryIso === null || boundaryIso === undefined) return true;
  if (typeof iso !== "string") return true;
  const ms = Date.parse(iso);
  const boundMs = Date.parse(boundaryIso);
  if (!Number.isFinite(ms) || !Number.isFinite(boundMs)) return true;
  return ms < boundMs;
}

export function activeBodySnapshot(experienceStore, threadId) {
  const readings = experienceStore.listThreadReadings(threadId, { limit: 48 });
  const heldReadingQuestions = experienceStore.heldQuestions(threadId, { before: EPOCH_MAX_ISO });
  const repeatedGround = experienceStore.getRepeatedGround(threadId);
  const engagementReadings = experienceStore.listEngagementReadings(threadId, {
    since: EPOCH_MIN_ISO,
    until: EPOCH_MAX_ISO,
    limit: 96,
  });
  const perceivedRegard = experienceStore.listRecentPerceivedRegard(threadId, {
    before: EPOCH_MAX_ISO,
    limit: 96,
  });
  const storyPeople = experienceStore.storyPeopleRead(threadId, {
    since: EPOCH_MIN_ISO,
    until: EPOCH_MAX_ISO,
    limit: 480,
  });
  const liveHappenings = experienceStore.listLiveHappenings(threadId, null, {
    since: EPOCH_MIN_ISO,
    before: EPOCH_MAX_ISO,
    limit: 96,
  });
  const moments = typeof experienceStore.listMoments === "function"
    ? experienceStore.listMoments(threadId, null, {
      since: EPOCH_MIN_ISO,
      before: EPOCH_MAX_ISO,
      limit: 96,
    })
    : [];
  const heardEncounters = experienceStore.heardEncounters(threadId, {
    since: EPOCH_MIN_ISO,
    until: EPOCH_MAX_ISO,
    limit: 120,
  });
  const subjectsHeld = experienceStore.subjectsHeld(threadId);
  const socialInteractions = experienceStore.listSocialInteractions(threadId, { limit: 100 });
  const socialExposures = experienceStore.listSocialExposures(threadId, {
    since: EPOCH_MIN_ISO,
    until: EPOCH_MAX_ISO,
    limit: 32,
  });
  const ambience = experienceStore.listAmbience(threadId, {
    since: EPOCH_MIN_ISO,
    until: EPOCH_MAX_ISO,
    limit: 48,
  });
  const livelihood = experienceStore.getCurrentLivelihood(threadId);
  const feltLedgerRows = typeof experienceStore.listFeltLedger === "function"
    ? experienceStore.listFeltLedger(threadId, { limit: 5000 })
    : [];
  const toldOfLife = typeof experienceStore.inspectActiveToldOfLife === "function"
    ? experienceStore.inspectActiveToldOfLife(threadId)
    : { count: 0, latestRecordedAt: null };
  const journalEntries = typeof experienceStore.listThreadJournalEntries === "function"
    ? experienceStore.listThreadJournalEntries(threadId)
    : [];
  const heardCityNews = typeof experienceStore.inspectActiveHeardCityNews === "function"
    ? experienceStore.inspectActiveHeardCityNews(threadId)
    : { count: 0, latestRecordedAt: null };

  const timestamps = [
    ...readings.map((r) => r.lastReadAt),
    ...heldReadingQuestions.map((q) => q.openedAt),
    repeatedGround?.at ?? null,
    ...engagementReadings.map((e) => e.at),
    ...perceivedRegard.map((r) => r.asOf),
    ...storyPeople.map((s) => s.at),
    ...liveHappenings.map((h) => h.at),
    ...moments.map((m) => m.at),
    ...heardEncounters.map((h) => h.at),
    ...[...subjectsHeld.values()].map((s) => s.lastAt),
    ...socialInteractions.map((i) => i.occurredAt),
    ...socialExposures.map((e) => e.at),
    ...ambience.map((a) => a.at),
    livelihood?.asOf ?? null,
    ...feltLedgerRows.map((row) => row.recordedAt),
    toldOfLife.latestRecordedAt,
    ...journalEntries.map((entry) => entry.writtenAt),
    heardCityNews.latestRecordedAt,
  ];

  const counts = {
    readings: readings.length,
    heldReadingQuestions: heldReadingQuestions.length,
    repeatedGround: repeatedGround === null ? 0 : 1,
    engagementReadings: engagementReadings.length,
    perceivedRegard: perceivedRegard.length,
    storyPeople: storyPeople.length,
    liveHappenings: liveHappenings.length,
    moments: moments.length,
    heardEncounters: heardEncounters.length,
    knowledgeSubjects: subjectsHeld.size,
    livelihood: livelihood === null ? 0 : 1,
    feltLedgerRows: feltLedgerRows.length,
    toldOfLife: toldOfLife.count,
    journalEntries: journalEntries.length,
    heardCityNews: heardCityNews.count,
  };
  const total = Object.values(counts).reduce((sum, n) => sum + n, 0)
    + socialInteractions.length
    + socialExposures.length
    + ambience.length;

  return { counts, total, latestAt: latestIso(timestamps) };
}

// Read-only dry-run & pre-flight inspection: reports every active record that
// `retractThreadForPilotReGenesis` would retract without writing a single row.
export function inspectRetractableThreadState({
  storage,
  threadId,
  onlyBefore = null,
} = {}) {
  if (!storage) throw new TypeError("inspectRetractableThreadState requires world storage");
  if (typeof threadId !== "string" || !threadId.trim()) {
    throw new TypeError("inspectRetractableThreadState requires threadId");
  }
  const memoryStore = openAutobiographicalMemoryStore(storage);
  const situatedLifeStore = openSituatedLifeStore(storage);
  const identityStore = openIdentityStore(storage);
  const semanticStateStore = openSemanticStateStore(storage);
  const experienceStore = openLivedExperienceStore(storage);

  try {
    const memories = memoryStore.listCurrentMemories(threadId)
      .filter((m) => isBeforeBoundary(m.recordedAt, onlyBefore));
    const lifeRelations = situatedLifeStore.listCurrentLifeRelations(threadId)
      .filter((r) => isBeforeBoundary(r.recordedAt, onlyBefore));
    const placeEpisodes = situatedLifeStore.listCurrentPlaceEpisodes(threadId)
      .filter((p) => isBeforeBoundary(p.recordedAt, onlyBefore));
    const interests = experienceStore.listCurrentInterests(threadId, { limit: 100 })
      .filter((i) => isBeforeBoundary(i.asOf, onlyBefore));
    const skills = experienceStore.listCurrentSkills(threadId, { limit: 100 })
      .filter((s) => isBeforeBoundary(s.asOf, onlyBefore));
    const identityView = identityStore.getCurrentIdentityView(threadId);
    const identityAssertions = (Array.isArray(identityView?.assertions) ? identityView.assertions : [])
      .filter((a) => a && RETRACTABLE_IDENTITY_DOMAINS.has(a.domain)
        && a.status !== "revoked_for_use"
        && isBeforeBoundary(a.recordedAt, onlyBefore));
    const semanticStates = semanticStateStore.listCurrentState(threadId)
      .filter((s) => s.staleness !== "stale" && isBeforeBoundary(s.asOf, onlyBefore));
    const existingLifeEpoch = experienceStore.latestLifeEpoch(threadId);
    const body = activeBodySnapshot(experienceStore, threadId);
    const willRecordLifeEpoch = onlyBefore === null
      ? (existingLifeEpoch === null || body.total > 0)
      : existingLifeEpoch !== onlyBefore;

    const latestAt = latestIso([
      ...memories.map((m) => m.recordedAt),
      ...lifeRelations.map((r) => r.recordedAt),
      ...placeEpisodes.map((p) => p.recordedAt),
      ...interests.map((i) => i.asOf),
      ...skills.map((s) => s.asOf),
      ...identityAssertions.map((a) => a.recordedAt),
      ...semanticStates.map((s) => s.asOf),
      body.latestAt,
    ]);

    return Object.freeze({
      threadId,
      existingLifeEpoch,
      latestAt,
      body,
      counts: Object.freeze({
        memories: memories.length,
        lifeRelations: lifeRelations.length,
        placeEpisodes: placeEpisodes.length,
        interests: interests.length,
        skills: skills.length,
        identityAssertions: identityAssertions.length,
        semanticStates: semanticStates.length,
        readings: willRecordLifeEpoch ? body.counts.readings : 0,
        heldReadingQuestions: willRecordLifeEpoch ? body.counts.heldReadingQuestions : 0,
        repeatedGround: willRecordLifeEpoch ? body.counts.repeatedGround : 0,
        engagementReadings: willRecordLifeEpoch ? body.counts.engagementReadings : 0,
        perceivedRegard: willRecordLifeEpoch ? body.counts.perceivedRegard : 0,
        storyPeople: willRecordLifeEpoch ? body.counts.storyPeople : 0,
        liveHappenings: willRecordLifeEpoch ? body.counts.liveHappenings : 0,
        moments: willRecordLifeEpoch ? body.counts.moments : 0,
        heardEncounters: willRecordLifeEpoch ? body.counts.heardEncounters : 0,
        knowledgeSubjects: willRecordLifeEpoch ? body.counts.knowledgeSubjects : 0,
        livelihood: willRecordLifeEpoch ? body.counts.livelihood : 0,
        feltLedgerRows: willRecordLifeEpoch ? body.counts.feltLedgerRows : 0,
        toldOfLife: willRecordLifeEpoch ? body.counts.toldOfLife : 0,
        journalEntries: willRecordLifeEpoch ? body.counts.journalEntries : 0,
        heardCityNews: willRecordLifeEpoch ? body.counts.heardCityNews : 0,
        lifeEpoch: willRecordLifeEpoch ? 1 : 0,
      }),
    });
  } finally {
    experienceStore.close?.();
    semanticStateStore.close?.();
    identityStore.close?.();
    situatedLifeStore.close?.();
    memoryStore.close?.();
  }
}

export function retractThreadForPilotReGenesis({
  storage,
  threadId,
  retractedAt,
  reason = PILOT_RE_GENESIS_REASON,
  onlyBefore = null,
} = {}) {
  if (!storage) throw new TypeError("retractThreadForPilotReGenesis requires world storage");
  if (typeof threadId !== "string" || !threadId.trim()) {
    throw new TypeError("retractThreadForPilotReGenesis requires threadId");
  }
  if (typeof retractedAt !== "string" || !Number.isFinite(Date.parse(retractedAt))) {
    throw new TypeError("retractedAt must be an ISO-8601 UTC timestamp");
  }
  if (onlyBefore !== null && (typeof onlyBefore !== "string" || !Number.isFinite(Date.parse(onlyBefore)))) {
    throw new TypeError("onlyBefore must be null or an ISO-8601 UTC timestamp");
  }

  const memoryStore = openAutobiographicalMemoryStore(storage);
  const situatedLifeStore = openSituatedLifeStore(storage);
  const identityStore = openIdentityStore(storage);
  const semanticStateStore = openSemanticStateStore(storage);
  const experienceStore = openLivedExperienceStore(storage);

  const counts = {
    memories: 0,
    lifeRelations: 0,
    placeEpisodes: 0,
    interests: 0,
    skills: 0,
    identityAssertions: 0,
    semanticStates: 0,
    readings: 0,
    heldReadingQuestions: 0,
    repeatedGround: 0,
    engagementReadings: 0,
    perceivedRegard: 0,
    storyPeople: 0,
    liveHappenings: 0,
    moments: 0,
    heardEncounters: 0,
    knowledgeSubjects: 0,
    livelihood: 0,
    feltLedgerRows: 0,
    toldOfLife: 0,
    journalEntries: 0,
    heardCityNews: 0,
    lifeEpoch: 0,
  };

  try {
    // 1. Autobiographical memories: append status="retracted" revision on every active lineage.
    const activeMemories = memoryStore.listCurrentMemories(threadId)
      .filter((prev) => isBeforeBoundary(prev.recordedAt, onlyBefore));
    for (const prev of activeMemories) {
      const stamp = nextTimestamp(prev.recordedAt, retractedAt);
      const asOf = nextTimestamp(prev.asOf, stamp);
      const next = {
        ...structuredClone(prev),
        revision: prev.revision + 1,
        supersedesRevision: prev.revision,
        status: "retracted",
        asOf,
        recordedAt: stamp,
      };
      memoryStore.recordMemory(next);
      counts.memories += 1;
    }

    // 2. Situated life relations: append status="retracted" revision on every active relation.
    const activeRelations = situatedLifeStore.listCurrentLifeRelations(threadId)
      .filter((prev) => isBeforeBoundary(prev.recordedAt, onlyBefore));
    for (const prev of activeRelations) {
      const stamp = nextTimestamp(prev.recordedAt, retractedAt);
      const next = {
        ...structuredClone(prev),
        revision: prev.revision + 1,
        supersedesRevision: prev.revision,
        status: "retracted",
        recordedAt: stamp,
      };
      situatedLifeStore.recordLifeRelation(next);
      counts.lifeRelations += 1;
    }

    // 3. Situated place episodes: append status="retracted" revision on every active episode.
    const activePlaces = situatedLifeStore.listCurrentPlaceEpisodes(threadId)
      .filter((prev) => isBeforeBoundary(prev.recordedAt, onlyBefore));
    for (const prev of activePlaces) {
      const stamp = nextTimestamp(prev.recordedAt, retractedAt);
      const next = {
        ...structuredClone(prev),
        revision: prev.revision + 1,
        supersedesRevision: prev.revision,
        status: "retracted",
        recordedAt: stamp,
      };
      situatedLifeStore.recordPlaceEpisode(next);
      counts.placeEpisodes += 1;
    }

    // 4. Thread interests & skills: append status="let_go" revision citing original evidence.
    const activeInterests = experienceStore.listCurrentInterests(threadId, { limit: 100 })
      .filter((item) => isBeforeBoundary(item.asOf, onlyBefore));
    for (const item of activeInterests) {
      const { interestId, revision: _rev, asOf: _asOf, evidenceRefs, ...interestPayload } = item;
      const res = experienceStore.recordInterest({
        threadId,
        interestId,
        status: "let_go",
        interest: interestPayload,
        evidenceRefs: [...evidenceRefs],
        formedBy: "consolidation",
        sourceRef: reason,
        asOf: nextTimestamp(item.asOf, retractedAt),
      });
      if (res.inserted) counts.interests += 1;
    }

    const activeSkills = experienceStore.listCurrentSkills(threadId, { limit: 100 })
      .filter((item) => isBeforeBoundary(item.asOf, onlyBefore));
    for (const item of activeSkills) {
      const { skillId, revision: _rev, asOf: _asOf, evidenceRefs, ...skillPayload } = item;
      const res = experienceStore.recordSkill({
        threadId,
        skillId,
        status: "let_go",
        skill: skillPayload,
        evidenceRefs: [...evidenceRefs],
        formedBy: "consolidation",
        sourceRef: reason,
        asOf: nextTimestamp(item.asOf, retractedAt),
      });
      if (res.inserted) counts.skills += 1;
    }

    // 5. Formative identity assertions: revoke v3 self-description & upbringing while
    // keeping civil identity (passport_name, passport_origin, geography) intact.
    const identityView = identityStore.getCurrentIdentityView(threadId);
    const currentAssertions = Array.isArray(identityView?.assertions) ? identityView.assertions : [];
    for (const item of currentAssertions) {
      if (!item || !RETRACTABLE_IDENTITY_DOMAINS.has(item.domain)) continue;
      if (item.status === "revoked_for_use") continue;
      if (!isBeforeBoundary(item.recordedAt, onlyBefore)) continue;
      const prev = identityStore.getAssertion(threadId, item.assertionId).assertion;
      const stamp = nextTimestamp(prev.recordedAt, retractedAt);
      const revision = prev.revision + 1;
      const assertionId = identityAssertionId({
        threadId: prev.threadId,
        claimId: prev.claimId,
        revision,
        supersedesAssertionId: prev.assertionId,
        status: "revoked_for_use",
        reason,
        recordedAt: stamp,
      });
      identityStore.recordAssertion({
        ...structuredClone(prev),
        assertionId,
        revision,
        supersedesAssertionId: prev.assertionId,
        status: "revoked_for_use",
        recordedAt: stamp,
      });
      counts.identityAssertions += 1;
    }

    // 6. Semantic states: supersede active heads with staleness="stale" tagged with reason.
    const activeStates = semanticStateStore.listCurrentState(threadId)
      .filter((prev) => prev.staleness !== "stale" && isBeforeBoundary(prev.asOf, onlyBefore));
    for (const prev of activeStates) {
      const stamp = nextTimestamp(prev.asOf, retractedAt);
      const candidate = {
        threadId: prev.threadId,
        domain: prev.domain,
        dimension: prev.dimension,
        target: prev.target === null ? null : structuredClone(prev.target),
        state: prev.state,
        evidenceReferences: [...prev.evidenceReferences],
        asOf: stamp,
        supersedes: prev.stateId,
        provenance: {
          ...structuredClone(prev.provenance),
          policyId: reason,
        },
        visibility: prev.visibility,
        staleness: "stale",
      };
      candidate.stateId = semanticStateIdFor(candidate);
      const res = semanticStateStore.recordState(candidate);
      if (res.created) counts.semanticStates += 1;
    }

    // 7. Lived Body history: record an append-only life-epoch boundary so
    // pre-re-genesis records remain preserved while active Body readers start clean.
    // When `onlyBefore !== null` and the Thread already holds `existingEpoch === retractedAt`,
    // keep the existing epoch untouched so post-epoch v4 records stay visible on replay.
    const existingEpoch = experienceStore.latestLifeEpoch(threadId);
    const preBody = activeBodySnapshot(experienceStore, threadId);
    let lifeEpochStartedAt = existingEpoch;
    const alreadyAtTargetEpoch = onlyBefore !== null && existingEpoch === retractedAt;
    if (!alreadyAtTargetEpoch && (existingEpoch === null || preBody.total > 0 || (onlyBefore !== null && existingEpoch !== retractedAt))) {
      const epochStartedAt = nextTimestamp(preBody.latestAt, retractedAt);
      const epochRes = experienceStore.recordLifeEpoch({
        threadId,
        startedAt: epochStartedAt,
        reason,
        recordedAt: epochStartedAt,
      });
      lifeEpochStartedAt = epochRes.startedAt;
      if (epochRes.inserted) {
        counts.lifeEpoch = 1;
        counts.readings = preBody.counts.readings;
        counts.heldReadingQuestions = preBody.counts.heldReadingQuestions;
        counts.repeatedGround = preBody.counts.repeatedGround;
        counts.engagementReadings = preBody.counts.engagementReadings;
        counts.perceivedRegard = preBody.counts.perceivedRegard;
        counts.storyPeople = preBody.counts.storyPeople;
        counts.liveHappenings = preBody.counts.liveHappenings;
        counts.moments = preBody.counts.moments;
        counts.heardEncounters = preBody.counts.heardEncounters;
        counts.knowledgeSubjects = preBody.counts.knowledgeSubjects;
        counts.livelihood = preBody.counts.livelihood;
        counts.feltLedgerRows = preBody.counts.feltLedgerRows;
        counts.toldOfLife = preBody.counts.toldOfLife;
        counts.journalEntries = preBody.counts.journalEntries;
        counts.heardCityNews = preBody.counts.heardCityNews;
      }
    }

    // Verify post-retraction active views are clean while civil identity remains intact.
    const postIdentity = identityStore.getCurrentIdentityView(threadId);
    const remainingFormativeAssertions = (postIdentity?.assertions ?? [])
      .filter((a) => a && RETRACTABLE_IDENTITY_DOMAINS.has(a.domain) && a.status !== "revoked_for_use")
      .length;
    const remainingCurrentSemantic = semanticStateStore.listCurrentState(threadId)
      .filter((s) => s.staleness !== "stale")
      .length;
    const postBody = activeBodySnapshot(experienceStore, threadId);

    return Object.freeze({
      threadId,
      retractedAt,
      lifeEpochStartedAt,
      reason,
      retracted: Object.freeze(counts),
      remainingCurrent: Object.freeze({
        memories: memoryStore.listCurrentMemories(threadId).length,
        lifeRelations: situatedLifeStore.listCurrentLifeRelations(threadId).length,
        placeEpisodes: situatedLifeStore.listCurrentPlaceEpisodes(threadId).length,
        interests: experienceStore.listCurrentInterests(threadId, { limit: 100 }).length,
        skills: experienceStore.listCurrentSkills(threadId, { limit: 100 }).length,
        formativeIdentityAssertions: remainingFormativeAssertions,
        currentSemanticStates: remainingCurrentSemantic,
        readings: postBody.counts.readings,
        heldReadingQuestions: postBody.counts.heldReadingQuestions,
        repeatedGround: postBody.counts.repeatedGround,
        engagementReadings: postBody.counts.engagementReadings,
        perceivedRegard: postBody.counts.perceivedRegard,
        storyPeople: postBody.counts.storyPeople,
        liveHappenings: postBody.counts.liveHappenings,
        moments: postBody.counts.moments,
        heardEncounters: postBody.counts.heardEncounters,
        knowledgeSubjects: postBody.counts.knowledgeSubjects,
        livelihood: postBody.counts.livelihood,
        feltLedgerRows: postBody.counts.feltLedgerRows,
        toldOfLife: postBody.counts.toldOfLife,
        journalEntries: postBody.counts.journalEntries,
        heardCityNews: postBody.counts.heardCityNews,
      }),
    });
  } finally {
    experienceStore.close?.();
    semanticStateStore.close?.();
    identityStore.close?.();
    situatedLifeStore.close?.();
    memoryStore.close?.();
  }
}
