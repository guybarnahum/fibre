// Role in Fibre: Deployment composition (admin-dashboard / cloudflare) for admin worker (readAdminCanonicalPhoto, proxyAdminLive, proxyFinCardVerify, proxyFidReissue, readAdminEconomyOverview).
// Authenticated operator edge gateway: validates Cloudflare Access + admin entitlement, then routes
// admin dashboard API calls across WORLD_KERNEL, THREAD_PRESENTATION, FIBRE_IDENTITY_AUTHORITY,
// BIRTH_CENTER, LIBRARY, WORK_MARKET, BANKING, PAYMENTS, and ADMIN_LIVE Durable Objects.
//
// Security & HTTP invariants:
// - Every `/api/*` route fails closed through `adminPrincipal` (Access JWT + D1 entitlement).
// - Only `/internal/infra-health` bypasses interactive Access auth (for service-to-service health).
// - All API and proxied asset responses disable MIME sniffing (`nosniff`) and referrers (`no-referrer`).
import { reverseGeoNamesPlace, searchGeoNamesPlaces } from "#integrations/geography/geonames.mjs";
import { createCloudflareObjectPort } from "#infra/providers/cloudflare";

import baseWorker, {
  authenticateAccessRequest,
  authorizeAdminPrincipal,
  normalizeAdminPrincipalEmail,
} from "./worker.mjs";
import { readAdminInfraMonitor, readCachedInfraHealth } from "./infra-monitor.mjs";
import { readAdminAppearanceCoverage } from "./appearance-coverage.mjs";
import {createCloudflareAgeAnchorAdapter} from "./visual-age-anchors.mjs";
import {
  admitAdminPopulationLabCalibration,
  approveAdminPopulationLabCalibration,
  createAdminPopulationLabCalibrationCandidate,
  deleteAdminPopulationLabComparisonAlignment,
  decideAdminPopulationLabVisualReview,
  deleteAdminPopulationLabExperiment,
  launchAdminPopulationLabExperiment,
  launchAdminPopulationLabShadowExperiment,
  launchAdminPopulationLabVisualExperiment,
  listAdminPopulationLabExperiments,
  readAdminPopulationLabExperiment,
  readAdminPopulationLabComparison,
  readAdminPopulationLabCalibrationApproval,
  readAdminPopulationLabImage,
  readAdminPopulationLabReport,
  readAdminPopulationLabVisualReview,
  recordAdminPopulationLabComparisonAlignment,
  recordAdminPopulationLabVisualReview,
  reopenAdminPopulationLabVisualReview,
  rerunAdminPopulationLabExperiment,
} from "./appearance-experiments.mjs";
import {
  attachAdminMigrationSummary,
  optionalAdminThreadMigration,
  optionalAdminThreadPopulationContext,
} from "./thread-migrations.mjs";
import { readAdminThreadPopulation, readAdminThreadPopulationThread } from "./thread-population.mjs";
import {
  combineAdminThreadIdentity,
  resolveAdminThreadIdentity,
  resolveAdminWorldThreadIdentity,
} from "./thread-identity.mjs";

export { FibreAdminInfraMonitor } from "./infra-monitor-do.mjs";

// ---------------------------------------------------------------------------
// Route Patterns
// ---------------------------------------------------------------------------

const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,255}$/u;
const THREAD_IDENTITY_ROUTE = /^\/api\/threads\/([^/]+)\/identity$/u;
const THREAD_CANONICAL_PHOTO_ROUTE = /^\/api\/threads\/([^/]+)\/canonical-photo\/([^/]+)$/u;
const THREAD_OBSERVATORY_ROUTE = /^\/api\/threads\/([^/]+)\/observatory$/u;
const THREAD_JOURNAL_ROUTE = /^\/api\/threads\/([^/]+)\/journal$/u;
const THREAD_MEETING_ROUTE = /^\/api\/threads\/([^/]+)\/meet-threads$/u;
const THREAD_REPAIR_ROUTE = /^\/api\/threads\/([^/]+)\/repair$/u;
const THREAD_AGE_ANCHORS_ROUTE = /^\/api\/threads\/([^/]+)\/age-anchors$/u;
const THREAD_AGE_ANCHOR_CLEANUP_ROUTE = /^\/api\/threads\/([^/]+)\/age-anchors\/cleanup$/u;
const THREAD_AGE_ANCHOR_CANONICAL_ROUTE = /^\/api\/threads\/([^/]+)\/age-anchors\/canonical$/u;
const THREAD_AGE_ANCHOR_CANDIDATE_ROUTE = /^\/api\/threads\/([^/]+)\/age-anchors\/candidates\/([^/]+)(\/portrait|\/admit|\/discard)?$/u;
const THREAD_AGE_ANCHOR_PORTRAIT_ROUTE = /^\/api\/threads\/([^/]+)\/age-anchors\/portraits\/([^/]+)$/u;
const THREAD_FID_REISSUE_ROUTE = /^\/api\/threads\/([^/]+)\/fid\/reissue$/u;
const THREAD_FID_PHOTO_CORRECTION_ROUTE = /^\/api\/threads\/([^/]+)\/fid\/photo-corrections\/([^/]+)(\/preview|\/canonical|\/approve)?$/u;
const FIN_VERIFY_ROUTE = "/api/fid/verify";
const THREAD_ASSET_ROUTE = /^\/api\/thread-assets\/([^/]+)$/u;
const THREAD_POPULATION_ROUTE = "/api/threads/population";
const WORLD_EVENTS_ROUTE = "/api/world-events";
const APPEARANCE_COVERAGE_ROUTE = "/api/appearance/coverage";
const APPEARANCE_EXPERIMENTS_ROUTE = "/api/appearance/experiments";
const APPEARANCE_EXPERIMENT_ROUTE = /^\/api\/appearance\/experiments\/([^/]+)$/u;
const APPEARANCE_EXPERIMENT_REPORT_ROUTE = /^\/api\/appearance\/experiments\/([^/]+)\/report$/u;
const APPEARANCE_EXPERIMENT_COMPARE_ROUTE = /^\/api\/appearance\/experiments\/([^/]+)\/compare$/u;
const APPEARANCE_EXPERIMENT_IMAGE_ROUTE = /^\/api\/appearance\/experiments\/([^/]+)\/image\/(\d{3})\/(geometry|portrait)$/u;
const APPEARANCE_EXPERIMENT_ALIGNMENT_ROUTE = /^\/api\/appearance\/experiments\/([^/]+)\/alignment\/(geometry|portrait)\/(\d{3})$/u;
const APPEARANCE_EXPERIMENT_VISUAL_ROUTE = /^\/api\/appearance\/experiments\/([^/]+)\/visuals$/u;
const APPEARANCE_EXPERIMENT_REVIEW_ROUTE = /^\/api\/appearance\/experiments\/([^/]+)\/review$/u;
const APPEARANCE_EXPERIMENT_REVIEW_DECISION_ROUTE = /^\/api\/appearance\/experiments\/([^/]+)\/review\/decision$/u;
const APPEARANCE_EXPERIMENT_REVIEW_REOPEN_ROUTE = /^\/api\/appearance\/experiments\/([^/]+)\/review\/reopen$/u;
const APPEARANCE_EXPERIMENT_RERUN_ROUTE = /^\/api\/appearance\/experiments\/([^/]+)\/rerun$/u;
const APPEARANCE_EXPERIMENT_SHADOW_ROUTE = /^\/api\/appearance\/experiments\/([^/]+)\/shadow$/u;
const APPEARANCE_EXPERIMENT_CANDIDATE_ROUTE = /^\/api\/appearance\/experiments\/([^/]+)\/candidate$/u;
const APPEARANCE_EXPERIMENT_APPROVAL_ROUTE = /^\/api\/appearance\/experiments\/([^/]+)\/approval$/u;
const APPEARANCE_EXPERIMENT_ADMISSION_ROUTE = /^\/api\/appearance\/experiments\/([^/]+)\/admission$/u;
const THREAD_LABELS_ROUTE = "/api/threads/labels";
const THREAD_POPULATION_ENTRY_ROUTE = /^\/api\/threads\/([^/]+)\/population$/u;
const THREAD_BIRTH_ROUTE = "/api/threads/births";
const THREAD_BIRTH_ITEM_ROUTE = /^\/api\/threads\/births\/([A-Za-z0-9][A-Za-z0-9._:-]{0,127})(?:\/(resume|abandon|place))?$/u;
const THREAD_STILLBORN_BIRTHS_ROUTE = "/api/threads/births/stillborn";
const THREAD_BIRTH_INSPECTION_ROUTE = /^\/api\/threads\/births\/develop\/([A-Za-z0-9][A-Za-z0-9._:-]{0,127})\/inspection$/u;
const THREAD_BIRTHPLACES_ROUTE = "/api/threads/births/places";
const THREAD_BIRTH_PLACE_SEARCH_ROUTE = "/api/threads/births/place-search";
const INFRA_MONITOR_ROUTE = "/api/infra-monitor";
const LIBRARY_CATALOG_ROUTE = "/api/library/catalog";
const LIBRARY_EDITION_TEXT_ROUTE = /^\/api\/library\/editions\/([A-Za-z0-9_-]{8,128})\/text$/u;
const ECONOMY_OVERVIEW_ROUTE = "/api/economy/overview";
const ADMIN_LIVE_ROUTE = "/api/live";
const INFRA_HEALTH_ROUTE = "/internal/infra-health";

// ---------------------------------------------------------------------------
// Response Helpers, Path Validation, Auth Gate & Service Bindings
// ---------------------------------------------------------------------------

function json(status, payload, cacheControl = "no-store") {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": cacheControl,
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
    },
  });
}

function id(name, value) {
  if (typeof value !== "string" || !ID_PATTERN.test(value)) throw new TypeError(`${name} must be a Fibre identifier`);
  return value;
}

function decodeId(name, rawSegment) {
  let decoded;
  try { decoded = decodeURIComponent(rawSegment); }
  catch { throw new TypeError(`${name} contains malformed percent-encoding`); }
  return id(name, decoded);
}

async function adminPrincipal(request, env) {
  let principal = null;
  try { principal = await authenticateAccessRequest(request, env); } catch { /* Fail closed: invalid/expired Access JWT maps to HTTP 403 below. */ }
  if (!principal) return { response: json(403, { error: "access_required" }) };
  try {
    if (!await authorizeAdminPrincipal(env, principal)) return { response: json(403, { error: "admin_required" }) };
  } catch {
    return { response: json(503, { error: "admin_authorization_unavailable" }) };
  }
  return { response: null, principal };
}

function serviceBinding(env, name) {
  const binding = env?.[name];
  if (!binding?.fetch) throw new Error(`${name} binding is unavailable`);
  return binding;
}

function bindingFetch(env, name) {
  const binding = serviceBinding(env, name);
  return (input, init) => binding.fetch(new Request(input, init));
}

function presentationBinding(env) {
  return serviceBinding(env, "THREAD_PRESENTATION");
}

function privateToken(env) {
  const value = typeof env?.FIBRE_PRIVATE_TOKEN === "string" ? env.FIBRE_PRIVATE_TOKEN.trim() : "";
  if (value.length < 16) throw new Error("Fibre private service token is unavailable");
  return value;
}

// ---------------------------------------------------------------------------
// Downstream Service Proxies (World, Presentation, Identity, Birth, Economy)
// ---------------------------------------------------------------------------

function adminIdentity(identity) {
  return Object.freeze({
    ...identity,
    assets: Object.freeze((identity.assets ?? []).map((asset) => Object.freeze({
      ...asset,
      url: asset.source === "current_public_presentation"
        ? `/api/thread-assets/${encodeURIComponent(asset.objectRef)}`
        : asset.source === "world_embodiment" && asset.role === "canonical_portrait"
          && identity.visualIdentity?.referenceObjectRefs?.includes(asset.objectRef)
          ? `/api/threads/${encodeURIComponent(identity.threadId)}/canonical-photo/${encodeURIComponent(asset.objectRef)}`
          : null,
      deliveryStatus: asset.source === "current_public_presentation" ? "published" : "world_only",
    }))),
  });
}

export async function readAdminCanonicalPhoto(env, threadId, objectRef) {
  const world = await resolveAdminWorldThreadIdentity({
    threadId, fetchImpl: bindingFetch(env, "WORLD_KERNEL"),
  });
  if (world === null) return json(404, { error:"thread_not_found" });
  const portrait = (world.embodiments ?? []).find((item) =>
    item.kind === "portrait"
    && item.status === "available"
    && item.visibility === "public"
    && item.asset?.referenceObjectRef === objectRef
    && item.asset?.mediaType?.startsWith("image/"));
  if (!portrait) return json(404, { error:"canonical_photo_not_found" });
  const stored = await createCloudflareObjectPort(env.PRESENTATION_OBJECTS).get(objectRef);
  if (stored === null) return json(404, { error:"canonical_photo_unavailable" });
  if(portrait.asset.sha256 && portrait.asset.sha256.replace(/^sha256:/u,"")
      !==stored.digest.replace(/^sha256:/u,"")){
    return json(409, { error:"canonical_photo_digest_mismatch" });
  }
  return new Response(stored.bytes, {
    headers:{
      "Content-Type":portrait.asset.mediaType,
      "Cache-Control":"private, no-store",
      "X-Content-Type-Options":"nosniff",
    },
  });
}

export async function proxyAdminLive(request, env) {
  const namespace = env?.ADMIN_LIVE;
  if (!namespace?.getByName) throw new Error("ADMIN_LIVE binding is unavailable");
  return namespace.getByName("admin").fetch(request);
}

async function proxyAsset(request, env, objectRef) {
  const upstream = await presentationBinding(env).fetch(new Request(
    `https://thread-presentation.internal/api/assets/${encodeURIComponent(objectRef)}`,
    {
      method: "GET",
      headers: { Accept: request.headers.get("Accept") ?? "*/*" },
    },
  ));
  const headers = new Headers(upstream.headers);
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Referrer-Policy", "no-referrer");
  headers.delete("Access-Control-Allow-Origin");
  return new Response(upstream.body, {
    status: upstream.status,
    statusText: upstream.statusText,
    headers,
  });
}

async function proxyThreadJournal(env, threadId) {
  const upstream = await serviceBinding(env, "WORLD_KERNEL").fetch(new Request(
    `https://world.internal/internal/threads/${encodeURIComponent(threadId)}/journal`,
    { headers:{ Accept:"application/json", "x-fibre-private-token":privateToken(env) } },
  ));
  const payload = await upstream.text();
  return new Response(payload, {
    status:upstream.status,
    headers:{
      "Content-Type":"application/json; charset=utf-8",
      "Cache-Control":"no-store",
      "X-Content-Type-Options":"nosniff",
      "Referrer-Policy":"no-referrer",
    },
  });
}

async function proxyThreadMeeting(request, env, initiatorThreadId) {
  let input;
  try { input = await request.json(); }
  catch { return json(400, { error:"invalid_thread_meeting", detail:"meeting request must be JSON" }); }
  if (!input || typeof input !== "object" || Array.isArray(input) || Object.keys(input).length !== 0) {
    return json(400, {
      error:"invalid_thread_meeting",
      detail:"meeting request no longer selects counterparties; send an empty object",
    });
  }
  const upstream = await serviceBinding(env, "WORLD_KERNEL").fetch(new Request(
    "https://world.internal/internal/social-meeting",
    {
      method:"POST",
      headers:{
        Accept:"application/json",
        "Content-Type":"application/json",
        "x-fibre-private-token":privateToken(env),
      },
      body:JSON.stringify({ initiatorThreadId }),
    },
  ));
  const payload = await upstream.text();
  return new Response(payload, {
    status:upstream.status,
    headers:{
      "Content-Type":"application/json; charset=utf-8",
      "Cache-Control":"no-store",
      "X-Content-Type-Options":"nosniff",
      "Referrer-Policy":"no-referrer",
    },
  });
}

async function proxyWorldEvents(env,hours){
  const upstream=await serviceBinding(env,"WORLD_KERNEL").fetch(new Request(
    `https://world.internal/internal/world-events/overview?hours=${hours}`,{
      headers:{Accept:"application/json","x-fibre-private-token":privateToken(env)},
    },
  ));
  return new Response(upstream.body,{
    status:upstream.status,
    headers:{
      "Content-Type":"application/json; charset=utf-8",
      "Cache-Control":"no-store",
      "X-Content-Type-Options":"nosniff",
      "Referrer-Policy":"no-referrer",
    },
  });
}

async function proxyThreadObservatory(env, threadId, view=null) {
  const suffix=["current","origins","body"].includes(view)?"?view="+view:"";
  const upstream = await serviceBinding(env, "WORLD_KERNEL").fetch(new Request(
    `https://world.internal/internal/threads/${encodeURIComponent(threadId)}/observatory${suffix}`,
    { headers:{ Accept:"application/json", "x-fibre-private-token":privateToken(env) } },
  ));
  const payload = await upstream.text();
  return new Response(payload, {
    status:upstream.status,
    headers:{
      "Content-Type":"application/json; charset=utf-8",
      "Cache-Control":"no-store",
      "X-Content-Type-Options":"nosniff",
      "Referrer-Policy":"no-referrer",
    },
  });
}

async function proxyThreadRepair(request, env, threadId) {
  let token;
  try { token = privateToken(env); }
  catch { return json(503, { error:"thread_repair_not_configured" }); }
  const init = {
    method:request.method,
    headers:{
      Accept:"application/json",
      "x-fibre-private-token":token,
      ...(request.method === "POST" ? { "content-type":"application/json" } : {}),
    },
  };
  if (request.method === "POST") init.body = await request.text();
  const upstream = await serviceBinding(env, "WORLD_KERNEL").fetch(new Request(
    `https://world.internal/internal/threads/${encodeURIComponent(threadId)}/repair`,
    init,
  ));
  const payload = await upstream.text();
  return new Response(payload, {
    status:upstream.status,
    headers:{
      "Content-Type":"application/json; charset=utf-8",
      "Cache-Control":"no-store",
      "X-Content-Type-Options":"nosniff",
      "Referrer-Policy":"no-referrer",
    },
  });
}

export async function proxyFinCardVerify(request, env) {
  const side = new URL(request.url).searchParams.get("side");
  if (side !== "front" && side !== "back") return json(400, { error:"invalid_fid_side" });

  const upstream = await serviceBinding(env, "FIBRE_IDENTITY_AUTHORITY").fetch(new Request(
    `https://fibre-identity-authority.internal/internal/fid/cards/verify?side=${encodeURIComponent(side)}`,
    {
      method:"POST",
      headers:{
        Accept:"application/json",
        "Content-Type":"image/png",
        "x-fibre-private-token":privateToken(env),
      },
      body:await request.arrayBuffer(),
    },
  ));
  const payload = await upstream.json().catch(() => null);
  if (!upstream.ok || payload === null) {
    return json(upstream.ok ? 502 : upstream.status, payload ?? { error:"fid_verify_invalid_response" });
  }
  return json(200, payload);
}

export async function proxyFidReissue(request, env, threadId) {
  let input;
  try { input = await request.json(); }
  catch { return json(400, { error:"invalid_fid_reissue", detail:"FID reissue request must be JSON" }); }
  if (!input || typeof input !== "object" || Array.isArray(input) || Object.keys(input).join(",") !== "idempotencyKey") {
    return json(400, { error:"invalid_fid_reissue", detail:"FID reissue request must contain exactly idempotencyKey" });
  }
  const idempotencyKey = id("idempotencyKey", input.idempotencyKey);
  let presentation;
  try { presentation = serviceBinding(env, "THREAD_PRESENTATION"); }
  catch {
    return json(503, {
      error:"fid_reissue_not_configured",
      detail:"Thread Presentation is not deployed in this environment.",
    });
  }
  const upstream = await presentation.fetch(new Request(
    "https://thread-presentation.internal/internal/fid/reconcile",
    {
      method:"POST",
      headers:{
        Accept:"application/json",
        "Content-Type":"application/json",
        "x-fibre-private-token":privateToken(env),
      },
      body:JSON.stringify({ threadId, idempotencyKey, mode:"reissue" }),
    },
  ));
  const payload = await upstream.json().catch(() => null);
  if (!upstream.ok || payload?.ok !== true || !payload.result) {
    return json(upstream.status, payload ?? { error:"fid_reissue_invalid_response" });
  }
  return json(upstream.status, payload.result);
}

export async function proxyFidPhotoCorrection(request,env,threadId,correctionId,action=null){
  const path=`/internal/fid/threads/${encodeURIComponent(threadId)}/photo-corrections/${encodeURIComponent(correctionId)}${action??""}`;
  const upstream=await serviceBinding(env,"FIBRE_IDENTITY_AUTHORITY").fetch(new Request(
    `https://fibre-identity-authority.internal${path}`,{
      method:request.method,
      headers:{Accept:(action==="/preview"||action==="/canonical")?"image/png":"application/json",
        "x-fibre-private-token":privateToken(env)},
    },
  ));
  if((action==="/preview"||action==="/canonical") && upstream.ok){
    return new Response(await upstream.arrayBuffer(),{
      status:upstream.status,
      headers:{
        "Content-Type":"image/png",
        "Cache-Control":"no-store",
        "X-Content-Type-Options":"nosniff",
        "Referrer-Policy":"no-referrer",
      },
    });
  }
  return new Response(await upstream.text(),{
    status:upstream.status,
    headers:{
      "Content-Type":"application/json; charset=utf-8",
      "Cache-Control":"no-store",
      "X-Content-Type-Options":"nosniff",
      "Referrer-Policy":"no-referrer",
    },
  });
}

function geoNamesUsername(env) {
  const value = typeof env?.GEONAMES_USERNAME === "string" ? env.GEONAMES_USERNAME.trim() : "";
  return value === "" ? null : value;
}

async function searchBirthPlaces(request, env) {
  const input = new URL(request.url).searchParams;
  const q = input.get("q")?.trim() ?? "";
  const lat = input.get("lat");
  const long = input.get("long");
  const reverse = lat !== null || long !== null;
  if ((q !== "" && reverse) || (q === "" && !reverse)) {
    return json(400, { error:"invalid_place_search", detail:"Provide either q or lat/long." });
  }

  const username = geoNamesUsername(env);
  if (username === null) {
    return json(503, { error:"place_search_not_configured", detail:"GeoNames place search is not configured." });
  }

  try {
    if (reverse) {
      const latitude = Number(lat);
      const longitude = Number(long);
      if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90 || !Number.isFinite(longitude) || longitude < -180 || longitude > 180) {
        return json(400, { error:"invalid_place_search", detail:"lat/long are invalid." });
      }
      const place = await reverseGeoNamesPlace({ lat:latitude, long:longitude, username });
      return json(200, { ok:true, places:place === null ? [] : [place] });
    }

    if (q.length < 2 || q.length > 256) return json(200, { ok:true, places:[] });
    const places = await searchGeoNamesPlaces({ query:q, username, maxRows:8 });
    return json(200, { ok:true, places });
  } catch {
    return json(502, { error:"place_search_unavailable", detail:"GeoNames place search failed." });
  }
}

async function proxyBirthCenter(request,env,path){
  const method=request.method;
  const upstream=await serviceBinding(env,"BIRTH_CENTER").fetch(new Request(
    "https://birth-center.internal"+path,{
      method,
      headers:{Accept:"application/json",
        ...(method==="POST"?{"Content-Type":"application/json"}:{}),
        "x-fibre-private-token":privateToken(env)},
      ...(method==="POST"?{body:await request.text()}:{}),
    }));
  return new Response(await upstream.text(),{
    status:upstream.status,
    headers:{
      "Content-Type":"application/json; charset=utf-8",
      "Cache-Control":"no-store",
      "X-Content-Type-Options":"nosniff",
      "Referrer-Policy":"no-referrer",
    },
  });
}

async function proxyBirthCenterGet(env, pathname) {
  const upstream = await serviceBinding(env, "BIRTH_CENTER").fetch(new Request(
    `https://birth-center.internal${pathname}`,
    {
      method:"GET",
      headers:{
        Accept:"application/json",
        "x-fibre-private-token":privateToken(env),
      },
    },
  ));
  const payload = await upstream.text();
  return new Response(payload, {
    status:upstream.status,
    headers:{
      "Content-Type":"application/json; charset=utf-8",
      "Cache-Control":"no-store",
      "X-Content-Type-Options":"nosniff",
      "Referrer-Policy":"no-referrer",
    },
  });
}

async function birthCenterStillborn(env) {
  const response = await serviceBinding(env, "BIRTH_CENTER").fetch(new Request(
    "https://birth-center.internal/internal/births/stillborn",
    {
      method:"GET",
      headers:{
        Accept:"application/json",
        "x-fibre-private-token":privateToken(env),
      },
    },
  ));
  const payload = await response.json().catch(() => null);
  if (!response.ok) throw new Error(payload?.error?.detail ?? payload?.error ?? `HTTP ${response.status}`);
  if (!Array.isArray(payload?.births)) throw new Error("Birth Center stillborn response is invalid");
  return payload.births;
}

async function threadRegistry(env, limit) {
  const response = await serviceBinding(env, "WORLD_KERNEL").fetch(new Request(
    `https://world.internal/internal/thread-directory/search?limit=${encodeURIComponent(String(limit))}`,
    { headers:{ Accept:"application/json", "x-fibre-private-token":privateToken(env) } },
  ));
  const payload = await response.json().catch(() => null);
  if (!response.ok) throw new Error(payload?.error?.detail ?? payload?.error?.code ?? `HTTP ${response.status}`);
  if (!Array.isArray(payload?.threads)) throw new Error("World Thread Registry response is invalid");
  return payload.threads;
}

async function threadRegistryEntries(env, threadIds) {
  const response = await serviceBinding(env, "WORLD_KERNEL").fetch(new Request(
    "https://world.internal/internal/thread-directory/entries",
    {
      method:"POST",
      headers:{
        Accept:"application/json",
        "Content-Type":"application/json",
        "x-fibre-private-token":privateToken(env),
      },
      body:JSON.stringify({ threadIds }),
    },
  ));
  const payload = await response.json().catch(() => null);
  if (!response.ok) throw new Error(payload?.error?.detail ?? payload?.error?.code ?? `HTTP ${response.status}`);
  if (!Array.isArray(payload?.threads)) throw new Error("World Thread Registry batch response is invalid");
  return payload.threads;
}

async function threadRegistryEntry(env, threadId) {
  const response = await serviceBinding(env, "WORLD_KERNEL").fetch(new Request(
    `https://world.internal/internal/thread-directory/entry/${encodeURIComponent(threadId)}`,
    { headers:{ Accept:"application/json", "x-fibre-private-token":privateToken(env) } },
  ));
  const payload = await response.json().catch(() => null);
  if (response.status === 404 && payload?.error?.code === "THREAD_NOT_FOUND") return null;
  if (!response.ok) throw new Error(payload?.error?.detail ?? payload?.error?.code ?? `HTTP ${response.status}`);
  if (payload?.thread?.threadId !== threadId) throw new Error("World Thread Registry response is invalid");
  return payload.thread;
}

export async function readAdminEconomyOverview(env) {
  const readBound = async (binding, urlPath) => {
    if (typeof binding?.fetch !== "function") return { bound: false, data: null, error: null };
    try {
      const headers = { Accept: "application/json" };
      if (env.FIBRE_PRIVATE_TOKEN) headers["x-fibre-private-token"] = env.FIBRE_PRIVATE_TOKEN;
      const upstream = await binding.fetch(urlPath, { headers });
      const payload = await upstream.json();
      if (!upstream.ok) return { bound: true, data: null, error: payload?.error ?? `HTTP ${upstream.status}` };
      return { bound: true, data: payload, error: null };
    } catch (error) {
      return { bound: true, data: null, error: String(error?.message ?? error) };
    }
  };
  const [workMarket, banking, payments] = await Promise.all([
    readBound(env.WORK_MARKET, "https://work-market.internal/overview?limit=25"),
    readBound(env.BANKING, "https://banking.internal/overview?limit=50"),
    readBound(env.PAYMENTS, "https://payments.internal/reconciliation"),
  ]);
  return {
    contract: "fibre-admin-economy-overview-v0.1",
    environment: env.FIBRE_ENVIRONMENT ?? "staging",
    asOf: new Date().toISOString(),
    bound: {
      workMarket: workMarket.bound,
      banking: banking.bound,
      payments: payments.bound,
    },
    workMarket: workMarket.data,
    banking: banking.data,
    payments: payments.data,
    errors: {
      ...(workMarket.error ? { workMarket: workMarket.error } : {}),
      ...(banking.error ? { banking: banking.error } : {}),
      ...(payments.error ? { payments: payments.error } : {}),
    },
  };
}

// ---------------------------------------------------------------------------
// Edge Request Router & Error Mapping
// ---------------------------------------------------------------------------

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (request.method === "GET" && url.pathname === INFRA_HEALTH_ROUTE) {
      try {
        const environment = id("FIBRE_ENVIRONMENT", env.FIBRE_ENVIRONMENT);
        return json(200, await readCachedInfraHealth({ env, environment }), "private, max-age=60");
      } catch (error) {
        return json(503, { error:"infra_health_unavailable", detail:error.message });
      }
    }

    const identityMatch = THREAD_IDENTITY_ROUTE.exec(url.pathname);
    const canonicalPhotoMatch = THREAD_CANONICAL_PHOTO_ROUTE.exec(url.pathname);
    const observatoryMatch = THREAD_OBSERVATORY_ROUTE.exec(url.pathname);
    const journalMatch = THREAD_JOURNAL_ROUTE.exec(url.pathname);
    const meetingMatch = THREAD_MEETING_ROUTE.exec(url.pathname);
    const repairMatch = THREAD_REPAIR_ROUTE.exec(url.pathname);
    const ageAnchorsMatch = THREAD_AGE_ANCHORS_ROUTE.exec(url.pathname);
    const ageAnchorCleanupMatch = THREAD_AGE_ANCHOR_CLEANUP_ROUTE.exec(url.pathname);
    const ageAnchorCanonicalMatch = THREAD_AGE_ANCHOR_CANONICAL_ROUTE.exec(url.pathname);
    const ageAnchorCandidateMatch = THREAD_AGE_ANCHOR_CANDIDATE_ROUTE.exec(url.pathname);
    const ageAnchorPortraitMatch = THREAD_AGE_ANCHOR_PORTRAIT_ROUTE.exec(url.pathname);
    const fidReissueMatch = THREAD_FID_REISSUE_ROUTE.exec(url.pathname);
    const fidPhotoCorrectionMatch = THREAD_FID_PHOTO_CORRECTION_ROUTE.exec(url.pathname);
    const assetMatch = THREAD_ASSET_ROUTE.exec(url.pathname);
    const threadPopulation = url.pathname === THREAD_POPULATION_ROUTE;
    const worldEvents = url.pathname === WORLD_EVENTS_ROUTE;
    const appearanceCoverageRequest = url.pathname === APPEARANCE_COVERAGE_ROUTE;
    const appearanceExperimentsRequest = url.pathname === APPEARANCE_EXPERIMENTS_ROUTE;
    const appearanceExperimentMatch = APPEARANCE_EXPERIMENT_ROUTE.exec(url.pathname);
    const appearanceExperimentReportMatch = APPEARANCE_EXPERIMENT_REPORT_ROUTE.exec(url.pathname);
    const appearanceExperimentCompareMatch = APPEARANCE_EXPERIMENT_COMPARE_ROUTE.exec(url.pathname);
    const appearanceExperimentImageMatch = APPEARANCE_EXPERIMENT_IMAGE_ROUTE.exec(url.pathname);
    const appearanceExperimentAlignmentMatch = APPEARANCE_EXPERIMENT_ALIGNMENT_ROUTE.exec(url.pathname);
    const appearanceExperimentVisualMatch = APPEARANCE_EXPERIMENT_VISUAL_ROUTE.exec(url.pathname);
    const appearanceExperimentReviewMatch = APPEARANCE_EXPERIMENT_REVIEW_ROUTE.exec(url.pathname);
    const appearanceExperimentReviewDecisionMatch = APPEARANCE_EXPERIMENT_REVIEW_DECISION_ROUTE.exec(url.pathname);
    const appearanceExperimentReviewReopenMatch = APPEARANCE_EXPERIMENT_REVIEW_REOPEN_ROUTE.exec(url.pathname);
    const appearanceExperimentRerunMatch = APPEARANCE_EXPERIMENT_RERUN_ROUTE.exec(url.pathname);
    const appearanceExperimentShadowMatch = APPEARANCE_EXPERIMENT_SHADOW_ROUTE.exec(url.pathname);
    const appearanceExperimentCandidateMatch = APPEARANCE_EXPERIMENT_CANDIDATE_ROUTE.exec(url.pathname);
    const appearanceExperimentApprovalMatch = APPEARANCE_EXPERIMENT_APPROVAL_ROUTE.exec(url.pathname);
    const appearanceExperimentAdmissionMatch = APPEARANCE_EXPERIMENT_ADMISSION_ROUTE.exec(url.pathname);
    const threadLabels = url.pathname === THREAD_LABELS_ROUTE;
    const threadPopulationEntryMatch = THREAD_POPULATION_ENTRY_ROUTE.exec(url.pathname);
    const threadBirth = url.pathname === THREAD_BIRTH_ROUTE;
    const birthItem=THREAD_BIRTH_ITEM_ROUTE.exec(url.pathname);
    const stillbornBirthsRequest = url.pathname === THREAD_STILLBORN_BIRTHS_ROUTE;
    const birthInspectionMatch = THREAD_BIRTH_INSPECTION_ROUTE.exec(url.pathname);
    const birthplaces = url.pathname === THREAD_BIRTHPLACES_ROUTE;
    const birthPlaceSearch = url.pathname === THREAD_BIRTH_PLACE_SEARCH_ROUTE;
    const infraMonitor = url.pathname === INFRA_MONITOR_ROUTE;
    const libraryCatalog = url.pathname === LIBRARY_CATALOG_ROUTE;
    const libraryEditionTextMatch = LIBRARY_EDITION_TEXT_ROUTE.exec(url.pathname);
    const economyOverview = url.pathname === ECONOMY_OVERVIEW_ROUTE;
    const adminLive = url.pathname === ADMIN_LIVE_ROUTE;
    const adminGet = request.method === "GET" && (ageAnchorsMatch || ageAnchorCanonicalMatch || ageAnchorCandidateMatch || ageAnchorPortraitMatch || worldEvents || identityMatch || canonicalPhotoMatch || observatoryMatch || journalMatch || repairMatch || fidPhotoCorrectionMatch || assetMatch || threadPopulation || threadPopulationEntryMatch || appearanceCoverageRequest || appearanceExperimentsRequest || appearanceExperimentMatch || appearanceExperimentReportMatch || appearanceExperimentCompareMatch || appearanceExperimentImageMatch || appearanceExperimentReviewMatch || appearanceExperimentApprovalMatch || threadBirth || birthItem || stillbornBirthsRequest || birthInspectionMatch || birthplaces || birthPlaceSearch || infraMonitor || libraryCatalog || libraryEditionTextMatch || economyOverview || adminLive);
    const finVerify = url.pathname === FIN_VERIFY_ROUTE;
    const adminPost = request.method === "POST" && (ageAnchorCleanupMatch || ageAnchorCandidateMatch || repairMatch || fidReissueMatch || fidPhotoCorrectionMatch || meetingMatch || finVerify || threadBirth || birthItem || infraMonitor || threadLabels || appearanceExperimentsRequest || appearanceExperimentVisualMatch || appearanceExperimentReviewMatch || appearanceExperimentReviewDecisionMatch || appearanceExperimentReviewReopenMatch || appearanceExperimentAlignmentMatch || appearanceExperimentRerunMatch || appearanceExperimentShadowMatch || appearanceExperimentCandidateMatch || appearanceExperimentApprovalMatch || appearanceExperimentAdmissionMatch);
    const adminDelete = request.method === "DELETE" && (appearanceExperimentMatch || appearanceExperimentAlignmentMatch);
    if (adminGet || adminPost || adminDelete) {
      const gate = await adminPrincipal(request, env);
      if (gate.response) return gate.response;
      try {
        if (adminLive) {
          if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
            return json(426, { error:"websocket_required" });
          }
          return proxyAdminLive(request, env);
        }
        if (infraMonitor) {
          const environment = id("FIBRE_ENVIRONMENT", env.FIBRE_ENVIRONMENT);
          const force = request.method === "POST" || url.searchParams.get("force") === "1";
          return json(200, await readAdminInfraMonitor({ env, environment, force }));
        }
        if (economyOverview) {
          return json(200, await readAdminEconomyOverview(env));
        }
        if (libraryCatalog) {
          if (typeof env.LIBRARY?.fetch !== "function") {
            return json(404, { error: "library_not_bound" });
          }
          const upstream = await env.LIBRARY.fetch("https://library.internal/catalog", {
            headers: { Accept: "application/json" },
          });
          return new Response(upstream.body, {
            status: upstream.status,
            headers: {
              "Content-Type": upstream.headers.get("Content-Type") ?? "application/json; charset=utf-8",
              "Cache-Control": "no-store",
              "X-Content-Type-Options": "nosniff",
            },
          });
        }
        if (libraryEditionTextMatch) {
          if (typeof env.LIBRARY?.fetch !== "function") {
            return json(404, { error: "library_not_bound" });
          }
          const editionId = libraryEditionTextMatch[1];
          const upstream = await env.LIBRARY.fetch(`https://library.internal/editions/${encodeURIComponent(editionId)}/text`, {
            headers: { Accept: "text/plain" },
          });
          return new Response(upstream.body, {
            status: upstream.status,
            headers: {
              "Content-Type": upstream.headers.get("Content-Type") ?? "text/plain; charset=utf-8",
              "Cache-Control": upstream.ok ? "private, max-age=3600" : "no-store",
              "X-Content-Type-Options": "nosniff",
            },
          });
        }
        if (threadLabels) {
          let body;
          try { body = await request.json(); }
          catch { return json(400, { error:"invalid_thread_labels", detail:"threadIds must be JSON" }); }
          if (!body || typeof body !== "object" || Array.isArray(body) || !Array.isArray(body.threadIds)) {
            return json(400, { error:"invalid_thread_labels", detail:"threadIds must be an array" });
          }
          const threadIds = [...new Set(body.threadIds.map((value) => id("threadId", value)))];
          if (threadIds.length < 1 || threadIds.length > 64) {
            return json(400, { error:"invalid_thread_labels", detail:"threadIds must contain 1 through 64 IDs" });
          }
          const threads = await threadRegistryEntries(env, threadIds);
          return json(200, {
            contract:"fibre-admin-thread-labels-v0.1",
            labels:threads.map((thread) => ({
              threadId:thread.threadId,
              name:thread.displayName ?? null,
              birthLocation:thread.birthLocation ?? null,
              birthPlace:thread.birthPlace ?? null,
            })),
          });
        }
        if (appearanceCoverageRequest) {
          const coverage = await readAdminAppearanceCoverage({
            worldKernel:serviceBinding(env, "WORLD_KERNEL"),
            privateToken:privateToken(env),
          });
          return json(200, {
            ...coverage,
            queriedAt:new Date().toISOString(),
          });
        }
        if(appearanceExperimentsRequest){
          if(request.method==="POST"){
            let spec;
            try{spec=await request.json()}
            catch{return json(400,{error:"invalid_experiment_spec",detail:"experiment specification must be JSON"})}
            const launched=await launchAdminPopulationLabExperiment(env,spec);
            return json(202,{
              contract:"fibre-admin-population-lab-launch-v0.1",
              ...launched,
            });
          }
          const page=await listAdminPopulationLabExperiments(env);
          return json(200,{
            contract:"fibre-admin-population-lab-experiments-v0.1",
            experiments:page.experiments,
            nextCursor:page.nextCursor,
            queriedAt:new Date().toISOString(),
          });
        }
        if(appearanceExperimentVisualMatch){
          const experimentId=decodeId("experimentId",appearanceExperimentVisualMatch[1]);
          const launched=await launchAdminPopulationLabVisualExperiment(env,experimentId);
          return json(202,{
            contract:"fibre-admin-population-lab-visual-launch-v0.1",
            ...launched,
          });
        }
        if(appearanceExperimentAlignmentMatch){
          const experimentId=decodeId("experimentId",appearanceExperimentAlignmentMatch[1]);
          const role=appearanceExperimentAlignmentMatch[2];
          const ordinal=Number(appearanceExperimentAlignmentMatch[3]);
          if(request.method==="DELETE"){
            return json(200,{
              contract:"fibre-admin-population-lab-comparison-alignment-v0.1",
              ...(await deleteAdminPopulationLabComparisonAlignment(env,experimentId,role,ordinal)),
            });
          }
          let alignment;
          try{alignment=await request.json()}
          catch{return json(400,{error:"invalid_comparison_alignment",detail:"comparison alignment must be JSON"})}
          const saved=await recordAdminPopulationLabComparisonAlignment(env,experimentId,role,ordinal,alignment);
          return json(200,{
            contract:"fibre-admin-population-lab-comparison-alignment-v0.1",
            alignment:saved,
          });
        }
        if(appearanceExperimentReviewDecisionMatch){
          const experimentId=decodeId("experimentId",appearanceExperimentReviewDecisionMatch[1]);
          let input;
          try{input=await request.json()}
          catch{return json(400,{error:"invalid_visual_review_decision",detail:"decision must be JSON"})}
          const review=await decideAdminPopulationLabVisualReview(env,experimentId,input?.decision);
          return json(200,{
            contract:"fibre-admin-population-lab-visual-review-v0.2",
            review,
          });
        }
        if(appearanceExperimentReviewReopenMatch){
          const experimentId=decodeId("experimentId",appearanceExperimentReviewReopenMatch[1]);
          const review=await reopenAdminPopulationLabVisualReview(env,experimentId);
          return json(200,{
            contract:"fibre-admin-population-lab-visual-review-v0.2",
            review,
          });
        }
        if(appearanceExperimentReviewMatch){
          const experimentId=decodeId("experimentId",appearanceExperimentReviewMatch[1]);
          if(request.method==="POST"){
            let input;
            try{input=await request.json()}
            catch{return json(400,{error:"invalid_visual_review",detail:"visual review must be JSON"})}
            const review=await recordAdminPopulationLabVisualReview(env,experimentId,input);
            return json(201,{
              contract:"fibre-admin-population-lab-visual-review-v0.1",
              review,
            });
          }
          const review=await readAdminPopulationLabVisualReview(env,experimentId);
          return review===null
            ? json(404,{error:"visual_review_not_found"})
            : json(200,{contract:"fibre-admin-population-lab-visual-review-v0.1",review});
        }
        if(appearanceExperimentRerunMatch){
          const experimentId=decodeId("experimentId",appearanceExperimentRerunMatch[1]);
          const launched=await rerunAdminPopulationLabExperiment(env,experimentId);
          return json(202,{
            contract:"fibre-admin-population-lab-rerun-v0.1",
            ...launched,
          });
        }
        if(appearanceExperimentShadowMatch){
          const experimentId=decodeId("experimentId",appearanceExperimentShadowMatch[1]);
          let proposal;
          try{proposal=await request.json()}
          catch{return json(400,{error:"invalid_shadow_proposal",detail:"shadow calibration proposal must be JSON"})}
          const launched=await launchAdminPopulationLabShadowExperiment(env,experimentId,proposal);
          return json(202,{
            contract:"fibre-admin-population-lab-shadow-launch-v0.1",
            ...launched,
          });
        }
        if(appearanceExperimentCandidateMatch){
          const experimentId=decodeId("experimentId",appearanceExperimentCandidateMatch[1]);
          const candidate=await createAdminPopulationLabCalibrationCandidate(env,experimentId);
          return json(201,{
            contract:"fibre-admin-population-lab-candidate-v0.1",
            candidate,
          });
        }
        if(appearanceExperimentApprovalMatch){
          const experimentId=decodeId("experimentId",appearanceExperimentApprovalMatch[1]);
          if(request.method==="GET"){
            let state=await readAdminPopulationLabCalibrationApproval(env,experimentId);
            if(state.approval===null){
              const coverage=await readAdminAppearanceCoverage({
                worldKernel:serviceBinding(env,"WORLD_KERNEL"),
                privateToken:privateToken(env),
              });
              state=await readAdminPopulationLabCalibrationApproval(env,experimentId,{coverage});
            }
            return json(200,{
              contract:"fibre-admin-population-lab-approval-state-v0.1",
              ...state,
            });
          }
          const approvedBy=gate.principal?.email;
          if(typeof approvedBy!=="string"||approvedBy.trim()===""){
            return json(400,{error:"approval_principal_missing"});
          }
          const coverage=await readAdminAppearanceCoverage({
            worldKernel:serviceBinding(env,"WORLD_KERNEL"),
            privateToken:privateToken(env),
          });
          const approval=await approveAdminPopulationLabCalibration(env,experimentId,{approvedBy,coverage});
          return json(201,{
            contract:"fibre-admin-population-lab-approval-v0.1",
            approval,
          });
        }
        if(appearanceExperimentAdmissionMatch){
          const experimentId=decodeId("experimentId",appearanceExperimentAdmissionMatch[1]);
          const result=await admitAdminPopulationLabCalibration(env,experimentId);
          return json(result.duplicate?200:201,{
            contract:"fibre-admin-population-lab-admission-v0.1",
            ...result,
          });
        }
        if(appearanceExperimentCompareMatch){
          const experimentId=decodeId("experimentId",appearanceExperimentCompareMatch[1]);
          const comparison=await readAdminPopulationLabComparison(env,experimentId);
          return json(200,{
            contract:"fibre-admin-population-lab-comparison-v0.1",
            comparison,
          });
        }
        if(appearanceExperimentReportMatch){
          const experimentId=decodeId("experimentId",appearanceExperimentReportMatch[1]);
          const kind=url.searchParams.get("kind")==="numerical"?"numerical":"current";
          const artifact=await readAdminPopulationLabReport(env,experimentId,{kind});
          if(artifact===null)return json(404,{error:"experiment_report_not_found"});
          return new Response(artifact.bytes,{
            headers:{
              "Content-Type":artifact.metadata?.mediaType??"text/html; charset=utf-8",
              "Cache-Control":"no-store",
              "X-Content-Type-Options":"nosniff",
              "Referrer-Policy":"no-referrer",
            },
          });
        }
        if(appearanceExperimentImageMatch){
          const experimentId=decodeId("experimentId",appearanceExperimentImageMatch[1]);
          const artifact=await readAdminPopulationLabImage(
            env,
            experimentId,
            appearanceExperimentImageMatch[2],
            appearanceExperimentImageMatch[3],
          );
          if(artifact===null)return json(404,{error:"experiment_image_not_found"});
          return new Response(artifact.bytes,{
            headers:{
              "Content-Type":artifact.metadata?.mediaType??"image/png",
              "Cache-Control":"private, max-age=3600",
              "X-Content-Type-Options":"nosniff",
              "Referrer-Policy":"no-referrer",
            },
          });
        }
        if(appearanceExperimentMatch){
          const experimentId=decodeId("experimentId",appearanceExperimentMatch[1]);
          if(request.method==="DELETE"){
            const result=await deleteAdminPopulationLabExperiment(env,experimentId);
            return json(200,{contract:"fibre-admin-population-lab-delete-v0.1",...result});
          }
          const experiment=await readAdminPopulationLabExperiment(env,experimentId);
          return experiment===null
            ? json(404,{error:"experiment_not_found"})
            : json(200,{contract:"fibre-admin-population-lab-experiment-v0.1",experiment});
        }
        if (stillbornBirthsRequest) return proxyBirthCenterGet(env, "/internal/births/stillborn");
        if (birthInspectionMatch) return proxyBirthCenterGet(env,
          "/internal/births/develop/"+birthInspectionMatch[1]+"/inspection");
        if (birthplaces) return proxyBirthCenterGet(env, "/internal/births/places");
        if (birthPlaceSearch) return searchBirthPlaces(request, env);
        if (threadBirth) return proxyBirthCenter(request,env,"/births"+url.search);
        if (birthItem) return proxyBirthCenter(request,env,
          "/births/"+birthItem[1]+(birthItem[2]?"/"+birthItem[2]:""));
        if(worldEvents){
          const raw=url.searchParams.get("hours")??"24";
          if([...url.searchParams.keys()].some(key=>key!=="hours")
            ||!/^\d{1,3}$/u.test(raw)||Number(raw)<1||Number(raw)>168){
            return json(400,{error:"invalid_world_event_window"});
          }
          return proxyWorldEvents(env,Number(raw));
        }
        if (threadPopulation) {
          const environment = id("FIBRE_ENVIRONMENT", env.FIBRE_ENVIRONMENT);
          const worldKernel=serviceBinding(env,"WORLD_KERNEL");
          const [population,context] = await Promise.all([
            readAdminThreadPopulation({
              activityLog:env.ACTIVITY_LOG,
              environment,
              readRegistry:(limit) => threadRegistry(env, limit),
              readStillborn:() => birthCenterStillborn(env),
            }),
            optionalAdminThreadPopulationContext({
              worldKernel,
              privateToken:privateToken(env),
            }),
          ]);
          const migrationByThread=new Map(context.migrations.map((entry)=>[entry.threadId,entry]));
          const originsByThread=new Map(context.origins.map((entry)=>[entry.threadId,entry.physicalOrigins??[]]));
          return json(200, {
            contract:"fibre-admin-thread-population-v0.5",
            environment,
            queriedAt:new Date().toISOString(),
            ...population,
            threads:population.threads.map((thread)=>Object.freeze({
              ...attachAdminMigrationSummary(
                thread,
                migrationByThread.get(thread.threadId)??null,
              ),
              physicalOrigins:Object.freeze([...(originsByThread.get(thread.threadId)??[])]),
            })),
          });
        }
        if (threadPopulationEntryMatch) {
          const environment = id("FIBRE_ENVIRONMENT", env.FIBRE_ENVIRONMENT);
          const threadId = decodeId("threadId", threadPopulationEntryMatch[1]);
          const worldKernel=serviceBinding(env,"WORLD_KERNEL");
          const [thread,migration] = await Promise.all([
            readAdminThreadPopulationThread({
              activityLog:env.ACTIVITY_LOG,
              environment,
              threadId,
              readRegistryEntry:(candidate) => threadRegistryEntry(env, candidate),
            }),
            optionalAdminThreadMigration({
              worldKernel,
              privateToken:privateToken(env),
              threadId,
            }),
          ]);
          if (thread === null) return json(404, { error:"thread_not_found" });
          return json(200, {
            contract:"fibre-admin-thread-population-entry-v0.3",
            environment,
            queriedAt:new Date().toISOString(),
            thread:Object.freeze({
              ...attachAdminMigrationSummary(thread,migration),
              physicalOrigins:Object.freeze([...(migration?.physicalOrigins??[])]),
            }),
          });
        }
        if(ageAnchorCleanupMatch && request.method==="POST"){
          const threadId=decodeId("threadId",ageAnchorCleanupMatch[1]);
          let input;
          try{input=await request.json();}
          catch{return json(400,{error:"invalid_anchor_cleanup",detail:"cleanup request must be JSON"});}
          return json(200,await createCloudflareAgeAnchorAdapter({env}).cleanup(threadId,{
            dryRun:input?.execute!==true,
          }));
        }
        if(ageAnchorsMatch || ageAnchorCanonicalMatch || ageAnchorCandidateMatch || ageAnchorPortraitMatch){
          const threadId=decodeId("threadId",(
            ageAnchorsMatch??ageAnchorCanonicalMatch??ageAnchorCandidateMatch??ageAnchorPortraitMatch
          )[1]);
          const anchors=createCloudflareAgeAnchorAdapter({env});
          const pngHeaders={
            "Content-Type":"image/png",
            "Cache-Control":"no-store",
            "X-Content-Type-Options":"nosniff",
            "Referrer-Policy":"no-referrer",
          };
          if(ageAnchorsMatch && request.method==="GET")return json(200,await anchors.list(threadId));
          if(ageAnchorCanonicalMatch && request.method==="GET"){
            return new Response(await anchors.canonical(threadId),{ headers:pngHeaders });
          }
          if(ageAnchorPortraitMatch && request.method==="GET"){
            return new Response(await anchors.admittedImage(threadId,decodeId("admissionId",ageAnchorPortraitMatch[2])),{
              headers:pngHeaders,
            });
          }
          if(ageAnchorCandidateMatch){
            const candidateId=decodeId("candidateId",ageAnchorCandidateMatch[2]);
            const action=ageAnchorCandidateMatch[3]??null;
            if(request.method==="GET" && action===null)return json(200,await anchors.status(threadId,candidateId));
            if(request.method==="GET" && action==="/portrait"){
              return new Response(await anchors.image(threadId,candidateId),{ headers:pngHeaders });
            }
            if(request.method==="POST" && action===null){
              let input;
              try{input=await request.json();}catch{return json(400,{error:"invalid_anchor_age"});}
              return json(202,await anchors.request(threadId,candidateId,input?.targetAgeYears));
            }
            if(request.method==="POST" && action==="/discard"){
              return json(200,await anchors.discard(threadId,candidateId));
            }
            if(request.method==="POST" && action==="/admit"){
              const operator=normalizeAdminPrincipalEmail(gate.principal);
              if(!operator)throw new Error("Authenticated operator identity is missing");
              return json(200,await anchors.admit(threadId,candidateId,operator));
            }
          }
          return json(405,{error:"method_not_allowed"});
        }
        if (finVerify) return proxyFinCardVerify(request, env);
        if (fidReissueMatch) {
          const threadId = decodeId("threadId", fidReissueMatch[1]);
          return proxyFidReissue(request, env, threadId);
        }
        if (fidPhotoCorrectionMatch) {
          const threadId=decodeId("threadId",fidPhotoCorrectionMatch[1]);
          const correctionId=decodeId("photo correction ID",fidPhotoCorrectionMatch[2]);
          return proxyFidPhotoCorrection(request,env,threadId,correctionId,fidPhotoCorrectionMatch[3]??null);
        }
        if (repairMatch) {
          const threadId = decodeId("threadId", repairMatch[1]);
          return proxyThreadRepair(request, env, threadId);
        }
        if (meetingMatch) {
          const threadId = decodeId("threadId", meetingMatch[1]);
          return proxyThreadMeeting(request, env, threadId);
        }
        if (journalMatch) {
          const threadId = decodeId("threadId", journalMatch[1]);
          return proxyThreadJournal(env, threadId);
        }
        if (observatoryMatch) {
          const threadId = decodeId("threadId", observatoryMatch[1]);
          const view=url.searchParams.get("view");
          if((view!==null&&!["current","origins","body"].includes(view))
            ||[...url.searchParams.keys()].some(key=>key!=="view")){
            return json(400,{error:"unsupported_observatory_view"});
          }
          return proxyThreadObservatory(env, threadId, view);
        }
        if (canonicalPhotoMatch) {
          const threadId = decodeId("threadId", canonicalPhotoMatch[1]);
          const objectRef = decodeId("objectRef", canonicalPhotoMatch[2]);
          return readAdminCanonicalPhoto(env, threadId, objectRef);
        }
        if (identityMatch) {
          const environment = id("FIBRE_ENVIRONMENT", env.FIBRE_ENVIRONMENT);
          const threadId = decodeId("threadId", identityMatch[1]);
          const world = await resolveAdminWorldThreadIdentity({
            threadId,
            fetchImpl: bindingFetch(env, "WORLD_KERNEL"),
          });
          if (world === null) {
            return json(404, {
              error:"thread_not_found",
              existence:"not_admitted",
              detail:"Pre-birth candidate · this identifier was never admitted to World as a Thread",
            });
          }
          const presentation = await resolveAdminThreadIdentity({
            environment,
            threadId,
            fetchImpl: bindingFetch(env, "THREAD_PRESENTATION"),
          });
          const identity = combineAdminThreadIdentity({ world, presentation });
          return json(200, {
            contract: "fibre-admin-thread-identity-v0.3",
            environment,
            resolvedAt: new Date().toISOString(),
            identity: adminIdentity(identity),
          });
        }
        return proxyAsset(request, env, decodeId("objectRef", assetMatch[1]));
      } catch (error) {
        if (adminLive) return json(503, { error:"admin_live_unavailable", detail:error.message });
        if (infraMonitor) return json(503, { error:"infra_monitor_unavailable", detail:error.message });
        if (threadLabels) return json(error instanceof TypeError ? 400 : 503, { error:"thread_labels_unavailable", detail:error.message });
        if (threadBirth) return json(error instanceof TypeError ? 400 : 503, { error:"thread_birth_unavailable", detail:error.message });
        if (birthItem || stillbornBirthsRequest || birthInspectionMatch || birthplaces) {
          return json(503, {error:"thread_birth_data_unavailable",detail:error.message});
        }
        if (threadPopulation || threadPopulationEntryMatch) return json(503, { error:"thread_population_unavailable", detail:error.message });
        if (appearanceCoverageRequest) return json(503, { error:"appearance_coverage_unavailable", detail:error.message });
        if (appearanceExperimentsRequest || appearanceExperimentMatch || appearanceExperimentReportMatch || appearanceExperimentCompareMatch || appearanceExperimentImageMatch || appearanceExperimentAlignmentMatch || appearanceExperimentVisualMatch || appearanceExperimentReviewMatch || appearanceExperimentReviewDecisionMatch || appearanceExperimentReviewReopenMatch || appearanceExperimentRerunMatch || appearanceExperimentShadowMatch || appearanceExperimentCandidateMatch || appearanceExperimentApprovalMatch || appearanceExperimentAdmissionMatch) {
          return json(error instanceof TypeError ? 400 : 503, { error:"appearance_experiments_unavailable", detail:error.message });
        }
        if (finVerify) return json(error instanceof TypeError ? 400 : 503, { error:"fid_verify_unavailable", detail:error.message });
        if (fidReissueMatch) return json(error instanceof TypeError ? 400 : 503, { error:"fid_reissue_unavailable", detail:error.message });
        if(ageAnchorsMatch || ageAnchorCleanupMatch || ageAnchorCanonicalMatch || ageAnchorCandidateMatch || ageAnchorPortraitMatch){
          return json(error instanceof TypeError ? 400 : 409,{
            error:"visual_age_anchor_unavailable",detail:error.message,
          });
        }
        if (fidPhotoCorrectionMatch) return json(error instanceof TypeError ? 400 : 503, { error:"fid_photo_correction_unavailable", detail:error.message });
        return json(error instanceof TypeError ? 400 : 503, {
          error: error instanceof TypeError ? "invalid_thread_resource" : "thread_identity_unavailable",
          detail: error.message,
        });
      }
    }
    return baseWorker.fetch(request, env, ctx);
  },
};
