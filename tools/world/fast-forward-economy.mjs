// Role in Fibre: Local economic rehearsal harness (G1 / ADR-0047) for
// `world:fast-forward`. Opens real standalone `work-market.sqlite` and
// `banking.sqlite` stores inside the rehearsal directory, seeds buyer accounts
// with double-entry deposits, delivers scheduled external work offers to living
// Threads through `createEconomicWorkService` (Body-grounded appraisal +
// Banking escrow + SHA-256 contract binding), and optionally plays scripted
// buyer deliverables/verdicts so `goal:score` can measure G1.1–G1.3 objectively.
import { join } from "node:path";

import { createSqliteStateInfraDriver } from "#infra/providers/local/sqlite-state";
import {
  openWorkMarketStore,
  createWorkMarketClient,
  rankBidsByVerifiableCv,
} from "#services/work-market/src/index.mjs";
import { openBankingStore, createBankingClient } from "#services/banking/src/index.mjs";
import { createEconomicWorkService } from "#services/world-kernel/src/economic-work.mjs";
import { openLivedNowStore } from "#services/world-kernel/src/lived-now-store.mjs";
import { openIdentityStore } from "#services/world-kernel/src/identity-store.mjs";
import { openSemanticStateStore } from "#services/world-kernel/src/semantic-state-store.mjs";
import { openAutobiographicalMemoryStore } from "#services/world-kernel/src/autobiographical-memory-store.mjs";
import { openSituatedLifeStore } from "#services/world-kernel/src/situated-life-store.mjs";
import { openLivedExperienceStore } from "#services/world-kernel/src/lived-experience-store.mjs";
import { threadActorRef } from "#core/src/economic-contracts.mjs";
import { evaluateBuyerDeliverable } from "./economic-buyer-judge.mjs";

const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;

function matchThreadId(selector, livingThreads) {
  if (Number.isSafeInteger(selector) && selector >= 0) {
    return livingThreads[selector % Math.max(1, livingThreads.length)]?.threadId ?? null;
  }
  const needle = String(selector ?? "").trim();
  if (!needle) throw new TypeError("work-offers entry requires a thread selector");
  const slotMatch = /^slot:(\d+)$/iu.exec(needle);
  if (slotMatch && livingThreads.length > 0) {
    return livingThreads[Number(slotMatch[1]) % livingThreads.length]?.threadId ?? null;
  }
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
  executeDeliverables = false,
  buyerJudgeAdapter = null,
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

  try {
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
    const dailyLivingCostCredits = Math.max(0, Math.round(Number(schedule.dailyLivingCostCredits ?? 0)));
    const corporateTaxRate = Number.isFinite(Number(schedule.corporateTaxRate))
      ? Math.max(0, Math.min(0.9, Number(schedule.corporateTaxRate)))
      : 0;
    const chargedDays = new Set();

    const shouldExecute = Boolean(executeDeliverables || buyerJudgeAdapter !== null);
    const deliverableReviews = [];
    const judgeControlsSpec = Array.isArray(schedule.judgeControls) ? schedule.judgeControls : [];
    const threadEconomics = Object.fromEntries(
      livingThreads.map((t) => [t.threadId, {
        name: t.name ?? t.threadId,
        contracts: 0,
        acceptedContracts: 0,
        grossEarnedCredits: 0,
        taxWithheldCredits: 0,
        livingCostDebits: 0,
      }]),
    );
    const pendingOffers = [];
    const pendingOpenBriefs = [];
    const pendingDeliveries = [];
    const stats = {
      presented: 0,
      openBriefs: 0,
      bids: 0,
      subcontracts: 0,
      skippedInactive: 0,
      decisions: { accept: 0, counter: 0, clarify: 0, refuse: 0 },
      contracts: 0,
      cvAwards: 0,
      cvOverrodePriceAwards: 0,
      deliverables: 0,
      executedDeliverables: 0,
      judgedDeliverables: 0,
      groundedDeliverables: 0,
      criteriaMetDeliverables: 0,
      verdicts: { accepted: 0, revision_requested: 0, rejected: 0, disputed: 0 },
      grossEarnedCredits: 0,
      livingCostDebits: 0,
      taxWithheldCredits: 0,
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

  for (const [index, entry] of (Array.isArray(schedule.openBriefs) ? schedule.openBriefs : []).entries()) {
    const candidateSelectors = Array.isArray(entry.candidates) ? entry.candidates : livingThreads.map((t) => t.threadId);
    const threadIds = [...new Set(candidateSelectors.map((sel) => matchThreadId(sel, livingThreads)).filter(Boolean))];
    if (threadIds.length === 0) {
      stats.skippedInactive += 1;
      continue;
    }
    const deliverAtMs = startMs + Math.round(Number(entry.deliverAtOffsetHours ?? 2) * HOUR_MS);
    const deadlineOffsetHours = Number(entry.offer?.deadlineOffsetHours ?? 36);
    const rawOffer = {
      ...entry.offer,
      deadlineAt: entry.offer?.deadlineAt
        ?? new Date(deliverAtMs + Math.round(deadlineOffsetHours * HOUR_MS)).toISOString(),
    };
    delete rawOffer.deadlineOffsetHours;
    pendingOpenBriefs.push({
      id: `brief_${index + 1}`,
      deliverAtMs,
      threadIds,
      rawOffer,
      autoDeliver: entry.autoDeliver ?? null,
      done: false,
    });
  }

  async function tickAt(isoNow) {
    const nowMs = Date.parse(isoNow);

    // 0. Daily living / operating cost debits (ADR-0047 E2).
    if (dailyLivingCostCredits > 0) {
      const elapsedDays = Math.floor((nowMs - startMs) / DAY_MS);
      for (let day = 1; day <= elapsedDays; day += 1) {
        if (chargedDays.has(day)) continue;
        chargedDays.add(day);
        for (const t of livingThreads) {
          await bankingClient.chargeLivingCost({
            accountRef: threadActorRef(t.threadId),
            amount: dailyLivingCostCredits,
            refId: `ff_living_day_${day}_${t.threadId}`,
            occurredAt: isoNow,
            note: `Day ${day} living & operating cost`,
          });
          stats.livingCostDebits += dailyLivingCostCredits;
          if (threadEconomics[t.threadId]) {
            threadEconomics[t.threadId].livingCostDebits += dailyLivingCostCredits;
          }
        }
      }
    }

    // 1a. Solicit competitive multi-Thread bids on due open briefs and award best bid.
    for (const item of pendingOpenBriefs) {
      if (item.done || item.deliverAtMs > nowMs) continue;
      item.done = true;
      stats.openBriefs += 1;
      try {
        const round = await economicWork.solicitOpenBriefBids({
          threadIds: item.threadIds,
          offer: item.rawOffer,
          at: isoNow,
        });
        stats.bids += round.bids.length;
        for (const app of round.appraisals) {
          stats.decisions[app.decision] = (stats.decisions[app.decision] ?? 0) + 1;
        }
        if (round.bids.length > 0) {
          // Natural marketplace selection (ADR-0048 / G1.3): buyer inspects each
          // bidder's verifiable Work CV alongside quoted price (zero tier walls).
          const bidsWithCv = await workMarketClient.listBids(round.offer.offerId, { includeCv: true });
          const selection = rankBidsByVerifiableCv({
            bids: bidsWithCv.length > 0 ? bidsWithCv : round.bids,
            craftKind: round.offer.craftKind,
            referenceCredits: round.offer.compensationCredits,
          });
          const winner = selection.winner;
          const awarded = await economicWork.awardOpenBrief({
            offerId: round.offer.offerId,
            bidId: winner.bidId,
            at: isoNow,
            note: selection.reason,
          });
          stats.contracts += 1;
          stats.cvAwards += 1;
          if (selection.cvOverrodePrice) stats.cvOverrodePriceAwards += 1;
          log(JSON.stringify({
            event: "economic-work-award",
            at: isoNow,
            offerId: round.offer.offerId,
            craftKind: round.offer.craftKind,
            bidCount: round.bids.length,
            winnerActorRef: winner.actorRef,
            proposedCredits: winner.proposedCredits,
            cvOverrodePrice: selection.cvOverrodePrice,
            winnerCvDigest: selection.winnerEntry?.cvDigest ?? null,
            awardNote: selection.reason,
          }));
          const winnerThreadId = winner.actorRef.replace(/^thread:/u, "");
          if (threadEconomics[winnerThreadId]) threadEconomics[winnerThreadId].contracts += 1;
          if (item.autoDeliver) {
            const delayMs = Math.round(Number(item.autoDeliver.delayHours ?? 2) * HOUR_MS);
            pendingDeliveries.push({
              dueMs: nowMs + delayMs,
              contractId: awarded.contract.contractId,
              threadId: winnerThreadId,
              buyerRef: round.offer.buyerRef,
              title: round.offer.title,
              autoDeliver: item.autoDeliver,
              done: false,
            });
          }
        }
      } catch (error) {
        stats.failures += 1;
        log(JSON.stringify({
          event: "economic-work-failed",
          at: isoNow,
          stage: "openBrief",
          briefId: item.id,
          message: String(error?.message ?? error).slice(0, 240),
        }));
      }
    }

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
          if (threadEconomics[item.threadId]) threadEconomics[item.threadId].contracts += 1;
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

    // 2. Process Thread-authored deliverables (or legacy scripted stubs) and
    // independent buyer verdicts (or scripted verdicts) for accepted contracts.
    for (const delivery of pendingDeliveries) {
      if (delivery.done || delivery.dueMs > nowMs) continue;
      delivery.done = true;
      try {
        let submitted;
        let executedContract = null;
        let executedOffer = null;
        let privateNote = null;
        if (shouldExecute) {
          const executed = await economicWork.executeContract({
            contractId: delivery.contractId,
            threadId: delivery.threadId,
            at: isoNow,
            ...(delivery.revisionFeedback ? {
              revisionFeedback: delivery.revisionFeedback,
              priorDeliverable: delivery.priorDeliverable ?? null,
            } : {}),
          });
          submitted = executed.deliverable;
          executedContract = executed.contract;
          executedOffer = executed.offer;
          privateNote = executed.privateDelivery.privateNote;
          stats.executedDeliverables += 1;
        } else {
          submitted = await economicWork.submitDeliverable({
            contractId: delivery.contractId,
            threadId: delivery.threadId,
            summary: delivery.autoDeliver.summary ?? `Completed deliverable for ${delivery.title}`,
            contentText: delivery.autoDeliver.contentText
              ?? `Deliverable prepared by ${delivery.threadId} for "${delivery.title}" during rehearsal.`,
            at: isoNow,
          });
        }
        stats.deliverables += 1;

        let verdict = delivery.autoDeliver.verdict ?? "accepted";
        let feedback = delivery.autoDeliver.feedback ?? `Rehearsal buyer verdict: ${verdict}.`;
        let grounded = null;
        let meetsCriteria = null;
        if (buyerJudgeAdapter !== null) {
          const contractForJudge = executedContract ?? await workMarketClient.getContract(delivery.contractId);
          const offerForJudge = executedOffer ?? (contractForJudge ? await workMarketClient.getOffer(contractForJudge.offerId) : null);
          const judged = await evaluateBuyerDeliverable({
            judgeAdapter: buyerJudgeAdapter,
            offer: offerForJudge,
            contract: contractForJudge,
            deliverable: submitted,
          });
          verdict = judged.verdict;
          feedback = judged.feedback;
          grounded = judged.grounded;
          meetsCriteria = judged.meetsCriteria;
          stats.judgedDeliverables += 1;
          if (grounded) stats.groundedDeliverables += 1;
          if (meetsCriteria) stats.criteriaMetDeliverables += 1;
        }

        const outcome = await economicWork.recordBuyerOutcome({
          contractId: delivery.contractId,
          deliverableId: submitted.deliverableId,
          buyerRef: delivery.buyerRef,
          verdict,
          feedback,
          taxRate: corporateTaxRate,
          at: isoNow,
        });
        stats.verdicts[verdict] = (stats.verdicts[verdict] ?? 0) + 1;
        const settledCredits = Number(outcome.outcome?.settledCredits ?? 0);
        const taxCredits = Number(outcome.taxWithheldCredits ?? 0);
        stats.grossEarnedCredits += settledCredits;
        stats.taxWithheldCredits += taxCredits;
        if (threadEconomics[delivery.threadId]) {
          if (verdict === "accepted") threadEconomics[delivery.threadId].acceptedContracts += 1;
          threadEconomics[delivery.threadId].grossEarnedCredits += settledCredits;
          threadEconomics[delivery.threadId].taxWithheldCredits += taxCredits;
        }
        deliverableReviews.push(Object.freeze({
          contractId: delivery.contractId,
          deliverableId: submitted.deliverableId,
          revision: submitted.revision ?? 1,
          threadId: delivery.threadId,
          buyerRef: delivery.buyerRef,
          title: delivery.title,
          submittedAt: submitted.submittedAt,
          executedByThread: shouldExecute,
          judgedByBuyerModel: buyerJudgeAdapter !== null,
          summary: submitted.summary,
          contentText: submitted.contentText,
          privateNote,
          verdict,
          grounded,
          meetsCriteria,
          feedback,
          workerBalance: outcome.workerBalance,
          buyerBalance: outcome.buyerBalance,
        }));
        log(JSON.stringify({
          event: "economic-work-outcome",
          at: isoNow,
          threadId: delivery.threadId,
          contractId: delivery.contractId,
          deliverableId: submitted.deliverableId,
          revision: submitted.revision ?? 1,
          executedByThread: shouldExecute,
          judgedByBuyerModel: buyerJudgeAdapter !== null,
          verdict,
          grounded,
          meetsCriteria,
          workerBalance: outcome.workerBalance,
          buyerBalance: outcome.buyerBalance,
        }));
        // Allow one bounded Thread-authored revision when the independent buyer
        // judge requests concrete corrections before final settlement.
        if (shouldExecute && buyerJudgeAdapter !== null && verdict === "revision_requested" && (delivery.revisionAttempt ?? 0) < 1) {
          pendingDeliveries.push({
            dueMs: nowMs + 2 * HOUR_MS,
            contractId: delivery.contractId,
            threadId: delivery.threadId,
            buyerRef: delivery.buyerRef,
            title: delivery.title,
            autoDeliver: delivery.autoDeliver,
            revisionAttempt: (delivery.revisionAttempt ?? 0) + 1,
            revisionFeedback: feedback,
            priorDeliverable: { summary: submitted.summary, contentText: submitted.contentText },
            done: false,
          });
        }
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
    const perThread = {};
    for (const t of livingThreads) {
      const balance = await bankingClient.balance(threadActorRef(t.threadId));
      threadBalances[t.threadId] = balance;
      const econ = threadEconomics[t.threadId] ?? {
        name: t.name ?? t.threadId,
        contracts: 0,
        acceptedContracts: 0,
        grossEarnedCredits: 0,
        taxWithheldCredits: 0,
        livingCostDebits: 0,
      };
      perThread[t.threadId] = Object.freeze({
        ...econ,
        netEarnedCredits: econ.grossEarnedCredits - econ.taxWithheldCredits,
        balance,
      });
    }

    // Blind judge calibration controls: run known-good reference deliverables
    // through the exact same blind buyer judge (zero Banking/Work Market writes)
    // so judge miscalibration is caught before verdicts feed the Body.
    let judgeControls = null;
    if (buyerJudgeAdapter !== null && judgeControlsSpec.length > 0) {
      const reviews = [];
      let accepted = 0;
      let grounded = 0;
      let criteriaMet = 0;
      for (const ctrl of judgeControlsSpec) {
        const judged = await evaluateBuyerDeliverable({
          judgeAdapter: buyerJudgeAdapter,
          offer: {
            title: ctrl.title,
            brief: ctrl.brief,
            craftKind: ctrl.craftKind,
            deliverableKind: ctrl.deliverableKind,
            acceptanceCriteria: ctrl.acceptanceCriteria,
            compensationCredits: ctrl.compensationCredits ?? 150,
            deadlineAt: new Date(startMs + 36 * HOUR_MS).toISOString(),
          },
          contract: {
            agreedCredits: ctrl.compensationCredits ?? 150,
            agreedDeadlineAt: new Date(startMs + 36 * HOUR_MS).toISOString(),
          },
          deliverable: {
            summary: ctrl.summary,
            contentText: ctrl.contentText,
            submittedAt: new Date(startMs + 6 * HOUR_MS).toISOString(),
          },
        });
        if (judged.verdict === "accepted") accepted += 1;
        if (judged.grounded) grounded += 1;
        if (judged.meetsCriteria) criteriaMet += 1;
        reviews.push(Object.freeze({
          id: ctrl.id ?? ctrl.title,
          title: ctrl.title,
          verdict: judged.verdict,
          grounded: judged.grounded,
          meetsCriteria: judged.meetsCriteria,
          feedback: judged.feedback,
        }));
      }
      judgeControls = Object.freeze({
        total: reviews.length,
        accepted,
        grounded,
        criteriaMet,
        reviews: Object.freeze(reviews),
      });
    }

    return Object.freeze({
      workMarketPath,
      bankingPath,
      ...stats,
      netEarnedCredits: stats.grossEarnedCredits - stats.taxWithheldCredits,
      trialBalance,
      threadBalances,
      perThread: Object.freeze(perThread),
      judgeControls,
      deliverableReviews: Object.freeze([...deliverableReviews]),
    });
  }

    return Object.freeze({ tickAt, summary, close });
  } catch (error) {
    close();
    throw error;
  }
}
