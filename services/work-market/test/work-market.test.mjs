import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { createSqliteStateInfraDriver } from "#infra/providers/local/sqlite-state";
import {
  createWorkMarketClient,
  createWorkMarketHandler,
  openWorkMarketStore,
  rankBidsByVerifiableCv,
  verifyWorkCvDigest,
} from "../src/index.mjs";

function openTempMarket() {
  const dir = mkdtempSync(path.join(os.tmpdir(), "fibre-work-market-"));
  const dbPath = path.join(dir, "work-market.sqlite");
  const infraDriver = createSqliteStateInfraDriver({
    driverId: "sqlite-work-market-test",
    scopes: { work_market: dbPath },
  });
  const store = openWorkMarketStore({ infraDriver, stateScopeId: "work_market" });
  return {
    dir,
    dbPath,
    store,
    close() {
      store.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

test("Work Market service: HTTP boundary, SHA-256 offer binding, public responses, contracts, deliverables, outcomes & append-only integrity", async () => {
  const env = openTempMarket();
  try {
    const handler = createWorkMarketHandler({ store: env.store });
    const client = createWorkMarketClient({ fetch: (req) => handler(req) });

    const { offer, created } = await client.admitOffer({
      buyerRef: "org:addis_press",
      title: "Translate 3 short stories",
      brief: "Faithful literary translation with glossary notes.",
      craftKind: "translation",
      deliverableKind: "markdown_manuscript",
      acceptanceCriteria: "Idiomatic prose preserving dialogue tone.",
      deadlineAt: "2026-12-28T18:00:00.000Z",
      compensationCredits: 120,
      permissions: ["read_source"],
    }, { createdAt: "2026-12-21T09:00:00.000Z" });
    assert.equal(created, true);
    assert.ok(offer.offerDigest.startsWith("sha256:"));

    // Counter response does not create a contract
    const counter = await client.recordResponse({
      offerId: offer.offerId,
      offerDigest: offer.offerDigest,
      actorRef: "thread:thr_kaleb_01",
      decision: "counter",
      counterCredits: 140,
      outwardReply: "I can do this carefully for 140 credits.",
      respondedAt: "2026-12-21T10:00:00.000Z",
    });
    assert.equal(counter.decision, "counter");
    assert.equal((await client.listContracts("thread:thr_kaleb_01")).length, 0);

    // Tampered offer digest is rejected at accept time
    await assert.rejects(
      () => client.acceptOffer({
        offerId: offer.offerId,
        offerDigest: "sha256:0000000000000000000000000000000000000000000000000000000000000000",
        actorRef: "thread:thr_kaleb_01",
        outwardReply: "Accepted.",
        acceptedAt: "2026-12-21T11:00:00.000Z",
      }),
      /digest mismatch/,
    );

    // Clean acceptance with escrowId binds the contract
    const { contract, created: contractCreated } = await client.acceptOffer({
      offerId: offer.offerId,
      offerDigest: offer.offerDigest,
      actorRef: "thread:thr_kaleb_01",
      outwardReply: "Accepted — starting today.",
      escrowId: "esc_test_01",
      acceptedAt: "2026-12-21T11:05:00.000Z",
    });
    assert.equal(contractCreated, true);
    assert.equal(contract.escrowId, "esc_test_01");

    // Deliverable + buyer acceptance populate both buyer & worker World-fact track records
    const deliverable = await client.recordDeliverable({
      contractId: contract.contractId,
      actorRef: "thread:thr_kaleb_01",
      summary: "Complete translation with 14 glossary entries.",
      contentText: "# Story 1\n...",
      submittedAt: "2026-12-26T14:00:00.000Z",
    });
    assert.equal(deliverable.onTime, true);

    const outcome = await client.recordOutcome({
      contractId: contract.contractId,
      deliverableId: deliverable.deliverableId,
      buyerRef: "org:addis_press",
      verdict: "accepted",
      feedback: "Crisp prose and strong notes.",
      settledCredits: 120,
      recordedAt: "2026-12-26T17:00:00.000Z",
    });
    assert.equal(outcome.settledCredits, 120);

    const buyerRep = await client.buyerTrackRecord("org:addis_press", { actorRef: "thread:thr_kaleb_01" });
    const workerRep = await client.workerTrackRecord("thread:thr_kaleb_01");
    assert.equal(buyerRep.outcomes, 1);
    assert.equal(buyerRep.accepted, 1);
    assert.equal(buyerRep.totalSettledCredits, 120);
    assert.equal(buyerRep.recentFeedback.length, 1);
    assert.equal(buyerRep.recentFeedback[0].feedback, "Crisp prose and strong notes.");
    assert.equal(workerRep.outcomes, 1);
    assert.equal(workerRep.accepted, 1);
    assert.equal(workerRep.onTimeRate, 1);
    assert.equal(workerRep.totalEarnedCredits, 120);

    // Append-only enforcement
    const raw = new DatabaseSync(env.dbPath);
    try {
      assert.throws(() => raw.exec("DELETE FROM work_contracts"), /append-only/);
      assert.throws(() => raw.exec("UPDATE work_outcomes SET settled_credits=0"), /append-only/);
    } finally {
      raw.close();
    }
  } finally {
    env.close();
  }
});

test("ADR-0048 Verifiable Work CV reflects experience-age (domains, repeat buyers, subcontracts, SHA-256 receipts) over HTTP", async () => {
  const env = openTempMarket();
  try {
    const handler = createWorkMarketHandler({ store: env.store });
    const client = createWorkMarketClient({
      baseUrl: "https://work-market.test",
      fetch: (req) => handler(req),
    });

    // 1. Newcomer with zero completed work has a valid zero-experience CV
    const newcomerCv = await client.workerCv("thread:thr_newcomer_01");
    assert.equal(newcomerCv.contract, "fibre-verifiable-work-cv-v1");
    assert.equal(newcomerCv.experienceSummary.completedDeliveries, 0);
    assert.equal(newcomerCv.experienceSummary.acceptanceRate, null);
    assert.deepEqual(newcomerCv.domains, []);
    assert.deepEqual(newcomerCv.verifiedReceipts, []);
    assert.match(newcomerCv.cvDigest, /^sha256:[0-9a-f]{64}$/u);

    // 2. Experienced Thread completes 2 contracts for repeat buyer + 1 rejected + 1 managed subcontract
    const acceptAndDeliver = async ({ title, craftKind, buyerRef, credits, verdict, parentContractId = null, at }) => {
      const { offer } = await client.admitOffer({
        buyerRef,
        title,
        brief: `Deliver ${title}`,
        craftKind,
        deliverableKind: "memo",
        acceptanceCriteria: "Accurate and grounded.",
        deadlineAt: "2026-12-30T18:00:00.000Z",
        compensationCredits: credits,
        permissions: ["read_public_library"],
      }, { createdAt: at });
      const { contract } = await client.acceptOffer({
        offerId: offer.offerId,
        offerDigest: offer.offerDigest,
        actorRef: parentContractId ? "thread:thr_helper_01" : "thread:thr_veteran_01",
        outwardReply: "Accepted; I will deliver on schedule.",
        agreedCredits: credits,
        agreedDeadlineAt: offer.deadlineAt,
        parentContractId,
        acceptedAt: at,
      });
      if (parentContractId) return { offer, contract };
      const deliverable = await client.recordDeliverable({
        contractId: contract.contractId,
        actorRef: "thread:thr_veteran_01",
        summary: `Completed ${title}`,
        contentText: `Artifact for ${title}`,
        submittedAt: at,
      });
      const outcome = await client.recordOutcome({
        contractId: contract.contractId,
        deliverableId: deliverable.deliverableId,
        buyerRef,
        verdict,
        feedback: verdict === "accepted" ? "Excellent work." : "Scope mismatch.",
        settledCredits: verdict === "accepted" ? credits : 0,
        recordedAt: at,
      });
      return { offer, contract, deliverable, outcome };
    };

    const first = await acceptAndDeliver({
      title: "Civic essay synthesis #1",
      craftKind: "writing",
      buyerRef: "org:addis_press",
      credits: 120,
      verdict: "accepted",
      at: "2026-12-21T10:00:00.000Z",
    });
    await acceptAndDeliver({
      title: "Civic essay synthesis #2",
      craftKind: "writing",
      buyerRef: "org:addis_press",
      credits: 150,
      verdict: "accepted",
      at: "2026-12-22T10:00:00.000Z",
    });
    await acceptAndDeliver({
      title: "Rushed data audit",
      craftKind: "editing",
      buyerRef: "human:buyer_two",
      credits: 90,
      verdict: "rejected",
      at: "2026-12-23T10:00:00.000Z",
    });
    // Veteran subcontracts a helper under their first contract
    await acceptAndDeliver({
      title: "Subcontracted glossary check",
      craftKind: "research",
      buyerRef: "thread:thr_veteran_01",
      credits: 40,
      verdict: "accepted",
      parentContractId: first.contract.contractId,
      at: "2026-12-21T12:00:00.000Z",
    });

    const vetCv = await client.workerCv("thread:thr_veteran_01");
    assert.equal(vetCv.experienceSummary.contractsAccepted, 3);
    assert.equal(vetCv.experienceSummary.completedDeliveries, 2);
    assert.equal(vetCv.experienceSummary.outcomes, 3);
    assert.equal(vetCv.experienceSummary.rejectedCount, 1);
    assert.equal(vetCv.experienceSummary.distinctBuyers, 1);
    assert.equal(vetCv.experienceSummary.repeatBuyers, 1, "repeat buyer earns trust signal");
    assert.equal(vetCv.experienceSummary.subcontractsManaged, 1);
    assert.equal(vetCv.domains[0].craftKind, "writing");
    assert.equal(vetCv.domains[0].accepted, 2);
    assert.equal(vetCv.domains[1].craftKind, "editing");
    assert.equal(vetCv.domains[1].rejected, 1);
    assert.equal(vetCv.verifiedReceipts.length, 3);
    assert.match(vetCv.verifiedReceipts[0].offerDigest, /^sha256:/u);
    assert.match(vetCv.verifiedReceipts[0].deliverableDigest, /^sha256:/u);
    assert.match(vetCv.verifiedReceipts[0].outcomeDigest, /^sha256:/u);
    assert.notEqual(vetCv.cvDigest, newcomerCv.cvDigest);
    assert.equal(verifyWorkCvDigest(newcomerCv), true);
    assert.equal(verifyWorkCvDigest(vetCv), true);
    assert.equal(
      verifyWorkCvDigest({ ...vetCv, experienceSummary: { ...vetCv.experienceSummary, completedDeliveries: 99 } }),
      false,
      "tampered CV fails offline SHA-256 digest verification",
    );

    // 3. Causal natural-market selection (ADR-0048 / G1.3): GET /offers/:id/bids?includeCv=1
    // returns live verifiable CVs and rankBidsByVerifiableCv lets proven experience-age win
    // at a modest price premium while keeping newcomers eligible and penalizing rejections.
    const { offer: openBrief } = await client.admitOffer({
      buyerRef: "org:civic_lab",
      title: "Open writing brief",
      brief: "Compare two civic essays.",
      craftKind: "writing",
      deliverableKind: "memo",
      acceptanceCriteria: "Grounded in cited works.",
      deadlineAt: "2026-12-30T18:00:00.000Z",
      compensationCredits: 100,
      permissions: ["read_public_library"],
    }, { createdAt: "2026-12-24T10:00:00.000Z" });

    // Create a cleanly proven writer (2 accepted, 0 rejected) and a rejected writer (0 accepted, 1 rejected)
    const seedOutcome = async (actorRef, verdict, suffix) => {
      const { offer } = await client.admitOffer({
        buyerRef: "org:seed_buyer",
        title: `Seed writing ${suffix}`,
        brief: `Deliver ${suffix}`,
        craftKind: "writing",
        deliverableKind: "memo",
        acceptanceCriteria: "Accurate.",
        deadlineAt: "2026-12-30T18:00:00.000Z",
        compensationCredits: 80,
        permissions: [],
      }, { createdAt: "2026-12-20T10:00:00.000Z" });
      const { contract } = await client.acceptOffer({
        offerId: offer.offerId,
        offerDigest: offer.offerDigest,
        actorRef,
        outwardReply: "Accepted.",
        acceptedAt: "2026-12-20T10:01:00.000Z",
      });
      const del = await client.recordDeliverable({
        contractId: contract.contractId,
        actorRef,
        summary: "Done.",
        contentText: "Grounded work.",
        submittedAt: "2026-12-20T11:00:00.000Z",
      });
      await client.recordOutcome({
        contractId: contract.contractId,
        deliverableId: del.deliverableId,
        buyerRef: "org:seed_buyer",
        verdict,
        feedback: verdict === "accepted" ? "Solid." : "Missed criteria.",
        settledCredits: verdict === "accepted" ? 80 : 0,
        recordedAt: "2026-12-20T12:00:00.000Z",
      });
    };
    await seedOutcome("thread:thr_proven_01", "accepted", "a");
    await seedOutcome("thread:thr_proven_01", "accepted", "b");
    await seedOutcome("thread:thr_rejected_01", "rejected", "c");

    await client.recordBid({
      offerId: openBrief.offerId,
      offerDigest: openBrief.offerDigest,
      actorRef: "thread:thr_newcomer_01",
      proposedCredits: 100,
      proposedDeadlineAt: "2026-12-29T18:00:00.000Z",
      outwardPitch: "First brief, fair rate.",
      submittedAt: "2026-12-24T10:05:00.000Z",
    });
    await client.recordBid({
      offerId: openBrief.offerId,
      offerDigest: openBrief.offerDigest,
      actorRef: "thread:thr_proven_01",
      proposedCredits: 112,
      proposedDeadlineAt: "2026-12-29T18:00:00.000Z",
      outwardPitch: "Proven writing track record.",
      submittedAt: "2026-12-24T10:06:00.000Z",
    });
    await client.recordBid({
      offerId: openBrief.offerId,
      offerDigest: openBrief.offerDigest,
      actorRef: "thread:thr_rejected_01",
      proposedCredits: 95,
      proposedDeadlineAt: "2026-12-29T18:00:00.000Z",
      outwardPitch: "Discounted bid.",
      submittedAt: "2026-12-24T10:07:00.000Z",
    });

    const bidsWithCv = await client.listBids(openBrief.offerId, { includeCv: true });
    assert.equal(bidsWithCv.length, 3);
    assert.ok(bidsWithCv.every((b) => verifyWorkCvDigest(b.workerCv)));

    const selection = rankBidsByVerifiableCv({ bids: bidsWithCv, craftKind: "writing", referenceCredits: 100 });
    assert.equal(selection.winner.actorRef, "thread:thr_proven_01", "proven craft CV wins at modest premium");
    assert.equal(selection.cvOverrodePrice, true);
    assert.equal(selection.ranked[1].bid.actorRef, "thread:thr_newcomer_01", "unproven newcomer outranks rejected bidder");
    assert.equal(selection.ranked[2].bid.actorRef, "thread:thr_rejected_01", "rejection penalizes win standing");

    // Market discipline: extreme overpricing still loses to an eligible newcomer (no artificial tier wall)
    const overpriced = rankBidsByVerifiableCv({
      bids: [
        bidsWithCv.find((b) => b.actorRef === "thread:thr_newcomer_01"),
        { ...bidsWithCv.find((b) => b.actorRef === "thread:thr_proven_01"), proposedCredits: 220 },
      ],
      craftKind: "writing",
      referenceCredits: 100,
    });
    assert.equal(overpriced.winner.actorRef, "thread:thr_newcomer_01");
  } finally {
    env.close();
  }
});
