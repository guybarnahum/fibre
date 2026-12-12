// Role in Fibre: Durable append-only SQLite store for G1 external economic work
// (ADR-0047 E1). Owns SHA-256 bound external work offers, Thread appraisals
// (accept / counter / clarify / refuse), accepted contracts, submitted
// deliverables, buyer verdicts, and World-fact buyer/Thread track records.
import {
  IntegrityError,
  assertExactKeys,
  assertId,
  assertIsoTimestamp,
  assertNonEmpty,
  assertPlainObject,
  assertStringArray,
  canonicalJson,
  sha256,
} from "./persistence-common.mjs";
import { migrateDatabase, translateStorageError } from "./persistence-sqlite.mjs";
import { openWorldStateDatabase } from "./world-state-storage.mjs";

export const WORK_APPRAISAL_DECISIONS = Object.freeze(["accept", "counter", "clarify", "refuse"]);
export const BUYER_VERDICTS = Object.freeze(["accepted", "revision_requested", "rejected", "disputed"]);

const BUYER_REF_PATTERN = /^(?:human|org|thread):[A-Za-z0-9._:-]{3,128}$/u;

function digest(value) {
  return `sha256:${sha256(canonicalJson(value))}`;
}

export function normalizeExternalWorkOffer(candidate) {
  assertPlainObject("external work offer", candidate);
  assertNonEmpty("external work offer.buyerRef", candidate.buyerRef);
  if (!BUYER_REF_PATTERN.test(candidate.buyerRef.trim())) {
    throw new TypeError("external work offer.buyerRef must be human:<id>, org:<id>, or thread:<id>");
  }
  assertNonEmpty("external work offer.title", candidate.title);
  assertNonEmpty("external work offer.brief", candidate.brief);
  assertNonEmpty("external work offer.craftKind", candidate.craftKind);
  assertNonEmpty("external work offer.deliverableKind", candidate.deliverableKind);
  assertNonEmpty("external work offer.acceptanceCriteria", candidate.acceptanceCriteria);
  assertIsoTimestamp("external work offer.deadlineAt", candidate.deadlineAt);
  if (!Number.isSafeInteger(candidate.compensationCredits) || candidate.compensationCredits < 1) {
    throw new TypeError("external work offer.compensationCredits must be a positive integer");
  }
  const permissions = candidate.permissions ?? [];
  assertStringArray("external work offer.permissions", permissions);
  const material = Object.freeze({
    buyerRef: candidate.buyerRef.trim(),
    title: candidate.title.trim(),
    brief: candidate.brief.trim(),
    craftKind: candidate.craftKind.trim(),
    deliverableKind: candidate.deliverableKind.trim(),
    acceptanceCriteria: candidate.acceptanceCriteria.trim(),
    deadlineAt: candidate.deadlineAt,
    compensationCredits: candidate.compensationCredits,
    permissions: Object.freeze([...permissions]),
  });
  const offerDigest = digest(material);
  const offerId = `econ_offer_${offerDigest.slice("sha256:".length, "sha256:".length + 48)}`;
  if (candidate.offerId !== undefined && candidate.offerId !== offerId) {
    throw new TypeError("external work offerId does not match material offer fields");
  }
  if (candidate.offerDigest !== undefined && candidate.offerDigest !== offerDigest) {
    throw new TypeError("external work offerDigest does not match material offer fields");
  }
  return Object.freeze({ offerId, offerDigest, ...material });
}

function appraisalIdFor({ offerDigest, threadId, appraisedAt }) {
  return `econ_appr_${sha256(canonicalJson({ offerDigest, threadId, appraisedAt })).slice(0, 48)}`;
}

function contractIdFor({ offerDigest, threadId }) {
  return `econ_ctr_${sha256(canonicalJson({ offerDigest, threadId })).slice(0, 48)}`;
}

function deliverableIdFor({ contractId, revision }) {
  return `econ_deliv_${sha256(canonicalJson({ contractId, revision })).slice(0, 48)}`;
}

function outcomeIdFor({ contractId, deliverableId, verdict, recordedAt }) {
  return `econ_out_${sha256(canonicalJson({ contractId, deliverableId, verdict, recordedAt })).slice(0, 48)}`;
}

function parseVerifiedJson(label, row, expectedDigest) {
  let parsed;
  try { parsed = JSON.parse(row.record_json); }
  catch (error) { throw new IntegrityError(`${label} invalid JSON: ${error.message}`); }
  if (expectedDigest !== undefined && digest(parsed) !== expectedDigest) {
    throw new IntegrityError(`${label} record digest mismatch`);
  }
  return Object.freeze(parsed);
}

export class EconomicWorkStore {
  #database;

  constructor(storage) {
    this.#database = openWorldStateDatabase(storage, { storeName: "EconomicWorkStore" });
    try {
      if (!storage.schemaReady) {
        migrateDatabase(this.#database);
        this.#database.exec(`
          CREATE TABLE IF NOT EXISTS external_work_offers (
            offer_id TEXT PRIMARY KEY,
            offer_digest TEXT NOT NULL UNIQUE CHECK (offer_digest LIKE 'sha256:%'),
            buyer_ref TEXT NOT NULL,
            craft_kind TEXT NOT NULL,
            deadline_at TEXT NOT NULL,
            compensation_credits INTEGER NOT NULL CHECK (compensation_credits > 0),
            created_at TEXT NOT NULL,
            record_json TEXT NOT NULL CHECK (json_valid(record_json))
          ) STRICT;

          CREATE TABLE IF NOT EXISTS external_work_appraisals (
            appraisal_id TEXT PRIMARY KEY,
            offer_id TEXT NOT NULL,
            offer_digest TEXT NOT NULL CHECK (offer_digest LIKE 'sha256:%'),
            thread_id TEXT NOT NULL,
            decision TEXT NOT NULL CHECK (decision IN ('accept','counter','clarify','refuse')),
            appraised_at TEXT NOT NULL,
            record_json TEXT NOT NULL CHECK (json_valid(record_json)),
            record_digest TEXT NOT NULL CHECK (record_digest LIKE 'sha256:%'),
            FOREIGN KEY (offer_id) REFERENCES external_work_offers(offer_id),
            FOREIGN KEY (thread_id) REFERENCES threads(thread_id)
          ) STRICT;

          CREATE TABLE IF NOT EXISTS external_work_contracts (
            contract_id TEXT PRIMARY KEY,
            offer_id TEXT NOT NULL,
            offer_digest TEXT NOT NULL CHECK (offer_digest LIKE 'sha256:%'),
            appraisal_id TEXT NOT NULL UNIQUE,
            thread_id TEXT NOT NULL,
            buyer_ref TEXT NOT NULL,
            agreed_credits INTEGER NOT NULL CHECK (agreed_credits > 0),
            agreed_deadline_at TEXT NOT NULL,
            accepted_at TEXT NOT NULL,
            record_json TEXT NOT NULL CHECK (json_valid(record_json)),
            record_digest TEXT NOT NULL CHECK (record_digest LIKE 'sha256:%'),
            UNIQUE (thread_id, offer_digest),
            FOREIGN KEY (offer_id) REFERENCES external_work_offers(offer_id),
            FOREIGN KEY (appraisal_id) REFERENCES external_work_appraisals(appraisal_id),
            FOREIGN KEY (thread_id) REFERENCES threads(thread_id)
          ) STRICT;

          CREATE TABLE IF NOT EXISTS external_work_deliverables (
            deliverable_id TEXT PRIMARY KEY,
            contract_id TEXT NOT NULL,
            thread_id TEXT NOT NULL,
            revision INTEGER NOT NULL CHECK (revision >= 1),
            content_digest TEXT NOT NULL CHECK (content_digest LIKE 'sha256:%'),
            submitted_at TEXT NOT NULL,
            record_json TEXT NOT NULL CHECK (json_valid(record_json)),
            record_digest TEXT NOT NULL CHECK (record_digest LIKE 'sha256:%'),
            UNIQUE (contract_id, revision),
            FOREIGN KEY (contract_id) REFERENCES external_work_contracts(contract_id),
            FOREIGN KEY (thread_id) REFERENCES threads(thread_id)
          ) STRICT;

          CREATE TABLE IF NOT EXISTS external_work_outcomes (
            outcome_id TEXT PRIMARY KEY,
            contract_id TEXT NOT NULL,
            deliverable_id TEXT NOT NULL,
            thread_id TEXT NOT NULL,
            buyer_ref TEXT NOT NULL,
            verdict TEXT NOT NULL CHECK (verdict IN ('accepted','revision_requested','rejected','disputed')),
            settled_credits INTEGER NOT NULL CHECK (settled_credits >= 0),
            recorded_at TEXT NOT NULL,
            record_json TEXT NOT NULL CHECK (json_valid(record_json)),
            record_digest TEXT NOT NULL CHECK (record_digest LIKE 'sha256:%'),
            FOREIGN KEY (contract_id) REFERENCES external_work_contracts(contract_id),
            FOREIGN KEY (deliverable_id) REFERENCES external_work_deliverables(deliverable_id),
            FOREIGN KEY (thread_id) REFERENCES threads(thread_id)
          ) STRICT;

          CREATE INDEX IF NOT EXISTS idx_econ_contracts_thread ON external_work_contracts(thread_id, accepted_at);
          CREATE INDEX IF NOT EXISTS idx_econ_outcomes_buyer ON external_work_outcomes(buyer_ref, recorded_at);
          CREATE INDEX IF NOT EXISTS idx_econ_outcomes_thread ON external_work_outcomes(thread_id, recorded_at);

          CREATE TRIGGER IF NOT EXISTS external_work_offers_no_update BEFORE UPDATE ON external_work_offers BEGIN SELECT RAISE(ABORT, 'external_work_offers is append-only'); END;
          CREATE TRIGGER IF NOT EXISTS external_work_offers_no_delete BEFORE DELETE ON external_work_offers BEGIN SELECT RAISE(ABORT, 'external_work_offers is append-only'); END;
          CREATE TRIGGER IF NOT EXISTS external_work_appraisals_no_update BEFORE UPDATE ON external_work_appraisals BEGIN SELECT RAISE(ABORT, 'external_work_appraisals is append-only'); END;
          CREATE TRIGGER IF NOT EXISTS external_work_appraisals_no_delete BEFORE DELETE ON external_work_appraisals BEGIN SELECT RAISE(ABORT, 'external_work_appraisals is append-only'); END;
          CREATE TRIGGER IF NOT EXISTS external_work_contracts_no_update BEFORE UPDATE ON external_work_contracts BEGIN SELECT RAISE(ABORT, 'external_work_contracts is append-only'); END;
          CREATE TRIGGER IF NOT EXISTS external_work_contracts_no_delete BEFORE DELETE ON external_work_contracts BEGIN SELECT RAISE(ABORT, 'external_work_contracts is append-only'); END;
          CREATE TRIGGER IF NOT EXISTS external_work_deliverables_no_update BEFORE UPDATE ON external_work_deliverables BEGIN SELECT RAISE(ABORT, 'external_work_deliverables is append-only'); END;
          CREATE TRIGGER IF NOT EXISTS external_work_deliverables_no_delete BEFORE DELETE ON external_work_deliverables BEGIN SELECT RAISE(ABORT, 'external_work_deliverables is append-only'); END;
          CREATE TRIGGER IF NOT EXISTS external_work_outcomes_no_update BEFORE UPDATE ON external_work_outcomes BEGIN SELECT RAISE(ABORT, 'external_work_outcomes is append-only'); END;
          CREATE TRIGGER IF NOT EXISTS external_work_outcomes_no_delete BEFORE DELETE ON external_work_outcomes BEGIN SELECT RAISE(ABORT, 'external_work_outcomes is append-only'); END;
        `);
      }
    } catch (error) {
      this.#database.close();
      throw error;
    }
  }

  close() { this.#database.close(); }

  admitOffer(candidate, { createdAt }) {
    assertIsoTimestamp("external work offer createdAt", createdAt);
    const offer = normalizeExternalWorkOffer(candidate);
    const prior = this.#database.prepare(
      "SELECT offer_digest,record_json FROM external_work_offers WHERE offer_id=?",
    ).get(offer.offerId);
    if (prior !== undefined) {
      if (prior.offer_digest !== offer.offerDigest) {
        throw new IntegrityError(`external work offer ${offer.offerId} digest conflict`);
      }
      return Object.freeze({ offer: normalizeExternalWorkOffer(JSON.parse(prior.record_json)), created: false });
    }
    try {
      this.#database.prepare(`
        INSERT INTO external_work_offers(
          offer_id,offer_digest,buyer_ref,craft_kind,deadline_at,compensation_credits,created_at,record_json
        ) VALUES (?,?,?,?,?,?,?,?)
      `).run(
        offer.offerId,
        offer.offerDigest,
        offer.buyerRef,
        offer.craftKind,
        offer.deadlineAt,
        offer.compensationCredits,
        createdAt,
        canonicalJson(offer),
      );
      return Object.freeze({ offer, created: true });
    } catch (error) {
      throw translateStorageError(error);
    }
  }

  getOffer(offerId) {
    assertId("external work offerId", offerId);
    const row = this.#database.prepare("SELECT record_json FROM external_work_offers WHERE offer_id=?").get(offerId);
    return row === undefined ? null : normalizeExternalWorkOffer(JSON.parse(row.record_json));
  }

  getContractForOffer(threadId, offerDigest) {
    assertId("external work threadId", threadId);
    assertNonEmpty("external work offerDigest", offerDigest);
    const row = this.#database.prepare(
      "SELECT record_json,record_digest FROM external_work_contracts WHERE thread_id=? AND offer_digest=?",
    ).get(threadId, offerDigest);
    return row === undefined ? null : parseVerifiedJson(`contract ${offerDigest}`, row, row.record_digest);
  }

  getContract(contractId) {
    assertId("external work contractId", contractId);
    const row = this.#database.prepare(
      "SELECT record_json,record_digest FROM external_work_contracts WHERE contract_id=?",
    ).get(contractId);
    return row === undefined ? null : parseVerifiedJson(`contract ${contractId}`, row, row.record_digest);
  }

  listContracts(threadId) {
    assertId("external work threadId", threadId);
    return this.#database.prepare(
      "SELECT record_json,record_digest FROM external_work_contracts WHERE thread_id=? ORDER BY accepted_at DESC",
    ).all(threadId).map((row) => parseVerifiedJson("contract", row, row.record_digest));
  }

  recordAppraisalAndOptionalContract({
    offer,
    threadId,
    decision,
    counterCredits = null,
    counterDeadlineAt = null,
    clarifyingQuestion = null,
    outwardReply,
    privateReason,
    feltBody = [],
    cognition,
    appraisedAt,
  }) {
    const normalizedOffer = normalizeExternalWorkOffer(offer);
    assertId("external work threadId", threadId);
    if (!WORK_APPRAISAL_DECISIONS.includes(decision)) {
      throw new TypeError(`external work decision is invalid: ${decision}`);
    }
    assertNonEmpty("external work outwardReply", outwardReply);
    assertNonEmpty("external work privateReason", privateReason);
    assertIsoTimestamp("external work appraisedAt", appraisedAt);
    if (decision === "clarify") assertNonEmpty("clarify clarifyingQuestion", clarifyingQuestion);
    if (decision === "counter" && counterCredits === null && counterDeadlineAt === null) {
      throw new TypeError("counter decision requires counterCredits or counterDeadlineAt");
    }
    if (counterCredits !== null && (!Number.isSafeInteger(counterCredits) || counterCredits < 1)) {
      throw new TypeError("counterCredits must be a positive integer");
    }
    if (counterDeadlineAt !== null) assertIsoTimestamp("counterDeadlineAt", counterDeadlineAt);

    const appraisalRecord = Object.freeze({
      appraisalId: appraisalIdFor({ offerDigest: normalizedOffer.offerDigest, threadId, appraisedAt }),
      offerId: normalizedOffer.offerId,
      offerDigest: normalizedOffer.offerDigest,
      threadId,
      decision,
      counterCredits,
      counterDeadlineAt,
      clarifyingQuestion: clarifyingQuestion === null ? null : String(clarifyingQuestion).trim(),
      outwardReply: String(outwardReply).trim(),
      privateReason: String(privateReason).trim(),
      feltBody: Object.freeze([...feltBody]),
      cognition: structuredClone(cognition),
      appraisedAt,
    });

    try {
      return this.#database.transaction(() => {
        const storedOffer = this.#database.prepare(
          "SELECT offer_digest FROM external_work_offers WHERE offer_id=?",
        ).get(normalizedOffer.offerId);
        if (storedOffer === undefined) {
          throw new TypeError(`external work offer ${normalizedOffer.offerId} must be admitted before appraisal`);
        }
        if (storedOffer.offer_digest !== normalizedOffer.offerDigest) {
          throw new IntegrityError(`external work offer ${normalizedOffer.offerId} digest does not match admitted offer`);
        }
        this.#database.prepare(`
          INSERT INTO external_work_appraisals(
            appraisal_id,offer_id,offer_digest,thread_id,decision,appraised_at,record_json,record_digest
          ) VALUES (?,?,?,?,?,?,?,?)
        `).run(
          appraisalRecord.appraisalId,
          appraisalRecord.offerId,
          appraisalRecord.offerDigest,
          appraisalRecord.threadId,
          appraisalRecord.decision,
          appraisalRecord.appraisedAt,
          canonicalJson(appraisalRecord),
          digest(appraisalRecord),
        );

        if (decision !== "accept") {
          return Object.freeze({ appraisal: appraisalRecord, contract: null });
        }

        const contractRecord = Object.freeze({
          contractId: contractIdFor({ offerDigest: normalizedOffer.offerDigest, threadId }),
          offerId: normalizedOffer.offerId,
          offerDigest: normalizedOffer.offerDigest,
          appraisalId: appraisalRecord.appraisalId,
          threadId,
          buyerRef: normalizedOffer.buyerRef,
          title: normalizedOffer.title,
          craftKind: normalizedOffer.craftKind,
          deliverableKind: normalizedOffer.deliverableKind,
          agreedCredits: normalizedOffer.compensationCredits,
          agreedDeadlineAt: normalizedOffer.deadlineAt,
          acceptedAt: appraisedAt,
        });
        this.#database.prepare(`
          INSERT INTO external_work_contracts(
            contract_id,offer_id,offer_digest,appraisal_id,thread_id,buyer_ref,
            agreed_credits,agreed_deadline_at,accepted_at,record_json,record_digest
          ) VALUES (?,?,?,?,?,?,?,?,?,?,?)
        `).run(
          contractRecord.contractId,
          contractRecord.offerId,
          contractRecord.offerDigest,
          contractRecord.appraisalId,
          contractRecord.threadId,
          contractRecord.buyerRef,
          contractRecord.agreedCredits,
          contractRecord.agreedDeadlineAt,
          contractRecord.acceptedAt,
          canonicalJson(contractRecord),
          digest(contractRecord),
        );
        return Object.freeze({ appraisal: appraisalRecord, contract: contractRecord });
      });
    } catch (error) {
      throw translateStorageError(error);
    }
  }

  recordDeliverable({ contractId, threadId, summary, contentText, submittedAt }) {
    assertId("deliverable contractId", contractId);
    assertId("deliverable threadId", threadId);
    assertNonEmpty("deliverable summary", summary);
    assertNonEmpty("deliverable contentText", contentText);
    assertIsoTimestamp("deliverable submittedAt", submittedAt);

    const contract = this.getContract(contractId);
    if (contract === null) throw new TypeError(`contract ${contractId} was not found`);
    if (contract.threadId !== threadId) {
      throw new TypeError(`contract ${contractId} belongs to another Thread`);
    }
    const existingFinal = this.#database.prepare(
      "SELECT verdict FROM external_work_outcomes WHERE contract_id=? AND verdict IN ('accepted','rejected')",
    ).get(contractId);
    if (existingFinal !== undefined) {
      throw new TypeError(`contract ${contractId} is already closed (${existingFinal.verdict})`);
    }
    const prevCount = Number(this.#database.prepare(
      "SELECT COUNT(*) AS count FROM external_work_deliverables WHERE contract_id=?",
    ).get(contractId).count);
    const revision = prevCount + 1;
    const contentDigest = `sha256:${sha256(contentText)}`;
    const record = Object.freeze({
      deliverableId: deliverableIdFor({ contractId, revision }),
      contractId,
      threadId,
      revision,
      summary: summary.trim(),
      contentText,
      contentDigest,
      onTime: Date.parse(submittedAt) <= Date.parse(contract.agreedDeadlineAt),
      submittedAt,
    });
    try {
      this.#database.prepare(`
        INSERT INTO external_work_deliverables(
          deliverable_id,contract_id,thread_id,revision,content_digest,submitted_at,record_json,record_digest
        ) VALUES (?,?,?,?,?,?,?,?)
      `).run(
        record.deliverableId,
        record.contractId,
        record.threadId,
        record.revision,
        record.contentDigest,
        record.submittedAt,
        canonicalJson(record),
        digest(record),
      );
      return record;
    } catch (error) {
      throw translateStorageError(error);
    }
  }

  recordOutcome({ contractId, deliverableId, buyerRef, verdict, feedback, settledCredits, recordedAt }) {
    assertId("outcome contractId", contractId);
    assertId("outcome deliverableId", deliverableId);
    assertNonEmpty("outcome buyerRef", buyerRef);
    if (!BUYER_VERDICTS.includes(verdict)) {
      throw new TypeError(`buyer verdict is invalid: ${verdict}`);
    }
    assertNonEmpty("outcome feedback", feedback);
    assertIsoTimestamp("outcome recordedAt", recordedAt);
    if (!Number.isSafeInteger(settledCredits) || settledCredits < 0) {
      throw new TypeError("settledCredits must be a non-negative integer");
    }

    const contract = this.getContract(contractId);
    if (contract === null) throw new TypeError(`contract ${contractId} was not found`);
    if (contract.buyerRef !== buyerRef.trim()) {
      throw new TypeError(`outcome buyerRef ${buyerRef} does not match contract buyer ${contract.buyerRef}`);
    }
    const delivRow = this.#database.prepare(
      "SELECT record_json,record_digest FROM external_work_deliverables WHERE deliverable_id=? AND contract_id=?",
    ).get(deliverableId, contractId);
    if (delivRow === undefined) {
      throw new TypeError(`deliverable ${deliverableId} does not belong to contract ${contractId}`);
    }
    const deliverable = parseVerifiedJson(`deliverable ${deliverableId}`, delivRow, delivRow.record_digest);
    if (verdict === "accepted" && settledCredits !== contract.agreedCredits) {
      throw new TypeError(`accepted outcome must settle agreedCredits (${contract.agreedCredits})`);
    }
    if (verdict !== "accepted" && settledCredits !== 0) {
      throw new TypeError(`non-accepted outcome (${verdict}) cannot settle credits`);
    }

    const record = Object.freeze({
      outcomeId: outcomeIdFor({ contractId, deliverableId, verdict, recordedAt }),
      contractId,
      deliverableId,
      threadId: contract.threadId,
      buyerRef: contract.buyerRef,
      verdict,
      feedback: feedback.trim(),
      settledCredits,
      onTime: deliverable.onTime,
      recordedAt,
    });
    try {
      this.#database.prepare(`
        INSERT INTO external_work_outcomes(
          outcome_id,contract_id,deliverable_id,thread_id,buyer_ref,verdict,settled_credits,recorded_at,record_json,record_digest
        ) VALUES (?,?,?,?,?,?,?,?,?,?)
      `).run(
        record.outcomeId,
        record.contractId,
        record.deliverableId,
        record.threadId,
        record.buyerRef,
        record.verdict,
        record.settledCredits,
        record.recordedAt,
        canonicalJson(record),
        digest(record),
      );
      return record;
    } catch (error) {
      throw translateStorageError(error);
    }
  }

  buyerTrackRecord(buyerRef, { threadId = null } = {}) {
    assertNonEmpty("buyerTrackRecord buyerRef", buyerRef);
    const rows = threadId === null
      ? this.#database.prepare(
        "SELECT verdict,settled_credits,record_json FROM external_work_outcomes WHERE buyer_ref=? ORDER BY recorded_at DESC",
      ).all(buyerRef.trim())
      : this.#database.prepare(
        "SELECT verdict,settled_credits,record_json FROM external_work_outcomes WHERE buyer_ref=? AND thread_id=? ORDER BY recorded_at DESC",
      ).all(buyerRef.trim(), threadId);
    let accepted = 0;
    let revisions = 0;
    let rejected = 0;
    let disputed = 0;
    let totalSettledCredits = 0;
    for (const row of rows) {
      if (row.verdict === "accepted") accepted += 1;
      else if (row.verdict === "revision_requested") revisions += 1;
      else if (row.verdict === "rejected") rejected += 1;
      else if (row.verdict === "disputed") disputed += 1;
      totalSettledCredits += Number(row.settled_credits ?? 0);
    }
    return Object.freeze({
      buyerRef: buyerRef.trim(),
      outcomes: rows.length,
      accepted,
      revisions,
      rejected,
      disputed,
      totalSettledCredits,
      recentFeedback: Object.freeze(rows.slice(0, 3).map((r) => {
        const parsed = JSON.parse(r.record_json);
        return Object.freeze({ verdict: r.verdict, feedback: parsed.feedback, recordedAt: parsed.recordedAt });
      })),
    });
  }

  threadTrackRecord(threadId) {
    assertId("threadTrackRecord threadId", threadId);
    const rows = this.#database.prepare(
      "SELECT verdict,settled_credits,record_json FROM external_work_outcomes WHERE thread_id=? ORDER BY recorded_at DESC",
    ).all(threadId);
    let accepted = 0;
    let rejected = 0;
    let disputed = 0;
    let onTime = 0;
    let totalEarnedCredits = 0;
    for (const row of rows) {
      const parsed = JSON.parse(row.record_json);
      if (row.verdict === "accepted") accepted += 1;
      else if (row.verdict === "rejected") rejected += 1;
      else if (row.verdict === "disputed") disputed += 1;
      if (parsed.onTime === true) onTime += 1;
      totalEarnedCredits += Number(row.settled_credits ?? 0);
    }
    return Object.freeze({
      threadId,
      outcomes: rows.length,
      accepted,
      rejected,
      disputed,
      onTimeRate: rows.length > 0 ? onTime / rows.length : null,
      totalEarnedCredits,
    });
  }
}

export function openEconomicWorkStore(storage) {
  return new EconomicWorkStore(storage);
}
