// Role in Fibre: what others told a Thread about their own lives, for
// LivedExperienceStore (told-of-life-schema.mjs): record what was told, list
// it for the next meeting, and count it for the Body's curiosity. Private to
// the listener; re-genesis epochs clamp reads without deleting.
import { assertId, assertIsoTimestamp, assertNonEmpty, canonicalJson, sha256 } from "./persistence-common.mjs";
import { threadLifeEpoch, worldTableExists } from "./world-state-storage.mjs";

const WHAT_MAX = 240;
const plain = (text) => String(text ?? "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

export function createToldOfLifeStoreMethods(database) {
  const ready = () => worldTableExists(database, "thread_told_of_life");
  return {
    // One thing a person told this Thread about their own life; the same
    // thing told again is one record.
    recordToldOfLife({ threadId, personRef, what, at, sourceRef, recordedAt = at }) {
      assertId("told-of-life threadId", threadId);
      assertNonEmpty("told-of-life personRef", personRef);
      assertNonEmpty("told-of-life what", what);
      assertNonEmpty("told-of-life sourceRef", sourceRef);
      assertIsoTimestamp("told-of-life at", at);
      assertIsoTimestamp("told-of-life recordedAt", recordedAt);
      if (personRef === threadId) throw new TypeError("a Thread is not told its own life by itself");
      const text = what.trim().slice(0, WHAT_MAX);
      const toldId = `told_${sha256(canonicalJson({ personRef, what: plain(text) })).slice(0, 24)}`;
      const inserted = database.prepare(`
        INSERT INTO thread_told_of_life(thread_id,person_ref,told_id,at,what,source_ref,recorded_at)
        VALUES (?,?,?,?,?,?,?) ON CONFLICT DO NOTHING
      `).run(threadId, personRef.trim(), toldId, at, text, sourceRef.trim().slice(0, 180), recordedAt).changes === 1;
      return Object.freeze({ toldId, inserted });
    },

    // What this person has told it of their life, newest first.
    listToldOfLife(threadId, personRef, { before = null, limit = 3 } = {}) {
      assertId("told-of-life threadId", threadId);
      if (before !== null) assertIsoTimestamp("told-of-life before", before);
      if (!ready()) return Object.freeze([]);
      const epoch = threadLifeEpoch(database, threadId) ?? "";
      return Object.freeze(database.prepare(`
        SELECT what, at FROM thread_told_of_life
        WHERE thread_id=? AND person_ref=? AND recorded_at>=? AND (? IS NULL OR at<?)
        ORDER BY at DESC, told_id LIMIT ?
      `).all(threadId, personRef, epoch, before, before, Math.max(1, Math.min(20, limit)))
        .map((row) => Object.freeze({ what: row.what, at: row.at })));
    },

    // How many things this person has told it of their life.
    countToldOfLife(threadId, personRef, { before = null } = {}) {
      if (!ready()) return 0;
      const epoch = threadLifeEpoch(database, threadId) ?? "";
      return database.prepare(`
        SELECT count(*) n FROM thread_told_of_life WHERE thread_id=? AND person_ref=? AND recorded_at>=? AND (? IS NULL OR at<?)
      `).get(threadId, personRef, epoch, before, before).n;
    },

    // Active told-of-life summary across all counterparties for this listener
    // (epoch-clamped on recorded_at; used by re-genesis inspection and verify).
    inspectActiveToldOfLife(threadId) {
      assertId("told-of-life threadId", threadId);
      if (!ready()) return Object.freeze({ count: 0, latestRecordedAt: null });
      const epoch = threadLifeEpoch(database, threadId) ?? "";
      const row = database.prepare(`
        SELECT count(*) AS n, max(recorded_at) AS latest_recorded_at
        FROM thread_told_of_life
        WHERE thread_id=? AND recorded_at>=?
      `).get(threadId, epoch);
      return Object.freeze({
        count: row?.n ?? 0,
        latestRecordedAt: row?.latest_recorded_at ?? null,
      });
    },
  };
}
