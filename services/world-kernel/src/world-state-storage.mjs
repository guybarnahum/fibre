// Role in Fibre: World Kernel persistence & schema module for world state storage (recoverInterruptedEventTable, worldStateInitialization, worldSchemaReady, worldTableExists).
// Maintains append-only World state, migrations, and storage boundaries.
import {
  FIBRE_WORLD_STATE_REQUIREMENTS,
  requireInfraCapabilities,
  requireTransactionalStateGuarantees,
} from "#infra";
import { IntegrityError, assertNonEmpty } from "./persistence-common.mjs";
import {THREAD_EVENT_COLUMNS,createThreadEventsTable,indexThreadEventReferences,installThreadEventGuards} from "./thread-event-schema.mjs";

const INITIALIZATION_BY_STORAGE = new WeakMap();
const INITIALIZATION_BY_DATABASE = new WeakMap();

function quoteIdentifier(value) {
  return `"${String(value).replaceAll('"', '""')}"`;
}

function threadEventDependentTriggers(database) {
  return database.prepare(`
    SELECT name, sql
    FROM sqlite_master
    WHERE type='trigger'
      AND sql IS NOT NULL
      AND instr(lower(sql), 'thread_events') > 0
    ORDER BY name
  `).all();
}

function restoredTriggerSql(sql) {
  return sql.replace(/thread_events_event_upgrade/giu, "thread_events");
}

function withThreadEventTriggersDetached(database, run) {
  const triggers = threadEventDependentTriggers(database);
  for (const trigger of triggers) {
    database.exec(`DROP TRIGGER IF EXISTS ${quoteIdentifier(trigger.name)}`);
  }
  try {
    run();
  } finally {
    for (const trigger of triggers) database.exec(restoredTriggerSql(trigger.sql));
  }
}

function tableNames(database) {
  return new Set(database.prepare(
    "SELECT name FROM sqlite_master WHERE type='table' AND name IN ('threads','thread_events','thread_events_event_upgrade')",
  ).all().map((row) => row.name));
}

export function recoverInterruptedEventTable(database) {
  const before = tableNames(database);
  if (!before.has("threads")) return;

  const hasEvents = before.has("thread_events");
  const hasUpgrade = before.has("thread_events_event_upgrade");
  if (hasEvents && !hasUpgrade) return;

  if (!hasEvents && !hasUpgrade) {
    throw new IntegrityError(
      "World event schema is incomplete: thread_events is missing and no recovery table exists",
    );
  }

  indexThreadEventReferences(database);
  withThreadEventTriggersDetached(database, () => {
    if (!hasEvents && hasUpgrade) {
      createThreadEventsTable(database);
      database.exec(`INSERT INTO thread_events (${THREAD_EVENT_COLUMNS})
        SELECT ${THREAD_EVENT_COLUMNS} FROM thread_events_event_upgrade`);
      database.exec("DROP TABLE thread_events_event_upgrade");
    } else if (hasEvents && hasUpgrade) {
      const eventCount = Number(database.prepare("SELECT COUNT(*) AS count FROM thread_events").get().count);
      const upgradeCount = Number(database.prepare("SELECT COUNT(*) AS count FROM thread_events_event_upgrade").get().count);
      if (eventCount !== upgradeCount) {
        throw new IntegrityError(
          `World event schema has both event tables with different row counts (${eventCount} != ${upgradeCount})`,
        );
      }
      database.exec("DROP TABLE thread_events_event_upgrade");
    }
  });

  installThreadEventGuards(database);
}

function initializationFor(storage) {
  let initialization = INITIALIZATION_BY_STORAGE.get(storage);
  if (initialization === undefined) {
    initialization = { recovered:false, migrated:false, lifeEpochs:new Map() };
    INITIALIZATION_BY_STORAGE.set(storage, initialization);
  }
  return initialization;
}

const FALLBACK_LIFE_EPOCHS = new WeakMap();

function lifeEpochCacheFor(database) {
  const init = INITIALIZATION_BY_DATABASE.get(database);
  if (init !== undefined) {
    if (init.lifeEpochs === undefined) init.lifeEpochs = new Map();
    return init.lifeEpochs;
  }
  let cache = FALLBACK_LIFE_EPOCHS.get(database);
  if (cache === undefined) {
    cache = new Map();
    FALLBACK_LIFE_EPOCHS.set(database, cache);
  }
  return cache;
}

export function invalidateThreadLifeEpoch(database, threadId = null) {
  const cache = lifeEpochCacheFor(database);
  if (threadId === null) cache.clear();
  else cache.delete(threadId);
}

export function worldStateInitialization(database) {
  return INITIALIZATION_BY_DATABASE.get(database) ?? null;
}

export function worldSchemaReady(database){
  return INITIALIZATION_BY_DATABASE.get(database)?.schemaReady===true;
}

// Deployed schema is installed and verified before a World serves requests.
// Local and isolated fixtures retain real table-existence inspection.
export function worldTableExists(database,name){
  if(worldSchemaReady(database))return true;
  return database.prepare(
    "SELECT 1 FROM sqlite_master WHERE type='table' AND name=?",
  ).get(name)!==undefined;
}

// Latest append-only life-epoch boundary for a Thread (ADR-0053 pilot_re_genesis),
// or null when the Thread has no retracted prior life epoch. Memoized per
// storage/database session and invalidated when recordLifeEpoch writes.
export function threadLifeEpoch(database,threadId){
  const cache=lifeEpochCacheFor(database);
  if(cache.has(threadId))return cache.get(threadId);
  if(!worldTableExists(database,"thread_life_epochs"))return null;
  try{
    const startedAt=database.prepare(
      "SELECT started_at FROM thread_life_epochs WHERE thread_id=? ORDER BY started_at DESC LIMIT 1",
    ).get(threadId)?.started_at??null;
    cache.set(threadId,startedAt);
    return startedAt;
  }catch(error){
    if(String(error?.message??"").includes("no such table"))return null;
    throw error;
  }
}

export function clampSinceToEpoch(since,epoch){
  if(epoch===null)return since;
  if(since===null||since===undefined)return epoch;
  return epoch>since?epoch:since;
}

export function openWorldStateDatabase(storage, {
  readOnly = false,
  storeName = "World state store",
} = {}) {
  if (storage === null || typeof storage !== "object" || Array.isArray(storage)) {
    throw new TypeError(`${storeName} storage must be an Infra state binding`);
  }

  const { infraDriver, stateScopeId } = storage;
  assertNonEmpty("stateScopeId", stateScopeId);
  const infra = requireInfraCapabilities(infraDriver, "state");
  requireTransactionalStateGuarantees(
    infra.state,
    stateScopeId,
    FIBRE_WORLD_STATE_REQUIREMENTS,
  );
  const database = infra.state.open(stateScopeId, {
    readOnly,queryLabel:storeName,
    sessionMode:storage.schemaReady===true?"runtime":"install",
  });
  const initialization = initializationFor(storage);
  if(storage.schemaReady===true){
    initialization.schemaReady=true;
    initialization.recovered=true;
    initialization.migrated=true;
  }
  INITIALIZATION_BY_DATABASE.set(database, initialization);
  if (!readOnly && !initialization.recovered) {
    try {
      recoverInterruptedEventTable(database);
      initialization.recovered = true;
    } catch (error) {
      database.close();
      throw error;
    }
  }
  return database;
}
