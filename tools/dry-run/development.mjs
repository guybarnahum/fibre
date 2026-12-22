// Role in Fibre: dry run for development, the Body changing with what it
// lives (Living Loop design §4.11, core/src/development.mjs), $0. Re-lives a
// childhood-lab run's episodes through each Thread's own Body, keeping the
// felt ledger, and then again with development on at several plasticities,
// so later years are felt by the Body the earlier years made.
//
// It answers the P1 gate:
//   - rebuild: at plasticity 0 the re-lived childhood is the one the lab
//     lived (intensity per episode), so the ledger can be rebuilt;
//   - bounded: no offset passes plasticity x the species margin;
//   - differentiated: Threads develop differently, family by family;
//   - kept: a childhood's development is still there years after entry.
//
// Usage: node tools/dry-run/development.mjs --lab .fibre/genesis-lab/<run>
// Reads the run's candidates.json and its working copy's genomes (a copy,
// never the snapshot). Prints aggregates only: no Thread's words or names.
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { DEVELOPMENT_SPECIES, developmentFrom } from "#core/src/development.mjs";
import { normalizeOrganismPolicy } from "#core/src/organism-policy.mjs";
import { livedMoment } from "#services/birth-center/src/childhood-body.mjs";
import { createChildhoodSocialLife } from "#services/birth-center/src/childhood-bonds.mjs";
import { worldOrganismPolicy } from "../population-lab/childhood-lab.mjs";
import { createProgress } from "../shared/progress.mjs";

const r3 = (x) => Math.round(x * 1000) / 1000;
const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const YEAR_MS = 365.2425 * 86_400_000;

// One childhood re-lived: per episode, how strongly it moved the Body, and
// the ledger kept so far; with development, each moment is felt by the Body
// the moments before it made.
export function relive(candidate, genome, organismPolicy) {
  const social = createChildhoodSocialLife({ members: candidate.household.members, birthDate: candidate.civil.birthDate, genome, organismPolicy });
  const ledger = [];
  const moments = candidate.episodes.map((e) => {
    const development = developmentFrom({ ledger, at: e.at, birthDate: candidate.civil.birthDate, policy: organismPolicy });
    const held = social.live({ at: e.at, episodeRef: e.episodeId, present: e.people ?? [], happenings: e.happenings ?? [] });
    const lived = livedMoment({ at: e.at, episodeRef: e.episodeId, happenings: e.happenings ?? [], present: e.people ?? [],
      firstTime: e.firstTime, deeper: e.deeper, genome, organismPolicy, social: held,
      development: Object.keys(development).length === 0 ? null : development });
    ledger.push(...lived.ledger);
    return { intensity: lived.intensity, stored: e.intensity, loss: (e.happenings ?? []).some((h) => /lost_someone|parted_from_loved/u.test(h.happened) && h.to === "self") };
  });
  return { moments, ledger };
}

export function developmentReport({ candidates, genomes, world, plasticities = [0.25, 0.5, 1], progress = createProgress() }) {
  const lines = ["# Development (dry run)", ""];
  // Rebuild: plasticity 0, the World's policy.
  const base = candidates.map((c, i) => {
    progress.update(`Development dry run · rebuild ${i + 1}/${candidates.length}`);
    return relive(c, genomes.get(c.threadId), world);
  });
  const all = base.flatMap((b) => b.moments);
  const same = all.filter((m) => Math.abs(m.intensity - m.stored) < 0.001);
  const losses = all.filter((m) => m.loss);
  lines.push("## Rebuild at plasticity 0", "",
    `- episodes re-lived as the lab lived them: ${same.length}/${all.length}` +
      (losses.length ? ` (of the differing, own losses: ${all.filter((m) => m.loss && Math.abs(m.intensity - m.stored) >= 0.001).length}; the loss fix came after this run)` : ""),
    `- felt ledger rows per childhood: ${base.map((b) => b.ledger.length).join(", ")}`,
    `- rows by valence: pressed ${base.flatMap((b) => b.ledger).filter((r) => r.valence === "pressed").length}, satisfied ${base.flatMap((b) => b.ledger).filter((r) => r.valence === "satisfied").length}`,
    `- rows by family: ${Object.entries(base.flatMap((b) => b.ledger).reduce((n, r) => ({ ...n, [r.family]: (n[r.family] ?? 0) + 1 }), {})).sort((a, b) => b[1] - a[1]).map(([f, n]) => `${f} ${n}`).join(", ")}`, "");

  for (const plasticity of plasticities) {
    const policy = normalizeOrganismPolicy({ ...world, plasticity });
    const bound = plasticity * DEVELOPMENT_SPECIES.margin;
    const lived = candidates.map((c, i) => {
      progress.update(`Development dry run · plasticity ${plasticity} · ${i + 1}/${candidates.length}`);
      return relive(c, genomes.get(c.threadId), policy);
    });
    const atEntry = candidates.map((c, i) => developmentFrom({ ledger: lived[i].ledger, at: c.reGenesisAt, birthDate: c.civil.birthDate, policy }));
    const later = candidates.map((c, i) => developmentFrom({ ledger: lived[i].ledger,
      at: new Date(Date.parse(c.reGenesisAt) + 5 * YEAR_MS).toISOString(), birthDate: c.civil.birthDate, policy }));
    const families = [...new Set(atEntry.flatMap((d) => Object.keys(d)))].sort();
    const offsets = atEntry.flatMap((d) => Object.values(d).map((o) => o.feltThreshold));
    const peak = Math.max(0, ...offsets.map(Math.abs));
    lines.push(`## Plasticity ${plasticity} (bound ±${r3(bound)})`, "",
      `- bounded: largest offset ${r3(peak)} ${peak <= bound + 1e-9 ? "≤" : "> (FAIL)"} ${r3(bound)}`,
      `- intensity change from development: mean |Δ| ${r3(mean(lived.flatMap((l, i) => l.moments.map((m, j) => Math.abs(m.intensity - base[i].moments[j].intensity)))))} per episode`,
      `- kept five years after entry (no new moments): ${r3(mean(families.flatMap((f) => atEntry.map((d, i) => (d[f] ? (later[i][f]?.feltThreshold ?? 0) / d[f].feltThreshold : null)).filter((x) => x !== null))))} of the entry offset, on average`, "",
      "| Family | Threads developed | min | max | range | sensitized / habituated |", "|---|---:|---:|---:|---:|---|");
    let spread = 0;
    for (const family of families) {
      const values = atEntry.map((d) => d[family]?.feltThreshold ?? 0);
      const moved = values.filter((v) => v !== 0);
      const range = Math.max(...values) - Math.min(...values);
      if (range >= 0.1 * bound / DEVELOPMENT_SPECIES.margin) spread += 1;
      lines.push(`| ${family} | ${moved.length}/${candidates.length} | ${r3(Math.min(...values))} | ${r3(Math.max(...values))} | ${r3(range)} | ${values.filter((v) => v > 0).length} / ${values.filter((v) => v < 0).length} |`);
    }
    const profiles = new Set(atEntry.map((d) => families.map((f) => Math.sign(Math.round((d[f]?.feltThreshold ?? 0) * 20))).join("")));
    lines.push("", `- differentiated: ${spread}/${families.length} families spread across Threads by ≥ 0.1 × plasticity; ${profiles.size}/${candidates.length} distinct development profiles`, "");
  }
  progress.done();
  return lines.join("\n");
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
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
  console.log(developmentReport({ candidates, genomes, world: worldOrganismPolicy() }));
}
