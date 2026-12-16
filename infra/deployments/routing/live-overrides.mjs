// Role in Fibre: Deployment composition (routing/live-overrides.mjs / deployment) for portable cached live provider-override reading and rehearsal parity assertions.
// Lets Workers consume Admin `/internal/provider-overrides` with a short fail-open TTL cache (zero per-request DB cost) and lets rehearsals assert or replay staging's live overrides.
import {
  emptyProviderOverrides,
  normalizeProviderOverrides,
  resolveEffectiveServiceDeployment,
} from "./provider-overrides.mjs";
import { routedReasoningIntegration } from "./integration-selection.mjs";

const DEFAULT_TTL_MS = 30_000;
const DEFAULT_TIMEOUT_MS = 1_500;
const OVERRIDES_PATH = "/internal/provider-overrides";

export function hasActiveProviderOverrides(state) {
  const normalized = normalizeProviderOverrides(state);
  return Object.keys(normalized.pausedProviders).length > 0
    || Object.keys(normalized.portOverrides).length > 0;
}

export function describeActiveProviderOverrides(state) {
  const normalized = normalizeProviderOverrides(state);
  const items = [];
  for (const [provider, entry] of Object.entries(normalized.pausedProviders)) {
    items.push(`paused:${provider}${entry.reason ? ` (${entry.reason})` : ""}`);
  }
  for (const [key, entry] of Object.entries(normalized.portOverrides)) {
    items.push(`${key} -> ${entry.integrationId}`);
  }
  return Object.freeze(items);
}

// Fail-closed guard for deploy-gate A/B rehearsals and benches: refuses to run
// against manifest defaults if staging has live /providers overrides active.
export function assertNoActiveProviderOverrides(state, { label = "rehearsal" } = {}) {
  const active = describeActiveProviderOverrides(state);
  if (active.length > 0) {
    throw new Error(
      `${label} blocked: live /providers overrides are active on staging (${active.join(", ")}). Clear them in Admin /providers or pass --provider-overrides so the run matches staging.`,
    );
  }
  return true;
}

function buildOverridesUrl(baseUrl) {
  const trimmed = String(baseUrl ?? "").trim();
  if (trimmed === "") throw new TypeError("provider overrides URL must be a non-empty string");
  const parsed = new URL(trimmed);
  if (!parsed.pathname || parsed.pathname === "/") {
    parsed.pathname = OVERRIDES_PATH;
  }
  return parsed.toString();
}

export async function fetchLiveProviderOverrides({
  binding = null,
  url = null,
  privateToken = null,
  fetchImpl = globalThis.fetch,
  timeoutMs = DEFAULT_TIMEOUT_MS,
} = {}) {
  const headers = { Accept: "application/json" };
  if (typeof privateToken === "string" && privateToken.trim() !== "") {
    headers["x-fibre-private-token"] = privateToken.trim();
  }
  const controller = typeof AbortController === "function" ? new AbortController() : null;
  const timer = controller !== null && Number.isFinite(timeoutMs) && timeoutMs > 0
    ? setTimeout(() => controller.abort(new Error(`provider overrides fetch timed out after ${timeoutMs}ms`)), timeoutMs)
    : null;
  try {
    const requestInit = {
      method: "GET",
      headers,
      ...(controller ? { signal: controller.signal } : {}),
    };
    const response = binding && typeof binding.fetch === "function"
      ? await binding.fetch(new Request(`https://admin-dashboard.internal${OVERRIDES_PATH}`, requestInit))
      : await fetchImpl(buildOverridesUrl(url), requestInit);
    if (!response.ok) {
      throw new Error(`provider overrides fetch failed with HTTP ${response.status}`);
    }
    return normalizeProviderOverrides(await response.json());
  } finally {
    if (timer !== null) clearTimeout(timer);
  }
}

// Portable env reader: supports inline JSON (tests/local), a Cloudflare service
// binding (env.ADMIN_DASHBOARD), or a cloud-agnostic HTTP URL (env.FIBRE_ADMIN_URL).
export function liveOverrideReaderFromEnv(env, {
  fetchImpl = globalThis.fetch,
  timeoutMs = DEFAULT_TIMEOUT_MS,
} = {}) {
  if (!env || typeof env !== "object") return null;
  if (typeof env.PROVIDER_OVERRIDES_JSON === "string" && env.PROVIDER_OVERRIDES_JSON.trim() !== "") {
    return async () => normalizeProviderOverrides(JSON.parse(env.PROVIDER_OVERRIDES_JSON));
  }
  const privateToken = typeof env.FIBRE_PRIVATE_TOKEN === "string" && env.FIBRE_PRIVATE_TOKEN.trim() !== ""
    ? env.FIBRE_PRIVATE_TOKEN.trim()
    : null;
  if (env.ADMIN_DASHBOARD && typeof env.ADMIN_DASHBOARD.fetch === "function" && privateToken !== null) {
    return () => fetchLiveProviderOverrides({
      binding: env.ADMIN_DASHBOARD,
      privateToken,
      timeoutMs,
    });
  }
  if (typeof env.FIBRE_ADMIN_URL === "string" && env.FIBRE_ADMIN_URL.trim() !== "" && privateToken !== null) {
    return () => fetchLiveProviderOverrides({
      url: env.FIBRE_ADMIN_URL,
      privateToken,
      fetchImpl,
      timeoutMs,
    });
  }
  return null;
}

// In-process TTL cache (30s default) that deduplicates refreshes and fails open
// to the last known snapshot (or manifest defaults) if the control plane is unreachable.
export function createLiveOverrideCache({
  readOverrides = null,
  ttlMs = DEFAULT_TTL_MS,
  now = Date.now,
  onError = null,
} = {}) {
  let cached = emptyProviderOverrides();
  let fetchedAt = -Infinity;
  let inflight = null;

  async function refresh() {
    if (typeof readOverrides !== "function") return cached;
    if (inflight !== null) return inflight;
    inflight = Promise.resolve()
      .then(() => readOverrides())
      .then((value) => {
        cached = normalizeProviderOverrides(value);
        fetchedAt = now();
        return cached;
      })
      .catch((error) => {
        onError?.(error);
        // Back off one TTL window so a control-plane outage never stalls requests.
        fetchedAt = now();
        return cached;
      })
      .finally(() => {
        inflight = null;
      });
    return inflight;
  }

  return Object.freeze({
    peek() {
      return cached;
    },
    async get({ force = false } = {}) {
      if (typeof readOverrides !== "function") return cached;
      if (!force && now() - fetchedAt < ttlMs) return cached;
      return refresh();
    },
    invalidate() {
      fetchedAt = -Infinity;
    },
  });
}

// Loads a live override snapshot for Node CLI rehearsals / deploy-gate checks
// from either an HTTP(S) Admin URL or a local JSON file path.
export async function loadProviderOverridesSource(source, {
  privateToken = null,
  fetchImpl = globalThis.fetch,
  readFileImpl = null,
  timeoutMs = 5_000,
} = {}) {
  const target = String(source ?? "").trim();
  if (target === "") throw new TypeError("provider overrides source must be a non-empty URL or file path");
  if (/^https?:\/\//iu.test(target)) {
    return fetchLiveProviderOverrides({
      url: target,
      privateToken,
      fetchImpl,
      timeoutMs,
    });
  }
  if (typeof readFileImpl !== "function") {
    throw new TypeError("readFileImpl is required to load provider overrides from a file path");
  }
  return normalizeProviderOverrides(JSON.parse(await readFileImpl(target, "utf8")));
}

export function effectiveServiceIntegrations({
  manifest,
  serviceId,
  overrideState = null,
  certifications,
  promptVersion,
}) {
  return resolveEffectiveServiceDeployment(manifest, serviceId, overrideState, {
    ...(certifications ? { certifications } : {}),
    ...(promptVersion ? { promptVersion } : {}),
  });
}

// Wraps `routedReasoningIntegration` with a TTL-cached live override snapshot so
// long-lived Durable Objects pick up certified Admin /providers switches and
// vendor pauses within 30s without redeploying or rebuilding adapters when unchanged.
export function liveRoutedReasoningIntegration({
  manifest,
  serviceId = "world-kernel",
  port,
  cache = null,
  lazy = false,
  environment = process.env,
  certifications,
  promptVersion,
  transformIntegration = null,
  ...options
}) {
  let activeStamp = Symbol("uninitialized");
  let activeAdapter = null;

  const adapterForState = (overrideState) => {
    const stamp = overrideState?.updatedAt ?? null;
    if (activeAdapter !== null && activeStamp === stamp) return activeAdapter;
    const effective = effectiveServiceIntegrations({
      manifest,
      serviceId,
      overrideState,
      certifications,
      promptVersion,
    });
    const integrations = typeof transformIntegration === "function"
      ? Object.freeze(Object.fromEntries(Object.entries(effective.integrations).map(([key, entry]) => [
        key,
        entry?.kind === "ai.reasoning" ? transformIntegration(entry, key) : entry,
      ])))
      : effective.integrations;
    activeAdapter = routedReasoningIntegration(integrations, port, {
      lazy,
      service: serviceId,
      environment,
      ...(certifications ? { certifications } : {}),
      ...(promptVersion ? { promptVersion } : {}),
      ...options,
    });
    activeStamp = stamp;
    return activeAdapter;
  };

  const initial = adapterForState(cache ? cache.peek() : null);

  return Object.freeze({
    provider: initial.provider,
    modelId: initial.modelId,
    configuration: initial.configuration,
    async invoke(request) {
      const overrides = cache ? await cache.get() : null;
      return adapterForState(overrides).invoke(request);
    },
    async *streamExpression(request) {
      const overrides = cache ? await cache.get() : null;
      for await (const event of adapterForState(overrides).streamExpression(request)) {
        yield event;
      }
    },
  });
}
