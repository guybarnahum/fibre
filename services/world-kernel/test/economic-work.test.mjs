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
import { openIdentityStore } from "../src/identity-store.mjs";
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

test("G1.1 separated World services: Payments -> Banking -> Work Market -> World Kernel Body appraisal, escrow release/refund & zero marketplace tables in World", async () => {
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

    // Whole Banking double-entry trial balance MUST remain strictly 0
    const trial = await env.bankingClient.verifyTrialBalance();
    assert.equal(trial.balanced, true);
    assert.equal(trial.net, 0);
  } finally {
    env.close();
  }
});
