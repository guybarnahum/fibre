import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { PROMPTS } from "../src/generated/prompts.mjs";
import {
  assertOpenAIStrictResponseSchema,
  projectOpenAIStructuredOutputSchema,
} from "#integrations/ai/reasoning/openai.mjs";
import { WORK_DECISIONS } from "#core/src/economic-contracts.mjs";

const SRC_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../src");

test("every promptRequest(id) in world-kernel resolves to a compiled prompt asset", () => {
  const missing = [];
  for (const file of readdirSync(SRC_DIR).filter((f) => f.endsWith(".mjs")).sort()) {
    const text = readFileSync(path.join(SRC_DIR, file), "utf8");
    for (const match of text.matchAll(/promptRequest\(\s*["']([^"']+)["']/gu)) {
      const id = match[1];
      if (!Object.hasOwn(PROMPTS, id)) {
        missing.push(`${file}: unknown promptRequest("${id}")`);
      }
    }
  }
  assert.deepEqual(missing, []);
});

test("every cacheThrough breakpoint in world-kernel references a key authored into its caller's input", () => {
  const mismatches = [];
  for (const file of readdirSync(SRC_DIR).filter((f) => f.endsWith(".mjs")).sort()) {
    const text = readFileSync(path.join(SRC_DIR, file), "utf8");
    if (!text.includes("cacheThrough")) continue;
    const lines = text.split("\n");
    lines.forEach((line, idx) => {
      const match = /cacheThrough\s*:\s*["']([^"']+)["']/u.exec(line);
      if (!match) return;
      const key = match[1];
      // Verify the key appears elsewhere in the module as an input property or helper key
      const withoutLine = text.replace(line, "");
      const keyPattern = new RegExp(`\\b${key}\\s*[:=,(]|\\.${key}\\b`, "u");
      if (!keyPattern.test(withoutLine)) {
        mismatches.push(`${file}:${idx + 1} cacheThrough="${key}" not found on caller input`);
      }
    });
  }
  assert.deepEqual(mismatches, []);
});

test("key world-kernel structured output schemas satisfy strict OpenAI schema projection", () => {
  const schemas = [
    ["interior.work-offer", {
      type: "object",
      additionalProperties: false,
      required: [
        "decision",
        "counterCredits",
        "counterDeadlineAt",
        "clarifyingQuestion",
        "outwardReply",
        "privateReason",
      ],
      properties: {
        decision: { type: "string", enum: WORK_DECISIONS },
        counterCredits: { anyOf: [{ type: "integer", minimum: 1 }, { type: "null" }] },
        counterDeadlineAt: { anyOf: [{ type: "string" }, { type: "null" }] },
        clarifyingQuestion: { anyOf: [{ type: "string", minLength: 1, maxLength: 400 }, { type: "null" }] },
        outwardReply: { type: "string", minLength: 1, maxLength: 800 },
        privateReason: { type: "string", minLength: 1, maxLength: 500 },
      },
    }],
    ["contact.decision", {
      type: "object",
      additionalProperties: false,
      required: ["decision", "recipientPartyId", "reason"],
      properties: {
        decision: { type: "string", enum: ["contact", "go_over", "keep_private"] },
        recipientPartyId: { anyOf: [{ type: "string", minLength: 1 }, { type: "null" }] },
        reason: { type: "string", minLength: 1, maxLength: 800 },
      },
    }],
    ["encounter.glance", {
      type: "object",
      additionalProperties: false,
      required: ["focus", "experienceText", "passedReason"],
      properties: {
        focus: { anyOf: [{ type: "integer", minimum: 0, maximum: 5 }, { type: "null" }] },
        experienceText: { anyOf: [{ type: "string", minLength: 1, maxLength: 1200 }, { type: "null" }] },
        passedReason: { anyOf: [{ type: "string", minLength: 1, maxLength: 300 }, { type: "null" }] },
      },
    }],
  ];
  for (const [name, schema] of schemas) {
    assert.doesNotThrow(
      () => assertOpenAIStrictResponseSchema(projectOpenAIStructuredOutputSchema(schema)),
      `${name} failed strict OpenAI schema projection`,
    );
  }
});
