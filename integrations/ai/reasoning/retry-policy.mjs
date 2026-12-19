// Role in Fibre: Reasoning model integration adapter for retry policy (parseRetryAfterMs, httpRetryGuidance, isClearlyTransientTransportError, shouldOpenProviderCircuit).
// Connects Fibre cognition prompts to replaceable LLM providers with caching and retry.
const TRANSIENT_HTTP_STATUSES = new Set([408, 425, 429, 500, 502, 503, 504, 529]);
const TRANSIENT_TRANSPORT_CODES = new Set([
  "ECONNRESET",
  "ETIMEDOUT",
  "EAI_AGAIN",
  "ENETRESET",
  "EPIPE",
]);
const PROVIDER_CIRCUIT_ERROR_CODES = new Set([
  "MODEL_AUTHENTICATION_ERROR",
  "MODEL_PERMISSION_ERROR",
  "MODEL_BILLING_QUOTA_EXHAUSTED",
]);

export function parseRetryAfterMs(response, now = Date.now()) {
  const raw = response?.headers?.get?.("retry-after");
  if (typeof raw !== "string" || raw.trim() === "") return null;
  const value = raw.trim();
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) return Math.round(seconds * 1000);
  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp)) return null;
  return Math.max(0, timestamp - now);
}

export function httpRetryGuidance(response) {
  const status = Number(response?.status);
  const retryAfterMs = parseRetryAfterMs(response);
  return {
    retryable: retryAfterMs !== null || TRANSIENT_HTTP_STATUSES.has(status),
    retryAfterMs,
  };
}

export function isClearlyTransientTransportError(error) {
  if (error?.name === "AbortError") return true;
  const code = error?.code ?? error?.cause?.code ?? null;
  return typeof code === "string" && TRANSIENT_TRANSPORT_CODES.has(code);
}

export function shouldOpenProviderCircuit(error) {
  return PROVIDER_CIRCUIT_ERROR_CODES.has(error?.code);
}

export function attachRetryGuidance(error, { retryAfterMs = null } = {}) {
  if (retryAfterMs !== null) error.retryAfterMs = retryAfterMs;
  return error;
}

export function retryDelayFor(error, fallbackMs) {
  const providerDelay = Number(error?.retryAfterMs);
  if (Number.isFinite(providerDelay) && providerDelay >= 0) return Math.max(fallbackMs, providerDelay);
  return fallbackMs;
}

// A provider-wide failure (billing, credentials, access) stops further calls
// for a while instead of sending requests that will fail the same way, then
// lets the next call try again: a long-lived World process resumes on its
// own once the operator has fixed the account.
const PROVIDER_CIRCUIT_OPEN_MS = 10 * 60_000;
export function createProviderCircuit({ now = Date.now, openMs = PROVIDER_CIRCUIT_OPEN_MS } = {}) {
  let open = null;
  return Object.freeze({
    check() {
      if (open !== null && now() - open.at < openMs) throw open.error;
      open = null;
    },
    record(error) {
      if (shouldOpenProviderCircuit(error)) open = { error, at: now() };
    },
  });
}
