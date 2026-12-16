// Role in Fibre: Deployment composition (routing / environment-hosts.mjs) for manifest-backed environment host resolution.
// Holds the active environment host map injected from bundled Cloudflare manifests (or Node CLI loaders) so no Worker or Admin route hardcodes hostnames.
import {
  environmentHosts,
  environmentOrigin,
  environmentOrigins,
  mapEnvironmentHost,
} from "../manifest.mjs";

let defaultEnvironmentHosts = null;

export function setDefaultEnvironmentHosts(hosts) {
  defaultEnvironmentHosts = hosts ?? null;
}

export function getDefaultEnvironmentHosts() {
  return defaultEnvironmentHosts;
}

function requireHosts(hosts) {
  const active = hosts ?? defaultEnvironmentHosts;
  if (!active || typeof active !== "object") {
    throw new Error("Environment host map is unavailable; inject manifest.hosts via setDefaultEnvironmentHosts()");
  }
  return active;
}

export function resolveEnvironmentHosts(environment, hosts = null) {
  return environmentHosts(requireHosts(hosts), environment);
}

export function resolveEnvironmentOrigin(environment, role, hosts = null) {
  return environmentOrigin(requireHosts(hosts), environment, role);
}

export function resolveEnvironmentOrigins(environment, hosts = null) {
  const active = hosts ?? defaultEnvironmentHosts;
  if (!active || !active[environment]) return null;
  return environmentOrigins(active, environment);
}

export function mapConfiguredEnvironmentHost(pattern, environment, { hosts = null, strict = false } = {}) {
  return mapEnvironmentHost(requireHosts(hosts), pattern, environment, { strict });
}
