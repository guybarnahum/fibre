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
//   npm run dry-run:missing [-- --days 120] [--seeds 20]
import { pathToFileURL } from "node:url";
import { DAY_MS } from "#core/src/body-level.mjs";
// The eight living Threads' attachment loci [orientation, G, T, P] (Dec 5 snapshot).
export const GENES = {
  Kadir: { attachment: ["shared_presence", -0.55, -0.18, 0.31] },
  Hassan: { attachment: ["familiar_person", -0.14, -0.69, -0.55] },
  Nathan: { attachment: ["reciprocal_contact", -0.94, 0.33, -0.21] },
  Mikias: { attachment: ["caregiver", 0.42, -0.97, 0.95] },
  Surafel: { attachment: ["shared_presence", -0.55, -0.18, 0.31] },
  Kaleb: { attachment: ["familiar_person", -0.14, -0.69, -0.55] },
  Habiba: { attachment: ["reciprocal_contact", -0.94, 0.33, -0.21] },
  Bontu: { attachment: ["shared_presence", 0.7, 0.98, -0.19] },
};
const NAMES = Object.keys(GENES);
// The staging spectrum of bonds (Dec 5), weak to deep.
export const BONDS = [0.05, 0.1, 0.17, 0.3, 0.5, 0.74];
const felt = ([, G, T]) => ({ gain: 2 ** G, threshold: Math.min(0.85, 0.05 * 2 ** (-2 * T)) });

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
  const rises = bond * (1 - 2 ** (-days / SPECIES.risesOverDays)) ** 2;
  if (!arm.eases) return rises;
  // The floor's weight is the species' (0: every bond eases to nothing); with a
  // genetic floor, a persistent attachment keeps more of its ache (bond^(2−P)).
  const weight = arm.floorWeight ?? 1;
  const floor = weight * (arm.floor === "none" ? 0 : arm.floor === "square" ? bond ** 2
    : arm.floor === "genetic" ? bond ** (2 - persistence) : bond);
  const halfLife = SPECIES.easeHalfLifeDays * (arm.persistence === false ? 1 : 2 ** (2 * persistence));
  return rises * (floor + (1 - floor) * 2 ** (-Math.max(0, days - SPECIES.easesAfterDays) / halfLife));
}

// What a reminder brings, `days` apart: sorrow (missing brought back), and,
// proposed, the joy of the memory itself.
export function remindedAt({ bond, days, persistence = 0, arm }) {
  const now = missingAt({ bond, days, persistence, arm });
  const sorrow = arm.diminished ? SPECIES.remindedSize * now : SPECIES.remindedSize * bond;
  return { sorrow: now + sorrow, joy: arm.memoryJoy ? SPECIES.memoryJoy * bond : 0 };
}

function seeded(seed) {
  let state = seed >>> 0 || 1;
  return () => { state ^= state << 13; state ^= state >>> 17; state ^= state << 5; return (state >>> 0) / 4_294_967_296; };
}

// One separation for every Thread and bond, `days` long, with reminders.
export function live({ days, seed, arm }) {
  const random = seeded(seed);
  const rows = [];
  for (const name of NAMES) {
    const [, , , P] = GENES[name].attachment;
    const { gain, threshold } = felt(GENES[name].attachment);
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
  const o = { days: 120, seeds: 20 };
  for (let i = 0; i < argv.length; i += 2) {
    if (argv[i] === "--days") o.days = Number(argv[i + 1]);
    else if (argv[i] === "--seeds") o.seeds = Number(argv[i + 1]);
    else throw new TypeError("usage: dry-run:missing [-- --days 120] [--seeds 20]");
  }
  const mean = (xs) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);
  const pct = (v) => `${Math.round(100 * v)}%`;
  const BINS = [["light (≤0.1)", (b) => b <= 0.1], ["middling (0.17–0.3)", (b) => b > 0.1 && b <= 0.3], ["deep (≥0.5)", (b) => b >= 0.5]];
  console.log(`Missing dry run · 8 living Threads' attachment genes × the staging bond spectrum (${BONDS.join(", ")}) · ${o.days} days apart · ${o.seeds} seeds`);
  for (const [name, arm] of Object.entries(ARMS)) {
    const rows = Array.from({ length: o.seeds }, (_, i) => live({ days: o.days, seed: i + 1, arm })).flat();
    console.log(`\n■ ${name}`);
    for (const [label, inBin] of BINS) {
      const bin = rows.filter((r) => inBin(r.bond));
      const reminded = bin.reduce((n, r) => n + r.reminders, 0);
      console.log(`  ${label.padEnd(20)} missed at day 14 ${pct(mean(bin.map((r) => +r.at[14])))} · 30 ${pct(mean(bin.map((r) => +r.at[30])))} · 60 ${pct(mean(bin.map((r) => +r.at[60])))} · 120 ${pct(mean(bin.map((r) => +r.at[120])))}`
        + ` · days missed ${mean(bin.map((r) => r.feltDays)).toFixed(0)} · a reminder after 45 days: sorrow felt ${pct(bin.reduce((n, r) => n + r.remindedSorrowFelt, 0) / Math.max(1, reminded))}, joy only ${pct(bin.reduce((n, r) => n + r.remindedJoyOnly, 0) / Math.max(1, reminded))}`);
    }
    // Genes: who keeps missing a middling bond longest.
    const mid = NAMES.map((n) => mean(rows.filter((r) => r.name === n && r.bond === 0.3).map((r) => r.feltDays)));
    const rank = (xs) => { const s = xs.map((v, i) => [v, i]).sort((a, b) => a[0] - b[0]); const r = []; s.forEach(([, i], k) => { r[i] = k; }); return r; };
    const rho = (a, b) => { const ra = rank(a), rb = rank(b), n = a.length; return 1 - 6 * ra.reduce((s, x, i) => s + (x - rb[i]) ** 2, 0) / (n * (n * n - 1)); };
    console.log(`  genes (bond 0.3): days missed ${NAMES.map((n, i) => `${n} ${mid[i].toFixed(0)}`).join(" · ")}`
      + ` · ρ(persistence) ${rho(NAMES.map((n) => GENES[n].attachment[3]), mid).toFixed(2)} · ρ(felt threshold gene) ${rho(NAMES.map((n) => GENES[n].attachment[2]), mid).toFixed(2)}`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2));
