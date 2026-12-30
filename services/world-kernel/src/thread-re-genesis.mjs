// Role in Fibre: Private operator re-genesis apply path (ADR-0053 §5 / Gate G3).
// Runs append-only retraction, v4 childhood admission (including new-epoch
// starting situation), optional Presentation projection and FID re-issue, and
// continuity/integrity verification for one resting Thread inside World Kernel
// (both Cloudflare Durable Object and local SQLite).
import { openWorldStore } from "./persistence.mjs";
import { CivilRegistryStore } from "./civil-registry-store.mjs";
import { SymbolicGenomeStore } from "./symbolic-genome-store.mjs";
import { openIdentityStore } from "./identity-store.mjs";
import { openLivedNowStore } from "./lived-now-store.mjs";
import { openLivedExperienceStore } from "./lived-experience-store.mjs";
import { assertId, assertIsoTimestamp } from "./persistence-common.mjs";
import { constantTimeEqual, jsonNoStore as json } from "./http-common.mjs";
import {
  PILOT_RE_GENESIS_REASON,
  activeBodySnapshot,
  inspectRetractableThreadState,
  retractThreadForPilotReGenesis,
} from "./thread-re-genesis-retraction.mjs";
import {
  admitChildhoodV4Candidate,
  planChildhoodV4Admission,
} from "./thread-re-genesis-admit.mjs";

export const THREAD_RE_GENESIS_CONTRACT = "fibre-thread-re-genesis-v1";
export const THREAD_RE_GENESIS_ROUTE = /^\/internal\/threads\/([A-Za-z0-9][A-Za-z0-9._:-]{0,255})\/re-genesis$/u;

const ALLOWED_REQUEST_KEYS = new Set([
  "candidate",
  "reGenesisAt",
  "expectedGenomeDigest",
  "dryRun",
  "reason",
  "projectPresentation",
  "reissueFid",
  "neighbourhoodPlaces",
]);

const CANONICAL_PORTRAIT_AGE = 25;
const AGE_ANCHOR_TOLERANCE_YEARS = 4;

export class ThreadReGenesisRefusalError extends Error {
  constructor(status, code, message, details = null) {
    super(message);
    this.name = "ThreadReGenesisRefusalError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

function latestIso(values) {
  let maxIso = null;
  let maxMs = Number.NEGATIVE_INFINITY;
  for (const value of values) {
    if (typeof value !== "string") continue;
    const ms = Date.parse(value);
    if (Number.isFinite(ms) && ms > maxMs) {
      maxMs = ms;
      maxIso = value;
    }
  }
  return maxIso;
}

function computeAgeAnchorGuidance(entryAgeRaw) {
  if (entryAgeRaw === null || entryAgeRaw === undefined) {
    return Object.freeze({ entryAge: null, required: false, reason: "entry_age_unspecified", targetAgeYears: null });
  }
  const age = Math.trunc(Number(entryAgeRaw));
  if (!Number.isSafeInteger(age) || age < 18 || age > 45) {
    return Object.freeze({ entryAge: null, required: false, reason: "entry_age_out_of_range", targetAgeYears: null });
  }
  if (Math.abs(age - CANONICAL_PORTRAIT_AGE) <= AGE_ANCHOR_TOLERANCE_YEARS) {
    return Object.freeze({ entryAge: age, required: false, reason: "within_canonical_25_window", targetAgeYears: null });
  }
  return Object.freeze({ entryAge: age, required: true, reason: "age_shifted_from_canonical_25", targetAgeYears: age });
}

function readCivilSnapshot({ worldStore, civilRegistryStore, symbolicGenomeStore, threadId }) {
  const thread = worldStore.getThread(threadId, { required: false });
  if (thread === null) return null;
  const civilReg = civilRegistryStore.getCivilRegistrationByThreadId(threadId, { required: false });
  const genomes = symbolicGenomeStore.listOwnerGenomes({ kind: "thread", ownerId: threadId });
  const genomeDigest = genomes.at(-1)?.genomeDigest ?? null;
  return Object.freeze({
    thread,
    civil: Object.freeze({
      threadId: thread.threadId,
      name: thread.identity.name,
      sex: thread.identity.sex ?? null,
      birthDate: thread.identity.birthDate ?? null,
      fibreIdentityNumber: civilReg?.fibreIdentityNumber ?? null,
      registrationId: civilReg?.registrationId ?? null,
      genomeDigest,
    }),
  });
}

function verifyPostReGenesisContinuity({
  storage,
  threadId,
  reGenesisAt,
  beforeCivil,
  expectedBirthDate,
  admitted,
}) {
  const worldStore = openWorldStore(storage);
  const civilRegistryStore = new CivilRegistryStore(storage);
  const symbolicGenomeStore = new SymbolicGenomeStore(storage);
  const identityStore = openIdentityStore(storage);
  const experienceStore = openLivedExperienceStore(storage);
  const livedNowStore = openLivedNowStore(storage, { readOnly: true });
  const issues = [];
  try {
    const after = readCivilSnapshot({ worldStore, civilRegistryStore, symbolicGenomeStore, threadId });
    if (after === null) {
      issues.push(`Thread ${threadId} missing after re-genesis`);
      return Object.freeze({ ok: false, issues: Object.freeze(issues) });
    }
    for (const field of ["threadId", "name", "sex", "fibreIdentityNumber", "registrationId", "genomeDigest"]) {
      if (beforeCivil[field] !== after.civil[field]) {
        issues.push(`civil ${field} drifted (${beforeCivil[field]} -> ${after.civil[field]})`);
      }
    }
    if (typeof expectedBirthDate === "string" && after.civil.birthDate !== expectedBirthDate) {
      issues.push(`birthDate mismatch (${after.civil.birthDate} !== ${expectedBirthDate})`);
    }
    const idIntegrity = identityStore.verifyThreadIdentityIntegrity(threadId);
    if (idIntegrity.ok !== true) {
      issues.push(`identity ledger integrity failed (${idIntegrity.issues?.join("; ") ?? "unknown"})`);
    }
    const identityView = identityStore.getCurrentIdentityView(threadId);
    const activeIdentifications = (identityView?.assertions ?? []).filter(
      (a) => a.domain === "self_authored_identity" && a.kind === "identification" && (a.status ?? "current") === "current",
    );
    const activeViews = (identityView?.assertions ?? []).filter(
      (a) => a.domain === "self_authored_identity" && a.kind === "view" && (a.status ?? "current") === "current",
    );
    if ((admitted.identificationsAdmitted ?? 0) > 0 && activeIdentifications.length < admitted.identificationsAdmitted) {
      issues.push(`active identifications (${activeIdentifications.length}) below admitted count (${admitted.identificationsAdmitted})`);
    }
    if ((admitted.viewsAdmitted ?? 0) > 0 && activeViews.length < admitted.viewsAdmitted) {
      issues.push(`active views (${activeViews.length}) below admitted count (${admitted.viewsAdmitted})`);
    }
    const preEpochViews = activeViews.filter((a) => Date.parse(a.recordedAt) < Date.parse(reGenesisAt));
    if (preEpochViews.length > 0) {
      issues.push(`${preEpochViews.length} pre-epoch views still active`);
    }
    const epoch = experienceStore.latestLifeEpoch(threadId);
    if (epoch === null || Date.parse(epoch) < Date.parse(reGenesisAt)) {
      issues.push(`life epoch (${epoch}) did not advance to ${reGenesisAt}`);
    }
    const body = activeBodySnapshot(experienceStore, threadId);
    for (const key of [
      "readings", "heldReadingQuestions", "repeatedGround", "engagementReadings",
      "perceivedRegard", "storyPeople", "liveHappenings", "moments", "heardEncounters",
      "knowledgeSubjects", "toldOfLife", "journalEntries", "heardCityNews",
    ]) {
      if (body.counts[key] !== 0) {
        issues.push(`pre-epoch Body ${key} still visible (${body.counts[key]})`);
      }
    }
    const activeFeltLedger = experienceStore.listFeltLedger(threadId, { limit: 5000 });
    const preEpochLedger = activeFeltLedger.filter((row) => Date.parse(row.recordedAt) < Date.parse(reGenesisAt));
    if (preEpochLedger.length > 0) {
      issues.push(`${preEpochLedger.length} pre-epoch felt ledger rows still visible`);
    }
    const currentSit = livedNowStore.getCurrentSituation(threadId);
    if (admitted.startingPlaceRef !== null) {
      if (currentSit === null || Date.parse(currentSit.establishedAt) < Date.parse(reGenesisAt)) {
        issues.push(`currentSituation (${currentSit?.establishedAt ?? "null"}) predates ${reGenesisAt}`);
      } else if (currentSit.location?.kind !== "place" || currentSit.location.placeRef !== admitted.startingPlaceRef) {
        issues.push(`currentSituation place (${currentSit.location?.placeRef ?? "none"}) does not match admitted home`);
      }
      const boundary = livedNowStore.inspectLivedBoundary(threadId);
      if (boundary === null || boundary.situationId !== currentSit?.situationId) {
        issues.push("lived_now_next_boundaries does not match new starting situation");
      }
    }

    const activeHouseholdPeople = admitted.startingPlaceRef !== null
      ? livedNowStore.listWorldPeopleAtHere({ hereRef: admitted.startingPlaceRef, viewerThreadId: threadId })
      : [];

    return Object.freeze({
      ok: issues.length === 0,
      issues: Object.freeze(issues),
      civil: after.civil,
      identityIntegrityOk: idIntegrity.ok === true,
      lifeEpochStartedAt: epoch,
      preEpochBodyCounts: Object.freeze({
        readings: body.counts.readings,
        engagementReadings: body.counts.engagementReadings,
        perceivedRegard: body.counts.perceivedRegard,
        storyPeople: body.counts.storyPeople,
        liveHappenings: body.counts.liveHappenings,
        moments: body.counts.moments,
        heardEncounters: body.counts.heardEncounters,
        repeatedGround: body.counts.repeatedGround,
        heldReadingQuestions: body.counts.heldReadingQuestions,
        knowledgeSubjects: body.counts.knowledgeSubjects,
        toldOfLife: body.counts.toldOfLife,
        journalEntries: body.counts.journalEntries,
        heardCityNews: body.counts.heardCityNews,
      }),
      activeCounts: Object.freeze({
        feltLedgerRows: activeFeltLedger.length,
        identifications: activeIdentifications.length,
        views: activeViews.length,
        householdWorldPeople: activeHouseholdPeople.length,
        interests: experienceStore.listCurrentInterests(threadId, { limit: 100 }).length,
        skills: experienceStore.listCurrentSkills(threadId, { limit: 100 }).length,
        hasLivelihood: experienceStore.getCurrentLivelihood(threadId) !== null,
        startingSituationId: currentSit?.situationId ?? null,
        startingPlaceRef: currentSit?.location?.kind === "place" ? currentSit.location.placeRef : null,
      }),
    });
  } finally {
    livedNowStore.close?.();
    experienceStore.close?.();
    identityStore.close?.();
    symbolicGenomeStore.close();
    civilRegistryStore.close();
    worldStore.close();
  }
}

export async function executeThreadReGenesis({
  storage,
  threadId,
  candidate,
  reGenesisAt = candidate?.reGenesisAt,
  expectedGenomeDigest = null,
  dryRun = false,
  reason = PILOT_RE_GENESIS_REASON,
  projectPresentation = true,
  reissueFid = false,
  reconcilePresentationIdentity = null,
  reissueFidCard = null,
  neighbourhoodPlaces = null,
} = {}) {
  if (!storage) throw new TypeError("executeThreadReGenesis requires world storage");
  assertId("re-genesis threadId", threadId);
  if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) {
    throw new TypeError("re-genesis requires a v4 candidate object");
  }
  assertIsoTimestamp("re-genesis reGenesisAt", reGenesisAt);
  if (typeof candidate.reGenesisAt === "string" && candidate.reGenesisAt.trim() !== "") {
    assertIsoTimestamp("candidate.reGenesisAt", candidate.reGenesisAt);
    if (Date.parse(candidate.reGenesisAt) !== Date.parse(reGenesisAt)) {
      throw new ThreadReGenesisRefusalError(
        409,
        "REGENESIS_AT_MISMATCH",
        `request reGenesisAt (${reGenesisAt}) does not match candidate.reGenesisAt (${candidate.reGenesisAt})`,
        { requestReGenesisAt: reGenesisAt, candidateReGenesisAt: candidate.reGenesisAt },
      );
    }
  }
  if (typeof dryRun !== "boolean") throw new TypeError("re-genesis dryRun must be boolean");
  if (typeof reason !== "string" || !reason.trim() || reason.length > 80) {
    throw new TypeError("re-genesis reason must be 1-80 characters");
  }
  if (typeof projectPresentation !== "boolean") {
    throw new TypeError("re-genesis projectPresentation must be boolean");
  }
  if (typeof reissueFid !== "boolean") {
    throw new TypeError("re-genesis reissueFid must be boolean");
  }

  // 1. Pre-flight guards (fail closed before any write).
  const worldStore = openWorldStore(storage);
  const civilRegistryStore = new CivilRegistryStore(storage);
  const symbolicGenomeStore = new SymbolicGenomeStore(storage);
  const livedNowStore = openLivedNowStore(storage, { readOnly: true });
  let snapshot;
  let resting;
  let latestEventAt;
  let latestSituationAt;
  try {
    snapshot = readCivilSnapshot({ worldStore, civilRegistryStore, symbolicGenomeStore, threadId });
    if (snapshot === null) {
      throw new ThreadReGenesisRefusalError(404, "THREAD_NOT_FOUND", `Thread ${threadId} was not found`);
    }
    if (snapshot.thread.status === "retired") {
      throw new ThreadReGenesisRefusalError(409, "THREAD_RETIRED", `Thread ${threadId} is retired`);
    }
    resting = livedNowStore.threadLifeRests(threadId);
    if (!resting) {
      throw new ThreadReGenesisRefusalError(
        409,
        "THREAD_NOT_RESTING",
        `Thread ${threadId} (${snapshot.civil.name}) is awake; rest the Thread before re-genesis`,
      );
    }
    if (candidate.threadId !== undefined && candidate.threadId !== threadId) {
      throw new ThreadReGenesisRefusalError(
        409,
        "CANDIDATE_IDENTITY_MISMATCH",
        `candidate.threadId (${candidate.threadId}) does not match route threadId (${threadId})`,
      );
    }
    const candidateName = String(candidate.civil?.name ?? candidate.name ?? "").trim();
    if (!candidateName || candidateName !== snapshot.civil.name) {
      throw new ThreadReGenesisRefusalError(
        409,
        "CANDIDATE_IDENTITY_MISMATCH",
        `candidate name (${candidateName || "<missing>"}) does not match live Thread name (${snapshot.civil.name})`,
      );
    }
    const suppliedGenome = expectedGenomeDigest ?? candidate.civil?.genomeDigest ?? candidate.genomeDigest ?? null;
    if (snapshot.civil.genomeDigest !== null) {
      if (typeof suppliedGenome !== "string" || suppliedGenome !== snapshot.civil.genomeDigest) {
        throw new ThreadReGenesisRefusalError(
          409,
          "CANDIDATE_IDENTITY_MISMATCH",
          `candidate genomeDigest (${suppliedGenome ?? "<missing>"}) does not match live Thread genome (${snapshot.civil.genomeDigest})`,
        );
      }
    } else if (suppliedGenome !== null) {
      throw new ThreadReGenesisRefusalError(
        409,
        "CANDIDATE_IDENTITY_MISMATCH",
        "candidate provided a genomeDigest but live Thread has no symbolic genome",
      );
    }
    latestEventAt = worldStore.listEvents(threadId).at(-1)?.occurredAt ?? snapshot.thread.provenance.createdAt;
    latestSituationAt = livedNowStore.getCurrentSituation(threadId)?.establishedAt ?? null;
  } finally {
    livedNowStore.close?.();
    symbolicGenomeStore.close();
    civilRegistryStore.close();
    worldStore.close();
  }

  const preInspect = inspectRetractableThreadState({ storage, threadId });
  const alreadyAtEpoch = preInspect.existingLifeEpoch === reGenesisAt;
  const lastLivedRecordAt = latestIso([latestEventAt, latestSituationAt, preInspect.latestAt]);
  if (!alreadyAtEpoch && lastLivedRecordAt !== null && Date.parse(reGenesisAt) <= Date.parse(lastLivedRecordAt)) {
    throw new ThreadReGenesisRefusalError(
      409,
      "REGENESIS_BEFORE_LAST_LIVED_RECORD",
      `reGenesisAt (${reGenesisAt}) must be strictly after last lived record (${lastLivedRecordAt})`,
      { reGenesisAt, lastLivedRecordAt },
    );
  }

  const entryAge = candidate.entryAge ?? candidate.lifeCourse?.entryAge ?? candidate.household?.entryAge ?? null;
  const ageAnchor = computeAgeAnchorGuidance(entryAge);
  const guards = Object.freeze({
    resting,
    nameMatched: true,
    genomeMatched: true,
    chronologyOk: true,
    alreadyAtEpoch,
    lastLivedRecordAt,
  });

  // 2. Dry run: report planned changes and write nothing.
  if (dryRun) {
    const retractPlan = alreadyAtEpoch
      ? inspectRetractableThreadState({ storage, threadId, onlyBefore: reGenesisAt })
      : preInspect;
    const admitPlan = planChildhoodV4Admission({
      storage,
      threadId,
      candidate,
      reGenesisAt,
      reason,
    });
    return Object.freeze({
      contract: THREAD_RE_GENESIS_CONTRACT,
      mode: "dry_run",
      ok: true,
      wrote: false,
      alreadyAtEpoch,
      threadId,
      reGenesisAt,
      reason,
      guards,
      civil: snapshot.civil,
      ageAnchor,
      planned: Object.freeze({
        retract: retractPlan.counts,
        admit: admitPlan,
      }),
    });
  }

  // 3. Apply: append-only retraction -> v4 admission -> Presentation/FID -> verification.
  const retracted = retractThreadForPilotReGenesis({
    storage,
    threadId,
    retractedAt: reGenesisAt,
    reason,
    onlyBefore: alreadyAtEpoch ? reGenesisAt : null,
  });

  const admitted = admitChildhoodV4Candidate({
    storage,
    threadId,
    candidate,
    reGenesisAt,
    reason,
    neighbourhoodPlaces,
  });

  let presentation = Object.freeze({ attempted: false, state: "skipped" });
  if (projectPresentation && typeof reconcilePresentationIdentity === "function") {
    const projected = await reconcilePresentationIdentity(threadId);
    presentation = Object.freeze({
      attempted: true,
      state: "projected",
      reconciled: projected?.reconciled === true,
    });
  }

  let fidReissue = Object.freeze({ attempted: false, state: "skipped" });
  if (reissueFid && typeof reissueFidCard === "function") {
    const idempotencyKey = `${reason}:${threadId}:${admitted.birthDate ?? reGenesisAt}:fid_reissue`;
    const fidResult = await reissueFidCard({ threadId, idempotencyKey });
    fidReissue = Object.freeze({
      attempted: true,
      idempotencyKey,
      complete: fidResult?.complete === true,
      state: fidResult?.state ?? null,
      credential: fidResult?.credential ?? null,
    });
  }

  const verification = verifyPostReGenesisContinuity({
    storage,
    threadId,
    reGenesisAt,
    beforeCivil: snapshot.civil,
    expectedBirthDate: candidate.civil?.birthDate ?? null,
    admitted,
  });
  if (!verification.ok) {
    throw new ThreadReGenesisRefusalError(
      500,
      "REGENESIS_VERIFICATION_FAILED",
      `re-genesis verification failed: ${verification.issues.join("; ")}`,
      { verification },
    );
  }

  const totalRetracted = Object.values(retracted.retracted).reduce((sum, n) => sum + Number(n || 0), 0);
  const idempotentReplay = alreadyAtEpoch
    && totalRetracted === 0
    && !admitted.birthDateUpdated
    && !admitted.selfModelUpdated
    && (admitted.memoriesCreated ?? 0) === 0
    && admitted.interestsAdmitted === 0
    && admitted.skillsAdmitted === 0
    && admitted.identificationsAdmitted === 0
    && (admitted.viewsAdmitted ?? 0) === 0
    && (admitted.householdWorldPeopleAdmitted ?? 0) === 0
    && admitted.feltLedgerRowsAdmitted === 0
    && !admitted.livelihoodAdmitted
    && !admitted.startingSituationCreated;

  return Object.freeze({
    contract: THREAD_RE_GENESIS_CONTRACT,
    mode: "apply",
    ok: true,
    wrote: !idempotentReplay,
    idempotentReplay,
    threadId,
    reGenesisAt,
    reason,
    guards,
    retracted,
    admitted,
    presentation,
    fidReissue,
    ageAnchor,
    verification,
  });
}

// Private operator HTTP API: POST /internal/threads/:threadId/re-genesis.
export function createThreadReGenesisApi({
  storage,
  privateToken,
  reconcilePresentationIdentity = null,
  reissueFidCard = null,
  neighbourhoodPlaces = null,
} = {}) {
  if (!storage) throw new TypeError("re-genesis API requires world storage");
  if (typeof privateToken !== "string" || !privateToken.trim()) {
    throw new TypeError("re-genesis API requires privateToken");
  }
  return Object.freeze({
    async fetch(request) {
      const url = new URL(request.url);
      const match = THREAD_RE_GENESIS_ROUTE.exec(url.pathname);
      if (match === null) return null;
      if (request.method !== "POST") {
        return json({ error: { code: "METHOD_NOT_ALLOWED" } }, 405);
      }
      if (!constantTimeEqual(request.headers.get("x-fibre-private-token"), privateToken)) {
        return json({ error: { code: "PRIVATE_TOKEN_REQUIRED" } }, 403);
      }
      const threadId = decodeURIComponent(match[1]);
      let body;
      try {
        body = await request.json();
      } catch {
        return json({ error: { code: "INVALID_REGENESIS_REQUEST", message: "request body must be valid JSON" } }, 400);
      }
      if (!body || typeof body !== "object" || Array.isArray(body)) {
        return json({ error: { code: "INVALID_REGENESIS_REQUEST", message: "request body must be a JSON object" } }, 400);
      }
      const unknownKeys = Object.keys(body).filter((key) => !ALLOWED_REQUEST_KEYS.has(key));
      if (unknownKeys.length > 0) {
        return json({
          error: {
            code: "INVALID_REGENESIS_REQUEST",
            message: `unsupported request field(s): ${unknownKeys.join(", ")}`,
          },
        }, 400);
      }
      try {
        const result = await executeThreadReGenesis({
          storage,
          threadId,
          candidate: body.candidate,
          reGenesisAt: body.reGenesisAt ?? body.candidate?.reGenesisAt,
          expectedGenomeDigest: body.expectedGenomeDigest ?? null,
          dryRun: body.dryRun ?? false,
          reason: body.reason ?? PILOT_RE_GENESIS_REASON,
          projectPresentation: body.projectPresentation ?? true,
          reissueFid: body.reissueFid ?? false,
          reconcilePresentationIdentity,
          reissueFidCard,
          neighbourhoodPlaces: body.neighbourhoodPlaces ?? neighbourhoodPlaces,
        });
        return json(result, 200);
      } catch (error) {
        if (error instanceof ThreadReGenesisRefusalError) {
          return json({
            error: {
              code: error.code,
              message: error.message,
              ...(error.details ? { details: error.details } : {}),
            },
          }, error.status);
        }
        if (error instanceof TypeError) {
          return json({ error: { code: "INVALID_REGENESIS_REQUEST", message: error.message } }, 400);
        }
        throw error;
      }
    },
  });
}
