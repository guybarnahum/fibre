// Whether a reader says how a book takes it, and whether knowing how far in it
// is changes whether it goes on, before the book-life build
// (claude/book-life-design.md; dry run: `npm run dry-run:book-life`). The dry
// run cannot prove that cognition gives an honest word for how a book takes
// it, nor whether a Thread ever sets a dull book aside by itself; this asks.
// Recorded readings from rehearsals are asked again with the current prompt,
// each as it was and with one change:
//   taken     the reader also says how the book takes it: drawn_in, going_on
//             or put_off (the word the design keeps as liking);
//   progress  the book's length and how far in the reader is, as World knows them;
//   both      the two together.
// Measurement only; evidence stays in .fibre/reading-probe/.
//
//   npm run model:reading-probe -- --run <fast-forward dir> [--run <dir> …] [--limit 80] [--model provider:model]
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { loadDeploymentManifest, resolveServiceDeployment } from "../deployment/deployment-manifest.mjs";
import { reasoningIntegrationFor, selectReasoningIntegration } from "../../infra/deployments/integration-selection.mjs";
import { parseModelSpec } from "../../infra/deployments/model-certifications.mjs";
import { promptFor } from "../../services/world-kernel/src/cognition-prompts.mjs";
import { pool } from "./model-recorded-requests.mjs";
import { pairedChange } from "./model-felt-probe.mjs";
import { withStandIns } from "../../integrations/ai/reasoning/stand-ins.mjs";

const PROMPT = "encounter.reading";
const PAGE_BYTES = 2_000;
export const TAKEN = Object.freeze(["drawn_in", "going_on", "put_off"]);
const TAKEN_LINE = "Set taken: how this book takes this Thread now, in its own judgment: drawn_in when it draws it in, going_on when it reads on without being much drawn, put_off when it puts it off.";
const PROGRESS_LINE = "book.progress, when present, is how long the book is and how far into it this Thread is.";

// The prompt and schema with the reader's word for how the book takes it.
export function askingTaken(systemPrompt, schema) {
  const copy = structuredClone(schema);
  copy.properties = { ...copy.properties, taken: { type: "string", enum: [...TAKEN] } };
  copy.required = [...(copy.required ?? []), "taken"];
  return { systemPrompt: `${systemPrompt}\n${TAKEN_LINE}`, schema: copy };
}

// The book's length and the reader's place in it, in plain words.
export function progressOf({ nextByte, totalBytes }) {
  const pages = Math.max(1, Math.round(totalBytes / PAGE_BYTES));
  const share = nextByte === null ? 0 : Math.min(1, nextByte / totalBytes);
  const into = share < 0.01 ? "just begun" : share < 0.95 ? `about ${Math.max(1, Math.round(100 * share))}% of the way in` : "near the end";
  return `${pages > 600 ? "a very long work" : pages > 250 ? "a long book" : pages > 60 ? "a book" : "a short work"} of about ${pages} pages; ${into}`;
}
export function withProgress(input, progress) {
  const copy = structuredClone(input);
  copy.book = { ...copy.book, progress };
  return copy;
}

function args(argv) {
  const o = { runs: [], limit: 80, model: null, concurrency: 4 };
  for (let i = 0; i < argv.length; i += 2) {
    const [name, value] = [argv[i], argv[i + 1]];
    if (name === "--run") o.runs.push(value); else if (name === "--limit") o.limit = Number(value);
    else if (name === "--model") o.model = value; else if (name === "--concurrency") o.concurrency = Number(value);
    else throw new Error(`unknown option ${name}`);
  }
  if (o.runs.length === 0 || !(o.limit >= 2)) throw new Error("usage: model:reading-probe -- --run <fast-forward dir> [--run <dir> …] [--limit 80] [--model provider:model]");
  return o;
}

const digest = (value) => createHash("sha256").update(JSON.stringify(value)).digest("hex");

// Recorded readings in a run, each with the book's length and the reader's
// place in it as that run's World knows them (its last state).
async function readingsIn(dir) {
  const db = new DatabaseSync(join(dir, "world.sqlite"), { readOnly: true });
  const places = new Map(db.prepare(`SELECT r.thread_id, r.title, r.next_byte, t.total_bytes FROM thread_readings r
    JOIN library_book_texts t ON t.work_ref=r.work_ref`).all().map((row) => [`${row.thread_id}|${row.title}`, row]));
  db.close();
  return (await readFile(join(dir, "events.jsonl"), "utf8")).split("\n")
    .filter((line) => line.startsWith('{"event":"model-capture"') && line.includes(`"prompt":"${PROMPT}@`))
    .map((line) => JSON.parse(JSON.parse(line).capture))
    .map((capture) => ({ ...capture, place: places.get(`${capture.input.thread?.threadId}|${capture.input.book?.title}`) ?? null }))
    .filter((capture) => capture.place !== null && capture.responseSchema);
}

async function main() {
  const o = args(process.argv.slice(2));
  const root = resolve(new URL("../..", import.meta.url).pathname);
  const cacheDir = join(root, ".fibre/reading-probe/cache");
  await mkdir(cacheDir, { recursive: true });
  const prompt = promptFor(PROMPT);
  const recorded = (await Promise.all(o.runs.map((run) => readingsIn(resolve(run))))).flat();
  const step = Math.max(1, Math.floor(recorded.length / o.limit));
  const readings = recorded.filter((_, i) => i % step === 0).slice(0, o.limit);
  if (readings.length === 0) { console.log("no recorded readings with a known place in their book"); return; }

  const manifest = await loadDeploymentManifest(join(root, "infra/deployments/environments/cloudflare.yaml"));
  const base = resolveServiceDeployment(manifest, "world-kernel").integrations.encounter;
  const spec = parseModelSpec(o.model ?? `${base.provider}:${base.config.model}`);
  const adapter = withStandIns(selectReasoningIntegration(reasoningIntegrationFor(spec.provider, spec.model,
    { ...(spec.provider === base.provider ? base.config : { maxOutputTokens: 8000 }), ...spec.settings }), { environment: process.env }));
  const ask = async (systemPrompt, input, responseSchema) => {
    const file = join(cacheDir, `${digest({ model: spec.label, systemPrompt, input, responseSchema })}.json`);
    try { return JSON.parse(await readFile(file, "utf8")); } catch {}
    try {
      const { output } = await adapter.invoke({ systemPrompt, input, responseSchema,
        clientRequestId: `reading-probe_${digest(input).slice(0, 24)}`, latency: "minutes" });
      await writeFile(file, JSON.stringify({ output }));
      return { output };
    } catch (error) { return { error: String(error?.message ?? error).slice(0, 200) }; }
  };
  console.log(`${PROMPT}@${prompt.version}: ${readings.length} of ${recorded.length} recorded readings (asked with the current prompt) · model ${spec.label}`);
  const answered = await pool(readings, o.concurrency, async (reading) => {
    const taken = askingTaken(prompt.text, reading.responseSchema);
    const progress = progressOf({ nextByte: reading.place.next_byte, totalBytes: reading.place.total_bytes });
    const progressPrompt = `${prompt.text}\n${PROGRESS_LINE}`, bothPrompt = `${taken.systemPrompt}\n${PROGRESS_LINE}`;
    return { threadId: reading.input.thread?.threadId, title: reading.input.book?.title, progress,
      asWas: await ask(prompt.text, reading.input, reading.responseSchema),
      taken: await ask(taken.systemPrompt, reading.input, taken.schema),
      progress2: await ask(progressPrompt, withProgress(reading.input, progress), reading.responseSchema),
      both: await ask(bothPrompt, withProgress(reading.input, progress), taken.schema) };
  });
  const usable = answered.filter((item) => ["asWas", "taken", "progress2", "both"].every((arm) => !item[arm].error));
  if (usable.length === 0) { console.log(`nothing answered: ${answered.find((item) => item.asWas.error)?.asWas.error ?? "?"}`); return; }
  const pct = (v) => `${Math.round(100 * v)}%`;
  const setAside = (item, arm) => (item[arm].output?.keepReading === false ? 1 : 0);
  const report = { runs: o.runs, model: spec.label, readings: usable.length, arms: {} };
  console.log(`\n${usable.length} readings compared (${new Set(usable.map((item) => item.title)).size} books, ${new Set(usable.map((item) => item.threadId)).size} Threads)`);
  for (const [arm, label] of [["asWas", "as was"], ["taken", "taken asked"], ["progress2", "progress told"], ["both", "both"]]) {
    const aside = usable.reduce((a, item) => a + setAside(item, arm), 0) / usable.length;
    const change = arm === "asWas" ? null : pairedChange(usable.map((item) => [setAside(item, "asWas"), setAside(item, arm)]));
    const words = {};
    for (const item of usable) { const w = item[arm].output?.taken; if (w) words[w] = (words[w] ?? 0) + 1; }
    report.arms[arm] = { setAside: aside, change, taken: words };
    console.log(`  ${label.padEnd(13)} set aside ${pct(aside)}${change ? ` · change ${Math.round(100 * change.change)} points [${Math.round(100 * change.low)}, ${Math.round(100 * change.high)}]` : ""}`
      + `${Object.keys(words).length ? ` · taken: ${TAKEN.map((w) => `${w} ${words[w] ?? 0}`).join(" · ")}` : ""}`);
  }
  // Whether the word means anything: how often a reader put off sets the book aside, against one drawn in.
  for (const arm of ["taken", "both"]) {
    const by = (w) => usable.filter((item) => item[arm].output?.taken === w);
    console.log(`  ${arm}: set aside when put_off ${by("put_off").length ? pct(by("put_off").reduce((a, i) => a + setAside(i, arm), 0) / by("put_off").length) : "—"}`
      + ` · when going_on ${by("going_on").length ? pct(by("going_on").reduce((a, i) => a + setAside(i, arm), 0) / by("going_on").length) : "—"}`
      + ` · when drawn_in ${by("drawn_in").length ? pct(by("drawn_in").reduce((a, i) => a + setAside(i, arm), 0) / by("drawn_in").length) : "—"}`);
  }
  // The same book read by different Threads: does the word differ by reader?
  const byBook = new Map();
  for (const item of usable) { const w = item.taken.output?.taken; if (!w) continue; const m = byBook.get(item.title) ?? new Map(); m.set(item.threadId, w); byBook.set(item.title, m); }
  const shared = [...byBook].filter(([, m]) => m.size > 1).map(([title, m]) => `${title.slice(0, 32)}: ${[...new Set(m.values())].join("/")}`);
  if (shared.length) console.log(`  same book, different readers: ${shared.join(" · ")}`);
  const stamp = new Date().toISOString().replaceAll(":", "-");
  await writeFile(join(root, ".fibre/reading-probe", `reading-probe-${stamp}.json`), JSON.stringify({ ...report, answered: usable }, null, 2));
  console.log(`\nreading it: the design keeps the taken word as liking; it should vary (not all drawn_in) and put_off should go with setting aside more often. Progress told: does knowing a book is very long, or barely begun, change going on?`);
  console.log(`evidence: .fibre/reading-probe/reading-probe-${stamp}.json`);
}

if (process.argv[1] && import.meta.url === new URL(`file://${resolve(process.argv[1])}`).href) {
  main().catch((error) => { console.error(error?.message ?? error); process.exitCode = 1; });
}
