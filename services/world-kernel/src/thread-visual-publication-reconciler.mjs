// Role in Fibre: World Kernel embodiment & visual publication module for thread visual publication reconciler (createThreadVisualPublicationReconciler).
// Enforces provenance, rights authority, and canonical visual lineage for Threads.
import {
  bindVerifiedCanonicalVisualIdentityProof,
  planCanonicalVisualIdentityGeneration,
  planCanonicalVisualIdentityGeometryGeneration,
  requiresCanonicalVisualIdentityGeometryAnchor,
} from "./canonical-visual-identity-generation.mjs";
import { normalizeEmbodimentRepresentation } from "./embodiment-domain.mjs";
import { assertId } from "./persistence-common.mjs";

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

function requireBoundary(name, value, method) {
  if (!value || typeof value[method] !== "function") {
    throw new TypeError(`${name} must expose ${method}()`);
  }
  return value;
}

function optionalActivityRecorder(value) {
  if (value === null) return null;
  if (!value || typeof value.record !== "function" || typeof value.runStage !== "function") {
    throw new TypeError("Thread visual publication activityRecorder must expose record() and runStage()");
  }
  return value;
}

async function bestEffortRecord(activity, record) {
  if (activity === null) return;
  try { await activity.record(record); } catch { /* Best-effort telemetry; never block visual reconciliation. */ }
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

function originEventId(embodiment) {
  const source = embodiment?.sourceReferences?.find((value) => (
    typeof value === "string" && value.startsWith("evt_")
  ));
  return source ?? null;
}

function currentCanonicalPortrait(embodimentStore, threadId) {
  const current = embodimentStore.listCurrent(threadId).map(normalizeEmbodimentRepresentation);
  const portraits = current.filter((entry) => (
    entry.kind === "portrait"
    && entry.representationKind === "synthetic_generation"
    && entry.visibility === "public"
  ));
  if (portraits.length === 0) return null;
  if (portraits.length !== 1) {
    throw new Error(
      `Thread ${threadId} has ${portraits.length} current public synthetic portrait embodiments; exactly one canonical portrait is required`,
    );
  }
  return portraits[0];
}

function pending(stage, detail = {}) {
  return Object.freeze({ complete: false, stage, ...detail });
}

function finished(detail = {}) {
  return Object.freeze({ complete: true, stage: "complete", ...detail });
}

function normalizeRootResult(result) {
  if (!result || typeof result !== "object") {
    throw new TypeError("canonical visual root boundary must return a result object");
  }
  if (result.state === "pending") return result;
  if (result.state !== "ready") {
    throw new TypeError("canonical visual root boundary state must be pending or ready");
  }
  if (!result.proof || typeof result.proof !== "object") {
    throw new TypeError("ready canonical visual root result requires proof");
  }
  assertIsoTimestamp("canonical visual root recordedAt", result.recordedAt);
  return result;
}

function normalizePresentationResult(result) {
  if (!result || typeof result !== "object") {
    throw new TypeError("Thread Presentation visual boundary must return a result object");
  }
  if (result.complete === true) return result;
  if (result.complete !== false || typeof result.stage !== "string" || result.stage.trim() === "") {
    throw new TypeError("Thread Presentation visual boundary must return complete=true or a named pending stage");
  }
  return result;
}

function normalizeMaterializationResult(result) {
  if (!result || typeof result !== "object") {
    throw new TypeError("canonical Embodiment materializer must return a result object");
  }
  if (result.state === "pending") return result;
  if (result.state !== "ready" || !result.embodiment) {
    throw new TypeError("canonical Embodiment materializer state must be pending or ready with an Embodiment");
  }
  return { ...result, embodiment: normalizeEmbodimentRepresentation(result.embodiment) };
}

export function createThreadVisualPublicationReconciler({
  embodimentStore,
  canonicalEmbodimentMaterializer = null,
  canonicalRootBoundary,
  presentationBoundary,
  activityRecorder = null,
  now = () => new Date().toISOString(),
} = {}) {
  if (!embodimentStore
    || typeof embodimentStore.listCurrent !== "function"
    || typeof embodimentStore.record !== "function") {
    throw new TypeError("Thread visual publication reconciler requires writable Embodiment authority");
  }
  if (canonicalEmbodimentMaterializer !== null) {
    requireBoundary("canonicalEmbodimentMaterializer", canonicalEmbodimentMaterializer, "materialize");
  }
  requireBoundary("canonicalRootBoundary", canonicalRootBoundary, "reconcile");
  requireBoundary("presentationBoundary", presentationBoundary, "reconcileAvailableEmbodiment");
  const activity = optionalActivityRecorder(activityRecorder);
  if (typeof now !== "function") throw new TypeError("Thread visual publication reconciler now must be a function");

  return Object.freeze({
    async reconcileThread({ threadId, activityContext = {}, regenerationKey = null } = {}) {
      assertId("threadId", threadId);
      const normalizedRegenerationKey = optionalRegenerationKey(regenerationKey);
      const context = activityIdentity(threadId, activityContext);
      let embodiment = currentCanonicalPortrait(embodimentStore, threadId);
      if (embodiment === null && canonicalEmbodimentMaterializer !== null) {
        const materialized = normalizeMaterializationResult(
          await canonicalEmbodimentMaterializer.materialize({ threadId }),
        );
        if (materialized.state === "pending") {
          return pending(materialized.reason ?? "awaiting_canonical_embodiment", { threadId });
        }
        embodiment = materialized.embodiment;
        if (materialized.created === true) {
          const eventId = originEventId(embodiment);
          await bestEffortRecord(activity, {
            ...context,
            causationId: eventId ?? context.causationId,
            stage: "world.embodiment.reconcile",
            status: "succeeded",
            attempt: 1,
            evidence: {
              embodimentId: embodiment.embodimentId,
              ...(eventId === null ? {} : { eventId }),
            },
          });
        }
      }
      if (embodiment === null) {
        return pending("awaiting_canonical_embodiment", { threadId });
      }

      if (embodiment.status === "pending_generation") {
        const requestedAt = assertIsoTimestamp("canonical visual root requestedAt", now());
        let geometryProof=null;
        let geometryObjectRef=null;

        if(requiresCanonicalVisualIdentityGeometryAnchor(embodiment)){
          const geometryJob=planCanonicalVisualIdentityGeometryGeneration({embodiment,requestedAt});
          const geometry=normalizeRootResult(await canonicalRootBoundary.reconcile({
            threadId,
            embodiment,
            job:geometryJob,
            requestedAt,
          }));
          if(geometry.state==="pending"){
            return pending("canonical_visual_geometry_pending",{
              threadId,
              embodimentId:embodiment.embodimentId,
              jobId:geometryJob.jobId,
            });
          }
          geometryProof=geometry.proof;
          geometryObjectRef=geometry.proof?.receipt?.objectRef??geometryJob.outputObjectRef;
        }

        const job = planCanonicalVisualIdentityGeneration({
          embodiment,
          requestedAt,
          geometryAnchorObjectRef:geometryObjectRef,
        });
        const root = normalizeRootResult(await canonicalRootBoundary.reconcile({
          threadId,
          embodiment,
          job,
          requestedAt,
        }));
        if (root.state === "pending") {
          return pending("canonical_visual_root_pending", {
            threadId,
            embodimentId: embodiment.embodimentId,
            jobId: job.jobId,
            ...(geometryObjectRef===null?{}:{geometryAnchorObjectRef:geometryObjectRef}),
          });
        }
        const generatedObjectRef = root.proof?.receipt?.objectRef ?? job.outputObjectRef;
        await bestEffortRecord(activity, {
          ...context,
          causationId: embodiment.embodimentId,
          stage: "world.visual_identity.demand",
          status: "succeeded",
          attempt: 1,
          evidence: {
            embodimentId: embodiment.embodimentId,
            objectRef: generatedObjectRef,
          },
        });

        embodiment = await embodimentStore.record(bindVerifiedCanonicalVisualIdentityProof({
          embodiment,
          proof: root.proof,
          geometryProof,
          recordedAt: root.recordedAt,
        }));
        await bestEffortRecord(activity, {
          ...context,
          causationId: embodiment.asset.referenceObjectRef,
          stage: "world.embodiment.admission",
          status: "succeeded",
          attempt: 1,
          evidence: {
            embodimentId: embodiment.embodimentId,
            objectRef: embodiment.asset.referenceObjectRef,
          },
        });
      }

      if (embodiment.status !== "available" || !embodiment.asset?.referenceObjectRef) {
        return pending("awaiting_admitted_canonical_visual_root", {
          threadId,
          embodimentId: embodiment.embodimentId,
          embodimentStatus: embodiment.status,
        });
      }

      const observedAt = assertIsoTimestamp("visual publication observedAt", now());
      const projection = normalizePresentationResult(
        await presentationBoundary.reconcileAvailableEmbodiment({
          threadId,
          embodiment,
          observedAt,
          activityContext: Object.freeze({
            ...context,
            causationId: embodiment.embodimentId,
          }),
          regenerationKey: normalizedRegenerationKey,
        }),
      );

      if (!projection.complete) {
        return pending(projection.stage, {
          threadId,
          embodimentId: embodiment.embodimentId,
          canonicalReferenceObjectRef: embodiment.asset.referenceObjectRef,
          ...(projection.detail ?? {}),
        });
      }

      return finished({
        threadId,
        embodimentId: embodiment.embodimentId,
        canonicalReferenceObjectRef: embodiment.asset.referenceObjectRef,
        ...(projection.detail ?? {}),
      });
    },
  });
}
