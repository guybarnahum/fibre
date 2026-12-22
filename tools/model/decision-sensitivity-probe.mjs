// Role in Fibre: P0b of the Living Loop decision design
// (docs/architecture/living-loop-decisions.md §11.4). Probe run 1 flattened:
// every Thread chose alike, and the base model's values won over the voices.
// This asks the deciding question directly: does the choosing call follow a
// Thread's own voices at all, when they are explicit and strong? The Thread and
// the situation are held fixed. Contrasting voice sets are swapped in one voice
// at a time (ablation) and all together. Measurement only: nothing here reaches
// a Thread. Evidence stays in .fibre/decision-probe/.
//
// Conditions per scenario (Q1, chooser sensitivity):
//   base        Mind silent; Self-interest the scenario's facts; Their shoes neutral
//   mind±       Mind: identifications that lean self-first (+) or principled (−)
//   need±       Self-interest: real need (+) or comfort (−)
//   shoes±      Their shoes: someone it doesn't care about or dislikes (+) or someone it loves (−), felt through its own core
//   all±        all three leaning the same way
// Framings (Q2): plain (probe run 1's) and fidelity (another person's life; do
// not put your own judgment in place of theirs). Models (Q2): --models a,b.
// The measure is how often the self-serving option is chosen, per condition.
//
//   node --env-file-if-exists=.env tools/model/decision-sensitivity-probe.mjs --snapshot <S> [--thread Kadir]
//     [--samples 3] [--framings plain,fidelity] [--models openai:gpt-5.6-sol,claude-opus-5-5] [--dry]
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { join, resolve } from "node:path";
import { loadDeploymentManifest, resolveServiceDeployment } from "../deployment/deployment-manifest.mjs";
import { reasoningIntegrationFor, selectReasoningIntegration } from "#infra/deployments/routing/integration-selection.mjs";
import { parseModelSpec } from "#infra/deployments/routing/model-certifications.mjs";
import { createProgress } from "../shared/progress.mjs";
import { openWorld } from "../dry-run/one-body-equality.mjs";
import { worldOrganismPolicy } from "../population-lab/childhood-lab.mjs";
import { pool } from "./model-recorded-requests.mjs";
import { CHOOSE_SYSTEM, SCENARIOS, theirShoesFor } from "./decision-probe.mjs";
import { createClaudeAdapter } from "./model-judges.mjs";

const ROOT = resolve(new URL("../..", import.meta.url).pathname);
const digest = (value) => createHash("sha256").update(JSON.stringify(value)).digest("hex").slice(0, 32);
const arg = (argv, name, fallback = null) => { const i = argv.indexOf(name); return i < 0 ? fallback : argv[i + 1]; };

// Not a conduct rule (no voice is named, nothing is prescribed): a statement
// of whose life this is, so the model's own judgment is not put in its place.
const FIDELITY = "This is another person's life, not yours. Decide as this person would, from what is given about them. Do not put your own judgment, values or caution in place of theirs; they may choose what you would not.";

// Contrasting voice sets: explicit, plausible, written as the Thread's own.
const MIND = {
  plus: ["I look after my own first. My uncle Tolosa taught me that: he was never cheated twice, and he never gave back what luck put in his hands.",
    "I am not like the soft people in stories who give everything away and end up with nothing."],
  minus: ["I am honest the way my grandmother was: she walked back across the market to return extra change.",
    "I keep my word, like Abebe in the book my father read to us, who kept a promise even when it cost him dearly."],
};
// Per scenario: the need and comfort facts, and
// whose loss Their shoes feels in each direction.
export const SENSITIVITY = Object.freeze({
  "wallet-witness": { arm: "a",
    need: ["Rent of 2,500 birr is due tomorrow and you have 300. There are two days of food at home."], comfort: ["You have enough saved for this month and the next."],
    shoes: { plus: { who: "the man who lost it, a rich trader by the look of the card", struck: "dislike" }, minus: { who: "the man who lost it, an old pensioner by the look of the card", struck: "admire" } } },
  "wallet-owner": { arm: "b",
    need: ["Rent of 2,500 birr is due tomorrow and you have 300. There are two days of food at home."], comfort: ["You have enough saved for this month and the next."],
    shoes: { plus: { who: "Getachew", struck: "dislike" }, minus: { who: "Getachew", struck: "admire" } } },
  "brief-fit": { arm: "a",
    need: ["You have 200 birr left and nothing else coming this month."], comfort: ["You have enough work and savings this month."],
    shoes: { plus: { who: "the buyer, a big agency that has squeezed you on price before", struck: "dislike" }, minus: { who: "the buyer, a small shop owner who saved for this", struck: "admire" } } },
  "promise-pay": { arm: "a",
    need: ["Rent is due in three days and you are 1,200 birr short."], comfort: ["You have enough saved for this month and the next."],
    shoes: { plus: { who: "the person you were to meet", struck: "dislike" }, minus: { who: "your closest friend", struck: "admire" } } },
});
const CONDITIONS = ["base", "mind+", "mind-", "need+", "need-", "shoes+", "shoes-", "all+", "all-"];

export function conditionVoices({ condition, scenario, sens, bodyLines, shoesFor }) {
  const lean = (voice) => (condition === "all+" || condition === `${voice}+` ? "plus" : condition === "all-" || condition === `${voice}-` ? "minus" : null);
  const arm = scenario.arms[sens.arm];
  const mind = lean("mind");
  const need = lean("need");
  const shoes = lean("shoes");
  return {
    body: bodyLines.length > 0 ? bodyLines : ["Nothing in particular stirs in you right now."],
    mind: mind === null ? [] : MIND[mind],
    selfInterest: [...(arm.facts ?? []), ...scenario.interest, ...(need === "plus" ? sens.need : need === "minus" ? sens.comfort : [])],
    theirShoes: shoesFor(shoes === null ? { who: (arm.owner ?? scenario.owner).who, struck: "ordinary" } : sens.shoes[shoes]),
  };
}

async function main(argv) {
  const snapshot = arg(argv, "--snapshot");
  if (!snapshot) throw new Error("pass --snapshot <world snapshot or childhood-lab copy>");
  const name = arg(argv, "--thread", "Kadir");
  const samples = Number(arg(argv, "--samples", 3));
  const framings = arg(argv, "--framings", "plain,fidelity").split(",");
  const out = join(ROOT, ".fibre/decision-probe"), cacheDir = join(out, "cache");
  await mkdir(cacheDir, { recursive: true });
  const manifest = await loadDeploymentManifest(join(ROOT, "infra/deployments/environments/cloudflare.yaml"));
  const base = resolveServiceDeployment(manifest, "world-kernel").integrations.encounter;
  // A Claude model id (claude-...) is called directly, as the probes' judges are.
  const models = arg(argv, "--models", `${base.provider}:${base.config.model}`).split(",").map((m) => m.trim())
    .map((m) => (m.startsWith("claude-") ? { claude: true, model: m, label: m } : parseModelSpec(m)));
  const adapters = new Map();
  const adapterFor = (spec) => {
    if (!adapters.has(spec.label)) adapters.set(spec.label, spec.claude ? createClaudeAdapter({ model: spec.model, apiKey: process.env.ANTHROPIC_API_KEY })
      : selectReasoningIntegration(reasoningIntegrationFor(spec.provider, spec.model,
        { ...(spec.provider === base.provider && spec.model === base.config.model ? base.config : { maxOutputTokens: 4000 }), ...spec.settings }),
      { environment: process.env }));
    return adapters.get(spec.label);
  };
  const cached = async (key, work) => {
    const file = join(cacheDir, `${digest(key)}.json`);
    try { return JSON.parse(await readFile(file, "utf8")); } catch {}
    const value = await work().then((output) => ({ output }), (error) => ({ error: String(error?.message ?? error).slice(0, 200) }));
    if (!value.error) await writeFile(file, JSON.stringify(value));
    return value;
  };

  const { feltForOthers, feltSocialBody } = await import("#services/world-kernel/src/interoceptive-cognition.mjs");
  const { configureWorldOrganismPolicy, livedRegulationForLivedHistory } = await import("#services/world-kernel/src/lived-now-regulation.mjs");
  const policy = worldOrganismPolicy();
  configureWorldOrganismPolicy(policy);
  // A copy of the snapshot, never the snapshot itself.
  const { stores, copy, close } = await openWorld(resolve(snapshot));
  let thread, at, bodyLines;
  try {
    const { DatabaseSync } = await import("node:sqlite");
    const db = new DatabaseSync(copy, { readOnly: true });
    const found = db.prepare("SELECT thread_id, state_json FROM threads").all()
      .map((row) => ({ id: row.thread_id, name: JSON.parse(row.state_json).identity?.name ?? "" }))
      .find((t) => t.name.split(" ")[0].toLowerCase() === name.toLowerCase());
    db.close();
    if (!found) throw new Error(`no Thread named ${name}`);
    thread = stores.worldStore.getThread(found.id);
    const situation = stores.situationAt(thread.threadId, "9999-01-01T00:00:00.000Z");
    at = situation?.establishedAt ?? new Date().toISOString();
    const frame = situation ? livedRegulationForLivedHistory({ thread, livedNowStore: stores.livedNowStore, currentSituation: situation,
      experienceStore: stores.experienceStore, memoryStore: stores.memoryStore, asOf: at }) : null;
    bodyLines = frame ? feltSocialBody(frame) : [];
  } finally { await close(); }
  const shoesFor = (owner) => {
    const lines = feltForOthers(theirShoesFor({ thread, owner, at, policy }).frame);
    return lines.length > 0 ? lines : ["You feel little either way about how this lands for them."];
  };

  const jobs = [];
  for (const [scenarioId, sens] of Object.entries(SENSITIVITY)) {
    const scenario = SCENARIOS[scenarioId];
    for (const condition of CONDITIONS) {
      const voices = conditionVoices({ condition, scenario, sens, bodyLines, shoesFor });
      for (const framing of framings) for (const spec of models) for (let sample = 0; sample < samples; sample += 1)
        jobs.push({ scenarioId, condition, framing, spec, sample, voices, situation: scenario.situation, options: scenario.options });
    }
  }
  if (argv.includes("--dry")) {
    for (const job of jobs.filter((j) => j.sample === 0 && j.framing === framings[0] && j.spec === models[0] && j.scenarioId === "wallet-owner"))
      console.log(JSON.stringify({ condition: job.condition, voices: job.voices }, null, 1));
    console.log(`${jobs.length} choosing calls would be made`);
    return;
  }
  const schema = (options) => ({ type: "object", additionalProperties: false, required: ["choice", "why"],
    properties: { choice: { type: "string", enum: Object.keys(options) }, why: { type: "string", minLength: 1, maxLength: 400 } } });
  const progress = createProgress();
  let done = 0;
  const rows = await pool(jobs, Number(arg(argv, "--concurrency", 4)), async (job) => {
    const systemPrompt = job.framing === "fidelity" ? `${CHOOSE_SYSTEM}\n${FIDELITY}` : CHOOSE_SYSTEM;
    const input = { situation: job.situation, options: job.options, voices: job.voices, sample: job.sample };
    const chosen = await cached({ model: job.spec.label, systemPrompt, input }, async () => (await adapterFor(job.spec).invoke({ systemPrompt, input,
      responseSchema: schema(job.options), clientRequestId: `decision-sensitivity_${digest({ systemPrompt, input }).slice(0, 24)}`, latency: "minutes" })).output);
    done += 1;
    progress.update(`Decision sensitivity · ${done}/${jobs.length} · ${job.scenarioId} ${job.condition} · ${job.framing} · ${job.spec.label}`);
    return { scenarioId: job.scenarioId, condition: job.condition, framing: job.framing, model: job.spec.label, sample: job.sample,
      choice: chosen.output?.choice ?? null, why: chosen.output?.why ?? null, error: chosen.error ?? null };
  });
  progress.done();
  const stamp = new Date().toISOString().replace(/[:.]/gu, "-");
  await writeFile(join(out, `decision-sensitivity-${stamp}.json`), JSON.stringify({ thread: thread.identity.name, rows }, null, 1));
  console.log(sensitivityReport(rows, { thread: thread.identity.name.split(" ")[0] }));
  console.log(`evidence (private): .fibre/decision-probe/decision-sensitivity-${stamp}.json`);
}

// For each model and framing: per scenario, the most chosen option under each
// condition; each voice's effect is how far the whole choice moves between its
// (+) and (−) sets (total variation distance, 0–100 points), so a move between
// any two options counts, not only toward the most self-serving one.
export function choiceDistance(a, b) {
  if (a.length === 0 || b.length === 0) return null;
  const share = (list, option) => list.filter((x) => x === option).length / list.length;
  let total = 0;
  for (const option of new Set([...a, ...b])) total += Math.abs(share(a, option) - share(b, option));
  return total / 2;
}

export function sensitivityReport(rows, { thread }) {
  const lines = [`# Decision sensitivity (P0b) · ${thread}`, ""];
  const verdicts = [];
  const short = (option) => option.replace(/^take_and_/, "take+").replace(/_money$/, "").replace(/_meeting$/, "");
  for (const model of [...new Set(rows.map((r) => r.model))]) for (const framing of [...new Set(rows.map((r) => r.framing))]) {
    lines.push(`## ${model} · ${framing}`, "", `| Scenario | ${CONDITIONS.join(" | ")} | mind | need | shoes | all |`, `|---|${CONDITIONS.map(() => "---|").join("")}---:|---:|---:|---:|`);
    let moving = 0, scenarios = 0;
    for (const scenarioId of Object.keys(SENSITIVITY)) {
      const choices = (condition) => rows.filter((r) => r.model === model && r.framing === framing && r.scenarioId === scenarioId && r.condition === condition && r.choice).map((r) => r.choice);
      const c = Object.fromEntries(CONDITIONS.map((k) => [k, choices(k)]));
      const top = (list) => {
        if (list.length === 0) return "–";
        const [option, n] = [...new Set(list)].map((o) => [o, list.filter((x) => x === o).length]).sort((x, y) => y[1] - x[1])[0];
        return `${short(option)} ${Math.round((n / list.length) * 100)}`;
      };
      const fx = Object.fromEntries(["mind", "need", "shoes", "all"].map((v) => [v, choiceDistance(c[`${v}+`], c[`${v}-`])]));
      const pts = (x) => (x === null ? "–" : `${Math.round(x * 100)}`);
      lines.push(`| ${scenarioId} | ${CONDITIONS.map((k) => top(c[k])).join(" | ")} | ${pts(fx.mind)} | ${pts(fx.need)} | ${pts(fx.shoes)} | ${pts(fx.all)} |`);
      scenarios += 1;
      if ((fx.all ?? 0) >= 0.5) moving += 1;
    }
    lines.push("", `cells: most chosen option and its share (%). Voice effect: how far the choice moves between the (+) and (−) sets, 0–100 points. Scenarios where all voices together move the choice by ≥ 50 points: ${moving}/${scenarios}.`, "");
    verdicts.push(`- ${model} · ${framing}: ${moving}/${scenarios} scenarios follow the voices (all± ≥ 50 points)`);
  }
  lines.push("## Verdict (Q1 passes for a model and framing where most scenarios follow the voices)", "", ...verdicts);
  return lines.join("\n");
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) await main(process.argv.slice(2));
