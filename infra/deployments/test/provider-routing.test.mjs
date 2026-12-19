import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  DEFAULT_AI_PROVIDER_REGISTRY,
  selectReasoningIntegration,
} from "../routing/integration-selection.mjs";
import {
  createFallbackExecutor,
  isProviderAvailabilityError,
} from "../routing/provider-routing.mjs";
import {
  activeModelProviderFallbackChecks,
  clearModelProviderFallback,
} from "../routing/model-provider-fallback.mjs";
import {
  parseDeploymentManifest,
  resolveServiceDeployment,
} from "../manifest.mjs";

const INTEGRATIONS_YAML = readFileSync(new URL("../environments/integrations.yaml", import.meta.url), "utf8");

test("unified AI provider registry covers all four kinds and extends immutably for new clouds such as AWS", () => {
  const summary = DEFAULT_AI_PROVIDER_REGISTRY.list();
  assert.deepEqual(summary["ai.reasoning"], ["cloudflare", "openai", "google", "anthropic"]);
  assert.deepEqual(summary["ai.embedding"], ["cloudflare"]);
  assert.deepEqual(summary["ai.image"], ["openai", "bfl"]);
  assert.deepEqual(summary["ai.moderation"], ["openai", "cloudflare"]);

  const awsRegistry = DEFAULT_AI_PROVIDER_REGISTRY.extend({
    "ai.reasoning": {
      "aws-bedrock"(integration) {
        return Object.freeze({
          provider: "aws-bedrock",
          modelId: integration.config.model,
          invoke: async () => ({ output: { ok: true }, provenance: { modelId: integration.config.model } }),
        });
      },
    },
  });

  assert.equal(DEFAULT_AI_PROVIDER_REGISTRY.has("ai.reasoning", "aws-bedrock"), false);
  assert.equal(awsRegistry.has("ai.reasoning", "aws-bedrock"), true);

  const awsOverlayYaml = `
schema: fibre-deployment
environment: aws
catalog: integrations.yaml

runtimes:
  aws-lambda:
    provider: aws

infra:
  world-aws:
    provider: aws
    driver: aws-v1
    capabilities:
      - state
      - scheduler

integrations:
  lived-encounter-bedrock:
    kind: ai.reasoning
    provider: aws-bedrock
    config:
      model: anthropic.claude-sonnet-4

services:
  world-kernel:
    runtime: aws-lambda
    infra: world-aws
    integrations:
      livedNow: lived-encounter-bedrock
      encounter: lived-encounter-openai
`;

  const manifest = parseDeploymentManifest(awsOverlayYaml, { catalog: INTEGRATIONS_YAML });
  const world = resolveServiceDeployment(manifest, "world-kernel");
  assert.equal(world.integrations.encounter.provider, "openai");
  assert.equal(world.integrations.encounter.config.model, "gpt-5.6-sol");

  const adapter = selectReasoningIntegration(world.integrations.livedNow, {
    registry: awsRegistry,
    environment: {},
  });
  assert.equal(adapter.provider, "aws-bedrock");
  assert.equal(adapter.modelId, "anthropic.claude-sonnet-4");
});

test("generic fallback executor fails over only on availability errors, updates status health, and clears on recovery", async () => {
  const service = "world-kernel";
  const port = "routing.test";
  clearModelProviderFallback({ service, port });

  const events = [];
  let recovered = 0;
  const executor = createFallbackExecutor({
    service,
    port,
    primaryLabel: "openai gpt-5.6-sol",
    secondaryLabel: "aws-bedrock claude",
    log: () => {},
    onFallback: (info) => events.push(info),
    onPrimaryRecovered: () => { recovered += 1; },
  });

  // 1. Availability error (429 / quota) falls back and records health check.
  const quotaErr = Object.assign(new Error("insufficient_quota"), { code: "MODEL_BILLING_QUOTA_EXHAUSTED" });
  const fallbackResult = await executor.execute(
    async () => { throw quotaErr; },
    async () => "from-secondary",
  );
  assert.equal(fallbackResult, "from-secondary");
  assert.equal(events.length, 1);
  assert.equal(activeModelProviderFallbackChecks(service).some((entry) => entry.ports.includes(port)), true);

  // 2. Non-availability error (400 / validation) never falls back.
  const badRequest = Object.assign(new Error("bad request schema"), { code: "MODEL_HTTP_ERROR", httpStatus: 400 });
  assert.equal(isProviderAvailabilityError(badRequest), false);
  let secondaryCalled = false;
  await assert.rejects(
    () => executor.execute(
      async () => { throw badRequest; },
      async () => { secondaryCalled = true; return "never"; },
    ),
    /bad request schema/,
  );
  assert.equal(secondaryCalled, false);

  // 3. Primary recovery clears the recorded fallback.
  const okResult = await executor.execute(async () => "from-primary", async () => "never");
  assert.equal(okResult, "from-primary");
  assert.equal(recovered, 1);
  assert.equal(activeModelProviderFallbackChecks(service).some((entry) => entry.ports.includes(port)), false);
});

test("generic stream fallback switches before first chunk and refuses mid-stream switch after output starts", async () => {
  const executor = createFallbackExecutor({
    service: "world-kernel",
    port: "stream.test",
    primaryLabel: "primary",
    secondaryLabel: "secondary",
    log: () => {},
  });

  const beforeFirst = [];
  for await (const chunk of executor.executeStream(
    async function* () { throw Object.assign(new Error("503"), { code: "MODEL_HTTP_ERROR", httpStatus: 503 }); },
    async function* () { yield "backup-chunk"; },
  )) {
    beforeFirst.push(chunk);
  }
  assert.deepEqual(beforeFirst, ["backup-chunk"]);

  let secondaryRan = false;
  await assert.rejects(async () => {
    for await (const _chunk of executor.executeStream(
      async function* () {
        yield "partial-chunk";
        throw Object.assign(new Error("socket dropped"), { code: "MODEL_TRANSPORT_ERROR" });
      },
      async function* () {
        secondaryRan = true;
        yield "never";
      },
    )) {
      // consume stream
    }
  }, /socket dropped/);
  assert.equal(secondaryRan, false);
  clearModelProviderFallback({ service: "world-kernel", port: "stream.test" });
});
