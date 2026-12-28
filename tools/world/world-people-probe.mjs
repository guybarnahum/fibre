// Role in Fibre: the P2 and W1 gates read back from one rehearsal ($0, no
// model calls): how often the World's people come into a Thread's life, with
// repeats; what of it the Thread felt (regard it read itself); whether home
// time is kept as time together; what news of the city, the country and the
// world reached it and whether real reports kept their attribution; and that
// no World ids leaked into anything a Thread reads. Aggregates only: no
// Thread's words are printed (Thread-private evidence stays in .fibre/).
//
//   node tools/world/world-people-probe.mjs --run <.fibre/fast-forward/<run> dir>
import { copyFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";

const LEAK = /person_(?:hh|pl)_|world_person:/u;
const tableExists = (db, name) => db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(name) !== undefined;

export function probeWorldPeople(db, { since }) {
  const stories = db.prepare(`SELECT t.thread_id, r.occurred_at, r.story_json FROM thread_encounter_story_timeline t
    JOIN encounter_story_records r ON r.encounter_id=t.encounter_ref WHERE t.occurred_at>=?`).all(since);
  const perThread = new Map();
  const of = (threadId) => {
    if (!perThread.has(threadId)) perThread.set(threadId, { occasions: 0, featured: 0, stretches: 0, stretchesWithHousehold: 0, byDay: new Map(), leaks: 0, talks: 0, turns: 0 });
    return perThread.get(threadId);
  };
  for (const row of stories) {
    const t = of(row.thread_id);
    const story = JSON.parse(row.story_json);
    const spoken = (story.beats ?? []).filter((beat) => beat.kind === "utterance" && beat.actorThreadId === row.thread_id).length;
    if (spoken > 0 && (story.beats ?? []).some((beat) => (beat.featuring ?? []).length > 0)) { t.talks += 1; t.turns += spoken; }
    for (const beat of story.beats ?? []) {
      if (LEAK.test(String(beat.text ?? "")) || LEAK.test(String(beat.spokenText ?? ""))) t.leaks += 1;
      if (beat.kind === "occurrence" && (beat.actorThreadId ?? null) === null) {
        t.occasions += 1;
        if ((beat.featuring ?? []).length > 0) {
          t.featured += 1;
          const day = row.occurred_at.slice(0, 10);
          for (const ref of beat.featuring) {
            const days = t.byDay.get(ref) ?? new Set();
            days.add(day);
            t.byDay.set(ref, days);
          }
        }
      }
      if (beat.kind === "stretch") {
        t.stretches += 1;
        if ((beat.featuring ?? []).length > 0) t.stretchesWithHousehold += 1;
      }
    }
  }
  const experiences = tableExists(db, "thread_encounter_experiences")
    ? db.prepare("SELECT thread_id, experience_text FROM thread_encounter_experiences WHERE occurred_at>=?").all(since) : [];
  for (const row of experiences) if (LEAK.test(String(row.experience_text ?? ""))) of(row.thread_id).leaks += 1;
  const regard = tableExists(db, "thread_happenings") ? db.prepare(`SELECT thread_id, happened, by_ref FROM thread_happenings
    WHERE reading='regard' AND at>=? AND (party LIKE 'world_person:%' OR party LIKE 'person_hh_%' OR party LIKE 'person_pl_%')`).all(since) : [];
  const heard = tableExists(db, "thread_heard_news") ? db.prepare(`SELECT thread_id, scope, is_real, attribution FROM thread_heard_news
    WHERE heard_at>=?`).all(since) : [];
  return { perThread, regard, heard };
}

function main(argv) {
  const i = argv.indexOf("--run");
  if (i < 0) throw new Error("usage: world-people-probe --run <fast-forward run dir>");
  const dir = mkdtempSync(join(tmpdir(), "fibre-people-probe-"));
  const copy = join(dir, "world.sqlite");
  copyFileSync(join(resolve(argv[i + 1]), "world.sqlite"), copy);
  const db = new DatabaseSync(copy, { readOnly: true });
  try {
    const since = db.prepare("SELECT min(occurred_at) AS at FROM thread_encounter_story_timeline WHERE occurred_at>='2026-12-22'").get()?.at ?? "2026-12-22";
    const { perThread, regard, heard } = probeWorldPeople(db, { since });
    let total = { occasions: 0, featured: 0, repeatsNextDay: 0, people: 0, stretches: 0, withHousehold: 0, leaks: 0, talks: 0, turns: 0 };
    for (const [threadId, t] of perThread) {
      let repeats = 0;
      for (const days of t.byDay.values()) {
        const sorted = [...days].sort();
        for (let k = 1; k < sorted.length; k += 1) if (Date.parse(sorted[k]) - Date.parse(sorted[k - 1]) === 86_400_000) repeats += 1;
      }
      const felt = regard.filter((r) => r.thread_id === threadId).length;
      console.log(`${threadId.slice(0, 12)}: occasions ${t.occasions}, from World people ${t.featured} (${t.byDay.size} people, next-day repeats ${repeats}), felt ${felt}, talks ${t.talks} (${t.turns} turns), home stretches ${t.stretchesWithHousehold}/${t.stretches} with household, leaks ${t.leaks}`);
      total = { occasions: total.occasions + t.occasions, featured: total.featured + t.featured, repeatsNextDay: total.repeatsNextDay + repeats,
        people: total.people + t.byDay.size, stretches: total.stretches + t.stretches, withHousehold: total.withHousehold + t.stretchesWithHousehold, leaks: total.leaks + t.leaks,
        talks: total.talks + t.talks, turns: total.turns + t.turns };
    }
    const acts = {};
    for (const r of regard) acts[`${r.happened}${r.by_ref === "self" ? " (by me)" : ""}`] = (acts[`${r.happened}${r.by_ref === "self" ? " (by me)" : ""}`] ?? 0) + 1;
    const scopes = {};
    for (const h of heard) scopes[h.scope ?? "city"] = (scopes[h.scope ?? "city"] ?? 0) + 1;
    const real = heard.filter((h) => h.is_real === 1);
    console.log(`all: ${total.featured}/${total.occasions} occasions came from World people (${total.people} person-Thread pairs, ${total.repeatsNextDay} next-day repeats); felt ${regard.length} ${JSON.stringify(acts)}`);
    console.log(`talks with World people: ${total.talks} (${total.turns} Thread turns)`);
    console.log(`home: ${total.withHousehold}/${total.stretches} day-lived stretches with household present`);
    console.log(`news heard: ${JSON.stringify(scopes)}; real ${real.length}, of them attributed ${real.filter((h) => h.attribution).length}`);
    console.log(`leaks of World ids into what Threads read: ${total.leaks}`);
  } finally {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
}

if (process.argv[1] && import.meta.url === new URL(`file://${resolve(process.argv[1])}`).href) {
  try { main(process.argv.slice(2)); } catch (error) { console.error(error.message); process.exitCode = 1; }
}
