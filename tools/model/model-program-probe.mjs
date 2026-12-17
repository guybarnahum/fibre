// Role in Fibre: link 3 instrument for venues with a life of their own: how strongly does a Thread's planning answer a place's program on now?
// The venue dry run (claude/venue-life-dry-run.md) left one knob open: how
// strongly cognition answers "a program is on at this place now", which
// decides whether programs bring venue life while Threads still meet (half a
// Thread's own-place pull) or empty the library (equal pull). A rehearsal's
// recorded `interior.flight-plan` requests are asked again:
//   asWas    as recorded;
//   guide    the city guide as it will be after the venue deploy (the World's
//            admitted Addis places, up to six shown), nothing on;
//   program  the same guide, and one place other than the Thread's library
//            carrying its program at its hours within this horizon.
// Programs are the venue dry run's stand-ins until each is admitted from
// evidence. A plan answers the program when a stop is at that place while the
// program is on. Measurement only; nothing reaches a Thread. Evidence stays in
// .fibre/program-probe/. --fake answers each request with its recorded plan,
// at $0 and offline, to check the plumbing.
//
//   npm run model:program-probe -- --run <fast-forward dir> [--limit 40] [--model provider:model] [--fake]
import { readdirSync, readFileSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { createHash } from "node:crypto";
import { PLACES } from "../dry-run/venue-life.mjs";

const PROMPT = "interior.flight-plan";
const SHOWN = 6;
const LIBRARY = "abrehot";
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
// Which stand-in program a guide place carries, by the evidence it was admitted on.
export const PROGRAM_BY_SOURCE = Object.freeze([
  ["abrehot.org.et", "abrehot"], ["unitypark.et", "unity"], ["entotopark", "entoto"], ["Tomoca", "tomoca"],
  ["National_Museum_of_Ethiopia", "museum"], ["Addis_Mercato", "merkato"], ["ethiopianbusinessreview", "shiroMeda"],
  ["globaltravelerusa", "fendika"],
]);
const digest = (value) => createHash("sha256").update(JSON.stringify(value)).digest("hex");

export const programOf = (entry) => {
  const hit = PROGRAM_BY_SOURCE.find(([needle]) => String(entry?.source?.url ?? "").includes(needle));
  return hit ? { id: hit[1], program: PLACES[hit[1]]?.program ?? null } : null;
};

// The World's admitted Addis places as guide entries, read from their records.
export function admittedGuide(root) {
  const dir = join(root, "data/world/places");
  return readdirSync(dir).filter((name) => name.startsWith("addis-ababa-") && name.endsWith(".discovery.json")).map((name) => {
    const discovery = JSON.parse(readFileSync(join(dir, name), "utf8"));
    const place = JSON.parse(readFileSync(join(dir, name.replace(".discovery.json", ".json")), "utf8"));
    return { placeRef: discovery.placeRef, description: discovery.discovery.description, activities: place.affordances,
      source: { directory: "World-attested venue", url: place.evidenceRef }, lastRecommendedAt: discovery.discovery.lastRecommendedAt };
  }).filter((entry) => entry.placeRef && entry.description).sort((a, b) => a.placeRef.localeCompare(b.placeRef));
}

// The guide as recorded, filled from the admitted places up to what the guide shows.
export function filledGuide(guide, admitted, seed) {
  const shown = [...(guide ?? [])];
  const extra = admitted.filter((entry) => !shown.some((item) => item.placeRef === entry.placeRef))
    .sort((a, b) => digest([seed, a.placeRef]).localeCompare(digest([seed, b.placeRef])));
  return structuredClone([...shown, ...extra].slice(0, Math.max(SHOWN, shown.length)));
}

// The program's sittings within this horizon, in local and in World time.
export function sittingsWithin(program, horizon, localHorizon) {
  if (!program) return [];
  const startMs = Date.parse(horizon.startAt), endMs = Date.parse(horizon.endAt);
  const [h, m] = localHorizon.start.time.split(":").map(Number);
  const localStartMs = Date.parse(`${localHorizon.start.date}T00:00:00.000Z`) + (h * 60 + m) * 60_000;
  const offsetMs = Math.round((localStartMs - startMs) / 60_000) * 60_000;
  const out = [];
  for (let day = Date.parse(`${localHorizon.start.date}T00:00:00.000Z`); day <= Date.parse(`${localHorizon.end.date}T00:00:00.000Z`); day += 86_400_000) {
    const weekday = new Date(day).getUTCDay();
    if (!program.days.includes(weekday)) continue;
    const from = day + program.hours[0] * 3_600_000 - offsetMs, to = day + program.hours[1] * 3_600_000 - offsetMs;
    const a = Math.max(from, startMs), b = Math.min(to, endMs);
    if (b - a < 3_600_000) continue;
    out.push({ day: WEEKDAYS[weekday], from: `${String(program.hours[0]).padStart(2, "0")}:00`, to: `${String(program.hours[1]).padStart(2, "0")}:00`,
      startAt: new Date(a).toISOString(), endAt: new Date(b).toISOString() });
  }
  return out;
}

// The request with the guide filled, and (for the program arm) one place's program on.
export function withGuide(input, admitted, { program = false } = {}) {
  const copy = structuredClone(input);
  const context = copy.concern?.externalContext;
  if (!context) return { input: copy, target: null };
  const seed = digest(input).slice(0, 16);
  context.cityGuide = filledGuide(context.cityGuide, admitted, seed);
  const candidates = context.cityGuide.map((entry) => ({ entry, found: programOf(entry) }))
    .filter(({ entry, found }) => found && found.id !== LIBRARY && entry.placeRef !== context.startingPlaceRef)
    .map(({ entry, found }) => ({ entry, id: found.id, sittings: sittingsWithin(found.program, context.horizon, context.localHorizon) }))
    .filter((item) => item.sittings.length > 0)
    .sort((a, b) => digest([seed, a.entry.placeRef]).localeCompare(digest([seed, b.entry.placeRef])));
  const chosen = candidates[0] ?? null;
  if (chosen === null) return { input: copy, target: null };
  if (program) {
    const entry = context.cityGuide.find((item) => item.placeRef === chosen.entry.placeRef);
    entry.onDuringThisHorizon = chosen.sittings.map(({ day, from, to }) => ({ day, from, to, what: PLACES[chosen.id].program.teaches }));
  }
  return { input: copy, target: { placeRef: chosen.entry.placeRef, id: chosen.id, sittings: chosen.sittings } };
}

// Whether a plan goes to the place while its program is on (or at all).
export function answers(output, target) {
  const stops = output?.result?.stops ?? [];
  const there = stops.filter((stop) => stop.physicalPlaceRef === target.placeRef);
  const during = there.some((stop) => target.sittings.some((sitting) =>
    Date.parse(stop.startAt) < Date.parse(sitting.endAt) && Date.parse(stop.endAt) > Date.parse(sitting.startAt)));
  return { visits: there.length > 0, during };
}

function options(argv) {
  const o = { run: null, limit: 40, model: null, concurrency: 4, fake: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--fake") { o.fake = true; continue; }
    const value = argv[++i];
    if (arg === "--run") o.run = value; else if (arg === "--limit") o.limit = Number(value);
    else if (arg === "--model") o.model = value; else if (arg === "--concurrency") o.concurrency = Number(value);
    else throw new Error(`unknown option ${arg}`);
  }
  if (!o.run) throw new Error("usage: model:program-probe -- --run <fast-forward dir> [--limit 40] [--model provider:model] [--fake]");
  return o;
}

async function main() {
  const o = options(process.argv.slice(2));
  const root = resolve(new URL("../..", import.meta.url).pathname);
  const out = join(root, ".fibre/program-probe"), cacheDir = join(out, "cache");
  await mkdir(cacheDir, { recursive: true });
  const [{ promptFor }, { pool }, { pairedChange }] = await Promise.all([
    import("#services/world-kernel/src/cognition-prompts.mjs"), import("./model-recorded-requests.mjs"), import("./model-felt-probe.mjs")]);
  const prompt = promptFor(PROMPT);
  const recorded = (await readFile(join(resolve(o.run), "events.jsonl"), "utf8")).split("\n")
    .filter((line) => line.startsWith('{"event":"model-capture"') && line.includes(`"prompt":"${PROMPT}@${prompt.version}"`))
    .map((line) => JSON.parse(JSON.parse(line).capture));
  const admitted = admittedGuide(root);
  const prepared = recorded.map((capture) => ({ capture, guide: withGuide(capture.input, admitted), program: withGuide(capture.input, admitted, { program: true }) }))
    .filter((item) => item.program.target !== null);
  const step = Math.max(1, Math.floor(prepared.length / o.limit));
  const requests = prepared.filter((_, i) => i % step === 0).slice(0, o.limit);
  if (requests.length === 0) { console.log(`no ${PROMPT}@${prompt.version} request in that run has a program place on within its horizon`); return; }

  let ask;
  let label = "fake (recorded plans)";
  if (o.fake) {
    ask = async (capture) => ({ output: capture.output });
  } else {
    const [{ loadDeploymentManifest, resolveServiceDeployment }, { reasoningIntegrationFor, selectReasoningIntegration }, { parseModelSpec }, { withStandIns }] = await Promise.all([
      import("../deployment/deployment-manifest.mjs"), import("#infra/deployments/routing/integration-selection.mjs"),
      import("#infra/deployments/routing/model-certifications.mjs"), import("#integrations/ai/reasoning/stand-ins.mjs")]);
    const manifest = await loadDeploymentManifest(join(root, "infra/deployments/environments/cloudflare.yaml"));
    const integrations = resolveServiceDeployment(manifest, "world-kernel").integrations;
    const base = integrations[PROMPT] ?? integrations.livedNow ?? integrations.encounter;
    const spec = parseModelSpec(o.model ?? `${base.provider}:${base.config.model}`);
    label = spec.label;
    const adapter = withStandIns(selectReasoningIntegration(reasoningIntegrationFor(spec.provider, spec.model,
      { ...(spec.provider === base.provider ? base.config : { maxOutputTokens: 8000 }), ...spec.settings }), { environment: process.env }));
    ask = async (capture, input) => {
      const file = join(cacheDir, `${digest({ model: spec.label, version: prompt.version, input })}.json`);
      try { return JSON.parse(await readFile(file, "utf8")); } catch {}
      try {
        const { output } = await adapter.invoke({ systemPrompt: prompt.text, promptRef: `${PROMPT}@${prompt.version}`, input,
          responseSchema: capture.responseSchema, clientRequestId: `program-probe_${digest(input).slice(0, 24)}`, latency: "minutes" });
        await writeFile(file, JSON.stringify({ output }));
        return { output };
      } catch (error) { return { error: String(error?.message ?? error).slice(0, 200) }; }
    };
  }
  console.log(`${PROMPT}@${prompt.version}: ${requests.length} of ${prepared.length} recorded plans with a program place on in their horizon · ${label}`);
  const answered = await pool(requests, o.concurrency, async (item) => ({
    target: item.program.target,
    asWas: await ask(item.capture, item.capture.input),
    guide: await ask(item.capture, item.guide.input),
    program: await ask(item.capture, item.program.input),
  }));
  const usable = answered.filter((item) => !item.asWas.error && !item.guide.error && !item.program.error);
  if (usable.length === 0) { console.log(`nothing answered: ${answered.find((item) => item.program.error)?.program.error ?? "?"}`); return; }
  const report = { run: o.run, model: label, prompt: `${PROMPT}@${prompt.version}`, plans: usable.length, arms: {}, byPlace: {} };
  const pct = (v) => `${Math.round(100 * v)}%`;
  for (const arm of ["asWas", "guide", "program"]) {
    const read = usable.map((item) => answers(item[arm].output, item.target));
    const during = read.filter((r) => r.during).length / read.length, visits = read.filter((r) => r.visits).length / read.length;
    const change = arm === "program" ? pairedChange(usable.map((item) => [answers(item.guide.output, item.target).during ? 1 : 0,
      answers(item.program.output, item.target).during ? 1 : 0])) : null;
    report.arms[arm] = { during, visits, change };
    console.log(`  ${arm.padEnd(8)} goes while it is on ${pct(during)} · goes at all ${pct(visits)}`
      + `${change ? ` · change from guide ${Math.round(100 * change.change)} points [${Math.round(100 * change.low)}, ${Math.round(100 * change.high)}]` : ""}`);
  }
  for (const item of usable) {
    const row = report.byPlace[item.target.id] ??= { plans: 0, guide: 0, program: 0 };
    row.plans += 1;
    row.guide += answers(item.guide.output, item.target).during ? 1 : 0;
    row.program += answers(item.program.output, item.target).during ? 1 : 0;
  }
  console.log(`  by place: ${Object.entries(report.byPlace).map(([id, r]) => `${id} ${r.program}/${r.plans} (guide ${r.guide})`).join(" · ")}`);
  const stamp = new Date().toISOString().replaceAll(":", "-");
  await writeFile(join(out, `program-probe-${stamp}.json`), JSON.stringify(report, null, 2));
  console.log("\nreading it: the change from guide to program is how strongly planning answers a program on now; the venue dry run's");
  console.log("gate is about half a Thread's own-place pull (`PROGRAM=4` with `HABIT=8`), set by matching this change in `dry-run:venue-life`.");
  console.log(`evidence: .fibre/program-probe/program-probe-${stamp}.json`);
}

if (process.argv[1] && import.meta.url === new URL(`file://${resolve(process.argv[1])}`).href) {
  main().catch((error) => { console.error(error?.message ?? error); process.exitCode = 1; });
}
