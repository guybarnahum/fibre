// Population lab for Birth Center v4 childhoods (ADR-0053, gate 1): re-genesis
// of a cohort on a snapshot copy. Gemini's harness (genesis-lab.mjs) copies the
// snapshot, retracts the old lives (pilot_re_genesis, append-only) and
// characterizes v3 against v4; this supplies the v4 candidates, composed by
// the childhood passes (childhood-passes.mjs) with a real model, or --fake.
//
//   node --env-file-if-exists=.env tools/population-lab/childhood-lab.mjs \
//     [--snapshot <S>] [--only Habiba,Kaleb] [--count 8] [--model openai:gpt-5.6-sol] [--fake]
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { composeChildhood } from "#services/birth-center/src/childhood-passes.mjs";
import { formatGenesisLabReport, runGenesisLab } from "./genesis-lab.mjs";
import { createProgress } from "../shared/progress.mjs";
import { DEFAULT_ORGANISM_POLICY, normalizeOrganismPolicy } from "#core/src/organism-policy.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const digest = (value) => createHash("sha256").update(JSON.stringify(value)).digest("hex").slice(0, 32);

export function options(argv) {
  // The re-genesis instant seeds every life; by default the start of the UTC
  // day, so a run stopped midway resumes from the cache when run again.
  const o = { snapshot: null, only: null, count: 8, model: "openai:gpt-5.6-sol", fake: false, out: null,
    reGenesisAt: `${new Date().toISOString().slice(0, 10)}T00:00:00.000Z` };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i], next = () => argv[++i];
    if (a === "--snapshot") o.snapshot = next();
    else if (a === "--only") o.only = next().split(",").map((s) => s.trim()).filter(Boolean);
    else if (a === "--count") o.count = Number(next());
    else if (a === "--model") o.model = next();
    else if (a === "--fake") o.fake = true;
    else if (a === "--out") o.out = next();
    else if (a === "--re-genesis-at") o.reGenesisAt = next();
    else throw new TypeError(`unknown option ${a}`);
  }
  return o;
}

// What hurts a child when done to it (the lab's check that childhoods are not all kind).
const HURTS = new Set(["corrected_publicly", "humiliated_publicly", "harmed", "threatened", "left_out", "talked_over", "overlooked", "broken", "in_danger"]);

// A schema-shaped stand-in for a model, for a $0 run of the whole pipeline.
export function fakeAdapter() {
  const fill = (schema, key = "x") => {
    if (schema.anyOf) return fill(schema.anyOf[0], key);
    if (schema.enum) return schema.enum[0];
    if (schema.type === "object") return Object.fromEntries(Object.entries(schema.properties).map(([k, v]) => [k, fill(v, k)]));
    if (schema.type === "array") return Array.from({ length: Math.max(schema.minItems ?? 0, Math.min(2, schema.maxItems ?? 2)) }, (_, i) => fill(schema.items, `${key}_${i}`));
    if (schema.type === "integer") return Math.max(schema.minimum ?? 0, Math.min(schema.maximum ?? 2000, 2000));
    if (schema.type === "boolean") return true;
    return `${key} (fake)`.slice(0, schema.maxLength ?? 80);
  };
  return { async invoke(request) {
    const output = fill(request.responseSchema);
    if (output.windows) output.windows = request.input.windows.map((w) => ({ windowId: w.windowId, situation: `situation ${w.windowId} (fake)` }));
    if (request.input.offered) {
      const someone = "Abebe the coach";
      output.episodes = request.input.offered.slice(0, 2).map((o, i) => ({ structureId: o.structureId, doing: i === 0 ? "kicking a ball (fake)" : `${o.structureId} (fake)`,
        observableAction: `episode ${i} (fake)`, people: [someone], place: "the compound (fake)",
        happenings: i === 0 ? [{ happened: "achieved", to: "self", by: "self", struck: null }, { happened: "credited", to: "self", by: someone, struck: null }] : [] }));
      // Each befall lived as drawn, by someone it brings.
      for (const b of request.input.befalls ?? []) output.episodes.push({ structureId: null, befallId: b.befallId, doing: `${b.befallId} (fake)`,
        observableAction: `befall ${b.befallId} (fake)`, people: ["Getu the older boy"], place: "the lane (fake)",
        happenings: [{ happened: b.happeningWords[0], to: "self", by: b.happeningWords[0] === "broken" ? "self" : "Getu the older boy", struck: null }] });
    }
    if (output.memories && request.input.episodes) output.memories = request.input.episodes.map((e) => ({ episodeIndex: e.episodeIndex,
      rememberedContent: `memory of episode ${e.episodeIndex} (fake, ${e.clarity})`, rememberedMeaning: null }));
    if (output.interests && request.input.memories) output.interests = [{ subject: "a ball (fake)", draw: "fake", evidence: request.input.memories.slice(0, 1).map((m) => m.memoryRef) }];
    if (output.identifications && request.input.memories) {
      const held = request.input.memories.find((m) => m.clarity !== "faint") ?? request.input.memories[0];
      const refs = held ? [held.memoryRef] : [];
      output.identifications = [
        { claim: "I am like Abebe; I keep going (fake)", figure: "Abebe the coach", stance: "like", provenanceKind: "relational", concerns: ["work_and_craft"], sourceMemoryRefs: refs },
        { claim: "I am not like someone no memory names (fake)", figure: "Nobody Named", stance: "not_like", provenanceKind: "relational", concerns: ["respect_and_standing"], sourceMemoryRefs: refs },
        { claim: "I don't give up (fake)", figure: null, stance: null, provenanceKind: "historical_experienced", concerns: ["work_and_craft"], sourceMemoryRefs: refs },
      ];
    }
    if (output.views && request.input.memories) {
      const held = request.input.memories.find((m) => m.clarity !== "faint") ?? request.input.memories[0];
      const refs = held ? [held.memoryRef] : [];
      output.views = [{ claim: "A family that borrows never gets free (fake)", provenanceKind: "upbringing_cultural", from: null, stance: null, concerns: ["money_and_property"], sourceMemoryRefs: refs },
        { claim: "Only a coach can see a game whole (fake)", provenanceKind: "relational", from: "Abebe the coach", stance: "shares", concerns: ["work_and_craft"], sourceMemoryRefs: refs },
        { claim: "Someone no memory holds says so (fake)", provenanceKind: "relational", from: "Nobody Named", stance: "turns_from", concerns: ["faith_and_belonging"], sourceMemoryRefs: refs },
        { claim: "Nothing rests on this (fake)", provenanceKind: "historical_experienced", from: null, stance: null, concerns: ["work_and_craft"], sourceMemoryRefs: ["mem_none"] }];
    }
    return { output, provenance: { provider: "fake", modelId: "fake", usage: { inputTokens: 0, outputTokens: 0 } } };
  } };
}

async function modelAdapterFor(spec, cacheDir) {
  const [{ reasoningIntegrationFor, selectReasoningIntegration }, { parseModelSpec }] = await Promise.all([
    import("#infra/deployments/routing/integration-selection.mjs"), import("#infra/deployments/routing/model-certifications.mjs")]);
  const parsed = parseModelSpec(spec);
  const integration = (maxOutputTokens) => selectReasoningIntegration(reasoningIntegrationFor(parsed.provider, parsed.model, {
    maxOutputTokens,
    ...(parsed.provider === "openai" ? { deferredServiceTier: "flex", cacheMode: "implicit" } : {}),
    ...parsed.settings,
  }), { environment: process.env });
  const adapter = integration(24000), roomy = integration(64000);
  mkdirSync(cacheDir, { recursive: true });
  return { async invoke(request) {
    const file = path.join(cacheDir, `${digest({ spec, s: request.systemPrompt, i: request.input, r: request.responseSchema })}.json`);
    if (existsSync(file)) {
      const cached = JSON.parse(readFileSync(file, "utf8"));
      return { ...cached, provenance: { ...(cached.provenance ?? {}), fromDiskCache: true } };
    }
    // A response cut off at the ceiling is asked once more with more room.
    const result = await adapter.invoke(request).catch((error) => {
      if (error?.code !== "MODEL_INCOMPLETE_RESPONSE") throw error;
      return roomy.invoke(request);
    });
    writeFileSync(file, JSON.stringify(result));
    return result;
  } };
}

// The organism policy the World runs on (staging), so a childhood is felt by
// the same Body as the present it enters; the core default when none is found.
export function worldOrganismPolicy(file = path.join(ROOT, "infra/deployments/world-kernel/cloudflare/wrangler.jsonc")) {
  if (!existsSync(file)) return DEFAULT_ORGANISM_POLICY;
  const found = /"FIBRE_ORGANISM_POLICY"\s*:\s*("(?:[^"\\]|\\.)*")/u.exec(readFileSync(file, "utf8"));
  return found ? normalizeOrganismPolicy(JSON.parse(JSON.parse(found[1]))) : DEFAULT_ORGANISM_POLICY;
}

export function candidateGeneratorFor({ modelAdapter, model, kept = [], progress = createProgress(), cohortSize = null, organismPolicy = DEFAULT_ORGANISM_POLICY }) {
  // Names already given to household members in this cohort, so households differ.
  const usedNames = new Set();
  // What this cohort's childhoods were dealt so far, so it spreads as a
  // neighbourhood does (childhood-affordances.mjs).
  const dealt = { around: new Map(), pastimes: new Map(), work: new Map() };
  const count = (map, items) => { for (const item of items ?? []) map.set(item, (map.get(item) ?? 0) + 1); };
  return async ({ member, reGenesisAt, workingCopyPath }) => {
    const db = new DatabaseSync(workingCopyPath, { readOnly: true });
    let state;
    try { state = JSON.parse(db.prepare("SELECT state_json FROM threads WHERE thread_id=?").get(member.threadId).state_json); }
    finally { db.close(); }
    const usageCalls = [];
    const candidate = await composeChildhood({ thread: { ...state, threadId: member.threadId }, reGenesisAt, seed: reGenesisAt, modelAdapter,
      avoidNames: [...usedNames], organismPolicy, dealt,
      onCall: ({ id, step, steps, windowId, name, provenance }) => {
        progress.update(`Childhood lab · Thread ${kept.length + 1}${cohortSize ? `/${cohortSize}` : ""} ${name} · ${step}/${steps} ${id.replace("genesis.childhood-", "")}${windowId ? ` ${windowId}` : ""}`);
        usageCalls.push({ pass: id.replace("genesis.childhood-", ""), model: provenance?.modelId ?? model,
          inputTokens: provenance?.usage?.inputTokens ?? 0, cachedInputTokens: provenance?.usage?.cachedInputTokens ?? 0,
          outputTokens: provenance?.usage?.outputTokens ?? 0, fromDiskCache: provenance?.fromDiskCache === true });
      } });
    for (const m of candidate.household.members) usedNames.add(m.name.split(/\s+/u)[0]);
    count(dealt.around, candidate.lifeCourse.around);
    count(dealt.pastimes, candidate.household.offered?.pastimes);
    count(dealt.work, candidate.household.offered?.work);
    kept.push(candidate);
    const loves = candidate.formation.interests.map((i) => i.subject).join("; ");
    const cut = candidate.quality.truncated.length + candidate.quality.foreignScript.length;
    const drawn = candidate.lifeCourse.befalls.flatMap((w) => w.befalls);
    const softened = drawn.filter((b) => !b.asDrawn).length;
    const hurt = candidate.episodes.flatMap((e) => e.happenings).filter((h) => h.to === "self" && HURTS.has(h.happened)).length;
    progress.note(`  ${candidate.civil.name}: entry ${candidate.entryAge}, ${candidate.household.strata.faith}, ${candidate.household.strata.class}, ${candidate.household.strata.structure}, ${candidate.episodes.length} episodes, kept ${candidate.lifeCourse.kept.length}, befell ${drawn.length}${softened ? ` (${softened} not lived as drawn)` : ""}, hurt ${hurt}${cut ? `, ${cut} cut-off` : ""}`);
    progress.note(`    loves: ${loves}`);
    const selves = candidate.formation.identifications ?? [];
    const views = candidate.formation.views ?? [];
    const whence = views.reduce((by, view) => ({ ...by, [view.provenanceKind.replace(/_.*/u, "")]: (by[view.provenanceKind.replace(/_.*/u, "")] ?? 0) + 1 }), {});
    const taken = views.filter((view) => view.from), turned = taken.filter((view) => view.stance === "turns_from").length;
    const holding = candidate.household.members.filter((member) => (member.holds ?? []).length > 0).length;
    progress.note(`    views: ${views.length === 0 ? "none grounded" : `${views.length} (${Object.entries(whence).map(([kind, n]) => `${n} ${kind}`).join(", ")}); from household ${taken.length} (turned from ${turned}); ${holding} members hold views`}`);
    progress.note(`    self-image: ${selves.length === 0 ? "none grounded (Mind silent)" : selves.map((i) => (i.figure ? `${i.stance === "not_like" ? "not like" : "like"} ${i.figure}` : i.provenanceKind.replace(/_/gu, " "))).join("; ")}`);
    return { ...candidate, usageCalls };
  };
}

const latestSnapshot = () => {
  const dir = path.join(ROOT, ".fibre/snapshots");
  if (!existsSync(dir)) return null;
  const files = readdirSync(dir).filter((f) => f.endsWith(".sqlite")).sort();
  return files.length === 0 ? null : path.join(dir, files.at(-1));
};

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const o = options(process.argv.slice(2));
  const snapshotPath = o.snapshot ?? latestSnapshot();
  if (!snapshotPath) throw new Error("no snapshot in .fibre/snapshots; pass --snapshot");
  const outDir = o.out ?? path.join(ROOT, ".fibre/genesis-lab", `${new Date().toISOString().replace(/[:.]/gu, "-")}-childhood${o.fake ? "-fake" : ""}`);
  const modelAdapter = o.fake ? fakeAdapter() : await modelAdapterFor(o.model, path.join(ROOT, ".fibre/genesis-lab/cache"));
  const kept = [];
  const progress = createProgress();
  progress.note(`Childhood lab: re-genesis at ${o.reGenesisAt} (to resume, run again with --re-genesis-at ${o.reGenesisAt})`);
  const result = await runGenesisLab({ snapshotPath, outDir, only: o.only, count: o.count, reGenesisAt: o.reGenesisAt,
    candidateGenerator: candidateGeneratorFor({ modelAdapter, model: o.model.split(":")[1] ?? o.model, kept, progress, cohortSize: o.only?.length ?? o.count,
      organismPolicy: worldOrganismPolicy() }),
    defaultModel: o.model.split(":")[1] ?? o.model });
  progress.done();
  writeFileSync(path.join(outDir, "candidates.json"), JSON.stringify(kept, null, 1));
  process.stdout.write(formatGenesisLabReport(result));
  process.stdout.write(`artifacts: ${outDir}\n`);
}
