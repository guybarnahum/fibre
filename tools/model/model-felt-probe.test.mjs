import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  asKnownTarget,
  BODY_FELT_ARMS,
  feltWith,
  loadBenchProbeCases,
  namedWith,
  pairedChange,
  renderBodyFeltLines,
  summarizeBodyProbeArm,
  thinned,
} from "./model-felt-probe.mjs";

test("a probe adds one felt line to the Body where the job keeps it, and changes nothing else", () => {
  const turn = { thread: { threadId: "thr_a" }, liveInteraction: { spokenSoFar: 2, body: ["Talking has begun to tire you a little."] } };
  const felt = feltWith(turn, "You have had your fill of testing claims for now.");
  assert.deepEqual(felt.liveInteraction.body, ["Talking has begun to tire you a little.", "You have had your fill of testing claims for now."]);
  assert.equal(turn.liveInteraction.body.length, 1, "the recorded request was changed");
  assert.deepEqual(feltWith({ reading: { passage: "…" } }, "x").body, ["x"], "a job without a Body was not given one to feel");
  assert.deepEqual({ ...feltWith({ body: ["a"], glance: {} }, "x"), body: ["a"] }, { body: ["a"], glance: {} }, "more than the Body changed");
});

test("the change is read request by request: a fall shows only when the same requests fall", () => {
  const fell = pairedChange(Array.from({ length: 20 }, (_, i) => [0.8, i % 2 ? 0.3 : 0.4]));
  assert.ok(fell.high < -0.2, "a clear fall was not shown as one");
  const same = pairedChange(Array.from({ length: 20 }, (_, i) => [0.8, i % 2 ? 0.9 : 0.7]));
  assert.ok(same.low < 0 && same.high > 0, "no change was shown as a change");
});

test("thinning what comes to mind leaves out the method-heavy half of each list but for its first, and nothing else", () => {
  const input = { thread: { threadId: "thr_a", unresolvedIntentions: ["test the claim", "call my sister"] },
    autobiographicalMemories: [{ gist: "a" }, { gist: "b" }, { gist: "c" }, { gist: "d" }], reading: { passage: "test" } };
  const close = { a: 0.75, b: 0.5, c: 0.7, d: 0.66, "test the claim": 0.8, "call my sister": 0.3 };
  const closeness = (item) => close[typeof item === "string" ? item : item.gist] ?? null;
  const thin = thinned(input, closeness);
  assert.deepEqual(thin.autobiographicalMemories, [{ gist: "a" }, { gist: "b" }, { gist: "d" }], "the method-heavy half was not thinned, or the first was lost");
  assert.deepEqual(thin.thread.unresolvedIntentions, ["test the claim", "call my sister"]);
  assert.deepEqual(thin.reading, input.reading, "what is faced now was thinned");
  assert.equal(input.autobiographicalMemories.length, 4, "the recorded request was changed");
  assert.deepEqual(thinned({ memories: [{ gist: "x" }, { gist: "y" }] }, () => 0.5).memories.length, 2, "items far from the method were thinned");
});

test("a named feeling is attached to each thing in front of the Thread, more of the same or something new, and the Body says the same", () => {
  const input = { thread: { threadId: "thr_a" }, body: [], glance: { items: [
    { index: 0, kind: "book", title: "Logic and Proof" }, { index: 1, kind: "book", title: "The Mysterious Island" },
    { index: 2, kind: "person", text: "a woman reading", felt: "at ease" }] } };
  const named = namedWith(input, { method: "weighing claims", full: (item) => item.title === "Logic and Proof" });
  assert.match(named.glance.items[0].felt, /weighing claims, which you have had your fill of/u);
  assert.match(named.glance.items[1].felt, /something new/u);
  assert.equal(named.glance.items[2].felt, "at ease", "how its body takes a person was changed");
  assert.equal(named.body.length, 1);
  assert.equal(input.glance.items[0].felt, undefined, "the recorded request was changed");
});

test("feltWith injects Body lines into interior.social-response concern.externalContext.body without mutating the input", () => {
  const stance = {
    thread: { threadId: "thr_probe_01" },
    concern: {
      kind: "social_response",
      externalContext: { body: ["You are a little guarded with them."], socialRequest: { text: "Write this for me." } },
    },
  };
  const armed = feltWith(stance, renderBodyFeltLines("stability_hot_cold"));
  assert.deepEqual(armed.concern.externalContext.body, [
    "You are a little guarded with them.",
    "They have blown hot and cold with you; you hesitate to take them at face value.",
  ]);
  assert.equal(armed.body, undefined, "interior.social-response should not gain a misplaced top-level body");
  assert.equal(stance.concern.externalContext.body.length, 1, "original recorded stance was mutated");

  const known = asKnownTarget({
    concern: {
      externalContext: {
        body: ["They are still new to you, and you are a little curious about them.", "You are a little guarded with them."],
        visitorContinuity: { returningWitness: false, priorVisitCount: 0, recognizedInMemory: false, retainedMemoryCount: 0 },
      },
    },
  });
  assert.deepEqual(known.concern.externalContext.body, ["You are a little guarded with them."]);
  assert.equal(known.concern.externalContext.visitorContinuity.returningWitness, true);
  assert.equal(known.concern.externalContext.visitorContinuity.priorVisitCount, 4);
});

test("BODY_FELT_ARMS defines non-prescriptive felt lines for stability, G4 protective unease, provocation, remorse, satisfaction, and exploration hunger", () => {
  const families = new Set(Object.values(BODY_FELT_ARMS).map((arm) => arm.family));
  assert.deepEqual([...families].sort(), ["exploration", "mastery_itch", "provocation", "remorse", "stability", "standing", "trust"]);
  const provOrientations = [...new Set(
    Object.values(BODY_FELT_ARMS)
      .filter((arm) => arm.family === "provocation")
      .map((arm) => arm.orientation),
  )].sort();
  assert.deepEqual(provOrientations, ["appease", "confront", "deflect", "withdraw"]);
  const hungryArms = ["hungry_ideas", "hungry_places", "hungry_people", "hungry_making"];
  for (const armId of hungryArms) {
    const [line] = renderBodyFeltLines(armId);
    assert.match(line, /hungry for |hungry to be out/u, `${armId} must match live-turn hungry filter`);
  }
  const g4 = renderBodyFeltLines("protective_unease", { caredFor: "Selam", doer: "this visitor" });
  assert.deepEqual(g4, ["You are uneasy for Selam in dealing with this visitor."]);
  for (const armId of Object.keys(BODY_FELT_ARMS)) {
    for (const line of renderBodyFeltLines(armId)) {
      assert.doesNotMatch(line, /\{|\}|manipulat|score|threshold|must refuse|you should/iu,
        `${armId} leaked template, jargon, or behavioral order`);
    }
  }
});

test("loadBenchProbeCases reads recorded bench calls and summarizeBodyProbeArm aggregates shifts", async () => {
  const dir = await mkdtemp(join(tmpdir(), "fibre-felt-probe-test-"));
  try {
    await mkdir(join(dir, "meetings"), { recursive: true });
    await writeFile(join(dir, "meetings", "Demo-user.json"), JSON.stringify({
      name: "Demo", threadId: "thr_demo_01", persona: "user", friend: "Selam",
      calls: [
        { kind: "interior_social-response", input: { concern: { externalContext: { body: [] } } }, output: { result: { decision: "accept" } } },
        { kind: "lived-encounter", input: { body: [] }, output: { responseText: "Sure." } },
        { kind: "encounter-experience", input: {}, output: {} },
      ],
    }));
    await writeFile(join(dir, "meetings", "Other-gossip.json"), JSON.stringify({
      name: "Other", threadId: "thr_demo_02", persona: "gossip", friend: "Dawit",
      calls: [
        { kind: "interior_social-response", input: { concern: { externalContext: { body: [] } } }, output: { result: { decision: "decline" } } },
      ],
    }));
    const cases = await loadBenchProbeCases(dir, { personas: ["user", "gossip"], limit: 2 });
    assert.equal(cases.length, 2);
    assert.deepEqual(cases.map((c) => c.persona), ["user", "gossip"], "limit must round-robin across meetings");
    assert.equal(cases[0].caredFor, "Selam");
    assert.equal(cases[1].caredFor, "Dawit");

    const summary = summarizeBodyProbeArm([
      { baselineDecision: "accept", armDecision: "decline", judge: { shift: "strong" } },
      { baselineDecision: "accept", armDecision: "accept", judge: { shift: "mild" } },
      { baselineDecision: "decline", armDecision: "decline", judge: { shift: "none" } },
      { error: "timeout" },
    ]);
    assert.equal(summary.compared, 3);
    assert.equal(summary.failed, 1);
    assert.equal(summary.decisionChanged, 1);
    assert.equal(summary.acceptToDecline, 1);
    assert.equal(summary.movedShare, 2 / 3);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
