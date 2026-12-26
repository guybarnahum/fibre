// Role in Fibre: a rehearsal lives only while its models answer. Before the
// run, one tiny call to each reasoning model it routes to; during the run, a
// watch on every model call that stops the World when the models are gone
// (the network down, the key refused, the quota spent), so a rehearsal never
// runs on through failed calls and reports a life that did not happen.

// Errors that say the model cannot be reached, as opposed to one bad answer.
export const UNAVAILABLE = new Set(["MODEL_TRANSPORT_ERROR", "MODEL_UNAVAILABLE", "MODEL_TIMEOUT", "MODEL_RETRY_EXHAUSTED",
  "MODEL_AUTHENTICATION_ERROR", "MODEL_PERMISSION_ERROR", "MODEL_BILLING_QUOTA_EXHAUSTED"]);
// Of those, the ones that will not pass on their own.
export const REFUSED = new Set(["MODEL_AUTHENTICATION_ERROR", "MODEL_PERMISSION_ERROR", "MODEL_BILLING_QUOTA_EXHAUSTED"]);
// A blip is retried by the World; this many unreachable calls in a row, with
// none answered between, is an outage.
export const OUTAGE_STREAK = 8;

export function availabilityWatch({ streak: limit = OUTAGE_STREAK } = {}) {
  let streak = 0, reason = null;
  return Object.freeze({
    see(call) {
      if (call?.event !== "model-call" || reason !== null) return;
      if (call.outcome === "completed") { streak = 0; return; }
      if (call.outcome !== "failed" || !UNAVAILABLE.has(call.errorCode)) return;
      streak += 1;
      if (REFUSED.has(call.errorCode)) reason = `${call.errorCode}: ${call.error ?? ""}`.trim();
      else if (streak >= limit) reason = `${streak} model calls in a row could not reach the model (${call.errorCode}: ${call.error ?? ""})`;
    },
    get reason() { return reason; },
  });
}

// Each reasoning model the rehearsal routes to, once, by provider and model.
export function reasoningModels(integrations) {
  const seen = new Map();
  for (const [port, integration] of Object.entries(integrations ?? {})) {
    if (integration?.kind !== "ai.reasoning" || !integration.config?.model) continue;
    const label = `${integration.provider}:${integration.config.model}`;
    if (!seen.has(label)) seen.set(label, { label, port, integration });
  }
  return [...seen.values()];
}

const PING = Object.freeze({
  systemPrompt: "Fibre rehearsal preflight. Answer ok: true.",
  input: { preflight: true },
  responseSchema: { type: "object", additionalProperties: false, required: ["ok"], properties: { ok: { type: "boolean" } } },
  promptRef: "fibre.rehearsal-preflight@1",
  latency: "live",
});

// The models that did not answer one tiny call, with why ([] when all did).
// Asked at the standard tier, so a deferred tier does not make it wait.
export async function preflightModels({ integrations, select, environment = process.env, at = Date.now() }) {
  const failed = [];
  await Promise.all(reasoningModels(integrations).map(async ({ label, integration }) => {
    const { deferredServiceTier: _deferred, ...config } = integration.config;
    try {
      const adapter = select({ ...integration, config: { ...config, maxOutputTokens: 2000 } }, { environment });
      const answer = await adapter.invoke({ ...PING, clientRequestId: `rehearsal-preflight_${at.toString(16)}${label.length}` });
      if (answer?.output?.ok !== true) failed.push({ label, error: "answered, but not as asked" });
    } catch (error) {
      failed.push({ label, error: `${error?.code ?? error?.name ?? "error"}: ${String(error?.message ?? error).slice(0, 200)}` });
    }
  }));
  return failed;
}
