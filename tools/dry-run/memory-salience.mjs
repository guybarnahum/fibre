// Role in Fibre: dry run for adult memory weight from the Body (ADR-0052,
// ADR-0053; the Living Loop), $0. Today a memory's salience is the
// consolidation model's opinion (lived-experience-consolidation.mjs), and
// memory availability fades and anchors by it. Childhood memories already
// weigh what the Body felt (core feltIntensity). This re-reads a snapshot's
// adult memories: for each, the Body's frame at each of its experiences
// (the World's own lived regulation, with who was there), and how strongly it
// was moved, beside the model's salience.
//
// Usage: node tools/dry-run/memory-salience.mjs --snapshot <S> [--city Addis] [--awake] [--limit 8]
// Prints aggregates only; no memory's words.
import { resolve } from "node:path";
import { createProgress } from "../shared/progress.mjs";
import { openWorld } from "./one-body-equality.mjs";
import { loadDryRunCohort, parseFlagString } from "./cohort.mjs";
import { feltIntensity, movingDrives } from "#core/src/felt-intensity.mjs";
import { worldOrganismPolicy } from "../population-lab/childhood-lab.mjs";

const argv = process.argv.slice(2);
const snapshot = parseFlagString(argv, "--snapshot");
if (!snapshot) throw new Error("pass --snapshot <world snapshot>");
const cohort = loadDryRunCohort({ argv, quiet: true });
const ANCHOR = 0.8;

const { configureWorldOrganismPolicy, livedRegulationForLivedHistory } = await import("#services/world-kernel/src/lived-now-regulation.mjs");
const { MEANING_FLOOR } = await import("#services/world-kernel/src/lived-experience-consolidation.mjs");
// The Body the World runs on (staging organism policy), not the core default.
configureWorldOrganismPolicy(worldOrganismPolicy());
const { stores, close } = await openWorld(resolve(snapshot));
const r2 = (x) => Math.round(x * 100) / 100;
const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const ranks = (xs) => { const order = xs.map((x, i) => [x, i]).sort((a, b) => a[0] - b[0]); const r = []; order.forEach(([, i], k) => { r[i] = k; }); return r; };
const spearman = (a, b) => { const ra = ranks(a), rb = ranks(b), ma = mean(ra), mb = mean(rb);
  let n = 0, da = 0, db = 0; ra.forEach((x, i) => { n += (x - ma) * (rb[i] - mb); da += (x - ma) ** 2; db += (rb[i] - mb) ** 2; });
  return da === 0 || db === 0 ? 0 : n / Math.sqrt(da * db); };

const rows = [];
try {
  const threads = cohort.threads.map((member) => member.id);
  const progress = createProgress();
  for (const [index, threadId] of threads.entries()) {
    const thread = stores.worldStore.getThread(threadId);
    const memories = stores.memoryStore.listCurrentMemories(thread.threadId).filter((m) => (m.eventRefs ?? []).length > 0
      && typeof m.salience === "number");
    const model = [], body = [], floored = [], families = {};
    for (const [n, memory] of memories.entries()) {
      progress.update(`Memory salience · ${index + 1}/${threads.length} ${thread.identity?.name ?? thread.threadId} · ${n + 1}/${memories.length}`);
      let peak = 0;
      for (const ref of memory.eventRefs) {
        const experience = stores.experienceStore.getThreadExperience(ref, { required: false });
        if (!experience) continue;
        const at = new Date(Date.parse(experience.occurredAt) + 1000).toISOString();
        const situation = stores.situationAt(thread.threadId, at);
        if (situation === null) continue;
        const story = stores.experienceStore.getEncounterStory(experience.encounterRef, { required: false });
        const people = (story?.threadPresence ?? []).map((p) => p.threadId).filter((id) => id !== thread.threadId).slice(0, 4);
        const frame = livedRegulationForLivedHistory({ thread, livedNowStore: stores.livedNowStore, currentSituation: situation,
          experienceStore: stores.experienceStore, memoryStore: stores.memoryStore, asOf: at,
          perceivedPeople: people.map((threadId) => ({ threadId, present: true, evidenceRef: experience.encounterRef })) });
        if (frame === null) continue;
        const concerned = new Set(people);
        const felt = feltIntensity(frame, { concerned });
        if (felt > peak) {
          peak = felt;
          families[memory.memoryId] = movingDrives(frame, { concerned })[0].family;
        }
      }
      model.push(memory.salience);
      body.push(peak);
      // As built (lived-experience-consolidation.mjs): a lasting meaning holds it at the floor.
      floored.push(memory.meaningOutcome === "durable_meaning" ? Math.max(peak, MEANING_FLOOR) : peak);
    }
    const tally = {};
    for (const f of Object.values(families)) tally[f] = (tally[f] ?? 0) + 1;
    rows.push({ name: (thread.identity?.name ?? thread.threadId).split(" ")[0], n: memories.length, model, body, floored, tally });
  }
  progress.done();
} finally { await close(); }

console.log("# Adult memory weight: the model's salience beside the Body's (dry run)\n");
console.log("| Thread | memories | model mean | Body mean | rank agreement (Spearman) | anchors ≥0.8 model → Body | what moved it most (family) |");
console.log("|---|---:|---:|---:|---:|---|---|");
for (const r of rows) {
  console.log(`| ${r.name} | ${r.n} | ${r2(mean(r.model))} | ${r2(mean(r.body))} | ${r2(spearman(r.model, r.body))} | ${r.model.filter((x) => x >= ANCHOR).length} → ${r.body.filter((x) => x >= ANCHOR).length} | ${Object.entries(r.tally).sort((a, b) => b[1] - a[1]).map(([f, c]) => `${f} ${c}`).join(", ")} |`);
}
const all = (key) => rows.flatMap((r) => r[key]);
console.log(`\nCohort: ${all("model").length} memories; rank agreement ${r2(spearman(all("model"), all("body")))}; model ≥0.8: ${all("model").filter((x) => x >= ANCHOR).length}, Body ≥0.8: ${all("body").filter((x) => x >= ANCHOR).length}; Body at 0: ${all("body").filter((x) => x === 0).length}.`);
const hist = (xs) => [0, 0.2, 0.4, 0.6, 0.8].map((lo) => xs.filter((x) => x >= lo && x < lo + 0.2 + (lo === 0.8 ? 0.01 : 0)).length).join(" / ");
console.log(`Histogram (0–.2 / .2–.4 / .4–.6 / .6–.8 / .8–1): model ${hist(all("model"))}; Body ${hist(all("body"))}; Body with the meaning floor ${hist(all("floored"))}.`);
const days = (salience) => Math.round(3 * 2 ** (5 * salience));
console.log(`A step of fading every: ${days(0)} days at 0, ${days(MEANING_FLOOR)} days at the meaning floor (${MEANING_FLOOR}); kept for good at ≥${ANCHOR}. Memories held at the floor by a lasting meaning: ${rows.reduce((n, r) => n + r.floored.filter((x, i) => x > r.body[i]).length, 0)}.`);
