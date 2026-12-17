import assert from "node:assert/strict";
import test from "node:test";

import { simulateEconomy, spearmanRho } from "./economic-work.mjs";

test("economic work dry run conserves every FCR across fees, 26% tax reserve, living costs, and virtual bank yield", () => {
  const proposed = simulateEconomy({ days: 40, seeds: 8 });
  const ue = proposed.summary.unitEconomics1kUsd;

  assert.equal(ue.conservationDriftFcr, 0, "exact integer FCR conservation must hold with zero drift");
  assert.equal(proposed.summary.solventThreads, proposed.summary.cohortSize, "all cohort Threads must remain solvent after tax and living costs");
  assert.ok(ue.grossGmvUsd > 0 && ue.irsTaxUsd > 0 && ue.fibreAfterTaxProfitUsd > 0 && ue.threadNetSavingsUsd > 0);
  assert.ok(
    proposed.summary.geneCorrelations.standingGainToLowballRefusal >= 0.55,
    `standing.gain must shape lowball refusal (got rho=${proposed.summary.geneCorrelations.standingGainToLowballRefusal})`,
  );
  assert.equal(spearmanRho([1, 2, 3, 4], [10, 20, 30, 40]), 1);
});

test("economic work ablations prove buyer memory, peer subcontracting, Body fatigue guard, and tax/living costs are each load-bearing", () => {
  const base = simulateEconomy({ days: 40, seeds: 8 });
  const noMemory = simulateEconomy({ days: 40, seeds: 8, withBuyerMemory: false });
  const noSub = simulateEconomy({ days: 40, seeds: 8, withSubcontracting: false });
  const noFatigue = simulateEconomy({ days: 40, seeds: 8, withFatigueGuard: false });
  const noTax = simulateEconomy({ days: 40, seeds: 8, withFeesAndTax: false });
  const noLiving = simulateEconomy({ days: 40, seeds: 8, withLivingCosts: false });

  assert.ok(
    noMemory.summary.lowballAcceptRate > base.summary.lowballAcceptRate,
    "removing buyer trust/wound memory must increase lowball acceptance",
  );
  assert.ok(
    noMemory.summary.dignitySelectivity < base.summary.dignitySelectivity,
    "removing buyer memory must erode fair-vs-lowball selectivity",
  );
  assert.ok(
    noSub.summary.multiCraftAcceptRate < base.summary.multiCraftAcceptRate - 0.08,
    "removing peer subcontracting must degrade multi-craft delivery acceptance",
  );
  assert.ok(
    noFatigue.summary.overloadRate > base.summary.overloadRate + 0.04,
    "removing Body fatigue guard must increase overload rate",
  );
  assert.ok(
    noTax.summary.meanEndCredits > base.summary.meanEndCredits * 1.3,
    "removing 26% tax and platform fees must materially inflate apparent end balances",
  );
  assert.equal(noLiving.summary.insolventDaysPerRun, 0, "removing living costs removes survival stakes");
  assert.equal(noTax.summary.unitEconomics1kUsd.conservationDriftFcr, 0);
});
