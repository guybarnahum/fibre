// Role in Fibre: Deployment composition (provider-routing.mjs / deployment) for unified portable AI provider registry and generic primary-to-secondary fallback execution.
// Gives every AI integration kind (reasoning, image, embedding, moderation) one runtime-agnostic registry and failover path across Cloudflare, AWS, and local Node.
import {
  clearModelProviderFallback,
  recordModelProviderFallback,
} from "./model-provider-fallback.mjs";

const AVAILABILITY_FALLBACK_CODES = new Set([
  "MODEL_BILLING_QUOTA_EXHAUSTED",
  "MODEL_RATE_LIMITED",
  "MODEL_TIMEOUT",
  "MODEL_TRANSPORT_ERROR",
  "MODEL_PROVIDER_UNAVAILABLE",
  "MODERATION_TIMEOUT",
  "MODERATION_TRANSPORT_ERROR",
  "MODERATION_PROVIDER_UNAVAILABLE",
]);

function nonEmpty(name, value) {
  if (typeof value !== "string" || value.trim() === "") {
    throw new TypeError(`${name} must be a non-empty string`);
  }
  return value.trim();
}

// Provider fallback triggers ONLY on provider-availability errors (quota, 429, 5xx,
// timeout, transport/outage) — never on request, schema, configuration, or validation errors.
export function isProviderAvailabilityError(error) {
  const code = typeof error?.code === "string" ? error.code : null;
  if (code !== null && AVAILABILITY_FALLBACK_CODES.has(code)) return true;
  const status = Number.isInteger(error?.httpStatus)
    ? error.httpStatus
    : Number.isInteger(error?.status)
      ? error.status
      : null;
  if (code === "MODEL_HTTP_ERROR" || code === "MODERATION_HTTP_ERROR" || code === null) {
    return status === 429 || (status !== null && status >= 500 && status < 600);
  }
  return false;
}

function normalizeDefinitions(definitions = {}) {
  if (!definitions || typeof definitions !== "object" || Array.isArray(definitions)) {
    throw new TypeError("provider registry definitions must be an object");
  }
  const byKind = new Map();
  for (const [kind, providers] of Object.entries(definitions)) {
    const normalizedKind = nonEmpty("provider registry kind", kind);
    if (!providers || typeof providers !== "object" || Array.isArray(providers)) {
      throw new TypeError(`provider registry entries for ${normalizedKind} must be an object`);
    }
    const entries = new Map();
    for (const [provider, factory] of Object.entries(providers)) {
      const normalizedProvider = nonEmpty(`provider registry ${normalizedKind} provider`, provider);
      if (typeof factory !== "function") {
        throw new TypeError(`provider registry factory for ${normalizedKind}/${normalizedProvider} must be a function`);
      }
      entries.set(normalizedProvider, factory);
    }
    byKind.set(normalizedKind, entries);
  }
  return byKind;
}

// Uniform, immutable (kind, provider) -> factory registry across all AI kinds.
// Callers can plug in new cloud vendors (e.g., AWS Bedrock, Anthropic) or test
// doubles via `.extend(...)` without modifying core selection code.
export function createProviderRegistry(definitions = {}) {
  const byKind = normalizeDefinitions(definitions);

  function factoryFor(kind, provider) {
    const normalizedKind = nonEmpty("integration kind", kind);
    const normalizedProvider = nonEmpty("integration provider", provider);
    const entries = byKind.get(normalizedKind);
    if (!entries) return null;
    return entries.get(normalizedProvider) ?? null;
  }

  function snapshotDefinitions() {
    const plain = {};
    for (const [kind, entries] of byKind.entries()) {
      plain[kind] = Object.fromEntries(entries.entries());
    }
    return plain;
  }

  return Object.freeze({
    has(kind, provider) {
      return factoryFor(kind, provider) !== null;
    },
    list(kind = null) {
      if (kind !== null) {
        const entries = byKind.get(nonEmpty("integration kind", kind));
        return Object.freeze(entries ? [...entries.keys()] : []);
      }
      const summary = {};
      for (const [entryKind, entries] of byKind.entries()) {
        summary[entryKind] = Object.freeze([...entries.keys()]);
      }
      return Object.freeze(summary);
    },
    resolve(integration, context = {}) {
      if (!integration || typeof integration !== "object" || Array.isArray(integration)) {
        throw new TypeError("integration selection must be an object");
      }
      const kind = nonEmpty("integration.kind", integration.kind);
      const provider = nonEmpty("integration.provider", integration.provider);
      const factory = factoryFor(kind, provider);
      if (factory === null) {
        throw new TypeError(`unsupported ${kind} integration provider ${provider}`);
      }
      return factory(integration, context);
    },
    extend(overrides = {}) {
      const merged = snapshotDefinitions();
      const extra = normalizeDefinitions(overrides);
      for (const [kind, entries] of extra.entries()) {
        merged[kind] = { ...(merged[kind] ?? {}), ...Object.fromEntries(entries.entries()) };
      }
      return createProviderRegistry(merged);
    },
  });
}

// One shared primary -> secondary failover runner for all AI provider kinds.
// Records fallback activation and recovery into model-provider-fallback.mjs so
// Status Page and Admin uniformly surface backup-provider posture.
export function createFallbackExecutor({
  service = "world-kernel",
  port = "provider",
  primaryLabel = "primary",
  secondaryLabel = "secondary",
  shouldFallback = isProviderAvailabilityError,
  isPrimaryPaused = () => false,
  log = console.warn,
  onFallback = null,
  onPrimaryRecovered = null,
} = {}) {
  const pausedError = () => Object.assign(
    new Error(`primary provider ${primaryLabel} paused by operator; routing to ${secondaryLabel}`),
    { code: "PROVIDER_PAUSED_BY_OPERATOR" },
  );

  const noteFallback = (error) => {
    const errorCode = typeof error?.code === "string" ? error.code : "MODEL_PROVIDER_UNAVAILABLE";
    const detail = String(error?.message ?? error);
    const check = recordModelProviderFallback({
      service,
      port,
      primary: primaryLabel,
      secondary: secondaryLabel,
      errorCode,
      detail,
      log,
    });
    onFallback?.({ service, port, primary: primaryLabel, secondary: secondaryLabel, errorCode, detail, check });
  };

  const noteRecovery = () => {
    clearModelProviderFallback({ service, port });
    onPrimaryRecovered?.({ service, port, primary: primaryLabel, secondary: secondaryLabel });
  };

  return Object.freeze({
    async execute(primaryFn, secondaryFn = null) {
      if (typeof secondaryFn === "function" && isPrimaryPaused() === true) {
        const error = pausedError();
        noteFallback(error);
        return secondaryFn(error);
      }
      try {
        const result = await primaryFn();
        noteRecovery();
        return result;
      } catch (error) {
        if (typeof secondaryFn !== "function" || !shouldFallback(error)) throw error;
        noteFallback(error);
        return secondaryFn(error);
      }
    },
    async *executeStream(primaryStreamFn, secondaryStreamFn = null) {
      if (typeof secondaryStreamFn === "function" && isPrimaryPaused() === true) {
        noteFallback(pausedError());
        for await (const event of secondaryStreamFn()) {
          yield event;
        }
        return;
      }
      let emitted = false;
      try {
        for await (const event of primaryStreamFn()) {
          emitted = true;
          yield event;
        }
        noteRecovery();
        return;
      } catch (error) {
        if (emitted || typeof secondaryStreamFn !== "function" || !shouldFallback(error)) {
          throw error;
        }
        noteFallback(error);
      }
      for await (const event of secondaryStreamFn()) {
        yield event;
      }
    },
  });
}
