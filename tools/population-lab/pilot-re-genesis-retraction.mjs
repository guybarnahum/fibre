// Role in Fibre: Append-only pilot re-genesis retraction tool (ADR-0053 §5).
// Retracts a Thread's v3 childhood and lived-week active views (memories,
// interests, skills, life relations, place episodes, formative identity
// assertions, and semantic states) strictly through official World Kernel
// stores — preserving 100% of append-only history, civil identity, and genome.
import { openAutobiographicalMemoryStore } from "#services/world-kernel/src/autobiographical-memory-store.mjs";
import { openSituatedLifeStore } from "#services/world-kernel/src/situated-life-store.mjs";
import { openIdentityStore } from "#services/world-kernel/src/identity-store.mjs";
import { openSemanticStateStore } from "#services/world-kernel/src/semantic-state-store.mjs";
import { openLivedExperienceStore } from "#services/world-kernel/src/lived-experience-store.mjs";
import { identityAssertionId } from "#services/world-kernel/src/identity-provenance-domain.mjs";
import { semanticStateIdFor } from "#services/world-kernel/src/semantic-state.mjs";

export const PILOT_RE_GENESIS_REASON = "pilot_re_genesis";

// Only v3 formative/lived identity domains are revoked; civil identity
// (`passport_name`, `passport_origin`, `geography`) stays intact.
const RETRACTABLE_IDENTITY_DOMAINS = new Set([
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

export function retractThreadForPilotReGenesis({
  storage,
  threadId,
  retractedAt = new Date().toISOString(),
  reason = PILOT_RE_GENESIS_REASON,
} = {}) {
  if (!storage) throw new TypeError("retractThreadForPilotReGenesis requires world storage");
  if (typeof threadId !== "string" || !threadId.trim()) {
    throw new TypeError("retractThreadForPilotReGenesis requires threadId");
  }
  if (typeof retractedAt !== "string" || !Number.isFinite(Date.parse(retractedAt))) {
    throw new TypeError("retractedAt must be an ISO-8601 UTC timestamp");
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
  };

  try {
    // 1. Autobiographical memories: append status="retracted" revision on every active lineage.
    const activeMemories = memoryStore.listCurrentMemories(threadId);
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
    const activeRelations = situatedLifeStore.listCurrentLifeRelations(threadId);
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
    const activePlaces = situatedLifeStore.listCurrentPlaceEpisodes(threadId);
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
    const activeInterests = experienceStore.listCurrentInterests(threadId, { limit: 100 });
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

    const activeSkills = experienceStore.listCurrentSkills(threadId, { limit: 100 });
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
    const activeStates = semanticStateStore.listCurrentState(threadId);
    for (const prev of activeStates) {
      if (prev.staleness === "stale") continue;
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

    // Verify post-retraction active views are clean while civil identity remains intact.
    const postIdentity = identityStore.getCurrentIdentityView(threadId);
    const remainingFormativeAssertions = (postIdentity?.assertions ?? [])
      .filter((a) => a && RETRACTABLE_IDENTITY_DOMAINS.has(a.domain) && a.status !== "revoked_for_use")
      .length;
    const remainingCurrentSemantic = semanticStateStore.listCurrentState(threadId)
      .filter((s) => s.staleness !== "stale")
      .length;

    return Object.freeze({
      threadId,
      retractedAt,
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
