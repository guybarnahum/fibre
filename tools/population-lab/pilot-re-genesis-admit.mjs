// Role in Fibre: Gate 2 v4 Childhood Admission Bridge (ADR-0053).
// Admits a composed Birth Center v4 candidate onto a retracted World snapshot
// copy strictly through official World Kernel stores:
//   1. `THREAD_IDENTITY_UPDATED` (`birthDate` for varied entry ages 18–45),
//   2. `SELF_MODEL_UPDATED` (v4 narrative `formation.selfModel`),
//   3. `admitChildhoodPlaces` (`world_places` + `place_episode_records`),
//   4. `admitChildhoodHouseholdRelations` (named non-live `life_relation_records`),
//   5. `autobiographical_memory_v2` records (core memories at higher salience),
//   6. v4 object-level interests, practised skills, and entry livelihood.
// Preserves 100% of append-only history, civil identity, and genome; idempotent.
import { DatabaseSync } from "node:sqlite";

import { openWorldStore } from "#services/world-kernel/src/persistence.mjs";
import { ThreadIdentityUpdateStore } from "#services/world-kernel/src/thread-identity-update-store.mjs";
import { openAutobiographicalMemoryStore } from "#services/world-kernel/src/autobiographical-memory-store.mjs";
import {
  AUTOBIOGRAPHICAL_MEMORY_FORMAT_V2,
  AUTOBIOGRAPHICAL_MEMORY_POLICY,
  autobiographicalMeaningPartId,
  autobiographicalMemoryId,
} from "#services/world-kernel/src/autobiographical-memory-domain.mjs";
import { openSituatedLifeStore } from "#services/world-kernel/src/situated-life-store.mjs";
import { openLivedExperienceStore } from "#services/world-kernel/src/lived-experience-store.mjs";
import { admitChildhoodPlaces } from "#services/world-kernel/src/childhood-places.mjs";
import { admitChildhoodHouseholdRelations } from "#services/world-kernel/src/childhood-household-relations.mjs";
import { canonicalJson, sha256 } from "#services/world-kernel/src/persistence-common.mjs";

const BIRTH_CENTER_V4_ACTOR = Object.freeze({
  entityId: "fibre.birth-center-v4",
  kind: "institution",
  displayName: "Fibre Birth Center v4",
});

function nextIso(prevIso, baseIso) {
  const prevMs = typeof prevIso === "string" ? Date.parse(prevIso) : Number.NaN;
  const baseMs = Date.parse(baseIso);
  if (Number.isFinite(prevMs) && prevMs >= baseMs) {
    return new Date(prevMs + 1).toISOString();
  }
  return baseIso;
}

function salienceForMemory(mem) {
  if (typeof mem?.salience === "number" && Number.isFinite(mem.salience)) {
    return Math.round(Math.max(0, Math.min(1, mem.salience)) * 1000) / 1000;
  }
  if (mem?.core === true) return 0.92;
  if (mem?.salience === "high") return 0.75;
  if (mem?.salience === "low") return 0.35;
  return 0.55;
}

function confidenceForMemory(mem, salience) {
  if (mem?.core === true || mem?.clarity === "vivid") return 0.8;
  if (mem?.clarity === "clear") return 0.65;
  if (mem?.clarity === "faint") return 0.45;
  return salience >= 0.75 ? 0.8 : 0.6;
}

function boundedText(value, max) {
  const clean = String(value ?? "").trim().replace(/\s+/gu, " ");
  if (!clean) return "";
  return clean.length <= max ? clean : `${clean.slice(0, max - 1).trimEnd()}…`;
}

export function admitChildhoodV4Candidate({
  storage,
  databasePath,
  threadId,
  candidate,
  reGenesisAt = candidate?.reGenesisAt ?? new Date().toISOString(),
  reason = "pilot_re_genesis",
} = {}) {
  if (!storage) throw new TypeError("admitChildhoodV4Candidate requires world storage");
  if (typeof databasePath !== "string" || !databasePath.trim()) {
    throw new TypeError("admitChildhoodV4Candidate requires databasePath");
  }
  if (typeof threadId !== "string" || !threadId.trim()) {
    throw new TypeError("admitChildhoodV4Candidate requires threadId");
  }
  if (!candidate || typeof candidate !== "object") {
    throw new TypeError("admitChildhoodV4Candidate requires a v4 candidate");
  }

  const worldStore = openWorldStore(storage);
  const identityUpdateStore = new ThreadIdentityUpdateStore(storage);
  const memoryStore = openAutobiographicalMemoryStore(storage);
  const situatedLifeStore = openSituatedLifeStore(storage);
  const experienceStore = openLivedExperienceStore(storage);
  const placeDb = new DatabaseSync(databasePath);

  try {
    let thread = worldStore.getThread(threadId);
    const eventsBefore = worldStore.listEvents(threadId);
    const latestEventAt = eventsBefore.at(-1)?.occurredAt ?? thread.provenance.createdAt;
    const lifeEpoch = experienceStore.latestLifeEpoch?.(threadId) ?? null;
    let stamp = nextIso(latestEventAt, reGenesisAt);
    if (lifeEpoch !== null && Date.parse(stamp) < Date.parse(lifeEpoch)) {
      stamp = lifeEpoch;
    }
    let birthDateUpdated = false;

    // 1. Update civil birthDate via official THREAD_IDENTITY_UPDATED event if shifted.
    const nextBirthDate = candidate.civil?.birthDate ?? null;
    if (typeof nextBirthDate === "string" && nextBirthDate !== (thread.identity.birthDate ?? null)) {
      const updated = identityUpdateStore.update(thread, {
        birthDate: nextBirthDate,
        operationKey: `${reason}:birth_date:${threadId}:${nextBirthDate}`,
        changedAt: stamp,
      });
      birthDateUpdated = updated.changed === true;
      thread = worldStore.getThread(threadId);
      stamp = nextIso(stamp, reGenesisAt);
    }

    // 2. Update Thread narrative selfModel via official UPDATE_SELF_MODEL command.
    const selfModel = boundedText(candidate.formation?.selfModel ?? "", 900);
    let anchorEventId = worldStore.listEvents(threadId).at(-1).eventId;
    let anchorOccurredAt = worldStore.listEvents(threadId).at(-1).occurredAt;
    let selfModelUpdated = false;
    if (selfModel && selfModel !== thread.currentState.selfModel) {
      const commandId = `cmd_v4self_${sha256(canonicalJson({ threadId, reason, selfModel })).slice(0, 48)}`;
      const applied = worldStore.applyCommand({
        commandId,
        threadId,
        expectedVersion: thread.version,
        type: "UPDATE_SELF_MODEL",
        payload: {
          selfModel,
          summary: "Admitted Birth Center v4 formative self-understanding (ADR-0053).",
        },
        actor: BIRTH_CENTER_V4_ACTOR,
        occurredAt: stamp,
      });
      anchorEventId = applied.event.eventId;
      anchorOccurredAt = applied.event.occurredAt;
      selfModelUpdated = true;
      stamp = nextIso(stamp, reGenesisAt);
    }

    // 3. Admit childhood home, neighbourhood, and recurring places into World.
    let placesResult = null;
    if (candidate.household?.home?.neighbourhood) {
      placesResult = admitChildhoodPlaces({
        database: placeDb,
        situatedLifeStore,
        experienceStore,
        threadId,
        birthPlace: candidate.civil?.birthPlace ?? thread.identity.birthPlace ?? thread.identity.birthCity,
        household: candidate.household,
        episodes: candidate.episodes ?? [],
        sourceReferences: [anchorEventId],
        recordedAt: stamp,
      });
    }

    // 4. Admit named household members as non-live life relations.
    const validMembers = (candidate.household?.members ?? []).filter(
      (m) => typeof m?.name === "string" && m.name.trim() !== "" && typeof m?.role === "string" && m.role.trim() !== "",
    );
    const householdRelations = validMembers.length > 0
      ? admitChildhoodHouseholdRelations({
        situatedLifeStore,
        threadId,
        household: { ...candidate.household, members: validMembers },
        formationRelations: candidate.formation?.lifeRelations ?? [],
        sourceReferences: [anchorEventId],
        recordedAt: stamp,
      })
      : [];

    // 5. Admit v4 childhood memories as autobiographical_memory_v2 (core memories at 0.92 salience).
    const admittedMemoryIds = [];
    const memoryIdByRef = new Map();
    const coreMemoryIds = [];
    const rawMemories = Array.isArray(candidate.memories) ? candidate.memories : [];
    for (const [idx, mem] of rawMemories.entries()) {
      const content = boundedText(mem?.rememberedContent ?? "", 1800);
      if (!content) continue;
      const refKey = String(mem.memoryRef ?? mem.episodeRef ?? `ep_${idx + 1}`);
      const slot = `v4_childhood_${refKey}`.slice(0, 80);
      const memoryId = autobiographicalMemoryId({
        threadId,
        originReference: anchorEventId,
        slot,
      });
      memoryIdByRef.set(refKey, memoryId);
      if (mem.episodeRef) memoryIdByRef.set(String(mem.episodeRef), memoryId);
      if (mem.core === true) coreMemoryIds.push(memoryId);

      const existing = memoryStore.memoryHistory(threadId, memoryId, { required: false });
      if (existing.length > 0) {
        admittedMemoryIds.push(memoryId);
        continue;
      }

      const meaningText = boundedText(mem?.rememberedMeaning ?? "", 1000);
      const hasMeaning = meaningText.length > 0;
      const gist = boundedText(hasMeaning ? `${content} — ${meaningText}` : content, 400);
      const salience = salienceForMemory(mem);
      memoryStore.recordMemory({
        recordFormat: AUTOBIOGRAPHICAL_MEMORY_FORMAT_V2,
        memoryId,
        revision: 1,
        threadId,
        subject: { originEventRef: anchorEventId, slot },
        subjectPeriod: { startAt: anchorOccurredAt, endAt: anchorOccurredAt },
        eventRefs: [anchorEventId],
        rememberedContent: content,
        meaningOutcome: hasMeaning ? "durable_meaning" : "no_durable_meaning",
        rememberedMeaning: hasMeaning ? meaningText : null,
        meaningParts: hasMeaning
          ? [{ meaningPartId: autobiographicalMeaningPartId({ memoryId, ordinal: 1 }), meaning: meaningText }]
          : [],
        gist,
        asOf: stamp,
        confidence: confidenceForMemory(mem, salience),
        uncertainty: [],
        salience,
        accessibility: "accessible",
        retentionState: mem.core === true || mem.clarity === "vivid" || salience >= 0.75 ? "retained" : "fragmentary",
        authorship: {
          kind: "fibre_genesis_authored",
          entityId: BIRTH_CENTER_V4_ACTOR.entityId,
          policy: AUTOBIOGRAPHICAL_MEMORY_POLICY,
        },
        supportingEvidenceRefs: [anchorEventId],
        contradictingEvidenceRefs: [],
        visibility: "private",
        status: "current",
        recordedAt: stamp,
      });
      admittedMemoryIds.push(memoryId);
    }

    const fallbackEvidence = coreMemoryIds.length > 0
      ? coreMemoryIds.slice(0, 4)
      : admittedMemoryIds.length > 0
        ? admittedMemoryIds.slice(0, 4)
        : [anchorEventId];

    // 6. Admit object-level v4 formative interests, practised skills, and entry livelihood.
    let interestsAdmitted = 0;
    const rawInterests = Array.isArray(candidate.formation?.interests) ? candidate.formation.interests : [];
    for (const [idx, item] of rawInterests.entries()) {
      const subject = boundedText(
        typeof item === "string" ? item : (item?.subject ?? item?.topic ?? item?.name ?? ""),
        120,
      );
      if (!subject) continue;
      const draw = boundedText(
        typeof item === "string" ? item : (item?.draw ?? item?.why ?? subject),
        360,
      );
      const cited = Array.isArray(item?.evidence)
        ? item.evidence.map((ref) => memoryIdByRef.get(String(ref))).filter(Boolean)
        : [];
      const evidenceRefs = [...new Set(cited.length > 0 ? cited : fallbackEvidence)];
      const interestId = `int_v4_${sha256(canonicalJson({ threadId, subject: subject.toLowerCase() })).slice(0, 32)}`;
      const res = experienceStore.recordInterest({
        threadId,
        interestId,
        status: "current",
        interest: {
          subject,
          draw,
          openQuestions: [],
          selfImage: boundedText(selfModel || subject, 240),
        },
        evidenceRefs,
        formedBy: "formative_reflection",
        sourceRef: `${reason}_v4_int_${idx + 1}`,
        asOf: stamp,
      });
      if (res.inserted) interestsAdmitted += 1;
    }

    let skillsAdmitted = 0;
    const rawSkills = Array.isArray(candidate.formation?.skills) ? candidate.formation.skills : [];
    for (const [idx, item] of rawSkills.entries()) {
      const skill = boundedText(
        typeof item === "string" ? item : (item?.skill ?? item?.name ?? ""),
        120,
      );
      if (!skill) continue;
      const how = boundedText(
        typeof item === "string" ? item : (item?.standing ?? item?.how ?? skill),
        240,
      );
      const skillId = `skl_v4_${sha256(canonicalJson({ threadId, skill: skill.toLowerCase() })).slice(0, 32)}`;
      const res = experienceStore.recordSkill({
        threadId,
        skillId,
        status: "current",
        skill: { skill, how },
        evidenceRefs: fallbackEvidence,
        formedBy: "formative_reflection",
        sourceRef: `${reason}_v4_skl_${idx + 1}`,
        asOf: stamp,
      });
      if (res.inserted) skillsAdmitted += 1;
    }

    let livelihoodAdmitted = false;
    if (selfModel) {
      const tastes = Array.isArray(candidate.formation?.tastes) ? candidate.formation.tastes.filter(Boolean) : [];
      const livelihoodRes = experienceStore.recordLivelihood({
        threadId,
        livelihood: {
          now: selfModel,
          rhythm: boundedText(
            candidate.household?.economy
              ? `Grew up in ${candidate.household.home?.neighbourhood ?? "the city"} (${candidate.household.economy}).`
              : "Finding a fresh daily rhythm.",
            280,
          ),
          hopes: tastes.length > 0
            ? boundedText(`Drawn toward ${tastes.slice(0, 4).join(", ")}.`, 240)
            : "Finding real footing in everyday life and craft.",
          worries: "Keeping faith with the people and craft that shaped me.",
          openQuestions: [],
          ...(placesResult?.home?.ref ? { place: placesResult.home.ref, placeRef: placesResult.home.ref } : {}),
        },
        evidenceRefs: fallbackEvidence,
        formedBy: "formative_reflection",
        sourceRef: `${reason}_v4_livelihood`,
        asOf: stamp,
      });
      livelihoodAdmitted = livelihoodRes.inserted === true;
    }

    // Re-read Thread through WorldStore to verify full event-stream replay integrity.
    const verifiedThread = worldStore.getThread(threadId);
    return Object.freeze({
      threadId,
      birthDate: verifiedThread.identity.birthDate ?? null,
      birthDateUpdated,
      selfModelUpdated,
      placesAdmitted: placesResult ? 2 + placesResult.recurringPlaces.length : 0,
      householdRelationsAdmitted: householdRelations.length,
      memoriesAdmitted: admittedMemoryIds.length,
      coreMemoriesAdmitted: coreMemoryIds.length,
      interestsAdmitted,
      skillsAdmitted,
      livelihoodAdmitted,
      version: verifiedThread.version,
    });
  } finally {
    placeDb.close();
    experienceStore.close?.();
    situatedLifeStore.close?.();
    memoryStore.close?.();
    identityUpdateStore.close();
    worldStore.close();
  }
}
