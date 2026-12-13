// Role in Fibre: Deployment composition (banking / cloudflare) for runtime
// (createBankingCloudflareRuntime, createBankingCloudflareRouter).
// Wires the provider-neutral Banking double-entry ledger onto a Cloudflare Durable Object.
import { createCloudflareInfraDriver } from "#infra/providers/cloudflare";
import { createBankingHandler, openBankingStore } from "#services/banking/src/index.mjs";
import { createCloudflareDurableObjectServiceRouter } from "#infra/deployments/cloudflare-do-service-router.mjs";

export const BANKING_SCOPE_ID = "banking";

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
