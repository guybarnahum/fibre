// Role in Fibre: Reasoning model integration adapter for openai (projectOpenAIStructuredOutputSchema, assertOpenAIStrictResponseSchema, assertOpenAIProjectedSchemaConstraints, createOpenAIModelAdapter).
// Connects Fibre cognition prompts to replaceable LLM providers with caching and retry.
import { recoverModelOutput } from "#integrations/ai/reasoning/output-recovery.mjs";
import { streamSseJson } from "#integrations/ai/reasoning/sse.mjs";

import { GuardianModelError } from "../guardian-model-adapter.mjs";
import {
  assertId,
  assertNonEmpty,
  assertPlainObject,
  canonicalJson,
  sha256,
} from "../persistence-common.mjs";
import {
  attachRetryGuidance,
  httpRetryGuidance,
  isClearlyTransientTransportError,
  retryDelayFor,
  createProviderCircuit,
} from "./retry-policy.mjs";

const DEFAULTS = Object.freeze({
  timeoutMs: 45_000,
  maxOutputTokens: null,
  temperature: 0,
  topP: 1,
  reasoningEffort: "none",
  retryLimit: 2,
  retryDelayMs: 2_000,
  deferredTimeoutMs: 120_000,
});

const OPENAI_PROJECTED_SCHEMA_KEYWORDS = Object.freeze(new Set([
  "uniqueItems",
]));

function apiKey(environment) {
  const value = environment.OPENAI_API_KEY ?? environment.FIBRE_GUARDIAN_OPENAI_API_KEY;
  return typeof value === "string" && value.trim() !== "" ? value.trim() : null;
}

function digest(value) {
  return `sha256:${sha256(typeof value === "string" ? value : canonicalJson(value))}`;
}

function canonicalDigest(value) {
  return `sha256:${sha256(canonicalJson(value))}`;
}

// OpenAI Structured Outputs supports a strict subset of JSON Schema. Keep Fibre's
// canonical schema intact for hashing, durable invocation identity and local
// admission, and project provider-risk surface syntax at transport. Every
// projected constraint is re-enforced locally against the canonical schema.
export function projectOpenAIStructuredOutputSchema(value) {
  if (Array.isArray(value)) return value.map(projectOpenAIStructuredOutputSchema);
  if (value === null || typeof value !== "object") return value;
  const result = {};
  for (const [key, item] of Object.entries(value)) {
    if (OPENAI_PROJECTED_SCHEMA_KEYWORDS.has(key)) continue;
    result[key] = projectOpenAIStructuredOutputSchema(item);
  }
  return result;
}

// Strict Structured Outputs requires every declared object field, including
// nested alternatives, to be required. Validate before provider I/O.
export function assertOpenAIStrictResponseSchema(schema,path="$"){
  if(schema===null||typeof schema!=="object")return schema;
  if(Array.isArray(schema)){
    for(let i=0;i<schema.length;i++)
      assertOpenAIStrictResponseSchema(schema[i],path+"["+i+"]");
    return schema;
  }
  if(schema.type==="object"||schema.properties!==undefined){
    const props=schema.properties;
    const keys=props&&typeof props==="object"&&!Array.isArray(props)
      ?Object.keys(props):[];
    const required=schema.required;
    const validRequired=Array.isArray(required)
      &&required.length===keys.length
      &&new Set(required).size===keys.length
      &&keys.every(key=>required.includes(key));
    if(schema.additionalProperties!==false||!validRequired){
      const missing=keys.filter(key=>!required?.includes?.(key));
      throw new GuardianModelError(
        "OpenAI strict response schema invalid at "+path+
          ": object requires additionalProperties:false and every property required"+
          (missing.length?" (missing: "+missing.join(", ")+")":""),
        {code:"MODEL_RESPONSE_SCHEMA_INVALID",retryable:false},
      );
    }
  }
  if(schema.properties)for(const [key,value] of Object.entries(schema.properties))
    assertOpenAIStrictResponseSchema(value,path+".properties."+key);
  if(schema.$defs)for(const [key,value] of Object.entries(schema.$defs))
    assertOpenAIStrictResponseSchema(value,path+".$defs."+key);
  for(const key of ["items","anyOf","allOf","oneOf"])
    if(schema[key]!==undefined)
      assertOpenAIStrictResponseSchema(schema[key],path+"."+key);
  return schema;
}

function canonicalItemKey(value) {
  return canonicalJson(value);
}

function schemaConstraintError(path, constraint, message) {
  return new GuardianModelError(`OpenAI model output violates Fibre canonical response schema at ${path}: ${message}`, {
    code: "MODEL_OUTPUT_SCHEMA_CONSTRAINT_ERROR",
    retryable: false,
    providerErrorCode: constraint,
  });
}

export function assertOpenAIProjectedSchemaConstraints(value, schema, path = "$") {
  if (schema === null || typeof schema !== "object" || Array.isArray(schema)) return value;
  if (value === null) return value;

  if (typeof value === "string") {
    const length = [...value].length;
    if (Number.isSafeInteger(schema.minLength) && length < schema.minLength) {
      throw schemaConstraintError(path, "minLength", `string length ${length} is below minLength ${schema.minLength}`);
    }
    if (Number.isSafeInteger(schema.maxLength) && length > schema.maxLength) {
      throw schemaConstraintError(path, "maxLength", `string length ${length} exceeds maxLength ${schema.maxLength}`);
    }
  }

  if (Array.isArray(value)) {
    if (Number.isSafeInteger(schema.minItems) && value.length < schema.minItems) {
      throw schemaConstraintError(path, "minItems", `array length ${value.length} is below minItems ${schema.minItems}`);
    }
    if (Number.isSafeInteger(schema.maxItems) && value.length > schema.maxItems) {
      throw schemaConstraintError(path, "maxItems", `array length ${value.length} exceeds maxItems ${schema.maxItems}`);
    }
    if (schema.uniqueItems === true) {
      const keys = value.map(canonicalItemKey);
      if (new Set(keys).size !== keys.length) {
        throw schemaConstraintError(path, "uniqueItems", "array contains duplicate items");
      }
    }
    if (schema.items !== undefined) {
      value.forEach((item, index) => assertOpenAIProjectedSchemaConstraints(item, schema.items, `${path}[${index}]`));
    }
    return value;
  }

  if (typeof value === "object" && schema.properties !== null && typeof schema.properties === "object") {
    for (const [key, propertySchema] of Object.entries(schema.properties)) {
      if (Object.hasOwn(value, key)) {
        assertOpenAIProjectedSchemaConstraints(value[key], propertySchema, `${path}.${key}`);
      }
    }
  }
  return value;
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

function extractOutputText(body) {
  if (typeof body?.output_text === "string" && body.output_text.trim() !== "") return body.output_text;
  const texts = [];
  for (const item of body?.output ?? []) {
    for (const content of item?.content ?? []) {
      if (content?.type === "output_text" && typeof content.text === "string") texts.push(content.text);
    }
  }
  return texts.join("\n").trim();
}

function parseOutput(text) {
  assertNonEmpty("OpenAI model output", text);
  try {
    const value = JSON.parse(text);
    assertPlainObject("OpenAI model output", value);
    return value;
  } catch (error) {
    throw new GuardianModelError(`OpenAI model returned unparseable structured output: ${error.message}`, {
      code: "UNPARSEABLE_MODEL_OUTPUT",
      cause: error,
      retryable: false,
    });
  }
}

// A caller may name which of its prompts share a stable prefix (one cognitive job
// for one Thread) so the provider can route them to the same prompt cache. In
// implicit mode the provider only caches the shared developer/schema prefix, so
// routing by the job prefix (before `:threadId`) avoids splitting one identical
// prefix across N per-Thread buckets. The key is opaque and never changes what
// the model sees.
function promptCacheField(cacheKey, { explicit = false } = {}) {
  if (cacheKey === undefined || cacheKey === null) return {};
  assertNonEmpty("model cacheKey", cacheKey);
  const colon = cacheKey.indexOf(":");
  const effective = explicit || colon <= 0 ? cacheKey : cacheKey.slice(0, colon);
  return { prompt_cache_key: `fibre_${sha256(effective).slice(0, 40)}` };
}

function resolveExplicit(requestCacheMode, adapterExplicit) {
  if (requestCacheMode === undefined || requestCacheMode === null) return adapterExplicit;
  if (!["implicit", "explicit"].includes(requestCacheMode)) {
    throw new TypeError("OpenAI request cacheMode must be implicit or explicit");
  }
  return requestCacheMode === "explicit";
}

// Roughly the provider's 1,024-token minimum for a cacheable prefix.
const MIN_CACHEABLE_CHARS = 4096;

// The model sees one JSON input either way. In explicit cache mode the text is
// split, unchanged, after the field named by cacheThrough, and only that stable
// prefix is marked for reuse. Without a mark nothing is written, so a prompt
// that will not repeat never pays the cache-write premium.
function inputContent(systemPrompt, input, { explicit, cacheThrough }) {
  const text = JSON.stringify(input);
  if (!explicit || cacheThrough === null || cacheThrough === undefined) return [{ type: "input_text", text }];
  const keys = Object.keys(input);
  const through = keys.indexOf(cacheThrough);
  if (through < 0) throw new TypeError(`model cacheThrough names no input field: ${cacheThrough}`);
  const stable = JSON.stringify(Object.fromEntries(keys.slice(0, through + 1).map((key) => [key, input[key]])));
  const prefix = through === keys.length - 1 ? text : stable.slice(0, -1);
  if (!text.startsWith(prefix) || systemPrompt.length + prefix.length < MIN_CACHEABLE_CHARS) {
    return [{ type: "input_text", text }];
  }
  const rest = text.slice(prefix.length);
  return [
    { type: "input_text", text: prefix, prompt_cache_breakpoint: { mode: "explicit" } },
    ...(rest === "" ? [] : [{ type: "input_text", text: rest }]),
  ];
}

function providerString(value) {
  return typeof value === "string" ? value.trim() : "";
}

function usageFromBody(body) {
  return {
    inputTokens: Number(body?.usage?.input_tokens ?? 0),
    cachedInputTokens: Number(body?.usage?.input_tokens_details?.cached_tokens ?? 0),
    cacheWriteTokens: Number(body?.usage?.input_tokens_details?.cache_write_tokens ?? 0),
    outputTokens: Number(body?.usage?.output_tokens ?? 0),
    totalTokens: Number(body?.usage?.total_tokens ?? 0),
  };
}

function classifyHttpFailure(response, body) {
  const httpStatus = Number(response.status);
  const providerErrorCode = providerString(body?.error?.code) || null;
  const providerErrorType = providerString(body?.error?.type) || null;
  const providerMessage = providerString(body?.error?.message) || "unknown error";
  const signature = [providerErrorCode, providerErrorType, providerMessage].filter(Boolean).join(" ").toLowerCase();
  const guidance = httpRetryGuidance(response);

  if (httpStatus === 429 && (
    signature.includes("insufficient_quota") || signature.includes("billing") ||
    signature.includes("no credits") || signature.includes("quota exhausted") ||
    signature.includes("current quota") || signature.includes("usage limit")
  )) {
    return new GuardianModelError(`OpenAI API billing quota is unavailable: ${providerMessage}`, {
      code: "MODEL_BILLING_QUOTA_EXHAUSTED",
      retryable: false,
      httpStatus,
      providerErrorCode,
      providerErrorType,
      actionHint: "Add OpenAI API credits or resolve API billing.",
    });
  }
  if (httpStatus === 401) {
    return new GuardianModelError(`OpenAI API authentication failed: ${providerMessage}`, {
      code: "MODEL_AUTHENTICATION_ERROR", retryable: false, httpStatus, providerErrorCode, providerErrorType,
      actionHint: "Check OPENAI_API_KEY.",
    });
  }
  if (httpStatus === 403) {
    return new GuardianModelError(`OpenAI API permission denied: ${providerMessage}`, {
      code: "MODEL_PERMISSION_ERROR", retryable: false, httpStatus, providerErrorCode, providerErrorType,
    });
  }
  if ([400, 404, 405, 422].includes(httpStatus)) {
    return new GuardianModelError(`OpenAI API request or model configuration is invalid (HTTP ${httpStatus}): ${providerMessage}`, {
      code: "MODEL_REQUEST_CONFIGURATION_ERROR", retryable: false, httpStatus, providerErrorCode, providerErrorType,
    });
  }
  return attachRetryGuidance(new GuardianModelError(`OpenAI model endpoint returned HTTP ${httpStatus}: ${providerMessage}`, {
    code: "MODEL_HTTP_ERROR",
    retryable: guidance.retryable,
    httpStatus,
    providerErrorCode,
    providerErrorType,
  }), guidance);
}

function normalizeError(error) {
  if (error instanceof GuardianModelError) return error;
  const retryable = isClearlyTransientTransportError(error);
  return new GuardianModelError(`OpenAI model request failed: ${error?.message ?? String(error)}`, {
    code: error?.name === "AbortError" ? "MODEL_TIMEOUT" : "MODEL_TRANSPORT_ERROR",
    cause: error instanceof Error ? error : undefined,
    retryable,
  });
}

export function createOpenAIModelAdapter({
  environment = process.env,
  modelId,
  fetchImpl = globalThis.fetch,
  observer = null,
  timeoutMs = DEFAULTS.timeoutMs,
  maxOutputTokens = DEFAULTS.maxOutputTokens,
  temperature = DEFAULTS.temperature,
  topP = DEFAULTS.topP,
  reasoningEffort = DEFAULTS.reasoningEffort,
  retryLimit = DEFAULTS.retryLimit,
  retryDelayMs = DEFAULTS.retryDelayMs,
  deferredServiceTier = null,
  deferredTimeoutMs = DEFAULTS.deferredTimeoutMs,
  cacheMode = "implicit",
  now = Date.now,
} = {}) {
  const key = apiKey(environment);
  if (key === null) {
    throw new GuardianModelError("OpenAI model runtime requires OPENAI_API_KEY", {
      code: "MODEL_UNAVAILABLE",
      retryable: false,
      actionHint: "Set OPENAI_API_KEY in the environment or local .env file.",
    });
  }
  assertId("OpenAI modelId", modelId);
  if (typeof fetchImpl !== "function") throw new TypeError("OpenAI model fetchImpl must be a function");
  if (deferredServiceTier !== null) assertId("OpenAI deferredServiceTier", deferredServiceTier);
  if (!["implicit", "explicit"].includes(cacheMode)) throw new TypeError("OpenAI cacheMode must be implicit or explicit");
  const explicit = cacheMode === "explicit";

  const endpoint = "https://api.openai.com/v1/responses";
  // Do not add the provider-schema projection to this object: the durable journal
  // hashes configuration, and the projection is transport compatibility rather
  // than a cognition/runtime selection change.
  const configuration = Object.freeze({
    transport: "responses",
    endpoint,
    maxOutputTokens: maxOutputTokens === null ? "auto" : maxOutputTokens,
    temperature,
    topP,
    reasoningEffort,
    retryLimit,
    retryDelayMs,
    structuredOutput: "json_schema_strict",
  });
  const expressionConfiguration = Object.freeze({
    transport:"responses_stream",
    endpoint,
    maxOutputTokens:maxOutputTokens === null ? "auto" : maxOutputTokens,
    temperature,
    topP,
    reasoningEffort,
  });
  const circuit = createProviderCircuit({ now });

  return Object.freeze({
    provider: "openai",
    modelId,
    configuration,
    async *streamExpression({ systemPrompt, input, clientRequestId, cacheKey = null, cacheThrough = null, cacheMode: requestCacheMode = null, signal = null }) {
      assertNonEmpty("expression systemPrompt", systemPrompt);
      assertPlainObject("expression input", input);
      assertId("expression clientRequestId", clientRequestId);
      if (signal !== null && typeof signal?.addEventListener !== "function") {
        throw new TypeError("expression signal must be an AbortSignal");
      }
      const useExplicit = resolveExplicit(requestCacheMode, explicit);
      const cacheOptions = useExplicit ? { prompt_cache_options: { mode: "explicit" } } : {};
      circuit.check();
      if (signal?.aborted) return;

      const controller = new AbortController();
      const onAbort = () => controller.abort(signal?.reason);
      signal?.addEventListener("abort", onAbort, { once:true });
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      let completed = false;

      try {
        let response;
        try {
          response = await fetchImpl(endpoint, {
            method:"POST",
            headers:{
              authorization:`Bearer ${key}`,
              "content-type":"application/json",
              accept:"text/event-stream",
              "x-client-request-id":clientRequestId,
            },
            body:JSON.stringify({
              model:modelId,
              store:false,
              stream:true,
              ...promptCacheField(cacheKey, { explicit: useExplicit }),
              ...cacheOptions,
              ...(maxOutputTokens === null ? {} : { max_output_tokens:maxOutputTokens }),
              ...(temperature === null ? {} : { temperature }),
              ...(topP === null ? {} : { top_p:topP }),
              reasoning:{ effort:reasoningEffort },
              input:[
                { role:"developer", content:[{ type:"input_text", text:systemPrompt }] },
                { role:"user", content:inputContent(systemPrompt, input, { explicit: useExplicit, cacheThrough }) },
              ],
            }),
            signal:controller.signal,
          });
        } catch (error) {
          if (signal?.aborted) return;
          throw normalizeError(error);
        }

        if (!response.ok) {
          const body = await response.json().catch(() => null);
          throw classifyHttpFailure(response, body);
        }

        const headerRequestId = response.headers?.get?.("x-request-id") ?? null;
        for await (const event of streamSseJson(response.body)) {
          if (signal?.aborted) return;
          if (event?.type === "response.output_text.delta" && typeof event.delta === "string" && event.delta !== "") {
            yield Object.freeze({ type:"expression_delta", text:event.delta });
            continue;
          }
          if (event?.type === "error") {
            throw new GuardianModelError(`OpenAI expression stream failed: ${event.message ?? "unknown error"}`, {
              code:"MODEL_STREAM_ERROR",
              retryable:false,
              providerErrorCode:event.code ?? null,
            });
          }
          if (event?.type === "response.failed" || event?.type === "response.incomplete") {
            throw new GuardianModelError(`OpenAI expression stream did not complete: ${event.type}`, {
              code:"MODEL_INCOMPLETE_RESPONSE",
              retryable:false,
            });
          }
          if (event?.type === "response.completed") {
            const body = event.response ?? {};
            const provenance = Object.freeze({
              provider:"openai",
              transport:"responses_stream",
              modelId:body.model ?? modelId,
              providerRequestId:headerRequestId ?? body.id ?? null,
              configuration:{ ...expressionConfiguration },
              usage:usageFromBody(body),
            });
            completed = true;
            yield Object.freeze({ type:"expression_complete", provenance });
          }
        }

        if (!completed && !signal?.aborted) {
          throw new GuardianModelError("OpenAI expression stream ended before completion", {
            code:"MODEL_STREAM_INCOMPLETE",
            retryable:false,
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
    // A request whose answer may take minutes is first offered at the deferred
    // service tier (for example flex). If that tier is busy or slow, the same
    // request is sent at once at the default tier, so the cognition still happens.
    async invoke({ systemPrompt, input, responseSchema, clientRequestId, cacheKey = null, cacheThrough = null, cacheMode: requestCacheMode = null, latency = "live" }) {
      assertNonEmpty("model systemPrompt", systemPrompt);
      assertPlainObject("model input", input);
      assertPlainObject("model responseSchema", responseSchema);
      assertId("model clientRequestId", clientRequestId);
      const useExplicit = resolveExplicit(requestCacheMode, explicit);
      const cacheOptions = useExplicit ? { prompt_cache_options: { mode: "explicit" } } : {};
      circuit.check();

      const providerResponseSchema = projectOpenAIStructuredOutputSchema(responseSchema);
      assertOpenAIStrictResponseSchema(providerResponseSchema);
      let serviceTier = latency === "minutes" ? deferredServiceTier : null;
      const maximumAttempts = retryLimit + 1 + (serviceTier === null ? 0 : 1);
      const operationalRetries = [];
      for (let attempt = 1; attempt <= maximumAttempts; attempt += 1) {
        notify(observer, {
          type: "model_attempt", provider: "openai", modelId, clientRequestId, attempt, maximumAttempts,
        });
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), serviceTier === null ? timeoutMs : deferredTimeoutMs);
        try {
          let response;
          let body;
          try {
            response = await fetchImpl(endpoint, {
              method: "POST",
              headers: {
                authorization: `Bearer ${key}`,
                "content-type": "application/json",
                "x-client-request-id": clientRequestId,
              },
              body: JSON.stringify({
                model: modelId,
                store: false,
                ...promptCacheField(cacheKey, { explicit: useExplicit }),
                ...cacheOptions,
                ...(serviceTier === null ? {} : { service_tier: serviceTier }),
                ...(maxOutputTokens === null ? {} : { max_output_tokens: maxOutputTokens }),
                ...(temperature === null ? {} : { temperature }),
                ...(topP === null ? {} : { top_p: topP }),
                reasoning: { effort: reasoningEffort },
                input: [
                  { role: "developer", content: [{ type: "input_text", text: systemPrompt }] },
                  { role: "user", content: inputContent(systemPrompt, input, { explicit: useExplicit, cacheThrough }) },
                ],
                text: {
                  format: {
                    type: "json_schema",
                    name: "fibre_structured_cognition",
                    strict: true,
                    schema: providerResponseSchema,
                  },
                },
              }),
              signal: controller.signal,
            });
            try {
              body = await response.json();
            } catch (error) {
              const guidance = httpRetryGuidance(response);
              throw attachRetryGuidance(new GuardianModelError(`OpenAI model response was not JSON: ${error.message}`, {
                code: "MODEL_PROTOCOL_ERROR", cause: error, retryable: guidance.retryable,
                httpStatus: Number(response.status),
              }), guidance);
            }
          } catch (error) {
            throw normalizeError(error);
          }

          if (!response.ok) throw classifyHttpFailure(response, body);
          if (body?.status !== undefined && body.status !== "completed") {
            const incompleteReason = providerString(body?.incomplete_details?.reason) || null;
            const usage = usageFromBody(body);
            const reasonSuffix = incompleteReason === null ? "" : ` (${incompleteReason})`;
            const incomplete = new GuardianModelError(`OpenAI model response did not complete: ${body.status}${reasonSuffix}`, {
              code: "MODEL_INCOMPLETE_RESPONSE",
              retryable: false,
              providerErrorCode: incompleteReason,
              actionHint: incompleteReason === "max_output_tokens" || incompleteReason === "max_tokens"
                ? maxOutputTokens === null
                  ? "Provider returned a max-output-tokens incomplete response while using automatic output limits; inspect provider/model limits or reduce the structured output."
                  : `Output hit the ${maxOutputTokens}-token ceiling; increase the ceiling or reduce the structured output.`
                : null,
            });
            incomplete.providerUsage = usage;
            throw incomplete;
          }

          const parsedOutput = parseOutput(extractOutputText(body));
          const recovery = recoverModelOutput({ output: parsedOutput, responseSchema });
          const output = recovery.output;
          assertOpenAIProjectedSchemaConstraints(output, responseSchema);
          const providerRequestId = response.headers?.get?.("x-request-id") ?? body?.id ?? null;
          const usage = usageFromBody(body);
          const outputRecovery = recovery.recoveries.length === 0
            ? null
            : Object.freeze({
                version: "fibre-model-output-recovery-v1",
                recoveries: structuredClone(recovery.recoveries),
              });
          const provenance = {
            provider: "openai",
            transport: "responses",
            modelId: body?.model ?? modelId,
            providerRequestId,
            serviceTier: providerString(body?.service_tier) || null,
            configuration: { ...configuration },
            invocationAttempts: attempt,
            operationalRetries: structuredClone(operationalRetries),
            ...(outputRecovery === null ? {} : { outputRecovery: structuredClone(outputRecovery) }),
            usage,
          };
          notify(observer, {
            type: "model_response",
            provider: "openai",
            modelId: provenance.modelId,
            clientRequestId,
            attempt,
            maximumAttempts,
            providerRequestId,
            inputDigest: digest(input),
            promptHash: digest(systemPrompt),
            promptCanonicalJsonHash: canonicalDigest(systemPrompt),
            responseSchemaHash: digest(responseSchema),
            modelOutput: structuredClone(output),
            ...(outputRecovery === null ? {} : { outputRecovery: structuredClone(outputRecovery) }),
            usage,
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
            providerErrorType: normalized.providerErrorType,
            actionHint: normalized.actionHint,
            usage: normalized.providerUsage ?? null,
          };
          // A busy or slow deferred tier is not a failure of the request.
          if (serviceTier !== null && (normalized.code === "MODEL_TIMEOUT"
            || (normalized.httpStatus === 429 && normalized.code !== "MODEL_BILLING_QUOTA_EXHAUSTED"))) {
            notify(observer, {
              type: "operational_failure", provider: "openai", modelId, clientRequestId, attempt, maximumAttempts,
              retrying: true, retryDelayMs: 0, inputDigest: digest(input), promptHash: digest(systemPrompt),
              promptCanonicalJsonHash: canonicalDigest(systemPrompt), responseSchemaHash: digest(responseSchema),
              failure: { ...failure, serviceTier },
            });
            operationalRetries.push({ attempt, ...failure, serviceTier });
            serviceTier = null;
            continue;
          }
          const retrying = normalized.retryable === true && attempt < maximumAttempts;
          notify(observer, {
            type: "operational_failure",
            provider: "openai",
            modelId,
            clientRequestId,
            attempt,
            maximumAttempts,
            retrying,
            retryDelayMs: retrying ? retryDelayFor(normalized, retryDelayMs) : null,
            inputDigest: digest(input),
            promptHash: digest(systemPrompt),
            promptCanonicalJsonHash: canonicalDigest(systemPrompt),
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
      throw new GuardianModelError("OpenAI model retry loop exhausted unexpectedly", {
        code: "MODEL_RETRY_EXHAUSTED", retryable: false,
      });
    },
  });
}
