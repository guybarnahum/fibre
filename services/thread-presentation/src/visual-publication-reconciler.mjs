// Role in Fibre: Thread Presentation service module for visual publication reconciler (createThreadPresentationVisualPublicationReconciler).
// Projects privacy-bounded public Thread profiles, media, and visitor seams.
import { THREAD_PRESENTATION_STREAM_VERSION } from "fibre/world-kernel/thread-presentation-contracts";
import { planCurrentPresentDepiction } from "./current-present-depiction.mjs";
import { normalizePublicWhereabouts, publicPresentPayload } from "./current-present-projector.mjs";
import { threadPresentationChannelId } from "./public-asset-resolver.mjs";
import {readVisualAgeAnchorAdmissions} from "fibre/world-kernel/thread-presentation-contracts";

function assertId(name, value) {
  if (typeof value !== "string" || value.trim() === "") {
    throw new TypeError(`${name} must be a non-empty string`);
  }
  return value;
}

function assertIsoTimestamp(name, value) {
  if (typeof value !== "string" || !Number.isFinite(Date.parse(value))) {
    throw new TypeError(`${name} must be an ISO timestamp`);
  }
  return value;
}

function optionalRegenerationKey(value) {
  if (value === null || value === undefined) return null;
  if (typeof value !== "string" || value.trim() === "") {
    throw new TypeError("regenerationKey must be a non-empty string when supplied");
  }
  return value.trim();
}

function requireFunction(name, value) {
  if (typeof value !== "function") {
    throw new TypeError(`Thread Presentation visual reconciler requires ${name}()`);
  }
  return value;
}

function requireProviderSelector(value) {
  return requireFunction("selectProviderProfile", value);
}

function optionalActivityRecorder(value) {
  if (value === null) return null;
  if (!value || typeof value.record !== "function" || typeof value.runStage !== "function") {
    throw new TypeError("Thread Presentation activityRecorder must expose record() and runStage()");
  }
  return value;
}

async function bestEffortRecord(activity, record) {
  if (activity === null) return;
  try { await activity.record(record); } catch { /* Best-effort telemetry; never block visual publication. */ }
}

async function runChangedStage(activity, metadata, operation, changed) {
  try {
    const result = await operation();
    if (changed(result)) {
      await bestEffortRecord(activity, { ...metadata, status: "succeeded" });
    }
    return result;
  } catch (error) {
    await bestEffortRecord(activity, {
      ...metadata,
      status: "failed",
      message: error instanceof Error ? error.message : String(error),
      error: { category: "reconciliation", code: "PRESENTATION_RECONCILIATION_FAILED", retryable: true },
    });
    throw error;
  }
}

function activityIdentity(threadId, supplied = {}) {
  return Object.freeze({
    requestId: supplied.requestId ?? null,
    genesisId: supplied.genesisId ?? null,
    threadId,
    correlationId: supplied.correlationId ?? null,
    causationId: supplied.causationId ?? null,
    parentOperationId: supplied.parentOperationId ?? null,
  });
}

function normalizeAdmittedCanonicalPortrait(candidate) {
  if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) {
    throw new TypeError("Thread Presentation visual reconciliation requires an admitted canonical portrait");
  }
  assertId("embodiment.embodimentId", candidate.embodimentId);
  assertId("embodiment.threadId", candidate.threadId);
  if (candidate.kind !== "portrait"
    || candidate.visibility !== "public"
    || candidate.status !== "available"
    || typeof candidate.asset?.referenceObjectRef !== "string"
    || candidate.asset.referenceObjectRef.trim() === "") {
    throw new TypeError("Thread Presentation visual reconciliation requires an admitted public canonical portrait");
  }
  return candidate;
}

function result(complete, stage, detail = {}) {
  return Object.freeze({ complete, stage, detail: Object.freeze({ ...detail }) });
}

function suppliedEmbodimentReader(embodiment) {
  return Object.freeze({
    listCurrent(threadId) {
      return threadId === embodiment.threadId ? [embodiment] : [];
    },
  });
}

// The latest present, and what the public knows now of where the Thread is
// (ADR-0040): every public read of this channel's history stays within it,
// even when the knowledge changed without a new present.
async function retainLatestPresent(catalog, channelId, event, channelRecord, publicWhereabouts) {
  const prior = channelRecord?.currentPresent;
  const newer = !(Number.isSafeInteger(prior?.sequence) && prior.sequence > event.sequence);
  const currentPresent = newer ? Object.freeze({ sequence:event.sequence, event }) : prior;
  await catalog.upsert(channelId, { ...channelRecord, currentPresent,
    ...(publicWhereabouts === null ? {} : { publicWhereabouts }) });
  return currentPresent;
}

async function publishCurrentPresent({
  infra,
  presentationServer,
}, { threadId, present, publicWhereabouts = null } = {}) {
  if (!infra?.catalog
    || typeof infra.catalog.get !== "function"
    || typeof infra.catalog.upsert !== "function") {
    throw new TypeError("current present publication requires presentation catalog access");
  }
  if (!presentationServer
    || typeof presentationServer.getSnapshot !== "function"
    || typeof presentationServer.appendEvent !== "function") {
    throw new TypeError("current present publication requires presentation snapshot and stream access");
  }

  const channelId = threadPresentationChannelId(threadId);
  const [current, catalog] = await Promise.all([
    presentationServer.getSnapshot(channelId),
    infra.catalog.get(channelId),
  ]);
  if (current === null || current.pointer.threadId !== threadId || catalog?.publiclyVisible !== true) {
    const error = new Error(`Thread ${threadId} does not have an admitted public presentation`);
    error.code = "THREAD_PRESENTATION_NOT_PUBLIC";
    error.retryable = true;
    throw error;
  }

  const accepted = await presentationServer.appendEvent({
    streamVersion:THREAD_PRESENTATION_STREAM_VERSION,
    eventId:`present_${present?.situationId ?? "invalid"}`,
    threadId,
    channelId,
    occurredAt:present?.establishedAt,
    emittedAt:present?.establishedAt,
    kind:"present.updated",
    provenanceRef:present?.situationId,
    sourceReferences:[present?.situationId],
    payload:present,
  });
  await retainLatestPresent(infra.catalog, channelId, accepted.event, catalog, normalizePublicWhereabouts(publicWhereabouts));

  // ADR-0051 Rule 8: publishing a present records its scene facts in the stream
  // and catalog without requesting an image. The depiction is requested lazily
  // only when a human first opens that present (`ensureCurrentPresentDepiction`).
  return Object.freeze({
    event:accepted.event,
    duplicate:accepted.duplicate,
    depiction:null,
  });
}

// ADR-0051 Rule 8: request a present's scene depiction only when a human views
// it, using the exact recorded scene facts stored when the situation was enacted.
async function ensureCurrentPresentDepiction({
  infra,
  presentationServer,
  selectProviderProfile,
  demandService,
}, { threadId, present = null } = {}) {
  assertId("threadId", threadId);
  if (!infra?.catalog || typeof infra.catalog.get !== "function") {
    throw new TypeError("current present depiction requires presentation catalog access");
  }
  if (!presentationServer || typeof presentationServer.getSnapshot !== "function") {
    throw new TypeError("current present depiction requires presentation snapshot access");
  }

  const channelId = threadPresentationChannelId(threadId);
  const [current, catalog] = await Promise.all([
    presentationServer.getSnapshot(channelId),
    infra.catalog.get(channelId),
  ]);
  if (current === null || current.pointer.threadId !== threadId || catalog?.publiclyVisible !== true) {
    return Object.freeze({ requested:false, reason:"thread_not_public", depiction:null });
  }

  const rawPresent = present ?? catalog?.currentPresent?.event?.payload ?? null;
  if (!rawPresent || typeof rawPresent !== "object" || typeof rawPresent.situationId !== "string" || typeof rawPresent.depictionMediaId !== "string") {
    return Object.freeze({ requested:false, reason:"no_current_present", depiction:null });
  }

  // Respect current public whereabouts (ADR-0040) when rendering lazily later.
  const effectivePresent = publicPresentPayload(rawPresent, normalizePublicWhereabouts(catalog?.publicWhereabouts ?? null));
  const scope = { entityKind:"experience", entityRef:effectivePresent.situationId };
  const slotKey = `present:${effectivePresent.situationId}:media:${effectivePresent.depictionMediaId}`;

  // Fast-path: if this present's depiction is already ready or dispatched, do
  // not repeat R2 head/age-anchor/idempotency work on subsequent human views.
  if (typeof demandService.get === "function") {
    const existing = await demandService.get(scope);
    const active = existing?.demands?.find((entry) => entry.demand.current && entry.demand.slotKey === slotKey) ?? null;
    if (active !== null && (active.demand.state === "ready" || (active.demand.state === "pending" && active.dispatch !== null))) {
      return Object.freeze({ requested:false, reason:"already_requested", depiction:existing });
    }
  }

  // Age anchors are presentation-only evidence. Resolve them from the same
  // admitted catalog and immutable object store as Observatory, at demand time.
  const presentation = current.snapshot.presentation;
  const canonicalRef = presentation.visualIdentity?.referenceObjectRefs?.length === 1
    ? presentation.visualIdentity.referenceObjectRefs[0] : null;
  const admissions = canonicalRef !== null && presentation.subject?.birthDate
    && typeof infra.catalog.list === "function"
    ? await readVisualAgeAnchorAdmissions(infra.catalog, threadId) : [];
  const canonical = admissions.length > 0
    ? await infra.objects.head(canonicalRef) : null;
  if (admissions.length > 0 && !canonical?.digest) {
    throw new Error("Admitted canonical portrait is unavailable for age-conditioned depiction");
  }
  const slot = planCurrentPresentDepiction({
    present:effectivePresent,
    presentation,
    ageAnchorAdmissions:admissions,
    canonicalReferenceDigest:canonical?.digest ?? null,
  });
  const providerProfile = selectProviderProfile({
    requiresReferenceObjects:slot.referenceObjectRefs.length > 0,
  });
  const depiction = await demandService.reconcile({
    scope,
    slots:[slot],
    requestedAt:effectivePresent.establishedAt,
    providerProfile,
  });
  return Object.freeze({ requested:true, reason:"reconciled", depiction });
}

export function createThreadPresentationVisualPublicationReconciler({
  presentationServer,
  infra,
  selectProviderProfile,
  createDemandService,
  createVisualRewrite,
  ensureFid,
  ensurePortraitThumbnail = null,
  activityRecorder = null,
} = {}) {
  if (!presentationServer
    || typeof presentationServer.getSnapshot !== "function"
    || typeof presentationServer.publishSnapshot !== "function") {
    throw new TypeError("Thread Presentation visual reconciler requires PresentationServer");
  }
  if (!infra) throw new TypeError("Thread Presentation visual reconciler requires infra");
  requireProviderSelector(selectProviderProfile);
  requireFunction("createDemandService", createDemandService);
  requireFunction("createVisualRewrite", createVisualRewrite);
  requireFunction("ensureFid", ensureFid);
  const activity = optionalActivityRecorder(activityRecorder);
  const demandService = createDemandService({ infra });

  return Object.freeze({
    async reconcileAvailableEmbodiment({
      threadId,
      embodiment: candidate,
      observedAt,
      activityContext = {},
      regenerationKey = null,
    } = {}) {
      assertId("threadId", threadId);

      assertIsoTimestamp("observedAt", observedAt);
      const normalizedRegenerationKey = optionalRegenerationKey(regenerationKey);
      const context = activityIdentity(threadId, activityContext);
      const embodiment = normalizeAdmittedCanonicalPortrait(candidate);
      if (embodiment.threadId !== threadId) {
        throw new TypeError("supplied Embodiment belongs to a different Thread");
      }
      const canonicalObjectRef = embodiment.asset.referenceObjectRef;

      const channelId = threadPresentationChannelId(threadId);
      const initial = await presentationServer.getSnapshot(channelId);
      if (initial === null) return result(false, "awaiting_genesis_projection");

      const visualRewrite = createVisualRewrite({
        presentationServer,
        embodimentReader: suppliedEmbodimentReader(embodiment),
      });
      const visual = await runChangedStage(activity, {
        ...context,
        stage: "presentation.visual_identity.project",
        attempt: 1,
        evidence: { embodimentId: embodiment.embodimentId, objectRef: canonicalObjectRef },
      }, async () => visualRewrite.project({
        channelId,
        embodimentId: embodiment.embodimentId,
      }), (entry) => entry?.reused !== true);

      let thumbnail=null;
      let thumbnailError=null;
      if(ensurePortraitThumbnail!==null){
        try {
          thumbnail=await ensurePortraitThumbnail({threadId});
          if(thumbnail?.published!==true){
            thumbnailError=new Error(thumbnail?.reason??"portrait thumbnail not published");
          }
        }catch(error){
          thumbnailError=error;
        }
      }
      if(thumbnailError!==null)console.warn("[Fibre] portrait thumbnail publication failed",{
        threadId,sourceObjectRef:canonicalObjectRef,
        reason:thumbnailError instanceof Error?thumbnailError.message:String(thumbnailError),
      });
      const fid = await runChangedStage(activity, {
        ...context,
        stage:"presentation.identity_media.ensure",
        attempt:1,
        evidence:{ embodimentId:embodiment.embodimentId, objectRef:canonicalObjectRef },
      }, async () => ensureFid({
        threadId,
        idempotencyKey:`fid_ensure_${embodiment.embodimentId}_${embodiment.revision}`,
        canonicalReferenceObjectRef:canonicalObjectRef,
      }), (entry) => entry?.complete === true && entry?.presentation?.changed === true);
      if (fid?.complete !== true) {
        return result(false, "fid_pending", {
          visualReused:visual.reused === true,
          regenerationKey:normalizedRegenerationKey,
          fidState:fid?.state ?? "pending",
          derivation:fid?.derivation ?? null,
        });
      }

      // A presentation-only derivative must never keep Thread visual/FID
      // reconciliation awake in an expensive retry loop.
      return result(true, "complete", {
        ...(thumbnail?.published===true
          ? {portraitThumbnailObjectRef:thumbnail.objectRef}
          : {portraitThumbnailStatus:"unavailable"}),
        visualReused:visual.reused === true,
        regenerationKey:normalizedRegenerationKey,
        fidCredentialId:fid.credential?.credentialId ?? null,
        fidRevision:fid.credential?.revision ?? null,
      });
    },
    publishCurrentPresent(input = {}) {
      return publishCurrentPresent({
        infra,
        presentationServer,
      }, input);
    },
    ensureCurrentPresentDepiction(input = {}) {
      return ensureCurrentPresentDepiction({
        infra,
        presentationServer,
        selectProviderProfile,
        demandService,
      }, input);
    },
  });
}
