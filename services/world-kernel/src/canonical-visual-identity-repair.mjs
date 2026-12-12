// Role in Fibre: World Kernel embodiment & visual publication module for canonical visual identity repair (repairCanonicalVisualIdentity, renewCanonicalVisualIdentity, createCanonicalVisualIdentityRepairService).
// Enforces provenance, rights authority, and canonical visual lineage for Threads.
import {
  embodimentId,
  embodimentSpecificationDigest,
  normalizeEmbodimentRepresentation,
} from "./embodiment-domain.mjs";
import { assertId } from "./persistence-common.mjs";

function assertRepairableCanonicalPortrait(embodiment) {
  if (
    embodiment.kind !== "portrait"
    || embodiment.representationKind !== "synthetic_generation"
    || embodiment.visibility !== "public"
    || embodiment.status !== "available"
    || embodiment.asset === null
  ) {
    throw new TypeError("visual identity repair requires the available canonical synthetic portrait");
  }
}

function assertRepairRecordedAt(current, recordedAt) {
  if (typeof recordedAt !== "string" || !Number.isFinite(Date.parse(recordedAt))) {
    throw new TypeError("visual identity repair recordedAt must be an ISO timestamp");
  }
  if (Date.parse(recordedAt) < Date.parse(current.recordedAt)) {
    throw new TypeError("visual identity repair cannot predate the current embodiment");
  }
}

export function repairCanonicalVisualIdentity({
  currentEmbodiment: candidate,
  correctedSpecification,
  reason,
  evidenceReferences,
  recordedAt,
} = {}) {
  const current = normalizeEmbodimentRepresentation(candidate);
  assertRepairableCanonicalPortrait(current);

  assertRepairRecordedAt(current, recordedAt);

  const specificationDigest = embodimentSpecificationDigest(correctedSpecification);
  if (specificationDigest === current.specificationDigest) {
    throw new TypeError("visual identity correction requires a changed canonical specification; use renewal to regenerate the same specification");
  }
  return normalizeEmbodimentRepresentation({
    ...current,
    revision: current.revision + 1,
    supersedesRevision: current.revision,
    specification: correctedSpecification,
    specificationDigest,
    respecification: {
      reason,
      priorSpecificationDigest: current.specificationDigest,
      evidenceReferences,
    },
    status: "pending_generation",
    unavailableReason: null,
    asset: null,
    recordedAt,
  });
}


export function renewCanonicalVisualIdentity({
  currentEmbodiment: candidate,
  reason,
  evidenceReferences,
  recordedAt,
} = {}) {
  const current = normalizeEmbodimentRepresentation(candidate);
  assertRepairableCanonicalPortrait(current);
  assertRepairRecordedAt(current, recordedAt);
  if (typeof reason !== "string" || reason.trim().length < 16) {
    throw new TypeError("visual identity renewal requires a meaningful reason");
  }
  if (!Array.isArray(evidenceReferences) || evidenceReferences.length === 0) {
    throw new TypeError("visual identity renewal requires durable evidence references");
  }
  return normalizeEmbodimentRepresentation({
    ...current,
    revision: current.revision + 1,
    supersedesRevision: current.revision,
    respecification: null,
    renewal: {
      reason: reason.trim(),
      priorSpecificationDigest: current.specificationDigest,
      priorReferenceObjectRef: current.asset.referenceObjectRef,
      evidenceReferences,
    },
    status: "pending_generation",
    unavailableReason: null,
    asset: null,
    recordedAt,
  });
}


function currentCanonicalPortrait(embodimentStore, threadId) {
  const portraits = embodimentStore.listCurrent(threadId).filter((entry) => (
    entry.kind === "portrait"
    && entry.representationKind === "synthetic_generation"
    && entry.visibility === "public"
  ));
  if (portraits.length !== 1) {
    throw new TypeError(`visual identity repair requires exactly one current canonical portrait for Thread ${threadId}`);
  }
  return portraits[0];
}

export function createCanonicalVisualIdentityRepairService({
  embodimentStore,
  now = () => new Date().toISOString(),
} = {}) {
  if (!embodimentStore
    || typeof embodimentStore.listCurrent !== "function"
    || typeof embodimentStore.record !== "function") {
    throw new TypeError("canonical visual identity repair requires writable Embodiment authority");
  }
  if (typeof now !== "function") throw new TypeError("canonical visual identity repair now must be a function");

  function apply({
    threadId,
    operationKey,
    correctedSpecification,
    reason,
    evidenceReferences = [],
    renewal = false,
  } = {}) {
    assertId("threadId", threadId);
    assertId("operationKey", operationKey);
    if (!Array.isArray(evidenceReferences)) {
      throw new TypeError("visual identity repair evidenceReferences must be an array");
    }

    const current = currentCanonicalPortrait(embodimentStore, threadId);
    const rootRef = current.asset?.referenceObjectRef ?? null;
    if (typeof rootRef !== "string" || rootRef === "") {
      throw new TypeError("visual identity repair requires the admitted canonical root");
    }

    const common = {
      currentEmbodiment: current,
      reason,
      evidenceReferences: [...new Set([...current.sourceReferences, ...evidenceReferences])],
      recordedAt: now(),
    };
    const repaired = renewal
      ? renewCanonicalVisualIdentity(common)
      : repairCanonicalVisualIdentity({ ...common, correctedSpecification });
    const embodiment = embodimentStore.record(repaired);

    return Object.freeze({
      threadId,
      operationKey,
      previous: Object.freeze({
        revision: current.revision,
        specificationDigest: current.specificationDigest,
        referenceObjectRef: rootRef,
      }),
      embodiment,
    });
  }

  return Object.freeze({
    establish({ threadId, operationKey, specification, evidenceReferences = [], reason } = {}) {
      assertId("threadId", threadId);
      assertId("operationKey", operationKey);
      if (typeof reason !== "string" || reason.trim().length < 16) {
        throw new TypeError("initial canonical embodiment requires an operator migration reason");
      }
      if (!Array.isArray(evidenceReferences) || evidenceReferences.length === 0) {
        throw new TypeError("initial canonical embodiment requires durable physical migration evidence");
      }
      if (embodimentStore.listCurrent(threadId).some((item) =>
        item.kind === "portrait" && item.visibility === "public"
      )) {
        throw new TypeError("initial canonical embodiment cannot replace an existing portrait");
      }
      const embodiment = embodimentStore.record(normalizeEmbodimentRepresentation({
        embodimentId: embodimentId({ threadId, kind:"portrait", lineage:"canonical" }),
        revision:1,
        threadId,
        kind:"portrait",
        representationKind:"synthetic_generation",
        truthStatus:"synthetic_representation_not_historical_evidence",
        rightsBasis:"thread_self_owned",
        permissionReferences:[],
        sourceReferences:evidenceReferences,
        specification,
        specificationDigest:embodimentSpecificationDigest(specification),
        respecification:null,
        status:"pending_generation",
        unavailableReason:null,
        asset:null,
        visibility:"public",
        recordedAt:now(),
      }));
      return Object.freeze({ threadId, operationKey, previous:null, embodiment });
    },
    repair(input = {}) {
      return apply(input);
    },
    renew(input = {}) {
      return apply({ ...input, renewal:true });
    },
  });
}
