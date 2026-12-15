// Role in Fibre: Deployment composition (work-market / cloudflare) for runtime
// (createWorkMarketCloudflareRuntime, createWorkMarketCloudflareRouter).
// Wires the provider-neutral Work Market service onto a Cloudflare Durable Object.
import { createCloudflareInfraDriver } from "#infra/providers/cloudflare";
import { privateTokenAuthorized } from "#infra/service";
import { createWorkMarketHandler, openWorkMarketStore } from "#services/work-market/src/index.mjs";
import { createCloudflareDurableObjectServiceRouter } from "#infra/deployments/cloudflare/do-service-router.mjs";

export const WORK_MARKET_SCOPE_ID = "work_market";

function authorized(request, env) {
  return privateTokenAuthorized(request, env?.FIBRE_PRIVATE_TOKEN, { acceptBearer: true });
}

export function createWorkMarketCloudflareRuntime({ storage, env = {} }) {
  const infraDriver = createCloudflareInfraDriver({
    stateScopes: { [WORK_MARKET_SCOPE_ID]: storage },
  });
  const store = openWorkMarketStore({ infraDriver, stateScopeId: WORK_MARKET_SCOPE_ID });
  const handler = createWorkMarketHandler({ store });

  return Object.freeze({
    store,
    health: infraDriver.health,
    async fetch(request) {
      const url = new URL(request.url);
      if (request.method === "GET" && url.pathname === "/internal/health/state") {
        const state = await infraDriver.health.check();
        return Response.json({
          ok: state.level === "normal",
          service: "work-market",
          provider: state.provider,
          stateScopeId: WORK_MARKET_SCOPE_ID,
          stateChecked: true,
          deploymentGitSha: env?.FIBRE_DEPLOYMENT_GIT_SHA ?? null,
        }, { status: state.level === "normal" ? 200 : 503 });
      }
      if (request.method === "GET" && url.pathname === "/health") {
        return handler(request);
      }
      if (!authorized(request, env)) {
        return Response.json({ error: "PRIVATE_TOKEN_REQUIRED" }, { status: 403 });
      }
      return handler(request);
    },
    close() { store.close(); },
  });
}

export function createWorkMarketCloudflareRouter() {
  return createCloudflareDurableObjectServiceRouter({
    service: "work-market",
    bindingName: "WORK_MARKET_STATE",
    stateScopeId: WORK_MARKET_SCOPE_ID,
  });
}
