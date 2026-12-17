// Role in Fibre: G5.2 Memory-Ablated Counterfactual Attribution Harness.
// Replays recorded Thread decision prompts twice — once INTACT (with recalled
// lived memories) and once MEMORY-ABLATED (only autobiographical/prior memories
// stripped while Body, identity, place, and situation remain byte-identical) —
// to measure whether lived history genuinely bends downstream choices or is
// merely decorative context.
//
//   npm run model:memory-counterfactual -- --run <fast-forward dir> --dry-run
//   npm run model:memory-counterfactual -- --run <fast-forward dir> [--prompt contact.decision] [--limit 16] [--model gpt-5.6-sol]
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { readFile, readdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { promptFor } from "#services/world-kernel/src/cognition-prompts.mjs";
import { reasoningIntegrationFor, selectReasoningIntegration } from "#infra/deployments/routing/integration-selection.mjs";
import { costOf, pool } from "./model-recorded-requests.mjs";
import { manifestToolModels } from "../deployment/deployment-manifest.mjs";

const USAGE = "usage: model:memory-counterfactual -- --run <fast-forward dir> [--prompt <id>] [--limit 16] [--model <model>] [--dry-run]";
const STOP_WORDS = new Set([
  "about", "after", "again", "against", "because", "before", "being", "between", "could",
  "every", "first", "found", "great", "might", "never", "other", "place", "really", "should",
  "since", "small", "something", "still", "their", "there", "these", "thing", "think", "those",
  "through", "today", "under", "until", "where", "which", "while", "without", "would", "years",
]);
const DECISION_KEYS = Object.freeze([
  "decision", "action", "mode", "stance", "choice", "verdict", "shouldRespond", "wantsToContinue",
  "destinationPlaceRef", "targetThreadId", "recipientThreadId", "pickedWorkRef", "workRef",
  "selectedWorkRef", "selectedAction", "approach", "leave", "silent",
]);

function isMemoryEvidenceItem(item) {
  if (!item || typeof item !== "object") return false;
  const tag = `${item.kind ?? ""} ${item.domain ?? ""} ${item.ref ?? ""} ${item.memoryId ?? ""}`;
  return /memor/iu.test(tag);
}

function extractSalientTerms(value) {
  const text = typeof value === "string" ? value : JSON.stringify(value ?? "");
  const terms = new Set();
  for (const raw of text.toLowerCase().match(/[a-z]{5,}/gu) ?? []) {
    if (!STOP_WORDS.has(raw)) terms.add(raw);
  }
  return terms;
}

// Strip ONLY Thread memory carriers from a recorded cognition input while leaving
// identity, Body, relationships, place, and situational evidence byte-identical.
export function ablateMemoriesFromInput(input) {
  if (!input || typeof input !== "object") {
    return Object.freeze({ ablatedInput: input, removedCount: 0, removedChars: 0, memoryTerms: Object.freeze([]) });
  }
  const cloned = structuredClone(input);
  let removedCount = 0;
  let removedChars = 0;
  const removedSnippets = [];

  const stripNode = (node) => {
    if (!node || typeof node !== "object" || Array.isArray(node)) return;
    for (const key of Object.keys(node)) {
      const value = node[key];
      if ((key === "autobiographicalMemories" || key === "priorMemories") && Array.isArray(value) && value.length > 0) {
        removedCount += value.length;
        removedChars += JSON.stringify(value).length;
        removedSnippets.push(value);
        node[key] = [];
      } else if (key === "developedSelfEvidence" && Array.isArray(value)) {
        const kept = [];
        for (const item of value) {
          if (isMemoryEvidenceItem(item)) {
            removedCount += 1;
            removedChars += JSON.stringify(item).length;
            removedSnippets.push(item);
          } else {
            kept.push(item);
          }
        }
        node[key] = kept;
      } else if (value && typeof value === "object" && !Array.isArray(value)) {
        stripNode(value);
      }
    }
  };

  stripNode(cloned);

  // Salient memory-only terms (terms appearing in stripped memories that do NOT
  // already appear in the ablated non-memory context).
  const ablatedTerms = extractSalientTerms(cloned);
  const memoryTerms = [...extractSalientTerms(removedSnippets)].filter((term) => !ablatedTerms.has(term));

  return Object.freeze({
    ablatedInput: cloned,
    removedCount,
    removedChars,
    memoryTerms: Object.freeze(memoryTerms.slice(0, 64)),
  });
}

function decisionSignature(result) {
  if (!result || typeof result !== "object") return JSON.stringify(result ?? null);
  const picked = {};
  for (const key of DECISION_KEYS) {
    if (key in result) picked[key] = result[key];
  }
  if (Object.keys(picked).length > 0) return JSON.stringify(picked);
  if (typeof result.chosen === "string") return JSON.stringify({ chosen: result.chosen });
  return null;
}

function tokenSet(result) {
  return extractSalientTerms(typeof result === "string" ? result : JSON.stringify(result ?? ""));
}

export function scoreCounterfactualPair({ intactResult, ablatedResult, memoryTerms = [] }) {
  const intactSig = decisionSignature(intactResult);
  const ablatedSig = decisionSignature(ablatedResult);
  const decisionFlipped = intactSig !== null && ablatedSig !== null && intactSig !== ablatedSig;

  const aTokens = tokenSet(intactResult);
  const bTokens = tokenSet(ablatedResult);
  const union = new Set([...aTokens, ...bTokens]);
  let overlap = 0;
  for (const token of aTokens) if (bTokens.has(token)) overlap += 1;
  const wordShift = union.size === 0 ? 0 : Number((1 - overlap / union.size).toFixed(3));

  const intactMemoryHits = memoryTerms.filter((term) => aTokens.has(term)).length;
  const ablatedMemoryHits = memoryTerms.filter((term) => bTokens.has(term)).length;
  const memoryCitationDropped = intactMemoryHits > ablatedMemoryHits;

  return Object.freeze({
    decisionFlipped,
    intactDecision: intactSig,
    ablatedDecision: ablatedSig,
    wordShift,
    intactMemoryHits,
    ablatedMemoryHits,
    memoryCitationDropped,
  });
}

export function summarizeAttribution(pairs) {
  const n = pairs.length;
  if (n === 0) {
    return Object.freeze({
      evaluated: 0,
      decisionFlipRate: 0,
      meanWordShift: 0,
      memoryCitationDropRate: 0,
      verdict: "UNMEASURED",
    });
  }
  const flips = pairs.filter((p) => p.decisionFlipped).length;
  const drops = pairs.filter((p) => p.memoryCitationDropped).length;
  const meanWordShift = Number((pairs.reduce((s, p) => s + p.wordShift, 0) / n).toFixed(3));
  const decisionFlipRate = Number((flips / n).toFixed(3));
  const memoryCitationDropRate = Number((drops / n).toFixed(3));

  const verdict = decisionFlipRate >= 0.20 || (meanWordShift >= 0.25 && memoryCitationDropRate >= 0.25)
    ? "ATTRIBUTED"
    : (decisionFlipRate > 0 || meanWordShift >= 0.10 || memoryCitationDropRate > 0)
      ? "WEAK"
      : "DECORATIVE";

  return Object.freeze({
    evaluated: n,
    decisionFlipRate,
    meanWordShift,
    memoryCitationDropRate,
    verdict,
  });
}

// Load recorded `model-capture` events from either a fast-forward run dir (`events.jsonl`)
// or a `model:captures` JSON evidence directory.
export async function loadRecordedCaptures(dirPath, { promptId = null } = {}) {
  const dir = resolve(dirPath);
  const eventsPath = join(dir, "events.jsonl");
  const rawRecords = [];

  if (existsSync(eventsPath)) {
    const lines = (await readFile(eventsPath, "utf8")).split("\n").filter((l) => l.trim() !== "");
    for (const line of lines) {
      try {
        const parsed = JSON.parse(line);
        if (parsed.event === "model-capture") rawRecords.push(parsed);
      } catch { /* Ignore partial trailing log lines. */ }
    }
  } else {
    for (const file of (await readdir(dir)).filter((f) => f.endsWith(".json")).sort()) {
      const parsed = JSON.parse(await readFile(join(dir, file), "utf8"));
      for (const item of parsed.events ?? []) {
        if (item.event === "model-capture") rawRecords.push(item);
      }
    }
  }

  const out = [];
  for (const rec of rawRecords) {
    const id = String(rec.prompt ?? "").split("@")[0];
    if (promptId !== null && id !== promptId) continue;
    let payload = rec;
    if (typeof rec.capture === "string") {
      try { payload = { ...rec, ...JSON.parse(rec.capture) }; }
      catch { continue; }
    }
    if (!payload.input || typeof payload.input !== "object") continue;
    const ablated = ablateMemoriesFromInput(payload.input);
    if (ablated.removedCount === 0) continue;
    out.push(Object.freeze({
      promptId: id,
      promptTag: payload.prompt ?? id,
      modelId: payload.modelId ?? null,
      at: payload.at ?? null,
      input: payload.input,
      schema: payload.responseSchema ?? payload.schema ?? null,
      ...ablated,
    }));
  }
  return Object.freeze(out);
}

// Run Intact vs. Memory-Ablated counterfactual pairs through an injected `invoke`
// adapter (real LLM provider in live mode, deterministic mock in unit tests).
export async function runMemoryCounterfactual({
  captures,
  invoke,
  concurrency = 4,
}) {
  if (typeof invoke !== "function") throw new TypeError("runMemoryCounterfactual requires an invoke({ promptId, input, schema, arm }) function");
  const results = await pool(captures, concurrency, async (cap) => {
    const intact = await invoke({ promptId: cap.promptId, input: cap.input, schema: cap.schema, arm: "intact" });
    const ablated = await invoke({ promptId: cap.promptId, input: cap.ablatedInput, schema: cap.schema, arm: "ablated" });
    const score = scoreCounterfactualPair({
      intactResult: intact.result,
      ablatedResult: ablated.result,
      memoryTerms: cap.memoryTerms,
    });
    return Object.freeze({
      promptId: cap.promptId,
      removedCount: cap.removedCount,
      removedChars: cap.removedChars,
      intactUsage: intact.usage ?? null,
      ablatedUsage: ablated.usage ?? null,
      ...score,
    });
  });

  const byPrompt = new Map();
  for (const row of results) {
    if (!byPrompt.has(row.promptId)) byPrompt.set(row.promptId, []);
    byPrompt.get(row.promptId).push(row);
  }
  const perPrompt = Object.fromEntries([...byPrompt.entries()].map(([id, rows]) => [id, summarizeAttribution(rows)]));

  return Object.freeze({
    overall: summarizeAttribution(results),
    perPrompt: Object.freeze(perPrompt),
    pairs: Object.freeze(results),
  });
}

function parseArgs(argv) {
  const args = { run: null, prompt: null, limit: 16, model: manifestToolModels().reasoning, dryRun: false };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === "--run" || argv[i] === "--captures") args.run = argv[++i];
    else if (argv[i] === "--prompt") args.prompt = argv[++i];
    else if (argv[i] === "--limit") args.limit = Number(argv[++i]);
    else if (argv[i] === "--model") args.model = argv[++i];
    else if (argv[i] === "--dry-run") args.dryRun = true;
    else throw new TypeError(USAGE);
  }
  if (!args.run) throw new TypeError(USAGE);
  return args;
}

async function main(argv) {
  const args = parseArgs(argv);
  const all = await loadRecordedCaptures(args.run, { promptId: args.prompt });
  const selected = all.slice(0, Math.max(1, args.limit));

  const byJob = new Map();
  for (const cap of all) {
    const entry = byJob.get(cap.promptId) ?? { count: 0, mems: 0, chars: 0, totalChars: 0 };
    entry.count += 1;
    entry.mems += cap.removedCount;
    entry.chars += cap.removedChars;
    entry.totalChars += JSON.stringify(cap.input).length;
    byJob.set(cap.promptId, entry);
  }

  console.log(`G5.2 Memory-Ablated Counterfactual Harness · ${args.run}`);
  console.log(`  Memory-bearing captures found: ${all.length} across ${byJob.size} jobs (evaluating ${selected.length})`);
  for (const [id, st] of [...byJob.entries()].sort()) {
    const share = st.totalChars > 0 ? ((st.chars / st.totalChars) * 100).toFixed(1) : "0.0";
    console.log(`    ${id.padEnd(42)} n=${String(st.count).padStart(3)} · avg mems=${(st.mems / st.count).toFixed(1)} · mem share=${share}%`);
  }

  if (args.dryRun || selected.length === 0) {
    console.log("\nDry-run complete ($0 spent). Re-run without --dry-run once LLM credits are active to measure live G5.2 causal attribution.");
    return;
  }

  const [provider, modelId] = args.model.includes(":")
    ? args.model.split(":", 2)
    : ["openai", args.model];
  const adapter = selectReasoningIntegration(reasoningIntegrationFor(provider, modelId, {}), {
    environment: process.env,
  });
  let totalCost = 0;
  const report = await runMemoryCounterfactual({
    captures: selected,
    async invoke({ promptId, input, schema, arm }) {
      const prompt = promptFor(promptId);
      const response = await adapter.invoke({
        systemPrompt: prompt.text,
        input,
        responseSchema: schema,
        clientRequestId: `memcf_${arm}_${createHash("sha256").update(JSON.stringify(input)).digest("hex").slice(0, 20)}`,
        latency: "minutes",
      });
      totalCost += costOf(modelId, response.provenance?.usage, response.provenance?.serviceTier) ?? 0;
      return { result: response.output, usage: response.provenance?.usage ?? null };
    },
  });

  const o = report.overall;
  console.log(`\nG5.2 Counterfactual Attribution Verdict: ${o.verdict} (n=${o.evaluated}, est cost $${totalCost.toFixed(2)})`);
  console.log(
    `  decision flip rate=${(o.decisionFlipRate * 100).toFixed(1)}% · `
    + `mean word shift=${(o.meanWordShift * 100).toFixed(1)}% · `
    + `memory citation drop=${(o.memoryCitationDropRate * 100).toFixed(1)}%`,
  );
  for (const [id, s] of Object.entries(report.perPrompt)) {
    console.log(`    ${id.padEnd(36)} ${s.verdict.padEnd(10)} flip=${(s.decisionFlipRate * 100).toFixed(0)}% · shift=${(s.meanWordShift * 100).toFixed(0)}% · cite-drop=${(s.memoryCitationDropRate * 100).toFixed(0)}%`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch((error) => {
    process.stderr.write(`Memory counterfactual: ${error.message}\n`);
    process.exitCode = 1;
  });
}
