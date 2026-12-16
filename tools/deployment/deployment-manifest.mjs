// Role in Fibre: Deployment CLI helper for reading and validating environment manifests with integrations.yaml catalog resolution.
import { readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export {
  FIBRE_DEPLOYMENT_SCHEMA,
  FIBRE_INTEGRATIONS_SCHEMA,
  HOST_ROLES,
  environmentHosts,
  environmentOrigin,
  environmentOrigins,
  mapEnvironmentHost,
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

const CLOUDFLARE_MANIFEST_PATH = fileURLToPath(
  new URL("../../infra/deployments/environments/cloudflare.yaml", import.meta.url),
);
let cachedCloudflareHosts = null;

export function loadCloudflareHostsSync() {
  if (cachedCloudflareHosts === null) {
    const raw = parseDeploymentYaml(readFileSync(CLOUDFLARE_MANIFEST_PATH, "utf8"));
    const catalog = typeof raw?.catalog === "string" && raw.catalog.trim() !== ""
      ? parseIntegrationCatalog(readFileSync(resolve(dirname(CLOUDFLARE_MANIFEST_PATH), raw.catalog.trim()), "utf8"))
      : null;
    const manifest = normalizeDeploymentManifest(raw, { catalog });
    if (!manifest.hosts) throw new Error("cloudflare.yaml deployment manifest must declare hosts");
    cachedCloudflareHosts = manifest.hosts;
  }
  return cachedCloudflareHosts;
}

export async function loadDeploymentManifest(path) {
  if (typeof path !== "string" || path.trim() === "") throw new TypeError("deployment manifest path must be a non-empty string");
  const raw = parseDeploymentYaml(await readFile(path, "utf8"));
  const catalog = typeof raw?.catalog === "string" && raw.catalog.trim() !== ""
    ? parseIntegrationCatalog(await readFile(resolve(dirname(path), raw.catalog.trim()), "utf8"))
    : null;
  return normalizeDeploymentManifest(raw, { catalog });
}
