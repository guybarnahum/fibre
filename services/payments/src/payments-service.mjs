// Role in Fibre: Payments service orchestration (fibre-payments-v1, ADR-0047).
// Verifies HMAC-signed idempotent external rail webhooks, settles cleared funds
// into Banking, manages payout outcome transitions (with automatic compensating
// refund on failed/reversed payouts), and runs 3-way reconciliation against Banking.
import {
  assertIsoTimestamp,
  assertNonEmptyString,
  assertPositiveInt,
  sha256Digest,
} from "#core/src/economic-contracts.mjs";
import {
  DEFAULT_WEBHOOK_TOLERANCE_SEC,
  verifyWebhookSignature,
  WebhookSignatureError,
} from "./webhook-signature.mjs";

export function createPaymentsService({
  store,
  bankingClient,
  webhookSecret = null,
  webhookToleranceSec = DEFAULT_WEBHOOK_TOLERANCE_SEC,
  clock = () => Date.now(),
}) {
  if (!store || typeof store.createDepositIntent !== "function") {
    throw new TypeError("Payments service requires a PaymentsStore");
  }
  if (!bankingClient || typeof bankingClient.deposit !== "function" || typeof bankingClient.transfer !== "function") {
    throw new TypeError("Payments service requires a bankingClient with deposit() and transfer()");
  }

  async function confirmProviderWebhook({
    provider,
    providerEventId,
    intentId,
    status,
    settledAt,
    payloadDigest = null,
  }) {
    assertIsoTimestamp("webhook settledAt", settledAt);
    const intent = store.getIntent(intentId);
    if (intent === null) throw new TypeError(`payment intent ${intentId} was not found`);
    const digest = payloadDigest ?? sha256Digest({ provider, providerEventId, intentId, status, settledAt });
    const { event, duplicate } = store.recordWebhookEvent({
      provider,
      providerEventId,
      intentId,
      status,
      payloadDigest: digest,
      receivedAt: settledAt,
    });
    if (status !== "succeeded") {
      return Object.freeze({ event, duplicate, settlement: null, bankDeposit: null });
    }
    const existingSettlement = store.getSettlementForIntent(intentId);
    if (existingSettlement !== null) {
      return Object.freeze({ event, duplicate, settlement: existingSettlement, bankDeposit: null });
    }
    const bankDeposit = await bankingClient.deposit({
      accountRef: intent.accountRef,
      amount: intent.creditsToMint,
      refId: `payment_intent:${intent.intentId}`,
      occurredAt: settledAt,
      note: `Cleared ${intent.rail} deposit (${intent.currency} ${intent.amountMinor}) via ${provider}`,
    });
    const { settlement } = store.recordSettlement({
      intentId: intent.intentId,
      providerEventId,
      bankJournalId: bankDeposit.journal.journalId,
      creditsMinted: intent.creditsToMint,
      settledAt,
    });
    return Object.freeze({ event, duplicate, settlement, bankDeposit });
  }

  async function confirmPayoutOutcome({
    payoutId,
    providerPayoutId = null,
    status,
    reason = null,
    occurredAt,
  }) {
    assertNonEmptyString("payout outcome payoutId", payoutId);
    assertIsoTimestamp("payout outcome occurredAt", occurredAt);
    if (!["submitted", "paid", "failed", "reversed"].includes(status)) {
      throw new TypeError(`payout outcome status is invalid: ${status}`);
    }
    const payout = store.getPayout(payoutId);
    if (payout === null) throw new TypeError(`payout ${payoutId} was not found`);

    if (status === "submitted" || status === "paid") {
      const { transition, created } = store.recordPayoutTransition({
        payoutId,
        status,
        providerPayoutId,
        reason,
        occurredAt,
      });
      return Object.freeze({
        payout,
        transition,
        duplicate: !created,
        refundTransfer: null,
      });
    }

    // Failed or reversed payout: idempotently post compensating refund from clearing -> account.
    const existing = store.getPayoutTransition(payoutId, "failed_reversed");
    if (existing !== null) {
      return Object.freeze({
        payout,
        transition: existing,
        duplicate: true,
        refundTransfer: null,
      });
    }
    const refundTransfer = await bankingClient.transfer({
      fromRef: "system:payment_clearing",
      toRef: payout.accountRef,
      amount: payout.amountCredits,
      kind: "payout_reversal",
      refId: `payout_refund:${payout.payoutId}`,
      occurredAt,
      note: `Compensating refund for ${status} payout ${payout.payoutId}: ${reason ?? "processor rejection"}`,
    });
    const { transition, created } = store.recordPayoutTransition({
      payoutId,
      status: "failed_reversed",
      providerPayoutId,
      refundBankJournalId: refundTransfer.journal.journalId,
      reason: reason ?? `payout ${status}`,
      occurredAt,
    });
    return Object.freeze({
      payout,
      transition,
      duplicate: !created,
      refundTransfer,
    });
  }

  async function verifyAndHandleSignedWebhook({ rawBody, signatureHeader, nowMs = clock() }) {
    if (typeof webhookSecret !== "string" || webhookSecret.trim() === "") {
      throw new WebhookSignatureError("webhookSecret is not configured on Payments service");
    }
    const nowSec = Math.floor(Number(nowMs) / 1000);
    verifyWebhookSignature({
      secret: webhookSecret,
      rawBody,
      signatureHeader,
      nowSec,
      toleranceSec: webhookToleranceSec,
    });
    let payload;
    try {
      payload = JSON.parse(rawBody);
    } catch {
      throw new TypeError("signed webhook body must be valid JSON");
    }
    if (payload?.eventKind === "payout") {
      return confirmPayoutOutcome(payload);
    }
    return confirmProviderWebhook(payload);
  }

  async function reconcileWithBanking({ processorNetBackingCredits = null } = {}) {
    if (processorNetBackingCredits !== null && !Number.isSafeInteger(processorNetBackingCredits)) {
      throw new TypeError("processorNetBackingCredits must be a safe integer or null");
    }
    const payments = store.reconciliationSnapshot();
    const [trialBalance, clearingBalance] = await Promise.all([
      bankingClient.verifyTrialBalance(),
      bankingClient.balance("system:payment_clearing"),
    ]);
    // In Banking, deposits debit system:payment_clearing (-amount) and payouts credit it (+amount).
    const bankNetExternalBackingCredits = -clearingBalance;
    const bankDriftCredits = bankNetExternalBackingCredits - payments.netExpectedClearingCredits;
    const processorDriftCredits = processorNetBackingCredits === null
      ? 0
      : processorNetBackingCredits - bankNetExternalBackingCredits;
    const ok = trialBalance.balanced === true && bankDriftCredits === 0 && processorDriftCredits === 0;
    return Object.freeze({
      ok,
      bankBalanced: trialBalance.balanced,
      payments,
      bankNetExternalBackingCredits,
      bankDriftCredits,
      processorNetBackingCredits,
      processorDriftCredits,
    });
  }

  return Object.freeze({
    createDepositIntent(input) {
      return store.createDepositIntent(input);
    },

    getIntent(intentId) {
      return store.getIntent(intentId);
    },

    getPayout(payoutId) {
      const payout = store.getPayout(payoutId);
      if (payout === null) return null;
      const latest = store.latestPayoutTransition(payoutId);
      return Object.freeze({
        ...payout,
        status: latest?.status ?? "requested",
        latestTransition: latest,
      });
    },

    confirmProviderWebhook,
    confirmPayoutOutcome,
    verifyAndHandleSignedWebhook,
    reconcileWithBanking,

    async requestPayout({ accountRef, amountCredits, destinationRef, rail, idempotencyKey, requestedAt }) {
      assertPositiveInt("payout amountCredits", amountCredits);
      assertNonEmptyString("payout idempotencyKey", idempotencyKey);
      assertIsoTimestamp("payout requestedAt", requestedAt);
      const debit = await bankingClient.transfer({
        fromRef: accountRef,
        toRef: "system:payment_clearing",
        amount: amountCredits,
        kind: "payout_clearing",
        refId: `payout:${idempotencyKey}`,
        occurredAt: requestedAt,
        note: `Outbound ${rail} payout to ${destinationRef}`,
      });
      const { payout, created } = store.recordPayout({
        idempotencyKey,
        accountRef,
        amountCredits,
        destinationRef,
        rail,
        bankJournalId: debit.journal.journalId,
        requestedAt,
      });
      return Object.freeze({ payout, created, remainingBalance: debit.fromBalance });
    },
  });
}
