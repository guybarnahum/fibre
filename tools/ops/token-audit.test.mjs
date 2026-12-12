import test from "node:test";
import assert from "node:assert/strict";
import { auditTokenEvents } from "./token-audit.mjs";

test("token-audit reports cache hit rates and flags uncached repeated or evidence-heavy jobs", () => {
  const events = [
    ...Array.from({ length: 5 }, () => ({
      event: "model-call",
      prompt: "experience.consolidation@9",
      cacheThrough: null,
      outcome: "completed",
      inputTokens: 5000,
      cachedInputTokens: 0,
      outputTokens: 300,
      sizes: { system: 4000, "input.developedSelfEvidence": 12000, "input.concern": 4000 },
    })),
    ...Array.from({ length: 5 }, () => ({
      event: "model-call",
      prompt: "social.live-turn@14",
      cacheThrough: "counterparties",
      outcome: "completed",
      inputTokens: 3000,
      cachedInputTokens: 1500,
      outputTokens: 200,
      sizes: { system: 3000, "input.counterparties": 3000 },
    })),
    {
      event: "model-call",
      prompt: "experience.consolidation@9",
      cacheThrough: null,
      outcome: "failed",
      inputTokens: 0,
      cachedInputTokens: 0,
      outputTokens: 0,
    },
  ];

  const audit = auditTokenEvents(events);
  assert.equal(audit.totals.completedCalls, 10);
  assert.equal(audit.totals.failedCalls, 1);
  assert.equal(audit.totals.inputTokens, 40000);
  assert.equal(audit.totals.cachedInputTokens, 7500);
  assert.equal(audit.totals.uncachedRepeatedInputTokens, 25000);

  const consolidation = audit.jobs.find((j) => j.prompt === "experience.consolidation@9");
  assert.ok(consolidation.warnings.includes("UNCACHED"));
  assert.ok(consolidation.warnings.includes("LARGE_PROMPT"));
  assert.ok(consolidation.warnings.includes("EVIDENCE_HEAVY"));
  assert.equal(consolidation.avgInputTokens, 5000);

  const liveTurn = audit.jobs.find((j) => j.prompt === "social.live-turn@14");
  assert.deepEqual(liveTurn.warnings, []);
  assert.equal(liveTurn.cacheHitRate, 0.5);
  assert.equal(liveTurn.cacheThrough, "counterparties");
});
