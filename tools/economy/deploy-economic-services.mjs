// Role in Fibre: Standalone deployment CLI for Fibre's orthogonal economic World
// services (Banking, Work Market, Payments; ADR-0047). Deploys in dependency
// order (banking -> work-market -> payments), rewrites environment-scoped
// bindings, syncs FIBRE_PRIVATE_TOKEN, verifies /healthz + /internal/health/state,
// and records deployment evidence under .fibre/cloudflare/<env>/economy-deployment.json.
//
//   npm run economy:deploy -- --env staging --file .env [--service banking|work-market|payments|all]
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { pathToFileURL } from "node:url";

import {
  environmentResourceName,
  normalizeCloudflareEnvironment,
  parseJsonc,
  parseOperatorEnv,
  repoRootFrom,
  runWrangler,
} from "#tools/deployment/cloudflare-operator.mjs";
import { resolveCleanGitDeploymentSource } from "#tools/deployment/deploy-cloudflare-evidence.mjs";
import { extractHttpUrls } from "#tools/deployment/deploy-cloudflare.mjs";
import { relocateWranglerMain } from "#tools/deployment/wrangler-config-paths.mjs";
import { shortSha } from "#repo-root";

const USAGE = "usage: economy:deploy -- --env <staging|production> [--file .env] [--service banking|work-market|payments|all]";

export const ECONOMIC_SERVICE_ORDER = Object.freeze(["banking", "work-market", "payments"]);
export const ECONOMIC_TEMPLATES = Object.freeze({
  banking: "infra/deployments/banking/cloudflare/wrangler.jsonc",
  "work-market": "infra/deployments/work-market/cloudflare/wrangler.jsonc",
  payments: "infra/deployments/payments/cloudflare/wrangler.jsonc",
});

export function parseEconomicDeployArgs(argv) {
  const opts = { env: null, file: null, service: "all" };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--env") opts.env = argv[++i];
    else if (arg.startsWith("--env=")) opts.env = arg.slice(6);
    else if (arg === "--file") opts.file = argv[++i];
    else if (arg.startsWith("--file=")) opts.file = arg.slice(7);
    else if (arg === "--service") opts.service = argv[++i];
    else if (arg.startsWith("--service=")) opts.service = arg.slice(10);
    else throw new TypeError(USAGE);
  }
  if (!opts.env) throw new TypeError(USAGE);
  const environment = normalizeCloudflareEnvironment(opts.env);
  const services = opts.service === "all"
    ? [...ECONOMIC_SERVICE_ORDER]
    : ECONOMIC_SERVICE_ORDER.includes(opts.service)
      ? [opts.service]
      : (() => { throw new TypeError(USAGE); })();
  return Object.freeze({ environment, file: opts.file, services: Object.freeze(services) });
}

export function resolveEconomicWranglerConfig(template, { serviceId, environment, gitSha }) {
  const env = normalizeCloudflareEnvironment(environment);
  const workerName = environmentResourceName(template.name, env);
  const next = structuredClone(template);
  next.name = workerName;
  next.vars = {
    ...(template.vars ?? {}),
    FIBRE_DEPLOYMENT_ENV: "cloudflare",
    FIBRE_ENVIRONMENT: env,
    FIBRE_DEPLOYMENT_GIT_SHA: gitSha,
  };
  if (Array.isArray(next.services)) {
    next.services = next.services.map((binding) => ({
      ...binding,
      service: environmentResourceName(binding.service, env),
    }));
  }
  delete next.secrets;
  return Object.freeze({ serviceId, workerName, config: next });
}

export async function deployEconomicServices({
  repoRoot,
  environment,
  services = ECONOMIC_SERVICE_ORDER,
  privateToken,
  env = process.env,
  resolveSource = resolveCleanGitDeploymentSource,
  runner = runWrangler,
  fetchImpl = fetch,
  readFileImpl = readFile,
  writeFileImpl = writeFile,
  mkdirImpl = mkdir,
  sleep = (ms) => new Promise((done) => setTimeout(done, ms)),
  print = console.log,
}) {
  const normalizedEnv = normalizeCloudflareEnvironment(environment);
  const token = String(privateToken ?? "").trim();
  if (!token) throw new Error("FIBRE_PRIVATE_TOKEN is required (pass --file .env)");

  const source = await resolveSource(repoRoot);
  const evidencePath = resolve(repoRoot, ".fibre", "cloudflare", normalizedEnv, "economy-deployment.json");

  let existingServices = {};
  try {
    const prior = JSON.parse(await readFileImpl(evidencePath, "utf8"));
    if (prior?.services && typeof prior.services === "object") existingServices = { ...prior.services };
  } catch {}

  const deployedServices = { ...existingServices };
  for (const serviceId of services) {
    const templatePath = ECONOMIC_TEMPLATES[serviceId];
    const template = parseJsonc(await readFileImpl(resolve(repoRoot, templatePath), "utf8"), templatePath);
    const resolved = resolveEconomicWranglerConfig(template, {
      serviceId,
      environment: normalizedEnv,
      gitSha: source.gitSha,
    });
    const configPath = resolve(repoRoot, ".fibre", "cloudflare", normalizedEnv, "wrangler", `${serviceId}.jsonc`);
    await mkdirImpl(dirname(configPath), { recursive: true });
    relocateWranglerMain(resolved.config, {
      repoRoot,
      sourceConfigPath: templatePath,
      generatedConfigPath: configPath,
    });
    await writeFileImpl(configPath, `${JSON.stringify(resolved.config, null, 2)}\n`, "utf8");

    print(`WORKER DEPLOY ${serviceId} -> ${resolved.workerName}`);
    const deployed = await runner(["deploy", "--config", configPath], { cwd: repoRoot, env });
    const workerUrl = extractHttpUrls(`${deployed.stdout ?? ""}\n${deployed.stderr ?? ""}`).find((u) => {
      try { return new URL(u).hostname.endsWith(".workers.dev"); } catch { return false; }
    });
    if (!workerUrl) throw new Error(`${serviceId} deploy did not return a workers.dev URL`);
    const baseUrl = workerUrl.replace(/\/+$/u, "");

    print(`SECRET PUT FIBRE_PRIVATE_TOKEN -> ${resolved.workerName}`);
    await runner(["secret", "put", "FIBRE_PRIVATE_TOKEN", "--config", configPath], {
      cwd: repoRoot,
      env,
      input: `${token}\n`,
    });

    let healthzRes = null;
    for (let attempt = 0; attempt < 4; attempt += 1) {
      healthzRes = await fetchImpl(`${baseUrl}/healthz`, { headers: { Accept: "application/json" } });
      if (healthzRes.ok || ![404, 502, 503].includes(healthzRes.status) || attempt === 3) break;
      await sleep(2_000);
    }
    if (!healthzRes.ok) throw new Error(`${serviceId} /healthz returned HTTP ${healthzRes.status}`);
    const healthz = await healthzRes.json();
    if (healthz.ok !== true || healthz.service !== serviceId) {
      throw new Error(`unexpected ${serviceId} /healthz payload: ${JSON.stringify(healthz)}`);
    }

    const stateRes = await fetchImpl(`${baseUrl}/internal/health/state`, {
      headers: { Accept: "application/json", "x-fibre-private-token": token },
    });
    if (!stateRes.ok) throw new Error(`${serviceId} /internal/health/state returned HTTP ${stateRes.status}`);
    const stateHealth = await stateRes.json();
    if (stateHealth.ok !== true || stateHealth.stateChecked !== true) {
      throw new Error(`unexpected ${serviceId} state health payload: ${JSON.stringify(stateHealth)}`);
    }

    deployedServices[serviceId] = {
      serviceId,
      workerName: resolved.workerName,
      workerUrl: baseUrl,
      gitSha: source.gitSha,
      deployedAt: new Date().toISOString(),
      healthz,
      stateHealth,
    };
    print(`DEPLOY ${serviceId} ${baseUrl} (stateChecked=true)`);
  }

  const evidence = {
    contract: "fibre-economy-deployment-v0.1",
    environment: normalizedEnv,
    gitSha: source.gitSha,
    updatedAt: new Date().toISOString(),
    services: deployedServices,
  };
  await mkdirImpl(dirname(evidencePath), { recursive: true });
  await writeFileImpl(evidencePath, `${JSON.stringify(evidence, null, 2)}\n`, "utf8");
  print(`SOURCE ${shortSha(source.gitSha)}`);
  print(`EVIDENCE ${evidencePath}`);
  return evidence;
}

async function main(argv) {
  const { environment, file, services } = parseEconomicDeployArgs(argv);
  const repoRoot = repoRootFrom(import.meta.url);
  const fileVars = file ? parseOperatorEnv(await readFile(resolve(repoRoot, file), "utf8")) : {};
  const env = { ...process.env, ...fileVars };
  await deployEconomicServices({
    repoRoot,
    environment,
    services,
    privateToken: env.FIBRE_PRIVATE_TOKEN,
    env,
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(`Economy deploy: ${error.message}`);
    process.exit(1);
  });
}
