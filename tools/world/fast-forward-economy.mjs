// Role in Fibre: Local economic rehearsal harness (G1 / ADR-0047) for
// `world:fast-forward`. Opens real standalone `work-market.sqlite` and
// `banking.sqlite` stores inside the rehearsal directory, seeds buyer accounts
// with double-entry deposits, delivers scheduled external work offers to living
// Threads through `createEconomicWorkService` (Body-grounded appraisal +
// Banking escrow + SHA-256 contract binding), and optionally plays scripted
// buyer deliverables/verdicts so `goal:score` can measure G1.1–G1.3 objectively.
import { join } from "node:path";

import { createSqliteStateInfraDriver } from "#infra/providers/local/sqlite-state";
import { openWorkMarketStore, createWorkMarketClient } from "#services/work-market/src/index.mjs";
import { openBankingStore, createBankingClient } from "#services/banking/src/index.mjs";
import { createEconomicWorkService } from "#services/world-kernel/src/economic-work.mjs";
import { openLivedNowStore } from "#services/world-kernel/src/lived-now-store.mjs";
import { openIdentityStore } from "#services/world-kernel/src/identity-store.mjs";
import { openSemanticStateStore } from "#services/world-kernel/src/semantic-state-store.mjs";
import { openAutobiographicalMemoryStore } from "#services/world-kernel/src/autobiographical-memory-store.mjs";
import { openSituatedLifeStore } from "#services/world-kernel/src/situated-life-store.mjs";
import { openLivedExperienceStore } from "#services/world-kernel/src/lived-experience-store.mjs";
import { threadActorRef } from "#core/src/economic-contracts.mjs";

const HOUR_MS = 3_600_000;

function matchThreadId(selector, livingThreads) {
  const needle = String(selector ?? "").trim();
  if (!needle) throw new TypeError("work-offers entry requires a thread selector");
  const low = needle.toLowerCase();
  const exactId = livingThreads.find((t) => t.threadId === needle);
  if (exactId) return exactId.threadId;
  const exactName = livingThreads.find((t) => String(t.name ?? "").trim().toLowerCase() === low);
  if (exactName) return exactName.threadId;
  const firstName = livingThreads.find((t) => String(t.name ?? "").trim().toLowerCase().split(/\s+/u)[0] === low);
  return firstName?.threadId ?? null;
}

export async function createFastForwardEconomy({
  runDir,
  schedule,
  startedAt,
  livingThreads,
  worldStorage,
  worldStore,
  modelAdapter,
  log = () => {},
}) {
  if (!schedule || typeof schedule !== "object") {
    throw new TypeError("work-offers schedule must be a JSON object");
  }
  const workMarketPath = join(runDir, "work-market.sqlite");
  const bankingPath = join(runDir, "banking.sqlite");
  const workMarketDriver = createSqliteStateInfraDriver({
    driverId: "ff-work-market",
    scopes: { "work-market": workMarketPath },
  });
  const bankingDriver = createSqliteStateInfraDriver({
    driverId: "ff-banking",
    scopes: { banking: bankingPath },
  });

  const workMarketStore = openWorkMarketStore({ infraDriver: workMarketDriver, stateScopeId: "work-market" });
  const bankingStore = openBankingStore({ infraDriver: bankingDriver, stateScopeId: "banking" });
  const workMarketClient = createWorkMarketClient({ store: workMarketStore });
  const bankingClient = createBankingClient({ store: bankingStore });

  const livedNowStore = openLivedNowStore(worldStorage);
  const identityStore = openIdentityStore(worldStorage);
  const semanticStateStore = openSemanticStateStore(worldStorage);
  const memoryStore = openAutobiographicalMemoryStore(worldStorage);
  const situatedLifeStore = openSituatedLifeStore(worldStorage);
  const experienceStore = openLivedExperienceStore(worldStorage);

  const economicWork = createEconomicWorkService({
    worldReader: worldStore,
    livedNowStore,
    identityStore,
    semanticStateStore,
    memoryStore,
    situatedLifeStore,
    experienceStore,
    workMarketClient,
    bankingClient,
    modelAdapter,
  });

  // Seed buyer accounts in Banking via real double-entry deposits.
  const buyers = Array.isArray(schedule.buyers) ? schedule.buyers : [];
  for (const [index, buyer] of buyers.entries()) {
    const credits = Number(buyer?.initialCredits ?? 0);
    if (!buyer?.buyerRef || !(credits > 0)) continue;
    await bankingClient.deposit({
      accountRef: buyer.buyerRef,
      amount: credits,
      refId: `ff_seed_${index}_${buyer.buyerRef}`,
      occurredAt: startedAt,
      note: "Fast-forward rehearsal buyer funding",
    });
  }

  const startMs = Date.parse(startedAt);
  const pendingOffers = [];
  const pendingDeliveries = [];
  const stats = {
    presented: 0,
    skippedInactive: 0,
    decisions: { accept: 0, counter: 0, clarify: 0, refuse: 0 },
    contracts: 0,
    deliverables: 0,
    verdicts: { accepted: 0, revision_requested: 0, rejected: 0, disputed: 0 },
    failures: 0,
  };

  for (const [index, entry] of (Array.isArray(schedule.offers) ? schedule.offers : []).entries()) {
    const threadId = matchThreadId(entry.thread, livingThreads);
    if (threadId === null) {
      stats.skippedInactive += 1;
      continue;
    }
    const deliverAtMs = startMs + Math.round(Number(entry.deliverAtOffsetHours ?? 1) * HOUR_MS);
    const deadlineOffsetHours = Number(entry.offer?.deadlineOffsetHours ?? 24);
    pendingOffers.push({
      id: `${entry.offer?.offerId ?? `offer_${index + 1}`}:${threadId}`,
      deliverAtMs,
      threadId,
      rawOffer: {
        ...entry.offer,
        deadlineAt: entry.offer?.deadlineAt
          ?? new Date(deliverAtMs + Math.round(deadlineOffsetHours * HOUR_MS)).toISOString(),
      },
      autoDeliver: entry.autoDeliver ?? null,
      done: false,
    });
    delete pendingOffers.at(-1).rawOffer.deadlineOffsetHours;
  }

  async function tickAt(isoNow) {
    const nowMs = Date.parse(isoNow);

    // 1. Present due offers to Threads through embodied appraisal.
    for (const item of pendingOffers) {
      if (item.done || item.deliverAtMs > nowMs) continue;
      item.done = true;
      stats.presented += 1;
      try {
        const result = await economicWork.considerOffer({
          threadId: item.threadId,
          offer: item.rawOffer,
          at: isoNow,
        });
        stats.decisions[result.decision] = (stats.decisions[result.decision] ?? 0) + 1;
        if (result.decision === "accept" && result.contract) {
          stats.contracts += 1;
          if (item.autoDeliver) {
            const delayMs = Math.round(Number(item.autoDeliver.delayHours ?? 2) * HOUR_MS);
            pendingDeliveries.push({
              dueMs: nowMs + delayMs,
              contractId: result.contract.contractId,
              threadId: item.threadId,
              buyerRef: result.offer.buyerRef,
              title: result.offer.title,
              autoDeliver: item.autoDeliver,
              done: false,
            });
          }
        }
        log(JSON.stringify({
          event: "economic-work-appraisal",
          at: isoNow,
          threadId: item.threadId,
          offerId: result.offer.offerId,
          offerDigest: result.offer.offerDigest,
          decision: result.decision,
          contractId: result.contract?.contractId ?? null,
          escrowId: result.escrow?.escrowId ?? null,
          compensationCredits: result.offer.compensationCredits,
        }));
      } catch (error) {
        stats.failures += 1;
        log(JSON.stringify({
          event: "economic-work-failed",
          at: isoNow,
          stage: "considerOffer",
          threadId: item.threadId,
          offerId: item.rawOffer.offerId ?? null,
          message: String(error?.message ?? error).slice(0, 240),
        }));
      }
    }

    // 2. Process scripted deliverables & buyer verdicts for accepted contracts.
    for (const delivery of pendingDeliveries) {
      if (delivery.done || delivery.dueMs > nowMs) continue;
      delivery.done = true;
      try {
        const submitted = await economicWork.submitDeliverable({
          contractId: delivery.contractId,
          threadId: delivery.threadId,
          summary: delivery.autoDeliver.summary ?? `Completed deliverable for ${delivery.title}`,
          contentText: delivery.autoDeliver.contentText
            ?? `Deliverable prepared by ${delivery.threadId} for "${delivery.title}" during rehearsal.`,
          at: isoNow,
        });
        stats.deliverables += 1;
        const verdict = delivery.autoDeliver.verdict ?? "accepted";
        const outcome = await economicWork.recordBuyerOutcome({
          contractId: delivery.contractId,
          deliverableId: submitted.deliverableId,
          buyerRef: delivery.buyerRef,
          verdict,
          feedback: delivery.autoDeliver.feedback ?? `Rehearsal buyer verdict: ${verdict}.`,
          at: isoNow,
        });
        stats.verdicts[verdict] = (stats.verdicts[verdict] ?? 0) + 1;
        log(JSON.stringify({
          event: "economic-work-outcome",
          at: isoNow,
          threadId: delivery.threadId,
          contractId: delivery.contractId,
          deliverableId: submitted.deliverableId,
          verdict,
          workerBalance: outcome.workerBalance,
          buyerBalance: outcome.buyerBalance,
        }));
      } catch (error) {
        stats.failures += 1;
        log(JSON.stringify({
          event: "economic-work-failed",
          at: isoNow,
          stage: "deliverAndVerdict",
          threadId: delivery.threadId,
          contractId: delivery.contractId,
          message: String(error?.message ?? error).slice(0, 240),
        }));
      }
    }
  }

  async function summary() {
    const trialBalance = await bankingClient.verifyTrialBalance();
    const threadBalances = {};
    for (const t of livingThreads) {
      threadBalances[t.threadId] = await bankingClient.balance(threadActorRef(t.threadId));
    }
    return Object.freeze({
      workMarketPath,
      bankingPath,
      ...stats,
      trialBalance,
      threadBalances,
    });
  }

  function close() {
    experienceStore.close?.();
    situatedLifeStore.close?.();
    memoryStore.close?.();
    semanticStateStore.close?.();
    identityStore.close?.();
    livedNowStore.close?.();
    workMarketStore.close?.();
    bankingStore.close?.();
  }

  return Object.freeze({ tickAt, summary, close });
}
