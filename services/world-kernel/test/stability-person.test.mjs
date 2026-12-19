import assert from "node:assert/strict";
import test from "node:test";
import { personStabilityOf, stabilityPercept } from "../src/stability-body.mjs";

// ADR-0050 through the one reader (ADR-0052 P3c): what a person did to this
// Thread, first-hand, with durable sources; unknown is not unstable.
function store({ acts }) {
  return {
    listSharedContact: () => [],
    listPerceivedRegard: (_threadId, other, { before }) => acts.filter((act) => act.asOf < before)
      .map((act, index) => ({ regardId: `reg_${index}`, personThreadId: other, actorThreadId: other, act: act.act, asOf: act.asOf, witnesses: 0 }))
      .reverse(),
    listPairActs: () => [],
  };
}

test("a person's stability reads the regard they showed this Thread, first-hand, each with its source", () => {
  const acts = ["credited", "corrected_publicly", "credited", "talked_over", "credited"].map((act, index) =>
    ({ act, asOf: `2026-12-0${index + 1}T10:00:00.000Z` }));
  const result = personStabilityOf({ experienceStore: store({ acts }), threadId: "thr_self", otherThreadId: "thr_other", at: "2026-12-08T10:00:00.000Z" });
  assert.equal(result.targetKind, "person");
  assert.equal(result.observations, 5);
  assert.ok(result.instability > 0, "warm and cold by turns is felt as unpredictable");
  assert.ok(result.evidenceRefs.every((ref) => ref.startsWith("regard:")));
  assert.equal(personStabilityOf({ experienceStore: store({ acts: [] }), threadId: "thr_self", otherThreadId: "thr_other", at: "2026-12-08T10:00:00.000Z" }), null);
  const percept = stabilityPercept({ experienceStore: store({ acts: acts.slice(0, 2) }), threadId: "thr_self",
    people: [{ threadId: "thr_other" }, { threadId: "human:person_visitor01" }], at: "2026-12-08T10:00:00.000Z" });
  assert.deepEqual(percept, [], "under three observations a person stays unknown, not unstable");
});
