// Which models each cognitive job may think with (accepted by Guy, November
// 21, 2026): a certification per prompt version and model, written by
// model:quality from the accepted absolute bars, and committed beside the
// validation docs. Measured summaries only; never Thread content. A job routed
// to a model of its own in a deployment manifest needs a passed certification
// for its current prompt version, at the settings it runs with; a port's
// default model is exempt until it is certified. Pure: callers read and write
// the file.

export const CERTIFICATIONS_PATH = "docs/validation/model-certifications.json";
export const EMPTY_CERTIFICATIONS = Object.freeze({ version: 1, certifications: [] });

// The settings that change how a model thinks, and so its answers and its
// cost: a certification holds for a model at these settings only. Limits,
// timeouts and retries are left out; they change whether an answer arrives,
// which a run's failures already show.
export const COGNITION_SETTINGS = Object.freeze(["reasoningEffort", "thinkingLevel", "thinkingBudget", "thinking", "temperature", "topP",
  "structuredOutput"]);
export function cognitionSettings(config = {}) {
  return Object.fromEntries(COGNITION_SETTINGS.filter((key) => config?.[key] !== undefined && config?.[key] !== null)
    .map((key) => [key, config[key]]));
}
const settingsKey = (settings) => JSON.stringify(Object.entries(cognitionSettings(settings ?? {})).sort(([a], [b]) => a.localeCompare(b)));

// A candidate as an operator names it: provider:model, with settings after +,
// for example google:gemini-3.6-flash+thinkingLevel=low. Numbers stay numbers,
// and true and false stay booleans (cloudflare:…+thinking=true).
export function parseModelSpec(spec) {
  const [head, ...pairs] = String(spec).split("+");
  const [provider, model] = head.includes(":") ? head.split(/:(.*)/su).filter(Boolean) : ["openai", head];
  const settings = Object.fromEntries(pairs.map((pair) => {
    const [key, value] = pair.split("=", 2);
    if (!COGNITION_SETTINGS.includes(key) || value === undefined) throw new TypeError(`unknown model setting ${pair}`);
    if (value === "true" || value === "false") return [key, value === "true"];
    return [key, Number.isFinite(Number(value)) && value.trim() !== "" ? Number(value) : value];
  }));
  return Object.freeze({ provider, model, settings: Object.freeze(settings), label: String(spec).replace(/^openai:/u, "") });
}

const same = (a, b) => a.prompt === b.prompt && a.promptVersion === b.promptVersion
  && a.provider === b.provider && a.model === b.model && settingsKey(a.settings) === settingsKey(b.settings);

// The record with these runs' certifications in place of earlier ones for the
// same prompt version and model, in a stable order.
export function recordCertifications(record, entries) {
  const kept = (record?.certifications ?? []).filter((item) => !entries.some((entry) => same(item, entry)));
  const certifications = [...kept, ...entries].sort((a, b) => a.prompt.localeCompare(b.prompt)
    || b.promptVersion - a.promptVersion || a.provider.localeCompare(b.provider) || a.model.localeCompare(b.model));
  return { version: 1, certifications };
}

export function certificationOf(record, { prompt, promptVersion, provider, model, settings = {} }) {
  return (record?.certifications ?? []).find((item) => same(item, { prompt, promptVersion, provider, model, settings })) ?? null;
}

// Services whose model choice leaves permanent developmental differences and
// therefore must NEVER fall back to a backup model on provider outages or quota
// exhaustion (ADR-0049): if the main model is unavailable, wait and retry.
export const NO_AVAILABILITY_FALLBACK_SERVICES = Object.freeze(new Set(["birth-center"]));

// Throws if a prompt-level model target (live override or certified secondary)
// lacks a passing model:quality certification for that exact prompt version and
// cognition settings.
export function assertCertifiedPromptModel({
  service = "world-kernel",
  job,
  promptVersion,
  integration,
  role = "override",
  record,
}) {
  if (integration?.kind !== "ai.reasoning") {
    throw new Error(`${service}: ${role} for ${job} must reference an ai.reasoning integration`);
  }
  const version = typeof promptVersion === "function" ? promptVersion(job) : promptVersion;
  if (version === null || version === undefined) {
    throw new Error(`${service}: ${job} cannot configure ${role} ${integration.provider}:${integration.config?.model} without a prompt-level model:quality certification`);
  }
  const wanted = {
    prompt: job,
    promptVersion: version,
    provider: integration.provider,
    model: integration.config?.model,
    settings: cognitionSettings(integration.config),
  };
  if (certificationOf(record, wanted)?.verdict !== "pass") {
    throw new Error(`${service}: ${role} for ${job}@${version} (${wanted.provider}:${wanted.model}) has not passed model:quality for it`);
  }
  return true;
}

// Throws at startup if a service forbids availability fallback (e.g. birth-center),
// or if a job's secondary fallback model is missing, attached to an uncertified
// multi-prompt port, or has not passed model:quality for that prompt version.
export function assertCertifiedSecondary({ service = "world-kernel", job, promptVersion, secondary, record }) {
  if (NO_AVAILABILITY_FALLBACK_SERVICES.has(service)) {
    throw new Error(`${service}: ${job} must never configure secondaryIntegration availability fallback (birth differences are permanent; wait and retry instead)`);
  }
  return assertCertifiedPromptModel({
    service,
    job,
    promptVersion,
    integration: secondary,
    role: "secondaryIntegration",
    record,
  });
}

// Jobs a manifest routes to a model of their own without a passed
// certification for the job's current prompt version, plus any forbidden or
// uncertified secondaryIntegration fallback on reasoning ports or jobs.
export function uncertifiedRoutes({ services, record, promptVersion }) {
  const found = [];
  for (const [service, integrations] of Object.entries(services)) {
    for (const [job, integration] of Object.entries(integrations ?? {})) {
      if (integration?.kind !== "ai.reasoning") continue;
      const version = promptVersion(job);
      if (version !== null) {
        const wanted = { prompt: job, promptVersion: version, provider: integration.provider, model: integration.config?.model,
          settings: cognitionSettings(integration.config) };
        if (certificationOf(record, wanted)?.verdict !== "pass") found.push({ service, ...wanted });
      }
      const secondaryKey = typeof integration.config?.secondaryIntegration === "string"
        ? integration.config.secondaryIntegration
        : null;
      if (secondaryKey !== null) {
        const secondary = integrations?.[secondaryKey] ?? null;
        if (NO_AVAILABILITY_FALLBACK_SERVICES.has(service)) {
          found.push({
            service,
            role: "secondary",
            forbiddenFallback: true,
            prompt: job,
            promptVersion: version,
            provider: secondary?.provider ?? "unknown",
            model: secondary?.config?.model ?? secondaryKey,
            settings: cognitionSettings(secondary?.config),
          });
          continue;
        }
        if (version === null || secondary?.kind !== "ai.reasoning") {
          found.push({
            service,
            role: "secondary",
            prompt: job,
            promptVersion: version,
            provider: secondary?.provider ?? "unknown",
            model: secondary?.config?.model ?? secondaryKey,
            settings: cognitionSettings(secondary?.config),
          });
          continue;
        }
        const wantedSecondary = {
          prompt: job,
          promptVersion: version,
          provider: secondary.provider,
          model: secondary.config?.model,
          settings: cognitionSettings(secondary.config),
        };
        if (certificationOf(record, wantedSecondary)?.verdict !== "pass") {
          found.push({ service, role: "secondary", ...wantedSecondary });
        }
      }
    }
  }
  return found;
}
