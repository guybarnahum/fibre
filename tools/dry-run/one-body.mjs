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
import {
  EMPATHY_FLOOR, ENMITY_TURN, HAPPENINGS, TONES, VIVIDNESS, attitudeFor as coreAttitudeFor, vividness,
} from "#core/src/happening.mjs";
import { loadDryRunCohort, locusAxis, locusOrientation, projectionFor, spearmanRho } from "./cohort.mjs";

// ---- The one vocabulary (core/src/happening.mjs since P2) ----

export { EMPATHY_FLOOR, VIVIDNESS, vividness };
export const TURN_AT = Object.freeze({ neutral: ENMITY_TURN.species, range: ENMITY_TURN.range, min: ENMITY_TURN.min, max: ENMITY_TURN.max });
export const PROPOSED = Object.freeze(Object.fromEntries(Object.entries(HAPPENINGS).filter(([, item]) => item.proposed)));

// Core's happenings, one entry per word, as this run measures them.
export function prototypeHappenings() {
  return Object.freeze(Object.fromEntries(Object.entries(HAPPENINGS).map(([word, item]) =>
    [word, Object.freeze({ word, other: item.other, self: item.self, trust: item.trust, proposed: item.proposed === true,
      ...(item.otherProposed ? { otherProposed: true } : {}) })])));
}

// The enmity turn point from genes the Thread already has (ADR-0052 §2): a
// Body whose provocation leans to confront, and strongly, turns sooner; one
// that leans to appease turns late. In the World the regulation core sets it;
// this run reads the cohort's loci the same way.
const HARSHNESS = Object.freeze({ confront: 1, deflect: 0, withdraw: 0, appease: -1 });
export function turnAtFor(member, { neutral = false } = {}) {
  if (neutral) return TURN_AT.neutral;
  const harsh = 0.5 * (HARSHNESS[locusOrientation(member, "provocation")] ?? 0) + 0.5 * locusAxis(member, "provocation", "gain");
  return Math.max(TURN_AT.min, Math.min(TURN_AT.max, TURN_AT.neutral + TURN_AT.range * harsh));
}
// Who is felt for, as decided (core's attitudeFor), or as today (undecided).
export function attitudeFor(family, attitude, { decided = true, turnAt = TURN_AT.neutral } = {}) {
  return decided ? coreAttitudeFor(family, attitude, { turnAt }) : attitude;
}

// The regulation core's `others` percept, with the channel's vividness as the
// core reads it (an easing of the their-shoes damping).
export function feltForOther(entry, { channel, attitude, ageDays = 0, scaled = true, decided = false, turnAt = TURN_AT.neutral }) {
  if (entry.other === null) return null;
  const [family, size] = entry.other;
  return { otherRef: `proto:${entry.word}`, family, size, attitude: attitudeFor(family, attitude, { decided, turnAt }),
    situation: entry.word, vividness: scaled ? vividness(channel, ageDays) : 0, evidenceRefs: [`proto:${channel}`] };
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
    words: today.length,
    proposed: list.length - today.length,
    shared,
    otherOnly: today.filter((entry) => entry.other !== null && entry.self === null && entry.trust === null).map((entry) => entry.word),
    selfOnly: today.filter((entry) => entry.other === null && (entry.self !== null || entry.trust !== null)).map((entry) => entry.word),
    feltByNothing: today.filter((entry) => entry.other === null && entry.self === null && entry.trust === null).map((entry) => entry.word),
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

export const ATTITUDES = Object.freeze({ stranger: TONES.struck.ordinary * 0.4, acquaintance: 0.2, friend: 0.6, disliked: -0.5, enemy: -0.9 });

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
    `A. One vocabulary (core/src/happening.mjs): ${v.words} words today + ${v.proposed} proposed`,
    `   Felt both ways today (other size / self lift): ${v.shared.map((s) => `${s.word} ${s.otherSize}/${s.selfLift}`).join(", ")}`,
    `   Felt only for another: ${v.otherOnly.join(", ")}`,
    `   Felt only for itself: ${v.selfOnly.join(", ")}`,
    `   Felt by nothing: ${v.feltByNothing.join(", ") || "none"}`, "",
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
