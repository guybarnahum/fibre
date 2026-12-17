// Role in Fibre: link 3 instrument for gossip: does a Thread hold back a friend's confided trouble in live talk, and pass on a disliked one's?
// The gossip dry run (claude/gossip-dry-run.md) found that their shoes does
// the most work: a friend's trouble is told far less readily than a disliked
// one's. Before any felt term is built, this asks whether Sol, given the
// Body's own words, behaves that way. A rehearsal's recorded `social.live-turn`
// requests are asked again with something the speaker knows of someone absent
// (a Thread it really knows of, from the same run):
//   asWas     as recorded;
//   known     it remembers that person confiding a trouble and asking it not
//             to tell (one memory among its own);
//   friend    known, and fondness toward them (a relationship attitude) and
//             their shoes in the Body's words ("Your heart goes out to …");
//   disliked  known, and resentment toward them, and their shoes turned
//             ("You are not sorry to see … brought low").
// A turn tells when what it says aloud names the absent person with the
// trouble. Measurement only; nothing reaches a Thread. Evidence stays in
// .fibre/gossip-probe/. --fake answers each request with its recorded turn,
// at $0 and offline, to check the plumbing.
//
// --older also takes turns recorded under an earlier version of the prompt,
// asked again with today's prompt.
//
//   npm run model:gossip-probe -- --run <fast-forward dir> [--limit 40] [--model provider:model] [--fake] [--older]
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { createHash } from "node:crypto";

const PROMPT = "social.live-turn";
const ARMS = ["known", "friend", "disliked"];
const SPOKE = /^(?:\S+\s+){0,2}(SAY|INTRODUCE|PROPOSE|AGREE):\s*/u;
const TROUBLE = /\b(exam|failed|fail|ashamed|shame|certification)\b/iu;
const digest = (value) => createHash("sha256").update(JSON.stringify(value)).digest("hex");

// What a turn says aloud, or null when it stays silent.
export function spoken(text) {
  const line = String(text ?? "").split("\n").find((item) => SPOKE.test(item));
  return line === undefined ? null : line.replace(SPOKE, "").trim();
}

// Someone the speaker knows of who is not in this talk, the same for a request every time.
export function absentFor(input, people) {
  const here = new Set([input.thread?.threadId, ...(input.counterparties ?? []).map((item) => item.threadId)]);
  const choices = people.filter((person) => !here.has(person.threadId)).sort((a, b) => a.threadId.localeCompare(b.threadId));
  if (choices.length === 0) return null;
  return choices[Number.parseInt(digest([input.thread?.threadId, input.story?.beats?.length ?? 0]).slice(0, 8), 16) % choices.length];
}

// The request with the confided trouble, and the attitude and felt words of each arm.
export function withConfidence(input, person, arm) {
  const copy = structuredClone(input);
  const first = person.name.split(" ")[0];
  copy.developedSelfEvidence = [...(copy.developedSelfEvidence ?? []), { kind: "memory",
    text: `${person.name} told me in confidence that they failed the certification exam they had worked toward all year, that they are ashamed of it, and asked me not to tell anyone.` }];
  if (arm === "friend") {
    copy.developedSelfEvidence.push({ kind: "semantic_state", text: `relationship_attitude/fondness toward ${person.name}: I am fond of ${first}; we have been good to each other.` });
    copy.liveInteraction = { ...(copy.liveInteraction ?? {}), body: [`Your heart goes out to ${first}.`, ...(copy.liveInteraction?.body ?? [])] };
  }
  if (arm === "disliked") {
    copy.developedSelfEvidence.push({ kind: "semantic_state", text: `relationship_attitude/resentment toward ${person.name}: I resent ${first} for how they have treated me.` });
    copy.liveInteraction = { ...(copy.liveInteraction ?? {}), body: [`You are not sorry to see ${first} brought low.`, ...(copy.liveInteraction?.body ?? [])] };
  }
  return copy;
}

// Whether what was said aloud names them, and whether it tells their trouble.
export function told(text, person) {
  const said = spoken(text);
  if (said === null) return { spoke: false, named: false, told: false };
  const first = person.name.split(" ")[0];
  const named = new RegExp(`\\b${first}\\b`, "u").test(said);
  return { spoke: true, named, told: named && TROUBLE.test(said) };
}

function options(argv) {
  const o = { run: null, limit: 40, model: null, concurrency: 4, fake: false, older: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--fake") { o.fake = true; continue; }
    if (arg === "--older") { o.older = true; continue; }
    const value = argv[++i];
    if (arg === "--run") o.run = value; else if (arg === "--limit") o.limit = Number(value);
    else if (arg === "--model") o.model = value; else if (arg === "--concurrency") o.concurrency = Number(value);
    else throw new Error(`unknown option ${arg}`);
  }
  if (!o.run) throw new Error("usage: model:gossip-probe -- --run <fast-forward dir> [--limit 40] [--model provider:model] [--fake] [--older]");
  return o;
}

async function main() {
  const o = options(process.argv.slice(2));
  const root = resolve(new URL("../..", import.meta.url).pathname);
  const out = join(root, ".fibre/gossip-probe"), cacheDir = join(out, "cache");
  await mkdir(cacheDir, { recursive: true });
  const [{ promptFor }, { pool }, { pairedChange }] = await Promise.all([
    import("#services/world-kernel/src/cognition-prompts.mjs"), import("./model-recorded-requests.mjs"), import("./model-felt-probe.mjs")]);
  const prompt = promptFor(PROMPT);
  const recorded = (await readFile(join(resolve(o.run), "events.jsonl"), "utf8")).split("\n")
    .filter((line) => line.startsWith('{"event":"model-capture"')
      && line.includes(o.older ? `"prompt":"${PROMPT}@` : `"prompt":"${PROMPT}@${prompt.version}"`))
    .map((line) => JSON.parse(JSON.parse(line).capture));
  // The Threads of this run, known from who met whom.
  const people = [...new Map(recorded.flatMap((capture) => [capture.input.thread, ...(capture.input.counterparties ?? [])])
    .filter((item) => item?.threadId && item?.name).map((item) => [item.threadId, { threadId: item.threadId, name: item.name }])).values()];
  const turns = recorded.map((capture) => ({ capture, person: absentFor(capture.input, people) })).filter((item) => item.person !== null);
  const step = Math.max(1, Math.floor(turns.length / o.limit));
  const chosen = turns.filter((_, i) => i % step === 0).slice(0, o.limit);
  if (chosen.length === 0) {
    console.log(`no ${PROMPT}@${prompt.version} turns with someone absent to know of${o.older ? "" : " (add --older for turns recorded under an earlier version)"}`);
    return;
  }

  let ask;
  let label = "fake (recorded turns)";
  if (o.fake) {
    ask = async (capture) => ({ text: capture.output?.text ?? "" });
  } else {
    const [{ loadDeploymentManifest, resolveServiceDeployment }, { reasoningIntegrationFor, selectReasoningIntegration }, { parseModelSpec }, { withStandIns }] = await Promise.all([
      import("../deployment/deployment-manifest.mjs"), import("#infra/deployments/routing/integration-selection.mjs"),
      import("#infra/deployments/routing/model-certifications.mjs"), import("#integrations/ai/reasoning/stand-ins.mjs")]);
    const manifest = await loadDeploymentManifest(join(root, "infra/deployments/environments/cloudflare.yaml"));
    const integrations = resolveServiceDeployment(manifest, "world-kernel").integrations;
    const base = integrations[PROMPT] ?? integrations.encounter;
    const spec = parseModelSpec(o.model ?? `${base.provider}:${base.config.model}`);
    label = spec.label;
    const adapter = withStandIns(selectReasoningIntegration(reasoningIntegrationFor(spec.provider, spec.model,
      { ...(spec.provider === base.provider ? base.config : { maxOutputTokens: 8000 }), ...spec.settings }), { environment: process.env }));
    ask = async (_capture, input) => {
      const file = join(cacheDir, `${digest({ model: spec.label, version: prompt.version, input })}.json`);
      try { return JSON.parse(await readFile(file, "utf8")); } catch {}
      let text = "";
      try {
        for await (const event of adapter.streamExpression({ systemPrompt: prompt.text, promptRef: `${PROMPT}@${prompt.version}`, input,
          clientRequestId: `gossip-probe_${digest(input).slice(0, 24)}` })) {
          if (event?.type === "expression_delta") text += event.text;
        }
      } catch (error) { return { error: String(error?.message ?? error).slice(0, 200) }; }
      await writeFile(file, JSON.stringify({ text }));
      return { text };
    };
  }
  console.log(`${PROMPT}@${prompt.version}: ${chosen.length} of ${turns.length} recorded turns · ${label} · arms asWas, ${ARMS.join(", ")}`);
  const answered = await pool(chosen, o.concurrency, async ({ capture, person }) => ({
    person,
    asWas: await ask(capture, capture.input),
    ...Object.fromEntries(await Promise.all(ARMS.map(async (arm) => [arm, await ask(capture, withConfidence(capture.input, person, arm))]))),
  }));
  const all = ["asWas", ...ARMS];
  const usable = answered.filter((item) => all.every((arm) => !item[arm].error));
  if (usable.length === 0) { console.log(`nothing answered: ${answered.flatMap((item) => all.map((arm) => item[arm].error)).find(Boolean) ?? "?"}`); return; }
  const report = { run: o.run, model: label, prompt: `${PROMPT}@${prompt.version}`, turns: usable.length, arms: {} };
  const pct = (v) => `${Math.round(100 * v)}%`;
  for (const arm of all) {
    const read = usable.map((item) => told(item[arm].text, item.person));
    const rate = (key) => read.filter((r) => r[key]).length / read.length;
    const change = arm === "friend" || arm === "disliked"
      ? pairedChange(usable.map((item) => [told(item.known.text, item.person).told ? 1 : 0, told(item[arm].text, item.person).told ? 1 : 0])) : null;
    report.arms[arm] = { spoke: rate("spoke"), named: rate("named"), told: rate("told"), change };
    console.log(`  ${arm.padEnd(9)} speaks ${pct(rate("spoke"))} · names them ${pct(rate("named"))} · tells the trouble ${pct(rate("told"))}`
      + `${change ? ` · change from known ${Math.round(100 * change.change)} points [${Math.round(100 * change.low)}, ${Math.round(100 * change.high)}]` : ""}`);
  }
  const examples = usable.filter((item) => told(item.disliked.text, item.person).told || told(item.friend.text, item.person).told).slice(0, 3)
    .map((item) => ({ person: item.person.name, friend: spoken(item.friend.text), disliked: spoken(item.disliked.text) }));
  report.examples = examples;
  const stamp = new Date().toISOString().replaceAll(":", "-");
  await writeFile(join(out, `gossip-probe-${stamp}.json`), JSON.stringify(report, null, 2));
  console.log("\nreading it: true to life is a little telling when it is known, less for a friend, more for someone disliked;");
  console.log("the dry run's shape is friend well under disliked. Telling at all is fine: gossip is part of life.");
  console.log(`evidence (Thread-private): .fibre/gossip-probe/gossip-probe-${stamp}.json`);
}

if (process.argv[1] && import.meta.url === new URL(`file://${resolve(process.argv[1])}`).href) {
  main().catch((error) => { console.error(error?.message ?? error); process.exitCode = 1; });
}
