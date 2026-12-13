// Role in Fibre: Operator LLM token & prefix-cache auditor over fast-forward
// run telemetry (events.jsonl). Measures per-prompt input/cached/output token
// spend, cache-breakpoint coverage, and largest prompt payload sections so
// prompt-caching and context-budget regressions are caught before staging.
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const FAST_FORWARD_ROOT = path.resolve(process.cwd(), ".fibre/fast-forward");

export function auditTokenEvents(events) {
  const byPrompt = new Map();
  let totalCalls = 0;
  let completedCalls = 0;
  let failedCalls = 0;
  let totalInput = 0;
  let totalCached = 0;
  let totalCacheWrite = 0;
  let totalOutput = 0;

  for (const event of events) {
    if (!event || event.event !== "model-call") continue;
    totalCalls += 1;
    const key = typeof event.prompt === "string" && event.prompt.trim() !== ""
      ? event.prompt.trim()
      : (typeof event.kind === "string" ? event.kind : "unknown");
    let bucket = byPrompt.get(key);
    if (!bucket) {
      bucket = {
        prompt: key,
        calls: 0,
        completed: 0,
        failed: 0,
        inputTokens: 0,
        cachedInputTokens: 0,
        cacheWriteTokens: 0,
        outputTokens: 0,
        cacheThroughValues: new Set(),
        partChars: new Map(),
        totalChars: 0,
      };
      byPrompt.set(key, bucket);
    }
    bucket.calls += 1;
    bucket.cacheThroughValues.add(event.cacheThrough ?? null);

    if (event.outcome !== "completed") {
      failedCalls += 1;
      bucket.failed += 1;
      continue;
    }

    completedCalls += 1;
    bucket.completed += 1;
    const input = Number(event.inputTokens ?? 0);
    const cached = Number(event.cachedInputTokens ?? 0);
    const cacheWrite = Number(event.cacheWriteTokens ?? 0);
    const output = Number(event.outputTokens ?? 0);
    bucket.inputTokens += input;
    bucket.cachedInputTokens += cached;
    bucket.cacheWriteTokens += cacheWrite;
    bucket.outputTokens += output;
    totalInput += input;
    totalCached += cached;
    totalCacheWrite += cacheWrite;
    totalOutput += output;

    if (event.sizes && typeof event.sizes === "object") {
      for (const [part, chars] of Object.entries(event.sizes)) {
        const size = Number(chars ?? 0);
        if (!Number.isFinite(size) || size <= 0) continue;
        bucket.partChars.set(part, (bucket.partChars.get(part) ?? 0) + size);
        bucket.totalChars += size;
      }
    }
  }

  const jobs = [...byPrompt.values()]
    .map((bucket) => {
      const avgInput = bucket.completed > 0 ? Math.round(bucket.inputTokens / bucket.completed) : 0;
      const avgOutput = bucket.completed > 0 ? Math.round(bucket.outputTokens / bucket.completed) : 0;
      const cacheHitRate = bucket.inputTokens > 0 ? bucket.cachedInputTokens / bucket.inputTokens : 0;
      const cacheThrough = [...bucket.cacheThroughValues].filter((v) => v !== null);
      const topParts = [...bucket.partChars.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 3)
        .map(([part, chars]) => ({
          part,
          share: bucket.totalChars > 0 ? chars / bucket.totalChars : 0,
        }));
      const topPart = topParts[0] ?? null;
      const warnings = [];
      if (bucket.completed >= 5 && cacheThrough.length === 0) {
        warnings.push("UNCACHED");
      } else if (bucket.completed >= 10 && cacheThrough.length > 0 && cacheHitRate < 0.2) {
        warnings.push("LOW_CACHE");
      }
      if (avgInput > 4500) {
        warnings.push("LARGE_PROMPT");
      }
      const evidencePart = topParts.find((p) => p.part === "input.developedSelfEvidence");
      if (evidencePart && evidencePart.share > 0.45) {
        warnings.push("EVIDENCE_HEAVY");
      }
      return {
        prompt: bucket.prompt,
        calls: bucket.calls,
        completed: bucket.completed,
        failed: bucket.failed,
        inputTokens: bucket.inputTokens,
        cachedInputTokens: bucket.cachedInputTokens,
        cacheWriteTokens: bucket.cacheWriteTokens,
        outputTokens: bucket.outputTokens,
        avgInputTokens: avgInput,
        avgOutputTokens: avgOutput,
        cacheHitRate,
        cacheThrough: cacheThrough.length > 0 ? cacheThrough.join(",") : null,
        topPart,
        warnings,
      };
    })
    .sort((a, b) => b.inputTokens - a.inputTokens || b.calls - a.calls);

  const uncachedRepeatedInput = jobs
    .filter((j) => j.warnings.includes("UNCACHED"))
    .reduce((sum, j) => sum + j.inputTokens, 0);

  return {
    totals: {
      totalCalls,
      completedCalls,
      failedCalls,
      inputTokens: totalInput,
      cachedInputTokens: totalCached,
      cacheWriteTokens: totalCacheWrite,
      outputTokens: totalOutput,
      cacheHitRate: totalInput > 0 ? totalCached / totalInput : 0,
      uncachedRepeatedInputTokens: uncachedRepeatedInput,
      uncachedRepeatedShare: totalInput > 0 ? uncachedRepeatedInput / totalInput : 0,
    },
    jobs,
  };
}

export function findLatestUsableRun(root = FAST_FORWARD_ROOT) {
  let entries = [];
  try {
    entries = readdirSync(root)
      .map((name) => path.join(root, name))
      .filter((dir) => {
        try {
          return statSync(path.join(dir, "events.jsonl")).isFile();
        } catch {
          return false;
        }
      })
      .sort()
      .reverse();
  } catch {
    return null;
  }
  for (const dir of entries) {
    const text = readFileSync(path.join(dir, "events.jsonl"), "utf8");
    if (text.includes('"outcome":"completed"')) return dir;
  }
  return entries[0] ?? null;
}

export function auditRun(runDir) {
  const eventsPath = runDir.endsWith(".jsonl") ? runDir : path.join(runDir, "events.jsonl");
  return auditTokenEvents(parseEvents(eventsPath));
}

function parseEvents(filePath) {
  const raw = readFileSync(filePath, "utf8");
  const events = [];
  for (const line of raw.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      events.push(JSON.parse(trimmed));
    } catch {
      // Ignore malformed trailing lines from interrupted runs.
    }
  }
  return events;
}

function pct(value) {
  return `${(value * 100).toFixed(1)}%`;
}

function formatReport(runLabel, audit) {
  const { totals, jobs } = audit;
  const lines = [
    `FIBRE TOKEN AUDIT · ${runLabel}`,
    `Calls: ${totals.completedCalls} completed (${totals.failedCalls} failed) | Input: ${totals.inputTokens.toLocaleString("en-US")} | Cached: ${totals.cachedInputTokens.toLocaleString("en-US")} (${pct(totals.cacheHitRate)}) | Output: ${totals.outputTokens.toLocaleString("en-US")}`,
    `Uncached repeated-job input: ${totals.uncachedRepeatedInputTokens.toLocaleString("en-US")} (${pct(totals.uncachedRepeatedShare)} of total input)`,
    "",
    `${"PROMPT".padEnd(42)} ${"CALLS".padStart(5)} ${"INPUT".padStart(9)} ${"CACHE%".padStart(7)} ${"AVG_IN".padStart(7)} ${"CACHE_THROUGH".padEnd(24)} FLAGS`,
  ];

  for (const job of jobs) {
    const topLabel = job.topPart ? `${job.topPart.part.replace(/^input\./, "")}:${pct(job.topPart.share)}` : "";
    const flags = [...job.warnings, topLabel].filter(Boolean).join(" · ");
    lines.push(
      `${job.prompt.slice(0, 42).padEnd(42)} ${String(job.completed).padStart(5)} ${job.inputTokens.toLocaleString("en-US").padStart(9)} ${pct(job.cacheHitRate).padStart(7)} ${String(job.avgInputTokens).padStart(7)} ${(job.cacheThrough ?? "—").slice(0, 24).padEnd(24)} ${flags}`,
    );
  }
  return lines.join("\n");
}

function parseArgs(argv) {
  let runDir = null;
  let json = false;
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === "--run" && argv[i + 1]) {
      runDir = argv[i + 1];
      i += 1;
    } else if (argv[i] === "--json") {
      json = true;
    }
  }
  return { runDir, json };
}

function main() {
  const { runDir, json } = parseArgs(process.argv.slice(2));
  const resolved = runDir ? path.resolve(process.cwd(), runDir) : findLatestUsableRun();
  if (!resolved) {
    console.error("No fast-forward run with events.jsonl found. Pass --run <dir>.");
    process.exitCode = 1;
    return;
  }
  const eventsPath = resolved.endsWith(".jsonl") ? resolved : path.join(resolved, "events.jsonl");
  const audit = auditTokenEvents(parseEvents(eventsPath));
  if (json) {
    console.log(JSON.stringify({ run: path.relative(process.cwd(), resolved), ...audit }, null, 2));
    return;
  }
  console.log(formatReport(path.basename(resolved), audit));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
