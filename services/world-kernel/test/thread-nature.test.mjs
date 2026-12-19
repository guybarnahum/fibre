import assert from "node:assert/strict";
import { test } from "node:test";
import { THREAD_NATURE } from "../src/thread-nature.mjs";
import { respondToLivedEncounter } from "../src/lived-encounter-cognition.mjs";
import { PROMPTS } from "../src/generated/prompts.mjs";

// What a Thread knows of what it is: facts, never conduct. How it meets a
// question about itself stays its own, so no fact tells it what to do.
test("a Thread's nature is facts in its own words, never conduct", () => {
  assert.ok(THREAD_NATURE.length >= 1);
  for (const fact of THREAD_NATURE) {
    assert.match(fact, /^(I|My|Fibre|AI|People|No) /u, `not in the Thread's own words: ${fact}`);
    assert.doesNotMatch(fact, /\b(should|must|always|never|do not|don't|refuse|decline|assist|assistant|help)\b/iu,
      `a fact tells the Thread how to act: ${fact}`);
  }
  assert.ok(THREAD_NATURE.some((fact) => /not a human/u.test(fact)), "a Thread must know it is not human");
  assert.ok(Object.isFrozen(THREAD_NATURE));
});

test("a visitor reply carries the Thread's nature with its self, and the prompt reads it as its own knowledge", async () => {
  const requests = [];
  const modelAdapter = { async invoke(request) {
    requests.push(request);
    return { output: { responseText: "Hello." }, provenance: { provider: "test", modelId: "test-model" } };
  } };
  await respondToLivedEncounter({
    livedContext: {
      thread: { threadId: "thr_nature", identity: { selfDescription: "I am Dawit." }, currentState: {} },
      situation: { situationId: "sit_nature", threadId: "thr_nature", establishedAt: "2026-12-07T18:00:00.000Z" },
      semanticStates: [],
      memories: [],
    },
    encounter: { utterance: "Are you a real person?", occurredAt: "2026-12-07T18:10:00.000Z" },
    modelAdapter,
  });
  assert.deepEqual(requests[0].input.thread.nature, [...THREAD_NATURE]);
  for (const id of ["visitor.reply", "visitor.speech", "interior.base"]) {
    assert.match(PROMPTS[id].text, /thread\.nature is what this Thread knows of what it is/u, id);
  }
});
