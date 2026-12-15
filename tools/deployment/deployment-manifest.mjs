// Role in Fibre: Deployment CLI helper for reading and validating environment manifests with providers.yaml overlay resolution.
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";

export {
  FIBRE_DEPLOYMENT_SCHEMA,
  FIBRE_PROVIDERS_SCHEMA,
  normalizeDeploymentManifest,
  normalizeProviderCatalog,
  parseDeploymentManifest,
  parseDeploymentYaml,
  parseProviderCatalog,
  resolveServiceDeployment,
} from "#infra/deployments/manifest.mjs";

import {
  normalizeDeploymentManifest,
  parseDeploymentYaml,
  parseProviderCatalog,
} from "#infra/deployments/manifest.mjs";

export async function loadDeploymentManifest(path) {
  if (typeof path !== "string" || path.trim() === "") throw new TypeError("deployment manifest path must be a non-empty string");
  const raw = parseDeploymentYaml(await readFile(path, "utf8"));
  const providers = typeof raw?.providers === "string" && raw.providers.trim() !== ""
    ? parseProviderCatalog(await readFile(resolve(dirname(path), raw.providers.trim()), "utf8"))
    : null;
  return normalizeDeploymentManifest(raw, { providers });
}
