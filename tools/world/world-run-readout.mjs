// What each living Thread did over a stretch of a World's time, read from the
// World's own records: the moments it lived and where, whom it met, what the
// World showed it and what it noticed, and what it wrote and kept. Counts for
// an operator comparing two rehearsals; the records themselves are the story.
import { DatabaseSync } from "node:sqlite";
import { localWorldStateStorage } from "../shared/local-world-state.mjs";
import { openLivedNowInspectionStore } from "../../services/world-kernel/src/lived-now-store.mjs";

// The urges whose differences a rehearsal of place and company should show.
const URGES = ["sensory_load", "social_contact", "social_energy"];

export function readWorldRun({ path, from, to }) {
  const db = new DatabaseSync(path, { readOnly: true });
  const lived = openLivedNowInspectionStore({ ...localWorldStateStorage(path, { driverId: "sqlite-world-readout" }), schemaReady: true });
  try {
    const living = db.prepare(`SELECT f.thread_id, t.state_json FROM current_situation_frontier f
      JOIN threads t ON t.thread_id=f.thread_id
      WHERE f.thread_id NOT IN (SELECT thread_id FROM thread_life_rest) ORDER BY f.thread_id`).all();
    const inRange = (sql) => db.prepare(sql);
    const moments = inRange(`SELECT record_json FROM current_situation_records WHERE thread_id=? AND established_at>? AND established_at<=?`);
    const stories = inRange(`SELECT s.story_json FROM thread_encounter_story_timeline t JOIN encounter_story_records s
      ON s.encounter_id=t.encounter_ref WHERE t.thread_id=? AND t.occurred_at>? AND t.occurred_at<=?`);
    const noticed = inRange(`SELECT COUNT(*) AS n FROM thread_encounter_attention WHERE thread_id=? AND outcome='noticed' AND occurred_at>? AND occurred_at<=?`);
    const journal = inRange(`SELECT COUNT(*) AS n FROM thread_encounter_journal_entries WHERE thread_id=? AND written_at>? AND written_at<=?`);
    const memories = inRange(`SELECT COUNT(DISTINCT memory_id) AS n FROM autobiographical_memory_records WHERE thread_id=? AND recorded_at>? AND recorded_at<=?`);
    const readings = inRange(`SELECT COUNT(*) AS n FROM thread_readings WHERE thread_id=? AND last_read_at>? AND last_read_at<=?`);
    // How the World's social chances came out: taken, missed because someone
    // had left, expired (a staging pass takes real time; review, Nov 28).
    const socialChances = Object.fromEntries(db.prepare(`SELECT COALESCE(outcome,'pending') AS outcome, COUNT(*) AS n
      FROM world_social_opportunities WHERE due_at>? AND due_at<=? GROUP BY 1 ORDER BY 2 DESC`).all(from, to)
      .map((row) => [row.outcome, row.n]));
    const names = new Map(db.prepare("SELECT thread_id, json_extract(state_json,'$.identity.name') AS name FROM threads").all()
      .map((row) => [row.thread_id, row.name ?? row.thread_id]));
    return { socialChances, living: living.map(({ thread_id: threadId, state_json: state }) => {
      const thread = JSON.parse(state);
      const urges = URGES.map((family) => `${family} ${(thread.genome?.urgeProjection ?? [])
        .find((item) => item.family === family)?.orientation ?? "—"}`).join(" · ");
      const situations = moments.all(threadId, from, to).map((row) => JSON.parse(row.record_json));
      const places = new Set(), home = situations.filter((situation) => {
        const ref = situation.location?.kind === "place" ? situation.location.placeRef : null;
        if (ref === null) return false;
        places.add(ref);
        return (lived.getWorldPlace(threadId, ref, { required: false })?.physicalVenue ?? null) === null;
      }).length;
      const told = stories.all(threadId, from, to).map((row) => JSON.parse(row.story_json));
      const others = told.map((story) => [...new Set((story.beats ?? []).map((beat) => beat.actorThreadId)
        .filter((id) => id !== null && id !== undefined && id !== threadId))]);
      return {
        threadId, name: names.get(threadId), urges,
        moments: situations.length, places: places.size, atHome: home,
        encounters: told.length, withOthers: others.filter((ids) => ids.length > 0).length,
        met: [...new Set(others.flat())].map((id) => String(names.get(id)).split(" ")[0]),
        happenings: told.filter((story) => (story.beats ?? []).some((beat) => beat.kind === "occurrence" && beat.actorThreadId === null)).length,
        noticed: noticed.get(threadId, from, to).n, journal: journal.get(threadId, from, to).n, memories: memories.get(threadId, from, to).n,
        readings: readings.get(threadId, from, to).n,
      };
    }) };
  } finally { lived.close?.(); db.close(); }
}
