import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { reshape, settingsOf } from "./env-reshape.mjs";

const template = `# Fibre
# 1 · required
FIBRE_PRIVATE_TOKEN=<random-private-service-token>
OPENAI_API_KEY=<sk-...>
#   Generate:    openssl rand -base64 32
# 2 · optional
# GEMINI_API_KEY=<your-gemini-api-key>
# FIBRE_INFRA_SAMPLE_TTL_SECONDS=900
`;

test("the operator's values take their place in the template's shape; nothing is dropped or changed", () => {
  const current = "OPENAI_API_KEY=sk-test-1\nGEMINI_API_KEY=\"g-2\"\nOLD_THING=kept=yes\nOPENAI_API_KEY=sk-test-3\n";
  const { text, filled, unset, kept } = reshape({ template, current });
  assert.deepEqual(filled, ["OPENAI_API_KEY", "GEMINI_API_KEY"]);
  assert.deepEqual(unset, ["FIBRE_PRIVATE_TOKEN"]);
  assert.deepEqual(kept, ["OLD_THING"]);
  const lines = text.split("\n");
  assert.ok(lines.indexOf("OPENAI_API_KEY=sk-test-3") < lines.indexOf("GEMINI_API_KEY=\"g-2\""), "the template's order was lost");
  assert.ok(lines.includes("# FIBRE_INFRA_SAMPLE_TTL_SECONDS=900"), "an optional default the operator did not set was uncommented");
  assert.ok(lines.includes("#   Generate:    openssl rand -base64 32"));
  const after = settingsOf(text);
  for (const [key, value] of settingsOf(current)) assert.equal(after.get(key), value, `${key} changed`);
});

test("the real template reshapes a .env without losing a key", () => {
  const real = readFileSync(new URL("../../.env.example", import.meta.url), "utf8");
  const { text, unset } = reshape({ template: real, current: "CLOUDFLARE_ACCOUNT_ID=abc\nANTHROPIC_API_KEY=k\n" });
  assert.equal(settingsOf(text).get("ANTHROPIC_API_KEY"), "k");
  assert.ok(unset.includes("FIBRE_PRIVATE_TOKEN") && !unset.includes("CLOUDFLARE_ACCOUNT_ID"));
});
