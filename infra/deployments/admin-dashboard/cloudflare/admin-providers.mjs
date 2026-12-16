// Role in Fibre: Deployment composition (admin-dashboard / cloudflare) for live certified AI provider control (readAdminProvidersView, applyAdminProviderOverride, applyAdminProviderPause, readInternalProviderOverrides).
// Bridges portable provider-overrides.mjs to Cloudflare Admin Dashboard routes and durable storage without tying override logic to Cloudflare.
import {
  buildProvidersControlView,
  createProviderOverrideStore,
} from "#infra/deployments/routing/provider-overrides.mjs";
import { activeModelProviderFallbackChecks } from "#infra/deployments/routing/model-provider-fallback.mjs";
import { setDefaultEnvironmentHosts } from "#infra/deployments/routing/environment-hosts.mjs";
import { readAdminInfraMonitor } from "./infra-monitor.mjs";
import { json } from "./admin-service-proxies.mjs";

let defaultManifests = null;
const fallbackMemoryStore = new Map();

export function setDefaultDeploymentManifests(manifests) {
  defaultManifests = manifests ?? null;
  if (manifests?.cloudflare?.hosts) {
    setDefaultEnvironmentHosts(manifests.cloudflare.hosts);
  }
}

function resolveAdminManifest(env) {
  if (env?.FIBRE_DEPLOYMENT_MANIFEST && typeof env.FIBRE_DEPLOYMENT_MANIFEST === "object") {
    return env.FIBRE_DEPLOYMENT_MANIFEST;
  }
  const envName = env?.FIBRE_ENVIRONMENT === "local" ? "local" : "cloudflare";
  const manifest = defaultManifests?.[envName] ?? defaultManifests?.cloudflare ?? null;
  if (!manifest) {
    throw new Error("deployment manifest is unavailable for Admin provider control");
  }
  return manifest;
}

function timingSafeEqualString(left, right) {
  if (typeof left !== "string" || typeof right !== "string") return false;
  const encoder = new TextEncoder();
  const a = encoder.encode(left);
  const b = encoder.encode(right);
  const length = Math.max(a.length, b.length);
  let diff = a.length ^ b.length;
  for (let index = 0; index < length; index += 1) {
    diff |= (a[index] ?? 0) ^ (b[index] ?? 0);
  }
  return diff === 0;
}

function providerOverrideStorage(env) {
  if (env?.PROVIDER_OVERRIDE_STORAGE
    && typeof env.PROVIDER_OVERRIDE_STORAGE.get === "function"
    && typeof env.PROVIDER_OVERRIDE_STORAGE.put === "function") {
    return env.PROVIDER_OVERRIDE_STORAGE;
  }
  if (env?.INFRA_MONITOR
    && typeof env.INFRA_MONITOR.idFromName === "function"
    && typeof env.INFRA_MONITOR.get === "function") {
    const scope = typeof env.FIBRE_ENVIRONMENT === "string" && env.FIBRE_ENVIRONMENT.trim() !== ""
      ? env.FIBRE_ENVIRONMENT.trim()
      : "production";
    const stub = env.INFRA_MONITOR.get(env.INFRA_MONITOR.idFromName(`infra-monitor:${scope}`));
    return {
      async get() {
        const res = await stub.fetch("https://infra-monitor.internal/provider-overrides", { method: "GET" });
        if (!res.ok) throw new Error(`provider override storage read failed (${res.status})`);
        const body = await res.json();
        return body?.value ?? null;
      },
      async put(_key, value) {
        const res = await stub.fetch("https://infra-monitor.internal/provider-overrides", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ value }),
        });
        if (!res.ok) throw new Error(`provider override storage write failed (${res.status})`);
      },
    };
  }
  return {
    get: (key) => fallbackMemoryStore.get(key) ?? null,
    put: (key, value) => { fallbackMemoryStore.set(key, value); },
  };
}

async function liveFallbackChecks(env) {
  const checks = [];
  for (const service of ["world-kernel", "thread-presentation", "birth-center", "asset-generator"]) {
    checks.push(...activeModelProviderFallbackChecks(service));
  }
  if (typeof env?.FIBRE_ENVIRONMENT === "string" && env.FIBRE_ENVIRONMENT.trim() !== "" && env?.INFRA_MONITOR) {
    try {
      const sample = await readAdminInfraMonitor({ env, environment: env.FIBRE_ENVIRONMENT.trim(), force: false });
      for (const check of sample?.sample?.checks ?? []) {
        if (check?.kind === "model_provider" && check?.fallbackActive) {
          checks.push(check);
        }
      }
    } catch { /* Best-effort live fallback overlay; control view still loads from manifest + overrides. */ }
  }
  return checks;
}

export async function readAdminProvidersView(env, { certifications, promptVersion } = {}) {
  const manifest = resolveAdminManifest(env);
  const store = createProviderOverrideStore(providerOverrideStorage(env));
  const [overrideState, fallbackChecks] = await Promise.all([
    store.read(),
    liveFallbackChecks(env),
  ]);
  return buildProvidersControlView({
    manifest,
    overrideState,
    fallbackChecks,
    ...(certifications ? { certifications } : {}),
    ...(promptVersion ? { promptVersion } : {}),
  });
}

export async function applyAdminProviderOverride(request, env, operator, { certifications, promptVersion } = {}) {
  let body = null;
  try { body = await request.json(); } catch { throw new TypeError("provider override body must be JSON"); }
  const manifest = resolveAdminManifest(env);
  const store = createProviderOverrideStore(providerOverrideStorage(env));
  const overrides = await store.setPortOverride({
    manifest,
    serviceId: body?.serviceId,
    port: body?.port,
    integrationId: body?.integrationId ?? null,
    actor: operator,
    reason: body?.reason ?? null,
    ...(certifications ? { certifications } : {}),
    ...(promptVersion ? { promptVersion } : {}),
  });
  const view = buildProvidersControlView({
    manifest,
    overrideState: overrides,
    fallbackChecks: await liveFallbackChecks(env),
    ...(certifications ? { certifications } : {}),
    ...(promptVersion ? { promptVersion } : {}),
  });
  return json(200, { ok: true, overrides, view });
}

export async function applyAdminProviderPause(request, env, operator, { certifications, promptVersion } = {}) {
  let body = null;
  try { body = await request.json(); } catch { throw new TypeError("provider pause body must be JSON"); }
  const manifest = resolveAdminManifest(env);
  const store = createProviderOverrideStore(providerOverrideStorage(env));
  const overrides = await store.setProviderPaused({
    manifest,
    provider: body?.provider,
    paused: body?.paused,
    actor: operator,
    reason: body?.reason ?? null,
  });
  const view = buildProvidersControlView({
    manifest,
    overrideState: overrides,
    fallbackChecks: await liveFallbackChecks(env),
    ...(certifications ? { certifications } : {}),
    ...(promptVersion ? { promptVersion } : {}),
  });
  return json(200, { ok: true, overrides, view });
}

export async function readInternalProviderOverrides(request, env) {
  const expected = typeof env?.FIBRE_PRIVATE_TOKEN === "string" ? env.FIBRE_PRIVATE_TOKEN.trim() : "";
  const supplied = request.headers.get("x-fibre-private-token") ?? "";
  if (expected === "" || !timingSafeEqualString(supplied, expected)) {
    return json(403, { error: "private_token_required" });
  }
  const store = createProviderOverrideStore(providerOverrideStorage(env));
  return json(200, await store.read(), "private, max-age=15");
}
