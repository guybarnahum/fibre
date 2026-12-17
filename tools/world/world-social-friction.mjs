// G4.1 (goal-tree scorecard), read from a rehearsal: healthy friction in live
// talk, favourites among the people a Thread seeks out, and leaving talk when
// tired. Live turns come from the run's captured `social.live-turn` requests;
// who sought whom, from the World's own encounter records. An independent
// judge reads each spoken turn against what the other had just said or done
// (`JUDGE_TASKS.friction`). Measurement only: nothing here reaches a Thread.
// Writes <run>/social-friction.json for the cockpit (world:cockpit-export).
//
//   npm run world:social-friction -- --run <dir> [--hours 48] [--judge claude-opus-5-5] [--concurrency 4]
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { createClaudeAdapter, JUDGE_TASKS } from "../model/model-judges.mjs";
import { costOf, pool } from "../model/model-recorded-requests.mjs";
import { manifestToolModels } from "../deployment/deployment-manifest.mjs";

const USAGE = "usage: world:social-friction -- --run <dir> [--hours 48] [--judge <model>] [--concurrency 4]";
const SPOKE = /^(SAY|INTRODUCE|PROPOSE|AGREE):/u;
// The Body's own words for being tired of talk, its social battery, from a
// little to worn out (interoceptive-cognition.mjs): the felt state a turn was
// taken in. Having had enough of the same ground is a different pull, toward
// something new, and is not counted here.
const TIRED = [/begun to tire you/u, /tiring you/u, /worn out by talk/u];
const TIREDNESS = ["not tired", "a little", "tiring", "worn out"];

function options(argv) {
  const o = { run: null, hours: 48, judge: manifestToolModels().judge, concurrency: 4 };
  for (let i = 0; i < argv.length; i += 2) {
    const [name, value] = [argv[i], argv[i + 1]];
    if (name === "--run") o.run = value;
    else if (name === "--hours") o.hours = Number(value);
    else if (name === "--judge") o.judge = value;
    else if (name === "--concurrency") o.concurrency = Number(value);
    else throw new TypeError(USAGE);
  }
  if (o.run === null || !(o.hours > 0) || !(o.concurrency >= 1)) throw new TypeError(USAGE);
  return o;
}

// One live turn as the Thread took it: who, toward whom, in what felt state,
// what it did, and what it said.
export function liveTurn(event) {
  const { input, output } = JSON.parse(event.capture);
  const [reading = "", regard = "", ...rest] = String(output?.text ?? "").trim().split(/\s+/u);
  const act = rest.join(" "), opportunity = input.liveInteraction?.opportunity ?? {};
  return {
    threadId: input.thread?.threadId ?? null, otherId: opportunity.sourceActorId ?? null,
    since: input.currentSituation?.since ?? null, reading, regard,
    spoke: SPOKE.test(act), said: act.replace(SPOKE, "").trim(),
    tired: TIRED.findLastIndex((words) => (input.liveInteraction?.body ?? []).some((line) => words.test(line))) + 1,
    before: opportunity.heardText ?? input.liveInteraction?.heardSoFar?.[opportunity.sourceActorId]?.text
      ?? (opportunity.actionText ? `(${opportunity.actionText})` : null),
  };
}

// Who sought whom: in each conversation the World recorded, the one who spoke
// first sought out the others. Per Thread, how many times it sought each person.
export function approachesOf(db, from, to) {
  const sought = new Map();
  for (const { story_json: json } of db.prepare(`SELECT s.story_json FROM encounter_story_records s
    WHERE s.encounter_id IN (SELECT encounter_ref FROM thread_encounter_story_timeline WHERE occurred_at>? AND occurred_at<=?)`).all(from, to)) {
    const beats = (JSON.parse(json).beats ?? []).filter((beat) => beat.kind === "utterance" && beat.actorThreadId);
    const first = beats[0]?.actorThreadId ?? null;
    if (first === null) continue;
    for (const other of new Set(beats.map((beat) => beat.actorThreadId).filter((id) => id !== first))) {
      const row = sought.get(first) ?? new Map();
      row.set(other, (row.get(other) ?? 0) + 1);
      sought.set(first, row);
    }
  }
  return sought;
}

// Favourites: a Thread that sought people out at least three times, twice as
// often toward its most-sought person as toward the rest on average.
export function favouritesOf(sought) {
  const rows = [...sought].map(([threadId, counts]) => {
    const ranked = [...counts.values()].sort((a, b) => b - a), total = ranked.reduce((a, b) => a + b, 0);
    const rest = ranked.length > 1 ? ranked.slice(1).reduce((a, b) => a + b, 0) / (ranked.length - 1) : 0;
    return { threadId, total, ratio: total < 3 ? null : rest === 0 ? Infinity : ranked[0] / rest };
  }).filter((row) => row.ratio !== null);
  return { rows, share: rows.length === 0 ? null : rows.filter((row) => row.ratio >= 2).length / rows.length };
}

async function main(argv) {
  const o = options(argv);
  const dir = resolve(o.run);
  const report = JSON.parse(await readFile(join(dir, "report.json"), "utf8"));
  const from = new Date(Math.max(Date.parse(report.from), Date.parse(report.to) - o.hours * 3_600_000)).toISOString();
  const turns = (await readFile(join(dir, "events.jsonl"), "utf8")).split("\n")
    .filter((line) => line.startsWith('{"event":"model-capture"') && line.includes('"prompt":"social.live-turn'))
    .map((line) => liveTurn(JSON.parse(line))).filter((turn) => turn.threadId && turn.since !== null && turn.since > from);
  const db = new DatabaseSync(join(dir, "world.sqlite"), { readOnly: true });
  try {
    const names = new Map(db.prepare("SELECT thread_id, json_extract(state_json,'$.identity.name') AS name FROM threads").all()
      .map((row) => [row.thread_id, String(row.name ?? row.thread_id).split(" ")[0]]));

    // Each spoken turn judged once; verdicts kept in the run, so a rerun is free.
    const cache = join(dir, "friction-judged");
    await mkdir(cache, { recursive: true });
    const judge = createClaudeAdapter({ model: o.judge, apiKey: process.env.ANTHROPIC_API_KEY });
    let cost = 0;
    const spoken = turns.filter((turn) => turn.spoke && turn.said && turn.before);
    await pool(spoken, o.concurrency, async (turn) => {
      const material = { theOtherJustSaidOrDid: turn.before, thisPersonSaid: turn.said };
      const file = join(cache, `${createHash("sha256").update(JSON.stringify({ judge: o.judge, material })).digest("hex").slice(0, 32)}.json`);
      try { turn.friction = JSON.parse(await readFile(file, "utf8")).friction; return; } catch {}
      const { system, schema } = JUDGE_TASKS.friction;
      const { output, provenance } = await judge.invoke({ systemPrompt: system, input: material, responseSchema: schema });
      cost += costOf(o.judge, provenance.usage) ?? 0;
      turn.friction = output.friction === true;
      await writeFile(file, JSON.stringify(output));
    });

    // The cockpit's shape: by the World's own encounter (the first conversation
    // of the two after the stay the turn was taken in began) and by pair.
    const conversation = db.prepare(`SELECT t.encounter_ref AS id, s.story_json FROM thread_encounter_story_timeline t
      JOIN encounter_story_records s ON s.encounter_id=t.encounter_ref
      WHERE t.thread_id=? AND t.occurred_at>=? ORDER BY t.occurred_at LIMIT 8`);
    const encounterOf = (turn) => conversation.all(turn.threadId, turn.since).find(({ story_json: json }) =>
      (JSON.parse(json).beats ?? []).some((beat) => beat.actorThreadId === turn.otherId))?.id ?? null;
    const pairs = {}, encounters = {};
    for (const turn of spoken) {
      pairs[turn.threadId] ??= {};
      const pair = pairs[turn.threadId][turn.otherId] ??= { turns: 0, friction: 0 };
      pair.turns += 1; pair.friction += turn.friction ? 1 : 0;
      const id = encounterOf(turn);
      if (id === null) continue;
      const encounter = encounters[id] ??= { turns: 0, friction: 0 };
      encounter.turns += 1; encounter.friction += turn.friction ? 1 : 0;
    }
    await writeFile(join(dir, "social-friction.json"), JSON.stringify({ from, to: report.to, judge: o.judge, encounters, pairs }, null, 2));

    const frictions = spoken.filter((turn) => turn.friction).length;
    const silentWhen = (felt) => { const all = turns.filter((turn) => felt(turn.tired));
      return { silent: all.filter((turn) => !turn.spoke).length, of: all.length }; };
    const tired = silentWhen((level) => level > 0), calm = silentWhen((level) => level === 0);
    const graded = TIREDNESS.map((name, level) => ({ name, ...silentWhen((felt) => felt === level) }));
    const rate = ({ silent, of }) => of === 0 ? null : silent / of;
    const shift = rate(tired) === null || rate(calm) === null ? null : rate(tired) - rate(calm);
    const favourites = favouritesOf(approachesOf(db, from, report.to));
    const pct = (x) => x === null ? "—" : `${Math.round(100 * x)}%`;
    console.log(`G4.1 social friction · rehearsal ${report.label} · ${from.slice(0, 16)}Z → ${report.to.slice(0, 16)}Z · judge ${o.judge} ($${cost.toFixed(2)} new)`);
    for (const [threadId, others] of Object.entries(pairs)) {
      console.log(`  ${names.get(threadId)}: ${Object.entries(others).map(([otherId, p]) => `${names.get(otherId)} ${p.friction}/${p.turns}`).join(" · ")}`);
    }
    console.log(`G4.1 friction (R): spoken turns judged friction / spoken turns = ${frictions}/${spoken.length} = ${pct(spoken.length ? frictions / spoken.length : null)}; target 5–20% (−0.35 at 0% or ≥ 40%)`);
    console.log(`G4.1 favourites (R): Threads seeking their most-sought person ≥ 2× the rest (of those who sought people ≥ 3 times) = ${pct(favourites.share)}`
      + ` (${favourites.rows.map((row) => `${names.get(row.threadId)} ${row.ratio === Infinity ? "only one" : row.ratio.toFixed(1)}×`).join(", ") || "none"}); target ≥ 75%`);
    console.log(`G4.1 leaving when tired (R): turns left silent when the Body felt tired of talk ${tired.silent}/${tired.of}`
      + ` vs otherwise ${calm.silent}/${calm.of}; shift ${shift === null ? "—" : `${shift >= 0 ? "+" : ""}${shift.toFixed(2)}`}; target ≥ +0.20`);
    console.log(`  silent by how tired of talk: ${graded.map((g) => `${g.name} ${g.silent}/${g.of}`).join(" · ")}`);
    console.log(`evidence: ${join(o.run, "social-friction.json")}`);
  } finally {
    db.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch((error) => { process.stderr.write(`World social friction: ${error?.message ?? error}\n`); process.exitCode = 1; });
}
