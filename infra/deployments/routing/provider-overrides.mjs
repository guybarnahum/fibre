// Role in Fibre: Deployment composition (provider-overrides.mjs / deployment) for portable live certified AI provider overrides and Admin control view.
// Stores operator-audited provider pause and certified port overrides behind a cloud-agnostic key-value storage port (works on Cloudflare DO/D1, AWS DynamoDB/Postgres, or local SQLite/memory).
import { PROMPTS } from "#services/world-kernel/src/generated/prompts.mjs";
import { BIRTH_PROMPTS } from "#services/birth-center/src/birth-prompts.mjs";
import defaultModelCertifications from "../../../docs/validation/model-certifications.json" with { type: "json" };
import { resolveServiceDeployment } from "../manifest.mjs";
import {
  NO_AVAILABILITY_FALLBACK_SERVICES,
  assertCertifiedPromptModel,
} from "./model-certifications.mjs";

const CERTIFIED_REASONING_SERVICES = Object.freeze(new Set(["world-kernel", "birth-center"]));

export const PROVIDER_OVERRIDES_SCHEMA = "fibre-provider-overrides-v1";
export const ADMIN_PROVIDERS_VIEW_SCHEMA = "fibre-admin-providers-v1";

const DEFAULT_STORAGE_KEY = "provider_overrides_v1";
const DEFAULT_MAX_AUDIT_ENTRIES = 50;

function nonEmpty(name, value) {
  if (typeof value !== "string" || value.trim() === "") {
    throw new TypeError(`${name} must be a non-empty string`);
  }
  return value.trim();
}

function optionalText(value, maxLength = 240) {
  if (value === undefined || value === null) return null;
  const text = String(value).trim();
  if (text === "") return null;
  return text.length <= maxLength ? text : `${text.slice(0, maxLength - 1)}…`;
}

export function portOverrideKey(serviceId, port) {
  return `${nonEmpty("serviceId", serviceId)}::${nonEmpty("port", port)}`;
}

export function emptyProviderOverrides() {
  return Object.freeze({
    schema: PROVIDER_OVERRIDES_SCHEMA,
    updatedAt: null,
    pausedProviders: Object.freeze({}),
    portOverrides: Object.freeze({}),
    audit: Object.freeze([]),
  });
}

export function normalizeProviderOverrides(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return emptyProviderOverrides();
  }
  const pausedProviders = {};
  if (raw.pausedProviders && typeof raw.pausedProviders === "object" && !Array.isArray(raw.pausedProviders)) {
    for (const [provider, entry] of Object.entries(raw.pausedProviders)) {
      if (typeof provider !== "string" || provider.trim() === "" || !entry || typeof entry !== "object") continue;
      pausedProviders[provider.trim()] = Object.freeze({
        pausedAt: typeof entry.pausedAt === "string" ? entry.pausedAt : null,
        pausedBy: typeof entry.pausedBy === "string" ? entry.pausedBy : null,
        reason: optionalText(entry.reason),
      });
    }
  }
  const portOverrides = {};
  if (raw.portOverrides && typeof raw.portOverrides === "object" && !Array.isArray(raw.portOverrides)) {
    for (const [key, entry] of Object.entries(raw.portOverrides)) {
      if (typeof key !== "string" || !key.includes("::") || !entry || typeof entry !== "object") continue;
      if (typeof entry.integrationId !== "string" || entry.integrationId.trim() === "") continue;
      portOverrides[key] = Object.freeze({
        serviceId: typeof entry.serviceId === "string" ? entry.serviceId : key.split("::")[0],
        port: typeof entry.port === "string" ? entry.port : key.split("::").slice(1).join("::"),
        integrationId: entry.integrationId.trim(),
        updatedAt: typeof entry.updatedAt === "string" ? entry.updatedAt : null,
        updatedBy: typeof entry.updatedBy === "string" ? entry.updatedBy : null,
        reason: optionalText(entry.reason),
      });
    }
  }
  const audit = Array.isArray(raw.audit)
    ? raw.audit
      .filter((entry) => entry && typeof entry === "object")
      .map((entry) => Object.freeze({
        at: typeof entry.at === "string" ? entry.at : null,
        actor: typeof entry.actor === "string" ? entry.actor : "operator",
        action: typeof entry.action === "string" ? entry.action : "update",
        target: typeof entry.target === "string" ? entry.target : "",
        detail: optionalText(entry.detail),
      }))
    : [];
  return Object.freeze({
    schema: PROVIDER_OVERRIDES_SCHEMA,
    updatedAt: typeof raw.updatedAt === "string" ? raw.updatedAt : null,
    pausedProviders: Object.freeze(pausedProviders),
    portOverrides: Object.freeze(portOverrides),
    audit: Object.freeze(audit),
  });
}

function defaultPromptVersion(job) {
  return PROMPTS[job]?.version ?? BIRTH_PROMPTS[job]?.version ?? null;
}

// Evaluates whether a candidate integration is selectable for (serviceId, port).
// Enforces kind matching and — for world-kernel and birth-center reasoning ports —
// strict model:quality certification against model-certifications.json.
export function evaluateOverrideCandidate({
  manifest,
  serviceId,
  port,
  integrationId,
  certifications = defaultModelCertifications,
  promptVersion = defaultPromptVersion,
}) {
  const service = resolveServiceDeployment(manifest, serviceId);
  const current = service.integrations?.[port];
  if (!current) {
    return Object.freeze({
      allowed: false,
      certified: false,
      isDefault: false,
      reason: `service ${serviceId} has no integration port ${port}`,
    });
  }
  const target = manifest.integrations?.[integrationId];
  if (!target) {
    return Object.freeze({
      allowed: false,
      certified: false,
      isDefault: false,
      reason: `unknown integration ${integrationId}`,
    });
  }
  if (target.kind !== current.kind) {
    return Object.freeze({
      allowed: false,
      certified: false,
      isDefault: false,
      reason: `integration ${integrationId} has kind ${target.kind}, expected ${current.kind}`,
    });
  }
  const isDefault = integrationId === current.integrationId;
  if (isDefault) {
    return Object.freeze({
      allowed: true,
      certified: true,
      isDefault: true,
      reason: "manifest default",
    });
  }
  if (CERTIFIED_REASONING_SERVICES.has(serviceId) && current.kind === "ai.reasoning") {
    try {
      assertCertifiedPromptModel({
        service: serviceId,
        job: port,
        promptVersion,
        integration: target,
        role: "override",
        record: certifications,
      });
    } catch (error) {
      return Object.freeze({
        allowed: false,
        certified: false,
        isDefault: false,
        reason: error instanceof Error ? error.message : String(error),
      });
    }
    return Object.freeze({
      allowed: true,
      certified: true,
      isDefault: false,
      reason: "certified via model:quality",
    });
  }
  return Object.freeze({
    allowed: true,
    certified: null,
    isDefault: false,
    reason: "compatible integration in integrations.yaml",
  });
}

export function validatePortOverride({
  manifest,
  serviceId,
  port,
  integrationId,
  certifications = defaultModelCertifications,
  promptVersion = defaultPromptVersion,
}) {
  const normalizedService = nonEmpty("serviceId", serviceId);
  const normalizedPort = nonEmpty("port", port);
  const service = resolveServiceDeployment(manifest, normalizedService);
  const current = service.integrations?.[normalizedPort];
  if (!current) {
    throw new TypeError(`service ${normalizedService} has no integration port ${normalizedPort}`);
  }
  if (integrationId === null || integrationId === undefined || integrationId === "" || integrationId === "default") {
    return Object.freeze({ reset: true, integrationId: current.integrationId });
  }
  const normalizedId = nonEmpty("integrationId", integrationId);
  const evaluation = evaluateOverrideCandidate({
    manifest,
    serviceId: normalizedService,
    port: normalizedPort,
    integrationId: normalizedId,
    certifications,
    promptVersion,
  });
  if (!evaluation.allowed) {
    throw new TypeError(evaluation.reason);
  }
  return Object.freeze({
    reset: evaluation.isDefault,
    integrationId: normalizedId,
    certified: evaluation.certified,
  });
}

function knownProviders(manifest) {
  const providers = new Set();
  for (const entry of Object.values(manifest?.integrations ?? {})) {
    if (typeof entry?.provider === "string" && entry.provider.trim() !== "") {
      providers.add(entry.provider.trim());
    }
  }
  return providers;
}

// Applies validated live overrides onto a resolved service deployment without
// mutating the underlying manifest. Re-verifies world-kernel certifications so
// stale or uncertified persisted state can never alter Thread cognition.
export function resolveEffectiveServiceDeployment(manifest, serviceId, overrideState, {
  certifications = defaultModelCertifications,
  promptVersion = defaultPromptVersion,
} = {}) {
  const base = resolveServiceDeployment(manifest, serviceId);
  const state = normalizeProviderOverrides(overrideState);
  const updatedIntegrations = {};

  for (const [port, entry] of Object.entries(base.integrations)) {
    const key = portOverrideKey(serviceId, port);
    const override = state.portOverrides[key] ?? null;
    let selected = entry;

    if (override !== null && override.integrationId !== entry.integrationId) {
      const check = evaluateOverrideCandidate({
        manifest,
        serviceId,
        port,
        integrationId: override.integrationId,
        certifications,
        promptVersion,
      });
      if (check.allowed) {
        const target = manifest.integrations[override.integrationId];
        selected = Object.freeze({
          integrationId: override.integrationId,
          ...target,
          config: Object.freeze({
            ...target.config,
            // Preserve manifest secondary link if the override target didn't declare its own.
            ...(target.config?.secondaryIntegration === undefined && entry.config?.secondaryIntegration !== undefined
              ? { secondaryIntegration: entry.config.secondaryIntegration }
              : {}),
          }),
        });
      }
    }

    const allowsAvailabilityFallback = !NO_AVAILABILITY_FALLBACK_SERVICES.has(serviceId);
    const paused = allowsAvailabilityFallback && Object.hasOwn(state.pausedProviders, selected.provider);
    const secondaryPort = allowsAvailabilityFallback && typeof selected.config?.secondaryIntegration === "string"
      ? selected.config.secondaryIntegration
      : null;
    const hasSecondary = secondaryPort !== null
      && secondaryPort !== port
      && base.integrations[secondaryPort]?.kind === selected.kind;

    updatedIntegrations[port] = paused && hasSecondary
      ? Object.freeze({
        ...selected,
        config: Object.freeze({ ...selected.config, primaryPaused: true }),
      })
      : selected;
  }

  return Object.freeze({
    ...base,
    integrations: Object.freeze(updatedIntegrations),
  });
}

// Portable key-value store wrapper (`storage = { get(key), put(key, value) }`).
// Works identically on Cloudflare Durable Objects, D1/KV, AWS DynamoDB/Postgres,
// local SQLite, or in-memory Map adapters.
export function createProviderOverrideStore(storage, {
  key = DEFAULT_STORAGE_KEY,
  maxAuditEntries = DEFAULT_MAX_AUDIT_ENTRIES,
} = {}) {
  if (!storage || typeof storage.get !== "function" || typeof storage.put !== "function") {
    throw new TypeError("provider override store requires storage with get(key) and put(key, value)");
  }

  async function read() {
    return normalizeProviderOverrides(await storage.get(key));
  }

  async function write(state) {
    const normalized = normalizeProviderOverrides(state);
    await storage.put(key, normalized);
    return normalized;
  }

  function appendAudit(existing, entry) {
    return [entry, ...existing].slice(0, maxAuditEntries);
  }

  return Object.freeze({
    read,
    async setPortOverride({
      manifest,
      serviceId,
      port,
      integrationId,
      actor = "operator",
      reason = null,
      now = new Date().toISOString(),
      certifications = defaultModelCertifications,
      promptVersion = defaultPromptVersion,
    }) {
      const checked = validatePortOverride({
        manifest,
        serviceId,
        port,
        integrationId,
        certifications,
        promptVersion,
      });
      const current = await read();
      const keyName = portOverrideKey(serviceId, port);
      const nextOverrides = { ...current.portOverrides };
      const cleanActor = nonEmpty("actor", actor);
      const cleanReason = optionalText(reason);

      if (checked.reset) {
        delete nextOverrides[keyName];
      } else {
        nextOverrides[keyName] = {
          serviceId,
          port,
          integrationId: checked.integrationId,
          updatedAt: now,
          updatedBy: cleanActor,
          reason: cleanReason,
        };
      }

      return write({
        schema: PROVIDER_OVERRIDES_SCHEMA,
        updatedAt: now,
        pausedProviders: current.pausedProviders,
        portOverrides: nextOverrides,
        audit: appendAudit(current.audit, {
          at: now,
          actor: cleanActor,
          action: checked.reset ? "reset_port" : "override_port",
          target: keyName,
          detail: checked.reset
            ? `Reset to manifest default (${checked.integrationId})${cleanReason ? ` — ${cleanReason}` : ""}`
            : `Routed to ${checked.integrationId}${cleanReason ? ` — ${cleanReason}` : ""}`,
        }),
      });
    },
    async setProviderPaused({
      manifest,
      provider,
      paused,
      actor = "operator",
      reason = null,
      now = new Date().toISOString(),
    }) {
      const normalizedProvider = nonEmpty("provider", provider);
      if (typeof paused !== "boolean") {
        throw new TypeError("paused must be boolean");
      }
      if (!knownProviders(manifest).has(normalizedProvider)) {
        throw new TypeError(`unknown provider ${normalizedProvider}`);
      }
      const current = await read();
      const nextPaused = { ...current.pausedProviders };
      const cleanActor = nonEmpty("actor", actor);
      const cleanReason = optionalText(reason);

      if (paused) {
        nextPaused[normalizedProvider] = {
          pausedAt: now,
          pausedBy: cleanActor,
          reason: cleanReason,
        };
      } else {
        delete nextPaused[normalizedProvider];
      }

      return write({
        schema: PROVIDER_OVERRIDES_SCHEMA,
        updatedAt: now,
        pausedProviders: nextPaused,
        portOverrides: current.portOverrides,
        audit: appendAudit(current.audit, {
          at: now,
          actor: cleanActor,
          action: paused ? "pause_provider" : "resume_provider",
          target: normalizedProvider,
          detail: cleanReason ?? (paused ? "Paused by operator" : "Resumed by operator"),
        }),
      });
    },
  });
}

// Builds the Admin Dashboard `/providers` control view from the deployment
// manifest, persisted overrides, active fallback health checks, and
// model:quality certifications.
export function buildProvidersControlView({
  manifest,
  overrideState = null,
  fallbackChecks = [],
  certifications = defaultModelCertifications,
  promptVersion = defaultPromptVersion,
}) {
  const state = normalizeProviderOverrides(overrideState);
  const fallbacksByKey = new Map();
  for (const check of fallbackChecks ?? []) {
    if (!check?.fallbackActive || typeof check.service !== "string") continue;
    for (const port of check.ports ?? []) {
      fallbacksByKey.set(portOverrideKey(check.service, port), check);
    }
  }

  const providerStats = new Map();
  for (const [integrationId, integration] of Object.entries(manifest.integrations)) {
    const entry = providerStats.get(integration.provider) ?? {
      provider: integration.provider,
      kinds: new Set(),
      integrationIds: [],
      activeFallbackCount: 0,
    };
    entry.kinds.add(integration.kind);
    entry.integrationIds.push(integrationId);
    providerStats.set(integration.provider, entry);
  }

  for (const check of fallbackChecks ?? []) {
    if (!check?.fallbackActive) continue;
    const stats = providerStats.get(check.provider);
    if (stats) stats.activeFallbackCount += 1;
  }

  const providers = [...providerStats.values()].map((entry) => {
    const pause = state.pausedProviders[entry.provider] ?? null;
    return Object.freeze({
      provider: entry.provider,
      kinds: Object.freeze([...entry.kinds].sort()),
      integrationCount: entry.integrationIds.length,
      paused: pause !== null,
      pausedAt: pause?.pausedAt ?? null,
      pausedBy: pause?.pausedBy ?? null,
      reason: pause?.reason ?? null,
      activeFallbackCount: entry.activeFallbackCount,
    });
  }).sort((left, right) => left.provider.localeCompare(right.provider));

  const services = [];
  let totalPorts = 0;
  let activeFallbacks = 0;

  for (const serviceId of Object.keys(manifest.services)) {
    const base = resolveServiceDeployment(manifest, serviceId);
    const effective = resolveEffectiveServiceDeployment(manifest, serviceId, state, {
      certifications,
      promptVersion,
    });
    const portRows = [];

    for (const [port, defaultEntry] of Object.entries(base.integrations)) {
      totalPorts += 1;
      const effectiveEntry = effective.integrations[port];
      const key = portOverrideKey(serviceId, port);
      const override = state.portOverrides[key] ?? null;
      const fallbackCheck = fallbacksByKey.get(key) ?? null;
      if (fallbackCheck) activeFallbacks += 1;

      const secondaryPort = typeof effectiveEntry.config?.secondaryIntegration === "string"
        ? effectiveEntry.config.secondaryIntegration
        : null;
      const secondaryEntry = secondaryPort !== null ? effective.integrations[secondaryPort] ?? null : null;

      const candidates = Object.entries(manifest.integrations)
        .filter(([, integration]) => integration.kind === defaultEntry.kind)
        .map(([integrationId, integration]) => {
          const check = evaluateOverrideCandidate({
            manifest,
            serviceId,
            port,
            integrationId,
            certifications,
            promptVersion,
          });
          return Object.freeze({
            integrationId,
            provider: integration.provider,
            model: integration.config?.model ?? null,
            isDefault: check.isDefault,
            certified: check.certified,
            selectable: check.allowed,
            reason: check.reason,
          });
        });

      portRows.push(Object.freeze({
        serviceId,
        port,
        kind: defaultEntry.kind,
        defaultIntegrationId: defaultEntry.integrationId,
        defaultProvider: defaultEntry.provider,
        defaultModel: defaultEntry.config?.model ?? null,
        effectiveIntegrationId: effectiveEntry.integrationId,
        effectiveProvider: effectiveEntry.provider,
        effectiveModel: effectiveEntry.config?.model ?? null,
        overridden: effectiveEntry.integrationId !== defaultEntry.integrationId,
        override,
        secondaryPort,
        secondaryIntegrationId: secondaryEntry?.integrationId ?? null,
        secondaryProvider: secondaryEntry?.provider ?? null,
        secondaryModel: secondaryEntry?.config?.model ?? null,
        primaryPaused: effectiveEntry.config?.primaryPaused === true,
        fallbackActive: fallbackCheck !== null || effectiveEntry.config?.primaryPaused === true,
        fallbackDetail: fallbackCheck?.error?.detail
          ?? (effectiveEntry.config?.primaryPaused === true
            ? `${effectiveEntry.provider} paused by operator; routing to ${secondaryEntry?.provider ?? "secondary"}`
            : null),
        candidates: Object.freeze(candidates),
      }));
    }

    if (portRows.length > 0) {
      services.push(Object.freeze({
        serviceId,
        runtime: base.runtime.provider,
        ports: Object.freeze(portRows),
      }));
    }
  }

  return Object.freeze({
    schema: ADMIN_PROVIDERS_VIEW_SCHEMA,
    environment: manifest.environment,
    updatedAt: state.updatedAt,
    summary: Object.freeze({
      services: services.length,
      ports: totalPorts,
      pausedProviders: Object.keys(state.pausedProviders).length,
      activeOverrides: Object.keys(state.portOverrides).length,
      activeFallbacks,
    }),
    providers: Object.freeze(providers),
    services: Object.freeze(services),
    audit: state.audit,
  });
}
