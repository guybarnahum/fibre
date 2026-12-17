import { execFile as execFileCallback } from "node:child_process";
import { shortSha } from "../shared/repo-root.mjs";
import { birthDeployment,birthRequest } from "../genesis/birth-remote.mjs";
import {manifestBirthPreflightPlace,runBirthPreflight} from "./birth-preflight.mjs";
import { mkdir, writeFile } from "node:fs/promises";
import { basename, dirname, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";

import {
  createWranglerDeploymentClient,
  deployCloudflareStack,
  runCommand,
} from "./deploy-cloudflare.mjs";
import {
  createWranglerProvisionClient,
  provisionCloudflareResources,
} from "./provision-cloudflare.mjs";
import { repoRootFrom } from "./cloudflare-operator.mjs";

const execFile = promisify(execFileCallback);
export const CLOUDFLARE_DEPLOYMENT_EVIDENCE_VERSION = "fibre-cloudflare-deployment-evidence-v1";
const GIT_SHA_PATTERN = /^[0-9a-f]{40}$/u;
const ANSI_ESCAPE_PATTERN = /\u001b\[[0-9;]*m/gu;

function nonEmpty(name, value) {
  if (typeof value !== "string" || value.trim() === "") throw new TypeError(`${name} must be a non-empty string`);
  return value.trim();
}

function gitSha(value) {
  const normalized = nonEmpty("Git SHA", value).toLowerCase();
  if (!GIT_SHA_PATTERN.test(normalized)) throw new TypeError("Git SHA must be a full 40-character hexadecimal commit SHA");
  return normalized;
}

function deploymentService(error) {
  const args = Array.isArray(error?.args) ? error.args : [];
  const configIndex = args.indexOf("--config");
  if (configIndex < 0 || typeof args[configIndex + 1] !== "string") return null;
  const name = basename(args[configIndex + 1], ".jsonc").trim();
  return name || null;
}

function deploymentProviderDetail(error) {
  const raw = [error?.stderr, error?.stdout]
    .filter((value) => typeof value === "string" && value.trim() !== "")
    .join("\n")
    .replace(ANSI_ESCAPE_PATTERN, "");
  if (!raw.trim()) return null;
  const lines = raw
    .split(/\r?\n/u)
    .map((line) => line.trim())
    .filter(Boolean)
    .filter((line) => !/^⛅️?\s*wrangler\b/iu.test(line))
    .filter((line) => !/^─+$/u.test(line))
    .filter((line) => !/^If you think this is a bug/iu.test(line))
    .filter((line) => !/github\.com\/cloudflare\/workers-sdk\/issues/iu.test(line))
    .filter((line) => !/^🪵?\s*Logs were written to/iu.test(line));
  return lines.length > 0 ? lines.join("\n") : null;
}

function deploymentErrorDetail(error) {
  const details = [];
  const seen = new Set();
  let current = error;
  while (current !== null && current !== undefined && !seen.has(current)) {
    if ((typeof current === "object" || typeof current === "function")) seen.add(current);
    const detail = deploymentProviderDetail(current)
      ?? (current instanceof Error ? current.message : String(current));
    if (typeof detail === "string" && detail.trim() !== "" && details.at(-1) !== detail.trim()) {
      details.push(detail.trim());
    }
    current = current?.cause ?? null;
  }
  return details.join("\nCaused by: ");
}

export function formatCloudflareDeploymentFailure(error, { environment } = {}) {
  const env = typeof environment === "string" && environment.trim() !== ""
    ? environment.trim()
    : "requested environment";
  const serviceId = deploymentService(error);
  const detail = deploymentErrorDetail(error);
  const target = serviceId ? ` while deploying ${serviceId}` : "";
  return `Cloudflare deployment failed for ${env}${target}.\n${detail}\nRetry: npm run cloud:deploy -- --env ${env}`;
}

export async function resolveCleanGitDeploymentSource(repoRoot) {
  const cwd = resolve(nonEmpty("repoRoot", repoRoot));
  const [{ stdout: head }, { stdout: status }] = await Promise.all([
    execFile("git", ["rev-parse", "HEAD"], { cwd, encoding: "utf8" }),
    execFile("git", ["status", "--porcelain", "--untracked-files=all"], { cwd, encoding: "utf8" }),
  ]);
  if (status.trim() !== "") {
    throw new Error("Cloud deployment requires a clean Git working tree so the deployed source is exactly attributable to one commit");
  }
  return Object.freeze({ gitSha: gitSha(head.trim()), workingTreeClean: true });
}

export function createCloudflareDeploymentEvidence({
  environment,
  source,
  deployment,
  recordedAt = new Date().toISOString(),
} = {}) {
  if (!source || source.workingTreeClean !== true) throw new TypeError("deployment source must prove a clean working tree");
  if (!deployment || typeof deployment !== "object" || Array.isArray(deployment)) throw new TypeError("deployment result is required");
  if (deployment.environment !== environment) throw new TypeError("deployment result environment mismatch");
  const sourceGitSha = gitSha(source.gitSha);
  return Object.freeze({
    contract: CLOUDFLARE_DEPLOYMENT_EVIDENCE_VERSION,
    environment,
    sourceGitSha,
    sourceTreeClean: true,
    recordedAt,
    deployments: structuredClone(deployment.deployments ?? []),
    acceptance: structuredClone(deployment.acceptance ?? null),
    viewer: structuredClone(deployment.viewer ?? null),
    externalViewerOrigin: deployment.externalViewerOrigin ?? null,
  });
}

export async function writeCloudflareDeploymentEvidence({ repoRoot, environment, evidence } = {}) {
  const path = resolve(repoRoot, ".fibre", "cloudflare", environment, "deployment.json");
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, `${JSON.stringify(evidence, null, 2)}\n`, { mode: 0o600 });
  return path;
}

export async function deployCloudflareStackWithEvidence({
  repoRoot,
  environment,
  sourceResolver = resolveCleanGitDeploymentSource,
  deploy = deployCloudflareStack,
  writeEvidence = writeCloudflareDeploymentEvidence,
  now = () => new Date().toISOString(),
  ...deploymentOptions
} = {}) {
  const source = await sourceResolver(repoRoot);
  const providedProvision = deploymentOptions.provision;
  const options = providedProvision === undefined
    ? deploymentOptions
    : {
        ...deploymentOptions,
        provision: () => providedProvision({ sourceGitSha: source.gitSha }),
      };
  const deployment = await deploy({ repoRoot, environment, ...options });
  const evidence = createCloudflareDeploymentEvidence({
    environment,
    source,
    deployment,
    recordedAt: now(),
  });
  const evidencePath = await writeEvidence({ repoRoot, environment, evidence });
  return Object.freeze({ source, deployment, evidence, evidencePath });
}

function parseArgs(argv) {
  let environment = null,bootstrapPreflight=false;
  for (let index = 0; index < argv.length; index += 1) {
    if (argv[index] === "--env") environment = argv[++index] ?? null;
    else if(argv[index]==="--bootstrap-preflight")bootstrapPreflight=true;
    else throw new TypeError(`unsupported argument ${argv[index]}`);
  }
  if (!environment) throw new TypeError("--env <staging|production> is required");
  return { environment,bootstrapPreflight };
}

// Read-only, best-effort deployment warning. Never block deployment because
// the previous Birth Center is unavailable or a status page is unreadable.
export async function warnActiveBirthsBeforeDeploy(environment,{
  deployment=birthDeployment,request=birthRequest,log=console.warn,
}={}){
  try{
    const remote=deployment(environment),active=[],seen=new Set();
    let cursor=null;
    for(let page=0;page<50;page++){
      const query=new URLSearchParams({limit:"40"});
      if(cursor)query.set("after",cursor);
      const data=await request(remote,"/births?"+query,{timeoutMs:10_000});
      for(const birth of data.births??[]){
        if(["developing","publishing"].includes(birth.stage)&&!seen.has(birth.requestId)){
          seen.add(birth.requestId);
          active.push(birth.stage+" "+birth.requestId);
        }
      }
      cursor=data.nextCursor??null;
      if(cursor===null)break;
      if(page===49)log("BIRTH DEPLOY WARNING: active-birth scan truncated at 50 pages");
    }
    if(active.length)log("BIRTH DEPLOY WARNING: "+active.length+
      " developing/publishing births may cross a model or World contract revision:\n"+
      active.map(v=>"  "+v).join("\n"));
    return active;
  }catch(error){
    log("BIRTH DEPLOY WARNING: unable to check in-flight births: "+
      String(error?.message??error).slice(0,200));
    return [];
  }
}

async function main() {
  const { environment,bootstrapPreflight } = parseArgs(process.argv.slice(2));
  const repoRoot = repoRootFrom(import.meta.url);
  await warnActiveBirthsBeforeDeploy(environment);
  const client = createWranglerDeploymentClient({ cwd: repoRoot });
  const result = await deployCloudflareStackWithEvidence({
    repoRoot,
    environment,
    bootstrapPreflight,
    client,
    birthPreflight:async ({baseUrl,expectedSha,probeSchemas})=>runBirthPreflight({
      baseUrl,expectedSha,probeSchemas,
      place:await manifestBirthPreflightPlace(repoRoot),
      privateToken:process.env.FIBRE_PRIVATE_TOKEN,
    }),
    validateRepository: () => runCommand("npm", ["run", "validate"], { cwd: repoRoot }),
    provision: ({ sourceGitSha } = {}) => provisionCloudflareResources({
      repoRoot,
      environment,
      client: createWranglerProvisionClient({ cwd: repoRoot }),
      sourceGitSha,
    }),
  });
  console.log(`Cloudflare deployment accepted: ${result.deployment.environment}`);
  console.log(`SOURCE  ${shortSha(result.source.gitSha)}`);
  for (const item of result.deployment.deployments) console.log(`HEALTH  ${item.serviceId} ${item.baseUrl}`);
  console.log(`VIEWER  ${result.deployment.externalViewerOrigin}`);
  console.log(`EVIDENCE ${result.evidencePath}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const { environment } = parseArgs(process.argv.slice(2));
  main().catch((error) => {
    console.error(formatCloudflareDeploymentFailure(error, { environment }));
    process.exitCode = 1;
  });
}
