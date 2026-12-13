import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";

import { createBankingClient } from "#services/banking/src/index.mjs";
import { createPaymentsClient } from "#services/payments/src/index.mjs";
import { createWorkMarketClient } from "#services/work-market/src/index.mjs";
import {
  createWorkMarketCloudflareRouter,
  createWorkMarketCloudflareRuntime,
} from "#infra/deployments/work-market/cloudflare/runtime.mjs";
import {
  createBankingCloudflareRouter,
  createBankingCloudflareRuntime,
} from "#infra/deployments/banking/cloudflare/runtime.mjs";
import {
  createPaymentsCloudflareRouter,
  createPaymentsCloudflareRuntime,
} from "./runtime.mjs";

const PRIVATE_TOKEN = "cf-economic-stack-test-token";

function mockDurableStorage() {
  const database = new DatabaseSync(":memory:");
  let transactionActive = false;
  return {
    sql: {
      exec(sql, ...bindings) {
        const normalized = sql.trim();
        if (bindings.length === 0 && /;\s*(?:\S|$)/u.test(normalized.replace(/;\s*$/u, ""))) {
          database.exec(sql);
          return { rowsWritten: 0, toArray() { return []; } };
        }
        if (bindings.length === 0 && /^(?:CREATE|ALTER|DROP)\b/iu.test(normalized)) {
          database.exec(sql);
          return { rowsWritten: 0, toArray() { return []; } };
        }
        const stmt = database.prepare(sql);
        if (/^(?:SELECT|WITH|EXPLAIN|PRAGMA)\b/iu.test(normalized)) {
          const rows = stmt.all(...bindings);
          return { rowsWritten: 0, toArray() { return rows.map((r) => ({ ...r })); } };
        }
        const result = stmt.run(...bindings);
        return { rowsWritten: Number(result.changes ?? 0), toArray() { return []; } };
      },
    },
    transactionSync(callback) {
      if (transactionActive) throw new Error("nested Durable Object transaction");
      database.exec("BEGIN IMMEDIATE");
      transactionActive = true;
      try {
        const out = callback();
        database.exec("COMMIT");
        transactionActive = false;
        return out;
      } catch (error) {
        database.exec("ROLLBACK");
        transactionActive = false;
        throw error;
      }
    },
    close() { database.close(); },
  };
}

function bindingFor(runtime) {
  return {
    getByName() {
      return { fetch(request) { return runtime.fetch(request); } };
    },
  };
}

function authedFetch(router, env) {
  return (request) => {
    const headers = new Headers(request.headers);
    headers.set("x-fibre-private-token", PRIVATE_TOKEN);
    return router.fetch(new Request(request, { headers }), env);
  };
}

test("Cloudflare economic Workers (Work Market, Banking, Payments) enforce private tokens and settle end-to-end across DO service bindings", async () => {
  const wmStorage = mockDurableStorage();
  const bankStorage = mockDurableStorage();
  const payStorage = mockDurableStorage();

  const wmRouter = createWorkMarketCloudflareRouter();
  const bankRouter = createBankingCloudflareRouter();
  const payRouter = createPaymentsCloudflareRouter();

  const wmRuntime = createWorkMarketCloudflareRuntime({
    storage: wmStorage,
    env: { FIBRE_PRIVATE_TOKEN: PRIVATE_TOKEN, FIBRE_DEPLOYMENT_GIT_SHA: "a".repeat(40) },
  });
  const bankRuntime = createBankingCloudflareRuntime({
    storage: bankStorage,
    env: { FIBRE_PRIVATE_TOKEN: PRIVATE_TOKEN, FIBRE_DEPLOYMENT_GIT_SHA: "a".repeat(40) },
  });
  const bankEnv = {
    FIBRE_PRIVATE_TOKEN: PRIVATE_TOKEN,
    FIBRE_DEPLOYMENT_GIT_SHA: "a".repeat(40),
    BANKING_STATE: bindingFor(bankRuntime),
  };
  const payRuntime = createPaymentsCloudflareRuntime({
    storage: payStorage,
    env: {
      FIBRE_PRIVATE_TOKEN: PRIVATE_TOKEN,
      FIBRE_DEPLOYMENT_GIT_SHA: "a".repeat(40),
      BANKING: { fetch: (req) => bankRouter.fetch(req, bankEnv) },
    },
  });

  const wmEnv = { FIBRE_PRIVATE_TOKEN: PRIVATE_TOKEN, WORK_MARKET_STATE: bindingFor(wmRuntime) };
  const payEnv = { FIBRE_PRIVATE_TOKEN: PRIVATE_TOKEN, PAYMENTS_STATE: bindingFor(payRuntime) };

  try {
    // 1. /healthz and /internal/health/state work across all three Workers; unauthenticated mutations fail closed (403)
    for (const [router, env, service] of [
      [wmRouter, wmEnv, "work-market"],
      [bankRouter, bankEnv, "banking"],
      [payRouter, payEnv, "payments"],
    ]) {
      const hz = await router.fetch(new Request("https://svc.internal/healthz"), env);
      assert.equal(hz.status, 200);
      assert.equal((await hz.json()).service, service);

      const unauth = await router.fetch(new Request("https://svc.internal/offers", { method: "POST", body: "{}" }), env);
      assert.equal(unauth.status, 403);
    }

    const workMarket = createWorkMarketClient({ fetch: authedFetch(wmRouter, wmEnv) });
    const banking = createBankingClient({ fetch: authedFetch(bankRouter, bankEnv) });
    const payments = createPaymentsClient({ fetch: authedFetch(payRouter, payEnv) });

    // 2. Payments Worker -> env.BANKING service binding -> Banking Worker deposit
    const { intent } = await payments.createDepositIntent({
      accountRef: "org:addis_press",
      amountMinor: 1500,
      currency: "USD",
      creditsToMint: 150,
      rail: "card",
      idempotencyKey: "cf_dep_01",
      createdAt: "2026-12-21T08:00:00.000Z",
    });
    await payments.confirmProviderWebhook({
      provider: "sandbox_stripe",
      providerEventId: "evt_cf_01",
      intentId: intent.intentId,
      status: "succeeded",
      settledAt: "2026-12-21T08:01:00.000Z",
    });
    assert.equal(await banking.balance("org:addis_press"), 150);

    // 3. Work Market Worker admits offer -> Banking holds escrow -> Contract bound -> Deliverable accepted -> Escrow released
    const { offer } = await workMarket.admitOffer({
      buyerRef: "org:addis_press",
      title: "Cloudflare Worker economic proof",
      brief: "Review chapter 4.",
      craftKind: "editorial",
      deliverableKind: "memo",
      acceptanceCriteria: "Grounded citations.",
      deadlineAt: "2026-12-26T18:00:00.000Z",
      compensationCredits: 80,
      permissions: [],
    }, { createdAt: "2026-12-21T09:00:00.000Z" });

    const { escrow } = await banking.holdEscrow({
      contractRef: `${offer.offerId}:thread:thr_kaleb_01`,
      buyerRef: "org:addis_press",
      workerRef: "thread:thr_kaleb_01",
      amount: 80,
      occurredAt: "2026-12-21T09:05:00.000Z",
    });
    const { contract } = await workMarket.acceptOffer({
      offerId: offer.offerId,
      offerDigest: offer.offerDigest,
      actorRef: "thread:thr_kaleb_01",
      outwardReply: "Accepted.",
      escrowId: escrow.escrowId,
      acceptedAt: "2026-12-21T09:05:00.000Z",
    });
    const deliv = await workMarket.recordDeliverable({
      contractId: contract.contractId,
      actorRef: "thread:thr_kaleb_01",
      summary: "Reviewed chapter 4.",
      contentText: "# Notes",
      submittedAt: "2026-12-24T12:00:00.000Z",
    });
    await workMarket.recordOutcome({
      contractId: contract.contractId,
      deliverableId: deliv.deliverableId,
      buyerRef: "org:addis_press",
      verdict: "accepted",
      feedback: "Clean work.",
      settledCredits: 80,
      recordedAt: "2026-12-24T16:00:00.000Z",
    });
    await banking.releaseEscrow({
      escrowId: escrow.escrowId,
      occurredAt: "2026-12-24T16:00:00.000Z",
    });

    assert.equal(await banking.balance("thread:thr_kaleb_01"), 80);
    assert.equal(await banking.balance("org:addis_press"), 70);
    assert.equal((await banking.verifyTrialBalance()).balanced, true);
  } finally {
    payRuntime.close();
    bankRuntime.close();
    wmRuntime.close();
    payStorage.close();
    bankStorage.close();
    wmStorage.close();
  }
});
