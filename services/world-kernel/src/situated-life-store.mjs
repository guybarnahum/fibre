
// Role in Fibre: Durable Situated Life persistence (life relations & place
// episodes). Enforces evidence/lineage verification on write and audit, with a
// trusted-runtime fast path on installed Worlds (K5 DO read-audit separation).
import {
  IntegrityError,
  canonicalJson,
} from "./persistence-common.mjs";
import {
  migrateDatabase,
  translateStorageError,
} from "./persistence-sqlite.mjs";
import { openWorldStateDatabase, worldSchemaReady } from "./world-state-storage.mjs";
import {
  normalizeLifeRelation,
  normalizePlaceEpisode,
  situatedLifeRecordIsCurrent,
} from "./situated-life-domain.mjs";
import { createSituatedLifeTables } from "./situated-life-schema.mjs";
import {
  ensureSituatedLifeDigestColumns,
  situatedRecordDigest,
} from "./situated-life-integrity.mjs";
import {
  assertAllSituatedReferencesResolve,
} from "./situated-identity-grounding.mjs";
import { appendLifeRelationRevisionInTransaction } from "./situated-life-persistence.mjs";

export class SituatedLifeConflictError extends Error {}
export class SituatedLifeNotFoundError extends Error {}

function parseRecord(name, json) {
  try {
    return JSON.parse(json);
  } catch (error) {
    throw new IntegrityError(`${name} is not valid JSON: ${error.message}`);
  }
}

function sameRelationSlot(left, right) {
  return left.relationId === right.relationId &&
    left.threadId === right.threadId &&
    left.relatedParty.partyId === right.relatedParty.partyId &&
    left.relatedParty.kind === right.relatedParty.kind &&
    left.relationKind === right.relationKind;
}

function samePlaceSlot(left, right) {
  return left.episodeId === right.episodeId &&
    left.threadId === right.threadId &&
    left.episodeKind === right.episodeKind &&
    left.place.placeId === right.place.placeId;
}

function referencesAreSuperset(previous, current) {
  const currentSet = new Set(current);
  return previous.every((reference) => currentSet.has(reference));
}

function hasNewReference(previous, current) {
  const previousSet = new Set(previous);
  return current.some((reference) => !previousSet.has(reference));
}

function visibilityRank(value) {
  return { private: 0, restricted: 1, public: 2 }[value];
}

function verifyHeadRows(database, kind, lineageId, threadId, decoded, suppliedHeads = null) {
  const heads = suppliedHeads ?? database.prepare(`
    SELECT revision,thread_id,head_digest,recorded_at
    FROM situated_life_lineage_heads
    WHERE ledger_kind=? AND lineage_id=?
    ORDER BY revision
  `).all(kind, lineageId);
  if (heads.length !== decoded.length) {
    throw new IntegrityError(`${kind} ${lineageId} head chain length mismatch`);
  }
  for (let index = 0; index < decoded.length; index += 1) {
    const head = heads[index];
    const item = decoded[index];
    if (
      Number(head.revision) !== index + 1 ||
      head.thread_id !== threadId ||
      head.head_digest !== item.digest ||
      head.recorded_at !== item.record.recordedAt
    ) {
      throw new IntegrityError(`${kind} ${lineageId} head mismatch at revision ${index + 1}`);
    }
  }
}

function relationFromRow(row, previousDigest) {
  const record = normalizeLifeRelation(
    parseRecord(`life relation ${row.relation_id}`, row.record_json),
  );
  const checks = [
    [row.relation_id, record.relationId, "relation ID"],
    [Number(row.revision), record.revision, "revision"],
    [row.thread_id, record.threadId, "Thread"],
    [row.related_party_id, record.relatedParty.partyId, "related party"],
    [row.relation_kind, record.relationKind, "relation kind"],
    [row.genetic_contribution_role, record.geneticContributionRole, "genetic contribution role"],
    [row.visibility, record.visibility, "visibility"],
    [row.provenance, record.provenance, "provenance"],
    [row.recorded_at, record.recordedAt, "recordedAt"],
    [row.supersedes_revision, record.supersedesRevision ?? null, "supersedes revision"],
  ];
  for (const [actual, expected, field] of checks) {
    if (actual !== expected) {
      throw new IntegrityError(`life relation ${record.relationId} ${field} column mismatch`);
    }
  }
  if (row.record_json !== canonicalJson(record)) {
    throw new IntegrityError(`life relation ${record.relationId} is not canonical JSON`);
  }
  const digest = situatedRecordDigest("life_relation", record, previousDigest);
  if (row.record_digest !== digest) {
    throw new IntegrityError(`life relation ${record.relationId} digest mismatch`);
  }
  return { record, digest };
}

function placeFromRow(row, previousDigest) {
  const record = normalizePlaceEpisode(
    parseRecord(`place episode ${row.episode_id}`, row.record_json),
  );
  const checks = [
    [row.episode_id, record.episodeId, "episode ID"],
    [Number(row.revision), record.revision, "revision"],
    [row.thread_id, record.threadId, "Thread"],
    [row.episode_kind, record.episodeKind, "episode kind"],
    [row.place_id, record.place.placeId, "place"],
    [row.visibility, record.visibility, "visibility"],
    [row.provenance, record.provenance, "provenance"],
    [row.recorded_at, record.recordedAt, "recordedAt"],
    [row.supersedes_revision, record.supersedesRevision ?? null, "supersedes revision"],
  ];
  for (const [actual, expected, field] of checks) {
    if (actual !== expected) {
      throw new IntegrityError(`place episode ${record.episodeId} ${field} column mismatch`);
    }
  }
  if (row.record_json !== canonicalJson(record)) {
    throw new IntegrityError(`place episode ${record.episodeId} is not canonical JSON`);
  }
  const digest = situatedRecordDigest("place_episode", record, previousDigest);
  if (row.record_digest !== digest) {
    throw new IntegrityError(`place episode ${record.episodeId} digest mismatch`);
  }
  return { record, digest };
}

function decodeLifeRelationHistory(database, threadId, relationId, rows, heads = null) {
  const decoded = [];
  let previousDigest = null;
  for (let index = 0; index < rows.length; index += 1) {
    const item = relationFromRow(rows[index], previousDigest);
    const current = item.record;
    if (current.revision !== index + 1) {
      throw new IntegrityError(`life relation ${relationId} has non-contiguous revisions`);
    }
    if (index > 0) {
      const previous = decoded[index - 1].record;
      if (current.supersedesRevision !== previous.revision) {
        throw new IntegrityError(`life relation ${relationId} does not supersede its predecessor`);
      }
      if (Date.parse(current.recordedAt) < Date.parse(previous.recordedAt)) {
        throw new IntegrityError(`life relation ${relationId} recordedAt moves backwards`);
      }
      if (!sameRelationSlot(previous, current)) {
        throw new IntegrityError(`life relation ${relationId} changes its stable identity slot`);
      }
    }
    decoded.push(item);
    previousDigest = item.digest;
  }
  verifyHeadRows(database, "life_relation", relationId, threadId, decoded, heads);
  return decoded.map((item) => item.record);
}

export class SituatedLifeStore {
  #database;
  #readOnly;

  constructor(storage, { readOnly = false } = {}) {
    this.#readOnly = readOnly;
    this.#database = openWorldStateDatabase(storage, { readOnly, storeName: "SituatedLifeStore" });
    try {
      if (!readOnly && !storage.schemaReady) {
        migrateDatabase(this.#database);
        this.#database.transaction(() => {
          createSituatedLifeTables(this.#database);
          ensureSituatedLifeDigestColumns(this.#database);
        });
      }
    } catch (error) {
      this.#database.close();
      throw error;
    }
  }

  close() { this.#database.close(); }
  queryOnly() {
    return this.#readOnly;
  }

  #requireThread(threadId) {
    const row = this.#database.prepare(
      "SELECT created_at FROM threads WHERE thread_id=?",
    ).get(threadId);
    if (row === undefined) {
      throw new SituatedLifeNotFoundError(`Thread ${threadId} was not found`);
    }
    return row;
  }

  #requireRelatedParty(record) {
    if (record.relatedParty.kind !== "thread") return;
    if (
      record.relationKind === "biological_parent" &&
      record.relatedParty.partyId === record.threadId
    ) {
      throw new SituatedLifeConflictError("a Thread cannot be its own biological parent");
    }
    const party = this.#database.prepare(
      "SELECT 1 AS present FROM threads WHERE thread_id=?",
    ).get(record.relatedParty.partyId);
    if (party === undefined) {
      throw new SituatedLifeConflictError(
        `related Thread ${record.relatedParty.partyId} does not exist`,
      );
    }
  }

  #resolvedEvidence(threadId, references, { worldSocialContact = false } = {}) {
    const resolved = assertAllSituatedReferencesResolve(
      this.#database,
      threadId,
      references,
    );
    // An admitted Encounter Story is itself a World-owned factual witness
    // for this participant's social_contact relation. Other Situated Life
    // records still require a Thread event, as before.
    if (!resolved.some((witness) =>
      witness.kind === "thread_event"
      || (worldSocialContact && witness.kind === "encounter_story"))) {
      throw new SituatedLifeConflictError(
        "situated-life records require a resolved Thread-event witness or admitted social Encounter Story",
      );
    }
    return resolved;
  }

  lifeRelationHistory(threadId, relationId, { required = true } = {}) {
    this.#requireThread(threadId);
    const rows = this.#database.prepare(`
      SELECT relation_id,revision,thread_id,related_party_id,relation_kind,
        genetic_contribution_role,visibility,provenance,recorded_at,
        supersedes_revision,record_json,record_digest
      FROM life_relation_records
      WHERE thread_id=? AND relation_id=? ORDER BY revision
    `).all(threadId, relationId);
    if (rows.length === 0) {
      if (required) {
        throw new SituatedLifeNotFoundError(`life relation ${relationId} was not found`);
      }
      return [];
    }
    return decodeLifeRelationHistory(this.#database, threadId, relationId, rows);
  }

  placeEpisodeHistory(threadId, episodeId, { required = true } = {}) {
    this.#requireThread(threadId);
    const rows = this.#database.prepare(`
      SELECT episode_id,revision,thread_id,episode_kind,place_id,visibility,
        provenance,recorded_at,supersedes_revision,record_json,record_digest
      FROM place_episode_records
      WHERE thread_id=? AND episode_id=? ORDER BY revision
    `).all(threadId, episodeId);
    if (rows.length === 0) {
      if (required) {
        throw new SituatedLifeNotFoundError(`place episode ${episodeId} was not found`);
      }
      return [];
    }
    const decoded = [];
    let previousDigest = null;
    for (let index = 0; index < rows.length; index += 1) {
      const item = placeFromRow(rows[index], previousDigest);
      const current = item.record;
      if (current.revision !== index + 1) {
        throw new IntegrityError(`place episode ${episodeId} has non-contiguous revisions`);
      }
      if (index > 0) {
        const previous = decoded[index - 1].record;
        if (current.supersedesRevision !== previous.revision) {
          throw new IntegrityError(`place episode ${episodeId} does not supersede its predecessor`);
        }
        if (Date.parse(current.recordedAt) < Date.parse(previous.recordedAt)) {
          throw new IntegrityError(`place episode ${episodeId} recordedAt moves backwards`);
        }
        if (!samePlaceSlot(previous, current)) {
          throw new IntegrityError(`place episode ${episodeId} changes its stable place slot`);
        }
      }
      decoded.push(item);
      previousDigest = item.digest;
    }
    verifyHeadRows(this.#database, "place_episode", episodeId, threadId, decoded);
    return decoded.map((item) => item.record);
  }

  listCurrentLifeRelations(threadId) {
    this.#requireThread(threadId);
    if (worldSchemaReady(this.#database)) {
      return this.#database.prepare(`
        SELECT r.record_json
        FROM situated_life_current c
        JOIN life_relation_records r
          ON r.relation_id=c.lineage_id AND r.revision=c.revision
        WHERE c.thread_id=? AND c.ledger_kind='life_relation'
        ORDER BY c.lineage_id
      `).all(threadId)
        .map((row) => parseRecord("life relation", row.record_json))
        .filter(situatedLifeRecordIsCurrent);
    }
    const rows=this.#database.prepare(`
      SELECT r.*,c.head_digest,c.recorded_at AS head_recorded_at,
        (SELECT previous.record_digest FROM life_relation_records previous
          WHERE previous.relation_id=r.relation_id AND previous.revision=r.revision-1
        ) AS previous_digest
      FROM situated_life_current c
      JOIN life_relation_records r
        ON r.relation_id=c.lineage_id AND r.revision=c.revision
      WHERE c.thread_id=? AND c.ledger_kind='life_relation'
      ORDER BY c.lineage_id
    `).all(threadId);
    return rows.map(row=>{
      const item=relationFromRow(row,row.previous_digest);
      if(item.digest!==row.head_digest
        ||item.record.recordedAt!==row.head_recorded_at){
        throw new IntegrityError("current life relation head disagrees with lived evidence");
      }
      return item.record;
    }).filter(situatedLifeRecordIsCurrent);
  }

  listCurrentPlaceEpisodes(threadId) {
    this.#requireThread(threadId);
    if (worldSchemaReady(this.#database)) {
      return this.#database.prepare(`
        SELECT r.record_json
        FROM situated_life_current c
        JOIN place_episode_records r
          ON r.episode_id=c.lineage_id AND r.revision=c.revision
        WHERE c.thread_id=? AND c.ledger_kind='place_episode'
        ORDER BY c.lineage_id
      `).all(threadId)
        .map((row) => parseRecord("place episode", row.record_json))
        .filter(situatedLifeRecordIsCurrent);
    }
    const rows=this.#database.prepare(`
      SELECT r.*,c.head_digest,c.recorded_at AS head_recorded_at,
        (SELECT previous.record_digest FROM place_episode_records previous
          WHERE previous.episode_id=r.episode_id AND previous.revision=r.revision-1
        ) AS previous_digest
      FROM situated_life_current c
      JOIN place_episode_records r
        ON r.episode_id=c.lineage_id AND r.revision=c.revision
      WHERE c.thread_id=? AND c.ledger_kind='place_episode'
      ORDER BY c.lineage_id
    `).all(threadId);
    return rows.map(row=>{
      const item=placeFromRow(row,row.previous_digest);
      if(item.digest!==row.head_digest
        ||item.record.recordedAt!==row.head_recorded_at){
        throw new IntegrityError("current place head disagrees with lived evidence");
      }
      return item.record;
    }).filter(situatedLifeRecordIsCurrent);
  }

  recordLifeRelation(candidate) {
    if (this.#readOnly) {
      throw new SituatedLifeConflictError("read-only situated-life store cannot write");
    }
    const record = normalizeLifeRelation(candidate);
    const thread = this.#requireThread(record.threadId);
    if (Date.parse(record.recordedAt) < Date.parse(thread.created_at)) {
      throw new SituatedLifeConflictError("life relation cannot be recorded before Thread creation");
    }

    try {
      const transactionResult = this.#database.transaction(() => {
        this.#requireRelatedParty(record);
        this.#resolvedEvidence(record.threadId, record.sourceReferences, {
          worldSocialContact:record.relationKind === "social_contact"
            && record.provenance === "world_recorded",
        });
        const history = this.lifeRelationHistory(
          record.threadId,
          record.relationId,
          { required: false },
        );
        if (history.length !== record.revision - 1) {
          throw new SituatedLifeConflictError(
            `life relation ${record.relationId} expected revision ${history.length + 1}`,
          );
        }
        const previous = history.at(-1) ?? null;
        if (previous !== null) {
          if (!sameRelationSlot(previous, record)) {
            throw new SituatedLifeConflictError(
              `life relation ${record.relationId} changes its stable identity slot`,
            );
          }
          if (!referencesAreSuperset(previous.sourceReferences, record.sourceReferences)) {
            throw new SituatedLifeConflictError("life relation revision cannot discard prior evidence");
          }
          if (
            record.provenance === "genesis_created" &&
            previous.provenance !== "genesis_created"
          ) {
            throw new SituatedLifeConflictError(
              "later relation revision cannot retroactively mint genesis_created provenance",
            );
          }
          if (
            visibilityRank(record.visibility) > visibilityRank(previous.visibility) &&
            !hasNewReference(previous.sourceReferences, record.sourceReferences)
          ) {
            throw new SituatedLifeConflictError(
              "widening relation visibility requires new evidence",
            );
          }
          if (
            record.geneticContributionRole !== previous.geneticContributionRole &&
            !hasNewReference(previous.sourceReferences, record.sourceReferences)
          ) {
            throw new SituatedLifeConflictError(
              "changing genetic contribution role requires new evidence",
            );
          }
        }

        if (
          record.geneticContributionRole === "parent_genome_source" &&
          situatedLifeRecordIsCurrent(record)
        ) {
          const other = this.listCurrentLifeRelations(record.threadId).filter(
            (relation) => relation.relationId !== record.relationId &&
              relation.geneticContributionRole === "parent_genome_source",
          );
          if (other.length >= 2) {
            throw new SituatedLifeConflictError(
              "a Thread may have at most two current parent_genome_source relations",
            );
          }
        }

        const previousDigest = previous === null
          ? null
          : this.#database.prepare(`
              SELECT record_digest FROM life_relation_records
              WHERE relation_id=? AND revision=?
            `).get(record.relationId, previous.revision).record_digest;
        appendLifeRelationRevisionInTransaction(this.#database, record, { previousDigest });
        return record;
      });
      return transactionResult;
    } catch (error) {
      throw translateStorageError(error);
    }
  }

  recordPlaceEpisode(candidate) {
    if (this.#readOnly) {
      throw new SituatedLifeConflictError("read-only situated-life store cannot write");
    }
    const record = normalizePlaceEpisode(candidate);
    const thread = this.#requireThread(record.threadId);
    if (Date.parse(record.recordedAt) < Date.parse(thread.created_at)) {
      throw new SituatedLifeConflictError("place episode cannot be recorded before Thread creation");
    }

    try {
      const transactionResult = this.#database.transaction(() => {
        this.#resolvedEvidence(record.threadId, record.sourceReferences);
        const history = this.placeEpisodeHistory(
          record.threadId,
          record.episodeId,
          { required: false },
        );
        if (history.length !== record.revision - 1) {
          throw new SituatedLifeConflictError(
            `place episode ${record.episodeId} expected revision ${history.length + 1}`,
          );
        }
        const previous = history.at(-1) ?? null;
        if (previous !== null) {
          if (!samePlaceSlot(previous, record)) {
            throw new SituatedLifeConflictError(
              `place episode ${record.episodeId} changes its stable place slot`,
            );
          }
          if (!referencesAreSuperset(previous.sourceReferences, record.sourceReferences)) {
            throw new SituatedLifeConflictError("place revision cannot discard prior evidence");
          }
          if (
            record.provenance === "genesis_created" &&
            previous.provenance !== "genesis_created"
          ) {
            throw new SituatedLifeConflictError(
              "later place revision cannot retroactively mint genesis_created provenance",
            );
          }
          if (
            visibilityRank(record.visibility) > visibilityRank(previous.visibility) &&
            !hasNewReference(previous.sourceReferences, record.sourceReferences)
          ) {
            throw new SituatedLifeConflictError(
              "widening place visibility requires new evidence",
            );
          }
        }

        if (
          record.episodeKind === "birth" &&
          situatedLifeRecordIsCurrent(record)
        ) {
          const existingBirth = this.listCurrentPlaceEpisodes(record.threadId).find(
            (episode) => episode.episodeKind === "birth" && episode.episodeId !== record.episodeId,
          );
          if (existingBirth !== undefined) {
            throw new SituatedLifeConflictError(
              `Thread ${record.threadId} already has current birth episode ${existingBirth.episodeId}`,
            );
          }
        }

        const previousDigest = previous === null
          ? null
          : this.#database.prepare(`
              SELECT record_digest FROM place_episode_records
              WHERE episode_id=? AND revision=?
            `).get(record.episodeId, previous.revision).record_digest;
        const digest = situatedRecordDigest("place_episode", record, previousDigest);
        this.#database.prepare(`
          INSERT INTO place_episode_records(
            episode_id,revision,thread_id,episode_kind,place_id,visibility,
            provenance,recorded_at,supersedes_revision,record_json,record_digest
          ) VALUES (?,?,?,?,?,?,?,?,?,?,?)
        `).run(
          record.episodeId,
          record.revision,
          record.threadId,
          record.episodeKind,
          record.place.placeId,
          record.visibility,
          record.provenance,
          record.recordedAt,
          record.supersedesRevision ?? null,
          canonicalJson(record),
          digest,
        );
        this.#database.prepare(`
          INSERT INTO situated_life_lineage_heads(
            ledger_kind,lineage_id,revision,thread_id,head_digest,recorded_at
          ) VALUES ('place_episode',?,?,?,?,?)
        `).run(
          record.episodeId,
          record.revision,
          record.threadId,
          digest,
          record.recordedAt,
        );
        return record;
      });
      return transactionResult;
    } catch (error) {
      throw translateStorageError(error);
    }
  }

  inspectThread(threadId) {
    return {
      threadId,
      lifeRelations: this.listCurrentLifeRelations(threadId),
      placeEpisodes: this.listCurrentPlaceEpisodes(threadId),
    };
  }
}

export function openSituatedLifeStore(storage) {
  return new SituatedLifeStore(storage);
}

export function openSituatedLifeInspectionStore(storage) {
  return new SituatedLifeStore(storage, { readOnly: true });
}
