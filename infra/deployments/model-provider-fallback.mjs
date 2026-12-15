// Role in Fibre: Deployment composition (model-provider-fallback.mjs / deployment) for model provider fallback tracking (recordModelProviderFallback, clearModelProviderFallback, activeModelProviderFallbackChecks, distressModerationHealthCheck).
// Shared runtime status log & health tracker when any primary AI provider fails over to a secondary model (moderation, reasoning, or image generation).

const FALLBACK_HELD_MS = 15 * 60_000;
const activeFallbacks = new Map();

function boundedDetail(value) {
  const text = String(value ?? "primary model unavailable");
  return text.length <= 512 ? text : `${text.slice(0, 511)}…`;
}

function fallbackKey(service, port) {
  return `${service}::${port}`;
}

// Records a runtime primary -> secondary model fallback so structured status logs,
// Admin infra health, and the public status page reflect backup-model operation.
export function recordModelProviderFallback({
  service,
  port,
  primary,
  secondary,
  errorCode = "MODEL_PROVIDER_UNAVAILABLE",
  detail = "primary model unavailable; using secondary fallback",
  now = Date.now(),
  log = console.warn,
}) {
  const observedAt = new Date(now).toISOString();
  const cleanDetail = boundedDetail(detail);
  const entry = Object.freeze({
    at: now,
    check: Object.freeze({
      kind: "model_provider",
      resource: `${primary} -> ${secondary}`,
      provider: String(primary).split(/[\s/]/u)[0] || "unknown",
      service,
      ports: Object.freeze([port]),
      level: "elevated",
      fallbackActive: true,
      primary: String(primary),
      secondary: String(secondary),
      observedAt,
      error: Object.freeze({ code: String(errorCode), detail: cleanDetail }),
    }),
  });
  activeFallbacks.set(fallbackKey(service, port), entry);
  if (typeof log === "function") {
    log(JSON.stringify({
      event: "model-provider-fallback",
      service,
      port,
      primary: String(primary),
      secondary: String(secondary),
      errorCode: String(errorCode),
      detail: cleanDetail,
      observedAt,
    }));
  }
  return entry.check;
}

export function clearModelProviderFallback({ service, port }) {
  activeFallbacks.delete(fallbackKey(service, port));
}

export function resetModelProviderFallbacks() {
  activeFallbacks.clear();
}

export function activeModelProviderFallbackChecks(service, { now = Date.now() } = {}) {
  const checks = [];
  for (const [key, entry] of activeFallbacks.entries()) {
    if (now - entry.at >= FALLBACK_HELD_MS) {
      activeFallbacks.delete(key);
      continue;
    }
    if (entry.check.service === service) checks.push(entry.check);
  }
  return Object.freeze(checks);
}

// Provider-agnostic health check for any primary -> secondary moderation route
// selected from the deployment manifest (`selectModerationRoute`).
export function moderationProviderHealthCheck({
  service = "thread-presentation",
  port = "moderation",
  primary = null,
  secondary = null,
  now = Date.now(),
} = {}) {
  const active = activeModelProviderFallbackChecks(service, { now }).find((check) => check.ports?.includes(port));
  if (active) return active;
  const observedAt = new Date(now).toISOString();
  if (primary === null) {
    return Object.freeze({
      kind: "model_provider",
      resource: `${service} ${port}`,
      provider: "none",
      service,
      ports: Object.freeze([port]),
      level: "elevated",
      fallbackActive: false,
      primary: null,
      secondary: null,
      observedAt,
      error: Object.freeze({
        code: "MODEL_PROVIDER_UNAVAILABLE",
        detail: "No AI moderation provider configured; Layer 1 regex remains active.",
      }),
    });
  }
  const primaryLabel = `${primary.provider} ${primary.modelId}`;
  const secondaryLabel = secondary ? `${secondary.provider} ${secondary.modelId}` : null;
  if (primary.configured === true) {
    return Object.freeze({
      kind: "model_provider",
      resource: primaryLabel,
      provider: primary.provider,
      service,
      ports: Object.freeze([port]),
      level: "normal",
      fallbackActive: false,
      primary: primaryLabel,
      secondary: secondary?.configured ? secondaryLabel : null,
      observedAt,
    });
  }
  if (secondary?.configured === true) {
    return Object.freeze({
      kind: "model_provider",
      resource: `${primaryLabel} -> ${secondaryLabel}`,
      provider: primary.provider,
      service,
      ports: Object.freeze([port]),
      level: "elevated",
      fallbackActive: true,
      primary: primaryLabel,
      secondary: secondaryLabel,
      observedAt,
      error: Object.freeze({
        code: "MODEL_AUTHENTICATION_ERROR",
        detail: `Primary moderation provider (${primaryLabel}) is unavailable; using secondary (${secondaryLabel}).`,
      }),
    });
  }
  return Object.freeze({
    kind: "model_provider",
    resource: primaryLabel,
    provider: primary.provider,
    service,
    ports: Object.freeze([port]),
    level: "elevated",
    fallbackActive: false,
    primary: primaryLabel,
    secondary: secondaryLabel,
    observedAt,
    error: Object.freeze({
      code: "MODEL_PROVIDER_UNAVAILABLE",
      detail: "Configured AI moderation providers are unavailable; Layer 1 regex remains active.",
    }),
  });
}
