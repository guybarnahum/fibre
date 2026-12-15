// Role in Fibre: OpenAI moderation provider adapter (createOpenAIModerationProvider, OPENAI_MODERATION_MODEL).
// Implements the pluggable `ai.moderation` ModerationProvider contract via OpenAI `/v1/moderations`.
import { assertModerationProvider, moderationError, withModerationTimeout } from "./contract.mjs";

export const OPENAI_MODERATION_MODEL = "omni-moderation-latest";
const DEFAULT_TIMEOUT_MS = 800;
const DEFAULT_THRESHOLD = 0.5;

function classifyOpenAIHttpError(status, bodyText = "") {
  const lower = String(bodyText).toLowerCase();
  if (status === 401) return moderationError("MODEL_AUTHENTICATION_ERROR", `OpenAI moderation authentication failed (HTTP ${status})`, status);
  if (status === 402 || (status === 429 && (lower.includes("insufficient_quota") || lower.includes("billing") || lower.includes("quota")))) {
    return moderationError("MODEL_BILLING_QUOTA_EXHAUSTED", `OpenAI moderation quota exhausted (HTTP ${status})`, status);
  }
  if (status === 403) return moderationError("MODEL_PERMISSION_ERROR", `OpenAI moderation permission denied (HTTP ${status})`, status);
  if (status === 429) return moderationError("MODEL_RATE_LIMITED", `OpenAI moderation rate limited (HTTP ${status})`, status);
  return moderationError("MODEL_HTTP_ERROR", `OpenAI moderation failed with HTTP ${status}`, status);
}

export function createOpenAIModerationProvider({
  apiKey = null,
  modelId = OPENAI_MODERATION_MODEL,
  baseUrl = "https://api.openai.com/v1/moderations",
  fetchImpl = globalThis.fetch,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  threshold = DEFAULT_THRESHOLD,
} = {}) {
  const cleanKey = typeof apiKey === "string" && apiKey.trim() !== "" ? apiKey.trim() : null;
  return assertModerationProvider(Object.freeze({
    provider: "openai",
    modelId,
    configured: cleanKey !== null,
    async classify(utterance) {
      if (cleanKey === null) {
        throw moderationError("MODEL_AUTHENTICATION_ERROR", "OpenAI moderation API key is not configured");
      }
      if (typeof utterance !== "string" || utterance.trim() === "") {
        return Object.freeze({
          distress: false,
          provider: "openai",
          modelId,
          scores: Object.freeze({ selfHarmIntent: 0, selfHarmInstructions: 0 }),
        });
      }
      const response = await withModerationTimeout((signal) => fetchImpl(baseUrl, {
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
  }));
}
