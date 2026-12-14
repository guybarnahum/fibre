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

test("Payments store: rejects conflicting idempotency replays and mutually exclusive payout terminal states", () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "fibre-payments-conflict-"));
  const payDriver = createSqliteStateInfraDriver({
    driverId: "sqlite-pay-conflict-test",
    scopes: { payments: path.join(dir, "payments.sqlite") },
  });
  const store = openPaymentsStore({ infraDriver: payDriver, stateScopeId: "payments" });
  try {
    // 1. Deposit intent idempotency: identical replay succeeds, conflicting amount rejects
    const first = store.createDepositIntent({
      accountRef: "org:addis_press",
      amountMinor: 1000,
      currency: "USD",
      creditsToMint: 1000,
      rail: "card",
      idempotencyKey: "dep_key_1",
      createdAt: "2026-12-21T08:00:00.000Z",
    });
    assert.equal(first.created, true);
    const same = store.createDepositIntent({
      accountRef: "org:addis_press",
      amountMinor: 1000,
      currency: "USD",
      creditsToMint: 1000,
      rail: "card",
      idempotencyKey: "dep_key_1",
      createdAt: "2026-12-21T08:00:05.000Z",
    });
    assert.equal(same.created, false);
    assert.equal(same.intent.intentId, first.intent.intentId);
    assert.throws(
      () => store.createDepositIntent({
        accountRef: "org:addis_press",
        amountMinor: 5000,
        currency: "USD",
        creditsToMint: 5000,
        rail: "card",
        idempotencyKey: "dep_key_1",
        createdAt: "2026-12-21T08:00:10.000Z",
      }),
      /conflicts with existing intent/i,
    );

    // 2. Webhook replay with tampered status/digest rejects
    store.recordWebhookEvent({
      provider: "sandbox_stripe",
      providerEventId: "evt_conflict_1",
      intentId: first.intent.intentId,
      status: "succeeded",
      payloadDigest: "sha256:1111111111111111111111111111111111111111111111111111111111111111",
      receivedAt: "2026-12-21T08:01:00.000Z",
    });
    assert.throws(
      () => store.recordWebhookEvent({
        provider: "sandbox_stripe",
        providerEventId: "evt_conflict_1",
        intentId: first.intent.intentId,
        status: "failed",
        payloadDigest: "sha256:2222222222222222222222222222222222222222222222222222222222222222",
        receivedAt: "2026-12-21T08:01:05.000Z",
      }),
      /conflicts with previously recorded event/i,
    );

    // 3. Payout idempotency conflict & terminal-state mutual exclusion (`paid` XOR `failed_reversed`)
    const { payout } = store.recordPayout({
      idempotencyKey: "po_key_1",
      accountRef: "org:addis_press",
      amountCredits: 500,
      destinationRef: "iban:ET001",
      rail: "bank_transfer",
      bankJournalId: "bnk_jrn_1",
      requestedAt: "2026-12-21T09:00:00.000Z",
    });
    assert.throws(
      () => store.recordPayout({
        idempotencyKey: "po_key_1",
        accountRef: "org:addis_press",
        amountCredits: 900,
        destinationRef: "iban:ET001",
        rail: "bank_transfer",
        bankJournalId: "bnk_jrn_1",
        requestedAt: "2026-12-21T09:00:05.000Z",
      }),
      /conflicts with existing payout/i,
    );
    store.recordPayoutTransition({
      payoutId: payout.payoutId,
      status: "paid",
      providerPayoutId: "prov_po_1",
      occurredAt: "2026-12-21T09:05:00.000Z",
    });
    assert.throws(
      () => store.recordPayoutTransition({
        payoutId: payout.payoutId,
        status: "failed_reversed",
        refundBankJournalId: "bnk_jrn_refund",
        occurredAt: "2026-12-21T09:06:00.000Z",
      }),
      /conflicting terminal state/i,
    );
  } finally {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("Payments HTTP API rejects non-integer reconciliation params and malformed URL encoding with 400 instead of 409", async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "fibre-payments-validation-"));
  const bankDriver = createSqliteStateInfraDriver({
    driverId: "sqlite-bank-pay-val",
    scopes: { banking: path.join(dir, "banking.sqlite") },
  });
  const payDriver = createSqliteStateInfraDriver({
    driverId: "sqlite-pay-val",
    scopes: { payments: path.join(dir, "payments.sqlite") },
  });
  const bankingStore = openBankingStore({ infraDriver: bankDriver, stateScopeId: "banking" });
  const paymentsStore = openPaymentsStore({ infraDriver: payDriver, stateScopeId: "payments" });
  try {
    const bankingClient = createBankingClient({ store: bankingStore });
    const service = createPaymentsService({ store: paymentsStore, bankingClient, webhookSecret: "sec_test" });
    const handler = createPaymentsHandler({ service });

    for (const badQuery of ["?processorNetBackingCredits=abc", "?processorNetBackingCredits=", "?processorNetBackingCredits=12.5"]) {
      const res = await handler(new Request(`https://payments.internal/reconciliation${badQuery}`));
      assert.equal(res.status, 400, `expected 400 for ${badQuery}`);
    }
    const badUri = await handler(new Request("https://payments.internal/payouts/%E0%A4%A"));
    assert.equal(badUri.status, 400, "malformed percent-encoding must return 400, not 409");
  } finally {
    paymentsStore.close();
    bankingStore.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
