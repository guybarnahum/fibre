import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

import { assertModerationProvider } from "./contract.mjs";
import { OPENAI_MODERATION_MODEL, createOpenAIModerationProvider } from "./openai.mjs";
import { CLOUDFLARE_LLAMA_GUARD_MODEL, createCloudflareModerationProvider, parseLlamaGuardSelfHarm } from "./cloudflare.mjs";
import { createFallbackModerationClassifier } from "./fallback.mjs";
import { parseDeploymentManifest, resolveServiceDeployment } from "#infra/deployments/manifest.mjs";
import { selectModerationRoute } from "#infra/deployments/integration-selection.mjs";

test("OpenAI moderation provider implements ModerationProvider and flags acute self-harm intent/instructions", async () => {
  const calls = [];
  const adapter = createOpenAIModerationProvider({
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
  assert.equal(adapter.configured, true);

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

test("Cloudflare moderation provider flags only unsafe Suicide & Self-Harm responses", async () => {
  assert.equal(parseLlamaGuardSelfHarm("unsafe\nS11"), true);
  assert.equal(parseLlamaGuardSelfHarm({ response: "unsafe\nS11" }), true);
  assert.equal(parseLlamaGuardSelfHarm("safe"), false);
  assert.equal(parseLlamaGuardSelfHarm("unsafe\nS1"), false);

  const ran = [];
  const adapter = createCloudflareModerationProvider({
    binding: {
      async run(modelId, input) {
        ran.push({ modelId, input });
        const content = input.messages[0].content;
        return { response: content.includes("give up") ? "unsafe\nS11" : "safe" };
      },
    },
  });
  assert.equal(adapter.configured, true);

  const safeResult = await adapter.classify("What book are you reading?");
  assert.equal(safeResult.distress, false);
  assert.equal(safeResult.modelId, CLOUDFLARE_LLAMA_GUARD_MODEL);

  const crisisResult = await adapter.classify("I am ready to give up on living.");
  assert.equal(crisisResult.distress, true);
  assert.equal(ran[0].modelId, CLOUDFLARE_LLAMA_GUARD_MODEL);
});

test("config-driven moderation route selects primary and secondary from cloudflare.yaml and supports pluggable custom providers", async () => {
  const manifest = parseDeploymentManifest(await readFile(resolve("infra/deployments/environments/cloudflare.yaml"), "utf8"));
  const presentation = resolveServiceDeployment(manifest, "thread-presentation");
  const fallbacks = [];
  let recovered = 0;
  let primaryUp = false;

  const route = selectModerationRoute(presentation, {
    environment: {
      OPENAI_API_KEY: "sk-live",
      AI: { async run() { return { response: "unsafe\nS11" }; } },
    },
    async fetchImpl() {
      if (!primaryUp) {
        return new Response(JSON.stringify({ error: { code: "insufficient_quota" } }), { status: 429 });
      }
      return Response.json({ results: [{ category_scores: { "self-harm/intent": 0.91 } }] });
    },
    onFallback: (event) => fallbacks.push(event),
    onPrimaryRecovered: () => { recovered += 1; },
  });

  assert.equal(route.primary.provider, "openai");
  assert.equal(route.primary.modelId, OPENAI_MODERATION_MODEL);
  assert.equal(route.secondary.provider, "cloudflare");
  assert.equal(route.secondary.modelId, CLOUDFLARE_LLAMA_GUARD_MODEL);

  const degraded = await route.classifier.classify("I don't think I can keep going tonight.");
  assert.equal(degraded.distress, true);
  assert.equal(degraded.fallbackUsed, true);
  assert.equal(degraded.provider, "cloudflare");
  assert.equal(fallbacks.length, 1);

  primaryUp = true;
  const restored = await route.classifier.classify("I don't think I can keep going tonight.");
  assert.equal(restored.distress, true);
  assert.equal(restored.fallbackUsed, false);
  assert.equal(restored.provider, "openai");
  assert.equal(recovered, 1);

  // Pluggable custom provider registered purely through the provider registry + manifest config.
  const customDeployment = {
    serviceId: "thread-presentation",
    integrations: {
      moderation: {
        kind: "ai.moderation",
        provider: "custom-shield",
        config: { model: "shield-v2", secondaryIntegration: "moderationSecondary" },
        secrets: {},
        environment: {},
      },
      moderationSecondary: {
        kind: "ai.moderation",
        provider: "backup-guard",
        config: { model: "guard-lite" },
        secrets: {},
        environment: {},
      },
    },
  };
  const customRoute = selectModerationRoute(customDeployment, {
    providers: {
      "custom-shield": (integration) => assertModerationProvider({
        provider: integration.provider,
        modelId: integration.config.model,
        configured: true,
        async classify() { throw Object.assign(new Error("down"), { code: "MODEL_TIMEOUT" }); },
      }),
      "backup-guard": (integration) => assertModerationProvider({
        provider: integration.provider,
        modelId: integration.config.model,
        configured: true,
        async classify() { return { distress: true, provider: integration.provider, modelId: integration.config.model }; },
      }),
    },
  });
  const customResult = await customRoute.classifier.classify("veiled crisis text");
  assert.equal(customResult.distress, true);
  assert.equal(customResult.fallbackUsed, true);
  assert.equal(customResult.provider, "backup-guard");
  assert.equal(customResult.modelId, "guard-lite");
});

test("fallback moderation classifier fails open cleanly when both providers are unavailable", async () => {
  const failures = [];
  const classifier = createFallbackModerationClassifier({
    primary: createOpenAIModerationProvider({ apiKey: null }),
    secondary: createCloudflareModerationProvider({ binding: null }),
    onFailure: (event) => failures.push(event),
  });

  const result = await classifier.classify("Hello there.");
  assert.equal(result.distress, false);
  assert.equal(result.failed, true);
  assert.equal(failures.length, 1);
  assert.equal(failures[0].primaryError.code, "MODEL_AUTHENTICATION_ERROR");
});
