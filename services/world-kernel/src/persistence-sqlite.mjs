// Role in Fibre: World Kernel persistence & schema module for persistence sqlite (translateStorageError, migrateDatabase).
// Maintains append-only World state, migrations, and storage boundaries.
import {
  WORLD_STORE_SCHEMA_VERSION,
  IntegrityError,
  StorageBusyError,
} from "./persistence-common.mjs";
import { createRuntimeTables } from "./runtime-schema.mjs";
import { createFreezeTables } from "./freeze-schema.mjs";
import { createExpressionTables } from "./expression-schema.mjs";
import {
  createObligationTables,
  migrateLegacyConsumedObligations,
} from "./obligation-schema.mjs";
import { createStructuredAuthorityWithdrawalTables } from "./structured-authority-withdrawal-schema.mjs";
import {
  backfillLegacyThreadIdentity,
  backfillMemoryVisualCompanions,
  createIdentityTables,
} from "./identity-schema.mjs";
import { createIdentityGroundingGuards } from "./identity-grounding-guard.mjs";
import { repairIdentityAssertionRegistryV2Schema } from "./identity-schema-compatibility.mjs";
import { createSituatedLifeTables } from "./situated-life-schema.mjs";
import { ensureSituatedLifeDigestColumns } from "./situated-life-integrity.mjs";
import { createEmbodimentTables } from "./embodiment-schema.mjs";
import { ensureEmbodimentIntegrity } from "./embodiment-integrity.mjs";
import { createAutobiographicalMemoryTables } from "./autobiographical-memory-schema.mjs";
import { createLivedExperienceTables } from "./lived-experience-schema.mjs";
import { createContactTables } from "./contact-schema.mjs";
import { createThreadLifeRestTables } from "./thread-life-rest-schema.mjs";
import { createInformationDisclosureTables } from "./information-disclosure-schema.mjs";
import { createRelationshipTables } from "./relationship-schema.mjs";
import {worldStateInitialization,recoverInterruptedEventTable} from "./world-state-storage.mjs";
import {THREAD_EVENT_COLUMNS,createThreadEventsTable,indexThreadEventReferences,installThreadEventGuards,threadEventTableListsKinds} from "./thread-event-schema.mjs";

export function translateStorageError(error) {
  if (/database is locked|database is busy/i.test(error?.message ?? "")) return new StorageBusyError(error.message);
  return error;
}

function quoteIdentifier(value) {
  return `"${String(value).replaceAll('"', '""')}"`;
}

function dropThreadEventDependentTriggers(database) {
  const triggers = database.prepare(`
    SELECT name
    FROM sqlite_master
    WHERE type='trigger'
      AND sql IS NOT NULL
      AND instr(lower(sql), 'thread_events') > 0
  `).all();
  for (const trigger of triggers) {
    database.exec(`DROP TRIGGER IF EXISTS ${quoteIdentifier(trigger.name)}`);
  }
}

function createBaseSchema(database) {
  database.exec(`
    CREATE TABLE IF NOT EXISTS threads (
      thread_id TEXT PRIMARY KEY,
      version INTEGER NOT NULL CHECK (version >= 1),
      status TEXT NOT NULL CHECK (status IN ('frozen','thawing','active','freezing','dormant','retired')),
      state_json TEXT NOT NULL CHECK (json_valid(state_json)),
      state_hash TEXT NOT NULL CHECK (state_hash LIKE 'sha256:%'),
      last_event_id TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    ) STRICT;
  `);
  createThreadEventsTable(database);
  database.exec(`
    CREATE TABLE IF NOT EXISTS commands (
      thread_id TEXT NOT NULL,
      command_id TEXT NOT NULL,
      command_digest TEXT NOT NULL,
      expected_version INTEGER NOT NULL CHECK (expected_version >= 1),
      resulting_version INTEGER NOT NULL CHECK (resulting_version >= 1),
      event_id TEXT NOT NULL,
      created_at TEXT NOT NULL,
      PRIMARY KEY (thread_id, command_id),
      FOREIGN KEY (thread_id) REFERENCES threads(thread_id),
      FOREIGN KEY (event_id) REFERENCES thread_events(event_id)
    ) STRICT;

    CREATE TRIGGER IF NOT EXISTS commands_no_update BEFORE UPDATE ON commands BEGIN SELECT RAISE(ABORT, 'commands is append-only'); END;
    CREATE TRIGGER IF NOT EXISTS commands_no_delete BEFORE DELETE ON commands BEGIN SELECT RAISE(ABORT, 'commands is append-only'); END;
  `);
  installThreadEventGuards(database);
}

function createPrivateParticipationSchema(database) {
  database.exec(`
    CREATE TABLE IF NOT EXISTS activation_requests (
      thread_id TEXT NOT NULL,
      request_id TEXT NOT NULL,
      snapshot_version INTEGER NOT NULL CHECK (snapshot_version >= 1),
      thread_state_hash TEXT NOT NULL CHECK (length(thread_state_hash) = 71 AND substr(thread_state_hash, 1, 7) = 'sha256:' AND substr(thread_state_hash, 8) NOT GLOB '*[^0-9a-f]*'),
      request_fingerprint TEXT NOT NULL CHECK (length(request_fingerprint) = 71 AND substr(request_fingerprint, 1, 7) = 'sha256:' AND substr(request_fingerprint, 8) NOT GLOB '*[^0-9a-f]*'),
      request_json TEXT NOT NULL CHECK (json_valid(request_json)),
      record_digest TEXT NOT NULL CHECK (length(record_digest) = 71 AND substr(record_digest, 1, 7) = 'sha256:' AND substr(record_digest, 8) NOT GLOB '*[^0-9a-f]*'),
      occurred_at TEXT NOT NULL,
      causation_id TEXT NOT NULL,
      correlation_id TEXT NOT NULL,
      PRIMARY KEY (thread_id, request_id),
      FOREIGN KEY (thread_id) REFERENCES threads(thread_id)
    ) STRICT;

    CREATE TABLE IF NOT EXISTS request_appraisals (
      appraisal_id TEXT PRIMARY KEY CHECK (length(appraisal_id) = 68 AND substr(appraisal_id, 1, 4) = 'app_' AND substr(appraisal_id, 5) NOT GLOB '*[^0-9a-f]*'),
      thread_id TEXT NOT NULL,
      request_id TEXT NOT NULL,
      snapshot_version INTEGER NOT NULL CHECK (snapshot_version >= 1),
      thread_state_hash TEXT NOT NULL CHECK (length(thread_state_hash) = 71 AND substr(thread_state_hash, 1, 7) = 'sha256:' AND substr(thread_state_hash, 8) NOT GLOB '*[^0-9a-f]*'),
      request_fingerprint TEXT NOT NULL CHECK (length(request_fingerprint) = 71 AND substr(request_fingerprint, 1, 7) = 'sha256:' AND substr(request_fingerprint, 8) NOT GLOB '*[^0-9a-f]*'),
      policy_id TEXT NOT NULL,
      policy_version TEXT NOT NULL,
      capsule_json TEXT NOT NULL CHECK (json_valid(capsule_json)),
      capsule_digest TEXT NOT NULL CHECK (length(capsule_digest) = 71 AND substr(capsule_digest, 1, 7) = 'sha256:' AND substr(capsule_digest, 8) NOT GLOB '*[^0-9a-f]*'),
      occurred_at TEXT NOT NULL,
      causation_id TEXT NOT NULL,
      correlation_id TEXT NOT NULL,
      UNIQUE (thread_id, request_id),
      FOREIGN KEY (thread_id, request_id) REFERENCES activation_requests(thread_id, request_id)
    ) STRICT;

    CREATE TABLE IF NOT EXISTS private_participation_stances (
      stance_id TEXT PRIMARY KEY CHECK (length(stance_id) = 68 AND substr(stance_id, 1, 4) = 'pst_' AND substr(stance_id, 5) NOT GLOB '*[^0-9a-f]*'),
      appraisal_id TEXT NOT NULL UNIQUE,
      thread_id TEXT NOT NULL,
      request_id TEXT NOT NULL,
      snapshot_version INTEGER NOT NULL CHECK (snapshot_version >= 1),
      thread_state_hash TEXT NOT NULL CHECK (length(thread_state_hash) = 71 AND substr(thread_state_hash, 1, 7) = 'sha256:' AND substr(thread_state_hash, 8) NOT GLOB '*[^0-9a-f]*'),
      request_fingerprint TEXT NOT NULL CHECK (length(request_fingerprint) = 71 AND substr(request_fingerprint, 1, 7) = 'sha256:' AND substr(request_fingerprint, 8) NOT GLOB '*[^0-9a-f]*'),
      policy_id TEXT NOT NULL,
      policy_version TEXT NOT NULL,
      stance_json TEXT NOT NULL CHECK (json_valid(stance_json)),
      stance_digest TEXT NOT NULL CHECK (length(stance_digest) = 71 AND substr(stance_digest, 1, 7) = 'sha256:' AND substr(stance_digest, 8) NOT GLOB '*[^0-9a-f]*'),
      recorded_at TEXT NOT NULL,
      causation_id TEXT NOT NULL,
      correlation_id TEXT NOT NULL,
      FOREIGN KEY (appraisal_id) REFERENCES request_appraisals(appraisal_id),
      FOREIGN KEY (thread_id, request_id) REFERENCES activation_requests(thread_id, request_id)
    ) STRICT;

    CREATE INDEX IF NOT EXISTS idx_activation_requests_thread_time ON activation_requests(thread_id, occurred_at, request_id);
    CREATE TRIGGER IF NOT EXISTS activation_requests_no_update BEFORE UPDATE ON activation_requests BEGIN SELECT RAISE(ABORT, 'activation_requests is append-only'); END;
    CREATE TRIGGER IF NOT EXISTS activation_requests_no_delete BEFORE DELETE ON activation_requests BEGIN SELECT RAISE(ABORT, 'activation_requests is append-only'); END;
    CREATE TRIGGER IF NOT EXISTS request_appraisals_no_update BEFORE UPDATE ON request_appraisals BEGIN SELECT RAISE(ABORT, 'request_appraisals is append-only'); END;
    CREATE TRIGGER IF NOT EXISTS request_appraisals_no_delete BEFORE DELETE ON request_appraisals BEGIN SELECT RAISE(ABORT, 'request_appraisals is append-only'); END;
    CREATE TRIGGER IF NOT EXISTS private_participation_stances_no_update BEFORE UPDATE ON private_participation_stances BEGIN SELECT RAISE(ABORT, 'private_participation_stances is append-only'); END;
    CREATE TRIGGER IF NOT EXISTS private_participation_stances_no_delete BEFORE DELETE ON private_participation_stances BEGIN SELECT RAISE(ABORT, 'private_participation_stances is append-only'); END;
  `);
}

function createSchema(database) {
  createBaseSchema(database);
  createPrivateParticipationSchema(database);
  createRuntimeTables(database);
  createFreezeTables(database);
  createExpressionTables(database);
  createObligationTables(database);
  createStructuredAuthorityWithdrawalTables(database);
  createIdentityTables(database);
  createIdentityGroundingGuards(database);
  createSituatedLifeTables(database);
  createEmbodimentTables(database);
  createAutobiographicalMemoryTables(database);
  createLivedExperienceTables(database);
  createContactTables(database);
  createThreadLifeRestTables(database);
  createInformationDisclosureTables(database);
  createRelationshipTables(database);
  indexThreadEventReferences(database);
}

function createAndRepairSchema(database) {
  createSchema(database);
  repairIdentityAssertionRegistryV2Schema(database);
  ensureSituatedLifeDigestColumns(database);
  ensureEmbodimentIntegrity(database);
}

function rebuildCurrentHeadProjections(database) {
  database.exec(`
    DELETE FROM autobiographical_memory_current_heads;
    INSERT INTO autobiographical_memory_current_heads(
      memory_id,revision,thread_id,record_digest,head_digest,recorded_at
    )
    SELECT heads.memory_id,heads.revision,heads.thread_id,records.record_digest,heads.head_digest,heads.recorded_at
    FROM autobiographical_memory_lineage_heads heads
    JOIN autobiographical_memory_records records
      ON records.memory_id=heads.memory_id AND records.revision=heads.revision
    WHERE heads.revision=(
      SELECT MAX(latest.revision)
      FROM autobiographical_memory_lineage_heads latest
      WHERE latest.memory_id=heads.memory_id
    );

    DELETE FROM embodiment_current_heads;
    INSERT INTO embodiment_current_heads(
      embodiment_id,revision,thread_id,record_digest,head_digest,recorded_at
    )
    SELECT heads.embodiment_id,heads.revision,heads.thread_id,records.record_digest,heads.head_digest,heads.recorded_at
    FROM embodiment_lineage_heads heads
    JOIN embodiment_records records
      ON records.embodiment_id=heads.embodiment_id AND records.revision=heads.revision
    WHERE heads.revision=(
      SELECT MAX(latest.revision)
      FROM embodiment_lineage_heads latest
      WHERE latest.embodiment_id=heads.embodiment_id
    );
  `);

  const memoryLineages = Number(database.prepare(
    "SELECT COUNT(DISTINCT memory_id) AS count FROM autobiographical_memory_records",
  ).get().count);
  const memoryHeads = Number(database.prepare(
    "SELECT COUNT(*) AS count FROM autobiographical_memory_current_heads",
  ).get().count);
  if (memoryHeads !== memoryLineages) {
    throw new IntegrityError(`memory current-head projection is incomplete (${memoryHeads} != ${memoryLineages})`);
  }

  const embodimentLineages = Number(database.prepare(
    "SELECT COUNT(DISTINCT embodiment_id) AS count FROM embodiment_records",
  ).get().count);
  const embodimentHeads = Number(database.prepare(
    "SELECT COUNT(*) AS count FROM embodiment_current_heads",
  ).get().count);
  if (embodimentHeads !== embodimentLineages) {
    throw new IntegrityError(`embodiment current-head projection is incomplete (${embodimentHeads} != ${embodimentLineages})`);
  }
}

function needsEventSchemaUpgrade(database) {
  const row = database.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='thread_events'").get();
  return row !== undefined && threadEventTableListsKinds(row.sql);
}

function rebuildEventTables(database) {
  indexThreadEventReferences(database);
  dropThreadEventDependentTriggers(database);
  database.exec(`
    DROP TRIGGER IF EXISTS thread_events_no_update;
    DROP TRIGGER IF EXISTS thread_events_no_delete;
    DROP INDEX IF EXISTS idx_thread_events_thread_sequence;
  `);
  createThreadEventsTable(database,"thread_events_event_upgrade");
  database.exec(`
    INSERT INTO thread_events_event_upgrade (${THREAD_EVENT_COLUMNS})
      SELECT ${THREAD_EVENT_COLUMNS} FROM thread_events;
    DROP TABLE thread_events;
  `);
  createThreadEventsTable(database);
  database.exec(`
    INSERT INTO thread_events (${THREAD_EVENT_COLUMNS})
      SELECT ${THREAD_EVENT_COLUMNS} FROM thread_events_event_upgrade;
    DROP TABLE thread_events_event_upgrade;
  `);
  installThreadEventGuards(database);
}

export function migrateDatabase(database) {
  const initialization = worldStateInitialization(database);
  if (initialization?.migrated) return;
  if (initialization?.recovered !== true) recoverInterruptedEventTable(database);

  const row = database.prepare("PRAGMA user_version").get();
  const currentVersion = Number(row.user_version);
  if (currentVersion < 0 || currentVersion > WORLD_STORE_SCHEMA_VERSION) throw new IntegrityError(`Unsupported world-store schema version ${currentVersion}; expected at most ${WORLD_STORE_SCHEMA_VERSION}`);
  if (currentVersion === 0) {
    const existingTables = Number(database.prepare("SELECT COUNT(*) AS count FROM sqlite_master WHERE type = 'table' AND name IN ('threads','thread_events','commands','activation_requests','request_appraisals','private_participation_stances','participation_authorizations','thaw_leases','runtime_sessions','actor_runs','goal_guardian_audits','authorization_consumptions','freeze_reports','thread_memories','disclosure_strategies','audience_participation_responses','obligation_records','obligation_applicability_decisions','legacy_obligation_tombstones','structured_authority_withdrawal_closures','identity_assertion_records','memory_visual_companion_records','life_relation_records','place_episode_records','embodiment_records','autobiographical_memory_records','autobiographical_memory_lineage_heads','lived_encounter_records','thread_journal_entries')").get().count);
    if (existingTables !== 0) throw new IntegrityError("Refusing an unversioned pre-release world-store schema; recreate the local M1 database");
  }

  if (currentVersion === WORLD_STORE_SCHEMA_VERSION && !needsEventSchemaUpgrade(database)) {
    database.transaction(() => createSchema(database));
    if (initialization !== null) initialization.migrated = true;
    return;
  }

  const rebuildEvents = currentVersion > 0 && needsEventSchemaUpgrade(database);
  database.transaction(() => {
      if (rebuildEvents) {
        database.exec("PRAGMA defer_foreign_keys=ON");
        rebuildEventTables(database);
      }
      createAndRepairSchema(database);
      migrateLegacyConsumedObligations(database);
      if (currentVersion < WORLD_STORE_SCHEMA_VERSION) {
        const identityMigration = backfillLegacyThreadIdentity(database);
        if (identityMigration.droppedPostSeedAdditions !== 0) throw new IntegrityError(`identity migration found ${identityMigration.droppedPostSeedAdditions} post-seed legacy projection additions with no trustworthy provenance; migration refused rather than silently dropping or fabricating identity history`);
        backfillMemoryVisualCompanions(database);
        rebuildCurrentHeadProjections(database);
        database.exec(`PRAGMA user_version = ${WORLD_STORE_SCHEMA_VERSION}`);
      }
      const violations = database.prepare("PRAGMA foreign_key_check").all();
      if (violations.length !== 0) throw new IntegrityError("world-store migration produced foreign-key violations");
    });
  if (initialization !== null) initialization.migrated = true;
}
