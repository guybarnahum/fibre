import { spawn, execFile as execFileCallback } from "node:child_process";
import { access, mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { createInterface } from "node:readline/promises";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { repoRootFrom } from "../deployment/cloudflare-operator.mjs";

const execFile = promisify(execFileCallback);
const SERVICES = Object.freeze([
  "world-kernel",
  "thread-presentation",
  "birth-center",
  "asset-generator",
  "admin-dashboard",
]);
const COST_EVENTS = new Set(["world-state-cost", "d1-cost"]);
const LIVED_NOW_FAILURE = "lived-now-reconciliation-failed";
const MODEL_CALL = "model-call";
const CONVERSATION_ENDED = "live-social-encounter-ended";
// World warnings worth keeping as evidence: things the World could not reach.
const WORLD_WARNINGS = new Set(["venue-holdings-unavailable", "book-pages-unavailable", "book-reading-failed"]);

function parseArgs(argv) {
  const options = {
    environment:"staging",
    idleSeconds:60,
    observeSeconds:0,
    skipMeeting:false,
    skipAdmin:false,
  };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--env") options.environment = argv[++index] ?? null;
    else if (arg === "--idle-seconds") options.idleSeconds = Number(argv[++index]);
    else if (arg === "--observe-seconds") options.observeSeconds = Number(argv[++index]);
    else if (arg === "--skip-meeting") options.skipMeeting = true;
    else if (arg === "--skip-admin") options.skipAdmin = true;
    else throw new TypeError(`unsupported argument ${arg}`);
  }
  if (!["staging", "production"].includes(options.environment)) {
    throw new TypeError("--env must be staging or production");
  }
  if (!Number.isFinite(options.idleSeconds) || options.idleSeconds < 0 || options.idleSeconds > 3600) {
    throw new TypeError("--idle-seconds must be between 0 and 3600");
  }
  if (!Number.isFinite(options.observeSeconds)||options.observeSeconds<0||options.observeSeconds>3600) {
    throw new TypeError("--observe-seconds must be between 0 and 3600");
  }
  return Object.freeze(options);
}

function sleep(ms) {
  return new Promise((resolvePromise) => setTimeout(resolvePromise, ms));
}

function formatDuration(seconds) {
  const wholeSeconds = Math.max(0, Math.ceil(seconds));
  const minutes = Math.floor(wholeSeconds / 60);
  const remainder = wholeSeconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(remainder).padStart(2, "0")}`;
}

async function idleCountdown(seconds) {
  if (seconds <= 0) {
    process.stdout.write("Idle baseline: complete\n");
    return;
  }
  const endAt = Date.now() + seconds * 1000;
  for (;;) {
    const remaining = Math.max(0, Math.ceil((endAt - Date.now()) / 1000));
    if (remaining <= 0) break;
    process.stdout.write(`\rIdle baseline: ${formatDuration(remaining)} remaining · do not use staging`);
    await sleep(Math.min(1000, Math.max(0, endAt - Date.now())));
  }
  process.stdout.write("\rIdle baseline: complete                              \n");
}

function numbers(event) {
  return {
    rowsRead:Number(event.rowsRead ?? 0),
    rowsWritten:Number(event.rowsWritten ?? 0),
    queries:Number(event.queries ?? 0),
  };
}

function operationName(event) {
  if (event.event === "d1-cost") return event.operation ?? "d1";
  if (event.kind === "alarm") return `alarm ${event.path ?? ""}`.trim();
  return `${event.method ?? ""} ${event.path ?? ""}`.trim() || "world";
}

export function summarizeCosts(events) {
  const grouped = new Map();
  const encounters = [],reconciliationFailures=[];
  const modelCalls = new Map();
  const lastPrefixByScope = new Map();
  const conversationEndings = {};
  // Where the World's reads go, statement by statement (K5), summed over
  // every operation's few heaviest; a share of all rows read.
  const statements = new Map();
  let worldRowsRead = 0;
  for (const event of events) {
    if (event.event === MODEL_CALL) {
      const key = `${event.port}|${event.kind}`;
      const row = modelCalls.get(key) ?? {
        port:event.port, kind:event.kind, calls:0, inputTokens:0, cachedInputTokens:0, cacheWriteTokens:0, outputTokens:0,
        repeats:0, sharedPrefixChars:{ 2048:0, 4096:0, 8192:0, 16384:0 }, firstChangedPart:{}, partChars:{}, innerChars:{},
      };
      row.calls += 1;
      row.inputTokens += Number(event.inputTokens ?? 0);
      row.cachedInputTokens += Number(event.cachedInputTokens ?? 0);
      row.cacheWriteTokens += Number(event.cacheWriteTokens ?? 0);
      row.outputTokens += Number(event.outputTokens ?? 0);
      for (const [part, chars] of Object.entries(event.sizes ?? {})) row.partChars[part] = (row.partChars[part] ?? 0) + Number(chars);
      for (const [part, chars] of Object.entries(event.innerSizes ?? {})) row.innerChars[part] = (row.innerChars[part] ?? 0) + Number(chars);
      // A repeat is the same job on the same cache scope; count how far its
      // prompt matched the previous one, which bounds any possible cache hit.
      if (event.scope && Array.isArray(event.prefix)) {
        const scopeKey = `${key}|${event.scope}`;
        const previous = lastPrefixByScope.get(scopeKey);
        if (previous) {
          row.repeats += 1;
          [2048, 4096, 8192, 16384].forEach((chars, index) => {
            if (event.prefix[index] !== null && event.prefix[index] === previous.prefix[index]) row.sharedPrefixChars[chars] += 1;
          });
          const parts = Object.entries(event.parts ?? {});
          const changed = parts.find(([part, hash]) => previous.parts?.[part] !== hash)?.[0] ?? "none";
          row.firstChangedPart[changed] = (row.firstChangedPart[changed] ?? 0) + 1;
        }
        lastPrefixByScope.set(scopeKey, { prefix:event.prefix, parts:event.parts ?? null });
      }
      modelCalls.set(key, row);
      continue;
    }
    if (event.event === CONVERSATION_ENDED) {
      conversationEndings[event.endedBy] = (conversationEndings[event.endedBy] ?? 0) + 1;
      continue;
    }
    // Replay captures are kept in the evidence file, not summarised here.
    if (event.event === "model-capture" || WORLD_WARNINGS.has(event.event)) continue;
    if (event.event === LIVED_NOW_FAILURE) {
      reconciliationFailures.push({
        phase:event.phase,source:event.source,threadId:event.threadId,
        code:event.code,detail:event.detail??null,
        diagnostics:event.diagnostics??null,
      });
      continue;
    }
    const key = `${event.phase}|${event.source}|${operationName(event)}`;
    const current = grouped.get(key) ?? {
      phase:event.phase,
      source:event.source,
      operation:operationName(event),
      calls:0,
      rowsRead:0,
      rowsWritten:0,
      queries:0,
    };
    const cost = numbers(event);
    current.calls += 1;
    current.rowsRead += cost.rowsRead;
    current.rowsWritten += cost.rowsWritten;
    current.queries += cost.queries;
    grouped.set(key, current);

    if (event.event === "world-state-cost") {
      worldRowsRead += cost.rowsRead;
      for (const item of event.statements ?? []) {
        const row = statements.get(item.statement) ?? { statement:item.statement, rowsRead:0, queries:0, operations:new Set() };
        row.rowsRead += Number(item.rowsRead ?? 0);
        row.queries += Number(item.queries ?? 0);
        row.operations.add(operationName(event));
        statements.set(item.statement, row);
      }
    }
    if (event.event === "world-state-cost" && event.path === "/internal/lived-encounter") {
      encounters.push(cost.rowsRead);
    }
  }
  const slope = encounters.length < 2
    ? null
    : (encounters.at(-1) - encounters[0]) / (encounters.length - 1);
  return Object.freeze({
    operations:Object.freeze([...grouped.values()]),
    encounterRowsRead:Object.freeze(encounters),
    encounterSlopeRowsReadPerTurn:slope,
    reconciliationFailures:Object.freeze(reconciliationFailures),
    modelCalls:Object.freeze([...modelCalls.values()].sort((a, b) => b.inputTokens - a.inputTokens)),
    conversationEndings:Object.freeze(conversationEndings),
    worldRowsRead,
    statements:Object.freeze([...statements.values()].sort((a, b) => b.rowsRead - a.rowsRead)
      .map((row) => Object.freeze({ ...row, operations:[...row.operations].sort() }))),
  });
}

function findCostEvents(value, sink) {
  if (value === null || value === undefined) return;
  if (typeof value === "string") {
    const text = value.trim();
    if (!text.startsWith("{")) return;
    try { findCostEvents(JSON.parse(text), sink); } catch {}
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) findCostEvents(item, sink);
    return;
  }
  if (typeof value !== "object") return;
  if (COST_EVENTS.has(value.event) || value.event === MODEL_CALL || value.event === CONVERSATION_ENDED
    || value.event === "model-capture" || WORLD_WARNINGS.has(value.event)) sink(value);
  if (value.event === LIVED_NOW_FAILURE) sink({
    event:LIVED_NOW_FAILURE,
    threadId:value.threadId??null,
    code:value.code??null,
    detail:value.detail??null,
    diagnostics:{
      stage:value.diagnostics?.stage??null,
      errorName:value.diagnostics?.errorName??null,
      retryable:value.diagnostics?.retryable??null,
      httpStatus:value.diagnostics?.httpStatus??null,
      providerErrorCode:value.diagnostics?.providerErrorCode??null,
      providerErrorType:value.diagnostics?.providerErrorType??null,
      actionHint:value.diagnostics?.actionHint??null,
    },
  });
  for (const nested of Object.values(value)) findCostEvents(nested, sink);
}

function consumeLines(stream, onLine) {
  let pending = "";
  stream.setEncoding("utf8");
  stream.on("data", (chunk) => {
    pending += chunk;
    for (;;) {
      const newline = pending.indexOf("\n");
      if (newline < 0) break;
      const line = pending.slice(0, newline);
      pending = pending.slice(newline + 1);
      onLine(line);
    }
  });
  stream.on("end", () => {
    if (pending) onLine(pending);
  });
}

async function gitContext(repoRoot) {
  const [{ stdout:branch }, { stdout:head }, { stdout:status }] = await Promise.all([
    execFile("git", ["branch", "--show-current"], { cwd:repoRoot, encoding:"utf8" }),
    execFile("git", ["rev-parse", "HEAD"], { cwd:repoRoot, encoding:"utf8" }),
    execFile("git", ["status", "--porcelain"], { cwd:repoRoot, encoding:"utf8" }),
  ]);
  return Object.freeze({
    branch:branch.trim(),
    head:head.trim(),
    clean:status.trim() === "",
  });
}

async function requireResolvedConfigs(repoRoot, environment) {
  const configs = {};
  for (const service of SERVICES) {
    const path = resolve(repoRoot, ".fibre", "cloudflare", environment, "wrangler", `${service}.jsonc`);
    try { await access(path); }
    catch {
      throw new Error(
        `resolved ${environment} config is missing for ${service}; deploy/prepare that environment once before measuring`,
      );
    }
    configs[service] = path;
  }
  return Object.freeze(configs);
}

function startTail({ repoRoot, source, configPath, record }) {
  const child = spawn("npx", [
    "--yes",
    "wrangler@4.126.0",
    "tail",
    "--config", configPath,
    "--format", "json",
  ], {
    cwd:repoRoot,
    stdio:["ignore", "pipe", "pipe"],
  });

  consumeLines(child.stdout, (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    try {
      findCostEvents(JSON.parse(trimmed), (event) => record(source, event));
    } catch {}
  });
  consumeLines(child.stderr, (line) => {
    if (/error|failed/iu.test(line)) process.stderr.write(`[${source}] ${line}\n`);
  });
  return child;
}

async function stopTails(children) {
  for (const child of children) {
    if (child.exitCode === null) child.kill("SIGINT");
  }
  await Promise.all(children.map((child) => new Promise((resolvePromise) => {
    if (child.exitCode !== null) return resolvePromise();
    child.once("exit", resolvePromise);
    setTimeout(() => {
      if (child.exitCode === null) child.kill("SIGTERM");
      resolvePromise();
    }, 3000).unref();
  })));
}

async function runMeeting(repoRoot, environment) {
  await new Promise((resolvePromise, reject) => {
    const child = spawn(process.execPath, [
      "tools/meet/thread-meet.mjs",
      "--env", environment,
      "--list",
    ], {
      cwd:repoRoot,
      stdio:"inherit",
    });
    child.once("error", reject);
    child.once("exit", (code, signal) => {
      if (code === 0 || signal === "SIGINT") resolvePromise();
      else reject(new Error(`Thread meeting exited with code ${code}`));
    });
  });
}

function render(summary) {
  const lines = ["", "Fibre infrastructure measurement", ""];
  for (const row of summary.operations) {
    lines.push(
      `${row.phase.padEnd(16)} ${row.source.padEnd(20)} ${row.operation.padEnd(42)} calls=${String(row.calls).padStart(2)} read=${String(row.rowsRead).padStart(6)} write=${String(row.rowsWritten).padStart(5)} queries=${String(row.queries).padStart(4)}`,
    );
  }
  if (summary.encounterRowsRead.length > 0) {
    lines.push("");
    lines.push(`Encounter DO rows read: ${summary.encounterRowsRead.join(" → ")}`);
    if (summary.encounterSlopeRowsReadPerTurn !== null) {
      lines.push(`Encounter slope: ${summary.encounterSlopeRowsReadPerTurn.toFixed(2)} rows/turn`);
    }
  }
  if (summary.modelCalls?.length) {
    lines.push("", "Model calls by port and cognitive job (tokens; share of input read from / written to the provider cache)");
    for (const row of summary.modelCalls) {
      const cached = row.inputTokens === 0 ? 0 : (100 * row.cachedInputTokens) / row.inputTokens;
      const written = row.inputTokens === 0 ? 0 : (100 * row.cacheWriteTokens) / row.inputTokens;
      const shared = Object.entries(row.sharedPrefixChars).map(([chars, count]) => `${Number(chars) / 1024}k:${count}`).join(" ");
      const firstChange = Object.entries(row.firstChangedPart).map(([part, count]) => `${part}:${count}`).join(" ") || "-";
      lines.push(`${row.port.padEnd(10)} ${row.kind.padEnd(36)} calls=${String(row.calls).padStart(4)} input=${String(row.inputTokens).padStart(9)} per-call=${String(Math.round(row.inputTokens / row.calls)).padStart(6)} cached=${cached.toFixed(1).padStart(5)}% written=${written.toFixed(1).padStart(5)}% output=${String(row.outputTokens).padStart(7)} repeats=${String(row.repeats).padStart(3)} same-prefix ${shared} first-change ${firstChange}`);
      const total = Object.values(row.partChars ?? {}).reduce((sum, chars) => sum + chars, 0);
      if (total > 0) {
        const largest = Object.entries(row.partChars).sort((a, b) => b[1] - a[1]).slice(0, 5)
          .map(([part, chars]) => `${part} ${Math.round(chars / row.calls)} (${Math.round((100 * chars) / total)}%)`).join(" · ");
        lines.push(`${"".padEnd(10)} ${"".padEnd(36)} chars/call by part: ${largest}`);
      }
      const inner = Object.entries(row.innerChars ?? {}).sort((a, b) => b[1] - a[1]).slice(0, 6)
        .map(([part, chars]) => `${part} ${Math.round(chars / row.calls)}`).join(" · ");
      if (inner !== "") lines.push(`${"".padEnd(10)} ${"".padEnd(36)} inside: ${inner}`);
    }
  }
  if (summary.statements?.length) {
    const named = summary.statements.reduce((sum, row) => sum + row.rowsRead, 0);
    lines.push("", `World rows read by statement (${summary.worldRowsRead} read; the heaviest statements of each operation account for ${named})`);
    for (const row of summary.statements.slice(0, 30)) {
      const share = summary.worldRowsRead === 0 ? 0 : (100 * row.rowsRead) / summary.worldRowsRead;
      lines.push(`${String(row.rowsRead).padStart(9)} ${share.toFixed(1).padStart(5)}% ${String(row.queries).padStart(6)}× ${Math.round(row.rowsRead / row.queries).toString().padStart(6)}/q  ${row.statement}`);
      lines.push(`${"".padEnd(36)}in ${row.operations.slice(0, 4).join(", ")}`);
    }
  }
  const endings = Object.entries(summary.conversationEndings ?? {});
  if (endings.length > 0) {
    lines.push("", "Live conversations ended by: " + endings.map(([how, count]) => `${how} ${count}`).join(" · "));
  }
  if (summary.reconciliationFailures?.length) {
    lines.push("", "LivedNow reconciliation failures:");
    for (const failure of summary.reconciliationFailures) {
      lines.push(`${failure.phase}: ${failure.threadId} · ${failure.code} · ${failure.diagnostics?.stage??"unknown stage"} · ${failure.detail??"no detail"}`);
    }
  }
  return `${lines.join("\n")}\n`;
}

async function promptAction(terminal, label) {
  process.stdout.write(`\n${label}\n`);
  await terminal.question("Press Enter when done, or type s to skip: ");
  await sleep(1500);
}

async function main(argv) {
  const options = parseArgs(argv);
  const repoRoot = repoRootFrom(import.meta.url);
  const git = await gitContext(repoRoot);
  const configs = await requireResolvedConfigs(repoRoot, options.environment);
  let terminal = null;
  const events = [];
  let phase = "startup";
  const record = (source, event) => {
    events.push(Object.freeze({
      ...structuredClone(event),
      source,
      phase,
      observedAt:new Date().toISOString(),
    }));
  };
  const tails = SERVICES.map((source) => startTail({
    repoRoot,
    source,
    configPath:configs[source],
    record,
  }));

  const stamp = new Date().toISOString().replaceAll(":", "-");
  const outputPath = resolve(repoRoot, ".fibre", "infra-measure", `fibre-infra-measurement-${stamp}.json`);
  process.stdout.write(
    `Fibre infra measure · ${options.environment}\nbranch ${git.branch}\nhead   ${git.head}\nworking tree ${git.clean ? "clean" : "DIRTY (measurement continues)"}\n\n`,
  );

  let failure = null;
  try {
    await sleep(3000);
    if (tails.some((child) => child.exitCode !== null)) {
      throw new Error("Cloudflare tail failed to start; check the messages above");
    }

    phase = "idle";
    await idleCountdown(options.idleSeconds);

    if (options.observeSeconds>0) {
      phase="world-life-wave";
      process.stdout.write("\nWorld life wave window: run world-life:wave --apply in another terminal.\n");
      await idleCountdown(options.observeSeconds);
    }

    if (!options.skipMeeting) {
      phase = "meeting";
      process.stdout.write("\nChoose a Thread and have a few natural turns. Type :q when done.\n\n");
      await runMeeting(repoRoot, options.environment);
      await sleep(1500);
    }

    // Unattended (no terminal to answer), the Admin steps are skipped rather
    // than waited on, so the measurement is still written.
    if (!options.skipAdmin && process.stdin.isTTY === true) {
      terminal = createInterface({ input:process.stdin, output:process.stdout });
      process.stdout.write("\nUse one Admin tab for these measurements; leave other Admin tabs closed or idle.\n");
      phase = "threads";
      await promptAction(terminal, "Open the Admin Threads page once.");
      phase = "thread";
      await promptAction(terminal, "Open one Thread once. Do not press Check health yet.");
      phase = "health";
      await promptAction(terminal, "Optional: click Check health once, or type s to skip.");
      phase = "health-repeat";
      await promptAction(terminal, "If health was checked, click Refresh health once. Otherwise type s to skip.");
      phase = "activity";
      await promptAction(terminal, "From the Thread page, click Activity ↗ once. It should open Raw Activity.");
    }
  } catch (error) {
    failure = error;
  } finally {
    phase = "settle";
    await sleep(2000);
    await stopTails(tails);
    terminal?.close();
  }

  const summary = summarizeCosts(events);
  const payload = Object.freeze({
    contract:"fibre-infra-measurement-v0.1",
    environment:options.environment,
    git,
    observedAt:new Date().toISOString(),
    events,
    summary,
    failure:failure === null ? null : String(failure?.message ?? failure),
  });
  await mkdir(dirname(outputPath), { recursive:true });
  await writeFile(outputPath, `${JSON.stringify(payload, null, 2)}\n`);
  process.stdout.write(render(summary));
  process.stdout.write(`\nEvidence: ${outputPath}\n`);
  if (failure !== null) throw failure;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
