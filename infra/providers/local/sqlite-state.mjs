// Role in Fibre: Local Node.js infrastructure provider adapter for sqlite state (createSqliteTransactionalStatePort, createSqliteStateInfraDriver).
// Implements provider-neutral Fibre runtime ports on local SQLite and HTTP.
import { mkdirSync, realpathSync } from "node:fs";
import { basename, dirname, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import {checkPortableSchemaSql,checkRuntimeSchemaSql,runtimeSchemaGuardMode} from "../../runtime-schema-guard.mjs";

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

const ZERO_COST = Object.freeze({ rowsRead:0, rowsWritten:0, queries:0, labels:Object.freeze({}) });

function normalizeSqlitePath(databasePath) {
  if (databasePath === ":memory:") return databasePath;
  if (typeof databasePath !== "string" || databasePath.trim() === "") {
    throw new TypeError("SQLite transactional state database path is required");
  }
  const absolutePath = resolve(databasePath);
  mkdirSync(dirname(absolutePath), { recursive: true });
  const parent = realpathSync(dirname(absolutePath));
  return resolve(parent, basename(absolutePath));
}

function normalizeScopes(scopes) {
  assertInfraPlainObject("SQLite transactional state scopes", scopes);
  const normalized = new Map();
  for (const [scopeId, databasePath] of Object.entries(scopes)) {
    assertInfraId("SQLite transactional state scopeId", scopeId);
    normalized.set(scopeId, normalizeSqlitePath(databasePath));
  }
  if (normalized.size === 0) throw new TypeError("SQLite transactional state requires at least one scope");
  return normalized;
}

function normalizeSqliteRecord(record) {
  if (record === undefined) return undefined;
  return Object.fromEntries(Object.entries(record));
}

function stateGuarantees(databasePath) {
  return Object.freeze({
    relationalStatements: true,
    atomicWriteTransactions: true,
    serializedWriteTransactions: true,
    durableCommitBeforeAcknowledgement: databasePath !== ":memory:",
    transactionalReads: true,
    schemaMigrations: true,
    consistencyScope: "single_named_scope",
  });
}

function createSession(scopeId, databasePath, {
  readOnly,busyTimeoutMs,sessionMode,guardMode,queryLabel,
}) {
  const database = new DatabaseSync(databasePath, {
    readOnly,
    enableForeignKeyConstraints: true,
  });
  let closed = false;
  let transactionActive = false;

  try {
    if (readOnly) {
      database.exec(`PRAGMA query_only=ON; PRAGMA busy_timeout=${busyTimeoutMs};`);
    } else {
      database.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA busy_timeout=${busyTimeoutMs};`);
    }
  } catch (error) {
    database.close();
    throw error;
  }

  function assertOpen() {
    if (closed) throw new Error(`transactional state session ${scopeId} is closed`);
  }

  const session = {
    scopeId,
    readOnly,
    exec(sql) {
      assertOpen();
      checkPortableSchemaSql(sql);
      checkRuntimeSchemaSql(sql,{mode:sessionMode,guard:guardMode,label:queryLabel});
      return database.exec(sql);
    },
    prepare(sql) {
      assertOpen();
      checkPortableSchemaSql(sql);
      checkRuntimeSchemaSql(sql,{mode:sessionMode,guard:guardMode,label:queryLabel});
      const statement = database.prepare(sql);
      return Object.freeze({
        run(...params) {
          assertOpen();
          return normalizeSqliteRecord(statement.run(...params));
        },
        get(...params) {
          assertOpen();
          return normalizeSqliteRecord(statement.get(...params));
        },
        all(...params) {
          assertOpen();
          return statement.all(...params).map(normalizeSqliteRecord);
        },
      });
    },
    transaction(callback) {
      assertOpen();
      if (typeof callback !== "function") throw new TypeError("transactional state transaction callback must be a function");
      if (transactionActive) throw new Error(`transactional state scope ${scopeId} already has an active transaction`);
      database.exec(readOnly ? "BEGIN" : "BEGIN IMMEDIATE");
      transactionActive = true;
      try {
        const result = assertSynchronousTransactionResult(callback(session));
        database.exec("COMMIT");
        transactionActive = false;
        return result;
      } catch (error) {
        try { database.exec("ROLLBACK"); }
        catch { /* Preserve the original transaction failure. */ }
        transactionActive = false;
        throw error;
      }
    },
    close() {
      if (closed) return;
      if (transactionActive) {
        try { database.exec("ROLLBACK"); }
        catch { /* Closing must not turn cleanup into a second failure. */ }
        transactionActive = false;
      }
      database.close();
      closed = true;
    },
  };
  return assertTransactionalStateSession(Object.freeze(session), { scopeId, readOnly });
}

export function createSqliteTransactionalStatePort({
  scopes,
  busyTimeoutMs = 5_000,
} = {}) {
  const normalizedScopes = normalizeScopes(scopes);
  if (!Number.isSafeInteger(busyTimeoutMs) || busyTimeoutMs < 0) {
    throw new TypeError("SQLite transactional state busyTimeoutMs must be a non-negative integer");
  }

  function requireScope(scopeId) {
    assertInfraId("transactional state scopeId", scopeId);
    const databasePath = normalizedScopes.get(scopeId);
    if (databasePath === undefined) throw new Error(`transactional state scope ${scopeId} is not configured`);
    return databasePath;
  }

  return Object.freeze({
    stateVersion: TRANSACTIONAL_STATE_VERSION,
    guarantees(scopeId) {
      return stateGuarantees(requireScope(scopeId));
    },
    open(scopeId, {
      readOnly=false,queryLabel=scopeId,sessionMode="install",
    }={}) {
      if (typeof readOnly !== "boolean") throw new TypeError("transactional state readOnly must be boolean");
      if(!["install","runtime"].includes(sessionMode))throw new TypeError("invalid World state session mode");
      return createSession(scopeId,requireScope(scopeId),{
        readOnly,busyTimeoutMs,sessionMode,queryLabel,
        guardMode:runtimeSchemaGuardMode("reject"),
      });
    },
    costSnapshot(scopeId) {
      requireScope(scopeId);
      return ZERO_COST;
    },
  });
}

export function createSqliteStateInfraDriver({
  driverId = "sqlite-local",
  scopes,
  busyTimeoutMs = 5_000,
} = {}) {
  const driver = {
    driverId,
    driverVersion: INFRA_DRIVER_VERSION,
    capabilities: ["state"],
    state: createSqliteTransactionalStatePort({ scopes, busyTimeoutMs }),
  };
  return Object.freeze(assertInfraDriver(driver, { required: ["state"] }));
}
