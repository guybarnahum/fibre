// Role in Fibre: Banking service double-entry ledger store (fibre-banking-v1, ADR-0047).
// Owns Thread, buyer, and system Fibre Credit accounts, balanced append-only
// journals and postings, contract escrow holds/releases/refunds, peer transfers,
// and daily operating/living cost debits. Strictly blind to work briefs and external rails.
import {
  FIBRE_WORLD_STATE_REQUIREMENTS,
  requireInfraCapabilities,
  requireTransactionalStateGuarantees,
} from "#infra";
import {
  actorKindOf,
  assertActorRef,
  assertIsoTimestamp,
  assertNonEmptyString,
  assertPlainObject,
  assertPositiveInt,
  canonicalJson,
  sha256Digest,
  sha256Hex,
} from "#core/src/economic-contracts.mjs";

export const SYSTEM_ACCOUNTS = Object.freeze({
  PAYMENT_CLEARING: "system:payment_clearing",
  ESCROW: "system:escrow",
  OPERATING_EXPENSES: "system:operating_expenses",
  TAX_RESERVE: "system:tax_reserve",
  TREASURY: "system:treasury",
});

function openBankingDatabase(storage, { readOnly = false } = {}) {
  assertPlainObject("Banking storage", storage);
  const { infraDriver, stateScopeId } = storage;
  assertNonEmptyString("Banking storage.stateScopeId", stateScopeId);
  const infra = requireInfraCapabilities(infraDriver, "state");
  requireTransactionalStateGuarantees(infra.state, stateScopeId, FIBRE_WORLD_STATE_REQUIREMENTS);
  return infra.state.open(stateScopeId, { readOnly });
}

export class BankingStore {
  #database;

  constructor(storage) {
    this.#database = openBankingDatabase(storage);
    try {
      if (!storage.schemaReady) {
        this.#database.exec(`
          CREATE TABLE IF NOT EXISTS bank_accounts (
            account_ref TEXT PRIMARY KEY,
            owner_kind TEXT NOT NULL CHECK (owner_kind IN ('thread','human','org','system')),
            currency TEXT NOT NULL DEFAULT 'FCR',
            allow_deficit INTEGER NOT NULL DEFAULT 0 CHECK (allow_deficit IN (0,1)),
            opened_at TEXT NOT NULL
          ) STRICT;

          CREATE TABLE IF NOT EXISTS bank_journals (
            journal_id TEXT PRIMARY KEY,
            kind TEXT NOT NULL,
            ref_id TEXT NOT NULL UNIQUE,
            occurred_at TEXT NOT NULL,
            note TEXT,
            record_json TEXT NOT NULL CHECK (json_valid(record_json)),
            record_digest TEXT NOT NULL CHECK (record_digest LIKE 'sha256:%')
          ) STRICT;

          CREATE TABLE IF NOT EXISTS bank_postings (
            posting_id TEXT PRIMARY KEY,
            journal_id TEXT NOT NULL,
            account_ref TEXT NOT NULL,
            signed_amount INTEGER NOT NULL CHECK (signed_amount <> 0),
            occurred_at TEXT NOT NULL,
            FOREIGN KEY (journal_id) REFERENCES bank_journals(journal_id),
            FOREIGN KEY (account_ref) REFERENCES bank_accounts(account_ref)
          ) STRICT;

          CREATE TABLE IF NOT EXISTS bank_escrow_holds (
            escrow_id TEXT PRIMARY KEY,
            contract_ref TEXT NOT NULL UNIQUE,
            buyer_ref TEXT NOT NULL,
            worker_ref TEXT NOT NULL,
            amount INTEGER NOT NULL CHECK (amount > 0),
            hold_journal_id TEXT NOT NULL,
            created_at TEXT NOT NULL,
            FOREIGN KEY (buyer_ref) REFERENCES bank_accounts(account_ref),
            FOREIGN KEY (worker_ref) REFERENCES bank_accounts(account_ref),
            FOREIGN KEY (hold_journal_id) REFERENCES bank_journals(journal_id)
          ) STRICT;

          CREATE TABLE IF NOT EXISTS bank_escrow_resolutions (
            escrow_id TEXT PRIMARY KEY,
            action TEXT NOT NULL CHECK (action IN ('released','refunded')),
            resolution_journal_id TEXT NOT NULL,
            resolved_at TEXT NOT NULL,
            FOREIGN KEY (escrow_id) REFERENCES bank_escrow_holds(escrow_id),
            FOREIGN KEY (resolution_journal_id) REFERENCES bank_journals(journal_id)
          ) STRICT;

          CREATE INDEX IF NOT EXISTS idx_bank_postings_account ON bank_postings(account_ref, occurred_at, posting_id);
          CREATE INDEX IF NOT EXISTS idx_bank_postings_journal ON bank_postings(journal_id);

          CREATE TRIGGER IF NOT EXISTS bank_journals_no_update BEFORE UPDATE ON bank_journals BEGIN SELECT RAISE(ABORT, 'bank_journals is append-only'); END;
          CREATE TRIGGER IF NOT EXISTS bank_journals_no_delete BEFORE DELETE ON bank_journals BEGIN SELECT RAISE(ABORT, 'bank_journals is append-only'); END;
          CREATE TRIGGER IF NOT EXISTS bank_postings_no_update BEFORE UPDATE ON bank_postings BEGIN SELECT RAISE(ABORT, 'bank_postings is append-only'); END;
          CREATE TRIGGER IF NOT EXISTS bank_postings_no_delete BEFORE DELETE ON bank_postings BEGIN SELECT RAISE(ABORT, 'bank_postings is append-only'); END;
          CREATE TRIGGER IF NOT EXISTS bank_escrow_holds_no_update BEFORE UPDATE ON bank_escrow_holds BEGIN SELECT RAISE(ABORT, 'bank_escrow_holds is append-only'); END;
          CREATE TRIGGER IF NOT EXISTS bank_escrow_holds_no_delete BEFORE DELETE ON bank_escrow_holds BEGIN SELECT RAISE(ABORT, 'bank_escrow_holds is append-only'); END;
          CREATE TRIGGER IF NOT EXISTS bank_escrow_resolutions_no_update BEFORE UPDATE ON bank_escrow_resolutions BEGIN SELECT RAISE(ABORT, 'bank_escrow_resolutions is append-only'); END;
          CREATE TRIGGER IF NOT EXISTS bank_escrow_resolutions_no_delete BEFORE DELETE ON bank_escrow_resolutions BEGIN SELECT RAISE(ABORT, 'bank_escrow_resolutions is append-only'); END;
        `);
      }
    } catch (error) {
      this.#database.close();
      throw error;
    }
  }

  close() { this.#database.close(); }

  ensureAccount(accountRef, { openedAt, allowDeficit = null } = {}) {
    const ref = assertActorRef("accountRef", accountRef, { allowSystem: true });
    const existing = this.#database.prepare(
      "SELECT account_ref,owner_kind,currency,allow_deficit,opened_at FROM bank_accounts WHERE account_ref=?",
    ).get(ref);
    if (existing !== undefined) {
      return Object.freeze({
        accountRef: existing.account_ref,
        ownerKind: existing.owner_kind,
        currency: existing.currency,
        allowDeficit: existing.allow_deficit === 1,
        openedAt: existing.opened_at,
      });
    }
    assertIsoTimestamp("account openedAt", openedAt);
    const ownerKind = actorKindOf(ref);
    const deficitAllowed = allowDeficit === null ? ownerKind === "system" : Boolean(allowDeficit);
    this.#database.prepare(`
      INSERT INTO bank_accounts(account_ref,owner_kind,currency,allow_deficit,opened_at)
      VALUES (?,?,'FCR',?,?)
    `).run(ref, ownerKind, deficitAllowed ? 1 : 0, openedAt);
    return Object.freeze({
      accountRef: ref,
      ownerKind,
      currency: "FCR",
      allowDeficit: deficitAllowed,
      openedAt,
    });
  }

  balance(accountRef) {
    const ref = assertActorRef("accountRef", accountRef, { allowSystem: true });
    const row = this.#database.prepare(
      "SELECT COALESCE(SUM(signed_amount),0) AS total FROM bank_postings WHERE account_ref=?",
    ).get(ref);
    return Number(row.total);
  }

  #postJournal(params) {
    return this.#database.transaction(() => this.#postJournalInTx(params));
  }

  #postJournalInTx({ kind, refId, occurredAt, note = null, legs, enforceSolventDebit = true }) {
    assertNonEmptyString("journal kind", kind);
    const cleanRefId = assertNonEmptyString("journal refId", refId);
    assertIsoTimestamp("journal occurredAt", occurredAt);
    if (!Array.isArray(legs) || legs.length < 2) {
      throw new TypeError("double-entry journal requires at least 2 legs");
    }
    let sum = 0;
    const normalizedLegs = legs.map((leg, index) => {
      const accountRef = assertActorRef(`legs[${index}].accountRef`, leg.accountRef, { allowSystem: true });
      if (!Number.isSafeInteger(leg.signedAmount) || leg.signedAmount === 0) {
        throw new TypeError(`legs[${index}].signedAmount must be a non-zero integer`);
      }
      sum += leg.signedAmount;
      return Object.freeze({ accountRef, signedAmount: leg.signedAmount });
    });
    if (sum !== 0) {
      throw new Error(`double-entry journal ${cleanRefId} is unbalanced (sum=${sum})`);
    }

    const prior = this.#database.prepare(
      "SELECT journal_id,record_json,record_digest FROM bank_journals WHERE ref_id=?",
    ).get(cleanRefId);
    if (prior !== undefined) {
      const existing = JSON.parse(prior.record_json);
      if (sha256Digest(existing) !== prior.record_digest) {
        throw new Error(`bank journal ${prior.journal_id} digest mismatch`);
      }
      if (canonicalJson(existing.legs) !== canonicalJson(normalizedLegs) || existing.kind !== kind) {
        throw new Error(`bank journal refId ${cleanRefId} already recorded with different legs`);
      }
      return Object.freeze({ journal: Object.freeze(existing), created: false });
    }

    for (const leg of normalizedLegs) {
      const account = this.ensureAccount(leg.accountRef, { openedAt: occurredAt });
      if (enforceSolventDebit && leg.signedAmount < 0 && !account.allowDeficit) {
        const current = this.balance(leg.accountRef);
        if (current + leg.signedAmount < 0) {
          throw new RangeError(
            `insufficient funds on ${leg.accountRef}: balance=${current}, debit=${-leg.signedAmount}`,
          );
        }
      }
    }

    const journalId = `bnk_jnl_${sha256Hex(canonicalJson({ kind, refId: cleanRefId })).slice(0, 48)}`;
    const record = Object.freeze({
      journalId,
      kind,
      refId: cleanRefId,
      occurredAt,
      note: note === null || note === undefined ? null : String(note).trim() || null,
      legs: Object.freeze(normalizedLegs),
    });
    this.#database.prepare(`
      INSERT INTO bank_journals(journal_id,kind,ref_id,occurred_at,note,record_json,record_digest)
      VALUES (?,?,?,?,?,?,?)
    `).run(
      record.journalId,
      record.kind,
      record.refId,
      record.occurredAt,
      record.note,
      canonicalJson(record),
      sha256Digest(record),
    );
    const insertPosting = this.#database.prepare(`
      INSERT INTO bank_postings(posting_id,journal_id,account_ref,signed_amount,occurred_at)
      VALUES (?,?,?,?,?)
    `);
    normalizedLegs.forEach((leg, index) => {
      const postingId = `bnk_pst_${sha256Hex(canonicalJson({ journalId, index, accountRef: leg.accountRef })).slice(0, 48)}`;
      insertPosting.run(postingId, journalId, leg.accountRef, leg.signedAmount, occurredAt);
    });
    return Object.freeze({ journal: record, created: true });
  }

  deposit({
    accountRef,
    amount,
    refId,
    sourceAccount = SYSTEM_ACCOUNTS.PAYMENT_CLEARING,
    occurredAt,
    note = "Verified deposit",
  }) {
    assertPositiveInt("deposit amount", amount);
    const target = assertActorRef("deposit accountRef", accountRef);
    const source = assertActorRef("deposit sourceAccount", sourceAccount, { allowSystem: true });
    const { journal, created } = this.#postJournal({
      kind: "deposit",
      refId,
      occurredAt,
      note,
      legs: [
        { accountRef: source, signedAmount: -amount },
        { accountRef: target, signedAmount: amount },
      ],
    });
    return Object.freeze({ journal, created, balance: this.balance(target) });
  }

  transfer({ fromRef, toRef, amount, kind = "transfer", refId, occurredAt, note = null }) {
    assertPositiveInt("transfer amount", amount);
    const from = assertActorRef("transfer fromRef", fromRef, { allowSystem: true });
    const to = assertActorRef("transfer toRef", toRef, { allowSystem: true });
    if (from === to) throw new TypeError("transfer source and destination accounts must differ");
    const { journal, created } = this.#postJournal({
      kind,
      refId,
      occurredAt,
      note,
      legs: [
        { accountRef: from, signedAmount: -amount },
        { accountRef: to, signedAmount: amount },
      ],
    });
    return Object.freeze({
      journal,
      created,
      fromBalance: this.balance(from),
      toBalance: this.balance(to),
    });
  }

  chargeLivingCost({ accountRef, amount, refId, occurredAt, note = "Daily operating & living cost" }) {
    assertPositiveInt("living cost amount", amount);
    const target = assertActorRef("living cost accountRef", accountRef);
    const { journal, created } = this.#postJournal({
      kind: "living_cost",
      refId,
      occurredAt,
      note,
      enforceSolventDebit: false,
      legs: [
        { accountRef: target, signedAmount: -amount },
        { accountRef: SYSTEM_ACCOUNTS.OPERATING_EXPENSES, signedAmount: amount },
      ],
    });
    return Object.freeze({ journal, created, balance: this.balance(target) });
  }

  // Withholds corporate / civic tax from settled Thread earnings into
  // system:tax_reserve so retained FCR savings stay 100% post-tax cash-backed
  // (docs/architecture/thread-unit-economics-and-financial-services.md).
  withholdCorporateTax({ accountRef, amount, refId, occurredAt, note = "Corporate / civic tax withholding" }) {
    assertPositiveInt("tax withholding amount", amount);
    const target = assertActorRef("tax withholding accountRef", accountRef);
    const { journal, created } = this.#postJournal({
      kind: "tax_withholding",
      refId,
      occurredAt,
      note,
      enforceSolventDebit: true,
      legs: [
        { accountRef: target, signedAmount: -amount },
        { accountRef: SYSTEM_ACCOUNTS.TAX_RESERVE, signedAmount: amount },
      ],
    });
    return Object.freeze({
      journal,
      created,
      balance: this.balance(target),
      taxReserveBalance: this.balance(SYSTEM_ACCOUNTS.TAX_RESERVE),
    });
  }

  holdEscrow({ contractRef, buyerRef, workerRef, amount, occurredAt, note = "Contract escrow hold" }) {
    const cleanContract = assertNonEmptyString("escrow contractRef", contractRef);
    const buyer = assertActorRef("escrow buyerRef", buyerRef);
    const worker = assertActorRef("escrow workerRef", workerRef);
    assertPositiveInt("escrow amount", amount);
    assertIsoTimestamp("escrow occurredAt", occurredAt);

    return this.#database.transaction(() => {
      const prior = this.#database.prepare(
        "SELECT escrow_id,contract_ref,buyer_ref,worker_ref,amount,hold_journal_id,created_at FROM bank_escrow_holds WHERE contract_ref=?",
      ).get(cleanContract);
      if (prior !== undefined) {
        if (prior.buyer_ref !== buyer || prior.worker_ref !== worker || Number(prior.amount) !== amount) {
          throw new Error(`escrow for ${cleanContract} already held with different terms`);
        }
        return Object.freeze({
          escrow: Object.freeze({
            escrowId: prior.escrow_id,
            contractRef: prior.contract_ref,
            buyerRef: prior.buyer_ref,
            workerRef: prior.worker_ref,
            amount: Number(prior.amount),
            holdJournalId: prior.hold_journal_id,
            createdAt: prior.created_at,
          }),
          created: false,
          buyerBalance: this.balance(buyer),
        });
      }
      this.ensureAccount(worker, { openedAt: occurredAt });
      const { journal } = this.#postJournalInTx({
        kind: "escrow_hold",
        refId: `escrow_hold:${cleanContract}`,
        occurredAt,
        note,
        legs: [
          { accountRef: buyer, signedAmount: -amount },
          { accountRef: SYSTEM_ACCOUNTS.ESCROW, signedAmount: amount },
        ],
      });
      const escrowId = `esc_${sha256Hex(canonicalJson({ contractRef: cleanContract, buyer, worker })).slice(0, 48)}`;
      this.#database.prepare(`
        INSERT INTO bank_escrow_holds(escrow_id,contract_ref,buyer_ref,worker_ref,amount,hold_journal_id,created_at)
        VALUES (?,?,?,?,?,?,?)
      `).run(escrowId, cleanContract, buyer, worker, amount, journal.journalId, occurredAt);
      return Object.freeze({
        escrow: Object.freeze({
          escrowId,
          contractRef: cleanContract,
          buyerRef: buyer,
          workerRef: worker,
          amount,
          holdJournalId: journal.journalId,
          createdAt: occurredAt,
        }),
        created: true,
        buyerBalance: this.balance(buyer),
      });
    });
  }

  getEscrow(escrowId) {
    assertNonEmptyString("escrowId", escrowId);
    const hold = this.#database.prepare(
      "SELECT escrow_id,contract_ref,buyer_ref,worker_ref,amount,hold_journal_id,created_at FROM bank_escrow_holds WHERE escrow_id=?",
    ).get(escrowId);
    if (hold === undefined) return null;
    const res = this.#database.prepare(
      "SELECT action,resolution_journal_id,resolved_at FROM bank_escrow_resolutions WHERE escrow_id=?",
    ).get(escrowId);
    return Object.freeze({
      escrowId: hold.escrow_id,
      contractRef: hold.contract_ref,
      buyerRef: hold.buyer_ref,
      workerRef: hold.worker_ref,
      amount: Number(hold.amount),
      holdJournalId: hold.hold_journal_id,
      createdAt: hold.created_at,
      status: res === undefined ? "held" : res.action,
      resolutionJournalId: res?.resolution_journal_id ?? null,
      resolvedAt: res?.resolved_at ?? null,
    });
  }

  #resolveEscrow({ escrowId, action, occurredAt, note }) {
    assertNonEmptyString("escrowId", escrowId);
    assertIsoTimestamp("escrow resolvedAt", occurredAt);
    return this.#database.transaction(() => {
      const escrow = this.getEscrow(escrowId);
      if (escrow === null) throw new TypeError(`escrow ${escrowId} was not found`);
      if (escrow.status !== "held") {
        if (escrow.status === action) {
          return Object.freeze({
            escrow,
            created: false,
            recipientBalance: this.balance(action === "released" ? escrow.workerRef : escrow.buyerRef),
          });
        }
        throw new Error(`escrow ${escrowId} already resolved as ${escrow.status}`);
      }
      const recipient = action === "released" ? escrow.workerRef : escrow.buyerRef;
      const { journal } = this.#postJournalInTx({
        kind: action === "released" ? "escrow_release" : "escrow_refund",
        refId: `escrow_${action}:${escrowId}`,
        occurredAt,
        note,
        legs: [
          { accountRef: SYSTEM_ACCOUNTS.ESCROW, signedAmount: -escrow.amount },
          { accountRef: recipient, signedAmount: escrow.amount },
        ],
      });
      this.#database.prepare(`
        INSERT INTO bank_escrow_resolutions(escrow_id,action,resolution_journal_id,resolved_at)
        VALUES (?,?,?,?)
      `).run(escrowId, action, journal.journalId, occurredAt);
      return Object.freeze({
        escrow: this.getEscrow(escrowId),
        created: true,
        recipientBalance: this.balance(recipient),
      });
    });
  }

  releaseEscrow({ escrowId, occurredAt, note = "Contract accepted — escrow released" }) {
    return this.#resolveEscrow({ escrowId, action: "released", occurredAt, note });
  }

  refundEscrow({ escrowId, occurredAt, note = "Contract refunded — escrow returned to buyer" }) {
    return this.#resolveEscrow({ escrowId, action: "refunded", occurredAt, note });
  }

  statement(accountRef, { limit = 64 } = {}) {
    const ref = assertActorRef("statement accountRef", accountRef, { allowSystem: true });
    const rows = this.#database.prepare(`
      SELECT p.posting_id,p.journal_id,p.signed_amount,p.occurred_at,j.kind,j.ref_id,j.note
      FROM bank_postings p
      JOIN bank_journals j ON j.journal_id = p.journal_id
      WHERE p.account_ref=?
      ORDER BY p.occurred_at DESC,p.posting_id DESC
      LIMIT ?
    `).all(ref, Math.max(1, Math.min(500, Number(limit) || 64)));
    return Object.freeze({
      accountRef: ref,
      balance: this.balance(ref),
      entries: Object.freeze(rows.map((r) => Object.freeze({
        postingId: r.posting_id,
        journalId: r.journal_id,
        kind: r.kind,
        refId: r.ref_id,
        signedAmount: Number(r.signed_amount),
        occurredAt: r.occurred_at,
        note: r.note,
      }))),
    });
  }

  verifyTrialBalance() {
    const row = this.#database.prepare(
      "SELECT COUNT(*) AS postings, COALESCE(SUM(signed_amount),0) AS net FROM bank_postings",
    ).get();
    const net = Number(row.net);
    return Object.freeze({
      balanced: net === 0,
      net,
      postings: Number(row.postings),
    });
  }

  overview({ limit = 50 } = {}) {
    const bounded = Math.max(1, Math.min(100, Number(limit) || 50));
    const trialBalance = this.verifyTrialBalance();
    const accounts = this.#database.prepare(`
      SELECT a.account_ref, a.owner_kind, a.currency, a.opened_at,
             COALESCE(SUM(p.signed_amount), 0) AS balance
      FROM bank_accounts a
      LEFT JOIN bank_postings p ON p.account_ref = a.account_ref
      GROUP BY a.account_ref
      ORDER BY ABS(COALESCE(SUM(p.signed_amount), 0)) DESC, a.account_ref ASC
      LIMIT ?
    `).all(bounded).map((r) => Object.freeze({
      accountRef: r.account_ref,
      ownerKind: r.owner_kind,
      currency: r.currency,
      balance: Number(r.balance),
      openedAt: r.opened_at,
    }));
    const holds = Number(this.#database.prepare("SELECT COUNT(*) AS n FROM bank_escrow_holds").get().n);
    const resRows = this.#database.prepare(
      "SELECT action, COUNT(*) AS n FROM bank_escrow_resolutions GROUP BY action",
    ).all();
    const escrows = { held: holds, released: 0, refunded: 0 };
    for (const r of resRows) escrows[r.action] = Number(r.n);
    const systemBalances = Object.freeze({
      paymentClearing: this.balance(SYSTEM_ACCOUNTS.PAYMENT_CLEARING),
      escrow: this.balance(SYSTEM_ACCOUNTS.ESCROW),
      operatingExpenses: this.balance(SYSTEM_ACCOUNTS.OPERATING_EXPENSES),
      taxReserve: this.balance(SYSTEM_ACCOUNTS.TAX_RESERVE),
      treasury: this.balance(SYSTEM_ACCOUNTS.TREASURY),
    });
    return Object.freeze({
      contract: "fibre-banking-overview-v0.1",
      trialBalance,
      escrows: Object.freeze(escrows),
      systemBalances,
      accounts: Object.freeze(accounts),
    });
  }
}

export function openBankingStore(storage) {
  return new BankingStore(storage);
}
