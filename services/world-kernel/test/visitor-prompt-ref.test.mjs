import assert from "node:assert/strict";
import { test } from "node:test";
import { respondToLivedEncounter } from "../src/lived-encounter-cognition.mjs";
import { PROMPTS } from "../src/generated/prompts.mjs";

// A visitor reply names its prompt, so the job can be routed, captured and
// certified by its own id (a live override or certified fallback for
// visitor.reply reaches it), and is cached per Thread as its prompt declares.
test("a visitor reply carries its prompt's reference and the Thread's cache scope", async () => {
  const requests = [];
  const modelAdapter = { async invoke(request) {
    requests.push(request);
    return { output: { responseText: "Hello." }, provenance: { provider: "test", modelId: "test-model" } };
  } };
  await respondToLivedEncounter({
    livedContext: {
      thread: { threadId: "thr_visitor_prompt", identity: { selfDescription: "I am Dawit." }, currentState: {} },
      situation: { situationId: "sit_visitor_prompt", threadId: "thr_visitor_prompt", establishedAt: "2026-12-07T18:00:00.000Z" },
      semanticStates: [],
      memories: [],
    },
    encounter: { utterance: "Hi, are you a real person?", occurredAt: "2026-12-07T18:10:00.000Z" },
    modelAdapter,
  });
  assert.equal(requests.length, 1);
  assert.equal(requests[0].promptRef, `visitor.reply@${PROMPTS["visitor.reply"].version}`);
  assert.equal(requests[0].cacheKey, "visitor.reply:thr_visitor_prompt");
  assert.equal(requests[0].systemPrompt, PROMPTS["visitor.reply"].text);
});
