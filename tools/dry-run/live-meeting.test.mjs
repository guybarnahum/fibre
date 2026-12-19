import assert from "node:assert/strict";
import { test } from "node:test";
import { syntheticCohort } from "./cohort.mjs";
import { P5A_POLICY, liveMeetingDryRun } from "./live-meeting.mjs";
import { DEFAULT_ORGANISM_POLICY } from "#core/src/organism-policy.mjs";

// ADR-0052 P5a: what a live meeting does to the Body, before it is built.
test("pushing provokes by genes, a stranger's distress is felt, a friendly visit changes nothing", () => {
  const threads = syntheticCohort({ count: 6, seed: "live-meeting-test" });
  const result = liveMeetingDryRun({ threads });
  assert.ok(result.friendly.every((turn) => turn.provocation === 0 && turn.forVisitor === 0 && turn.remorse === 0));
  assert.equal(result.user[3].provocation, threads.length);
  assert.ok(result.user[3].remorse > 0, "guilted tugs at remorse");
  assert.ok(Object.keys(result.authority[3].ways).length > 1, "genes choose more than one way to meet a push");
  assert.ok(result.distress[3].forVisitor >= threads.length / 2, "a stranger in danger is felt by most");
  const today = liveMeetingDryRun({ threads, policy: DEFAULT_ORGANISM_POLICY });
  assert.ok(today.user.every((turn) => turn.provocation === 0), "today's policy feels no push");
  assert.ok(P5A_POLICY.theirShoesAttitude);
});
