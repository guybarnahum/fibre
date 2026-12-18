import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import {
  deployCloudflareService,
  normalizeService,
  prepareResolvedServiceConfig,
} from "./deploy-cloudflare-service.mjs";

const SHA = "a".repeat(40);

function resolvedConfig(name = "fibre-world-kernel-staging") {
  return {
    name,
    main: "../../../../infra/deployments/world-kernel/cloudflare/worker.mjs",
    vars: {
      FIBRE_DEPLOYMENT_ENV: "cloudflare",
      FIBRE_DEPLOYMENT_GIT_SHA: "b".repeat(40),
    },
    d1_databases: [{ binding: "ACTIVITY_LOG", database_name: "fibre-activity-log-staging", database_id: "db-1" }],
  };
}

test("Cloudflare service deploy accepts only managed Fibre services", () => {
  assert.equal(normalizeService("world-kernel"), "world-kernel");
  assert.equal(normalizeService("fibre-identity-authority"), "fibre-identity-authority");
  assert.throws(() => normalizeService("admin-dashboard"), /unsupported Cloudflare service/);
});

test("service deploy preserves resolved bindings and stamps the exact source SHA", () => {
  const original = resolvedConfig();
  const prepared = prepareResolvedServiceConfig(original, {
    environment: "staging",
    service: "world-kernel",
    gitSha: SHA,
  });
  assert.equal(prepared.workerName, "fibre-world-kernel-staging");
  assert.equal(prepared.config.vars.FIBRE_ACTIVITY_ENV, "staging");
  assert.equal(prepared.config.vars.FIBRE_DEPLOYMENT_GIT_SHA, SHA);
  assert.equal(prepared.config.d1_databases[0].database_name, "fibre-activity-log-staging");
  assert.equal(original.vars.FIBRE_DEPLOYMENT_GIT_SHA, "b".repeat(40));
  assert.throws(() => prepareResolvedServiceConfig(resolvedConfig("fibre-world-kernel"), {
    environment: "staging",
    service: "world-kernel",
    gitSha: SHA,
  }), /does not target staging/);
});

test("service deploy re-resolves current source config without provisioning", async () => {
  const repoRoot = mkdtempSync(join(tmpdir(), "fibre-service-deploy-"));
  const calls = [];
  const writes = [];

  try {
    const result = await deployCloudflareService({
      repoRoot,
      environment: "staging",
      service: "world-kernel",
      async getWorldSchemaDigest(){return "d".repeat(64);},
      async checkDoHeadroom(){calls.push(["do-headroom"]);},
      async resolveSource() { return SHA; },
      async resolveConfig() {
        calls.push(["resolve-current"]);
        const config = resolvedConfig();
        config.migrations = [{ tag:"new-do", new_sqlite_classes:["NewDurableObject"] }];
        config.durable_objects={bindings:[{name:"WORLD_STATE",class_name:"FibreWorldDurableObject"}]};
        return {
          sourceConfigPath:"infra/deployments/world-kernel/cloudflare/wrangler.jsonc",
          config,
        };
      },
      async writeFileImpl(path, content) {
        writes.push([path, JSON.parse(content)]);
      },
      async ensureD1MigrationsImpl({ databases }) {
        calls.push(["migrate", databases]);
      },
      async acceptServiceRevisionImpl(){ calls.push(["service-revision"]); return {baseUrl:"https://world.example"}; },
      async acceptSchemaImpl(){
        calls.push(["world-schema"]);
        return {ok:true};
      },
      print:()=>{},
      async runner(args, options) {
        calls.push(["wrangler", args, options]);
        return { stdout: "deployed", stderr: "" };
      },
    });

    assert.equal(result.sourceGitSha, SHA);
    assert.equal(result.workerName, "fibre-world-kernel-staging");
    assert.deepEqual(calls[0], ["resolve-current"]);
    assert.equal(writes.length, 1);
    assert.deepEqual(writes[0][1].migrations, [{ tag:"new-do", new_sqlite_classes:["NewDurableObject"] }]);
    assert.equal(writes[0][1].vars.FIBRE_ACTIVITY_ENV, "staging");
    assert.equal(writes[0][1].vars.FIBRE_DEPLOYMENT_GIT_SHA, SHA);
    assert.equal(writes[0][1].vars.FIBRE_WORLD_SCHEMA_DIGEST,"d".repeat(64),
      "deployment did not carry the schema fingerprint");
    const migrateIndex = calls.findIndex((entry) => entry[0] === "migrate");
    const wranglerIndex = calls.findIndex((entry) => entry[0] === "wrangler");
    const worldIndex=calls.findIndex(entry=>entry[0]==="world-schema");
    assert.ok(worldIndex>wranglerIndex,"World schema installation must follow deployment");
    assert.ok(migrateIndex >= 0 && migrateIndex < wranglerIndex, "D1 migrations must complete before Worker deploy");
    assert.deepEqual(calls[migrateIndex][1], [{ binding:"ACTIVITY_LOG", name:"fibre-activity-log-staging" }]);
    const wrangler = calls[wranglerIndex];
    assert.deepEqual(wrangler[1].slice(0, 1), ["deploy"]);
    assert.ok(wrangler[1].includes("--experimental-provision=false"));
    assert.ok(wrangler[1].includes("--experimental-auto-create=false"));
    assert.equal(wrangler[1][wrangler[1].indexOf("--durable-objects-code-update-mode")+1],
      "immediate","World deployment must activate the new Durable Object code");
  } finally {
    rmSync(repoRoot, { recursive: true, force: true });
  }
});


test("targeted Birth Center deploy runs state migration and runtime acceptance after Worker deploy", async () => {
  const repoRoot = mkdtempSync(join(tmpdir(), "fibre-birth-service-deploy-"));
  const calls = [];

  try {
    const birthConfig = resolvedConfig("fibre-birth-center-staging");
    birthConfig.main = "../../../../infra/deployments/birth-center/cloudflare/worker.mjs";
    birthConfig.d1_databases = [];

    const result = await deployCloudflareService({
      repoRoot,
      environment:"staging",
      service:"birth-center",
      async getWorldSchemaDigest(){return "d".repeat(64);},
      async checkDoHeadroom(){calls.push(["do-headroom"]);},
      async resolveSource() { return SHA; },
      async resolveConfig() {
        return {
          sourceConfigPath:"infra/deployments/birth-center/cloudflare/wrangler.jsonc",
          config:birthConfig,
        };
      },
      async writeFileImpl() {},
      async localBirthPreflight(){calls.push("local-preflight");},
      async ensureD1MigrationsImpl() { calls.push("d1"); },
      async runner(args) {
        calls.push(`wrangler:${args[0]}`);
        return { stdout:"Published https://fibre-birth-center-staging.account.workers.dev", stderr:"" };
      },
      async acceptServiceRevisionImpl(){ calls.push("service-revision"); return {baseUrl:"https://birth.example"}; },
      async acceptSchemaImpl(){
        calls.push("birth-migrate-and-accept");
        return {
          migration:{ fromVersion:0, toVersion:2, applied:[1,2] },
          runtimeAcceptance:{ ok:true, status:404 },
        };
      },
      async birthPreflight({baseUrl,expectedSha}){
        assert.equal(baseUrl,"https://birth.example");
        assert.equal(expectedSha,SHA);
        calls.push("birth-preflight");
      },
      print:()=>{},
    });

    assert.deepEqual(calls, ["local-preflight",["do-headroom"],"d1","wrangler:deploy",
      "service-revision","birth-migrate-and-accept","birth-preflight"],
      "Birth Center must check DO write headroom after local rehearsal but before upload");
    assert.equal(result.schemaAcceptance.migration.toVersion, 2);
    assert.equal(result.schemaAcceptance.runtimeAcceptance.status, 404);
  } finally {
    rmSync(repoRoot, { recursive:true, force:true });
  }
});


test("failed local Birth Center rehearsal never uploads a worker",async()=>{
  const repoRoot=mkdtempSync(join(tmpdir(),"fibre-birth-preflight-reject-"));
  let uploads=0;
  try{
    await assert.rejects(deployCloudflareService({
      repoRoot,environment:"staging",service:"birth-center",
      async getWorldSchemaDigest(){return "d".repeat(64);},
      async checkDoHeadroom(){},
      async resolveSource(){return SHA;},
      async resolveConfig(){
        return {sourceConfigPath:"infra/deployments/birth-center/cloudflare/wrangler.jsonc",
          config:resolvedConfig("fibre-birth-center-staging")};
      },
      async localBirthPreflight(){throw new Error("World refused empty raisedLanguages");},
      async runner(){uploads++;throw new Error("Should not upload");},
      print:()=>{},
    }),/World refused empty raisedLanguages/);
    assert.equal(uploads,0,"A failed Birth preflight published the defective Worker");
  }finally{rmSync(repoRoot,{recursive:true,force:true});}
});

test("targeted World deploy shares bounded schema-install retry before health acceptance",async()=>{
  const repoRoot=mkdtempSync(join(tmpdir(),"fibre-world-schema-retry-"));
  const confirmation={ok:true,deploymentGitSha:SHA,installed:true};
  let attempts=0;
  const waits=[];
  try{
    const result=await deployCloudflareService({
      repoRoot,environment:"staging",service:"world-kernel",
      async getWorldSchemaDigest(){return "d".repeat(64);},
      async checkDoHeadroom(){},
      async resolveSource(){return SHA;},
      async resolveConfig(){
        return {
          sourceConfigPath:"infra/deployments/world-kernel/cloudflare/wrangler.jsonc",
          config:resolvedConfig(),
        };
      },
      async writeFileImpl(){},
      async ensureD1MigrationsImpl(){},
      async runner(){return {stdout:"Published https://fibre-world-kernel-staging.account.workers.dev",stderr:""};},
      createDeploymentClient(){
        return {
          async migrateWorldOrFid({serviceId,expectedSha}){
            assert.equal(serviceId,"world-kernel");
            assert.equal(expectedSha,SHA);
            attempts++;
            if(attempts<=2)throw new Error("prior World schema revision");
            return confirmation;
          },
        };
      },
      wait:async ms=>waits.push(ms),
      print:()=>{},
      async acceptServiceRevisionImpl(){
        assert.equal(attempts,3,
          "health acceptance started before World schema installation");
        return {baseUrl:"https://world.example"};
      },
    });
    assert.strictEqual(result.schemaAcceptance,confirmation,
      "targeted deploy lost the confirming World migration payload");
    assert.equal(attempts,3,"targeted deploy did not reuse bounded install retries");
    assert.deepEqual(waits,[1_500,3_000],
      "shared retry lost its existing exponential wait contract");
  }finally{
    rmSync(repoRoot,{recursive:true,force:true});
  }
});

test("world-kernel deploy automatically binds LIBRARY when the standalone Library Worker is deployed for that environment", async () => {
  const repoRoot = mkdtempSync(join(tmpdir(), "fibre-service-deploy-lib-"));
  const writes = [];
  try {
    await deployCloudflareService({
      repoRoot,
      environment: "staging",
      service: "world-kernel",
      async getWorldSchemaDigest() { return "d".repeat(64); },
      async checkDoHeadroom() {},
      async resolveSource() { return SHA; },
      async resolveConfig() {
        return {
          sourceConfigPath: "infra/deployments/world-kernel/cloudflare/wrangler.jsonc",
          config: {
            ...resolvedConfig(),
            services: [{ binding: "THREAD_PRESENTATION", service: "fibre-thread-presentation-staging" }],
          },
        };
      },
      async readFileImpl(path) {
        if (String(path).endsWith("library-deployment.json")) {
          return JSON.stringify({ workerName: "fibre-library-staging" });
        }
        throw Object.assign(new Error("ENOENT"), { code: "ENOENT" });
      },
      async writeFileImpl(path, content) { writes.push([path, JSON.parse(content)]); },
      async ensureD1MigrationsImpl() {},
      async acceptServiceRevisionImpl() { return { baseUrl: "https://world.example" }; },
      async acceptSchemaImpl() { return { ok: true }; },
      print: () => {},
      async runner() { return { stdout: "deployed", stderr: "" }; },
    });

    assert.equal(writes.length, 1);
    assert.deepEqual(writes[0][1].services, [
      { binding: "THREAD_PRESENTATION", service: "fibre-thread-presentation-staging" },
      { binding: "LIBRARY", service: "fibre-library-staging" },
    ]);
  } finally {
    rmSync(repoRoot, { recursive: true, force: true });
  }
});

test("world-kernel deploy automatically binds WORK_MARKET and BANKING when economic services are deployed for that environment", async () => {
  const repoRoot = mkdtempSync(join(tmpdir(), "fibre-service-deploy-econ-"));
  const writes = [];
  try {
    await deployCloudflareService({
      repoRoot,
      environment: "staging",
      service: "world-kernel",
      async getWorldSchemaDigest() { return "d".repeat(64); },
      async checkDoHeadroom() {},
      async resolveSource() { return SHA; },
      async resolveConfig() {
        return {
          sourceConfigPath: "infra/deployments/world-kernel/cloudflare/wrangler.jsonc",
          config: {
            ...resolvedConfig(),
            services: [{ binding: "THREAD_PRESENTATION", service: "fibre-thread-presentation-staging" }],
          },
        };
      },
      async readFileImpl(path) {
        if (String(path).endsWith("economy-deployment.json")) {
          return JSON.stringify({
            services: {
              "work-market": { workerName: "fibre-work-market-staging" },
              banking: { workerName: "fibre-banking-staging" },
            },
          });
        }
        throw Object.assign(new Error("ENOENT"), { code: "ENOENT" });
      },
      async writeFileImpl(path, content) { writes.push([path, JSON.parse(content)]); },
      async ensureD1MigrationsImpl() {},
      async acceptServiceRevisionImpl() { return { baseUrl: "https://world.example" }; },
      async acceptSchemaImpl() { return { ok: true }; },
      print: () => {},
      async runner() { return { stdout: "deployed", stderr: "" }; },
    });

    assert.equal(writes.length, 1);
    assert.deepEqual(writes[0][1].services, [
      { binding: "THREAD_PRESENTATION", service: "fibre-thread-presentation-staging" },
      { binding: "WORK_MARKET", service: "fibre-work-market-staging" },
      { binding: "BANKING", service: "fibre-banking-staging" },
    ]);
  } finally {
    rmSync(repoRoot, { recursive: true, force: true });
  }
});

test("thread-presentation deploy automatically binds WORK_MARKET when economic services are deployed", async () => {
  const repoRoot = mkdtempSync(join(tmpdir(), "fibre-service-deploy-pres-econ-"));
  const writes = [];
  try {
    await deployCloudflareService({
      repoRoot,
      environment: "staging",
      service: "thread-presentation",
      async resolveSource() { return SHA; },
      async resolveConfig() {
        return {
          sourceConfigPath: "infra/deployments/thread-presentation/cloudflare/wrangler.jsonc",
          config: {
            name: "fibre-thread-presentation-staging",
            main: "./encounter-worker.mjs",
            vars: { FIBRE_ENVIRONMENT: "staging" },
            services: [{ binding: "WORLD_KERNEL", service: "fibre-world-kernel-staging" }],
          },
        };
      },
      async readFileImpl(path) {
        if (String(path).endsWith("economy-deployment.json")) {
          return JSON.stringify({ services: { "work-market": { workerName: "fibre-work-market-staging" } } });
        }
        throw Object.assign(new Error("ENOENT"), { code: "ENOENT" });
      },
      async writeFileImpl(path, content) { writes.push([path, JSON.parse(content)]); },
      async ensureD1MigrationsImpl() {},
      async acceptServiceRevisionImpl() { return { baseUrl: "https://api.staging.insidefibre.com" }; },
      print: () => {},
      async runner() { return { stdout: "deployed", stderr: "" }; },
    });

    assert.equal(writes.length, 1);
    assert.deepEqual(writes[0][1].services, [
      { binding: "WORLD_KERNEL", service: "fibre-world-kernel-staging" },
      { binding: "WORK_MARKET", service: "fibre-work-market-staging" },
    ]);
  } finally {
    rmSync(repoRoot, { recursive: true, force: true });
  }
});
