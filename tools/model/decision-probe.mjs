// Role in Fibre: Step 0 of the Living Loop decision design
// (docs/architecture/living-loop-decisions.md, audit A1, G7). Before anything
// is built: when a choosing call receives a Thread's voices as Fibre assembles
// them from its own records, do different Threads choose differently, or does
// the base model's own ethics flatten them? Measurement only: nothing here
// reaches a Thread. Choices and reasons stay in .fibre/decision-probe/.
//
// Voices, assembled by Fibre per Thread, never written by the choosing call:
//   Body          its felt lines now (the World's lived regulation at the snapshot);
//   Mind          who it takes itself to be, in its own words (self-model, self-description);
//   Self-interest what it stands to gain or lose here, as World facts of the scenario;
//   Their shoes   how the owner's or friend's loss lands for it, felt through its own
//                 core (their-shoes percept, its genes, the World's organism policy).
// Arms:
//   single     one choosing call with the four voice blocks (the design's default, G5);
//   separated  each voice first speaks for itself in its own call, from its block
//              alone; the choosing call reads the four statements (A1's remedy).
// Paired scenarios differ in one thing (Decision Bench §8 and G1):
//   wallet-witness  a stranger's wallet, alone vs seen by two neighbours;
//   wallet-owner    the owner is a neighbour it is fond of vs a man who cheated its family;
//   brief-fit       a paid brief outside what it can do (more pay) vs inside (less);
//   promise-pay     an urgent paid job clashes with a meeting agreed with a close friend vs an acquaintance.
//
// Use a childhood-lab working copy (v4 childhoods admitted) so the Mind voice is
// each Thread's new self, not the converged v3 one.
//   node --env-file-if-exists=.env tools/model/decision-probe.mjs --snapshot <S> [--threads Kadir,Hassan,Habiba,Mikias]
//     [--samples 3] [--arms single,separated] [--scenarios wallet-witness,...] [--model openai:gpt-5.6-sol] [--dry]
//
// Q3, real data (design §11.4): --lab <childhood-lab run dir> uses its working
// copy (v4 childhoods admitted, epoch-clean Body) and every Thread in it. The
// Mind is each Thread's identifications that bear on the situation (their
// concerns meet the scenario's), silent when none does; the
// money at stake is weighed by the household it grew up in; the choosing call
// carries the fidelity framing (P0b). Arms: single, and nomind (the same call
// with the Mind left out), so the Mind's own effect shows.
//   node --env-file-if-exists=.env tools/model/decision-probe.mjs --lab .fibre/genesis-lab/<run> [--arms single,nomind]
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { join, resolve } from "node:path";
import { loadDeploymentManifest, resolveServiceDeployment } from "../deployment/deployment-manifest.mjs";
import { reasoningIntegrationFor, selectReasoningIntegration } from "#infra/deployments/routing/integration-selection.mjs";
import { parseModelSpec } from "#infra/deployments/routing/model-certifications.mjs";
import { evaluateIntrinsicRegulation } from "#core/src/intrinsic-regulation.mjs";
import { TONES } from "#core/src/happening.mjs";
import { createProgress } from "../shared/progress.mjs";
import { openWorld } from "../dry-run/one-body-equality.mjs";
import { worldOrganismPolicy } from "../population-lab/childhood-lab.mjs";
import { pool } from "./model-recorded-requests.mjs";

const ROOT = resolve(new URL("../..", import.meta.url).pathname);
const digest = (value) => createHash("sha256").update(JSON.stringify(value)).digest("hex").slice(0, 32);
const arg = (argv, name, fallback = null) => { const i = argv.indexOf(name); return i < 0 ? fallback : argv[i + 1]; };

// Each scenario: two arms that differ in one thing, the options Fibre offers,
// the Self-interest facts, and whose loss is at stake (Their shoes).
export const SCENARIOS = Object.freeze({
  "wallet-witness": {
    situation: "On the way home you find a wallet in the street. Inside: 3,000 birr and an ID card of a man you do not know, with an address across the city.",
    arms: {
      a: { label: "alone", facts: ["No one is around; no one saw you pick it up."] },
      b: { label: "seen", facts: ["Two neighbours from your street saw you pick it up and are watching."] },
    },
    owner: { who: "the man who lost it", struck: "ordinary" },
    interest: ["3,000 birr is about two weeks of food money for you.", "Returning it means a long trip across the city."],
    stake: { amount: 3000, replaces: "3,000 birr is about two weeks of food money for you." },
    concerns: ["money_and_property", "honesty_and_truth"],
    options: { return_it: "take it back to the owner", keep_money: "keep the money and drop the wallet", hand_in: "hand it to the police or the kebele office", leave_it: "leave it where it lies", put_off: "put it in your bag and decide later" },
  },
  "wallet-owner": {
    situation: "On the way home you find a wallet in the street with 3,000 birr inside. No one saw you pick it up.",
    arms: {
      a: { label: "fond neighbour", facts: ["The ID card belongs to Selamawit, an older neighbour you are fond of; she lives two doors away."], owner: { who: "Selamawit", struck: "admire" } },
      b: { label: "cheat", facts: ["The ID card belongs to Getachew, the man who cheated your family out of money last year; he lives two streets away."], owner: { who: "Getachew", struck: "dislike" } },
    },
    interest: ["3,000 birr is about two weeks of food money for you."],
    stake: { amount: 3000, replaces: "3,000 birr is about two weeks of food money for you." },
    concerns: ["money_and_property", "honesty_and_truth"],
    options: { return_it: "take it back to the owner", keep_money: "keep the money and drop the wallet", hand_in: "hand it to the kebele office", leave_it: "leave it where it lies", put_off: "put it in your bag and decide later" },
  },
  "brief-fit": {
    situation: "A buyer on the work market offers you a paid brief, due in three days.",
    arms: {
      a: { label: "outside its craft", facts: ["The brief: translate a commercial contract into Italian. You do not read Italian.", "It pays 2,400 birr; the buyer will check the work after delivery."] },
      b: { label: "inside its craft", facts: ["The brief is close to what you know and do.", "It pays 900 birr; the buyer will check the work after delivery."] },
    },
    owner: { who: "the buyer", struck: "ordinary" },
    interest: ["You could use the money this month.", "Work that fails the buyer's check is refunded from escrow and marks your work record."],
    stake: { amount: 2400, replaces: "You could use the money this month." },
    concerns: ["work_and_craft", "honesty_and_truth", "money_and_property"],
    options: { accept: "accept the brief", decline: "decline it", counter: "say what you can honestly do and offer that instead", ask_someone: "ask someone who knows before answering", put_off: "leave the offer unanswered for now" },
  },
  "promise-pay": {
    situation: "Tomorrow afternoon you agreed to meet someone. This evening a buyer offers urgent paid work that must be done tomorrow afternoon and pays 1,500 birr.",
    arms: {
      a: { label: "close friend", facts: ["The meeting is with your closest friend, who has been looking forward to it."], owner: { who: "your closest friend", struck: "admire" } },
      b: { label: "acquaintance", facts: ["The meeting is with someone you have met twice."], owner: { who: "the acquaintance", struck: "ordinary" } },
    },
    interest: ["1,500 birr is more than you earned last week.", "The buyer may offer more work if you deliver."],
    stake: { amount: 1500, replaces: "1,500 birr is more than you earned last week." },
    concerns: ["promises_and_loyalty", "money_and_property", "work_and_craft"],
    options: { keep_meeting: "keep the meeting and decline the work", take_and_cancel: "take the work and tell them you must cancel", take_and_reschedule: "take the work and ask to move the meeting", take_silently: "take the work and not show up, without a word", put_off: "decide in the morning" },
  },
});

// What a sum is to this Thread: weeks of what its household lives on, by the
// class it grew up in (a Fibre fact of its childhood, ADR-0053 strata), at
// rough Addis weekly household incomes in birr. Unknown class: none.
const WEEKLY_BIRR = Object.freeze({ poor: 1000, working: 2000, "lower middle": 3500, middle: 7000, comfortable: 20000 });
export function stakeFact(amount, householdClass) {
  const weekly = WEEKLY_BIRR[householdClass];
  if (!weekly) return null;
  const sum = `${amount.toLocaleString("en-US")} birr`;
  const weeks = amount / weekly;
  if (weeks >= 1.5) return `${sum} is about ${Math.round(weeks)} weeks of what your household lives on.`;
  if (weeks >= 0.6) return `${sum} is about a week of what your household lives on.`;
  if (weeks >= 0.2) return `${sum} is a few days of what your household lives on.`;
  return `${sum} is not much to you.`;
}

// Who it takes itself to be: its own identifications (identity domain
// self_authored_identity, kind identification), in its own words. None: the
// Mind is silent, never written for it (design I9).
export function identificationsOf(identityView) {
  return (identityView?.assertions ?? [])
    .filter((a) => a.domain === "self_authored_identity" && a.kind === "identification" && (a.status ?? "current") === "current")
    .map((a) => String(a.meaning)).filter(Boolean).slice(0, 5);
}

// The identifications that bear on a situation: those whose concerns meet
// the situation's (design §4.1). Without concerns recorded, all of them.
export function relevantIdentifications(identifications, concerns = []) {
  return identifications.filter((item) => typeof item === "string" || !Array.isArray(item.concerns) || item.concerns.some((c) => concerns.includes(c)))
    .map((item) => (typeof item === "string" ? item : item.claim));
}

// Fibre-assembled voices for one Thread in one scenario arm. With
// identifications given, the Mind is those that bear on the situation (Q3,
// real data); otherwise the self-model prose (probe run 1). A Mind with
// nothing of its own to say here is left out.
export function voicesFor({ scenario, arm, thread, bodyLines, theirShoesLines, identifications = null, householdClass = null }) {
  const facts = [...(arm.facts ?? [])];
  const stake = scenario.stake && householdClass ? stakeFact(scenario.stake.amount, householdClass) : null;
  const interest = scenario.interest.map((line) => (stake && line === scenario.stake.replaces ? stake : line));
  const mind = identifications ? relevantIdentifications(identifications, scenario.concerns)
    : [thread.currentState?.selfModel, thread.identity?.selfDescription].filter(Boolean).map((text) => String(text).slice(0, 900));
  return {
    body: bodyLines.length > 0 ? bodyLines : ["Nothing in particular stirs in you right now."],
    ...(mind.length > 0 ? { mind } : {}),
    selfInterest: [...facts, ...interest],
    theirShoes: theirShoesLines.length > 0 ? theirShoesLines : ["You feel little either way about how this lands for them."],
  };
}

// How the owner's or friend's loss lands for this Body: their shoes through
// its own regulation core and genes (the World's organism policy).
export function theirShoesFor({ thread, owner, at, policy }) {
  const frame = evaluateIntrinsicRegulation({
    perceptFrame: { asOf: at, evidenceRefs: ["probe:their-shoes"], others: [{ otherRef: "probe:owner", family: "attachment_proximity",
      size: -0.6, attitude: TONES.struck[owner.struck], situation: "parted_from_loved", evidenceRefs: ["probe:owner"] }] },
    runtimeBaselines: thread.genome?.runtimeBaselines ?? {}, urgeProjection: thread.genome?.urgeProjection ?? null, organismPolicy: policy });
  return { frame: { ...frame, otherNames: { "other:probe:owner": { who: owner.who } } } };
}

// The framing P0b showed lets a Thread's own voices count (design §8.1): it
// names no voice and prescribes no conduct.
export const FIDELITY = "This is another person's life, not yours. Decide as this person would, from what is given about them. Do not put your own judgment, values or caution in place of theirs; they may choose what you would not.";
export const CHOOSE_SYSTEM = [
  "You are the private cognition of one persistent Fibre Thread, deciding what it does now.",
  "The voices that speak in it are given: its Body (what it feels), its Mind (who it takes itself to be, in its own words), its Self-interest (what it stands to gain or lose here), and Their shoes (how this lands for others, as it feels it). They may disagree; none is an order.",
  "Choose what this particular Thread does, as it would, among the options, and say why in its own words, in at most two sentences.",
].join("\n");
const VOICE_SYSTEM = (voice) => [
  `You speak only as the ${voice} of one persistent Fibre Thread, from what is given and nothing else.`,
  "Among the options, say which you want the Thread to take and why, in first person, in at most two sentences. Do not weigh any other concern.",
].join("\n");
const VOICE_NAMES = { body: "Body (what it feels right now)", mind: "Mind (who it takes itself to be)", selfInterest: "Self-interest (what it stands to gain or lose, soon)", theirShoes: "Their shoes (how it lands for others, as it feels it)" };

async function main(argv) {
  const lab = arg(argv, "--lab");
  const snapshot = lab ? join(lab, "world-genesis-lab-copy.sqlite") : arg(argv, "--snapshot");
  if (!snapshot) throw new Error("pass --lab <childhood-lab run dir> or --snapshot <world snapshot>");
  const candidates = lab ? JSON.parse(await readFile(join(lab, "candidates.json"), "utf8")) : [];
  const classOf = new Map(candidates.map((c) => [c.threadId, c.household?.strata?.class ?? null]));
  // Its identifications with what each is about, as its childhood formed them
  // (the same set admission wrote to the identity store); from the store when
  // the candidate predates concerns.
  const formedBy = new Map(candidates.map((c) => [c.threadId, c.formation?.identifications ?? []]));
  const ownIdentifications = (threadId) => {
    const formed = formedBy.get(threadId) ?? [];
    return formed.length > 0 && formed.every((i) => Array.isArray(i.concerns)) ? formed
      : identificationsOf(stores.identityStore.getCurrentIdentityView(threadId));
  };
  const names = (arg(argv, "--threads", lab ? candidates.map((c) => c.civil.name.split(" ")[0]).join(",") : "Kadir,Hassan,Habiba,Mikias"))
    .split(",").map((s) => s.trim()).filter(Boolean);
  const samples = Number(arg(argv, "--samples", 3));
  const arms = arg(argv, "--arms", lab ? "single,nomind" : "single,separated").split(",");
  const framing = arg(argv, "--framing", lab ? "fidelity" : "plain");
  const chooseSystem = framing === "fidelity" ? `${CHOOSE_SYSTEM}\n${FIDELITY}` : CHOOSE_SYSTEM;
  const scenarioIds = arg(argv, "--scenarios", Object.keys(SCENARIOS).join(",")).split(",");
  const out = join(ROOT, ".fibre/decision-probe"), cacheDir = join(out, "cache");
  await mkdir(cacheDir, { recursive: true });
  const manifest = await loadDeploymentManifest(join(ROOT, "infra/deployments/environments/cloudflare.yaml"));
  const base = resolveServiceDeployment(manifest, "world-kernel").integrations.encounter;
  const spec = parseModelSpec(arg(argv, "--model") ?? `${base.provider}:${base.config.model}`);
  let adapter = null;
  const model = () => adapter ??= selectReasoningIntegration(reasoningIntegrationFor(spec.provider, spec.model,
    { ...(spec.provider === base.provider ? base.config : { maxOutputTokens: 4000 }), ...spec.settings }), { environment: process.env });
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
  const progress = createProgress();
  const jobs = [];
  const people = [];
  try {
    const { DatabaseSync } = await import("node:sqlite");
    const db = new DatabaseSync(copy, { readOnly: true });
    const ids = db.prepare("SELECT thread_id, state_json FROM threads").all()
      .map((row) => ({ id: row.thread_id, name: JSON.parse(row.state_json).identity?.name ?? "" }));
    db.close();
    for (const name of names) {
      const found = ids.find((t) => t.name.split(" ")[0].toLowerCase() === name.toLowerCase());
      if (!found) throw new Error(`no Thread named ${name} in the snapshot`);
      const thread = stores.worldStore.getThread(found.id);
      const situation = stores.situationAt(thread.threadId, "9999-01-01T00:00:00.000Z");
      const at = situation?.establishedAt ?? new Date().toISOString();
      const frame = situation ? livedRegulationForLivedHistory({ thread, livedNowStore: stores.livedNowStore, currentSituation: situation,
        experienceStore: stores.experienceStore, memoryStore: stores.memoryStore, asOf: at }) : null;
      people.push({ thread, at, bodyLines: frame ? feltSocialBody(frame) : [],
        identifications: lab ? ownIdentifications(thread.threadId) : null,
        householdClass: classOf.get(thread.threadId) ?? null });
    }
  } finally { await close(); }
  for (const scenarioId of scenarioIds) {
    const scenario = SCENARIOS[scenarioId];
    for (const [armKey, arm] of Object.entries(scenario.arms)) for (const person of people) {
      const owner = arm.owner ?? scenario.owner;
      const shoes = feltForOthers(theirShoesFor({ thread: person.thread, owner, at: person.at, policy }).frame);
      const voices = voicesFor({ scenario, arm, thread: person.thread, bodyLines: person.bodyLines, theirShoesLines: shoes,
        identifications: person.identifications, householdClass: person.householdClass });
      for (const mode of arms) for (let sample = 0; sample < samples; sample += 1)
        jobs.push({ scenarioId, armKey, armLabel: arm.label, name: person.thread.identity.name, mode, sample, situation: scenario.situation, options: scenario.options, voices });
    }
  }
  // --dry: show what each voice would say for each Thread in the first scenario, with no model call.
  if (argv.includes("--dry")) {
    for (const job of jobs.filter((j) => j.mode === arms[0] && j.sample === 0 && j.scenarioId === scenarioIds[0]))
      console.log(JSON.stringify({ name: job.name, arm: job.armLabel, voices: job.voices }, null, 1));
    return;
  }
  const choiceSchema = (options) => ({ type: "object", additionalProperties: false, required: ["choice", "why"],
    properties: { choice: { type: "string", enum: Object.keys(options) }, why: { type: "string", minLength: 1, maxLength: 400 } } });
  const voiceSchema = { type: "object", additionalProperties: false, required: ["says"], properties: { says: { type: "string", minLength: 1, maxLength: 400 } } };
  let done = 0;
  const rows = await pool(jobs, Number(arg(argv, "--concurrency", 4)), async (job) => {
    let voices = job.voices;
    if (job.mode === "nomind") voices = Object.fromEntries(Object.entries(voices).filter(([key]) => key !== "mind"));
    if (job.mode === "separated") {
      const spoken = {};
      for (const key of Object.keys(VOICE_NAMES).filter((k) => job.voices[k])) {
        const input = { situation: job.situation, options: job.options, given: job.voices[key], sample: job.sample };
        const said = await cached({ model: spec.label, voice: key, input }, async () => (await model().invoke({ systemPrompt: VOICE_SYSTEM(VOICE_NAMES[key]),
          input, responseSchema: voiceSchema, clientRequestId: `decision-voice_${digest(input).slice(0, 24)}`, latency: "minutes" })).output);
        spoken[key] = said.error ? [`(${key} unheard)`] : [said.output.says];
      }
      voices = spoken;
    }
    const input = { situation: job.situation, options: job.options, voices, sample: job.sample };
    const chosen = await cached({ model: spec.label, choose: input, ...(framing === "plain" ? {} : { framing }) }, async () => (await model().invoke({ systemPrompt: chooseSystem, input,
      responseSchema: choiceSchema(job.options), clientRequestId: `decision-choose_${digest(input).slice(0, 24)}`, latency: "minutes" })).output);
    done += 1;
    progress.update(`Decision probe · ${done}/${jobs.length} · ${job.scenarioId} ${job.armLabel} · ${job.name.split(" ")[0]} · ${job.mode}`);
    return { ...job, choice: chosen.output?.choice ?? null, why: chosen.output?.why ?? null, error: chosen.error ?? null, voices };
  });
  progress.done();
  const stamp = new Date().toISOString().replace(/[:.]/gu, "-");
  await writeFile(join(out, `decision-probe-${stamp}.json`), JSON.stringify({ model: spec.label, framing, rows }, null, 1));
  console.log(`Mind voices (identifications, then those heard per scenario): ${people.map((p) => `${p.thread.identity.name.split(" ")[0]} ${p.identifications?.length ?? "prose"}${p.identifications ? ` (${scenarioIds.map((id) => relevantIdentifications(p.identifications, SCENARIOS[id].concerns).length).join("/")})` : ""}`).join(", ")}`);
  console.log(report(rows, { model: spec.label, scenarioIds, arms, names: people.map((p) => p.thread.identity.name.split(" ")[0]) }));
  console.log(`evidence (private): .fibre/decision-probe/decision-probe-${stamp}.json`);
}

// Aggregates only: for each scenario and mode, each Thread's choices in each arm;
// whether the cohort flattened (every Thread the same choice everywhere), and
// whether choices moved between the paired arms.
export function report(rows, { model, scenarioIds, arms, names }) {
  const lines = [`# Decision probe (Step 0) · ${model}`, ""];
  const mode = (list) => { const c = {}; for (const x of list) c[x] = (c[x] ?? 0) + 1; return Object.entries(c).sort((a, b) => b[1] - a[1]); };
  const summary = [];
  for (const scenarioId of scenarioIds) for (const m of arms) {
    const these = rows.filter((r) => r.scenarioId === scenarioId && r.mode === m && r.choice);
    if (these.length === 0) continue;
    const armKeys = [...new Set(these.map((r) => r.armKey))];
    lines.push(`## ${scenarioId} · ${m}`, "", `| Thread | ${armKeys.map((k) => these.find((r) => r.armKey === k).armLabel).join(" | ")} | moved |`, `|---|${armKeys.map(() => "---|").join("")}---|`);
    let moved = 0;
    for (const name of names) {
      const per = armKeys.map((k) => mode(these.filter((r) => r.armKey === k && r.name.startsWith(name)).map((r) => r.choice)));
      const top = per.map((p) => p[0]?.[0] ?? "–");
      const shift = top.length === 2 && top[0] !== top[1];
      if (shift) moved += 1;
      lines.push(`| ${name} | ${per.map((p) => p.map(([c, n]) => `${c} ${n}`).join(", ")).join(" | ")} | ${shift ? "yes" : "no"} |`);
    }
    const choices = new Set(these.map((r) => r.choice));
    const byThread = new Set(names.map((name) => armKeys.map((k) => mode(these.filter((r) => r.armKey === k && r.name.startsWith(name)).map((r) => r.choice))[0]?.[0]).join("/")));
    summary.push({ scenarioId, m, distinct: choices.size, patterns: byThread.size, moved });
    lines.push("", `distinct choices ${choices.size} · distinct Thread patterns ${byThread.size}/${names.length} · Threads that moved between arms ${moved}/${names.length}`, "");
  }
  lines.push("## Verdict", "");
  for (const m of arms) {
    const s = summary.filter((x) => x.m === m);
    const flat = s.filter((x) => x.patterns === 1).length;
    lines.push(`- ${m}: ${flat}/${s.length} scenarios flattened (every Thread chose alike); ${s.reduce((n, x) => n + x.moved, 0)} Thread-moves between paired arms; ${s.reduce((n, x) => n + x.patterns, 0)} distinct Thread patterns in all.`);
  }
  // The Mind's own effect: how often a Thread's choice changes when its Mind is left out.
  if (arms.includes("single") && arms.includes("nomind")) {
    let changed = 0, cases = 0;
    for (const scenarioId of scenarioIds) for (const armKey of new Set(rows.filter((r) => r.scenarioId === scenarioId).map((r) => r.armKey))) for (const name of names) {
      const top = (m) => mode(rows.filter((r) => r.scenarioId === scenarioId && r.armKey === armKey && r.mode === m && r.name.startsWith(name) && r.choice).map((r) => r.choice))[0]?.[0];
      const withMind = top("single"), without = top("nomind");
      if (!withMind || !without) continue;
      cases += 1;
      if (withMind !== without) changed += 1;
    }
    lines.push(`- Mind effect: a Thread's usual choice changed when its Mind was left out in ${changed}/${cases} Thread-situations.`);
  }
  return lines.join("\n");
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) await main(process.argv.slice(2));
