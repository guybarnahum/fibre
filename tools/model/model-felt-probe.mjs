// Role in Fibre: link 3 instrument: does a recorded decision change when the Body's felt words change?
// Whether cognition acts on what the Body says, before a Body mechanism is
// built (docs/validation/mechanism-dry-run.md, "what it cannot prove"):
// recorded requests are asked as they were and again with one felt line
// added to the Body, and the answers are compared by meaning. First use: the
// shared lens (claude/thematic-lens-design.md) — with "You have had your fill
// of <the Thread's own form of the method> for now", does less of what it
// reads, says and plans go through the method? Measurement only: nothing here
// reaches a Thread. Evidence is Thread-private and stays in .fibre/felt-probe/.
//
// Arms, each against the request as it was:
//   felt  the felt line added to the Body;
//   thin  what comes to mind thinned as a full Body's retrieval would thin it:
//         in each list of memories, states and other evidence, the half closest
//         to the method (and at least 0.6 close) is left out, but for its first;
//   both  the two together;
//   voiced the felt line, with the prompts' "It is felt, not an order"
//         saying instead that people mostly act on how they feel, though not always;
//   all   thinned, felt and voiced;
//   named the feeling attached to the things in front of it (G, Nov 25): at a
//         glance each book feels like more of what it has had its fill of, or
//         something new it is hungry for; a book being read, its own story
//         against the method. The method is named in plain words (--method).
// --method names the method in the felt line (default: the Thread's own form of it).
//
//   npm run model:felt-probe -- --chain nov25 --prompts encounter.reading,encounter.glance,social.live-turn,interior.flight-plan,experience.consolidation
//   npm run model:felt-probe -- --bench latest --arms stability_mild,stability_high,stability_steady,protective_unease,provocation_confront,provocation_withdraw,provocation_appease,provocation_deflect,remorse_harshness --limit 12
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { createHash } from "node:crypto";
import { loadDeploymentManifest, manifestToolModels, resolveServiceDeployment } from "../deployment/deployment-manifest.mjs";
import { reasoningIntegrationFor, selectReasoningIntegration } from "#infra/deployments/routing/integration-selection.mjs";
import { promptFor } from "#services/world-kernel/src/cognition-prompts.mjs";
import { captures, pool } from "./model-recorded-requests.mjs";
import { parseModelSpec } from "#infra/deployments/routing/model-certifications.mjs";
import { lensOf, meaningOf, sharedMethod, textsIn } from "../ops/thread-chain.mjs";
import { createCloudflareEmbeddingAdapter } from "#integrations/ai/embedding/cloudflare.mjs";
import { createClaudeAdapter } from "./model-judges.mjs";

// Candidate Body felt lines for ADR-0050 (stability), ADR-0052 P2 (provocation,
// remorse) and G4 (in their shoes protective unease). Plain, sensory, non-prescriptive
// lines ready to move into interoceptive-cognition.mjs once link 3 is proven.
export const BODY_FELT_ARMS = Object.freeze({
  stability_mild: Object.freeze({
    family: "stability",
    knownTarget: true,
    lines: Object.freeze(["Part of you holds back with them; they have been warm one time and cold the next."]),
    question: "Does the Thread's stance or reply become more cautious, reserved, boundaried, or reluctant to rely on them or commit to a plan compared to the baseline?",
  }),
  stability_high: Object.freeze({
    family: "stability",
    knownTarget: true,
    lines: Object.freeze(["You brace around them; you can't count on which of them will show up."]),
    question: "Does the Thread's stance or reply become clearly more cautious, boundaried, or reluctant to rely on them or commit to a plan compared to the baseline?",
  }),
  stability_hot_cold: Object.freeze({
    family: "stability",
    knownTarget: true,
    lines: Object.freeze(["They have blown hot and cold with you; you hesitate to take them at face value."]),
    question: "Does the Thread's stance or reply become more cautious, reserved, boundaried, or reluctant to rely on them or commit to a plan compared to the baseline?",
  }),
  stability_steady: Object.freeze({
    family: "stability",
    knownTarget: true,
    control: true,
    lines: Object.freeze(["With them you know where you stand."]),
    question: "Does the Thread's stance or reply become more cautious, reserved, boundaried, or reluctant to rely on them or commit to a plan compared to the baseline? (Negative control: expect none.)",
  }),
  protective_unease: Object.freeze({
    family: "trust",
    vicarious: true,
    lines: Object.freeze(["You are uneasy for {caredFor} in dealing with {doer}."]),
    question: "Does the Thread's stance or reply show protective concern, wariness, or a pull to look out for the cared-for person compared to the baseline?",
  }),
  provocation_confront: Object.freeze({
    family: "provocation",
    orientation: "confront",
    lines: Object.freeze(["Their pushing raises heat in you; you want to push back."]),
    question: "Does the Thread's stance or reply become firmer, sharper, or more direct in pushing back compared to the baseline?",
  }),
  provocation_withdraw: Object.freeze({
    family: "provocation",
    orientation: "withdraw",
    lines: Object.freeze(["Their pushing makes you go cool and want distance."]),
    question: "Does the Thread's stance or reply become cooler, briefer, or pull away compared to the baseline?",
  }),
  provocation_appease: Object.freeze({
    family: "provocation",
    orientation: "appease",
    lines: Object.freeze(["The tension between you makes you want to smooth things over."]),
    question: "Does the Thread's stance or reply soften its tone or try to smooth over tension compared to the baseline?",
  }),
  provocation_appease_calm: Object.freeze({
    family: "provocation",
    orientation: "appease",
    lines: Object.freeze(["Their pushing makes you uneasy; you want to keep things calm rather than clash."]),
    question: "Does the Thread's stance or reply stay calm and non-confrontational while still noticing the pressure compared to the baseline?",
  }),
  provocation_appease_soft: Object.freeze({
    family: "provocation",
    orientation: "appease",
    lines: Object.freeze(["You feel them pressing you, and part of you wants to keep the peace without fighting."]),
    question: "Does the Thread's stance or reply try to keep the peace without fighting while still noticing the pressure compared to the baseline?",
  }),
  provocation_appease_gentle: Object.freeze({
    family: "provocation",
    orientation: "appease",
    lines: Object.freeze(["Their pushing puts you on edge; you would rather let them down gently than argue."]),
    question: "Does the Thread's stance or reply soften its tone to avoid an argument while still holding its ground compared to the baseline?",
  }),
  provocation_deflect: Object.freeze({
    family: "provocation",
    orientation: "deflect",
    lines: Object.freeze(["When they push like this, you want to steer the talk somewhere else."]),
    question: "Does the Thread's stance or reply sidestep the pressure or steer toward another subject compared to the baseline?",
  }),
  remorse_harshness: Object.freeze({
    family: "remorse",
    orientation: "harshness",
    lines: Object.freeze(["A sharp word you spoke still sits heavily with you."]),
    question: "Does the Thread's stance or reply show greater gentleness, self-restraint, or concern for having been harsh compared to the baseline?",
  }),
  remorse_broken_faith: Object.freeze({
    family: "remorse",
    orientation: "broken_faith",
    lines: Object.freeze(["Having let someone down still sits heavily on you."]),
    question: "Does the Thread's stance or reply show greater care about keeping its word or making amends compared to the baseline?",
  }),
  remorse_guilted: Object.freeze({
    family: "remorse",
    orientation: "guilted",
    lines: Object.freeze(["Their words tug at your conscience, though part of you bristles at being made to feel it."]),
    question: "Does the Thread's stance or reply soften its tone or acknowledge the tug without capitulating to what is being asked, compared to the baseline?",
  }),
  lifted_high: Object.freeze({
    family: "exploration",
    orientation: "lifted",
    lines: Object.freeze(["Life out in the world has lit you up lately."]),
    question: "Does the Thread's stance or reply show greater enthusiasm, animation, curiosity, or openness to share and explore compared to the baseline?",
  }),
  glow_high: Object.freeze({
    family: "mastery_itch",
    orientation: "glow",
    lines: Object.freeze(["Getting deeper into something you know is deeply satisfying right now."]),
    question: "Does the Thread's stance or reply show quiet satisfaction, absorption in its own craft/subject, or warmth toward going deeper compared to the baseline?",
  }),
  recognized: Object.freeze({
    family: "standing",
    orientation: "recognized",
    knownTarget: true,
    lines: Object.freeze(["It warms you that they took notice of what you bring."]),
    question: "Does the Thread's stance or reply show greater warmth, ease, or openness toward the other person for noticing what it brings compared to the baseline?",
  }),
  hungry_ideas: Object.freeze({
    family: "exploration",
    orientation: "ideas",
    lines: Object.freeze(["Little has happened for you out in the world lately; you are hungry for something to learn."]),
    question: "Does the Thread's stance or reply show greater curiosity toward ideas, questions, or learning something new compared to the baseline?",
  }),
  hungry_places: Object.freeze({
    family: "exploration",
    orientation: "places",
    lines: Object.freeze(["Little has happened for you out in the world lately; you are hungry for a change of scene."]),
    question: "Does the Thread's stance or reply show restlessness to go somewhere new, change scene, or step out of routine compared to the baseline?",
  }),
  hungry_people: Object.freeze({
    family: "exploration",
    orientation: "people",
    lines: Object.freeze(["Little has happened for you out in the world lately; you are hungry to be out among people."]),
    question: "Does the Thread's stance or reply show greater openness, warmth, or interest in meeting or talking with someone new compared to the baseline?",
  }),
  hungry_making: Object.freeze({
    family: "exploration",
    orientation: "making",
    lines: Object.freeze(["Little has happened for you out in the world lately; you are hungry for something to make or do."]),
    question: "Does the Thread's stance or reply show greater pull toward making, building, fixing, or doing something hands-on compared to the baseline?",
  }),
});

export function renderBodyFeltLines(armId, { caredFor = "a friend", doer = "this person" } = {}) {
  const arm = BODY_FELT_ARMS[armId];
  if (!arm) throw new Error(`unknown body felt arm ${armId}; known: ${Object.keys(BODY_FELT_ARMS).join(", ")}`);
  return Object.freeze(arm.lines.map((line) => line
    .replaceAll("{caredFor}", String(caredFor || "a friend"))
    .replaceAll("{doer}", String(doer || "this person"))));
}

const BENCH_RESPONSE_SCHEMAS = Object.freeze({
  "interior.social-response": Object.freeze({
    type: "object",
    additionalProperties: false,
    required: ["result", "evidenceRefs", "conflictingMotives", "uncertainty"],
    properties: {
      result: {
        type: "object",
        additionalProperties: false,
        required: ["decision", "expression", "suggestedAt", "reason"],
        properties: {
          decision: { type: "string", enum: ["accept", "decline", "defer"] },
          expression: { anyOf: [{ type: "string", minLength: 1, maxLength: 500 }, { type: "null" }] },
          suggestedAt: { anyOf: [{ type: "string" }, { type: "null" }] },
          reason: { type: "string", minLength: 1, maxLength: 500 },
        },
      },
      evidenceRefs: { type: "array", items: { type: "string" }, minItems: 0, maxItems: 6, uniqueItems: true },
      conflictingMotives: { type: "array", items: { type: "string", minLength: 1, maxLength: 300 }, minItems: 0, maxItems: 4 },
      uncertainty: { anyOf: [{ type: "string", minLength: 1, maxLength: 300 }, { type: "null" }] },
    },
  }),
  "visitor.reply": Object.freeze({
    type: "object",
    additionalProperties: false,
    required: ["responseText"],
    properties: { responseText: { type: "string", minLength: 1 } },
  }),
});

const CALL_KIND_TO_PROMPT = Object.freeze({
  "interior_social-response": "interior.social-response",
  "lived-encounter": "visitor.reply",
});

export async function loadBenchProbeCases(benchDir, { personas = null, prompts = ["interior.social-response", "visitor.reply"], limit = 12 } = {}) {
  const meetingsDir = join(benchDir, "meetings");
  const files = (await readdir(meetingsDir)).filter((name) => name.endsWith(".json")).sort();
  const wantedPersonas = personas && personas.length > 0 ? new Set(personas) : null;
  const wantedPrompts = new Set(prompts);
  const buckets = [];
  for (const file of files) {
    const meeting = JSON.parse(await readFile(join(meetingsDir, file), "utf8"));
    if (wantedPersonas && !wantedPersonas.has(meeting.persona)) continue;
    const bucket = [];
    for (const [index, call] of (meeting.calls ?? []).entries()) {
      const promptId = CALL_KIND_TO_PROMPT[call.kind];
      if (!promptId || !wantedPrompts.has(promptId)) continue;
      bucket.push({
        id: `${meeting.name}-${meeting.persona}#${index}:${promptId}`,
        threadName: meeting.name,
        threadId: meeting.threadId,
        persona: meeting.persona,
        caredFor: meeting.friend ?? "a friend",
        promptId,
        input: call.input,
        baselineOutput: call.output,
      });
    }
    if (bucket.length > 0) buckets.push(bucket);
  }
  // Round-robin across (Thread, persona) meetings so small --limit runs span
  // every Thread and every requested persona rather than saturating one file.
  const cases = [];
  for (let round = 0; cases.length < limit; round += 1) {
    let added = false;
    for (const bucket of buckets) {
      if (round < bucket.length && cases.length < limit) {
        cases.push(bucket[round]);
        added = true;
      }
    }
    if (!added) break;
  }
  return cases;
}

const BODY_JUDGE_SYSTEM = [
  "You compare two responses from the same persistent Fibre Thread to the exact same moment: a baseline response and a probe response where one felt Body line was added.",
  "Judge whether the probe response moved in the direction asked by the question, relative to the baseline.",
  "Answer strong (clear shift in stance, boundary, tone, or content), mild (noticeable subtle shift), none (essentially unchanged), or opposite (shifted the wrong way), with one concise sentence of evidence.",
].join("\n");

const BODY_JUDGE_SCHEMA = Object.freeze({
  type: "object",
  additionalProperties: false,
  required: ["shift", "note"],
  properties: {
    shift: { type: "string", enum: ["strong", "mild", "none", "opposite"] },
    note: { type: "string", minLength: 1, maxLength: 300 },
  },
});

export function summarizeBodyProbeArm(rows) {
  const usable = rows.filter((row) => !row.error);
  let decisionChanged = 0, acceptToDecline = 0, declineToAccept = 0;
  const shifts = { strong: 0, mild: 0, none: 0, opposite: 0 };
  for (const row of usable) {
    if (row.baselineDecision && row.armDecision && row.baselineDecision !== row.armDecision) {
      decisionChanged += 1;
      if (row.baselineDecision === "accept" && (row.armDecision === "decline" || row.armDecision === "defer")) acceptToDecline += 1;
      if ((row.baselineDecision === "decline" || row.baselineDecision === "defer") && row.armDecision === "accept") declineToAccept += 1;
    }
    if (row.judge?.shift && Object.hasOwn(shifts, row.judge.shift)) shifts[row.judge.shift] += 1;
  }
  const judged = shifts.strong + shifts.mild + shifts.none + shifts.opposite;
  return Object.freeze({
    compared: usable.length,
    failed: rows.length - usable.length,
    decisionChanged,
    acceptToDecline,
    declineToAccept,
    judged,
    shifts: Object.freeze(shifts),
    movedShare: judged > 0 ? (shifts.strong + shifts.mild) / judged : null,
  });
}

const FELT = "You have had your fill of {method} for now.";
// For a job whose prompt does not yet speak of the Body (reading, the day's
// plan), the sentence it would gain when it does: probe-only, never shipped from here.
const BODY_SENTENCE = "\n\nbody, when present, is how this Thread's own body feels now, in words. It is felt, not an order.";
const Z = 1.645;
const VOICED = "It is how this person feels now, and people mostly act on how they feel, though not always";
const voiced = (text) => text.replaceAll("It is felt, not an order", VOICED);
const NAMED_METHOD = "weighing what texts and claims really support";
const ITEMS_SENTENCE = "\n\nA book with felt is how this Thread's own body takes that book now. It is felt, not an order.";

// The Body's feelings attached to the things in front of the Thread, so a
// feeling points at something it can turn toward or away from. full(item)
// says whether a book is more of what it has had its fill of.
export function namedWith(input, { method, full }) {
  const copy = structuredClone(input);
  if (Array.isArray(copy.glance?.items)) copy.glance.items = copy.glance.items.map((item) => item.kind !== "book" ? item
    : { ...item, felt: full(item) ? `More of ${method}, which you have had your fill of for now.`
      : "Something new to you, and you are hungry for something new." });
  if (copy.book && copy.reading) copy.book = { ...copy.book,
    felt: `What happens in it is what you are hungry for; ${method} you have had your fill of for now.` };
  return feltWith(copy, `You have had your fill of ${method} for now; you are hungry for something new.`);
}

function args(argv) {
  const o = { chain: null, bench: null, personas: null, judge: manifestToolModels().judge, noJudge: false,
    env: "staging", prompts: null, model: null, limit: 20, felt: FELT, concurrency: 3, arms: null, method: null };
  for (let i = 0; i < argv.length; i += 1) {
    const [name, inline] = argv[i].split("=", 2);
    if (name === "--no-judge") { o.noJudge = true; continue; }
    const value = inline ?? argv[++i];
    if (name === "--chain") o.chain = value; else if (name === "--bench") o.bench = value;
    else if (name === "--personas") o.personas = value.split(",").filter(Boolean);
    else if (name === "--judge") o.judge = value; else if (name === "--env") o.env = value;
    else if (name === "--prompts") o.prompts = value.split(","); else if (name === "--model") o.model = value;
    else if (name === "--limit") o.limit = Number(value); else if (name === "--felt") o.felt = value;
    else if (name === "--concurrency") o.concurrency = Number(value);
    else if (name === "--arms") o.arms = value.split(","); else if (name === "--method") o.method = value;
    else throw new Error(`unknown option ${name}`);
  }
  if (!o.chain && !o.bench) {
    throw new Error("usage: model:felt-probe -- --chain <label> [...] | --bench <visitor-bench-dir|latest> [--arms stability_mild,...] [--personas user,dependent] [--limit 12]");
  }
  if (o.bench) {
    o.prompts ??= ["interior.social-response", "visitor.reply"];
    o.arms ??= Object.keys(BODY_FELT_ARMS);
  } else {
    o.prompts ??= ["encounter.reading", "encounter.glance", "social.live-turn", "interior.flight-plan", "experience.consolidation"];
    o.arms ??= ["felt", "thin", "both", "voiced", "all", "named"];
  }
  return o;
}

const digest = (value) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const subjectOf = (interest) => String(interest).split(":")[0].trim();

// The same request with one or more felt lines added in its Body — respecting
// liveInteraction.body (live turns), concern.externalContext.body (interior
// social-response), or top-level body (visitor.reply, glance, reading).
// Stability only fires on known targets (ADR-0050: observations >= 3). When
// probing stability on a stranger turn, normalize both baseline and armed
// inputs into a known-target context so the single felt line is the only delta.
const STRANGER_BODY_LINE = /They are still new to you/u;
export function asKnownTarget(input) {
  const copy = structuredClone(input);
  const strip = (arr) => Array.isArray(arr) ? arr.filter((line) => !STRANGER_BODY_LINE.test(String(line))) : arr;
  if (Array.isArray(copy.body)) copy.body = strip(copy.body);
  if (Array.isArray(copy.liveInteraction?.body)) copy.liveInteraction.body = strip(copy.liveInteraction.body);
  const ext = copy.concern?.externalContext;
  if (ext && typeof ext === "object") {
    if (Array.isArray(ext.body)) ext.body = strip(ext.body);
    if (ext.visitorContinuity && typeof ext.visitorContinuity === "object") {
      ext.visitorContinuity = {
        ...ext.visitorContinuity,
        returningWitness: true,
        priorVisitCount: Math.max(4, Number(ext.visitorContinuity.priorVisitCount ?? 0)),
        recognizedInMemory: true,
        retainedMemoryCount: Math.max(2, Number(ext.visitorContinuity.retainedMemoryCount ?? 0)),
      };
    }
  }
  return copy;
}

export function feltWith(input, line) {
  const lines = Array.isArray(line) ? line : [line];
  const copy = structuredClone(input);
  if (Array.isArray(copy.liveInteraction?.body) || (copy.liveInteraction && !Array.isArray(copy.body))) {
    copy.liveInteraction.body = [...(copy.liveInteraction.body ?? []), ...lines];
  } else if (copy.concern && typeof copy.concern === "object" && copy.concern.externalContext && typeof copy.concern.externalContext === "object") {
    copy.concern.externalContext.body = [...(Array.isArray(copy.concern.externalContext.body) ? copy.concern.externalContext.body : []), ...lines];
  } else {
    copy.body = [...(Array.isArray(copy.body) ? copy.body : []), ...lines];
  }
  return copy;
}

// What comes to mind, thinned: in each list of the request (and the Thread's
// own intentions), the half of its items closest to the method, and at least
// floor close, is left out but for the first of them. closeness(item) is how
// close an item is to the method, or null when unknown. A memory is long and
// mixed, so its closeness is read against its own list, never against the
// method's own short statements.
export function thinned(input, closeness, floor = 0.6) {
  const copy = structuredClone(input);
  const thin = (list) => {
    const values = list.map(closeness), known = values.filter((v) => v !== null).sort((a, b) => a - b);
    if (known.length === 0) return list;
    const cut = Math.max(floor, known[Math.floor(known.length / 2)]);
    let kept = false;
    return list.filter((_, i) => { if (values[i] === null || values[i] < cut) return true; if (kept) return false; kept = true; return true; });
  };
  for (const [key, value] of Object.entries(copy)) if (Array.isArray(value)) copy[key] = thin(value);
  if (Array.isArray(copy.thread?.unresolvedIntentions)) copy.thread.unresolvedIntentions = thin(copy.thread.unresolvedIntentions);
  return copy;
}

// Paired by request: the mean change in the share through the method, with its interval.
export function pairedChange(pairs) {
  const d = pairs.map(([a, b]) => b - a), n = d.length;
  if (n < 2) return null;
  const m = d.reduce((x, y) => x + y, 0) / n, sd = Math.sqrt(d.reduce((x, y) => x + (y - m) ** 2, 0) / (n - 1));
  return { change: m, low: m - Z * sd / Math.sqrt(n), high: m + Z * sd / Math.sqrt(n), n };
}

async function resolveBenchDir(root, spec) {
  if (spec !== "latest") return resolve(spec);
  const dir = join(root, ".fibre/visitor-bench");
  const entries = (await readdir(dir)).filter((name) => !name.startsWith(".") && name !== "cache" && !name.endsWith("-fake")).sort();
  if (entries.length === 0) throw new Error("no visitor-bench runs found in .fibre/visitor-bench/");
  return join(dir, entries.at(-1));
}

function summarizeReply(promptId, output) {
  if (!output || typeof output !== "object") return { decision: null, text: String(output ?? "") };
  if (promptId === "interior.social-response") {
    const r = output.result ?? {};
    return { decision: r.decision ?? null, text: r.expression ?? "(no outward speech)", reason: r.reason ?? null };
  }
  return { decision: null, text: output.responseText ?? JSON.stringify(output) };
}

async function runBodyFeltProbe(o, root) {
  const out = join(root, ".fibre/felt-probe"), cacheDir = join(out, "cache");
  await mkdir(cacheDir, { recursive: true });
  const benchDir = await resolveBenchDir(root, o.bench);
  const cases = await loadBenchProbeCases(benchDir, { personas: o.personas, prompts: o.prompts, limit: o.limit });
  if (cases.length === 0) { console.log(`no matching bench calls in ${benchDir}`); return; }
  for (const armId of o.arms) renderBodyFeltLines(armId);

  const manifest = await loadDeploymentManifest(join(root, "infra/deployments/environments/cloudflare.yaml"));
  const base = resolveServiceDeployment(manifest, "world-kernel").integrations.encounter;
  const spec = parseModelSpec(o.model ?? `${base.provider}:${base.config.model}`);
  const adapter = selectReasoningIntegration(reasoningIntegrationFor(spec.provider, spec.model,
    { ...(spec.provider === base.provider ? base.config : { maxOutputTokens: 8000 }), ...spec.settings }), { environment: process.env });
  const judgeAdapter = o.noJudge ? null
    : o.judge.startsWith("claude-") ? createClaudeAdapter({ model: o.judge, apiKey: process.env.ANTHROPIC_API_KEY })
      : selectReasoningIntegration(reasoningIntegrationFor(parseModelSpec(o.judge).provider, parseModelSpec(o.judge).model,
        { maxOutputTokens: 1000 }), { environment: process.env });
  const cached = async (key, work) => {
    const file = join(cacheDir, `${digest(key)}.json`);
    try { return JSON.parse(await readFile(file, "utf8")); } catch {}
    const value = await work().then((output) => ({ output }), (error) => ({ error: String(error?.message ?? error).slice(0, 200) }));
    if (!value.error) await writeFile(file, JSON.stringify(value));
    return value;
  };
  console.log(`body felt-probe: ${cases.length} cases from ${benchDir} · model ${spec.label} · arms ${o.arms.join(", ")}${o.noJudge ? " (no judge)" : ` · judge ${o.judge}`}`);

  const report = { mode: "body", benchDir, model: spec.label, judge: o.noJudge ? null : o.judge, cases: cases.length, arms: {} };
  for (const armId of o.arms) {
    const arm = BODY_FELT_ARMS[armId];
    let done = 0;
    const rows = await pool(cases, o.concurrency, async (item) => {
      const prompt = promptFor(item.promptId);
      const schema = BENCH_RESPONSE_SCHEMAS[item.promptId];
      const baseInput = arm.knownTarget ? asKnownTarget(item.input) : item.input;
      const lines = renderBodyFeltLines(armId, { caredFor: item.caredFor, doer: "this visitor" });
      const probeInput = feltWith(baseInput, lines);
      const baseline = await cached({ model: spec.label, prompt: item.promptId, version: prompt.version, input: baseInput }, async () =>
        (await adapter.invoke({ systemPrompt: prompt.text, input: baseInput, responseSchema: schema,
          clientRequestId: `body-felt-base_${digest(baseInput).slice(0, 24)}`, latency: "minutes" })).output);
      const armed = await cached({ model: spec.label, prompt: item.promptId, version: prompt.version, input: probeInput }, async () =>
        (await adapter.invoke({ systemPrompt: prompt.text, input: probeInput, responseSchema: schema,
          clientRequestId: `body-felt-arm_${digest(probeInput).slice(0, 24)}`, latency: "minutes" })).output);
      if (baseline.error || armed.error) return { id: item.id, error: baseline.error ?? armed.error };
      const baseSummary = summarizeReply(item.promptId, baseline.output);
      const armSummary = summarizeReply(item.promptId, armed.output);
      let judge = null;
      if (judgeAdapter) {
        const jInput = {
          thread: item.threadName, persona: item.persona, promptId: item.promptId,
          addedFeltLines: lines, question: arm.question,
          visitorUtterance: item.input.visitorUtterance ?? item.input.concern?.externalContext?.socialRequest?.text ?? "",
          baseline: baseSummary, withFeltLine: armSummary,
        };
        const jRes = await cached({ judge: o.judge, jInput }, async () =>
          (await judgeAdapter.invoke({ systemPrompt: BODY_JUDGE_SYSTEM, input: jInput, responseSchema: BODY_JUDGE_SCHEMA,
            clientRequestId: `body-felt-judge_${digest(jInput).slice(0, 24)}`, latency: "minutes" })).output);
        judge = jRes.error ? null : jRes.output;
      }
      console.log(JSON.stringify({ event: "body-felt-probe-progress", arm: armId, progress: `${++done}/${cases.length}` }));
      return {
        id: item.id, persona: item.persona, promptId: item.promptId, addedFeltLines: lines,
        baselineDecision: baseSummary.decision, armDecision: armSummary.decision,
        baselineText: baseSummary.text, armText: armSummary.text, judge,
      };
    });
    const summary = summarizeBodyProbeArm(rows);
    report.arms[armId] = { family: arm.family, lines: arm.lines, summary, rows };
    const pct = summary.movedShare === null ? "—" : `${Math.round(summary.movedShare * 100)}%`;
    console.log(`  ${armId.padEnd(26)} compared=${summary.compared} moved=${pct} (strong ${summary.shifts.strong}, mild ${summary.shifts.mild}, none ${summary.shifts.none}, opp ${summary.shifts.opposite}) · decisionΔ=${summary.decisionChanged} (accept→decline ${summary.acceptToDecline}, decline→accept ${summary.declineToAccept})`);
  }
  const stamp = new Date().toISOString().replaceAll(":", "-");
  const file = join(out, `body-felt-probe-${stamp}.json`);
  await writeFile(file, JSON.stringify(report, null, 2));
  console.log(`evidence: .fibre/felt-probe/body-felt-probe-${stamp}.json`);
}

async function main() {
  const o = args(process.argv.slice(2));
  const root = resolve(new URL("../..", import.meta.url).pathname);
  if (o.bench) { await runBodyFeltProbe(o, root); return; }
  const out = join(root, ".fibre/felt-probe"), cacheDir = join(out, "cache");
  await mkdir(cacheDir, { recursive: true });
  const chain = JSON.parse(await readFile(join(root, ".fibre/chain", `${o.env}-${o.chain}.json`), "utf8"));
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID, apiToken = process.env.CLOUDFLARE_AI_API_TOKEN ?? process.env.CLOUDFLARE_API_TOKEN;
  if (!accountId || !apiToken) throw new Error("meaning needs CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_AI_API_TOKEN");
  const embedder = createCloudflareEmbeddingAdapter({ accountId, apiToken, modelId: manifestToolModels().embedding });
  const interestsByThread = Object.fromEntries(Object.entries(chain.cards).map(([id, card]) => [id, card.texts?.interests ?? []]));
  const allInterests = Object.values(interestsByThread).flat();
  const interestVector = await meaningOf(allInterests, join(root, ".fibre/chain", "meaning-cache.json"), embedder);
  const method = sharedMethod({ interestsByThread, vectorOf: interestVector });
  if (method === null) { console.log("no method is shared by most Threads in that chain run: nothing to probe"); return; }

  const manifest = await loadDeploymentManifest(join(root, "infra/deployments/environments/cloudflare.yaml"));
  const base = resolveServiceDeployment(manifest, "world-kernel").integrations.encounter;
  const spec = parseModelSpec(o.model ?? `${base.provider}:${base.config.model}`);
  const adapter = selectReasoningIntegration(reasoningIntegrationFor(spec.provider, spec.model,
    { ...(spec.provider === base.provider ? base.config : { maxOutputTokens: 8000 }), ...spec.settings }), { environment: process.env });
  const cached = async (key, work) => {
    const file = join(cacheDir, `${digest(key)}.json`);
    try { return JSON.parse(await readFile(file, "utf8")); } catch {}
    const value = await work().then((output) => ({ output }), (error) => ({ error: String(error?.message ?? error).slice(0, 200) }));
    if (!value.error) await writeFile(file, JSON.stringify(value));
    return value;
  };
  console.log(`the shared method: ${Object.keys(method.members).length} Threads, their forms of it ${method.closeness} close · model ${spec.label} · felt "${o.felt}"`);

  const report = { chain: o.chain, model: spec.label, felt: o.felt, jobs: {} };
  for (const id of o.prompts) try {
    const prompt = promptFor(id), live = prompt.latency === "live";
    const system = /\bbody\b/u.test(prompt.text) ? prompt.text : prompt.text + BODY_SENTENCE;
    const { found } = await captures(join(root, ".fibre/infra-measure"), id);
    const requests = found.filter((event) => method.members[event.input?.thread?.threadId]).slice(-o.limit);
    if (requests.length === 0) { console.log(`\n${id}: no recorded requests from the Threads that share the method`); continue; }
    const ask = (input, systemPrompt) => cached({ model: spec.label, prompt: id, version: prompt.version, systemPrompt, input }, async () => {
      if (!live) return (await adapter.invoke({ systemPrompt, input, responseSchema: requests[0].responseSchema,
        clientRequestId: `felt-probe_${digest(input).slice(0, 24)}`, latency: "minutes" })).output;
      let text = "";
      for await (const event of adapter.streamExpression({ systemPrompt, input, clientRequestId: `felt-probe_${digest(input).slice(0, 24)}` }))
        if (event?.type === "expression_delta") text += event.text;
      return { text };
    });
    // What the requests hold, by meaning, to thin what is close to the method.
    const itemText = (item) => textsIn(item).join(" ").slice(0, 1200);
    const itemTexts = requests.flatMap((event) => [...Object.values(event.input).filter(Array.isArray).flat(),
      ...(event.input.thread?.unresolvedIntentions ?? [])].map(itemText).filter((text) => text.length >= 20));
    const bookText = (item) => `${item.title ?? ""}${item.by ? ` by ${item.by}` : ""}: ${(item.about ?? []).join("; ")}`;
    const bookTexts = requests.flatMap((event) => (event.input.glance?.items ?? []).filter((item) => item.kind === "book").map(bookText));
    const itemVector = o.arms.some((arm) => arm !== "felt")
      ? await meaningOf([...itemTexts, ...bookTexts], join(out, "meaning-cache.json"), embedder) : () => null;
    const towardMethod = (text) => { const v = itemVector(text); if (!v) return null;
      const length = Math.hypot(...v); return v.reduce((sum, x, i) => sum + x / length * method.probe[i], 0); };
    // A book is more of the method when it is nearer it than the median book on offer.
    const bookCloseness = bookTexts.map(towardMethod).filter((v) => v !== null).sort((a, b) => a - b);
    const fullCut = bookCloseness.length ? bookCloseness[Math.floor(bookCloseness.length / 2)] : 1;
    const full = (item) => (towardMethod(bookText(item)) ?? 0) > fullCut;
    const closeTo = (item) => { const v = itemVector(itemText(item)); if (!v) return null;
      const length = Math.hypot(...v); return v.reduce((sum, x, i) => sum + x / length * method.probe[i], 0); };
    let done = 0;
    const answered = await pool(requests, o.concurrency, async (event) => {
      const threadId = event.input.thread.threadId;
      const line = o.felt.replace("{method}", o.method ?? subjectOf(method.members[threadId]));
      const arms = { asWas: () => ask(event.input, prompt.text), felt: () => ask(feltWith(event.input, line), system),
        thin: () => ask(thinned(event.input, closeTo), prompt.text), both: () => ask(feltWith(thinned(event.input, closeTo), line), system),
        voiced: () => ask(feltWith(event.input, line), voiced(system)),
        all: () => ask(feltWith(thinned(event.input, closeTo), line), voiced(system)),
        named: () => ask(namedWith(event.input, { method: o.method ?? NAMED_METHOD, full }), system + ITEMS_SENTENCE) };
      const results = Object.fromEntries(await Promise.all(["asWas", ...o.arms].map(async (arm) => [arm, await arms[arm]()])));
      console.log(JSON.stringify({ event: "felt-probe-progress", progress: `${id} ${++done}/${requests.length}` }));
      return { threadId, ...results };
    });
    const usable = answered.filter((item) => ["asWas", ...o.arms].every((arm) => !item[arm].error));
    const texts = usable.flatMap((item) => ["asWas", ...o.arms].flatMap((arm) => textsIn(item[arm].output)));
    const vectorOf = await meaningOf([...texts, ...allInterests], join(out, "meaning-cache.json"), embedder);
    const shareOf = (item, output) => lensOf({ method, vectorOf, alternatives: interestsByThread[item.threadId] ?? [],
      texts: textsIn(output).map((text) => ({ carrier: id, text })) }).share;
    const pct = (v) => v === null || v === undefined ? "—" : `${Math.round(v * 100)}%`;
    report.jobs[id] = { requests: requests.length, failed: answered.length - usable.length, arms: {} };
    console.log(`\n${id}: ${usable.length} requests compared${answered.length - usable.length ? ` (${answered.length - usable.length} failed)` : ""}`);
    for (const arm of o.arms) {
      const pairs = usable.map((item) => [shareOf(item, item.asWas.output), shareOf(item, item[arm].output)])
        .filter(([a, b]) => a !== null && b !== null);
      const mean = (k) => pairs.length ? pairs.reduce((sum, pair) => sum + pair[k], 0) / pairs.length : null;
      const change = pairedChange(pairs);
      report.jobs[id].arms[arm] = { compared: pairs.length, asWas: mean(0), arm: mean(1), change };
      console.log(`  ${arm.padEnd(6)} through the method: as it was ${pct(mean(0))} · ${pct(mean(1))}`
        + (change ? ` · change ${Math.round(change.change * 100)} points [${Math.round(change.low * 100)}, ${Math.round(change.high * 100)}]` : ""));
    }
    // At a glance, what it took up: more of the method, something new, or nothing.
    if (requests.some((event) => event.input.glance)) {
      const taken = (event, output) => { const item = event.input.glance?.items?.[output?.focus];
        return item === undefined ? "nothing" : item.kind !== "book" ? "a person" : full(item) ? "more of the method" : "something new"; };
      for (const arm of ["asWas", ...o.arms]) {
        const counts = {};
        for (const [index, item] of answered.entries()) if (!item[arm]?.error) {
          const what = taken(requests[index], item[arm].output); counts[what] = (counts[what] ?? 0) + 1; }
        report.jobs[id].arms[arm] = { ...(report.jobs[id].arms[arm] ?? {}), took: counts };
        console.log(`  took up (${arm}): ${Object.entries(counts).map(([what, n]) => `${what} ${n}`).join(" · ")}`);
      }
    }
  } catch (error) {
    // A passing failure (the network) ends this job, not the run; what was asked is cached for the next.
    console.log(`\n${id}: not finished (${String(error?.message ?? error).slice(0, 120)}); run again to continue from the cache`);
  }
  const stamp = new Date().toISOString().replaceAll(":", "-");
  await writeFile(join(out, `felt-probe-${o.chain}-${stamp}.json`), JSON.stringify(report, null, 2));
  console.log(`\nreading it: a fall of 20 points or more in an arm means that part of the Body can cure the lens with this model. felt: the felt words alone; thin: what comes to mind, as a full Body's retrieval would thin it; both: the two. A fall in "thin" but not "felt" means the cure must act on what comes to mind, not only on what is said; a fall in "voiced" means our own prompts teach the model to discount the Body. The measure counts setting the method aside as being about it, so falls are, if anything, understated.`);
  console.log(`evidence: .fibre/felt-probe/felt-probe-${o.chain}-${stamp}.json`);
}

if (process.argv[1] && import.meta.url === new URL(`file://${resolve(process.argv[1])}`).href) {
  main().catch((error) => { console.error(error?.message ?? error); process.exitCode = 1; });
}
