// Role in Fibre: Reasoning model integration adapter for anthropic (createAnthropicModelAdapter).
// Connects Fibre cognition prompts to Anthropic Messages API with structured JSON output,
// ephemeral prompt caching, SSE streaming, retry policy, and circuit breaker.
import { GuardianModelError } from "../guardian-model-adapter.mjs";
import { streamSseJson } from "./sse.mjs";
import {
  assertId,
  assertNonEmpty,
  assertPlainObject,
  canonicalJson,
  sha256,
} from "../persistence-common.mjs";
import {
  attachRetryGuidance,
  createProviderCircuit,
  httpRetryGuidance,
  isClearlyTransientTransportError,
  retryDelayFor,
} from "./retry-policy.mjs";

const ANTHROPIC_URL = "https://api.anthropic.com/v1/messages";
const ANTHROPIC_VERSION = "2023-06-01";
const VALID_EFFORTS = Object.freeze(["low", "medium", "high", "max"]);
const STRIPPED_SCHEMA_KEYS = new Set([
  "minimum",
  "maximum",
  "exclusiveMinimum",
  "exclusiveMaximum",
  "minLength",
  "maxLength",
]);

const DEFAULTS = Object.freeze({
  timeoutMs: 60_000,
  maxOutputTokens: 4_000,
  retryLimit: 2,
  retryDelayMs: 2_000,
  cacheMode: "on",
});

function apiKey(environment) {
  const value = environment.ANTHROPIC_API_KEY;
  return typeof value === "string" && value.trim() !== "" ? value.trim() : null;
}

function digest(value) {
  return `sha256:${sha256(typeof value === "string" ? value : canonicalJson(value))}`;
}

function notify(observer, event) {
  if (typeof observer !== "function") return;
  try {
    observer(structuredClone(event));
  } catch {
    // Observability must never change cognition/provider behavior.
  }
}

function wait(milliseconds) {
  if (milliseconds <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

// Anthropic structured-output schemas reject numeric/length bounds and prefer
// `anyOf` over JSON Schema type arrays (`["string", "null"]`). Translate shared
// Fibre schemas without weakening Fibre's own canonical validation.
export function anthropicSchema(value) {
  if (Array.isArray(value)) return value.map(anthropicSchema);
  if (value === null || typeof value !== "object") return value;
  const result = {};
  for (const [key, item] of Object.entries(value)) {
    if (STRIPPED_SCHEMA_KEYS.has(key)) continue;
    if (key === "type" && Array.isArray(item)) {
      const rest = Object.fromEntries(
        Object.entries(value)
          .filter(([k]) => k !== "type" && !STRIPPED_SCHEMA_KEYS.has(k))
          .map(([k, v]) => [k, anthropicSchema(v)]),
      );
      return {
        anyOf: item.map((t) => (t === "null" ? { type: "null" } : { type: t, ...rest })),
      };
    }
    result[key] = anthropicSchema(item);
  }
  return result;
}

function extractText(body) {
  const blocks = body?.content;
  if (!Array.isArray(blocks)) return "";
  return blocks
    .filter((block) => block?.type === "text" && typeof block.text === "string")
    .map((block) => block.text)
    .join("\n")
    .trim();
}

function usageOf(raw, previous = {}) {
  const uncachedInput = Number(raw?.input_tokens ?? 0);
  const cacheRead = Number(raw?.cache_read_input_tokens ?? 0);
  const cacheCreation = Number(raw?.cache_creation_input_tokens ?? 0);
  const hasInput = raw?.input_tokens !== undefined
    || raw?.cache_read_input_tokens !== undefined
    || raw?.cache_creation_input_tokens !== undefined;
  const inputTokens = hasInput ? uncachedInput + cacheRead + cacheCreation : Number(previous.inputTokens ?? 0);
  const cachedInputTokens = raw?.cache_read_input_tokens !== undefined
    ? cacheRead
    : Number(previous.cachedInputTokens ?? 0);
  const outputTokens = raw?.output_tokens !== undefined
    ? Number(raw.output_tokens)
    : Number(previous.outputTokens ?? 0);
  return {
    inputTokens,
    cachedInputTokens,
    outputTokens,
    totalTokens: inputTokens + outputTokens,
  };
}

function incomplete(stopReason, usage) {
  const reason = String(stopReason ?? "unknown");
  const cutOff = reason === "max_tokens";
  const error = new GuardianModelError(
    cutOff
      ? `Anthropic answer was cut off at its output limit (${usage.outputTokens} output tokens)`
      : `Anthropic model stopped before answering: ${reason}`,
    {
      code: "MODEL_INCOMPLETE_RESPONSE",
      retryable: false,
      providerErrorCode: reason,
      actionHint: cutOff ? "Raise maxOutputTokens or lower reasoningEffort for this model." : undefined,
    },
  );
  error.providerUsage = usage;
  return error;
}

function parseOutput(text) {
  assertNonEmpty("Anthropic model output", text);
  try {
    const value = JSON.parse(text);
    assertPlainObject("Anthropic model output", value);
    return value;
  } catch (error) {
    throw new GuardianModelError(`Anthropic model returned unparseable structured output: ${error.message}`, {
      code: "UNPARSEABLE_MODEL_OUTPUT",
      cause: error,
      retryable: false,
    });
  }
}

function classifyHttpFailure(response, body) {
  const status = Number(response.status);
  const message = body?.error?.message ?? `HTTP ${status}`;
  const providerErrorCode = body?.error?.type ?? null;
  const guidance = httpRetryGuidance(response);
  if (status === 401) {
    return new GuardianModelError(`Anthropic API authentication failed: ${message}`, {
      code: "MODEL_AUTHENTICATION_ERROR",
      retryable: false,
      httpStatus: status,
      providerErrorCode,
      actionHint: "Check ANTHROPIC_API_KEY.",
    });
  }
  if (status === 403) {
    return new GuardianModelError(`Anthropic API permission denied: ${message}`, {
      code: "MODEL_PERMISSION_ERROR",
      retryable: false,
      httpStatus: status,
      providerErrorCode,
    });
  }
  if (/credit balance|billing|insufficient.*quota|quota.*exceeded/iu.test(message)) {
    return new GuardianModelError(`Anthropic API billing or quota exhausted: ${message}`, {
      code: "MODEL_BILLING_QUOTA_EXHAUSTED",
      retryable: false,
      httpStatus: status,
      providerErrorCode,
      actionHint: "Check Anthropic API billing credits.",
    });
  }
  if ([400, 404, 405, 422].includes(status)) {
    return new GuardianModelError(`Anthropic API request or model configuration is invalid: ${message}`, {
      code: "MODEL_REQUEST_CONFIGURATION_ERROR",
      retryable: false,
      httpStatus: status,
      providerErrorCode,
    });
  }
  return attachRetryGuidance(
    new GuardianModelError(`Anthropic model endpoint failed: ${message}`, {
      code: "MODEL_HTTP_ERROR",
      retryable: guidance.retryable,
      httpStatus: status,
      providerErrorCode,
    }),
    guidance,
  );
}

function normalizeError(error) {
  if (error instanceof GuardianModelError) return error;
  return new GuardianModelError(`Anthropic model request failed: ${error?.message ?? String(error)}`, {
    code: error?.name === "AbortError" ? "MODEL_TIMEOUT" : "MODEL_TRANSPORT_ERROR",
    cause: error instanceof Error ? error : undefined,
    retryable: isClearlyTransientTransportError(error),
  });
}

function systemBlock(systemPrompt, cacheMode) {
  if (cacheMode === "off") return systemPrompt;
  return [{ type: "text", text: systemPrompt, cache_control: { type: "ephemeral" } }];
}

export function createAnthropicModelAdapter({
  environment = process.env,
  modelId,
  timeoutMs = DEFAULTS.timeoutMs,
  maxOutputTokens = DEFAULTS.maxOutputTokens,
  retryLimit = DEFAULTS.retryLimit,
  retryDelayMs = DEFAULTS.retryDelayMs,
  reasoningEffort = null,
  temperature = null,
  topP = null,
  cacheMode = DEFAULTS.cacheMode,
  fetchImpl = globalThis.fetch,
  observer = null,
  now = Date.now,
} = {}) {
  const key = apiKey(environment);
  if (key === null) {
    throw new GuardianModelError("Anthropic model runtime requires ANTHROPIC_API_KEY", {
      code: "MODEL_UNAVAILABLE",
      retryable: false,
      actionHint: "Set ANTHROPIC_API_KEY in the environment or local .env file.",
    });
  }
  assertId("Anthropic modelId", modelId);
  if (typeof fetchImpl !== "function") throw new TypeError("Anthropic model fetchImpl must be a function");
  if (reasoningEffort !== null && !VALID_EFFORTS.includes(reasoningEffort)) {
    throw new TypeError(`Anthropic reasoningEffort must be one of ${VALID_EFFORTS.join(", ")}`);
  }
  if (temperature !== null && (!Number.isFinite(temperature) || temperature < 0 || temperature > 1)) {
    throw new TypeError("Anthropic temperature must be between 0 and 1");
  }
  if (topP !== null && (!Number.isFinite(topP) || topP < 0 || topP > 1)) {
    throw new TypeError("Anthropic topP must be between 0 and 1");
  }
  if (!["on", "off"].includes(cacheMode)) {
    throw new TypeError("Anthropic cacheMode must be on or off");
  }

  const configuration = Object.freeze({
    transport: "anthropic-messages",
    endpoint: ANTHROPIC_URL,
    maxOutputTokens,
    retryLimit,
    retryDelayMs,
    structuredOutput: "json_schema",
    cacheMode,
    ...(reasoningEffort === null ? {} : { reasoningEffort }),
    ...(temperature === null ? {} : { temperature }),
    ...(topP === null ? {} : { topP }),
  });
  const expressionConfiguration = Object.freeze({
    transport: "anthropic-messages-stream",
    endpoint: ANTHROPIC_URL,
    maxOutputTokens,
    cacheMode,
    ...(reasoningEffort === null ? {} : { reasoningEffort }),
    ...(temperature === null ? {} : { temperature }),
    ...(topP === null ? {} : { topP }),
  });
  const circuit = createProviderCircuit({ now });

  const requestHeaders = (accept = "application/json") => ({
    "content-type": "application/json",
    accept,
    "x-api-key": key,
    "anthropic-version": ANTHROPIC_VERSION,
  });

  const baseBody = (systemPrompt, input) => ({
    model: modelId,
    max_tokens: maxOutputTokens,
    system: systemBlock(systemPrompt, cacheMode),
    messages: [{ role: "user", content: JSON.stringify(input) }],
    ...(temperature === null ? {} : { temperature }),
    ...(topP === null ? {} : { top_p: topP }),
  });

  return Object.freeze({
    provider: "anthropic",
    modelId,
    configuration,

    async *streamExpression({ systemPrompt, input, clientRequestId, signal = null }) {
      assertNonEmpty("expression systemPrompt", systemPrompt);
      assertPlainObject("expression input", input);
      assertId("expression clientRequestId", clientRequestId);
      if (signal !== null && typeof signal?.addEventListener !== "function") {
        throw new TypeError("expression signal must be an AbortSignal");
      }
      circuit.check();
      if (signal?.aborted) return;

      const controller = new AbortController();
      const onAbort = () => controller.abort(signal?.reason);
      signal?.addEventListener("abort", onAbort, { once: true });
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      let completed = false;
      let usage = { inputTokens: 0, cachedInputTokens: 0, outputTokens: 0, totalTokens: 0 };
      let resolvedModelId = modelId;
      let providerRequestId = null;
      let stopReason = null;

      try {
        let response;
        try {
          response = await fetchImpl(ANTHROPIC_URL, {
            method: "POST",
            headers: requestHeaders("text/event-stream"),
            body: JSON.stringify({
              ...baseBody(systemPrompt, input),
              ...(reasoningEffort === null ? {} : { output_config: { effort: reasoningEffort } }),
              stream: true,
            }),
            signal: controller.signal,
          });
        } catch (error) {
          if (signal?.aborted) return;
          throw normalizeError(error);
        }

        if (!response.ok) {
          const body = await response.json().catch(() => null);
          throw classifyHttpFailure(response, body);
        }

        providerRequestId = response.headers?.get?.("request-id")
          ?? response.headers?.get?.("x-request-id")
          ?? null;

        for await (const chunk of streamSseJson(response.body)) {
          if (signal?.aborted) return;
          if (chunk?.type === "message_start") {
            if (typeof chunk.message?.model === "string" && chunk.message.model.trim() !== "") {
              resolvedModelId = chunk.message.model;
            }
            if (providerRequestId === null && typeof chunk.message?.id === "string") {
              providerRequestId = chunk.message.id;
            }
            if (chunk.message?.usage) usage = usageOf(chunk.message.usage, usage);
          } else if (chunk?.type === "content_block_delta"
            && chunk.delta?.type === "text_delta"
            && typeof chunk.delta.text === "string"
            && chunk.delta.text !== "") {
            yield Object.freeze({ type: "expression_delta", text: chunk.delta.text });
          } else if (chunk?.type === "message_delta") {
            if (chunk.delta?.stop_reason) stopReason = chunk.delta.stop_reason;
            if (chunk.usage) usage = usageOf(chunk.usage, usage);
          } else if (chunk?.type === "error") {
            throw new GuardianModelError(`Anthropic expression stream error: ${chunk.error?.message ?? "error"}`, {
              code: "MODEL_HTTP_ERROR",
              retryable: chunk.error?.type === "overloaded_error" || chunk.error?.type === "rate_limit_error",
              providerErrorCode: chunk.error?.type ?? null,
            });
          } else if (chunk?.type === "message_stop") {
            if (stopReason !== null && stopReason !== "end_turn") throw incomplete(stopReason, usage);
            const provenance = Object.freeze({
              provider: "anthropic",
              transport: "anthropic-messages-stream",
              modelId: resolvedModelId,
              providerRequestId,
              configuration: { ...expressionConfiguration },
              usage: { ...usage },
            });
            completed = true;
            yield Object.freeze({ type: "expression_complete", provenance });
          }
        }

        if (!completed && !signal?.aborted) {
          throw new GuardianModelError("Anthropic expression stream ended before completion", {
            code: "MODEL_STREAM_INCOMPLETE",
            retryable: false,
          });
        }
      } catch (error) {
        if (signal?.aborted) return;
        throw normalizeError(error);
      } finally {
        clearTimeout(timer);
        signal?.removeEventListener?.("abort", onAbort);
      }
    },

    async invoke({ systemPrompt, input, responseSchema, clientRequestId }) {
      assertNonEmpty("model systemPrompt", systemPrompt);
      assertPlainObject("model input", input);
      assertPlainObject("model responseSchema", responseSchema);
      assertId("model clientRequestId", clientRequestId);
      circuit.check();

      const maximumAttempts = retryLimit + 1;
      const operationalRetries = [];
      for (let attempt = 1; attempt <= maximumAttempts; attempt += 1) {
        notify(observer, { type: "model_attempt", provider: "anthropic", modelId, clientRequestId, attempt, maximumAttempts });
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeoutMs);
        try {
          let response;
          let body;
          try {
            response = await fetchImpl(ANTHROPIC_URL, {
              method: "POST",
              headers: requestHeaders("application/json"),
              body: JSON.stringify({
                ...baseBody(systemPrompt, input),
                output_config: {
                  ...(reasoningEffort === null ? {} : { effort: reasoningEffort }),
                  format: { type: "json_schema", schema: anthropicSchema(responseSchema) },
                },
              }),
              signal: controller.signal,
            });
            try {
              body = await response.json();
            } catch (error) {
              const guidance = httpRetryGuidance(response);
              throw attachRetryGuidance(
                new GuardianModelError(`Anthropic model response was not JSON: ${error.message}`, {
                  code: "MODEL_PROTOCOL_ERROR",
                  cause: error,
                  retryable: guidance.retryable,
                  httpStatus: Number(response.status),
                }),
                guidance,
              );
            }
          } catch (error) {
            throw normalizeError(error);
          }

          if (!response.ok) throw classifyHttpFailure(response, body);
          const usage = usageOf(body?.usage);
          const stopReason = body?.stop_reason ?? null;
          if (stopReason !== null && stopReason !== "end_turn") throw incomplete(stopReason, usage);
          const output = parseOutput(extractText(body));
          const provenance = {
            provider: "anthropic",
            transport: "anthropic-messages",
            modelId: typeof body?.model === "string" && body.model.trim() !== "" ? body.model : modelId,
            providerRequestId: response.headers?.get?.("request-id")
              ?? response.headers?.get?.("x-request-id")
              ?? body?.id
              ?? null,
            configuration: { ...configuration },
            invocationAttempts: attempt,
            operationalRetries: structuredClone(operationalRetries),
            usage,
          };
          notify(observer, {
            type: "model_response",
            provider: "anthropic",
            modelId,
            clientRequestId,
            attempt,
            maximumAttempts,
            inputDigest: digest(input),
            promptHash: digest(systemPrompt),
            responseSchemaHash: digest(responseSchema),
            providerRequestId: provenance.providerRequestId,
            modelOutput: structuredClone(output),
            usage: structuredClone(provenance.usage),
          });
          return { output, provenance };
        } catch (error) {
          const normalized = normalizeError(error);
          const failure = {
            code: normalized.code,
            message: normalized.message,
            retryable: normalized.retryable,
            retryAfterMs: normalized.retryAfterMs ?? null,
            httpStatus: normalized.httpStatus,
            providerErrorCode: normalized.providerErrorCode,
            actionHint: normalized.actionHint,
          };
          const retrying = normalized.retryable === true && attempt < maximumAttempts;
          notify(observer, {
            type: "operational_failure",
            provider: "anthropic",
            modelId,
            clientRequestId,
            attempt,
            maximumAttempts,
            retrying,
            retryDelayMs: retrying ? retryDelayFor(normalized, retryDelayMs) : null,
            inputDigest: digest(input),
            promptHash: digest(systemPrompt),
            responseSchemaHash: digest(responseSchema),
            failure,
          });
          if (normalized.retryable === false) {
            circuit.record(normalized);
            throw normalized;
          }
          if (!retrying) throw normalized;
          operationalRetries.push({ attempt, ...failure });
          await wait(retryDelayFor(normalized, retryDelayMs));
        } finally {
          clearTimeout(timer);
        }
      }
      throw new GuardianModelError("Anthropic model retry loop exhausted unexpectedly", {
        code: "MODEL_RETRY_EXHAUSTED",
        retryable: false,
      });
    },
  });
}
