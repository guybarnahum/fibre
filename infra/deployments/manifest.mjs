// Role in Fibre: Deployment composition (manifest.mjs / deployment) for manifest (parseDeploymentYaml, parseIntegrationCatalog, normalizeDeploymentManifest, parseDeploymentManifest, resolveServiceDeployment, environmentHosts, environmentOrigin, environmentOrigins, mapEnvironmentHost).
// Wires provider-neutral Fibre services to concrete runtime bindings and secrets.
import { INFRA_CAPABILITIES } from "#infra";

export const FIBRE_DEPLOYMENT_SCHEMA = "fibre-deployment";
export const FIBRE_INTEGRATIONS_SCHEMA = "fibre-integrations";
export const HOST_ROLES = Object.freeze(["viewer", "api", "admin", "status"]);

const INFRA_CAPABILITY_SET = new Set(INFRA_CAPABILITIES);

function plain(name, value) {
  if (!value || typeof value !== "object" || Array.isArray(value) || Object.getPrototypeOf(value) !== Object.prototype) {
    throw new TypeError(`${name} must be a plain object`);
  }
  return value;
}

function nonEmpty(name, value) {
  if (typeof value !== "string" || value.trim() === "") throw new TypeError(`${name} must be a non-empty string`);
  return value.trim();
}

function allowedKeys(name, value, allowed) {
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) throw new TypeError(`${name} contains unsupported key ${key}`);
  }
}

function stripComment(line) {
  let quote = null;
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    if (quote !== null) {
      if (char === quote && line[index - 1] !== "\\") quote = null;
      continue;
    }
    if (char === '"' || char === "'") {
      quote = char;
      continue;
    }
    if (char === "#") return line.slice(0, index);
  }
  return line;
}

function scalar(text, lineNumber) {
  const value = text.trim();
  if (value === "null" || value === "~") return null;
  if (value === "true") return true;
  if (value === "false") return false;
  if (/^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(value)) return Number(value);
  if (value.startsWith('"')) {
    if (!value.endsWith('"')) throw new TypeError(`deployment YAML line ${lineNumber} has an unterminated string`);
    return JSON.parse(value);
  }
  if (value.startsWith("'")) {
    if (!value.endsWith("'")) throw new TypeError(`deployment YAML line ${lineNumber} has an unterminated string`);
    return value.slice(1, -1).replace(/''/g, "'");
  }
  if (value === "") throw new TypeError(`deployment YAML line ${lineNumber} has an empty scalar`);
  return value;
}

function yamlLines(text) {
  if (typeof text !== "string") throw new TypeError("deployment YAML must be text");
  const lines = [];
  for (const [index, raw] of text.split(/\r?\n/u).entries()) {
    if (raw.includes("\t")) throw new TypeError(`deployment YAML line ${index + 1} must not contain tabs`);
    const withoutComment = stripComment(raw).replace(/\s+$/u, "");
    if (withoutComment.trim() === "") continue;
    const indent = withoutComment.length - withoutComment.trimStart().length;
    if (indent % 2 !== 0) throw new TypeError(`deployment YAML line ${index + 1} must use two-space indentation`);
    lines.push({ indent, text: withoutComment.trim(), lineNumber: index + 1 });
  }
  if (lines.length === 0) throw new TypeError("deployment YAML must not be empty");
  return lines;
}

function parseBlock(lines, start, indent) {
  const first = lines[start];
  if (!first || first.indent !== indent) throw new TypeError(`deployment YAML indentation is invalid near line ${first?.lineNumber ?? "end"}`);
  const isList = first.text.startsWith("- ");
  const result = isList ? [] : {};
  let index = start;

  while (index < lines.length && lines[index].indent === indent) {
    const current = lines[index];
    if (isList) {
      if (!current.text.startsWith("- ")) throw new TypeError(`deployment YAML line ${current.lineNumber} mixes mapping and sequence entries`);
      const item = current.text.slice(2).trim();
      if (item === "") throw new TypeError(`deployment YAML line ${current.lineNumber} has an empty sequence item`);
      result.push(scalar(item, current.lineNumber));
      index += 1;
      continue;
    }

    if (current.text.startsWith("- ")) throw new TypeError(`deployment YAML line ${current.lineNumber} mixes mapping and sequence entries`);
    const separator = current.text.indexOf(":");
    if (separator <= 0) throw new TypeError(`deployment YAML line ${current.lineNumber} must be key: value`);
    const key = current.text.slice(0, separator).trim();
    if (!/^[A-Za-z][A-Za-z0-9._-]*$/u.test(key)) throw new TypeError(`deployment YAML line ${current.lineNumber} has invalid key ${key}`);
    if (Object.hasOwn(result, key)) throw new TypeError(`deployment YAML duplicates key ${key}`);
    const rest = current.text.slice(separator + 1).trim();
    index += 1;
    if (rest !== "") {
      result[key] = scalar(rest, current.lineNumber);
      continue;
    }
    const next = lines[index];
    if (!next || next.indent !== indent + 2) {
      throw new TypeError(`deployment YAML key ${key} on line ${current.lineNumber} requires a nested value`);
    }
    const [nested, nextIndex] = parseBlock(lines, index, indent + 2);
    result[key] = nested;
    index = nextIndex;
  }

  if (index < lines.length && lines[index].indent > indent) {
    throw new TypeError(`deployment YAML indentation jumps unexpectedly at line ${lines[index].lineNumber}`);
  }
  return [result, index];
}

export function parseDeploymentYaml(text) {
  const lines = yamlLines(text);
  if (lines[0].indent !== 0) throw new TypeError("deployment YAML root must not be indented");
  const [value, nextIndex] = parseBlock(lines, 0, 0);
  if (nextIndex !== lines.length) throw new TypeError(`deployment YAML has unsupported structure near line ${lines[nextIndex].lineNumber}`);
  return value;
}

function stringMap(name, value) {
  if (value === undefined) return Object.freeze({});
  plain(name, value);
  return Object.freeze(Object.fromEntries(Object.entries(value).map(([key, item]) => [
    nonEmpty(`${name} key`, key),
    nonEmpty(`${name}.${key}`, item),
  ])));
}

function jsonConfig(name, value) {
  if (value === undefined) return Object.freeze({});
  plain(name, value);
  return Object.freeze(structuredClone(value));
}

function infraCapabilities(name, value) {
  if (!Array.isArray(value)) throw new TypeError(`${name} must be an array`);
  const normalized = value.map((capability, index) => {
    const item = nonEmpty(`${name}[${index}]`, capability);
    if (!INFRA_CAPABILITY_SET.has(item)) throw new TypeError(`${name}[${index}] is unsupported`);
    return item;
  });
  if (new Set(normalized).size !== normalized.length) throw new TypeError(`${name} must be unique`);
  return Object.freeze(normalized);
}

function normalizeRuntime(id, value) {
  plain(`deployment runtime ${id}`, value);
  allowedKeys(`deployment runtime ${id}`, value, ["provider"]);
  return Object.freeze({ provider: nonEmpty(`deployment runtime ${id}.provider`, value.provider) });
}

function normalizeInfra(id, value) {
  plain(`deployment infra ${id}`, value);
  allowedKeys(`deployment infra ${id}`, value, ["provider", "driver", "capabilities"]);
  return Object.freeze({
    provider: nonEmpty(`deployment infra ${id}.provider`, value.provider),
    driver: nonEmpty(`deployment infra ${id}.driver`, value.driver),
    capabilities: infraCapabilities(`deployment infra ${id}.capabilities`, value.capabilities),
  });
}

function normalizeIntegration(id, value) {
  plain(`deployment integration ${id}`, value);
  allowedKeys(`deployment integration ${id}`, value, ["kind", "provider", "config", "environment", "secrets"]);
  return Object.freeze({
    kind: nonEmpty(`deployment integration ${id}.kind`, value.kind),
    provider: nonEmpty(`deployment integration ${id}.provider`, value.provider),
    config: jsonConfig(`deployment integration ${id}.config`, value.config),
    environment: stringMap(`deployment integration ${id}.environment`, value.environment),
    secrets: stringMap(`deployment integration ${id}.secrets`, value.secrets),
  });
}

function mergeIntegrationOverlay(id, base, override) {
  plain(`deployment integration ${id}`, override);
  allowedKeys(`deployment integration ${id}`, override, ["kind", "provider", "config", "environment", "secrets"]);
  if (override.config !== undefined) plain(`deployment integration ${id}.config`, override.config);
  if (override.environment !== undefined) plain(`deployment integration ${id}.environment`, override.environment);
  if (override.secrets !== undefined) plain(`deployment integration ${id}.secrets`, override.secrets);
  return {
    kind: override.kind ?? base.kind,
    provider: override.provider ?? base.provider,
    config: { ...structuredClone(base.config), ...(override.config ? structuredClone(override.config) : {}) },
    environment: { ...base.environment, ...(override.environment ?? {}) },
    secrets: { ...base.secrets, ...(override.secrets ?? {}) },
  };
}

export function normalizeIntegrationCatalog(value) {
  plain("integration catalog", value);
  allowedKeys("integration catalog", value, ["schema", "integrations"]);
  if (value.schema !== FIBRE_INTEGRATIONS_SCHEMA) {
    throw new TypeError(`unsupported integration catalog schema ${String(value.schema)}`);
  }
  const integrations = normalizeMap("integration catalog.integrations", value.integrations, normalizeIntegration);
  return Object.freeze({ schema: FIBRE_INTEGRATIONS_SCHEMA, integrations });
}

export function parseIntegrationCatalog(text) {
  return normalizeIntegrationCatalog(parseDeploymentYaml(text));
}

function resolveIntegrationCatalog(catalog) {
  if (catalog === null || catalog === undefined) return null;
  if (typeof catalog === "string") return parseIntegrationCatalog(catalog);
  return normalizeIntegrationCatalog(catalog);
}

function normalizeService(id, value, { runtimes, infra, integrations }) {
  plain(`deployment service ${id}`, value);
  allowedKeys(`deployment service ${id}`, value, ["runtime", "infra", "integrations", "config"]);
  const runtime = nonEmpty(`deployment service ${id}.runtime`, value.runtime);
  if (!runtimes[runtime]) throw new TypeError(`deployment service ${id}.runtime references unknown runtime ${runtime}`);
  const infraId = value.infra === undefined || value.infra === null
    ? null
    : nonEmpty(`deployment service ${id}.infra`, value.infra);
  if (infraId !== null && !infra[infraId]) throw new TypeError(`deployment service ${id}.infra references unknown infra ${infraId}`);
  const selectedIntegrations = stringMap(`deployment service ${id}.integrations`, value.integrations);
  for (const [port, integrationId] of Object.entries(selectedIntegrations)) {
    if (!integrations[integrationId]) {
      throw new TypeError(`deployment service ${id}.integrations.${port} references unknown integration ${integrationId}`);
    }
  }
  const config = stringMap(`deployment service ${id}.config`, value.config);
  return Object.freeze({
    runtime,
    infra: infraId,
    integrations: selectedIntegrations,
    ...(Object.keys(config).length === 0 ? {} : { config }),
  });
}

function normalizeMap(name, value, normalizer) {
  plain(name, value);
  const entries = Object.entries(value).map(([id, item]) => {
    const normalizedId = nonEmpty(`${name} id`, id);
    return [normalizedId, normalizer(normalizedId, item)];
  });
  if (entries.length === 0) throw new TypeError(`${name} must not be empty`);
  return Object.freeze(Object.fromEntries(entries));
}

function mergeIntegrations(baseIntegrations, overlayIntegrations) {
  const merged = {};
  if (baseIntegrations !== null) {
    for (const [id, item] of Object.entries(baseIntegrations)) {
      merged[id] = item;
    }
  }
  if (overlayIntegrations !== undefined) {
    plain("deployment manifest.integrations", overlayIntegrations);
    for (const [id, item] of Object.entries(overlayIntegrations)) {
      const normalizedId = nonEmpty("deployment manifest.integrations id", id);
      const base = merged[normalizedId] ?? null;
      merged[normalizedId] = base !== null
        ? normalizeIntegration(normalizedId, mergeIntegrationOverlay(normalizedId, base, item))
        : normalizeIntegration(normalizedId, item);
    }
  }
  if (Object.keys(merged).length === 0) {
    throw new TypeError("deployment manifest.integrations must not be empty");
  }
  return Object.freeze(merged);
}

function normalizeHostTable(value) {
  if (value === undefined || value === null) return null;
  plain("deployment manifest.hosts", value);
  const entries = Object.entries(value).map(([envName, roles]) => {
    const normalizedEnv = nonEmpty("deployment manifest.hosts environment", envName);
    plain(`deployment manifest.hosts.${normalizedEnv}`, roles);
    allowedKeys(`deployment manifest.hosts.${normalizedEnv}`, roles, HOST_ROLES);
    const normalizedRoles = Object.fromEntries(HOST_ROLES.map((role) => [
      role,
      nonEmpty(`deployment manifest.hosts.${normalizedEnv}.${role}`, roles[role]),
    ]));
    return [normalizedEnv, Object.freeze(normalizedRoles)];
  });
  if (entries.length === 0) throw new TypeError("deployment manifest.hosts must not be empty");
  return Object.freeze(Object.fromEntries(entries));
}

export function normalizeDeploymentManifest(value, { catalog = null } = {}) {
  plain("deployment manifest", value);
  allowedKeys("deployment manifest", value, ["schema", "environment", "catalog", "hosts", "runtimes", "infra", "integrations", "services"]);
  if (value.schema !== FIBRE_DEPLOYMENT_SCHEMA) throw new TypeError(`unsupported deployment schema ${String(value.schema)}`);
  const environment = nonEmpty("deployment manifest.environment", value.environment);
  const catalogRef = value.catalog === undefined || value.catalog === null
    ? null
    : nonEmpty("deployment manifest.catalog", value.catalog);
  const resolvedCatalog = resolveIntegrationCatalog(catalog);
  if (catalogRef !== null && resolvedCatalog === null) {
    throw new TypeError(`deployment manifest requires integration catalog ${catalogRef}`);
  }
  const hosts = normalizeHostTable(value.hosts);
  const runtimes = normalizeMap("deployment manifest.runtimes", value.runtimes, normalizeRuntime);
  const infra = normalizeMap("deployment manifest.infra", value.infra, normalizeInfra);
  const integrations = mergeIntegrations(resolvedCatalog?.integrations ?? null, value.integrations);
  plain("deployment manifest.services", value.services);
  const services = Object.freeze(Object.fromEntries(Object.entries(value.services).map(([id, service]) => {
    const normalizedId = nonEmpty("deployment service id", id);
    return [normalizedId, normalizeService(normalizedId, service, { runtimes, infra, integrations })];
  })));
  if (Object.keys(services).length === 0) throw new TypeError("deployment manifest.services must not be empty");
  return Object.freeze({
    schema: FIBRE_DEPLOYMENT_SCHEMA,
    environment,
    ...(catalogRef === null ? {} : { catalog: catalogRef }),
    ...(hosts === null ? {} : { hosts }),
    runtimes,
    infra,
    integrations,
    services,
  });
}

export function environmentHosts(hostsMap, environment) {
  const env = nonEmpty("FIBRE_ENVIRONMENT", environment);
  const entry = hostsMap?.[env];
  if (!entry) throw new TypeError(`FIBRE_ENVIRONMENT must be one of ${Object.keys(hostsMap ?? {}).join(", ") || "staging, production"}`);
  return entry;
}

export function environmentOrigin(hostsMap, environment, role) {
  if (!HOST_ROLES.includes(role)) throw new TypeError(`unsupported host role ${String(role)}`);
  return `https://${environmentHosts(hostsMap, environment)[role]}`;
}

export function environmentOrigins(hostsMap, environment) {
  const hosts = environmentHosts(hostsMap, environment);
  return Object.freeze({
    viewer: `https://${hosts.viewer}`,
    api: `https://${hosts.api}`,
    admin: `https://${hosts.admin}`,
    status: `https://${hosts.status}`,
  });
}

export function mapEnvironmentHost(hostsMap, pattern, environment, { strict = false } = {}) {
  const host = nonEmpty("custom domain", pattern);
  const production = environmentHosts(hostsMap, "production");
  const target = environmentHosts(hostsMap, environment);
  for (const role of HOST_ROLES) {
    if (production[role] === host) return target[role];
  }
  if (strict) throw new TypeError(`${environment} domain mapping is not defined for ${host}`);
  return host;
}

export function parseDeploymentManifest(text, options = {}) {
  return normalizeDeploymentManifest(parseDeploymentYaml(text), options);
}

export function resolveServiceDeployment(manifestValue, serviceId) {
  const manifest = manifestValue;
  plain("deployment manifest", manifest);
  if (manifest.schema !== FIBRE_DEPLOYMENT_SCHEMA) {
    throw new TypeError(`unsupported deployment schema ${String(manifest.schema)}`);
  }
  const id = nonEmpty("serviceId", serviceId);
  const service = manifest.services?.[id];
  if (!service) throw new TypeError(`deployment manifest has no service ${id}`);
  return Object.freeze({
    serviceId: id,
    environment: manifest.environment,
    runtime: Object.freeze({ runtimeId: service.runtime, ...manifest.runtimes[service.runtime] }),
    infra: service.infra === null ? null : Object.freeze({ infraId: service.infra, ...manifest.infra[service.infra] }),
    integrations: Object.freeze(Object.fromEntries(Object.entries(service.integrations).map(([port, integrationId]) => [
      port,
      Object.freeze({ integrationId, ...manifest.integrations[integrationId] }),
    ]))),
    ...(service.config ? { config: service.config } : {}),
  });
}
