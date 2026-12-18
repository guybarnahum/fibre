import { mkdir, readFile, writeFile } from "node:fs/promises";
import { shortSha } from "../shared/repo-root.mjs";
import { dirname, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";

import {
  environmentResourceName,
  normalizeCloudflareEnvironment,
  parseJsonc,
  parseOperatorEnv,
  readCloudflareOperatorState,
  repoRootFrom,
  runWrangler,
} from "./cloudflare-operator.mjs";
import {
  adminAccessDomain,
  createCloudflareAccessClient,
  inspectAdminAccess,
} from "./cloudflare-access.mjs";
import {
  environmentHosts,
  environmentOrigin,
  loadCloudflareHostsSync,
  mapEnvironmentHost,
} from "./deployment-manifest.mjs";
import { resolveCleanGitDeploymentSource } from "./deploy-cloudflare-evidence.mjs";
import {
  createCloudflareWorkerDomainClient,
  ensureCloudflareWorkerDomain,
} from "./cloudflare-worker-domains.mjs";
import { relocateWranglerMain } from "./wrangler-config-paths.mjs";
import {
  d1BindingsFromConfig,
  ensureCloudflareD1Migrations,
} from "./cloudflare-d1-migrations.mjs";

export const CLOUDFLARE_APP_DEPLOYMENT_VERSION = "fibre-cloudflare-app-deployment-v0.3";
export const CLOUDFLARE_APP_CONFIGS = Object.freeze({
  "admin-dashboard": "infra/deployments/admin-dashboard/cloudflare/wrangler.jsonc",
  "status-page": "infra/deployments/status-page/cloudflare/wrangler.jsonc",
});
export const CLOUDFLARE_APP_DEPLOY_ORDER = Object.freeze(["admin-dashboard", "status-page"]);
const STATUS_SERVICE_TARGETS = Object.freeze({
  BIRTH_CENTER: "fibre-birth-center",
  WORLD_KERNEL: "fibre-world-kernel",
  THREAD_PRESENTATION: "fibre-thread-presentation",
  ASSET_GENERATOR: "fibre-asset-generator",
  ADMIN_DASHBOARD: "fibre-admin-dashboard",
});
const UNRESOLVED_VALUE_PATTERN = /replace[-_ ]?with|placeholder|change[-_ ]?me|\btodo\b/iu;

function nonEmpty(name, value) {
  if (typeof value !== "string" || value.trim() === "") throw new TypeError(`${name} must be a non-empty string`);
  return value.trim();
}

function deployedValue(name, value) {
  const normalized = nonEmpty(name, value);
  if (UNRESOLVED_VALUE_PATTERN.test(normalized)) throw new TypeError(`${name} must not contain an unresolved placeholder`);
  return normalized;
}

export function selectedCloudflareApps(app = null) {
  if (app === null) return CLOUDFLARE_APP_DEPLOY_ORDER;
  if (!CLOUDFLARE_APP_DEPLOY_ORDER.includes(app)) throw new TypeError(`unsupported Cloudflare app ${app}`);
  return Object.freeze([app]);
}

export function cloudflareAppDomain(pattern, environment, hosts = loadCloudflareHostsSync()) {
  const env = normalizeCloudflareEnvironment(environment);
  if (env === "production") return nonEmpty("custom domain", pattern);
  return mapEnvironmentHost(hosts, pattern, env, { strict: true });
}

function activityDatabase(resourceState) {
  const matches = (resourceState?.resources?.d1 ?? []).filter((item) => item.binding === "ACTIVITY_LOG");
  if (matches.length !== 1 || !matches[0]?.id || !matches[0]?.name) throw new TypeError("Cloudflare operator state must contain one provisioned ACTIVITY_LOG D1 database");
  return matches[0];
}

function presentationCatalogDatabase(resourceState) {
  const matches = (resourceState?.resources?.d1 ?? []).filter((item) => item.binding === "PRESENTATION_CATALOG");
  if (matches.length !== 1 || !matches[0]?.id || !matches[0]?.name) throw new TypeError("Cloudflare operator state must contain one provisioned PRESENTATION_CATALOG D1 database");
  return matches[0];
}

function presentationObjectBucket(resourceState, environment) {
  const expected = environmentResourceName("fibre-presentation-assets", normalizeCloudflareEnvironment(environment));
  const matches = (resourceState?.resources?.r2 ?? []).filter((item) => item?.name === expected);
  if (matches.length !== 1) throw new TypeError(`Cloudflare operator state must contain R2 bucket ${expected}`);
  return matches[0];
}

function normalizedAccessConfig(accessConfig) {
  const teamDomain = nonEmpty("Cloudflare Access team domain", accessConfig?.teamDomain);
  const audience = nonEmpty("Cloudflare Access audience", accessConfig?.audience);
  let normalized;
  try { normalized = new URL(teamDomain.startsWith("https://") ? teamDomain : `https://${teamDomain}`).origin; }
  catch { throw new TypeError("Cloudflare Access team domain must be valid"); }
  if (!normalized.endsWith(".cloudflareaccess.com")) throw new TypeError("Cloudflare Access team domain must be a cloudflareaccess.com origin");
  return Object.freeze({ teamDomain: normalized, audience });
}

export function resolveCloudflareAppConfig(appId, baseConfig, { environment, resourceState, accessConfig = null, operatorConfig = null } = {}) {
  const env = normalizeCloudflareEnvironment(environment);
  if (!CLOUDFLARE_APP_DEPLOY_ORDER.includes(appId)) throw new TypeError(`unsupported Cloudflare app ${appId}`);
  const config = structuredClone(baseConfig);
  config.name = environmentResourceName(nonEmpty("Worker name", config.name), env);
  config.vars ??= {};
  config.vars.FIBRE_ENVIRONMENT = env;
  for (const route of config.routes ?? []) route.pattern = cloudflareAppDomain(nonEmpty("custom domain", route.pattern), env);
  for (const binding of config.services ?? []) binding.service = environmentResourceName(nonEmpty("service binding target", binding.service), env);
  for (const binding of config.durable_objects?.bindings ?? []) {
    if (binding.script_name) {
      binding.script_name = environmentResourceName(nonEmpty("Durable Object script target", binding.script_name), env);
    }
  }
  for(const workflow of config.workflows??[]){
    workflow.name=environmentResourceName(nonEmpty("Workflow name",workflow.name),env);
    if(workflow.script_name){
      workflow.script_name=environmentResourceName(nonEmpty("Workflow script target",workflow.script_name),env);
    }
  }

  if (appId === "admin-dashboard") {
    const activity = activityDatabase(resourceState);
    const catalog = presentationCatalogDatabase(resourceState);
    const objects = presentationObjectBucket(resourceState, env);
    const databases = config.d1_databases ?? [];
    const database = databases.find((item) => item.binding === "ACTIVITY_LOG");
    if (!database) throw new TypeError("admin-dashboard must bind ACTIVITY_LOG");
    database.database_name = activity.name;
    database.database_id = activity.id;
    const experimentCatalog = databases.find((item) => item.binding === "PRESENTATION_CATALOG");
    if (!experimentCatalog) throw new TypeError("admin-dashboard must bind PRESENTATION_CATALOG");
    experimentCatalog.database_name = catalog.name;
    experimentCatalog.database_id = catalog.id;
    const experimentObjects = (config.r2_buckets ?? []).find((item) => item.binding === "PRESENTATION_OBJECTS");
    if (!experimentObjects) throw new TypeError("admin-dashboard must bind PRESENTATION_OBJECTS");
    experimentObjects.bucket_name = objects.name;
    const access = normalizedAccessConfig(accessConfig);
    config.vars.FIBRE_ACCESS_TEAM_DOMAIN = access.teamDomain;
    config.vars.FIBRE_ACCESS_AUD = access.audience;
    config.vars.GEONAMES_USERNAME = deployedValue("Admin GeoNames username", operatorConfig?.GEONAMES_USERNAME);
  }

  if (appId === "status-page") {
    config.vars.VIEWER_ORIGIN = environmentOrigin(loadCloudflareHostsSync(), env, "viewer");
  }
  return config;
}

export function validateResolvedCloudflareAppConfig(appId, config, { environment } = {}) {
  const env = normalizeCloudflareEnvironment(environment);
  if (!CLOUDFLARE_APP_DEPLOY_ORDER.includes(appId)) throw new TypeError(`unsupported Cloudflare app ${appId}`);
  if (config?.vars?.FIBRE_ENVIRONMENT !== env) throw new TypeError(`${appId} FIBRE_ENVIRONMENT must be ${env}`);
  const routes = (config?.routes ?? []).filter((route) => route?.custom_domain === true);
  if (routes.length !== 1) throw new TypeError(`${appId} must declare exactly one custom domain`);
  const hosts = loadCloudflareHostsSync();
  const expectedDomain = appId === "admin-dashboard"
    ? adminAccessDomain(env, hosts)
    : environmentHosts(hosts, env).status;
  if (routes[0].pattern !== expectedDomain) throw new TypeError(`${appId} custom domain must be ${expectedDomain}`);

  if (appId === "admin-dashboard") {
    deployedValue("Admin Cloudflare Access team domain", config.vars?.FIBRE_ACCESS_TEAM_DOMAIN);
    deployedValue("Admin Cloudflare Access audience", config.vars?.FIBRE_ACCESS_AUD);
    deployedValue("Admin GeoNames username", config.vars?.GEONAMES_USERNAME);
    const databases = (config?.d1_databases ?? []).filter((database) => database?.binding === "ACTIVITY_LOG");
    if (databases.length !== 1) throw new TypeError("admin-dashboard must resolve exactly one ACTIVITY_LOG D1 binding");
    deployedValue("Admin ACTIVITY_LOG database name", databases[0].database_name);
    deployedValue("Admin ACTIVITY_LOG database id", databases[0].database_id);
    const experimentCatalogs=(config?.d1_databases??[]).filter(database=>database?.binding==="PRESENTATION_CATALOG");
    if(experimentCatalogs.length!==1)throw new TypeError("admin-dashboard must resolve exactly one PRESENTATION_CATALOG D1 binding");
    deployedValue("Admin Population Lab catalog database name",experimentCatalogs[0].database_name);
    deployedValue("Admin Population Lab catalog database id",experimentCatalogs[0].database_id);
    const experimentObjects=(config?.r2_buckets??[]).filter(bucket=>bucket?.binding==="PRESENTATION_OBJECTS");
    if(experimentObjects.length!==1)throw new TypeError("admin-dashboard must resolve exactly one PRESENTATION_OBJECTS R2 binding");
    deployedValue("Admin Population Lab object bucket",experimentObjects[0].bucket_name);
    const experimentWorkflows=(config.workflows??[]).filter(workflow=>workflow?.binding==="POPULATION_LAB_EXPERIMENT");
    if(experimentWorkflows.length!==1)throw new TypeError("admin-dashboard must bind exactly one POPULATION_LAB_EXPERIMENT Workflow");
    if(experimentWorkflows[0].class_name!=="PopulationLabExperimentWorkflow"){
      throw new TypeError("admin-dashboard Population Lab Workflow must use PopulationLabExperimentWorkflow");
    }
    const expectedExperimentWorkflow=environmentResourceName("fibre-population-lab-experiment",env);
    if(experimentWorkflows[0].name!==expectedExperimentWorkflow){
      throw new TypeError(`admin-dashboard Population Lab Workflow must be ${expectedExperimentWorkflow}`);
    }
    const adminLive = (config.durable_objects?.bindings ?? []).filter((binding) => binding?.name === "ADMIN_LIVE");
    if (adminLive.length !== 1) throw new TypeError("admin-dashboard must bind exactly one ADMIN_LIVE Durable Object");
    if (adminLive[0].class_name !== "FibreAdminLiveDurableObject") {
      throw new TypeError("admin-dashboard ADMIN_LIVE must target FibreAdminLiveDurableObject");
    }
    const expectedAdminLiveScript = environmentResourceName("fibre-thread-presentation", env);
    if (adminLive[0].script_name !== expectedAdminLiveScript) {
      throw new TypeError(`admin-dashboard ADMIN_LIVE must target ${expectedAdminLiveScript}`);
    }
  }

  if (appId === "status-page") {
    const expectedViewer = environmentOrigin(hosts, env, "viewer");
    if (config.vars?.VIEWER_ORIGIN !== expectedViewer) throw new TypeError(`status-page VIEWER_ORIGIN must be ${expectedViewer}`);
    const services = config.services ?? [];
    if (services.length !== Object.keys(STATUS_SERVICE_TARGETS).length) throw new TypeError("status-page must resolve exactly the declared internal service bindings");
    for (const [binding, baseService] of Object.entries(STATUS_SERVICE_TARGETS)) {
      const matches = services.filter((service) => service?.binding === binding);
      if (matches.length !== 1) throw new TypeError(`status-page must resolve exactly one ${binding} service binding`);
      const expectedService = environmentResourceName(baseService, env);
      if (matches[0].service !== expectedService) throw new TypeError(`status-page ${binding} must target ${expectedService}`);
    }
  }
  return config;
}

export async function loadCloudflareAppConfigs(repoRoot, appIds = CLOUDFLARE_APP_DEPLOY_ORDER) {
  const configs = {};
  for (const appId of appIds) {
    const path = CLOUDFLARE_APP_CONFIGS[appId];
    configs[appId] = parseJsonc(await readFile(resolve(repoRoot, path), "utf8"), path);
  }
  return configs;
}

export async function writeResolvedCloudflareAppConfigs({ repoRoot, environment, configs, resourceState, accessConfig, operatorConfig, sourceGitSha, appIds = CLOUDFLARE_APP_DEPLOY_ORDER }) {
  const baseDir = resolve(repoRoot, ".fibre", "cloudflare", environment, "wrangler");
  await mkdir(baseDir, { recursive: true });
  const written = {};
  for (const appId of appIds) {
    const resolvedConfig = resolveCloudflareAppConfig(appId, configs[appId], { environment, resourceState, accessConfig, operatorConfig });
    if (appId === "admin-dashboard") {
      try {
        const libEvidence = JSON.parse(await readFile(resolve(repoRoot, ".fibre", "cloudflare", environment, "library-deployment.json"), "utf8"));
        if (typeof libEvidence?.workerName === "string" && libEvidence.workerName.trim()) {
          const services = Array.isArray(resolvedConfig.services) ? [...resolvedConfig.services] : [];
          if (!services.some((s) => s?.binding === "LIBRARY")) {
            services.push({ binding: "LIBRARY", service: libEvidence.workerName.trim() });
            resolvedConfig.services = services;
          }
        }
      } catch {}
      try {
        const econEvidence = JSON.parse(await readFile(resolve(repoRoot, ".fibre", "cloudflare", environment, "economy-deployment.json"), "utf8"));
        const services = Array.isArray(resolvedConfig.services) ? [...resolvedConfig.services] : [];
        for (const [svcKey, bindingName] of [["work-market", "WORK_MARKET"], ["banking", "BANKING"], ["payments", "PAYMENTS"]]) {
          const workerName = econEvidence?.services?.[svcKey]?.workerName;
          if (typeof workerName === "string" && workerName.trim() && !services.some((s) => s?.binding === bindingName)) {
            services.push({ binding: bindingName, service: workerName.trim() });
          }
        }
        resolvedConfig.services = services;
      } catch {}
    }
    if(!/^[0-9a-f]{40}$/u.test(sourceGitSha??""))throw new Error("app deployment needs exact Git revision");
    resolvedConfig.vars.FIBRE_DEPLOYMENT_GIT_SHA=sourceGitSha;
    validateResolvedCloudflareAppConfig(appId, resolvedConfig, { environment });
    const path = resolve(baseDir, `${appId}.jsonc`);
    relocateWranglerMain(resolvedConfig, {
      repoRoot,
      sourceConfigPath: CLOUDFLARE_APP_CONFIGS[appId],
      generatedConfigPath: path,
    });
    await writeFile(path, `${JSON.stringify(resolvedConfig, null, 2)}\n`, { mode: 0o600 });
    written[appId] = relative(repoRoot, path);
  }
  return Object.freeze(written);
}

export function createWranglerAppDeploymentClient({
  runner = runWrangler,
  cwd = process.cwd(),
  fetchImpl = globalThis.fetch,
  accountId = process.env.CLOUDFLARE_ACCOUNT_ID,
  apiToken = process.env.CLOUDFLARE_API_TOKEN,
  workerDomainClient = null,
} = {}) {
  let domains = workerDomainClient;
  function domainClient() {
    domains ??= createCloudflareWorkerDomainClient({ accountId, apiToken, fetchImpl });
    return domains;
  }
  return Object.freeze({
    async migrateD1({ repoRoot, resolvedConfig, dryRun = false }) {
      return ensureCloudflareD1Migrations({
        repoRoot,
        databases:d1BindingsFromConfig(resolvedConfig),
        runner,
        dryRun,
        print:console.log,
      });
    },
    async checkRevision({url,expectedSha}){
      const response=await fetchImpl(url,{
        headers:{Accept:"application/json","Cache-Control":"no-cache"},
        cache:"no-store",
      });
      if(!response.ok)throw new Error("App revision probe HTTP "+response.status);
      const payload=await response.json();
      if(new URL(url).searchParams.get("service")==="admin-dashboard"
        &&payload?.service==="status-page"){
        const error=new Error(
          "Status is serving its own health instead of the Admin revision. "
          +"Deploy status-page before a targeted admin-dashboard deploy.",
        );
        error.code="APP_REVISION_PROXY_MISSING";
        throw error;
      }
      if(payload?.deploymentGitSha!==expectedSha){
        const received=payload?.deploymentGitSha;
        const available=payload&&typeof payload==="object"
          ?Object.keys(payload).join(", "):typeof payload;
        const error=new Error("App revision not ready: received "
          +(shortSha(received)??"unknown")+"; expected "+shortSha(expectedSha)
          +(received===undefined?" (response fields: "+available+")":""));
        error.servingGitSha=received;
        error.expectedGitSha=expectedSha;
        throw error;
      }
      return payload;
    },
    async deploy({ configPath, dryRun = false, resolvedConfig = null }) {
      const args = ["deploy"];
      if (dryRun) args.push("--dry-run");
      args.push("--config", configPath);
      if(!dryRun&&(resolvedConfig?.durable_objects?.bindings??[])
        .some(binding=>!binding.script_name)){
        args.push("--durable-objects-code-update-mode","immediate");
      }
      args.push("--experimental-provision=false", "--experimental-auto-create=false");
      const result = await runner(args, { cwd });
      const customRoute = (resolvedConfig?.routes ?? []).find((route) => route?.custom_domain === true);
      if (!dryRun && customRoute?.pattern) {
        await ensureCloudflareWorkerDomain({
          client: domainClient(),
          hostname: customRoute.pattern,
          service: resolvedConfig.name,
        });
      }
      return result;
    },
  });
}

// A deployed Worker may be visible through its Status service binding later
// than Wrangler's successful upload. Poll the exact revision, never redeploy.
export async function acceptCloudflareAppRevision({
  client,appId,url,expectedSha,attempts=13,
  wait=ms=>new Promise(resolve=>setTimeout(resolve,ms)),
  log=console.log,
}={}){
  if(typeof client?.checkRevision!=="function"){
    throw new TypeError("Cloudflare app deployment requires revision acceptance");
  }
  let lastError;
  for(let attempt=0;attempt<attempts;attempt++){
    try{
      return await client.checkRevision({url,expectedSha});
    }catch(error){
      lastError=error;
      if(error?.code==="APP_REVISION_PROXY_MISSING")throw error;
      if(attempt===attempts-1)break;
      const pause=Math.min(15_000,1_500*2**attempt);
      if(attempt===0||attempt>=4){
        log(`APP REVISION PENDING ${appId} (${error.message}); next check in ${pause/1000}s`);
      }
      await wait(pause);
    }
  }
  throw new Error(`${appId} revision was not accepted: ${lastError?.message}`,{
    cause:lastError,
  });
}

export async function deployCloudflareApps({
  repoRoot,
  environment,
  operatorConfig,
  dryRun = false,
  app = null,
  client,
  accessClient = null,
  sourceResolver = resolveCleanGitDeploymentSource,
} = {}) {
  const env = normalizeCloudflareEnvironment(environment);
  if (!client?.deploy) throw new TypeError("Cloudflare app deployment client is required");
  const appIds = selectedCloudflareApps(app);
  const source = await sourceResolver(repoRoot);
  const resourceState = await readCloudflareOperatorState({ repoRoot, environment: env });
  const configs = await loadCloudflareAppConfigs(repoRoot, appIds);
  let access = null;
  if (appIds.includes("admin-dashboard")) {
    const cloudflareAccess = accessClient ?? createCloudflareAccessClient({
      accountId: operatorConfig?.CLOUDFLARE_ACCOUNT_ID,
      apiToken: operatorConfig?.CLOUDFLARE_API_TOKEN,
    });
    access = await inspectAdminAccess({ environment: env, client: cloudflareAccess });
  }
  const written = await writeResolvedCloudflareAppConfigs({
    repoRoot,
    environment: env,
    configs,
    resourceState,
    accessConfig: access,
    operatorConfig,
    appIds,
    sourceGitSha:source.gitSha,
  });
  const deployments = [];
  for (const appId of appIds) {
    const configPath = resolve(repoRoot, written[appId]);
    const resolved = parseJsonc(await readFile(configPath, "utf8"), configPath);
    if (d1BindingsFromConfig(resolved).length > 0) {
      if (typeof client.migrateD1 !== "function") throw new TypeError("Cloudflare app deployment client must migrate D1 before deploy");
      await client.migrateD1({ repoRoot, resolvedConfig:resolved, dryRun });
    }
    console.log(`${dryRun ? "WORKER DRY" : "WORKER DEPLOY"} ${appId} -> ${resolved.name}`);
    await client.deploy({ appId, configPath, dryRun, resolvedConfig: resolved });
    const route = (resolved.routes ?? []).find((item) => item.custom_domain === true);
    deployments.push(Object.freeze({ appId, workerName: resolved.name, domain: route?.pattern ?? null }));
  }
  if(!dryRun){
    const statusDomain=environmentHosts(loadCloudflareHostsSync(),env).status;
    for(const deployment of deployments){
      const url=deployment.appId==="status-page"
        ?`https://${statusDomain}/healthz`
        :`https://${statusDomain}/healthz?service=admin-dashboard`;
      // Public status can inspect Access-protected Admin through its
      // existing service binding. Only the deployer polls this route.
      await acceptCloudflareAppRevision({
        client,appId:deployment.appId,url,expectedSha:source.gitSha,
      });
    }
  }
  const evidence = Object.freeze({
    contract: CLOUDFLARE_APP_DEPLOYMENT_VERSION,
    environment: env,
    sourceGitSha: source.gitSha,
    sourceTreeClean: source.workingTreeClean,
    dryRun,
    selectedApp: app,
    recordedAt: new Date().toISOString(),
    access: access ? Object.freeze({
      contract: access.contract,
      domain: access.domain,
      teamDomain: access.teamDomain,
      audience: access.audience,
      appId: access.appId,
      policyCount: access.policyCount,
      allowPolicyCount: access.allowPolicyCount,
    }) : null,
    deployments: Object.freeze(deployments),
  });
  const evidencePath = resolve(repoRoot, ".fibre", "cloudflare", env, "apps-deployment.json");
  await mkdir(dirname(evidencePath), { recursive: true });
  await writeFile(evidencePath, `${JSON.stringify(evidence, null, 2)}\n`, { mode: 0o600 });
  return Object.freeze({ evidence, evidencePath, wranglerConfigs: written });
}

function parseArgs(argv) {
  let environment = null;
  let file = null;
  let app = null;
  let dryRun = false;
  for (let index = 0; index < argv.length; index += 1) {
    if (argv[index] === "--env") environment = argv[++index] ?? null;
    else if (argv[index] === "--file") file = argv[++index] ?? null;
    else if (argv[index] === "--app") app = argv[++index] ?? null;
    else if (argv[index] === "--dry-run") dryRun = true;
    else throw new TypeError(`unsupported argument ${argv[index]}`);
  }
  if (!environment) throw new TypeError("--env <staging|production> is required");
  if (!file) throw new TypeError("--file <operator-config-file> is required");
  if (app !== null) selectedCloudflareApps(app);
  return Object.freeze({ environment, file, app, dryRun });
}

async function main(argv) {
  const parsed = parseArgs(argv);
  const repoRoot = repoRootFrom(import.meta.url);
  const operatorConfig = parseOperatorEnv(await readFile(resolve(repoRoot, parsed.file), "utf8"));
  const client = createWranglerAppDeploymentClient({
    cwd: repoRoot,
    accountId: operatorConfig.CLOUDFLARE_ACCOUNT_ID,
    apiToken: operatorConfig.CLOUDFLARE_API_TOKEN,
  });
  const result = await deployCloudflareApps({ repoRoot, environment: parsed.environment, operatorConfig, dryRun: parsed.dryRun, app: parsed.app, client });
  if (result.evidence.access) console.log(`ACCESS ${result.evidence.access.domain} policies=${result.evidence.access.policyCount} allow=${result.evidence.access.allowPolicyCount}`);
  for (const deployment of result.evidence.deployments) console.log(`${parsed.dryRun ? "DRY" : "DEPLOY"} ${deployment.appId} https://${deployment.domain}`);
  console.log(`SOURCE ${shortSha(result.evidence.sourceGitSha)}`);
  console.log(`EVIDENCE ${result.evidencePath}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main(process.argv.slice(2)).catch((error) => {
    const provider = [error?.stderr, error?.stdout]
      .find((value) => typeof value === "string" && value.trim() !== "");
    console.error(provider?.trim() ?? (error instanceof Error ? error.message : String(error)));
    process.exitCode = 1;
  });
}
