import assert from "node:assert/strict";
import test from "node:test";

import { simulateDisclosureDignity } from "./disclosure-dignity.mjs";

test("embodied D2 disclosure separates trusted friends, strangers, and intrusive actors with zero rationale leaks", () => {
  const proposed = simulateDisclosureDignity({ days: 60, seeds: 10 });
  const noWounds = simulateDisclosureDignity({ days: 60, seeds: 10, withWoundMemory: false });
  const binary = simulateDisclosureDignity({ days: 60, seeds: 10, withPartialTier: false });
  const forced = simulateDisclosureDignity({ days: 60, seeds: 10, forcedComplianceWhenFeasible: true });

  assert.equal(proposed.summary.privateRationaleLeaks, 0, "restricted disclosures must never leak private rationale");
  assert.ok(
    proposed.summary.friendFullRate > proposed.summary.strangerFullRate + 0.35,
    "Threads must disclose substantially more openly to trusted friends than to strangers",
  );
  assert.ok(
    proposed.summary.intrusiveRefuseRate >= 0.80,
    "Threads must refuse intrusive or disrespectful boundary requests at high rates",
  );
  assert.ok(
    proposed.summary.strangerPartialRate >= 0.20,
    "partial/tactful precision must absorb ordinary stranger requests instead of harsh binary withholding",
  );
  assert.ok(
    noWounds.summary.irreversibleIntrusiveExactRate > proposed.summary.irreversibleIntrusiveExactRate + 0.10,
    "removing betrayal wound memory must materially increase irreversible exact exposure",
  );
  assert.ok(
    binary.summary.strangerWithheldRate > proposed.summary.strangerWithheldRate + 0.25,
    "removing partial tier must force harsh withholding on ordinary strangers",
  );
  assert.equal(forced.summary.intrusiveRefuseRate, 0, "forced compliance arm proves feasibility alone destroys dignity");
  assert.ok(
    proposed.summary.geneCorrelations.trustGainToStrangerGuard >= 0.45,
    "trust.gain must shape stranger guarding across living Threads",
  );
  assert.ok(
    proposed.summary.geneCorrelations.standingGainToIntrusiveRefusal >= 0.45,
    "standing.gain must shape intrusive refusal across living Threads",
  );
});
