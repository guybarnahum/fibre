import assert from "node:assert/strict";
import test from "node:test";

import { loadEnvironmentManifestSync } from "../local-manifest.mjs";
import {
  assertNoActiveProviderOverrides,
  createLiveOverrideCache,
  describeActiveProviderOverrides,
  hasActiveProviderOverrides,
  liveOverrideReaderFromEnv,
  liveRoutedReasoningIntegration,
  loadProviderOverridesSource,
} from "../routing/live-overrides.mjs";
import { emptyProviderOverrides } from "../routing/provider-overrides.mjs";
import { options as fastForwardOptions } from "#tools/world/world-fast-forward.mjs";
import { options as visitorBenchOptions } from "#tools/model/visitor-bench.mjs";

const CLOUDFLARE_MANIFEST = loadEnvironmentManifestSync("cloudflare");

test("live override TTL cache deduplicates reads, refreshes after TTL, and fails open on control-plane errors", async () => {
  let clock = 1_000;
  let reads = 0;
  let failNext = false;
  let remoteState = {
    schema: "fibre-provider-overrides-v1",
    updatedAt: "2026-12-16T10:00:00.000Z",
    pausedProviders: { openai: { pausedAt: "2026-12-16T10:00:00.000Z", pausedBy: "guy@insidefibre.com", reason: "credits" } },
    portOverrides: {},
    audit: [],
  };

  const cache = createLiveOverrideCache({
    ttlMs: 30_000,
    now: () => clock,
    readOverrides: async () => {
      reads += 1;
      if (failNext) throw new Error("admin unavailable");
      return remoteState;
    },
  });

  // Concurrent reads within the same window deduplicate to 1 fetch.
  const [a, b] = await Promise.all([cache.get(), cache.get()]);
  assert.equal(reads, 1);
  assert.equal(a.pausedProviders.openai.reason, "credits");
  assert.equal(b.pausedProviders.openai.reason, "credits");

  // Cached hit before TTL expiry makes zero additional calls.
  clock += 10_000;
  await cache.get();
  assert.equal(reads, 1);

  // Control-plane outage after TTL fails open to last known snapshot.
  clock += 25_000;
  failNext = true;
  const duringOutage = await cache.get();
  assert.equal(reads, 2);
  assert.equal(duringOutage.pausedProviders.openai.reason, "credits");

  // Once control plane recovers after TTL, cache refreshes cleanly.
  clock += 31_000;
  failNext = false;
  remoteState = emptyProviderOverrides();
  const recovered = await cache.get();
  assert.equal(reads, 3);
  assert.equal(hasActiveProviderOverrides(recovered), false);
});

test("assertNoActiveProviderOverrides blocks deploy-gate runs when staging has active pauses or overrides", async () => {
  assert.equal(assertNoActiveProviderOverrides(emptyProviderOverrides(), { label: "deploy-gate A/B" }), true);

  const active = {
    schema: "fibre-provider-overrides-v1",
    updatedAt: "2026-12-16T10:05:00.000Z",
    pausedProviders: { openai: { pausedAt: "2026-12-16T10:05:00.000Z", pausedBy: "guy@insidefibre.com", reason: "out of credits" } },
    portOverrides: {
      "thread-presentation::moderation": {
        serviceId: "thread-presentation",
        port: "moderation",
        integrationId: "host-moderation-cloudflare-llama-guard",
      },
    },
    audit: [],
  };
  assert.equal(hasActiveProviderOverrides(active), true);
  assert.deepEqual(describeActiveProviderOverrides(active), [
    "paused:openai (out of credits)",
    "thread-presentation::moderation -> host-moderation-cloudflare-llama-guard",
  ]);
  assert.throws(
    () => assertNoActiveProviderOverrides(active, { label: "deploy-gate A/B" }),
    /deploy-gate A\/B blocked: live \/providers overrides are active on staging/,
  );

  // loadProviderOverridesSource works for both HTTP Admin endpoints and local JSON snapshots.
  const fromHttp = await loadProviderOverridesSource("https://admin.staging.insidefibre.com", {
    privateToken: "tok_test",
    fetchImpl: async (url, init) => {
      assert.equal(url, "https://admin.staging.insidefibre.com/internal/provider-overrides");
      assert.equal(init.headers["x-fibre-private-token"], "tok_test");
      return Response.json(active);
    },
  });
  assert.equal(fromHttp.pausedProviders.openai.reason, "out of credits");

  const fromFile = await loadProviderOverridesSource("/tmp/overrides.json", {
    readFileImpl: async () => JSON.stringify(active),
  });
  assert.equal(fromFile.portOverrides["thread-presentation::moderation"].integrationId, "host-moderation-cloudflare-llama-guard");
});

test("liveRoutedReasoningIntegration picks up certified live overrides dynamically without redeploying", async () => {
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

  const certified = {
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

  let clock = 0;
  let state = emptyProviderOverrides();
  const cache = createLiveOverrideCache({
    ttlMs: 30_000,
    now: () => clock,
    readOverrides: async () => state,
  });

  const calls = [];
  const adapter = liveRoutedReasoningIntegration({
    manifest: manifestWithPromptPort,
    serviceId: "world-kernel",
    port: "livedNow",
    cache,
    lazy: true,
    certifications: certified,
    promptVersion: (job) => (job === "world.happening" ? "v3" : null),
    environment: {
      OPENAI_API_KEY: "sk-test",
      AI: {
        async run(model) {
          calls.push(`cloudflare:${model}`);
          return {
            choices: [{ message: { content: JSON.stringify({ ok: true }) } }],
            usage: { prompt_tokens: 10, completion_tokens: 5 },
          };
        },
      },
    },
    fetchImpl: async () => {
      calls.push("openai:gpt-5.6-sol");
      return Response.json({
        id: "resp_1",
        model: "gpt-5.6-sol",
        status: "completed",
        output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify({ ok: true }) }] }],
        usage: { input_tokens: 10, output_tokens: 5 },
      });
    },
  });

  const req = {
    clientRequestId: "req_live_1",
    promptRef: "world.happening@v3",
    systemPrompt: "Return JSON.",
    input: { place: "Addis" },
    responseSchema: { type: "object", properties: { ok: { type: "boolean" } }, required: ["ok"], additionalProperties: false },
  };

  await adapter.invoke(req);
  assert.deepEqual(calls, ["openai:gpt-5.6-sol"]);

  // Flip world.happening to certified Gemma 4 live; after TTL, next call switches cleanly.
  clock += 31_000;
  state = {
    schema: "fibre-provider-overrides-v1",
    updatedAt: "2026-12-16T10:15:00.000Z",
    pausedProviders: {},
    portOverrides: {
      "world-kernel::world.happening": {
        serviceId: "world-kernel",
        port: "world.happening",
        integrationId: "lived-workers-ai-gemma4",
      },
    },
    audit: [],
  };

  await adapter.invoke(req);
  assert.deepEqual(calls, ["openai:gpt-5.6-sol", "cloudflare:@cf/google/gemma-4-26b-a4b-it"]);
});

test("rehearsal CLI tools accept --provider-overrides and --assert-no-overrides and reject conflicting flags", () => {
  const ff = fastForwardOptions(["--days", "2", "--assert-no-overrides", "https://admin.staging.insidefibre.com"]);
  assert.equal(ff.assertNoOverrides, "https://admin.staging.insidefibre.com");
  assert.throws(
    () => fastForwardOptions(["--provider-overrides", "a.json", "--assert-no-overrides", "b.json"]),
    /cannot be combined/,
  );

  const vb = visitorBenchOptions(["--provider-overrides", "overrides.json"]);
  assert.equal(vb.providerOverrides, "overrides.json");
  assert.throws(
    () => visitorBenchOptions(["--provider-overrides", "a.json", "--assert-no-overrides", "b.json"]),
    /cannot be combined/,
  );

  // Portable env reader parses inline JSON cleanly when no Admin binding is present.
  const reader = liveOverrideReaderFromEnv({
    PROVIDER_OVERRIDES_JSON: JSON.stringify({
      pausedProviders: { openai: { reason: "local test" } },
    }),
  });
  assert.equal(typeof reader, "function");
});

test("birth-center authoring transform omits temperature/top_p for OpenAI low-reasoning and follows ONLY certified live /providers overrides", async () => {
  const manifestWithBirthPrompt = Object.freeze({
    ...CLOUDFLARE_MANIFEST,
    services: Object.freeze({
      ...CLOUDFLARE_MANIFEST.services,
      "birth-center": Object.freeze({
        ...CLOUDFLARE_MANIFEST.services["birth-center"],
        integrations: Object.freeze({
          ...CLOUDFLARE_MANIFEST.services["birth-center"].integrations,
          "birth.world-authoring": "genesis-openai-creative",
        }),
      }),
    }),
  });

  const certifiedBirth = {
    certifications: [
      {
        prompt: "birth.world-authoring",
        promptVersion: 1,
        provider: "cloudflare",
        model: "@cf/google/gemma-4-26b-a4b-it",
        settings: { temperature: 0.3 },
        verdict: "pass",
      },
    ],
  };

  let clock = 0;
  let state = emptyProviderOverrides();
  const cache = createLiveOverrideCache({
    ttlMs: 30_000,
    now: () => clock,
    readOverrides: async () => state,
  });

  const openaiBodies = [];
  const cloudflareCalls = [];
  const adapter = liveRoutedReasoningIntegration({
    manifest: manifestWithBirthPrompt,
    serviceId: "birth-center",
    port: "creative",
    cache,
    lazy: true,
    certifications: certifiedBirth,
    transformIntegration: (entry) => ({
      ...entry,
      config: {
        ...entry.config,
        maxOutputTokens: 16_000,
        timeoutMs: 180_000,
        retryLimit: 0,
        ...(entry.provider === "openai"
          ? { reasoningEffort: "low", temperature: null, topP: null }
          : {}),
      },
    }),
    environment: {
      OPENAI_API_KEY: "sk-birth-test",
      AI: {
        async run(model) {
          cloudflareCalls.push(model);
          return {
            choices: [{ message: { content: JSON.stringify({ ok: true }) } }],
            usage: { prompt_tokens: 10, completion_tokens: 5 },
          };
        },
      },
    },
    fetchImpl: async (_url, init) => {
      openaiBodies.push(JSON.parse(init.body));
      return Response.json({
        id: "resp_birth_1",
        model: "gpt-5.1-2025-11-13",
        status: "completed",
        output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify({ ok: true }) }] }],
        usage: { input_tokens: 10, output_tokens: 5 },
      });
    },
  });

  const req = {
    clientRequestId: "birth_place_test",
    promptRef: "birth.world-authoring@1",
    systemPrompt: "Return JSON.",
    input: { city: "Addis Ababa" },
    responseSchema: { type: "object", properties: { ok: { type: "boolean" } }, required: ["ok"], additionalProperties: false },
  };

  await adapter.invoke(req);
  assert.equal(openaiBodies.length, 1);
  assert.equal(openaiBodies[0].reasoning.effort, "low");
  assert.equal(Object.hasOwn(openaiBodies[0], "temperature"), false);
  assert.equal(Object.hasOwn(openaiBodies[0], "top_p"), false);

  // An uncertified switch on catch-all `birth-center::creative` is ignored (stays on OpenAI).
  clock += 31_000;
  state = {
    schema: "fibre-provider-overrides-v1",
    updatedAt: "2026-12-16T10:25:00.000Z",
    pausedProviders: {},
    portOverrides: {
      "birth-center::creative": {
        serviceId: "birth-center",
        port: "creative",
        integrationId: "lived-workers-ai-gemma4",
      },
    },
    audit: [],
  };
  await adapter.invoke(req);
  assert.equal(openaiBodies.length, 2);
  assert.deepEqual(cloudflareCalls, []);

  // A certified switch on `birth.world-authoring` moves cleanly to the certified model.
  clock += 31_000;
  state = {
    schema: "fibre-provider-overrides-v1",
    updatedAt: "2026-12-16T10:30:00.000Z",
    pausedProviders: {},
    portOverrides: {
      "birth-center::birth.world-authoring": {
        serviceId: "birth-center",
        port: "birth.world-authoring",
        integrationId: "lived-workers-ai-gemma4",
      },
    },
    audit: [],
  };

  await adapter.invoke(req);
  assert.equal(openaiBodies.length, 2);
  assert.deepEqual(cloudflareCalls, ["@cf/google/gemma-4-26b-a4b-it"]);
});
