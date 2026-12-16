// Role in Fibre: Deployment composition (admin-dashboard / cloudflare) for worker (parseAdminActivityQuery, buildAdminActivitySql, normalizeAdminPrincipalEmail, authorizeAdminPrincipal).
// Wires provider-neutral Fibre services to concrete runtime bindings and secrets.
import { normalizeActivityRecord } from "#infra/telemetry";
import { resolveAdminThreadIdentity } from "./thread-identity.mjs";
import { resolveEnvironmentOrigins } from "#infra/deployments/routing/environment-hosts.mjs";
import { parseAdminActivityPage, queryAdminActivityPage } from "./activity-page.mjs";

export const ADMIN_DASHBOARD_VERSION = "fibre-admin-dashboard-v0.3";
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,255}$/u;
const ADMIN_EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/u;
const STATUSES = new Set(["started", "succeeded", "failed", "retrying"]);
const THREAD_IDENTITY_ROUTE = /^\/api\/threads\/([^/]+)\/identity$/u;
const THREAD_PAGE_ROUTE = /^\/thread\/[A-Za-z0-9][A-Za-z0-9._:-]{0,255}$/u;

const ADMIN_PAGES = new Set([
  "/", "/goals", "/society", "/economy", "/conduct", "/providers", "/threads", "/activity", "/appearance",
  "/world-events", "/life", "/model-quality", "/library", "/libraries",
  "/lab/rehearsals", "/lab/model-quality",
  "/ops/births", "/ops/appearance", "/ops/activity",
]);

function isAdminPage(path) {
  return ADMIN_PAGES.has(path) || THREAD_PAGE_ROUTE.test(path);
}

const ACCESS_CACHE = new Map();

function json(status, payload, cacheControl = "no-store") {
  return new Response(JSON.stringify(payload), { status, headers: { "Content-Type":"application/json; charset=utf-8", "Cache-Control":cacheControl, "X-Content-Type-Options":"nosniff", "Referrer-Policy":"no-referrer" } });
}
function id(name, value) { if (typeof value !== "string" || !ID_PATTERN.test(value)) throw new TypeError(`${name} must be a Fibre identifier`); return value; }
function iso(name, value) { if (value === null) return null; if (typeof value !== "string" || Number.isNaN(Date.parse(value))) throw new TypeError(`${name} must be an ISO timestamp`); return new Date(value).toISOString(); }
function positiveLimit(value) { const parsed = Number.parseInt(value ?? "100", 10); if (!Number.isInteger(parsed) || parsed < 1 || parsed > 200) throw new TypeError("limit must be between 1 and 200"); return parsed; }

export function parseAdminActivityQuery(url) {
  const kind = url.searchParams.get("kind") ?? "recent";
  if (!["recent","failures","request","genesis","thread"].includes(kind)) throw new TypeError("unsupported activity view");
  const rawValue = url.searchParams.get("value");
  const value = ["request","genesis","thread"].includes(kind) ? id("activity identity", rawValue) : null;
  const service = url.searchParams.get("service");
  const stage = url.searchParams.get("stage");
  const status = url.searchParams.get("status");
  if (service !== null && service !== "") id("service", service);
  if (stage !== null && stage !== "") id("stage", stage);
  if (status !== null && status !== "" && !STATUSES.has(status)) throw new TypeError("unsupported activity status");
  return Object.freeze({ kind, value, service: service || null, stage: stage || null, status: status || null, before: iso("before", url.searchParams.get("before")), limit: positiveLimit(url.searchParams.get("limit")) });
}

export function buildAdminActivitySql({ environment, query }) {
  id("environment", environment);
  const clauses = ["environment = ?"];
  const bindings = [environment];
  const add = (clause, value) => { clauses.push(clause); bindings.push(value); };
  if (query.kind === "request") add("request_id = ?", query.value);
  if (query.kind === "genesis") add("genesis_id = ?", query.value);
  if (query.kind === "thread") add("thread_id = ?", query.value);
  if (query.kind === "failures") clauses.push("status IN ('failed','retrying')");
  if (query.service) add("service = ?", query.service);
  if (query.stage) add("stage = ?", query.stage);
  if (query.status) add("status = ?", query.status);
  if (query.before) add("occurred_at < ?", query.before);
  const chronological = ["request","genesis","thread"].includes(query.kind);
  bindings.push(query.limit);
  return Object.freeze({ sql:`SELECT record_json FROM fibre_activity_log WHERE ${clauses.join(" AND ")} ORDER BY occurred_at ${chronological ? "ASC" : "DESC"}, recorded_at ${chronological ? "ASC" : "DESC"}, rowid ${chronological ? "ASC" : "DESC"} LIMIT ?`, bindings:Object.freeze(bindings), chronological });
}

function summary(records) {
  const failures = records.filter((record) => record.status === "failed");
  const retrying = records.filter((record) => record.status === "retrying");
  const recovered = new Set();
  for (const failed of failures) if (records.some((record) => record.service === failed.service && record.stage === failed.stage && record.status === "succeeded" && record.occurredAt >= failed.occurredAt)) recovered.add(`${failed.service}:${failed.stage}`);
  let description = `${records.length} record(s)`;
  if (records.length === 0) description = "No matching activity";
  else if (failures.length === 0) description = "No recorded failures in this view";
  else if (recovered.size === failures.length) description = `${failures.length} failure event(s); all represented failed stages recovered`;
  else description = `${failures.length} failure event(s); ${recovered.size} failed stage(s) recovered`;
  return Object.freeze({ records:records.length, failures:failures.length, retrying:retrying.length, recovered:recovered.size, description });
}

async function queryActivity(env, environment, query) {
  if (!env.ACTIVITY_LOG?.prepare) throw new Error("ACTIVITY_LOG binding is unavailable");
  const built = buildAdminActivitySql({ environment, query });
  const result = await env.ACTIVITY_LOG.prepare(built.sql).bind(...built.bindings).all();
  const rows = Array.isArray(result?.results) ? result.results : [];
  return Object.freeze(rows.map((row) => {
    if (typeof row?.record_json !== "string") throw new Error("Activity row lacks record_json");
    return normalizeActivityRecord(JSON.parse(row.record_json));
  }));
}

export function normalizeAdminPrincipalEmail(claims) {
  if (typeof claims?.email !== "string") return null;
  const email = claims.email.trim().toLocaleLowerCase("en-US");
  if (email.length === 0 || email.length > 320 || !ADMIN_EMAIL_PATTERN.test(email)) return null;
  return email;
}

export async function authorizeAdminPrincipal(env, claims) {
  const email = normalizeAdminPrincipalEmail(claims);
  if (email === null) return false;
  if (!env.ACTIVITY_LOG?.prepare) throw new Error("ACTIVITY_LOG binding is unavailable for Admin authorization");
  const result = await env.ACTIVITY_LOG.prepare("SELECT admin FROM fibre_admin_entitlements WHERE email = ? LIMIT 1").bind(email).all();
  const rows = Array.isArray(result?.results) ? result.results : [];
  return rows.length === 1 && rows[0]?.admin === 1;
}

function base64UrlBytes(value) { const padded = value.replace(/-/gu,"+").replace(/_/gu,"/").padEnd(Math.ceil(value.length / 4) * 4,"="); const raw = atob(padded); return Uint8Array.from(raw, (char) => char.charCodeAt(0)); }
function base64UrlJson(value) { return JSON.parse(new TextDecoder().decode(base64UrlBytes(value))); }
function normalizedTeamDomain(value) { if (typeof value !== "string" || value.trim() === "") return null; const url = new URL(value.startsWith("https://") ? value : `https://${value}`); return `${url.protocol}//${url.host}`; }
function expectedAudience(claim, expected) { return Array.isArray(claim) ? claim.includes(expected) : claim === expected; }

export function validateAccessClaims(claims, { audience, issuer, nowSeconds = Math.floor(Date.now()/1000) }) {
  if (!claims || typeof claims !== "object") return false;
  if (!expectedAudience(claims.aud, audience)) return false;
  if (claims.iss !== issuer && claims.iss !== `${issuer}/`) return false;
  if (!Number.isFinite(claims.exp) || claims.exp <= nowSeconds) return false;
  if (Number.isFinite(claims.nbf) && claims.nbf > nowSeconds + 30) return false;
  return true;
}

function accessToken(request) {
  const assertion = request.headers.get("Cf-Access-Jwt-Assertion");
  if (assertion) return assertion;

  const cookie = request.headers.get("Cookie");
  if (!cookie) return null;
  for (const part of cookie.split(";")) {
    const [rawName, ...rest] = part.trim().split("=");
    if (rawName === "CF_Authorization" && rest.length > 0) {
      const value = rest.join("=").trim();
      return value === "" ? null : value;
    }
  }
  return null;
}

async function jwks(teamDomain, fetchImpl) {
  const cached = ACCESS_CACHE.get(teamDomain);
  if (cached && cached.expiresAt > Date.now()) return cached.keys;
  const response = await fetchImpl(`${teamDomain}/cdn-cgi/access/certs`, {
    headers:{ Accept:"application/json" },
    signal:AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error("Cloudflare Access certificate fetch failed");
  const payload = await response.json().catch(() => null);
  if (!Array.isArray(payload?.keys)) throw new Error("Cloudflare Access certificate response is invalid");
  ACCESS_CACHE.set(teamDomain, { keys:payload.keys, expiresAt:Date.now()+300000 });
  return payload.keys;
}

export async function authenticateAccessRequest(request, env, { fetchImpl = globalThis.fetch } = {}) {
  const audience = env.FIBRE_ACCESS_AUD;
  const teamDomain = normalizedTeamDomain(env.FIBRE_ACCESS_TEAM_DOMAIN);
  if (typeof audience !== "string" || audience.trim() === "" || teamDomain === null) return null;
  const token = accessToken(request);
  if (!token) return null;
  const parts = token.split("."); if (parts.length !== 3) return null;
  let header, claims, signature;
  try { header = base64UrlJson(parts[0]); claims = base64UrlJson(parts[1]); signature = base64UrlBytes(parts[2]); } catch { return null; }
  if (header.alg !== "RS256" || typeof header.kid !== "string") return null;
  const keys = await jwks(teamDomain, fetchImpl);
  const jwk = keys.find((candidate) => candidate.kid === header.kid);
  if (!jwk) return null;
  const key = await crypto.subtle.importKey("jwk", jwk, { name:"RSASSA-PKCS1-v1_5", hash:"SHA-256" }, false, ["verify"]);
  const valid = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, signature, new TextEncoder().encode(`${parts[0]}.${parts[1]}`));
  if (!valid || !validateAccessClaims(claims, { audience, issuer:teamDomain })) return null;
  return claims;
}

function secureAsset(response) {
  const headers = new Headers(response.headers);
  headers.set("Cache-Control","no-store");
  headers.set("X-Content-Type-Options","nosniff"); headers.set("Referrer-Policy","no-referrer"); headers.set("X-Frame-Options","DENY");
  headers.set("Content-Security-Policy","default-src 'self'; script-src 'self' https://static.cloudflareinsights.com; style-src 'self'; img-src 'self' data: https://tile.openstreetmap.org; connect-src 'self' https://cloudflareinsights.com; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
  return new Response(response.body, { status:response.status, statusText:response.statusText, headers });
}

export function createAdminDashboardWorker({ authenticate = authenticateAccessRequest, authorize = authorizeAdminPrincipal, resolveIdentity = resolveAdminThreadIdentity } = {}) {
  return Object.freeze({
    async fetch(request, env) {
      const url = new URL(request.url);
      if (request.method === "GET" && url.pathname === "/healthz") {
        const build = env.CF_VERSION_METADATA ?? {};
        const hosts = typeof env.FIBRE_ENVIRONMENT === "string"
          ? resolveEnvironmentOrigins(env.FIBRE_ENVIRONMENT)
          : null;
        return json(200, {
          ok:true,
          service:"admin-dashboard",
          environment:env.FIBRE_ENVIRONMENT??null,
          hosts,
          deploymentGitSha:env.FIBRE_DEPLOYMENT_GIT_SHA??null,
          version:ADMIN_DASHBOARD_VERSION,
          buildId:build.id ?? null,
          buildTag:build.tag ?? null,
          builtAt:build.timestamp ?? null,
        });
      }
      let principal = null;
      try { principal = await authenticate(request, env); } catch { principal = null; }
      if (!principal) return json(403, { error:"access_required" });
      let isAdmin = false;
      try { isAdmin = await authorize(env, principal); }
      catch { return json(503, { error:"admin_authorization_unavailable" }); }
      if (!isAdmin) return json(403, { error:"admin_required" });

      const identityMatch = url.pathname.match(THREAD_IDENTITY_ROUTE);
      if (identityMatch !== null && request.method === "GET") {
        try {
          const environment = id("FIBRE_ENVIRONMENT", env.FIBRE_ENVIRONMENT);
          const threadId = id("threadId", decodeURIComponent(identityMatch[1]));
          const identity = await resolveIdentity({ environment, threadId });
          if (identity === null) return json(404, { error:"thread_not_found" });
          return json(200, { contract:"fibre-admin-thread-identity-v0.1", environment, resolvedAt:new Date().toISOString(), identity });
        } catch (error) { return json(error instanceof TypeError ? 400 : 503, { error:error instanceof TypeError ? "invalid_thread" : "thread_identity_unavailable", detail:error.message }); }
      }

      if (url.pathname === "/api/activity/page" && request.method === "GET") {
        try {
          const query = parseAdminActivityQuery(url);
          const page = parseAdminActivityPage(url);
          const environment = id("FIBRE_ENVIRONMENT", env.FIBRE_ENVIRONMENT);
          const result = await queryAdminActivityPage(env, environment, query, page);
          return json(200, {
            contract:"fibre-admin-activity-page-v0.2",
            environment,
            hosts:resolveEnvironmentOrigins(environment),
            queriedAt:new Date().toISOString(),
            query,
            mode:page.mode,
            summary:summary(result.records),
            records:result.records,
            headCursor:result.headCursor,
            prevCursor:result.prevCursor,
            nextCursor:result.nextCursor,
            total:result.total,
            totalPages:result.totalPages,
            pageSize:result.pageSize,
          });
        } catch (error) { return json(error instanceof TypeError ? 400 : 503, { error:error instanceof TypeError ? "invalid_query" : "activity_unavailable", detail:error.message }); }
      }

      if (url.pathname === "/api/activity" && request.method === "GET") {
        try {
          const query = parseAdminActivityQuery(url);
          const environment = id("FIBRE_ENVIRONMENT", env.FIBRE_ENVIRONMENT);
          const records = await queryActivity(env, environment, query);
          return json(200, { contract:ADMIN_DASHBOARD_VERSION, environment, hosts:resolveEnvironmentOrigins(environment), queriedAt:new Date().toISOString(), query, summary:summary(records), records });
        } catch (error) { return json(error instanceof TypeError ? 400 : 503, { error:error instanceof TypeError ? "invalid_query" : "activity_unavailable", detail:error.message }); }
      }
      if (url.pathname.startsWith("/api/")) return json(404, { error:"not_found" });
      if (!env.ASSETS?.fetch) return json(503, { error:"assets_unavailable" });
      const assetRequest = isAdminPage(url.pathname)
        ? new Request(new URL("/", request.url), request)
        : request;
      return secureAsset(await env.ASSETS.fetch(assetRequest));
    },
  });
}

export default createAdminDashboardWorker();
