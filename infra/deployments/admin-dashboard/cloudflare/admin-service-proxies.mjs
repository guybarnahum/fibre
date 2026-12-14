// Role in Fibre: Downstream service proxy & HTTP binding helpers for the
// Cloudflare Admin Dashboard worker (`admin-worker.mjs`).
// Bridges authenticated operator requests to WORLD_KERNEL, THREAD_PRESENTATION,
// FIBRE_IDENTITY_AUTHORITY, BIRTH_CENTER, WORK_MARKET, BANKING, PAYMENTS, and ADMIN_LIVE.
//
// Invariants:
// - Every internal service call authenticates with `FIBRE_PRIVATE_TOKEN` (fail-closed if <16 chars).
// - All proxied JSON/asset responses enforce `no-store`, `nosniff`, and `no-referrer`.
// - Upstream JSON parsing always degrades gracefully on non-JSON 502/503 responses.
import { reverseGeoNamesPlace, searchGeoNamesPlaces } from "#integrations/geography/geonames.mjs";
import { createCloudflareObjectPort } from "#infra/providers/cloudflare";
import { resolveAdminWorldThreadIdentity } from "./thread-identity.mjs";

const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,255}$/u;

export function json(status, payload, cacheControl = "no-store") {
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

export function id(name, value) {
  if (typeof value !== "string" || !ID_PATTERN.test(value)) throw new TypeError(`${name} must be a Fibre identifier`);
  return value;
}

export function decodeId(name, rawSegment) {
  let decoded;
  try { decoded = decodeURIComponent(rawSegment); }
  catch { throw new TypeError(`${name} contains malformed percent-encoding`); }
  return id(name, decoded);
}

export function serviceBinding(env, name) {
  const binding = env?.[name];
  if (!binding?.fetch) throw new Error(`${name} binding is unavailable`);
  return binding;
}

export function bindingFetch(env, name) {
  const binding = serviceBinding(env, name);
  return (input, init) => binding.fetch(new Request(input, init));
}

export function presentationBinding(env) {
  return serviceBinding(env, "THREAD_PRESENTATION");
}

export function privateToken(env) {
  const value = typeof env?.FIBRE_PRIVATE_TOKEN === "string" ? env.FIBRE_PRIVATE_TOKEN.trim() : "";
  if (value.length < 16) throw new Error("Fibre private service token is unavailable");
  return value;
}

function noStoreJsonHeaders() {
  return {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
  };
}

export function adminIdentity(identity) {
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

export async function proxyAsset(request, env, objectRef) {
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

export async function proxyThreadJournal(env, threadId) {
  const upstream = await serviceBinding(env, "WORLD_KERNEL").fetch(new Request(
    `https://world.internal/internal/threads/${encodeURIComponent(threadId)}/journal`,
    { headers:{ Accept:"application/json", "x-fibre-private-token":privateToken(env) } },
  ));
  return new Response(await upstream.text(), { status:upstream.status, headers:noStoreJsonHeaders() });
}

export async function proxyThreadMeeting(request, env, initiatorThreadId) {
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
  return new Response(await upstream.text(), { status:upstream.status, headers:noStoreJsonHeaders() });
}

export async function proxyWorldEvents(env,hours){
  const upstream=await serviceBinding(env,"WORLD_KERNEL").fetch(new Request(
    `https://world.internal/internal/world-events/overview?hours=${hours}`,{
      headers:{Accept:"application/json","x-fibre-private-token":privateToken(env)},
    },
  ));
  return new Response(upstream.body,{ status:upstream.status, headers:noStoreJsonHeaders() });
}

export async function proxySocietyOverview(env,hours){
  const upstream=await serviceBinding(env,"WORLD_KERNEL").fetch(new Request(
    `https://world.internal/internal/society/overview?hours=${hours}`,{
      headers:{Accept:"application/json","x-fibre-private-token":privateToken(env)},
    },
  ));
  return new Response(upstream.body,{ status:upstream.status, headers:noStoreJsonHeaders() });
}

export async function readAdminThreadWorkCv(env, threadId) {
  if (typeof env?.WORK_MARKET?.fetch !== "function") {
    return Object.freeze({
      contract: "fibre-admin-thread-cv-v1",
      threadId,
      bound: false,
      cv: null,
      error: null,
    });
  }
  const actorRef = `thread:${threadId}`;
  try {
    const headers = { Accept: "application/json" };
    const token = env.FIBRE_PRIVATE_TOKEN || env.FIBRE_WORLD_PRIVATE_TOKEN;
    if (token) headers["x-fibre-private-token"] = token;
    const response = await env.WORK_MARKET.fetch(new Request(
      `https://work-market.internal/cv/${encodeURIComponent(actorRef)}`,
      { headers },
    ));
    const payload = await response.json().catch(() => null);
    if (!response.ok || payload === null) {
      return Object.freeze({
        contract: "fibre-admin-thread-cv-v1",
        threadId,
        bound: true,
        cv: null,
        error: `Work Market HTTP ${response.status}`,
      });
    }
    return Object.freeze({
      contract: "fibre-admin-thread-cv-v1",
      threadId,
      bound: true,
      cv: payload,
      error: null,
    });
  } catch (error) {
    return Object.freeze({
      contract: "fibre-admin-thread-cv-v1",
      threadId,
      bound: true,
      cv: null,
      error: error instanceof Error ? error.message : String(error),
    });
  }
}

export async function proxyThreadObservatory(env, threadId, view=null) {
  const suffix=["current","origins","body"].includes(view)?"?view="+view:"";
  const upstream = await serviceBinding(env, "WORLD_KERNEL").fetch(new Request(
    `https://world.internal/internal/threads/${encodeURIComponent(threadId)}/observatory${suffix}`,
    { headers:{ Accept:"application/json", "x-fibre-private-token":privateToken(env) } },
  ));
  return new Response(await upstream.text(), { status:upstream.status, headers:noStoreJsonHeaders() });
}

export async function proxyThreadRepair(request, env, threadId) {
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
  return new Response(await upstream.text(), { status:upstream.status, headers:noStoreJsonHeaders() });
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
  return new Response(await upstream.text(),{ status:upstream.status, headers:noStoreJsonHeaders() });
}

function geoNamesUsername(env) {
  const value = typeof env?.GEONAMES_USERNAME === "string" ? env.GEONAMES_USERNAME.trim() : "";
  return value === "" ? null : value;
}

export async function searchBirthPlaces(request, env) {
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

export async function proxyBirthCenter(request,env,path){
  const method=request.method;
  const upstream=await serviceBinding(env,"BIRTH_CENTER").fetch(new Request(
    "https://birth-center.internal"+path,{
      method,
      headers:{Accept:"application/json",
        ...(method==="POST"?{"Content-Type":"application/json"}:{}),
        "x-fibre-private-token":privateToken(env)},
      ...(method==="POST"?{body:await request.text()}:{}),
    }));
  return new Response(await upstream.text(),{ status:upstream.status, headers:noStoreJsonHeaders() });
}

export async function proxyBirthCenterGet(env, pathname) {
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
  return new Response(await upstream.text(), { status:upstream.status, headers:noStoreJsonHeaders() });
}

export async function birthCenterStillborn(env) {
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

export async function threadRegistry(env, limit) {
  const response = await serviceBinding(env, "WORLD_KERNEL").fetch(new Request(
    `https://world.internal/internal/thread-directory/search?limit=${encodeURIComponent(String(limit))}`,
    { headers:{ Accept:"application/json", "x-fibre-private-token":privateToken(env) } },
  ));
  const payload = await response.json().catch(() => null);
  if (!response.ok) throw new Error(payload?.error?.detail ?? payload?.error?.code ?? `HTTP ${response.status}`);
  if (!Array.isArray(payload?.threads)) throw new Error("World Thread Registry response is invalid");
  return payload.threads;
}

export async function threadRegistryEntries(env, threadIds) {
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

export async function threadRegistryEntry(env, threadId) {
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
      const payload = await upstream.json().catch(() => null);
      if (!upstream.ok) return { bound: true, data: null, error: payload?.error ?? `HTTP ${upstream.status}` };
      if (payload === null) return { bound: true, data: null, error: `HTTP ${upstream.status}: invalid JSON response` };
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

export async function proxyConductReports(env, requestUrl) {
  const upstreamUrl = new URL("https://thread-presentation.internal/internal/conduct-reports");
  for (const key of ["status", "threadId", "limit"]) {
    const value = requestUrl.searchParams.get(key);
    if (value !== null && value !== "") upstreamUrl.searchParams.set(key, value);
  }
  const upstream = await presentationBinding(env).fetch(new Request(upstreamUrl, {
    method: "GET",
    headers: {
      Accept: "application/json",
      "x-fibre-private-token": privateToken(env),
    },
  }));
  return new Response(await upstream.text(), { status: upstream.status, headers: noStoreJsonHeaders() });
}

export async function proxyConductReportReview(request, env, reportId, operatorEmail) {
  let input;
  try { input = await request.json(); }
  catch { return json(400, { error: "invalid_conduct_review", detail: "review body must be JSON" }); }
  const upstream = await presentationBinding(env).fetch(new Request(
    `https://thread-presentation.internal/internal/conduct-reports/${encodeURIComponent(reportId)}/review`,
    {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        "x-fibre-private-token": privateToken(env),
      },
      body: JSON.stringify({
        status: input?.status,
        reviewNote: input?.reviewNote ?? null,
        reviewedBy: operatorEmail,
      }),
    },
  ));
  return new Response(await upstream.text(), { status: upstream.status, headers: noStoreJsonHeaders() });
}
