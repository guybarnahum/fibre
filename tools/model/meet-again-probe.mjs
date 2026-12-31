// Role in Fibre: does a Thread that likes someone ever ask to see them again?
// (m1-gate-1 and -2, Dec 31: in 119 recorded live turns that felt "Being with
// them is good for you; you would gladly see more of them", no Thread proposed
// meeting again or spoke of another time at all, though whenAndWhere gave it
// its local time and the public places it knows with what is on there.)
// Recorded warm turns between Threads are asked again, each as it was and with
// one thing changed, to separate the causes. Measurement only: nothing reaches
// a Thread. Evidence is Thread-private and stays in .fibre/talk-probe/.
//
// Arms, each against the turn as it was:
//   parting      the other has just said they must go: the moment people make plans
//   partingWish  the same, and its Body feels the wish to see them again, in
//                the World's words: "You would like to see them again before long."
//   invited      the other has just said they would like to meet again: does it
//                agree, or name a time and place?
//   rested       no tiredness of talk felt: does a tired Body keep it from planning?
// Round 2 (round 1: invited 93% PROPOSE, partingWish 35% another time but no
// PROPOSE, rested no change; so the missing link is the first wish):
//   windingWish  at turns where its own Body says the talk is winding down,
//                the glad line felt as the wish, with no parting words from the
//                other: "Being with them is good for you; you would like to see
//                them again before long." (the Body change proposed)
//   chain        each windingWish answer that voiced another time, heard by the
//                other Thread as the last thing said, in that Thread's own
//                recorded turn with this one: does it propose?
// Same-day proposals are counted (World resolves only times after both plans end).
// A turn speaks of another time when it proposes (PROPOSE:), agrees (AGREE:),
// or its words name one ("tomorrow", "next week", "again", "see you", "let's
// meet", "come by"); approximate, the private evidence keeps all.
//
//   node --env-file-if-exists=.env tools/model/meet-again-probe.mjs --run <fast-forward dir> [--limit 20] [--samples 2] [--arms parting,partingWish,invited,rested] [--model provider:model]
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { createHash } from "node:crypto";
import { loadDeploymentManifest, resolveServiceDeployment } from "../deployment/deployment-manifest.mjs";
import { reasoningIntegrationFor, selectReasoningIntegration } from "#infra/deployments/routing/integration-selection.mjs";
import { parseModelSpec } from "#infra/deployments/routing/model-certifications.mjs";
import { promptFor } from "#services/world-kernel/src/cognition-prompts.mjs";
import { withStandIns } from "#integrations/ai/reasoning/stand-ins.mjs";
import { pool } from "./model-recorded-requests.mjs";
import { createProgress } from "../shared/progress.mjs";

const PROMPT = "social.live-turn";
export const ARMS = Object.freeze(["parting", "partingWish", "invited", "rested", "windingWish", "chain"]);
export const WARM = /Being with them is good for you/u;
export const WISH_LINE = "You would like to see them again before long.";
export const PARTING = Object.freeze(["I should get going now.", "I have to head back soon.", "Well, I must be off."]);
export const INVITED = Object.freeze(["We should do this again sometime.", "I'd like to see you again.", "It was good to talk; let's meet again."]);
const TIRED = /tire you|tiring you|worn out by talk|would restore you|would revive you/u;
const WINDING = /Talking (?:has begun to tire|is tiring) you|You are worn out by talk/u;
export const WINDING_WISH = "Being with them is good for you; you would like to see them again before long.";
const SAME_DAY = /\b(today|tonight|this (morning|afternoon|evening)|later|in an hour|after (work|school))\b/iu;
export const sameDay = (turn) => turn.said !== null && SAME_DAY.test(turn.said);
const MARKER = /\b(SAY|INTRODUCE|PROPOSE|AGREE|ACT|PAUSE|SILENT)\b:?/u;
const ANOTHER_TIME = /\b(tomorrow|tonight|next (week|time|day)|on (monday|tuesday|wednesday|thursday|friday|saturday|sunday)|another (time|day)|again|see you|let['’]?s (meet|go|do)|come by|meet (up|you)|catch up)\b/iu;
const digest = (value) => createHash("sha256").update(JSON.stringify(value)).digest("hex");

// The marker and what was said after it, past the private readings.
export function turnOf(text) {
  const clean = String(text ?? "").replace(/^[\s*_`#>]+/u, "");
  const found = MARKER.exec(clean);
  if (found === null) return { marker:null, said:null };
  const marker = found[1], after = clean.slice(found.index + found[0].length).trim();
  return { marker, said:["SAY", "INTRODUCE", "PROPOSE", "AGREE"].includes(marker) && after !== "" ? after : null };
}
export const speaksOfAnotherTime = (turn) => turn.marker === "PROPOSE" || turn.marker === "AGREE"
  || (turn.said !== null && ANOTHER_TIME.test(turn.said));

const lastSaid = (input, text) => {
  const other = input.counterparties?.[0]?.threadId ?? "someone";
  return { ...input, story:{ ...input.story, beats:[...(input.story?.beats ?? []), { actorThreadId:other, kind:"utterance", text }] },
    liveInteraction:{ ...input.liveInteraction, heardSoFar:{ ...(input.liveInteraction?.heardSoFar ?? {}), [other]:{ text, active:false } },
      opportunity:{ ...(input.liveInteraction?.opportunity ?? {}), reason:"speech", sourceActorId:other, heardText:text, actionText:null } } };
};
const felt = (input, line) => ({ ...input, liveInteraction:{ ...input.liveInteraction, body:[...(input.liveInteraction?.body ?? []), line] } });
export const VARIANTS = Object.freeze({
  parting:(input, index = 0) => lastSaid(input, PARTING[index % PARTING.length]),
  partingWish:(input, index = 0) => felt(lastSaid(input, PARTING[index % PARTING.length]), WISH_LINE),
  invited:(input, index = 0) => lastSaid(input, INVITED[index % INVITED.length]),
  rested:(input) => ({ ...input, liveInteraction:{ ...input.liveInteraction, body:(input.liveInteraction?.body ?? []).filter((line) => !TIRED.test(line)) } }),
  windingWish:(input) => ({ ...input, liveInteraction:{ ...input.liveInteraction,
    body:(input.liveInteraction?.body ?? []).map((line) => (WARM.test(line) ? WINDING_WISH : line)) } }),
});
export const winding = (input) => (input.liveInteraction?.body ?? []).some((line) => WINDING.test(line));
// The other Thread's own recorded turn with this one, nearest in the record.
export function otherSide(recorded, input) {
  const self = input.thread?.threadId, other = input.counterparties?.[0]?.threadId;
  return recorded.find((turn) => turn.input.thread?.threadId === other && turn.input.counterparties?.[0]?.threadId === self)?.input ?? null;
}
export const heard = (input, text) => lastSaid(input, text);

// Recorded warm turns between Threads, once something has been said.
export function chooseTurns(recorded, limit) {
  const warm = recorded.filter((turn) => (turn.input.liveInteraction?.body ?? []).some((line) => WARM.test(line))
    && (turn.input.liveInteraction?.spokenSoFar ?? 0) >= 1);
  const step = Math.max(1, Math.floor(warm.length / limit));
  return warm.filter((_, i) => i % step === 0).slice(0, limit);
}

export function meetReport(rows, arms) {
  const lines = ["# Does a Thread that likes someone ask to see them again?", "",
    "| Arm | turns | spoke | PROPOSE | AGREE | speaks of another time | closes (pause/silent) | same-day words |", "|---|---:|---:|---:|---:|---:|---:|---:|"];
  const pct = (n, of) => (of === 0 ? "–" : `${Math.round((100 * n) / of)}%`);
  for (const arm of ["asWas", ...arms]) {
    const turns = rows.map((row) => row[arm]).filter((answer) => answer && !answer.error);
    const count = (test) => turns.filter((answer) => test(answer.turn)).length;
    lines.push(`| ${arm} | ${turns.length} | ${pct(count((t) => t.said !== null), turns.length)} | ${count((t) => t.marker === "PROPOSE")} | ${count((t) => t.marker === "AGREE")} | ${pct(count(speaksOfAnotherTime), turns.length)} | ${pct(count((t) => ["PAUSE", "SILENT"].includes(t.marker)), turns.length)} | ${count((t) => ["PROPOSE", "AGREE"].includes(t.marker) && sameDay(t))} |`);
  }
  lines.push("", "speaks of another time: PROPOSE, AGREE, or words like tomorrow, next week, again, see you, let's meet; approximate.");
  return lines.join("\n");
}

async function main(argv) {
  const arg = (name, fallback = null) => { const i = argv.indexOf(name); return i < 0 ? fallback : argv[i + 1]; };
  const run = arg("--run");
  if (!run) throw new Error("pass --run <fast-forward dir>");
  const limit = Number(arg("--limit", 20)), samples = Number(arg("--samples", 2));
  const arms = arg("--arms", ARMS.join(",")).split(",").filter((arm) => ARMS.includes(arm));
  const root = resolve(new URL("../..", import.meta.url).pathname);
  const out = join(root, ".fibre/talk-probe"), cacheDir = join(out, "cache");
  await mkdir(cacheDir, { recursive: true });
  const prompt = promptFor(PROMPT);
  const recorded = (await readFile(join(resolve(run), "events.jsonl"), "utf8")).split("\n")
    .filter((line) => line.startsWith('{"event":"model-capture"') && line.includes(`"prompt":"${PROMPT}@`))
    .map((line) => ({ input: JSON.parse(JSON.parse(line).capture).input }));
  const turns = chooseTurns(recorded, limit);
  if (turns.length === 0) { console.log(`no warm ${PROMPT} turns in that run`); return; }
  const manifest = await loadDeploymentManifest(join(root, "infra/deployments/environments/cloudflare.yaml"));
  const base = resolveServiceDeployment(manifest, "world-kernel").integrations.encounter;
  const spec = parseModelSpec(arg("--model") ?? `${base.provider}:${base.config.model}`);
  const adapter = withStandIns(selectReasoningIntegration(reasoningIntegrationFor(spec.provider, spec.model,
    { ...(spec.provider === base.provider ? base.config : { maxOutputTokens: 8000 }), ...spec.settings }), { environment: process.env }));
  const ask = async (input, sample) => {
    const key = { model: spec.label, version: prompt.version, systemPrompt: prompt.text, input, sample, standIns: true };
    const file = join(cacheDir, `meet_${digest(key)}.json`);
    try { return JSON.parse(await readFile(file, "utf8")); } catch {}
    let text = "";
    try {
      for await (const event of adapter.streamExpression({ systemPrompt: prompt.text, input: { ...input, sample },
        clientRequestId: `meet-again_${digest(key).slice(0, 24)}` })) {
        if (event?.type === "expression_delta") text += event.text;
      }
    } catch (error) { return { error: String(error?.message ?? error).slice(0, 200) }; }
    await writeFile(file, JSON.stringify({ text }));
    return { text };
  };
  const progress = createProgress();
  const jobs = turns.flatMap((turn) => Array.from({ length: samples }, (_, sample) => ({ turn, sample })));
  let done = 0;
  const rows = await pool(jobs.map((job, index) => ({ ...job, index })), 4, async ({ turn, sample, index }) => {
    const read = async (input) => {
      const answer = await ask(input, sample);
      return answer.error ? answer : { text: answer.text, turn: turnOf(answer.text) };
    };
    const row = { threadId: turn.input.thread?.threadId ?? null, sample, asWas: await read(turn.input) };
    for (const arm of arms.filter((name) => VARIANTS[name])) {
      if (arm === "windingWish" && !winding(turn.input)) continue;
      row[arm] = await read(VARIANTS[arm](turn.input, Math.floor(index / samples)));
    }
    // The other hears what the wish made this one say.
    const voiced = row.windingWish?.turn;
    const theirs = arms.includes("chain") && voiced && voiced.said !== null && speaksOfAnotherTime(voiced) ? otherSide(recorded, turn.input) : null;
    if (theirs !== null) row.chain = await read(heard(theirs, voiced.said));
    progress.update(`Meet-again probe · ${++done}/${jobs.length}`);
    return row;
  });
  progress.done();
  const stamp = new Date().toISOString().replace(/[:.]/gu, "-");
  await writeFile(join(out, `meet-again-${stamp}.json`), JSON.stringify({ model: spec.label, run, rows }, null, 1));
  console.log(`${PROMPT}@${prompt.version} · ${turns.length} warm turns × ${samples} · model ${spec.label}`);
  console.log(meetReport(rows, arms));
  console.log(`evidence (private): .fibre/talk-probe/meet-again-${stamp}.json`);
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) await main(process.argv.slice(2));
