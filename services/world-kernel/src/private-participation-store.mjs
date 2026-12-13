// Role in Fibre: World Kernel persistence operations for M1-M3 private participation traces
// (`activation_requests`, `request_appraisals`, `private_participation_stances`),
// extracted from `WorldStore` (`persistence.mjs`).
//
// Invariants enforced here:
// - Every stored request, appraisal capsule, and private participation stance is verified
//   against its canonical SHA-256 digest and the exact Thread snapshot version it cites.
// - Re-submitting an identical request appraisal or private stance is idempotent; conflicting
//   content raises `PrivateRequestConflictError` or `PrivateStanceConflictError`.
// - Private stance recording never silently mutates the underlying request or appraisal.
import { randomBytes } from "node:crypto";
import {
  IntegrityError,
  PrivateRequestConflictError,
  PrivateRequestNotFoundError,
  PrivateStanceConflictError,
  StaleAppraisalError,
  ThreadNotFoundError,
  assertExactKeys,
  assertId,
  assertIsoTimestamp,
  assertPlainObject,
  canonicalJson,
  threadStateHash,
} from "./persistence-common.mjs";
import { parseJson } from "./persistence-domain.mjs";
import {
  appraisalDigest,
  assertCapsuleMatchesThread,
  assertStanceMatchesTrace,
  assertStoredDigest,
  requestFingerprint,
  requestRecordDigest,
  stanceDigest,
  validateActivationRequest,
} from "./private-participation.mjs";
import { translateStorageError } from "./persistence-sqlite.mjs";

const APPRAISAL_ID_PATTERN = /^app_[0-9a-f]{64}$/;
const STANCE_ID_PATTERN = /^pst_[0-9a-f]{64}$/;

function newPrivateRecordId(prefix) {
  return `${prefix}_${randomBytes(32).toString("hex")}`;
}

function privateRequestRow(database, threadId, requestId) {
  return database
    .prepare(`
      SELECT
        r.thread_id, r.request_id, r.snapshot_version, r.thread_state_hash,
        r.request_fingerprint, r.request_json, r.record_digest,
        r.occurred_at AS request_occurred_at,
        r.causation_id AS request_causation_id,
        r.correlation_id AS request_correlation_id,
        a.appraisal_id, a.policy_id, a.policy_version,
        a.capsule_json, a.capsule_digest,
        a.occurred_at AS appraisal_occurred_at,
        a.causation_id AS appraisal_causation_id,
        a.correlation_id AS appraisal_correlation_id,
        s.stance_id, s.thread_state_hash AS stance_thread_state_hash,
        s.stance_json, s.stance_digest,
        s.recorded_at AS stance_recorded_at,
        s.causation_id AS stance_causation_id,
        s.correlation_id AS stance_correlation_id
      FROM activation_requests r
      JOIN request_appraisals a
        ON a.thread_id = r.thread_id AND a.request_id = r.request_id
      LEFT JOIN private_participation_stances s
        ON s.appraisal_id = a.appraisal_id
      WHERE r.thread_id = ? AND r.request_id = ?
    `)
    .get(threadId, requestId);
}

function privateTraceFromRow(row, threadAtVersion) {
  if (row === undefined) return null;
  try {
    const request = parseJson(`request ${row.request_id}`, row.request_json);
    const appraisal = parseJson(`appraisal ${row.appraisal_id}`, row.capsule_json);
    validateActivationRequest(request);
    assertId("stored request threadId", row.thread_id);
    assertId("stored request requestId", row.request_id);
    if (!APPRAISAL_ID_PATTERN.test(row.appraisal_id)) {
      throw new IntegrityError("stored appraisal appraisalId is invalid");
    }
    assertIsoTimestamp("stored request occurredAt", row.request_occurred_at);
    assertIsoTimestamp("stored appraisal occurredAt", row.appraisal_occurred_at);
    assertId("stored request causationId", row.request_causation_id);
    assertId("stored request correlationId", row.request_correlation_id);
    assertId("stored appraisal causationId", row.appraisal_causation_id);
    assertId("stored appraisal correlationId", row.appraisal_correlation_id);
    assertStoredDigest("stored request threadStateHash", row.thread_state_hash);
    assertStoredDigest("stored request fingerprint", row.request_fingerprint);
    assertStoredDigest("stored request recordDigest", row.record_digest);
    assertStoredDigest("stored appraisal digest", row.capsule_digest);

    const snapshotVersion = Number(row.snapshot_version);
    if (!Number.isSafeInteger(snapshotVersion) || snapshotVersion < 1) {
      throw new IntegrityError("stored private request snapshot version is invalid");
    }
    const snapshot = threadAtVersion(row.thread_id, snapshotVersion);
    if (threadStateHash(snapshot) !== row.thread_state_hash) {
      throw new IntegrityError(`private request ${row.request_id} Thread witness failed`);
    }
    if (request.requestId !== row.request_id || requestFingerprint(request) !== row.request_fingerprint) {
      throw new IntegrityError(`private request ${row.request_id} fingerprint failed`);
    }
    const expectedRequestDigest = requestRecordDigest({
      threadId: row.thread_id,
      snapshotVersion,
      threadStateHash: row.thread_state_hash,
      request,
      requestFingerprint: row.request_fingerprint,
      occurredAt: row.request_occurred_at,
      causationId: row.request_causation_id,
      correlationId: row.request_correlation_id,
    });
    if (expectedRequestDigest !== row.record_digest) {
      throw new IntegrityError(`private request ${row.request_id} record digest failed`);
    }
    assertCapsuleMatchesThread(snapshot, request, appraisal);
    if (
      appraisalDigest(appraisal) !== row.capsule_digest ||
      appraisal.appraisalPolicy.id !== row.policy_id ||
      appraisal.appraisalPolicy.version !== row.policy_version ||
      row.appraisal_occurred_at !== row.request_occurred_at ||
      row.appraisal_causation_id !== row.request_causation_id ||
      row.appraisal_correlation_id !== row.request_correlation_id
    ) {
      throw new IntegrityError(`private request ${row.request_id} appraisal witness failed`);
    }

    const trace = {
      threadId: row.thread_id,
      requestId: row.request_id,
      snapshotVersion,
      threadStateHash: row.thread_state_hash,
      requestFingerprint: row.request_fingerprint,
      request,
      requestRecordDigest: row.record_digest,
      occurredAt: row.request_occurred_at,
      causationId: row.request_causation_id,
      correlationId: row.request_correlation_id,
      appraisalId: row.appraisal_id,
      appraisal,
      appraisalDigest: row.capsule_digest,
      privateStanceId: null,
      privateStanceThreadStateHash: null,
      privateStance: null,
      privateStanceDigest: null,
      privateStanceRecordedAt: null,
      privateStanceCausationId: null,
      privateStanceCorrelationId: null,
    };

    if (row.stance_id !== null) {
      const stance = parseJson(`private stance ${row.stance_id}`, row.stance_json);
      if (!STANCE_ID_PATTERN.test(row.stance_id)) {
        throw new IntegrityError("stored private stance stanceId is invalid");
      }
      assertIsoTimestamp("stored private stance recordedAt", row.stance_recorded_at);
      assertId("stored private stance causationId", row.stance_causation_id);
      assertId("stored private stance correlationId", row.stance_correlation_id);
      assertStoredDigest("stored private stance threadStateHash", row.stance_thread_state_hash);
      assertStoredDigest("stored private stance digest", row.stance_digest);
      if (row.stance_thread_state_hash !== row.thread_state_hash) {
        throw new IntegrityError(`private stance ${row.stance_id} Thread witness failed`);
      }
      assertStanceMatchesTrace(trace, stance);
      if (stanceDigest(stance) !== row.stance_digest) {
        throw new IntegrityError(`private stance ${row.stance_id} digest failed`);
      }
      trace.privateStanceId = row.stance_id;
      trace.privateStanceThreadStateHash = row.stance_thread_state_hash;
      trace.privateStance = stance;
      trace.privateStanceDigest = row.stance_digest;
      trace.privateStanceRecordedAt = row.stance_recorded_at;
      trace.privateStanceCausationId = row.stance_causation_id;
      trace.privateStanceCorrelationId = row.stance_correlation_id;
    }
    return trace;
  } catch (error) {
    if (error instanceof IntegrityError) throw error;
    throw new IntegrityError(
      `Stored private request ${row.request_id ?? "<unknown>"} is invalid: ${error.message}`,
    );
  }
}

function idempotentAppraisalResult(record, existing) {
  const candidateRequestDigest = requestRecordDigest({
    threadId: record.threadId,
    snapshotVersion: record.appraisal.snapshotVersion,
    threadStateHash: existing.threadStateHash,
    request: record.request,
    requestFingerprint: requestFingerprint(record.request),
    occurredAt: record.occurredAt,
    causationId: record.causationId,
    correlationId: record.correlationId,
  });
  if (
    candidateRequestDigest === existing.requestRecordDigest &&
    appraisalDigest(record.appraisal) === existing.appraisalDigest
  ) {
    return { trace: existing, idempotent: true };
  }
  throw new PrivateRequestConflictError(
    `Private request ${record.request.requestId} already exists with different content`,
  );
}

function idempotentStanceResult(record, trace, stanceDigestValue) {
  if (
    trace.privateStanceDigest === stanceDigestValue &&
    trace.privateStanceRecordedAt === record.recordedAt &&
    trace.privateStanceCausationId === record.causationId &&
    trace.privateStanceCorrelationId === record.correlationId
  ) {
    return { trace, idempotent: true };
  }
  throw new PrivateStanceConflictError(
    `Private stance for request ${record.requestId} was already recorded with different content`,
  );
}

export function getPrivateRequestTrace(ctx, threadId, requestId, { required = true } = {}) {
  assertId("threadId", threadId);
  assertId("requestId", requestId);
  const trace = privateTraceFromRow(privateRequestRow(ctx.database, threadId, requestId), ctx.threadAtVersion);
  if (trace === null && required) {
    throw new PrivateRequestNotFoundError(
      `Private request ${requestId} was not found for Thread ${threadId}`,
    );
  }
  return trace;
}

export function listPrivateRequestTraces(ctx, threadId) {
  assertId("threadId", threadId);
  const rows = ctx.database
    .prepare("SELECT request_id FROM activation_requests WHERE thread_id = ? ORDER BY occurred_at, request_id")
    .all(threadId);
  if (rows.length === 0) {
    if (ctx.getThread(threadId, { required: false }) === null) {
      throw new ThreadNotFoundError(`Thread ${threadId} was not found`);
    }
    return [];
  }
  return rows.map((row) => getPrivateRequestTrace(ctx, threadId, row.request_id));
}

export function recordRequestAppraisal(ctx, record) {
  assertPlainObject("private request record", record);
  assertExactKeys("private request record", record, [
    "threadId", "request", "appraisal", "occurredAt", "causationId", "correlationId",
  ]);
  assertId("private request threadId", record.threadId);
  validateActivationRequest(record.request);
  assertPlainObject("private request appraisal", record.appraisal);
  assertIsoTimestamp("private request occurredAt", record.occurredAt);
  assertId("private request causationId", record.causationId);
  assertId("private request correlationId", record.correlationId);
  if (record.request.requestId !== record.appraisal.requestId) {
    throw new TypeError("request and appraisal request IDs differ");
  }

  const existing = getPrivateRequestTrace(ctx, record.threadId, record.request.requestId, { required: false });
  if (existing !== null) {
    return idempotentAppraisalResult(record, existing);
  }

  try {
    const transactionResult = ctx.database.transaction(() => {
      const raced = privateRequestRow(ctx.database, record.threadId, record.request.requestId);
      if (raced !== undefined) {
        return idempotentAppraisalResult(record, privateTraceFromRow(raced, ctx.threadAtVersion));
      }
      const thread = ctx.getThread(record.threadId);
      if (thread.version !== record.appraisal.snapshotVersion) {
        throw new StaleAppraisalError(
          `Thread ${record.threadId} is version ${thread.version}; appraisal used ${record.appraisal.snapshotVersion}`,
        );
      }
      assertCapsuleMatchesThread(thread, record.request, record.appraisal);
      const fingerprint = requestFingerprint(record.request);
      const stateHash = threadStateHash(thread);
      const requestDigestValue = requestRecordDigest({
        threadId: record.threadId,
        snapshotVersion: thread.version,
        threadStateHash: stateHash,
        request: record.request,
        requestFingerprint: fingerprint,
        occurredAt: record.occurredAt,
        causationId: record.causationId,
        correlationId: record.correlationId,
      });
      const appraisalIdValue = newPrivateRecordId("app");
      const appraisalDigestValue = appraisalDigest(record.appraisal);

      ctx.database.prepare(`
        INSERT INTO activation_requests (
          thread_id, request_id, snapshot_version, thread_state_hash,
          request_fingerprint, request_json, record_digest, occurred_at,
          causation_id, correlation_id
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        record.threadId,
        record.request.requestId,
        thread.version,
        stateHash,
        fingerprint,
        canonicalJson(record.request),
        requestDigestValue,
        record.occurredAt,
        record.causationId,
        record.correlationId,
      );
      ctx.database.prepare(`
        INSERT INTO request_appraisals (
          appraisal_id, thread_id, request_id, snapshot_version, thread_state_hash,
          request_fingerprint, policy_id, policy_version, capsule_json,
          capsule_digest, occurred_at, causation_id, correlation_id
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        appraisalIdValue,
        record.threadId,
        record.request.requestId,
        thread.version,
        stateHash,
        fingerprint,
        record.appraisal.appraisalPolicy.id,
        record.appraisal.appraisalPolicy.version,
        canonicalJson(record.appraisal),
        appraisalDigestValue,
        record.occurredAt,
        record.causationId,
        record.correlationId,
      );
    });
    if (transactionResult !== undefined) return transactionResult;
  } catch (error) {
    throw translateStorageError(error);
  }
  return {
    trace: getPrivateRequestTrace(ctx, record.threadId, record.request.requestId),
    idempotent: false,
  };
}

export function recordPrivateStance(ctx, record) {
  assertPlainObject("private stance record", record);
  assertExactKeys("private stance record", record, [
    "threadId", "requestId", "stance", "recordedAt", "causationId", "correlationId",
  ]);
  assertId("private stance threadId", record.threadId);
  assertId("private stance requestId", record.requestId);
  assertIsoTimestamp("private stance recordedAt", record.recordedAt);
  assertId("private stance causationId", record.causationId);
  assertId("private stance correlationId", record.correlationId);

  let trace = getPrivateRequestTrace(ctx, record.threadId, record.requestId);
  assertStanceMatchesTrace(trace, record.stance);
  const stanceDigestValue = stanceDigest(record.stance);
  if (trace.privateStance !== null) {
    return idempotentStanceResult(record, trace, stanceDigestValue);
  }

  try {
    const transactionResult = ctx.database.transaction(() => {
      trace = getPrivateRequestTrace(ctx, record.threadId, record.requestId);
      if (trace.privateStance !== null) {
        return idempotentStanceResult(record, trace, stanceDigestValue);
      }
      assertStanceMatchesTrace(trace, record.stance);
      const stanceIdValue = newPrivateRecordId("pst");
      ctx.database.prepare(`
        INSERT INTO private_participation_stances (
          stance_id, appraisal_id, thread_id, request_id, snapshot_version,
          thread_state_hash, request_fingerprint, policy_id, policy_version,
          stance_json, stance_digest, recorded_at, causation_id, correlation_id
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        stanceIdValue,
        trace.appraisalId,
        record.threadId,
        record.requestId,
        trace.snapshotVersion,
        trace.threadStateHash,
        trace.requestFingerprint,
        record.stance.policy.id,
        record.stance.policy.version,
        canonicalJson(record.stance),
        stanceDigestValue,
        record.recordedAt,
        record.causationId,
        record.correlationId,
      );
    });
    if (transactionResult !== undefined) return transactionResult;
  } catch (error) {
    throw translateStorageError(error);
  }
  return {
    trace: getPrivateRequestTrace(ctx, record.threadId, record.requestId),
    idempotent: false,
  };
}

export function verifyPrivateRequestTrace(ctx, threadId, requestId) {
  const trace = getPrivateRequestTrace(ctx, threadId, requestId);
  return {
    threadId: trace.threadId,
    requestId: trace.requestId,
    snapshotVersion: trace.snapshotVersion,
    threadStateHash: trace.threadStateHash,
    requestFingerprint: trace.requestFingerprint,
    requestRecordDigest: trace.requestRecordDigest,
    appraisalId: trace.appraisalId,
    appraisalDigest: trace.appraisalDigest,
    privateStanceId: trace.privateStanceId,
    privateStanceThreadStateHash: trace.privateStanceThreadStateHash,
    privateStanceDigest: trace.privateStanceDigest,
    hasPrivateStance: trace.privateStance !== null,
  };
}
