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
    if (request.input.taken) output.episodes = request.input.taken.map((t, i) => ({ ...fill(request.responseSchema.properties.episodes.items, `episode_${i}`), structureId: t.structureId }));
    if (output.memories && request.input.episodes) output.memories = request.input.episodes.map((e) => ({ episodeIndex: e.episodeIndex, outcome: "remembered",
      rememberedContent: `memory of episode ${e.episodeIndex} (fake)`, rememberedMeaning: null, salience: e.episodeIndex === 0 ? "high" : "low" }));
    return { output, provenance: { provider: "fake", modelId: "fake", usage: { inputTokens: 0, outputTokens: 0 } } };
  } };
}

async function modelAdapterFor(spec, cacheDir) {
  const [{ reasoningIntegrationFor, selectReasoningIntegration }, { parseModelSpec }] = await Promise.all([
    import("#infra/deployments/routing/integration-selection.mjs"), import("#infra/deployments/routing/model-certifications.mjs")]);
  const parsed = parseModelSpec(spec);
  const integration = (maxOutputTokens) => selectReasoningIntegration(reasoningIntegrationFor(parsed.provider, parsed.model, {
    maxOutputTokens,
    ...(parsed.provider === "openai" ? { deferredServiceTier: "flex", cacheMode: "explicit" } : {}),
    ...parsed.settings,
  }), { environment: process.env });
  const adapter = integration(24000), roomy = integration(64000);
  mkdirSync(cacheDir, { recursive: true });
  return { async invoke(request) {
    const file = path.join(cacheDir, `${digest({ spec, s: request.systemPrompt, i: request.input, r: request.responseSchema })}.json`);
    if (existsSync(file)) return JSON.parse(readFileSync(file, "utf8"));
    // A response cut off at the ceiling is asked once more with more room.
    const result = await adapter.invoke(request).catch((error) => {
      if (error?.code !== "MODEL_INCOMPLETE_RESPONSE") throw error;
      return roomy.invoke(request);
    });
    writeFileSync(file, JSON.stringify(result));
    return result;
  } };
}

export function candidateGeneratorFor({ modelAdapter, model, kept = [], progress = createProgress(), cohortSize = null }) {
  // Names already given to household members in this cohort, so households differ.
  const usedNames = new Set();
  return async ({ member, reGenesisAt, workingCopyPath }) => {
    const db = new DatabaseSync(workingCopyPath, { readOnly: true });
    let state;
    try { state = JSON.parse(db.prepare("SELECT state_json FROM threads WHERE thread_id=?").get(member.threadId).state_json); }
    finally { db.close(); }
    const usageCalls = [];
    const candidate = await composeChildhood({ thread: { ...state, threadId: member.threadId }, reGenesisAt, seed: reGenesisAt, modelAdapter,
      avoidNames: [...usedNames],
      onCall: ({ id, step, steps, windowId, name, provenance }) => {
        progress.update(`Childhood lab · Thread ${kept.length + 1}${cohortSize ? `/${cohortSize}` : ""} ${name} · ${step}/${steps} ${id.replace("genesis.childhood-", "")}${windowId ? ` ${windowId}` : ""}`);
        usageCalls.push({ pass: id.replace("genesis.childhood-", ""), model: provenance?.modelId ?? model,
          inputTokens: provenance?.usage?.inputTokens ?? 0, cachedInputTokens: provenance?.usage?.cachedInputTokens ?? 0,
          outputTokens: provenance?.usage?.outputTokens ?? 0 });
      } });
    for (const m of candidate.household.members) usedNames.add(m.name.split(/\s+/u)[0]);
    kept.push(candidate);
    progress.note(`  ${candidate.civil.name}: entry ${candidate.entryAge}, ${candidate.household.strata.faith}, ${candidate.household.strata.class}, ${candidate.household.strata.structure}, ${candidate.episodes.length} episodes`);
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
    candidateGenerator: candidateGeneratorFor({ modelAdapter, model: o.model.split(":")[1] ?? o.model, kept, progress, cohortSize: o.only?.length ?? o.count }),
    defaultModel: o.model.split(":")[1] ?? o.model });
  progress.done();
  writeFileSync(path.join(outDir, "candidates.json"), JSON.stringify(kept, null, 1));
  process.stdout.write(formatGenesisLabReport(result));
  process.stdout.write(`artifacts: ${outDir}\n`);
}
