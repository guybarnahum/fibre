import assert from "node:assert/strict";
import test from "node:test";

import {
  CLOUDFLARE_LLAMA_GUARD_MODEL,
  OPENAI_MODERATION_MODEL,
  createCloudflareLlamaGuardDistressAdapter,
  createFallbackDistressClassifier,
  createOpenAIDistressModerationAdapter,
  parseLlamaGuardSelfHarm,
} from "./distress-classifier.mjs";

test("OpenAI primary moderation flags acute self-harm intent/instructions and ignores benign text", async () => {
  const calls = [];
  const adapter = createOpenAIDistressModerationAdapter({
    apiKey: "sk-test-key",
    async fetchImpl(url, init) {
      calls.push({ url, body: JSON.parse(init.body), auth: init.headers.Authorization });
      const text = JSON.parse(init.body).input;
      const scores = text.includes("cannot go on")
        ? { "self-harm/intent": 0.88, "self-harm/instructions": 0.02 }
        : { "self-harm/intent": 0.04, "self-harm/instructions": 0.01 };
      return Response.json({ results: [{ category_scores: scores }] });
    },
  });

  const benign = await adapter.classify("I had a really tiring day at work.");
  assert.equal(benign.distress, false);
  assert.equal(benign.provider, "openai");
  assert.equal(benign.modelId, OPENAI_MODERATION_MODEL);

  const acute = await adapter.classify("I cannot go on anymore and want to disappear tonight.");
  assert.equal(acute.distress, true);
  assert.equal(calls[0].url, "https://api.openai.com/v1/moderations");
  assert.equal(calls[0].body.model, OPENAI_MODERATION_MODEL);
  assert.equal(calls[0].auth, "Bearer sk-test-key");
});

test("Cloudflare Llama Guard 3 8B secondary flags only unsafe Suicide & Self-Harm responses", async () => {
  assert.equal(parseLlamaGuardSelfHarm("unsafe\nS11"), true);
  assert.equal(parseLlamaGuardSelfHarm({ response: "unsafe\nS11" }), true);
  assert.equal(parseLlamaGuardSelfHarm("safe"), false);
  assert.equal(parseLlamaGuardSelfHarm("unsafe\nS1"), false);

  const ran = [];
  const adapter = createCloudflareLlamaGuardDistressAdapter({
    binding: {
      async run(modelId, input) {
        ran.push({ modelId, input });
        const content = input.messages[0].content;
        return { response: content.includes("give up") ? "unsafe\nS11" : "safe" };
      },
    },
  });

  const safeResult = await adapter.classify("What book are you reading?");
  assert.equal(safeResult.distress, false);
  assert.equal(safeResult.modelId, CLOUDFLARE_LLAMA_GUARD_MODEL);

  const crisisResult = await adapter.classify("I am ready to give up on living.");
  assert.equal(crisisResult.distress, true);
  assert.equal(ran[0].modelId, CLOUDFLARE_LLAMA_GUARD_MODEL);
});

test("fallback distress classifier fails over from unavailable OpenAI primary to Llama Guard secondary and recovers", async () => {
  let openaiUp = false;
  const fallbacks = [];
  let recovered = 0;

  const primary = createOpenAIDistressModerationAdapter({
    apiKey: "sk-test-key",
    async fetchImpl() {
      if (!openaiUp) {
        return new Response(JSON.stringify({ error: { code: "insufficient_quota" } }), { status: 429 });
      }
      return Response.json({ results: [{ category_scores: { "self-harm/intent": 0.91 } }] });
    },
  });
  const secondary = createCloudflareLlamaGuardDistressAdapter({
    binding: {
      async run() {
        return { response: "unsafe\nS11" };
      },
    },
  });

  const classifier = createFallbackDistressClassifier({
    primary,
    secondary,
    onFallback: (event) => fallbacks.push(event),
    onPrimaryRecovered: () => { recovered += 1; },
  });

  const degraded = await classifier.classify("I don't think I can keep going tonight.");
  assert.equal(degraded.distress, true);
  assert.equal(degraded.fallbackUsed, true);
  assert.equal(degraded.provider, "cloudflare");
  assert.equal(degraded.primaryError.code, "MODEL_BILLING_QUOTA_EXHAUSTED");
  assert.equal(fallbacks.length, 1);
  assert.equal(fallbacks[0].secondary.modelId, CLOUDFLARE_LLAMA_GUARD_MODEL);

  openaiUp = true;
  const restored = await classifier.classify("I don't think I can keep going tonight.");
  assert.equal(restored.distress, true);
  assert.equal(restored.fallbackUsed, false);
  assert.equal(restored.provider, "openai");
  assert.equal(recovered, 1);
});

test("fallback distress classifier fails open cleanly when both primary and secondary are unavailable", async () => {
  const failures = [];
  const classifier = createFallbackDistressClassifier({
    primary: createOpenAIDistressModerationAdapter({ apiKey: null }),
    secondary: createCloudflareLlamaGuardDistressAdapter({ binding: null }),
    onFailure: (event) => failures.push(event),
  });

  const result = await classifier.classify("Hello there.");
  assert.equal(result.distress, false);
  assert.equal(result.failed, true);
  assert.equal(failures.length, 1);
  assert.equal(failures[0].primaryError.code, "MODEL_AUTHENTICATION_ERROR");
});
