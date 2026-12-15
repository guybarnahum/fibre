// Role in Fibre: Provider-agnostic primary -> secondary moderation fallback wrapper (createFallbackModerationClassifier).
// Works with any two adapters implementing the `ai.moderation` ModerationProvider contract.
import { assertModerationProvider } from "./contract.mjs";

export function createFallbackModerationClassifier({
  primary,
  secondary = null,
  primaryPaused = false,
  onFallback = null,
  onPrimaryRecovered = null,
  onFailure = null,
} = {}) {
  assertModerationProvider(primary, "primary moderation provider");
  if (secondary !== null) assertModerationProvider(secondary, "secondary moderation provider");

  return Object.freeze({
    primary: Object.freeze({ provider: primary.provider, modelId: primary.modelId, configured: primary.configured }),
    secondary: secondary === null
      ? null
      : Object.freeze({ provider: secondary.provider, modelId: secondary.modelId, configured: secondary.configured }),
    async classify(utterance) {
      try {
        if (primaryPaused === true && secondary !== null) {
          throw Object.assign(
            new Error(`primary moderation provider ${primary.provider} paused by operator`),
            { code: "PROVIDER_PAUSED_BY_OPERATOR" },
          );
        }
        const result = await primary.classify(utterance);
        onPrimaryRecovered?.({ primary: { provider: primary.provider, modelId: primary.modelId } });
        return Object.freeze({ ...result, fallbackUsed: false });
      } catch (primaryError) {
        const primaryCode = typeof primaryError?.code === "string" ? primaryError.code : "MODEL_PROVIDER_UNAVAILABLE";
        const primaryMessage = String(primaryError?.message ?? primaryError);
        if (secondary !== null) {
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
