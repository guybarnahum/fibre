// Role in Fibre: Place marks persistence for LivedExperienceStore (ADR-0051):
// the lasting traces happenings leave at a place, for whoever comes next, and
// when anyone was last seen there. Append-only; a mark fades by its own
// lasting, read at the moment, never by a write.
import { assertIsoTimestamp, assertNonEmpty, canonicalJson, sha256 } from "./persistence-common.mjs";
import { MARK_LASTS, MARKS_SHOWN } from "./place-marks.mjs";
import { worldTableExists } from "./world-state-storage.mjs";

const LONGEST_MS = Math.max(...Object.values(MARK_LASTS));

export function createPlaceMarksStoreMethods(database) {
  return {
    recordPlaceMark({ placeRef, mark, lasts, leftAt, sourceRef }) {
      assertNonEmpty("place mark place", placeRef);
      assertNonEmpty("place mark", mark);
      if (!MARK_LASTS[lasts]) throw new TypeError("a place mark lasts hours, days or weeks");
      assertIsoTimestamp("place mark left at", leftAt);
      assertNonEmpty("place mark source", sourceRef);
      const text = mark.trim().slice(0, 200);
      const markId = `mark_${sha256(canonicalJson([placeRef, text, lasts, leftAt, sourceRef])).slice(0, 40)}`;
      database.prepare(`INSERT INTO world_place_marks(mark_id,place_ref,mark,lasts,left_at,source_ref)
        VALUES (?,?,?,?,?,?) ON CONFLICT(mark_id) DO NOTHING`).run(markId, placeRef, text, lasts, leftAt, sourceRef);
      return Object.freeze({ markId, placeRef, mark: text, lasts, leftAt, sourceRef });
    },

    // Marks left here that could still be standing at `at` (the caller reads
    // which have faded), newest first.
    listPlaceMarks(placeRef, { at }) {
      assertNonEmpty("place marks place", placeRef);
      assertIsoTimestamp("place marks at", at);
      if (!worldTableExists(database, "world_place_marks")) return Object.freeze([]);
      return Object.freeze(database.prepare(`SELECT mark_id,place_ref,mark,lasts,left_at,source_ref FROM world_place_marks
        WHERE place_ref=? AND left_at<=? AND left_at>? ORDER BY left_at DESC,mark_id LIMIT ?`)
        .all(placeRef, at, new Date(Date.parse(at) - LONGEST_MS).toISOString(), MARKS_SHOWN * 4)
        .map((row) => Object.freeze({ markId: row.mark_id, placeRef: row.place_ref, mark: row.mark, lasts: row.lasts,
          leftAt: row.left_at, sourceRef: row.source_ref })));
    },

    // When anyone was last seen at this place before now: the World's last
    // occasion there (its ambience is kept for everyone present).
    placeLastSeenAt(placeRef, { before }) {
      assertNonEmpty("place last seen place", placeRef);
      assertIsoTimestamp("place last seen before", before);
      if (!worldTableExists(database, "world_ambience_records")) return null;
      return database.prepare("SELECT MAX(at) AS at FROM world_ambience_records WHERE place_ref=? AND at<?")
        .get(placeRef, before)?.at ?? null;
    },
  };
}
