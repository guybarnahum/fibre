// Role in Fibre: Orchestrates the layered fast-forward workflow (Layer 1 cheap
// 8h 2-Thread smoke -> Layer 2 Day-1 checkpoint -> Layer 3 full run) under
// the same world:fast-forward CLI, halting cleanly before expensive spend when
// structural invariants fail.
import { spawn } from "node:child_process";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";

import {
  DEFAULT_SMOKE_HOURS,
  DEFAULT_SMOKE_MAX_COST,
  DEFAULT_SMOKE_MODEL,
  DEFAULT_SMOKE_THREADS,
  selectSmokeCohort,
} from "./rehearsal-gates.mjs";

const FAST_FORWARD_SCRIPT = fileURLToPath(new URL("./world-fast-forward.mjs", import.meta.url));

// Strip layered flags from argv while preserving all standard world:fast-forward
// arguments. `--raw` disables both Layer 1 smoke and Layer 2 checkpointing.
export function splitLayeredArgs(argv) {
  const layered = {
    smokeOnly: false,
    skipSmoke: false,
    raw: false,
    smokePass: false,
    smokeModel: DEFAULT_SMOKE_MODEL,
    smokeHours: DEFAULT_SMOKE_HOURS,
    smokeThreads: DEFAULT_SMOKE_THREADS,
    smokeMaxCost: DEFAULT_SMOKE_MAX_COST,
  };
  const forwardArgv = [];
  for (let i = 0; i < argv.length; i += 1) {
    const raw = argv[i];
    if (raw === "--smoke-only") { layered.smokeOnly = true; continue; }
    if (raw === "--skip-smoke") { layered.skipSmoke = true; continue; }
    if (raw === "--raw") { layered.raw = true; continue; }
    if (raw === "--smoke-pass") { layered.smokePass = true; continue; }
    const [name, inline] = raw.split(/=(.*)/su, 2);
    if (name === "--smoke-model") {
      layered.smokeModel = String(inline ?? argv[++i] ?? "").trim();
      if (!layered.smokeModel) throw new TypeError("--smoke-model requires provider:model");
      continue;
    }
    if (name === "--smoke-hours") {
      layered.smokeHours = Number(inline ?? argv[++i]);
      if (!(layered.smokeHours > 0 && layered.smokeHours <= 48)) {
        throw new TypeError("--smoke-hours must be between 0 and 48");
      }
      continue;
    }
    if (name === "--smoke-threads") {
      layered.smokeThreads = Number(inline ?? argv[++i]);
      if (!Number.isSafeInteger(layered.smokeThreads) || layered.smokeThreads < 1 || layered.smokeThreads > 16) {
        throw new TypeError("--smoke-threads must be an integer between 1 and 16");
      }
      continue;
    }
    if (name === "--smoke-max-cost") {
      layered.smokeMaxCost = Number(inline ?? argv[++i]);
      if (!(layered.smokeMaxCost > 0)) throw new TypeError("--smoke-max-cost must be positive");
      continue;
    }
    forwardArgv.push(raw);
  }
  if (layered.smokeOnly && (layered.skipSmoke || layered.raw)) {
    throw new TypeError("--smoke-only cannot be combined with --skip-smoke or --raw");
  }
  if (layered.raw && !forwardArgv.includes("--no-checkpoint")) {
    forwardArgv.push("--no-checkpoint");
  }
  return Object.freeze({ layered: Object.freeze(layered), forwardArgv: Object.freeze(forwardArgv) });
}

export function smokeLabelFor(label) {
  const clean = String(label || "run").trim();
  if (clean.endsWith("-smoke")) return clean.slice(0, 40);
  const stem = clean.slice(0, 34).replace(/-+$/u, "") || "run";
  return `${stem}-smoke`;
}

// Build isolated Layer-1 smoke argv from the caller's parsed options and raw
// forwardArgv: 8 simulated hours by default, separate $0.50 cap, smoke model,
// -smoke label, no mid-run checkpoint, and genome-spread 2-Thread selection
// (never touching the lab DB).
export function buildSmokeArgv({
  forwardArgv,
  parsed,
  selectedIds,
  smokeModel,
  smokeMaxCost,
  smokeHours = DEFAULT_SMOKE_HOURS,
}) {
  const dropWithValue = new Set([
    "--days", "--label", "--model", "--max-cost", "--only", "--rest",
    "--checkpoint-day", "--max-day1-cost", "--expect-day1",
  ]);
  const dropFlag = new Set(["--wake-all", "--no-checkpoint"]);
  const kept = [];
  for (let i = 0; i < forwardArgv.length; i += 1) {
    const raw = forwardArgv[i];
    if (dropFlag.has(raw)) continue;
    const [name, inline] = raw.split(/=(.*)/su, 2);
    if (dropWithValue.has(name)) {
      if (inline === undefined) i += 1;
      continue;
    }
    kept.push(raw);
  }
  const smokeDays = String(Math.round((smokeHours / 24) * 10000) / 10000);
  return [
    ...kept,
    "--days", smokeDays,
    "--label", smokeLabelFor(parsed.label),
    "--model", smokeModel,
    "--max-cost", String(smokeMaxCost),
    ...(selectedIds.length > 0 ? ["--only", selectedIds.join(",")] : []),
    "--no-checkpoint",
    "--smoke-pass",
  ];
}

// Read candidate awake Threads + genomes read-only from the source SQLite so
// Layer 1 picks its deterministic 4-Thread cohort without mutating the source.
export function loadSmokeCandidates({ sqlitePath, meta, parsed, resolveThreadSelection }) {
  const db = new DatabaseSync(sqlitePath, { readOnly: true });
  let activeThreads;
  let restedIds;
  try {
    activeThreads = db.prepare("SELECT thread_id, state_json FROM threads WHERE status != 'retired'").all().map((row) => {
      const st = JSON.parse(row.state_json);
      return {
        threadId: row.thread_id,
        name: st.identity?.name ?? row.thread_id,
        genome: st.genome ?? null,
      };
    });
    const hasRestTable = Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='thread_life_rest'").get());
    restedIds = hasRestTable
      ? new Set(db.prepare("SELECT thread_id FROM thread_life_rest").all().map((r) => r.thread_id))
      : new Set();
  } finally {
    db.close();
  }

  const effectiveOnly = parsed.only.length > 0
    ? parsed.only
    : (parsed.rest.length === 0 && !parsed.wakeAll && Array.isArray(meta.cohortIds) && meta.cohortIds.length > 0
      ? [...meta.cohortIds]
      : []);

  if (effectiveOnly.length > 0 || parsed.rest.length > 0 || parsed.wakeAll) {
    const selection = resolveThreadSelection({
      threads: activeThreads,
      only: effectiveOnly,
      rest: parsed.rest,
      wakeAll: parsed.wakeAll,
    });
    const toRest = new Set(selection.toRest);
    const toWake = new Set(selection.toWake);
    return activeThreads.filter((t) => (toWake.has(t.threadId) || !restedIds.has(t.threadId)) && !toRest.has(t.threadId));
  }
  return activeThreads.filter((t) => !restedIds.has(t.threadId));
}

function defaultRunChild(smokeArgv) {
  return new Promise((resolveExit, reject) => {
    const child = spawn(
      process.execPath,
      ["--env-file-if-exists=.env", "--disable-warning=ExperimentalWarning", FAST_FORWARD_SCRIPT, ...smokeArgv],
      { stdio: "inherit" },
    );
    child.on("error", reject);
    child.on("close", (code, signal) => resolveExit({ code: code ?? 1, signal: signal ?? null }));
  });
}

// Execute Layer 1 Smoke when appropriate (`--smoke-only`, or default on `--days > 1`
// unless `--skip-smoke`, `--raw`, or already inside `--smoke-pass`).
// Returns `{ proceed: boolean, exitCode: number }`.
export async function runLayeredSmokeIfNeeded({
  layered,
  forwardArgv,
  parsed,
  resolveFastForwardSource,
  resolveThreadSelection,
  runChild = defaultRunChild,
  log = (line) => console.log(line),
}) {
  if (layered.smokePass || layered.raw || layered.skipSmoke) {
    return Object.freeze({ proceed: true, exitCode: 0 });
  }
  if (!layered.smokeOnly && parsed.days <= 1) {
    return Object.freeze({ proceed: true, exitCode: 0 });
  }

  const { snapshot, meta } = await resolveFastForwardSource({ snapshot: parsed.snapshot, lab: parsed.lab });
  const candidates = loadSmokeCandidates({ sqlitePath: snapshot, meta, parsed, resolveThreadSelection });
  const cohort = selectSmokeCohort(candidates, { maxCount: layered.smokeThreads ?? DEFAULT_SMOKE_THREADS });
  const smokeHours = layered.smokeHours ?? DEFAULT_SMOKE_HOURS;
  const smokeArgv = buildSmokeArgv({
    forwardArgv,
    parsed,
    selectedIds: cohort.selectedIds,
    smokeModel: layered.smokeModel,
    smokeMaxCost: layered.smokeMaxCost,
    smokeHours,
  });

  log(`Layer 1/3 Smoke · ${smokeHours}h · ${cohort.selectedIds.length} Threads · ${layered.smokeModel} · cap $${Number(layered.smokeMaxCost).toFixed(2)}`);
  log(`  orientations: ${cohort.orientations.join(" | ")}`);

  const startedWallMs = Date.now();
  const outcome = await runChild(smokeArgv);
  const elapsedSec = Math.max(1, Math.round((Date.now() - startedWallMs) / 1000));
  if (outcome.code !== 0) {
    log(`LAYER 1 SMOKE HALTED (${elapsedSec}s, exit ${outcome.code}): fix smoke issues before running the full rehearsal.`);
    return Object.freeze({ proceed: false, exitCode: outcome.code || 1 });
  }
  if (layered.smokeOnly) {
    log(`Layer 1 Smoke PASSED (${elapsedSec}s · --smoke-only: full run skipped).`);
    return Object.freeze({ proceed: false, exitCode: 0 });
  }
  log(`Layer 1 Smoke PASSED (${elapsedSec}s) · proceeding to Layer 2 (Day-1 checkpoint) -> Layer 3 (Full run).\n`);
  return Object.freeze({ proceed: true, exitCode: 0 });
}
