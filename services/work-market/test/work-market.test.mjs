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
