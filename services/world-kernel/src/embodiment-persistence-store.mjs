// Role in Fibre: Durable Thread Embodiment persistence & rights-authority store.
// Verifies rights authorities and lineage chains on write and audit, with a
// trusted-runtime fast path for listCurrent on installed Worlds (K5).
//
// Where this sits in Fibre:
//   Layer 1 (Identity, Rights & Visual Embodiment). Owns append-only
//   `embodiment_rights_authorities`, `embodiment_records`, and hash-chained
//   `embodiment_lineage_heads`, plus the current-head projection table.
//
// Key invariants:
//   - `history()` MUST verify every revision (`parseRow(row, false)`), never
//     skipping revision 2+ integrity checks.
//   - Human-derived embodiments cannot switch human source identity, drop prior
//     evidence/permissions, or widen visibility without new rights authority.
//   - Revision timestamps are monotonically non-decreasing (`recordedAt >= prior.recordedAt`).
import { IntegrityError, canonicalJson, sha256 } from "./persistence-common.mjs";
import { migrateDatabase, translateStorageError } from "./persistence-sqlite.mjs";
import { openWorldStateDatabase,worldSchemaReady } from "./world-state-storage.mjs";
import { normalizeEmbodimentRepresentation } from "./embodiment-domain.mjs";
import { normalizeEmbodimentRightsAuthority } from "./embodiment-rights-domain.mjs";
import { createEmbodimentTables } from "./embodiment-schema.mjs";
import { embodimentContentDigest, embodimentHeadDigest } from "./embodiment-integrity.mjs";

export class EmbodimentConflictError extends Error {}
export class EmbodimentNotFoundError extends Error {}

const VISIBILITY_RANK = Object.freeze({ private: 0, restricted: 1, public: 2 });

// ---------------------------------------------------------------------------
// Row Integrity Verification & Lineage Slot Helpers
// ---------------------------------------------------------------------------

function rightsDigest(record) {
  return `sha256:${sha256(canonicalJson({ kind: "embodiment_rights_authority", record }))}`;
}

function sameSlot(a, b) {
  return a.embodimentId === b.embodimentId &&
    a.threadId === b.threadId &&
    a.kind === b.kind &&
    a.representationKind === b.representationKind &&
    a.truthStatus === b.truthStatus &&
    a.rightsBasis === b.rightsBasis;
}

function isSuperset(next, prior) {
  const set = new Set(next);
  return prior.every((item) => set.has(item));
}

function parseRow(row,trusted=false) {
  let raw;
  try { raw = JSON.parse(row.record_json); }
  catch (error) { throw new IntegrityError(`embodiment ${row.embodiment_id} invalid JSON: ${error.message}`); }
  if(trusted)return raw;
  const record = normalizeEmbodimentRepresentation(raw);
  const checks = [
    [row.embodiment_id, record.embodimentId, "embodiment ID"],
    [Number(row.revision), record.revision, "revision"],
    [row.thread_id, record.threadId, "Thread"],
    [row.kind, record.kind, "kind"],
    [row.representation_kind, record.representationKind, "representation kind"],
    [row.truth_status, record.truthStatus, "truth status"],
    [row.rights_basis, record.rightsBasis, "rights basis"],
    [row.visibility, record.visibility, "visibility"],
    [row.status, record.status, "status"],
    [row.recorded_at, record.recordedAt, "recordedAt"],
    [row.supersedes_revision, record.supersedesRevision ?? null, "supersedes revision"],
    [row.specification_digest, record.specificationDigest, "specification digest"],
    [row.asset_sha256, record.asset?.sha256 ?? null, "asset hash"],
  ];
  for (const [actual, expected, field] of checks) {
    if (actual !== expected) throw new IntegrityError(`embodiment ${record.embodimentId} ${field} column mismatch`);
  }
  if (row.record_json !== canonicalJson(record)) {
    throw new IntegrityError(`embodiment ${record.embodimentId} is not canonical JSON`);
  }
  if (row.record_digest !== embodimentContentDigest(record)) {
    throw new IntegrityError(`embodiment ${record.embodimentId} content digest mismatch`);
  }
  return record;
}

// ---------------------------------------------------------------------------
// EmbodimentStore (Rights Authorities, Lineage Verification & Current Heads)
// ---------------------------------------------------------------------------

export class EmbodimentStore {
  #db;
  #readOnly;

  constructor(storage, { readOnly = false } = {}) {
    this.#readOnly = readOnly;
    this.#db = openWorldStateDatabase(storage, { readOnly, storeName: "EmbodimentPersistenceStore" });
    try {
      if (!readOnly&&!storage.schemaReady) {
        migrateDatabase(this.#db);
        this.#db.transaction(() => {
          createEmbodimentTables(this.#db);
        });
      }
    } catch (error) {
      this.#db.close();
      throw error;
    }
  }

  close() { this.#db.close(); }
  queryOnly() { return this.#readOnly; }

  #requireThread(threadId) {
    const row = this.#db.prepare("SELECT created_at FROM threads WHERE thread_id=?").get(threadId);
    if (!row) throw new EmbodimentNotFoundError(`Thread ${threadId} was not found`);
    return row;
  }

  #worldEvidenceExists(threadId, reference) {
    if (this.#db.prepare("SELECT 1 FROM thread_events WHERE thread_id=? AND event_id=?").get(threadId, reference)) return true;
    if (this.#db.prepare("SELECT 1 FROM situated_evidence_witnesses WHERE thread_id=? AND reference=?").get(threadId, reference)) return true;
    if (this.#db.prepare("SELECT 1 FROM identity_assertion_records WHERE thread_id=? AND assertion_id=?").get(threadId, reference)) return true;
    return false;
  }

  #requireWorldEvidence(threadId, references, label) {
    for (const reference of references) {
      if (!this.#worldEvidenceExists(threadId, reference)) {
        throw new EmbodimentConflictError(`${label} reference ${reference} is not durable evidence for Thread ${threadId}`);
      }
    }
  }

  #rightsAuthority(reference, record) {
    const row = this.#db.prepare(`
      SELECT record_json,record_digest FROM embodiment_rights_authorities
      WHERE authority_id=? AND thread_id=?
    `).get(reference, record.threadId);
    if (!row) {
      throw new EmbodimentConflictError(`embodiment rights authority ${reference} does not exist for Thread ${record.threadId}`);
    }
    const authority = normalizeEmbodimentRightsAuthority(JSON.parse(row.record_json));
    if (row.record_json !== canonicalJson(authority) || row.record_digest !== rightsDigest(authority)) {
      throw new IntegrityError(`embodiment rights authority ${reference} integrity mismatch`);
    }
    if (authority.authorityKind !== record.rightsBasis) {
      throw new EmbodimentConflictError(`embodiment rights authority ${reference} does not establish ${record.rightsBasis}`);
    }
    if (!authority.permittedKinds.includes(record.kind)) {
      throw new EmbodimentConflictError(`embodiment rights authority ${reference} does not permit ${record.kind}`);
    }
    return authority;
  }

  #resolveAuthorities(record) {
    return record.permissionReferences.map((reference) => this.#rightsAuthority(reference, record));
  }

  #assertVisibilityAuthorized(record, authorities) {
    if (!["explicit_consent", "public_domain_source"].includes(record.rightsBasis)) return;
    if (!authorities.some((authority) => VISIBILITY_RANK[authority.maxVisibility] >= VISIBILITY_RANK[record.visibility])) {
      throw new EmbodimentConflictError(`no embodiment rights authority permits ${record.visibility} visibility`);
    }
  }

  recordRightsAuthority(candidate) {
    if (this.#readOnly) throw new EmbodimentConflictError("read-only embodiment store cannot record rights authority");
    const authority = normalizeEmbodimentRightsAuthority(candidate);
    const thread = this.#requireThread(authority.threadId);
    if (Date.parse(authority.recordedAt) < Date.parse(thread.created_at)) {
      throw new EmbodimentConflictError("embodiment rights authority cannot predate Thread creation");
    }
    try {
      const transactionResult = this.#db.transaction(() => {
        this.#requireWorldEvidence(authority.threadId, authority.evidenceReferences, "embodiment rights evidence");
        const prior = this.#db.prepare(
          "SELECT record_json,record_digest FROM embodiment_rights_authorities WHERE authority_id=?",
        ).get(authority.authorityId);
        if (prior) {
          if (prior.record_json !== canonicalJson(authority) || prior.record_digest !== rightsDigest(authority)) {
            throw new EmbodimentConflictError(`embodiment rights authority ${authority.authorityId} already exists with different content`);
          }

          return authority;
        }
        this.#db.prepare(`
          INSERT INTO embodiment_rights_authorities(
            authority_id,thread_id,authority_kind,source_party_id,max_visibility,record_json,record_digest,recorded_at
          ) VALUES (?,?,?,?,?,?,?,?)
        `).run(
          authority.authorityId,
          authority.threadId,
          authority.authorityKind,
          authority.sourcePartyId,
          authority.maxVisibility,
          canonicalJson(authority),
          rightsDigest(authority),
          authority.recordedAt,
        );
        return authority;
      });
      return transactionResult;
    } catch (error) {
      throw translateStorageError(error);
    }
  }

  history(threadId, embodimentId, { required = true } = {}) {
    this.#requireThread(threadId);
    const rows = this.#db.prepare(`
      SELECT embodiment_id,revision,thread_id,kind,representation_kind,truth_status,rights_basis,
        visibility,status,recorded_at,supersedes_revision,specification_digest,asset_sha256,record_json,record_digest
      FROM embodiment_records WHERE thread_id=? AND embodiment_id=? ORDER BY revision
    `).all(threadId, embodimentId);
    if (rows.length === 0 && required) {
      throw new EmbodimentNotFoundError(`embodiment ${embodimentId} was not found`);
    }
    // Explicitly pass `trusted = false`: `rows.map(parseRow)` would pass array
    // indices 1, 2, ... as truthy `trusted`, silently skipping revision 2+ integrity checks.
    const records = rows.map((row) => parseRow(row, false));
    const heads = this.#db.prepare(`
      SELECT revision,thread_id,head_digest,recorded_at
      FROM embodiment_lineage_heads WHERE embodiment_id=? ORDER BY revision
    `).all(embodimentId);
    if (heads.length !== records.length) {
      throw new IntegrityError(`embodiment ${embodimentId} head chain length mismatch`);
    }
    let previousHeadDigest = null;
    for (let i = 0; i < records.length; i += 1) {
      const record = records[i];
      if (record.revision !== i + 1) {
        throw new IntegrityError(`embodiment ${embodimentId} has non-contiguous revisions`);
      }
      if (i > 0) {
        const prior = records[i - 1];
        if (record.supersedesRevision !== prior.revision) {
          throw new IntegrityError(`embodiment ${embodimentId} does not supersede its immediate predecessor`);
        }
        if (Date.parse(record.recordedAt) < Date.parse(prior.recordedAt)) {
          throw new IntegrityError(`embodiment ${embodimentId} recordedAt moves backwards`);
        }
        if (!sameSlot(records[0], record)) {
          throw new IntegrityError(`embodiment ${embodimentId} changes its truth/rights identity slot`);
        }
        if (record.representationKind === "human_source_derivative") {
          if (!isSuperset(record.sourceReferences, prior.sourceReferences)) {
            throw new IntegrityError("human-derived embodiment discarded prior source evidence");
          }
          if (!isSuperset(record.permissionReferences, prior.permissionReferences)) {
            throw new IntegrityError("human-derived embodiment discarded prior permission authority");
          }
        }
      }
      const expectedHeadDigest = embodimentHeadDigest(record, previousHeadDigest);
      const head = heads[i];
      if (
        Number(head.revision) !== record.revision ||
        head.thread_id !== record.threadId ||
        head.head_digest !== expectedHeadDigest ||
        head.recorded_at !== record.recordedAt
      ) {
        throw new IntegrityError(`embodiment ${embodimentId} head mismatch at revision ${record.revision}`);
      }
      previousHeadDigest = expectedHeadDigest;
    }
    return records;
  }

  listCurrent(threadId) {
    this.#requireThread(threadId);
    if (worldSchemaReady(this.#db)) {
      return this.#db.prepare(`
        SELECT records.embodiment_id,records.record_json
        FROM embodiment_current_heads current
        JOIN embodiment_records records
          ON records.embodiment_id=current.embodiment_id AND records.revision=current.revision
        WHERE current.thread_id=?
        ORDER BY current.embodiment_id
      `).all(threadId).map((row) => parseRow(row, true));
    }
    const projectedCount = Number(this.#db.prepare(
      "SELECT COUNT(*) AS count FROM embodiment_current_heads WHERE thread_id=?",
    ).get(threadId).count);
    const rows = this.#db.prepare(`
      SELECT
        current.embodiment_id,current.revision,current.thread_id,
        current.record_digest AS current_record_digest,
        current.head_digest AS current_head_digest,
        current.recorded_at AS current_recorded_at,
        records.kind,records.representation_kind,records.truth_status,records.rights_basis,
        records.visibility,records.status,records.recorded_at,records.supersedes_revision,
        records.specification_digest,records.asset_sha256,records.record_json,records.record_digest,
        heads.head_digest AS lineage_head_digest,
        heads.recorded_at AS lineage_recorded_at,
        previous.head_digest AS previous_head_digest
      FROM embodiment_current_heads current
      JOIN embodiment_records records
        ON records.embodiment_id=current.embodiment_id AND records.revision=current.revision
      JOIN embodiment_lineage_heads heads
        ON heads.embodiment_id=current.embodiment_id AND heads.revision=current.revision
      LEFT JOIN embodiment_lineage_heads previous
        ON previous.embodiment_id=current.embodiment_id AND previous.revision=current.revision-1
      WHERE current.thread_id=?
        AND NOT EXISTS (
          SELECT 1 FROM embodiment_lineage_heads newer
          WHERE newer.embodiment_id=current.embodiment_id AND newer.revision>current.revision
        )
      ORDER BY current.embodiment_id
    `).all(threadId);
    if (rows.length !== projectedCount) {
      throw new IntegrityError(`Thread ${threadId} embodiment current-head projection is stale`);
    }
    return rows.map((row) => {
      const record = parseRow(row, false);
      const previousHeadDigest = record.revision === 1 ? null : row.previous_head_digest;
      if (record.revision > 1 && typeof previousHeadDigest !== "string") {
        throw new IntegrityError(`embodiment ${record.embodimentId} current head has no predecessor witness`);
      }
      const contentDigest = embodimentContentDigest(record);
      const headDigest = embodimentHeadDigest(record, previousHeadDigest);
      if (
        row.current_record_digest !== contentDigest ||
        row.current_head_digest !== headDigest ||
        row.lineage_head_digest !== headDigest ||
        row.current_recorded_at !== record.recordedAt ||
        row.lineage_recorded_at !== record.recordedAt
      ) {
        throw new IntegrityError(`embodiment ${record.embodimentId} current-head witness mismatch`);
      }
      return record;
    });
  }

  record(candidate) {
    if (this.#readOnly) throw new EmbodimentConflictError("read-only embodiment store cannot write");
    const record = normalizeEmbodimentRepresentation(candidate);
    try {
      const transactionResult = this.#db.transaction(() => {
        const thread = this.#requireThread(record.threadId);
        if (Date.parse(record.recordedAt) < Date.parse(thread.created_at)) {
          throw new EmbodimentConflictError("embodiment cannot be recorded before Thread creation");
        }
        this.#requireWorldEvidence(record.threadId, record.sourceReferences, "embodiment source");
        const authorities = this.#resolveAuthorities(record);
        this.#assertVisibilityAuthorized(record, authorities);
        if (record.representationKind === "human_source_derivative") {
          const sourcePartyIds = new Set(authorities.map((authority) => authority.sourcePartyId));
          if (sourcePartyIds.size !== 1) {
            throw new EmbodimentConflictError("human-derived embodiment must resolve to one human source identity");
          }
        }

        const history = this.history(record.threadId, record.embodimentId, { required: false });
        if (history.length !== record.revision - 1) {
          throw new EmbodimentConflictError(`embodiment ${record.embodimentId} expected revision ${history.length + 1}`);
        }
        if (history.length > 0) {
          const prior = history.at(-1);
          if (Date.parse(record.recordedAt) < Date.parse(prior.recordedAt)) {
            throw new EmbodimentConflictError(`embodiment ${record.embodimentId} recordedAt cannot precede prior revision`);
          }
          if (!sameSlot(history[0], record)) {
            throw new EmbodimentConflictError(`embodiment ${record.embodimentId} cannot switch source truth or rights basis`);
          }
          if (record.representationKind === "human_source_derivative") {
            if (!isSuperset(record.sourceReferences, prior.sourceReferences)) {
              throw new EmbodimentConflictError("human-derived embodiment cannot discard prior source evidence");
            }
            if (!isSuperset(record.permissionReferences, prior.permissionReferences)) {
              throw new EmbodimentConflictError("human-derived embodiment cannot discard prior permission authority");
            }
            const priorAuthorities = this.#resolveAuthorities(prior);
            if (authorities[0].sourcePartyId !== priorAuthorities[0].sourcePartyId) {
              throw new EmbodimentConflictError("human-derived embodiment cannot change its human source identity");
            }
          }
          if (VISIBILITY_RANK[record.visibility] > VISIBILITY_RANK[prior.visibility]) {
            const newAuthorityRefs = record.permissionReferences.filter(
              (reference) => !prior.permissionReferences.includes(reference),
            );
            if (record.representationKind === "human_source_derivative") {
              if (newAuthorityRefs.length === 0) {
                throw new EmbodimentConflictError("widening human-derived embodiment visibility requires new rights authority");
              }
              const newAuthorities = newAuthorityRefs.map((reference) => this.#rightsAuthority(reference, record));
              if (!newAuthorities.some(
                (authority) => VISIBILITY_RANK[authority.maxVisibility] >= VISIBILITY_RANK[record.visibility],
              )) {
                throw new EmbodimentConflictError("new rights authority does not permit widened embodiment visibility");
              }
            }
          }
        }

        const previousHeadDigest = history.length === 0
          ? null
          : this.#db.prepare(
            "SELECT head_digest FROM embodiment_lineage_heads WHERE embodiment_id=? AND revision=?",
          ).get(record.embodimentId, record.revision - 1).head_digest;
        const contentDigest = embodimentContentDigest(record);
        const headDigest = embodimentHeadDigest(record, previousHeadDigest);
        this.#db.prepare(`
          INSERT INTO embodiment_records(
            embodiment_id,revision,thread_id,kind,representation_kind,truth_status,rights_basis,
            visibility,status,recorded_at,supersedes_revision,specification_digest,asset_sha256,record_json,record_digest
          ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
        `).run(
          record.embodimentId,
          record.revision,
          record.threadId,
          record.kind,
          record.representationKind,
          record.truthStatus,
          record.rightsBasis,
          record.visibility,
          record.status,
          record.recordedAt,
          record.supersedesRevision ?? null,
          record.specificationDigest,
          record.asset?.sha256 ?? null,
          canonicalJson(record),
          contentDigest,
        );
        this.#db.prepare(`
          INSERT INTO embodiment_lineage_heads(embodiment_id,revision,thread_id,head_digest,recorded_at)
          VALUES (?,?,?,?,?)
        `).run(record.embodimentId, record.revision, record.threadId, headDigest, record.recordedAt);
        return record;
      });
      return transactionResult;
    } catch (error) {
      throw translateStorageError(error);
    }
  }

  inspectThread(threadId) {
    return { threadId, embodiment: this.listCurrent(threadId) };
  }
}

export function openEmbodimentStore(storage) {
  return new EmbodimentStore(storage);
}

export function openEmbodimentInspectionStore(storage) {
  return new EmbodimentStore(storage, { readOnly: true });
}
