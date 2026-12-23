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
  canonicalJson,
  sha256,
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

export const EXTERNAL_WORK_DELIVER_SCHEMA = Object.freeze({
  type: "object",
  additionalProperties: false,
  required: ["summary", "contentText", "privateNote"],
  properties: {
    summary: { type: "string", minLength: 1, maxLength: 400 },
    contentText: { type: "string", minLength: 1, maxLength: 24000 },
    privateNote: { type: "string", minLength: 1, maxLength: 500 },
  },
});

const EXTERNAL_WORK_DELIVER_ADAPTER = Object.freeze({
  id: "external-work-deliver",
  prompt: "interior.work-deliver",
  resultSchema: EXTERNAL_WORK_DELIVER_SCHEMA,
});

function workMaterialForThread({ experienceStore, threadId, at, includeExcerpts = true }) {
  if (experienceStore === null) {
    return Object.freeze({ readings: Object.freeze([]), learnedSubjects: Object.freeze([]) });
  }
  let excerptBudget = includeExcerpts ? 4 : 0;
  const rawReadings = typeof experienceStore.listThreadReadings === "function"
    ? experienceStore.listThreadReadings(threadId, { limit: 12 })
    : [];
  const readings = rawReadings.map((reading) => {
    const excerpts = [];
    if (excerptBudget > 0 && typeof experienceStore.listReadingSittings === "function") {
      const sittings = experienceStore.listReadingSittings(threadId, reading.workRef, { limit: 2 });
      for (const sitting of sittings) {
        if (excerptBudget <= 0) break;
        const firstPassage = (sitting.passagesRead ?? []).find((p) => typeof p === "string" && p.trim() !== "");
        if (!firstPassage) continue;
        const trimmed = firstPassage.trim();
        excerpts.push(trimmed.length > 360 ? `${trimmed.slice(0, 357).trimEnd()}…` : trimmed);
        excerptBudget -= 1;
      }
    }
    return Object.freeze({
      title: reading.title,
      status: reading.status,
      lastReadAt: reading.lastReadAt,
      ...(excerpts.length > 0 ? { excerpts: Object.freeze(excerpts) } : {}),
    });
  });
  const learnedSubjects = typeof experienceStore.knowledgeSources === "function"
    ? experienceStore.knowledgeSources(threadId, { until: at, limit: 24 }).map((item) => Object.freeze({
      subject: item.subject,
      sourceKind: item.sourceKind,
      lastAt: item.lastAt,
    }))
    : [];
  return Object.freeze({
    readings: Object.freeze(readings),
    learnedSubjects: Object.freeze(learnedSubjects),
  });
}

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

  // Compute the Thread's felt Body on the one canonical Body path (ADR-0046, ADR-0050).
  const feltWorkBody = ({ thread, currentSituation, buyerRef, buyerHistory, at }) => {
    if (currentSituation === null || typeof livedNowStore.listRecentSituations !== "function") return [];
    const frame = livedRegulationForLivedHistory({
      thread, livedNowStore, currentSituation, experienceStore, memoryStore,
      commitments: [{ targetRef: buyerRef, workOutcomes: buyerHistory.recentOutcomes ?? [] }],
      asOf: at,
    });
    if (frame === null) return [];
    const commitmentLine = feltStabilityOf(frame, "commitment").get(buyerRef) ?? null;
    return [...feltSocialBody(frame), ...(commitmentLine === null ? [] : [commitmentLine])];
  };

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
        threadCv,
      ] = await Promise.all([
        bankingClient.balance(actorRef),
        workMarketClient.listContracts(actorRef),
        workMarketClient.buyerTrackRecord(offer.buyerRef, { actorRef }),
        workMarketClient.buyerTrackRecord(offer.buyerRef),
        workMarketClient.workerTrackRecord(actorRef),
        typeof workMarketClient.workerCv === "function"
          ? workMarketClient.workerCv(actorRef)
          : Promise.resolve(null),
      ]);
      const currentSituation = livedNowStore.getCurrentSituation(threadId);
      const currentPlan = livedNowStore.latestPlan(threadId, "personal", { at });
      const body = feltWorkBody({
        thread, currentSituation, buyerRef: offer.buyerRef, buyerHistory: buyerHistoryForThread, at,
      });

      const myWorkMaterial = workMaterialForThread({
        experienceStore,
        threadId,
        at,
        includeExcerpts: false,
      });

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
            myWorkMaterial,
            buyerTrackRecord: {
              withMe: structuredClone(buyerHistoryForThread),
              overall: structuredClone(buyerGlobalRecord),
            },
            myEconomicState: {
              fibreCredits,
              activeContractCount: activeContracts.length,
              trackRecord: structuredClone(threadTrackRecord),
              ...(threadCv?.experienceSummary ? {
                verifiableCv: Object.freeze({
                  completedDeliveries: Number(threadCv.experienceSummary.completedDeliveries ?? 0),
                  acceptanceRate: threadCv.experienceSummary.acceptanceRate ?? null,
                  repeatBuyers: Number(threadCv.experienceSummary.repeatBuyers ?? 0),
                  thisCraft: (threadCv.domains ?? []).find((d) => d.craftKind === offer.craftKind) ?? null,
                }),
              } : {}),
            },
            currentSituation: currentSituation === null ? null : structuredClone(currentSituation),
            currentFlightPlan: currentPlan === null ? null : structuredClone(currentPlan),
            ...(body.length > 0 ? { body: [...body] } : {}),
          },
        },
        adapter: EXTERNAL_WORK_ADAPTER,
        sourceStores,
        modelAdapter,
        decision: {
          callKind: "work-offer",
          context: { category: offer.craftKind },
          subjectRef: `offer:${offer.offerId}`,
          options: [...WORK_DECISIONS],
          choiceOf: (r) => r.decision,
          whyOf: (r) => r.privateReason,
        },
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
        experienceStore?.linkOutcomeBySubject?.(threadId, `offer:${offer.offerId}`, {
          outcomeRef: `bid:${bid.bidId}`,
          at,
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
      experienceStore?.linkOutcomeBySubject?.(threadId, `offer:${offer.offerId}`, {
        outcomeRef: `contract:${contract.contractId}`,
        at,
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
      if (typeof winningBid.actorRef === "string" && winningBid.actorRef.startsWith("thread:")) {
        experienceStore?.linkOutcomeBySubject?.(
          winningBid.actorRef.slice("thread:".length),
          `offer:${offer.offerId}`,
          { outcomeRef: `contract:${awarded.contract.contractId}`, at },
        );
      }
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

    // Execute a bound contract through Thread-owned interior cognition (`interior.work-deliver`, G1.1).
    // Draws strictly from this Thread's own readings, learned knowledge, memories,
    // craft, and felt Body; keeps `privateNote` and felt Body Thread-side while
    // submitting only `summary` and `contentText` to Work Market.
    // When `revisionFeedback` is supplied, the Thread revises its prior draft to
    // address the buyer's concrete critique and submits the next revision number.
    async executeContract({ contractId, threadId, at, revisionFeedback = null, priorDeliverable = null }) {
      assertNonEmpty("execute contractId", contractId);
      assertId("execute threadId", threadId);
      assertIsoTimestamp("execute at", at);
      const actorRef = threadActorRef(threadId);
      const contract = await workMarketClient.getContract(contractId);
      if (contract === null) throw new TypeError(`contract ${contractId} was not found`);
      if (contract.actorRef !== actorRef) {
        throw new TypeError(`contract ${contractId} does not belong to Thread ${threadId}`);
      }
      const offer = await workMarketClient.getOffer(contract.offerId);
      if (offer === null) throw new TypeError(`work offer ${contract.offerId} was not found`);
      if (offer.offerDigest !== contract.offerDigest) {
        throw new TypeError(`contract ${contractId} digest mismatch against offer ${contract.offerId}`);
      }
      const thread = worldReader.getThread(threadId, { required: false });
      if (thread === null || thread === undefined) {
        throw new TypeError(`Thread ${threadId} was not found`);
      }

      const [buyerHistoryForThread, currentSituation] = await Promise.all([
        workMarketClient.buyerTrackRecord(contract.buyerRef, { actorRef }),
        Promise.resolve(livedNowStore.getCurrentSituation(threadId)),
      ]);
      const body = feltWorkBody({
        thread, currentSituation, buyerRef: contract.buyerRef, buyerHistory: buyerHistoryForThread, at,
      });
      const { readings, learnedSubjects } = workMaterialForThread({ experienceStore, threadId, at });
      const revision = typeof revisionFeedback === "string" && revisionFeedback.trim() !== ""
        ? Object.freeze({
          buyerFeedback: revisionFeedback.trim(),
          ...(priorDeliverable ? {
            priorSummary: String(priorDeliverable.summary ?? "").trim(),
            priorContentText: String(priorDeliverable.contentText ?? "").trim(),
          } : {}),
        })
        : null;

      const cognition = await runInteriorCognition({
        threadId,
        at,
        concern: {
          kind: "external_work_deliver",
          question: revision !== null
            ? `Revise your deliverable for "${offer.title}" to directly address the buyer's feedback.`
            : `Produce the contracted deliverable for "${offer.title}" using only your real craft, readings, and knowledge.`,
          externalContext: {
            contract: Object.freeze({
              contractId: contract.contractId,
              offerId: contract.offerId,
              offerDigest: contract.offerDigest,
              buyerRef: contract.buyerRef,
              agreedCredits: contract.agreedCredits,
              agreedDeadlineAt: contract.agreedDeadlineAt,
              acceptedAt: contract.acceptedAt,
            }),
            offer: structuredClone(offer),
            readings,
            learnedSubjects,
            ...(revision === null ? {} : { revision }),
            currentSituation: currentSituation === null ? null : structuredClone(currentSituation),
            ...(body.length > 0 ? { body: [...body] } : {}),
          },
        },
        adapter: EXTERNAL_WORK_DELIVER_ADAPTER,
        sourceStores,
        modelAdapter,
        decision: {
          callKind: "work-deliver",
          context: { category: offer.craftKind },
          subjectRef: `contract:${contract.contractId}`,
          options: ["deliver"],
          choiceOf: () => "deliver",
          whyOf: (r) => r.privateNote,
        },
      });

      assertPlainObject("external work delivery result", cognition.result);
      assertExactKeys("external work delivery result", cognition.result, [
        "summary",
        "contentText",
        "privateNote",
      ]);
      assertNonEmpty("external work delivery summary", cognition.result.summary);
      assertNonEmpty("external work delivery contentText", cognition.result.contentText);
      assertNonEmpty("external work delivery privateNote", cognition.result.privateNote);

      const summary = cognition.result.summary.trim();
      const contentText = cognition.result.contentText.trim();
      const deliverable = await workMarketClient.recordDeliverable({
        contractId: contract.contractId,
        actorRef,
        summary,
        contentText,
        submittedAt: at,
      });
      experienceStore?.linkOutcomeBySubject?.(threadId, `contract:${contract.contractId}`, {
        outcomeRef: `deliverable:${deliverable.deliverableId}`,
        at,
      });

      const privateDelivery = Object.freeze({
        contractId: contract.contractId,
        deliverableId: deliverable.deliverableId,
        offerDigest: contract.offerDigest,
        threadId,
        privateNote: cognition.result.privateNote.trim(),
        feltBody: Object.freeze([...body]),
        cognition: cognitionWitness(cognition),
        deliveredAt: at,
      });

      return Object.freeze({
        deliverable,
        contract,
        offer,
        privateDelivery,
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

    async recordBuyerOutcome({ contractId, deliverableId, buyerRef, verdict, feedback, taxRate = 0, paidAsAgreed = null, at }) {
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

      // Close the Living Loop return arc (ADR-0052): feed buyer verdicts into
      // the Thread's unified `thread_happenings` store using core's existing
      // words (`credited` + `kept` when accepted/paid, `corrected` on revision
      // or rejection, `broken` on unpaid/broken agreement) so economic outcomes
      // reach standing, trust, stability, and mood without a parallel feeder.
      const bodyHappenings = [];
      const workerThreadId = typeof contract.actorRef === "string" && contract.actorRef.startsWith("thread:")
        ? contract.actorRef.slice("thread:".length)
        : null;
      if (workerThreadId) {
        const buyerEntity = /^(?:human|thread|figure):/u.test(buyerRef) ? buyerRef : `human:${buyerRef}`;
        const evidenceRefs = [outcome.outcomeId, contract.contractId].filter(Boolean);
        const noteText = typeof feedback === "string" && feedback.trim() !== ""
          ? feedback.trim().slice(0, 220)
          : contract.title;
        const regardAct = verdict === "accepted" ? "credited" : "corrected";
        const regardAccount = verdict === "accepted"
          ? `Buyer accepted my work on "${contract.title}": ${noteText}`.slice(0, 300)
          : `Buyer ${verdict === "rejected" ? "rejected" : "requested revision on"} my work on "${contract.title}": ${noteText}`.slice(0, 300);
        if (typeof experienceStore?.recordPerceivedRegard === "function") {
          const regardId = `reg_work_${sha256(canonicalJson({ workerThreadId, outcomeId: outcome.outcomeId, act: regardAct })).slice(0, 32)}`;
          const res = experienceStore.recordPerceivedRegard({
            regardId, threadId: workerThreadId, personThreadId: buyerEntity, act: regardAct,
            actorThreadId: buyerEntity, account: regardAccount, evidenceRefs,
            sourceRef: contract.contractId, asOf: at, channel: "messaged",
          });
          bodyHappenings.push(Object.freeze({ happened: regardAct, happeningId: res.regardId, channel: "messaged" }));
        }
        if (typeof experienceStore?.recordLiveHappenings === "function") {
          const faithWord = paidAsAgreed === false ? "broken"
            : verdict === "accepted" ? (settledCredits >= contract.agreedCredits ? "kept" : "broken") : null;
          if (faithWord !== null) {
            const happeningId = `live_work_${sha256(canonicalJson({ workerThreadId, outcomeId: outcome.outcomeId, happened: faithWord })).slice(0, 32)}`;
            const faithAccount = (faithWord === "kept"
              ? `Buyer settled ${settledCredits} FCR as agreed for "${contract.title}".`
              : `Buyer failed to settle payment as agreed for "${contract.title}".`).slice(0, 300);
            experienceStore.recordLiveHappenings({
              threadId: workerThreadId, party: buyerEntity, at, sourceRef: contract.contractId, evidenceRefs,
              happenings: [{
                happeningId, channel: "messaged", subject: "self", subjectName: null,
                whoKey: null, viaRef: null, happened: faithWord, byRef: buyerEntity, account: faithAccount,
              }],
            });
            bodyHappenings.push(Object.freeze({ happened: faithWord, happeningId, channel: "messaged" }));
          }
        }
        // Link the buyer's verdict back to the Thread's private offer and
        // delivery decisions strictly inside World Kernel (work-market never sees decision IDs).
        if (typeof experienceStore?.linkOutcomeBySubject === "function") {
          const outcomeLink = { outcomeRef: `outcome:${outcome.outcomeId}`, at };
          experienceStore.linkOutcomeBySubject(workerThreadId, `offer:${contract.offerId}`, outcomeLink);
          experienceStore.linkOutcomeBySubject(workerThreadId, `contract:${contract.contractId}`, outcomeLink);
        }
      }

      return Object.freeze({
        outcome,
        escrowResolution,
        taxWithholding,
        taxWithheldCredits: taxWithholding ? Math.round(settledCredits * Number(taxRate)) : 0,
        bodyHappenings: Object.freeze(bodyHappenings),
        workerBalance: await bankingClient.balance(contract.actorRef),
        buyerBalance: await bankingClient.balance(contract.buyerRef),
      });
    },
  });
}

export { normalizeWorkOffer as normalizeExternalWorkOffer };
