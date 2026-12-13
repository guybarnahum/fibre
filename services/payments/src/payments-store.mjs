// Role in Fibre: Payments service durable store (fibre-payments-v1, ADR-0047).
// Owns external payment-rail deposit intents, idempotent provider webhooks,
// immutable settlement receipts, and outbound payout requests. Isolates
// external payment processor state from Banking and World Kernel.
//
// Where this sits in Fibre:
//   Standalone Payments service persistence (separate SQLite/DO state scope
//   from Banking and World Kernel). Holds the 5 append-only payment tables
//   (`payment_intents`, `payment_webhook_events`, `payment_settlements`,
//   `payment_payouts`, `payment_payout_transitions`) guarded by `no_update`
//   and `no_delete` SQLite triggers.
//
// Key financial invariants:
//   - Every write runs read-check-insert atomically inside `database.transaction`.
//   - Replaying an existing idempotency key or provider event with identical
//     material fields returns idempotently (`created: false` / `duplicate: true`);
//     reusing a key with conflicting financial fields throws (HTTP 409 Conflict).
//   - A payout can reach at most ONE terminal state (`paid` XOR `failed_reversed`),
//     enforced transactionally to prevent paying out AND refunding the same funds.
//   - `netExpectedClearingCredits = minted - payoutRequested + payoutReversed`
//     reconciles against `-balance("system:payment_clearing")` in Banking.
import {
  FIBRE_WORLD_STATE_REQUIREMENTS,
  requireInfraCapabilities,
  requireTransactionalStateGuarantees,
} from "#infra";
import {
  assertActorRef,
  assertIsoTimestamp,
  assertNonEmptyString,
  assertPlainObject,
  assertPositiveInt,
  canonicalJson,
  sha256Digest,
  sha256Hex,
} from "#core/src/economic-contracts.mjs";

export const PAYMENT_RAILS = Object.freeze(["card", "bank_transfer", "sandbox_rail"]);
export const WEBHOOK_STATUSES = Object.freeze(["succeeded", "failed", "refunded", "disputed"]);
export const PAYOUT_TRANSITION_STATUSES = Object.freeze(["submitted", "paid", "failed_reversed"]);

function openPaymentsDatabase(storage, { readOnly = false } = {}) {
  assertPlainObject("Payments storage", storage);
  const { infraDriver, stateScopeId } = storage;
  assertNonEmptyString("Payments storage.stateScopeId", stateScopeId);
  const infra = requireInfraCapabilities(infraDriver, "state");
  requireTransactionalStateGuarantees(infra.state, stateScopeId, FIBRE_WORLD_STATE_REQUIREMENTS);
  return infra.state.open(stateScopeId, { readOnly });
}

export class PaymentsStore {
  #database;

  constructor(storage) {
    this.#database = openPaymentsDatabase(storage);
    try {
      if (!storage.schemaReady) {
        this.#database.exec(`
          CREATE TABLE IF NOT EXISTS payment_intents (
            intent_id TEXT PRIMARY KEY,
            idempotency_key TEXT NOT NULL UNIQUE,
            account_ref TEXT NOT NULL,
            amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
            currency TEXT NOT NULL,
            credits_to_mint INTEGER NOT NULL CHECK (credits_to_mint > 0),
            rail TEXT NOT NULL,
            created_at TEXT NOT NULL,
            record_json TEXT NOT NULL CHECK (json_valid(record_json)),
            record_digest TEXT NOT NULL CHECK (record_digest LIKE 'sha256:%')
          ) STRICT;

          CREATE TABLE IF NOT EXISTS payment_webhook_events (
            event_id TEXT PRIMARY KEY,
            provider TEXT NOT NULL,
            provider_event_id TEXT NOT NULL,
            intent_id TEXT NOT NULL,
            status TEXT NOT NULL CHECK (status IN ('succeeded','failed','refunded','disputed')),
            payload_digest TEXT NOT NULL CHECK (payload_digest LIKE 'sha256:%'),
            received_at TEXT NOT NULL,
            record_json TEXT NOT NULL CHECK (json_valid(record_json)),
            UNIQUE (provider, provider_event_id),
            FOREIGN KEY (intent_id) REFERENCES payment_intents(intent_id)
          ) STRICT;

          CREATE TABLE IF NOT EXISTS payment_settlements (
            settlement_id TEXT PRIMARY KEY,
            intent_id TEXT NOT NULL UNIQUE,
            provider_event_id TEXT NOT NULL,
            bank_journal_id TEXT NOT NULL,
            credits_minted INTEGER NOT NULL CHECK (credits_minted > 0),
            settled_at TEXT NOT NULL,
            record_json TEXT NOT NULL CHECK (json_valid(record_json)),
            record_digest TEXT NOT NULL CHECK (record_digest LIKE 'sha256:%'),
            FOREIGN KEY (intent_id) REFERENCES payment_intents(intent_id)
          ) STRICT;

          CREATE TABLE IF NOT EXISTS payment_payouts (
            payout_id TEXT PRIMARY KEY,
            idempotency_key TEXT NOT NULL UNIQUE,
            account_ref TEXT NOT NULL,
            amount_credits INTEGER NOT NULL CHECK (amount_credits > 0),
            destination_ref TEXT NOT NULL,
            rail TEXT NOT NULL,
            bank_journal_id TEXT NOT NULL,
            requested_at TEXT NOT NULL,
            record_json TEXT NOT NULL CHECK (json_valid(record_json)),
            record_digest TEXT NOT NULL CHECK (record_digest LIKE 'sha256:%')
          ) STRICT;

          CREATE TABLE IF NOT EXISTS payment_payout_transitions (
            transition_id TEXT PRIMARY KEY,
            payout_id TEXT NOT NULL,
            status TEXT NOT NULL CHECK (status IN ('submitted','paid','failed_reversed')),
            provider_payout_id TEXT,
            refund_bank_journal_id TEXT,
            occurred_at TEXT NOT NULL,
            record_json TEXT NOT NULL CHECK (json_valid(record_json)),
            record_digest TEXT NOT NULL CHECK (record_digest LIKE 'sha256:%'),
            UNIQUE (payout_id, status),
            FOREIGN KEY (payout_id) REFERENCES payment_payouts(payout_id)
          ) STRICT;

          CREATE TRIGGER IF NOT EXISTS payment_intents_no_update BEFORE UPDATE ON payment_intents BEGIN SELECT RAISE(ABORT, 'payment_intents is append-only'); END;
          CREATE TRIGGER IF NOT EXISTS payment_intents_no_delete BEFORE DELETE ON payment_intents BEGIN SELECT RAISE(ABORT, 'payment_intents is append-only'); END;
          CREATE TRIGGER IF NOT EXISTS payment_webhook_events_no_update BEFORE UPDATE ON payment_webhook_events BEGIN SELECT RAISE(ABORT, 'payment_webhook_events is append-only'); END;
          CREATE TRIGGER IF NOT EXISTS payment_webhook_events_no_delete BEFORE DELETE ON payment_webhook_events BEGIN SELECT RAISE(ABORT, 'payment_webhook_events is append-only'); END;
          CREATE TRIGGER IF NOT EXISTS payment_settlements_no_update BEFORE UPDATE ON payment_settlements BEGIN SELECT RAISE(ABORT, 'payment_settlements is append-only'); END;
          CREATE TRIGGER IF NOT EXISTS payment_settlements_no_delete BEFORE DELETE ON payment_settlements BEGIN SELECT RAISE(ABORT, 'payment_settlements is append-only'); END;
          CREATE TRIGGER IF NOT EXISTS payment_payouts_no_update BEFORE UPDATE ON payment_payouts BEGIN SELECT RAISE(ABORT, 'payment_payouts is append-only'); END;
          CREATE TRIGGER IF NOT EXISTS payment_payouts_no_delete BEFORE DELETE ON payment_payouts BEGIN SELECT RAISE(ABORT, 'payment_payouts is append-only'); END;
          CREATE TRIGGER IF NOT EXISTS payment_payout_transitions_no_update BEFORE UPDATE ON payment_payout_transitions BEGIN SELECT RAISE(ABORT, 'payment_payout_transitions is append-only'); END;
          CREATE TRIGGER IF NOT EXISTS payment_payout_transitions_no_delete BEFORE DELETE ON payment_payout_transitions BEGIN SELECT RAISE(ABORT, 'payment_payout_transitions is append-only'); END;
        `);
      }
    } catch (error) {
      this.#database.close();
      throw error;
    }
  }

  close() { this.#database.close(); }

  // -------------------------------------------------------------------------
  // Deposit Intents, Provider Webhooks & Settlement Receipts
  // -------------------------------------------------------------------------

  createDepositIntent({
    accountRef,
    amountMinor,
    currency,
    creditsToMint,
    rail,
    idempotencyKey,
    createdAt,
    fxSnapshot = null,
  }) {
    const account = assertActorRef("intent accountRef", accountRef);
    assertPositiveInt("intent amountMinor", amountMinor);
    const cleanCurrency = assertNonEmptyString("intent currency", currency).toUpperCase();
    assertPositiveInt("intent creditsToMint", creditsToMint);
    if (!PAYMENT_RAILS.includes(rail)) {
      throw new TypeError(`payment rail is invalid: ${rail}`);
    }
    const idem = assertNonEmptyString("intent idempotencyKey", idempotencyKey);
    assertIsoTimestamp("intent createdAt", createdAt);
    if (fxSnapshot !== null) assertPlainObject("intent fxSnapshot", fxSnapshot);

    const intentId = `pay_int_${sha256Hex(canonicalJson({ idem, account, amountMinor, cleanCurrency, creditsToMint })).slice(0, 48)}`;
    const record = Object.freeze({
      intentId,
      idempotencyKey: idem,
      accountRef: account,
      amountMinor,
      currency: cleanCurrency,
      creditsToMint,
      rail,
      createdAt,
      ...(fxSnapshot === null ? {} : { fxSnapshot: Object.freeze({ ...fxSnapshot }) }),
    });
    const recordJson = canonicalJson(record);
    const recordDigest = sha256Digest(record);

    return this.#database.transaction(() => {
      const prior = this.#database.prepare(
        "SELECT record_json,record_digest FROM payment_intents WHERE idempotency_key=?",
      ).get(idem);
      if (prior !== undefined) {
        const existing = JSON.parse(prior.record_json);
        if (sha256Digest(existing) !== prior.record_digest) throw new Error("payment intent digest mismatch");
        if (
          existing.accountRef !== account
          || existing.amountMinor !== amountMinor
          || existing.currency !== cleanCurrency
          || existing.creditsToMint !== creditsToMint
          || existing.rail !== rail
          || canonicalJson(existing.fxSnapshot ?? null) !== canonicalJson(fxSnapshot)
        ) {
          throw new Error(`deposit intent idempotencyKey ${idem} conflicts with existing intent`);
        }
        return Object.freeze({ intent: Object.freeze(existing), created: false });
      }
      this.#database.prepare(`
        INSERT INTO payment_intents(
          intent_id,idempotency_key,account_ref,amount_minor,currency,credits_to_mint,rail,created_at,record_json,record_digest
        ) VALUES (?,?,?,?,?,?,?,?,?,?)
      `).run(
        record.intentId,
        record.idempotencyKey,
        record.accountRef,
        record.amountMinor,
        record.currency,
        record.creditsToMint,
        record.rail,
        record.createdAt,
        recordJson,
        recordDigest,
      );
      return Object.freeze({ intent: record, created: true });
    });
  }

  getIntent(intentId) {
    assertNonEmptyString("intentId", intentId);
    const row = this.#database.prepare("SELECT record_json,record_digest FROM payment_intents WHERE intent_id=?").get(intentId);
    if (row === undefined) return null;
    const parsed = JSON.parse(row.record_json);
    if (sha256Digest(parsed) !== row.record_digest) throw new Error("payment intent digest mismatch");
    return Object.freeze(parsed);
  }

  getSettlementForIntent(intentId) {
    assertNonEmptyString("intentId", intentId);
    const row = this.#database.prepare(
      "SELECT record_json,record_digest FROM payment_settlements WHERE intent_id=?",
    ).get(intentId);
    if (row === undefined) return null;
    const parsed = JSON.parse(row.record_json);
    if (sha256Digest(parsed) !== row.record_digest) throw new Error("payment settlement digest mismatch");
    return Object.freeze(parsed);
  }

  recordWebhookEvent({ provider, providerEventId, intentId, status, payloadDigest, receivedAt }) {
    const cleanProvider = assertNonEmptyString("webhook provider", provider);
    const cleanEventId = assertNonEmptyString("webhook providerEventId", providerEventId);
    assertNonEmptyString("webhook intentId", intentId);
    if (!WEBHOOK_STATUSES.includes(status)) throw new TypeError(`webhook status is invalid: ${status}`);
    const cleanDigest = assertNonEmptyString("webhook payloadDigest", payloadDigest);
    if (!cleanDigest.startsWith("sha256:")) throw new TypeError("webhook payloadDigest must start with sha256:");
    assertIsoTimestamp("webhook receivedAt", receivedAt);

    const eventId = `pay_evt_${sha256Hex(canonicalJson({ cleanProvider, cleanEventId })).slice(0, 48)}`;
    const record = Object.freeze({
      eventId,
      provider: cleanProvider,
      providerEventId: cleanEventId,
      intentId,
      status,
      payloadDigest: cleanDigest,
      receivedAt,
    });
    const recordJson = canonicalJson(record);

    return this.#database.transaction(() => {
      const prior = this.#database.prepare(
        "SELECT record_json FROM payment_webhook_events WHERE provider=? AND provider_event_id=?",
      ).get(cleanProvider, cleanEventId);
      if (prior !== undefined) {
        const existing = JSON.parse(prior.record_json);
        if (
          existing.intentId !== intentId
          || existing.status !== status
          || existing.payloadDigest !== cleanDigest
        ) {
          throw new Error(`webhook event ${cleanProvider}/${cleanEventId} conflicts with previously recorded event`);
        }
        return Object.freeze({ event: Object.freeze(existing), duplicate: true });
      }
      this.#database.prepare(`
        INSERT INTO payment_webhook_events(
          event_id,provider,provider_event_id,intent_id,status,payload_digest,received_at,record_json
        ) VALUES (?,?,?,?,?,?,?,?)
      `).run(
        record.eventId,
        record.provider,
        record.providerEventId,
        record.intentId,
        record.status,
        record.payloadDigest,
        record.receivedAt,
        recordJson,
      );
      return Object.freeze({ event: record, duplicate: false });
    });
  }

  recordSettlement({ intentId, providerEventId, bankJournalId, creditsMinted, settledAt }) {
    assertNonEmptyString("settlement intentId", intentId);
    assertNonEmptyString("settlement providerEventId", providerEventId);
    assertNonEmptyString("settlement bankJournalId", bankJournalId);
    assertPositiveInt("settlement creditsMinted", creditsMinted);
    assertIsoTimestamp("settlement settledAt", settledAt);

    const settlementId = `pay_stl_${sha256Hex(canonicalJson({ intentId, bankJournalId })).slice(0, 48)}`;
    const record = Object.freeze({
      settlementId,
      intentId,
      providerEventId,
      bankJournalId,
      creditsMinted,
      settledAt,
    });
    const recordJson = canonicalJson(record);
    const recordDigest = sha256Digest(record);

    return this.#database.transaction(() => {
      const existing = this.getSettlementForIntent(intentId);
      if (existing !== null) {
        if (
          existing.bankJournalId !== bankJournalId
          || existing.creditsMinted !== creditsMinted
        ) {
          throw new Error(`settlement for intent ${intentId} conflicts with existing settlement`);
        }
        return Object.freeze({ settlement: existing, created: false });
      }
      this.#database.prepare(`
        INSERT INTO payment_settlements(
          settlement_id,intent_id,provider_event_id,bank_journal_id,credits_minted,settled_at,record_json,record_digest
        ) VALUES (?,?,?,?,?,?,?,?)
      `).run(
        record.settlementId,
        record.intentId,
        record.providerEventId,
        record.bankJournalId,
        record.creditsMinted,
        record.settledAt,
        recordJson,
        recordDigest,
      );
      return Object.freeze({ settlement: record, created: true });
    });
  }

  // -------------------------------------------------------------------------
  // Outbound Payouts, Terminal State Transitions & Clearing Reconciliation
  // -------------------------------------------------------------------------

  recordPayout({ idempotencyKey, accountRef, amountCredits, destinationRef, rail, bankJournalId, requestedAt }) {
    const idem = assertNonEmptyString("payout idempotencyKey", idempotencyKey);
    const account = assertActorRef("payout accountRef", accountRef);
    assertPositiveInt("payout amountCredits", amountCredits);
    const dest = assertNonEmptyString("payout destinationRef", destinationRef);
    if (!PAYMENT_RAILS.includes(rail)) throw new TypeError(`payout rail is invalid: ${rail}`);
    assertNonEmptyString("payout bankJournalId", bankJournalId);
    assertIsoTimestamp("payout requestedAt", requestedAt);

    const payoutId = `pay_out_${sha256Hex(canonicalJson({ idem, account, amountCredits, dest })).slice(0, 48)}`;
    const record = Object.freeze({
      payoutId,
      idempotencyKey: idem,
      accountRef: account,
      amountCredits,
      destinationRef: dest,
      rail,
      bankJournalId,
      requestedAt,
    });
    const recordJson = canonicalJson(record);
    const recordDigest = sha256Digest(record);

    return this.#database.transaction(() => {
      const prior = this.#database.prepare(
        "SELECT record_json,record_digest FROM payment_payouts WHERE idempotency_key=?",
      ).get(idem);
      if (prior !== undefined) {
        const existing = JSON.parse(prior.record_json);
        if (sha256Digest(existing) !== prior.record_digest) throw new Error("payout digest mismatch");
        if (
          existing.accountRef !== account
          || existing.amountCredits !== amountCredits
          || existing.destinationRef !== dest
          || existing.rail !== rail
          || existing.bankJournalId !== bankJournalId
        ) {
          throw new Error(`payout idempotencyKey ${idem} conflicts with existing payout`);
        }
        return Object.freeze({ payout: Object.freeze(existing), created: false });
      }
      this.#database.prepare(`
        INSERT INTO payment_payouts(
          payout_id,idempotency_key,account_ref,amount_credits,destination_ref,rail,bank_journal_id,requested_at,record_json,record_digest
        ) VALUES (?,?,?,?,?,?,?,?,?,?)
      `).run(
        record.payoutId,
        record.idempotencyKey,
        record.accountRef,
        record.amountCredits,
        record.destinationRef,
        record.rail,
        record.bankJournalId,
        record.requestedAt,
        recordJson,
        recordDigest,
      );
      return Object.freeze({ payout: record, created: true });
    });
  }

  getPayout(payoutId) {
    assertNonEmptyString("payoutId", payoutId);
    const row = this.#database.prepare(
      "SELECT record_json,record_digest FROM payment_payouts WHERE payout_id=?",
    ).get(payoutId);
    if (row === undefined) return null;
    const parsed = JSON.parse(row.record_json);
    if (sha256Digest(parsed) !== row.record_digest) throw new Error("payout digest mismatch");
    return Object.freeze(parsed);
  }

  getPayoutTransition(payoutId, status) {
    assertNonEmptyString("payoutId", payoutId);
    if (!PAYOUT_TRANSITION_STATUSES.includes(status)) {
      throw new TypeError(`payout transition status is invalid: ${status}`);
    }
    const row = this.#database.prepare(
      "SELECT record_json,record_digest FROM payment_payout_transitions WHERE payout_id=? AND status=?",
    ).get(payoutId, status);
    if (row === undefined) return null;
    const parsed = JSON.parse(row.record_json);
    if (sha256Digest(parsed) !== row.record_digest) throw new Error("payout transition digest mismatch");
    return Object.freeze(parsed);
  }

  latestPayoutTransition(payoutId) {
    assertNonEmptyString("payoutId", payoutId);
    const row = this.#database.prepare(
      "SELECT record_json,record_digest FROM payment_payout_transitions WHERE payout_id=? ORDER BY occurred_at DESC, transition_id DESC LIMIT 1",
    ).get(payoutId);
    if (row === undefined) return null;
    const parsed = JSON.parse(row.record_json);
    if (sha256Digest(parsed) !== row.record_digest) throw new Error("payout transition digest mismatch");
    return Object.freeze(parsed);
  }

  recordPayoutTransition({
    payoutId,
    status,
    providerPayoutId = null,
    refundBankJournalId = null,
    reason = null,
    occurredAt,
  }) {
    assertNonEmptyString("payout transition payoutId", payoutId);
    if (!PAYOUT_TRANSITION_STATUSES.includes(status)) {
      throw new TypeError(`payout transition status is invalid: ${status}`);
    }
    assertIsoTimestamp("payout transition occurredAt", occurredAt);
    const normalizedProviderPayoutId = providerPayoutId === null
      ? null
      : assertNonEmptyString("providerPayoutId", providerPayoutId);
    const normalizedRefundBankJournalId = refundBankJournalId === null
      ? null
      : assertNonEmptyString("refundBankJournalId", refundBankJournalId);
    const normalizedReason = reason === null || reason === undefined ? null : String(reason).trim() || null;

    const transitionId = `pay_ptr_${sha256Hex(canonicalJson({ payoutId, status, occurredAt })).slice(0, 48)}`;
    const record = Object.freeze({
      transitionId,
      payoutId,
      status,
      providerPayoutId: normalizedProviderPayoutId,
      refundBankJournalId: normalizedRefundBankJournalId,
      reason: normalizedReason,
      occurredAt,
    });
    const recordJson = canonicalJson(record);
    const recordDigest = sha256Digest(record);

    // Transactionally enforce mutual exclusion between `paid` and `failed_reversed`
    // so concurrent webhook/reconciler deliveries cannot both pay out and refund.
    return this.#database.transaction(() => {
      const payout = this.getPayout(payoutId);
      if (payout === null) throw new TypeError(`payout ${payoutId} was not found`);

      const existing = this.getPayoutTransition(payoutId, status);
      if (existing !== null) {
        if (
          (normalizedRefundBankJournalId !== null
            && existing.refundBankJournalId !== null
            && existing.refundBankJournalId !== normalizedRefundBankJournalId)
          || (normalizedProviderPayoutId !== null
            && existing.providerPayoutId !== null
            && existing.providerPayoutId !== normalizedProviderPayoutId)
        ) {
          throw new Error(`payout ${payoutId} transition ${status} conflicts with recorded transition`);
        }
        return Object.freeze({ transition: existing, created: false });
      }

      const terminalPaid = this.getPayoutTransition(payoutId, "paid");
      const terminalFailed = this.getPayoutTransition(payoutId, "failed_reversed");
      if ((status === "paid" && terminalFailed !== null) || (status === "failed_reversed" && terminalPaid !== null)) {
        throw new Error(`payout ${payoutId} already reached conflicting terminal state`);
      }

      this.#database.prepare(`
        INSERT INTO payment_payout_transitions(
          transition_id,payout_id,status,provider_payout_id,refund_bank_journal_id,occurred_at,record_json,record_digest
        ) VALUES (?,?,?,?,?,?,?,?)
      `).run(
        record.transitionId,
        record.payoutId,
        record.status,
        record.providerPayoutId,
        record.refundBankJournalId,
        record.occurredAt,
        recordJson,
        recordDigest,
      );
      return Object.freeze({ transition: record, created: true });
    });
  }

  reconciliationSnapshot() {
    const settled = this.#database.prepare(
      "SELECT COUNT(*) AS count, COALESCE(SUM(credits_minted), 0) AS total FROM payment_settlements",
    ).get();
    const payouts = this.#database.prepare(
      "SELECT COUNT(*) AS count, COALESCE(SUM(amount_credits), 0) AS total FROM payment_payouts",
    ).get();
    const reversed = this.#database.prepare(`
      SELECT COUNT(*) AS count, COALESCE(SUM(p.amount_credits), 0) AS total
      FROM payment_payout_transitions t
      JOIN payment_payouts p ON p.payout_id = t.payout_id
      WHERE t.status = 'failed_reversed'
    `).get();
    const paidOut = this.#database.prepare(`
      SELECT COUNT(*) AS count, COALESCE(SUM(p.amount_credits), 0) AS total
      FROM payment_payout_transitions t
      JOIN payment_payouts p ON p.payout_id = t.payout_id
      WHERE t.status = 'paid'
    `).get();
    const disputes = this.#database.prepare(
      "SELECT COUNT(DISTINCT intent_id) AS count FROM payment_webhook_events WHERE status = 'disputed'",
    ).get();
    const creditsMinted = Number(settled.total);
    const creditsPayoutRequested = Number(payouts.total);
    const creditsPayoutReversed = Number(reversed.total);
    const creditsPaidOut = Number(paidOut.total);
    const netExpectedClearingCredits = creditsMinted - creditsPayoutRequested + creditsPayoutReversed;
    return Object.freeze({
      settlementCount: Number(settled.count),
      creditsMinted,
      payoutCount: Number(payouts.count),
      creditsPayoutRequested,
      paidOutCount: Number(paidOut.count),
      creditsPaidOut,
      reversedPayoutCount: Number(reversed.count),
      creditsPayoutReversed,
      disputedIntentCount: Number(disputes.count),
      netExpectedClearingCredits,
    });
  }
}

export function openPaymentsStore(storage) {
  return new PaymentsStore(storage);
}
