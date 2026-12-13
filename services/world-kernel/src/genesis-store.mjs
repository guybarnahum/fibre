// Role in Fibre: World Kernel Genesis authority store (GenesisConflictError, GenesisNotFoundError, GenesisStore).
// Atomically validates and publishes a Thread's birth bundle into canonical World storage:
// WorldSpec -> seed snapshot -> Pass-A life episodes -> situated continuity -> genome/lineage ->
// autobiographical memories -> historical envelope -> manifest -> live world places -> birth receipt.
//
// Invariants enforced here:
// - Birth admission is all-or-nothing inside one SQLite transaction with exact-payload idempotency
//   (`genesis_birth_publications`); partial births roll back completely.
// - Source-derived origins (`thread_parent`, `echo`, `homage`, `fork`) must verify live parent
//   history or signed origin authority witnesses inside the admission transaction.
// - Failed generation attempts and failed manifests remain visible as append-only evidence.
import {
  IntegrityError,
  assertId,
  assertIsoTimestamp,
  boundedThreadScopedId,
  canonicalJson,
  sha256,
} from "./persistence-common.mjs";
import { rowToEvent } from "./persistence-domain.mjs";
import {
  migrateDatabase,
  translateStorageError,
} from "./persistence-sqlite.mjs";
import { createGenesisTables } from "./genesis-schema.mjs";
import { THREAD_LIFE_EPISODE_RECORDED } from "./genesis-life-episode.mjs";
import {
  genesisRecordDigest,
  normalizeGenerationAttempt,
  normalizeGenesisManifest,
  normalizeGenesisWorldSpec,
  publicationValidatorSetWitness,
} from "./genesis-domain.mjs";
import { normalizeGenesisHistoricalEnvelopePlan } from "./genesis-historical-envelope-authority.mjs";
import { openWorldStateDatabase, worldTableExists, worldSchemaReady } from "./world-state-storage.mjs";
import { publishBirthInStore } from "./genesis-birth-publication.mjs";

export class GenesisConflictError extends Error {}
export class GenesisNotFoundError extends Error {}

const GENESIS_TABLES = Object.freeze([
  "genesis_world_specs",
  "genesis_manifests",
  "genesis_historical_envelope_plans",
  "genesis_generation_attempts",
]);

function normalizeRaisedLanguages(value) {
  if (!Array.isArray(value) || value.length < 1 || value.length > 3) {
    throw new TypeError("Raised languages must contain 1 to 3 languages");
  }
  const languages = value.map((item) => {
    if (typeof item !== "string" || item.trim() === "") throw new TypeError("Raised language names must be non-empty strings");
    const language = item.trim().replace(/\s+/gu, " ");
    if (language.length > 80) throw new TypeError("Raised language names must be at most 80 characters");
    return language;
  });
  const keys = languages.map((item) => item.toLocaleLowerCase("en-US"));
  if (new Set(keys).size !== keys.length) throw new TypeError("Raised languages must be unique");
  return languages;
}

function raisedLanguageCorrectionId(threadId, operationKey) {
  return boundedThreadScopedId({
    prefix:"grc",
    threadId,
    suffix:`raised_languages_${sha256(operationKey).slice(0, 24)}`,
  });
}

function parseRecord(name, json) {
  try { return JSON.parse(json); }
  catch (error) { throw new IntegrityError(`${name} is not valid JSON: ${error.message}`); }
}

const tableExists=worldTableExists;

function genesisSchemaPresent(database) {
  return GENESIS_TABLES.every((tableName) => tableExists(database, tableName));
}

function assertCurrentPublicationValidators(manifest) {
  const actual = canonicalJson(manifest.cognition.publicationValidatorSetWitness);
  const current = canonicalJson(publicationValidatorSetWitness());
  if (actual !== current) {
    throw new GenesisConflictError(
      "Genesis publication validator witness does not match the current executable validator set",
    );
  }
}

export class GenesisStore {
  #database;
  #readOnly;

  constructor(storage, { readOnly = false } = {}) {
    this.#readOnly = readOnly;
    this.#database = openWorldStateDatabase(storage, {
      readOnly,
      storeName: "GenesisStore",
    });
    try {
      if (!readOnly && !storage.schemaReady) {
        migrateDatabase(this.#database);
        this.#database.transaction(() => {
          createGenesisTables(this.#database);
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

  // Genesis owns both the historical episodes and their publication seam.
  // This inspects an indexed, bounded publication prefix, not a Thread's life.
  getGenesisPublicationSeed(threadId) {
    assertId("threadId",threadId);
    const row=this.#database.prepare(`
      SELECT event_id,event_type,occurred_at,provenance_json
      FROM thread_events WHERE thread_id=? AND sequence=1
    `).get(threadId);
    if(!row||row.event_type!=="THREAD_SEEDED")return null;
    const provenance=parseRecord("Genesis publication",row.provenance_json);
    return provenance.source==="genesis_birth"
      ?Object.freeze({eventId:row.event_id,occurredAt:row.occurred_at,
          genesisId:provenance.genesisId})
      :null;
  }

  listGenesisLifeEpisodes(threadId,{limit=64}={}) {
    assertId("threadId",threadId);
    if(!Number.isInteger(limit)||limit<1||limit>64) {
      throw new TypeError("Genesis episode limit must be 1..64");
    }
    return this.#database.prepare(`
      SELECT * FROM thread_events
      WHERE thread_id=? AND sequence BETWEEN 2 AND 129
        AND event_type=?
      ORDER BY sequence ASC LIMIT ?
    `).all(threadId,THREAD_LIFE_EPISODE_RECORDED,limit).map(rowToEvent);
  }

  // ---------------------------------------------------------------------------
  // WorldSpec, Raised Languages & Generation Attempt Ledger
  // ---------------------------------------------------------------------------

  recordWorldSpec(candidate) {
    if (this.#readOnly) throw new GenesisConflictError("read-only Genesis store cannot write");
    const record = normalizeGenesisWorldSpec(candidate);
    const digest = genesisRecordDigest("world_spec", record);
    const recordJson = canonicalJson(record);
    try {
      return this.#database.transaction(() => {
        const existing = this.#database.prepare(
          "SELECT record_json,record_digest FROM genesis_world_specs WHERE world_spec_id=?",
        ).get(record.worldSpecId);
        if (existing !== undefined) {
          if (existing.record_json !== recordJson || existing.record_digest !== digest) {
            throw new GenesisConflictError(`WorldSpec ${record.worldSpecId} already exists with different content`);
          }
          return { record: structuredClone(record), recordDigest: digest, idempotent: true };
        }
        this.#database.prepare(`
          INSERT INTO genesis_world_specs(world_spec_id,record_json,record_digest,created_at)
          VALUES (?,?,?,?)
        `).run(record.worldSpecId, recordJson, digest, record.createdAt);
        return { record: structuredClone(record), recordDigest: digest, idempotent: false };
      });
    } catch (error) {
      throw translateStorageError(error);
    }
  }

  getRaisedLanguagesForThread(threadId, { required = true } = {}) {
    assertId("threadId", threadId);
    if (!tableExists(this.#database, "genesis_manifests") || !tableExists(this.#database, "genesis_world_specs")) {
      if (!required) return null;
      throw new GenesisNotFoundError(`Thread ${threadId} has no Genesis world context`);
    }
    const hasCorrections = tableExists(this.#database, "genesis_raised_language_corrections");
    const row = this.#database.prepare(`
      SELECT m.world_spec_id,m.record_json AS manifest_json,w.record_json
        ${hasCorrections ? ",c.correction_id,c.languages_json" : ",NULL AS correction_id,NULL AS languages_json"}
      FROM genesis_manifests m
      JOIN genesis_world_specs w ON w.world_spec_id=m.world_spec_id
      ${hasCorrections ? `LEFT JOIN genesis_raised_language_corrections c
        ON c.correction_id=(
          SELECT correction_id FROM genesis_raised_language_corrections
          WHERE thread_id=m.thread_id
          ORDER BY recorded_at DESC,correction_id DESC
          LIMIT 1
        )` : ""}
      WHERE m.thread_id=? AND m.publication_status='published'
      LIMIT 1
    `).get(threadId);
    if (row === undefined) {
      if (!required) return null;
      throw new GenesisNotFoundError(`Thread ${threadId} has no published Genesis world context`);
    }
    const worldSpec = normalizeGenesisWorldSpec(parseRecord(`WorldSpec ${row.world_spec_id}`, row.record_json));
    const manifest = normalizeGenesisManifest(parseRecord(`Genesis manifest for ${threadId}`, row.manifest_json));
    const authored = Array.isArray(manifest.raisedLanguages)
      ? normalizeRaisedLanguages(manifest.raisedLanguages)
      : [...worldSpec.languages];
    const languages = row.languages_json === null
      ? authored
      : normalizeRaisedLanguages(parseRecord(`Raised languages for ${threadId}`, row.languages_json));
    return Object.freeze({
      worldSpecId:row.world_spec_id,
      languages:Object.freeze(languages),
      source:row.correction_id === null
        ? (Array.isArray(manifest.raisedLanguages) ? "genesis_manifest" : "world_spec")
        : "admin_correction",
      correctionId:row.correction_id ?? null,
    });
  }

  correctRaisedLanguages(threadId, { languages, operationKey, recordedAt = new Date().toISOString() } = {}) {
    if (this.#readOnly) throw new GenesisConflictError("read-only Genesis store cannot correct raised languages");
    assertId("threadId", threadId);
    assertId("operationKey", operationKey);
    assertIsoTimestamp("recordedAt", recordedAt);
    const nextLanguages = normalizeRaisedLanguages(languages);
    const current = this.getRaisedLanguagesForThread(threadId);
    const correctionId = raisedLanguageCorrectionId(threadId, operationKey);
    const existing = this.#database.prepare(`
      SELECT thread_id,world_spec_id,operation_key,languages_json,previous_languages_json
      FROM genesis_raised_language_corrections
      WHERE correction_id=? OR operation_key=?
      LIMIT 1
    `).get(correctionId, operationKey);
    if (existing !== undefined) {
      if (
        existing.thread_id !== threadId
        || existing.world_spec_id !== current.worldSpecId
        || existing.operation_key !== operationKey
        || canonicalJson(normalizeRaisedLanguages(parseRecord(`Raised languages correction ${correctionId}`, existing.languages_json))) !== canonicalJson(nextLanguages)
      ) {
        throw new GenesisConflictError(`raised-language operation ${operationKey} already exists with different content`);
      }
      return Object.freeze({
        changed:false,
        reused:true,
        correctionId,
        worldSpecId:current.worldSpecId,
        languages:Object.freeze(nextLanguages),
        previousLanguages:Object.freeze(normalizeRaisedLanguages(parseRecord(`Previous raised languages ${correctionId}`, existing.previous_languages_json))),
      });
    }
    if (canonicalJson(current.languages) === canonicalJson(nextLanguages)) {
      return Object.freeze({
        changed:false,
        reused:true,
        correctionId:current.correctionId,
        worldSpecId:current.worldSpecId,
        languages:Object.freeze(nextLanguages),
        previousLanguages:Object.freeze([...current.languages]),
      });
    }
    try {
      this.#database.transaction(() => {
        this.#database.prepare(`
          INSERT INTO genesis_raised_language_corrections(
            correction_id,thread_id,world_spec_id,operation_key,languages_json,previous_languages_json,recorded_at
          ) VALUES (?,?,?,?,?,?,?)
        `).run(correctionId,threadId,current.worldSpecId,operationKey,canonicalJson(nextLanguages),canonicalJson(current.languages),recordedAt);
      });
    } catch (error) {
      throw translateStorageError(error);
    }
    return Object.freeze({
      changed:true,
      reused:false,
      correctionId,
      worldSpecId:current.worldSpecId,
      languages:Object.freeze(nextLanguages),
      previousLanguages:Object.freeze([...current.languages]),
    });
  }

  getWorldSpec(worldSpecId, { required = true } = {}) {
    assertId("worldSpecId", worldSpecId);
    if (!tableExists(this.#database, "genesis_world_specs")) {
      if (!required) return null;
      throw new GenesisNotFoundError("Genesis WorldSpec storage is not present in this world");
    }
    const row = this.#database.prepare(
      "SELECT record_json,record_digest FROM genesis_world_specs WHERE world_spec_id=?",
    ).get(worldSpecId);
    if (row === undefined) {
      if (!required) return null;
      throw new GenesisNotFoundError(`WorldSpec ${worldSpecId} was not found`);
    }
    if(worldSchemaReady(this.#database))return {
      record:parseRecord(`WorldSpec ${worldSpecId}`,row.record_json),
      recordDigest:row.record_digest,
    };
    const record = normalizeGenesisWorldSpec(parseRecord(`WorldSpec ${worldSpecId}`, row.record_json));
    const digest = genesisRecordDigest("world_spec", record);
    if (digest !== row.record_digest || canonicalJson(record) !== row.record_json) {
      throw new IntegrityError(`WorldSpec ${worldSpecId} failed canonical/digest verification`);
    }
    return { record, recordDigest: digest };
  }

  recordGenerationAttempt(candidate) {
    if (this.#readOnly) throw new GenesisConflictError("read-only Genesis store cannot write");
    const record = normalizeGenerationAttempt(candidate);
    const digest = genesisRecordDigest("generation_attempt", record);
    const recordJson = canonicalJson(record);
    try {
      return this.#database.transaction(() => {
        const existing = this.#database.prepare(
          "SELECT record_json,record_digest FROM genesis_generation_attempts WHERE attempt_id=?",
        ).get(record.attemptId);
        if (existing !== undefined) {
          if (existing.record_json !== recordJson || existing.record_digest !== digest) {
            throw new GenesisConflictError(`generation attempt ${record.attemptId} already exists with different content`);
          }
          return { record: structuredClone(record), recordDigest: digest, idempotent: true };
        }
        this.#database.prepare(`
          INSERT INTO genesis_generation_attempts(
            attempt_id,genesis_id,provisional_thread_id,candidate_attempt_number,
            scope,failed_pass,failed_gate,record_json,record_digest,recorded_at
          ) VALUES (?,?,?,?,?,?,?,?,?,?)
        `).run(
          record.attemptId,
          record.genesisId,
          record.provisionalThreadId,
          record.candidateAttemptNumber,
          record.scope,
          record.failedPass,
          record.failedGate,
          recordJson,
          digest,
          record.recordedAt,
        );
        return { record: structuredClone(record), recordDigest: digest, idempotent: false };
      });
    } catch (error) {
      throw translateStorageError(error);
    }
  }

  listGenerationAttempts(genesisId) {
    assertId("genesisId", genesisId);
    if (!tableExists(this.#database, "genesis_generation_attempts")) return [];
    return this.#database.prepare(`
      SELECT record_json,record_digest FROM genesis_generation_attempts
      WHERE genesis_id=? ORDER BY candidate_attempt_number,recorded_at,attempt_id
    `).all(genesisId).map((row) => {
      const record = normalizeGenerationAttempt(parseRecord("Genesis generation attempt", row.record_json));
      const digest = genesisRecordDigest("generation_attempt", record);
      if (digest !== row.record_digest || canonicalJson(record) !== row.record_json) {
        throw new IntegrityError(`generation attempt ${record.attemptId} failed canonical/digest verification`);
      }
      return { record, recordDigest: digest };
    });
  }

  #insertManifest(manifest) {
    const digest = genesisRecordDigest("manifest", manifest);
    this.#database.prepare(`
      INSERT INTO genesis_manifests(
        genesis_id,thread_id,origin_mode,world_spec_id,publication_status,
        record_json,record_digest,created_at
      ) VALUES (?,?,?,?,?,?,?,?)
    `).run(
      manifest.genesisId,
      manifest.threadId,
      manifest.originMode,
      manifest.worldSpecRef,
      manifest.publication.status,
      canonicalJson(manifest),
      digest,
      manifest.createdAt,
    );
    return digest;
  }

  #insertHistoricalEnvelopePlan(manifest, plan) {
    const recordDigest = genesisRecordDigest("historical_envelope_plan", plan);
    this.#database.prepare(`
      INSERT INTO genesis_historical_envelope_plans(
        genesis_id,thread_id,world_spec_id,plan_digest,record_json,record_digest
      ) VALUES (?,?,?,?,?,?)
    `).run(
      manifest.genesisId,
      manifest.threadId,
      manifest.worldSpecRef,
      plan.digest,
      canonicalJson(plan),
      recordDigest,
    );
    return recordDigest;
  }

  // ---------------------------------------------------------------------------
  // Atomic Birth Publication & Failed Manifest Recording
  // ---------------------------------------------------------------------------

  recordFailedManifest(candidate) {
    if (this.#readOnly) throw new GenesisConflictError("read-only Genesis store cannot write");
    const manifest = normalizeGenesisManifest(candidate);
    if (manifest.publication.status !== "failed") {
      throw new TypeError("recordFailedManifest requires publication.status=failed");
    }
    this.getWorldSpec(manifest.worldSpecRef);
    assertCurrentPublicationValidators(manifest);
    try {
      const transactionResult = this.#database.transaction(() => {
        const digest = this.#insertManifest(manifest);
        return { manifest: structuredClone(manifest), manifestDigest: digest };
      });
      return transactionResult;
    } catch (error) {
      throw translateStorageError(error);
    }
  }

  publishBirth(request, testHooks = {}) {
    return publishBirthInStore({
      database: this.#database,
      readOnly: this.#readOnly,
      request,
      testHooks,
      getWorldSpec: (ref) => this.getWorldSpec(ref),
      assertCurrentPublicationValidators,
      insertManifest: (manifest) => this.#insertManifest(manifest),
      insertHistoricalEnvelopePlan: (manifest, plan) => this.#insertHistoricalEnvelopePlan(manifest, plan),
      GenesisConflictError,
    });
  }

  // ---------------------------------------------------------------------------
  // Genesis Manifest, Envelope & Inspection Reads
  // ---------------------------------------------------------------------------

  getHistoricalEnvelopePlan(genesisId, { required = true } = {}) {
    assertId("genesisId", genesisId);
    if (!tableExists(this.#database, "genesis_historical_envelope_plans")) {
      if (!required) return null;
      throw new GenesisNotFoundError("Genesis historical-envelope storage is not present in this world");
    }
    const row = this.#database.prepare(
      "SELECT plan_digest,record_json,record_digest FROM genesis_historical_envelope_plans WHERE genesis_id=?",
    ).get(genesisId);
    if (row === undefined) {
      if (!required) return null;
      throw new GenesisNotFoundError(`Genesis historical-envelope plan ${genesisId} was not found`);
    }
    if(worldSchemaReady(this.#database)){
      const plan=parseRecord(`Genesis historical-envelope plan ${genesisId}`,row.record_json);
      return {plan,planDigest:row.plan_digest,recordDigest:row.record_digest};
    }
    const plan = normalizeGenesisHistoricalEnvelopePlan(
      parseRecord(`Genesis historical-envelope plan ${genesisId}`, row.record_json),
      IntegrityError,
    );
    const recordDigest = genesisRecordDigest("historical_envelope_plan", plan);
    if (
      row.plan_digest !== plan.digest ||
      row.record_digest !== recordDigest ||
      row.record_json !== canonicalJson(plan)
    ) {
      throw new IntegrityError(`Genesis historical-envelope plan ${genesisId} failed canonical/digest verification`);
    }
    return { plan, planDigest: plan.digest, recordDigest };
  }

  getManifest(genesisId, { required = true } = {}) {
    assertId("genesisId", genesisId);
    if (!tableExists(this.#database, "genesis_manifests")) {
      if (!required) return null;
      throw new GenesisNotFoundError("Genesis manifest storage is not present in this world");
    }
    const row = this.#database.prepare(
      "SELECT record_json,record_digest FROM genesis_manifests WHERE genesis_id=?",
    ).get(genesisId);
    if (row === undefined) {
      if (!required) return null;
      throw new GenesisNotFoundError(`Genesis manifest ${genesisId} was not found`);
    }
    if(worldSchemaReady(this.#database))return {
      manifest:parseRecord(`Genesis manifest ${genesisId}`,row.record_json),
      manifestDigest:row.record_digest,
    };
    const manifest = normalizeGenesisManifest(parseRecord(`Genesis manifest ${genesisId}`, row.record_json));
    const digest = genesisRecordDigest("manifest", manifest);
    if (digest !== row.record_digest || canonicalJson(manifest) !== row.record_json) {
      throw new IntegrityError(`Genesis manifest ${genesisId} failed canonical/digest verification`);
    }
    return { manifest, manifestDigest: digest };
  }

  inspectGenesis(genesisId) {
    assertId("genesisId", genesisId);
    if (!genesisSchemaPresent(this.#database)) {
      return {
        genesisId,
        manifest: null,
        worldSpec: null,
        historicalEnvelopePlan: null,
        attempts: [],
        threadPublished: false,
      };
    }
    const manifestRecord = this.getManifest(genesisId, { required: false });
    const attempts = this.listGenerationAttempts(genesisId);
    const historicalEnvelopePlan = this.getHistoricalEnvelopePlan(genesisId, { required: false });
    if (manifestRecord === null) {
      return { genesisId, manifest: null, worldSpec: null, historicalEnvelopePlan, attempts, threadPublished: false };
    }
    const worldSpec = this.getWorldSpec(manifestRecord.manifest.worldSpecRef);
    const threadPublished = this.#database.prepare(
      "SELECT 1 AS present FROM threads WHERE thread_id=?",
    ).get(manifestRecord.manifest.threadId) !== undefined;
    return {
      genesisId,
      manifest: manifestRecord,
      worldSpec,
      historicalEnvelopePlan,
      attempts,
      threadPublished,
    };
  }
}
