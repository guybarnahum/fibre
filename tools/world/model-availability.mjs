// Role in Fibre: a rehearsal lives only while its models answer. Before the
// run, one tiny call to each reasoning model it routes to; during the run, an
// outage (a laptop asleep, the network gone) is waited out, each call asked
// again until the models answer, and a watch on every model call stops the
// World when they are truly gone (the key refused, the quota spent, an
// outage past its limit), so a rehearsal never runs on through failed calls
// and reports a life that did not happen.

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

// A laptop that sleeps takes the network with it: a rehearsal waits the outage
// out instead of ending. A call that could not reach its model (not one the
// provider refused) is asked again after a pause that grows to a few minutes,
// until the network is back or `maxWaitMs` has passed; the World never sees
// the gap, and its simulated clock does not move while it waits.
const WAITABLE = new Set([...UNAVAILABLE].filter((code) => !REFUSED.has(code)));
const NETWORK = /fetch failed|ENOTFOUND|ECONNRESET|ECONNREFUSED|ETIMEDOUT|EAI_AGAIN|ENETUNREACH|socket hang up|network/iu;
export const OUTAGE_WAIT = Object.freeze({ firstMs: 15_000, longestMs: 5 * 60_000, maxWaitMs: 12 * 3_600_000 });

export function isOutage(error) {
  if (WAITABLE.has(error?.code)) return true;
  if (REFUSED.has(error?.code)) return false;
  return NETWORK.test(`${error?.message ?? ""} ${error?.cause?.code ?? ""} ${error?.cause?.message ?? ""}`);
}

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// One shared outage for the whole rehearsal, so the console says it once.
export function outageWaiter({ say = console.log, log = () => {}, sleep = pause, now = Date.now, wait = OUTAGE_WAIT } = {}) {
  let since = null, lastSaid = -Infinity, retries = 0;
  const stamp = (ms) => new Date(ms).toISOString().slice(11, 19);
  // After a failure: wait (growing) if it was an outage still within bounds,
  // else throw it on.
  const waited = async (error, label, delay) => {
    if (!isOutage(error)) throw error;
    since ??= now();
    if (now() - since > wait.maxWaitMs) throw error;
    retries += 1;
    if (now() - lastSaid >= 60_000) {
      lastSaid = now();
      say(`  waiting for the models since ${stamp(since)} UTC (${error?.code ?? "network"}: ${String(error?.message ?? error).slice(0, 80)}); ${label} will be asked again`);
      log({ event: "model-outage-wait", since: new Date(since).toISOString(), code: error?.code ?? null, retries });
    }
    await sleep(delay);
    return Math.min(wait.longestMs, delay * 2);
  };
  const recovered = () => {
    if (since === null) return;
    say(`  models reachable again after ${Math.round((now() - since) / 60_000)} min (${retries} retries); the rehearsal goes on`);
    log({ event: "model-outage-ended", since: new Date(since).toISOString(), retries });
    since = null; retries = 0;
  };
  return Object.freeze({
    waited, recovered,
    // Run one call; on an outage, wait and run it again.
    async through(call, label) {
      let delay = wait.firstMs;
      for (;;) {
        try {
          const result = await call();
          recovered();
          return result;
        } catch (error) {
          delay = await waited(error, label, delay);
        }
      }
    },
    get waiting() { return since !== null; },
  });
}

// An adapter that waits outages out: invoke and embed calls are asked again;
// a streamed turn is asked again only if nothing of it had arrived.
export function waitingThroughOutages(adapter, waiter, label = "a model") {
  return Object.freeze({
    ...adapter,
    ...(typeof adapter.invoke !== "function" ? {} : { invoke: (request) => waiter.through(() => adapter.invoke(request), label) }),
    ...(typeof adapter.embed !== "function" ? {} : { embed: (...args) => waiter.through(() => adapter.embed(...args), label) }),
    ...(typeof adapter.streamExpression !== "function" ? {} : {
      async *streamExpression(request) {
        let delay = OUTAGE_WAIT.firstMs;
        for (;;) {
          let started = false;
          try {
            for await (const event of adapter.streamExpression(request)) { started = true; yield event; }
            waiter.recovered();
            return;
          } catch (error) {
            if (started) throw error;
            delay = await waiter.waited(error, label, delay);
          }
        }
      },
    }),
  });
}
