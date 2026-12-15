// Role in Fibre: link 3 instrument for closure and their shoes: the questions a reader carries and whom it follows in the pages.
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
// Arms (Dec 8):
//   first     as above;
//   burning   true to life (Guy, Dec 8: "keep only 1-2, at most 3 burning
//             questions with staying power, if any deserve it"): a question
//             opens only when the reader burns to know, at most one a
//             sitting, tagged fate (what will happen to someone) or
//             understanding; one it no longer cares about goes cold;
//   shoes     burning, and the reader follows the people in the pages: what
//             each wants and fears, and what just happened to them in the
//             words World uses for a Thread's own life (their-shoes design);
//   felt      shoes, and at its next sitting the reader is told, among the
//             Body's words it already receives, what it feels for those it
//             followed: a stand-in for their-shoes (what happened to them,
//             felt through the reader's attitude toward them), to see whether
//             feeling for someone turns a reader toward their fate.
// Measurement only; evidence stays in .fibre/closure-probe/.
//
//   npm run model:closure-probe -- --run <fast-forward dir> [--run <dir> …] [--model provider:model] [--arms first,burning,shoes]
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { createHash } from "node:crypto";
import { loadDeploymentManifest, resolveServiceDeployment } from "../deployment/deployment-manifest.mjs";
import { reasoningIntegrationFor, selectReasoningIntegration } from "#infra/deployments/routing/integration-selection.mjs";
import { parseModelSpec } from "#infra/deployments/routing/model-certifications.mjs";
import { promptFor } from "#services/world-kernel/src/cognition-prompts.mjs";
import { pool } from "./model-recorded-requests.mjs";
import { asSitting } from "./model-reading-probe.mjs";
import { withStandIns } from "#integrations/ai/reasoning/stand-ins.mjs";

const PROMPT = "encounter.reading";
export const OPEN_PER_STORY = 3;
export const NEW_PER_SITTING = 2;
export const STRUCK = Object.freeze(["admire", "ordinary", "dislike"]);
// What happened to someone, in the words World uses for a Thread's own life.
export const HAPPENED = Object.freeze(["credited", "asked_advice", "corrected", "talked_over", "overlooked", "humiliated_publicly",
  "left_out", "parted_from_loved", "reunited_with_loved", "lost_someone", "achieved", "failed", "in_danger", "safe_again", "nothing_much"]);
const QUESTIONS_LINE = [
  "story.openQuestions, when present, are questions this Thread has been holding about what it is reading, in its own words: what it is waiting to understand or see happen, each with whom or what it bears on.",
  "Set questions.answered: those of story.openQuestions these pages answer for this Thread, by index, each with the answer in a few words, and how: worked_out (it put the clues together itself) or told (the pages say it outright). Only what these pages settle; most sittings settle little or nothing.",
  "Set questions.opened: at most two new questions these pages leave this Thread holding, in its own words, each with the people, creatures or things it bears on; none when nothing new is in doubt for it.",
  "Set questions.cameApart: indexes of story.settledAnswers these pages show were wrong after all.",
  "Set struck: how those it met in these pages struck this Thread by what they did or said: admire, ordinary or dislike; only those who did something here.",
].join("\n");

const BURNING_LINE = [
  "story.openQuestions, when present, are the questions this Thread has been carrying about what it is reading, in its own words, each with whom or what it bears on.",
  "Set questions.answered: those of story.openQuestions these pages answer for this Thread, by index, each with the answer in a few words, and how: worked_out (it put the clues together itself) or told (the pages say it outright). Only what these pages settle; most sittings settle little or nothing.",
  "Set questions.opened: a new question only when these pages leave this Thread burning to know something, a question it will carry with it until it is answered; usually there is none, and never more than one. Give whom or what it bears on, and its kind: fate (what will happen to someone) or understanding (how or why something is so).",
  "Set questions.goneCold: indexes of story.openQuestions this Thread no longer much cares about.",
  "Set questions.cameApart: indexes of story.settledAnswers these pages show were wrong after all.",
].join("\n");
const SHOES_LINE = [
  "Set people: those in these pages who did something or to whom something happened, at most three. For each: who; what they want and what they fear, as this Thread reads them; what just happened to them, as this Thread reads it, in one word: credited, asked_advice, corrected, talked_over, overlooked, humiliated_publicly, left_out, parted_from_loved, reunited_with_loved, lost_someone, achieved, failed, in_danger, safe_again or nothing_much; and how they struck this Thread: admire, ordinary or dislike.",
].join("\n");

// What the reading prompt asks itself from v7 (people) and v8 (questions),
// taken out so each arm asks only its own way.
export function withoutOwnAsking(systemPrompt, schema) {
  const copy = structuredClone(schema);
  for (const field of ["questions", "people", "struck"]) delete copy.properties?.[field];
  copy.required = (copy.required ?? []).filter((field) => !["questions", "people", "struck"].includes(field));
  const text = systemPrompt.split("\n").filter((line) => !/^(story\.openQuestions|Set questions\.|Set people:)/u.test(line)).join("\n");
  return { systemPrompt: text, schema: copy };
}

// The prompt and schema asking for questions and how those met struck it.
export function askingQuestions(recordedPrompt, recordedSchema, arm = "first") {
  const { systemPrompt, schema } = withoutOwnAsking(recordedPrompt, recordedSchema);
  if (arm !== "first") return askingBurning(systemPrompt, schema, arm === "shoes" || arm === "felt");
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
function askingBurning(systemPrompt, schema, shoes) {
  const copy = structuredClone(schema);
  const words = { type: "string", minLength: 1, maxLength: 160 }, index = { type: "integer", minimum: 0 };
  copy.properties = { ...copy.properties,
    questions: { type: "object", additionalProperties: false, required: ["answered", "opened", "goneCold", "cameApart"], properties: {
      answered: { type: "array", maxItems: OPEN_PER_STORY, items: { type: "object", additionalProperties: false, required: ["index", "answer", "how"],
        properties: { index, answer: words, how: { type: "string", enum: ["worked_out", "told"] } } } },
      opened: { type: "array", maxItems: 1, items: { type: "object", additionalProperties: false, required: ["question", "about", "kind"],
        properties: { question: words, about: { type: "array", maxItems: 3, items: { type: "string", minLength: 1, maxLength: 60 } },
          kind: { type: "string", enum: ["fate", "understanding"] } } } },
      goneCold: { type: "array", maxItems: OPEN_PER_STORY, items: index },
      cameApart: { type: "array", maxItems: 3, items: index } } },
    ...(shoes ? { people: { type: "array", maxItems: 3, items: { type: "object", additionalProperties: false,
      required: ["who", "wants", "fears", "happened", "struck"], properties: { who: { type: "string", minLength: 1, maxLength: 60 },
        wants: words, fears: words, happened: { type: "string", enum: [...HAPPENED] }, struck: { type: "string", enum: [...STRUCK] } } } } }
      : { struck: { type: "array", maxItems: 4, items: { type: "object", additionalProperties: false, required: ["who", "struck"],
        properties: { who: { type: "string", minLength: 1, maxLength: 60 }, struck: { type: "string", enum: [...STRUCK] } } } } }) };
  copy.required = [...(copy.required ?? []), "questions", shoes ? "people" : "struck"];
  return { systemPrompt: `${systemPrompt}\n${BURNING_LINE}${shoes ? `\n${SHOES_LINE}` : ""}`, schema: copy };
}

// Stand-in for their shoes (claude/their-shoes-design.md), for the probe only:
// what happened to someone the reader followed, felt through how they struck
// it. The build evaluates it through the reader's own regulation core.
const HARMED = new Set(["corrected", "talked_over", "overlooked", "humiliated_publicly", "left_out", "parted_from_loved", "lost_someone", "failed", "in_danger"]);
const HELPED = new Set(["credited", "asked_advice", "reunited_with_loved", "achieved", "safe_again"]);
const FOR_ONE_LIKED = { in_danger: (who) => `You are afraid for ${who}.`, lost_someone: (who) => `Your heart goes out to ${who}.`,
  parted_from_loved: (who) => `Your heart goes out to ${who}.`, failed: (who) => `You are sorry for ${who}.` };
export function feltFor(people = []) {
  const lines = [];
  for (const { who, happened, struck } of people) {
    if (struck === "admire" && HARMED.has(happened)) lines.push((FOR_ONE_LIKED[happened] ?? ((name) => `You feel ${name}'s sting as if it were yours.`))(who));
    else if (struck === "admire" && HELPED.has(happened)) lines.push(`You are glad for ${who}.`);
    else if (struck === "dislike" && HARMED.has(happened)) lines.push(`You are not sorry to see ${who} brought low.`);
    else if (struck === "dislike" && HELPED.has(happened)) lines.push(`It galls you that ${who} prospers.`);
  }
  return lines.slice(0, 2);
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
  const cold = new Set((answer?.questions?.goneCold ?? []).filter((index) => open[index] !== undefined && !answered.has(index)));
  for (const index of cold) events.push({ kind: "gone_cold", heldFor: sitting - open[index].since, question: open[index].question });
  let next = open.filter((_, index) => !answered.has(index) && !cold.has(index));
  next.push(...reopened.map((index) => ({ question: settled[index].question, about: settled[index].about, since: sitting })));
  for (const item of (answer?.questions?.opened ?? []).slice(0, NEW_PER_SITTING)) {
    next.push({ question: item.question, about: [...item.about], since: sitting, ...(item.kind ? { kind: item.kind } : {}) });
    events.push({ kind: "opened", question: item.question, ...(item.kind ? { questionKind: item.kind } : {}) });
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
  const o = { runs: [], model: null, concurrency: 4, arms: ["burning", "shoes"] };
  for (let i = 0; i < argv.length; i += 2) {
    const [name, value] = [argv[i], argv[i + 1]];
    if (name === "--run") o.runs.push(value); else if (name === "--model") o.model = value;
    else if (name === "--concurrency") o.concurrency = Number(value);
    else if (name === "--arms") o.arms = value.split(",").filter((arm) => ["first", "burning", "shoes", "felt"].includes(arm));
    else throw new Error(`unknown option ${name}`);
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
  const pct = (v) => `${Math.round(100 * v)}%`;
  const report = {};
  for (const arm of o.arms) {
    const followed = await pool(stories, o.concurrency, async (sittings) => {
      let story = { open: [], settled: [] }, feeling = [];
      const log = [];
      for (const [index, sitting] of sittings.entries()) {
        const asked = askingQuestions(prompt.text, sitting.responseSchema, arm);
        const input = { ...sitting.input, story: storyInMind(story),
          ...(arm === "felt" && feeling.length ? { body: [...(sitting.input.body ?? []), ...feeling] } : {}) };
        const answer = await ask(asked.systemPrompt, input, asked.schema);
        if (answer.error) { log.push({ index, error: answer.error }); break; }
        story = carryStory(story, answer.output, index);
        feeling = feltFor(answer.output.people);
        log.push({ index, events: story.events, open: story.open.length,
          struck: answer.output.struck ?? (answer.output.people ?? []).map(({ who, struck }) => ({ who, struck })),
          people: answer.output.people ?? [], felt: arm === "felt" ? input.body ?? [] : [] });
      }
      return { threadId: sittings[0].input.thread?.threadId, title: sittings[0].input.book.title, sittings: sittings.length, log,
        stillOpen: story.open.map((q) => ({ question: q.question, kind: q.kind ?? null, heldFor: sittings.length - 1 - q.since })) };
    });
    report[arm] = followed;
    const all = followed.flatMap((s) => s.log.filter((l) => !l.error));
    const events = all.flatMap((l) => l.events);
    const count = (kind) => events.filter((e) => e.kind === kind).length;
    const answered = events.filter((e) => e.kind === "answered");
    const opened = events.filter((e) => e.kind === "opened");
    console.log(`\n■ ${arm}: ${all.length} sittings followed (${followed.filter((s) => s.log.some((l) => l.error)).length} stories cut short by an error)`);
    console.log(`  opened ${opened.length} (${(opened.length / Math.max(1, all.length)).toFixed(2)} a sitting${opened.some((e) => e.questionKind) ? `; fate ${opened.filter((e) => e.questionKind === "fate").length}, understanding ${opened.filter((e) => e.questionKind === "understanding").length}` : ""})`
      + ` · answered ${answered.length} (worked out ${answered.filter((e) => e.how === "worked_out").length}, told ${answered.filter((e) => e.how === "told").length})`
      + ` · gone cold ${count("gone_cold")} · came apart ${count("came_apart")} · crowded out ${count("forgotten")}`);
    console.log(`  questions held at once: mean ${(all.reduce((n, l) => n + l.open, 0) / Math.max(1, all.length)).toFixed(2)}`
      + ` · sittings that answered something ${pct(all.filter((l) => l.events.some((e) => e.kind === "answered")).length / Math.max(1, all.length))}`
      + ` · that opened something ${pct(all.filter((l) => l.events.some((e) => e.kind === "opened")).length / Math.max(1, all.length))}`);
    const held = answered.map((e) => e.heldFor);
    console.log(`  sittings held before an answer: mean ${(held.reduce((a, b) => a + b, 0) / Math.max(1, held.length)).toFixed(1)}`
      + ` · still open at the end ${followed.reduce((n, s) => n + s.stillOpen.length, 0)} · held 5+ sittings unanswered (pinned) ${followed.flatMap((s) => s.stillOpen.filter((q) => q.heldFor >= 5)).length}`);
    if (arm === "felt") {
      const told = all.filter((l) => l.felt.length).length;
      const after = all.filter((l) => l.felt.length);
      const fateAfter = after.flatMap((l) => l.events).filter((e) => e.kind === "opened" && e.questionKind === "fate").length;
      console.log(`  sittings told what it feels for someone ${told} · fate questions opened in those sittings ${fateAfter} of ${after.flatMap((l) => l.events).filter((e) => e.kind === "opened").length}`);
      for (const l of after.slice(0, 5)) console.log(`    felt: ${l.felt.slice(-2).join(" ")} → opened ${l.events.filter((e) => e.kind === "opened").map((e) => `[${e.questionKind}] ${JSON.stringify(e.question.slice(0, 60))}`).join(" ") || "nothing"}`);
    }
    if (arm === "shoes" || arm === "felt") {
      const people = all.flatMap((l) => l.people);
      const tally = {}; for (const p of people) tally[p.happened] = (tally[p.happened] ?? 0) + 1;
      console.log(`  people followed ${people.length} (${(people.length / Math.max(1, all.length)).toFixed(1)} a sitting) · what happened to them: ${Object.entries(tally).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join(" · ")}`);
      const shown = people.filter((p) => p.happened !== "nothing_much").slice(0, 5);
      for (const p of shown) console.log(`    ${p.who.slice(0, 24)} — wants ${JSON.stringify(p.wants.slice(0, 50))} · fears ${JSON.stringify(p.fears.slice(0, 50))} · ${p.happened} · ${p.struck}`);
    }
    console.log("  by story (reader · book · sittings → opened/answered/cold · held at the end):");
    for (const s of followed) {
      const ev = s.log.flatMap((l) => l.events ?? []);
      const n = (k) => ev.filter((e) => e.kind === k).length;
      console.log(`    ${String(s.threadId).slice(4, 10)} · ${s.title.slice(0, 28).padEnd(28)} · ${s.sittings} → ${n("opened")}/${n("answered")}/${n("gone_cold")} · ${s.stillOpen.map((q) => `${q.kind ? `[${q.kind}] ` : ""}${JSON.stringify(q.question.slice(0, 60))}`).join(" | ") || "none"}`);
    }
    const byBook = new Map();
    for (const s of followed) byBook.set(s.title, [...(byBook.get(s.title) ?? []), s]);
    for (const [title, readers] of byBook) {
      if (new Set(readers.map((r) => r.threadId)).size < 2) continue;
      const sides = new Map();
      for (const r of readers) { const m = sides.get(r.threadId) ?? new Map(); for (const l of r.log) for (const x of l.struck ?? []) m.set(x.who, x.struck); sides.set(r.threadId, m); }
      console.log(`  ${title.slice(0, 32)}, how its people struck each reader: ${[...sides].map(([id, m]) => `${id.slice(4, 10)}: ${[...m].slice(0, 4).map(([who, how]) => `${who.slice(0, 18)} ${how}`).join(", ") || "no one"}`).join(" | ")}`);
    }
  }
  const stamp = new Date().toISOString().replaceAll(":", "-");
  await writeFile(join(out, `closure-probe-${stamp}.json`), JSON.stringify({ runs: o.runs, model: spec.label, arms: report }, null, 2));
  console.log(`\nreading it: questions should be few (one or two held, at most three) and the reader's own; answers now and then, not every sitting; few should pin; fate questions should rise when the reader follows the people (shoes); attitudes and readings of what happened should differ by reader.`);
  console.log(`evidence: .fibre/closure-probe/closure-probe-${stamp}.json`);
}

if (process.argv[1] && import.meta.url === new URL(`file://${resolve(process.argv[1])}`).href) {
  main().catch((error) => { console.error(error?.message ?? error); process.exitCode = 1; });
}
