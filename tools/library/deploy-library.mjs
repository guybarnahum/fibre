// Deploy the standalone Fibre Library Cloudflare Worker (ADR-0042 Slice L-1):
// provisions D1 catalog (fibre-library-catalog-<env>), applies D1 migration
// 0001_library_catalog.sql, provisions R2 bucket (fibre-library-objects-<env>),
// configures FIBRE_PRIVATE_TOKEN, deploys fibre-library-<env>, and verifies /health.
// Zero media content in Git.
//
//   npm run library:deploy -- --env staging --file .env
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { pathToFileURL } from "node:url";

import {
  environmentResourceName,
  isProviderNotFound,
  normalizeCloudflareEnvironment,
  parseJsonc,
  parseOperatorEnv,
  repoRootFrom,
  runWrangler,
} from "../deployment/cloudflare-operator.mjs";
import { ensureCloudflareD1Migrations } from "../deployment/cloudflare-d1-migrations.mjs";
import { resolveCleanGitDeploymentSource } from "../deployment/deploy-cloudflare-evidence.mjs";
import { extractHttpUrls } from "../deployment/deploy-cloudflare.mjs";
import { relocateWranglerMain } from "../deployment/wrangler-config-paths.mjs";
import { shortSha } from "../shared/repo-root.mjs";

const USAGE = "usage: library:deploy -- --env <staging|production> [--file .env]";
const TEMPLATE_PATH = "infra/deployments/library/cloudflare/wrangler.jsonc";

function parseArgs(argv) {
  const opts = { env: null, file: null };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--env") opts.env = argv[++i];
    else if (arg.startsWith("--env=")) opts.env = arg.slice(6);
    else if (arg === "--file") opts.file = argv[++i];
    else if (arg.startsWith("--file=")) opts.file = arg.slice(7);
    else throw new TypeError(USAGE);
  }
  if (!opts.env) throw new TypeError(USAGE);
  return { environment: normalizeCloudflareEnvironment(opts.env), file: opts.file };
}

function d1Id(db) {
  return db?.uuid ?? db?.id ?? db?.database_id ?? null;
}

async function ensureD1(name, { cwd, env }) {
  const list = async () => JSON.parse((await runWrangler(["d1", "list", "--json"], { cwd, env })).stdout);
  let match = (await list()).find((d) => d.name === name);
  if (!match) {
    console.log(`D1 CREATE ${name}`);
    await runWrangler(["d1", "create", name], { cwd, env });
    match = (await list()).find((d) => d.name === name);
  }
  const id = d1Id(match);
  if (!id) throw new Error(`could not resolve D1 database_id for ${name}`);
  return { name, id };
}

async function ensureR2(name, { cwd, env }) {
  try {
    await runWrangler(["r2", "bucket", "info", name, "--json"], { cwd, env });
    console.log(`R2 READY  ${name}`);
  } catch (error) {
    if (!isProviderNotFound(error)) throw error;
    console.log(`R2 CREATE ${name}`);
    await runWrangler(["r2", "bucket", "create", name], { cwd, env });
  }
  return { name };
}

async function main(argv) {
  const { environment, file } = parseArgs(argv);
  const repoRoot = repoRootFrom(import.meta.url);
  const fileVars = file ? parseOperatorEnv(await readFile(resolve(repoRoot, file), "utf8")) : {};
  const env = { ...process.env, ...fileVars };

  const privateToken = String(env.FIBRE_PRIVATE_TOKEN ?? "").trim();
  if (!privateToken) throw new Error("FIBRE_PRIVATE_TOKEN is required (pass --file .env)");

  const source = await resolveCleanGitDeploymentSource(repoRoot);
  const template = parseJsonc(await readFile(resolve(repoRoot, TEMPLATE_PATH), "utf8"), TEMPLATE_PATH);
  const workerName = environmentResourceName(template.name, environment);
  const d1Name = environmentResourceName("fibre-library-catalog", environment);
  const r2Name = environmentResourceName("fibre-library-objects", environment);

  const d1 = await ensureD1(d1Name, { cwd: repoRoot, env });
  await ensureCloudflareD1Migrations({
    repoRoot,
    databases: [{ binding: "LIBRARY_CATALOG", name: d1.name, id: d1.id }],
    runner: (args, opts) => runWrangler(args, { ...opts, env }),
    print: console.log,
  });
  await ensureR2(r2Name, { cwd: repoRoot, env });

  const resolvedConfig = {
    ...structuredClone(template),
    name: workerName,
    vars: {
      ...(template.vars ?? {}),
      FIBRE_ENVIRONMENT: environment,
      FIBRE_DEPLOYMENT_GIT_SHA: source.gitSha,
    },
    d1_databases: [{ binding: "LIBRARY_CATALOG", database_name: d1.name, database_id: d1.id }],
    r2_buckets: [{ binding: "LIBRARY_OBJECTS", bucket_name: r2Name }],
  };
  delete resolvedConfig.secrets;

  const configPath = resolve(repoRoot, ".fibre", "cloudflare", environment, "wrangler", "library.jsonc");
  await mkdir(dirname(configPath), { recursive: true });
  relocateWranglerMain(resolvedConfig, {
    repoRoot,
    sourceConfigPath: TEMPLATE_PATH,
    generatedConfigPath: configPath,
  });
  await writeFile(configPath, `${JSON.stringify(resolvedConfig, null, 2)}\n`, "utf8");

  console.log(`WORKER DEPLOY library -> ${workerName}`);
  const deployed = await runWrangler(["deploy", "--config", configPath], { cwd: repoRoot, env });
  const workerUrl = extractHttpUrls(`${deployed.stdout}\n${deployed.stderr}`).find((u) => {
    try { return new URL(u).hostname.endsWith(".workers.dev"); } catch { return false; }
  });
  if (!workerUrl) throw new Error("library deploy did not return a workers.dev URL");

  console.log(`SECRET PUT FIBRE_PRIVATE_TOKEN -> ${workerName}`);
  await runWrangler(["secret", "put", "FIBRE_PRIVATE_TOKEN", "--config", configPath], {
    cwd: repoRoot,
    env,
    input: `${privateToken}\n`,
  });

  const healthRes = await fetch(`${workerUrl.replace(/\/+$/u, "")}/health`, {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(15_000),
  });
  if (!healthRes.ok) throw new Error(`library /health returned HTTP ${healthRes.status}`);
  const health = await healthRes.json().catch(() => null);
  if (health?.ok !== true || health?.service !== "library") {
    throw new Error(`unexpected library /health payload: ${JSON.stringify(health)}`);
  }

  const evidencePath = resolve(repoRoot, ".fibre", "cloudflare", environment, "library-deployment.json");
  const evidence = {
    contract: "fibre-library-deployment-v0.1",
    environment,
    workerName,
    workerUrl: workerUrl.replace(/\/+$/u, ""),
    d1DatabaseName: d1.name,
    d1DatabaseId: d1.id,
    r2BucketName: r2Name,
    gitSha: source.gitSha,
    deployedAt: new Date().toISOString(),
    health,
  };
  await writeFile(evidencePath, `${JSON.stringify(evidence, null, 2)}\n`, "utf8");
  console.log(`DEPLOY library ${evidence.workerUrl} (works=${health.works}, editions=${health.editions})`);
  console.log(`SOURCE ${shortSha(source.gitSha)}`);
  console.log(`EVIDENCE ${evidencePath}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch((error) => {
    process.stderr.write(`Library deploy failed: ${error?.message ?? error}\n`);
    process.exitCode = 1;
  });
}
