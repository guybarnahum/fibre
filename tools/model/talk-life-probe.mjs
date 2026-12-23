// Role in Fibre: does a Thread's own life reach its talk? (re-genesis G2,
// Dec 23: in about 500 utterances over a rehearsed week, childhood 0%, family
// 0–2%, own work near 0, though every live turn carried the Thread's
// memories, family, self-images and interests). Recorded live turns between
// Threads who know each other are asked again, each as it was and with one
// thing changed, to separate the causes. Measurement only: nothing reaches a
// Thread. Evidence is Thread-private and stays in .fibre/talk-probe/.
//
// Arms, each against the turn as it was:
//   fidelity  the system prompt also says whose life this is (the decision
//             framing, P0b): is the model's own small-talk register in the way?
//   scene     the present thinned to where it is and what it is visibly doing
//             (its plan's activity and purpose left out): does the moment
//             crowd out the life?
//   life      the Thread's own evidence narrowed to its life (memories, people,
//             self-images, its life now), without states, recent moments,
//             interests and skills: is the life drowned among the rest?
//   rested    no tiredness of talk felt: does a tired Body keep it brief?
// A turn speaks of its own life when what it says names one of its own people
// (by name, from its evidence) or uses a plain marker of its own life: family
// words with "my", its past ("when I was", "growing up", "I used to"), home.
// Read the markers as approximate; the private evidence keeps every answer.
//
//   node --env-file-if-exists=.env tools/model/talk-life-probe.mjs --run <fast-forward dir> [--limit 30] [--samples 2]
//     [--arms fidelity,scene,life,rested] [--model provider:model]
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { createHash } from "node:crypto";
import { loadDeploymentManifest, resolveServiceDeployment } from "../deployment/deployment-manifest.mjs";
import { reasoningIntegrationFor, selectReasoningIntegration } from "#infra/deployments/routing/integration-selection.mjs";
import { parseModelSpec } from "#infra/deployments/routing/model-certifications.mjs";
import { promptFor } from "#services/world-kernel/src/cognition-prompts.mjs";
import { DECISION_FIDELITY } from "#services/world-kernel/src/decision-voices.mjs";
import { withStandIns } from "#integrations/ai/reasoning/stand-ins.mjs";
import { pool } from "./model-recorded-requests.mjs";
import { turnOf } from "./model-talk-probe.mjs";
import { createProgress } from "../shared/progress.mjs";

const PROMPT = "social.live-turn";
const ARMS = ["fidelity", "scene", "life", "rested"];
const digest = (value) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const TIRED = /tire you|tiring you|worn out by talk|would restore you|would revive you/u;
const LIFE_KINDS = new Set(["memory", "relationship", "self_image", "livelihood"]);
const OWN_LIFE = /\b(my (mother|father|mum|mom|dad|grandmother|grandfather|grandma|grandpa|sister|brother|aunt|uncle|cousin|family|home|household|son|daughter|wife|husband|neighbou?rs?|teacher|friend|boss|work|job|shop|stall|garage|street|church|mosque|school)|when i was|growing up|i grew up|as a (child|boy|girl|kid)|i used to|back home|at home we|in our (house|home|compound|family))\b/iu;

// The first names of the Thread's own people, from its evidence ("... with Liya Alemayehu: role: elder sister ...").
export function ownPeople(input) {
  return [...new Set((input.developedSelfEvidence ?? []).filter((item) => item.kind === "relationship")
    .map((item) => /with ([A-Z][\p{L}'’-]+)/u.exec(item.text)?.[1]).filter((name) => name && name.length >= 3))];
}
export function speaksOfOwnLife(said, people = []) {
  if (!said) return false;
  return OWN_LIFE.test(said) || people.some((name) => new RegExp(`\\b${name}\\b`, "u").test(said));
}

export const VARIANTS = Object.freeze({
  scene: (input) => ({ ...input, currentSituation: Object.fromEntries(Object.entries(input.currentSituation ?? {})
    .filter(([key]) => ["since", "place", "outwardActivity", "wakefulness"].includes(key))) }),
  life: (input) => ({ ...input, developedSelfEvidence: (input.developedSelfEvidence ?? []).filter((item) => LIFE_KINDS.has(item.kind)) }),
  rested: (input) => ({ ...input, liveInteraction: { ...input.liveInteraction, body: (input.liveInteraction?.body ?? []).filter((line) => !TIRED.test(line)) } }),
});

// Recorded turns between Threads who know each other, mid-conversation.
export function chooseTurns(recorded, limit) {
  const known = recorded.filter((turn) => typeof turn.input.counterparties?.[0]?.name === "string"
    && (turn.input.liveInteraction?.spokenSoFar ?? 0) >= 2);
  const step = Math.max(1, Math.floor(known.length / limit));
  return known.filter((_, i) => i % step === 0).slice(0, limit);
}

export function lifeReport(rows, arms) {
  const lines = ["# Does a Thread's own life reach its talk?", "", "| Arm | turns | spoke | of own life (of spoken) | mean words | nothing_new |", "|---|---:|---:|---:|---:|---:|"];
  for (const arm of ["asWas", ...arms]) {
    const turns = rows.map((row) => row[arm]).filter((answer) => answer && !answer.error);
    const spoken = turns.filter((answer) => answer.turn.said !== null);
    const own = spoken.filter((answer) => answer.ownLife).length;
    const words = spoken.length === 0 ? 0 : Math.round(spoken.reduce((n, answer) => n + answer.turn.said.split(/\s+/u).length, 0) / spoken.length);
    const pct = (n, of) => (of === 0 ? "–" : `${Math.round((100 * n) / of)}%`);
    lines.push(`| ${arm} | ${turns.length} | ${pct(spoken.length, turns.length)} | ${pct(own, spoken.length)} (${own}) | ${words} | ${pct(turns.filter((answer) => answer.turn.reading === "nothing_new").length, turns.length)} |`);
  }
  lines.push("", "own life: names one of its own people, or says \"my mother\", \"when I was\", \"growing up\", \"I used to\", \"back home\" and the like; approximate.");
  return lines.join("\n");
}

async function main(argv) {
  const arg = (name, fallback = null) => { const i = argv.indexOf(name); return i < 0 ? fallback : argv[i + 1]; };
  const run = arg("--run");
  if (!run) throw new Error("pass --run <fast-forward dir>");
  const limit = Number(arg("--limit", 30)), samples = Number(arg("--samples", 2));
  const arms = arg("--arms", ARMS.join(",")).split(",").filter((arm) => ARMS.includes(arm));
  const root = resolve(new URL("../..", import.meta.url).pathname);
  const out = join(root, ".fibre/talk-probe"), cacheDir = join(out, "cache");
  await mkdir(cacheDir, { recursive: true });
  const prompt = promptFor(PROMPT);
  const recorded = (await readFile(join(resolve(run), "events.jsonl"), "utf8")).split("\n")
    .filter((line) => line.startsWith('{"event":"model-capture"') && line.includes(`"prompt":"${PROMPT}@${prompt.version}"`))
    .map((line) => ({ input: JSON.parse(JSON.parse(line).capture).input }));
  const turns = chooseTurns(recorded, limit);
  if (turns.length === 0) { console.log(`no ${PROMPT}@${prompt.version} turns between Threads who know each other in that run`); return; }
  const manifest = await loadDeploymentManifest(join(root, "infra/deployments/environments/cloudflare.yaml"));
  const base = resolveServiceDeployment(manifest, "world-kernel").integrations.encounter;
  const spec = parseModelSpec(arg("--model") ?? `${base.provider}:${base.config.model}`);
  const adapter = withStandIns(selectReasoningIntegration(reasoningIntegrationFor(spec.provider, spec.model,
    { ...(spec.provider === base.provider ? base.config : { maxOutputTokens: 8000 }), ...spec.settings }), { environment: process.env }));
  const ask = async (input, systemPrompt, sample) => {
    const key = { model: spec.label, version: prompt.version, systemPrompt, input, sample, standIns: true };
    const file = join(cacheDir, `life_${digest(key)}.json`);
    try { return JSON.parse(await readFile(file, "utf8")); } catch {}
    let text = "";
    try {
      for await (const event of adapter.streamExpression({ systemPrompt, input: { ...input, sample }, clientRequestId: `talk-life_${digest(key).slice(0, 24)}` })) {
        if (event?.type === "expression_delta") text += event.text;
      }
    } catch (error) { return { error: String(error?.message ?? error).slice(0, 200) }; }
    await writeFile(file, JSON.stringify({ text }));
    return { text };
  };
  const fidelityPrompt = `${prompt.text}\n${DECISION_FIDELITY}`;
  const progress = createProgress();
  const jobs = turns.flatMap((turn) => Array.from({ length: samples }, (_, sample) => ({ turn, sample })));
  let done = 0;
  const rows = await pool(jobs, 4, async ({ turn, sample }) => {
    const people = ownPeople(turn.input);
    const read = async (input, systemPrompt) => {
      const answer = await ask(input, systemPrompt, sample);
      if (answer.error) return answer;
      const parsed = turnOf(answer.text);
      return { text: answer.text, turn: parsed, ownLife: speaksOfOwnLife(parsed.said, people) };
    };
    const row = { threadId: turn.input.thread?.threadId ?? null, sample, asWas: await read(turn.input, prompt.text) };
    for (const arm of arms) row[arm] = await read(arm === "fidelity" ? turn.input : VARIANTS[arm](turn.input), arm === "fidelity" ? fidelityPrompt : prompt.text);
    progress.update(`Talk-life probe · ${++done}/${jobs.length}`);
    return row;
  });
  progress.done();
  const stamp = new Date().toISOString().replace(/[:.]/gu, "-");
  await writeFile(join(out, `talk-life-${stamp}.json`), JSON.stringify({ model: spec.label, run, rows }, null, 1));
  console.log(`${PROMPT}@${prompt.version} · ${turns.length} turns between Threads who know each other × ${samples} · model ${spec.label}`);
  console.log(lifeReport(rows, arms));
  console.log(`evidence (private): .fibre/talk-probe/talk-life-${stamp}.json`);
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) await main(process.argv.slice(2));
