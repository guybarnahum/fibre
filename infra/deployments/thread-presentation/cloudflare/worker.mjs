// Role in Fibre: Cloudflare Worker deployment composition for Thread Presentation
// (HTTP read/write APIs, Durable Object realtime channels, and Asset Completion Queue consumer).
//
// Operational invariants:
// - Public reads (`createPresentationReadApi`) serve only published privacy-bounded bundles/assets.
// - Internal write APIs (Genesis delivery, identity projection, FID reconcile, visual publication,
//   and visual age-anchor reads) require `FIBRE_PRIVATE_TOKEN`.
// - Queue consumers never let secondary telemetry failures abort `message.retry()` or drop later
//   messages in a batch; terminal failures still call `message.retry()` so Cloudflare routes to DLQ.
import { createCloudflareInfraDriver } from "#infra/providers/cloudflare";
import { FibrePresentationChannelDurableObject } from "./presentation-channel-do.mjs";
import { FibreAdminLiveDurableObject } from "./admin-live-do.mjs";
import {
  ASSET_COMPLETION_ROUTE_PRESENTATION,
  ASSET_COMPLETION_ROUTE_WORLD_WAKE,
  assetGenerationCompletionRoute,
  shouldWakeWorldAfterAssetCompletion,
} from "#infra/deployments/asset-generator/completion-routing.mjs";
import { createService, privateTokenAuthorized } from "#infra/service";
import {
  createAssetGenerationService,
  normalizeAssetGenerationCompletion,
  normalizeAssetGenerationSettlement,
  normalizeStoredAssetReceipt,
} from "#services/asset-generator/src/index.mjs";
import {
  createFidLifecycleReconciler,
  createFidPresentationProjectionService,
  createThreadPresentationVisualPublicationReconciler,
  normalizeThreadPresentationBundle,
  presentationCompletionInvalidation,
  publishAdminInvalidation,
  threadPresentationInvalidation,
  presentationProvenanceDigest,
  threadMediaPacketDigest,
  threadPresentationPacketDigest,
} from "#services/thread-presentation/src/index.mjs";
import { createFidLifecycleWriteApi } from "#services/thread-presentation/src/http/fid-lifecycle-write-api.mjs";
import { createGenesisPresentationWriteApi } from "#services/thread-presentation/src/http/genesis-write-api.mjs";
import { createIdentityProjectionWriteApi } from "#services/thread-presentation/src/http/identity-projection-write-api.mjs";
import { createPresentationReadApi, channelIdForThread } from "#services/thread-presentation/src/http/read-api.mjs";
import { PORTRAIT_THUMBNAIL_SPEC, publishPublicPortraitThumbnail } from "#services/thread-presentation/src/portrait-thumbnail.mjs";
import { cloudflarePortraitThumbnail } from "#infra/providers/cloudflare/portrait-thumbnail";
import { createVisualPublicationWriteApi } from "#services/thread-presentation/src/http/visual-publication-write-api.mjs";
import { createPresentationAssetCompletionService } from "#services/world-kernel/src/presentation-asset-completion-service.mjs";
import { createPresentationAssetDemandService } from "#services/world-kernel/src/presentation-asset-demand-service.mjs";
import { planThreadPresentationAssetSlotsWithAdmittedAges } from "#services/world-kernel/src/thread-presentation-asset-planner.mjs";
import { createThreadPresentationAssetPublisher } from "#services/world-kernel/src/thread-presentation-asset-publisher.mjs";
import { createThreadPresentationEmbodimentRewriteService } from "#services/world-kernel/src/thread-presentation-embodiment-rewrite-service.mjs";
import { createThreadPresentationServer } from "#services/world-kernel/src/thread-presentation-server.mjs";
import {readVisualAgeAnchorAdmissions} from "#services/world-kernel/src/visual-age-anchor-catalog.mjs";
import {admittedVisualAgeAnchors} from "#services/world-kernel/src/visual-age-anchors.mjs";
import { createCloudflareActivityRecorder } from "#infra/deployments/cloudflare/activity.mjs";
import { BUNDLED_DEPLOYMENT_MANIFESTS } from "#infra/deployments/environments/bundled.mjs";
import {
  selectImageProviderProfile,
  selectImageProviderRoute,
} from "#infra/deployments/routing/integration-selection.mjs";
import { resolveServiceDeployment } from "#infra/deployments/manifest.mjs";
import {
  COMPLETION_QUEUE_MAX_RETRIES,
  completionQueueFailureDisposition,
} from "./completion-queue-policy.mjs";
import { createFidAuthorityBoundary } from "../fid-authority-boundary.mjs";

export { FibreAdminLiveDurableObject, FibrePresentationChannelDurableObject };

const HTTP_SERVICE = createService({
  serviceName: "thread-presentation",
  health: { role: "presentation-api" },
});
const P3_CAN_THO_THREAD_ID = "thr_pr39_g2_04";
const P3_MARKET_MEDIA_ID = "media_place_market";
function deploymentManifest(env) {
  const environment = env?.FIBRE_DEPLOYMENT_ENV;
  const manifest = BUNDLED_DEPLOYMENT_MANIFESTS[environment];
  if (!manifest) throw new TypeError(`unsupported thread-presentation deployment environment ${String(environment)}`);
  return manifest;
}

function serviceDeployment(env) {
  return resolveServiceDeployment(deploymentManifest(env), "thread-presentation");
}

function assetGeneratorDeployment(env) {
  return resolveServiceDeployment(deploymentManifest(env), "asset-generator");
}

function createInfra(env, { includeWorkflows = true } = {}) {
  return createCloudflareInfraDriver({
    objectBucket: env.PRESENTATION_OBJECTS,
    presentationChannels: env.PRESENTATION_CHANNELS,
    catalogDatabase: env.PRESENTATION_CATALOG,
    workflowBindings: includeWorkflows && env.ASSET_GENERATION
      ? { asset_generation_v1: env.ASSET_GENERATION }
      : {},
  });
}

function createAdminRealtime(env) {
  return createCloudflareInfraDriver({
    realtimeChannels:env.ADMIN_LIVE,
  }).realtime;
}

async function bestEffortAdminInvalidation(realtime, invalidation) {
  if (invalidation === null) return;
  try { await publishAdminInvalidation(realtime, invalidation); }
  catch (error) {
    console.warn(JSON.stringify({
      event:"admin-live-invalidation-failed",
      entity:invalidation.entity,
      id:invalidation.id,
      aspect:invalidation.aspect,
      message:error instanceof Error ? error.message : String(error),
    }));
  }
}

function createVisualReconciler(env, infra, presentationServer, activityRecorder) {
  return createThreadPresentationVisualPublicationReconciler({
    presentationServer,
    infra,
    selectProviderProfile: ({ requiresReferenceObjects }) => selectImageProviderProfile(
      assetGeneratorDeployment(env),
      { requiresReferenceObjects },
    ),
    createDemandService: createPresentationAssetDemandService,
    createVisualRewrite: createThreadPresentationEmbodimentRewriteService,
    ensurePortraitThumbnail:({threadId})=>publishPublicPortraitThumbnail({
      infra,presentationServer,threadId,
      transform:(bytes)=>cloudflarePortraitThumbnail(bytes,env.IMAGES,PORTRAIT_THUMBNAIL_SPEC),
    }),
    ensureFid:({ threadId, idempotencyKey, canonicalReferenceObjectRef }) => createFidLifecycle(
      env,
      infra,
      presentationServer,
    ).reconcile({
      threadId,
      idempotencyKey,
      mode:"ensure",
      canonicalReferenceObjectRef,
    }),
    activityRecorder,
  });
}

function nonEmpty(name, value) {
  if (typeof value !== "string" || value.trim() === "") {
    throw new TypeError(`${name} must be a non-empty string`);
  }
  return value;
}

async function requestWorldReconciliationWake(env, threadId) {
  if (typeof threadId !== "string" || threadId === "") return;
  try {
    const world = env?.WORLD_KERNEL;
    if (!world || typeof world.fetch !== "function") throw new Error("WORLD_KERNEL binding is unavailable");
    const token = typeof env?.FIBRE_PRIVATE_TOKEN === "string" ? env.FIBRE_PRIVATE_TOKEN.trim() : "";
    if (token === "") throw new Error("FIBRE_PRIVATE_TOKEN is unavailable");
    const response = await world.fetch(new Request("https://world-kernel.internal/internal/reconciliation/wake", {
      method:"POST",
      headers:{ "x-fibre-private-token":token },
    }));
    if (!response.ok) throw new Error(`World wake returned HTTP ${response.status}`);
  } catch (error) {
    console.warn(JSON.stringify({
      event:"world-reconciliation-wake-failed",
      threadId,
      message:error instanceof Error ? error.message : String(error),
    }));
  }
}


function createFidLifecycle(env, infra, presentationServer) {
  const authorityBinding = env?.FIBRE_IDENTITY_AUTHORITY;
  if (!authorityBinding || typeof authorityBinding.fetch !== "function") {
    throw new TypeError("FIBRE_IDENTITY_AUTHORITY service binding is required");
  }
  const fidAuthority = createFidAuthorityBoundary({
    baseUrl:"https://fibre-identity-authority.internal",
    privateToken:env.FIBRE_PRIVATE_TOKEN,
    fetchImpl:(input, init) => authorityBinding.fetch(input instanceof Request ? input : new Request(input, init)),
  });
  return createFidLifecycleReconciler({
    fidAuthority,
    presentationProjection:createFidPresentationProjectionService({ presentationServer, infra }),
  });
}

async function requestJson(request) {
  try {
    return await request.json();
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Opt-In P3 Fixture Harness (Active Only When P3_FIXTURE_MODE === "1")
// ---------------------------------------------------------------------------

function fixtureBundleDigests(bundle) {
  const normalized = normalizeThreadPresentationBundle(bundle);
  return {
    presentation: threadPresentationPacketDigest(normalized.presentation),
    media: threadMediaPacketDigest(normalized.media),
    provenance: presentationProvenanceDigest(normalized.provenance),
  };
}

function sameFixtureBundle(snapshot, bundle) {
  const existing = {
    presentation: threadPresentationPacketDigest(snapshot.presentation),
    media: threadMediaPacketDigest(snapshot.media),
    provenance: presentationProvenanceDigest(snapshot.provenance),
  };
  const incoming = fixtureBundleDigests(bundle);
  return existing.presentation === incoming.presentation
    && existing.media === incoming.media
    && existing.provenance === incoming.provenance;
}

async function p3Slot(presentationServer, infra, { threadId, mediaId }) {
  const channelId = channelIdForThread(threadId);
  const current = await presentationServer.getSnapshot(channelId);
  if (current === null) throw new Error(`seed fixture Thread ${threadId} before generating media`);
  const plan = await planThreadPresentationAssetSlotsWithAdmittedAges({
    infra,
    bundle: {
      presentation: current.snapshot.presentation,
      media: current.snapshot.media,
      provenance: current.snapshot.provenance,
    },
    snapshotObjectRef: current.pointer.objectRef,
    snapshotDigest: current.pointer.snapshotDigest,
  });
  const slot = plan.slots.find((candidate) => candidate.mediaId === mediaId);
  if (!slot || slot.status !== "missing") throw new Error(`fixture media slot ${mediaId} is not eligible for generation`);
  return slot;
}

async function publishP3Fixture({ bundle, presentationServer, objectRef = null, snapshotVersion = "p3-fixture-v1" }) {
  const presentation = bundle?.presentation;
  const threadId = nonEmpty("fixture threadId", presentation?.manifest?.threadId);
  if (presentation?.manifest?.fixture !== true) throw new TypeError("P3 seed accepts fixture presentations only");
  const channelId = channelIdForThread(threadId);
  const current = await presentationServer.getSnapshot(channelId);
  if (current !== null) {
    if (current.pointer.threadId !== threadId || !sameFixtureBundle(current.snapshot, bundle)) {
      throw new TypeError(`fixture Thread ${threadId} is already seeded with different content`);
    }
    return { ok: true, fixture: true, reused: true, threadId, channelId, lifecycleStatus: presentation.manifest.lifecycleStatus, snapshotVersion: current.pointer.snapshotVersion, snapshotDigest: current.pointer.snapshotDigest, cursor: current.pointer.sequence };
  }
  const result = await presentationServer.publishSnapshot({
    channelId,
    objectRef: objectRef ?? `p3_fixture_snapshot_${threadId}_v1`,
    snapshotVersion,
    bundle,
    catalog: { publiclyVisible: true, p3Fixture: true },
  });
  return { ok: true, fixture: true, reused: false, threadId, channelId, lifecycleStatus: presentation.manifest.lifecycleStatus, snapshotVersion: result.pointer.snapshotVersion, snapshotDigest: result.pointer.snapshotDigest, cursor: result.pointer.sequence };
}

async function scheduleP3Media({
  env,
  infra,
  presentationServer,
  threadId,
  mediaId,
  providerMode = "primary",
  primaryProfile = null,
}) {
  if (!["primary", "secondary"].includes(providerMode)) throw new TypeError("providerMode must be primary or secondary");
  const slot = await p3Slot(presentationServer, infra, { threadId, mediaId });
  const requestedAt = new Date().toISOString();
  const deployment = assetGeneratorDeployment(env);
  const requiresReferenceObjects = slot.referenceObjectRefs.length > 0;
  const providerProfile = primaryProfile === null
    ? selectImageProviderProfile(deployment, { requiresReferenceObjects })
    : nonEmpty("primaryProfile", primaryProfile);
  selectImageProviderRoute(deployment, {
    primaryProfile:providerProfile,
    requiresReferenceObjects,
    mode:providerMode,
  });
  const routedSlot = {
    ...slot,
    context:{ ...slot.context, imageProviderMode:providerMode },
  };
  const demandService = createPresentationAssetDemandService({ infra });
  const reconciled = await demandService.reconcile({
    scope:{ entityKind:"thread", entityRef:threadId },
    slots:[routedSlot],
    requestedAt,
    providerProfile,
    regenerationKey:`fixture_provider_${providerMode}`,
  });
  const current = reconciled.projection.demands.find((entry) => entry.demand.current && entry.demand.job.context?.kind === "thread_presentation_media" && entry.demand.job.context.mediaId === mediaId);
  if (!current) throw new Error(`fixture media demand ${mediaId} did not persist as current`);
  const service = createAssetGenerationService({ infra });
  const workflow = await service.status(current.demand.job.jobId);
  return { ok: true, fixture: true, threadId, mediaId, providerProfile, providerMode, demandId: current.demand.demandId, jobId: current.demand.job.jobId, objectRef: current.demand.job.outputObjectRef, workflow: workflow ?? current.dispatch };
}

async function maybeHandleP3Fixture(request, env, infra, presentationServer) {
  if (env.P3_FIXTURE_MODE !== "1") return null;
  const url = new URL(request.url);
  if (url.pathname === "/__p3/fixtures/thread" && request.method === "POST") {
    const body = await requestJson(request);
    if (body === null) return Response.json({ error: "invalid_json" }, { status: 400 });
    try { return Response.json(await publishP3Fixture({ bundle: body.bundle, presentationServer })); }
    catch (error) { return Response.json({ error: "invalid_p3_fixture", detail: error.message }, { status: 400 }); }
  }
  if (url.pathname === "/__p3/fixtures/generate" && request.method === "POST") {
    if (!env.ASSET_GENERATION) return Response.json({ error: "asset_workflow_not_configured" }, { status: 503 });
    const body = await requestJson(request);
    if (body === null) return Response.json({ error: "invalid_json" }, { status: 400 });
    try { return Response.json(await scheduleP3Media({
      env,
      infra,
      presentationServer,
      threadId:nonEmpty("threadId", body.threadId),
      mediaId:nonEmpty("mediaId", body.mediaId),
      providerMode:body.providerMode ?? "primary",
      primaryProfile:body.primaryProfile ?? null,
    })); }
    catch (error) { return Response.json({ error: "invalid_p3_generation_request", detail: error.message }, { status: 400 }); }
  }
  if (url.pathname === "/__p3/fixtures/can-tho" && request.method === "POST") {
    const body = await requestJson(request);
    if (body === null) return Response.json({ error: "invalid_json" }, { status: 400 });
    const presentation = body?.bundle?.presentation;
    if (presentation?.manifest?.threadId !== P3_CAN_THO_THREAD_ID || presentation?.manifest?.lifecycleStatus !== "genesis_candidate" || presentation?.manifest?.fixture !== true) return Response.json({ error: "invalid_p3_fixture" }, { status: 400 });
    return Response.json(await publishP3Fixture({ bundle: body.bundle, presentationServer, objectRef: "p3_fixture_snapshot_thr_pr39_g2_04_v1", snapshotVersion: "p3-can-tho-v1" }));
  }
  if (url.pathname === "/__p3/fixtures/can-tho/generate-market" && request.method === "POST") {
    if (!env.ASSET_GENERATION) return Response.json({ error: "asset_workflow_not_configured" }, { status: 503 });
    return Response.json(await scheduleP3Media({ env, infra, presentationServer, threadId: P3_CAN_THO_THREAD_ID, mediaId: P3_MARKET_MEDIA_ID }));
  }
  const statusMatch = /^\/__p3\/workflows\/([A-Za-z0-9._:-]+)$/.exec(url.pathname);
  if (statusMatch && request.method === "GET") {
    const service = createAssetGenerationService({ infra });
    const status = await service.status(statusMatch[1]);
    return status === null ? Response.json({ error: "workflow_not_found" }, { status: 404 }) : Response.json({ ok: true, workflow: status });
  }
  if (url.pathname.startsWith("/__p3/") && request.method !== "GET" && request.method !== "POST") return Response.json({ error: "method_not_allowed" }, { status: 405 });
  return null;
}

// ---------------------------------------------------------------------------
// Asset Completion Routing & Queue Consumer Helpers
// ---------------------------------------------------------------------------

function createCompletionConsumer(env, infra, presentationServer) {
  const publisher = createThreadPresentationAssetPublisher({ infra, presentationServer });
  return createPresentationAssetCompletionService({
    infra,
    async publishReady({ scope, receipt }) {
      if (scope.entityKind === "thread") {
        return publisher.publishReady({ receipt, channelId: channelIdForThread(scope.entityRef) });
      }
      if (scope.entityKind === "experience" && receipt.context?.currentPresent === true) {
        return publisher.publishReady({
          receipt,
          channelId: channelIdForThread(receipt.context.threadId),
        });
      }
      return null;
    },
  });
}

function decodeStoredJson(stored) {
  try {
    return JSON.parse(new TextDecoder().decode(stored.bytes));
  } catch {
    return null;
  }
}

async function completionReceiptForRouting(infra, rawCompletion) {
  const completion = normalizeAssetGenerationCompletion(rawCompletion);
  const stored = await infra.objects.get(completion.receiptObjectRef);
  if (stored === null) throw new Error("asset completion receipt object is not yet readable");
  if (stored.digest !== completion.receiptDigest) {
    throw new Error("asset completion receipt digest does not match immutable storage");
  }
  const parsed = decodeStoredJson(stored);
  if (parsed === null) throw new Error("asset completion receipt contains invalid JSON");
  const receipt = normalizeStoredAssetReceipt(parsed);
  if (receipt.jobId !== completion.jobId) {
    throw new Error("asset completion jobId does not match stored receipt");
  }
  return receipt;
}

async function completionActivityIdentity(infra, rawCompletion) {
  let jobId = typeof rawCompletion?.jobId === "string" ? rawCompletion.jobId : null;
  try {
    const completion = normalizeAssetGenerationCompletion(rawCompletion);
    jobId = completion.jobId;
    const stored = await infra.objects.get(completion.receiptObjectRef);
    if (stored === null) return Object.freeze({ threadId: null, mediaId: null, jobId });
    const parsed = decodeStoredJson(stored);
    if (parsed === null) return Object.freeze({ threadId: null, mediaId: null, jobId });
    const receipt = normalizeStoredAssetReceipt(parsed);
    const context = receipt.context;
    if (context?.kind !== "thread_presentation_media"
      && !(context?.kind === "experience_presentation_media" && context.currentPresent === true)) {
      return Object.freeze({ threadId: null, mediaId: null, jobId });
    }
    return Object.freeze({
      threadId: typeof context.threadId === "string" ? context.threadId : null,
      mediaId: typeof context.mediaId === "string" ? context.mediaId : null,
      jobId,
    });
  } catch {
    return Object.freeze({ threadId: null, mediaId: null, jobId });
  }
}


async function readEncounterAgeReferences({infra,presentationServer,threadId}){
  const current=await presentationServer.getSnapshot(channelIdForThread(threadId));
  if(current===null||current.pointer.threadId!==threadId)return null;
  const roots=current.snapshot.presentation.visualIdentity?.referenceObjectRefs??[];
  if(roots.length!==1)return {canonicalReferenceDigest:null,ageAnchorAdmissions:[]};
  const admissions=await readVisualAgeAnchorAdmissions(infra.catalog,threadId);
  if(admissions.length===0)return {canonicalReferenceDigest:null,ageAnchorAdmissions:[]};
  const root=await infra.objects.head(roots[0]);
  if(!root?.digest)throw new Error("Admitted canonical portrait is unavailable");
  return {
    canonicalReferenceDigest:root.digest,
    ageAnchorAdmissions:admittedVisualAgeAnchors({
      threadId,canonicalReferenceObjectRef:roots[0],
      canonicalReferenceDigest:root.digest,admissions,
    }),
  };
}

// ADR-0051 Rule 8: schedule lazy present depiction when a human opens a Thread
// snapshot or /meet visit, without blocking or failing the read response.
export function scheduleViewedPresentDepiction({
  env,
  ctx = null,
  threadId,
  present,
  infra = null,
  presentationServer = null,
  activityRecorder = null,
}) {
  if (!env?.ASSET_GENERATION
    || !env?.PRESENTATION_CATALOG
    || !env?.PRESENTATION_OBJECTS
    || !env?.PRESENTATION_CHANNELS) {
    return null;
  }
  const effectiveInfra = infra ?? createInfra(env);
  const effectiveServer = presentationServer ?? createThreadPresentationServer({ infra: effectiveInfra });
  const effectiveActivity = activityRecorder ?? createCloudflareActivityRecorder({ env, service: "thread-presentation" });
  const task = Promise.resolve()
    .then(() => createVisualReconciler(env, effectiveInfra, effectiveServer, effectiveActivity)
      .ensureCurrentPresentDepiction({ threadId, present }))
    .catch((error) => {
      console.warn(JSON.stringify({
        event: "viewed-present-depiction-failed",
        threadId,
        situationId: present?.situationId ?? null,
        message: error instanceof Error ? error.message : String(error),
      }));
    });
  if (typeof ctx?.waitUntil === "function") ctx.waitUntil(task);
  return task;
}

// ---------------------------------------------------------------------------
// Cloudflare Worker Entry Points (HTTP Fetch & Asset Completion Queue)
// ---------------------------------------------------------------------------

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (request.method === "GET" && url.pathname === "/healthz"){
      const response=await HTTP_SERVICE.fetch(request);
      return Response.json({...await response.json(),
        deploymentGitSha:env.FIBRE_DEPLOYMENT_GIT_SHA??null,
      },{status:response.status});
    }
    const infra = createInfra(env);
    const adminRealtime = createAdminRealtime(env);
    const activityRecorder = createCloudflareActivityRecorder({ env, service: "thread-presentation" });
    const presentationServer = createThreadPresentationServer({ infra });
    const ageRefsMatch=new RegExp("^/internal/threads/([A-Za-z0-9._:-]+)/visual-age-anchors$").exec(url.pathname);
    if(request.method==="GET" && ageRefsMatch){
      if(!privateTokenAuthorized(request, env.FIBRE_PRIVATE_TOKEN)){
        return Response.json({error:"unauthorized"},{status:401});
      }
      const threadId=ageRefsMatch[1];
      try{
        const references=await readEncounterAgeReferences({infra,presentationServer,threadId});
        return references===null
          ?Response.json({error:"thread_presentation_not_found"},{status:404})
          :Response.json({threadId,...references});
      }catch(error){
        return Response.json({error:"visual_age_references_unavailable",detail:error.message},{status:503});
      }
    }
    const genesisWriteApi = createGenesisPresentationWriteApi({ presentationServer, privateToken: env.FIBRE_PRIVATE_TOKEN ?? null });
    const genesisWriteResponse = await genesisWriteApi.fetch(request);
    if (genesisWriteResponse !== null) return genesisWriteResponse;

    const identityWriteApi = createIdentityProjectionWriteApi({
      presentationServer,
      privateToken: env.FIBRE_PRIVATE_TOKEN ?? null,
    });
    const identityWriteResponse = await identityWriteApi.fetch(request);
    if (identityWriteResponse !== null) return identityWriteResponse;

    const fixtureResponse = await maybeHandleP3Fixture(request, env, infra, presentationServer);
    if (fixtureResponse !== null) return fixtureResponse;

    if (url.pathname === "/internal/fid/reconcile") {
      const fidWriteApi = createFidLifecycleWriteApi({
        reconciler:createFidLifecycle(env, infra, presentationServer),
        privateToken:env.FIBRE_PRIVATE_TOKEN ?? null,
      });
      const fidWriteResponse = await fidWriteApi.fetch(request);
      if (fidWriteResponse !== null) return fidWriteResponse;
    }

    const visualWriteApi = createVisualPublicationWriteApi({
      reconciler: createVisualReconciler(env, infra, presentationServer, activityRecorder),
      privateToken: env.FIBRE_PRIVATE_TOKEN ?? null,
    });
    const visualWriteResponse = await visualWriteApi.fetch(request);
    if (visualWriteResponse !== null) return visualWriteResponse;

    const finCardVerifier = env.FIBRE_IDENTITY_AUTHORITY && typeof env.FIBRE_PRIVATE_TOKEN === "string" && env.FIBRE_PRIVATE_TOKEN.trim() !== ""
      ? createFidAuthorityBoundary({
        baseUrl: "https://fibre-identity-authority.internal",
        privateToken: env.FIBRE_PRIVATE_TOKEN,
        fetchImpl: (target, init) => env.FIBRE_IDENTITY_AUTHORITY.fetch(target, init),
      }).verifyCard
      : null;

    const workCvProvider = typeof env.WORK_MARKET?.fetch === "function"
      && typeof env.FIBRE_PRIVATE_TOKEN === "string"
      && env.FIBRE_PRIVATE_TOKEN.trim() !== ""
      ? async (threadId) => {
        const res = await env.WORK_MARKET.fetch(new Request(
          `https://work-market.internal/cv/${encodeURIComponent(`thread:${threadId}`)}`,
          {
            headers: {
              Accept: "application/json",
              "x-fibre-private-token": env.FIBRE_PRIVATE_TOKEN,
            },
          },
        ));
        if (!res.ok) return null;
        const payload = await res.json().catch(() => null);
        return payload && typeof payload === "object" ? payload : null;
      }
      : null;

    const api = createPresentationReadApi({
      infra,
      presentationServer,
      viewerOrigin: env.VIEWER_ORIGIN ?? null,
      finCardVerifier,
      workCvProvider,
      onPresentViewed: ({ threadId, present }) => scheduleViewedPresentDepiction({
        env,
        ctx,
        threadId,
        present,
        infra,
        presentationServer,
        activityRecorder,
      }),
      openStream({ channelId, request: streamRequest }) { return env.PRESENTATION_CHANNELS.getByName(channelId).fetch(streamRequest); },
    });
    return api.fetch(request);
  },

  async queue(batch, env) {
    const infra = createInfra(env);
    const adminRealtime = createAdminRealtime(env);
    const activityRecorder = createCloudflareActivityRecorder({ env, service: "thread-presentation" });
    const presentationServer = createThreadPresentationServer({ infra });
    const completions = createCompletionConsumer(env, infra, presentationServer);
    for (const message of batch.messages) {
      if (message.body?.settlementVersion === "asset-generation-settlement-v0.1") {
        let settlement;
        try {
          settlement = normalizeAssetGenerationSettlement(message.body);
        } catch (error) {
          console.error(JSON.stringify({
            event:"asset_generation_settlement_invalid",
            queue:batch.queue,
            messageId:message.id,
            error:error instanceof Error ? error.message : String(error),
          }));
          message.ack();
          continue;
        }
        const route = assetGenerationCompletionRoute({ context:settlement.context });
        if (route === ASSET_COMPLETION_ROUTE_WORLD_WAKE
          || shouldWakeWorldAfterAssetCompletion({ context:settlement.context })) {
          await requestWorldReconciliationWake(env, settlement.context?.threadId);
        }
        message.ack();
        continue;
      }

      let routingReceipt;
      try {
        routingReceipt = await completionReceiptForRouting(infra, message.body);
      } catch (error) {
        const exponent = Math.min(Math.max(message.attempts - 1, 0), 6);
        console.error(JSON.stringify({
          event:"asset_completion_route_retry",
          queue:batch.queue,
          messageId:message.id,
          attempts:message.attempts,
          error:error instanceof Error ? error.message : String(error),
        }));
        message.retry({ delaySeconds:Math.min(300, 5 * (2 ** exponent)) });
        continue;
      }

      const route = assetGenerationCompletionRoute(routingReceipt);
      if (route === ASSET_COMPLETION_ROUTE_WORLD_WAKE) {
        await requestWorldReconciliationWake(env, routingReceipt.context?.threadId);
        message.ack();
        continue;
      }
      if (route !== ASSET_COMPLETION_ROUTE_PRESENTATION) {
        message.ack();
        continue;
      }

      try {
        const completion = await completions.consume(message.body);
        await bestEffortAdminInvalidation(adminRealtime, presentationCompletionInvalidation(completion));
        if (
          completion?.handled === true
          && completion?.duplicate !== true
          && completion?.stale !== true
          && shouldWakeWorldAfterAssetCompletion(completion.receipt)
        ) {
          await requestWorldReconciliationWake(env, completion.scope?.entityRef);
        }
        if (
          activityRecorder !== null
          && completion?.handled === true
          && completion?.duplicate !== true
          && completion?.stale !== true
          && completion?.scope?.entityKind === "thread"
          && completion?.publication !== null
        ) {
          await activityRecorder.record({
            threadId:completion.scope.entityRef,
            causationId:completion.receipt?.jobId ?? null,
            stage:"presentation.asset_completion.consume",
            status:"succeeded",
            attempt:message.attempts,
            evidence:{
              objectRef:completion.receipt?.objectRef ?? null,
              queueMessageId:message.id,
            },
          });
        }
        message.ack();
      } catch (error) {
        const detail = error instanceof Error ? error.message : String(error);
        const disposition = completionQueueFailureDisposition({ attempts: message.attempts });
        const identity = await completionActivityIdentity(infra, message.body);
        if (disposition.terminal) {
          await bestEffortAdminInvalidation(adminRealtime, threadPresentationInvalidation(identity.threadId));
        }
        if (activityRecorder !== null) {
          // Best-effort telemetry: D1 outages must not abort message.retry() or remaining batch items.
          try {
            await activityRecorder.record({
              threadId: identity.threadId,
              stage: "presentation.asset_completion.consume",
              status: disposition.status,
              attempt: message.attempts,
              message: detail,
              error: {
                category: "reconciliation",
                code: disposition.code,
                retryable: disposition.retryable,
              },
              evidence: {
                queue: batch.queue,
                messageId: message.id,
                jobId: identity.jobId,
                mediaId: identity.mediaId,
                maxRetries: COMPLETION_QUEUE_MAX_RETRIES,
              },
            });
          } catch (recordError) {
            console.warn(JSON.stringify({
              event: "presentation_asset_completion_activity_record_failed",
              queue: batch.queue,
              messageId: message.id,
              error: recordError instanceof Error ? recordError.message : String(recordError),
            }));
          }
        }
        console.error(JSON.stringify({
          event: disposition.terminal ? "presentation_asset_completion_exhausted" : "presentation_asset_completion_retry",
          queue: batch.queue,
          messageId: message.id,
          attempts: message.attempts,
          jobId: identity.jobId,
          threadId: identity.threadId,
          mediaId: identity.mediaId,
          error: detail,
        }));
        const exponent = Math.min(Math.max(message.attempts - 1, 0), 6);
        // Even on terminal attempts, call retry() so Cloudflare Queues routes the exhausted message to the DLQ.
        message.retry({ delaySeconds: Math.min(300, 5 * (2 ** exponent)) });
      }
    }
  },
};