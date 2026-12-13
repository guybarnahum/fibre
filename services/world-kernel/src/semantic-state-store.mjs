// Role in Fibre: Durable store for Thread-authored semantic states (mood,
// orientation, ongoing concerns) updated by interoception and reflection.
import {
  IntegrityError,
  assertId,
  assertIsoTimestamp,
  assertNonEmpty,
  canonicalJson,
} from "./persistence-common.mjs";
import {
  migrateDatabase,
  translateStorageError,
} from "./persistence-sqlite.mjs";
import { openWorldStateDatabase,worldSchemaReady } from "./world-state-storage.mjs";
import {
  sameSemanticStateSlot,
  semanticStateDigest,
  semanticStateIdFor,
  validateSemanticDimension,
  normalizeSemanticStateRecord,
} from "./semantic-state.mjs";
import { createSemanticStateTables } from "./semantic-state-schema.mjs";

function parseJson(name, text) {
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new IntegrityError(`${name} is not valid JSON: ${error.message}`);
  }
}

function rowToState(row,trusted=false) {
  const record = normalizeSemanticStateRecord({
    stateId: row.state_id,
    threadId: row.thread_id,
    domain: row.domain,
    dimension: row.dimension,
    target: row.target_json === null ? null : parseJson(`semantic state ${row.state_id} target`, row.target_json),
    state: row.state_text,
    evidenceReferences: parseJson(`semantic state ${row.state_id} evidence`, row.evidence_refs_json),
    asOf: row.as_of,
    supersedes: row.supersedes_state_id,
    provenance: parseJson(`semantic state ${row.state_id} provenance`, row.provenance_json),
    visibility: row.visibility,
    staleness: row.staleness,
  });
  if (!trusted&&semanticStateDigest(record) !== row.state_digest) {
    throw new IntegrityError(`semantic state ${record.stateId} digest failed`);
  }
  return record;
}

export class SemanticStateStore {
  #database;

  constructor(storage,{readOnly=false}={}) {
    this.#database = openWorldStateDatabase(storage, {readOnly,storeName:"SemanticStateStore"});
    try {
      if (!storage.schemaReady) {
        if(!readOnly){
          migrateDatabase(this.#database);
          createSemanticStateTables(this.#database);
        }
      }
    } catch (error) {
      this.#database.close();
      throw error;
    }
  }

  close() {
    this.#database.close();
  }

  registerDimension(definition, { registeredBy = "fibre", registeredAt = new Date().toISOString() } = {}) {
    const normalized = validateSemanticDimension(definition);
    assertNonEmpty("registeredBy", registeredBy);
    assertIsoTimestamp("registeredAt", registeredAt);
    try {
      return this.#database.transaction(() => {
        const existing = this.#database.prepare(`
          SELECT domain,dimension,semantics,behavioral_relevance
          FROM semantic_state_dimensions WHERE domain=? AND dimension=?
        `).get(normalized.domain, normalized.dimension);
        if (existing !== undefined) {
          if (
            existing.semantics !== normalized.semantics ||
            existing.behavioral_relevance !== normalized.behavioralRelevance
          ) {
            throw new IntegrityError(
              `semantic dimension ${normalized.domain}:${normalized.dimension} already exists with different semantics`,
            );
          }
          return { definition: normalized, created: false };
        }
        this.#database.prepare(`
          INSERT INTO semantic_state_dimensions(
            domain,dimension,semantics,behavioral_relevance,registered_by,registered_at
          ) VALUES (?,?,?,?,?,?)
        `).run(
          normalized.domain,
          normalized.dimension,
          normalized.semantics,
          normalized.behavioralRelevance,
          registeredBy,
          registeredAt,
        );
        return { definition: normalized, created: true };
      });
    } catch (error) {
      throw translateStorageError(error);
    }
  }

  listDimensions() {
    return this.#database.prepare(`
      SELECT domain,dimension,semantics,behavioral_relevance
      FROM semantic_state_dimensions ORDER BY domain,dimension
    `).all().map((row) => ({
      domain: row.domain,
      dimension: row.dimension,
      semantics: row.semantics,
      behavioralRelevance: row.behavioral_relevance,
    }));
  }

  getState(stateId, { required = true } = {}) {
    assertId("stateId", stateId);
    const row = this.#database.prepare(`
      SELECT state_id,thread_id,domain,dimension,target_json,state_text,evidence_refs_json,
        as_of,supersedes_state_id,provenance_json,visibility,staleness,state_digest
      FROM semantic_state_records WHERE state_id=?
    `).get(stateId);
    if (row === undefined) {
      if (!required) return null;
      throw new IntegrityError(`semantic state ${stateId} was not found`);
    }
    return rowToState(row,worldSchemaReady(this.#database));
  }

  listStateHistory(threadId) {
    assertId("threadId", threadId);
    // Pass `trusted = false` explicitly: `.map(rowToState)` passes array index 1, 2, ...
    // as truthy `trusted`, silently bypassing digest verification on row 2+.
    return this.#database.prepare(`
      SELECT state_id,thread_id,domain,dimension,target_json,state_text,evidence_refs_json,
        as_of,supersedes_state_id,provenance_json,visibility,staleness,state_digest
      FROM semantic_state_records WHERE thread_id=? ORDER BY as_of,state_id
    `).all(threadId).map((row) => rowToState(row, false));
  }

  listCurrentState(threadId) {
    assertId("threadId", threadId);
    // One indexed head per current semantic slot; never scan lived history.
    return this.#database.prepare(`
      SELECT r.state_id,r.thread_id,r.domain,r.dimension,r.target_json,r.state_text,
        r.evidence_refs_json,r.as_of,r.supersedes_state_id,r.provenance_json,
        r.visibility,r.staleness,r.state_digest,
        h.state_digest AS current_head_digest,h.as_of AS current_head_as_of
      FROM semantic_state_current_heads h
      JOIN semantic_state_records r ON r.state_id=h.state_id
      WHERE h.thread_id=?
      ORDER BY r.domain,r.dimension,r.as_of,r.state_id
    `).all(threadId).map(row=>{
      const state=rowToState(row,worldSchemaReady(this.#database));
      if(row.current_head_digest!==row.state_digest||row.current_head_as_of!==row.as_of)
        throw new IntegrityError(`semantic state ${state.stateId} current-head witness mismatch`);
      return state;
    });
  }

  recordState(candidate) {
    const prepared = structuredClone(candidate);
    if (prepared.stateId === undefined) prepared.stateId = semanticStateIdFor(prepared);
    const record = normalizeSemanticStateRecord(prepared);
    const dimension = this.#database.prepare(`
      SELECT semantics FROM semantic_state_dimensions WHERE domain=? AND dimension=?
    `).get(record.domain, record.dimension);
    if (dimension === undefined) {
      throw new TypeError(
        `semantic dimension ${record.domain}:${record.dimension} must be registered before persistence`,
      );
    }
    const existing = this.getState(record.stateId, { required: false });
    if (existing !== null) {
      if (canonicalJson(existing) === canonicalJson(record)) {
        return { state: existing, created: false };
      }
      throw new IntegrityError(`semantic state ID ${record.stateId} already exists with different content`);
    }

    let superseded = null;
    if (record.supersedes !== null) {
      superseded = this.getState(record.supersedes);
      if (!sameSemanticStateSlot(superseded, record)) {
        throw new TypeError("semantic state may only supersede the same Thread/domain/dimension/target slot");
      }
      const alreadySuperseded = this.#database.prepare(
        "SELECT state_id FROM semantic_state_records WHERE supersedes_state_id=?",
      ).get(record.supersedes);
      if (alreadySuperseded !== undefined) {
        throw new IntegrityError(`semantic state ${record.supersedes} was already superseded`);
      }
    }

    try {
      this.#database.transaction(() => {
        this.#database.prepare(`
          INSERT INTO semantic_state_records(
            state_id,thread_id,domain,dimension,target_json,state_text,evidence_refs_json,
            as_of,supersedes_state_id,provenance_json,visibility,staleness,state_digest
          ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)
        `).run(
          record.stateId,
          record.threadId,
          record.domain,
          record.dimension,
          record.target === null ? null : canonicalJson(record.target),
          record.state,
          canonicalJson(record.evidenceReferences),
          record.asOf,
          record.supersedes,
          canonicalJson(record.provenance),
          record.visibility,
          record.staleness,
          semanticStateDigest(record),
        );
      });
    } catch (error) {
      throw translateStorageError(error);
    }
    return { state: this.getState(record.stateId), created: true };
  }
}

export function openSemanticStateStore(storage) {
  return new SemanticStateStore(storage);
}

export function openSemanticStateInspectionStore(storage){
  return new SemanticStateStore(storage,{readOnly:true});
}
