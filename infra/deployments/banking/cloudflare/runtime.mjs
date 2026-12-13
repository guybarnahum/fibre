// Role in Fibre: Deployment composition (banking / cloudflare) for runtime
// (createBankingCloudflareRuntime, createBankingCloudflareRouter).
// Wires the provider-neutral Banking double-entry ledger onto a Cloudflare Durable Object.
import { createCloudflareInfraDriver } from "#infra/providers/cloudflare";
import { privateTokenAuthorized } from "#infra/service";
import { createBankingHandler, openBankingStore } from "#services/banking/src/index.mjs";
import { createCloudflareDurableObjectServiceRouter } from "#infra/deployments/cloudflare-do-service-router.mjs";

export const BANKING_SCOPE_ID = "banking";

function authorized(request, env) {
  return privateTokenAuthorized(request, env?.FIBRE_PRIVATE_TOKEN, { acceptBearer: true });
}

export function createBankingCloudflareRuntime({ storage, env = {} }) {
  const infraDriver = createCloudflareInfraDriver({
    stateScopes: { [BANKING_SCOPE_ID]: storage },
  });
  const store = openBankingStore({ infraDriver, stateScopeId: BANKING_SCOPE_ID });
  const handler = createBankingHandler({ store });

  return Object.freeze({
    store,
    health: infraDriver.health,
    async fetch(request) {
      const url = new URL(request.url);
      if (request.method === "GET" && url.pathname === "/internal/health/state") {
        const state = await infraDriver.health.check();
        return Response.json({
          ok: state.level === "normal",
          service: "banking",
          provider: state.provider,
          stateScopeId: BANKING_SCOPE_ID,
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

export function createBankingCloudflareRouter() {
  return createCloudflareDurableObjectServiceRouter({
    service: "banking",
    bindingName: "BANKING_STATE",
    stateScopeId: BANKING_SCOPE_ID,
  });
}
