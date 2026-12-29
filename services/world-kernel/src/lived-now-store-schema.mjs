// Role in Fibre: Schema DDL, one-time frontier/recovery migrations, cryptographic
// row/evidence verifiers, and optimistic travel-distance feasibility math for
// LivedNowStore (World Kernel).
//
// Where this sits in Fibre:
//   Layer 2 (World, Places & Lived Time). Called only by `lived-now-store.mjs`
//   during store setup (when `!schemaReady`) and when reading/verifying durable
//   Flight Plan, CurrentSituation, and place-witness rows.
//
// Key invariants (for humans & AI):
//   - `lived_now_plans` and `current_situation_records` are strictly append-only
//     (enforced by SQLite BEFORE UPDATE / BEFORE DELETE triggers).
//   - `current_situation_frontier` is the single hot read table for each Thread's
//     authoritative latest situation, maintained automatically by an AFTER INSERT
//     trigger so live ticks stay within K5 Durable Object row-read budgets.
//   - Runtime reads on already-admitted Worlds (`trusted = true` when schemaReady)
//     skip re-hashing historical rows; integrity re-verification belongs to the
//     operator audit (`world-integrity-audit.mjs`), not hot ticks.
//   - Do NOT re-add `idx_current_situations_place` (explicitly dropped to keep
//     append-only writes lean; venue co-presence uses `current_situation_frontier`).
import {
  IntegrityError,
  canonicalJson,
  sha256,
} from "./persistence-common.mjs";
import { createThreadFirstsTables } from "./thread-firsts-store.mjs";
import {
  normalizeLivedPlan,
  normalizeCurrentSituation,
} from "./lived-now.mjs";
import { normalizePlaceEpisode } from "./situated-life-domain.mjs";
import { placeEpisodeRevisionRef } from "./situated-life-evidence.mjs";
import { createLiveWorldPlaceTables } from "./live-world-place.mjs";
import { createLiveWorldGeographyTables } from "./live-world-geography.mjs";

export class LivedNowConflictError extends Error {}
export class LivedNowNotFoundError extends Error {}

// Only current parental relations may author a binding `care` Flight Plan for a
// dependent Thread; verified against the latest revision in `life_relation_records`.
export const CARE_AUTHORITY_RELATION_KINDS = new Set([
  "biological_parent",
  "adoptive_parent",
  "social_parent",
]);

// Optimistic lower bound for travel time between two coordinates, not a route
// or transport-mode prediction. Below 25 km, available evidence may be only a
// city centroid; avoid pretending that two local venues have measurable separation.
export function minimumTravelMilliseconds(from, to) {
  if (!from || !to) return 0;
  const radians = Math.PI / 180;
  const lat1 = from.lat * radians;
  const lat2 = to.lat * radians;
  const angle = 2 * Math.asin(Math.min(1, Math.sqrt(
    Math.sin((lat2 - lat1) / 2) ** 2
    + Math.cos(lat1) * Math.cos(lat2) * Math.sin((to.long - from.long) * radians / 2) ** 2,
  )));
  const km = 6371 * angle;
  if (km < 25) return 0;
  // Regional land travel or an optimistic flight including departure and
  // arrival time. No assumptions about roads, stations, or actual routes.
  const minutes = km <= 150 ? km / 120 * 60 : Math.max(75, 40 + km / 900 * 60);
  return Math.ceil(minutes * 60_000);
}

export function digest(record) {
  return `sha256:${sha256(canonicalJson(record))}`;
}

// Installs all LivedNow tables, append-only triggers, hot frontier indexes, and
// one-time historical migrations. Executed ONLY during World schema installation
// (never on hot runtime requests when `storage.schemaReady === true`).
export function createLivedNowTables(database, { installedAt = null } = {}) {
  const needsFrontier = database.prepare(`
    SELECT 1 FROM sqlite_master
    WHERE type='table' AND name='current_situation_frontier'
  `).get() === undefined;
  const needsRecoveryAdoption = database.prepare(`
    SELECT 1 FROM sqlite_master
    WHERE type='table' AND name='lived_now_recovery_adopted'
  `).get() === undefined;

  database.exec(`
    CREATE TABLE IF NOT EXISTS lived_now_plans (
      plan_id TEXT PRIMARY KEY,
      subject_thread_id TEXT NOT NULL,
      plan_kind TEXT NOT NULL CHECK (plan_kind IN ('personal','care')),
      owner_party_id TEXT NOT NULL,
      authored_at TEXT NOT NULL,
      record_json TEXT NOT NULL CHECK (json_valid(record_json)),
      record_digest TEXT NOT NULL CHECK (record_digest LIKE 'sha256:%'),
      FOREIGN KEY (subject_thread_id) REFERENCES threads(thread_id)
    ) STRICT;

    CREATE INDEX IF NOT EXISTS idx_lived_now_plans_subject_time
      ON lived_now_plans(subject_thread_id,plan_kind,authored_at,plan_id);

    CREATE TRIGGER IF NOT EXISTS lived_now_plans_no_update
      BEFORE UPDATE ON lived_now_plans
      BEGIN SELECT RAISE(ABORT,'lived_now_plans is append-only'); END;
    CREATE TRIGGER IF NOT EXISTS lived_now_plans_no_delete
      BEFORE DELETE ON lived_now_plans
      BEGIN SELECT RAISE(ABORT,'lived_now_plans is append-only'); END;

    CREATE TABLE IF NOT EXISTS current_situation_records (
      situation_id TEXT PRIMARY KEY,
      thread_id TEXT NOT NULL,
      established_at TEXT NOT NULL,
      record_json TEXT NOT NULL CHECK (json_valid(record_json)),
      record_digest TEXT NOT NULL CHECK (record_digest LIKE 'sha256:%'),
      FOREIGN KEY (thread_id) REFERENCES threads(thread_id)
    ) STRICT;

    CREATE INDEX IF NOT EXISTS idx_current_situations_thread_time
      ON current_situation_records(thread_id,established_at,situation_id);

    CREATE INDEX IF NOT EXISTS idx_current_situations_recent
      ON current_situation_records(established_at DESC);
    -- Historical queries use thread/time or global recency. Current public
    -- co-presence is indexed on current_situation_frontier, not this history.

    -- One authoritative current record per Thread; history stays immutable.
    CREATE TABLE IF NOT EXISTS current_situation_frontier (
      thread_id TEXT PRIMARY KEY,
      situation_id TEXT NOT NULL,
      established_at TEXT NOT NULL,
      record_json TEXT NOT NULL,
      record_digest TEXT NOT NULL,
      place_ref TEXT,
      wakefulness TEXT,
      FOREIGN KEY (thread_id) REFERENCES threads(thread_id),
      FOREIGN KEY (situation_id) REFERENCES current_situation_records(situation_id)
    ) STRICT;
    CREATE INDEX IF NOT EXISTS idx_current_frontier_place
      ON current_situation_frontier(place_ref,thread_id)
      WHERE place_ref IS NOT NULL;
    CREATE INDEX IF NOT EXISTS idx_current_frontier_recent
      ON current_situation_frontier(established_at DESC,situation_id DESC);
    CREATE TRIGGER IF NOT EXISTS current_situations_advance_frontier
      AFTER INSERT ON current_situation_records
      BEGIN
        INSERT INTO current_situation_frontier (
          thread_id,situation_id,established_at,record_json,record_digest,place_ref,wakefulness
        ) VALUES (
          NEW.thread_id,NEW.situation_id,NEW.established_at,NEW.record_json,NEW.record_digest,
          CASE WHEN json_extract(NEW.record_json,'$.location.kind')='place'
            THEN json_extract(NEW.record_json,'$.location.placeRef') ELSE NULL END,
          json_extract(NEW.record_json,'$.wakefulness')
        )
        ON CONFLICT(thread_id) DO UPDATE SET
          situation_id=excluded.situation_id,
          established_at=excluded.established_at,
          record_json=excluded.record_json,
          record_digest=excluded.record_digest,
          place_ref=excluded.place_ref,
          wakefulness=excluded.wakefulness
        WHERE excluded.established_at>current_situation_frontier.established_at
          OR (excluded.established_at=current_situation_frontier.established_at
            AND excluded.situation_id>current_situation_frontier.situation_id);
      END;

    CREATE TRIGGER IF NOT EXISTS current_situations_no_update
      BEFORE UPDATE ON current_situation_records
      BEGIN SELECT RAISE(ABORT,'current_situation_records is append-only'); END;
    CREATE TRIGGER IF NOT EXISTS current_situations_no_delete
      BEFORE DELETE ON current_situation_records
      BEGIN SELECT RAISE(ABORT,'current_situation_records is append-only'); END;

    CREATE TABLE IF NOT EXISTS lived_now_next_boundaries (
      thread_id TEXT PRIMARY KEY,
      situation_id TEXT NOT NULL,
      due_at TEXT,
      blocked_reason TEXT,
      failed_attempts INTEGER NOT NULL DEFAULT 0 CHECK(failed_attempts>=0),
      FOREIGN KEY (thread_id) REFERENCES threads(thread_id),
      FOREIGN KEY (situation_id) REFERENCES current_situation_records(situation_id)
    ) STRICT;

    CREATE INDEX IF NOT EXISTS idx_lived_now_next_boundaries_due
      ON lived_now_next_boundaries(due_at)
      WHERE due_at IS NOT NULL;

    -- One small operational checkpoint; the Thread's own Plan remains its clock.
    CREATE TABLE IF NOT EXISTS lived_now_continuity_audit (
      id INTEGER PRIMARY KEY CHECK(id=1),
      next_due_at TEXT NOT NULL
    ) STRICT;
  `);
  createThreadFirstsTables(database);

  // No reader addresses history by the JSON place expression: co-presence
  // reads the indexed current frontier. Remove this costly legacy index.
  database.exec("DROP INDEX IF EXISTS idx_current_situations_place");

  // One-time migration from append-only evidence, using the existing
  // (thread_id,established_at,situation_id) index. Never replay histories
  // during ordinary runtime initialization after the frontier exists.
  if (needsFrontier) {
    database.exec(`
      INSERT INTO current_situation_frontier(
        thread_id,situation_id,established_at,record_json,record_digest,place_ref,wakefulness
      )
      SELECT s.thread_id,s.situation_id,s.established_at,s.record_json,s.record_digest,
        CASE WHEN json_extract(s.record_json,'$.location.kind')='place'
          THEN json_extract(s.record_json,'$.location.placeRef') ELSE NULL END,
        json_extract(s.record_json,'$.wakefulness')
      FROM threads t JOIN current_situation_records s ON s.situation_id=(
        SELECT situation_id FROM current_situation_records
        WHERE thread_id=t.thread_id
        ORDER BY established_at DESC,situation_id DESC LIMIT 1
      )
    `);
  }

  // Adopt only historically established lives that lost their wake
  // obligations. One bounded migration; normal wakes use the due-time index.
  if (needsRecoveryAdoption) {
    database.exec(`
      CREATE TABLE lived_now_recovery_adopted (completed INTEGER PRIMARY KEY);
    `);
    const stranded = database.prepare(`
      SELECT f.thread_id,f.situation_id
      FROM current_situation_frontier f
      JOIN threads t ON t.thread_id=f.thread_id AND t.status<>'retired'
      LEFT JOIN lived_now_next_boundaries b ON b.thread_id=f.thread_id
      WHERE (b.thread_id IS NULL OR b.due_at IS NULL)
        AND EXISTS (
          SELECT 1 FROM lived_now_plans p
          WHERE p.subject_thread_id=f.thread_id AND p.plan_kind='personal'
        )
      ORDER BY f.thread_id
    `).all();
    const adopt = database.prepare(`
      INSERT INTO lived_now_next_boundaries
        (thread_id,situation_id,due_at,blocked_reason,failed_attempts)
      VALUES(?,?,?,NULL,0)
      ON CONFLICT(thread_id) DO UPDATE SET
        situation_id=excluded.situation_id,due_at=excluded.due_at
      WHERE lived_now_next_boundaries.due_at IS NULL
    `);
    const parsedInstalledAt = installedAt !== null ? Date.parse(installedAt) : Number.NaN;
    const base = Number.isFinite(parsedInstalledAt) ? parsedInstalledAt : Date.now();
    for (const [index, entry] of stranded.entries()) {
      const dueAt = new Date(base + (index + 1) * 15 * 60_000).toISOString();
      adopt.run(entry.thread_id, entry.situation_id, dueAt);
    }
    database.prepare("INSERT INTO lived_now_recovery_adopted(completed) VALUES(1)").run();
  }

  createLiveWorldPlaceTables(database);
  createLiveWorldGeographyTables(database);
}

// ---------------------------------------------------------------------------
// Row deserialization & cryptographic witness verification
// ---------------------------------------------------------------------------

export function parseJson(name, value) {
  try {
    return JSON.parse(value);
  } catch (error) {
    throw new IntegrityError(`${name} is not valid JSON: ${error.message}`);
  }
}

export function worldPlaceEvidence(ref, json, storedDigest) {
  if (json === null) return null;
  const record = parseJson(`live World place ${ref}`, json);
  if (
    record?.ref !== ref
    || canonicalJson(record) !== json
    || digest(record) !== storedDigest
  ) {
    throw new IntegrityError(`live World place ${ref} integrity mismatch`);
  }
  return Object.freeze(record);
}

export function privatePlaceEvidence(threadId, placeRef, json, storedDigest) {
  const record = parseJson(`private World place ${placeRef}`, json);
  if (record.threadId !== threadId || record.placeRef !== placeRef
    || canonicalJson(record) !== json || digest(record) !== storedDigest) {
    throw new IntegrityError(`private World place ${placeRef} failed integrity`);
  }
  return Object.freeze(record);
}

export function placeEpisodeEvidence(ref, json, recordDigest, witnessDigest) {
  if (json === null) return null;
  const record = normalizePlaceEpisode(parseJson(`place episode ${ref}`, json));
  if (
    placeEpisodeRevisionRef(record) !== ref
    || canonicalJson(record) !== json
    || recordDigest !== witnessDigest
  ) {
    throw new IntegrityError(`place episode ${ref} integrity mismatch`);
  }
  return record;
}

export function planFromRow(row, trusted = false) {
  if (trusted) return parseJson(`lived plan ${row.plan_id}`, row.record_json);
  const record = normalizeLivedPlan(parseJson(`lived plan ${row.plan_id}`, row.record_json));
  if (
    record.planId !== row.plan_id ||
    record.subjectThreadId !== row.subject_thread_id ||
    record.kind !== row.plan_kind ||
    record.owner.partyId !== row.owner_party_id ||
    record.authoredAt !== row.authored_at
  ) {
    throw new IntegrityError(`lived plan ${row.plan_id} columns do not match its record`);
  }
  if (row.record_json !== canonicalJson(record) || row.record_digest !== digest(record)) {
    throw new IntegrityError(`lived plan ${row.plan_id} integrity mismatch`);
  }
  return record;
}

export function situationFromRow(row, trusted = false) {
  if (trusted) return parseJson(`current situation ${row.situation_id}`, row.record_json);
  const record = normalizeCurrentSituation(
    parseJson(`current situation ${row.situation_id}`, row.record_json),
  );
  if (
    record.situationId !== row.situation_id ||
    record.threadId !== row.thread_id ||
    record.establishedAt !== row.established_at
  ) {
    throw new IntegrityError(`current situation ${row.situation_id} columns do not match its record`);
  }
  if (row.record_json !== canonicalJson(record) || row.record_digest !== digest(record)) {
    throw new IntegrityError(`current situation ${row.situation_id} integrity mismatch`);
  }
  return record;
}

export function physicalPlaceRefs(plan) {
  return [...new Set(plan.stops.map((stop) => stop.physicalPlaceRef))];
}

export function observedPlaceRefs(situation) {
  if (situation.location.kind === "place") return [situation.location.placeRef];
  return [situation.location.fromPlaceRef, situation.location.toPlaceRef];
}
