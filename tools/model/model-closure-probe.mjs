// Whether a reader following a story holds questions and finds them answered,
// before closure is built (claude/closure-design.md; Guy, Dec 8: "the key for
// closure is the answering of a question ... we follow clues until we
// understand something, or are told"). Recorded readings from rehearsals are
// replayed in order, one Thread and one book at a time, each sitting shown the
// questions that reader still holds about the story, and asked:
//   which are answered now (the answer in a few words; worked out, or told);
//   which new ones opened (at most two), and whom or what each bears on;
//   whether an answer it had accepted came apart;
//   how those it met in the pages struck it (admire, ordinary, dislike).
// World keeps at most three open questions per story; the oldest is dropped
// when a fourth opens, as an untended question is forgotten.
// Measurement only; evidence stays in .fibre/closure-probe/.
//
//   npm run model:closure-probe -- --run <fast-forward dir> [--run <dir> …] [--model provider:model]
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { createHash } from "node:crypto";
import { loadDeploymentManifest, resolveServiceDeployment } from "../deployment/deployment-manifest.mjs";
import { reasoningIntegrationFor, selectReasoningIntegration } from "../../infra/deployments/integration-selection.mjs";
import { parseModelSpec } from "../../infra/deployments/model-certifications.mjs";
import { promptFor } from "../../services/world-kernel/src/cognition-prompts.mjs";
import { pool } from "./model-recorded-requests.mjs";
import { asSitting } from "./model-reading-probe.mjs";
import { withStandIns } from "../../integrations/ai/reasoning/stand-ins.mjs";

const PROMPT = "encounter.reading";
export const OPEN_PER_STORY = 3;
export const NEW_PER_SITTING = 2;
export const STRUCK = Object.freeze(["admire", "ordinary", "dislike"]);
const QUESTIONS_LINE = [
  "story.openQuestions, when present, are questions this Thread has been holding about what it is reading, in its own words: what it is waiting to understand or see happen, each with whom or what it bears on.",
  "Set questions.answered: those of story.openQuestions these pages answer for this Thread, by index, each with the answer in a few words, and how: worked_out (it put the clues together itself) or told (the pages say it outright). Only what these pages settle; most sittings settle little or nothing.",
  "Set questions.opened: at most two new questions these pages leave this Thread holding, in its own words, each with the people, creatures or things it bears on; none when nothing new is in doubt for it.",
  "Set questions.cameApart: indexes of story.settledAnswers these pages show were wrong after all.",
  "Set struck: how those it met in these pages struck this Thread by what they did or said: admire, ordinary or dislike; only those who did something here.",
].join("\n");

// The prompt and schema asking for questions and how those met struck it.
export function askingQuestions(systemPrompt, schema) {
  const copy = structuredClone(schema);
  const words = { type: "string", minLength: 1, maxLength: 160 };
  copy.properties = { ...copy.properties,
    questions: { type: "object", additionalProperties: false, required: ["answered", "opened", "cameApart"], properties: {
      answered: { type: "array", maxItems: OPEN_PER_STORY, items: { type: "object", additionalProperties: false, required: ["index", "answer", "how"],
        properties: { index: { type: "integer", minimum: 0 }, answer: words, how: { type: "string", enum: ["worked_out", "told"] } } } },
      opened: { type: "array", maxItems: NEW_PER_SITTING, items: { type: "object", additionalProperties: false, required: ["question", "about"],
        properties: { question: words, about: { type: "array", maxItems: 3, items: { type: "string", minLength: 1, maxLength: 60 } } } } },
      cameApart: { type: "array", maxItems: 3, items: { type: "integer", minimum: 0 } } } },
    struck: { type: "array", maxItems: 4, items: { type: "object", additionalProperties: false, required: ["who", "struck"],
      properties: { who: { type: "string", minLength: 1, maxLength: 60 }, struck: { type: "string", enum: [...STRUCK] } } } } };
  copy.required = [...(copy.required ?? []), "questions", "struck"];
  return { systemPrompt: `${systemPrompt}\n${QUESTIONS_LINE}`, schema: copy };
}

// What a reader holds of a story, carried from one sitting to the next: its
// open questions (at most three, the oldest forgotten first) and the answers
// it accepted, any of which a later sitting may undo.
export function carryStory(story, answer, sitting) {
  const open = [...story.open], settled = [...story.settled], events = [];
  const answered = new Set();
  for (const item of answer?.questions?.answered ?? []) {
    const question = open[item.index];
    if (question === undefined || answered.has(item.index)) continue;
    answered.add(item.index);
    settled.push({ ...question, answer: item.answer, how: item.how, settledAt: sitting });
    events.push({ kind: "answered", how: item.how, heldFor: sitting - question.since, question: question.question, answer: item.answer });
  }
  // Indexes are of the answers it was shown: the latest three it had accepted.
  const shown = Math.max(0, story.settled.length - 3);
  const reopened = [];
  for (const index of new Set((answer?.questions?.cameApart ?? []).map((i) => i + shown))) {
    const undone = index < story.settled.length ? settled[index] : undefined;
    if (undone === undefined) continue;
    reopened.push(index);
    events.push({ kind: "came_apart", question: undone.question });
  }
  let next = open.filter((_, index) => !answered.has(index));
  next.push(...reopened.map((index) => ({ question: settled[index].question, about: settled[index].about, since: sitting })));
  for (const item of (answer?.questions?.opened ?? []).slice(0, NEW_PER_SITTING)) {
    next.push({ question: item.question, about: [...item.about], since: sitting });
    events.push({ kind: "opened", question: item.question });
  }
  while (next.length > OPEN_PER_STORY) events.push({ kind: "forgotten", question: next.shift().question });
  return { open: next, settled: settled.filter((_, index) => !reopened.includes(index)), events };
}

// How a story stands in the reader's mind, as cognition is shown it.
export const storyInMind = (story) => ({
  ...(story.open.length ? { openQuestions: story.open.map(({ question, about }) => ({ question, about })) } : {}),
  ...(story.settled.length ? { settledAnswers: story.settled.slice(-3).map(({ question, answer }) => ({ question, answer })) } : {}),
});

function args(argv) {
  const o = { runs: [], model: null, concurrency: 4 };
  for (let i = 0; i < argv.length; i += 2) {
    const [name, value] = [argv[i], argv[i + 1]];
    if (name === "--run") o.runs.push(value); else if (name === "--model") o.model = value;
    else if (name === "--concurrency") o.concurrency = Number(value); else throw new Error(`unknown option ${name}`);
  }
  if (o.runs.length === 0) throw new Error("usage: model:closure-probe -- --run <fast-forward dir> [--run <dir> …] [--model provider:model]");
  return o;
}
const digest = (value) => createHash("sha256").update(JSON.stringify(value)).digest("hex");

// One Thread's recorded sittings with one book, in the order they were read.
async function storiesIn(dir) {
  const stories = new Map();
  for (const line of (await readFile(join(dir, "events.jsonl"), "utf8")).split("\n")) {
    if (!line.startsWith('{"event":"model-capture"') || !line.includes(`"prompt":"${PROMPT}@`)) continue;
    const capture = JSON.parse(JSON.parse(line).capture);
    if (!capture.responseSchema || !capture.input?.book?.title) continue;
    const key = `${dir}|${capture.input.thread?.threadId}|${capture.input.book.title}`;
    stories.set(key, [...(stories.get(key) ?? []), { ...capture, input: asSitting(capture.input) }]);
  }
  return [...stories.values()].filter((sittings) => sittings.length >= 2);
}

async function main() {
  const o = args(process.argv.slice(2));
  const root = resolve(new URL("../..", import.meta.url).pathname);
  const out = join(root, ".fibre/closure-probe");
  await mkdir(join(out, "cache"), { recursive: true });
  const prompt = promptFor(PROMPT);
  const stories = (await Promise.all(o.runs.map((run) => storiesIn(resolve(run))))).flat();
  if (stories.length === 0) { console.log("no Thread read the same book twice in these runs"); return; }
  const manifest = await loadDeploymentManifest(join(root, "infra/deployments/environments/cloudflare.yaml"));
  const base = resolveServiceDeployment(manifest, "world-kernel").integrations.encounter;
  const spec = parseModelSpec(o.model ?? `${base.provider}:${base.config.model}`);
  const adapter = withStandIns(selectReasoningIntegration(reasoningIntegrationFor(spec.provider, spec.model,
    { ...(spec.provider === base.provider ? base.config : { maxOutputTokens: 8000 }), ...spec.settings }), { environment: process.env }));
  const ask = async (systemPrompt, input, responseSchema) => {
    const file = join(out, "cache", `${digest({ model: spec.label, systemPrompt, input, responseSchema })}.json`);
    try { return JSON.parse(await readFile(file, "utf8")); } catch {}
    try {
      const { output } = await adapter.invoke({ systemPrompt, input, responseSchema,
        clientRequestId: `closure-probe_${digest(input).slice(0, 24)}`, latency: "minutes" });
      await writeFile(file, JSON.stringify({ output }));
      return { output };
    } catch (error) { return { error: String(error?.message ?? error).slice(0, 200) }; }
  };
  console.log(`${PROMPT}@${prompt.version} with questions: ${stories.length} stories, ${stories.reduce((n, s) => n + s.length, 0)} sittings · model ${spec.label}`);
  const followed = await pool(stories, o.concurrency, async (sittings) => {
    let story = { open: [], settled: [] };
    const log = [];
    for (const [index, sitting] of sittings.entries()) {
      const asked = askingQuestions(prompt.text, sitting.responseSchema);
      const input = { ...sitting.input, story: storyInMind(story) };
      const answer = await ask(asked.systemPrompt, input, asked.schema);
      if (answer.error) { log.push({ index, error: answer.error }); break; }
      story = carryStory(story, answer.output, index);
      log.push({ index, events: story.events, struck: answer.output.struck ?? [], open: story.open.length });
    }
    return { threadId: sittings[0].input.thread?.threadId, title: sittings[0].input.book.title, sittings: sittings.length, log,
      stillOpen: story.open.map((q) => ({ question: q.question, heldFor: sittings.length - 1 - q.since })) };
  });

  const all = followed.flatMap((s) => s.log.filter((l) => !l.error));
  const events = all.flatMap((l) => l.events);
  const count = (kind) => events.filter((e) => e.kind === kind).length;
  const answered = events.filter((e) => e.kind === "answered");
  const pct = (v) => `${Math.round(100 * v)}%`;
  console.log(`\n${all.length} sittings followed (${followed.filter((s) => s.log.some((l) => l.error)).length} stories cut short by an error)`);
  console.log(`  questions opened ${count("opened")} · answered ${answered.length} (worked out ${answered.filter((e) => e.how === "worked_out").length}, told ${answered.filter((e) => e.how === "told").length}) · came apart ${count("came_apart")} · forgotten (crowded out) ${count("forgotten")}`);
  console.log(`  sittings that answered something ${pct(all.filter((l) => l.events.some((e) => e.kind === "answered")).length / Math.max(1, all.length))} · that opened something ${pct(all.filter((l) => l.events.some((e) => e.kind === "opened")).length / Math.max(1, all.length))}`);
  const held = answered.map((e) => e.heldFor);
  console.log(`  sittings a question was held before its answer: mean ${(held.reduce((a, b) => a + b, 0) / Math.max(1, held.length)).toFixed(1)} · answered the same sitting it opened: ${held.filter((h) => h === 0).length}`);
  const pinned = followed.flatMap((s) => s.stillOpen.filter((q) => q.heldFor >= 5));
  console.log(`  still open at the end: ${followed.reduce((n, s) => n + s.stillOpen.length, 0)} · held 5+ sittings unanswered (pinned): ${pinned.length}`);
  console.log("\nby story (reader · book · sittings → opened/answered/apart · questions held at the end):");
  for (const s of followed) {
    const ev = s.log.flatMap((l) => l.events ?? []);
    const n = (k) => ev.filter((e) => e.kind === k).length;
    console.log(`  ${String(s.threadId).slice(4, 10)} · ${s.title.slice(0, 30).padEnd(30)} · ${s.sittings} → ${n("opened")}/${n("answered")}/${n("came_apart")} · ${s.stillOpen.map((q) => JSON.stringify(q.question.slice(0, 60))).join(" | ") || "none"}`);
  }
  // The same book, different readers: their questions and how its people struck them.
  const byBook = new Map();
  for (const s of followed) byBook.set(s.title, [...(byBook.get(s.title) ?? []), s]);
  for (const [title, readers] of byBook) {
    if (new Set(readers.map((r) => r.threadId)).size < 2) continue;
    console.log(`\n${title.slice(0, 40)} — different readers:`);
    for (const r of readers) {
      const opened = r.log.flatMap((l) => (l.events ?? []).filter((e) => e.kind === "opened").map((e) => e.question)).slice(0, 4);
      const struck = new Map(); for (const l of r.log) for (const s of l.struck ?? []) struck.set(s.who, s.struck);
      console.log(`  ${String(r.threadId).slice(4, 10)} asked: ${opened.map((q) => JSON.stringify(q.slice(0, 70))).join(" · ") || "nothing"}`);
      console.log(`         struck by: ${[...struck].slice(0, 6).map(([who, how]) => `${who} ${how}`).join(" · ") || "no one"}`);
    }
  }
  const examples = answered.slice(0, 6).map((e) => `  ${e.how}: ${JSON.stringify(e.question.slice(0, 70))} → ${JSON.stringify(e.answer.slice(0, 70))}`);
  if (examples.length) console.log(`\nanswers, for example:\n${examples.join("\n")}`);
  const stamp = new Date().toISOString().replaceAll(":", "-");
  await writeFile(join(out, `closure-probe-${stamp}.json`), JSON.stringify({ runs: o.runs, model: spec.label, followed }, null, 2));
  console.log(`\nreading it: questions should be few and the reader's own (two readers of a book ask differently); answers should come now and then, not every sitting; both worked out and told should occur; few should pin; attitudes toward the story's people should form and differ by reader.`);
  console.log(`evidence: .fibre/closure-probe/closure-probe-${stamp}.json`);
}

if (process.argv[1] && import.meta.url === new URL(`file://${resolve(process.argv[1])}`).href) {
  main().catch((error) => { console.error(error?.message ?? error); process.exitCode = 1; });
}
