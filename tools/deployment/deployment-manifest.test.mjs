import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

import {
  FIBRE_DEPLOYMENT_SCHEMA,
  FIBRE_PROVIDERS_SCHEMA,
  loadDeploymentManifest,
  normalizeDeploymentManifest,
  parseDeploymentManifest,
  parseDeploymentYaml,
  parseProviderCatalog,
  resolveServiceDeployment,
} from "./deployment-manifest.mjs";

const providersCatalogUrl = new URL("../../infra/deployments/environments/providers.yaml", import.meta.url);
const localManifestUrl = new URL("../../infra/deployments/environments/local.yaml", import.meta.url);
const cloudflareManifestUrl = new URL("../../infra/deployments/environments/cloudflare.yaml", import.meta.url);

async function providersCatalog() {
  return parseProviderCatalog(await readFile(providersCatalogUrl, "utf8"));
}

async function localManifestText() {
  return readFile(localManifestUrl, "utf8");
}

test("local deployment YAML merges shared providers.yaml and selects runtime, InfraDriver and integrations outside Fibre services", async () => {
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

test("cloudflare environment overlay inherits providers.yaml defaults and merges environment-specific config", async () => {
  const catalog = await providersCatalog();
  assert.equal(catalog.schema, FIBRE_PROVIDERS_SCHEMA);

  const manifest = await loadDeploymentManifest(fileURLToPath(cloudflareManifestUrl));
  const worldKernel = resolveServiceDeployment(manifest, "world-kernel");
  assert.equal(worldKernel.integrations.livedNow.provider, "openai");
  assert.equal(worldKernel.integrations.livedNow.config.model, "gpt-5.6-sol");
  assert.equal(worldKernel.integrations.livedNow.config.deferredServiceTier, "flex");
  assert.equal(worldKernel.integrations.livedNow.config.cacheMode, "explicit");
  assert.deepEqual(worldKernel.integrations.livedNow.config.captureDepths, ["gate", "deep"]);
  assert.equal(worldKernel.integrations.livedNow.secrets.apiKey, "OPENAI_API_KEY");
});

test("manifest referencing providers.yaml fails closed if provider catalog is omitted", async () => {
  await assert.rejects(
    async () => parseDeploymentManifest(await localManifestText()),
    /requires provider catalog providers\.yaml/,
  );
});

test("service deployment fails closed on an unknown integration selection", async () => {
  const value = parseDeploymentYaml(await localManifestText());
  const providers = await providersCatalog();
  value.services["world-kernel"].integrations.dignityGuardian = "missing-integration";
  assert.throws(() => normalizeDeploymentManifest(value, { providers }), /unknown integration/);
});

test("runtime and InfraDriver selection may diverge cleanly for future clouds such as AWS", async () => {
  const value = parseDeploymentYaml(await localManifestText());
  const providers = await providersCatalog();
  value.infra["future-aws"] = {
    provider: "aws",
    driver: "aws-v1",
    capabilities: ["objects", "queues", "workflows"],
  };
  value.services["asset-generator"].infra = "future-aws";

  const normalized = normalizeDeploymentManifest(value, { providers });
  const deployment = resolveServiceDeployment(normalized, "asset-generator");
  assert.equal(deployment.runtime.provider, "cloudflare");
  assert.equal(deployment.infra.provider, "aws");
  assert.equal(deployment.infra.driver, "aws-v1");
});

test("deployment YAML parser rejects indentation and duplicate keys", () => {
  assert.throws(() => parseDeploymentYaml("schema: fibre-deployment\n environment: local\n"), /two-space indentation/);
  assert.throws(() => parseDeploymentYaml("schema: fibre-deployment\nschema: fibre-deployment\n"), /duplicates key schema/);
});
