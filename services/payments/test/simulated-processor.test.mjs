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
  createSimulatedPaymentProcessor,
  openPaymentsStore,
} from "../src/index.mjs";

function setupPaymentsStack({ webhookSecret = "whsec_fibre_sim_01" } = {}) {
  const dir = mkdtempSync(path.join(os.tmpdir(), "fibre-sim-pay-"));
  const bankDriver = createSqliteStateInfraDriver({
    driverId: "sqlite-bank-sim",
    scopes: { banking: path.join(dir, "banking.sqlite") },
  });
  const payDriver = createSqliteStateInfraDriver({
    driverId: "sqlite-pay-sim",
    scopes: { payments: path.join(dir, "payments.sqlite") },
  });
  const bankingStore = openBankingStore({ infraDriver: bankDriver, stateScopeId: "banking" });
  const paymentsStore = openPaymentsStore({ infraDriver: payDriver, stateScopeId: "payments" });
  const bankingClient = createBankingClient({ store: bankingStore });
  const service = createPaymentsService({
    store: paymentsStore,
    bankingClient,
    webhookSecret,
  });
  const handler = createPaymentsHandler({ service });
  const client = createPaymentsClient({ fetch: (req) => handler(req) });
  const processor = createSimulatedPaymentProcessor({ webhookSecret });

  return {
    dir,
    bankingStore,
    paymentsStore,
    bankingClient,
    client,
    processor,
    close() {
      paymentsStore.close();
      bankingStore.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

test("Simulated processor: EUR deposit with FX + fee snapshot -> HMAC signed webhook -> Banking settlement -> 3-way zero-drift reconciliation", async () => {
  const env = setupPaymentsStack();
  try {
    const t0 = "2026-12-21T10:00:00.000Z";
    const t1 = "2026-12-21T10:01:00.000Z";
    const nowMs = Date.parse(t1);

    // 1. European buyer funds €100.00 (10,000 minor units) via card rail
    const quote = env.processor.quoteDeposit({ amountMinor: 10_000, currency: "EUR", rail: "card" });
    assert.equal(quote.grossUsdCents, 10_800);
    assert.equal(quote.processorFeeUsdCents, Math.round((10_800 * 290) / 10_000) + 30);
    assert.equal(quote.netUsdCents, 10_800 - quote.processorFeeUsdCents);

    const { intent } = await env.client.createDepositIntent({
      accountRef: "org:berlin_studio",
      amountMinor: quote.presentmentMinor,
      currency: quote.presentmentCurrency,
      creditsToMint: quote.creditsToMint,
      rail: "card",
      idempotencyKey: "eur_topup_001",
      createdAt: t0,
      fxSnapshot: quote,
    });
    assert.equal(intent.fxSnapshot.fxRateToUsd, 1.08);

    const charge = env.processor.createCharge({
      intentId: intent.intentId,
      accountRef: intent.accountRef,
      amountMinor: quote.presentmentMinor,
      currency: quote.presentmentCurrency,
      rail: "card",
      createdAt: t0,
    });

    // 2. Chaos check: bad signature and stale timestamp MUST be rejected (HTTP 401) with zero minted credits
    const badSig = env.processor.emitChargeWebhook(charge.chargeId, { status: "succeeded", settledAt: t1, fault: "bad_signature" });
    const badRes = await env.client.deliverSignedWebhook({
      rawBody: badSig.rawBody,
      signatureHeader: badSig.signatureHeader,
      nowMs,
    });
    assert.equal(badRes.status, 401);
    assert.equal(await env.bankingClient.balance("org:berlin_studio"), 0);

    const stale = env.processor.emitChargeWebhook(charge.chargeId, { status: "succeeded", settledAt: t1, fault: "stale_timestamp" });
    const staleRes = await env.client.deliverSignedWebhook({
      rawBody: stale.rawBody,
      signatureHeader: stale.signatureHeader,
      nowMs,
    });
    assert.equal(staleRes.status, 401);
    assert.equal(await env.bankingClient.balance("org:berlin_studio"), 0);

    // 3. Valid signed webhook settles exact net USD-cent credits in Banking
    const okEnv = env.processor.emitChargeWebhook(charge.chargeId, { status: "succeeded", settledAt: t1 });
    const okRes = await env.client.deliverSignedWebhook({
      rawBody: okEnv.rawBody,
      signatureHeader: okEnv.signatureHeader,
      nowMs,
    });
    assert.equal(okRes.status, 201);
    assert.equal(await env.bankingClient.balance("org:berlin_studio"), quote.creditsToMint);

    // 4. Duplicate signed replay is idempotent (HTTP 200, never double-mints)
    const dupRes = await env.client.deliverSignedWebhook({
      rawBody: okEnv.rawBody,
      signatureHeader: okEnv.signatureHeader,
      nowMs,
    });
    assert.equal(dupRes.status, 200);
    assert.equal(dupRes.payload.duplicate, true);
    assert.equal(await env.bankingClient.balance("org:berlin_studio"), quote.creditsToMint);

    // 5. 3-way reconciliation across Processor == Payments == Banking has zero drift
    const recon = await env.client.reconcileWithBanking({
      processorNetBackingCredits: env.processor.cashSummary().netBackingCredits,
    });
    assert.equal(recon.ok, true);
    assert.equal(recon.bankDriftCredits, 0);
    assert.equal(recon.processorDriftCredits, 0);
    assert.equal(recon.bankNetExternalBackingCredits, quote.creditsToMint);
  } finally {
    env.close();
  }
});

test("Simulated processor: payout lifecycle handles paid settlement and automatic compensating Banking refund on failure", async () => {
  const env = setupPaymentsStack();
  try {
    const t0 = "2026-12-21T12:00:00.000Z";
    const t1 = "2026-12-21T12:01:00.000Z";
    const t2 = "2026-12-21T12:05:00.000Z";
    const t3 = "2026-12-21T12:10:00.000Z";
    const t4 = "2026-12-21T12:15:00.000Z";

    // Fund account with $50.00 USD (5,000 FCR) on zero-fee sandbox rail
    const { intent } = await env.client.createDepositIntent({
      accountRef: "human:sponsor_guy",
      amountMinor: 5000,
      currency: "USD",
      creditsToMint: 5000,
      rail: "sandbox_rail",
      idempotencyKey: "usd_fund_50",
      createdAt: t0,
    });
    const charge = env.processor.createCharge({
      intentId: intent.intentId,
      accountRef: "human:sponsor_guy",
      amountMinor: 5000,
      currency: "USD",
      rail: "sandbox_rail",
      createdAt: t0,
    });
    const funded = env.processor.emitChargeWebhook(charge.chargeId, { status: "succeeded", settledAt: t1 });
    await env.client.deliverSignedWebhook({
      rawBody: funded.rawBody,
      signatureHeader: funded.signatureHeader,
      nowMs: Date.parse(t1),
    });
    assert.equal(await env.bankingClient.balance("human:sponsor_guy"), 5000);

    // Payout #1 (2,000 FCR): succeeds and clears processor + Banking cleanly
    const p1 = await env.client.requestPayout({
      accountRef: "human:sponsor_guy",
      amountCredits: 2000,
      destinationRef: "iban:DE89370400440532013000",
      rail: "bank_transfer",
      idempotencyKey: "po_good_01",
      requestedAt: t2,
    });
    assert.equal(p1.remainingBalance, 3000);
    const simP1 = env.processor.submitPayout({
      payoutId: p1.payout.payoutId,
      accountRef: "human:sponsor_guy",
      amountCredits: 2000,
      destinationRef: "iban:DE89370400440532013000",
      rail: "bank_transfer",
      submittedAt: t2,
    });
    const p1Paid = env.processor.emitPayoutWebhook(simP1.providerPayoutId, { status: "paid", resolvedAt: t3 });
    const p1Res = await env.client.deliverSignedWebhook({
      rawBody: p1Paid.rawBody,
      signatureHeader: p1Paid.signatureHeader,
      nowMs: Date.parse(t3),
    });
    assert.equal(p1Res.status, 201);
    assert.equal((await env.client.getPayout(p1.payout.payoutId)).status, "paid");

    // Payout #2 (1,500 FCR): FAILS at bank rail -> MUST automatically refund 1,500 FCR back to account
    const p2 = await env.client.requestPayout({
      accountRef: "human:sponsor_guy",
      amountCredits: 1500,
      destinationRef: "iban:CLOSED_ACCOUNT",
      rail: "bank_transfer",
      idempotencyKey: "po_bad_02",
      requestedAt: t3,
    });
    assert.equal(p2.remainingBalance, 1500);
    const simP2 = env.processor.submitPayout({
      payoutId: p2.payout.payoutId,
      accountRef: "human:sponsor_guy",
      amountCredits: 1500,
      destinationRef: "iban:CLOSED_ACCOUNT",
      rail: "bank_transfer",
      submittedAt: t3,
    });
    const p2Fail = env.processor.emitPayoutWebhook(simP2.providerPayoutId, {
      status: "failed",
      reason: "beneficiary account closed",
      resolvedAt: t4,
    });
    const p2Res = await env.client.deliverSignedWebhook({
      rawBody: p2Fail.rawBody,
      signatureHeader: p2Fail.signatureHeader,
      nowMs: Date.parse(t4),
    });
    assert.equal(p2Res.status, 201);
    assert.equal((await env.client.getPayout(p2.payout.payoutId)).status, "failed_reversed");
    assert.equal(await env.bankingClient.balance("human:sponsor_guy"), 3000, "failed payout refunded cleanly");

    // Replaying failed payout webhook NEVER double-refunds
    const p2Replay = await env.client.deliverSignedWebhook({
      rawBody: p2Fail.rawBody,
      signatureHeader: p2Fail.signatureHeader,
      nowMs: Date.parse(t4),
    });
    assert.equal(p2Replay.status, 200);
    assert.equal(p2Replay.payload.duplicate, true);
    assert.equal(await env.bankingClient.balance("human:sponsor_guy"), 3000);

    // 3-way reconciliation across Processor == Payments == Banking has zero drift (3,000 FCR net backing)
    const recon = await env.client.reconcileWithBanking({
      processorNetBackingCredits: env.processor.cashSummary().netBackingCredits,
    });
    assert.equal(recon.ok, true);
    assert.equal(recon.bankDriftCredits, 0);
    assert.equal(recon.processorDriftCredits, 0);
    assert.equal(recon.bankNetExternalBackingCredits, 3000);
    assert.equal(recon.payments.reversedPayoutCount, 1);
  } finally {
    env.close();
  }
});
