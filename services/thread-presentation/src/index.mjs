// Stable provider-neutral consumer seam for Thread Presentation.
//
// Packet normalization still delegates to World Kernel while that authority is
// physically implemented there. Consumers must import this service boundary so
// the implementation can move without coupling them to kernel-private paths.

export {
  PRESENTATION_LIFECYCLE_STATUSES,
  PRESENTATION_MEDIA_KINDS,
  PRESENTATION_MEDIA_STATUSES,
  PRESENTATION_PROVENANCE_KINDS,
  PRESENTATION_PROVENANCE_VERSION,
  THREAD_MEDIA_PACKET_VERSION,
  THREAD_PRESENTATION_PACKET_CURRENT_VERSION,
  THREAD_PRESENTATION_PACKET_LEGACY_VERSION,
  THREAD_PRESENTATION_PACKET_VERSION,
  THREAD_PRESENTATION_PACKET_VERSIONS,
  normalizePresentationProvenance,
  normalizeThreadMediaPacket,
  normalizeThreadPresentationBundle,
  normalizeThreadPresentationPacket,
  presentationProvenanceDigest,
  threadMediaPacketDigest,
  threadPresentationPacketDigest,
} from "fibre/world-kernel/thread-presentation-contracts";

export {
  FIBRE_IDENTITY_CARD_CREDENTIAL_VERSION,
  FIBRE_IDENTITY_CARD_CURRENT_VERSION,
  FIBRE_IDENTITY_CARD_DATE_KINDS,
  FIBRE_IDENTITY_CARD_LEGACY_VERSION,
  FIBRE_IDENTITY_CARD_STATUSES,
  FIBRE_IDENTITY_CARD_VERSIONS,
  FIBRE_IDENTITY_CARD_VISIBILITIES,
  THREAD_VISUAL_IDENTITY_PROJECTION_VERSION,
  assertFibreIdentityNumberFormat,
  fibreIdentityCardDisplayData,
  normalizeFibreIdentityCard,
  normalizePresentationCivilIdentity,
  normalizeThreadVisualIdentityProjection,
  threadVisualIdentityProjectionDigest,
} from "fibre/world-kernel/thread-presentation-contracts";

export {
  civilRegistrationToPresentationCivilIdentity,
  readPresentationCivilIdentity,
} from "./civil-identity-projection.mjs";

export { createGenesisPresentationDeliveryService } from "./genesis-presentation-delivery-service.mjs";
export { projectNewbornThreadPresentation } from "./newborn-presentation-projector.mjs";
export { projectVisualIdentityThreadPresentation } from "./visual-identity-presentation-projector.mjs";
export { createFidLifecycleReconciler } from "./fid-lifecycle-reconciler.mjs";
export { createThreadPresentationVisualPublicationReconciler } from "./visual-publication-reconciler.mjs";
export {
  createFidPresentationProjectionService,
  projectFidThreadPresentation,
} from "./fid-presentation-projector.mjs";

export {
  PublicPresentationAssetIntegrityError,
  createPublicPresentationAssetResolver,
  threadPresentationChannelId,
} from "./public-asset-resolver.mjs";

export {
  ADMIN_INVALIDATION_CHANNEL,
  presentationCompletionInvalidation,
  publishAdminInvalidation,
  threadPresentationInvalidation,
} from "./admin-invalidation.mjs";

export {
  OBSERVATORY_HOUSEHOLD_PERSONS_CONTRACT,
  PUBLIC_HOUSEHOLD_PERSONS_CONTRACT,
  projectObservatoryHouseholdPersons,
  projectPublicHouseholdPersons,
} from "./household-persons-projector.mjs";
