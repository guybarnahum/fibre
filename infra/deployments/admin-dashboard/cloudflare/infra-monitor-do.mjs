// Role in Fibre: Deployment composition (admin-dashboard / cloudflare) for infra monitor do (FibreAdminInfraMonitor).
// Wires provider-neutral Fibre services to concrete runtime bindings and secrets.
import { sampleCloudflareResourceHealth } from "#infra/providers/cloudflare";
import { monitorConfig } from "./infra-monitor.mjs";

const SAMPLE_KEY = "sample";
const PROVIDER_OVERRIDES_KEY = "provider_overrides_v1";

function nonEmpty(name, value) {
  if (typeof value !== "string" || value.trim() === "") {
    throw new TypeError(`${name} must be a non-empty string`);
  }
  return value.trim();
}

function json(status, payload) {
  return new Response(JSON.stringify(payload), {
    status,
    headers:{ "Content-Type":"application/json; charset=utf-8", "Cache-Control":"no-store" },
  });
}

function fresh(sample, ttlMs, nowMs) {
  const sampledMs = Date.parse(sample?.observedAt ?? "");
  return Number.isFinite(sampledMs) && nowMs - sampledMs < ttlMs;
}

function fullPayload({ environment, sample, cached, ttlMs, stale = false, error = null }) {
  return Object.freeze({
    contract:"fibre-admin-infra-monitor-v0.2",
    environment,
    cached,
    stale,
    cacheTtlSeconds:ttlMs / 1000,
    sample:sample ?? null,
    error:error ? Object.freeze({ message:error.message }) : null,
  });
}

function publicSummary({ environment, sample, ttlMs, nowMs }) {
  const isStale = !sample || !fresh(sample, ttlMs, nowMs);
  return Object.freeze({
    contract:"fibre-infra-health-summary-v0.1",
    environment,
    observedAt:sample?.observedAt ?? null,
    level:sample?.level ?? "unavailable",
    stale:isStale,
    cacheTtlSeconds:ttlMs / 1000,
  });
}

export class FibreAdminInfraMonitor {
  constructor(state, env) {
    this.state = state;
    this.env = env;
    this.fetchImpl = globalThis.fetch;
    this.samplingPromise = null;
  }

  async sample({ environment, force, now = new Date() }) {
    const config = monitorConfig(this.env);
    const prior = await this.state.storage.get(SAMPLE_KEY) ?? null;
    if (!force && fresh(prior, config.ttlMs, now.getTime())) {
      return fullPayload({ environment, sample:prior, cached:true, ttlMs:config.ttlMs });
    }
    if (!this.samplingPromise) {
      this.samplingPromise = sampleCloudflareResourceHealth({
        accountId:config.accountId,
        apiToken:config.apiToken,
        environment,
        d1Resources:config.d1Resources,
        limits:config.limits,
        now,
        fetchImpl:this.fetchImpl,
      }).then(async (sample) => {
        await this.state.storage.put(SAMPLE_KEY, sample);
        return sample;
      }).finally(() => { this.samplingPromise = null; });
    }
    try {
      const sample = await this.samplingPromise;
      return fullPayload({ environment, sample, cached:false, ttlMs:config.ttlMs });
    } catch (error) {
      if (prior) return fullPayload({ environment, sample:prior, cached:true, stale:true, error, ttlMs:config.ttlMs });
      throw error;
    }
  }

  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === "/provider-overrides") {
      if (request.method === "GET") {
        const value = await this.state.storage.get(PROVIDER_OVERRIDES_KEY) ?? null;
        return json(200, { value });
      }
      if (request.method === "PUT") {
        let body = null;
        try { body = await request.json(); } catch { return json(400, { error: "invalid_json" }); }
        await this.state.storage.put(PROVIDER_OVERRIDES_KEY, body?.value ?? null);
        return json(200, { ok: true, value: body?.value ?? null });
      }
      return json(405, { error: "method_not_allowed" });
    }
    const environment = nonEmpty("environment", url.searchParams.get("environment"));
    const config = monitorConfig(this.env);
    if (request.method === "GET" && url.pathname === "/cached") {
      const sample = await this.state.storage.get(SAMPLE_KEY) ?? null;
      return json(200, publicSummary({ environment, sample, ttlMs:config.ttlMs, nowMs:Date.now() }));
    }
    if (url.pathname === "/sample" && (request.method === "GET" || request.method === "POST")) {
      try { return json(200, await this.sample({ environment, force:request.method === "POST" })); }
      catch (error) { return json(503, { error:"infra_monitor_unavailable", detail:error.message }); }
    }
    return json(404, { error:"not_found" });
  }
}
