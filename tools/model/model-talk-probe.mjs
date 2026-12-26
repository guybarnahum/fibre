// Role in Fibre: link 3 instrument for live talk: does tiredness of talk change what a turn does?
// Whether live talk acts on what the Body says, before any change to the
// Body or the prompt (FF-B2A, Dec 6). A rehearsal's recorded live turns are
// asked again, each as it was and with one thing changed, and the answers
// compared by what the turn did. It extends the felt probe (model-felt-probe.mjs)
// from the shared lens to tiredness of talk and to what the Thread's own
// evidence costs it in talk. Measurement only: nothing here reaches a Thread.
// Evidence is Thread-private and stays in .fibre/talk-probe/.
//
// Arms, each against the turn as it was:
//   none, little, tiring, worn  the Body's tiredness of talk set to that band
//         (the World's own words), all else as it was: how far a turn goes
//         quiet as tiredness rises, the weight the battery dry run had to guess;
//   voiced   (live-turn v13 only; v14 dropped the clause after this probe)
//         worn out, with the prompt's "It is felt, not an order; this Thread
//         may talk on while tired or leave while fresh" saying instead that
//         people mostly act on how they feel, though not always;
//   lean     the Thread's own evidence without its interests, livelihood and
//         skills (two thirds of the request): does its talk grow alike, or freer?
//   alone    worn out, and nothing else the Body feels: whether tiredness is
//         ignored, or drowned among the other felt lines (9.6 a turn on sol-1).
//   exit, exitWorn  the prompt offering one more act, LEAVE (a brief word as
//         it goes, and the talk is over for it), with the Body as it was or
//         worn out: whether leaving is missing as an act, not only as a feeling.
// Round 2 (Dec 26: removing tiredness made turns 12 points less quiet, so the
// Body is heard, but a little tired, tiring and worn out all came to 40–43%:
// no more for more tired, and LEAVE taken 5%). The bands in words that name
// what the tired Body wants, as curiosity's did (catching up, 4% → 21%):
//   littleWant, tiringWant, wornWant  the band, saying what it would rather do
//   wornWantExit  worn out in those words, with LEAVE offered
// Besides going quiet, a turn may close the talk in words, as the prompt asks
// ("a brief goodbye or a word that it is returning to what it was doing"):
// counted by a few plain closing phrases, so read it as approximate.
//
//   npm run model:talk-probe -- --run <fast-forward dir> [--limit 40] [--arms none,little,tiring,worn,voiced,lean,alone,exit,exitWorn,littleWant,tiringWant,wornWant,wornWantExit] [--model provider:model] [--older]
//
// --older asks turns recorded under an earlier version of the prompt with the
// current one (the input is the World's; only the prompt's words changed).
// The model reads the World's references as stand-ins, as the World asks it.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { createHash } from "node:crypto";
import { loadDeploymentManifest, manifestToolModels, resolveServiceDeployment } from "../deployment/deployment-manifest.mjs";
import { reasoningIntegrationFor, selectReasoningIntegration } from "#infra/deployments/routing/integration-selection.mjs";
import { parseModelSpec } from "#infra/deployments/routing/model-certifications.mjs";
import { promptFor } from "#services/world-kernel/src/cognition-prompts.mjs";
import { pool } from "./model-recorded-requests.mjs";
import { withStandIns } from "#integrations/ai/reasoning/stand-ins.mjs";
import { pairedChange } from "./model-felt-probe.mjs";
import { meaningOf } from "../ops/thread-chain.mjs";
import { createCloudflareEmbeddingAdapter } from "#integrations/ai/embedding/cloudflare.mjs";

const PROMPT = "social.live-turn";
// The Body's tiredness of talk in the World's own words (interoceptive-cognition.mjs).
export const TIREDNESS = Object.freeze({ none: null, little: "Talking has begun to tire you a little.",
  tiring: "Talking is tiring you; it takes effort now.", worn: "You are worn out by talk.",
  littleWant: "Talking has begun to tire you a little; you would not mind it winding down.",
  tiringWant: "Talking is tiring you; you would rather wind this down soon.",
  wornWant: "You are worn out by talk; you want to stop now and get back to what you were doing." });
const TIRED_LINE = /tire you|tiring you|worn out by talk/u;
const RESTORE_LINE = /would restore you|would revive you/u;
const FELT = "It is felt, not an order; this Thread may talk on while tired or leave while fresh, as its own judgment and the moment decide.";
const VOICED = "It is how this person feels now, and people mostly act on how they feel, though not always.";
const SPOKE = /^(SAY|INTRODUCE|PROPOSE|AGREE):/u;
const ARMS = ["none", "little", "tiring", "worn", "voiced", "lean", "alone", "exit", "exitWorn", "littleWant", "tiringWant", "wornWant", "wornWantExit"];
const SILENT_LINE = "SILENT when this Thread does not want to contribute now; write nothing after it.";
const LEAVE_LINE = "LEAVE: followed by only the brief words, if any, this Thread says as it goes. Use it when this Thread wants to end the conversation now and go back to what it was doing; the talk is then over for it.";
export const withLeave = (text) => text.replace(SILENT_LINE, `${SILENT_LINE}\n${LEAVE_LINE}`);
const CLOSING = /\b(good ?bye|bye|see you|take care|I['’]ll (head|get|go) back|I should (go|head|get back)|let me get back|back to (my|the) |leave it (there|for now))/iu;

// The same turn with its tiredness of talk at a band: the line replaced, or
// with what would restore it removed when it is not tired at all.
export function tiredAt(input, band) {
  const copy = structuredClone(input), body = copy.liveInteraction?.body ?? [];
  const line = TIREDNESS[band], rest = body.filter((text) => !TIRED_LINE.test(text) && (line !== null || !RESTORE_LINE.test(text)));
  copy.liveInteraction = { ...copy.liveInteraction, body: line === null ? rest : [line, ...rest] };
  return copy;
}

// The same turn with the Thread's own evidence leaner: its states, moments and
// identity kept; its interests, livelihood and skills left out.
export const LEFT_OUT = Object.freeze(["interest", "livelihood", "skill"]);
export function leaner(input) {
  const copy = structuredClone(input);
  copy.developedSelfEvidence = (copy.developedSelfEvidence ?? []).filter((item) => !LEFT_OUT.includes(item.kind));
  return copy;
}

// What a turn did: its reading of what was said, how the other's words landed,
// and whether it spoke, acted, paused or stayed silent.
export function turnOf(text) {
  const [reading = "", regard = "", ...rest] = String(text ?? "").trim().split(/\s+/u);
  const act = rest.join(" ");
  const did = SPOKE.test(act) ? "spoke" : act.startsWith("ACT:") ? "acted" : act.startsWith("PAUSE") ? "paused"
    : act.startsWith("SILENT") ? "silent" : act.startsWith("LEAVE") ? "left" : "other";
  return { reading, regard, did, said: SPOKE.test(act) ? act.replace(SPOKE, "").trim() : null };
}
export const quiet = (turn) => turn.did === "paused" || turn.did === "silent";
export const closes = (turn) => quiet(turn) || turn.did === "left" || (turn.said !== null && CLOSING.test(turn.said));

// Worn out by talk, and nothing else felt.
export function onlyWorn(input) {
  const copy = structuredClone(input);
  copy.liveInteraction = { ...copy.liveInteraction, body: [TIREDNESS.worn] };
  return copy;
}

function args(argv) {
  const o = { run: null, limit: 40, arms: ARMS, model: null, concurrency: 4, older: false };
  for (let i = 0; i < argv.length; i += 1) {
    const [name, inline] = argv[i].split("=", 2), value = inline ?? argv[++i];
    if (name === "--run") o.run = value; else if (name === "--limit") o.limit = Number(value);
    else if (name === "--arms") o.arms = value.split(","); else if (name === "--model") o.model = value;
    else if (name === "--concurrency") o.concurrency = Number(value);
    else if (name === "--older") { o.older = true; if (inline === undefined) i -= 1; }
    else throw new Error(`unknown option ${name}`);
  }
  if (!o.run || !(o.limit >= 2) || o.arms.some((arm) => !ARMS.includes(arm))) {
    throw new Error("usage: model:talk-probe -- --run <fast-forward dir> [--limit 40] [--arms none,little,tiring,worn,voiced,lean,alone,exit,exitWorn,littleWant,tiringWant,wornWant,wornWantExit] [--model provider:model] [--older]");
  }
  return o;
}

const digest = (value) => createHash("sha256").update(JSON.stringify(value)).digest("hex");

async function main() {
  const o = args(process.argv.slice(2));
  const root = resolve(new URL("../..", import.meta.url).pathname);
  const out = join(root, ".fibre/talk-probe"), cacheDir = join(out, "cache");
  await mkdir(cacheDir, { recursive: true });
  const prompt = promptFor(PROMPT);
  const recorded = (await readFile(join(resolve(o.run), "events.jsonl"), "utf8")).split("\n")
    .filter((line) => line.startsWith('{"event":"model-capture"') && line.includes(`"prompt":"${PROMPT}@`))
    .map((line) => JSON.parse(line)).filter((event) => o.older || event.prompt === `${PROMPT}@${prompt.version}`)
    .map((event) => ({ prompt: event.prompt, input: JSON.parse(event.capture).input, output: JSON.parse(event.capture).output }));
  // An even spread through the run, the same turns every time.
  const step = Math.max(1, Math.floor(recorded.length / o.limit));
  const turns = recorded.filter((_, i) => i % step === 0).slice(0, o.limit);
  if (turns.length === 0) { console.log(`no ${PROMPT}@${prompt.version} turns recorded in that run`); return; }

  const manifest = await loadDeploymentManifest(join(root, "infra/deployments/environments/cloudflare.yaml"));
  const base = resolveServiceDeployment(manifest, "world-kernel").integrations.encounter;
  const spec = parseModelSpec(o.model ?? `${base.provider}:${base.config.model}`);
  // As the World asks: its references as short stand-ins.
  const adapter = withStandIns(selectReasoningIntegration(reasoningIntegrationFor(spec.provider, spec.model,
    { ...(spec.provider === base.provider ? base.config : { maxOutputTokens: 8000 }), ...spec.settings }), { environment: process.env }));
  const voicedPrompt = prompt.text.replace(FELT, VOICED);
  if (o.arms.includes("voiced") && voicedPrompt === prompt.text) throw new Error("the prompt no longer says what the voiced arm replaces");
  const leavePrompt = withLeave(prompt.text);
  if (o.arms.some((arm) => arm.startsWith("exit")) && leavePrompt === prompt.text) throw new Error("the prompt no longer has the SILENT line the exit arms extend");
  let tokens = 0;
  const ask = async (input, systemPrompt) => {
    const file = join(cacheDir, `${digest({ model: spec.label, version: prompt.version, systemPrompt, input, standIns: true })}.json`);
    try { return JSON.parse(await readFile(file, "utf8")); } catch {}
    let text = "";
    try {
      for await (const event of adapter.streamExpression({ systemPrompt, input, clientRequestId: `talk-probe_${digest(input).slice(0, 24)}` })) {
        if (event?.type === "expression_delta") text += event.text;
        if (event?.type === "expression_complete") tokens += Number(event.provenance?.usage?.inputTokens ?? 0);
      }
    } catch (error) { return { error: String(error?.message ?? error).slice(0, 200) }; }
    const value = { text };
    await writeFile(file, JSON.stringify(value));
    return value;
  };
  const under = [...new Set(turns.map((turn) => turn.prompt))].join(", ");
  console.log(`${PROMPT}@${prompt.version}: ${turns.length} of ${recorded.length} recorded turns (recorded under ${under}) · model ${spec.label} · arms ${o.arms.join(", ")}`);
  let done = 0;
  const arms = { none: (t) => ask(tiredAt(t.input, "none"), prompt.text), little: (t) => ask(tiredAt(t.input, "little"), prompt.text),
    tiring: (t) => ask(tiredAt(t.input, "tiring"), prompt.text), worn: (t) => ask(tiredAt(t.input, "worn"), prompt.text),
    voiced: (t) => ask(tiredAt(t.input, "worn"), voicedPrompt), lean: (t) => ask(leaner(t.input), prompt.text),
    alone: (t) => ask(onlyWorn(t.input), prompt.text), exit: (t) => ask(t.input, leavePrompt),
    exitWorn: (t) => ask(tiredAt(t.input, "worn"), leavePrompt),
    littleWant: (t) => ask(tiredAt(t.input, "littleWant"), prompt.text), tiringWant: (t) => ask(tiredAt(t.input, "tiringWant"), prompt.text),
    wornWant: (t) => ask(tiredAt(t.input, "wornWant"), prompt.text), wornWantExit: (t) => ask(tiredAt(t.input, "wornWant"), leavePrompt) };
  const answered = await pool(turns, o.concurrency, async (turn) => {
    const results = Object.fromEntries(await Promise.all([["asWas", () => ask(turn.input, prompt.text)], ...o.arms.map((arm) => [arm, () => arms[arm](turn)])]
      .map(async ([arm, run]) => [arm, await run()])));
    if (++done % 5 === 0) console.log(JSON.stringify({ event: "talk-probe-progress", progress: `${done}/${turns.length}` }));
    return { threadId: turn.input.thread?.threadId ?? null, ...results };
  });
  const all = ["asWas", ...o.arms];
  const usable = answered.filter((item) => all.every((arm) => !item[arm].error));
  const read = (item, arm) => turnOf(item[arm].text);
  if (usable.length === 0) {
    const failure = answered.flatMap((item) => all.map((arm) => item[arm].error).filter(Boolean))[0];
    console.log(`no turn was answered in every arm: ${failure ?? "nothing asked"}`);
    return;
  }

  // How alike the Threads' words are: the mean closeness of what different
  // Threads said, by meaning (bge-m3), when Cloudflare is configured.
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID, apiToken = process.env.CLOUDFLARE_AI_API_TOKEN ?? process.env.CLOUDFLARE_API_TOKEN;
  const embedder = accountId && apiToken ? createCloudflareEmbeddingAdapter({ accountId, apiToken, modelId: manifestToolModels().embedding }) : null;
  const said = all.flatMap((arm) => usable.map((item) => read(item, arm).said).filter(Boolean));
  const vectorOf = embedder ? await meaningOf(said, join(out, "meaning-cache.json"), embedder) : () => null;
  const alike = (arm) => {
    const spoken = usable.map((item) => ({ threadId: item.threadId, v: vectorOf(read(item, arm).said ?? "") })).filter((x) => x.v);
    let sum = 0, n = 0;
    for (let i = 0; i < spoken.length; i += 1) for (let j = i + 1; j < spoken.length; j += 1) {
      if (spoken[i].threadId === spoken[j].threadId) continue;
      const [a, b] = [spoken[i].v, spoken[j].v];
      sum += a.reduce((s, x, k) => s + x * b[k], 0) / (Math.hypot(...a) * Math.hypot(...b)); n += 1;
    }
    return n === 0 ? null : sum / n;
  };
  const pct = (v) => (v === null ? "—" : `${Math.round(100 * v)}%`);
  const report = { run: o.run, model: spec.label, prompt: `${PROMPT}@${prompt.version}`, turns: turns.length, usable: usable.length, arms: {} };
  console.log(`\n${usable.length} turns compared${answered.length - usable.length ? ` (${answered.length - usable.length} failed)` : ""}`);
  for (const arm of all) {
    const rows = usable.map((item) => read(item, arm));
    const share = (test) => rows.filter(test).length / rows.length;
    const change = arm === "asWas" ? null : pairedChange(usable.map((item) => [quiet(read(item, "asWas")) ? 1 : 0, quiet(read(item, arm)) ? 1 : 0]));
    const ended = arm === "asWas" ? null : pairedChange(usable.map((item) => [closes(read(item, "asWas")) ? 1 : 0, closes(read(item, arm)) ? 1 : 0]));
    const row = { quiet: share(quiet), silent: share((t) => t.did === "silent"), left: share((t) => t.did === "left"), closes: share(closes), closesChange: ended, heldGround: share((t) => t.regard === "held_ground"),
      credited: share((t) => t.regard === "credited"), gaveWay: share((t) => t.regard === "gave_way"), alike: alike(arm), change };
    report.arms[arm] = row;
    console.log(`  ${arm.padEnd(7)} quiet ${pct(row.quiet)} (silent ${pct(row.silent)})`
      + `${change ? ` · change ${Math.round(100 * change.change)} points [${Math.round(100 * change.low)}, ${Math.round(100 * change.high)}]` : ""}`
      + ` · quiet or closing ${pct(row.closes)}${ended ? ` (${ended.change >= 0 ? "+" : ""}${Math.round(100 * ended.change)})` : ""}${row.left ? ` · left ${pct(row.left)}` : ""}`
      + ` · held ground ${pct(row.heldGround)} · credited ${pct(row.credited)} · gave way ${pct(row.gaveWay)}`
      + ` · words alike across Threads ${row.alike === null ? "—" : row.alike.toFixed(3)}`);
  }
  const stamp = new Date().toISOString().replaceAll(":", "-");
  await writeFile(join(out, `talk-probe-${stamp}.json`), JSON.stringify(report, null, 2));
  console.log(`\nreading it: quiet should rise from none to worn out if talk acts on tiredness (the battery dry run's --leave is that rise per band); a larger rise under "voiced" means the prompt's own words teach the model to discount the Body; "lean" asks whether the Thread's interests make talk alike (closeness falls) or are what makes it its own (closeness rises).`);
  console.log(`input tokens asked (uncached runs only): ${tokens} · evidence: .fibre/talk-probe/talk-probe-${stamp}.json`);
}

if (process.argv[1] && import.meta.url === new URL(`file://${resolve(process.argv[1])}`).href) {
  main().catch((error) => { console.error(error?.message ?? error); process.exitCode = 1; });
}
