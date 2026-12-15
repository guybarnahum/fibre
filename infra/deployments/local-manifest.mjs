// Role in Fibre: Deployment composition (local-manifest.mjs / deployment) for synchronous Node manifest loading with providers.yaml overlay resolution.
// Lets local Node servers and tests load any environment YAML without repeating provider catalog wiring.
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  normalizeDeploymentManifest,
  parseDeploymentYaml,
  parseProviderCatalog,
  resolveServiceDeployment,
} from "./manifest.mjs";

const ENVIRONMENTS_DIR = fileURLToPath(new URL("./environments/", import.meta.url));

function resolveManifestPath(pathOrUrl) {
  if (pathOrUrl instanceof URL) return fileURLToPath(pathOrUrl);
  if (typeof pathOrUrl !== "string" || pathOrUrl.trim() === "") {
    throw new TypeError("deployment manifest path must be a non-empty string or file URL");
  }
  return pathOrUrl;
}

export function loadDeploymentManifestSync(pathOrUrl) {
  const filePath = resolveManifestPath(pathOrUrl);
  const raw = parseDeploymentYaml(readFileSync(filePath, "utf8"));
  const providers = typeof raw?.providers === "string" && raw.providers.trim() !== ""
    ? parseProviderCatalog(readFileSync(resolve(dirname(filePath), raw.providers.trim()), "utf8"))
    : null;
  return normalizeDeploymentManifest(raw, { providers });
}

export function loadEnvironmentManifestSync(environment = "local") {
  if (typeof environment !== "string" || environment.trim() === "") {
    throw new TypeError("environment name must be a non-empty string");
  }
  return loadDeploymentManifestSync(resolve(ENVIRONMENTS_DIR, `${environment.trim()}.yaml`));
}

export function resolveLocalServiceDeployment(serviceId, environment = "local") {
  return resolveServiceDeployment(loadEnvironmentManifestSync(environment), serviceId);
}
