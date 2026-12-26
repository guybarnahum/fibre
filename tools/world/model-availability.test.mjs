import assert from "node:assert/strict";
import test from "node:test";
import { OUTAGE_STREAK, availabilityWatch, preflightModels, reasoningModels } from "./model-availability.mjs";

const call = (outcome, errorCode = null) => ({ event: "model-call", outcome, ...(errorCode ? { errorCode, error: "fetch failed" } : {}) });

test("an outage stops the rehearsal; a blip, a bad answer or a refusal are told apart", () => {
  const watch = availabilityWatch();
  for (let i = 0; i < OUTAGE_STREAK - 1; i += 1) watch.see(call("failed", "MODEL_TRANSPORT_ERROR"));
  watch.see(call("completed"));
  for (let i = 0; i < OUTAGE_STREAK - 1; i += 1) watch.see(call("failed", "MODEL_TRANSPORT_ERROR"));
  watch.see(call("failed", "MODEL_OUTPUT_SCHEMA_CONSTRAINT_ERROR"));
  assert.equal(watch.reason, null, "a blip, or a model that answered badly, stopped the World");
  watch.see(call("failed", "MODEL_TRANSPORT_ERROR"));
  assert.match(watch.reason, /8 model calls in a row could not reach the model \(MODEL_TRANSPORT_ERROR: fetch failed\)/u);
  const refused = availabilityWatch();
  refused.see(call("failed", "MODEL_BILLING_QUOTA_EXHAUSTED"));
  assert.match(refused.reason, /MODEL_BILLING_QUOTA_EXHAUSTED/u, "a spent quota waited for an outage streak");
});

test("preflight asks each routed reasoning model once, at the standard tier, and names those that did not answer", async () => {
  const integrations = {
    encounter: { kind: "ai.reasoning", provider: "openai", config: { model: "m1", deferredServiceTier: "flex" } },
    gate: { kind: "ai.reasoning", provider: "openai", config: { model: "m1" } },
    body: { kind: "ai.reasoning", provider: "cloudflare", config: { model: "m2" } },
    meaning: { kind: "ai.embedding", provider: "cloudflare", config: { model: "e" } },
  };
  assert.deepEqual(reasoningModels(integrations).map((item) => item.label), ["openai:m1", "cloudflare:m2"]);
  const asked = [];
  const select = (integration) => ({ async invoke(request) {
    asked.push({ model: integration.config.model, tier: integration.config.deferredServiceTier ?? null, id: request.clientRequestId });
    if (integration.provider === "cloudflare") { const error = new Error("fetch failed"); error.code = "MODEL_TRANSPORT_ERROR"; throw error; }
    return { output: { ok: true } };
  } });
  const failed = await preflightModels({ integrations, select });
  assert.deepEqual(failed, [{ label: "cloudflare:m2", error: "MODEL_TRANSPORT_ERROR: fetch failed" }]);
  assert.equal(asked.length, 2);
  assert.ok(asked.every((item) => item.tier === null), "preflight waited on a deferred tier");
});
