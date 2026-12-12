// Role in Fibre: Cloudflare infrastructure provider adapter for transactional state (createCloudflareTransactionalStatePort, createCloudflareStateInfraDriver).
// Implements Fibre storage, queue, schedule, or channel ports on Cloudflare Workers/DO/D1/R2.
import {checkPortableSchemaSql,checkRuntimeSchemaSql,runtimeSchemaGuardMode} from "../../runtime-schema-guard.mjs";
import {cloudflareCapacityError} from "./capacity.mjs";
import {
  INFRA_DRIVER_VERSION,
  assertInfraDriver,
} from "../../infra-driver.mjs";
import {
  assertInfraId,
  assertInfraPlainObject,
} from "../../internal.mjs";
import {
  TRANSACTIONAL_STATE_VERSION,
  assertSynchronousTransactionResult,
  assertTransactionalStateSession,
} from "../../transactional-state.mjs";

const FIBRE_SQLITE_META_TABLE = "_fibre_sqlite_meta";
const USER_VERSION_KEY = "user_version";
const USER_VERSION_READ_PATTERN = /^\s*PRAGMA\s+user_version\s*;?\s*$/iu;
const USER_VERSION_WRITE_PATTERN = /^\s*PRAGMA\s+user_version\s*=\s*(\d+)\s*;?\s*$/iu;
const COST_BY_STORAGE = new WeakMap();
const OBSERVED_CURSORS = new WeakSet();

function assertDurableObjectStorage(storage, scopeId) {
  if (!storage || typeof storage !== "object") {
    throw new TypeError(`Cloudflare transactional state scope ${scopeId} requires Durable Object storage`);
  }
  if (!storage.sql || typeof storage.sql.exec !== "function") {
    throw new TypeError(`Cloudflare transactional state scope ${scopeId} requires SQLite-backed Durable Object storage`);
  }
  if (typeof storage.transactionSync !== "function") {
    throw new TypeError(`Cloudflare transactional state scope ${scopeId} requires transactionSync()`);
  }
  return storage;
}

function normalizeScopes(scopes) {
  assertInfraPlainObject("Cloudflare transactional state scopes", scopes);
  const normalized = new Map();
  for (const [scopeId, storage] of Object.entries(scopes)) {
    assertInfraId("Cloudflare transactional state scopeId", scopeId);
    normalized.set(scopeId, assertDurableObjectStorage(storage, scopeId));
  }
  if (normalized.size === 0) throw new TypeError("Cloudflare transactional state requires at least one scope");
  return normalized;
}

function stateGuarantees() {
  return Object.freeze({
    relationalStatements: true,
    atomicWriteTransactions: true,
    serializedWriteTransactions: true,
    durableCommitBeforeAcknowledgement: true,
    transactionalReads: true,
    schemaMigrations: true,
    consistencyScope: "single_named_scope",
  });
}

function firstSqlKeyword(sql) {
  if (typeof sql !== "string" || sql.trim() === "") throw new TypeError("transactional state SQL must be a non-empty string");
  const stripped = sql
    .replace(/^\s*(?:--[^\n]*(?:\n|$)|\/\*[\s\S]*?\*\/\s*)*/u, "")
    .trimStart();
  return stripped.match(/^([A-Za-z]+)/u)?.[1]?.toUpperCase() ?? "";
}

function assertReadOnlySql(sql) {
  const keyword = firstSqlKeyword(sql);
  if (!["SELECT", "WITH", "EXPLAIN", "PRAGMA"].includes(keyword)) {
    throw new Error("transactional state session is read-only");
  }
}

function queryLabel(value, scopeId) {
  if (value === null || value === undefined) return scopeId;
  if (typeof value !== "string" || value.trim() === "") throw new TypeError("transactional state queryLabel must be non-empty");
  return value.trim();
}

function costFor(storage) {
  let cost = COST_BY_STORAGE.get(storage);
  if (cost === undefined) {
    cost = { rowsRead:0, rowsWritten:0, queries:0, labels:new Map(), statements:new Map() };
    COST_BY_STORAGE.set(storage, cost);
  }
  return cost;
}

function metric(value) {
  const number = Number(value ?? 0);
  return Number.isSafeInteger(number) && number >= 0 ? number : 0;
}

// A statement by its text, the same whatever it is bound to (never its
// values): what the World's read budget is spent on (K5 measurement).
const statementOf = (sql) => typeof sql === "string" ? sql.replace(/\s+/gu, " ").trim().slice(0, 160) : "(internal)";

function observeCursor(cost, label, cursor, sql = null) {
  if (!cursor || typeof cursor !== "object" || OBSERVED_CURSORS.has(cursor)) return;
  OBSERVED_CURSORS.add(cursor);
  const rowsRead = metric(cursor.rowsRead);
  const rowsWritten = metric(cursor.rowsWritten);
  cost.rowsRead += rowsRead;
  cost.rowsWritten += rowsWritten;
  cost.queries += 1;
  const byLabel = cost.labels.get(label) ?? { rowsRead:0, rowsWritten:0, queries:0 };
  byLabel.rowsRead += rowsRead;
  byLabel.rowsWritten += rowsWritten;
  byLabel.queries += 1;
  cost.labels.set(label, byLabel);
  const key = `${label} ${statementOf(sql)}`;
  const byStatement = cost.statements.get(key) ?? { rowsRead:0, queries:0 };
  byStatement.rowsRead += rowsRead;
  byStatement.queries += 1;
  cost.statements.set(key, byStatement);
}

function costSnapshot(cost) {
  return Object.freeze({
    rowsRead:cost.rowsRead,
    rowsWritten:cost.rowsWritten,
    queries:cost.queries,
    labels:Object.freeze(Object.fromEntries(
      [...cost.labels.entries()].sort(([left], [right]) => left.localeCompare(right)).map(([label, value]) => [
        label,
        Object.freeze({ ...value }),
      ]),
    )),
    statements:Object.freeze(Object.fromEntries([...cost.statements.entries()].map(([key, value]) => [key, Object.freeze({ ...value })]))),
  });
}

function normalizeRows(cursor, cost, label, sql = null) {
  if (!cursor || typeof cursor.toArray !== "function") {
    throw new TypeError("Cloudflare SQLite cursor must provide toArray()");
  }
  const rows = cursor.toArray().map((row) => Object.fromEntries(Object.entries(row)));
  observeCursor(cost, label, cursor, sql);
  return rows;
}

function syntheticCursor(rows, { rowsWritten = 0 } = {}) {
  const snapshot = rows.map((row) => Object.freeze({ ...row }));
  const cursor = {
    rowsWritten,
    toArray() { return snapshot.map((row) => ({ ...row })); },
  };
  OBSERVED_CURSORS.add(cursor);
  return Object.freeze(cursor);
}

function runResult(cursor, cost, label, sql = null) {
  observeCursor(cost, label, cursor, sql);
  return {
    changes: Number.isSafeInteger(cursor?.rowsWritten) ? cursor.rowsWritten : 0,
  };
}

function classifyUserVersionPragma(sql) {
  if (typeof sql !== "string") return null;
  if (USER_VERSION_READ_PATTERN.test(sql)) return Object.freeze({ kind: "read" });
  const write = sql.match(USER_VERSION_WRITE_PATTERN);
  if (!write) return null;
  const version = Number(write[1]);
  if (!Number.isSafeInteger(version)) throw new TypeError("PRAGMA user_version must be a safe non-negative integer");
  return Object.freeze({ kind: "write", version });
}

function rawRows(storage, cost, label, sql, ...params) {
  return normalizeRows(storage.sql.exec(sql, ...params), cost, label, sql);
}

function readCloudflareUserVersion(storage, cost, label) {
  const table = rawRows(
    storage,
    cost,
    label,
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name = ? LIMIT 1",
    FIBRE_SQLITE_META_TABLE,
  )[0];
  if (table === undefined) return syntheticCursor([{ user_version: 0 }]);
  const row = rawRows(
    storage,
    cost,
    label,
    `SELECT integer_value AS user_version FROM ${FIBRE_SQLITE_META_TABLE} WHERE key = ? LIMIT 1`,
    USER_VERSION_KEY,
  )[0];
  const version = Number(row?.user_version ?? 0);
  if (!Number.isSafeInteger(version) || version < 0) throw new Error("Cloudflare Fibre SQLite user_version metadata is invalid");
  return syntheticCursor([{ user_version: version }]);
}

function writeCloudflareUserVersion(storage, version, cost, label) {
  const schemaCursor = storage.sql.exec(`
    CREATE TABLE IF NOT EXISTS ${FIBRE_SQLITE_META_TABLE} (
      key TEXT PRIMARY KEY,
      integer_value INTEGER NOT NULL CHECK (integer_value >= 0)
    ) STRICT
  `);
  observeCursor(cost, label, schemaCursor);
  return storage.sql.exec(
    `INSERT INTO ${FIBRE_SQLITE_META_TABLE}(key, integer_value) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET integer_value = excluded.integer_value`,
    USER_VERSION_KEY,
    version,
  );
}

function executeCloudflareSql(storage, sql, params, { readOnly, cost, label }) {
  const pragma = classifyUserVersionPragma(sql);
  if (pragma?.kind === "read") {
    if (params.length !== 0) throw new TypeError("PRAGMA user_version does not accept bound parameters");
    return readCloudflareUserVersion(storage, cost, label);
  }
  if (pragma?.kind === "write") {
    if (params.length !== 0) throw new TypeError("PRAGMA user_version does not accept bound parameters");
    if (readOnly) throw new Error("transactional state session is read-only");
    return writeCloudflareUserVersion(storage, pragma.version, cost, label);
  }
  return storage.sql.exec(sql, ...params);
}

function createSession(scopeId, storage, { readOnly, label, cost, sessionMode, guardMode }) {
  let closed = false;
  let transactionActive = false;

  function assertOpen() {
    if (closed) throw new Error(`transactional state session ${scopeId} is closed`);
  }

  function execute(sql, params = [], { mutation = false } = {}) {
    assertOpen();
    checkRuntimeSchemaSql(sql,{mode:sessionMode,guard:guardMode,label});
    if (readOnly && mutation) throw new Error(`transactional state scope ${scopeId} is read-only`);
    if (readOnly) assertReadOnlySql(sql);
    try{return executeCloudflareSql(storage,sql,params,{readOnly,cost,label});}
    catch(error){throw cloudflareCapacityError(error,"state");}
  }

  const session = {
    scopeId,
    readOnly,
    exec(sql) {
      checkPortableSchemaSql(sql);
      observeCursor(cost, label, execute(sql, [], { mutation: !readOnly }), sql);
    },
    prepare(sql) {
      assertOpen();
      checkPortableSchemaSql(sql);
      checkRuntimeSchemaSql(sql,{mode:sessionMode,guard:guardMode,label});
      return Object.freeze({
        run(...params) {
          return runResult(execute(sql, params, { mutation: true }), cost, label, sql);
        },
        get(...params) {
          const rows = normalizeRows(execute(sql, params), cost, label, sql);
          return rows[0];
        },
        all(...params) {
          return normalizeRows(execute(sql, params), cost, label, sql);
        },
      });
    },
    transaction(callback) {
      assertOpen();
      if (typeof callback !== "function") throw new TypeError("transactional state transaction callback must be a function");
      if (transactionActive) throw new Error(`transactional state scope ${scopeId} already has an active transaction`);
      transactionActive = true;
      try {
        try{return storage.transactionSync(() => assertSynchronousTransactionResult(callback(session)));}
        catch(error){throw cloudflareCapacityError(error,"state");}
      } finally {
        transactionActive = false;
      }
    },
    close() {
      closed = true;
    },
  };

  return assertTransactionalStateSession(Object.freeze(session), { scopeId, readOnly });
}

export function createCloudflareTransactionalStatePort({ scopes,schemaGuard=null } = {}) {
  const normalizedScopes = normalizeScopes(scopes);
  return Object.freeze({
    stateVersion: TRANSACTIONAL_STATE_VERSION,
    guarantees(scopeId) {
      assertInfraId("transactional state scopeId", scopeId);
      if (!normalizedScopes.has(scopeId)) throw new Error(`transactional state scope ${scopeId} is not configured`);
      return stateGuarantees();
    },
    open(scopeId, {
      readOnly=false,queryLabel:requestedLabel=null,sessionMode="install",
    } = {}) {
      assertInfraId("transactional state scopeId", scopeId);
      if (typeof readOnly !== "boolean") throw new TypeError("transactional state readOnly must be boolean");
      if(!["install","runtime"].includes(sessionMode))throw new TypeError("invalid World state session mode");
      const storage = normalizedScopes.get(scopeId);
      if (storage === undefined) throw new Error(`transactional state scope ${scopeId} is not configured`);
      return createSession(scopeId, storage, {
        readOnly,
        label:queryLabel(requestedLabel, scopeId),
        cost:costFor(storage),
        sessionMode,guardMode:runtimeSchemaGuardMode("report",schemaGuard),
      });
    },
    costSnapshot(scopeId) {
      assertInfraId("transactional state scopeId", scopeId);
      const storage = normalizedScopes.get(scopeId);
      if (storage === undefined) throw new Error(`transactional state scope ${scopeId} is not configured`);
      return costSnapshot(costFor(storage));
    },
  });
}

export function createCloudflareStateInfraDriver({
  driverId = "cloudflare-state-v1",
  scopes,
} = {}) {
  const driver = {
    driverId,
    driverVersion: INFRA_DRIVER_VERSION,
    capabilities: ["state"],
    state: createCloudflareTransactionalStatePort({ scopes }),
  };
  return Object.freeze(assertInfraDriver(driver, { required: ["state"] }));
}
