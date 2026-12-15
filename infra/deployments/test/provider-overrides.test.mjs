import assert from "node:assert/strict";
import test from "node:test";

import { loadEnvironmentManifestSync } from "../local-manifest.mjs";
import {
  buildProvidersControlView,
  createProviderOverrideStore,
  resolveEffectiveServiceDeployment,
} from "../routing/provider-overrides.mjs";
import {
  selectModerationRoute,
  withReasoningFallback,
} from "../routing/integration-selection.mjs";
import { clearModelProviderFallback } from "../routing/model-provider-fallback.mjs";

const CLOUDFLARE_MANIFEST = loadEnvironmentManifestSync("cloudflare");

function memoryStorage() {
  const map = new Map();
  return {
    get: (key) => map.get(key) ?? null,
    put: (key, value) => { map.set(key, value); },
  };
}

test("world-kernel reasoning overrides refuse uncertified models and allow certified prompt targets only", async () => {
  const store = createProviderOverrideStore(memoryStorage());
  const manifestWithPromptPort = Object.freeze({
    ...CLOUDFLARE_MANIFEST,
    services: Object.freeze({
      ...CLOUDFLARE_MANIFEST.services,
      "world-kernel": Object.freeze({
        ...CLOUDFLARE_MANIFEST.services["world-kernel"],
        integrations: Object.freeze({
          ...CLOUDFLARE_MANIFEST.services["world-kernel"].integrations,
          "world.happening": "lived-encounter-openai",
        }),
      }),
    }),
  });

  // Uncertified model is refused on both catch-all ports and per-prompt ports.
  await assert.rejects(
    () => store.setPortOverride({
      manifest: manifestWithPromptPort,
      serviceId: "world-kernel",
      port: "livedNow",
      integrationId: "lived-workers-ai-gemma4",
      actor: "guy@insidefibre.com",
      certifications: { certifications: [] },
      promptVersion: (job) => (job === "world.happening" ? "v3" : null),
    }),
    /model:quality certification|has not passed model:quality/u,
  );

  await assert.rejects(
    () => store.setPortOverride({
      manifest: manifestWithPromptPort,
      serviceId: "world-kernel",
      port: "world.happening",
      integrationId: "lived-workers-ai-gemma4",
      actor: "guy@insidefibre.com",
      certifications: { certifications: [] },
      promptVersion: (job) => (job === "world.happening" ? "v3" : null),
    }),
    /has not passed model:quality/u,
  );

  // Once certified for that exact prompt version, override succeeds and resolves cleanly.
  const certifiedRecord = {
    certifications: [
      {
        prompt: "world.happening",
        promptVersion: "v3",
        provider: "cloudflare",
        model: "@cf/google/gemma-4-26b-a4b-it",
        settings: { temperature: 0.3 },
        verdict: "pass",
      },
    ],
  };

  const state = await store.setPortOverride({
    manifest: manifestWithPromptPort,
    serviceId: "world-kernel",
    port: "world.happening",
    integrationId: "lived-workers-ai-gemma4",
    actor: "guy@insidefibre.com",
    reason: "Switch to certified Workers AI model",
    certifications: certifiedRecord,
    promptVersion: (job) => (job === "world.happening" ? "v3" : null),
  });

  const effectiveV3 = resolveEffectiveServiceDeployment(manifestWithPromptPort, "world-kernel", state, {
    certifications: certifiedRecord,
    promptVersion: (job) => (job === "world.happening" ? "v3" : null),
  });
  assert.equal(effectiveV3.integrations["world.happening"].integrationId, "lived-workers-ai-gemma4");

  // If the prompt version advances to v4, runtime resolution refuses the stale override and falls back to manifest default.
  const effectiveV4 = resolveEffectiveServiceDeployment(manifestWithPromptPort, "world-kernel", state, {
    certifications: certifiedRecord,
    promptVersion: (job) => (job === "world.happening" ? "v4" : null),
  });
  assert.equal(effectiveV4.integrations["world.happening"].integrationId, "lived-encounter-openai");
});

test("operator vendor pause bypasses paused primary and routes directly to backup with audit trail", async () => {
  const store = createProviderOverrideStore(memoryStorage());
  const pausedState = await store.setProviderPaused({
    manifest: CLOUDFLARE_MANIFEST,
    provider: "openai",
    paused: true,
    actor: "guy@insidefibre.com",
    reason: "OpenAI credits exhausted",
  });

  assert.equal(pausedState.pausedProviders.openai.reason, "OpenAI credits exhausted");
  assert.equal(pausedState.audit[0].action, "pause_provider");
  assert.equal(pausedState.audit[0].actor, "guy@insidefibre.com");

  const presentation = resolveEffectiveServiceDeployment(CLOUDFLARE_MANIFEST, "thread-presentation", pausedState);
  assert.equal(presentation.integrations.moderation.config.primaryPaused, true);

  let primaryCalled = false;
  const fallbackEvents = [];
  const route = selectModerationRoute(presentation, {
    environment: {
      OPENAI_API_KEY: "sk-paused",
      AI: { async run() { return { response: "unsafe\nS11" }; } },
    },
    fetchImpl: async () => {
      primaryCalled = true;
      throw new Error("paused primary should not be called");
    },
    onFallback: (event) => fallbackEvents.push(event),
  });

  const result = await route.classifier.classify("I want to end my life");
  assert.equal(primaryCalled, false);
  assert.equal(result.distress, true);
  assert.equal(result.fallbackUsed, true);
  assert.equal(result.provider, "cloudflare");
  assert.equal(fallbackEvents[0].errorCode, "PROVIDER_PAUSED_BY_OPERATOR");

  // Reasoning fallback executor also respects primaryPaused without touching primary.
  let reasoningPrimaryCalled = false;
  const wrapped = withReasoningFallback({
    primary: {
      provider: "openai",
      modelId: "gpt-5.6-sol",
      invoke: async () => { reasoningPrimaryCalled = true; return { output: "primary" }; },
    },
    secondary: {
      provider: "cloudflare",
      modelId: "@cf/certified-model",
      invoke: async () => ({ output: "secondary" }),
    },
    service: "world-kernel",
    port: "paused.test",
    primaryPaused: true,
    log: () => {},
  });
  assert.deepEqual(await wrapped.invoke({ promptRef: "paused.test@1" }), { output: "secondary" });
  assert.equal(reasoningPrimaryCalled, false);
  clearModelProviderFallback({ service: "world-kernel", port: "paused.test" });

  // Control view exposes locked uncertified world-kernel candidates and selectable moderation candidates.
  const view = buildProvidersControlView({
    manifest: CLOUDFLARE_MANIFEST,
    overrideState: pausedState,
  });
  const openaiRow = view.providers.find((entry) => entry.provider === "openai");
  assert.equal(openaiRow.paused, true);
  const worldService = view.services.find((entry) => entry.serviceId === "world-kernel");
  const livedNow = worldService.ports.find((entry) => entry.port === "livedNow");
  const gemmaCandidate = livedNow.candidates.find((entry) => entry.integrationId === "lived-workers-ai-gemma4");
  assert.equal(gemmaCandidate.selectable, false);

  const presService = view.services.find((entry) => entry.serviceId === "thread-presentation");
  const modPort = presService.ports.find((entry) => entry.port === "moderation");
  assert.equal(modPort.primaryPaused, true);
  assert.equal(modPort.fallbackActive, true);
  const llamaCandidate = modPort.candidates.find((entry) => entry.integrationId === "host-moderation-cloudflare-llama-guard");
  assert.equal(llamaCandidate.selectable, true);
});
