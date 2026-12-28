// Role in Fibre: World physics for meeting anywhere, homes included (life-around
// design, N1): one "here" key across public venues and private places (folding a
// home's rooms and yard to the home root), private-place knowledge with
// provenance (`thread_known_private_places`), private-place doors
// (`world_private_place_doors`), and coarse public privacy for home visits.
//
// Physics only (AGENTS.md): this module records where people are, who knows a
// private place, and whether someone inside opened the door for a visit. It
// holds zero behaviour rules — no invitations, grants, or scripted refusals.
import {
  IntegrityError,
  assertId,
  assertIsoTimestamp,
  assertNonEmpty,
  assertPlainObject,
  canonicalJson,
  sha256,
} from "./persistence-common.mjs";
import {
  threadLifeEpoch,
  worldSchemaReady,
  worldTableExists,
} from "./world-state-storage.mjs";
import { resolveLiveWorldPlace } from "./live-world-place.mjs";

export const PRIVATE_PLACE_LEARNED_HOW = Object.freeze(["told", "visited", "proposal"]);
export const PRIVATE_DOOR_OUTCOMES = Object.freeze(["opened", "not_opened", "no_answer"]);
export const PRIVATE_DOOR_DECIDERS = Object.freeze(["host", "household", "none"]);

const FOLD_DEPTH = 4;

const digestOf = (value) => `sha256:${sha256(canonicalJson(value))}`;

function parseStoredPlace(row, label, trusted = false) {
  if (!row) return null;
  const value = JSON.parse(row.record_json);
  if (!trusted && (row.record_digest !== digestOf(value) || canonicalJson(value) !== row.record_json)) {
    throw new IntegrityError(`${label} failed World record integrity`);
  }
  return Object.freeze(value);
}

// Install-only DDL for private-place knowledge and private-place doors.
// Called from `createLiveWorldGeographyTables` during World schema setup.
export function createPlacePresenceTables(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS thread_known_private_places(
      thread_id TEXT NOT NULL,
      place_ref TEXT NOT NULL,
      owner_thread_id TEXT NOT NULL,
      learned_how TEXT NOT NULL CHECK(learned_how IN ('told','visited','proposal')),
      learned_from_thread_id TEXT,
      source_ref TEXT NOT NULL,
      learned_at TEXT NOT NULL,
      PRIMARY KEY(thread_id,place_ref)
    ) STRICT, WITHOUT ROWID;
    CREATE INDEX IF NOT EXISTS idx_known_private_places_owner
      ON thread_known_private_places(owner_thread_id,place_ref);
    CREATE TRIGGER IF NOT EXISTS thread_known_private_places_no_update
      BEFORE UPDATE ON thread_known_private_places
      BEGIN SELECT RAISE(ABORT,'thread_known_private_places is append-only'); END;
    CREATE TRIGGER IF NOT EXISTS thread_known_private_places_no_delete
      BEFORE DELETE ON thread_known_private_places
      BEGIN SELECT RAISE(ABORT,'thread_known_private_places is append-only'); END;

    CREATE TABLE IF NOT EXISTS world_private_place_doors(
      door_id TEXT PRIMARY KEY,
      place_ref TEXT NOT NULL,
      owner_thread_id TEXT NOT NULL,
      visitor_thread_id TEXT NOT NULL,
      visitor_situation_id TEXT NOT NULL,
      visit_since TEXT NOT NULL,
      outcome TEXT NOT NULL CHECK(outcome IN ('opened','not_opened','no_answer')),
      decided_by_kind TEXT NOT NULL CHECK(decided_by_kind IN ('host','household','none')),
      decided_by_ref TEXT,
      interaction_ref TEXT,
      decided_at TEXT NOT NULL,
      record_json TEXT NOT NULL CHECK(json_valid(record_json)),
      record_digest TEXT NOT NULL CHECK(record_digest LIKE 'sha256:%')
    ) STRICT, WITHOUT ROWID;
    CREATE INDEX IF NOT EXISTS idx_private_doors_visit
      ON world_private_place_doors(place_ref,visitor_thread_id,visit_since,decided_at);
    CREATE INDEX IF NOT EXISTS idx_private_doors_situation
      ON world_private_place_doors(visitor_situation_id,place_ref);
    CREATE TRIGGER IF NOT EXISTS world_private_place_doors_no_update
      BEFORE UPDATE ON world_private_place_doors
      BEGIN SELECT RAISE(ABORT,'world_private_place_doors is append-only'); END;
    CREATE TRIGGER IF NOT EXISTS world_private_place_doors_no_delete
      BEFORE DELETE ON world_private_place_doors
      BEGIN SELECT RAISE(ABORT,'world_private_place_doors is append-only'); END;
  `);
}

function readWorldPlaceRaw(db, placeRef) {
  if (typeof placeRef !== "string" || !placeRef.startsWith("wpl_")) return null;
  if (!worldTableExists(db, "world_places")) return null;
  const row = db.prepare(
    "SELECT record_json,record_digest FROM world_places WHERE place_ref=?",
  ).get(placeRef);
  return parseStoredPlace(row, "World place", worldSchemaReady(db));
}

function readPublicPlaceRaw(db, placeRef) {
  if (typeof placeRef !== "string" || !placeRef.startsWith("wpl_")) return null;
  if (!worldTableExists(db, "world_public_places")) return null;
  const row = db.prepare(
    "SELECT record_json,record_digest FROM world_public_places WHERE place_ref=?",
  ).get(placeRef);
  return parseStoredPlace(row, "public World place", worldSchemaReady(db));
}

// Fold a private room/yard/sub-space up through `parentRef` to the outermost
// `placeKind === "place"` owned by the same Thread (its home root).
export function foldPrivatePlaceRoot(db, place) {
  if (!place || place.placeKind !== "place" || typeof place.ownerThreadId !== "string") {
    return null;
  }
  let current = place;
  const seen = new Set([current.ref]);
  for (let i = 0; i < FOLD_DEPTH; i += 1) {
    const parentRef = current.parentRef ?? null;
    if (!parentRef || seen.has(parentRef)) break;
    const parent = readWorldPlaceRaw(db, parentRef);
    if (parent === null || parent.placeKind !== "place" || parent.ownerThreadId !== current.ownerThreadId) {
      break;
    }
    seen.add(parent.ref);
    current = parent;
  }
  return current;
}

// Return `[rootRef, ...ownedChildRefs]` for a private home root (bounded) so
// indexed `current_situation_frontier` lookups treat host/guest across a home
// and its rooms/yard as the same "here".
export function privatePlaceMemberRefs(db, rootRef, ownerThreadId) {
  assertId("private place rootRef", rootRef);
  assertId("private place ownerThreadId", ownerThreadId);
  const refs = [rootRef];
  if (!worldTableExists(db, "world_places")) return refs;
  const seen = new Set(refs);
  let frontier = [rootRef];
  for (let depth = 0; depth < FOLD_DEPTH && frontier.length > 0 && refs.length < 16; depth += 1) {
    const next = [];
    for (const parentRef of frontier) {
      const rows = db.prepare(`
        SELECT place_ref,record_json FROM world_places
        WHERE json_extract(record_json,'$.parentRef')=?
          AND json_extract(record_json,'$.placeKind')='place'
          AND json_extract(record_json,'$.ownerThreadId')=?
        ORDER BY place_ref LIMIT 16
      `).all(parentRef, ownerThreadId);
      for (const row of rows) {
        if (!seen.has(row.place_ref) && refs.length < 16) {
          seen.add(row.place_ref);
          refs.push(row.place_ref);
          next.push(row.place_ref);
        }
      }
    }
    frontier = next;
  }
  return refs;
}

// ---------------------------------------------------------------------------
// Home / private-place knowledge with provenance
// ---------------------------------------------------------------------------

function knownPrivateRow(row) {
  if (!row) return null;
  return Object.freeze({
    threadId: row.thread_id,
    placeRef: row.place_ref,
    ownerThreadId: row.owner_thread_id,
    learnedHow: row.learned_how,
    learnedFromThreadId: row.learned_from_thread_id ?? null,
    sourceRef: row.source_ref,
    learnedAt: row.learned_at,
  });
}

export function getKnownPrivatePlace(db, threadId, placeRef) {
  if (typeof threadId !== "string" || typeof placeRef !== "string" || !placeRef.startsWith("wpl_")) {
    return null;
  }
  if (!worldTableExists(db, "thread_known_private_places")) return null;
  const epoch = threadLifeEpoch(db, threadId);
  const row = epoch === null
    ? db.prepare(`
        SELECT thread_id,place_ref,owner_thread_id,learned_how,learned_from_thread_id,source_ref,learned_at
        FROM thread_known_private_places
        WHERE thread_id=? AND place_ref=?
      `).get(threadId, placeRef)
    : db.prepare(`
        SELECT thread_id,place_ref,owner_thread_id,learned_how,learned_from_thread_id,source_ref,learned_at
        FROM thread_known_private_places
        WHERE thread_id=? AND place_ref=? AND learned_at>=?
      `).get(threadId, placeRef, epoch);
  return knownPrivateRow(row);
}

export function listKnownPrivatePlaces(db, threadId, { limit = 24 } = {}) {
  assertId("known private places threadId", threadId);
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 64) {
    throw new TypeError("known private places need bounded limit");
  }
  if (!worldTableExists(db, "thread_known_private_places")) return Object.freeze([]);
  const epoch = threadLifeEpoch(db, threadId);
  const rows = epoch === null
    ? db.prepare(`
        SELECT k.thread_id,k.place_ref,k.owner_thread_id,k.learned_how,
               k.learned_from_thread_id,k.source_ref,k.learned_at,
               p.record_json,p.record_digest
        FROM thread_known_private_places k
        JOIN world_places p ON p.place_ref=k.place_ref
        WHERE k.thread_id=?
        ORDER BY k.learned_at DESC,k.place_ref LIMIT ?
      `).all(threadId, limit)
    : db.prepare(`
        SELECT k.thread_id,k.place_ref,k.owner_thread_id,k.learned_how,
               k.learned_from_thread_id,k.source_ref,k.learned_at,
               p.record_json,p.record_digest
        FROM thread_known_private_places k
        JOIN world_places p ON p.place_ref=k.place_ref
        WHERE k.thread_id=? AND k.learned_at>=?
        ORDER BY k.learned_at DESC,k.place_ref LIMIT ?
      `).all(threadId, epoch, limit);
  const trusted = worldSchemaReady(db);
  return Object.freeze(rows.map((row) => Object.freeze({
    ...knownPrivateRow(row),
    place: parseStoredPlace(row, "World place", trusted),
  })));
}

// Record that `threadId` learned where another Thread's private place is,
// carrying factual provenance (`told`, `visited`, or `proposal`). Always folds
// rooms/yards to the private home root.
export function learnWorldPrivatePlace(db, {
  threadId,
  placeRef,
  learnedHow,
  learnedFromThreadId = null,
  sourceRef,
  learnedAt,
} = {}) {
  assertId("learning private place threadId", threadId);
  assertId("learning private place placeRef", placeRef);
  if (!PRIVATE_PLACE_LEARNED_HOW.includes(learnedHow)) {
    throw new TypeError("private place learnedHow must be told, visited, or proposal");
  }
  if (learnedFromThreadId !== null) assertId("learning private place learnedFromThreadId", learnedFromThreadId);
  assertNonEmpty("learning private place sourceRef", sourceRef);
  assertIsoTimestamp("learning private place learnedAt", learnedAt);

  const raw = readWorldPlaceRaw(db, placeRef);
  const root = foldPrivatePlaceRoot(db, raw);
  if (root === null) {
    throw new TypeError("only an admitted private World place can be learned with provenance");
  }
  if (root.ownerThreadId === threadId) {
    return Object.freeze({
      threadId,
      placeRef: root.ref,
      ownerThreadId: root.ownerThreadId,
      owned: true,
      inserted: false,
    });
  }
  const existing = getKnownPrivatePlace(db, threadId, root.ref);
  if (existing !== null) {
    db.prepare("INSERT OR IGNORE INTO thread_known_places(thread_id,place_ref) VALUES(?,?)")
      .run(threadId, root.ref);
    return Object.freeze({ ...existing, inserted: false });
  }
  const changes = db.prepare(`
    INSERT INTO thread_known_private_places(
      thread_id,place_ref,owner_thread_id,learned_how,learned_from_thread_id,source_ref,learned_at
    ) VALUES (?,?,?,?,?,?,?)
    ON CONFLICT(thread_id,place_ref) DO NOTHING
  `).run(threadId, root.ref, root.ownerThreadId, learnedHow, learnedFromThreadId, sourceRef.trim(), learnedAt).changes;
  db.prepare("INSERT OR IGNORE INTO thread_known_places(thread_id,place_ref) VALUES(?,?)")
    .run(threadId, root.ref);
  const stored = getKnownPrivatePlace(db, threadId, root.ref) ?? Object.freeze({
    threadId,
    placeRef: root.ref,
    ownerThreadId: root.ownerThreadId,
    learnedHow,
    learnedFromThreadId,
    sourceRef: sourceRef.trim(),
    learnedAt,
  });
  return Object.freeze({ ...stored, inserted: changes > 0 });
}

// ---------------------------------------------------------------------------
// One "here" key across public venues and private places
// ---------------------------------------------------------------------------

// Resolve the canonical "here" identity for a Thread at `placeRef`:
// - Public venue -> `{ kind: "public", hereRef: venue_..., ... }`
// - Private place (owned by `threadId` or learned with provenance) ->
//   `{ kind: "private", hereRef: <folded home root wpl_...>, ownerThreadId, ... }`
// - Shared area (`city`/`sub_city`/`neighbourhood`) or unbound Genesis context -> `null`
export function resolveHerePlace(db, threadId, placeRef) {
  if (typeof placeRef !== "string" || !placeRef) return null;
  if (threadId !== null && threadId !== undefined) assertId("here place threadId", threadId);

  const pub = readPublicPlaceRaw(db, placeRef);
  if (pub?.physicalVenue?.ref) {
    return Object.freeze({
      kind: "public",
      hereRef: pub.physicalVenue.ref,
      placeRef: pub.ref,
      ownerThreadId: null,
      displayName: pub.physicalVenue.displayName ?? pub.displayName,
      place: pub,
    });
  }
  if (threadId !== null && threadId !== undefined) {
    const live = resolveLiveWorldPlace(db, threadId, placeRef);
    if (live?.physicalVenue?.ref) {
      return Object.freeze({
        kind: "public",
        hereRef: live.physicalVenue.ref,
        placeRef: live.ref,
        ownerThreadId: null,
        displayName: live.physicalVenue.displayName ?? live.displayName,
        place: live,
      });
    }
  }
  const raw = readWorldPlaceRaw(db, placeRef);
  const root = foldPrivatePlaceRoot(db, raw);
  if (root === null) return null;
  if (threadId !== null && threadId !== undefined && root.ownerThreadId !== threadId) {
    if (getKnownPrivatePlace(db, threadId, root.ref) === null) return null;
  }
  return Object.freeze({
    kind: "private",
    hereRef: root.ref,
    placeRef: raw.ref,
    ownerThreadId: root.ownerThreadId,
    displayName: root.displayName,
    place: root,
  });
}

// Convenience wrapper usable anywhere a `livedNowStore` is in hand (including
// lightweight mock stores in unit tests that only implement `getWorldPlace`).
export function hereRefOf(livedNowStore, threadId, placeRef) {
  if (!livedNowStore || typeof placeRef !== "string") return null;
  if (typeof livedNowStore.hereOf === "function") {
    return livedNowStore.hereOf(threadId, placeRef)?.hereRef ?? null;
  }
  return livedNowStore.getWorldPlace?.(threadId, placeRef, { required: false })?.physicalVenue?.ref ?? null;
}

export function hereOf(livedNowStore, threadId, placeRef) {
  if (!livedNowStore || typeof placeRef !== "string") return null;
  if (typeof livedNowStore.hereOf === "function") {
    return livedNowStore.hereOf(threadId, placeRef);
  }
  const place = livedNowStore.getWorldPlace?.(threadId, placeRef, { required: false }) ?? null;
  if (place?.physicalVenue?.ref) {
    return Object.freeze({
      kind: "public",
      hereRef: place.physicalVenue.ref,
      placeRef: place.ref,
      ownerThreadId: null,
      displayName: place.physicalVenue.displayName ?? place.displayName,
      place,
    });
  }
  return null;
}

// ---------------------------------------------------------------------------
// Private-place door physics
// ---------------------------------------------------------------------------

function doorFromRow(row, trusted = false) {
  if (!row) return null;
  return parseStoredPlace(row, "private door decision", trusted);
}

// Record one append-only door decision for a visitor's visit at a private place.
// Pure physics: an empty home (`decidedByKind: "none"`) cannot open its door.
export function recordPrivateDoorDecision(db, {
  placeRef,
  visitorThreadId,
  visitorSituationId,
  visitSince,
  outcome,
  decidedByKind,
  decidedByRef = null,
  interactionRef = null,
  decidedAt,
} = {}) {
  assertId("private door placeRef", placeRef);
  assertId("private door visitorThreadId", visitorThreadId);
  assertId("private door visitorSituationId", visitorSituationId);
  assertIsoTimestamp("private door visitSince", visitSince);
  assertIsoTimestamp("private door decidedAt", decidedAt);
  if (!PRIVATE_DOOR_OUTCOMES.includes(outcome)) {
    throw new TypeError("private door outcome must be opened, not_opened, or no_answer");
  }
  if (!PRIVATE_DOOR_DECIDERS.includes(decidedByKind)) {
    throw new TypeError("private door decidedByKind must be host, household, or none");
  }
  const raw = readWorldPlaceRaw(db, placeRef);
  const root = foldPrivatePlaceRoot(db, raw);
  if (root === null) {
    throw new TypeError("private door requires an admitted private World place");
  }
  if (visitorThreadId === root.ownerThreadId) {
    throw new TypeError("private place owner does not knock at their own door");
  }
  if (decidedByKind === "none") {
    if (outcome !== "no_answer" || decidedByRef !== null) {
      throw new TypeError("no one inside a private place can only produce no_answer with decidedByRef=null");
    }
  } else if (decidedByKind === "host") {
    if (decidedByRef !== root.ownerThreadId) {
      throw new TypeError("host door decision must name the private place owner");
    }
  } else if (decidedByKind === "household") {
    assertNonEmpty("household door decider ref", decidedByRef);
  }
  if (interactionRef !== null) assertId("private door interactionRef", interactionRef);

  const doorId = `door_${sha256(canonicalJson({
    placeRef: root.ref,
    visitorThreadId,
    visitSince,
    decidedAt,
    outcome,
  })).slice(0, 32)}`;
  const record = Object.freeze({
    doorId,
    placeRef: root.ref,
    ownerThreadId: root.ownerThreadId,
    visitorThreadId,
    visitorSituationId,
    visitSince,
    outcome,
    decidedByKind,
    decidedByRef: decidedByRef ?? null,
    interactionRef: interactionRef ?? null,
    decidedAt,
  });
  const json = canonicalJson(record);
  const digest = digestOf(record);
  const priorRow = db.prepare(
    "SELECT record_json,record_digest FROM world_private_place_doors WHERE door_id=?",
  ).get(doorId);
  if (priorRow !== undefined) {
    if (priorRow.record_json === json && priorRow.record_digest === digest) {
      return Object.freeze({ ...record, inserted: false });
    }
    throw new IntegrityError(`private door decision ${doorId} already exists differently`);
  }
  db.prepare(`
    INSERT INTO world_private_place_doors(
      door_id,place_ref,owner_thread_id,visitor_thread_id,visitor_situation_id,
      visit_since,outcome,decided_by_kind,decided_by_ref,interaction_ref,
      decided_at,record_json,record_digest
    ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)
  `).run(
    doorId, root.ref, root.ownerThreadId, visitorThreadId, visitorSituationId,
    visitSince, outcome, decidedByKind, record.decidedByRef, record.interactionRef,
    decidedAt, json, digest,
  );
  return Object.freeze({ ...record, inserted: true });
}

export function getPrivateDoorDecision(db, { placeRef, visitorThreadId, visitSince, at = null } = {}) {
  if (!placeRef || !visitorThreadId || !visitSince) return null;
  if (!worldTableExists(db, "world_private_place_doors")) return null;
  const row = at === null
    ? db.prepare(`
        SELECT record_json,record_digest FROM world_private_place_doors
        WHERE place_ref=? AND visitor_thread_id=? AND visit_since=?
        ORDER BY decided_at DESC,door_id DESC LIMIT 1
      `).get(placeRef, visitorThreadId, visitSince)
    : db.prepare(`
        SELECT record_json,record_digest FROM world_private_place_doors
        WHERE place_ref=? AND visitor_thread_id=? AND visit_since=? AND decided_at<=?
        ORDER BY decided_at DESC,door_id DESC LIMIT 1
      `).get(placeRef, visitorThreadId, visitSince, at);
  return doorFromRow(row, worldSchemaReady(db));
}

// Compute the start of `threadId`'s continuous stay at a private place root
// (or any of its child rooms/yards) ending at `situation`.
export function privateVisitSince(db, { threadId, placeRef, at }) {
  const raw = readWorldPlaceRaw(db, placeRef);
  const root = foldPrivatePlaceRoot(db, raw);
  if (root === null) return null;
  const members = new Set(privatePlaceMemberRefs(db, root.ref, root.ownerThreadId));
  const rows = db.prepare(`
    SELECT established_at,record_json FROM current_situation_records
    WHERE thread_id=? AND established_at<=?
    ORDER BY established_at DESC,situation_id DESC LIMIT 16
  `).all(threadId, at);
  let since = null;
  for (const row of rows) {
    const rec = JSON.parse(row.record_json);
    if (rec.location?.kind !== "place" || rec.wakefulness === "asleep"
      || !members.has(rec.location.placeRef)) {
      break;
    }
    since = row.established_at;
  }
  return since;
}

// Pure physics: is `threadId` inside `placeRef` (a private home root) at `at`?
// - The owner is always inside their own home.
// - A visitor is inside ONLY if a door decision with `outcome === "opened"`
//   was recorded for this continuous visit (`visitSince`) at `<= at`.
export function isInsidePrivatePlace(db, { placeRef, ownerThreadId = null, threadId, visitSince = null, at } = {}) {
  if (!placeRef || !threadId) return false;
  let owner = ownerThreadId;
  let rootRef = placeRef;
  if (owner === null) {
    const root = foldPrivatePlaceRoot(db, readWorldPlaceRaw(db, placeRef));
    if (root === null) return false;
    owner = root.ownerThreadId;
    rootRef = root.ref;
  }
  if (threadId === owner) return true;
  const since = visitSince ?? (at ? privateVisitSince(db, { threadId, placeRef: rootRef, at }) : null);
  if (since === null) return false;
  const door = getPrivateDoorDecision(db, { placeRef: rootRef, visitorThreadId: threadId, visitSince: since, at });
  return door?.outcome === "opened";
}

// Awake non-owner visitors currently at `placeRef` (via indexed frontier) whose
// door for this visit has not been opened. Used by Track A to run door consent.
export function listPrivateDoorKnockers(db, { placeRef, at, limit = 8, includeDecided = false } = {}) {
  assertId("door knockers placeRef", placeRef);
  assertIsoTimestamp("door knockers at", at);
  const root = foldPrivatePlaceRoot(db, readWorldPlaceRaw(db, placeRef));
  if (root === null) return Object.freeze([]);
  const members = privatePlaceMemberRefs(db, root.ref, root.ownerThreadId);
  const placeholders = members.map(() => "?").join(",");
  const rows = db.prepare(`
    SELECT f.situation_id,f.thread_id,f.established_at,f.record_json
    FROM current_situation_frontier f
    JOIN threads t ON t.thread_id=f.thread_id
    WHERE f.place_ref IN (${placeholders})
      AND f.thread_id<>?
      AND f.established_at<=?
      AND COALESCE(f.wakefulness,'unknown')<>'asleep'
      AND t.status<>'retired'
      AND NOT EXISTS (SELECT 1 FROM thread_life_rest r WHERE r.thread_id=f.thread_id)
    ORDER BY f.established_at,f.thread_id LIMIT ?
  `).all(...members, root.ownerThreadId, at, limit);
  const knockers = [];
  for (const row of rows) {
    const visitSince = privateVisitSince(db, { threadId: row.thread_id, placeRef: root.ref, at });
    if (visitSince === null) continue;
    const door = getPrivateDoorDecision(db, { placeRef: root.ref, visitorThreadId: row.thread_id, visitSince, at });
    if (door?.outcome === "opened") continue;
    if (!includeDecided && door !== null) continue;
    knockers.push(Object.freeze({
      placeRef: root.ref,
      ownerThreadId: root.ownerThreadId,
      visitorThreadId: row.thread_id,
      visitorSituationId: row.situation_id,
      visitSince,
      doorDecision: door,
    }));
  }
  return Object.freeze(knockers);
}

// Coarse privacy projection for a Thread enacted at a private place (its own
// home, a room/yard of its own home, or another Thread's home). Never discloses
// the home's name, street address, or owner; respects owner's `hidden` setting.
export function coarsePrivatePlaceForViewer(db, { placeRef, getPrivatePlace, coarsePlace }) {
  const raw = readWorldPlaceRaw(db, placeRef);
  const root = foldPrivatePlaceRoot(db, raw);
  if (root === null) return undefined;
  const ownerPrivate = getPrivatePlace(db, root.ownerThreadId, root.ref);
  if (ownerPrivate !== null) return coarsePlace(ownerPrivate);
  if (root.locality && root.country) {
    return Object.freeze({ displayName: `${root.locality}, ${root.country}`, region: null });
  }
  return null;
}
