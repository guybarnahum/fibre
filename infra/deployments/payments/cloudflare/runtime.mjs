// Role in Fibre: Deployment composition (payments / cloudflare) for runtime
// (createPaymentsCloudflareRuntime, createPaymentsCloudflareRouter).
// Wires the provider-neutral Payments service onto a Cloudflare Durable Object
// and routes cleared settlements into Banking via the env.BANKING service binding.
import { createCloudflareInfraDriver } from "#infra/providers/cloudflare";
import { privateTokenAuthorized } from "#infra/service";
import { createBankingClient } from "#services/banking/src/index.mjs";
import {
  createPaymentsHandler,
  createPaymentsService,
  openPaymentsStore,
} from "#services/payments/src/index.mjs";
import { createCloudflareDurableObjectServiceRouter } from "#infra/deployments/cloudflare-do-service-router.mjs";

export const PAYMENTS_SCOPE_ID = "payments";

function authorized(request, env) {
  return privateTokenAuthorized(request, env?.FIBRE_PRIVATE_TOKEN, { acceptBearer: true });
}

function bankingClientFromEnv(env) {
  if (!env?.BANKING || typeof env.BANKING.fetch !== "function") {
    throw new TypeError("payments Cloudflare runtime requires env.BANKING service binding");
  }
  const token = env?.FIBRE_PRIVATE_TOKEN ?? "";
  return createBankingClient({
    fetch(request) {
      const headers = new Headers(request.headers);
      if (token) headers.set("x-fibre-private-token", token);
      return env.BANKING.fetch(new Request(request, { headers }));
    },
  });
}

export function createPaymentsCloudflareRuntime({ storage, env = {}, bankingClient = null }) {
  const infraDriver = createCloudflareInfraDriver({
    stateScopes: { [PAYMENTS_SCOPE_ID]: storage },
  });
  const store = openPaymentsStore({ infraDriver, stateScopeId: PAYMENTS_SCOPE_ID });
  const service = createPaymentsService({
    store,
    bankingClient: bankingClient ?? bankingClientFromEnv(env),
    webhookSecret: env?.FIBRE_PAYMENTS_WEBHOOK_SECRET ?? null,
  });
  const handler = createPaymentsHandler({ service });

  return Object.freeze({
    store,
    service,
    health: infraDriver.health,
    async fetch(request) {
      const url = new URL(request.url);
      if (request.method === "GET" && url.pathname === "/internal/health/state") {
        const state = await infraDriver.health.check();
        return Response.json({
          ok: state.level === "normal",
          service: "payments",
          provider: state.provider,
          stateScopeId: PAYMENTS_SCOPE_ID,
          stateChecked: true,
          deploymentGitSha: env?.FIBRE_DEPLOYMENT_GIT_SHA ?? null,
        }, { status: state.level === "normal" ? 200 : 503 });
      }
      if (request.method === "GET" && url.pathname === "/health") {
        return handler(request);
      }
      if (request.method === "POST" && url.pathname === "/webhooks/signed" && env?.FIBRE_PAYMENTS_WEBHOOK_SECRET) {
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

export function createPaymentsCloudflareRouter() {
  return createCloudflareDurableObjectServiceRouter({
    service: "payments",
    bindingName: "PAYMENTS_STATE",
    stateScopeId: PAYMENTS_SCOPE_ID,
  });
}
