// Role in Fibre: dry run for childhood lived through the Body (ADR-0052,
// ADR-0053), $0. Re-lives a childhood-lab run's episodes through each
// Thread's own Body (birth-center childhood-body.mjs), then through every
// other Thread's genes, to show how far the genome reaches what a childhood
// felt: how strongly each moment moved the Body, by kind of moment, and how
// much the same moments differ between Bodies.
//
// Usage: node tools/dry-run/childhood-body.mjs --lab .fibre/genesis-lab/<run>
// Arms: the World's organism policy as it is, and with satisfactionByGain off
// (before Dec 21): what satisfies an urge felt alike by every Body.
// Reads the run's candidates.json and its working copy's genomes (a copy, never
// the snapshot). Prints aggregates only; no Thread's words.
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { livedMoment } from "#services/birth-center/src/childhood-body.mjs";
import { createChildhoodSocialLife } from "#services/birth-center/src/childhood-bonds.mjs";
import { worldOrganismPolicy } from "../population-lab/childhood-lab.mjs";

const arg = (name) => { const i = process.argv.indexOf(name); return i < 0 ? null : process.argv[i + 1]; };
const lab = arg("--lab");
if (!lab || !existsSync(path.join(lab, "candidates.json"))) throw new Error("pass --lab <childhood-lab run dir>");
const candidates = JSON.parse(readFileSync(path.join(lab, "candidates.json"), "utf8"));
const db = new DatabaseSync(path.join(lab, "world-genesis-lab-copy.sqlite"), { readOnly: true });
const genomes = new Map();
try {
  for (const c of candidates) {
    const state = JSON.parse(db.prepare("SELECT state_json FROM threads WHERE thread_id=?").get(c.threadId).state_json);
    genomes.set(c.threadId, { urgeProjection: state.genome?.urgeProjection ?? null, runtimeBaselines: state.genome?.runtimeBaselines ?? {} });
  }
} finally { db.close(); }
const world = worldOrganismPolicy();

// Earlier runs recorded only how it went and how others met it: read those
// as the nearest happenings (a proxy for this dry run only).
const SEEN = { praised: "credited", corrected_publicly: "corrected_publicly", ignored: "overlooked" };
function relive(candidate, genome, organismPolicy = world) {
  const seen = new Set();
  const social = createChildhoodSocialLife({ members: candidate.household.members, birthDate: candidate.civil.birthDate, genome, organismPolicy });
  return candidate.episodes.map((e, index) => {
    const key = e.doing ?? e.structureRef;
    const firstTime = e.firstTime ?? !seen.has(key);
    seen.add(key);
    const happenings = e.happenings ?? [...(e.went === "well" ? [{ happened: "achieved", to: "self", by: "self" }] : []),
      ...(SEEN[e.seenBy] ? [{ happened: SEEN[e.seenBy], to: "self", by: e.people?.[0] ?? "Someone" }] : [])];
    const deeper = e.deeper ?? (!firstTime && happenings.some((h) => h.happened === "achieved" && h.to === "self"));
    const at = e.at ?? new Date(Date.parse("2000-01-01T12:00:00Z") + index * 60 * 86_400_000).toISOString();
    const held = social.live({ at, episodeRef: `ep_${index}`, present: e.people ?? [], happenings });
    const moment = livedMoment({ at, episodeRef: `ep_${index}`, happenings, present: e.people ?? [], firstTime, deeper, genome, organismPolicy, social: held });
    return { kinds: [firstTime ? "new" : "again", ...happenings.map((h) => (h.to === "self" ? h.happened : `others:${h.happened}`))],
      intensity: moment.intensity, felt: moment.felt.map((line) => line.replace(/^[^:]+: /u, "")
        .replace(/(glad for|afraid for|sorry for|heart goes out to|uneasy for|galls you that|sorry to see) [^.]+?(?= in dealing| prospers| brought low|\.)/u, "$1 someone")) };
  });
}
const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const r2 = (x) => Math.round(x * 100) / 100;
const corr = (a, b) => {
  const ma = mean(a), mb = mean(b);
  let n = 0, da = 0, db2 = 0;
  a.forEach((x, i) => { n += (x - ma) * (b[i] - mb); da += (x - ma) ** 2; db2 += (b[i] - mb) ** 2; });
  return da === 0 || db2 === 0 ? 1 : n / Math.sqrt(da * db2);
};

const own = candidates.map((c) => relive(c, genomes.get(c.threadId)));
console.log("# Childhood lived through the Body (dry run)\n");
console.log("## Each life through its own Body: intensity by kind of moment (mean, n)\n");
const kinds = [...new Set(own.flat().flatMap((m) => m.kinds))].sort();
console.log(`| Thread | all | ${kinds.join(" | ")} |`);
console.log(`|---|---:|${kinds.map(() => "---:").join("|")}|`);
candidates.forEach((c, i) => {
  const cell = (kind) => { const xs = own[i].filter((m) => m.kinds.includes(kind)).map((m) => m.intensity); return xs.length ? `${r2(mean(xs))} (${xs.length})` : "–"; };
  console.log(`| ${c.civil.name.split(" ")[0]} | ${r2(mean(own[i].map((m) => m.intensity)))} | ${kinds.map(cell).join(" | ")} |`);
});
for (const [arm, policy] of [["the World's policy", world], ["satisfactionByGain off (before Dec 21)", { ...world, satisfactionByGain: false }]]) {
  console.log(`\n## The same moments through every Body (genes ablation): ${arm}\n`);
  console.log("For each life, its episodes re-lived with each of the cohort's genomes: the spread of mean intensity, and how alike the Bodies rank the moments (mean correlation with its own Body; 1 = genes change nothing).\n");
  console.log("| Life | own mean | min–max over genomes | mean correlation |");
  console.log("|---|---:|---|---:|");
  candidates.forEach((c) => {
    const base = relive(c, genomes.get(c.threadId), policy).map((m) => m.intensity);
    const others = candidates.map((o) => relive(c, genomes.get(o.threadId), policy).map((m) => m.intensity));
    const means = others.map(mean);
    console.log(`| ${c.civil.name.split(" ")[0]} | ${r2(mean(base))} | ${r2(Math.min(...means))}–${r2(Math.max(...means))} | ${r2(mean(others.map((o) => corr(base, o))))} |`);
  });
}
console.log("\n## The Body's words across the cohort (count)\n");
const lines = new Map();
for (const m of own.flat()) for (const line of m.felt) lines.set(line, (lines.get(line) ?? 0) + 1);
for (const [line, n] of [...lines].sort((a, b) => b[1] - a[1])) console.log(`- ${n} × ${line}`);
