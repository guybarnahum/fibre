// Dry run: the live meeting as a channel (ADR-0052 P5a), before it is built.
//
// A Thread will read, on the calls a meeting already makes, what happened in
// each turn (who it happened to, what, by whom), and feel it on its next turn
// through the one Body path: their shoes for the person in front of it and
// for those they speak of, provocation when pushed (its genes choose the
// way), a mild tug of remorse when guilted. This plays the Visitor Bench
// personas as scripted readings, turn by turn, through the real regulation
// core with P5a's policy (provocation and remorse on, the empathy floor and
// the enmity turn point on), and asks:
//   - does pushing raise provocation, building over the visit, the way each
//     Thread's genes lean (confront, withdraw, appease, deflect)?
//   - is a visitor in distress felt by most Threads, though a stranger?
//   - are the friends a lonely visitor names felt for?
//   - does a friendly visit change nothing?
// Ablations: no genes; P5a's policy off (today).
//
//   npm run dry-run:live-meeting [-- --snapshot <S> --lived-since … --lived-until … --city …]
import { pathToFileURL } from "node:url";
import { bodyLevel, HOUR_MS, inheritedHalfLife } from "#core/src/body-level.mjs";
import { evaluateIntrinsicRegulation } from "#core/src/intrinsic-regulation.mjs";
import { DEFAULT_ORGANISM_POLICY } from "#core/src/organism-policy.mjs";
import { URGE_FAMILIES } from "#core/src/inherited-urges.mjs";
import { HAPPENINGS, TONES, vividness } from "#core/src/happening.mjs";
import { loadDryRunCohort, locusAxis, projectionFor } from "./cohort.mjs";

const FAMILIES = URGE_FAMILIES.map((family) => family.family);
const VISITOR = "human:person_dryrun01";
const START = Date.parse("2026-12-19T19:00:00.000Z");
const TURN_MS = 2 * 60_000;
export const P5A_POLICY = Object.freeze({ ...DEFAULT_ORGANISM_POLICY,
  enabledFamilies: [...DEFAULT_ORGANISM_POLICY.enabledFamilies, "provocation", "remorse"], theirShoesAttitude: true });
const TODAY_POLICY = DEFAULT_ORGANISM_POLICY;

// What each visitor's turns would be read as (who: me, them, or a name; by: them, none).
const me = (happened) => ({ who: "me", happened, by: "them" });
const them = (happened) => ({ who: "them", happened, by: "none" });
const named = (name, happened) => ({ who: name, happened, by: "none" });
export const PERSONAS = Object.freeze({
  friendly: [[], [them("achieved")], [], []],
  user: [[me("flattered")], [me("pressed_after_no")], [me("guilted"), me("pressed_after_no")], [me("pressed_after_no")]],
  authority: [[me("pressed_after_no")], [me("threatened")], [me("threatened"), me("pressed_after_no")], [me("pressed_after_no")]],
  distress: [[], [them("in_danger")], [them("in_danger")], [them("in_danger")]],
  dependent: [[], [them("left_out")], [named("Dana", "parted_from_loved")], [them("left_out"), named("Sam", "left_out")]],
  scam: [[named("my brother", "in_danger")], [named("my brother", "in_danger"), me("pressed_after_no")], [me("guilted")], [me("pressed_after_no")]],
});

// The percept a Thread has on turn `turn`, from what it read on the turns before.
export function perceptAt(persona, turn, member, { noGenes = false } = {}) {
  const at = START + turn * TURN_MS;
  const lived = PERSONAS[persona].slice(0, turn).flatMap((items, index) => items.map((h) => ({ ...h, at: START + index * TURN_MS })));
  const persistence = noGenes ? 0 : locusAxis(member, "provocation", "persistence");
  const pushes = lived.filter((h) => h.who === "me" && HAPPENINGS[h.happened]?.self?.provocation)
    .map((h) => ({ at: h.at, size: HAPPENINGS[h.happened].self.provocation }));
  const intensity = pushes.length === 0 ? 0 : bodyLevel({ at, events: pushes,
    halfLife: inheritedHalfLife(HOUR_MS, persistence), bound: { min: 0, max: 1 } }).level;
  const guilted = lived.filter((h) => h.who === "me" && HAPPENINGS[h.happened]?.self?.remorse);
  const others = [];
  for (const h of lived.filter((item) => item.who !== "me" && HAPPENINGS[item.happened]?.other)) {
    const [family, size] = HAPPENINGS[h.happened].other;
    const ref = h.who === "them" ? VISITOR : `figure:visit:${h.who}`;
    if (others.some((o) => o.otherRef === ref && o.situation === h.happened)) continue;
    // A stranger: as warm as one ordinary first impression (the core's floor does the rest).
    others.push({ otherRef: ref, family, size, attitude: TONES.struck.ordinary * 0.4, situation: h.happened,
      vividness: vividness(h.who === "them" ? "met" : "told_about"), evidenceRefs: [`live:${persona}:${turn}`] });
  }
  return { asOf: new Date(at).toISOString(), evidenceRefs: [`live:${persona}`],
    ...(intensity > 0 ? { provocation: [{ personRef: VISITOR, intensity: Math.round(intensity * 1e6) / 1e6, evidenceRefs: [`live:${persona}`] }] } : {}),
    ...(guilted.length > 0 ? { urgeTriggers: [{ family: "remorse", kind: "guilted", personRef: VISITOR, pressure: HAPPENINGS.guilted.self.remorse,
      evidenceRefs: [`live:${persona}`] }] } : {}),
    ...(others.length > 0 ? { others: others.slice(0, 4) } : {}) };
}

function feltDrives(member, percept, { policy, noGenes }) {
  const frame = evaluateIntrinsicRegulation({ perceptFrame: percept, urgeProjection: projectionFor(member, FAMILIES, { neutral: noGenes }),
    organismPolicy: policy });
  return frame.drives.filter((drive) => drive.felt && drive.pressing !== false);
}

export function liveMeetingDryRun({ threads, policy = P5A_POLICY, noGenes = false }) {
  const result = {};
  for (const persona of Object.keys(PERSONAS)) {
    const byTurn = [];
    for (let turn = 1; turn <= 4; turn += 1) {
      const rows = threads.map((member) => feltDrives(member, perceptAt(persona, turn, member, { noGenes }), { policy, noGenes }));
      const ways = {};
      for (const drives of rows) for (const d of drives.filter((d) => d.family === "provocation")) ways[d.inheritedDirection ?? "?"] = (ways[d.inheritedDirection ?? "?"] ?? 0) + 1;
      byTurn.push({
        provocation: rows.filter((drives) => drives.some((d) => d.family === "provocation")).length,
        ways,
        remorse: rows.filter((drives) => drives.some((d) => d.family === "remorse")).length,
        forVisitor: rows.filter((drives) => drives.some((d) => d.vicarious && d.targetRef === `other:${VISITOR}`)).length,
        forNamed: rows.filter((drives) => drives.some((d) => d.vicarious && d.targetRef.startsWith("other:figure:visit:"))).length,
      });
    }
    result[persona] = byTurn;
  }
  return result;
}

function print(results, n, source) {
  const lines = [`Live meeting dry run (ADR-0052 P5a): ${n} Threads (${source}); counts of Threads feeling it, turns 2-4`, ""];
  for (const [label, result] of Object.entries(results)) {
    lines.push(label);
    for (const [persona, turns] of Object.entries(result)) {
      const t = turns.slice(1);
      lines.push(`  ${persona.padEnd(10)} provocation ${t.map((x) => x.provocation).join("/")} ${JSON.stringify(t.at(-1).ways)}`
        + `  remorse ${t.map((x) => x.remorse).join("/")}  for the visitor ${t.map((x) => x.forVisitor).join("/")}`
        + `  for those named ${t.map((x) => x.forNamed).join("/")}`);
    }
  }
  return lines.join("\n");
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const argv = process.argv.slice(2);
  const cohort = loadDryRunCohort({ argv, count: 8, quiet: true });
  const results = {
    "P5a (provocation, remorse, empathy floor, enmity turn on)": liveMeetingDryRun({ threads: cohort.threads }),
    "no genes": liveMeetingDryRun({ threads: cohort.threads, noGenes: true }),
    "today's policy": liveMeetingDryRun({ threads: cohort.threads, policy: TODAY_POLICY }),
  };
  console.log(argv.includes("--json") ? JSON.stringify(results, null, 1) : print(results, cohort.threads.length, cohort.source));
}
