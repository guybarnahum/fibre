// Role in Fibre: Thread-side economic participation orchestrator (ADR-0047 / ADR-0046).
// Appraises external work offers from the standalone Work Market service through
// the Thread's living Body, craft/livelihood, buyer track record, and Banking
// balance. Keeps private rationale and felt Body strictly Thread-side while
// binding public acceptances, Banking escrow holds, deliverables, and settlements.
import {
  BUYER_VERDICTS,
  WORK_DECISIONS,
  normalizeWorkOffer,
  threadActorRef,
} from "#core/src/economic-contracts.mjs";
import {
  assertExactKeys,
  assertId,
  assertIsoTimestamp,
  assertNonEmpty,
  assertPlainObject,
} from "./persistence-common.mjs";
import { requireMethod } from "./http-common.mjs";
import { runInteriorCognition } from "./interior-cognition.mjs";
import { livedRegulationForLivedHistory } from "./lived-now-regulation.mjs";
import { feltSocialBody, feltStabilityOf } from "./interoceptive-cognition.mjs";

const EXTERNAL_WORK_ADAPTER = Object.freeze({
  id: "external-work-offer",
  prompt: "interior.work-offer",
  resultSchema: {
    type: "object",
    additionalProperties: false,
    required: [
      "decision",
      "counterCredits",
      "counterDeadlineAt",
      "clarifyingQuestion",
      "outwardReply",
      "privateReason",
    ],
    properties: {
      decision: { type: "string", enum: WORK_DECISIONS },
      counterCredits: { anyOf: [{ type: "integer", minimum: 1 }, { type: "null" }] },
      counterDeadlineAt: { anyOf: [{ type: "string" }, { type: "null" }] },
      clarifyingQuestion: { anyOf: [{ type: "string", minLength: 1, maxLength: 400 }, { type: "null" }] },
      outwardReply: { type: "string", minLength: 1, maxLength: 800 },
      privateReason: { type: "string", minLength: 1, maxLength: 500 },
    },
  },
});

function cognitionWitness(cognition) {
  return Object.freeze({
    provider: cognition.provenance.provider,
    modelId: cognition.provenance.modelId,
    providerRequestId: cognition.provenance.providerRequestId ?? null,
    implementationProfile: structuredClone(cognition.implementationProfile),
    sourceThreadVersion: cognition.provenance.sourceThreadVersion,
    selectedEvidenceRefs: Object.freeze([...cognition.provenance.selectedEvidenceRefs]),
    evidenceRefs: Object.freeze([...cognition.evidenceRefs]),
    contextDigest: cognition.provenance.contextDigest,
  });
}

export function createEconomicWorkService({
  worldReader,
  livedNowStore,
  identityStore,
  semanticStateStore,
  memoryStore,
  situatedLifeStore,
  experienceStore = null,
  workMarketClient,
  bankingClient,
  modelAdapter,
}) {
  requireMethod(worldReader, "economic work worldReader", "getThread");
  requireMethod(livedNowStore, "economic work livedNowStore", "getCurrentSituation");
  requireMethod(livedNowStore, "economic work livedNowStore", "latestPlan");
  requireMethod(identityStore, "economic work identityStore", "getCurrentIdentityView");
  requireMethod(semanticStateStore, "economic work semanticStateStore", "listCurrentState");
  requireMethod(memoryStore, "economic work memoryStore", "listCurrentMemories");
  requireMethod(situatedLifeStore, "economic work situatedLifeStore", "listCurrentLifeRelations");
  requireMethod(workMarketClient, "economic work workMarketClient", "admitOffer");
  requireMethod(workMarketClient, "economic work workMarketClient", "getContractForOffer");
  requireMethod(workMarketClient, "economic work workMarketClient", "acceptOffer");
  requireMethod(workMarketClient, "economic work workMarketClient", "recordResponse");
  requireMethod(workMarketClient, "economic work workMarketClient", "recordDeliverable");
  requireMethod(workMarketClient, "economic work workMarketClient", "recordOutcome");
  requireMethod(workMarketClient, "economic work workMarketClient", "buyerTrackRecord");
  requireMethod(workMarketClient, "economic work workMarketClient", "workerTrackRecord");
  requireMethod(workMarketClient, "economic work workMarketClient", "listContracts");
  requireMethod(bankingClient, "economic work bankingClient", "balance");
  requireMethod(bankingClient, "economic work bankingClient", "holdEscrow");
  requireMethod(bankingClient, "economic work bankingClient", "releaseEscrow");
  requireMethod(bankingClient, "economic work bankingClient", "refundEscrow");
  requireMethod(modelAdapter, "economic work modelAdapter", "invoke");

  const sourceStores = Object.freeze({
    worldStore: worldReader,
    identityStore,
    semanticStateStore,
    memoryStore,
    situatedLifeStore,
    ...(experienceStore === null ? {} : { experienceStore }),
  });

  return Object.freeze({
    async considerOffer({ threadId, offer: rawOffer, at, openBid = false, parentContractId = null }) {
      assertId("economic work threadId", threadId);
      assertIsoTimestamp("economic work at", at);
      const actorRef = threadActorRef(threadId);
      const { offer } = await workMarketClient.admitOffer(rawOffer, { createdAt: at });
      if (Date.parse(offer.deadlineAt) <= Date.parse(at)) {
        throw new TypeError("external work offer deadline must be after the offer time");
      }

      const existing = await workMarketClient.getContractForOffer(actorRef, offer.offerDigest);
      if (existing !== null) {
        return Object.freeze({
          decision: "accept",
          offer,
          privateAppraisal: null,
          publicResponse: null,
          bid: null,
          contract: existing,
          escrow: null,
          alreadyAccepted: true,
        });
      }

      const thread = worldReader.getThread(threadId, { required: false });
      if (thread === null || thread === undefined) {
        throw new TypeError(`Thread ${threadId} was not found`);
      }

      const [
        fibreCredits,
        activeContracts,
        buyerHistoryForThread,
        buyerGlobalRecord,
        threadTrackRecord,
      ] = await Promise.all([
        bankingClient.balance(actorRef),
        workMarketClient.listContracts(actorRef),
        workMarketClient.buyerTrackRecord(offer.buyerRef, { actorRef }),
        workMarketClient.buyerTrackRecord(offer.buyerRef),
        workMarketClient.workerTrackRecord(actorRef),
      ]);
      const currentSituation = livedNowStore.getCurrentSituation(threadId);
      const currentPlan = livedNowStore.latestPlan(threadId, "personal", { at });

      // Compute the Thread's felt Body on the one canonical Body path (ADR-0046, ADR-0050).
      const regulationFrame = currentSituation !== null && typeof livedNowStore.listRecentSituations === "function"
        ? livedRegulationForLivedHistory({
          thread,
          livedNowStore,
          currentSituation,
          experienceStore,
          memoryStore,
          commitments: [{
            targetRef: offer.buyerRef,
            workOutcomes: buyerHistoryForThread.recentOutcomes ?? [],
          }],
          asOf: at,
        })
        : null;
      const commitmentLine = feltStabilityOf(regulationFrame, "commitment").get(offer.buyerRef) ?? null;
      const body = regulationFrame === null
        ? []
        : [...feltSocialBody(regulationFrame), ...(commitmentLine === null ? [] : [commitmentLine])];

      const cognition = await runInteriorCognition({
        threadId,
        at,
        concern: {
          kind: "external_work_offer",
          question: openBid
            ? "How do I want to bid on or respond to this open external work brief?"
            : "How do I want to respond to this external paid work offer?",
          externalContext: {
            offer: structuredClone(offer),
            ...(openBid ? { marketMode: "open_bid" } : {}),
            ...(parentContractId ? { subcontractOf: parentContractId } : {}),
            buyerTrackRecord: {
              withMe: structuredClone(buyerHistoryForThread),
              overall: structuredClone(buyerGlobalRecord),
            },
            myEconomicState: {
              fibreCredits,
              activeContractCount: activeContracts.length,
              trackRecord: structuredClone(threadTrackRecord),
            },
            currentSituation: currentSituation === null ? null : structuredClone(currentSituation),
            currentFlightPlan: currentPlan === null ? null : structuredClone(currentPlan),
            ...(body.length > 0 ? { body: [...body] } : {}),
          },
        },
        adapter: EXTERNAL_WORK_ADAPTER,
        sourceStores,
        modelAdapter,
      });

      assertPlainObject("external work cognition result", cognition.result);
      assertExactKeys("external work cognition result", cognition.result, [
        "decision",
        "counterCredits",
        "counterDeadlineAt",
        "clarifyingQuestion",
        "outwardReply",
        "privateReason",
      ]);
      if (!WORK_DECISIONS.includes(cognition.result.decision)) {
        throw new TypeError(`external work decision is invalid: ${cognition.result.decision}`);
      }
      assertNonEmpty("external work outwardReply", cognition.result.outwardReply);
      assertNonEmpty("external work privateReason", cognition.result.privateReason);

      // Private appraisal stays strictly inside the Thread / World Kernel boundary;
      // Work Market receives ONLY the Thread's chosen outward expression.
      const privateAppraisal = Object.freeze({
        offerId: offer.offerId,
        offerDigest: offer.offerDigest,
        threadId,
        decision: cognition.result.decision,
        privateReason: cognition.result.privateReason.trim(),
        feltBody: Object.freeze([...body]),
        cognition: cognitionWitness(cognition),
        appraisedAt: at,
      });

      // Open-brief bidding mode (ADR-0047 E2 / G1.2): accept or counter submits
      // an immutable competitive bid; buyer awards one winner before escrow locks.
      if (openBid && (cognition.result.decision === "accept" || cognition.result.decision === "counter")) {
        const proposedCredits = cognition.result.counterCredits ?? offer.compensationCredits;
        const proposedDeadlineAt = cognition.result.counterDeadlineAt ?? offer.deadlineAt;
        const { bid } = await workMarketClient.recordBid({
          offerId: offer.offerId,
          offerDigest: offer.offerDigest,
          actorRef,
          proposedCredits,
          proposedDeadlineAt,
          outwardPitch: cognition.result.outwardReply,
          submittedAt: at,
        });
        return Object.freeze({
          decision: cognition.result.decision,
          offer,
          privateAppraisal,
          publicResponse: null,
          bid,
          contract: null,
          escrow: null,
          alreadyAccepted: false,
        });
      }

      if (cognition.result.decision !== "accept") {
        const publicResponse = await workMarketClient.recordResponse({
          offerId: offer.offerId,
          offerDigest: offer.offerDigest,
          actorRef,
          decision: cognition.result.decision,
          counterCredits: cognition.result.counterCredits,
          counterDeadlineAt: cognition.result.counterDeadlineAt,
          clarifyingQuestion: cognition.result.clarifyingQuestion,
          outwardReply: cognition.result.outwardReply,
          respondedAt: at,
        });
        return Object.freeze({
          decision: cognition.result.decision,
          offer,
          privateAppraisal,
          publicResponse,
          bid: null,
          contract: null,
          escrow: null,
          alreadyAccepted: false,
        });
      }

      // Accepting locks buyer funds in Banking escrow BEFORE binding the contract in Work Market.
      const escrowHold = await bankingClient.holdEscrow({
        contractRef: `${offer.offerId}:${actorRef}`,
        buyerRef: offer.buyerRef,
        workerRef: actorRef,
        amount: offer.compensationCredits,
        occurredAt: at,
        note: `Escrow for work offer: ${offer.title}`,
      });
      const { contract } = await workMarketClient.acceptOffer({
        offerId: offer.offerId,
        offerDigest: offer.offerDigest,
        actorRef,
        outwardReply: cognition.result.outwardReply,
        escrowId: escrowHold.escrow.escrowId,
        ...(parentContractId === null ? {} : { parentContractId }),
        acceptedAt: at,
      });

      return Object.freeze({
        decision: "accept",
        offer,
        privateAppraisal,
        publicResponse: null,
        bid: null,
        contract,
        escrow: escrowHold.escrow,
        alreadyAccepted: false,
      });
    },

    // Broadcasts one open market brief to multiple candidate Threads; each
    // Thread independently decides whether to bid, counter-bid, clarify, or refuse.
    async solicitOpenBriefBids({ threadIds, offer: rawOffer, at }) {
      if (!Array.isArray(threadIds) || threadIds.length === 0) {
        throw new TypeError("solicitOpenBriefBids requires at least one candidate threadId");
      }
      assertIsoTimestamp("open brief at", at);
      const { offer } = await workMarketClient.admitOffer(rawOffer, { createdAt: at });
      const bids = [];
      const responses = [];
      const appraisals = [];
      for (const threadId of threadIds) {
        const res = await this.considerOffer({ threadId, offer, at, openBid: true });
        if (res.bid) bids.push(res.bid);
        if (res.publicResponse) responses.push(res.publicResponse);
        if (res.privateAppraisal) appraisals.push(res.privateAppraisal);
      }
      return Object.freeze({
        offer,
        bids: Object.freeze(bids),
        responses: Object.freeze(responses),
        appraisals: Object.freeze(appraisals),
      });
    },

    // Buyer selects one winning Thread bid, locking the winning bid's quoted
    // credits in Banking escrow before binding the contract in Work Market.
    async awardOpenBrief({ offerId, bidId, at, note = null }) {
      assertNonEmpty("award offerId", offerId);
      assertNonEmpty("award bidId", bidId);
      assertIsoTimestamp("award at", at);
      const offer = await workMarketClient.getOffer(offerId);
      if (offer === null) throw new TypeError(`work offer ${offerId} was not found`);
      const bids = await workMarketClient.listBids(offerId);
      const winningBid = bids.find((b) => b.bidId === bidId) ?? null;
      if (winningBid === null) throw new TypeError(`bid ${bidId} was not found for offer ${offerId}`);
      const escrowHold = await bankingClient.holdEscrow({
        contractRef: `${offer.offerId}:${winningBid.actorRef}`,
        buyerRef: offer.buyerRef,
        workerRef: winningBid.actorRef,
        amount: winningBid.proposedCredits,
        occurredAt: at,
        note: `Escrow for awarded bid ${winningBid.bidId}: ${offer.title}`,
      });
      const awarded = await workMarketClient.awardBid({
        offerId: offer.offerId,
        bidId: winningBid.bidId,
        escrowId: escrowHold.escrow.escrowId,
        awardedAt: at,
        note,
      });
      return Object.freeze({
        offer,
        bid: awarded.bid,
        contract: awarded.contract,
        escrow: escrowHold.escrow,
        created: awarded.created,
      });
    },

    // Peer Thread subcontract delegation (ADR-0047 E2 / G1.2 + G4.2): a prime
    // contracting Thread funds a bounded subcontract out of its own Banking balance;
    // the specialist Thread consents independently through its own Body.
    async delegateSubcontract({
      primeThreadId,
      specialistThreadId,
      parentContractId,
      title,
      brief,
      craftKind,
      deliverableKind,
      acceptanceCriteria,
      deadlineAt,
      compensationCredits,
      permissions = [],
      at,
    }) {
      assertId("subcontract primeThreadId", primeThreadId);
      assertId("subcontract specialistThreadId", specialistThreadId);
      if (primeThreadId === specialistThreadId) {
        throw new TypeError("prime Thread cannot subcontract to itself");
      }
      assertNonEmpty("subcontract parentContractId", parentContractId);
      const parent = await workMarketClient.getContract(parentContractId);
      if (parent === null) throw new TypeError(`parent contract ${parentContractId} was not found`);
      if (parent.actorRef !== threadActorRef(primeThreadId)) {
        throw new TypeError(`parent contract ${parentContractId} does not belong to prime Thread ${primeThreadId}`);
      }
      return this.considerOffer({
        threadId: specialistThreadId,
        offer: {
          buyerRef: threadActorRef(primeThreadId),
          title,
          brief,
          craftKind,
          deliverableKind,
          acceptanceCriteria,
          deadlineAt,
          compensationCredits,
          permissions,
        },
        at,
        parentContractId,
      });
    },

    async submitDeliverable({ contractId, threadId, summary, contentText, at }) {
      assertId("deliverable threadId", threadId);
      assertIsoTimestamp("deliverable at", at);
      return workMarketClient.recordDeliverable({
        contractId,
        actorRef: threadActorRef(threadId),
        summary,
        contentText,
        submittedAt: at,
      });
    },

    async recordBuyerOutcome({ contractId, deliverableId, buyerRef, verdict, feedback, taxRate = 0, at }) {
      assertIsoTimestamp("buyer outcome at", at);
      if (!BUYER_VERDICTS.includes(verdict)) {
        throw new TypeError(`buyer verdict is invalid: ${verdict}`);
      }
      const contract = await workMarketClient.getContract(contractId);
      if (contract === null) throw new TypeError(`contract ${contractId} was not found`);
      const settledCredits = verdict === "accepted" ? contract.agreedCredits : 0;
      const outcome = await workMarketClient.recordOutcome({
        contractId,
        deliverableId,
        buyerRef,
        verdict,
        feedback,
        settledCredits,
        recordedAt: at,
      });

      let escrowResolution = null;
      let taxWithholding = null;
      if (contract.escrowId) {
        if (verdict === "accepted") {
          escrowResolution = await bankingClient.releaseEscrow({
            escrowId: contract.escrowId,
            occurredAt: at,
            note: `Settled accepted contract: ${contract.title}`,
          });
          // Optional corporate / civic tax withholding into system:tax_reserve
          // so Thread retained FCR stays post-tax cash-backed.
          const rate = Number(taxRate);
          if (Number.isFinite(rate) && rate > 0 && rate < 1 && typeof bankingClient.withholdCorporateTax === "function") {
            const taxAmount = Math.round(settledCredits * rate);
            if (taxAmount > 0) {
              taxWithholding = await bankingClient.withholdCorporateTax({
                accountRef: contract.actorRef,
                amount: taxAmount,
                refId: `tax:${contract.contractId}`,
                occurredAt: at,
                note: `Corporate / civic tax (${Math.round(rate * 100)}%) on ${contract.title}`,
              });
            }
          }
        } else if (verdict === "rejected") {
          escrowResolution = await bankingClient.refundEscrow({
            escrowId: contract.escrowId,
            occurredAt: at,
            note: `Refunded rejected contract: ${contract.title}`,
          });
        }
      }

      return Object.freeze({
        outcome,
        escrowResolution,
        taxWithholding,
        taxWithheldCredits: taxWithholding ? Math.round(settledCredits * Number(taxRate)) : 0,
        workerBalance: await bankingClient.balance(contract.actorRef),
        buyerBalance: await bankingClient.balance(contract.buyerRef),
      });
    },
  });
}

export { normalizeWorkOffer as normalizeExternalWorkOffer };
