import assert from "node:assert/strict";
import test from "node:test";
import { SCENARIOS, identificationsOf, relevantIdentifications, report, stakeFact, voicesFor } from "./decision-probe.mjs";

test("the Mind is the Thread's own identifications, and silent when it has none (I9)", () => {
  const view = { assertions: [
    { domain: "self_authored_identity", kind: "identification", status: "current", meaning: "I am not Dawit: I will not take another's labour" },
    { domain: "self_authored_identity", kind: "self_description", status: "current", meaning: "a prose self" },
    { domain: "self_authored_identity", kind: "identification", status: "retracted", meaning: "an old self" },
  ] };
  assert.deepEqual(identificationsOf(view), ["I am not Dawit: I will not take another's labour"]);
  const scenario = SCENARIOS["wallet-owner"], arm = scenario.arms.b;
  const silent = voicesFor({ scenario, arm, thread: {}, bodyLines: [], theirShoesLines: [], identifications: [] });
  assert.equal("mind" in silent, false);
  assert.deepEqual(voicesFor({ scenario, arm, thread: {}, bodyLines: [], theirShoesLines: [], identifications: identificationsOf(view) }).mind, identificationsOf(view));
});

test("money at stake is weighed by the household the Thread grew up in", () => {
  assert.equal(stakeFact(3000, "poor"), "3,000 birr is about 3 weeks of what your household lives on.");
  assert.equal(stakeFact(3000, "middle"), "3,000 birr is a few days of what your household lives on.");
  assert.equal(stakeFact(3000, "comfortable"), "3,000 birr is not much to you.");
  assert.equal(stakeFact(3000, null), null);
  const scenario = SCENARIOS["wallet-witness"];
  const poor = voicesFor({ scenario, arm: scenario.arms.a, thread: {}, bodyLines: [], theirShoesLines: [], identifications: [], householdClass: "poor" });
  assert.ok(poor.selfInterest.includes("3,000 birr is about 3 weeks of what your household lives on."));
  assert.ok(!poor.selfInterest.includes(scenario.stake.replaces));
});

test("the report shows how often leaving the Mind out changes a Thread's choice", () => {
  const row = (name, mode, choice) => ({ scenarioId: "wallet-owner", armKey: "b", armLabel: "cheat", name, mode, sample: 0, choice });
  const rows = [row("Aster A", "single", "return_it"), row("Aster A", "nomind", "keep_money"), row("Biniam B", "single", "keep_money"), row("Biniam B", "nomind", "keep_money")];
  assert.match(report(rows, { model: "m", scenarioIds: ["wallet-owner"], arms: ["single", "nomind"], names: ["Aster", "Biniam"] }), /Mind was left out in 1\/2 Thread-situations/u);
});

test("only the self-images that bear on a situation speak in it; none, and the Mind is silent", () => {
  const own = [{ claim: "I am not Dawit: I will not take another person's labour and call it mine", concerns: ["money_and_property", "respect_and_standing"] },
    { claim: "I do not want to be talked over", concerns: ["respect_and_standing"] }, { claim: "I keep my word to my friends", concerns: ["promises_and_loyalty"] }];
  assert.deepEqual(relevantIdentifications(own, SCENARIOS["wallet-witness"].concerns), [own[0].claim]);
  assert.deepEqual(relevantIdentifications(own, SCENARIOS["promise-pay"].concerns), [own[0].claim, own[2].claim]);
  const scenario = SCENARIOS["wallet-witness"];
  assert.equal("mind" in voicesFor({ scenario, arm: scenario.arms.a, thread: {}, bodyLines: [], theirShoesLines: [], identifications: [own[1]] }), false);
  assert.deepEqual(relevantIdentifications(["a self without concerns"], ["work_and_craft"]), ["a self without concerns"]);
});
