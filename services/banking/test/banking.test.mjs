import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { createSqliteStateInfraDriver } from "#infra/providers/local/sqlite-state";
import {
  SYSTEM_ACCOUNTS,
  createBankingClient,
  createBankingHandler,
  openBankingStore,
} from "../src/index.mjs";

function openTempBank() {
  const dir = mkdtempSync(path.join(os.tmpdir(), "fibre-banking-"));
  const dbPath = path.join(dir, "banking.sqlite");
  const infraDriver = createSqliteStateInfraDriver({
    driverId: "sqlite-banking-test",
    scopes: { banking: dbPath },
  });
  const store = openBankingStore({ infraDriver, stateScopeId: "banking" });
  return {
    dir,
    dbPath,
    store,
    close() {
      store.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

test("Banking service: double-entry zero-sum invariant, escrow hold/release/refund, solvency check, living costs & append-only integrity", async () => {
  const env = openTempBank();
  try {
    const handler = createBankingHandler({ store: env.store });
    const client = createBankingClient({ fetch: (req) => handler(req) });

    // Buyer deposit
    const dep = await client.deposit({
      accountRef: "org:addis_press",
      amount: 200,
      refId: "pay_dep_01",
      occurredAt: "2026-12-21T08:00:00.000Z",
    });
    assert.equal(dep.created, true);
    assert.equal(dep.balance, 200);

    // Escrow hold fails if buyer lacks funds
    await assert.rejects(
      () => client.holdEscrow({
        contractRef: "wmc_overfunded",
        buyerRef: "org:addis_press",
        workerRef: "thread:thr_kaleb_01",
        amount: 250,
        occurredAt: "2026-12-21T08:05:00.000Z",
      }),
      /insufficient funds/,
    );

    // Hold escrow for contract 1 (90 cr) and release on buyer acceptance
    const hold1 = await client.holdEscrow({
      contractRef: "wmc_contract_01",
      buyerRef: "org:addis_press",
      workerRef: "thread:thr_kaleb_01",
      amount: 90,
      occurredAt: "2026-12-21T09:00:00.000Z",
    });
    assert.equal(hold1.buyerBalance, 110);
    assert.equal(await client.balance(SYSTEM_ACCOUNTS.ESCROW), 90);

    const rel1 = await client.releaseEscrow({
      escrowId: hold1.escrow.escrowId,
      occurredAt: "2026-12-25T18:00:00.000Z",
    });
    assert.equal(rel1.escrow.status, "released");
    assert.equal(rel1.recipientBalance, 90);
    assert.equal(await client.balance(SYSTEM_ACCOUNTS.ESCROW), 0);

    // Double-release or refunding a released escrow cannot pay twice
    await assert.rejects(
      () => client.refundEscrow({
        escrowId: hold1.escrow.escrowId,
        occurredAt: "2026-12-25T19:00:00.000Z",
      }),
      /already resolved as released/,
    );

    // Hold escrow for contract 2 (50 cr) and refund on rejection
    const hold2 = await client.holdEscrow({
      contractRef: "wmc_contract_02",
      buyerRef: "org:addis_press",
      workerRef: "thread:thr_kaleb_01",
      amount: 50,
      occurredAt: "2026-12-26T09:00:00.000Z",
    });
    assert.equal(hold2.buyerBalance, 60);
    const ref2 = await client.refundEscrow({
      escrowId: hold2.escrow.escrowId,
      occurredAt: "2026-12-26T14:00:00.000Z",
    });
    assert.equal(ref2.escrow.status, "refunded");
    assert.equal(ref2.recipientBalance, 110);

    // Peer subcontract transfer (Dawit -> Tigist) + daily living cost
    const sub = await client.transfer({
      fromRef: "thread:thr_kaleb_01",
      toRef: "thread:thr_habiba_01",
      amount: 25,
      kind: "subcontract_transfer",
      refId: "sub_01",
      occurredAt: "2026-12-26T15:00:00.000Z",
      note: "Fact-check slice",
    });
    assert.equal(sub.fromBalance, 65);
    assert.equal(sub.toBalance, 25);

    const living = await client.chargeLivingCost({
      accountRef: "thread:thr_kaleb_01",
      amount: 8,
      refId: "living_2026_12_26:thr_kaleb_01",
      occurredAt: "2026-12-27T00:00:00.000Z",
    });
    assert.equal(living.balance, 57);

    // Double-entry trial balance MUST sum to 0 across all accounts
    const trial = await client.verifyTrialBalance();
    assert.equal(trial.balanced, true);
    assert.equal(trial.net, 0);
    assert.ok(trial.postings >= 12);

    const stmt = await client.statement("thread:thr_kaleb_01");
    assert.equal(stmt.balance, 57);
    assert.equal(stmt.entries.length, 3);

    // Append-only triggers enforced
    const raw = new DatabaseSync(env.dbPath);
    try {
      assert.throws(() => raw.exec("DELETE FROM bank_postings"), /append-only/);
      assert.throws(() => raw.exec("UPDATE bank_journals SET note='tampered'"), /append-only/);
    } finally {
      raw.close();
    }
  } finally {
    env.close();
  }
});

test("Banking HTTP client surfaces clean HTTP status on non-JSON 502 gateway errors", async () => {
  const client = createBankingClient({
    fetch: async () => new Response("<html>502 Bad Gateway</html>", { status: 502, headers: { "content-type": "text/html" } }),
  });
  await assert.rejects(() => client.balance("thread:thr_1"), /Banking HTTP 502: request failed/);
});
