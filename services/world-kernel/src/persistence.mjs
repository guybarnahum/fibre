// Role in Fibre: World Kernel core event-sourced store (WorldStore, openWorldStore).
// Owns the append-only Thread event log (`thread_events`), the materialized head projection
// (`threads`), idempotent command witnesses (`commands`), and M1-M3 private participation traces
// (`activation_requests`, `request_appraisals`, `private_participation_stances`).
//
// Storage & audit contract:
// - Runtime reads on `schemaReady` databases trust admitted projections (`getThread` skips
//   per-read hashing/replay per docs/architecture/storage-model.md).
// - Explicit integrity audits (`verifyThreadIntegrity`, `replayThread`, `repairThreadProjection`)
//   always re-verify projection columns, command witnesses, and full event-log replay hashes.
import {
  WORLD_STORE_SCHEMA_VERSION,
  IdempotencyConflictError,
  IntegrityError,
  StaleThreadVersionError,
  ThreadAlreadyExistsError,
  ThreadNotFoundError,
  UNCOMMANDED_EVENT_TYPES,
  assertId,
  assertIsoTimestamp,
  canonicalJson,
  threadStateHash,
} from "./persistence-common.mjs";
import {
  applyCommandToThread,
  applyEventToThread,
  assertCommandLifecycle,
  commandDigest,
  eventIdForCommand,
  normalizeSeedSnapshot,
  parseJson,
  rowToEvent,
  validateCommand,
  validateStoredThread,
  validateThreadSnapshot,
} from "./persistence-domain.mjs";
import {
  getPrivateRequestTrace as readPrivateRequestTrace,
  listPrivateRequestTraces as listStoredPrivateRequestTraces,
  recordPrivateStance as writePrivateStance,
  recordRequestAppraisal as writeRequestAppraisal,
  verifyPrivateRequestTrace as auditPrivateRequestTrace,
} from "./private-participation-store.mjs";
import {
  migrateDatabase,
  translateStorageError,
} from "./persistence-sqlite.mjs";
import {
  ensureMemoryVisualCompanion,
  persistLegacySeedIdentity,
} from "./identity-schema.mjs";
import { openWorldStateDatabase, worldSchemaReady } from "./world-state-storage.mjs";

export {
  WORLD_STORE_SCHEMA_VERSION,
  MAX_COMMAND_PAYLOAD_BYTES,
  ThreadNotFoundError,
  ThreadAlreadyExistsError,
  StaleThreadVersionError,
  IdempotencyConflictError,
  LifecycleCommandError,
  IntegrityError,
  StorageBusyError,
  PrivateRequestNotFoundError,
  PrivateRequestConflictError,
  PrivateStanceConflictError,
  StaleAppraisalError,
  canonicalJson,
  sha256,
  threadStateHash,
} from "./persistence-common.mjs";

const EVENT_COLUMNS = `
  event_id, thread_id, sequence, expected_version, resulting_version,
  event_type, command_id, command_digest, payload_json, actor_json,
  occurred_at, state_hash, authorization_id, causation_id, correlation_id,
  payload_schema_version, provenance_json
`;

export class WorldStore {
  #database;

  constructor(storage) {
    this.#database = openWorldStateDatabase(storage, { storeName: "WorldStore" });
    try {
      if (!storage.schemaReady) migrateDatabase(this.#database);
    } catch (error) {
      this.#database.close();
      throw error;
    }
  }

  storageMetadata() {
    const version = Number(this.#database.prepare("PRAGMA user_version").get().user_version);
    const busyTimeout = Number(this.#database.prepare("PRAGMA busy_timeout").get().timeout);
    return { schemaVersion: version, busyTimeoutMs: busyTimeout };
  }

  close() {
    this.#database.close();
  }

  // ---------------------------------------------------------------------------
  // Thread Seeding & Head Projection Reads
  // ---------------------------------------------------------------------------

  seedThread(thread, { occurredAt = thread?.provenance?.createdAt } = {}) {
    validateThreadSnapshot(thread);
    assertIsoTimestamp("occurredAt", occurredAt);
    const normalized = normalizeSeedSnapshot(thread);
    const existing = this.getThread(normalized.threadId, { required: false });
    if (existing !== null) {
      if (threadStateHash(existing) === threadStateHash(normalized)) {
        return { thread: existing, created: false };
      }
      throw new ThreadAlreadyExistsError(
        `Thread ${normalized.threadId} already exists with different state`,
      );
    }

    const eventId = normalized.provenance.lastEventId;
    const stateJson = canonicalJson(normalized);
    const stateHash = threadStateHash(normalized);
    const payloadJson = canonicalJson({ snapshot: normalized });
    const actor = {
      entityId: normalized.provenance.createdBy,
      kind: "other",
      displayName: normalized.provenance.createdBy,
    };
    const actorJson = canonicalJson(actor);
    const provenanceJson = canonicalJson({ source: "seedThread", adapter: "sqlite-v2" });

    try {
      this.#database.transaction(() => {
        this.#database
          .prepare(`
            INSERT INTO threads (
              thread_id, version, status, state_json, state_hash,
              last_event_id, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
          `)
          .run(
            normalized.threadId,
            normalized.version,
            normalized.status,
            stateJson,
            stateHash,
            eventId,
            normalized.provenance.createdAt,
            occurredAt,
          );
        this.#database
          .prepare(`
            INSERT INTO thread_events (
              event_id, thread_id, sequence, expected_version, resulting_version,
              event_type, command_id, command_digest, payload_json, actor_json,
              occurred_at, state_hash, authorization_id, causation_id, correlation_id,
              payload_schema_version, provenance_json
            ) VALUES (?, ?, 1, 0, ?, 'THREAD_SEEDED', NULL, NULL, ?, ?, ?, ?, NULL, ?, ?, 1, ?)
          `)
          .run(
            eventId,
            normalized.threadId,
            normalized.version,
            payloadJson,
            actorJson,
            occurredAt,
            stateHash,
            eventId,
            eventId,
            provenanceJson,
          );
        persistLegacySeedIdentity(this.#database, normalized, { sourceEventId: eventId });
        for (const memoryRef of normalized.memoryRefs) {
          ensureMemoryVisualCompanion(this.#database, {
            threadId: normalized.threadId,
            memoryRef,
            recordedAt: normalized.provenance.createdAt,
            createdFrom: "legacy_memory_reference",
          });
        }
      });
    } catch (error) {
      throw translateStorageError(error);
    }
    return { thread: structuredClone(normalized), created: true };
  }

  #projectionRow(threadId, required) {
    const row = this.#database
      .prepare(`
        SELECT thread_id, version, status, state_json, state_hash, last_event_id
        FROM threads WHERE thread_id = ?
      `)
      .get(threadId);
    if (row === undefined) {
      if (!required) return null;
      throw new ThreadNotFoundError(`Thread ${threadId} was not found`);
    }
    return row;
  }

  getThread(threadId, { required = true } = {}) {
    assertId("threadId", threadId);
    const row = this.#projectionRow(threadId, required);
    if (row === null) return null;
    const thread = parseJson(`Thread ${threadId} state`, row.state_json);
    // Admitted projection checks belong to an explicit integrity audit.
    if(worldSchemaReady(this.#database))return thread;
    validateStoredThread(threadId, thread);
    if (thread.threadId !== threadId || row.thread_id !== threadId) {
      throw new IntegrityError(
        `Thread ${threadId} projection contains identity ${thread.threadId}`,
      );
    }
    const actualHash = threadStateHash(thread);
    if (actualHash !== row.state_hash) {
      throw new IntegrityError(`Thread ${threadId} projection hash does not match state`);
    }
    if (
      thread.version !== Number(row.version) ||
      thread.status !== row.status ||
      thread.provenance.lastEventId !== row.last_event_id
    ) {
      throw new IntegrityError(`Thread ${threadId} projection columns do not match state`);
    }
    const witness = this.#database
      .prepare(`
        SELECT thread_id, resulting_version, state_hash
        FROM thread_events WHERE event_id = ?
      `)
      .get(row.last_event_id);
    if (
      witness === undefined ||
      witness.thread_id !== threadId ||
      Number(witness.resulting_version) !== thread.version ||
      witness.state_hash !== row.state_hash
    ) {
      throw new IntegrityError(`Thread ${threadId} projection does not match its last event`);
    }
    return thread;
  }

  // ---------------------------------------------------------------------------
  // Append-Only Event Replay & Idempotent Command Application
  // ---------------------------------------------------------------------------

  listEvents(threadId) {
    assertId("threadId", threadId);
    return this.#database
      .prepare(`SELECT ${EVENT_COLUMNS} FROM thread_events WHERE thread_id = ? ORDER BY sequence ASC`)
      .all(threadId)
      .map(rowToEvent);
  }

  #eventAtSequence(threadId, sequence) {
    const row = this.#database
      .prepare(`SELECT ${EVENT_COLUMNS} FROM thread_events WHERE thread_id = ? AND sequence = ?`)
      .get(threadId, sequence);
    return row === undefined ? null : rowToEvent(row);
  }

  #commandRecord(threadId, commandId) {
    return this.#database
      .prepare(`
        SELECT command_digest, expected_version, resulting_version, event_id, created_at
        FROM commands WHERE thread_id = ? AND command_id = ?
      `)
      .get(threadId, commandId);
  }

  #assertCommandWitness(event) {
    if (UNCOMMANDED_EVENT_TYPES.has(event.eventType)) return;
    const record = this.#commandRecord(event.threadId, event.commandId);
    if (record === undefined) {
      throw new IntegrityError(`event ${event.eventId} has no accepted command witness`);
    }
    if (
      record.command_digest !== event.commandDigest ||
      Number(record.expected_version) !== event.expectedVersion ||
      Number(record.resulting_version) !== event.resultingVersion ||
      record.event_id !== event.eventId ||
      record.created_at !== event.occurredAt
    ) {
      throw new IntegrityError(`event ${event.eventId} disagrees with its command witness`);
    }
  }

  #replayThrough(threadId, stopSequence = null) {
    const events = stopSequence === null
      ? this.listEvents(threadId)
      : this.#database
          .prepare(`SELECT ${EVENT_COLUMNS} FROM thread_events WHERE thread_id = ? AND sequence <= ? ORDER BY sequence ASC`)
          .all(threadId, stopSequence)
          .map(rowToEvent);
    if (events.length === 0) {
      throw new ThreadNotFoundError(`Thread ${threadId} has no event history`);
    }
    let replayed = null;
    for (const [index, event] of events.entries()) {
      if (event.sequence !== index + 1) {
        throw new IntegrityError(`Thread ${threadId} event sequence has a gap`);
      }
      this.#assertCommandWitness(event);
      replayed = applyEventToThread(replayed, event);
      const hash = threadStateHash(replayed);
      if (hash !== event.stateHash) {
        throw new IntegrityError(`Event ${event.eventId} state hash failed replay`);
      }
    }
    const event = events.at(-1);
    if (stopSequence !== null && event.sequence !== stopSequence) {
      throw new IntegrityError(`Thread ${threadId} has no event at sequence ${stopSequence}`);
    }
    return { thread: replayed, event, eventCount: events.length };
  }

  #threadAtVersion(threadId, version) {
    const replayed = this.#replayThrough(threadId, version);
    if (replayed.event.resultingVersion !== version || replayed.thread.version !== version) {
      throw new IntegrityError(`Thread ${threadId} has no event for snapshot version ${version}`);
    }
    return replayed.thread;
  }

  #idempotentResult(command, digest, prior) {
    if (prior.command_digest !== digest) {
      throw new IdempotencyConflictError(
        `Command ${command.commandId} was already used with different content`,
      );
    }
    const replayed = this.#replayThrough(command.threadId, Number(prior.resulting_version));
    if (
      replayed.event.eventId !== prior.event_id ||
      replayed.event.commandId !== command.commandId ||
      replayed.event.commandDigest !== digest ||
      replayed.event.expectedVersion !== Number(prior.expected_version) ||
      replayed.event.resultingVersion !== Number(prior.resulting_version) ||
      replayed.thread.version !== Number(prior.resulting_version)
    ) {
      throw new IntegrityError(`Command ${command.commandId} cached metadata failed replay`);
    }
    return {
      thread: replayed.thread,
      event: replayed.event,
      idempotent: true,
    };
  }

  applyCommand(command) {
    validateCommand(command);
    const digest = commandDigest(command);

    const priorRead = this.#commandRecord(command.threadId, command.commandId);
    if (priorRead !== undefined) return this.#idempotentResult(command, digest, priorRead);

    try {
      const transactionResult = this.#database.transaction(() => {
        const prior = this.#commandRecord(command.threadId, command.commandId);
        if (prior !== undefined) {
          return this.#idempotentResult(command, digest, prior);
        }

        const thread = this.getThread(command.threadId);
        if (thread.version !== command.expectedVersion) {
          throw new StaleThreadVersionError(
            `Thread ${command.threadId} is version ${thread.version}; command expected ${command.expectedVersion}`,
          );
        }
        assertCommandLifecycle(thread, command);

        const lastSequenceRow = this.#database
          .prepare(
            "SELECT COALESCE(MAX(sequence), 0) AS last_sequence FROM thread_events WHERE thread_id = ?",
          )
          .get(command.threadId);
        const sequence = Number(lastSequenceRow.last_sequence) + 1;
        const eventId = eventIdForCommand(command, digest);
        const nextThread = applyCommandToThread(thread, command, eventId);
        validateThreadSnapshot(nextThread);
        const stateJson = canonicalJson(nextThread);
        const stateHash = threadStateHash(nextThread);
        const eventType = "SELF_MODEL_UPDATED";
        const payloadJson = canonicalJson(command.payload);
        const actorJson = canonicalJson(command.actor);
        const provenanceJson = canonicalJson({ source: "applyCommand", adapter: "sqlite-v2" });

        this.#database
          .prepare(`
            INSERT INTO thread_events (
              event_id, thread_id, sequence, expected_version, resulting_version,
              event_type, command_id, command_digest, payload_json, actor_json,
              occurred_at, state_hash, authorization_id, causation_id, correlation_id,
              payload_schema_version, provenance_json
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, 1, ?)
          `)
          .run(
            eventId,
            command.threadId,
            sequence,
            command.expectedVersion,
            nextThread.version,
            eventType,
            command.commandId,
            digest,
            payloadJson,
            actorJson,
            command.occurredAt,
            stateHash,
            command.commandId,
            command.commandId,
            provenanceJson,
          );

        const update = this.#database
          .prepare(`
            UPDATE threads
            SET version = ?, status = ?, state_json = ?, state_hash = ?,
                last_event_id = ?, updated_at = ?
            WHERE thread_id = ? AND version = ?
          `)
          .run(
            nextThread.version,
            nextThread.status,
            stateJson,
            stateHash,
            eventId,
            command.occurredAt,
            command.threadId,
            command.expectedVersion,
          );
        if (Number(update.changes) !== 1) {
          throw new StaleThreadVersionError(
            `Thread ${command.threadId} changed while applying command`,
          );
        }

        this.#database
          .prepare(`
            INSERT INTO commands (
              thread_id, command_id, command_digest, expected_version,
              resulting_version, event_id, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?)
          `)
          .run(
            command.threadId,
            command.commandId,
            digest,
            command.expectedVersion,
            nextThread.version,
            eventId,
            command.occurredAt,
          );

        const event = this.#eventAtSequence(command.threadId, sequence);
        if (event === null || event.eventId !== eventId) {
          throw new IntegrityError(`Command ${command.commandId} event was not persisted canonically`);
        }
        return {
          thread: nextThread,
          event,
          idempotent: false,
        };
      });
      return transactionResult;
    } catch (error) {
      throw translateStorageError(error);
    }
  }

  // ---------------------------------------------------------------------------
  // Private Participation Traces (M1-M3 Request Appraisal & Private Stance)
  // ---------------------------------------------------------------------------

  #privateParticipationContext() {
    return {
      database: this.#database,
      getThread: (threadId, options) => this.getThread(threadId, options),
      threadAtVersion: (threadId, version) => this.#threadAtVersion(threadId, version),
    };
  }

  getPrivateRequestTrace(threadId, requestId, options) {
    return readPrivateRequestTrace(this.#privateParticipationContext(), threadId, requestId, options);
  }

  listPrivateRequestTraces(threadId) {
    return listStoredPrivateRequestTraces(this.#privateParticipationContext(), threadId);
  }

  recordRequestAppraisal(record) {
    return writeRequestAppraisal(this.#privateParticipationContext(), record);
  }

  recordPrivateStance(record) {
    return writePrivateStance(this.#privateParticipationContext(), record);
  }

  verifyPrivateRequestTrace(threadId, requestId) {
    return auditPrivateRequestTrace(this.#privateParticipationContext(), threadId, requestId);
  }

  // ---------------------------------------------------------------------------
  // Full Replay, Integrity Audit & Projection Repair
  // ---------------------------------------------------------------------------

  replayThread(threadId) {
    assertId("threadId", threadId);
    const replayed = this.#replayThrough(threadId).thread;
    if (replayed.threadId !== threadId) {
      throw new IntegrityError(
        `Thread ${threadId} replay reconstructed identity ${replayed.threadId}`,
      );
    }
    return replayed;
  }

  // Explicit operator/audit check: verifies BOTH the canonical event log replay AND
  // all materialized columns in `threads` (even on `schemaReady` databases where
  // `getThread` intentionally takes the unverified runtime fast path).
  verifyThreadIntegrity(threadId) {
    assertId("threadId", threadId);
    const row = this.#projectionRow(threadId, true);
    const projected = this.getThread(threadId);
    const replay = this.#replayThrough(threadId);
    const replayed = replay.thread;
    if (projected.threadId !== threadId || row.thread_id !== threadId || replayed.threadId !== threadId) {
      throw new IntegrityError(`Thread ${threadId} identity changed during verification`);
    }
    const projectedHash = threadStateHash(projected);
    const replayedHash = threadStateHash(replayed);
    if (
      row.state_hash !== projectedHash ||
      Number(row.version) !== projected.version ||
      row.status !== projected.status ||
      row.last_event_id !== projected.provenance.lastEventId
    ) {
      throw new IntegrityError(`Thread ${threadId} projection columns disagree with projection state`);
    }
    if (canonicalJson(projected) !== canonicalJson(replayed)) {
      throw new IntegrityError(`Thread ${threadId} projection differs from replay`);
    }
    if (projectedHash !== replayedHash) {
      throw new IntegrityError(`Thread ${threadId} replay hash differs from projection`);
    }
    return {
      threadId: projected.threadId,
      version: projected.version,
      stateHash: projectedHash,
      eventCount: replay.eventCount,
    };
  }

  repairThreadProjection(threadId) {
    assertId("threadId", threadId);
    const replay = this.#replayThrough(threadId);
    const replayed = replay.thread;
    const lastEvent = replay.event;
    const stateJson = canonicalJson(replayed);
    const stateHash = threadStateHash(replayed);
    try {
      this.#database.transaction(() => {
        const result = this.#database
          .prepare(`
            UPDATE threads
            SET version = ?, status = ?, state_json = ?, state_hash = ?,
                last_event_id = ?, updated_at = ?
            WHERE thread_id = ?
          `)
          .run(
            replayed.version,
            replayed.status,
            stateJson,
            stateHash,
            lastEvent.eventId,
            lastEvent.occurredAt,
            threadId,
          );
        if (Number(result.changes) !== 1) {
          throw new ThreadNotFoundError(`Thread ${threadId} was not found`);
        }
      });
    } catch (error) {
      throw translateStorageError(error);
    }
    return {
      thread: replayed,
      stateHash,
      eventCount: replay.eventCount,
      repaired: true,
    };
  }
}

export function openWorldStore(storage) {
  return new WorldStore(storage);
}
