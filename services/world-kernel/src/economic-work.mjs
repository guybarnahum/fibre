// Role in Fibre: G1.1 external economic work service (ADR-0047 E1 / ADR-0046).
// Appraises external work offers through the Thread's living Body, craft/livelihood,
// buyer track record, and Fibre Credit balance; binds accepted contracts by SHA-256
// offer digest; records deliverables; and settles buyer verdicts onto the credit ledger.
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
import { feltSocialBody } from "./interoceptive-cognition.mjs";
import {
  BUYER_VERDICTS,
  WORK_APPRAISAL_DECISIONS,
  normalizeExternalWorkOffer,
} from "./economic-work-store.mjs";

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
      decision: { type: "string", enum: WORK_APPRAISAL_DECISIONS },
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
  economicWorkStore,
  fibreCreditStore,
  modelAdapter,
}) {
  requireMethod(worldReader, "economic work worldReader", "getThread");
  requireMethod(livedNowStore, "economic work livedNowStore", "getCurrentSituation");
  requireMethod(livedNowStore, "economic work livedNowStore", "latestPlan");
  requireMethod(identityStore, "economic work identityStore", "getCurrentIdentityView");
  requireMethod(semanticStateStore, "economic work semanticStateStore", "listCurrentState");
  requireMethod(memoryStore, "economic work memoryStore", "listCurrentMemories");
  requireMethod(situatedLifeStore, "economic work situatedLifeStore", "listCurrentLifeRelations");
  requireMethod(economicWorkStore, "economic work economicWorkStore", "admitOffer");
  requireMethod(economicWorkStore, "economic work economicWorkStore", "recordAppraisalAndOptionalContract");
  requireMethod(fibreCreditStore, "economic work fibreCreditStore", "balance");
  requireMethod(fibreCreditStore, "economic work fibreCreditStore", "recordLedgerEntry");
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
    async considerOffer({ threadId, offer: rawOffer, at }) {
      assertId("economic work threadId", threadId);
      assertIsoTimestamp("economic work at", at);
      const { offer } = economicWorkStore.admitOffer(rawOffer, { createdAt: at });
      if (Date.parse(offer.deadlineAt) <= Date.parse(at)) {
        throw new TypeError("external work offer deadline must be after the offer time");
      }

      const existing = economicWorkStore.getContractForOffer(threadId, offer.offerDigest);
      if (existing !== null) {
        return Object.freeze({
          decision: "accept",
          offer,
          appraisal: null,
          contract: existing,
          alreadyAccepted: true,
        });
      }

      const thread = worldReader.getThread(threadId, { required: false });
      if (thread === null || thread === undefined) {
        throw new TypeError(`Thread ${threadId} was not found`);
      }

      const fibreCredits = fibreCreditStore.balance(threadId);
      const currentSituation = livedNowStore.getCurrentSituation(threadId);
      const currentPlan = livedNowStore.latestPlan(threadId, "personal", { at });
      const activeContracts = economicWorkStore.listContracts(threadId);
      const buyerHistoryForThread = economicWorkStore.buyerTrackRecord(offer.buyerRef, { threadId });
      const buyerGlobalRecord = economicWorkStore.buyerTrackRecord(offer.buyerRef);
      const threadTrackRecord = economicWorkStore.threadTrackRecord(threadId);

      // Compute the Thread's felt Body on the one canonical Body path (ADR-0046).
      const body = currentSituation !== null && typeof livedNowStore.listRecentSituations === "function"
        ? feltSocialBody(livedRegulationForLivedHistory({
          thread,
          livedNowStore,
          currentSituation,
          experienceStore,
          memoryStore,
          asOf: at,
        }))
        : [];

      const cognition = await runInteriorCognition({
        threadId,
        at,
        concern: {
          kind: "external_work_offer",
          question: "How do I want to respond to this external paid work offer?",
          externalContext: {
            offer: structuredClone(offer),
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
      if (!WORK_APPRAISAL_DECISIONS.includes(cognition.result.decision)) {
        throw new TypeError(`external work decision is invalid: ${cognition.result.decision}`);
      }
      assertNonEmpty("external work outwardReply", cognition.result.outwardReply);
      assertNonEmpty("external work privateReason", cognition.result.privateReason);

      const witness = cognitionWitness(cognition);
      const recorded = economicWorkStore.recordAppraisalAndOptionalContract({
        offer,
        threadId,
        decision: cognition.result.decision,
        counterCredits: cognition.result.counterCredits,
        counterDeadlineAt: cognition.result.counterDeadlineAt,
        clarifyingQuestion: cognition.result.clarifyingQuestion,
        outwardReply: cognition.result.outwardReply,
        privateReason: cognition.result.privateReason,
        feltBody: body,
        cognition: witness,
        appraisedAt: at,
      });

      return Object.freeze({
        decision: cognition.result.decision,
        offer,
        appraisal: recorded.appraisal,
        contract: recorded.contract,
        alreadyAccepted: false,
      });
    },

    submitDeliverable({ contractId, threadId, summary, contentText, at }) {
      assertIsoTimestamp("deliverable at", at);
      return economicWorkStore.recordDeliverable({
        contractId,
        threadId,
        summary,
        contentText,
        submittedAt: at,
      });
    },

    recordBuyerOutcome({ contractId, deliverableId, buyerRef, verdict, feedback, at }) {
      assertIsoTimestamp("buyer outcome at", at);
      if (!BUYER_VERDICTS.includes(verdict)) {
        throw new TypeError(`buyer verdict is invalid: ${verdict}`);
      }
      const contract = economicWorkStore.getContract(contractId);
      if (contract === null) throw new TypeError(`contract ${contractId} was not found`);
      const settledCredits = verdict === "accepted" ? contract.agreedCredits : 0;
      const outcome = economicWorkStore.recordOutcome({
        contractId,
        deliverableId,
        buyerRef,
        verdict,
        feedback,
        settledCredits,
        recordedAt: at,
      });
      let settlement = null;
      if (verdict === "accepted") {
        settlement = fibreCreditStore.recordLedgerEntry({
          threadId: contract.threadId,
          kind: "external_work_settlement",
          delta: settledCredits,
          refId: contract.contractId,
          counterpartyRef: contract.buyerRef,
          occurredAt: at,
          note: `Settled external contract: ${contract.title}`,
        });
      }
      return Object.freeze({
        outcome,
        settlement,
        balance: fibreCreditStore.balance(contract.threadId),
      });
    },
  });
}

export { normalizeExternalWorkOffer };
