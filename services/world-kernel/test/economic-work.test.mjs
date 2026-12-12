import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";

import { openWorldStore } from "../src/persistence.mjs";
import { openIdentityStore } from "../src/identity-store.mjs";
import { openSemanticStateStore } from "../src/semantic-state-store.mjs";
import { openAutobiographicalMemoryStore } from "../src/autobiographical-memory-store.mjs";
import { openSituatedLifeStore } from "../src/situated-life-store.mjs";
import { openLivedNowStore } from "../src/lived-now-store.mjs";
import { openLivedExperienceStore } from "../src/lived-experience-store.mjs";
import { openFibreCreditStore } from "../src/fibre-credit-store.mjs";
import { openEconomicWorkStore, normalizeExternalWorkOffer } from "../src/economic-work-store.mjs";
import { createEconomicWorkService } from "../src/economic-work.mjs";
import { installedWorldStateStorage } from "./support/world-state-storage-fixture.mjs";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const THREAD_FIXTURE = JSON.parse(readFileSync(path.join(REPO_ROOT, "fixtures/threads/mina.thread.json"), "utf8"));

function setupWorld() {
  const dir = mkdtempSync(path.join(os.tmpdir(), "fibre-econ-work-"));
  const dbPath = path.join(dir, "world.sqlite");
  const storage = installedWorldStateStorage(dbPath);
  const worldStore = openWorldStore(storage);
  worldStore.seedThread(THREAD_FIXTURE);
  const identityStore = openIdentityStore(storage);
  const semanticStateStore = openSemanticStateStore(storage);
  const memoryStore = openAutobiographicalMemoryStore(storage);
  const situatedLifeStore = openSituatedLifeStore(storage);
  const livedNowStore = openLivedNowStore(storage);
  const experienceStore = openLivedExperienceStore(storage);
  const fibreCreditStore = openFibreCreditStore(storage, { worldReader: worldStore });
  const economicWorkStore = openEconomicWorkStore(storage);
  return {
    dir,
    dbPath,
    storage,
    worldStore,
    identityStore,
    semanticStateStore,
    memoryStore,
    situatedLifeStore,
    livedNowStore,
    experienceStore,
    fibreCreditStore,
    economicWorkStore,
    close() {
      economicWorkStore.close();
      fibreCreditStore.close();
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

test("G1.1 external work: SHA-256 offer binding, refuse/counter non-commitment, accept -> deliver -> buyer settle & signed credit ledger", async () => {
  const world = setupWorld();
  try {
    const threadId = THREAD_FIXTURE.threadId;
    const captured = [];
    const responses = [
      {
        decision: "refuse",
        counterCredits: null,
        counterDeadlineAt: null,
        clarifyingQuestion: null,
        outwardReply: "Thank you, but the scope and fee do not fit my work right now.",
        privateReason: "Low compensation for a rushed brief.",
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
        outwardReply: "Accepted — I will deliver the second brief.",
        privateReason: "Testing buyer rejection path.",
      },
    ];
    let idx = 0;
    const modelAdapter = {
      async invoke(req) {
        captured.push(req);
        const next = responses[idx++];
        return {
          output: {
            result: next,
            evidenceRefs: [],
            conflictingMotives: [],
            uncertainty: null,
          },
          provenance: { provider: "test", modelId: "test-model" },
        };
      },
    };

    const service = createEconomicWorkService({
      worldReader: world.worldStore,
      livedNowStore: world.livedNowStore,
      identityStore: world.identityStore,
      semanticStateStore: world.semanticStateStore,
      memoryStore: world.memoryStore,
      situatedLifeStore: world.situatedLifeStore,
      experienceStore: world.experienceStore,
      economicWorkStore: world.economicWorkStore,
      fibreCreditStore: world.fibreCreditStore,
      modelAdapter,
    });

    const baseBalance = world.fibreCreditStore.balance(threadId);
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

    // 1. Refuse creates appraisal only, zero contract, zero credit change
    const refused = await service.considerOffer({
      threadId,
      offer: lowballOffer,
      at: "2026-12-21T10:00:00.000Z",
    });
    assert.equal(refused.decision, "refuse");
    assert.equal(refused.contract, null);
    assert.equal(world.economicWorkStore.listContracts(threadId).length, 0);
    assert.equal(world.fibreCreditStore.balance(threadId), baseBalance);

    // 2. Counter creates appraisal only, zero contract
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
    assert.equal(countered.appraisal.counterCredits, 90);
    assert.equal(world.economicWorkStore.listContracts(threadId).length, 0);

    // 3. Buyer revises offer -> new SHA-256 digest -> Thread accepts -> bound contract created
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
    assert.ok(accepted.contract);
    assert.equal(accepted.contract.agreedCredits, 90);
    assert.equal(accepted.contract.offerDigest, accepted.offer.offerDigest);

    // Re-offering mutated terms cannot match existing accepted contract
    const mutated = { ...revisedOffer, compensationCredits: 20 };
    assert.equal(
      world.economicWorkStore.getContractForOffer(threadId, normalizeExternalWorkOffer(mutated).offerDigest),
      null,
    );

    // 4. Thread submits deliverable on time -> buyer accepts -> credits settle atomically
    const deliverable = service.submitDeliverable({
      contractId: accepted.contract.contractId,
      threadId,
      summary: "Section-by-section editorial memo with source notes.",
      contentText: "# Review\nSection 1 clarifies the causal chain...",
      at: "2026-12-25T15:00:00.000Z",
    });
    assert.equal(deliverable.revision, 1);
    assert.equal(deliverable.onTime, true);

    const settled = service.recordBuyerOutcome({
      contractId: accepted.contract.contractId,
      deliverableId: deliverable.deliverableId,
      buyerRef: "org:addis_press",
      verdict: "accepted",
      feedback: "Thorough, grounded review.",
      at: "2026-12-25T18:00:00.000Z",
    });
    assert.equal(settled.outcome.settledCredits, 90);
    assert.equal(settled.balance, baseBalance + 90);
    assert.equal(world.fibreCreditStore.balance(threadId), baseBalance + 90);

    // 5. Daily living cost debit reduces balance cleanly and ledger is append-only
    const cost = world.fibreCreditStore.recordLedgerEntry({
      threadId,
      kind: "living_cost",
      delta: -8,
      refId: "living_2026_12_26",
      occurredAt: "2026-12-26T00:00:00.000Z",
      note: "Daily operating & living cost",
    });
    assert.equal(cost.created, true);
    assert.equal(world.fibreCreditStore.balance(threadId), baseBalance + 82);

    // 6. Buyer rejection settles 0 credits and appears in buyer track record for future offers
    const secondOffer = { ...revisedOffer, title: "Follow-up fact check", compensationCredits: 50 };
    const secondAccepted = await service.considerOffer({
      threadId,
      offer: secondOffer,
      at: "2026-12-26T09:00:00.000Z",
    });
    // Cognition saw the buyer's prior accepted track record!
    assert.equal(captured[3].input.concern.externalContext.buyerTrackRecord.withMe.accepted, 1);

    const deliv2 = service.submitDeliverable({
      contractId: secondAccepted.contract.contractId,
      threadId,
      summary: "Fact check sheet.",
      contentText: "Checked all 12 claims.",
      at: "2026-12-26T12:00:00.000Z",
    });
    const rejected = service.recordBuyerOutcome({
      contractId: secondAccepted.contract.contractId,
      deliverableId: deliv2.deliverableId,
      buyerRef: "org:addis_press",
      verdict: "rejected",
      feedback: "Missed two primary sources.",
      at: "2026-12-26T14:00:00.000Z",
    });
    assert.equal(rejected.outcome.settledCredits, 0);
    assert.equal(rejected.settlement, null);
    assert.equal(rejected.balance, baseBalance + 82);

    const buyerRecord = world.economicWorkStore.buyerTrackRecord("org:addis_press", { threadId });
    assert.equal(buyerRecord.accepted, 1);
    assert.equal(buyerRecord.rejected, 1);
    assert.equal(buyerRecord.totalSettledCredits, 90);

    const threadRecord = world.economicWorkStore.threadTrackRecord(threadId);
    assert.equal(threadRecord.accepted, 1);
    assert.equal(threadRecord.rejected, 1);
    assert.equal(threadRecord.onTimeRate, 1);

    // Append-only trigger check on external_work_contracts & fibre_credit_ledger
    const raw = new DatabaseSync(world.dbPath);
    try {
      assert.throws(() => raw.exec("DELETE FROM external_work_contracts"), /append-only/);
      assert.throws(() => raw.exec("DELETE FROM fibre_credit_ledger"), /append-only/);
    } finally {
      raw.close();
    }
  } finally {
    world.close();
  }
});
