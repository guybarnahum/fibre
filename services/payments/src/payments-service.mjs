// Role in Fibre: Payments service orchestration (fibre-payments-v1, ADR-0047).
// Verifies idempotent external rail webhooks and settles cleared funds into
// the standalone Banking service via an injected bankingClient port.
import {
  assertIsoTimestamp,
  assertNonEmptyString,
  assertPositiveInt,
  sha256Digest,
} from "#core/src/economic-contracts.mjs";

export function createPaymentsService({ store, bankingClient }) {
  if (!store || typeof store.createDepositIntent !== "function") {
    throw new TypeError("Payments service requires a PaymentsStore");
  }
  if (!bankingClient || typeof bankingClient.deposit !== "function" || typeof bankingClient.transfer !== "function") {
    throw new TypeError("Payments service requires a bankingClient with deposit() and transfer()");
  }

  return Object.freeze({
    createDepositIntent(input) {
      return store.createDepositIntent(input);
    },

    getIntent(intentId) {
      return store.getIntent(intentId);
    },

    async confirmProviderWebhook({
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
    },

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
