// Role in Fibre: Deployment composition (work-market / cloudflare) for runtime
// (createWorkMarketCloudflareRuntime, createWorkMarketCloudflareRouter).
// Wires the provider-neutral Work Market service onto a Cloudflare Durable Object.
import { createCloudflareInfraDriver } from "#infra/providers/cloudflare";
import { createWorkMarketHandler, openWorkMarketStore } from "#services/work-market/src/index.mjs";
import { createCloudflareDurableObjectServiceRouter } from "#infra/deployments/cloudflare-do-service-router.mjs";

export const WORK_MARKET_SCOPE_ID = "work_market";

function constantTimeEqual(left, right) {
  if (typeof left !== "string" || typeof right !== "string" || left.length !== right.length) return false;
  let diff = 0;
  for (let i = 0; i < left.length; i += 1) diff |= left.charCodeAt(i) ^ right.charCodeAt(i);
  return diff === 0;
}

function authorized(request, env) {
  const token = env?.FIBRE_PRIVATE_TOKEN ?? "";
  if (!token) return false;
  const header = request.headers.get("x-fibre-private-token") ?? "";
  if (header && constantTimeEqual(header, token)) return true;
  const auth = request.headers.get("authorization") ?? "";
  return auth.startsWith("Bearer ") && constantTimeEqual(auth.slice("Bearer ".length), token);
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
