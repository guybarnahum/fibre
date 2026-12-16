// Role in Fibre: Deployment composition (birth-center / cloudflare) for birth schema probe (probeBirthModelSchemas).
// Wires provider-neutral Fibre services to concrete runtime bindings and secrets.
import { selectReasoningIntegration } from "#infra/deployments/routing/integration-selection.mjs";
import { BIRTH_RESPONSE_SCHEMAS, assertBirthResponseSchemaPatterns } from "#services/birth-center/src/model-response-schemas.mjs";

function probeIntegration(profile, authoring) {
  return Object.freeze({
    ...profile,
    config: Object.freeze({
      ...profile.config,
      maxOutputTokens: 64,
      retryLimit: 0,
      timeoutMs: 60_000,
      ...(authoring && profile.provider === "openai"
        ? { reasoningEffort: "low", temperature: null, topP: null }
        : {}),
    }),
  });
}

// The same seven exact transport schemas on the laptop and deployed Worker.
// Responses are deliberately tiny; truncated output still proves acceptance.
export async function probeBirthModelSchemas(environment, { creative, repair, fetchImpl = globalThis.fetch, registry } = {}) {
  const adapters = new Map();
  for (const entry of BIRTH_RESPONSE_SCHEMAS) {
    assertBirthResponseSchemaPatterns(entry);
    if (!adapters.has(entry.role)) {
      const profile = entry.role === "repair" ? repair : creative;
      const authoring = ["population", "authoring"].includes(entry.role);
      adapters.set(
        entry.role,
        selectReasoningIntegration(probeIntegration(profile, authoring), {
          environment,
          fetchImpl,
          ...(registry ? { registry } : {}),
        }),
      );
    }
    try {
      await adapters.get(entry.role).invoke({
        clientRequestId: `birth-preflight-${entry.name.toLowerCase().replace(/[^a-z0-9]+/gu, "-")}`,
        systemPrompt: "Deployment schema acceptance probe. Return the smallest valid object possible.",
        input: { probe: true },
        responseSchema: entry.schema,
      });
    } catch (error) {
      if (["MODEL_INCOMPLETE_RESPONSE", "UNPARSEABLE_MODEL_OUTPUT",
        "MODEL_OUTPUT_SCHEMA_CONSTRAINT_ERROR"].includes(error?.code)) continue;
      throw new Error(`schema ${entry.name}: ${String(error?.message ?? error)}`);
    }
  }
  return BIRTH_RESPONSE_SCHEMAS.length;
}
