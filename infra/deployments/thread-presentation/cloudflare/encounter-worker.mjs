// Role in Fibre: Deployment composition (thread-presentation / cloudflare) for encounter worker.
// Wires provider-neutral Fibre services to concrete runtime bindings and secrets.
import { createCloudflareCatalogPort, createCloudflareInfraDriver } from "#infra/providers/cloudflare";
import baseWorker, {
  FibreAdminLiveDurableObject,
  FibrePresentationChannelDurableObject,
  scheduleViewedPresentDepiction,
} from "./worker.mjs";
import { createCloudflareActivityRecorder } from "#infra/deployments/cloudflare/activity.mjs";
import { bundledDeploymentManifest } from "#infra/deployments/environments/bundled.mjs";
import { selectModerationRoute } from "#infra/deployments/routing/integration-selection.mjs";
import {
  createLiveOverrideCache,
  liveOverrideReaderFromEnv,
} from "#infra/deployments/routing/live-overrides.mjs";
import { resolveEffectiveServiceDeployment } from "#infra/deployments/routing/provider-overrides.mjs";
import {
  clearModelProviderFallback,
  moderationProviderHealthCheck,
  recordModelProviderFallback,
  withModelProviders,
} from "#infra/deployments/routing/model-provider-health.mjs";
import {
  createConductReportStore,
  createInternalConductReportsApi,
} from "#services/thread-presentation/src/conduct-reports.mjs";
import { createPublicCurrentLifeApi } from "#services/thread-presentation/src/http/current-life-api.mjs";
import { createPublicSocietyApi } from "#services/thread-presentation/src/public-society.mjs";
import { threadPresentationChannelId } from "#services/thread-presentation/src/index.mjs";
import { publicThreadDirectoryEntry } from "#services/thread-presentation/src/thread-directory.mjs";
import {
  createVisitorRevocationStore,
  issueVisitorWitness,
  verifyVisitorWitness,
} from "#services/thread-presentation/src/visitor-witness.mjs";

export { FibreAdminLiveDurableObject, FibrePresentationChannelDurableObject };

// Isolate-scoped K2 revocation set until durable D1/KV revocation storage is scheduled.
const visitorRevocations = createVisitorRevocationStore();

function binding(env, name) {
  const value = env?.[name];
  if (!value || typeof value.fetch !== "function") throw new TypeError(`${name} service binding is required`);
  return value;
}

function publicThreadHeadRequest(request, threadId) {
  const url=new URL(request.url);
  url.pathname=`/api/threads/${encodeURIComponent(threadId)}/snapshot`;
  url.search="";
  return new Request(url,{
    method:"HEAD",
    headers:request.headers.get("Origin")===null?{}:{ Origin:request.headers.get("Origin") },
  });
}

async function readPublicThreadIdentity(env, ctx, originalRequest, threadId) {
  if (env.PRESENTATION_CATALOG) {
    try {
      const catalog = createCloudflareCatalogPort(env.PRESENTATION_CATALOG);
      const record = await catalog.get(threadPresentationChannelId(threadId));
      if (record?.publiclyVisible === true) {
        const entry = publicThreadDirectoryEntry({ catalogRecord: record });
        if (entry !== null && (entry.displayName !== null || entry.fibreIdentityNumber !== null)) {
          return {
            displayName: entry.displayName,
            fibreIdentityNumber: entry.fibreIdentityNumber,
          };
        }
      }
    } catch { /* Fall back to public snapshot below if catalog lookup fails. */ }
  }
  const url = new URL(originalRequest.url);
  url.pathname = `/api/threads/${encodeURIComponent(threadId)}/snapshot`;
  url.search = "";
  const response = await baseWorker.fetch(new Request(url, { method: "GET" }), env, ctx);
  if (!response.ok) return null;
  const body = await response.json().catch(() => null);
  const presentation = body?.snapshot?.presentation ?? null;
  if (!presentation) return null;
  return {
    displayName: typeof presentation.subject?.displayName === "string" ? presentation.subject.displayName : null,
    fibreIdentityNumber: typeof presentation.civilIdentity?.fibreIdentityNumber === "string"
      ? presentation.civilIdentity.fibreIdentityNumber
      : null,
  };
}

async function callWorldCurrentPresent(env, threadId) {
  const response=await binding(env,"WORLD_KERNEL").fetch(new Request("https://world-kernel.internal/internal/lived-now/ensure",{
    method:"POST",
    headers:{
      "content-type":"application/json",
      "x-fibre-private-token":env.FIBRE_PRIVATE_TOKEN,
    },
    body:JSON.stringify({ threadId }),
  }));
  let body=null;
  try{ body=await response.json(); }catch{ /* Non-JSON upstream body; status check below handles error. */ }
  if(!response.ok){
    const error=new Error(body?.detail??body?.error??`World LivedNow failed with HTTP ${response.status}`);
    error.status=response.status;
    error.body=body;
    if(typeof body?.code==="string")error.code=body.code;
    throw error;
  }
  if(body?.result?.present?.situationId!==body?.result?.situationId){
    throw new Error("World LivedNow returned an inconsistent public present");
  }
  return body.result;
}

async function callWorldVisitorEncounter(env, threadId, input, live=false) {
  const response=await binding(env,"WORLD_KERNEL").fetch(new Request("https://world-kernel.internal/internal/public-visitor-encounter",{
    method:"POST",
    headers:{
      "content-type":"application/json",
      "x-fibre-private-token":env.FIBRE_PRIVATE_TOKEN,
      ...(live?{accept:"text/event-stream"}:{}),
    },
    body:JSON.stringify({
      requestId:input.requestId,
      threadId,
      expectedSituationId:input.situationId,
      utterance:input.utterance,
      ...(input.priorEncounterStoryId===undefined
        ?{}
        :{ priorEncounterStoryId:input.priorEncounterStoryId }),
      ...(input.visitorPrincipal===undefined
        ?{}
        :{ visitorPrincipal:input.visitorPrincipal }),
    }),
  }));
  if(live&&response.ok)return response;
  let body=null;
  try{ body=await response.json(); }catch{ /* Non-JSON upstream body; status check below handles error. */ }
  if(!response.ok){
    const error=new Error(body?.detail??body?.error??`World visitor encounter failed with HTTP ${response.status}`);
    error.status=response.status;
    error.body=body;
    throw error;
  }
  return body.result;
}

async function callWorldVisitorInterrupt(env,threadId,requestId){
  const response=await binding(env,"WORLD_KERNEL").fetch(new Request(
    "https://world-kernel.internal/internal/public-visitor-encounter/interrupt",{
      method:"POST",
      headers:{
        "content-type":"application/json",
        "x-fibre-private-token":env.FIBRE_PRIVATE_TOKEN,
      },
      body:JSON.stringify({threadId,requestId}),
    },
  ));
  if(!response.ok)throw new Error(`World visitor interruption failed with HTTP ${response.status}`);
  return response.json();
}

function expectedWorldConflict(error, worldError) {
  return error?.status === 409 && error?.body?.error === worldError;
}

async function runWorldStage(activityRecorder, metadata, operation, expectedConflict) {
  if (activityRecorder === null) return operation();
  let expectedError = null;
  const result = await activityRecorder.runStage(metadata, async () => {
    try {
      return await operation();
    } catch (error) {
      if (!expectedConflict(error)) throw error;
      expectedError = error;
      return null;
    }
  });
  if (expectedError !== null) throw expectedError;
  return result;
}

function worldCurrentPresent(env, activityRecorder, threadId) {
  return runWorldStage(
    activityRecorder,
    {
      threadId,
      stage:"presentation.visit.current_life",
    },
    () => callWorldCurrentPresent(env, threadId),
    (error) => expectedWorldConflict(error, "lived_now_unavailable"),
  );
}

function worldVisitorEncounter(env, activityRecorder, threadId, input) {
  return runWorldStage(
    activityRecorder,
    {
      threadId,
      correlationId:input.situationId,
      stage:"presentation.encounter.submit",
    },
    () => callWorldVisitorEncounter(env, threadId, input),
    (error) => expectedWorldConflict(error, "encounter_scene_changed"),
  );
}

// Every public Thread with its current public present, read through the
// public discovery route itself so nothing more is exposed than it exposes.
async function listPublicThreads(env, ctx) {
  const threads = [];
  let cursor = null;
  for (let page = 0; page < 3; page += 1) {
    const url = new URL("https://presentation.internal/api/threads");
    url.searchParams.set("limit", "200");
    if (cursor !== null) url.searchParams.set("cursor", cursor);
    const response = await baseWorker.fetch(new Request(url), env, ctx);
    if (!response.ok) throw new Error(`public Thread discovery failed with HTTP ${response.status}`);
    const body = await response.json();
    threads.push(...body.threads);
    cursor = body.nextCursor;
    if (cursor === null) break;
  }
  return threads;
}

async function readWorldSociety(env, threadIds) {
  const response = await binding(env, "WORLD_KERNEL").fetch(new Request("https://world-kernel.internal/internal/public-society", {
    method:"POST",
    headers:{ "content-type":"application/json", "x-fibre-private-token":env.FIBRE_PRIVATE_TOKEN },
    body:JSON.stringify({ threadIds }),
  }));
  if (!response.ok) throw new Error(`World public society failed with HTTP ${response.status}`);
  return response.json();
}

const overrideCaches = new WeakMap();

function presentationOverrideCache(env) {
  if (!env || typeof env !== "object") return null;
  let cache = overrideCaches.get(env);
  if (!cache) {
    cache = createLiveOverrideCache({ readOverrides: liveOverrideReaderFromEnv(env) });
    overrideCaches.set(env, cache);
  }
  return cache;
}

async function presentationDeployment(env) {
  const manifest = bundledDeploymentManifest(env?.FIBRE_DEPLOYMENT_ENV);
  const cache = presentationOverrideCache(env);
  const overrides = cache ? await cache.get() : null;
  return resolveEffectiveServiceDeployment(manifest, "thread-presentation", overrides);
}

async function resolveHostModerationRoute(env, activityRecorder = null) {
  return selectModerationRoute(await presentationDeployment(env), {
    port: "moderation",
    environment: env,
    onPrimaryRecovered() {
      clearModelProviderFallback({ service: "thread-presentation", port: "moderation" });
    },
    onFallback({ primary, secondary, errorCode, detail }) {
      const primaryLabel = `${primary.provider} ${primary.modelId}`;
      const secondaryLabel = `${secondary.provider} ${secondary.modelId}`;
      recordModelProviderFallback({
        service: "thread-presentation",
        port: "moderation",
        primary: primaryLabel,
        secondary: secondaryLabel,
        errorCode,
        detail,
      });
      if (activityRecorder !== null) {
        void activityRecorder.record({
          stage: "model.provider.fallback",
          status: "retrying",
          attempt: 1,
          message: `Host moderation fell back from ${primaryLabel} to ${secondaryLabel}: ${detail}`,
          error: { category: "model_provider", code: errorCode, retryable: true },
          evidence: {
            port: "moderation",
            primary: primaryLabel,
            secondary: secondaryLabel,
          },
        }).catch(() => { /* Best-effort telemetry; structured console log already recorded. */ });
      }
    },
    onFailure({ primary, secondary, primaryError, secondaryError }) {
      console.error(JSON.stringify({
        event: "model-provider-fallback-failed",
        service: "thread-presentation",
        port: "moderation",
        primary: `${primary.provider} ${primary.modelId}`,
        secondary: secondary ? `${secondary.provider} ${secondary.modelId}` : null,
        primaryError,
        secondaryError,
      }));
      if (activityRecorder !== null) {
        void activityRecorder.record({
          stage: "model.provider.fallback",
          status: "failed",
          attempt: 1,
          message: "Host moderation unavailable on primary and secondary; Layer 1 regex active.",
          error: {
            category: "model_provider",
            code: secondaryError?.code ?? primaryError?.code ?? "MODEL_PROVIDER_UNAVAILABLE",
            retryable: true,
          },
          evidence: {
            port: "moderation",
            primaryErrorCode: primaryError?.code ?? null,
            secondaryErrorCode: secondaryError?.code ?? null,
          },
        }).catch(() => { /* Best-effort telemetry; structured console log already recorded. */ });
      }
    },
  });
}

async function infraHealth(env) {
  const storage = await createCloudflareInfraDriver({
    objectBucket:env.PRESENTATION_OBJECTS,
    presentationChannels:env.PRESENTATION_CHANNELS,
    catalogDatabase:env.PRESENTATION_CATALOG,
    workflowBindings:env.ASSET_GENERATION ? { asset_generation_v1:env.ASSET_GENERATION } : {},
  }).health.check();
  const moderationRoute = await resolveHostModerationRoute(env, null);
  const moderationCheck = moderationProviderHealthCheck({
    service: "thread-presentation",
    port: "moderation",
    primary: moderationRoute?.primary ?? null,
    secondary: moderationRoute?.secondary ?? null,
  });
  const health = withModelProviders(storage, [moderationCheck]);
  return Response.json({
    ok:storage.level === "normal",
    service:"thread-presentation",
    provider:health.provider,
    health,
  }, { status:storage.level === "normal" ? 200 : 503 });
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (request.method === "GET" && url.pathname === "/internal/health/infra") return infraHealth(env);

    const activityRecorder = createCloudflareActivityRecorder({ env, service: "thread-presentation" });
    const moderationRoute = await resolveHostModerationRoute(env, activityRecorder);
    const conductStore = env.PRESENTATION_CATALOG
      ? createConductReportStore(createCloudflareCatalogPort(env.PRESENTATION_CATALOG))
      : null;

    if (conductStore !== null) {
      const internalConductResponse = await createInternalConductReportsApi({
        store: conductStore,
        privateToken: env.FIBRE_PRIVATE_TOKEN ?? null,
      }).fetch(request);
      if (internalConductResponse !== null) return internalConductResponse;
    }

    const currentLifeApi=createPublicCurrentLifeApi({
      viewerOrigin:env.VIEWER_ORIGIN??null,
      async isPublicThread(threadId,originalRequest){
        const response=await baseWorker.fetch(publicThreadHeadRequest(originalRequest,threadId),env,ctx);
        if(response.status===200)return true;
        if(response.status===404)return false;
        throw new Error(`public Thread lookup failed with HTTP ${response.status}`);
      },
      readPublicThreadIdentity(threadId,originalRequest){
        return readPublicThreadIdentity(env,ctx,originalRequest,threadId);
      },
      classifyAcuteDistress: moderationRoute === null
        ? null
        : (utterance) => moderationRoute.classifier.classify(utterance),
      submitConductReport:conductStore===null?null:async(input)=>{
        const created=await conductStore.create(input);
        if(activityRecorder!==null){
          try{
            await activityRecorder.record({
              threadId:created.threadId,
              stage:"presentation.conduct.reported",
              status:"succeeded",
              attempt:1,
              evidence:{
                reportId:created.reportId,
                category:created.category,
                encounterStoryId:created.encounterStoryId,
              },
            });
          }catch{ /* Best-effort telemetry; report is already persisted in PRESENTATION_CATALOG. */ }
        }
        return created;
      },
      ensureCurrentPresent(threadId){
        return worldCurrentPresent(env,activityRecorder,threadId);
      },
      onPresentViewed({ threadId, present }){
        return scheduleViewedPresentDepiction({ env, ctx, threadId, present });
      },
      submitEncounter(threadId,input){
        return worldVisitorEncounter(env,activityRecorder,threadId,input);
      },
      streamEncounter(threadId,input){
        return callWorldVisitorEncounter(env,threadId,input,true);
      },
      interruptEncounter(threadId,requestId){
        return callWorldVisitorInterrupt(env,threadId,requestId);
      },
      issueVisitorWitness(){
        return issueVisitorWitness({ secret:env.FIBRE_VISITOR_WITNESS_SECRET??env.FIBRE_PRIVATE_TOKEN });
      },
      verifyVisitorWitness(token){
        return verifyVisitorWitness({
          secret:env.FIBRE_VISITOR_WITNESS_SECRET??env.FIBRE_PRIVATE_TOKEN,
          token,
          isRevoked:(principal)=>visitorRevocations.isRevoked(principal),
        });
      },
      revokeVisitorWitness({ visitorPrincipal }){
        visitorRevocations.revoke(visitorPrincipal);
      },
    });
    const currentLifeResponse=await currentLifeApi.fetch(request);
    if(currentLifeResponse!==null)return currentLifeResponse;

    // The society view is shared by every viewer: kept 15 seconds at this edge,
    // so a busy home page reads the World once, not once per visitor. Browsers
    // get no-cache, since the zone stretches any short browser max-age to hours.
    const societyCache=url.pathname==="/api/society/now"&&request.method==="GET"&&typeof caches!=="undefined"
      ?{store:caches.default,key:new Request(`https://presentation.internal/society-now?origin=${encodeURIComponent(request.headers.get("Origin")??"")}`)}:null;
    if(societyCache!==null){
      const hit=await societyCache.store.match(societyCache.key);
      if(hit){const fresh=new Response(hit.body,hit);fresh.headers.set("Cache-Control","no-cache");return fresh;}
    }
    const societyResponse=await createPublicSocietyApi({
      viewerOrigin:env.VIEWER_ORIGIN??null,
      environment:env.FIBRE_ACTIVITY_ENV??null,
      listPublicThreads:()=>listPublicThreads(env,ctx),
      readWorldSociety:(threadIds)=>readWorldSociety(env,threadIds),
    }).fetch(request);
    if(societyResponse!==null){
      if(societyCache!==null&&societyResponse.ok){
        const kept=new Response(societyResponse.clone().body,societyResponse);
        kept.headers.set("Cache-Control","public, max-age=15");
        ctx.waitUntil(societyCache.store.put(societyCache.key,kept));
      }
      return societyResponse;
    }

    return baseWorker.fetch(request, env, ctx);
  },
  queue(batch, env, ctx) { return baseWorker.queue(batch, env, ctx); },
};
