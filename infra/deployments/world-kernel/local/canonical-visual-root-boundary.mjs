// Role in Fibre: Deployment composition (world-kernel / local) for canonical visual root boundary (createCanonicalVisualRootBoundary).
// Wires provider-neutral Fibre services to concrete runtime bindings and secrets.
import { createAssetGenerationControlService } from "#services/asset-generator/src/index.mjs";

/**
 * In-process deployment adapter for canonical visual-root generation.
 *
 * The semantic boundary stays World-owned, while scheduling and durable proof
 * observation are delegated to the same generic Asset Generator control service
 * used by the remote Cloudflare control API.
 */
export function createCanonicalVisualRootBoundary({
  infra,
  workflowName = "asset_generation_v1",
} = {}) {
  const controlService = createAssetGenerationControlService({
    infra,
    workflowName,
  });
  return Object.freeze({
    reconcile({ job } = {}) {
      return controlService.reconcile(job);
    },
  });
}
