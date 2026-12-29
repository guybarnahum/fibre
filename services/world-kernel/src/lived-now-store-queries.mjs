// Role in Fibre: Frontier queries, historical situation lookups, venue
// co-presence discovery, current-location evidence assembly, and due
// lived-boundary wake scheduling for LivedNowStore (World Kernel).
//
// Where this sits in Fibre:
//   Layer 2 (World, Places & Lived Time). Called by `lived-now-store.mjs` so
//   `LivedNowStore` keeps a single stable facade while isolating read-path SQL
//   and wake-queue bookkeeping from Flight Plan / enactment write invariants.
//
// Key invariants (for humans & AI):
//   - Hot ticks read `current_situation_frontier` and `lived_now_next_boundaries`
//     via indexed partial lookups — never scan `current_situation_records`
//     unboundedly on live paths (enforced by `world-write-query-audit.test.mjs`).
//   - `listDueLivedBoundaries` sorts departures (`f.place_ref IS NOT NULL`)
//     BEFORE arrivals inside the SQL `LIMIT`, so a simultaneous departure is
//     never stranded behind an arrival at the same timestamp.
//   - `listCurrentVenueSituations` merges legacy per-Thread physical venue
//     bindings (`live_physical_venue_bindings`) with shared `world_public_places`
//     (`wpl_*`) and strictly excludes retired, sleeping, or life-rested Threads.
//   - `listCurrentLocationEvidence` verifies cross-Thread place-episode
//     ownership so one Thread's private address never leaks into another's view.
import {
  IntegrityError,
  assertId,
  assertIsoTimestamp,
} from "./persistence-common.mjs";
import { threadLifeEpoch, worldSchemaReady, worldTableExists } from "./world-state-storage.mjs";
import {
  genesisContextLocations,
  isModernGenesisPlace,
  isModernGenesisWorldPlace,
} from "./current-thread-location.mjs";
import {
  LivedNowConflictError,
  LivedNowNotFoundError,
  observedPlaceRefs,
  placeEpisodeEvidence,
  privatePlaceEvidence,
  situationFromRow,
  worldPlaceEvidence,
} from "./lived-now-store-schema.mjs";
import {
  foldPrivatePlaceRoot,
  isInsidePrivatePlace,
  privatePlaceMemberRefs,
} from "./place-presence.mjs";

// ---------------------------------------------------------------------------
// Due lived-boundary wake queue & daily continuity audit
// ---------------------------------------------------------------------------

export function scheduleNextLivedBoundary(database, readOnly, getCurrentSituation, { threadId, situationId, dueAt }) {
  if (readOnly) throw new LivedNowConflictError("read-only lived-now store cannot schedule");
  assertId("lived boundary threadId", threadId);
  assertId("lived boundary situationId", situationId);
  if (dueAt !== null) assertIsoTimestamp("lived boundary dueAt", dueAt);
  const current = getCurrentSituation(threadId);
  if (current?.situationId !== situationId) return { scheduled: false, stale: true };
  const prior = database.prepare(`
    SELECT situation_id,due_at FROM lived_now_next_boundaries WHERE thread_id=?
  `).get(threadId);
  if (prior?.situation_id === situationId && prior.due_at === dueAt) {
    return { scheduled: false, stale: false };
  }
  database.prepare(`
    INSERT INTO lived_now_next_boundaries(thread_id,situation_id,due_at,blocked_reason,failed_attempts)
    VALUES(?,?,?,NULL,0)
    ON CONFLICT(thread_id) DO UPDATE SET
      situation_id=excluded.situation_id,
      due_at=excluded.due_at,
      blocked_reason=NULL,
      failed_attempts=0
  `).run(threadId, situationId, dueAt);
  return { scheduled: dueAt !== null, stale: false };
}

// The daily continuity audit only repairs missing or obsolete wake debt.
// Healthy deadlines, including delayed retries, are never reconsidered.
export function repairLostLivedBoundaries(database, readOnly, { at, limit = 32 } = {}) {
  if (readOnly) throw new LivedNowConflictError("read-only lived-now store cannot repair life");
  assertIsoTimestamp("life recovery at", at);
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 64) {
    throw new TypeError("life recovery limit must be 1-64");
  }
  return database.transaction(() => {
    const lost = database.prepare(`
      SELECT f.thread_id,f.situation_id
      FROM current_situation_frontier f
      JOIN threads t ON t.thread_id=f.thread_id AND t.status<>'retired'
      LEFT JOIN lived_now_next_boundaries b ON b.thread_id=f.thread_id
      WHERE (b.thread_id IS NULL OR b.due_at IS NULL
        OR b.situation_id<>f.situation_id)
        AND NOT EXISTS (SELECT 1 FROM thread_life_rest life_rest WHERE life_rest.thread_id=f.thread_id)
        AND EXISTS (
          SELECT 1 FROM lived_now_plans p
          WHERE p.subject_thread_id=f.thread_id AND p.plan_kind='personal'
        )
      ORDER BY f.thread_id LIMIT ?
    `).all(limit + 1);
    const repair = database.prepare(`
      INSERT INTO lived_now_next_boundaries
        (thread_id,situation_id,due_at,blocked_reason,failed_attempts)
      VALUES(?,?,?,NULL,0)
      ON CONFLICT(thread_id) DO UPDATE SET
        situation_id=excluded.situation_id,
        due_at=excluded.due_at,
        blocked_reason=NULL,
        failed_attempts=0
      WHERE lived_now_next_boundaries.due_at IS NULL
        OR lived_now_next_boundaries.situation_id<>excluded.situation_id
    `);
    const repaired = [];
    for (const [index, item] of lost.slice(0, limit).entries()) {
      const dueAt = new Date(Date.parse(at) + (index + 1) * 15 * 60_000).toISOString();
      if (repair.run(item.thread_id, item.situation_id, dueAt).changes === 1) {
        repaired.push(Object.freeze({
          threadId: item.thread_id, situationId: item.situation_id, dueAt,
        }));
      }
    }
    return Object.freeze({
      repaired: Object.freeze(repaired),
      hasMore: lost.length > limit,
      nextWakeAt: repaired[0]?.dueAt ?? null,
    });
  });
}

export function continuityAuditDue(database, at) {
  assertIsoTimestamp("continuity audit at", at);
  const next = database.prepare(
    "SELECT next_due_at FROM lived_now_continuity_audit WHERE id=1",
  ).get()?.next_due_at ?? null;
  return next === null || next <= at;
}

export function recordContinuityAudit(database, readOnly, { at, hasMore = false } = {}) {
  if (readOnly) throw new LivedNowConflictError("read-only lived-now store cannot record audit");
  assertIsoTimestamp("continuity audit at", at);
  const nextDueAt = new Date(Date.parse(at) + (hasMore ? 3_600_000 : 86_400_000)).toISOString();
  database.prepare(`
    INSERT INTO lived_now_continuity_audit(id,next_due_at)
    VALUES(1,?)
    ON CONFLICT(id) DO UPDATE SET next_due_at=excluded.next_due_at
  `).run(nextDueAt);
  return nextDueAt;
}

export function nextLivedBoundaryAt(database) {
  return database.prepare(`
    SELECT b.due_at FROM lived_now_next_boundaries b
    WHERE b.due_at IS NOT NULL AND NOT EXISTS (SELECT 1 FROM thread_life_rest life_rest WHERE life_rest.thread_id=b.thread_id)
    ORDER BY b.due_at LIMIT 1
  `).get()?.due_at ?? null;
}

export function listDueLivedBoundaries(database, { at, limit = 1 }) {
  assertIsoTimestamp("due lived boundaries at", at);
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 4) {
    throw new TypeError("lived boundary limit must be 1-4");
  }
  return database.prepare(`
    SELECT b.thread_id,b.situation_id,b.due_at,b.failed_attempts
    FROM lived_now_next_boundaries b
    LEFT JOIN current_situation_frontier f ON f.thread_id=b.thread_id
    WHERE b.due_at IS NOT NULL AND b.due_at<=?
      AND NOT EXISTS (SELECT 1 FROM thread_life_rest life_rest WHERE life_rest.thread_id=b.thread_id)
    -- The limit itself must respect departure-first ordering. Sorting the
    -- returned batch alone could strand a simultaneous departure outside it.
    ORDER BY b.due_at,
      CASE WHEN f.place_ref IS NOT NULL THEN 0 ELSE 1 END,
      b.thread_id LIMIT ?
  `).all(at, limit).map((row) => Object.freeze({
    threadId: row.thread_id,
    situationId: row.situation_id,
    dueAt: row.due_at,
    failedAttempts: row.failed_attempts,
  }));
}

export function failLivedBoundary(
  database,
  readOnly,
  { threadId, situationId, dueAt, message, at = new Date().toISOString(), unavailable = false },
) {
  if (readOnly) throw new LivedNowConflictError("read-only lived-now store cannot fail");
  assertId("failed lived boundary threadId", threadId);
  assertId("failed lived boundary situationId", situationId);
  assertIsoTimestamp("failed lived boundary dueAt", dueAt);
  assertIsoTimestamp("failed lived boundary at", at);
  if (typeof message !== "string" || !message || message.length > 180) {
    throw new TypeError("failed lived boundary needs short error");
  }
  const prior = database.prepare(`
    SELECT failed_attempts FROM lived_now_next_boundaries
    WHERE thread_id=? AND situation_id=? AND due_at=?
  `).get(threadId, situationId, dueAt);
  if (prior === undefined) return { stale: true, blocked: false, attempts: 0 };
  const attempts = prior.failed_attempts + 1;
  // Keep one durable recovery deadline even after repeated failure.
  // A persistent coverage failure waits a day; transient failures back off.
  const delay = unavailable || attempts >= 4
    ? 24 * 60 * 60_000 : 60_000 * 2 ** (attempts - 1);
  const nextAt = new Date(Date.parse(at) + delay).toISOString();
  database.prepare(`
    UPDATE lived_now_next_boundaries
    SET failed_attempts=?,blocked_reason=?,due_at=?
    WHERE thread_id=? AND situation_id=? AND due_at=?
  `).run(attempts, unavailable || attempts >= 3 ? message : null, nextAt,
    threadId, situationId, dueAt);
  return { blocked: unavailable || attempts >= 3, attempts, nextDueAt: nextAt };
}

// A resting life is not advanced, perceived, or offered to others.
export function threadLifeRests(database, threadId) {
  assertId("life rest Thread", threadId);
  return database.prepare(
    "SELECT 1 FROM thread_life_rest WHERE thread_id=?",
  ).get(threadId) !== undefined;
}

export function inspectLivedBoundary(database, readOnly, requireThread, threadId) {
  requireThread(threadId);
  // An existing World may be inspected before its first post-upgrade
  // writable LivedNow session creates this optional frontier.
  if (readOnly && !worldTableExists(database, "lived_now_next_boundaries")) return null;
  const row = database.prepare(`
    SELECT situation_id,due_at,blocked_reason,failed_attempts
    FROM lived_now_next_boundaries WHERE thread_id=?
  `).get(threadId);
  return row === undefined ? null : Object.freeze({
    situationId: row.situation_id,
    dueAt: row.due_at,
    blockedReason: row.blocked_reason,
    failedAttempts: row.failed_attempts,
  });
}

export function settleLivedBoundary(database, readOnly, { threadId, situationId, dueAt, blockedReason = null }) {
  if (readOnly) throw new LivedNowConflictError("read-only lived-now store cannot settle");
  assertId("settled lived boundary threadId", threadId);
  assertId("settled lived boundary situationId", situationId);
  assertIsoTimestamp("settled lived boundary dueAt", dueAt);
  if (blockedReason !== null && (typeof blockedReason !== "string"
    || blockedReason.length === 0 || blockedReason.length > 180)) {
    throw new TypeError("lived boundary reason must be short");
  }
  return database.prepare(`
    UPDATE lived_now_next_boundaries
    SET due_at=NULL,blocked_reason=?
    WHERE thread_id=? AND situation_id=? AND due_at=?
  `).run(blockedReason, threadId, situationId, dueAt).changes === 1;
}

// ---------------------------------------------------------------------------
// Situation history, frontier snapshots, and venue co-presence queries
// ---------------------------------------------------------------------------

export function getSituation(database, situationId, { required = true } = {}) {
  assertId("situationId", situationId);
  const row = database.prepare(
    "SELECT * FROM current_situation_records WHERE situation_id=?",
  ).get(situationId);
  if (row === undefined) {
    if (!required) return null;
    throw new LivedNowNotFoundError(`current situation ${situationId} was not found`);
  }
  return situationFromRow(row, worldSchemaReady(database));
}

export function getCurrentSituation(database, requireThread, threadId) {
  requireThread(threadId);
  const row = database.prepare(`
    SELECT situation_id,thread_id,established_at,record_json,record_digest
    FROM current_situation_frontier WHERE thread_id=?
  `).get(threadId);
  return row === undefined ? null : situationFromRow(row, worldSchemaReady(database));
}

// Historical scene reads must resolve the latest situation at the
// occurrence instant, including a departure enacted at that same instant.
export function getSituationAt(database, requireThread, threadId, at) {
  requireThread(threadId);
  assertIsoTimestamp("historical situation at", at);
  const row = database.prepare(`
    SELECT situation_id,thread_id,established_at,record_json,record_digest
    FROM current_situation_records
    WHERE thread_id=? AND established_at<=?
    ORDER BY established_at DESC,situation_id DESC LIMIT 1
  `).get(threadId, at);
  return row === undefined ? null : situationFromRow(row, worldSchemaReady(database));
}

// Every enacted situation that held at some moment in [from, to].
export function listSituationsDuring(database, requireThread, threadId, from, to) {
  requireThread(threadId);
  assertIsoTimestamp("situations during from", from);
  assertIsoTimestamp("situations during to", to);
  const opening = getSituationAt(database, requireThread, threadId, from);
  const later = database.prepare(`
    SELECT situation_id,thread_id,established_at,record_json,record_digest
    FROM current_situation_records
    WHERE thread_id=? AND established_at>? AND established_at<=?
    ORDER BY established_at,situation_id LIMIT 32
  `).all(threadId, from, to).map((row) => situationFromRow(row, worldSchemaReady(database)));
  return [...(opening === null ? [] : [opening]), ...later];
}

export function getPreviousSituation(database, requireThread, threadId, before) {
  requireThread(threadId);
  assertIsoTimestamp("previous situation before", before);
  const row = database.prepare(`
    SELECT * FROM current_situation_records
    WHERE thread_id=? AND established_at<?
    ORDER BY established_at DESC,situation_id DESC LIMIT 1
  `).get(threadId, before);
  return row === undefined ? null : situationFromRow(row, worldSchemaReady(database));
}

export function listRecentSituations(database, requireThread, threadId, { limit = 8 } = {}) {
  requireThread(threadId);
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 16) {
    throw new TypeError("recent Thread situation read must be bounded");
  }
  return database.prepare(`
    SELECT situation_id,thread_id,established_at,record_json,record_digest
    FROM current_situation_records WHERE thread_id=?
    ORDER BY established_at DESC,situation_id DESC LIMIT ?
  `).all(threadId, limit).map((row) => situationFromRow(row));
}

// Epoch-clamped, bounded awake place stays in `[since, before]` for
// experience-potential estimation (E4c). Uses `idx_current_situation_thread_time`
// (`ORDER BY established_at DESC LIMIT ?`), skips `in_transit` and `asleep`,
// and collapses consecutive awake situations at the same `placeRef` into one stay.
export function listRecentPlaceStays(database, requireThread, threadId, { since, before, limit = 64 } = {}) {
  requireThread(threadId);
  assertIsoTimestamp("recent place stays since", since);
  assertIsoTimestamp("recent place stays before", before);
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 96) {
    throw new TypeError("recent place stays limit must be 1-96");
  }
  const epoch = threadLifeEpoch(database, threadId);
  const floor = epoch !== null && epoch > since ? epoch : since;
  if (floor > before) return Object.freeze([]);
  const trusted = worldSchemaReady(database);
  const desc = database.prepare(`
    SELECT situation_id,thread_id,established_at,record_json,record_digest
    FROM current_situation_records
    WHERE thread_id=? AND established_at>=? AND established_at<=?
    ORDER BY established_at DESC,situation_id DESC LIMIT ?
  `).all(threadId, floor, before, limit).map((row) => situationFromRow(row, trusted));
  const timeline = desc.reverse();
  if (timeline.length < limit && (timeline.length === 0 || timeline[0].establishedAt > floor)) {
    const opening = getSituationAt(database, requireThread, threadId, floor);
    if (opening !== null && (epoch === null || opening.establishedAt >= epoch)) {
      timeline.unshift(opening);
    }
  }
  const stays = [];
  for (let i = 0; i < timeline.length; i += 1) {
    const sit = timeline[i];
    const nextAt = i + 1 < timeline.length ? timeline[i + 1].establishedAt : before;
    const isAwakePlace = sit.phase === "at_place"
      && sit.location?.kind === "place"
      && sit.wakefulness !== "asleep";
    if (!isAwakePlace) continue;
    const startAt = sit.establishedAt < floor ? floor : sit.establishedAt;
    const endAt = nextAt > before ? before : nextAt;
    if (endAt < startAt) continue;
    const prev = stays.at(-1);
    if (prev && prev.placeRef === sit.location.placeRef && prev.endAt === startAt) {
      prev.endAt = endAt;
      prev.situationIds.push(sit.situationId);
    } else {
      stays.push({ placeRef: sit.location.placeRef, startAt, endAt, situationIds: [sit.situationId] });
    }
  }
  return Object.freeze(stays.map((stay) => Object.freeze({
    placeRef: stay.placeRef,
    startAt: stay.startAt,
    endAt: stay.endAt,
    situationIds: Object.freeze(stay.situationIds),
  })));
}

export function listCurrentSituations(database, { at, livingOnly = false, includeLifeContinuity = false } = {}) {
  if (!at) throw new TypeError("listCurrentSituations requires an at timestamp");
  assertIsoTimestamp("listCurrentSituations at", at);
  const rows = database.prepare(`
    SELECT f.situation_id,f.thread_id AS thread_id,f.established_at,f.record_json,f.record_digest
      ${includeLifeContinuity ? `,json_extract(p.record_json,'$.horizonEnd') AS life_horizon_end,
        b.situation_id AS life_boundary_situation_id,
        b.due_at AS life_due_at,b.blocked_reason AS life_blocked_reason,
        b.failed_attempts AS life_failed_attempts` : ""}
    FROM current_situation_frontier f
    JOIN threads t ON t.thread_id=f.thread_id
    ${includeLifeContinuity ? `LEFT JOIN lived_now_plans p ON p.plan_id=
        json_extract(f.record_json,'$.sourcePlanRefs[0]') AND p.plan_kind='personal'
      LEFT JOIN lived_now_next_boundaries b ON b.thread_id=f.thread_id
        AND b.situation_id=f.situation_id` : ""}
    WHERE f.established_at<=?
      ${livingOnly ? `AND t.status<>'retired' AND NOT EXISTS (SELECT 1 FROM thread_life_rest life_rest WHERE life_rest.thread_id=f.thread_id)` : ""}
    UNION ALL
    SELECT s.situation_id,s.thread_id,s.established_at,s.record_json,s.record_digest
      ${includeLifeContinuity ? `,json_extract(p.record_json,'$.horizonEnd') AS life_horizon_end,
        b.situation_id AS life_boundary_situation_id,
        b.due_at AS life_due_at,b.blocked_reason AS life_blocked_reason,
        b.failed_attempts AS life_failed_attempts` : ""}
    FROM current_situation_frontier f
    JOIN threads t ON t.thread_id=f.thread_id
    JOIN current_situation_records s ON s.situation_id=(
      SELECT prior.situation_id FROM current_situation_records prior
      WHERE prior.thread_id=f.thread_id AND prior.established_at<=?
      ORDER BY prior.established_at DESC,prior.situation_id DESC LIMIT 1
    )
    ${includeLifeContinuity ? `LEFT JOIN lived_now_plans p ON p.plan_id=
        json_extract(s.record_json,'$.sourcePlanRefs[0]') AND p.plan_kind='personal'
      LEFT JOIN lived_now_next_boundaries b ON b.thread_id=s.thread_id
        AND b.situation_id=s.situation_id` : ""}
    WHERE f.established_at>?
      ${livingOnly ? `AND t.status<>'retired' AND NOT EXISTS (SELECT 1 FROM thread_life_rest life_rest WHERE life_rest.thread_id=f.thread_id)` : ""}
    ORDER BY thread_id
  `).all(at, at, at);
  return rows.map((row) => {
    const situation = situationFromRow(row, worldSchemaReady(database));
    if (!includeLifeContinuity) return situation;
    return Object.freeze({
      ...situation,
      lifeContinuity: Object.freeze({
        currentAt: situation.establishedAt,
        planHorizonEnd: row.life_horizon_end ?? null,
        nextAutonomousBoundary: row.life_boundary_situation_id === null ? null : Object.freeze({
          situationId: row.life_boundary_situation_id,
          dueAt: row.life_due_at,
          blockedReason: row.life_blocked_reason,
          failedAttempts: row.life_failed_attempts,
        }),
      }),
    });
  });
}

// One "here" co-presence index across public venues (`venue_*`) and private
// places (`wpl_*`, folding a home's rooms and yard to the home root). At a
// private place, only the owner and visitors whose door was opened for this
// visit are co-present inside; visitors still at the door stay outside.
function listCurrentPrivatePlaceSituations(database, { placeRef, at, limit, excludeThreadId }) {
  if (!worldTableExists(database, "world_places")) return [];
  const rawRow = database.prepare("SELECT record_json FROM world_places WHERE place_ref=?").get(placeRef);
  if (!rawRow) return [];
  const root = foldPrivatePlaceRoot(database, JSON.parse(rawRow.record_json));
  if (root === null) return [];
  const members = privatePlaceMemberRefs(database, root.ref, root.ownerThreadId);
  const placeholders = members.map(() => "?").join(",");
  const frontierRows = database.prepare(`
    SELECT f.situation_id,f.thread_id AS thread_id,f.established_at,f.record_json,f.record_digest
    FROM current_situation_frontier f
    JOIN threads t ON t.thread_id=f.thread_id
    WHERE f.place_ref IN (${placeholders})
      AND f.established_at<=?
      AND (? IS NULL OR f.thread_id<>?)
      AND COALESCE(f.wakefulness,'unknown')<>'asleep'
      AND t.status<>'retired'
      AND NOT EXISTS (SELECT 1 FROM thread_life_rest life_rest WHERE life_rest.thread_id=f.thread_id)
    ORDER BY f.thread_id LIMIT ?
  `).all(...members, at, excludeThreadId, excludeThreadId, limit * 2);

  const memberSet = new Set(members);
  const futureRows = database.prepare(`
    SELECT s.situation_id,s.thread_id,s.established_at,s.record_json,s.record_digest
    FROM current_situation_frontier f
    JOIN threads t ON t.thread_id=f.thread_id
    JOIN current_situation_records s ON s.situation_id=(
      SELECT latest.situation_id FROM current_situation_records latest
      WHERE latest.thread_id=f.thread_id AND latest.established_at<=?
      ORDER BY latest.established_at DESC,latest.situation_id DESC LIMIT 1
    )
    WHERE f.established_at>?
      AND (? IS NULL OR f.thread_id<>?)
      AND json_extract(s.record_json,'$.location.kind')='place'
      AND COALESCE(json_extract(s.record_json,'$.wakefulness'),'unknown')<>'asleep'
      AND t.status<>'retired'
      AND NOT EXISTS (SELECT 1 FROM thread_life_rest life_rest WHERE life_rest.thread_id=f.thread_id)
    ORDER BY s.thread_id
  `).all(at, at, excludeThreadId, excludeThreadId)
    .filter((row) => memberSet.has(JSON.parse(row.record_json).location?.placeRef));

  const trusted = worldSchemaReady(database);
  const present = new Map();
  for (const row of [...frontierRows, ...futureRows]) {
    if (present.has(row.thread_id)) continue;
    if (!isInsidePrivatePlace(database, {
      placeRef: root.ref,
      ownerThreadId: root.ownerThreadId,
      threadId: row.thread_id,
      at,
    })) {
      continue;
    }
    present.set(row.thread_id, situationFromRow(row, trusted));
  }
  return [...present.values()].sort((a, b) => a.threadId.localeCompare(b.threadId)).slice(0, limit);
}

// The venue/here index narrows the search; the result limit applies only after
// resolving each Thread's latest enacted presence, not to historical bindings.
export function listCurrentVenueSituations(database, { venueRef, at, limit = 8, excludeThreadId = null } = {}) {
  assertId("shared venue reference", venueRef);
  assertIsoTimestamp("venue presence time", at);
  if (excludeThreadId !== null) assertId("excluded venue Thread", excludeThreadId);
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 16) {
    throw new TypeError("venue presence limit must be 1-16");
  }
  if (venueRef.startsWith("wpl_")) {
    return listCurrentPrivatePlaceSituations(database, { placeRef: venueRef, at, limit, excludeThreadId });
  }
  const rows = database.prepare(`
    SELECT s.situation_id,s.thread_id,s.established_at,s.record_json,s.record_digest
    FROM live_physical_venue_bindings v
    JOIN current_situation_frontier f ON f.thread_id=v.thread_id
    JOIN current_situation_records s ON s.situation_id=(
      CASE WHEN f.established_at<=? THEN f.situation_id
      ELSE (SELECT latest.situation_id FROM current_situation_records latest
        WHERE latest.thread_id=v.thread_id AND latest.established_at<=?
        ORDER BY latest.established_at DESC,latest.situation_id DESC LIMIT 1)
      END
    )
    WHERE v.venue_ref=?
      AND (? IS NULL OR v.thread_id<>?)
      AND json_extract(s.record_json,'$.location.kind')='place'
      AND json_extract(s.record_json,'$.location.placeRef')=v.context_place_ref
      AND COALESCE(json_extract(s.record_json,'$.wakefulness'),'unknown')<>'asleep'
      AND EXISTS (SELECT 1 FROM threads t WHERE t.thread_id=s.thread_id AND t.status<>'retired')
      AND NOT EXISTS (SELECT 1 FROM thread_life_rest life_rest WHERE life_rest.thread_id=s.thread_id)
    ORDER BY v.thread_id LIMIT ?
  `).all(at, at, venueRef, excludeThreadId, excludeThreadId, limit);

  // Newly admitted public venues have a shared wpl_* ref and do not need
  // one historical binding per Thread. Search the indexed enacted ref,
  // then confirm it is still that person's latest actual situation.
  const publicRows = database.prepare(`
    SELECT f.situation_id,f.thread_id AS thread_id,f.established_at,f.record_json,f.record_digest
    FROM world_public_places p
    JOIN current_situation_frontier f ON f.place_ref=p.place_ref
    JOIN threads t ON t.thread_id=f.thread_id
    WHERE p.venue_ref=? AND f.established_at<=?
      AND (? IS NULL OR f.thread_id<>?)
      AND COALESCE(f.wakefulness,'unknown')<>'asleep'
      AND t.status<>'retired' AND NOT EXISTS (SELECT 1 FROM thread_life_rest life_rest WHERE life_rest.thread_id=f.thread_id)
    UNION ALL
    SELECT s.situation_id,s.thread_id,s.established_at,s.record_json,s.record_digest
    FROM current_situation_frontier f
    JOIN threads t ON t.thread_id=f.thread_id
    JOIN world_public_places p ON p.venue_ref=?
    JOIN current_situation_records s ON s.situation_id=(
      SELECT latest.situation_id FROM current_situation_records latest
      WHERE latest.thread_id=f.thread_id AND latest.established_at<=?
      ORDER BY latest.established_at DESC,latest.situation_id DESC LIMIT 1
    )
    WHERE f.established_at>?
      AND (? IS NULL OR f.thread_id<>?)
      AND json_extract(s.record_json,'$.location.kind')='place'
      AND json_extract(s.record_json,'$.location.placeRef')=p.place_ref
      AND COALESCE(json_extract(s.record_json,'$.wakefulness'),'unknown')<>'asleep'
      AND t.status<>'retired' AND NOT EXISTS (SELECT 1 FROM thread_life_rest life_rest WHERE life_rest.thread_id=f.thread_id)
    ORDER BY thread_id LIMIT ?
  `).all(
    venueRef, at, excludeThreadId, excludeThreadId,
    venueRef, at, at, excludeThreadId, excludeThreadId, limit,
  );

  const present = new Map([...rows, ...publicRows]
    .map((row) => [row.thread_id, situationFromRow(row, worldSchemaReady(database))]));
  return [...present.values()].sort((a, b) => a.threadId.localeCompare(b.threadId))
    .slice(0, limit);
}

export function listRecentCurrentSituations(database, { at, since, limit = 8 } = {}) {
  assertIsoTimestamp("recent situations at", at);
  assertIsoTimestamp("recent situations since", since);
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 32) {
    throw new TypeError("recent situations limit must be 1-32");
  }
  const rows = database.prepare(`
    -- The live frontier already holds the latest situation per Thread.
    SELECT f.situation_id,f.thread_id,f.established_at,f.record_json,f.record_digest
    FROM current_situation_frontier f
    JOIN threads t ON t.thread_id=f.thread_id
    WHERE f.established_at BETWEEN ? AND ? AND t.status<>'retired'
      AND NOT EXISTS (SELECT 1 FROM thread_life_rest life_rest WHERE life_rest.thread_id=f.thread_id)
    UNION ALL
    -- For a delayed World event, that frontier may be in the future.
    -- Recover precisely the latest situation inside the original window.
    SELECT s.situation_id,s.thread_id,s.established_at,s.record_json,s.record_digest
    FROM current_situation_frontier f
    JOIN threads t ON t.thread_id=f.thread_id
    JOIN current_situation_records s ON s.situation_id=(
      SELECT prior.situation_id FROM current_situation_records prior
      WHERE prior.thread_id=f.thread_id AND prior.established_at BETWEEN ? AND ?
      ORDER BY prior.established_at DESC,prior.situation_id DESC LIMIT 1
    )
    WHERE f.established_at>? AND t.status<>'retired'
      AND NOT EXISTS (SELECT 1 FROM thread_life_rest life_rest WHERE life_rest.thread_id=f.thread_id)
    ORDER BY established_at DESC,situation_id DESC LIMIT ?
  `).all(since, at, since, at, at, limit);
  return rows.map((row) => situationFromRow(row));
}

export function listLocatedGenesisContexts(database, threadIds) {
  if (!Array.isArray(threadIds) || threadIds.length === 0) return [];
  const rows = database.prepare(`
    SELECT p.thread_id,p.place_ref,
      p.record_json AS private_json,p.record_digest AS private_digest,
      e.record_json AS episode_json,e.record_digest AS episode_digest,
      w.record_digest AS witness_digest
    FROM world_private_place_locations p
    JOIN situated_evidence_witnesses w
      ON w.thread_id=p.thread_id AND w.reference=p.place_ref
      AND w.witness_kind='place_episode_revision'
    JOIN place_episode_records e
      ON e.thread_id=p.thread_id AND e.episode_id=w.source_id
      AND e.revision=w.revision
    WHERE p.thread_id IN (SELECT value FROM json_each(?))
    ORDER BY p.thread_id,p.place_ref
  `).all(JSON.stringify([...new Set(threadIds)]));
  return rows.map((row) => Object.freeze({
    threadId: row.thread_id,
    privatePlace: privatePlaceEvidence(
      row.thread_id, row.place_ref, row.private_json, row.private_digest,
    ),
    placeEpisode: placeEpisodeEvidence(
      row.place_ref, row.episode_json, row.episode_digest, row.witness_digest,
    ),
  }));
}

export function listCurrentLocationEvidence(database, getWorldPlace, { at } = {}) {
  const situations = listCurrentSituations(database, { at, livingOnly: true, includeLifeContinuity: true });
  if (situations.length === 0) return [];

  const references = [...new Set(situations.flatMap(observedPlaceRefs))];
  const rows = database.prepare(`
    WITH refs(ref) AS (SELECT value FROM json_each(?))
    SELECT
      refs.ref,
      w.record_json AS world_json,
      w.record_digest AS world_digest,
      p.record_json AS place_json,
      p.record_digest AS place_digest,
      e.record_digest AS witness_digest
    FROM refs
    LEFT JOIN live_world_place_records w
      ON w.place_ref=refs.ref
    LEFT JOIN situated_evidence_witnesses e
      ON e.reference=refs.ref
     AND e.witness_kind='place_episode_revision'
    LEFT JOIN place_episode_records p
      ON p.thread_id=e.thread_id
     AND p.episode_id=e.source_id
     AND p.revision=e.revision
    ORDER BY refs.ref
  `).all(JSON.stringify(references));

  const evidenceByRef = new Map(rows.map((row) => [row.ref, Object.freeze({
    worldPlace: worldPlaceEvidence(row.ref, row.world_json, row.world_digest),
    placeEpisode: placeEpisodeEvidence(
      row.ref,
      row.place_json,
      row.place_digest,
      row.witness_digest,
    ),
  })]));

  // One indexed lookup for present privately located places. A private
  // address stays in World; only a locality-level projection leaves here.
  const privateTargets = situations
    .filter((situation) => situation.location.kind === "place"
      && (situation.location.placeRef.startsWith("per:")
        || situation.location.placeRef.startsWith("wpl_")))
    .map((situation) => [situation.threadId, situation.location.placeRef]);
  const privateRows = privateTargets.length === 0 ? [] : database.prepare(`
    WITH targets AS (
      SELECT json_extract(value,'$[0]') AS thread_id,
             json_extract(value,'$[1]') AS place_ref
      FROM json_each(?)
    )
    SELECT p.thread_id,p.place_ref,p.record_json,p.record_digest
    FROM targets t
    JOIN world_private_place_locations p
      ON p.thread_id=t.thread_id AND p.place_ref=t.place_ref
  `).all(JSON.stringify(privateTargets));
  const privateByThread = new Map(privateRows.map((row) => [
    row.thread_id, privatePlaceEvidence(
      row.thread_id, row.place_ref, row.record_json, row.record_digest,
    ),
  ]));

  const needsContext = [...new Set(situations.filter((situation) =>
    observedPlaceRefs(situation).some((ref) => {
      const evidence = evidenceByRef.get(ref);
      return isModernGenesisPlace(evidence?.placeEpisode)
        || isModernGenesisWorldPlace(evidence?.worldPlace);
    }) && !privateByThread.has(situation.threadId),
  ).map((situation) => situation.threadId))];
  const anchorsByThread = new Map();
  for (const anchor of listLocatedGenesisContexts(database, needsContext)) {
    const items = anchorsByThread.get(anchor.threadId) ?? [];
    items.push(anchor);
    anchorsByThread.set(anchor.threadId, items);
  }
  return situations.map((currentSituation) => {
    const evidence = observedPlaceRefs(currentSituation)
      .map((ref) => evidenceByRef.get(ref))
      .filter(Boolean);
    if (evidence.some((item) =>
      item.placeEpisode !== null
      && item.placeEpisode.threadId !== currentSituation.threadId
    )) {
      throw new IntegrityError(`current place evidence belongs to another Thread ${currentSituation.threadId}`);
    }
    const worldPlaces = observedPlaceRefs(currentSituation)
      .map((ref) => getWorldPlace(currentSituation.threadId, ref, { required: false }))
      .filter(Boolean);
    const placeEpisodes = evidence.map((item) => item.placeEpisode).filter(Boolean);
    const anchors = anchorsByThread.get(currentSituation.threadId) ?? [];
    const ownedWorld = {
      worldPlaces, threadId: currentSituation.threadId,
    };
    return Object.freeze({
      threadId: currentSituation.threadId,
      currentSituation,
      lifeContinuity: currentSituation.lifeContinuity ?? null,
      privatePlace: privateByThread.get(currentSituation.threadId) ?? null,
      contextLocations: Object.freeze(genesisContextLocations(
        placeEpisodes, anchors, ownedWorld,
      )),
      privateContextLocations: Object.freeze(genesisContextLocations(
        placeEpisodes, anchors, { ...ownedWorld, privatePerspective: true },
      )),
      worldPlaces: Object.freeze(worldPlaces),
      placeEpisodes: Object.freeze(placeEpisodes),
    });
  });
}

// The current life relations of one Thread, for who of its household is home
// (household-presence.mjs). Read-only; current revisions only.
export function householdRelations(db,threadId,{isCurrent,parse}){
  return db.prepare(`
    SELECT r.record_json FROM situated_life_current c
    JOIN life_relation_records r ON r.relation_id=c.lineage_id AND r.revision=c.revision
    WHERE c.thread_id=? AND c.ledger_kind='life_relation' ORDER BY c.lineage_id
  `).all(threadId).map((row)=>parse(row.record_json)).filter(isCurrent);
}
