import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";

import { buildFibreCivilRegistration } from "#core/src/fibre-civil-identity.mjs";
import { createSqliteStateInfraDriver } from "#infra/providers/local/sqlite-state";
import { createCivilRegistryTables } from "#services/world-kernel/src/civil-registry-schema.mjs";
import {
  CivilRegistryStore,
  persistCivilRegistrationInTransaction,
} from "#services/world-kernel/src/civil-registry-store.mjs";
import {
  FidCardIssuanceStore,
  FidCardRegistry,
  FidCivilRegistrationNotFoundError,
  FidIssuanceIdempotencyConflictError,
  createFibreIdentityAuthority,
} from "../src/index.mjs";

const FIN = "8PKH-A4-VH5R";

function storage(databasePath) {
  return {
    infraDriver: createSqliteStateInfraDriver({ scopes: { fid: databasePath } }),
    stateScopeId: "fid",
  };
}

function registration() {
  return buildFibreCivilRegistration({
    threadId: "thr_mira",
    fibreIdentityNumber: FIN,
    registeredAt: "2026-09-01T12:00:00.000Z",
    birthEventRef: "evt_birth_mira",
    worldRef: "world_a2",
  });
}

function openCivilRegistry(worldDatabasePath, record) {
  const database = new DatabaseSync(worldDatabasePath, { enableForeignKeyConstraints: true });
  database.exec(`
    CREATE TABLE IF NOT EXISTS threads(thread_id TEXT PRIMARY KEY) STRICT;
    CREATE TABLE IF NOT EXISTS thread_events(
      event_id TEXT PRIMARY KEY,
      thread_id TEXT NOT NULL,
      event_type TEXT NOT NULL,
      FOREIGN KEY (thread_id) REFERENCES threads(thread_id)
    ) STRICT;
  `);
  createCivilRegistryTables(database);
  if (record !== null) {
    database.prepare("INSERT INTO threads(thread_id) VALUES (?)").run(record.threadId);
    database.prepare("INSERT INTO thread_events(event_id,thread_id,event_type) VALUES (?,?,'THREAD_SEEDED')")
      .run(record.birthEventRef, record.threadId);
    persistCivilRegistrationInTransaction(database, record);
  }
  database.close();
  const store = new CivilRegistryStore({
    infraDriver: createSqliteStateInfraDriver({ scopes: { world: worldDatabasePath } }),
    stateScopeId: "world",
  });
  return {
    lookupByThreadId: (threadId) => store.getCivilRegistrationByThreadId(threadId, { required: false }),
    lookupByFin: (fin) => store.getCivilRegistrationByFin(fin, { required: false }),
    close: () => store.close(),
  };
}

async function withDatabase(run) {
  const root = mkdtempSync(join(tmpdir(), "fibre-fid-authority-"));
  const databasePath = join(root, "fid.sqlite");
  try { return await run(databasePath, root); }
  finally { rmSync(root, { recursive: true, force: true }); }
}

test("FID issuance resolves civil identity once and remains durable/idempotent", async () => withDatabase(async (databasePath, root) => {
  const civilRegistration = registration();
  const stateBinding = storage(databasePath);
  const registry = new FidCardRegistry(stateBinding);
  const issuanceStore = new FidCardIssuanceStore(stateBinding);
  const civilRegistry = openCivilRegistry(join(root, "world.sqlite"), civilRegistration);
  const authority = createFibreIdentityAuthority({
    civilRegistry,
    issuanceStore,
    now: () => "2026-09-09T18:45:00.000Z",
  });

  await assert.rejects(() => authority.issueFidCard({
    threadId: "thr_mira",
    reason: "initial",
    idempotencyKey: "issue_mira_001",
    fibreIdentityNumber: FIN,
  }));

  const first = await authority.issueFidCard({
    threadId: "thr_mira",
    reason: "initial",
    idempotencyKey: "issue_mira_001",
  });
  assert.equal(first.created, true);
  assert.equal(first.workflow.fibreIdentityNumber, FIN);
  assert.equal(first.workflow.registrationId, civilRegistration.registrationId);
  assert.equal(first.workflow.priorActiveCredentialId, null);
  assert.equal(registry.getActiveByFin(FIN), null, "issuance intent alone must not activate a card");

  const repeated = await authority.issueFidCard({
    threadId: "thr_mira",
    reason: "initial",
    idempotencyKey: "issue_mira_001",
  });
  assert.equal(repeated.created, false);
  assert.equal(repeated.workflow.workflowId, first.workflow.workflowId);

  civilRegistry.close();
  issuanceStore.close();
  registry.close();
  const reopened = new FidCardIssuanceStore(storage(databasePath));
  assert.equal(reopened.getByIdempotencyKey("issue_mira_001").workflow.workflowId, first.workflow.workflowId);
  reopened.close();
}));

test("FID Authority preserves an active card during reissue intent and owns explicit revocation", async () => withDatabase(async (databasePath, root) => {
  const civilRegistration = registration();
  const registry = new FidCardRegistry(storage(databasePath));
  registry.registerCredential({
    credential: {
      credentialId: "fidc_mira_existing",
      revision: 1,
      threadId: civilRegistration.threadId,
      fibreIdentityNumber: civilRegistration.fibreIdentityNumber,
      registrationId: civilRegistration.registrationId,
      supersedesCredentialId: null,
      issuedAt: "2026-09-05T12:00:00.000Z",
      expiresAt: null,
    },
    civilIdentity: {
      threadId: civilRegistration.threadId,
      fibreIdentityNumber: civilRegistration.fibreIdentityNumber,
      registrationId: civilRegistration.registrationId,
    },
    initialStatus: "active",
  });

  const issuanceStore = new FidCardIssuanceStore(storage(databasePath));
  const civilRegistry = openCivilRegistry(join(root, "world.sqlite"), civilRegistration);
  const authority = createFibreIdentityAuthority({
    civilRegistry,
    issuanceStore,
    registry,
    now: () => "2026-09-09T18:50:00.000Z",
  });
  const reissue = await authority.issueFidCard({
    threadId: "thr_mira",
    reason: "replacement",
    idempotencyKey: "replace_mira_001",
  });

  assert.equal(reissue.workflow.priorActiveCredentialId, "fidc_mira_existing");
  assert.equal(reissue.workflow.proposedRevision, 2);

  const freshIntent = await authority.prepareFidCard({
    threadId:"thr_mira",
    idempotencyKey:"replace_mira_002",
  });
  assert.notEqual(freshIntent.workflow.workflowId, reissue.workflow.workflowId, "new idempotency key reused an older issuance");
  assert.equal(freshIntent.workflow.proposedRevision, 3, "new issuance intent did not reserve the next revision");
  assert.equal(freshIntent.workflow.priorActiveCredentialId, "fidc_mira_existing");

  assert.equal(registry.getActiveByFin(FIN).credential.credentialId, "fidc_mira_existing");
  assert.equal(registry.listByFin(FIN).length, 1, "incomplete reissue must not register the proposed credential");

  await assert.rejects(() => authority.issueFidCard({
    threadId: "thr_mira",
    reason: "correction",
    idempotencyKey: "replace_mira_001",
  }), FidIssuanceIdempotencyConflictError);

  const revoked = authority.revokeFidCard({ credentialId: "fidc_mira_existing", reason: "operator_revocation" });
  assert.equal(revoked.status, "revoked");
  assert.equal(registry.getActiveByFin(FIN), null);

  const emptyRegistry = openCivilRegistry(join(root, "world-empty.sqlite"), null);
  const missingAuthority = createFibreIdentityAuthority({
    civilRegistry: emptyRegistry,
    issuanceStore,
    now: () => "2026-09-09T18:55:00.000Z",
  });
  await assert.rejects(() => missingAuthority.issueFidCard({
    threadId: "thr_missing",
    reason: "initial",
    idempotencyKey: "issue_missing_001",
  }), FidCivilRegistrationNotFoundError);

  emptyRegistry.close();
  civilRegistry.close();
  issuanceStore.close();
  registry.close();
}));
