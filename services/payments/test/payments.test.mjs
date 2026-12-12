import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import { createSqliteStateInfraDriver } from "#infra/providers/local/sqlite-state";
import { createBankingClient, openBankingStore } from "#services/banking/src/index.mjs";
import {
  createPaymentsClient,
  createPaymentsHandler,
  createPaymentsService,
  openPaymentsStore,
} from "../src/index.mjs";

test("Payments service: deposit intent -> idempotent webhook -> Banking settlement -> outbound payout", async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "fibre-payments-"));
  const bankDriver = createSqliteStateInfraDriver({
    driverId: "sqlite-bank-pay-test",
    scopes: { banking: path.join(dir, "banking.sqlite") },
  });
  const payDriver = createSqliteStateInfraDriver({
    driverId: "sqlite-pay-test",
    scopes: { payments: path.join(dir, "payments.sqlite") },
  });
  const bankingStore = openBankingStore({ infraDriver: bankDriver, stateScopeId: "banking" });
  const paymentsStore = openPaymentsStore({ infraDriver: payDriver, stateScopeId: "payments" });
  try {
    const bankingClient = createBankingClient({ store: bankingStore });
    const service = createPaymentsService({ store: paymentsStore, bankingClient });
    const handler = createPaymentsHandler({ service });
    const client = createPaymentsClient({ fetch: (req) => handler(req) });

    // 1. Create deposit intent (buyer funds 250 FCR via card rail)
    const { intent, created } = await client.createDepositIntent({
      accountRef: "org:addis_press",
      amountMinor: 2500,
      currency: "USD",
      creditsToMint: 250,
      rail: "card",
      idempotencyKey: "buyer_topup_001",
      createdAt: "2026-12-21T08:00:00.000Z",
    });
    assert.equal(created, true);
    assert.equal(await bankingClient.balance("org:addis_press"), 0);

    // 2. Confirm provider webhook -> mints credits in Banking
    const first = await client.confirmProviderWebhook({
      provider: "sandbox_stripe",
      providerEventId: "evt_001",
      intentId: intent.intentId,
      status: "succeeded",
      settledAt: "2026-12-21T08:01:00.000Z",
    });
    assert.equal(first.duplicate, false);
    assert.equal(first.settlement.creditsMinted, 250);
    assert.equal(await bankingClient.balance("org:addis_press"), 250);

    // 3. Replaying the exact same webhook NEVER double-mints
    const replay = await client.confirmProviderWebhook({
      provider: "sandbox_stripe",
      providerEventId: "evt_001",
      intentId: intent.intentId,
      status: "succeeded",
      settledAt: "2026-12-21T08:01:00.000Z",
    });
    assert.equal(replay.duplicate, true);
    assert.equal(await bankingClient.balance("org:addis_press"), 250);

    // 4. Outbound payout clears through Banking safely and keeps bank zero-sum
    const payout = await client.requestPayout({
      accountRef: "org:addis_press",
      amountCredits: 100,
      destinationRef: "bank_acct_ext_01",
      rail: "bank_transfer",
      idempotencyKey: "payout_001",
      requestedAt: "2026-12-21T09:00:00.000Z",
    });
    assert.equal(payout.created, true);
    assert.equal(payout.remainingBalance, 150);
    assert.equal((await bankingClient.verifyTrialBalance()).balanced, true);
  } finally {
    paymentsStore.close();
    bankingStore.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
