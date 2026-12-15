// Role in Fibre: Deployment composition (asset-generator / cloudflare) for health worker.
// Wires provider-neutral Fibre services to concrete runtime bindings and secrets.
import { createCloudflareInfraDriver } from "#infra/providers/cloudflare";
import { withCloudflareQueueBindings } from "#infra/providers/cloudflare/queue";
import { activeModelProviderFallbackChecks, withModelProviders } from "#infra/deployments/routing/model-provider-health.mjs";
import baseWorker, { AssetGenerationWorkflow } from "./worker.mjs";
import { ASSET_GENERATION_COMPLETION_QUEUE } from "#services/asset-generator/src/index.mjs";

export { AssetGenerationWorkflow };

async function infraHealth(env) {
  const base = createCloudflareInfraDriver({
    objectBucket:env.ASSET_OBJECTS,
    workflowBindings:env.ASSET_GENERATION ? { asset_generation_v1:env.ASSET_GENERATION } : {},
  });
  const infra = env.ASSET_COMPLETIONS
    ? withCloudflareQueueBindings(base, { [ASSET_GENERATION_COMPLETION_QUEUE]:env.ASSET_COMPLETIONS })
    : base;
  const storage = await infra.health.check();
  const health = withModelProviders(storage, activeModelProviderFallbackChecks("asset-generator"));
  return Response.json({
    ok:storage.level === "normal",
    service:"asset-generator",
    provider:health.provider,
    health,
  }, { status:storage.level === "normal" ? 200 : 503 });
}

export default {
  fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (request.method === "GET" && url.pathname === "/internal/health/infra") return infraHealth(env);
    return baseWorker.fetch(request, env, ctx);
  },
};
