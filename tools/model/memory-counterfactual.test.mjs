import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import {
  ablateMemoriesFromInput,
  loadRecordedCaptures,
  runMemoryCounterfactual,
} from "./memory-counterfactual.mjs";

test("memory ablation strips autobiographicalMemories, priorMemories, and memory evidence items while preserving Body and identity", () => {
  const input = {
    threadName: "Tigist Alemayehu",
    body: ["You feel calm and unhurried."],
    autobiographicalMemories: [
      { memoryId: "mem_1", summary: "Dawit warned me about the unreliable merchant at Merkato." },
    ],
    priorMemories: [
      { memoryId: "mem_2", summary: "Josephus headings felt overclaimed." },
    ],
    developedSelfEvidence: [
      { kind: "livelihood", text: "Catalogues manuscripts at Abrehot Library." },
      { kind: "autobiographical_memory", ref: "mem_3", text: "Enjoyed quiet afternoon reading with Robel." },
    ],
  };

  const { ablatedInput, removedCount, removedChars, memoryTerms } = ablateMemoriesFromInput(input);
  assert.equal(removedCount, 3);
  assert.ok(removedChars > 80);
  assert.deepEqual(ablatedInput.autobiographicalMemories, []);
  assert.deepEqual(ablatedInput.priorMemories, []);
  assert.deepEqual(ablatedInput.developedSelfEvidence, [
    { kind: "livelihood", text: "Catalogues manuscripts at Abrehot Library." },
  ]);
  assert.deepEqual(ablatedInput.body, input.body, "non-memory Body lines must stay untouched");
  assert.equal(ablatedInput.threadName, "Tigist Alemayehu");
  assert.ok(memoryTerms.includes("merkato"), "unique memory terms must be extracted for citation attribution");
});

test("memory counterfactual harness cleanly distinguishes memory-attributed minds from decorative memory-blind minds", async () => {
  const dir = mkdtempSync(join(tmpdir(), "fibre-mem-cf-"));
  try {
    const capture = {
      event: "model-capture",
      prompt: "contact.decision@v5",
      modelId: "gpt-5.6-sol",
      at: "2026-12-10T10:00:00.000Z",
      capture: JSON.stringify({
        prompt: "contact.decision@v5",
        input: {
          threadName: "Tigist",
          autobiographicalMemories: [
            { memoryId: "mem_merkato", summary: "Last week Dawit brought a rare Merkato manuscript I promised to discuss." },
          ],
        },
        schema: { type: "object" },
      }),
    };
    writeFileSync(join(dir, "events.jsonl"), `${JSON.stringify(capture)}\n`);
    const loaded = await loadRecordedCaptures(dir);
    assert.equal(loaded.length, 1);

    // Causal mind: uses the recalled Merkato memory to decide to message Dawit.
    const attributed = await runMemoryCounterfactual({
      captures: loaded,
      async invoke({ input }) {
        const hasMem = input.autobiographicalMemories.length > 0;
        return {
          result: hasMem
            ? { decision: "message", targetThreadId: "thr_kaleb", reason: "Follow up on the Merkato manuscript." }
            : { decision: "wait", targetThreadId: null, reason: "Nothing urgent to reach out about." },
        };
      },
    });
    assert.equal(attributed.overall.verdict, "ATTRIBUTED");
    assert.equal(attributed.overall.decisionFlipRate, 1);
    assert.equal(attributed.overall.memoryCitationDropRate, 1);

    // Decorative mind: ignores memories completely and returns identical decisions either way.
    const decorative = await runMemoryCounterfactual({
      captures: loaded,
      async invoke() {
        return {
          result: { decision: "wait", targetThreadId: null, reason: "Stay at the library." },
        };
      },
    });
    assert.equal(decorative.overall.verdict, "DECORATIVE");
    assert.equal(decorative.overall.decisionFlipRate, 0);
    assert.equal(decorative.overall.meanWordShift, 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
