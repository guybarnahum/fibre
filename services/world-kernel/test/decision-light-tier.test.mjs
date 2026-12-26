import assert from "node:assert/strict";
import test from "node:test";
import { runInteriorCognition } from "../src/interior-cognition.mjs";
import { configureLivingLoop } from "../src/living-loop-policy.mjs";
import { DECISION_FIDELITY } from "../src/decision-voices.mjs";
import { habitWords } from "../src/decision-light-tier.mjs";

const THREAD = "thr_light_tier";
const identification = (meaning, concerns, id) => ({ assertionId: id, threadId: THREAD, domain: "self_authored_identity", kind: "identification", status: "current",
  visibility: "private", behavioralStatus: "candidate_causal", meaning, concerns, sourceReferences: [] });
const ASSERTIONS = [
  { assertionId: "asr_name", threadId: THREAD, domain: "passport_name", kind: "canonical_name", status: "current", visibility: "public", behavioralStatus: "candidate_causal", meaning: "Aster Kidane", sourceReferences: [] },
  identification("I will not become someone who takes another worker's idea, credit or pay", ["respect_and_standing", "money_and_property"], "asr_id1"),
  identification("When my mistake costs the bread tray, I must admit it and repay it myself", ["honesty_and_truth"], "asr_id2"),
];

function stores() {
  const decisions = [];
  return { decisions, sourceStores: {
    worldStore: { getThread: (id) => ({ threadId: id, version: 1, identity: { name: "Aster Kidane" }, currentState: { selfModel: null, needs: [], feelings: [], unresolvedIntentions: [] } }) },
    identityStore: { getCurrentIdentityView: (id) => ({ threadId: id, assertions: ASSERTIONS }) },
    semanticStateStore: { listCurrentState: () => [] },
    memoryStore: { listCurrentMemories: () => [] },
    situatedLifeStore: { listCurrentLifeRelations: () => [] },
    experienceStore: {
      recordDecision(record) { decisions.unshift({ status: "decided", ...record, outcomeRefs: [] }); return { decisionId: `d${decisions.length}`, inserted: true }; },
      listDecisions: (_id, { situationKey }) => decisions.filter((d) => d.situationKey === situationKey),
    },
  } };
}
const seen = [];
const adapter = { provider: "fixture", modelId: "fixture", async invoke(call) { seen.push(call); return { output: { result: { act: "greet", reason: "I know him." } }, provenance: {} }; } };
const ADAPTER = { id: "light_tier_fixture", instruction: "Return act.", resultSchema: { type: "object", additionalProperties: false, required: ["act", "reason"],
  properties: { act: { type: "string", enum: ["greet", "none"] }, reason: { type: "string" } } } };
const decide = (sourceStores, at) => runInteriorCognition({ threadId: THREAD, at, sourceStores, modelAdapter: adapter, adapter: ADAPTER,
  concern: { kind: "fixture_choice", question: "Do I greet him?", externalContext: {} },
  decision: { callKind: "social-initiation", context: { towardThreadId: "thr_other" }, options: ["greet", "none"], choiceOf: (r) => r.act, whyOf: (r) => r.reason } });

test("off (the World today): the call is as before, self-images are not general evidence, and nothing is recorded", async () => {
  configureLivingLoop({ livingLoopDecisions: false });
  const { sourceStores, decisions } = stores();
  seen.length = 0;
  await decide(sourceStores, "2026-12-23T08:00:00.000Z");
  const call = seen[0];
  assert.equal("livingLoop" in call.input, false);
  assert.ok(!call.systemPrompt.includes(DECISION_FIDELITY));
  assert.ok(call.input.developedSelfEvidence.some((e) => e.text === "Aster Kidane"));
  assert.ok(!call.input.developedSelfEvidence.some((e) => /bread tray|credit or pay/u.test(e.text)), "a self-image spoke as general evidence");
  assert.equal(decisions.length, 0);
});

test("on: the decision hears only the self-images that bear on it, under the fidelity framing; it is recorded, and next time its habit speaks", async () => {
  configureLivingLoop({ livingLoopDecisions: true });
  try {
    const { sourceStores, decisions } = stores();
    seen.length = 0;
    await decide(sourceStores, "2026-12-23T08:00:00.000Z");
    assert.deepEqual(seen[0].input.livingLoop, { whoYouTakeYourselfToBe: ["I will not become someone who takes another worker's idea, credit or pay"] });
    assert.ok(seen[0].systemPrompt.endsWith(DECISION_FIDELITY));
    assert.equal(decisions.length, 1);
    assert.equal(decisions[0].situationKey, "social-initiation:thr_other");
    assert.equal(decisions[0].choice, "greet");
    assert.deepEqual(decisions[0].voices, { mind: ["I will not become someone who takes another worker's idea, credit or pay"] });
    await decide(sourceStores, "2026-12-24T08:00:00.000Z");
    assert.equal(seen[1].input.livingLoop.whatYouUsuallyDoHere, "greet (the one time before)");
    assert.equal(decisions[0].options.find((o) => o.id === "greet").source, "habit");
  } finally { configureLivingLoop({ livingLoopDecisions: false }); }
});

test("habit is said in plain words", () => {
  assert.equal(habitWords({ usual: "decline", times: 4, of: 4 }), "decline (each of the last 4 times)");
  assert.equal(habitWords({ usual: "accept", times: 3, of: 5 }), "accept (3 of the last 5 times)");
});

test("the day's plan hears its Mind but records nothing; live talk gets a small Mind block; both silent when off", async () => {
  const { prepareDecision, recordLightDecision, liveMindBlock } = await import("../src/decision-light-tier.mjs");
  const { sourceStores, decisions } = stores();
  configureLivingLoop({ livingLoopDecisions: false });
  assert.deepEqual(liveMindBlock({ threadId: THREAD, sourceStores }), []);
  configureLivingLoop({ livingLoopDecisions: true });
  try {
    const plan = { callKind: "flight-plan", context: { slot: "day" }, options: null };
    const prepared = prepareDecision({ threadId: THREAD, at: "2026-12-23T06:00:00.000Z", decision: plan, sourceStores });
    assert.equal(prepared.habit, null);
    assert.equal(recordLightDecision({ prepared, threadId: THREAD, at: "2026-12-23T06:00:00.000Z", decision: plan, result: {}, sourceStores }), null);
    assert.equal(decisions.length, 0);
    assert.equal(liveMindBlock({ threadId: THREAD, sourceStores }).length, 2);
  } finally { configureLivingLoop({ livingLoopDecisions: false }); }
});

test("the later contact decision hears its relevant self-images and is recorded", async () => {
  const { decideLaterContact } = await import("../src/lived-contact-cognition.mjs");
  configureLivingLoop({ livingLoopDecisions: true });
  try {
    const { sourceStores, decisions } = stores();
    const calls = [];
    const modelAdapter = { async invoke(call) { calls.push(call); return { output: { decision: "keep_private", recipientPartyId: null, reason: "Not yet." }, provenance: {} }; } };
    await decideLaterContact({ thread: { threadId: THREAD, identity: { name: "Aster Kidane" }, currentState: {} }, afterthoughts: [{ text: "about the stall" }],
      candidates: [{ partyId: "thr_friend", recipientKind: "thread", displayName: "Selam", relationKind: "friend", factualRoleRefs: [] }], modelAdapter, decisionStores: sourceStores, at: "2026-12-23T09:00:00.000Z" });
    assert.ok(calls[0].systemPrompt.endsWith(DECISION_FIDELITY));
    assert.equal("livingLoop" in calls[0].input, false, "no self-image bears on contact, so the Mind is silent");
    assert.equal(decisions[0].callKind, "contact-decision");
    assert.equal(decisions[0].choice, "keep_private");
  } finally { configureLivingLoop({ livingLoopDecisions: false }); }
});

test("views: a decision hears those it touches under their own name, live talk hears all in their own slot, and none are general evidence", async () => {
  const { liveViewsBlock } = await import("../src/decision-light-tier.mjs");
  const { selectDevelopedSelfEvidence } = await import("../src/interior-cognition.mjs");
  const view = (meaning, concerns, id) => ({ ...identification(meaning, concerns, id), kind: "view" });
  const { sourceStores } = stores();
  const withViews = [...ASSERTIONS, view("A man who greets first is the one people trust", ["respect_and_standing"], "asr_v1"),
    view("God sees what the market does not", ["faith_and_belonging"], "asr_v2")];
  sourceStores.identityStore = { getCurrentIdentityView: (id) => ({ threadId: id, assertions: withViews }) };
  configureLivingLoop({ livingLoopDecisions: false });
  seen.length = 0;
  await decide(sourceStores, "2026-12-23T08:00:00.000Z");
  assert.ok(!seen[0].input.developedSelfEvidence.some((e) => /greets first|God sees/u.test(e.text)), "a view spoke as general evidence");
  assert.deepEqual(liveViewsBlock({ threadId: THREAD, sourceStores }), []);
  configureLivingLoop({ livingLoopDecisions: true });
  try {
    seen.length = 0;
    await decide(sourceStores, "2026-12-23T09:00:00.000Z");
    assert.deepEqual(seen[0].input.livingLoop.whatYouHoldTrue, ["A man who greets first is the one people trust"]);
    assert.equal(seen[0].input.livingLoop.whoYouTakeYourselfToBe.length, 1, "a view crowded or joined the self-images");
    assert.deepEqual(liveViewsBlock({ threadId: THREAD, sourceStores }), ["A man who greets first is the one people trust", "God sees what the market does not"]);
    const live = selectDevelopedSelfEvidence({ threadId: THREAD, sourceStores, at: "2026-12-23T09:00:00.000Z" });
    assert.deepEqual(live.filter((e) => e.kind === "view").map((e) => e.ref), ["view_1", "view_2"]);
    assert.equal(live.filter((e) => e.kind === "self_image").length, 2);
  } finally { configureLivingLoop({ livingLoopDecisions: false }); }
});
