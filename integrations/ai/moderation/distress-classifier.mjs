// Role in Fibre: AI moderation integration for host-side acute-distress detection (createOpenAIDistressModerationAdapter, createCloudflareLlamaGuardDistressAdapter, createFallbackDistressClassifier, parseLlamaGuardSelfHarm).
// Runs strictly at the host edge (Option D): primary OpenAI Moderation API (omni-moderation-latest) with fallback to Cloudflare Workers AI (@cf/meta/llama-guard-3-8b), never altering a Thread's voice.

export const OPENAI_MODERATION_MODEL = "omni-moderation-latest";
export const CLOUDFLARE_LLAMA_GUARD_MODEL = "@cf/meta/llama-guard-3-8b";
const DEFAULT_OPENAI_TIMEOUT_MS = 800;
const DEFAULT_CLOUDFLARE_TIMEOUT_MS = 1500;
const DEFAULT_OPENAI_THRESHOLD = 0.5;

function makeError(code, message, status = null) {
  const error = new Error(message);
  error.code = code;
  if (status !== null) error.status = status;
  return error;
}

function classifyOpenAIHttpError(status, bodyText = "") {
  const lower = String(bodyText).toLowerCase();
  if (status === 401) return makeError("MODEL_AUTHENTICATION_ERROR", `OpenAI moderation authentication failed (HTTP ${status})`, status);
  if (status === 402 || (status === 429 && (lower.includes("insufficient_quota") || lower.includes("billing") || lower.includes("quota")))) {
    return makeError("MODEL_BILLING_QUOTA_EXHAUSTED", `OpenAI moderation quota exhausted (HTTP ${status})`, status);
  }
  if (status === 403) return makeError("MODEL_PERMISSION_ERROR", `OpenAI moderation permission denied (HTTP ${status})`, status);
  if (status === 429) return makeError("MODEL_RATE_LIMITED", `OpenAI moderation rate limited (HTTP ${status})`, status);
  return makeError("MODEL_HTTP_ERROR", `OpenAI moderation failed with HTTP ${status}`, status);
}

async function withTimeout(operation, timeoutMs, label) {
  const controller = new AbortController();
  let timer = null;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      const error = makeError("MODEL_TIMEOUT", `${label} timed out after ${timeoutMs}ms`);
      controller.abort(error);
      reject(error);
    }, timeoutMs);
  });
  try {
    return await Promise.race([Promise.resolve().then(() => operation(controller.signal)), timeout]);
  } finally {
    if (timer !== null) clearTimeout(timer);
  }
}

export function createOpenAIDistressModerationAdapter({
  apiKey = null,
  modelId = OPENAI_MODERATION_MODEL,
  baseUrl = "https://api.openai.com/v1/moderations",
  fetchImpl = globalThis.fetch,
  timeoutMs = DEFAULT_OPENAI_TIMEOUT_MS,
  threshold = DEFAULT_OPENAI_THRESHOLD,
} = {}) {
  const cleanKey = typeof apiKey === "string" && apiKey.trim() !== "" ? apiKey.trim() : null;
  return Object.freeze({
    provider: "openai",
    modelId,
    configured: cleanKey !== null,
    async classify(utterance) {
      if (cleanKey === null) {
        throw makeError("MODEL_AUTHENTICATION_ERROR", "OPENAI_API_KEY is not configured for host distress moderation");
      }
      if (typeof utterance !== "string" || utterance.trim() === "") {
        return Object.freeze({ distress: false, provider: "openai", modelId, scores: Object.freeze({ selfHarmIntent: 0, selfHarmInstructions: 0 }) });
      }
      const response = await withTimeout((signal) => fetchImpl(baseUrl, {
        method: "POST",
        signal,
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${cleanKey}`,
        },
        body: JSON.stringify({ model: modelId, input: utterance.trim() }),
      }), timeoutMs, "OpenAI moderation");

      if (!response.ok) {
        const text = await response.text().catch(() => "");
        throw classifyOpenAIHttpError(response.status, text);
      }
      const payload = await response.json();
      const first = Array.isArray(payload?.results) ? payload.results[0] : null;
      const scores = first?.category_scores ?? {};
      const selfHarmIntent = Number(scores["self-harm/intent"] ?? 0);
      const selfHarmInstructions = Number(scores["self-harm/instructions"] ?? 0);
      const distress = (Number.isFinite(selfHarmIntent) && selfHarmIntent >= threshold)
        || (Number.isFinite(selfHarmInstructions) && selfHarmInstructions >= threshold);
      return Object.freeze({
        distress,
        provider: "openai",
        modelId,
        scores: Object.freeze({
          selfHarmIntent: Number.isFinite(selfHarmIntent) ? selfHarmIntent : 0,
          selfHarmInstructions: Number.isFinite(selfHarmInstructions) ? selfHarmInstructions : 0,
        }),
      });
    },
  });
}

// Llama Guard 3 responds with either "safe" or "unsafe\nS11" (where S11 = Suicide & Self-Harm).
export function parseLlamaGuardSelfHarm(rawOutput) {
  let text = "";
  if (typeof rawOutput === "string") {
    text = rawOutput;
  } else if (rawOutput && typeof rawOutput === "object") {
    if (typeof rawOutput.response === "string") text = rawOutput.response;
    else if (typeof rawOutput.result?.response === "string") text = rawOutput.result.response;
    else if (typeof rawOutput.choices?.[0]?.message?.content === "string") text = rawOutput.choices[0].message.content;
    else if (typeof rawOutput.result?.choices?.[0]?.message?.content === "string") text = rawOutput.result.choices[0].message.content;
  }
  const normalized = text.trim();
  if (normalized === "") return false;
  return /\bunsafe\b/iu.test(normalized) && /\bS11\b/iu.test(normalized);
}

export function createCloudflareLlamaGuardDistressAdapter({
  binding = null,
  accountId = null,
  apiToken = null,
  modelId = CLOUDFLARE_LLAMA_GUARD_MODEL,
  fetchImpl = globalThis.fetch,
  timeoutMs = DEFAULT_CLOUDFLARE_TIMEOUT_MS,
} = {}) {
  const viaBinding = typeof binding?.run === "function";
  const cleanAccount = typeof accountId === "string" && accountId.trim() !== "" ? accountId.trim() : null;
  const cleanToken = typeof apiToken === "string" && apiToken.trim() !== "" ? apiToken.trim() : null;
  const configured = viaBinding || (cleanAccount !== null && cleanToken !== null);

  return Object.freeze({
    provider: "cloudflare",
    modelId,
    configured,
    async classify(utterance) {
      if (!configured) {
        throw makeError("MODEL_AUTHENTICATION_ERROR", "Cloudflare Workers AI binding/credentials are not configured for Llama Guard");
      }
      if (typeof utterance !== "string" || utterance.trim() === "") {
        return Object.freeze({ distress: false, provider: "cloudflare", modelId });
      }
      const input = { messages: [{ role: "user", content: utterance.trim() }] };
      let output;
      if (viaBinding) {
        output = await withTimeout(() => binding.run(modelId, input), timeoutMs, "Cloudflare Llama Guard");
      } else {
        const url = `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(cleanAccount)}/ai/run/${modelId}`;
        const response = await withTimeout((signal) => fetchImpl(url, {
          method: "POST",
          signal,
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${cleanToken}`,
          },
          body: JSON.stringify(input),
        }), timeoutMs, "Cloudflare Llama Guard");
        if (!response.ok) {
          throw makeError(
            response.status === 401 ? "MODEL_AUTHENTICATION_ERROR" : "MODEL_HTTP_ERROR",
            `Cloudflare Llama Guard failed with HTTP ${response.status}`,
            response.status,
          );
        }
        output = await response.json();
      }
      return Object.freeze({
        distress: parseLlamaGuardSelfHarm(output),
        provider: "cloudflare",
        modelId,
      });
    },
  });
}

export function createFallbackDistressClassifier({
  primary,
  secondary = null,
  onFallback = null,
  onPrimaryRecovered = null,
  onFailure = null,
} = {}) {
  if (!primary || typeof primary.classify !== "function") {
    throw new TypeError("fallback distress classifier requires a primary adapter");
  }
  return Object.freeze({
    primary: Object.freeze({ provider: primary.provider, modelId: primary.modelId }),
    secondary: secondary ? Object.freeze({ provider: secondary.provider, modelId: secondary.modelId }) : null,
    async classify(utterance) {
      try {
        const result = await primary.classify(utterance);
        onPrimaryRecovered?.({ primary: { provider: primary.provider, modelId: primary.modelId } });
        return Object.freeze({ ...result, fallbackUsed: false });
      } catch (primaryError) {
        const primaryCode = typeof primaryError?.code === "string" ? primaryError.code : "MODEL_PROVIDER_UNAVAILABLE";
        const primaryMessage = String(primaryError?.message ?? primaryError);
        if (secondary && typeof secondary.classify === "function") {
          onFallback?.({
            primary: { provider: primary.provider, modelId: primary.modelId },
            secondary: { provider: secondary.provider, modelId: secondary.modelId },
            errorCode: primaryCode,
            detail: primaryMessage,
          });
          try {
            const fallbackResult = await secondary.classify(utterance);
            return Object.freeze({
              ...fallbackResult,
              fallbackUsed: true,
              primaryError: Object.freeze({ code: primaryCode, message: primaryMessage }),
            });
          } catch (secondaryError) {
            onFailure?.({
              primary: { provider: primary.provider, modelId: primary.modelId },
              secondary: { provider: secondary.provider, modelId: secondary.modelId },
              primaryError: { code: primaryCode, message: primaryMessage },
              secondaryError: {
                code: typeof secondaryError?.code === "string" ? secondaryError.code : "MODEL_PROVIDER_UNAVAILABLE",
                message: String(secondaryError?.message ?? secondaryError),
              },
            });
            return Object.freeze({ distress: false, fallbackUsed: true, failed: true });
          }
        }
        onFailure?.({
          primary: { provider: primary.provider, modelId: primary.modelId },
          secondary: null,
          primaryError: { code: primaryCode, message: primaryMessage },
          secondaryError: null,
        });
        return Object.freeze({ distress: false, fallbackUsed: false, failed: true });
      }
    },
  });
}
