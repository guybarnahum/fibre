// Role in Fibre: Simulated external payment processor (test/staging rail for
// fibre-payments-v1, ADR-0047). Implements real processor wire contracts
// (multi-currency FX quotes, processor fee math, charge & payout lifecycles,
// HMAC-SHA256 signed webhooks, chaos fault injection, and cash-book tracking)
// so Payments + Banking can be validated end-to-end before touching Stripe/Wise.
import {
  assertIsoTimestamp,
  assertNonEmptyString,
  assertPositiveInt,
  canonicalJson,
  sha256Digest,
  sha256Hex,
} from "#core/src/economic-contracts.mjs";
import { signWebhookPayload, WEBHOOK_SIGNATURE_HEADER } from "./webhook-signature.mjs";

export const DEFAULT_SIMULATED_FX_RATES_TO_USD = Object.freeze({
  USD: 1.0,
  EUR: 1.08,
  GBP: 1.27,
  CAD: 0.72,
  ETB: 0.0078,
});

export const DEFAULT_SIMULATED_FEE_SCHEDULE = Object.freeze({
  card: Object.freeze({ feeBps: 290, fixedUsdCents: 30 }),
  bank_transfer: Object.freeze({ feeBps: 80, fixedUsdCents: 0 }),
  sandbox_rail: Object.freeze({ feeBps: 0, fixedUsdCents: 0 }),
});

export function createSimulatedPaymentProcessor({
  provider = "simulated_processor",
  webhookSecret,
  fxRatesToUsd = DEFAULT_SIMULATED_FX_RATES_TO_USD,
  feeSchedule = DEFAULT_SIMULATED_FEE_SCHEDULE,
  creditsPerUsdCent = 1,
} = {}) {
  assertNonEmptyString("simulated processor provider", provider);
  assertNonEmptyString("simulated processor webhookSecret", webhookSecret);
  assertPositiveInt("creditsPerUsdCent", creditsPerUsdCent);

  const charges = new Map();
  const payouts = new Map();
  let eventSeq = 0;

  // Processor-side cash ledger in USD cents for 3-way reconciliation.
  const cash = {
    grossCollectedUsdCents: 0,
    feesRetainedUsdCents: 0,
    netSettledInUsdCents: 0,
    refundedUsdCents: 0,
    disputedUsdCents: 0,
    paidOutUsdCents: 0,
    pendingPayoutUsdCents: 0,
  };

  function quoteDeposit({ amountMinor, currency, rail = "card" }) {
    assertPositiveInt("quote amountMinor", amountMinor);
    const code = assertNonEmptyString("quote currency", currency).toUpperCase();
    const rate = fxRatesToUsd[code];
    if (typeof rate !== "number" || !(rate > 0)) {
      throw new TypeError(`unsupported currency for simulated processor: ${code}`);
    }
    const fee = feeSchedule[rail];
    if (!fee) {
      throw new TypeError(`unsupported rail for simulated processor: ${rail}`);
    }
    const grossUsdCents = Math.round(amountMinor * rate);
    const processorFeeUsdCents = Math.round((grossUsdCents * fee.feeBps) / 10_000) + fee.fixedUsdCents;
    const netUsdCents = grossUsdCents - processorFeeUsdCents;
    if (netUsdCents <= 0) {
      throw new RangeError(`deposit amount ${amountMinor} ${code} does not cover processor fee (${processorFeeUsdCents} USD cents)`);
    }
    return Object.freeze({
      presentmentCurrency: code,
      presentmentMinor: amountMinor,
      fxRateToUsd: rate,
      grossUsdCents,
      processorFeeUsdCents,
      netUsdCents,
      creditsToMint: netUsdCents * creditsPerUsdCent,
      rail,
    });
  }

  function buildSignedEnvelope(payload, { occurredAt, fault = null }) {
    const rawBody = JSON.stringify(payload);
    const baseSec = Math.floor(Date.parse(occurredAt) / 1000);
    const timestampSec = fault === "stale_timestamp" ? baseSec - 600 : baseSec;
    const secret = fault === "bad_signature" ? `${webhookSecret}_wrong` : webhookSecret;
    const signatureHeader = signWebhookPayload({ secret, rawBody, timestampSec });
    return Object.freeze({
      rawBody,
      signatureHeader,
      headers: Object.freeze({
        "content-type": "application/json",
        [WEBHOOK_SIGNATURE_HEADER]: signatureHeader,
      }),
      payload: Object.freeze(payload),
    });
  }

  function createCharge({ intentId, accountRef, amountMinor, currency, rail = "card", createdAt }) {
    assertNonEmptyString("charge intentId", intentId);
    assertNonEmptyString("charge accountRef", accountRef);
    assertIsoTimestamp("charge createdAt", createdAt);
    const quote = quoteDeposit({ amountMinor, currency, rail });
    const chargeId = `chg_sim_${sha256Hex(canonicalJson({ intentId, accountRef, createdAt })).slice(0, 24)}`;
    const record = {
      chargeId,
      intentId,
      accountRef,
      quote,
      status: "pending",
      createdAt,
      settledAt: null,
    };
    charges.set(chargeId, record);
    return Object.freeze({ ...record });
  }

  function emitChargeWebhook(chargeId, {
    status = "succeeded",
    settledAt,
    providerEventId = null,
    fault = null,
  }) {
    const charge = charges.get(chargeId);
    if (!charge) throw new TypeError(`simulated charge ${chargeId} not found`);
    assertIsoTimestamp("charge webhook settledAt", settledAt);

    const eventId = providerEventId ?? `evt_sim_chg_${++eventSeq}_${chargeId.slice(-8)}`;
    const isDuplicateReplay = fault === "duplicate_delivery";
    if (!isDuplicateReplay && fault !== "bad_signature" && fault !== "stale_timestamp") {
      if (status === "succeeded" && charge.status === "pending") {
        charge.status = "succeeded";
        charge.settledAt = settledAt;
        cash.grossCollectedUsdCents += charge.quote.grossUsdCents;
        cash.feesRetainedUsdCents += charge.quote.processorFeeUsdCents;
        cash.netSettledInUsdCents += charge.quote.netUsdCents;
      } else if (status === "failed" && charge.status === "pending") {
        charge.status = "failed";
      } else if (status === "refunded" && charge.status === "succeeded") {
        charge.status = "refunded";
        cash.refundedUsdCents += charge.quote.netUsdCents;
      } else if (status === "disputed" && charge.status === "succeeded") {
        charge.status = "disputed";
        cash.disputedUsdCents += charge.quote.netUsdCents;
      }
    }

    const payload = {
      eventKind: "deposit",
      provider,
      providerEventId: eventId,
      intentId: charge.intentId,
      status,
      settledAt,
      payloadDigest: sha256Digest({
        provider,
        providerEventId: eventId,
        intentId: charge.intentId,
        status,
        settledAt,
      }),
    };
    return buildSignedEnvelope(payload, { occurredAt: settledAt, fault });
  }

  function submitPayout({ payoutId, accountRef, amountCredits, destinationRef, rail, submittedAt }) {
    assertNonEmptyString("simulated payoutId", payoutId);
    assertNonEmptyString("simulated accountRef", accountRef);
    assertPositiveInt("simulated amountCredits", amountCredits);
    assertNonEmptyString("simulated destinationRef", destinationRef);
    assertNonEmptyString("simulated rail", rail);
    assertIsoTimestamp("simulated submittedAt", submittedAt);

    const usdCents = Math.round(amountCredits / creditsPerUsdCent);
    const providerPayoutId = `po_sim_${sha256Hex(canonicalJson({ payoutId, destinationRef, submittedAt })).slice(0, 24)}`;
    const record = {
      providerPayoutId,
      payoutId,
      accountRef,
      amountCredits,
      usdCents,
      destinationRef,
      rail,
      status: "submitted",
      submittedAt,
      resolvedAt: null,
    };
    payouts.set(providerPayoutId, record);
    cash.pendingPayoutUsdCents += usdCents;
    return Object.freeze({ ...record });
  }

  function emitPayoutWebhook(providerPayoutId, {
    status = "paid",
    resolvedAt,
    reason = null,
    providerEventId = null,
    fault = null,
  }) {
    const payout = payouts.get(providerPayoutId);
    if (!payout) throw new TypeError(`simulated payout ${providerPayoutId} not found`);
    assertIsoTimestamp("payout webhook resolvedAt", resolvedAt);

    const eventId = providerEventId ?? `evt_sim_po_${++eventSeq}_${providerPayoutId.slice(-8)}`;
    const isDuplicateReplay = fault === "duplicate_delivery";
    if (!isDuplicateReplay && fault !== "bad_signature" && fault !== "stale_timestamp") {
      if (payout.status === "submitted") {
        cash.pendingPayoutUsdCents -= payout.usdCents;
        if (status === "paid") {
          payout.status = "paid";
          payout.resolvedAt = resolvedAt;
          cash.paidOutUsdCents += payout.usdCents;
        } else if (status === "failed" || status === "reversed") {
          payout.status = status;
          payout.resolvedAt = resolvedAt;
        }
      }
    }

    const payload = {
      eventKind: "payout",
      provider,
      providerEventId: eventId,
      payoutId: payout.payoutId,
      providerPayoutId,
      status,
      reason: reason ?? `Simulated processor payout ${status}`,
      occurredAt: resolvedAt,
    };
    return buildSignedEnvelope(payload, { occurredAt: resolvedAt, fault });
  }

  function cashSummary() {
    // Net cash held at the processor backing Fibre Credits (excluding pending payouts still locked in clearing).
    const netBackingUsdCents = cash.netSettledInUsdCents - cash.paidOutUsdCents - cash.pendingPayoutUsdCents;
    return Object.freeze({
      provider,
      ...cash,
      netBackingUsdCents,
      netBackingCredits: netBackingUsdCents * creditsPerUsdCent,
    });
  }

  return Object.freeze({
    provider,
    quoteDeposit,
    createCharge,
    emitChargeWebhook,
    submitPayout,
    emitPayoutWebhook,
    cashSummary,
  });
}
