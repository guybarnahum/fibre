// Role in Fibre: World Kernel runtime module for kernel service (PreviewMismatchError, RouteThreadMismatchError, WorldKernelService, assertRouteThread).
// Supports authoritative World state, continuity, or operator inspection.
//
// Where this sits in Fibre:
//   Authoritative command & private-participation application facade over
//   `WorldStore`. Enforces two-phase command preview -> apply (`previewId`
//   content-hash receipt + post-commit parity verification) and validates
//   private request appraisal / stance submissions before persisting them.
import {
  IdempotencyConflictError,
  IntegrityError,
  LifecycleCommandError,
  PrivateRequestConflictError,
  PrivateRequestNotFoundError,
  StaleThreadVersionError,
  ThreadAlreadyExistsError,
  ThreadNotFoundError,
  assertExactKeys,
  assertId,
  assertNonEmpty,
  assertPlainObject,
  canonicalJson,
  sha256,
  threadStateHash,
} from "./persistence-common.mjs";
import {
  applyCommandToThread,
  applyEventToThread,
  commandDigest,
  eventIdForCommand,
  normalizeSeedSnapshot,
  validateCommand,
  validateThreadSnapshot,
} from "./persistence-domain.mjs";
import {
  DEFAULT_DIGNITY_POLICY,
  assertStanceMatchesTrace,
  formPrivateParticipationStance,
  normalizeActivationRequest,
  normalizeContextSelection,
  prepareRequestAppraisal,
} from "./private-participation.mjs";

export const COMMAND_PREVIEW_SCHEMA_VERSION = 1;
const PREVIEW_ID_PATTERN = /^prv_[0-9a-f]{64}$/;

export class PreviewMismatchError extends Error {}
export class RouteThreadMismatchError extends Error {}

// ---------------------------------------------------------------------------
// Two-Phase Command Preview Receipts & Idempotent Retry Matching
// ---------------------------------------------------------------------------

function assertPreviewId(previewId) {
  assertNonEmpty("previewId", previewId);
  if (!PREVIEW_ID_PATTERN.test(previewId)) {
    throw new TypeError("previewId has an invalid format");
  }
}

function receiptFields({ command, digest, currentStateHash, eventId, resultingVersion, resultingStateHash }) {
  return {
    schemaVersion: COMMAND_PREVIEW_SCHEMA_VERSION,
    threadId: command.threadId,
    commandId: command.commandId,
    commandDigest: digest,
    expectedVersion: command.expectedVersion,
    currentStateHash,
    proposedEventId: eventId,
    proposedResultingVersion: resultingVersion,
    proposedStateHash: resultingStateHash,
  };
}

function previewIdForReceipt(receipt) {
  return `prv_${sha256(canonicalJson(receipt))}`;
}

function publicPreview(receipt, command, resultingThread, sequence) {
  return {
    previewId: previewIdForReceipt(receipt),
    ...receipt,
    proposedEvent: {
      eventId: receipt.proposedEventId,
      threadId: command.threadId,
      sequence,
      expectedVersion: command.expectedVersion,
      resultingVersion: receipt.proposedResultingVersion,
      eventType: "SELF_MODEL_UPDATED",
      commandId: command.commandId,
      commandDigest: receipt.commandDigest,
      payload: structuredClone(command.payload),
      actor: structuredClone(command.actor),
      occurredAt: command.occurredAt,
      stateHash: receipt.proposedStateHash,
      authorizationId: null,
      causationId: command.commandId,
      correlationId: command.commandId,
      payloadSchemaVersion: 1,
    },
    resultingThread,
  };
}

function findAcceptedEvent(store, commandId, threadId) {
  const events = store.listEvents(threadId);
  const index = events.findIndex((event) => event.commandId === commandId);
  if (index < 0) return null;
  if (index === 0) {
    throw new IdempotencyConflictError(
      `Command ${commandId} appears where the immutable seed event must be`,
    );
  }
  return { event: events[index], priorEvent: events[index - 1] };
}

function previewFromAcceptedEvent(command, accepted) {
  const digest = commandDigest(command);
  if (accepted.event.commandDigest !== digest) {
    throw new IdempotencyConflictError(
      `Command ${command.commandId} was already used with different content`,
    );
  }
  const receipt = receiptFields({
    command,
    digest,
    currentStateHash: accepted.priorEvent.stateHash,
    eventId: accepted.event.eventId,
    resultingVersion: accepted.event.resultingVersion,
    resultingStateHash: accepted.event.stateHash,
  });
  return { previewId: previewIdForReceipt(receipt), ...receipt };
}

function retrySelectionMatches(selection, appraisal) {
  const normalized = normalizeContextSelection(selection);
  const sameRefs = (key, included, excluded) =>
    normalized[key] === undefined
      ? excluded.length === 0
      : canonicalJson(normalized[key]) === canonicalJson(included);
  return (
    sameRefs("memoryRefs", appraisal.relevantMemories, appraisal.excludedMemories) &&
    sameRefs("relationshipRefs", appraisal.relevantRelationships, appraisal.excludedRelationships) &&
    sameRefs("obligations", appraisal.obligations, appraisal.excludedObligations) &&
    canonicalJson(normalized.knownAlternatives ?? []) === canonicalJson(appraisal.knownAlternatives)
  );
}

// ---------------------------------------------------------------------------
// WorldKernelService (Thread Lifecycle, Private Participation & Preview/Apply)
// ---------------------------------------------------------------------------

export class WorldKernelService {
  #store;

  constructor(store) {
    if (store === null || typeof store !== "object") throw new TypeError("store is required");
    for (const method of [
      "storageMetadata", "seedThread", "getThread", "listEvents", "applyCommand",
      "verifyThreadIntegrity", "repairThreadProjection",
    ]) {
      if (typeof store[method] !== "function") throw new TypeError(`store.${method} is required`);
    }
    this.#store = store;
  }

  #requirePrivateStoreMethod(method) {
    if (typeof this.#store[method] !== "function") {
      throw new TypeError(`store.${method} is required for private participation records`);
    }
    return this.#store[method].bind(this.#store);
  }

  health() {
    return {
      service: "world-kernel",
      status: "ok",
      storage: this.#store.storageMetadata(),
      previewSchemaVersion: COMMAND_PREVIEW_SCHEMA_VERSION,
    };
  }

  seedThread(request) {
    assertPlainObject("seed request", request);
    assertExactKeys("seed request", request, ["thread", "occurredAt"]);
    validateThreadSnapshot(request.thread);
    const normalized = normalizeSeedSnapshot(request.thread);
    const occurredAt = request.occurredAt ?? request.thread.provenance.createdAt;

    let current;
    try {
      current = this.#store.getThread(normalized.threadId);
    } catch (error) {
      if (error instanceof ThreadNotFoundError) {
        return this.#store.seedThread(
          request.thread,
          request.occurredAt === undefined ? {} : { occurredAt: request.occurredAt },
        );
      }
      throw error;
    }

    const events = this.#store.listEvents(normalized.threadId);
    const firstEvent = events[0];
    if (firstEvent === undefined || firstEvent.eventType !== "THREAD_SEEDED") {
      throw new IntegrityError(`Thread ${normalized.threadId} has no valid seed event`);
    }
    const originalSeed = applyEventToThread(null, firstEvent);
    if (
      canonicalJson(originalSeed) !== canonicalJson(normalized) ||
      firstEvent.occurredAt !== occurredAt
    ) {
      throw new ThreadAlreadyExistsError(
        `Thread ${normalized.threadId} already exists with a different immutable seed`,
      );
    }
    return { thread: current, created: false };
  }

  getThread(threadId) {
    assertId("threadId", threadId);
    return this.#store.getThread(threadId);
  }

  listEvents(threadId) {
    assertId("threadId", threadId);
    const events = this.#store.listEvents(threadId);
    if (events.length === 0) {
      throw new ThreadNotFoundError(`Thread ${threadId} has no event history`);
    }
    return events;
  }

  verifyThreadIntegrity(threadId) {
    assertId("threadId", threadId);
    return this.#store.verifyThreadIntegrity(threadId);
  }

  recordRequestAppraisal(threadId, request) {
    assertId("threadId", threadId);
    assertPlainObject("private request submission", request);
    assertExactKeys("private request submission", request, [
      "request", "selection", "policy", "occurredAt", "causationId", "correlationId",
    ]);
    assertNonEmpty("private request occurredAt", request.occurredAt);
    assertId("private request causationId", request.causationId);
    const correlationId = request.correlationId ?? request.causationId;
    assertId("private request correlationId", correlationId);
    const normalizedRequest = normalizeActivationRequest(request.request);
    const normalizedSelection = normalizeContextSelection(request.selection ?? {});
    const policy = request.policy ?? DEFAULT_DIGNITY_POLICY;
    const getTrace = this.#requirePrivateStoreMethod("getPrivateRequestTrace");
    try {
      const existing = getTrace(threadId, normalizedRequest.requestId);
      if (
        canonicalJson(existing.request) === canonicalJson(normalizedRequest) &&
        retrySelectionMatches(normalizedSelection, existing.appraisal) &&
        canonicalJson(existing.appraisal.appraisalPolicy) === canonicalJson(policy) &&
        existing.occurredAt === request.occurredAt &&
        existing.causationId === request.causationId &&
        existing.correlationId === correlationId
      ) {
        return { trace: existing, idempotent: true };
      }
      throw new PrivateRequestConflictError(
        `Private request ${normalizedRequest.requestId} already exists with different content`,
      );
    } catch (error) {
      if (!(error instanceof PrivateRequestNotFoundError)) throw error;
    }

    const thread = this.#store.getThread(threadId);
    if (thread.status !== "frozen" && thread.status !== "dormant") {
      throw new LifecycleCommandError(
        `Request appraisal cannot act on Thread ${thread.threadId} while status is ${thread.status}`,
      );
    }
    const appraisal = prepareRequestAppraisal(
      thread,
      normalizedRequest,
      normalizedSelection,
      policy,
    );
    return this.#requirePrivateStoreMethod("recordRequestAppraisal")({
      threadId,
      request: normalizedRequest,
      appraisal,
      occurredAt: request.occurredAt,
      causationId: request.causationId,
      correlationId,
    });
  }

  recordPrivateStance(threadId, requestId, request) {
    assertId("threadId", threadId);
    assertId("requestId", requestId);
    assertPlainObject("private stance submission", request);
    assertExactKeys("private stance submission", request, [
      "assessment", "recordedAt", "causationId", "correlationId",
    ]);
    assertNonEmpty("private stance recordedAt", request.recordedAt);
    assertId("private stance causationId", request.causationId);
    const correlationId = request.correlationId ?? request.causationId;
    assertId("private stance correlationId", correlationId);
    const trace = this.#requirePrivateStoreMethod("getPrivateRequestTrace")(threadId, requestId);
    const stance = formPrivateParticipationStance(request.assessment);
    assertStanceMatchesTrace(trace, stance);
    return this.#requirePrivateStoreMethod("recordPrivateStance")({
      threadId,
      requestId,
      stance,
      recordedAt: request.recordedAt,
      causationId: request.causationId,
      correlationId,
    });
  }

  getPrivateRequestTrace(threadId, requestId) {
    assertId("threadId", threadId);
    assertId("requestId", requestId);
    return this.#requirePrivateStoreMethod("getPrivateRequestTrace")(threadId, requestId);
  }

  listPrivateRequestSummaries(threadId) {
    assertId("threadId", threadId);
    return this.#requirePrivateStoreMethod("listPrivateRequestTraces")(threadId).map((trace) => ({
      threadId: trace.threadId,
      requestId: trace.requestId,
      snapshotVersion: trace.snapshotVersion,
      requestFingerprint: trace.requestFingerprint,
      requester: trace.request.requester,
      objective: trace.request.objective,
      appraisalId: trace.appraisalId,
      privateStanceId: trace.privateStanceId,
      desiredAction: trace.privateStance?.desiredAction ?? null,
      dignityBand: trace.privateStance?.dignityBand ?? null,
      occurredAt: trace.occurredAt,
    }));
  }

  verifyPrivateRequestTrace(threadId, requestId) {
    assertId("threadId", threadId);
    assertId("requestId", requestId);
    return this.#requirePrivateStoreMethod("verifyPrivateRequestTrace")(threadId, requestId);
  }

  previewCommandRequest(request) {
    assertPlainObject("preview request", request);
    assertExactKeys("preview request", request, ["command"]);
    return this.previewCommand(request.command);
  }

  previewCommand(command) {
    validateCommand(command);
    const thread = this.#store.getThread(command.threadId);
    if (thread.version !== command.expectedVersion) {
      throw new StaleThreadVersionError(
        `Thread ${command.threadId} is version ${thread.version}; command expected ${command.expectedVersion}`,
      );
    }
    const digest = commandDigest(command);
    const eventId = eventIdForCommand(command, digest);
    const resultingThread = applyCommandToThread(thread, command, eventId);
    validateThreadSnapshot(resultingThread);
    const receipt = receiptFields({
      command,
      digest,
      currentStateHash: threadStateHash(thread),
      eventId,
      resultingVersion: resultingThread.version,
      resultingStateHash: threadStateHash(resultingThread),
    });
    const sequence = this.#store.listEvents(command.threadId).length + 1;
    return publicPreview(receipt, command, resultingThread, sequence);
  }

  applyPreviewedCommand(request) {
    assertPlainObject("command acceptance", request);
    assertExactKeys("command acceptance", request, ["previewId", "command"]);
    assertPreviewId(request.previewId);
    validateCommand(request.command);

    const accepted = findAcceptedEvent(
      this.#store,
      request.command.commandId,
      request.command.threadId,
    );
    const preview = accepted
      ? previewFromAcceptedEvent(request.command, accepted)
      : this.previewCommand(request.command);

    if (preview.previewId !== request.previewId) {
      throw new PreviewMismatchError(
        `Preview ${request.previewId} does not match the current command and Thread state`,
      );
    }
    const result = this.#store.applyCommand(request.command);
    if (
      result.thread?.threadId !== preview.threadId ||
      result.thread?.version !== preview.proposedResultingVersion ||
      threadStateHash(result.thread) !== preview.proposedStateHash ||
      result.event?.eventId !== preview.proposedEventId ||
      result.event?.commandDigest !== preview.commandDigest ||
      result.event?.stateHash !== preview.proposedStateHash
    ) {
      throw new IntegrityError(
        `Accepted command ${request.command.commandId} did not produce its previewed result`,
      );
    }
    return result;
  }

  repairThreadProjection(threadId) {
    assertId("threadId", threadId);
    return this.#store.repairThreadProjection(threadId);
  }
}

export function assertRouteThread(threadId, command) {
  assertId("threadId", threadId);
  validateCommand(command);
  if (command.threadId !== threadId) {
    throw new RouteThreadMismatchError(
      `Route Thread ${threadId} does not match command Thread ${command.threadId}`,
    );
  }
}
