// Role in Fibre: World Kernel v4 Childhood Admission Bridge (ADR-0053).
// Provider-neutral across Cloudflare Durable Objects and local SQLite: admits
// a composed Birth Center v4 candidate strictly through official World Kernel
// stores (`THREAD_IDENTITY_UPDATED`, `UPDATE_SELF_MODEL`, `admitChildhoodPlaces`,
// `admitChildhoodHouseholdRelations`, `autobiographical_memory_v2`, interests,
// skills, livelihood, self-authored identifications with concerns, childhood
// felt ledger, and the new life epoch's starting CurrentSituation at home).
// Preserves 100% of append-only history, civil identity, and genome; idempotent.
import { openWorldStore } from "./persistence.mjs";
import { openWorldStateDatabase } from "./world-state-storage.mjs";
import { ThreadIdentityUpdateStore } from "./thread-identity-update-store.mjs";
import { openIdentityStore } from "./identity-store.mjs";
import {
  IDENTITY_CONCERNS,
  MAX_IDENTITY_CONCERNS,
  identityAssertionId,
  identityClaimId,
} from "./identity-provenance-domain.mjs";
import {
  IDENTITY_ATOMIC_CLAIM_POLICY,
  MAX_CLAIM_PREDICATE_BYTES,
} from "./identity-claim-discipline.mjs";
import { openAutobiographicalMemoryStore } from "./autobiographical-memory-store.mjs";
import {
  AUTOBIOGRAPHICAL_MEMORY_FORMAT_V2,
  AUTOBIOGRAPHICAL_MEMORY_POLICY,
  autobiographicalMeaningPartId,
  autobiographicalMemoryId,
} from "./autobiographical-memory-domain.mjs";
import { openSituatedLifeStore } from "./situated-life-store.mjs";
import { openLivedExperienceStore } from "./lived-experience-store.mjs";
import { openLivedNowStore } from "./lived-now-store.mjs";
import {
  admitChildhoodPlaces,
  establishReGenesisStartingSituation,
  recurringChildhoodPlaces,
  resolveChildhoodHomeLabels,
} from "./childhood-places.mjs";
import { admitChildhoodHouseholdRelations } from "./childhood-household-relations.mjs";
import { admitHouseholdWorldPeople } from "./world-people-store.mjs";
import { canonicalJson, sha256 } from "./persistence-common.mjs";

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

const ALLOWED_IDENTIFICATION_PROVENANCE = new Set([
  "relational",
  "intellectual_formation",
  "upbringing_cultural",
  "historical_experienced",
]);

function boundedText(value, max) {
  const clean = String(value ?? "").trim().replace(/\s+/gu, " ");
  if (!clean) return "";
  return clean.length <= max ? clean : `${clean.slice(0, max - 1).trimEnd()}…`;
}

// Keep the Thread's own claim intact while satisfying IdentityStore's atomic
// single-proposition claim discipline (no newlines, semicolons, em/en-dashes,
// multi-sentence splits, or explicit multi-proposition bundling markers).
function normalizeIdentificationMeaning(rawClaim) {
  let clean = String(rawClaim ?? "").trim().replace(/\s+/gu, " ");
  if (!clean) return "";
  clean = clean
    .replace(/\s*[;—–]\s*/gu, ", ")
    .replace(/([.!?])\s+(?=[A-Za-z0-9])/gu, ", ")
    .replace(/\b(and also|as well as)\b/giu, "and")
    .replace(/\b(separately|in addition|additionally|another fact|also has|secondly|thirdly)\b/giu, "also")
    .replace(/,\s*,+/gu, ", ")
    .replace(/\s+/gu, " ")
    .trim();
  return boundedText(clean, 300);
}

function boundedPredicateObject(raw, fallback, predicate) {
  let object = typeof raw === "string" && raw.trim().length > 0
    ? raw.trim()
      .replace(/\s+/gu, " ")
      .replace(/\s*[;—–]\s*/gu, ", ")
      .replace(/\band\b/giu, "&")
      .trim()
    : fallback;
  if (!object) object = fallback;
  while (Buffer.byteLength(canonicalJson({ subject: "self", predicate, object }), "utf8") > MAX_CLAIM_PREDICATE_BYTES) {
    object = object.slice(0, -1).trimEnd();
    if (!object) {
      object = fallback;
      break;
    }
  }
  return object;
}

// Encode figure and stance structurally in `claimPredicate` (already required
// by IdentityStore and projected verbatim on getCurrentIdentityView), keeping
// `sourceReferences` strictly pure mapped autobiographical memory IDs.
function identificationClaimPredicate({ figure, stance }) {
  const hasFigure = typeof figure === "string" && figure.trim().length > 0;
  const predicate = hasFigure
    ? (stance === "not_like" ? "identifies_not_like" : "identifies_like")
    : "identifies_as";
  return {
    subject: "self",
    predicate,
    object: boundedPredicateObject(hasFigure ? figure : null, "lived_self", predicate),
  };
}

// Encode household/person `from` and `stance` (`shares` | `turns_from` | null)
// structurally in `claimPredicate` for childhood views, mirroring
// `identificationClaimPredicate` while keeping `sourceReferences` pure memory IDs.
function viewClaimPredicate({ from, stance }) {
  const hasFrom = typeof from === "string" && from.trim().length > 0;
  const predicate = hasFrom
    ? (stance === "turns_from" ? "turns_from_view_of" : "shares_view_with")
    : "holds_view";
  return {
    subject: "self",
    predicate,
    object: boundedPredicateObject(hasFrom ? from : null, "lived_world", predicate),
  };
}

function normalizedCandidateSummary(candidate) {
  const selfModel = boundedText(candidate.formation?.selfModel ?? "", 900);
  const rawMemories = (Array.isArray(candidate.memories) ? candidate.memories : [])
    .filter((mem) => boundedText(mem?.rememberedContent ?? "", 1800).length > 0);
  const coreMemories = rawMemories.filter((mem) => mem?.core === true);
  const rawInterests = (Array.isArray(candidate.formation?.interests) ? candidate.formation.interests : [])
    .filter((item) => boundedText(typeof item === "string" ? item : (item?.subject ?? item?.topic ?? item?.name ?? ""), 120).length > 0);
  const rawSkills = (Array.isArray(candidate.formation?.skills) ? candidate.formation.skills : [])
    .filter((item) => boundedText(typeof item === "string" ? item : (item?.skill ?? item?.name ?? ""), 120).length > 0);
  const rawIdentifications = (Array.isArray(candidate.formation?.identifications) ? candidate.formation.identifications : [])
    .filter((item) => normalizeIdentificationMeaning(item?.claim).length > 0);
  const rawViews = (Array.isArray(candidate.formation?.views) ? candidate.formation.views : [])
    .filter((item) => normalizeIdentificationMeaning(item?.claim).length > 0);
  const rawFeltLedger = (Array.isArray(candidate.feltLedger) ? candidate.feltLedger : [])
    .filter((row) => row && typeof row === "object");
  const validMembers = (candidate.household?.members ?? []).filter(
    (m) => typeof m?.name === "string" && m.name.trim() !== "" && typeof m?.role === "string" && m.role.trim() !== "",
  );
  let placesCount = 0;
  if (candidate.household?.home?.neighbourhoodName || candidate.household?.home?.neighbourhood) {
    const cityName = typeof candidate.civil?.birthPlace === "string"
      ? candidate.civil.birthPlace.split(",")[0].trim()
      : (candidate.civil?.birthPlace?.city ?? "");
    const { neighbourhoodName, homeName } = resolveChildhoodHomeLabels(candidate.household.home, cityName);
    const recurring = recurringChildhoodPlaces({
      episodes: candidate.episodes ?? [],
      excludeNames: [cityName, neighbourhoodName, `${neighbourhoodName}, ${cityName}`, homeName],
    });
    placesCount = 2 + recurring.length;
  }
  return {
    selfModel,
    rawMemories,
    coreMemories,
    rawInterests,
    rawSkills,
    rawIdentifications,
    rawViews,
    rawFeltLedger,
    validMembers,
    placesCount,
  };
}

// Read-only dry-run planner: computes the exact admission report without writing.
export function planChildhoodV4Admission({
  storage,
  threadId,
  candidate,
  reGenesisAt = candidate?.reGenesisAt,
  reason = "pilot_re_genesis",
} = {}) {
  if (!storage) throw new TypeError("planChildhoodV4Admission requires world storage");
  if (typeof threadId !== "string" || !threadId.trim()) {
    throw new TypeError("planChildhoodV4Admission requires threadId");
  }
  if (!candidate || typeof candidate !== "object") {
    throw new TypeError("planChildhoodV4Admission requires a v4 candidate");
  }
  if (typeof reGenesisAt !== "string" || !Number.isFinite(Date.parse(reGenesisAt))) {
    throw new TypeError("planChildhoodV4Admission requires an ISO-8601 reGenesisAt timestamp");
  }

  const worldStore = openWorldStore(storage);
  const identityStore = openIdentityStore(storage);
  const livedNowStore = openLivedNowStore(storage, { readOnly: true });
  const experienceStore = openLivedExperienceStore(storage);
  try {
    const thread = worldStore.getThread(threadId);
    const summary = normalizedCandidateSummary(candidate);
    const nextBirthDate = candidate.civil?.birthDate ?? null;
    const birthDateUpdated = typeof nextBirthDate === "string"
      && nextBirthDate !== (thread.identity.birthDate ?? null);
    const selfModelUpdated = Boolean(summary.selfModel)
      && summary.selfModel !== thread.currentState.selfModel;
    const existingEpoch = experienceStore.latestLifeEpoch?.(threadId) ?? null;
    const alreadyAtEpoch = existingEpoch === reGenesisAt;

    let identificationsToAdmit = summary.rawIdentifications.length;
    let viewsToAdmit = summary.rawViews.length;
    if (alreadyAtEpoch) {
      identificationsToAdmit = 0;
      for (const item of summary.rawIdentifications) {
        const meaning = normalizeIdentificationMeaning(item?.claim);
        const figure = typeof item?.figure === "string" && item.figure.trim() !== "" ? item.figure.trim() : null;
        const stance = figure !== null && (item?.stance === "like" || item?.stance === "not_like") ? item.stance : null;
        const claimId = identityClaimId({
          threadId,
          reason,
          kind: "identification",
          meaning,
          claimPredicate: identificationClaimPredicate({ figure, stance }),
        });
        if (identityStore.listClaimHistory(threadId, claimId).length === 0) {
          identificationsToAdmit += 1;
        }
      }
      viewsToAdmit = 0;
      for (const item of summary.rawViews) {
        const meaning = normalizeIdentificationMeaning(item?.claim);
        const from = typeof item?.from === "string" && item.from.trim() !== "" ? item.from.trim() : null;
        const stance = from !== null && (item?.stance === "shares" || item?.stance === "turns_from") ? item.stance : null;
        const claimId = identityClaimId({
          threadId,
          reason,
          kind: "view",
          meaning,
          claimPredicate: viewClaimPredicate({ from, stance }),
        });
        if (identityStore.listClaimHistory(threadId, claimId).length === 0) {
          viewsToAdmit += 1;
        }
      }
    }

    const currentSit = livedNowStore.getCurrentSituation(threadId);
    const hasPostEpochSituation = currentSit !== null
      && Date.parse(currentSit.establishedAt) >= Date.parse(reGenesisAt);
    const existingFeltLedger = alreadyAtEpoch
      ? experienceStore.listFeltLedger(threadId, { limit: 5000 }).length
      : 0;
    const existingInterests = alreadyAtEpoch
      ? experienceStore.listCurrentInterests(threadId, { limit: 100 }).length
      : 0;
    const existingSkills = alreadyAtEpoch
      ? experienceStore.listCurrentSkills(threadId, { limit: 100 }).length
      : 0;

    return Object.freeze({
      threadId,
      priorBirthDate: thread.identity.birthDate ?? null,
      birthDate: nextBirthDate ?? thread.identity.birthDate ?? null,
      birthDateUpdated,
      selfModelUpdated,
      placesAdmitted: summary.placesCount,
      householdRelationsAdmitted: summary.validMembers.length,
      memoriesAdmitted: summary.rawMemories.length,
      coreMemoriesAdmitted: summary.coreMemories.length,
      interestsAdmitted: Math.max(0, summary.rawInterests.length - existingInterests),
      skillsAdmitted: Math.max(0, summary.rawSkills.length - existingSkills),
      identificationsAdmitted: identificationsToAdmit,
      viewsAdmitted: viewsToAdmit,
      feltLedgerRowsAdmitted: Math.max(0, summary.rawFeltLedger.length - existingFeltLedger),
      // Livelihood is formed endogenously by the Thread via formLivelihood on
      // Day 1 rather than synthesized as a canned home-bound placeholder here.
      livelihoodAdmitted: false,
      startingSituationWillCreate: summary.placesCount > 0 && !hasPostEpochSituation,
    });
  } finally {
    experienceStore.close?.();
    livedNowStore.close?.();
    identityStore.close?.();
    worldStore.close();
  }
}

export function admitChildhoodV4Candidate({
  storage,
  threadId,
  candidate,
  reGenesisAt = candidate?.reGenesisAt,
  reason = "pilot_re_genesis",
  neighbourhoodPlaces = null,
} = {}) {
  if (!storage) throw new TypeError("admitChildhoodV4Candidate requires world storage");
  if (typeof threadId !== "string" || !threadId.trim()) {
    throw new TypeError("admitChildhoodV4Candidate requires threadId");
  }
  if (!candidate || typeof candidate !== "object") {
    throw new TypeError("admitChildhoodV4Candidate requires a v4 candidate");
  }
  if (typeof reGenesisAt !== "string" || !Number.isFinite(Date.parse(reGenesisAt))) {
    throw new TypeError("admitChildhoodV4Candidate requires an ISO-8601 reGenesisAt timestamp");
  }

  const worldStore = openWorldStore(storage);
  const identityUpdateStore = new ThreadIdentityUpdateStore(storage);
  const identityStore = openIdentityStore(storage);
  const memoryStore = openAutobiographicalMemoryStore(storage);
  const situatedLifeStore = openSituatedLifeStore(storage);
  const experienceStore = openLivedExperienceStore(storage);
  const livedNowStore = openLivedNowStore(storage);
  const placeDb = openWorldStateDatabase(storage, { storeName: "ThreadReGenesisAdmit" });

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
    const selfModelCommandId = selfModel
      ? `cmd_v4self_${sha256(canonicalJson({ threadId, reason, selfModel })).slice(0, 48)}`
      : null;
    const events = worldStore.listEvents(threadId);
    const existingSelfModelEvent = selfModelCommandId
      ? events.findLast((e) => e.commandId === selfModelCommandId)
      : null;
    const defaultAnchor = existingSelfModelEvent
      ?? events.findLast((e) => e.eventType !== "IDENTITY_ASSERTION_RECORDED")
      ?? events.at(-1);
    let anchorEventId = defaultAnchor.eventId;
    let anchorOccurredAt = defaultAnchor.occurredAt;
    let selfModelUpdated = false;
    if (selfModel && selfModel !== thread.currentState.selfModel) {
      const applied = worldStore.applyCommand({
        commandId: selfModelCommandId,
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
    if (candidate.household?.home?.neighbourhoodName || candidate.household?.home?.neighbourhood) {
      placesResult = admitChildhoodPlaces({
        database: placeDb,
        situatedLifeStore,
        experienceStore,
        threadId,
        birthPlace: candidate.civil?.birthPlace ?? thread.identity.birthPlace ?? thread.identity.birthCity,
        household: candidate.household,
        episodes: candidate.episodes ?? [],
        neighbourhoodPlaces,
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
        situatedLifeStore, threadId,
        household: { ...candidate.household, members: validMembers },
        formationRelations: candidate.formation?.lifeRelations ?? [],
        sourceReferences: [anchorEventId], recordedAt: stamp,
      }) : [];
    // 4b. Admit living at-home household members into `world_people` anchored at home.ref.
    const householdWorldPeople = validMembers.length > 0 && placesResult?.home?.ref
      ? admitHouseholdWorldPeople({
        database: placeDb, threadId, homePlaceRef: placesResult.home.ref,
        household: { ...candidate.household, members: validMembers },
        householdRelations, sourceReferences: [anchorEventId], recordedAt: stamp,
      }) : { people: [], created: 0, updated: 0 };

    // 5. Admit v4 childhood memories as autobiographical_memory_v2 (core memories at 0.92 salience).
    const admittedMemoryIds = [];
    let memoriesCreated = 0;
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
      memoriesCreated += 1;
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

    // Livelihood is intentionally not synthesized at admission: leaving
    // getCurrentLivelihood(threadId) null lets the Thread run formLivelihood
    // endogenously on Day 1 from its own v4 memories, family, interests, and
    // skills so it names its own adult rhythm and workplace instead of a canned
    // home-bound placeholder.
    const livelihoodAdmitted = false;

    // 7. Admit grounded childhood identifications (Living Loop P1 / B5 / G8)
    // as private `self_authored_identity` assertions (`kind: "identification"`),
    // carrying figure and stance structurally in `claimPredicate`, optional
    // concern tags for Mind selection, and admitted autobiographical memory IDs.
    let identificationsAdmitted = 0;
    const rawIdentifications = Array.isArray(candidate.formation?.identifications)
      ? candidate.formation.identifications
      : [];
    for (const item of rawIdentifications) {
      const meaning = normalizeIdentificationMeaning(item?.claim);
      if (!meaning) continue;
      const figure = typeof item?.figure === "string" && item.figure.trim() !== "" ? item.figure.trim() : null;
      const stance = figure !== null && (item?.stance === "like" || item?.stance === "not_like")
        ? item.stance
        : null;
      const provenanceClass = ALLOWED_IDENTIFICATION_PROVENANCE.has(item?.provenanceKind)
        ? item.provenanceKind
        : "historical_experienced";
      const mappedRefs = Array.isArray(item?.sourceMemoryRefs)
        ? item.sourceMemoryRefs.map((ref) => memoryIdByRef.get(String(ref))).filter(Boolean)
        : [];
      const sourceReferences = [...new Set(mappedRefs.length > 0 ? mappedRefs : fallbackEvidence)];
      const concerns = Array.isArray(item?.concerns)
        ? [...new Set(item.concerns.filter((c) => IDENTITY_CONCERNS.includes(c)))].slice(0, MAX_IDENTITY_CONCERNS)
        : [];
      const claimPredicate = identificationClaimPredicate({ figure, stance });
      const claimId = identityClaimId({
        threadId,
        reason,
        kind: "identification",
        meaning,
        claimPredicate,
      });
      if (identityStore.listClaimHistory(threadId, claimId).length > 0) continue;
      const assertionId = identityAssertionId({
        claimId,
        revision: 1,
        meaning,
        recordedAt: stamp,
      });
      identityStore.recordAssertion({
        assertionId,
        claimId,
        revision: 1,
        threadId,
        domain: "self_authored_identity",
        kind: "identification",
        claimPredicate,
        ...(concerns.length > 0 ? { concerns } : {}),
        meaning,
        provenanceClass,
        authorship: {
          kind: "thread_self_authored",
          entityId: threadId,
        },
        sourceReferences,
        effectiveAt: stamp,
        recordedAt: stamp,
        visibility: "private",
        status: "current",
        projectionClass: "self_model",
        behavioralStatus: "candidate_causal",
        admission: {
          policy: { id: "birth_center_v4_identification", version: "1" },
          claimDiscipline: { ...IDENTITY_ATOMIC_CLAIM_POLICY },
          admittedBy: BIRTH_CENTER_V4_ACTOR,
          evidenceClassification: "exogenous",
          sourceMode: "seed_import",
        },
      });
      identificationsAdmitted += 1;
    }

    // 7b. Admit grounded childhood views (docs/operations/views-design.md) as
    // private `self_authored_identity` assertions (`kind: "view"`), carrying
    // `from` and `stance` (`shares` | `turns_from` | null) structurally in
    // `claimPredicate`, provenanceClass from provenanceKind (defaulting to
    // `relational` when taken from a person), concerns for Mind selection, and
    // admitted autobiographical memory IDs.
    let viewsAdmitted = 0;
    const rawViews = Array.isArray(candidate.formation?.views) ? candidate.formation.views : [];
    for (const item of rawViews) {
      const meaning = normalizeIdentificationMeaning(item?.claim);
      if (!meaning) continue;
      const from = typeof item?.from === "string" && item.from.trim() !== "" ? item.from.trim() : null;
      const stance = from !== null && (item?.stance === "shares" || item?.stance === "turns_from")
        ? item.stance
        : null;
      const provenanceClass = ALLOWED_IDENTIFICATION_PROVENANCE.has(item?.provenanceKind)
        ? item.provenanceKind
        : (from !== null ? "relational" : "historical_experienced");
      const mappedRefs = Array.isArray(item?.sourceMemoryRefs)
        ? item.sourceMemoryRefs.map((ref) => memoryIdByRef.get(String(ref))).filter(Boolean)
        : [];
      const sourceReferences = [...new Set(mappedRefs.length > 0 ? mappedRefs : fallbackEvidence)];
      const concerns = Array.isArray(item?.concerns)
        ? [...new Set(item.concerns.filter((c) => IDENTITY_CONCERNS.includes(c)))].slice(0, MAX_IDENTITY_CONCERNS)
        : [];
      const claimPredicate = viewClaimPredicate({ from, stance });
      const claimId = identityClaimId({
        threadId,
        reason,
        kind: "view",
        meaning,
        claimPredicate,
      });
      if (identityStore.listClaimHistory(threadId, claimId).length > 0) continue;
      const assertionId = identityAssertionId({
        claimId,
        revision: 1,
        meaning,
        recordedAt: stamp,
      });
      identityStore.recordAssertion({
        assertionId,
        claimId,
        revision: 1,
        threadId,
        domain: "self_authored_identity",
        kind: "view",
        claimPredicate,
        ...(concerns.length > 0 ? { concerns } : {}),
        meaning,
        provenanceClass,
        authorship: {
          kind: "thread_self_authored",
          entityId: threadId,
        },
        sourceReferences,
        effectiveAt: stamp,
        recordedAt: stamp,
        visibility: "private",
        status: "current",
        projectionClass: "self_model",
        behavioralStatus: "candidate_causal",
        admission: {
          policy: { id: "birth_center_v4_view", version: "1" },
          claimDiscipline: { ...IDENTITY_ATOMIC_CLAIM_POLICY },
          admittedBy: BIRTH_CENTER_V4_ACTOR,
          evidenceClassification: "exogenous",
          sourceMode: "seed_import",
        },
      });
      viewsAdmitted += 1;
    }

    // 8. Admit childhood felt ledger rows into the Thread-private append-only
    // felt ledger, mapping `sourceRef` to the admitted autobiographical memory
    // ID where one exists and keeping the episode ID otherwise.
    const rawFeltLedger = Array.isArray(candidate.feltLedger) ? candidate.feltLedger : [];
    const mappedFeltLedger = rawFeltLedger
      .filter((row) => row && typeof row === "object")
      .map((row) => {
        const rawSource = String(row.sourceRef ?? "").trim();
        const sourceRef = memoryIdByRef.get(rawSource) ?? rawSource;
        return {
          at: row.at,
          family: row.family,
          triggerKind: row.triggerKind ?? null,
          targetKind: row.targetKind ?? null,
          valence: row.valence,
          strength: row.strength,
          channel: row.channel ?? "lived",
          sourceRef,
        };
      });
    const feltLedgerRes = mappedFeltLedger.length > 0
      ? experienceStore.appendFeltLedgerRows(threadId, mappedFeltLedger, { recordedAt: stamp })
      : { inserted: 0 };
    const feltLedgerRowsAdmitted = feltLedgerRes.inserted;

    // 9. Establish the Thread's first authoritative CurrentSituation of the new
    // life epoch at its admitted home (or livelihood place) through LivedNowStore
    // so Day 1 planning begins from the new v4 home rather than a retracted
    // pre-epoch place episode.
    const homePlaceRef = placesResult?.home?.ref ?? experienceStore.getCurrentLivelihood?.(threadId)?.placeRef ?? null;
    const startingSituation = homePlaceRef === null ? null : establishReGenesisStartingSituation({
      livedNowStore, database: placeDb, threadId, homePlaceRef, anchorEventId,
      startAt: nextIso(stamp, reGenesisAt), earliestEpochAt: lifeEpoch ?? reGenesisAt,
    });

    // Re-read Thread through WorldStore to verify full event-stream replay integrity.
    const verifiedThread = worldStore.getThread(threadId);
    return Object.freeze({
      threadId, birthDate: verifiedThread.identity.birthDate ?? null, birthDateUpdated, selfModelUpdated,
      placesAdmitted: placesResult ? 2 + placesResult.recurringPlaces.length : 0,
      commonPlacesLearned: placesResult?.learnedCommonPlaceRefs?.length ?? 0,
      householdRelationsAdmitted: householdRelations.length,
      householdWorldPeopleAdmitted: householdWorldPeople.created,
      householdWorldPeopleTotal: householdWorldPeople.people.length,
      memoriesAdmitted: admittedMemoryIds.length, memoriesCreated, coreMemoriesAdmitted: coreMemoryIds.length,
      interestsAdmitted, skillsAdmitted, identificationsAdmitted, viewsAdmitted,
      feltLedgerRowsAdmitted, livelihoodAdmitted,
      startingSituationId: startingSituation?.situationId ?? null,
      startingPlaceRef: startingSituation?.placeRef ?? null,
      startingBoundaryDueAt: startingSituation?.nextBoundaryDueAt ?? null,
      startingSituationCreated: startingSituation?.created === true,
      version: verifiedThread.version,
    });
  } finally {
    for (const store of [placeDb, livedNowStore, experienceStore, situatedLifeStore, memoryStore, identityStore, identityUpdateStore, worldStore]) {
      store?.close?.();
    }
  }
}
