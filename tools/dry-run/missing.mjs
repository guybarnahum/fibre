// Dry run: missing someone grows, then eases (Guy, Dec 8: "missing grows then
// eases; it surfaces when the person is mentioned, in its diminished form;
// strong attachments don't go to zero, so remembering a loved one brings joy
// (the memory) and sorrow (missing), while others may go to zero, so
// remembering brings only joy"). Amends ADR-0036 B3, where a bond's longing
// rises over the first days apart and then holds at the bond for as long as
// they are apart.
//
// Staging (Dec 5 snapshot): 312 bonded pairs among the living Threads, bonds
// at 10/50/90% 0.05/0.17/0.50 (max 0.74), and half of them apart a month. As
// built, each is missed at its full bond for as long as that lasts.
//
// Genes: the eight living Threads' attachment loci (Dec 5 snapshot); felt as the core feels (gain 2^G, threshold 0.05·2^(−2T)).
// Bonds: the staging spectrum. Reminders (a memory of them coming back to
// mind) arrive at random, about once a week. Measures: whether, and for how
// long, a separation is felt; what a reminder brings at two months.
//
//   npm run dry-run:missing [-- --days 120] [--seeds 20] [--snapshot <world.sqlite>] [--count 8]
import { DAY_MS, heldFade, inheritedHalfLife, saturate } from "#core/src/body-level.mjs";
import { inheritedFelt } from "#core/src/intrinsic-regulation.mjs";
import { pathToFileURL } from "node:url";
import {
  loadDryRunCohort,
  locusAxis,
  mulberry32,
  parseFlagNumber,
  spearmanRho,
  syntheticCohort,
} from "./cohort.mjs";

export const DEFAULT_COHORT = syntheticCohort({ count: 8, seed: "missing-cohort" });
// Representative spectrum of bonds, weak to deep.
export const BONDS = [0.05, 0.1, 0.17, 0.3, 0.5, 0.74];
// How this Body's attachment locus scales and thresholds a pressure: the core's own.
const feltFor = (member) => {
  const { gain, threshold } = inheritedFelt({ pressure: 0, positions: {
    gain: locusAxis(member, "attachment_proximity", "gain"),
    feltThreshold: locusAxis(member, "attachment_proximity", "feltThreshold") } });
  return { gain, threshold };
};

// Proposed for the build, checked here.
export const SPECIES = {
  risesOverDays: 3,      // as built: missing rises over the first days apart
  easesAfterDays: 7,     // proposed: it holds a week, then eases
  easeHalfLifeDays: 21,  // halving every three weeks, longer the more persistent the attachment
  remindedSize: 0.4,     // as built: a memory of them brings back this share of the bond
  memoryJoy: 0.15,       // proposed: the memory of time with them, a small joy, in proportion to the bond
  remindersPerWeek: 1,
};

// Missing someone `days` apart, under an arm. As built: it rises to the bond
// and holds. Proposed: it rises, holds a week, then eases toward a floor that
// grows with the bond (a deep bond keeps an ache, a light one goes to nothing).
export function missingAt({ bond, days, persistence = 0, arm }) {
  const rises = bond * saturate(days, SPECIES.risesOverDays) ** 2;
  if (!arm.eases) return rises;
  // The floor's weight is the species' (0: every bond eases to nothing); with a
  // genetic floor, a persistent attachment keeps more of its ache (bond^(2−P)).
  const weight = arm.floorWeight ?? 1;
  const floor = weight * (arm.floor === "none" ? 0 : arm.floor === "square" ? bond ** 2
    : arm.floor === "genetic" ? bond ** (2 - persistence) : bond);
  const halfLife = inheritedHalfLife(SPECIES.easeHalfLifeDays * DAY_MS, arm.persistence === false ? 0 : persistence);
  return rises * (floor + (1 - floor) * heldFade(1, days * DAY_MS, SPECIES.easesAfterDays * DAY_MS, halfLife));
}

// What a reminder brings, `days` apart: sorrow (missing brought back), and,
// proposed, the joy of the memory itself.
export function remindedAt({ bond, days, persistence = 0, arm }) {
  const now = missingAt({ bond, days, persistence, arm });
  const sorrow = arm.diminished ? SPECIES.remindedSize * now : SPECIES.remindedSize * bond;
  return { sorrow: now + sorrow, joy: arm.memoryJoy ? SPECIES.memoryJoy * bond : 0 };
}

// One separation for every Thread and bond, `days` long, with reminders.
export function live({ days, seed, arm, cohort = DEFAULT_COHORT }) {
  const random = mulberry32(seed * 2654435761);
  const rows = [];
  for (const member of cohort) {
    const name = member.name;
    const P = locusAxis(member, "attachment_proximity", "persistence");
    const { gain, threshold } = feltFor(member);
    for (const bond of BONDS) {
      let feltDays = 0, lastFelt = null, remindedSorrowFelt = 0, remindedJoyOnly = 0, reminders = 0;
      for (let day = 1; day <= days; day += 1) {
        const level = missingAt({ bond, days: day, persistence: P, arm });
        if (level * gain >= threshold) { feltDays += 1; lastFelt = day; }
        if (day >= 45 && random() < SPECIES.remindersPerWeek / 7) {
          reminders += 1;
          const { sorrow, joy } = remindedAt({ bond, days: day, persistence: P, arm });
          if (sorrow * gain >= threshold) remindedSorrowFelt += 1;
          else if (joy > 0) remindedJoyOnly += 1;
        }
      }
      rows.push({ name, bond, P, feltDays, lastFelt, reminders, remindedSorrowFelt, remindedJoyOnly,
        at: Object.fromEntries([14, 30, 60, 120].map((d) => [d, missingAt({ bond, days: d, persistence: P, arm }) * gain >= threshold])) });
    }
  }
  return rows;
}

export const ARMS = {
  "as built (B3: rises, then holds at the bond)": { eases: false },
  // Proposed: eases toward bond² of itself (a deep bond, 0.74, keeps about half its ache; a middling one,
  // 0.3, a tenth; a light one nothing), at inherited persistence; a reminder brings back what is left,
  // and the memory's own small joy.
  "proposed: eases toward bond² of itself, at inherited persistence; a reminder brings back what is left, and the memory's joy": { eases: true, floor: "square", diminished: true, memoryJoy: true },
  "genetic: eases toward bond^(2−P) of itself (a persistent attachment keeps more of its ache)": { eases: true, floor: "genetic", diminished: true, memoryJoy: true },
  "species weight 0.5 on bond²": { eases: true, floor: "square", floorWeight: 0.5, diminished: true, memoryJoy: true },
  "alternative: eases toward the bond itself (gentler: middling bonds keep an ache)": { eases: true, floor: "bond", diminished: true, memoryJoy: true },
  "ablate: no floor (every bond eases to nothing)": { eases: true, floor: "none", diminished: true, memoryJoy: true },
  "ablate: persistence does not shape easing": { eases: true, floor: "square", diminished: true, memoryJoy: true, persistence: false },
  "ablate: a reminder brings back the full bond": { eases: true, floor: "square", diminished: false, memoryJoy: true },
};

function main(argv) {
  const days = parseFlagNumber(argv, "--days", 120);
  const seeds = parseFlagNumber(argv, "--seeds", 20);
  const loaded = loadDryRunCohort({ argv, count: 8, seed: "missing-cohort" });
  const cohort = loaded.threads;
  const names = cohort.map((m) => m.name);
  const mean = (xs) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);
  const pct = (v) => `${Math.round(100 * v)}%`;
  const BINS = [["light (≤0.1)", (b) => b <= 0.1], ["middling (0.17–0.3)", (b) => b > 0.1 && b <= 0.3], ["deep (≥0.5)", (b) => b >= 0.5]];
  console.log(`Missing dry run · ${cohort.length} Threads (${loaded.source}) × bond spectrum (${BONDS.join(", ")}) · ${days} days apart · ${seeds} seeds`);
  for (const [name, arm] of Object.entries(ARMS)) {
    const rows = Array.from({ length: seeds }, (_, i) => live({ days, seed: i + 1, arm, cohort })).flat();
    console.log(`\n■ ${name}`);
    for (const [label, inBin] of BINS) {
      const bin = rows.filter((r) => inBin(r.bond));
      const reminded = bin.reduce((n, r) => n + r.reminders, 0);
      console.log(`  ${label.padEnd(20)} missed at day 14 ${pct(mean(bin.map((r) => +r.at[14])))} · 30 ${pct(mean(bin.map((r) => +r.at[30])))} · 60 ${pct(mean(bin.map((r) => +r.at[60])))} · 120 ${pct(mean(bin.map((r) => +r.at[120])))}`
        + ` · days missed ${mean(bin.map((r) => r.feltDays)).toFixed(0)} · a reminder after 45 days: sorrow felt ${pct(bin.reduce((n, r) => n + r.remindedSorrowFelt, 0) / Math.max(1, reminded))}, joy only ${pct(bin.reduce((n, r) => n + r.remindedJoyOnly, 0) / Math.max(1, reminded))}`);
    }
    const mid = names.map((n) => mean(rows.filter((r) => r.name === n && r.bond === 0.3).map((r) => r.feltDays)));
    console.log(`  genes (bond 0.3): days missed ${names.map((n, i) => `${n} ${mid[i].toFixed(0)}`).join(" · ")}`
      + ` · ρ(persistence) ${spearmanRho(cohort.map((m) => locusAxis(m, "attachment_proximity", "persistence")), mid).toFixed(2)} · ρ(felt threshold gene) ${spearmanRho(cohort.map((m) => locusAxis(m, "attachment_proximity", "feltThreshold")), mid).toFixed(2)}`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2));
