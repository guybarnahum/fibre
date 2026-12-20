// Role in Fibre: Work Market service store (fibre-work-v1, ADR-0047).
// Owns public work offers, SHA-256 offer digests, public responses/bids,
// bound contracts, deliverables, buyer verdicts, and World-fact reputation.
// Strictly blind to Thread private interiority, Body feelings, and private rationale.
import {
  FIBRE_WORLD_STATE_REQUIREMENTS,
  requireInfraCapabilities,
  requireTransactionalStateGuarantees,
} from "#infra";
import {
  BUYER_VERDICTS,
  WORK_DECISIONS,
  assertActorRef,
  assertIsoTimestamp,
  assertNonEmptyString,
  assertNonNegativeInt,
  assertPlainObject,
  assertPositiveInt,
  canonicalJson,
  normalizeWorkOffer,
  sha256Digest,
  sha256Hex,
} from "#core/src/economic-contracts.mjs";
import { buildWorkerCv } from "./work-cv.mjs";

const PUBLIC_RESPONSE_KINDS = Object.freeze(["counter", "clarify", "refuse"]);

function openWorkMarketDatabase(storage, { readOnly = false } = {}) {
  assertPlainObject("Work Market storage", storage);
  const { infraDriver, stateScopeId } = storage;
  assertNonEmptyString("Work Market storage.stateScopeId", stateScopeId);
  const infra = requireInfraCapabilities(infraDriver, "state");
  requireTransactionalStateGuarantees(infra.state, stateScopeId, FIBRE_WORLD_STATE_REQUIREMENTS);
  return infra.state.open(stateScopeId, { readOnly });
}

function parseVerifiedJson(label, row, expectedDigest) {
  const parsed = JSON.parse(row.record_json);
  if (expectedDigest !== undefined && sha256Digest(parsed) !== expectedDigest) {
    throw new Error(`${label} record digest mismatch`);
  }
  return Object.freeze(parsed);
}

export class WorkMarketStore {
  #database;

  constructor(storage) {
    this.#database = openWorkMarketDatabase(storage);
    try {
      if (!storage.schemaReady) {
        this.#database.exec(`
          CREATE TABLE IF NOT EXISTS work_offers (
            offer_id TEXT PRIMARY KEY,
            offer_digest TEXT NOT NULL UNIQUE CHECK (offer_digest LIKE 'sha256:%'),
            buyer_ref TEXT NOT NULL,
            craft_kind TEXT NOT NULL,
            deadline_at TEXT NOT NULL,
            compensation_credits INTEGER NOT NULL CHECK (compensation_credits > 0),
            created_at TEXT NOT NULL,
            record_json TEXT NOT NULL CHECK (json_valid(record_json))
          ) STRICT;

          CREATE TABLE IF NOT EXISTS work_responses (
            response_id TEXT PRIMARY KEY,
            offer_id TEXT NOT NULL,
            offer_digest TEXT NOT NULL CHECK (offer_digest LIKE 'sha256:%'),
            actor_ref TEXT NOT NULL,
            decision TEXT NOT NULL CHECK (decision IN ('counter','clarify','refuse')),
            responded_at TEXT NOT NULL,
            record_json TEXT NOT NULL CHECK (json_valid(record_json)),
            record_digest TEXT NOT NULL CHECK (record_digest LIKE 'sha256:%'),
            FOREIGN KEY (offer_id) REFERENCES work_offers(offer_id)
          ) STRICT;

          -- Append-only competitive bids on open-market briefs (ADR-0047 E2 / G1.2).
          CREATE TABLE IF NOT EXISTS work_bids (
            bid_id TEXT PRIMARY KEY,
            offer_id TEXT NOT NULL,
            offer_digest TEXT NOT NULL CHECK (offer_digest LIKE 'sha256:%'),
            actor_ref TEXT NOT NULL,
            proposed_credits INTEGER NOT NULL CHECK (proposed_credits > 0),
            proposed_deadline_at TEXT NOT NULL,
            submitted_at TEXT NOT NULL,
            record_json TEXT NOT NULL CHECK (json_valid(record_json)),
            record_digest TEXT NOT NULL CHECK (record_digest LIKE 'sha256:%'),
            UNIQUE (actor_ref, offer_digest),
            FOREIGN KEY (offer_id) REFERENCES work_offers(offer_id)
          ) STRICT;

          CREATE TABLE IF NOT EXISTS work_contracts (
            contract_id TEXT PRIMARY KEY,
            offer_id TEXT NOT NULL,
            offer_digest TEXT NOT NULL CHECK (offer_digest LIKE 'sha256:%'),
            actor_ref TEXT NOT NULL,
            buyer_ref TEXT NOT NULL,
            agreed_credits INTEGER NOT NULL CHECK (agreed_credits > 0),
            agreed_deadline_at TEXT NOT NULL,
            escrow_id TEXT,
            parent_contract_id TEXT,
            accepted_at TEXT NOT NULL,
            record_json TEXT NOT NULL CHECK (json_valid(record_json)),
            record_digest TEXT NOT NULL CHECK (record_digest LIKE 'sha256:%'),
            UNIQUE (actor_ref, offer_digest),
            FOREIGN KEY (offer_id) REFERENCES work_offers(offer_id)
          ) STRICT;

          CREATE TABLE IF NOT EXISTS work_deliverables (
            deliverable_id TEXT PRIMARY KEY,
            contract_id TEXT NOT NULL,
            actor_ref TEXT NOT NULL,
            revision INTEGER NOT NULL CHECK (revision >= 1),
            content_digest TEXT NOT NULL CHECK (content_digest LIKE 'sha256:%'),
            submitted_at TEXT NOT NULL,
            record_json TEXT NOT NULL CHECK (json_valid(record_json)),
            record_digest TEXT NOT NULL CHECK (record_digest LIKE 'sha256:%'),
            UNIQUE (contract_id, revision),
            FOREIGN KEY (contract_id) REFERENCES work_contracts(contract_id)
          ) STRICT;

          CREATE TABLE IF NOT EXISTS work_outcomes (
            outcome_id TEXT PRIMARY KEY,
            contract_id TEXT NOT NULL,
            deliverable_id TEXT NOT NULL,
            actor_ref TEXT NOT NULL,
            buyer_ref TEXT NOT NULL,
            verdict TEXT NOT NULL CHECK (verdict IN ('accepted','revision_requested','rejected','disputed')),
            settled_credits INTEGER NOT NULL CHECK (settled_credits >= 0),
            recorded_at TEXT NOT NULL,
            record_json TEXT NOT NULL CHECK (json_valid(record_json)),
            record_digest TEXT NOT NULL CHECK (record_digest LIKE 'sha256:%'),
            FOREIGN KEY (contract_id) REFERENCES work_contracts(contract_id),
            FOREIGN KEY (deliverable_id) REFERENCES work_deliverables(deliverable_id)
          ) STRICT;

          CREATE INDEX IF NOT EXISTS idx_wm_offers_craft_time ON work_offers(craft_kind, created_at);
          CREATE INDEX IF NOT EXISTS idx_wm_bids_offer ON work_bids(offer_id, proposed_credits, submitted_at);
          CREATE INDEX IF NOT EXISTS idx_wm_contracts_actor ON work_contracts(actor_ref, accepted_at);
          CREATE INDEX IF NOT EXISTS idx_wm_outcomes_buyer ON work_outcomes(buyer_ref, recorded_at);
          CREATE INDEX IF NOT EXISTS idx_wm_outcomes_actor ON work_outcomes(actor_ref, recorded_at);

          CREATE TRIGGER IF NOT EXISTS work_offers_no_update BEFORE UPDATE ON work_offers BEGIN SELECT RAISE(ABORT, 'work_offers is append-only'); END;
          CREATE TRIGGER IF NOT EXISTS work_offers_no_delete BEFORE DELETE ON work_offers BEGIN SELECT RAISE(ABORT, 'work_offers is append-only'); END;
          CREATE TRIGGER IF NOT EXISTS work_responses_no_update BEFORE UPDATE ON work_responses BEGIN SELECT RAISE(ABORT, 'work_responses is append-only'); END;
          CREATE TRIGGER IF NOT EXISTS work_responses_no_delete BEFORE DELETE ON work_responses BEGIN SELECT RAISE(ABORT, 'work_responses is append-only'); END;
          CREATE TRIGGER IF NOT EXISTS work_bids_no_update BEFORE UPDATE ON work_bids BEGIN SELECT RAISE(ABORT, 'work_bids is append-only'); END;
          CREATE TRIGGER IF NOT EXISTS work_bids_no_delete BEFORE DELETE ON work_bids BEGIN SELECT RAISE(ABORT, 'work_bids is append-only'); END;
          CREATE TRIGGER IF NOT EXISTS work_contracts_no_update BEFORE UPDATE ON work_contracts BEGIN SELECT RAISE(ABORT, 'work_contracts is append-only'); END;
          CREATE TRIGGER IF NOT EXISTS work_contracts_no_delete BEFORE DELETE ON work_contracts BEGIN SELECT RAISE(ABORT, 'work_contracts is append-only'); END;
          CREATE TRIGGER IF NOT EXISTS work_deliverables_no_update BEFORE UPDATE ON work_deliverables BEGIN SELECT RAISE(ABORT, 'work_deliverables is append-only'); END;
          CREATE TRIGGER IF NOT EXISTS work_deliverables_no_delete BEFORE DELETE ON work_deliverables BEGIN SELECT RAISE(ABORT, 'work_deliverables is append-only'); END;
          CREATE TRIGGER IF NOT EXISTS work_outcomes_no_update BEFORE UPDATE ON work_outcomes BEGIN SELECT RAISE(ABORT, 'work_outcomes is append-only'); END;
          CREATE TRIGGER IF NOT EXISTS work_outcomes_no_delete BEFORE DELETE ON work_outcomes BEGIN SELECT RAISE(ABORT, 'work_outcomes is append-only'); END;
        `);
      }
    } catch (error) {
      this.#database.close();
      throw error;
    }
  }

  close() { this.#database.close(); }

  admitOffer(candidate, { createdAt }) {
    assertIsoTimestamp("work offer createdAt", createdAt);
    const offer = normalizeWorkOffer(candidate);
    const prior = this.#database.prepare(
      "SELECT offer_digest,record_json FROM work_offers WHERE offer_id=?",
    ).get(offer.offerId);
    if (prior !== undefined) {
      if (prior.offer_digest !== offer.offerDigest) {
        throw new Error(`work offer ${offer.offerId} digest conflict`);
      }
      return Object.freeze({ offer: normalizeWorkOffer(JSON.parse(prior.record_json)), created: false });
    }
    this.#database.prepare(`
      INSERT INTO work_offers(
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
  }

  getOffer(offerId) {
    assertNonEmptyString("offerId", offerId);
    const row = this.#database.prepare("SELECT record_json FROM work_offers WHERE offer_id=?").get(offerId);
    return row === undefined ? null : normalizeWorkOffer(JSON.parse(row.record_json));
  }

  listOffers({ craftKind = null, before = null, limit = 50 } = {}) {
    const clauses = [];
    const params = [];
    if (craftKind !== null) {
      clauses.push("craft_kind=?");
      params.push(assertNonEmptyString("craftKind", craftKind));
    }
    if (before !== null) {
      clauses.push("created_at<=?");
      params.push(assertIsoTimestamp("before", before));
    }
    const where = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";
    params.push(Math.max(1, Math.min(200, Number(limit) || 50)));
    return this.#database.prepare(
      `SELECT record_json FROM work_offers ${where} ORDER BY created_at DESC LIMIT ?`,
    ).all(...params).map((row) => normalizeWorkOffer(JSON.parse(row.record_json)));
  }

  recordResponse({
    offerId,
    offerDigest,
    actorRef,
    decision,
    counterCredits = null,
    counterDeadlineAt = null,
    clarifyingQuestion = null,
    outwardReply,
    respondedAt,
  }) {
    assertNonEmptyString("response offerId", offerId);
    assertNonEmptyString("response offerDigest", offerDigest);
    const normalizedActor = assertActorRef("response actorRef", actorRef);
    if (!PUBLIC_RESPONSE_KINDS.includes(decision)) {
      throw new TypeError(`public response decision must be counter, clarify, or refuse (got ${decision})`);
    }
    const reply = assertNonEmptyString("response outwardReply", outwardReply);
    assertIsoTimestamp("response respondedAt", respondedAt);
    if (decision === "clarify") assertNonEmptyString("clarify clarifyingQuestion", clarifyingQuestion);
    if (decision === "counter" && counterCredits === null && counterDeadlineAt === null) {
      throw new TypeError("counter response requires counterCredits or counterDeadlineAt");
    }
    if (counterCredits !== null) assertPositiveInt("counterCredits", counterCredits);
    if (counterDeadlineAt !== null) assertIsoTimestamp("counterDeadlineAt", counterDeadlineAt);

    const storedOffer = this.#database.prepare(
      "SELECT offer_digest FROM work_offers WHERE offer_id=?",
    ).get(offerId);
    if (storedOffer === undefined) throw new TypeError(`work offer ${offerId} was not found`);
    if (storedOffer.offer_digest !== offerDigest) {
      throw new Error(`work offer ${offerId} digest mismatch`);
    }

    const record = Object.freeze({
      responseId: `wmr_${sha256Hex(canonicalJson({ offerDigest, actorRef: normalizedActor, decision, respondedAt })).slice(0, 48)}`,
      offerId,
      offerDigest,
      actorRef: normalizedActor,
      decision,
      counterCredits,
      counterDeadlineAt,
      clarifyingQuestion: clarifyingQuestion === null ? null : String(clarifyingQuestion).trim(),
      outwardReply: reply,
      respondedAt,
    });
    const recordDigest = sha256Digest(record);
    this.#database.prepare(`
      INSERT INTO work_responses(
        response_id,offer_id,offer_digest,actor_ref,decision,responded_at,record_json,record_digest
      ) VALUES (?,?,?,?,?,?,?,?)
    `).run(
      record.responseId,
      record.offerId,
      record.offerDigest,
      record.actorRef,
      record.decision,
      record.respondedAt,
      canonicalJson(record),
      recordDigest,
    );
    return record;
  }

  // Records a Thread's independent competitive bid on an open brief (ADR-0047 E2).
  // Bound to the exact SHA-256 offerDigest; one idempotent bid per actor per digest.
  recordBid({
    offerId,
    offerDigest,
    actorRef,
    proposedCredits,
    proposedDeadlineAt,
    outwardPitch,
    submittedAt,
  }) {
    assertNonEmptyString("bid offerId", offerId);
    assertNonEmptyString("bid offerDigest", offerDigest);
    const normalizedActor = assertActorRef("bid actorRef", actorRef);
    assertPositiveInt("bid proposedCredits", proposedCredits);
    assertIsoTimestamp("bid proposedDeadlineAt", proposedDeadlineAt);
    const pitch = assertNonEmptyString("bid outwardPitch", outwardPitch);
    assertIsoTimestamp("bid submittedAt", submittedAt);
    if (Date.parse(proposedDeadlineAt) <= Date.parse(submittedAt)) {
      throw new TypeError("bid proposedDeadlineAt must be after submittedAt");
    }

    const storedOffer = this.#database.prepare(
      "SELECT offer_digest FROM work_offers WHERE offer_id=?",
    ).get(offerId);
    if (storedOffer === undefined) throw new TypeError(`work offer ${offerId} was not found`);
    if (storedOffer.offer_digest !== offerDigest) {
      throw new Error(`work offer ${offerId} digest mismatch`);
    }

    const existing = this.#database.prepare(
      "SELECT record_json,record_digest FROM work_bids WHERE actor_ref=? AND offer_digest=?",
    ).get(normalizedActor, offerDigest);
    if (existing !== undefined) {
      return Object.freeze({ bid: parseVerifiedJson("bid", existing, existing.record_digest), created: false });
    }

    const bid = Object.freeze({
      bidId: `wmb_${sha256Hex(canonicalJson({ offerDigest, actorRef: normalizedActor })).slice(0, 48)}`,
      offerId,
      offerDigest,
      actorRef: normalizedActor,
      proposedCredits,
      proposedDeadlineAt,
      outwardPitch: pitch,
      submittedAt,
    });
    this.#database.prepare(`
      INSERT INTO work_bids(
        bid_id,offer_id,offer_digest,actor_ref,proposed_credits,proposed_deadline_at,submitted_at,record_json,record_digest
      ) VALUES (?,?,?,?,?,?,?,?,?)
    `).run(
      bid.bidId,
      bid.offerId,
      bid.offerDigest,
      bid.actorRef,
      bid.proposedCredits,
      bid.proposedDeadlineAt,
      bid.submittedAt,
      canonicalJson(bid),
      sha256Digest(bid),
    );
    return Object.freeze({ bid, created: true });
  }

  getBid(bidId) {
    assertNonEmptyString("bidId", bidId);
    const row = this.#database.prepare(
      "SELECT record_json,record_digest FROM work_bids WHERE bid_id=?",
    ).get(bidId);
    return row === undefined ? null : parseVerifiedJson(`bid ${bidId}`, row, row.record_digest);
  }

  listBids(offerId, { limit = 100, includeCv = false } = {}) {
    assertNonEmptyString("offerId", offerId);
    const bounded = Math.max(1, Math.min(500, Math.trunc(Number(limit) || 100)));
    const bids = this.#database.prepare(
      "SELECT record_json,record_digest FROM work_bids WHERE offer_id=? ORDER BY proposed_credits ASC, submitted_at ASC LIMIT ?",
    ).all(offerId, bounded).map((row) => parseVerifiedJson("bid", row, row.record_digest));
    if (!includeCv) return bids;
    const cvCache = new Map();
    return bids.map((bid) => {
      if (!cvCache.has(bid.actorRef)) cvCache.set(bid.actorRef, this.workerCv(bid.actorRef));
      return Object.freeze({ ...bid, workerCv: cvCache.get(bid.actorRef) });
    });
  }

  // Buyer awards an open brief to one winning Thread bid, binding the winning
  // bid's quoted credits, deadline, and Banking escrowId into work_contracts.
  awardBid({ offerId, bidId, escrowId = null, awardedAt, note = null }) {
    assertNonEmptyString("award offerId", offerId);
    assertNonEmptyString("award bidId", bidId);
    if (escrowId !== null) assertNonEmptyString("award escrowId", escrowId);
    assertIsoTimestamp("award awardedAt", awardedAt);

    return this.#database.transaction(() => {
      const offer = this.getOffer(offerId);
      if (offer === null) throw new TypeError(`work offer ${offerId} was not found`);
      const bid = this.getBid(bidId);
      if (bid === null || bid.offerId !== offerId) {
        throw new TypeError(`bid ${bidId} does not belong to offer ${offerId}`);
      }
      if (bid.offerDigest !== offer.offerDigest) {
        throw new Error(`bid ${bidId} offerDigest mismatch`);
      }
      const existing = this.getContractForOffer(bid.actorRef, offer.offerDigest);
      if (existing !== null) {
        return Object.freeze({ contract: existing, bid, created: false });
      }
      const contract = Object.freeze({
        contractId: `wmc_${sha256Hex(canonicalJson({ offerDigest: offer.offerDigest, actorRef: bid.actorRef })).slice(0, 48)}`,
        offerId: offer.offerId,
        offerDigest: offer.offerDigest,
        actorRef: bid.actorRef,
        buyerRef: offer.buyerRef,
        title: offer.title,
        craftKind: offer.craftKind,
        deliverableKind: offer.deliverableKind,
        agreedCredits: bid.proposedCredits,
        agreedDeadlineAt: bid.proposedDeadlineAt,
        escrowId,
        winningBidId: bid.bidId,
        parentContractId: null,
        outwardReply: bid.outwardPitch,
        ...(note ? { awardNote: String(note).trim() } : {}),
        acceptedAt: awardedAt,
      });
      this.#database.prepare(`
        INSERT INTO work_contracts(
          contract_id,offer_id,offer_digest,actor_ref,buyer_ref,
          agreed_credits,agreed_deadline_at,escrow_id,parent_contract_id,accepted_at,record_json,record_digest
        ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)
      `).run(
        contract.contractId,
        contract.offerId,
        contract.offerDigest,
        contract.actorRef,
        contract.buyerRef,
        contract.agreedCredits,
        contract.agreedDeadlineAt,
        contract.escrowId,
        null,
        contract.acceptedAt,
        canonicalJson(contract),
        sha256Digest(contract),
      );
      return Object.freeze({ contract, bid, created: true });
    });
  }

  acceptOffer({ offerId, offerDigest, actorRef, outwardReply, escrowId = null, parentContractId = null, acceptedAt }) {
    assertNonEmptyString("accept offerId", offerId);
    assertNonEmptyString("accept offerDigest", offerDigest);
    const normalizedActor = assertActorRef("accept actorRef", actorRef);
    const reply = assertNonEmptyString("accept outwardReply", outwardReply);
    if (escrowId !== null) assertNonEmptyString("accept escrowId", escrowId);
    if (parentContractId !== null) assertNonEmptyString("accept parentContractId", parentContractId);
    assertIsoTimestamp("accept acceptedAt", acceptedAt);

    return this.#database.transaction(() => {
      const storedOffer = this.#database.prepare(
        "SELECT offer_digest,record_json FROM work_offers WHERE offer_id=?",
      ).get(offerId);
      if (storedOffer === undefined) throw new TypeError(`work offer ${offerId} was not found`);
      if (storedOffer.offer_digest !== offerDigest) {
        throw new Error(`work offer ${offerId} digest mismatch: offer terms changed after appraisal`);
      }
      const offer = normalizeWorkOffer(JSON.parse(storedOffer.record_json));
      const existing = this.getContractForOffer(normalizedActor, offer.offerDigest);
      if (existing !== null) {
        return Object.freeze({ contract: existing, created: false });
      }
      const contract = Object.freeze({
        contractId: `wmc_${sha256Hex(canonicalJson({ offerDigest: offer.offerDigest, actorRef: normalizedActor })).slice(0, 48)}`,
        offerId: offer.offerId,
        offerDigest: offer.offerDigest,
        actorRef: normalizedActor,
        buyerRef: offer.buyerRef,
        title: offer.title,
        craftKind: offer.craftKind,
        deliverableKind: offer.deliverableKind,
        agreedCredits: offer.compensationCredits,
        agreedDeadlineAt: offer.deadlineAt,
        escrowId,
        ...(parentContractId === null ? {} : { parentContractId }),
        outwardReply: reply,
        acceptedAt,
      });
      this.#database.prepare(`
        INSERT INTO work_contracts(
          contract_id,offer_id,offer_digest,actor_ref,buyer_ref,
          agreed_credits,agreed_deadline_at,escrow_id,parent_contract_id,accepted_at,record_json,record_digest
        ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)
      `).run(
        contract.contractId,
        contract.offerId,
        contract.offerDigest,
        contract.actorRef,
        contract.buyerRef,
        contract.agreedCredits,
        contract.agreedDeadlineAt,
        contract.escrowId,
        parentContractId,
        contract.acceptedAt,
        canonicalJson(contract),
        sha256Digest(contract),
      );
      return Object.freeze({ contract, created: true });
    });
  }

  getContractForOffer(actorRef, offerDigest) {
    const normalizedActor = assertActorRef("actorRef", actorRef);
    assertNonEmptyString("offerDigest", offerDigest);
    const row = this.#database.prepare(
      "SELECT record_json,record_digest FROM work_contracts WHERE actor_ref=? AND offer_digest=?",
    ).get(normalizedActor, offerDigest);
    return row === undefined ? null : parseVerifiedJson(`contract ${offerDigest}`, row, row.record_digest);
  }

  getContract(contractId) {
    assertNonEmptyString("contractId", contractId);
    const row = this.#database.prepare(
      "SELECT record_json,record_digest FROM work_contracts WHERE contract_id=?",
    ).get(contractId);
    return row === undefined ? null : parseVerifiedJson(`contract ${contractId}`, row, row.record_digest);
  }

  listContracts(actorRef, { limit = 100 } = {}) {
    const normalizedActor = assertActorRef("actorRef", actorRef);
    const bounded = Math.max(1, Math.min(500, Math.trunc(Number(limit) || 100)));
    return this.#database.prepare(
      "SELECT record_json,record_digest FROM work_contracts WHERE actor_ref=? ORDER BY accepted_at DESC LIMIT ?",
    ).all(normalizedActor, bounded).map((row) => parseVerifiedJson("contract", row, row.record_digest));
  }

  recordDeliverable({ contractId, actorRef, summary, contentText, submittedAt }) {
    assertNonEmptyString("deliverable contractId", contractId);
    const normalizedActor = assertActorRef("deliverable actorRef", actorRef);
    const cleanSummary = assertNonEmptyString("deliverable summary", summary);
    assertNonEmptyString("deliverable contentText", contentText);
    assertIsoTimestamp("deliverable submittedAt", submittedAt);

    const contract = this.getContract(contractId);
    if (contract === null) throw new TypeError(`contract ${contractId} was not found`);
    if (contract.actorRef !== normalizedActor) {
      throw new TypeError(`contract ${contractId} belongs to another actor`);
    }
    const existingFinal = this.#database.prepare(
      "SELECT verdict FROM work_outcomes WHERE contract_id=? AND verdict IN ('accepted','rejected')",
    ).get(contractId);
    if (existingFinal !== undefined) {
      throw new TypeError(`contract ${contractId} is already closed (${existingFinal.verdict})`);
    }
    const prevCount = Number(this.#database.prepare(
      "SELECT COUNT(*) AS count FROM work_deliverables WHERE contract_id=?",
    ).get(contractId).count);
    const revision = prevCount + 1;
    const record = Object.freeze({
      deliverableId: `wmd_${sha256Hex(canonicalJson({ contractId, revision })).slice(0, 48)}`,
      contractId,
      actorRef: normalizedActor,
      revision,
      summary: cleanSummary,
      contentText,
      contentDigest: `sha256:${sha256Hex(contentText)}`,
      onTime: Date.parse(submittedAt) <= Date.parse(contract.agreedDeadlineAt),
      submittedAt,
    });
    this.#database.prepare(`
      INSERT INTO work_deliverables(
        deliverable_id,contract_id,actor_ref,revision,content_digest,submitted_at,record_json,record_digest
      ) VALUES (?,?,?,?,?,?,?,?)
    `).run(
      record.deliverableId,
      record.contractId,
      record.actorRef,
      record.revision,
      record.contentDigest,
      record.submittedAt,
      canonicalJson(record),
      sha256Digest(record),
    );
    return record;
  }

  recordOutcome({ contractId, deliverableId, buyerRef, verdict, feedback, settledCredits, recordedAt }) {
    assertNonEmptyString("outcome contractId", contractId);
    assertNonEmptyString("outcome deliverableId", deliverableId);
    const normalizedBuyer = assertActorRef("outcome buyerRef", buyerRef);
    if (!BUYER_VERDICTS.includes(verdict)) {
      throw new TypeError(`buyer verdict is invalid: ${verdict}`);
    }
    const cleanFeedback = assertNonEmptyString("outcome feedback", feedback);
    assertNonNegativeInt("outcome settledCredits", settledCredits);
    assertIsoTimestamp("outcome recordedAt", recordedAt);

    const contract = this.getContract(contractId);
    if (contract === null) throw new TypeError(`contract ${contractId} was not found`);
    if (contract.buyerRef !== normalizedBuyer) {
      throw new TypeError(`outcome buyerRef ${normalizedBuyer} does not match contract buyer ${contract.buyerRef}`);
    }
    const delivRow = this.#database.prepare(
      "SELECT record_json,record_digest FROM work_deliverables WHERE deliverable_id=? AND contract_id=?",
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
      outcomeId: `wmout_${sha256Hex(canonicalJson({ contractId, deliverableId, verdict, recordedAt })).slice(0, 48)}`,
      contractId,
      deliverableId,
      actorRef: contract.actorRef,
      buyerRef: contract.buyerRef,
      verdict,
      feedback: cleanFeedback,
      settledCredits,
      onTime: deliverable.onTime,
      recordedAt,
    });
    this.#database.prepare(`
      INSERT INTO work_outcomes(
        outcome_id,contract_id,deliverable_id,actor_ref,buyer_ref,verdict,settled_credits,recorded_at,record_json,record_digest
      ) VALUES (?,?,?,?,?,?,?,?,?,?)
    `).run(
      record.outcomeId,
      record.contractId,
      record.deliverableId,
      record.actorRef,
      record.buyerRef,
      record.verdict,
      record.settledCredits,
      record.recordedAt,
      canonicalJson(record),
      sha256Digest(record),
    );
    return record;
  }

  buyerTrackRecord(buyerRef, { actorRef = null } = {}) {
    const normalizedBuyer = assertActorRef("buyerTrackRecord buyerRef", buyerRef);
    const normalizedActor = actorRef === null ? null : assertActorRef("buyerTrackRecord actorRef", actorRef);
    const aggRows = normalizedActor === null
      ? this.#database.prepare(
        "SELECT verdict, COUNT(*) AS n, COALESCE(SUM(settled_credits), 0) AS settled FROM work_outcomes WHERE buyer_ref=? GROUP BY verdict",
      ).all(normalizedBuyer)
      : this.#database.prepare(
        "SELECT verdict, COUNT(*) AS n, COALESCE(SUM(settled_credits), 0) AS settled FROM work_outcomes WHERE buyer_ref=? AND actor_ref=? GROUP BY verdict",
      ).all(normalizedBuyer, normalizedActor);
    let outcomes = 0;
    let accepted = 0;
    let revisions = 0;
    let rejected = 0;
    let disputed = 0;
    let totalSettledCredits = 0;
    for (const row of aggRows) {
      const n = Number(row.n ?? 0);
      outcomes += n;
      if (row.verdict === "accepted") accepted += n;
      else if (row.verdict === "revision_requested") revisions += n;
      else if (row.verdict === "rejected") rejected += n;
      else if (row.verdict === "disputed") disputed += n;
      totalSettledCredits += Number(row.settled ?? 0);
    }
    const recentRows = normalizedActor === null
      ? this.#database.prepare(
        "SELECT outcome_id, verdict, recorded_at, record_json FROM work_outcomes WHERE buyer_ref=? ORDER BY recorded_at DESC LIMIT 32",
      ).all(normalizedBuyer)
      : this.#database.prepare(
        "SELECT outcome_id, verdict, recorded_at, record_json FROM work_outcomes WHERE buyer_ref=? AND actor_ref=? ORDER BY recorded_at DESC LIMIT 32",
      ).all(normalizedBuyer, normalizedActor);
    return Object.freeze({
      buyerRef: normalizedBuyer,
      outcomes,
      accepted,
      revisions,
      rejected,
      disputed,
      totalSettledCredits,
      recentFeedback: Object.freeze(recentRows.slice(0, 3).map((r) => {
        const parsed = JSON.parse(r.record_json);
        return Object.freeze({ verdict: r.verdict, feedback: parsed.feedback, recordedAt: parsed.recordedAt });
      })),
      recentOutcomes: Object.freeze(recentRows.map((r) => Object.freeze({
        outcomeId: r.outcome_id,
        verdict: r.verdict,
        recordedAt: r.recorded_at,
      }))),
    });
  }

  workerTrackRecord(actorRef) {
    const normalizedActor = assertActorRef("workerTrackRecord actorRef", actorRef);
    const aggRows = this.#database.prepare(`
      SELECT
        verdict,
        COUNT(*) AS n,
        COALESCE(SUM(settled_credits), 0) AS earned,
        SUM(CASE WHEN json_extract(record_json, '$.onTime') = 1 THEN 1 ELSE 0 END) AS on_time
      FROM work_outcomes
      WHERE actor_ref=?
      GROUP BY verdict
    `).all(normalizedActor);
    let outcomes = 0;
    let accepted = 0;
    let rejected = 0;
    let disputed = 0;
    let onTime = 0;
    let totalEarnedCredits = 0;
    for (const row of aggRows) {
      const n = Number(row.n ?? 0);
      outcomes += n;
      if (row.verdict === "accepted") accepted += n;
      else if (row.verdict === "rejected") rejected += n;
      else if (row.verdict === "disputed") disputed += n;
      onTime += Number(row.on_time ?? 0);
      totalEarnedCredits += Number(row.earned ?? 0);
    }
    return Object.freeze({
      actorRef: normalizedActor,
      outcomes,
      accepted,
      rejected,
      disputed,
      onTimeRate: outcomes > 0 ? onTime / outcomes : null,
      totalEarnedCredits,
    });
  }

  // Cryptographically verifiable Work CV ("experience-age", ADR-0048).
  workerCv(actorRef, options = {}) {
    return buildWorkerCv(this.#database, actorRef, options);
  }

  overview({ limit = 25 } = {}) {
    const bounded = Math.max(1, Math.min(50, Number(limit) || 25));
    const offersCount = Number(this.#database.prepare("SELECT COUNT(*) AS n FROM work_offers").get().n);
    const bidsCount = Number(this.#database.prepare("SELECT COUNT(*) AS n FROM work_bids").get().n);
    const responseRows = this.#database.prepare(
      "SELECT decision, COUNT(*) AS n FROM work_responses GROUP BY decision",
    ).all();
    const contractAgg = this.#database.prepare(
      "SELECT COUNT(*) AS n, COALESCE(SUM(agreed_credits), 0) AS agreed, SUM(CASE WHEN parent_contract_id IS NOT NULL THEN 1 ELSE 0 END) AS subcontracts FROM work_contracts",
    ).get();
    const deliverablesCount = Number(this.#database.prepare("SELECT COUNT(*) AS n FROM work_deliverables").get().n);
    const outcomeRows = this.#database.prepare(
      "SELECT verdict, COUNT(*) AS n, COALESCE(SUM(settled_credits), 0) AS settled FROM work_outcomes GROUP BY verdict",
    ).all();

    const decisions = { accept: Number(contractAgg.n), counter: 0, clarify: 0, refuse: 0 };
    for (const r of responseRows) decisions[r.decision] = Number(r.n);
    const verdicts = { accepted: 0, revision_requested: 0, rejected: 0, disputed: 0 };
    let settledCredits = 0;
    for (const r of outcomeRows) {
      verdicts[r.verdict] = Number(r.n);
      settledCredits += Number(r.settled ?? 0);
    }

    const recentContracts = this.#database.prepare(
      "SELECT record_json, record_digest FROM work_contracts ORDER BY accepted_at DESC LIMIT ?",
    ).all(bounded).map((row) => parseVerifiedJson("contract", row, row.record_digest));
    const recentOutcomes = this.#database.prepare(
      "SELECT record_json, record_digest FROM work_outcomes ORDER BY recorded_at DESC LIMIT ?",
    ).all(bounded).map((row) => parseVerifiedJson("outcome", row, row.record_digest));

    return Object.freeze({
      contract: "fibre-work-market-overview-v0.1",
      totals: Object.freeze({
        offers: offersCount,
        bids: bidsCount,
        decisions: Object.freeze(decisions),
        contracts: Number(contractAgg.n),
        subcontracts: Number(contractAgg.subcontracts ?? 0),
        agreedCredits: Number(contractAgg.agreed),
        deliverables: deliverablesCount,
        verdicts: Object.freeze(verdicts),
        settledCredits,
      }),
      recentContracts: Object.freeze(recentContracts),
      recentOutcomes: Object.freeze(recentOutcomes),
    });
  }
}

export function openWorkMarketStore(storage) {
  return new WorkMarketStore(storage);
}

export { BUYER_VERDICTS, WORK_DECISIONS, normalizeWorkOffer };
