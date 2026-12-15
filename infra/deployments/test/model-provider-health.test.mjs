import assert from "node:assert/strict";
import test from "node:test";

import {
  clearModelProviderFallback,
  modelProviderChecks,
  moderationProviderHealthCheck,
  resetModelProviderFallbacks,
  withModelProviders,
} from "../routing/model-provider-health.mjs";
import { isProviderAvailabilityError, withReasoningFallback } from "../routing/integration-selection.mjs";
import { criticalInfrastructureState } from "#apps/admin-dashboard/infra-critical-state.mjs";

const reasoning = (provider, model) => ({ kind:"ai.reasoning", provider, config:{ model }, secrets:{ apiKey:"KEY" } });
const failing = (code) => () => ({ invoke:async () => { throw Object.assign(new Error(code), { code }); } });

test("infrastructure health probes the model providers a service is configured with, once each, whatever they are", async () => {
  const probed = [];
  const select = (value) => ({ invoke:async () => { probed.push(`${value.provider} ${value.config.model}`); return {}; } });
  const checks = await modelProviderChecks({ service:"world-kernel", select, environment:{}, integrations:{
    livedNow:reasoning("openai", "health-a"), encounter:reasoning("openai", "health-a"),
    creative:reasoning("google", "health-b"), image:{ kind:"ai.image", provider:"openai", config:{ model:"img" } },
  } });
  assert.deepEqual(probed.sort(), ["google health-b", "openai health-a"], "a configured provider was not probed, or probed twice");
  assert.deepEqual(checks.find((check) => check.provider === "openai").ports, ["livedNow", "encounter"]);
  assert.ok(checks.every((check) => check.kind === "model_provider" && check.level === "normal"));
  await modelProviderChecks({ service:"world-kernel", select, environment:{}, integrations:{ livedNow:reasoning("openai", "health-a") } });
  assert.equal(probed.length, 2, "the provider was probed again within the quarter hour");
});

test("an unpaid provider is critical in infrastructure health, yet the World's storage and the dashboard stay usable", async () => {
  const [unpaid] = await modelProviderChecks({ service:"world-kernel", environment:{},
    select:failing("MODEL_BILLING_QUOTA_EXHAUSTED"), integrations:{ livedNow:reasoning("openai", "health-c") } });
  const [busy] = await modelProviderChecks({ service:"world-kernel", environment:{},
    select:failing("MODEL_HTTP_ERROR"), integrations:{ livedNow:reasoning("openai", "health-d") } });
  assert.equal(unpaid.level, "critical");
  assert.equal(unpaid.error.code, "MODEL_BILLING_QUOTA_EXHAUSTED");
  assert.equal(busy.level, "elevated", "a passing provider error was reported as needing the operator");
  const health = withModelProviders({ level:"normal", checks:[{ kind:"storage", level:"normal" }] }, [unpaid]);
  assert.equal(health.level, "critical");
  assert.equal(criticalInfrastructureState({ sample:{ level:"critical", observedAt:"2026-11-14T16:00:00.000Z",
    checks:health.checks.map((check) => ({ ...check, service:"world-kernel" })) } }), null,
    "a model provider locked the dashboard as if the World were down");
});

test("primary-to-secondary model fallback logs status JSON, surfaces fallbackActive in infra health, and clears on recovery", async () => {
  resetModelProviderFallbacks();
  const logs = [];
  let primaryDown = true;

  const adapter = withReasoningFallback({
    service: "world-kernel",
    port: "encounter",
    log: (line) => logs.push(JSON.parse(line)),
    primary: {
      provider: "openai",
      modelId: "gpt-5.6-sol",
      async invoke() {
        if (primaryDown) throw Object.assign(new Error("quota exhausted"), { code: "MODEL_BILLING_QUOTA_EXHAUSTED" });
        return { output: { ok: true }, provenance: { modelId: "gpt-5.6-sol" } };
      },
    },
    secondary: {
      provider: "cloudflare",
      modelId: "@cf/qwen/qwen3-30b-a3b-fp8",
      async invoke() {
        return { output: { ok: true }, provenance: { modelId: "@cf/qwen/qwen3-30b-a3b-fp8" } };
      },
    },
  });

  const fallbackResult = await adapter.invoke({ input: {} });
  assert.equal(fallbackResult.provenance.modelId, "@cf/qwen/qwen3-30b-a3b-fp8");
  assert.equal(logs.length, 1);
  assert.equal(logs[0].event, "model-provider-fallback");
  assert.equal(logs[0].errorCode, "MODEL_BILLING_QUOTA_EXHAUSTED");

  const checks = await modelProviderChecks({
    service: "world-kernel",
    environment: {},
    select: failing("MODEL_BILLING_QUOTA_EXHAUSTED"),
    integrations: { encounter: reasoning("openai", "health-fallback-e") },
  });
  assert.ok(checks.some((check) => check.fallbackActive === true && check.level === "elevated"));
  assert.equal(checks.some((check) => check.level === "critical"), false,
    "a service actively running on its backup model must report elevated fallback, not critical outage");

  primaryDown = false;
  await adapter.invoke({ input: {} });
  clearModelProviderFallback({ service: "world-kernel", port: "encounter" });

  const modCheck = moderationProviderHealthCheck({
    service: "thread-presentation",
    port: "moderation",
    primary: { provider: "openai", modelId: "omni-moderation-latest", configured: false },
    secondary: { provider: "cloudflare", modelId: "@cf/meta/llama-guard-3-8b", configured: true },
  });
  assert.equal(modCheck.level, "elevated");
  assert.equal(modCheck.fallbackActive, true);
  assert.match(modCheck.resource, /llama-guard-3-8b/u);
  resetModelProviderFallbacks();
});

test("reasoning fallback triggers only on provider-availability errors, never on request or schema validation errors", async () => {
  resetModelProviderFallbacks();
  for (const availableErr of [
    { code: "MODEL_BILLING_QUOTA_EXHAUSTED" },
    { code: "MODEL_TIMEOUT" },
    { code: "MODEL_HTTP_ERROR", httpStatus: 429 },
    { code: "MODEL_HTTP_ERROR", httpStatus: 503 },
    { code: "MODEL_TRANSPORT_ERROR" },
  ]) {
    assert.equal(isProviderAvailabilityError(availableErr), true, `expected availability fallback for ${JSON.stringify(availableErr)}`);
  }
  for (const nonAvailabilityErr of [
    { code: "MODEL_REQUEST_CONFIGURATION_ERROR", httpStatus: 400 },
    { code: "MODEL_OUTPUT_SCHEMA_CONSTRAINT_ERROR" },
    { code: "UNPARSEABLE_MODEL_OUTPUT" },
    { code: "MODEL_HTTP_ERROR", httpStatus: 400 },
    new TypeError("invalid prompt input"),
  ]) {
    assert.equal(isProviderAvailabilityError(nonAvailabilityErr), false, `must not fall back on ${JSON.stringify(nonAvailabilityErr)}`);
  }

  let secondaryCalls = 0;
  const adapter = withReasoningFallback({
    service: "world-kernel",
    port: "experience.consolidation",
    log: () => {},
    primary: {
      provider: "openai",
      modelId: "gpt-5.6-sol",
      async invoke() {
        throw Object.assign(new Error("invalid schema"), { code: "MODEL_OUTPUT_SCHEMA_CONSTRAINT_ERROR" });
      },
    },
    secondary: {
      provider: "cloudflare",
      modelId: "@cf/qwen/qwen3-30b-a3b-fp8",
      async invoke() {
        secondaryCalls += 1;
        return { output: { ok: true } };
      },
    },
  });

  await assert.rejects(adapter.invoke({ input: {} }), { code: "MODEL_OUTPUT_SCHEMA_CONSTRAINT_ERROR" });
  assert.equal(secondaryCalls, 0, "request/validation error must never silently switch to a secondary model");
  resetModelProviderFallbacks();
});
