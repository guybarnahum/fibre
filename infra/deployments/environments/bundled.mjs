// Role in Fibre: Deployment composition (environments/bundled.mjs / deployment) for bundled Cloudflare environment manifests.
// Merges the shared integrations.yaml catalog with bundled environment overlays once for Workers.
import integrationsYaml from "./integrations.yaml";
import cloudflareDeploymentYaml from "./cloudflare.yaml";
import localDeploymentYaml from "./local.yaml";
import {
  parseDeploymentManifest,
  parseIntegrationCatalog,
  resolveServiceDeployment,
} from "../manifest.mjs";

export const BUNDLED_INTEGRATION_CATALOG = parseIntegrationCatalog(integrationsYaml);

export const BUNDLED_DEPLOYMENT_MANIFESTS = Object.freeze({
  local: parseDeploymentManifest(localDeploymentYaml, { catalog: BUNDLED_INTEGRATION_CATALOG }),
  cloudflare: parseDeploymentManifest(cloudflareDeploymentYaml, { catalog: BUNDLED_INTEGRATION_CATALOG }),
});

export const CLOUDFLARE_DEPLOYMENT_MANIFEST = BUNDLED_DEPLOYMENT_MANIFESTS.cloudflare;
export const LOCAL_DEPLOYMENT_MANIFEST = BUNDLED_DEPLOYMENT_MANIFESTS.local;

export function bundledDeploymentManifest(environment = "cloudflare") {
  const key = environment === "local" ? "local" : "cloudflare";
  return BUNDLED_DEPLOYMENT_MANIFESTS[key];
}

export function resolveBundledServiceDeployment(serviceId, environment = "cloudflare") {
  return resolveServiceDeployment(bundledDeploymentManifest(environment), serviceId);
}
