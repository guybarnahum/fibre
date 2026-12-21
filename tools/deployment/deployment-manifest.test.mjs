import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

import {
  FIBRE_DEPLOYMENT_SCHEMA,
  FIBRE_INTEGRATIONS_SCHEMA,
  environmentHosts,
  environmentOrigin,
  environmentOrigins,
  loadCloudflareHostsSync,
  loadDeploymentManifest,
  manifestToolModels,
  mapEnvironmentHost,
  normalizeDeploymentManifest,
  parseDeploymentManifest,
  parseDeploymentYaml,
  parseIntegrationCatalog,
  resolveServiceDeployment,
} from "./deployment-manifest.mjs";
import { adminAccessDomain } from "./cloudflare-access.mjs";
import { cloudflareAppDomain } from "./cloudflare-apps.mjs";
import { visualIdentityReviewUrl } from "#tools/appearance/visual-identity-review.mjs";

const integrationsCatalogUrl = new URL("../../infra/deployments/environments/integrations.yaml", import.meta.url);
const localManifestUrl = new URL("../../infra/deployments/environments/local.yaml", import.meta.url);
const cloudflareManifestUrl = new URL("../../infra/deployments/environments/cloudflare.yaml", import.meta.url);

async function integrationsCatalog() {
  return parseIntegrationCatalog(await readFile(integrationsCatalogUrl, "utf8"));
}

async function localManifestText() {
  return readFile(localManifestUrl, "utf8");
}

test("local deployment YAML merges shared integrations.yaml and selects runtime, InfraDriver and integrations outside Fibre services", async () => {
  const manifest = await loadDeploymentManifest(fileURLToPath(localManifestUrl));
  assert.equal(manifest.schema, FIBRE_DEPLOYMENT_SCHEMA);

  const assetGenerator = resolveServiceDeployment(manifest, "asset-generator");
  assert.equal(assetGenerator.runtime.provider, "cloudflare");
  assert.equal(assetGenerator.infra.driver, "cloudflare-v1");
  assert.equal(assetGenerator.integrations["openai-gpt-image-2-medium-v1"].provider, "openai");
  assert.equal(assetGenerator.integrations["openai-gpt-image-2-medium-v1"].config.model, "gpt-image-2-2026-04-21");

  const worldKernel = resolveServiceDeployment(manifest, "world-kernel");
  assert.equal(worldKernel.runtime.provider, "local-node");
  assert.equal(worldKernel.infra.driver, "local-v1");
  assert.deepEqual(worldKernel.infra.capabilities, ["state", "scheduler"]);
  assert.equal(worldKernel.integrations.dignityGuardian.kind, "ai.reasoning");
  assert.equal(worldKernel.integrations.dignityGuardian.provider, "openai");
});

test("cloudflare environment overlay inherits integrations.yaml defaults and merges environment-specific config", async () => {
  const catalog = await integrationsCatalog();
  assert.equal(catalog.schema, FIBRE_INTEGRATIONS_SCHEMA);

  const manifest = await loadDeploymentManifest(fileURLToPath(cloudflareManifestUrl));
  const worldKernel = resolveServiceDeployment(manifest, "world-kernel");
  assert.equal(worldKernel.integrations.livedNow.provider, "openai");
  assert.equal(worldKernel.integrations.livedNow.config.model, "gpt-5.6-sol");
  assert.equal(worldKernel.integrations.livedNow.config.deferredServiceTier, "flex");
  assert.equal(worldKernel.integrations.livedNow.config.cacheMode, "explicit");
  assert.deepEqual(worldKernel.integrations.livedNow.config.captureDepths, ["gate", "deep"]);
  assert.equal(worldKernel.integrations.livedNow.secrets.apiKey, "OPENAI_API_KEY");

  const birthCenter = resolveServiceDeployment(manifest, "birth-center");
  assert.equal(birthCenter.integrations.creative.config.deferredServiceTier, "flex");
  assert.equal(birthCenter.integrations.creative.config.cacheMode, "explicit");
  assert.equal(birthCenter.integrations.repair.config.deferredServiceTier, "flex");
  assert.equal(birthCenter.integrations.repair.config.cacheMode, "explicit");
});

test("manifest referencing integrations.yaml fails closed if integration catalog is omitted", async () => {
  await assert.rejects(
    async () => parseDeploymentManifest(await localManifestText()),
    /requires integration catalog integrations\.yaml/,
  );
});

test("service deployment fails closed on an unknown integration selection", async () => {
  const value = parseDeploymentYaml(await localManifestText());
  const catalog = await integrationsCatalog();
  value.services["world-kernel"].integrations.dignityGuardian = "missing-integration";
  assert.throws(() => normalizeDeploymentManifest(value, { catalog }), /unknown integration/);
});

test("runtime and InfraDriver selection may diverge cleanly for future clouds such as AWS", async () => {
  const value = parseDeploymentYaml(await localManifestText());
  const catalog = await integrationsCatalog();
  value.infra["future-aws"] = {
    provider: "aws",
    driver: "aws-v1",
    capabilities: ["objects", "queues", "workflows"],
  };
  value.services["asset-generator"].infra = "future-aws";

  const normalized = normalizeDeploymentManifest(value, { catalog });
  const deployment = resolveServiceDeployment(normalized, "asset-generator");
  assert.equal(deployment.runtime.provider, "cloudflare");
  assert.equal(deployment.infra.provider, "aws");
  assert.equal(deployment.infra.driver, "aws-v1");
});

test("deployment YAML parser rejects indentation and duplicate keys", () => {
  assert.throws(() => parseDeploymentYaml("schema: fibre-deployment\n environment: local\n"), /two-space indentation/);
  assert.throws(() => parseDeploymentYaml("schema: fibre-deployment\nschema: fibre-deployment\n"), /duplicates key schema/);
});

test("cloudflare manifest defines one canonical host map shared across tools and Workers", () => {
  const hosts = loadCloudflareHostsSync();
  assert.deepEqual(environmentHosts(hosts, "production"), {
    viewer: "insidefibre.com",
    api: "api.insidefibre.com",
    admin: "admin.insidefibre.com",
    status: "status.insidefibre.com",
  });
  assert.deepEqual(environmentHosts(hosts, "staging"), {
    viewer: "staging.insidefibre.com",
    api: "api.staging.insidefibre.com",
    admin: "admin.staging.insidefibre.com",
    status: "status.staging.insidefibre.com",
  });
  assert.equal(environmentOrigin(hosts, "staging", "viewer"), "https://staging.insidefibre.com");
  assert.equal(environmentOrigins(hosts, "production").status, "https://status.insidefibre.com");
  assert.equal(mapEnvironmentHost(hosts, "api.insidefibre.com", "staging"), "api.staging.insidefibre.com");

  const customHosts = Object.freeze({
    production: Object.freeze({
      viewer: "world.example",
      api: "api.world.example",
      admin: "admin.world.example",
      status: "status.world.example",
    }),
    staging: Object.freeze({
      viewer: "staging.world.example",
      api: "api.staging.world.example",
      admin: "admin.staging.world.example",
      status: "status.staging.world.example",
    }),
  });
  assert.equal(adminAccessDomain("staging", customHosts), "admin.staging.world.example");
  assert.equal(cloudflareAppDomain("status.world.example", "staging", customHosts), "status.staging.world.example");
  assert.equal(
    visualIdentityReviewUrl("staging", customHosts),
    "https://admin.staging.world.example/visual-identity-review.html",
  );
});

test("cloudflare manifest supplies tool model defaults (judge, reasoning, embedding, birth)", () => {
  const models = manifestToolModels();
  assert.ok(typeof models.judge === "string" && models.judge.length > 0);
  assert.ok(typeof models.reasoning === "string" && models.reasoning.length > 0);
  assert.ok(typeof models.embedding === "string" && models.embedding.length > 0);
  assert.ok(typeof models.birthCreative === "string" && models.birthCreative.length > 0);
});
