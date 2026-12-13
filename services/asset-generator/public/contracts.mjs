// Role in Fibre: Public cross-service contract surface for Asset Generator
// (fibre/asset-generator/contracts). Keeps World Kernel and Thread Presentation
// decoupled from Asset Generator's private src/ layout.
export {
  ASSET_GENERATION_JOB_VERSION,
  ASSET_KINDS,
  createAssetGenerationJobFromIdentity,
  createAssetGenerationService,
  fibreShortIdCandidates,
  fibreShortIdSuffix,
  fibreShortRef,
  fibreShortRefSuffix,
  normalizeAssetGenerationBrief,
  normalizeAssetGenerationCompletion,
  normalizeAssetGenerationJob,
  normalizeAssetGenerationReceipt,
  normalizeStoredAssetReceipt,
  verifyProvenancedAssetForPublication,
} from "../src/index.mjs";
