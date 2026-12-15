import assert from "node:assert/strict";
import test from "node:test";
import { EMPTY_CERTIFICATIONS, recordCertifications, uncertifiedRoutes } from "../routing/model-certifications.mjs";
import { routedReasoningIntegration } from "../routing/integration-selection.mjs";

const gemma = { kind:"ai.reasoning", provider:"cloudflare", config:{ model:"@cf/google/gemma-4-26b-a4b-it" } };
const sol = { kind:"ai.reasoning", provider:"openai", config:{ model:"gpt-5.6-sol" } };
const certified = (verdict, promptVersion = 8) => ({ prompt:"experience.consolidation", promptVersion,
  provider:"cloudflare", model:"@cf/google/gemma-4-26b-a4b-it", verdict });
const versions = { "experience.consolidation":8 };
const routes = (record) => uncertifiedRoutes({ record, promptVersion:(job) => versions[job] ?? null,
  services:{ "world-kernel":{ encounter:sol, "experience.consolidation":gemma } } }).map((item) => item.prompt);

test("a job thinks with a model of its own only once that model has passed for the job's current prompt", () => {
  assert.deepEqual(routes(EMPTY_CERTIFICATIONS), ["experience.consolidation"], "an uncertified model was allowed to carry a job");
  assert.deepEqual(routes(recordCertifications(EMPTY_CERTIFICATIONS, [certified("fail")])), ["experience.consolidation"],
    "a model that failed was allowed to carry the job");
  assert.deepEqual(routes(recordCertifications(EMPTY_CERTIFICATIONS, [certified("pass", 7)])), ["experience.consolidation"],
    "a pass for an earlier version of the prompt still counted");
  assert.deepEqual(routes(recordCertifications(EMPTY_CERTIFICATIONS, [certified("pass")])), [],
    "a certified model was refused, or the port's default was held to a certification");
});

test("a new run replaces only the certification of the same prompt version and model", () => {
  const earlier = recordCertifications(EMPTY_CERTIFICATIONS, [certified("pass", 7), certified("fail")]);
  const record = recordCertifications(earlier, [certified("pass")]);
  assert.deepEqual(record.certifications.map((item) => [item.promptVersion, item.verdict]), [[8, "pass"], [7, "pass"]],
    "a run lost an earlier version's record or kept a superseded verdict");
});

test("uncertified secondaryIntegration is refused by manifest validation and at startup", () => {
  const solWithGemmaFallback = {
    kind: "ai.reasoning",
    provider: "openai",
    config: { model: "gpt-5.6-sol", secondaryIntegration: "backup-gemma" },
    secrets: { apiKey: "OPENAI_API_KEY" },
  };
  const backupGemma = {
    kind: "ai.reasoning",
    provider: "cloudflare",
    config: { model: "@cf/google/gemma-4-26b-a4b-it" },
  };
  const jobIntegrations = {
    encounter: sol,
    "experience.consolidation": solWithGemmaFallback,
    "backup-gemma": backupGemma,
  };
  const promptVersion = (job) => versions[job] ?? null;

  const passedPrimaryOnly = recordCertifications(EMPTY_CERTIFICATIONS, [
    { prompt: "experience.consolidation", promptVersion: 8, provider: "openai", model: "gpt-5.6-sol", verdict: "pass" },
    certified("fail"),
  ]);
  const failedSecondary = uncertifiedRoutes({
    record: passedPrimaryOnly,
    promptVersion,
    services: { "world-kernel": jobIntegrations },
  });
  assert.equal(failedSecondary.some((item) => item.role === "secondary" && item.prompt === "experience.consolidation"), true,
    "a failed secondary model was allowed in manifest validation");

  assert.throws(
    () => routedReasoningIntegration(jobIntegrations, "encounter", {
      lazy: true,
      certifications: passedPrimaryOnly,
      promptVersion,
      environment: { OPENAI_API_KEY: "test" },
    }),
    /has not passed model:quality/u,
    "startup did not refuse an uncertified secondaryIntegration",
  );

  // Port-level secondaryIntegration without prompt-level certification is also refused at startup.
  assert.throws(
    () => routedReasoningIntegration({ encounter: solWithGemmaFallback, "backup-gemma": backupGemma }, "encounter", {
      lazy: true,
      certifications: passedPrimaryOnly,
      promptVersion,
      environment: { OPENAI_API_KEY: "test" },
    }),
    /without a prompt-level model:quality certification/u,
  );

  // Once the secondary passes model:quality for that prompt version, both validation and startup accept it.
  const passedBoth = recordCertifications(passedPrimaryOnly, [certified("pass")]);
  assert.deepEqual(uncertifiedRoutes({
    record: passedBoth,
    promptVersion,
    services: { "world-kernel": jobIntegrations },
  }), []);
  assert.doesNotThrow(() => routedReasoningIntegration(jobIntegrations, "encounter", {
    lazy: true,
    certifications: passedBoth,
    promptVersion,
    environment: { OPENAI_API_KEY: "test" },
  }));
});
