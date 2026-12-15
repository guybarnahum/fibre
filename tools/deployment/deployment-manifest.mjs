// Role in Fibre: Deployment CLI helper for reading and validating environment manifests with integrations.yaml catalog resolution.
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";

export {
  FIBRE_DEPLOYMENT_SCHEMA,
  FIBRE_INTEGRATIONS_SCHEMA,
  normalizeDeploymentManifest,
  normalizeIntegrationCatalog,
  parseDeploymentManifest,
  parseDeploymentYaml,
  parseIntegrationCatalog,
  resolveServiceDeployment,
} from "#infra/deployments/manifest.mjs";

import {
  normalizeDeploymentManifest,
  parseDeploymentYaml,
  parseIntegrationCatalog,
} from "#infra/deployments/manifest.mjs";

export async function loadDeploymentManifest(path) {
  if (typeof path !== "string" || path.trim() === "") throw new TypeError("deployment manifest path must be a non-empty string");
  const raw = parseDeploymentYaml(await readFile(path, "utf8"));
  const catalog = typeof raw?.catalog === "string" && raw.catalog.trim() !== ""
    ? parseIntegrationCatalog(await readFile(resolve(dirname(path), raw.catalog.trim()), "utf8"))
    : null;
  return normalizeDeploymentManifest(raw, { catalog });
}
