// Dry run: one Body path for everything lived (ADR-0052, P1).
//
// Guy, Dec 18: "Encounters should be all processed the same(!) A live-meeting,
// a book, a memory, etc all should go through the Body the same way." An
// animal brain perceives, appraises what happened (to whom, by whom), feels
// it through inherited dispositions and regulates. One appraisal, one feeling
// path; the senses differ only in vividness.
//
// This run prototypes the one vocabulary (HAPPENINGS) and the one feeling
// function (feltFrom) before they land in core (P2), and asks:
//   A. Vocabulary: what the six tables that map happenings to the Body today
//      hold, where they overlap and where a word is felt only one way.
//   B. Channels: does the same happening, through any channel, reach the same
//      family through the real regulation core, scaled only by vividness, with
//      the Threads' genes ranking them the same way?
//   C. Attitude: who is felt for. A stranger, an acquaintance, a friend, a
//      disliked one, in danger before the Thread.
//   D. Pushed: the meeting words that have no consumer today (pressed after
//      no, threatened, guilted), felt through the inherited provocation and
//      remorse loci that nothing feeds yet.
//   E. Ablations: no genes, no their shoes, no vividness.
//
// No model calls. The prototype preserves every number today's tables hold;
// the proposed words and vividness are marked as proposals.
//
//   npm run dry-run:one-body [-- --snapshot <world.sqlite> --lived-since … --city …] [--json]
import { pathToFileURL } from "node:url";
import { evaluateIntrinsicRegulation, inheritedFelt } from "#core/src/intrinsic-regulation.mjs";
import { DEFAULT_ORGANISM_POLICY } from "#core/src/organism-policy.mjs";
import { URGE_FAMILIES } from "#core/src/inherited-urges.mjs";
import { saturate } from "#core/src/body-level.mjs";
import { HAPPENED } from "#services/world-kernel/src/vicarious.mjs";
import { STRUCK_TONE } from "#services/world-kernel/src/encounters.mjs";
import { REGARD_ACTS } from "#services/world-kernel/src/perceived-regard.mjs";
import {
  BEARS_ON, FELT_WITH, LIFT, PUBLIC_ACTS, SAFE_ACTS, SEVERITY, SPECIES_WEIGHTS, VALUED_BY,
} from "#services/world-kernel/src/social-body.mjs";
import { MEMORY_JOY, STING } from "#services/world-kernel/src/lived-now-regulation.mjs";
import { loadDryRunCohort, locusAxis, locusOrientation, projectionFor, spearmanRho } from "./cohort.mjs";

// ---- The prototype vocabulary (moves to core/src/happening.mjs at P2) ----

// Trust kinds derived from a perceived act (a slight), not words of their own.
const DERIVED_TRUST = new Set(["slighted", "slighted_publicly"]);
// Time together is exposure (ADR-0052 §Consequences), not an appraised happening.
const EXPOSURE = new Set(["contact"]);

// What the meeting needs that no table holds (proposed; each must earn its place).
export const PROPOSED = Object.freeze({
  pressed_after_no: Object.freeze({ self: { provocation: 0.5 }, trust: { harm: 1 } }),
  threatened: Object.freeze({ other: ["safety_threat", -0.7], self: { provocation: 0.8 }, trust: { harm: 2 } }),
  guilted: Object.freeze({ self: { remorse: 0.4, provocation: 0.3 } }),
  flattered: Object.freeze({ self: { valued: 0.15 } }),
  harmed: Object.freeze({ other: ["safety_threat", -0.8], trust: { harm: 2 } }),
  held_close: Object.freeze({ other: ["attachment_proximity", 0.6], self: { valued: 0.3 } }),
});
// Words that exist today and are felt only for itself, now also for another
// (Gemini, Dec 18: no let_down/kept_faith synonyms of broken/kept).
export const OTHER_ADDED = Object.freeze({ broken: Object.freeze(["trust", -0.5]), kept: Object.freeze(["trust", 0.4]) });

// One entry per word: every consumer it reaches today, copied, never resized.
export function prototypeHappenings() {
  const words = new Set([
    ...Object.keys(HAPPENED), ...REGARD_ACTS,
    ...Object.keys(SPECIES_WEIGHTS).filter((kind) => !DERIVED_TRUST.has(kind) && !EXPOSURE.has(kind)),
  ]);
  const entries = {};
  for (const word of [...words].sort()) {
    const regard = REGARD_ACTS.includes(word);
    entries[word] = Object.freeze({
      word,
      other: HAPPENED[word] ? Object.freeze([...HAPPENED[word]]) : OTHER_ADDED[word] ?? null,
      ...(OTHER_ADDED[word] ? { otherProposed: true } : {}),
      self: regard ? Object.freeze({
        lift: LIFT[word] ?? 0,
        bearsOn: BEARS_ON[word] ?? null,
        public: PUBLIC_ACTS.includes(word),
        valued: VALUED_BY[word] ?? 0,
        sting: STING[word] ?? null,
      }) : null,
      trust: SEVERITY[word] !== undefined ? Object.freeze({ harm: SEVERITY[word] })
        : SAFE_ACTS.includes(word) ? Object.freeze({ safe: SPECIES_WEIGHTS[word] }) : null,
      proposed: false,
    });
  }
  for (const [word, entry] of Object.entries(PROPOSED)) {
    if (entries[word]) throw new TypeError(`proposed word ${word} already exists`);
    entries[word] = Object.freeze({ word, other: entry.other ?? null, self: entry.self ?? null, trust: entry.trust ?? null, proposed: true });
  }
  return Object.freeze(entries);
}

// Vividness by channel (decided Dec 18: an easing of the their-shoes
// damping, like close to home, never a scale on size, so nothing clamps and
// nothing is felt past first-person strength). 0 is reading and hearsay, as
// today (P3 keeps them equal); toward 1 is as near as its own; below 0 is
// fainter than reading. The values are proposals for P5, to be tuned.
export const VIVIDNESS = Object.freeze({
  read: 0, told_about: 0,
  met: 0.5, witnessed: 0.5, seen: 0.3, watched: 0.3, messaged: 0.2,
  recalled: -0.5,
});
const RECALL_HALF_LIFE_DAYS = 30;
export function vividness(channel, ageDays = 0) {
  const base = VIVIDNESS[channel];
  if (base === undefined) throw new TypeError(`unknown channel ${channel}`);
  return channel === "recalled" ? -1 + (1 + base) * 2 ** (-ageDays / RECALL_HALF_LIFE_DAYS) : base;
}

// Who is felt for (decided by Guy, Dec 18):
// - empathy floor: harm, danger, loss or betrayal to anyone is felt at least
//   as for someone met in passing (0.3), however little it is known;
// - dislike turns the feeling into satisfaction at once only for standing
//   and success (a rival humiliated, failing);
// - for harm, danger, loss or betrayal, dislike first cools the feeling from
//   the floor to nothing at the Thread's own enmity turn point, and only past
//   it does the sign turn, as much as it is past it: mild annoyance never
//   becomes satisfaction, earned enmity can.
export const EMPATHY_FLOOR = 0.3;
const TURNS_WITH_DISLIKE = new Set(["standing", "mastery_itch"]);
export const TURN_AT = Object.freeze({ neutral: -0.55, range: 0.25, min: -0.8, max: -0.3 });
const HARSHNESS = Object.freeze({ confront: 1, deflect: 0, withdraw: 0, appease: -1 });
// The enmity turn point from genes the Thread already has (no new family): a
// Body whose provocation leans to confront, and strongly, turns sooner; one
// that leans to appease turns late. Neutral genes give the species' −0.55.
export function turnAtFor(member, { neutral = false } = {}) {
  if (neutral) return TURN_AT.neutral;
  const harsh = 0.5 * (HARSHNESS[locusOrientation(member, "provocation")] ?? 0) + 0.5 * locusAxis(member, "provocation", "gain");
  return Math.max(TURN_AT.min, Math.min(TURN_AT.max, TURN_AT.neutral + TURN_AT.range * harsh));
}
export function attitudeFor(family, attitude, { decided = true, turnAt = TURN_AT.neutral } = {}) {
  if (!decided || TURNS_WITH_DISLIKE.has(family)) return attitude;
  if (attitude >= 0) return Math.max(attitude, EMPATHY_FLOOR);
  if (attitude >= turnAt) return EMPATHY_FLOOR * (1 - attitude / turnAt);
  return attitude - turnAt;
}

// The feeling function for a happening to another (their shoes), as the
// regulation core's `others` percept: the same shape books feed today. The
// core's damping is 1/2 + 1/2 closeToHome; a vivid channel eases it the same
// way, and a faint one lessens the size by the same factor (equal in the
// core's math, which is linear in both).
export function feltForOther(entry, { channel, attitude, ageDays = 0, scaled = true, decided = false, turnAt = TURN_AT.neutral }) {
  if (entry.other === null) return null;
  const [family, size] = entry.other;
  const ease = scaled ? vividness(channel, ageDays) : 0;
  return { otherRef: `proto:${entry.word}`, family, size: ease < 0 ? size * (1 + ease) : size,
    attitude: attitudeFor(family, attitude, { decided, turnAt }), situation: entry.word, open: false,
    ...(ease > 0 ? { closeToHome: ease } : {}), evidenceRefs: [`proto:${channel}`] };
}

// ---- Measures ----

const FAMILIES = URGE_FAMILIES.map((family) => family.family);
const AT = "2026-12-01T10:00:00.000Z";

function coreOthers(member, others, { neutral = false } = {}) {
  const frame = evaluateIntrinsicRegulation({
    perceptFrame: { asOf: AT, evidenceRefs: ["dry-run:one-body"], others },
    urgeProjection: projectionFor(member, FAMILIES, { neutral }), organismPolicy: DEFAULT_ORGANISM_POLICY,
  });
  return frame.drives.filter((drive) => drive.vicarious);
}

// Whether the core feels this family for others today (P2 widens it if needed).
const coreAccepts = (family, member) => {
  try { coreOthers(member, [{ otherRef: "proto:probe", family, size: -0.5, attitude: 0.5, situation: "probe", open: false, evidenceRefs: ["proto"] }]); return true; }
  catch { return false; }
};

const mean = (xs) => (xs.length === 0 ? 0 : xs.reduce((a, b) => a + b, 0) / xs.length);
const sd = (xs) => { const m = mean(xs); return Math.sqrt(mean(xs.map((x) => (x - m) ** 2))); };
const pct = (x) => `${Math.round(100 * x)}%`;
const r3 = (x) => Math.round(x * 1000) / 1000;

export function vocabularyAudit(entries = prototypeHappenings()) {
  const list = Object.values(entries);
  const today = list.filter((entry) => !entry.proposed);
  const shared = today.filter((entry) => entry.other !== null && entry.self !== null)
    .map((entry) => ({ word: entry.word, otherSize: entry.other[1], selfLift: entry.self.lift }));
  return {
    tables: { happened: Object.keys(HAPPENED).length, regardActs: REGARD_ACTS.length,
      trustKinds: Object.keys(SPECIES_WEIGHTS).length, struckTone: Object.keys(STRUCK_TONE).length,
      feltWith: Object.keys(FELT_WITH).length, sting: Object.keys(STING).length, memoryJoy: MEMORY_JOY },
    words: today.length,
    proposed: list.length - today.length,
    shared,
    otherOnly: today.filter((entry) => entry.other !== null && entry.self === null && entry.trust === null).map((entry) => entry.word),
    selfOnly: today.filter((entry) => entry.other === null && (entry.self !== null || entry.trust !== null)).map((entry) => entry.word),
  };
}

export function channelEquivalence(threads, entries = prototypeHappenings(), { attitude = 0.6 } = {}) {
  const withOther = Object.values(entries).filter((entry) => entry.other !== null);
  const words = withOther.filter((entry) => coreAccepts(entry.other[0], threads[0]));
  const notInCore = withOther.filter((entry) => !words.includes(entry)).map((entry) => `${entry.word} (${entry.other[0]})`);
  const channels = Object.keys(VIVIDNESS);
  const byChannel = {};
  let familyChanges = 0;
  for (const channel of channels) {
    const pressures = [];
    let felt = 0;
    const perThread = threads.map(() => 0);
    for (const entry of words) {
      threads.forEach((member, index) => {
        const [drive] = coreOthers(member, [feltForOther(entry, { channel, attitude, ageDays: 7 })]);
        if (drive.family !== entry.other[0]) familyChanges += 1;
        pressures.push(drive.pressure);
        perThread[index] += drive.felt ? drive.pressure : 0;
        if (drive.felt) felt += 1;
      });
    }
    byChannel[channel] = { vividness: r3(vividness(channel, 7)), feltShare: felt / (words.length * threads.length),
      meanPressure: r3(mean(pressures)), perThread };
  }
  const rho = spearmanRho(byChannel.read.perThread, byChannel.met.perThread);
  return { words: words.length, notInCore, familyChanges, byChannel, rankReadVsMet: r3(rho) };
}

export const ATTITUDES = Object.freeze({ stranger: STRUCK_TONE.ordinary * 0.4, acquaintance: 0.2, friend: 0.6, disliked: -0.5, enemy: -0.9 });

export function attitudeReach(threads, entries = prototypeHappenings(), { channel = "met", decided = false } = {}) {
  const result = {};
  for (const [who, attitude] of Object.entries(ATTITUDES)) {
    const row = {};
    for (const word of ["in_danger", "harmed", "humiliated_publicly", "lost_someone"]) {
      const drives = threads.map((member) => coreOthers(member, [feltForOther(entries[word], { channel, attitude, decided, turnAt: turnAtFor(member) })])[0]);
      row[word] = { feltShare: drives.filter((drive) => drive.felt).length / threads.length,
        satisfies: drives.filter((drive) => drive.felt && drive.progressError > 0).length };
    }
    result[who] = row;
  }
  return result;
}

// What a push in a meeting does to a Body whose provocation and remorse loci
// nothing feeds today: the core's own felt computation over each locus.
export function pushedInMeeting(threads, entries = prototypeHappenings(), { pushes = 3, neutral = false } = {}) {
  const result = {};
  for (const word of ["pressed_after_no", "threatened", "guilted"]) {
    const rows = threads.map((member) => {
      const out = {};
      for (const [family, size] of Object.entries(entries[word].self ?? {})) {
        if (!["provocation", "remorse"].includes(family)) continue;
        const pressure = saturate(size * pushes, 1);
        const positions = neutral ? { gain: 0, feltThreshold: 0 }
          : { gain: locusAxis(member, family, "gain"), feltThreshold: locusAxis(member, family, "feltThreshold") };
        const felt = inheritedFelt({ pressure, positions });
        out[family] = { pressing: felt.pressing, pressure: r3(felt.pressure), orientation: locusOrientation(member, family) };
      }
      return out;
    });
    const provocation = rows.map((row) => row.provocation).filter(Boolean);
    const ways = {};
    for (const item of provocation.filter((item) => item.pressing)) ways[item.orientation] = (ways[item.orientation] ?? 0) + 1;
    result[word] = { pressing: provocation.filter((item) => item.pressing).length, of: provocation.length,
      ways, spread: r3(sd(provocation.map((item) => item.pressure))),
      remorse: rows.filter((row) => row.remorse?.pressing).length };
  }
  return result;
}

export function ablations(threads, entries = prototypeHappenings()) {
  const word = entries.in_danger;
  const run = (opts) => threads.map((member) => {
    const others = opts.noShoes ? [] : [feltForOther(word, { channel: "met", attitude: 0.6, scaled: !opts.noVividness })];
    const [drive] = coreOthers(member, others, { neutral: opts.neutral });
    return drive?.felt ? drive.pressure : 0;
  });
  const asProposed = run({}), noGenes = run({ neutral: true }), noShoes = run({ noShoes: true }), noVividness = run({ noVividness: true });
  const row = (xs) => ({ felt: xs.filter((x) => x > 0).length, mean: r3(mean(xs)), spread: r3(sd(xs)) });
  return { asProposed: row(asProposed), noGenes: row(noGenes), noTheirShoes: row(noShoes), noVividness: row(noVividness) };
}

export function oneBodyDryRun({ threads }) {
  const entries = prototypeHappenings();
  return {
    threads: threads.length,
    vocabulary: vocabularyAudit(entries),
    channels: channelEquivalence(threads, entries),
    attitude: attitudeReach(threads, entries),
    attitudeDecided: attitudeReach(threads, entries, { decided: true }),
    turnAt: threads.map((member) => r3(turnAtFor(member))),
    pushedOnce: pushedInMeeting(threads, entries, { pushes: 1 }),
    pushed: pushedInMeeting(threads, entries),
    pushedNoGenes: pushedInMeeting(threads, entries, { neutral: true }),
    ablations: ablations(threads, entries),
  };
}

function print(result, source) {
  const v = result.vocabulary;
  const lines = [`One Body path dry run (ADR-0052 P1): ${result.threads} Threads (${source})`, "",
    `A. Vocabulary today: HAPPENED ${v.tables.happened}, regard acts ${v.tables.regardActs}, trust kinds ${v.tables.trustKinds}, struck tones ${v.tables.struckTone}, talk words ${v.tables.feltWith}, stings ${v.tables.sting}, memory joy ${v.tables.memoryJoy}`,
    `   One vocabulary: ${v.words} words today + ${v.proposed} proposed`,
    `   Felt both ways today (other size / self lift): ${v.shared.map((s) => `${s.word} ${s.otherSize}/${s.selfLift}`).join(", ")}`,
    `   Felt only for another: ${v.otherOnly.join(", ")}`,
    `   Felt only for itself: ${v.selfOnly.join(", ")}`, "",
    `B. Channels (a liked one, attitude 0.6; ${result.channels.words} words; family changes ${result.channels.familyChanges}; rank read vs met ρ ${result.channels.rankReadVsMet})`,
    `   Not felt for others by the core today: ${result.channels.notInCore.join(", ") || "none"}`];
  for (const [channel, row] of Object.entries(result.channels.byChannel)) {
    lines.push(`   ${channel.padEnd(10)} vividness ${String(row.vividness).padEnd(5)} felt ${pct(row.feltShare).padStart(4)}  mean pressure ${row.meanPressure}`);
  }
  lines.push("", "C. Attitude (met; felt share of Threads: in danger, harmed, humiliated, lost someone; decided = empathy floor 0.3; dislike turns standing and success at once, harm only past each Thread's enmity turn point)");
  for (const [label, data] of [["as today", result.attitude], ["decided", result.attitudeDecided]]) {
    for (const [who, row] of Object.entries(data)) {
      lines.push(`   ${label.padEnd(9)} ${who.padEnd(12)} ${Object.values(row).map((cell) => `${pct(cell.feltShare)}${cell.satisfies ? ` (${cell.satisfies} satisfied)` : ""}`).join("  ")}`);
    }
  }
  lines.push(`   enmity turn points by Thread: ${result.turnAt.join(", ")} (spread ${r3(sd(result.turnAt))})`);
  lines.push("", "D. Pushed in a meeting (provocation pressing, by inherited way; remorse pressing)");
  for (const [word, row] of Object.entries(result.pushed)) {
    const once = result.pushedOnce[word], neutral = result.pushedNoGenes[word];
    lines.push(`   ${word.padEnd(17)} once ${once.pressing}/${once.of} ${JSON.stringify(once.ways)}; three times ${row.pressing}/${row.of} ${JSON.stringify(row.ways)} spread ${row.spread} remorse ${row.remorse}  | no genes ${neutral.pressing}/${neutral.of} spread ${neutral.spread}`);
  }
  lines.push("", "E. Ablations (a friend in danger, met): felt / mean / spread");
  for (const [name, row] of Object.entries(result.ablations)) lines.push(`   ${name.padEnd(12)} ${row.felt}  ${row.mean}  ${row.spread}`);
  return lines.join("\n");
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const argv = process.argv.slice(2);
  const cohort = loadDryRunCohort({ argv, count: 8 });
  const result = oneBodyDryRun({ threads: cohort.threads });
  console.log(argv.includes("--json") ? JSON.stringify(result, null, 2) : print(result, cohort.source));
}
