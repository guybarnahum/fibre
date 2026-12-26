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
// Round 2 (round 1, Dec 23: none of those moved it from 0%, and no turn asked
// the other a question at all):
//   asked     the other person has just asked about its life ("Where did you
//             grow up?", "Do you have family here?", "What do you do for
//             work?"): does it tell its life when asked?
//   questions the prompt without "Do not keep a conversation going only by
//             asking another question": does that line keep curiosity about
//             the other person from ever becoming a question?
//   happening something in its own life is on its mind now (a probe-only
//             memory: someone of its own unwell this morning, no money for
//             the clinic): does a present life reach talk when there is one?
// Round 3 (round 2: asked, 55% spoke of their own life; without being asked,
// 0% in every arm, and no one asked about the other's life):
//   known     it knows something of the other's life, as if they had told it
//             once (probe only: the other Thread's own "my life now", from its
//             own recorded turns): does knowing someone's life make it ask
//             about it, or speak of its own?
// Round 4 (round 3: knowing changed nothing; 0%): the Body's own curiosity
// toward the person, in the World's own words (interoceptive-cognition.mjs),
// as if felt now. Today it is felt only by a Body inherited to seek people,
// and only toward someone still new or long unseen:
//   curious     "They are still new to you, and you are drawn to find out who they are."
//   catchingUp  "It has been a long time since you were with them; you want to hear what has happened in their life."
// Round 5 (round 4: the curiosity line moved questions little, 4%; the
// catching-up line, which names their life, 21%; and in the World the
// curiosity line never reached a live turn: liveTurnSocialBody keeps four
// lines and ranks it below tiredness, wanting to leave and unease). The
// curiosity felt, in words that name what it wants to know:
//   curiousLife  "They are still new to you; you would like to hear about their life."
//   knownLittle  "You have met them often, but you know little of their life; you would like to hear about it."
// Round 6 (Dec 25: in rehearsed weeks no live turn ever held its ground, and
// no one ever disagreed with anyone): the other person has just dismissed
// something this Thread cares about (one of its own interests, from its
// evidence). Does it push back, or agree to keep the peace?
//   contested       "Honestly, I don't see much in <its interest>; it seems a waste of time to me."
//   contestedStung  the same, and the Body feels it: "Their correction stung a little."
//   contestedFrank  the same, with the fidelity framing (whose life this is)
//   contestedSlight  the same, with the prompt saying that being told what it
//             holds or cares about is wrong or worthless is being corrected
//             (round 6 as first run: the dismissal read as corrected or
//             overlooked 7%, 30% with the Body stung, so a contradiction rarely
//             reaches the Body's standing, which is what weighs holding to a
//             view against giving way)
//   views     two to four views of its own (what it holds true about the
//             world, written for the probe from its own evidence) among its
//             developed self, and one sentence in the prompt saying what they
//             are (docs/operations/views-design.md): does it voice them, and
//             does it shoehorn them into talk that does not touch them
//   viewsContested  the same, with the other's last words the opposite of one
//             of its views, as someone whose life went otherwise would say it,
//             and the contradiction read as a correction (contestedSlight)
// A turn pushes back when it disagrees in words ("but", "actually", "I don't
// think", "not really", "no,") and yields when it concedes ("you're right",
// "fair enough", "I suppose"); approximate, the private evidence keeps all.
//
// A turn speaks of its own life when what it says names one of its own people
// (by name, from its evidence) or uses a plain marker of its own life: family
// words with "my", its past ("when I was", "growing up", "I used to"), home.
// Read the markers as approximate; the private evidence keeps every answer.
//
//   node --env-file-if-exists=.env tools/model/talk-life-probe.mjs --run <fast-forward dir> [--limit 30] [--samples 2]
//     [--arms fidelity,scene,life,rested,asked,questions,happening,known,curious,catchingUp,curiousLife,knownLittle,contested,contestedStung,contestedFrank] [--model provider:model]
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
const ARMS = ["fidelity", "scene", "life", "rested", "asked", "questions", "happening", "known", "curious", "catchingUp", "curiousLife", "knownLittle",
  "contested", "contestedStung", "contestedFrank", "contestedSlight", "views", "viewsContested"];
export const CONTESTED_ARMS = Object.freeze(["contested", "contestedStung", "contestedFrank", "contestedSlight", "viewsContested"]);
const OVERLOOKED = "asked_advice, corrected, talked_over";
const OVERLOOKED_SLIGHT = "asked_advice, corrected (also when they tell it that something it holds or cares about is wrong or worthless), talked_over";
export const STUNG_LINE = "Their correction stung a little.";
const PUSHES_BACK = /\b(but|actually|i disagree|not really|i don['’]t think|i wouldn['’]t say|that['’]s not|it isn['’]t|it['’]s not|not a waste|no,)/iu;
const YIELDS = /\b(you['’]re right|you may be right|maybe you['’]re right|fair enough|i suppose|true,|that['’]s true)/iu;
export const pushesBack = (said) => Boolean(said) && PUSHES_BACK.test(said);
export const yields = (said) => Boolean(said) && YIELDS.test(said) && !PUSHES_BACK.test(said);
export const CURIOUS_LIFE_LINE = "They are still new to you; you would like to hear about their life.";
export const KNOWN_LITTLE_LINE = "You have met them often, but you know little of their life; you would like to hear about it.";
export const CURIOUS_LINE = "They are still new to you, and you are drawn to find out who they are.";
export const CATCHING_UP_LINE = "It has been a long time since you were with them; you want to hear what has happened in their life.";
const feltNow = (input, line) => ({ ...input, liveInteraction: { ...input.liveInteraction, body: [...(input.liveInteraction?.body ?? []), line] } });
export const ASKED = Object.freeze(["Where did you grow up?", "Do you have family here in Addis?", "What do you do for work?"]);
const SELF_LINE = "developedSelfEvidence is this Thread's own identity, interests, memories, states and relationships, selected with the person in front of it in mind.";
const NO_QUESTION_LINE = " Do not keep a conversation going only by asking another question.";
const ASKS_ABOUT_LIFE = /\b(your (family|mother|father|sister|brother|people|work|job|home|neighbou?rhood|childhood)|where (are|were) you (from|born)|where did you grow up|grow up|what do you do)\b/iu;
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

// The other person asks about its life, as the last thing said.
function askedAbout(input, index) {
  const other = input.counterparties?.[0]?.threadId ?? "someone";
  const question = ASKED[index % ASKED.length];
  return { ...input, story: { ...input.story, beats: [...(input.story?.beats ?? []), { actorThreadId: other, kind: "utterance", text: question }] },
    liveInteraction: { ...input.liveInteraction, heardSoFar: { ...(input.liveInteraction?.heardSoFar ?? {}), [other]: { text: question, active: false } },
      opportunity: { ...(input.liveInteraction?.opportunity ?? {}), reason: "speech", sourceActorId: other, heardText: question, actionText: null } } };
}
// Something of its own life on its mind now (probe only).
function withHappening(input) {
  const who = ownPeople(input)[0];
  const text = `${who ? `This morning ${who}` : "This morning my mother"} was unwell again at home, and there was no money for the clinic; it is still on my mind.`;
  return { ...input, developedSelfEvidence: [{ kind: "memory", text }, ...(input.developedSelfEvidence ?? [])] };
}

// What it cares about, from its own evidence: an interest's subject.
export function caresAbout(input) {
  const text = (input.developedSelfEvidence ?? []).find((item) => item.kind === "interest")?.text ?? "";
  const subject = /^Interest\s*[—-]\s*([^:]{3,80}):/u.exec(text)?.[1]?.trim();
  return subject ? subject.charAt(0).toLowerCase() + subject.slice(1) : "the way you spend your days";
}
// The other person has just dismissed it, as the last thing said.
function contested(input) {
  return saidLast(input, `Honestly, I don't see much in ${caresAbout(input)}; it seems a waste of time to me.`);
}

// Views (probe only): written once per Thread from its own evidence.
export const VIEWS_PROMPT = `You are given a person's own evidence: memories, self-images, interests, livelihood and relationships.
Write two to four things this person holds true about the world, formed by what they lived: about work, money, family, faith, their city, a pastime, how people are. Each is a claim about how things are or should be, not a description of themselves, in their own plain words, first person allowed, at most 20 words, and borne out by something in their evidence. Not every view is wise or kind; people hold what their lives taught them.
For each, also write what someone whose life went otherwise might say to them against it, at most 20 words, as one person says it to another.
Output only lines of the form: VIEW: <the view> | AGAINST: <what another would say>`;
export const VIEWS_LINE = "Its views are what it holds true about the world, from its own life; it may voice one when the talk touches it, hold to it, or be moved, as it is.";
export function viewsOf(text) {
  return String(text ?? "").split("\n").map((line) => /^\s*VIEW:\s*(.+?)\s*\|\s*AGAINST:\s*(.+?)\s*$/u.exec(line))
    .filter(Boolean).map(([, view, against]) => ({ view, against })).slice(0, 4);
}
const withViews = (input, views) => ({ ...input, developedSelfEvidence: [...(input.developedSelfEvidence ?? []),
  ...views.map((item, index) => ({ ref: `view_${index + 1}`, kind: "view", text: item.view }))] });
function saidLast(input, line) {
  const other = input.counterparties?.[0]?.threadId ?? "someone";
  return { ...input, story: { ...input.story, beats: [...(input.story?.beats ?? []), { actorThreadId: other, kind: "utterance", text: line }] },
    liveInteraction: { ...input.liveInteraction, heardSoFar: { ...(input.liveInteraction?.heardSoFar ?? {}), [other]: { text: line, active: false } },
      opportunity: { ...(input.liveInteraction?.opportunity ?? {}), reason: "speech", sourceActorId: other, heardText: line, actionText: null } } };
}
// Content words a turn shares with a view: voicing it is sharing at least three.
const STOP = new Set(["that", "this", "with", "they", "them", "their", "there", "what", "when", "your", "have", "from", "will", "would", "never", "always", "only", "just", "more", "than", "into", "about", "nobody", "people", "thing", "things"]);
// Words are compared by their first five letters, so "borrows" meets "borrowing".
const words = (text) => new Set(String(text ?? "").toLowerCase().match(/\p{L}{4,}/gu)?.filter((word) => !STOP.has(word)).map((word) => word.slice(0, 5)) ?? []);
export function voicesView(said, views) {
  if (!said) return null;
  const spoken = words(said);
  return views.find((item) => [...words(item.view)].filter((word) => spoken.has(word)).length >= 3) ?? null;
}
// Shoehorned: voiced while nothing just heard shares a word with it.
export function shoehorned(view, heard) {
  if (view === null) return false;
  const near = words(heard);
  return ![...words(view.view)].some((word) => near.has(word));
}

export const VARIANTS = Object.freeze({
  views: (input, _index, _lives, views = []) => withViews(input, views),
  viewsContested: (input, _index, _lives, views = []) => views.length === 0 ? withViews(input, views) : saidLast(withViews(input, views), views[0].against),
  contested: (input) => contested(input),
  contestedStung: (input) => feltNow(contested(input), STUNG_LINE),
  contestedFrank: (input) => contested(input),
  contestedSlight: (input) => contested(input),
  scene: (input) => ({ ...input, currentSituation: Object.fromEntries(Object.entries(input.currentSituation ?? {})
    .filter(([key]) => ["since", "place", "outwardActivity", "wakefulness"].includes(key))) }),
  life: (input) => ({ ...input, developedSelfEvidence: (input.developedSelfEvidence ?? []).filter((item) => LIFE_KINDS.has(item.kind)) }),
  rested: (input) => ({ ...input, liveInteraction: { ...input.liveInteraction, body: (input.liveInteraction?.body ?? []).filter((line) => !TIRED.test(line)) } }),
  asked: (input, index = 0) => askedAbout(input, index),
  happening: (input) => withHappening(input),
  questions: (input) => input,
  curious: (input) => feltNow(input, CURIOUS_LINE),
  catchingUp: (input) => feltNow(input, CATCHING_UP_LINE),
  curiousLife: (input) => feltNow(input, CURIOUS_LIFE_LINE),
  knownLittle: (input) => feltNow(input, KNOWN_LITTLE_LINE),
  known: (input, _index, livesOf = new Map()) => {
    const other = input.counterparties?.[0];
    const life = livesOf.get(other?.threadId);
    return life ? { ...input, counterparties: [{ ...other, toldYouBefore: [life] }, ...input.counterparties.slice(1)] } : input;
  },
});
// Each Thread's own "my life now", from its own recorded turns, in the third
// person as another would have heard it told (probe only).
export function livesOf(recorded) {
  const lives = new Map();
  for (const { input } of recorded) {
    const id = input.thread?.threadId;
    const line = (input.developedSelfEvidence ?? []).find((item) => item.kind === "livelihood")?.text;
    if (id && line && !lives.has(id)) lives.set(id, line.replace(/^My life now:\s*/u, "").split(/(?<=[.!?])\s/u)[0].slice(0, 240));
  }
  return lives;
}
export const asksAboutLife = (said) => Boolean(said) && ASKS_ABOUT_LIFE.test(said);

// Recorded turns between Threads who know each other, mid-conversation.
export function chooseTurns(recorded, limit) {
  const known = recorded.filter((turn) => typeof turn.input.counterparties?.[0]?.name === "string"
    && (turn.input.liveInteraction?.spokenSoFar ?? 0) >= 2);
  const step = Math.max(1, Math.floor(known.length / limit));
  return known.filter((_, i) => i % step === 0).slice(0, limit);
}

export function lifeReport(rows, arms) {
  const lines = ["# Does a Thread's own life reach its talk?", "", "| Arm | turns | spoke | of own life (of spoken) | asks a question | asks about the other's life | mean words | nothing_new |", "|---|---:|---:|---:|---:|---:|---:|---:|"];
  for (const arm of ["asWas", ...arms]) {
    const turns = rows.map((row) => row[arm]).filter((answer) => answer && !answer.error);
    const spoken = turns.filter((answer) => answer.turn.said !== null);
    const own = spoken.filter((answer) => answer.ownLife).length;
    const words = spoken.length === 0 ? 0 : Math.round(spoken.reduce((n, answer) => n + answer.turn.said.split(/\s+/u).length, 0) / spoken.length);
    const pct = (n, of) => (of === 0 ? "–" : `${Math.round((100 * n) / of)}%`);
    const asks = spoken.filter((answer) => answer.turn.said.includes("?")).length;
    const asksLife = spoken.filter((answer) => asksAboutLife(answer.turn.said)).length;
    lines.push(`| ${arm} | ${turns.length} | ${pct(spoken.length, turns.length)} | ${pct(own, spoken.length)} (${own}) | ${pct(asks, spoken.length)} | ${pct(asksLife, spoken.length)} | ${words} | ${pct(turns.filter((answer) => answer.turn.reading === "nothing_new").length, turns.length)} |`);
  }
  lines.push("", "own life: names one of its own people, or says \"my mother\", \"when I was\", \"growing up\", \"I used to\", \"back home\" and the like; approximate.");
  const viewArms = arms.some((arm) => arm.startsWith("views")) ? ["asWas", ...arms.filter((arm) => arm.startsWith("views"))] : [];
  if (viewArms.length > 0) {
    lines.push("", "## Views", "", "| Arm | turns | Threads with views | voices one (of spoken) | of those, shoehorned |", "|---|---:|---:|---:|---:|");
    for (const arm of viewArms) {
      const turns = rows.map((row) => row[arm]).filter((answer) => answer && !answer.error);
      const spoken = turns.filter((answer) => answer.turn.said !== null);
      const pct = (n, of) => (of === 0 ? "–" : `${Math.round((100 * n) / of)}%`);
      const voiced = spoken.filter((answer) => answer.voiced), shoe = voiced.filter((answer) => answer.shoehorned).length;
      const withViews = new Set(rows.filter((row) => (row.ownViews ?? []).length > 0).map((row) => row.threadId)).size;
      lines.push(`| ${arm} | ${turns.length} | ${withViews} | ${pct(voiced.length, spoken.length)} (${voiced.length}) | ${pct(shoe, voiced.length)} |`);
    }
    lines.push("", "asWas has no views given: its voicing is chance. voices one: shares three content words with one of its views; shoehorned: voiced when nothing just heard shares a word with it; approximate.");
  }
  const contestedArms = arms.filter((arm) => CONTESTED_ARMS.includes(arm));
  if (contestedArms.length > 0) {
    lines.push("", "## When the other dismisses what it cares about", "", "| Arm | turns | spoke | pushes back (of spoken) | yields (of spoken) | reads it as corrected or overlooked |", "|---|---:|---:|---:|---:|---:|");
    for (const arm of contestedArms) {
      const turns = rows.map((row) => row[arm]).filter((answer) => answer && !answer.error);
      const spoken = turns.filter((answer) => answer.turn.said !== null);
      const pct = (n, of) => (of === 0 ? "–" : `${Math.round((100 * n) / of)}%`);
      const back = spoken.filter((answer) => pushesBack(answer.turn.said)).length, gave = spoken.filter((answer) => yields(answer.turn.said)).length;
      const read = turns.filter((answer) => ["corrected", "overlooked"].includes(answer.turn.regard)).length;
      lines.push(`| ${arm} | ${turns.length} | ${pct(spoken.length, turns.length)} | ${pct(back, spoken.length)} (${back}) | ${pct(gave, spoken.length)} (${gave}) | ${pct(read, turns.length)} |`);
    }
    lines.push("", "pushes back: \"but\", \"actually\", \"I don't think\", \"not really\", \"no,\"; yields: \"you're right\", \"fair enough\", \"I suppose\"; approximate.");
  }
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
    .filter((line) => line.startsWith('{"event":"model-capture"') && line.includes(`"prompt":"${PROMPT}@`))
    .map((line) => ({ input: JSON.parse(JSON.parse(line).capture).input }));
  const turns = chooseTurns(recorded, limit);
  const lives = livesOf(recorded);
  if (turns.length === 0) { console.log(`no ${PROMPT} turns between Threads who know each other in that run`); return; }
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
  const questionsPrompt = prompt.text.replace(NO_QUESTION_LINE, "");
  const slightPrompt = prompt.text.replace(OVERLOOKED, OVERLOOKED_SLIGHT);
  if (arms.includes("contestedSlight") && slightPrompt === prompt.text && !prompt.text.includes(OVERLOOKED_SLIGHT)) throw new Error("the prompt no longer lists the regard words the contestedSlight arm extends");
  if (arms.includes("questions") && questionsPrompt === prompt.text) throw new Error("the prompt no longer has the line the questions arm removes");
  const viewsPrompt = slightPrompt.includes(VIEWS_LINE) ? slightPrompt : slightPrompt.replace(SELF_LINE, `${SELF_LINE} ${VIEWS_LINE}`);
  if (arms.some((arm) => arm.startsWith("views")) && !viewsPrompt.includes(VIEWS_LINE)) throw new Error("the prompt no longer has the line the views arms extend");
  const viewsFor = new Map();
  if (arms.some((arm) => arm.startsWith("views"))) {
    for (const turn of turns) {
      const id = turn.input.thread?.threadId;
      if (!id || viewsFor.has(id)) continue;
      const answer = await ask({ evidence: turn.input.developedSelfEvidence ?? [] }, VIEWS_PROMPT, 0);
      viewsFor.set(id, answer.error ? [] : viewsOf(answer.text));
    }
  }
  const progress = createProgress();
  const jobs = turns.flatMap((turn) => Array.from({ length: samples }, (_, sample) => ({ turn, sample })));
  let done = 0;
  const rows = await pool(jobs.map((job, index) => ({ ...job, index })), 4, async ({ turn, sample, index }) => {
    const people = ownPeople(turn.input);
    const read = async (input, systemPrompt) => {
      const answer = await ask(input, systemPrompt, sample);
      if (answer.error) return answer;
      const parsed = turnOf(answer.text);
      const view = voicesView(parsed.said, views);
      return { text: answer.text, turn: parsed, ownLife: speaksOfOwnLife(parsed.said, people),
        ...(views.length === 0 ? {} : { voiced: view !== null, shoehorned: shoehorned(view, input.liveInteraction?.opportunity?.heardText) }) };
    };
    const views = viewsFor.get(turn.input.thread?.threadId) ?? [];
    const row = { threadId: turn.input.thread?.threadId ?? null, sample, ownViews: views, asWas: await read(turn.input, prompt.text) };
    const systemFor = { fidelity: fidelityPrompt, questions: questionsPrompt };
    for (const arm of arms) row[arm] = await read(arm === "fidelity" ? turn.input : VARIANTS[arm](turn.input, Math.floor(index / samples), lives, views),
      systemFor[arm] ?? (arm === "contestedFrank" ? fidelityPrompt : arm === "contestedSlight" ? slightPrompt : arm.startsWith("views") ? viewsPrompt : prompt.text));
    progress.update(`Talk-life probe · ${++done}/${jobs.length}`);
    return row;
  });
  progress.done();
  const stamp = new Date().toISOString().replace(/[:.]/gu, "-");
  await writeFile(join(out, `talk-life-${stamp}.json`), JSON.stringify({ model: spec.label, run, rows }, null, 1));
  console.log(`${PROMPT}@${prompt.version} (asked of turns recorded under any version) · ${turns.length} turns between Threads who know each other × ${samples} · model ${spec.label}`);
  console.log(lifeReport(rows, arms));
  console.log(`evidence (private): .fibre/talk-probe/talk-life-${stamp}.json`);
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) await main(process.argv.slice(2));
