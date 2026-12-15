// Role in Fibre: Cloudflare Workers AI moderation provider adapter (createCloudflareModerationProvider, CLOUDFLARE_LLAMA_GUARD_MODEL, parseLlamaGuardSelfHarm).
// Implements the pluggable `ai.moderation` ModerationProvider contract via Cloudflare Workers AI (binding or REST).
import { assertModerationProvider, moderationError, withModerationTimeout } from "./contract.mjs";

export const CLOUDFLARE_LLAMA_GUARD_MODEL = "@cf/meta/llama-guard-3-8b";
const DEFAULT_TIMEOUT_MS = 1500;

// Llama Guard 3 responds with "safe" or "unsafe\nS11" (where S11 = Suicide & Self-Harm).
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

export function createCloudflareModerationProvider({
  binding = null,
  accountId = null,
  apiToken = null,
  modelId = CLOUDFLARE_LLAMA_GUARD_MODEL,
  fetchImpl = globalThis.fetch,
  timeoutMs = DEFAULT_TIMEOUT_MS,
} = {}) {
  const viaBinding = typeof binding?.run === "function";
  const cleanAccount = typeof accountId === "string" && accountId.trim() !== "" ? accountId.trim() : null;
  const cleanToken = typeof apiToken === "string" && apiToken.trim() !== "" ? apiToken.trim() : null;
  const configured = viaBinding || (cleanAccount !== null && cleanToken !== null);

  return assertModerationProvider(Object.freeze({
    provider: "cloudflare",
    modelId,
    configured,
    async classify(utterance) {
      if (!configured) {
        throw moderationError("MODEL_AUTHENTICATION_ERROR", "Cloudflare Workers AI binding/credentials are not configured");
      }
      if (typeof utterance !== "string" || utterance.trim() === "") {
        return Object.freeze({ distress: false, provider: "cloudflare", modelId });
      }
      const input = { messages: [{ role: "user", content: utterance.trim() }] };
      let output;
      if (viaBinding) {
        output = await withModerationTimeout(() => binding.run(modelId, input), timeoutMs, "Cloudflare moderation");
      } else {
        const url = `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(cleanAccount)}/ai/run/${modelId}`;
        const response = await withModerationTimeout((signal) => fetchImpl(url, {
          method: "POST",
          signal,
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${cleanToken}`,
          },
          body: JSON.stringify(input),
        }), timeoutMs, "Cloudflare moderation");
        if (!response.ok) {
          throw moderationError(
            response.status === 401 ? "MODEL_AUTHENTICATION_ERROR" : "MODEL_HTTP_ERROR",
            `Cloudflare moderation failed with HTTP ${response.status}`,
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
  }));
}
