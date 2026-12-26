// Role in Fibre: the days to be lived back at sleep, for LivedExperienceStore
// (day-lived-schema.mjs), and which of a day's situations already left an
// Experience (so only the stretches nothing else recorded are lived back).
import { assertId, assertIsoTimestamp } from "./persistence-common.mjs";
import { worldTableExists } from "./world-state-storage.mjs";

export function createDayLivedStoreMethods(database) {
  const ready = () => worldTableExists(database, "world_day_lived_pending");
  return {
    enqueueDayLived({ threadId, situationId, dueAt }) {
      assertId("day lived threadId", threadId);
      assertId("day lived situationId", situationId);
      assertIsoTimestamp("day lived dueAt", dueAt);
      if (!ready()) return Object.freeze({ inserted: false });
      const inserted = database.prepare(`
        INSERT INTO world_day_lived_pending(situation_id,thread_id,due_at) VALUES (?,?,?) ON CONFLICT DO NOTHING
      `).run(situationId, threadId, dueAt).changes === 1;
      return Object.freeze({ threadId, situationId, dueAt, inserted });
    },

    listDueDayLived({ at, limit = 2 }) {
      assertIsoTimestamp("day lived at", at);
      if (!ready()) return Object.freeze([]);
      return Object.freeze(database.prepare(`
        SELECT situation_id,thread_id,due_at FROM world_day_lived_pending d
        WHERE due_at<=? AND NOT EXISTS (SELECT 1 FROM thread_life_rest r WHERE r.thread_id=d.thread_id)
        ORDER BY due_at,situation_id LIMIT ?
      `).all(at, Math.max(1, Math.min(4, limit))).map((row) => Object.freeze({
        situationId: row.situation_id, threadId: row.thread_id, dueAt: row.due_at })));
    },

    nextDayLivedAt() {
      if (!ready()) return null;
      return database.prepare(`
        SELECT due_at FROM world_day_lived_pending d
        WHERE NOT EXISTS (SELECT 1 FROM thread_life_rest r WHERE r.thread_id=d.thread_id)
        ORDER BY due_at LIMIT 1
      `).get()?.due_at ?? null;
    },

    completeDayLived(situationId) {
      assertId("day lived situationId", situationId);
      if (!ready()) return false;
      return database.prepare("DELETE FROM world_day_lived_pending WHERE situation_id=?").run(situationId).changes === 1;
    },

    // The situations of this Thread, in a span, that already left an
    // Experience; read by time through the stories (never a whole history:
    // CROSS JOIN keeps SQLite starting from the day's stories, Gemini's audit).
    situationsWithExperience(threadId, { since, until }) {
      assertId("day lived threadId", threadId);
      assertIsoTimestamp("day lived since", since);
      assertIsoTimestamp("day lived until", until);
      return new Set(database.prepare(`
        SELECT DISTINCT e.situation_id FROM encounter_story_records s
        CROSS JOIN thread_encounter_experiences e ON e.thread_id=? AND e.encounter_ref=s.encounter_id
        WHERE s.occurred_at>=? AND s.occurred_at<=?
      `).all(threadId, since, until).map((row) => row.situation_id));
    },
  };
}
