import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import {
  ECONOMIC_SERVICE_ORDER,
  deployEconomicServices,
  parseEconomicDeployArgs,
  resolveEconomicWranglerConfig,
} from "./deploy-economic-services.mjs";
import { repoRootFrom } from "#tools/deployment/cloudflare-operator.mjs";

const SHA = "e".repeat(40);

test("economy:deploy parses flags and defaults to banking -> work-market -> payments dependency order", () => {
  const all = parseEconomicDeployArgs(["--env", "staging", "--file", ".env"]);
  assert.equal(all.environment, "staging");
  assert.deepEqual(all.services, ["banking", "work-market", "payments"]);

  const single = parseEconomicDeployArgs(["--env=production", "--service=banking"]);
  assert.equal(single.environment, "production");
  assert.deepEqual(single.services, ["banking"]);
});

test("economy:deploy scopes worker names and payments BANKING service binding to target environment", () => {
  const resolved = resolveEconomicWranglerConfig({
    name: "fibre-payments",
    services: [{ binding: "BANKING", service: "fibre-banking" }],
    secrets: { required: ["FIBRE_PRIVATE_TOKEN"] },
  }, { serviceId: "payments", environment: "staging", gitSha: SHA });

  assert.equal(resolved.workerName, "fibre-payments-staging");
  assert.equal(resolved.config.services[0].service, "fibre-banking-staging");
  assert.equal(resolved.config.vars.FIBRE_DEPLOYMENT_GIT_SHA, SHA);
  assert.equal(resolved.config.secrets, undefined);
});

test("economy:deploy deploys banking, work-market, and payments in order, syncs secrets, verifies state health, and writes evidence", async () => {
  const tempRoot = mkdtempSync(join(tmpdir(), "fibre-econ-deploy-"));
  const realRoot = repoRootFrom(import.meta.url);
  const calls = [];
  const written = new Map();

  try {
    const evidence = await deployEconomicServices({
      repoRoot: tempRoot,
      environment: "staging",
      services: ECONOMIC_SERVICE_ORDER,
      privateToken: "test-private-token",
      async resolveSource() { return { gitSha: SHA }; },
      async readFileImpl(filePath, enc) {
        if (filePath.includes("infra/deployments/")) {
          const rel = filePath.slice(tempRoot.length + 1);
          const { readFile } = await import("node:fs/promises");
          return readFile(join(realRoot, rel), enc);
        }
        throw Object.assign(new Error("ENOENT"), { code: "ENOENT" });
      },
      async writeFileImpl(filePath, content) {
        written.set(filePath, content);
      },
      async mkdirImpl() {},
      async runner(args) {
        calls.push(args);
        const cfg = args[args.indexOf("--config") + 1];
        const svc = cfg.endsWith("banking.jsonc")
          ? "banking"
          : cfg.endsWith("work-market.jsonc")
            ? "work-market"
            : "payments";
        if (args[0] === "deploy") {
          return { stdout: `https://fibre-${svc}-staging.example.workers.dev`, stderr: "" };
        }
        return { stdout: "ok", stderr: "" };
      },
      async fetchImpl(url) {
        const u = new URL(url);
        const svc = u.hostname.includes("banking")
          ? "banking"
          : u.hostname.includes("work-market")
            ? "work-market"
            : "payments";
        if (u.pathname === "/healthz") {
          return Response.json({ ok: true, service: svc, deploymentGitSha: SHA });
        }
        if (u.pathname === "/internal/health/state") {
          return Response.json({ ok: true, service: svc, stateChecked: true, deploymentGitSha: SHA });
        }
        return new Response("not found", { status: 404 });
      },
      print() {},
    });

    assert.equal(evidence.contract, "fibre-economy-deployment-v0.1");
    assert.equal(evidence.gitSha, SHA);
    assert.deepEqual(Object.keys(evidence.services), ["banking", "work-market", "payments"]);
    assert.equal(calls.filter((c) => c[0] === "deploy").length, 3);
    assert.equal(calls.filter((c) => c[0] === "secret").length, 3);
    assert.ok([...written.keys()].some((p) => p.endsWith("economy-deployment.json")));
  } finally {
    rmSync(tempRoot, { recursive: true, force: true });
  }
});

test("deployEconomicServices retries transient 404 edge propagation on /healthz", async () => {
  const tempRoot = mkdtempSync(join(tmpdir(), "fibre-econ-retry-"));
  let healthAttempts = 0;
  try {
    const evidence = await deployEconomicServices({
      repoRoot: tempRoot,
      environment: "staging",
      services: ["payments"],
      privateToken: "tok_secret",
      async resolveSource() { return { gitSha: SHA }; },
      async runner(args) {
        if (args[0] === "deploy") return { stdout: "https://fibre-payments-staging.example.workers.dev\n", stderr: "" };
        return { stdout: "", stderr: "" };
      },
      async readFileImpl(p) {
        if (String(p).endsWith("economy-deployment.json")) throw Object.assign(new Error("ENOENT"), { code: "ENOENT" });
        return JSON.stringify({ name: "fibre-payments", main: "./worker.mjs", vars: {} });
      },
      async writeFileImpl() {},
      async mkdirImpl() {},
      async sleep() {},
      async fetchImpl(url) {
        if (String(url).endsWith("/healthz")) {
          healthAttempts += 1;
          if (healthAttempts < 3) return new Response("propagating", { status: 404 });
          return Response.json({ ok: true, service: "payments" });
        }
        return Response.json({ ok: true, stateChecked: true });
      },
      print() {},
    });
    assert.equal(healthAttempts, 3);
    assert.equal(evidence.services.payments.workerName, "fibre-payments-staging");
  } finally {
    rmSync(tempRoot, { recursive: true, force: true });
  }
});
