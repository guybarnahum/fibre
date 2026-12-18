import { execFile as execFileCallback } from "node:child_process";
import { shortSha } from "../shared/repo-root.mjs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";

import {
  CLOUDFLARE_SERVICE_CONFIGS,
  normalizeCloudflareEnvironment,
  parseJsonc,
  readCloudflareOperatorState,
  readCloudflareRuntimeConfig,
  repoRootFrom,
  resolveWranglerConfig,
  runWrangler,
} from "./cloudflare-operator.mjs";
import { relocateWranglerMain } from "./wrangler-config-paths.mjs";
import {manifestBirthPreflightPlace,runBirthPreflight,runLocalBirthPreflight} from "./birth-preflight.mjs";
import {checkDoHeadroom as sampleDoHeadroom} from "./do-headroom.mjs";
import {readWorldSchemaDigest} from "./world-schema-digest.mjs";
import {
  d1BindingsFromConfig,
  ensureCloudflareD1Migrations,
} from "./cloudflare-d1-migrations.mjs";
import {
  createWranglerDeploymentClient,
  healthBaseUrlForDeployment,
  installWorldSchemaWithRetry,
  retryServiceHealth,
  retryStateHealth,
} from "./deploy-cloudflare.mjs";

const execFile = promisify(execFileCallback);
const SERVICES = Object.freeze(new Set([
  "asset-generator",
  "thread-presentation",
  "world-kernel",
  "birth-center",
  "fibre-identity-authority",
]));
const GIT_SHA_PATTERN = /^[0-9a-f]{40}$/u;

function nonEmpty(name, value) {
  if (typeof value !== "string" || value.trim() === "") throw new TypeError(`${name} must be a non-empty string`);
  return value.trim();
}

export function normalizeService(value) {
  const service = nonEmpty("service", value);
  if (!SERVICES.has(service)) {
    throw new TypeError(`unsupported Cloudflare service ${service}; expected ${[...SERVICES].join(", ")}`);
  }
  return service;
}

export async function resolveCleanGitSha(repoRoot, { execFileImpl = execFile } = {}) {
  const cwd = resolve(nonEmpty("repoRoot", repoRoot));
  const [{ stdout: head }, { stdout: status }] = await Promise.all([
    execFileImpl("git", ["rev-parse", "HEAD"], { cwd, encoding: "utf8" }),
    execFileImpl("git", ["status", "--porcelain", "--untracked-files=all"], { cwd, encoding: "utf8" }),
  ]);
  if (status.trim() !== "") {
    throw new Error("Cloud service deployment requires a clean Git working tree");
  }
  const gitSha = head.trim().toLowerCase();
  if (!GIT_SHA_PATTERN.test(gitSha)) throw new TypeError("Git HEAD must resolve to a full 40-character SHA");
  return gitSha;
}

export function prepareResolvedServiceConfig(config, { environment, service, gitSha, schemaDigest=null } = {}) {
  const env = normalizeCloudflareEnvironment(environment);
  const serviceId = normalizeService(service);
  if (!config || typeof config !== "object" || Array.isArray(config)) throw new TypeError("resolved Wrangler config is required");
  if (!GIT_SHA_PATTERN.test(gitSha ?? "")) throw new TypeError("gitSha must be a full lowercase 40-character SHA");
  const expectedSuffix = env === "production" ? "" : `-${env}`;
  const name = nonEmpty("resolved Wrangler worker name", config.name);
  if (expectedSuffix && !name.endsWith(expectedSuffix)) {
    throw new Error(`resolved Wrangler config ${name} does not target ${env}`);
  }
  const next = structuredClone(config);
  next.vars ??= {};
  next.vars.FIBRE_ACTIVITY_ENV = env;
  next.vars.FIBRE_DEPLOYMENT_GIT_SHA = gitSha;
  if(serviceId==="world-kernel"&&schemaDigest!==null){
    if(!/^[0-9a-f]{64}$/u.test(schemaDigest))
      throw new TypeError("World schema digest must be a SHA-256 fingerprint");
    next.vars.FIBRE_WORLD_SCHEMA_DIGEST=schemaDigest;
  }
  return Object.freeze({ environment: env, serviceId, workerName: name, config: next });
}

export async function resolveCurrentServiceConfig({
  repoRoot,
  environment,
  service,
  readFileImpl = readFile,
  readOperatorState = readCloudflareOperatorState,
  readRuntimeConfig = readCloudflareRuntimeConfig,
} = {}) {
  const env = normalizeCloudflareEnvironment(environment);
  const serviceId = normalizeService(service);
  const root = resolve(nonEmpty("repoRoot", repoRoot));
  const sourceConfigPath = CLOUDFLARE_SERVICE_CONFIGS[serviceId];
  if (!sourceConfigPath) throw new TypeError(`Wrangler source config is missing for ${serviceId}`);
  const [sourceText, resourceState, runtimeConfigByService] = await Promise.all([
    readFileImpl(resolve(root, sourceConfigPath), "utf8"),
    readOperatorState({ repoRoot:root, environment:env }),
    readRuntimeConfig({ repoRoot:root, environment:env }),
  ]);
  return Object.freeze({
    sourceConfigPath,
    config:resolveWranglerConfig(parseJsonc(sourceText, sourceConfigPath), {
      environment:env,
      resourceState,
      runtimeConfig:runtimeConfigByService[serviceId] ?? {},
    }),
  });
}

export async function acceptCloudflareServiceRevision({
  prepared,deploymentOutput,
  client=createWranglerDeploymentClient({}),
}={}){
  const serviceId=prepared.serviceId;
  const expectedSha=prepared.config.vars.FIBRE_DEPLOYMENT_GIT_SHA;
  const baseUrl=healthBaseUrlForDeployment({
    serviceId,resolvedConfig:prepared.config,deploymentOutput,
  });
  const health=await retryServiceHealth({client,serviceId,baseUrl,expectedSha});
  const stateHealth=["world-kernel","fibre-identity-authority","birth-center"].includes(serviceId)
    ?await retryStateHealth({client,serviceId,baseUrl,expectedSha})
    :null;
  return {baseUrl,health,stateHealth};
}

export async function deployCloudflareService({
  repoRoot,
  environment,
  service,
  runner = runWrangler,
  resolveSource = resolveCleanGitSha,
  resolveConfig = resolveCurrentServiceConfig,
  readFileImpl = readFile,
  writeFileImpl = writeFile,
  ensureD1MigrationsImpl = ensureCloudflareD1Migrations,
  acceptServiceRevisionImpl = acceptCloudflareServiceRevision,
  acceptSchemaImpl = null,
  birthPreflight = null,
  localBirthPreflight = runLocalBirthPreflight,
  bootstrapPreflight = false,
  createDeploymentClient = createWranglerDeploymentClient,
  checkDoHeadroom = sampleDoHeadroom,
  getWorldSchemaDigest = readWorldSchemaDigest,
  wait,
  print = console.log,
} = {}) {
  const env = normalizeCloudflareEnvironment(environment);
  const serviceId = normalizeService(service);
  if(bootstrapPreflight&&serviceId!=="birth-center")
    throw new TypeError("--bootstrap-preflight applies only to birth-center");
  const root = resolve(nonEmpty("repoRoot", repoRoot));
  const sourceGitSha = await resolveSource(root);
  const current = await resolveConfig({
    repoRoot:root,
    environment:env,
    service:serviceId,
    readFileImpl,
  });
  const prepared = prepareResolvedServiceConfig(current.config, {
    environment:env,
    service:serviceId,
    gitSha:sourceGitSha,
    schemaDigest:serviceId==="world-kernel"
      ?await getWorldSchemaDigest({repoRoot:root}):null,
  });
  const localBirth=serviceId==="birth-center"
    ?await localBirthPreflight({repoRoot:root,environment:env,bootstrapPreflight}):null;
  const deployConfigPath = resolve(root, ".fibre", "cloudflare", env, "service-deploy", `${serviceId}.jsonc`);
  await mkdir(dirname(deployConfigPath), { recursive:true });
  const deployConfig = structuredClone(prepared.config);
  // GeoNames is a public application username, deployed only for World
  // discovery; other services need no new environment configuration.
  if(serviceId==="world-kernel"&&process.env.GEONAMES_USERNAME?.trim()){
    deployConfig.vars.GEONAMES_USERNAME=process.env.GEONAMES_USERNAME.trim();
  }
  // Attach the standalone Library Worker service binding (ADR-0042) to World
  // automatically whenever the Library has been deployed to this environment.
  if(serviceId==="world-kernel"){
    try{
      const libEvidence=JSON.parse(await readFileImpl(resolve(root,".fibre","cloudflare",env,"library-deployment.json"),"utf8"));
      if(typeof libEvidence?.workerName==="string"&&libEvidence.workerName.trim()){
        const services=Array.isArray(deployConfig.services)?[...deployConfig.services]:[];
        if(!services.some(item=>item?.binding==="LIBRARY")){
          services.push({binding:"LIBRARY",service:libEvidence.workerName.trim()});
          deployConfig.services=services;
        }
      }
    }catch{}
    try{
      const econEvidence=JSON.parse(await readFileImpl(resolve(root,".fibre","cloudflare",env,"economy-deployment.json"),"utf8"));
      const services=[...(deployConfig.services??[])];
      for(const [svcKey,bindingName] of [["work-market","WORK_MARKET"],["banking","BANKING"]]){
        const workerName=econEvidence?.services?.[svcKey]?.workerName;
        if(typeof workerName==="string"&&workerName.trim()&&!services.some(s=>s.binding===bindingName)){
          services.push({binding:bindingName,service:workerName.trim()});
        }
      }
      deployConfig.services=services;
    }catch{}
  }
  if(serviceId==="thread-presentation"){
    try{
      const econEvidence=JSON.parse(await readFileImpl(resolve(root,".fibre","cloudflare",env,"economy-deployment.json"),"utf8"));
      const workerName=econEvidence?.services?.["work-market"]?.workerName;
      if(typeof workerName==="string"&&workerName.trim()){
        const services=[...(deployConfig.services??[])];
        if(!services.some(s=>s.binding==="WORK_MARKET")){
          services.push({binding:"WORK_MARKET",service:workerName.trim()});
          deployConfig.services=services;
        }
      }
    }catch{}
  }
  relocateWranglerMain(deployConfig, {
    repoRoot:root,
    sourceConfigPath:current.sourceConfigPath,
    generatedConfigPath:deployConfigPath,
  });
  await writeFileImpl(deployConfigPath, `${JSON.stringify(deployConfig, null, 2)}\n`, { mode:0o600 });
  if(serviceId==="world-kernel"||serviceId==="birth-center")
    await checkDoHeadroom({log:print});
  await ensureD1MigrationsImpl({
    repoRoot:root,
    databases:d1BindingsFromConfig(deployConfig),
    runner,
    print,
  });
  print(`WORKER DEPLOY ${serviceId} -> ${prepared.workerName}`);
  const ownsDurableObjects=(prepared.config.durable_objects?.bindings??[])
    .some(binding=>!binding.script_name);
  const result = await runner([
    "deploy",
    "--config", deployConfigPath,
    ...(ownsDurableObjects?["--durable-objects-code-update-mode","immediate"]:[]),
    "--experimental-provision=false",
    "--experimental-auto-create=false",
  ], { cwd: root });
  const stdout = result.stdout ?? "";
  const stderr = result.stderr ?? "";
  const deploymentOutput=`${stdout}\n${stderr}`;
  // The World revision declines health checks until its schema stamp
  // matches; install explicitly before health acceptance for this service.
  let preinstalledWorldSchema=null;
  if(serviceId==="world-kernel"&&acceptSchemaImpl===null){
    const client=createDeploymentClient({cwd:root});
    const baseUrl=healthBaseUrlForDeployment({
      serviceId,resolvedConfig:prepared.config,deploymentOutput,
    });
    preinstalledWorldSchema=await installWorldSchemaWithRetry({
      client,serviceId,baseUrl,
      expectedSha:prepared.config.vars.FIBRE_DEPLOYMENT_GIT_SHA,
      wait,log:print,
    });
  }
  const serviceRevision=await acceptServiceRevisionImpl({
    prepared,deploymentOutput,
  });
  const expectedSha=prepared.config.vars.FIBRE_DEPLOYMENT_GIT_SHA;
  const schemaAcceptance=["world-kernel","fibre-identity-authority","birth-center"].includes(serviceId)
    ?preinstalledWorldSchema??await (acceptSchemaImpl??(async()=>{
      const client=createDeploymentClient({cwd:root});
      if(serviceId==="birth-center"){
        const migration=await client.migrateBirthCenter({
          baseUrl:serviceRevision.baseUrl,expectedSha,
        });
        const runtimeAcceptance=await client.checkBirthCenterRuntime({
          baseUrl:serviceRevision.baseUrl,
        });
        return {migration,runtimeAcceptance};
      }
      return client.migrateWorldOrFid({
        serviceId,baseUrl:serviceRevision.baseUrl,expectedSha,
      });
    }))({prepared,serviceRevision})
    :null;
  if(schemaAcceptance!==null&&preinstalledWorldSchema===null)print("STATE SCHEMA INSTALLED "+serviceId);
  if(serviceId==="birth-center"&&birthPreflight!==null){
    try{await birthPreflight({baseUrl:serviceRevision.baseUrl,expectedSha,probeSchemas:localBirth?.probed!==false});}
    catch(error){throw new Error("BIRTH POST-DEPLOY PREFLIGHT failed; NEW VERSION IS SERVING: "+
      String(error?.message??error),{cause:error});}
  }
  return Object.freeze({
    environment: env,
    serviceId,
    workerName: prepared.workerName,
    sourceGitSha,
    configPath: deployConfigPath,
    stdout,
    stderr,
    serviceRevision,
    schemaAcceptance,
  });
}

function parseArgs(argv) {
  let environment = null;
  let service = null,bootstrapPreflight=false;
  for (let index = 0; index < argv.length; index += 1) {
    if (argv[index] === "--env") environment = argv[++index] ?? null;
    else if (argv[index] === "--service") service = argv[++index] ?? null;
    else if(argv[index]==="--bootstrap-preflight")bootstrapPreflight=true;
    else throw new TypeError(`unsupported argument ${argv[index]}`);
  }
  if (!environment) throw new TypeError("--env <staging|production> is required");
  if (!service) throw new TypeError("--service <service-id> is required");
  if(bootstrapPreflight&&service!=="birth-center")
    throw new TypeError("--bootstrap-preflight applies only to birth-center");
  return { environment, service,bootstrapPreflight };
}

async function main(argv) {
  const { environment, service,bootstrapPreflight } = parseArgs(argv);
  const repoRoot = repoRootFrom(import.meta.url);
  const result = await deployCloudflareService({
    repoRoot,environment,service,bootstrapPreflight,
    birthPreflight:service==="birth-center"
      ?async ({baseUrl,expectedSha,probeSchemas})=>runBirthPreflight({
        baseUrl,expectedSha,probeSchemas,
        place:await manifestBirthPreflightPlace(repoRoot),
        privateToken:process.env.FIBRE_PRIVATE_TOKEN,
      }):null,
  });
  console.log(`Cloudflare service deployed: ${result.serviceId} -> ${result.workerName}`);
  console.log(`SOURCE  ${shortSha(result.sourceGitSha)}`);
  const output = `${result.stdout}\n${result.stderr}`.trim();
  if (output) console.log(output);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main(process.argv.slice(2)).catch((error) => {
    const provider = [error?.stderr, error?.stdout]
      .find((value) => typeof value === "string" && value.trim() !== "");
    console.error(provider?.trim() ?? (error instanceof Error ? error.message : String(error)));
    process.exitCode = 1;
  });
}
