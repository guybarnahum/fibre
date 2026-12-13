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
} from "../src/thread-presentation-domain.mjs";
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
} from "../src/thread-presentation-identity-domain.mjs";
export {
  THREAD_PRESENTATION_STREAM_VERSION,
  normalizeThreadPresentationEvent,
} from "../src/thread-presentation-stream-domain.mjs";
export {
  CANONICAL_VISUAL_IDENTITY_REFERENCE_AGE_YEARS,
  ageYearsAt,
} from "../src/visual-identity-reference-domain.mjs";
export {
  readVisualAgeAnchorAdmissions,
  VISUAL_AGE_ANCHOR_ADMISSION_CATALOG_PREFIX,
} from "../src/visual-age-anchor-catalog.mjs";
export {
  admittedVisualAgeAnchors,
  normalizeVisualAgeAnchorAdmission,
  resolveVisualAgeReferences,
  VISUAL_AGE_ANCHOR_ADMISSION_VERSION,
} from "../src/visual-age-anchors.mjs";
