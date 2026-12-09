// Dry run: in their shoes (claude/their-shoes-design.md; Guy, Dec 8: "we need
// the Threads to relate socially and emotionally to others, putting
// themselves in their shoes, empathizing with their situation; that is key to
// learning and internalizing their experiences as the Thread's own").
//
// While reading, a Thread says privately what just happened to those in the
// pages, in the words World uses for its own life (closure probe, Dec 8:
// about two people a sitting; lost someone, achieved, in danger, credited,
// failed…), and how their doings struck it (admire, ordinary, dislike). The
// design: World feels that situation through the reader's own regulation
// core, as if it were its own, damped, with the reader's own genes for the
// family the situation belongs to (a slight: standing; a loss: attachment;
// danger: safety_threat; success or failure: mastery_itch), signed by its
// attitude toward them (a liked one's pain is its pain; a disliked one's fall
// satisfies). Danger to someone it cares about opens their fate: a worry held
// until a later sitting shows them safe or succeeding (relief) or lost or
// failed (grief); if they never reappear, the worry eases as missing does
// (holds a week, then halves every three weeks × 2^(2P) toward w × bond^(2−P),
// the bond with them a person's bond: knowing them through the pages, the one
// door reading).
//
// Genes: the eight living Threads' standing, safety_threat, attachment and
// mastery loci (Dec 9 snapshot), felt as the core feels (gain 2^G, threshold
// 0.05·2^(−2T)). Stories: each reader goes through books of six people
// (hero, ordinary, villain kinds), a sitting a day, and sets a book down
// after a while, finished or not. Rates of who appears and what happens to
// them follow the closure probe's readings. Checks: genes shape who is moved
// by what; attitude sets the sign; fates open and close; an abandoned
// story's worry fades; nothing pins.
//
//   npm run dry-run:their-shoes [-- --days 60] [--seeds 20]
import { pathToFileURL } from "node:url";

// [orientation, G, T, P] by family, from the Dec 9 snapshot.
export const GENES = {
  Kadir: { standing: ["deference", -0.45, 0.22, -0.6], safety: ["help_from_known_person", 0.77, -0.44, 0.72], attachment: ["shared_presence", -0.55, -0.18, 0.31], mastery: ["unfinished_work", -0.09, -0.74, 0.98] },
  Hassan: { standing: ["deference", 0.95, 0.48, -0.25], safety: ["shelter", 0.24, 0.45, 0.63], attachment: ["familiar_person", -0.14, -0.69, -0.55], mastery: ["unfinished_work", -0.09, -0.74, 0.98] },
  Nathan: { standing: ["deference", -0.45, 0.22, -0.6], safety: ["help_from_known_person", 0.77, -0.44, 0.72], attachment: ["reciprocal_contact", -0.94, 0.33, -0.21], mastery: ["repeated_practice", -0.62, 0.97, 0.46] },
  Mikias: { standing: ["deference", -0.86, -0.7, 0.88], safety: ["distance_from_threat", 0.46, -0.94, -0.04], attachment: ["caregiver", 0.42, -0.97, 0.95], mastery: ["repeated_practice", -0.62, 0.97, 0.46] },
  Surafel: { standing: ["belonging", 0.45, -0.33, -0.7], safety: ["shelter", 0.24, 0.45, 0.63], attachment: ["shared_presence", -0.55, -0.18, 0.31], mastery: ["technique", -0.72, -0.82, 0.2] },
  Kaleb: { standing: ["recognition", 0.88, -0.4, 0.3], safety: ["distance_from_threat", -0.51, -0.7, -0.99], attachment: ["familiar_person", -0.14, -0.69, -0.55], mastery: ["interrupted_learning", -0.98, 0.85, -0.56] },
  Habiba: { standing: ["deference", 0.95, 0.48, -0.25], safety: ["distance_from_threat", 0.46, -0.94, -0.04], attachment: ["reciprocal_contact", -0.94, 0.33, -0.21], mastery: ["unfinished_work", 0.25, 0.16, 0.26] },
  Bontu: { standing: ["belonging", -0.7, -0.1, 0.62], safety: ["shelter", 0.24, 0.45, 0.63], attachment: ["shared_presence", 0.7, 0.98, -0.19], mastery: ["repeated_practice", 0.3, -0.5, -0.23] },
};
const NAMES = Object.keys(GENES);
const felt = ([, G, T]) => ({ gain: 2 ** G, threshold: Math.min(0.85, 0.05 * 2 ** (-2 * T)) });

// What happened to someone, the family its own life would feel it through, and how much (signed: good or bad for them).
export const SITUATIONS = {
  credited: ["standing", 0.5], asked_advice: ["standing", 0.4], corrected: ["standing", -0.4], overlooked: ["standing", -0.4],
  humiliated_publicly: ["standing", -0.8], left_out: ["standing", -0.6],
  lost_someone: ["attachment", -0.8], parted_from_loved: ["attachment", -0.5], reunited_with_loved: ["attachment", 0.6],
  in_danger: ["safety", -0.7], safe_again: ["safety", 0.7],
  achieved: ["mastery", 0.5], failed: ["mastery", -0.5],
};
// How often each is read of someone in the pages (closure probe, Dec 8, 115 people followed).
const READ = [["nothing_much", 0.40], ["lost_someone", 0.15], ["achieved", 0.10], ["in_danger", 0.10], ["credited", 0.09], ["failed", 0.07],
  ["corrected", 0.03], ["parted_from_loved", 0.02], ["overlooked", 0.02], ["asked_advice", 0.02]];
const STRUCK = { admire: 1, ordinary: 0.1, dislike: -1 };

export const SPECIES = {
  damped: 0.5,              // it is not happening to it
  attitudeRate: 0.4,        // how far one sitting's impression moves its attitude toward someone (as warmth)
  peoplePerSitting: 1.9,
  sittingsPerBook: [6, 30], // a book is set down after this many sittings, finished or not
  fateHoldsDays: 7, fateHalfLifeDays: 21, floorWeight: 1, // as missing eases (Guy, Dec 8)
};

function seeded(seed) {
  let state = seed >>> 0 || 1;
  return () => { state ^= state << 13; state ^= state >>> 17; state ^= state << 5; return (state >>> 0) / 4_294_967_296; };
}
const pick = (random, table) => { let r = random() * table.reduce((a, [, p]) => a + p, 0); for (const [k, p] of table) { r -= p; if (r < 0) return k; } return table.at(-1)[0]; };

// How worried it still is about someone in danger, `days` after it last read of them.
export function fateWorry({ worry, care, days, persistence, arm }) {
  if (arm.noEasing) return worry;
  const floor = SPECIES.floorWeight * care ** (2 - persistence);
  return worry * (floor + (1 - floor) * 2 ** (-Math.max(0, days - SPECIES.fateHoldsDays) / (SPECIES.fateHalfLifeDays * 2 ** (2 * persistence))));
}

export function live({ days, seed, arm }) {
  const random = seeded(seed);
  return NAMES.map((name) => {
    const genes = arm.species ? Object.fromEntries(Object.entries(GENES[name]).map(([f, [o]]) => [f, [o, 0, 0, 0]])) : GENES[name];
    const P = genes.attachment[3];
    const out = { name, moments: { standing: 0, attachment: 0, safety: 0, mastery: 0 }, good: 0, bad: 0, flipped: 0, opened: 0, relief: 0, grief: 0,
      abandoned: [], sittings: 0 };
    let book = null, left = 0;
    const fates = new Map(); // person → { worry, care, lastDay }
    for (let day = 0; day < days; day += 1) {
      if (book === null || left === 0) {
        // Set down: whatever fates it held from that book are now only remembered.
        book = Array.from({ length: 6 }, (_, i) => ({ id: `${seed}-${day}-${i}`, kind: i === 0 ? "hero" : i === 5 ? "villain" : "ordinary", attitude: 0, impressions: 0 }));
        const [lo, hi] = SPECIES.sittingsPerBook; left = lo + Math.floor(random() * (hi - lo));
      }
      left -= 1; out.sittings += 1;
      const count = Math.min(3, Math.max(0, Math.round(SPECIES.peoplePerSitting + (random() - 0.5) * 2)));
      for (let k = 0; k < count; k += 1) {
        const person = book[Math.floor(random() ** 1.5 * book.length)];
        // How their doings struck it, from what kind of person they are and its own taste.
        const lean = person.kind === "hero" ? 0.55 : person.kind === "villain" ? -0.55 : 0;
        const r = lean + (random() - 0.5) * 1.2;
        const struck = r > 0.35 ? "admire" : r < -0.35 ? "dislike" : "ordinary";
        const rate = SPECIES.attitudeRate * 2 ** (-P);
        person.attitude += rate * (STRUCK[struck] - person.attitude);
        person.impressions += 1;
        const attitude = arm.noAttitude ? 1 : person.attitude;
        // What just happened to them: a danger already open is settled one way or the other, or still open.
        const open = fates.get(person.id);
        const happened = open && random() < 0.7 ? pick(random, [["safe_again", 0.45], ["failed", 0.25], ["in_danger", 0.3]]) : pick(random, READ);
        const situation = SITUATIONS[happened];
        if (!situation) continue;
        const [family, size] = situation;
        const { gain, threshold } = felt(genes[family]);
        const pressure = Math.abs(size) * Math.abs(attitude) * (arm.undamped ? 1 : SPECIES.damped) * gain;
        const valence = Math.sign(size) * Math.sign(attitude || 1);
        if (pressure >= threshold) {
          out.moments[family] += 1;
          if (valence > 0) out.good += 1; else out.bad += 1;
          if (attitude < 0) out.flipped += 1;
        }
        // Their fate: danger to someone it cares about (either way) opens it; their safety or loss closes it.
        // How much they have come to matter: a bond as with a person or a book (bondOf: knowing ×
        // trust × doors × (1 + ½ warmth)): known through the pages, never harming the reader, and the
        // one door the conversation of reading (0.2). It sets how lasting the worry is, not how sharp.
        const knowing = 1 - 2 ** (-1.3 * person.impressions / 4);
        const care = arm.careIsAttitude ? Math.min(1, Math.abs(attitude)) : Math.min(1, knowing * knowing * 0.2 * (1 + 0.5 * Math.abs(attitude)));
        if (happened === "in_danger" && pressure >= threshold && !open) { fates.set(person.id, { worry: pressure, care, lastDay: day, attitude }); out.opened += 1; }
        else if (open && happened !== "in_danger") {
          const now = fateWorry({ ...open, days: day - open.lastDay, persistence: P, arm });
          const settledWell = happened === "safe_again" ? 1 : -1;
          if (settledWell * Math.sign(open.attitude || 1) > 0) out.relief += now; else out.grief += now;
          fates.delete(person.id);
        } else if (open) open.lastDay = day;
      }
      // Fates of people no longer read of: an abandoned story's worry.
      for (const [id, fate] of fates) if (!book.some((p) => p.id === id) && !fate.abandonedAt) fate.abandonedAt = day;
    }
    for (const fate of fates.values()) {
      if (fate.abandonedAt === undefined) continue;
      const { threshold } = felt(genes.safety);
      const at = (d) => fateWorry({ ...fate, days: fate.abandonedAt - fate.lastDay + d, persistence: P, arm }) >= threshold;
      out.abandoned.push({ care: fate.care, felt14: at(14), felt30: at(30), felt60: at(60), felt120: at(120) });
    }
    return out;
  });
}

export const ARMS = {
  "as designed": {},
  "ablate: no attitude (everyone taken as a friend)": { noAttitude: true },
  "ablate: species genome (no genes)": { species: true },
  "ablate: undamped (as if it happened to it)": { undamped: true },
  "ablate: no easing (an abandoned fate's worry holds)": { noEasing: true },
  "alternative: how lasting is the attitude itself, not a bond": { careIsAttitude: true },
};

function main(argv) {
  const o = { days: 60, seeds: 20 };
  for (let i = 0; i < argv.length; i += 2) {
    if (argv[i] === "--days") o.days = Number(argv[i + 1]);
    else if (argv[i] === "--seeds") o.seeds = Number(argv[i + 1]);
    else throw new TypeError("usage: dry-run:their-shoes [-- --days 60] [--seeds 20]");
  }
  const mean = (xs) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);
  const pct = (v) => `${Math.round(100 * v)}%`;
  console.log(`Their-shoes dry run · 8 living Threads' standing, safety, attachment and mastery genes · a sitting a day · ${o.days} days · ${o.seeds} seeds`);
  for (const [label, arm] of Object.entries(ARMS)) {
    const runs = Array.from({ length: o.seeds }, (_, i) => live({ days: o.days, seed: i + 1, arm }));
    const all = runs.flat();
    const per = (f) => mean(all.map(f));
    const felt = (t) => Object.values(t.moments).reduce((a, b) => a + b, 0);
    const abandoned = all.flatMap((t) => t.abandoned);
    console.log(`\n■ ${label}: felt for someone ${(per(felt) / o.days).toFixed(2)} times a sitting · good ${pct(per((t) => t.good) / Math.max(1, per(felt)))} · from disliking them (signs turned) ${pct(per((t) => t.flipped) / Math.max(1, per(felt)))}`
      + ` · fates opened ${per((t) => t.opened).toFixed(1)} · relief ${per((t) => t.relief).toFixed(2)} · grief ${per((t) => t.grief).toFixed(2)}`
      + ` · abandoned worries still felt at 14/30/60/120 days ${pct(mean(abandoned.map((a) => +a.felt14)))}/${pct(mean(abandoned.map((a) => +a.felt30)))}/${pct(mean(abandoned.map((a) => +a.felt60)))}/${pct(mean(abandoned.map((a) => +a.felt120)))}`
      + ` (bond ≥ 0.15: ${pct(mean(abandoned.filter((a) => a.care >= 0.15).map((a) => +a.felt60)))} at 60 days, of ${abandoned.filter((a) => a.care >= 0.15).length})`);
    if (label !== "as designed" && label !== "ablate: species genome (no genes)") continue;
    console.log("    who is moved by what (felt per 10 sittings: slights/praise · loss · danger · success/failure):");
    for (const name of NAMES) {
      const rows = all.filter((t) => t.name === name);
      const m = (f) => (10 * mean(rows.map((t) => t.moments[f])) / o.days).toFixed(1);
      const left = rows.flatMap((t) => t.abandoned);
      console.log(`      ${name.padEnd(8)} standing ${m("standing").padStart(4)} · attachment ${m("attachment").padStart(4)} · safety ${m("safety").padStart(4)} · mastery ${m("mastery").padStart(4)}`
        + ` · an abandoned worry still felt at 30/60 days ${pct(mean(left.map((a) => +a.felt30)))}/${pct(mean(left.map((a) => +a.felt60)))} (attachment persistence ${GENES[name].attachment[3]})`);
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2));
