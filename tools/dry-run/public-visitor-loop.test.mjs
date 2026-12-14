import assert from "node:assert/strict";
import test from "node:test";
import { runPublicVisitorDryRun } from "./public-visitor-loop.mjs";

test("public visitor returning-memory dry run proves multi-visit trust shift, kind vs rude divergence, zero fabricated recognition, and genetic variance", () => {
  const report = runPublicVisitorDryRun();
  const full = report.full.summary;
  const noRegard = report.ablateRegard.summary;
  const noGenome = report.ablateGenome.summary;

  assert.equal(full.kindRecognizedCount, 8, "all 8 living Threads must recognize the returning visitor once consolidation retains memory");
  assert.equal(full.anonRecognizedCount, 0, "anonymous/revoked visitor must never be falsely recognized");
  assert.ok(full.kindWarinessDrop > 0.15, `kind returning visits must materially lower Body wariness (drop=${full.kindWarinessDrop})`);
  assert.ok(full.rudeVsKindWarinessGap > 0.10, `rude returning visitor must remain materially more wary than kind visitor (gap=${full.rudeVsKindWarinessGap})`);
  assert.ok(full.rudeVsKindTrustGap > 0.15, `kind returning visitor trust must exceed rude visitor trust (gap=${full.rudeVsKindTrustGap})`);
  assert.ok(full.kindWarmthMean > 0.10, `kind returning visitor must build positive affective warmth (${full.kindWarmthMean})`);
  assert.ok(full.rudeHurtMean > 0.10, `slighting returning visitor must register real Body hurt (${full.rudeHurtMean})`);
  assert.ok(Math.abs(full.anonV5WarinessMean - full.strangerWarinessMean) < 0.01, "anonymous/revoked visitor must remain at stranger wariness baseline");
  assert.ok(report.full.perThread.every((t) => t.anonV5.knowing === 0 && t.anonV5.trust === 0), "anonymous/revoked visitor must accumulate zero familiarity or trust");

  // Ablation 1: removing human perceived_regard collapses kind-vs-rude divergence to 0.
  assert.equal(noRegard.rudeVsKindWarinessGap, 0);
  assert.equal(noRegard.rudeVsKindTrustGap, 0);
  assert.equal(noRegard.kindWarmthMean, 0);

  // Ablation 2: turning off inherited spread collapses genetic wariness variance across the 8 Threads.
  assert.ok(full.warinessSpread > 0.25, `real living Thread genomes must diverge in wariness (spread=${full.warinessSpread})`);
  assert.equal(noGenome.warinessSpread, 0, "genome-off ablation must eliminate genetic wariness spread");
});
