import assert from "node:assert/strict";
import test from "node:test";

import {
  cloudE2EProgress,
  createCloudE2EFetch,
  normalizeCloudE2EEnvironment,
  parseCloudE2EArgs,
  runCloudflareE2E,
} from "./cloudflare-e2e.mjs";

test("Cloudflare E2E accepts staging only", () => {
  assert.equal(normalizeCloudE2EEnvironment("staging"), "staging");
  assert.throws(() => normalizeCloudE2EEnvironment("production"), /unsupported Cloudflare E2E environment/);
  assert.throws(() => normalizeCloudE2EEnvironment("local"), /unsupported Cloudflare environment local/);
});

test("Cloudflare E2E CLI requires an explicit environment", () => {
  assert.deepEqual(parseCloudE2EArgs(["--env", "staging"]), { environment: "staging" });
  assert.throws(() => parseCloudE2EArgs([]), /--env staging is required/);
  assert.throws(() => parseCloudE2EArgs(["--mode", "staging"]), /unsupported argument --mode/);
});

test("Cloudflare E2E maps lifecycle events to operator progress", () => {
  assert.equal(cloudE2EProgress({ event: "genesis-development-e2e-start" }), "running Genesis development");
  assert.equal(
    cloudE2EProgress({ event: "genesis-development-e2e-submitted", status: "pending" }),
    "Genesis generated; waiting for authoritative birth publication",
  );
  assert.equal(
    cloudE2EProgress({
      event: "cloudflare-e2e-slice-g-progress",
      stage: "official_photo_pending",
      status: "placeholder",
      elapsedMs: 31_000,
    }),
    "official photo placeholder; 31s elapsed",
  );
  assert.equal(
    cloudE2EProgress({ event: "cloudflare-e2e-slice-g-progress", stage: "official_photo_ready", status: "ready" }),
    "official photo ready; verifying public asset",
  );
  assert.equal(cloudE2EProgress({ event: "unrelated" }), null);
});

test("Cloudflare E2E bounds repeated birth-development requests without shortening the initial Genesis request", async () => {
  const calls = [];
  const originalSignal = AbortSignal.timeout(60_000);
  const fetchImpl = async (input, init) => {
    calls.push({ input, init });
    return { ok: true, status: 200 };
  };
  const bounded = createCloudE2EFetch({ fetchImpl, replayRequestTimeoutMs: 25 });
  const url = "https://birth.example.test/internal/births/develop";
  await bounded(url, { method: "POST", signal: originalSignal });
  await bounded(url, { method: "POST", signal: originalSignal });
  assert.equal(calls.length, 2);
  assert.equal(calls[0].init.signal, originalSignal);
  assert.notEqual(calls[1].init.signal, originalSignal);
});

test("Cloudflare E2E fetch wrapper accepts native URL inputs", async () => {
  const calls = [];
  const fetchImpl = async (input, init) => {
    calls.push({ input, init });
    return { ok: true, status: 200 };
  };
  const bounded = createCloudE2EFetch({ fetchImpl, replayRequestTimeoutMs: 25 });
  const url = new URL("https://birth.example.test/internal/births/develop");
  await bounded(url, { method: "POST" });
  await bounded(url, { method: "POST" });
  assert.equal(calls.length, 2);
  assert.equal(calls[0].input, url);
  assert.ok(calls[1].init.signal instanceof AbortSignal);
});

test("Cloudflare E2E dispatches to staging and carries fail-fast probe into public presentation closure", async () => {
  let stagingCalls = 0;
  let verifyCalls = 0;
  let terminalProbeCalls = 0;
  const emitted = [];
  const result = await runCloudflareE2E({
    environment: "staging",
    emit(event) { emitted.push(event); },
    async runValidation({ targetEnvironment, emit }) {
      assert.equal(targetEnvironment, "staging");
      stagingCalls += 1;
      emit({ event: "genesis-development-e2e-start" });
      return Object.freeze({
        evidence: Object.freeze({
          contract: "fibre-slice-g-cloud-e2e-evidence-v1",
          request: Object.freeze({ developmentPlanThreadId: "thr_cloud_e2e_test" }),
        }),
        async checkTerminalFailure() { terminalProbeCalls += 1; },
      });
    },
    async verifySliceG({ evidence, checkTerminalFailure, onProgress }) {
      verifyCalls += 1;
      assert.equal(evidence.contract, "fibre-slice-g-cloud-e2e-evidence-v1");
      await checkTerminalFailure();
      onProgress({ stage: "official_photo_pending", status: "placeholder", elapsedMs: 30_000 });
      onProgress({ stage: "official_photo_ready", status: "ready", elapsedMs: 32_000 });
      return Object.freeze({
        closure: Object.freeze({
          credentialId: "fibre_card_test",
          cardSerial: "FIC-TEST",
          registrationId: "civil_reg_test",
          mediaId: "media_official_test",
          objectRef: "asset_official_test",
          canonicalRootObjectRef: "asset_root_test",
          generation: Object.freeze({
            provider: "bfl",
            model: "flux-2-pro",
            generatedAt: "2026-09-03T15:00:00Z",
            inputReferences: Object.freeze(["asset_root_test"]),
          }),
        }),
        officialPhotoAsset: Object.freeze({
          objectRef: "asset_official_test",
          status: 200,
          byteLength: 3,
          mediaType: "image/png",
          etag: "etag-test",
          provenanceClass: "generated_reconstruction",
        }),
      });
    },
  });

  assert.equal(stagingCalls, 1);
  assert.equal(verifyCalls, 1);
  assert.equal(terminalProbeCalls, 1);
  assert.equal(result.environment, "staging");
  assert.equal(result.evidence.contract, "fibre-slice-g-cloud-e2e-evidence-v1");
  assert.equal(result.sliceGClosure.canonicalRootObjectRef, "asset_root_test");
  assert.equal(result.sliceGClosure.officialPhoto.objectRef, "asset_official_test");
  assert.ok(emitted.some((event) => event.progress === "running Genesis development"));
  assert.ok(emitted.some((event) => event.progress === "verifying Identity Card and official photo"));
  assert.ok(emitted.some((event) => event.progress === "official photo placeholder; 30s elapsed"));
  assert.ok(emitted.some((event) => event.progress === "official photo ready; verifying public asset"));
});
