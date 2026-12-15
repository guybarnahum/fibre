// Role in Fibre: link 3 instrument between talks: does the social battery change whether a Thread approaches someone?
// Whether a Thread tired of talk holds back from starting another, before any
// change (G4.1 between talks; FF-B2A, Dec 6). Within a talk, worn out moved
// Sol only 9 points (model-talk-probe.mjs); the next place tiredness should
// show is whether a Thread approaches someone at all. A rehearsal's recorded
// `interior.social-initiation` requests are asked again, each as it was and
// with its social battery set: rested (no tiredness of talk) or worn out
// (pressure 0.9), all else as it was. Only requests whose Body already carried
// the battery are asked, so its inherited way of restoring is the Thread's
// own. The Body reaches this job as the core's drives (projectInteroception),
// not in words. Measurement only; evidence stays in .fibre/initiation-probe/.
//
//   npm run model:initiation-probe -- --run <fast-forward dir> [--limit 80] [--model provider:model]
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { createHash } from "node:crypto";
import { loadDeploymentManifest, resolveServiceDeployment } from "../deployment/deployment-manifest.mjs";
import { reasoningIntegrationFor, selectReasoningIntegration } from "#infra/deployments/routing/integration-selection.mjs";
import { parseModelSpec } from "#infra/deployments/routing/model-certifications.mjs";
import { promptFor } from "#services/world-kernel/src/cognition-prompts.mjs";
import { pool } from "./model-recorded-requests.mjs";
import { pairedChange } from "./model-felt-probe.mjs";
import { withStandIns } from "#integrations/ai/reasoning/stand-ins.mjs";

const PROMPT = "interior.social-initiation";
const WORN = 0.9;
// Starting something with the person, against keeping to oneself.
const APPROACHES = new Set(["greet", "remark", "invite_conversation"]);

// The same request with its social battery at rest or worn out.
export function batteryAt(input, pressure) {
  const copy = structuredClone(input);
  const interoception = copy.concern?.externalContext?.interoception;
  if (!Array.isArray(interoception?.drives)) return copy;
  interoception.drives = interoception.drives.flatMap((drive) => drive.family !== "social_energy" ? [drive]
    : pressure === 0 ? [] : [{ ...drive, pressure, urgency: Math.max(drive.urgency ?? 0, pressure) }]);
  return copy;
}
export const carriesBattery = (input) => (input.concern?.externalContext?.interoception?.drives ?? []).some((drive) => drive.family === "social_energy");
export const actOf = (output) => output?.result?.act ?? null;

function args(argv) {
  const o = { run: null, limit: 80, model: null, concurrency: 4 };
  for (let i = 0; i < argv.length; i += 2) {
    const [name, value] = [argv[i], argv[i + 1]];
    if (name === "--run") o.run = value; else if (name === "--limit") o.limit = Number(value);
    else if (name === "--model") o.model = value; else if (name === "--concurrency") o.concurrency = Number(value);
    else throw new Error(`unknown option ${name}`);
  }
  if (!o.run || !(o.limit >= 2)) throw new Error("usage: model:initiation-probe -- --run <fast-forward dir> [--limit 80] [--model provider:model]");
  return o;
}

const digest = (value) => createHash("sha256").update(JSON.stringify(value)).digest("hex");

async function main() {
  const o = args(process.argv.slice(2));
  const root = resolve(new URL("../..", import.meta.url).pathname);
  const cacheDir = join(root, ".fibre/initiation-probe/cache");
  await mkdir(cacheDir, { recursive: true });
  const prompt = promptFor(PROMPT);
  const recorded = (await readFile(join(resolve(o.run), "events.jsonl"), "utf8")).split("\n")
    .filter((line) => line.startsWith('{"event":"model-capture"') && line.includes(`"prompt":"${PROMPT}@${prompt.version}"`))
    .map((line) => JSON.parse(JSON.parse(line).capture)).filter((capture) => carriesBattery(capture.input));
  const step = Math.max(1, Math.floor(recorded.length / o.limit));
  const requests = recorded.filter((_, i) => i % step === 0).slice(0, o.limit);
  if (requests.length === 0) { console.log(`no ${PROMPT}@${prompt.version} requests with a social battery in that run`); return; }

  const manifest = await loadDeploymentManifest(join(root, "infra/deployments/environments/cloudflare.yaml"));
  const base = resolveServiceDeployment(manifest, "world-kernel").integrations.livedNow ?? resolveServiceDeployment(manifest, "world-kernel").integrations.encounter;
  const spec = parseModelSpec(o.model ?? `${base.provider}:${base.config.model}`);
  const adapter = withStandIns(selectReasoningIntegration(reasoningIntegrationFor(spec.provider, spec.model,
    { ...(spec.provider === base.provider ? base.config : { maxOutputTokens: 8000 }), ...spec.settings }), { environment: process.env }));
  const ask = async (request, input) => {
    const file = join(cacheDir, `${digest({ model: spec.label, version: prompt.version, input })}.json`);
    try { return JSON.parse(await readFile(file, "utf8")); } catch {}
    try {
      const { output } = await adapter.invoke({ systemPrompt: prompt.text, input, responseSchema: request.responseSchema,
        clientRequestId: `initiation-probe_${digest(input).slice(0, 24)}`, latency: "minutes" });
      await writeFile(file, JSON.stringify({ output }));
      return { output };
    } catch (error) { return { error: String(error?.message ?? error).slice(0, 200) }; }
  };
  console.log(`${PROMPT}@${prompt.version}: ${requests.length} of ${recorded.length} recorded requests whose Body carried the battery · model ${spec.label}`);
  const answered = await pool(requests, o.concurrency, async (request) => ({
    asWas: await ask(request, request.input), rested: await ask(request, batteryAt(request.input, 0)), worn: await ask(request, batteryAt(request.input, WORN)) }));
  const usable = answered.filter((item) => !item.asWas.error && !item.rested.error && !item.worn.error);
  if (usable.length === 0) { console.log(`nothing answered: ${answered.find((item) => item.asWas.error)?.asWas.error ?? "?"}`); return; }
  const report = { run: o.run, model: spec.label, prompt: `${PROMPT}@${prompt.version}`, requests: usable.length, arms: {} };
  const pct = (v) => `${Math.round(100 * v)}%`;
  console.log(`\n${usable.length} requests compared`);
  for (const arm of ["asWas", "rested", "worn"]) {
    const acts = usable.map((item) => actOf(item[arm].output));
    const counts = {};
    for (const act of acts) counts[act] = (counts[act] ?? 0) + 1;
    const approach = acts.filter((act) => APPROACHES.has(act)).length / acts.length;
    const change = arm === "asWas" ? null : pairedChange(usable.map((item) => [APPROACHES.has(actOf(item.asWas.output)) ? 1 : 0, APPROACHES.has(actOf(item[arm].output)) ? 1 : 0]));
    report.arms[arm] = { approach, counts, change };
    console.log(`  ${arm.padEnd(6)} approaches ${pct(approach)}${change ? ` · change ${Math.round(100 * change.change)} points [${Math.round(100 * change.low)}, ${Math.round(100 * change.high)}]` : ""}`
      + ` · ${Object.entries(counts).sort((a, b) => b[1] - a[1]).map(([act, n]) => `${act} ${n}`).join(" · ")}`);
  }
  const stamp = new Date().toISOString().replaceAll(":", "-");
  await writeFile(join(root, ".fibre/initiation-probe", `initiation-probe-${stamp}.json`), JSON.stringify(report, null, 2));
  console.log(`\nreading it: approaching (greet, remark, invite) should fall from rested to worn out if a Thread tired of talk keeps to itself; acknowledging or doing nothing is keeping to itself.`);
  console.log(`evidence: .fibre/initiation-probe/initiation-probe-${stamp}.json`);
}

if (process.argv[1] && import.meta.url === new URL(`file://${resolve(process.argv[1])}`).href) {
  main().catch((error) => { console.error(error?.message ?? error); process.exitCode = 1; });
}
