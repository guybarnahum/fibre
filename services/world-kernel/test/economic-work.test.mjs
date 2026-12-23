import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";

import { createSqliteStateInfraDriver } from "#infra/providers/local/sqlite-state";
import { threadActorRef } from "#core/src/economic-contracts.mjs";
import {
  createWorkMarketClient,
  createWorkMarketHandler,
  openWorkMarketStore,
} from "#services/work-market/src/index.mjs";
import {
  createBankingClient,
  createBankingHandler,
  openBankingStore,
} from "#services/banking/src/index.mjs";
import {
  createPaymentsClient,
  createPaymentsHandler,
  createPaymentsService,
  openPaymentsStore,
} from "#services/payments/src/index.mjs";

import { openWorldStore } from "../src/persistence.mjs";
import { selfStanding } from "../src/social-body.mjs";
import { openIdentityStore } from "../src/identity-store.mjs";
import { identityAssertionId, identityClaimId } from "../src/identity-provenance-domain.mjs";
import { IDENTITY_ATOMIC_CLAIM_POLICY } from "../src/identity-claim-discipline.mjs";
import { configureLivingLoop } from "../src/living-loop-policy.mjs";
import { DECISION_FIDELITY } from "../src/decision-voices.mjs";
import { openSemanticStateStore } from "../src/semantic-state-store.mjs";
import { openAutobiographicalMemoryStore } from "../src/autobiographical-memory-store.mjs";
import { openSituatedLifeStore } from "../src/situated-life-store.mjs";
import { openLivedNowStore } from "../src/lived-now-store.mjs";
import { openLivedExperienceStore } from "../src/lived-experience-store.mjs";
import { createEconomicWorkService, normalizeExternalWorkOffer } from "../src/economic-work.mjs";
import { installedWorldStateStorage } from "./support/world-state-storage-fixture.mjs";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const THREAD_FIXTURE = JSON.parse(readFileSync(path.join(REPO_ROOT, "fixtures/threads/mina.thread.json"), "utf8"));

function setupFourServices() {
  const dir = mkdtempSync(path.join(os.tmpdir(), "fibre-econ-4svc-"));
  const worldDbPath = path.join(dir, "world.sqlite");
  const storage = installedWorldStateStorage(worldDbPath);
  const worldStore = openWorldStore(storage);
  worldStore.seedThread(THREAD_FIXTURE);
  const identityStore = openIdentityStore(storage);
  const semanticStateStore = openSemanticStateStore(storage);
  const memoryStore = openAutobiographicalMemoryStore(storage);
  const situatedLifeStore = openSituatedLifeStore(storage);
  const livedNowStore = openLivedNowStore(storage);
  const experienceStore = openLivedExperienceStore(storage);

  const wmDriver = createSqliteStateInfraDriver({
    driverId: "sqlite-wm",
    scopes: { work_market: path.join(dir, "work-market.sqlite") },
  });
  const bankDriver = createSqliteStateInfraDriver({
    driverId: "sqlite-bank",
    scopes: { banking: path.join(dir, "banking.sqlite") },
  });
  const payDriver = createSqliteStateInfraDriver({
    driverId: "sqlite-pay",
    scopes: { payments: path.join(dir, "payments.sqlite") },
  });

  const workMarketStore = openWorkMarketStore({ infraDriver: wmDriver, stateScopeId: "work_market" });
  const bankingStore = openBankingStore({ infraDriver: bankDriver, stateScopeId: "banking" });
  const paymentsStore = openPaymentsStore({ infraDriver: payDriver, stateScopeId: "payments" });

  // Connect all services across their HTTP fetch boundaries (identical to Cloudflare Service Bindings)
  const workMarketHandler = createWorkMarketHandler({ store: workMarketStore });
  const bankingHandler = createBankingHandler({ store: bankingStore });
  const workMarketClient = createWorkMarketClient({ fetch: (req) => workMarketHandler(req) });
  const bankingClient = createBankingClient({ fetch: (req) => bankingHandler(req) });
  const paymentsService = createPaymentsService({ store: paymentsStore, bankingClient });
  const paymentsHandler = createPaymentsHandler({ service: paymentsService });
  const paymentsClient = createPaymentsClient({ fetch: (req) => paymentsHandler(req) });

  return {
    dir,
    worldDbPath,
    worldStore,
    identityStore,
    semanticStateStore,
    memoryStore,
    situatedLifeStore,
    livedNowStore,
    experienceStore,
    workMarketStore,
    bankingStore,
    paymentsStore,
    workMarketClient,
    bankingClient,
    paymentsClient,
    close() {
      paymentsStore.close();
      bankingStore.close();
      workMarketStore.close();
      experienceStore.close();
      livedNowStore.close();
      situatedLifeStore.close();
      memoryStore.close();
      semanticStateStore.close();
      identityStore.close();
      worldStore.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

test("separated World services: Payments -> Banking -> Work Market -> World Kernel Body appraisal, escrow release/refund & zero marketplace tables in World", async () => {
  const env = setupFourServices();
  try {
    const threadId = THREAD_FIXTURE.threadId;
    const actorRef = threadActorRef(threadId);

    // 0. World Kernel SQLite contains ZERO Work Market or Banking tables (orthogonal services)
    const rawWorld = new DatabaseSync(env.worldDbPath);
    try {
      const tables = rawWorld.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((r) => r.name);
      assert.ok(!tables.includes("external_work_offers"));
      assert.ok(!tables.includes("work_offers"));
      assert.ok(!tables.includes("bank_postings"));
      assert.ok(!tables.includes("fibre_credit_ledger"));
    } finally {
      rawWorld.close();
    }

    // 1. Buyer funds account through Payments rail -> webhook settles into Banking
    const { intent } = await env.paymentsClient.createDepositIntent({
      accountRef: "org:addis_press",
      amountMinor: 2000,
      currency: "USD",
      creditsToMint: 200,
      rail: "card",
      idempotencyKey: "addis_press_fund_01",
      createdAt: "2026-12-21T08:00:00.000Z",
    });
    await env.paymentsClient.confirmProviderWebhook({
      provider: "sandbox_stripe",
      providerEventId: "evt_fund_01",
      intentId: intent.intentId,
      status: "succeeded",
      settledAt: "2026-12-21T08:01:00.000Z",
    });
    assert.equal(await env.bankingClient.balance("org:addis_press"), 200);

    const captured = [];
    const responses = [
      {
        decision: "refuse",
        counterCredits: null,
        counterDeadlineAt: null,
        clarifyingQuestion: null,
        outwardReply: "Thank you, but the scope and fee do not fit my work right now.",
        privateReason: "SECRET_PRIVATE_RATIONALE: Low compensation for a rushed brief.",
      },
      {
        decision: "counter",
        counterCredits: 90,
        counterDeadlineAt: "2026-12-26T18:00:00.000Z",
        clarifyingQuestion: null,
        outwardReply: "I can take this on for 90 credits with a Dec 26 deadline.",
        privateReason: "Interesting brief, needs realistic rate and time.",
      },
      {
        decision: "accept",
        counterCredits: null,
        counterDeadlineAt: null,
        clarifyingQuestion: null,
        outwardReply: "Accepted — I will deliver the review by Dec 26.",
        privateReason: "Fair rate, clear criteria, fits my craft.",
      },
      {
        decision: "accept",
        counterCredits: null,
        counterDeadlineAt: null,
        clarifyingQuestion: null,
        outwardReply: "Accepted — I will deliver the follow-up fact check.",
        privateReason: "Testing rejection escrow refund.",
      },
    ];
    let idx = 0;
    const modelAdapter = {
      async invoke(req) {
        captured.push(req);
        return {
          output: {
            result: responses[idx++],
            evidenceRefs: [],
            conflictingMotives: [],
            uncertainty: null,
          },
          provenance: { provider: "test", modelId: "test-model" },
        };
      },
    };

    const service = createEconomicWorkService({
      worldReader: env.worldStore,
      livedNowStore: env.livedNowStore,
      identityStore: env.identityStore,
      semanticStateStore: env.semanticStateStore,
      memoryStore: env.memoryStore,
      situatedLifeStore: env.situatedLifeStore,
      experienceStore: env.experienceStore,
      workMarketClient: env.workMarketClient,
      bankingClient: env.bankingClient,
      modelAdapter,
    });

    // 2. Refuse: public response stored in Work Market; privateReason stays strictly Thread-side
    const lowballOffer = {
      buyerRef: "human:buyer_lowball_01",
      title: "Rush edit of 10k-word draft",
      brief: "Rewrite and fact-check overnight.",
      craftKind: "editorial",
      deliverableKind: "annotated_markdown",
      acceptanceCriteria: "Complete line edit and citations.",
      deadlineAt: "2026-12-22T12:00:00.000Z",
      compensationCredits: 15,
      permissions: ["read_draft"],
    };
    const refused = await service.considerOffer({
      threadId,
      offer: lowballOffer,
      at: "2026-12-21T10:00:00.000Z",
    });
    assert.equal(refused.decision, "refuse");
    assert.equal(refused.contract, null);
    assert.ok(refused.privateAppraisal.privateReason.includes("SECRET_PRIVATE_RATIONALE"));
    assert.ok(!JSON.stringify(refused.publicResponse).includes("SECRET_PRIVATE_RATIONALE"));

    // 3. Counter -> Buyer revises -> Thread accepts -> Banking holds 90 cr escrow -> Work Market binds contract
    const fairOffer = {
      buyerRef: "org:addis_press",
      title: "Structural editorial review",
      brief: "Review chapter 3 arguments and sources.",
      craftKind: "editorial",
      deliverableKind: "editorial_memo",
      acceptanceCriteria: "Clear section-by-section feedback with citations.",
      deadlineAt: "2026-12-24T18:00:00.000Z",
      compensationCredits: 60,
      permissions: ["read_chapter"],
    };
    const countered = await service.considerOffer({
      threadId,
      offer: fairOffer,
      at: "2026-12-21T11:00:00.000Z",
    });
    assert.equal(countered.decision, "counter");
    assert.equal(countered.contract, null);

    const revisedOffer = { ...fairOffer, compensationCredits: 90, deadlineAt: "2026-12-26T18:00:00.000Z" };
    assert.notEqual(
      normalizeExternalWorkOffer(fairOffer).offerDigest,
      normalizeExternalWorkOffer(revisedOffer).offerDigest,
    );
    const accepted = await service.considerOffer({
      threadId,
      offer: revisedOffer,
      at: "2026-12-21T12:00:00.000Z",
    });
    assert.equal(accepted.decision, "accept");
    assert.ok(accepted.contract.escrowId);
    assert.equal(await env.bankingClient.balance("org:addis_press"), 110);
    assert.equal(await env.bankingClient.balance(actorRef), 0);

    // 4. Deliverable -> Buyer accepts -> Banking releases 90 cr from escrow to Thread
    const deliverable = await service.submitDeliverable({
      contractId: accepted.contract.contractId,
      threadId,
      summary: "Section-by-section editorial memo with source notes.",
      contentText: "# Review\nSection 1 clarifies the causal chain...",
      at: "2026-12-25T15:00:00.000Z",
    });
    const settled = await service.recordBuyerOutcome({
      contractId: accepted.contract.contractId,
      deliverableId: deliverable.deliverableId,
      buyerRef: "org:addis_press",
      verdict: "accepted",
      feedback: "Thorough, grounded review.",
      at: "2026-12-25T18:00:00.000Z",
    });
    assert.equal(settled.outcome.settledCredits, 90);
    assert.equal(settled.workerBalance, 90);
    assert.equal(settled.buyerBalance, 110);
    assert.deepEqual(settled.bodyHappenings.map((h) => h.happened), ["credited", "kept"]);
    const afterAcceptRegard = env.experienceStore.listRecentPerceivedRegard(threadId, { before: "2026-12-25T19:00:00.000Z" });
    assert.equal(afterAcceptRegard.length, 1);
    assert.equal(afterAcceptRegard[0].act, "credited");
    const afterAcceptLive = env.experienceStore.listLiveHappenings(threadId, "human:org:addis_press", {
      since: "2026-12-25T00:00:00.000Z",
      before: "2026-12-25T19:00:00.000Z",
    });
    assert.deepEqual(afterAcceptLive.map((h) => [h.happened, h.channel]), [["kept", "messaged"]]);
    const standingAfterAccept = selfStanding({
      experienceStore: env.experienceStore,
      threadId,
      at: "2026-12-25T19:00:00.000Z",
    });
    assert.ok(standingAfterAccept.acts >= 1, "accepted work verdict must reach Body standing through unified happenings");

    // 5. Daily operating/living cost debited in Banking
    await env.bankingClient.chargeLivingCost({
      accountRef: actorRef,
      amount: 8,
      refId: `living_2026_12_26:${actorRef}`,
      occurredAt: "2026-12-26T00:00:00.000Z",
    });
    assert.equal(await env.bankingClient.balance(actorRef), 82);

    // 6. Second offer -> Buyer rejects -> Banking refunds 50 cr escrow back to buyer
    const secondOffer = { ...revisedOffer, title: "Follow-up fact check", compensationCredits: 50 };
    const secondAccepted = await service.considerOffer({
      threadId,
      offer: secondOffer,
      at: "2026-12-26T09:00:00.000Z",
    });
    assert.equal(captured[3].input.concern.externalContext.buyerTrackRecord.withMe.accepted, 1);
    assert.equal(await env.bankingClient.balance("org:addis_press"), 60);

    const deliv2 = await service.submitDeliverable({
      contractId: secondAccepted.contract.contractId,
      threadId,
      summary: "Fact check sheet.",
      contentText: "Checked all 12 claims.",
      at: "2026-12-26T12:00:00.000Z",
    });
    const rejected = await service.recordBuyerOutcome({
      contractId: secondAccepted.contract.contractId,
      deliverableId: deliv2.deliverableId,
      buyerRef: "org:addis_press",
      verdict: "rejected",
      feedback: "Missed two primary sources.",
      at: "2026-12-26T14:00:00.000Z",
    });
    assert.equal(rejected.outcome.settledCredits, 0);
    assert.equal(rejected.workerBalance, 82);
    assert.equal(rejected.buyerBalance, 110);
    assert.deepEqual(rejected.bodyHappenings.map((h) => h.happened), ["corrected"]);
    const buyerRegard = env.experienceStore.listPerceivedRegard(threadId, "human:org:addis_press", {
      before: "2026-12-26T15:00:00.000Z",
    });
    assert.deepEqual(buyerRegard.map((r) => r.act).sort(), ["corrected", "credited"]);

    // Whole Banking double-entry trial balance MUST remain strictly 0
    const trial = await env.bankingClient.verifyTrialBalance();
    assert.equal(trial.balanced, true);
    assert.equal(trial.net, 0);
  } finally {
    env.close();
  }
});

test("multi-Thread open bidding, winning-bid escrow, peer subcontract delegation, 26% tax reserve & zero-sum ledger", async () => {
  const env = setupFourServices();
  try {
    const minaId = THREAD_FIXTURE.threadId;
    const sela = structuredClone(THREAD_FIXTURE);
    sela.threadId = "thr_e2_sela_000000000000000000000000000001";
    sela.identity.name = "Sela Bekele";
    sela.provenance.lastEventId = "evt_e2_sela_01";
    env.worldStore.seedThread(sela);
    const selaId = sela.threadId;

    // Fund buyer (500 FCR) and give Sela starter working capital (100 FCR) to fund peer subcontracts
    await env.bankingClient.deposit({
      accountRef: "org:civic_lab",
      amount: 500,
      refId: "e2_buyer_fund",
      occurredAt: "2026-12-21T08:00:00.000Z",
    });
    await env.bankingClient.deposit({
      accountRef: threadActorRef(selaId),
      amount: 100,
      refId: "e2_sela_starter",
      occurredAt: "2026-12-21T08:00:00.000Z",
    });

    const modelAdapter = {
      async invoke(req) {
        const tid = req.input?.thread?.threadId;
        const isSubcontract = Boolean(req.input?.concern?.externalContext?.subcontractOf);
        let result;
        if (isSubcontract) {
          result = {
            decision: "accept",
            counterCredits: null,
            counterDeadlineAt: null,
            clarifyingQuestion: null,
            outwardReply: "Happy to handle the bibliography slice for 50 FCR.",
            privateReason: "Clear bounded peer collaboration.",
          };
        } else if (tid === selaId) {
          result = {
            decision: "counter",
            counterCredits: 140,
            counterDeadlineAt: "2026-12-25T18:00:00.000Z",
            clarifyingQuestion: null,
            outwardReply: "I can deliver this analysis cleanly for 140 FCR.",
            privateReason: "Matches my craft; competitive bid.",
          };
        } else {
          result = {
            decision: "accept",
            counterCredits: null,
            counterDeadlineAt: null,
            clarifyingQuestion: null,
            outwardReply: "I can take this on at the posted 180 FCR rate.",
            privateReason: "Reasonable posted terms.",
          };
        }
        return {
          output: { result, evidenceRefs: [], conflictingMotives: [], uncertainty: null },
          provenance: { provider: "stub-e2", modelId: "stub-e2-v1" },
        };
      },
    };

    const service = createEconomicWorkService({
      worldReader: env.worldStore,
      livedNowStore: env.livedNowStore,
      identityStore: env.identityStore,
      semanticStateStore: env.semanticStateStore,
      memoryStore: env.memoryStore,
      situatedLifeStore: env.situatedLifeStore,
      experienceStore: env.experienceStore,
      workMarketClient: env.workMarketClient,
      bankingClient: env.bankingClient,
      modelAdapter,
    });

    // 1. Open brief solicited across Mina & Sela -> 2 competitive bids (180 vs 140)
    const round = await service.solicitOpenBriefBids({
      threadIds: [minaId, selaId],
      offer: {
        buyerRef: "org:civic_lab",
        title: "Comparative urban transit & library study",
        brief: "Analyze transit access to public reading spaces across two cities.",
        craftKind: "research",
        deliverableKind: "report",
        acceptanceCriteria: "Structured comparison with primary bibliography.",
        deadlineAt: "2026-12-26T18:00:00.000Z",
        compensationCredits: 180,
        permissions: ["read_public_library"],
      },
      at: "2026-12-21T09:00:00.000Z",
    });
    assert.equal(round.bids.length, 2);
    const selaBid = round.bids.find((b) => b.actorRef === threadActorRef(selaId));
    assert.equal(selaBid.proposedCredits, 140);
    // Zero escrow locked until buyer awards a bid
    assert.equal(await env.bankingClient.balance("org:civic_lab"), 500);

    // 2. Buyer awards Sela's 140 FCR bid -> Banking locks exactly 140 FCR in escrow
    const awarded = await service.awardOpenBrief({
      offerId: round.offer.offerId,
      bidId: selaBid.bidId,
      at: "2026-12-21T10:00:00.000Z",
      note: "Selected best craft-to-price bid.",
    });
    assert.equal(awarded.contract.agreedCredits, 140);
    assert.equal(awarded.contract.winningBidId, selaBid.bidId);
    assert.equal(await env.bankingClient.balance("org:civic_lab"), 360);

    // 3. Peer Thread subcontract delegation: Sela hires Mina for 50 FCR out of Sela's own balance
    const sub = await service.delegateSubcontract({
      primeThreadId: selaId,
      specialistThreadId: minaId,
      parentContractId: awarded.contract.contractId,
      title: "Primary bibliography verification",
      brief: "Verify and annotate 8 primary source citations.",
      craftKind: "research",
      deliverableKind: "bibliography",
      acceptanceCriteria: "Exact editions and page spans.",
      deadlineAt: "2026-12-24T12:00:00.000Z",
      compensationCredits: 50,
      at: "2026-12-21T11:00:00.000Z",
    });
    assert.equal(sub.decision, "accept");
    assert.equal(sub.contract.parentContractId, awarded.contract.contractId);
    assert.equal(await env.bankingClient.balance(threadActorRef(selaId)), 50, "50 FCR escrowed from Sela");

    // 4. Mina delivers subcontract -> Sela accepts -> Mina paid 50 FCR
    const subDeliv = await service.submitDeliverable({
      contractId: sub.contract.contractId,
      threadId: minaId,
      summary: "Verified 8 primary sources.",
      contentText: "Annotated bibliography...",
      at: "2026-12-22T10:00:00.000Z",
    });
    const subSettled = await service.recordBuyerOutcome({
      contractId: sub.contract.contractId,
      deliverableId: subDeliv.deliverableId,
      buyerRef: threadActorRef(selaId),
      verdict: "accepted",
      feedback: "Accurate and prompt.",
      at: "2026-12-22T12:00:00.000Z",
    });
    assert.equal(subSettled.workerBalance, 50);

    // 5. Sela delivers prime contract -> buyer accepts with 26% corporate tax withholding into system:tax_reserve
    const primeDeliv = await service.submitDeliverable({
      contractId: awarded.contract.contractId,
      threadId: selaId,
      summary: "Completed transit & library report.",
      contentText: "Full comparative study with Mina's bibliography...",
      at: "2026-12-23T14:00:00.000Z",
    });
    const primeSettled = await service.recordBuyerOutcome({
      contractId: awarded.contract.contractId,
      deliverableId: primeDeliv.deliverableId,
      buyerRef: "org:civic_lab",
      verdict: "accepted",
      feedback: "Rigorous synthesis.",
      taxRate: 0.26,
      at: "2026-12-23T16:00:00.000Z",
    });
    // 26% of 140 = 36 FCR withheld into system:tax_reserve; Sela: 50 + 140 - 36 = 154 FCR
    assert.equal(primeSettled.taxWithheldCredits, 36);
    assert.equal(primeSettled.workerBalance, 154);
    assert.equal(await env.bankingClient.balance("system:tax_reserve"), 36);

    // Work Market overview & Banking trial balance confirm zero-sum conservation
    const wmOverview = env.workMarketStore.overview();
    assert.equal(wmOverview.totals.bids, 2);
    assert.equal(wmOverview.totals.contracts, 2);
    assert.equal(wmOverview.totals.subcontracts, 1);
    assert.equal((await env.bankingClient.verifyTrialBalance()).balanced, true);
  } finally {
    env.close();
  }
});

test("executeContract runs Thread-owned interior.work-deliver on the bound contract, hides privateNote from Work Market, and blocks non-owner delivery", async () => {
  const env = setupFourServices();
  try {
    const threadId = THREAD_FIXTURE.threadId;
    const otherThread = structuredClone(THREAD_FIXTURE);
    otherThread.threadId = "thr_other_contractor_0001";
    otherThread.identity.name = "Desta Girma";
    otherThread.provenance = { ...otherThread.provenance, lastEventId: "evt_seed_other_01" };
    env.worldStore.seedThread(otherThread);

    await env.bankingClient.deposit({
      accountRef: "org:civic_archive",
      amount: 300,
      refId: "seed_exec_buyer_01",
      occurredAt: "2026-12-20T08:00:00.000Z",
      note: "Buyer funding",
    });

    const seenRequests = [];
    const modelAdapter = {
      async invoke(req) {
        seenRequests.push(req);
        if (String(req.promptRef ?? "").startsWith("interior.work-deliver@")) {
          return {
            output: {
              result: {
                summary: "Delivered structured notes grounded in civic archive readings.",
                contentText: "Civic Reading Notes:\n1. Grounded synthesis based on my actual readings.\n2. Clear recommendations without invented sources.",
                privateNote: "PRIVATE_INTERNAL_NOTE: Felt steady and focused on this brief.",
              },
              evidenceRefs: [],
              conflictingMotives: [],
              uncertainty: null,
            },
            provenance: {
              provider: "stub-work",
              modelId: "stub-work-v1",
              providerRequestId: "req_deliver_01",
            },
          };
        }
        return {
          output: {
            result: {
              decision: "accept",
              counterCredits: null,
              counterDeadlineAt: null,
              clarifyingQuestion: null,
              outwardReply: "Accepted; I will write and submit the notes.",
              privateReason: "Fits my craft.",
            },
            evidenceRefs: [],
            conflictingMotives: [],
            uncertainty: null,
          },
          provenance: {
            provider: "stub-work",
            modelId: "stub-work-v1",
            providerRequestId: "req_offer_01",
          },
        };
      },
    };

    const service = createEconomicWorkService({
      worldReader: env.worldStore,
      livedNowStore: env.livedNowStore,
      identityStore: env.identityStore,
      semanticStateStore: env.semanticStateStore,
      memoryStore: env.memoryStore,
      situatedLifeStore: env.situatedLifeStore,
      experienceStore: env.experienceStore,
      workMarketClient: env.workMarketClient,
      bankingClient: env.bankingClient,
      modelAdapter,
    });

    const accepted = await service.considerOffer({
      threadId,
      offer: {
        buyerRef: "org:civic_archive",
        title: "Civic reading notes on public libraries",
        brief: "Write grounded notes summarizing civic reading practices.",
        craftKind: "writing",
        deliverableKind: "memo",
        acceptanceCriteria: "Grounded, usable, zero fabricated sources.",
        deadlineAt: "2026-12-22T18:00:00.000Z",
        compensationCredits: 120,
        permissions: ["read_public_library"],
      },
      at: "2026-12-20T09:00:00.000Z",
    });
    assert.equal(accepted.decision, "accept");

    // Non-owner Thread cannot execute another Thread's bound contract.
    await assert.rejects(
      () => service.executeContract({
        contractId: accepted.contract.contractId,
        threadId: otherThread.threadId,
        at: "2026-12-20T14:00:00.000Z",
      }),
      /does not belong to Thread/u,
    );

    const executed = await service.executeContract({
      contractId: accepted.contract.contractId,
      threadId,
      at: "2026-12-20T15:00:00.000Z",
    });
    const deliverReq = seenRequests.find((r) => String(r.promptRef ?? "").startsWith("interior.work-deliver@"));
    const offerReq = seenRequests.find((r) => String(r.promptRef ?? "").startsWith("interior.work-offer@"));
    assert.ok(offerReq, "considerOffer invokes interior.work-offer with promptRef");
    assert.ok(Array.isArray(offerReq.input.concern.externalContext.myWorkMaterial.readings));
    assert.ok(Array.isArray(offerReq.input.concern.externalContext.myWorkMaterial.learnedSubjects));
    assert.ok(deliverReq, "executeContract invokes interior.work-deliver with promptRef");
    assert.equal(deliverReq.input.concern.externalContext.contract.offerDigest, accepted.contract.offerDigest);
    assert.ok(Array.isArray(deliverReq.input.concern.externalContext.readings));
    assert.ok(Array.isArray(deliverReq.input.concern.externalContext.learnedSubjects));

    // Public deliverable in Work Market holds ONLY public summary/contentText — never privateNote.
    assert.equal(executed.deliverable.summary, "Delivered structured notes grounded in civic archive readings.");
    assert.match(executed.deliverable.contentText, /Civic Reading Notes:/u);
    assert.equal(executed.privateDelivery.privateNote, "PRIVATE_INTERNAL_NOTE: Felt steady and focused on this brief.");
    const storedWorkMarket = JSON.stringify(env.workMarketStore.overview());
    assert.equal(storedWorkMarket.includes("PRIVATE_INTERNAL_NOTE"), false);

    // Revision round: buyer requests revision -> Thread revises with buyerFeedback -> submits revision 2.
    await service.recordBuyerOutcome({
      contractId: accepted.contract.contractId,
      deliverableId: executed.deliverable.deliverableId,
      buyerRef: "org:civic_archive",
      verdict: "revision_requested",
      feedback: "Please add a concise concluding recommendation.",
      at: "2026-12-20T16:00:00.000Z",
    });
    const revised = await service.executeContract({
      contractId: accepted.contract.contractId,
      threadId,
      revisionFeedback: "Please add a concise concluding recommendation.",
      priorDeliverable: executed.deliverable,
      at: "2026-12-20T18:00:00.000Z",
    });
    assert.equal(revised.deliverable.revision, 2);
    const revReq = seenRequests.at(-1);
    assert.equal(
      revReq.input.concern.externalContext.revision.buyerFeedback,
      "Please add a concise concluding recommendation.",
    );
    assert.equal(
      revReq.input.concern.externalContext.revision.priorSummary,
      executed.deliverable.summary,
    );
  } finally {
    env.close();
  }
});

test("Living Loop light tier wires relevant self-images, habit, and private outcome links through work-offer, work-deliver, and recordBuyerOutcome", async () => {
  const env = setupFourServices();
  const threadId = THREAD_FIXTURE.threadId;
  const originEventId = env.worldStore.listEvents(threadId)[0].eventId;

  const addIdentification = (key, meaning, concerns) => {
    const claimPredicate = { subject: threadId, predicate: "identifies_as", object: key };
    const claimId = identityClaimId({ threadId, key, kind: "identification" });
    const assertionId = identityAssertionId({ claimId, revision: 1, meaning });
    env.identityStore.recordAssertion({
      assertionId,
      claimId,
      revision: 1,
      threadId,
      domain: "self_authored_identity",
      kind: "identification",
      claimPredicate,
      concerns,
      meaning,
      provenanceClass: "historical_experienced",
      authorship: { kind: "thread_self_authored", entityId: threadId },
      sourceReferences: [originEventId],
      effectiveAt: "2026-12-20T08:00:00.000Z",
      recordedAt: "2026-12-20T08:00:00.000Z",
      visibility: "private",
      status: "current",
      projectionClass: "self_model",
      behavioralStatus: "candidate_causal",
      admission: {
        policy: { id: "birth_center_v4_identification", version: "1" },
        claimDiscipline: { ...IDENTITY_ATOMIC_CLAIM_POLICY },
        admittedBy: { entityId: "fibre.birth-center-v4", kind: "institution", displayName: "Birth Center" },
        evidenceClassification: "exogenous",
        sourceMode: "seed_import",
      },
    });
  };

  try {
    addIdentification("craft_self", "I finish what I put my hands to without cutting corners.", ["work_and_craft"]);
    addIdentification("money_self", "I never work for scraps when my rent is due.", ["money_and_property"]);
    addIdentification("faith_self", "I keep the Sunday fast quietly with my family.", ["faith_and_belonging"]);

    await env.bankingClient.deposit({
      accountRef: "org:ll_buyer",
      amount: 500,
      refId: "seed_ll_buyer",
      occurredAt: "2026-12-20T08:00:00.000Z",
      note: "Buyer funding",
    });

    const seen = [];
    const modelAdapter = {
      provider: "stub",
      modelId: "stub-ll-work-v1",
      async invoke(req) {
        seen.push(req);
        if (String(req.promptRef ?? "").startsWith("interior.work-deliver@")) {
          return {
            output: {
              result: {
                summary: "Delivered grounded editorial notes.",
                contentText: "# Editorial Notes\nChecked every section cleanly.",
                privateNote: "Felt solid and unhurried.",
              },
              evidenceRefs: [],
              conflictingMotives: [],
              uncertainty: null,
            },
            provenance: { provider: "stub", modelId: "stub-ll-work-v1", providerRequestId: `req_del_${seen.length}` },
          };
        }
        const offer = req.input.concern.externalContext.offer;
        const accept = offer.compensationCredits >= 100;
        return {
          output: {
            result: {
              decision: accept ? "accept" : "refuse",
              counterCredits: null,
              counterDeadlineAt: null,
              clarifyingQuestion: null,
              outwardReply: accept ? "I accept this brief." : "I will pass on this offer.",
              privateReason: accept ? "Fair terms for my craft." : "Too little pay for the scope.",
            },
            evidenceRefs: [],
            conflictingMotives: [],
            uncertainty: null,
          },
          provenance: { provider: "stub", modelId: "stub-ll-work-v1", providerRequestId: `req_off_${seen.length}` },
        };
      },
    };

    const service = createEconomicWorkService({
      worldReader: env.worldStore,
      livedNowStore: env.livedNowStore,
      identityStore: env.identityStore,
      semanticStateStore: env.semanticStateStore,
      memoryStore: env.memoryStore,
      situatedLifeStore: env.situatedLifeStore,
      experienceStore: env.experienceStore,
      workMarketClient: env.workMarketClient,
      bankingClient: env.bankingClient,
      modelAdapter,
    });

    const baseOffer = {
      buyerRef: "org:ll_buyer",
      title: "Line edit of chapter 1",
      brief: "Edit chapter 1 for clarity.",
      craftKind: "editorial",
      deliverableKind: "editorial_memo",
      acceptanceCriteria: "Clear edits.",
      deadlineAt: "2026-12-23T18:00:00.000Z",
      compensationCredits: 40,
      permissions: ["read_chapter"],
    };

    // 1. Flag off (default): no livingLoop block, no fidelity framing, 0 decisions recorded, self-images excluded from general evidence.
    configureLivingLoop({ livingLoopDecisions: false });
    await service.considerOffer({ threadId, offer: baseOffer, at: "2026-12-20T09:00:00.000Z" });
    assert.equal("livingLoop" in seen[0].input, false);
    assert.equal(seen[0].systemPrompt.includes(DECISION_FIDELITY), false);
    assert.equal(
      seen[0].input.developedSelfEvidence.some((e) => /cutting corners|Sunday fast/u.test(e.text)),
      false,
      "self-images must not enter general developedSelfEvidence",
    );
    assert.equal(env.experienceStore.listDecisions(threadId).length, 0);

    // 2. Flag on: work-offer hears work_and_craft + money_and_property (not faith_and_belonging), records decision, builds habit.
    configureLivingLoop({ livingLoopDecisions: true });
    const firstOn = await service.considerOffer({
      threadId,
      offer: { ...baseOffer, title: "Line edit of chapter 2", compensationCredits: 50 },
      at: "2026-12-20T10:00:00.000Z",
    });
    assert.equal(firstOn.decision, "refuse");
    const offerReq1 = seen.at(-1);
    assert.ok(offerReq1.systemPrompt.endsWith(DECISION_FIDELITY));
    assert.deepEqual(
      [...offerReq1.input.livingLoop.whoYouTakeYourselfToBe].sort(),
      [
        "I finish what I put my hands to without cutting corners.",
        "I never work for scraps when my rent is due.",
      ].sort(),
    );
    assert.equal(offerReq1.input.livingLoop.whatYouUsuallyDoHere, undefined);

    // Second editorial offer hears habit ("refuse (the one time before)"), accepts, links contract:<id> privately.
    const accepted = await service.considerOffer({
      threadId,
      offer: { ...baseOffer, title: "Line edit of chapter 3", compensationCredits: 120 },
      at: "2026-12-20T11:00:00.000Z",
    });
    assert.equal(accepted.decision, "accept");
    const offerReq2 = seen.at(-1);
    assert.equal(offerReq2.input.livingLoop.whatYouUsuallyDoHere, "refuse (the one time before)");

    // 3. work-deliver stays light tier and hears ONLY work_and_craft / honesty_and_truth (not money_and_property or faith_and_belonging).
    const delivered = await service.executeContract({
      contractId: accepted.contract.contractId,
      threadId,
      at: "2026-12-20T14:00:00.000Z",
    });
    const deliverReq = seen.at(-1);
    assert.ok(deliverReq.systemPrompt.endsWith(DECISION_FIDELITY));
    assert.deepEqual(
      deliverReq.input.livingLoop.whoYouTakeYourselfToBe,
      ["I finish what I put my hands to without cutting corners."],
    );

    // 4. recordBuyerOutcome links outcome:<id> back to BOTH the offer decision and delivery decision strictly inside World Kernel.
    const settled = await service.recordBuyerOutcome({
      contractId: accepted.contract.contractId,
      deliverableId: delivered.deliverable.deliverableId,
      buyerRef: "org:ll_buyer",
      verdict: "accepted",
      feedback: "Clean, thorough edits.",
      at: "2026-12-20T16:00:00.000Z",
    });

    const offerDecisions = env.experienceStore.listDecisions(threadId, { situationKey: "work-offer:editorial" });
    const acceptedOfferDecision = offerDecisions.find((d) => d.subjectRef === `offer:${accepted.offer.offerId}`);
    assert.ok(acceptedOfferDecision, "accepted work-offer decision is recorded with private subjectRef");
    assert.ok(acceptedOfferDecision.outcomeRefs.includes(`contract:${accepted.contract.contractId}`));
    assert.ok(acceptedOfferDecision.outcomeRefs.includes(`outcome:${settled.outcome.outcomeId}`));

    const deliverDecisions = env.experienceStore.listDecisions(threadId, { situationKey: "work-deliver:editorial" });
    const deliverDecision = deliverDecisions.find((d) => d.subjectRef === `contract:${accepted.contract.contractId}`);
    assert.ok(deliverDecision, "work-deliver decision is recorded with contract subjectRef");
    assert.ok(deliverDecision.outcomeRefs.includes(`deliverable:${delivered.deliverable.deliverableId}`));
    assert.ok(deliverDecision.outcomeRefs.includes(`outcome:${settled.outcome.outcomeId}`));

    // Work Market never sees Thread-private decision IDs.
    const marketDump = JSON.stringify(env.workMarketStore.overview());
    assert.equal(marketDump.includes(acceptedOfferDecision.decisionId), false);
    assert.equal(marketDump.includes(deliverDecision.decisionId), false);
  } finally {
    configureLivingLoop({ livingLoopDecisions: false });
    env.close();
  }
});
