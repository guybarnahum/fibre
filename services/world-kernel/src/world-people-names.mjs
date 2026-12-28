// Role in Fibre: Append-only, epoch-clamped persistence for World-person names
// learned by a Thread in talk (world-people design, P3). Keyed
// (thread_id, person_id, learned_at) so names are idempotent within one life
// epoch, re-learnable after re-genesis, and joinable into presence reads with
// zero per-person SQL queries. Provider-neutral and Cloudflare DO safe.
import { TONES } from "#core/src/happening.mjs";
import { assertId, assertIsoTimestamp, assertNonEmpty } from "./persistence-common.mjs";
import { threadLifeEpoch, worldTableExists } from "./world-state-storage.mjs";

export const THREAD_WORLD_PERSON_TONES_SQL = `
    CREATE TABLE IF NOT EXISTS thread_world_person_tones(
      thread_id TEXT NOT NULL,
      person_id TEXT NOT NULL,
      at TEXT NOT NULL,
      source_ref TEXT NOT NULL,
      struck TEXT NOT NULL CHECK(struck IN ('admire','ordinary','dislike')),
      PRIMARY KEY(thread_id,person_id,at,source_ref)
    ) STRICT, WITHOUT ROWID;
    CREATE TRIGGER IF NOT EXISTS thread_world_person_tones_no_update
      BEFORE UPDATE ON thread_world_person_tones
      BEGIN SELECT RAISE(ABORT,'thread_world_person_tones is append-only'); END;
    CREATE TRIGGER IF NOT EXISTS thread_world_person_tones_no_delete
      BEFORE DELETE ON thread_world_person_tones
      BEGIN SELECT RAISE(ABORT,'thread_world_person_tones is append-only'); END;
`;

export function createWorldPersonToneTables(db) {
  db.exec(THREAD_WORLD_PERSON_TONES_SQL);
}

export const THREAD_KNOWN_WORLD_PERSON_NAMES_SQL = `
    CREATE TABLE IF NOT EXISTS thread_known_world_person_names(
      thread_id TEXT NOT NULL,
      person_id TEXT NOT NULL,
      learned_at TEXT NOT NULL,
      source_ref TEXT NOT NULL,
      PRIMARY KEY(thread_id,person_id,learned_at)
    ) STRICT, WITHOUT ROWID;
    CREATE TRIGGER IF NOT EXISTS thread_known_world_person_names_no_update
      BEFORE UPDATE ON thread_known_world_person_names
      BEGIN SELECT RAISE(ABORT,'thread_known_world_person_names is append-only'); END;
    CREATE TRIGGER IF NOT EXISTS thread_known_world_person_names_no_delete
      BEFORE DELETE ON thread_known_world_person_names
      BEGIN SELECT RAISE(ABORT,'thread_known_world_person_names is append-only'); END;
`;

function bareWorldPersonId(input) {
  const raw = typeof input === "string" ? input.trim() : "";
  const id = raw.startsWith("world_person:") ? raw.slice("world_person:".length) : raw;
  assertId("world person id", id);
  return id;
}

// Record that `threadId` learned a World person's name (append-only, idempotent
// within the current life epoch, re-learnable after re-genesis).
export function learnWorldPersonName(db, { threadId, entityRef = null, personId = null, learnedAt, sourceRef } = {}) {
  assertId("learned name threadId", threadId);
  const cleanPersonId = bareWorldPersonId(entityRef ?? personId);
  assertIsoTimestamp("learned name learnedAt", learnedAt);
  assertNonEmpty("learned name sourceRef", sourceRef);
  const cleanSource = sourceRef.trim().slice(0, 240);
  const epoch = threadLifeEpoch(db, threadId) ?? "";
  const existing = db.prepare(`
    SELECT learned_at,source_ref FROM thread_known_world_person_names
    WHERE thread_id=? AND person_id=? AND learned_at>=?
    ORDER BY learned_at DESC LIMIT 1
  `).get(threadId, cleanPersonId, epoch);
  if (existing !== undefined) {
    return Object.freeze({
      threadId,
      personId: cleanPersonId,
      entityRef: `world_person:${cleanPersonId}`,
      learnedAt: existing.learned_at,
      sourceRef: existing.source_ref,
      inserted: false,
    });
  }
  const inserted = db.prepare(`
    INSERT INTO thread_known_world_person_names(thread_id,person_id,learned_at,source_ref)
    VALUES (?,?,?,?) ON CONFLICT DO NOTHING
  `).run(threadId, cleanPersonId, learnedAt, cleanSource).changes === 1;
  return Object.freeze({
    threadId,
    personId: cleanPersonId,
    entityRef: `world_person:${cleanPersonId}`,
    learnedAt,
    sourceRef: cleanSource,
    inserted,
  });
}

export function hasLearnedWorldPersonName(db, { threadId, entityRef = null, personId = null, at = null } = {}) {
  if (typeof threadId !== "string" || !threadId) return false;
  if (!worldTableExists(db, "thread_known_world_person_names")) return false;
  const raw = entityRef ?? personId;
  if (typeof raw !== "string" || !raw.trim()) return false;
  const cleanId = raw.trim().startsWith("world_person:") ? raw.trim().slice("world_person:".length) : raw.trim();
  const epoch = threadLifeEpoch(db, threadId) ?? "";
  const row = at === null
    ? db.prepare("SELECT 1 FROM thread_known_world_person_names WHERE thread_id=? AND person_id=? AND learned_at>=? LIMIT 1")
      .get(threadId, cleanId, epoch)
    : db.prepare("SELECT 1 FROM thread_known_world_person_names WHERE thread_id=? AND person_id=? AND learned_at>=? AND learned_at<=? LIMIT 1")
      .get(threadId, cleanId, epoch, at);
  return row !== undefined;
}

// Single batched IN lookup for cached presence reads (0 queries for own-household homes).
export function batchKnownNamesForViewer(db, { viewerThreadId, hereRef, at, people, cache }) {
  if (viewerThreadId === null || people.length === 0 || !worldTableExists(db, "thread_known_world_person_names")) {
    return new Set();
  }
  const needLookup = people
    .filter((p) => p.nameKnownToViewer === undefined && !(p.visibility === "private" && p.ownerThreadId === viewerThreadId))
    .map((p) => p.personId);
  if (needLookup.length === 0) return new Set();
  const key = `known\0${viewerThreadId}\0${hereRef}\0${at}`;
  if (cache?.placePeople instanceof Map && cache.placePeople.has(key)) {
    return cache.placePeople.get(key);
  }
  const epoch = threadLifeEpoch(db, viewerThreadId) ?? "";
  const slots = needLookup.map(() => "?").join(",");
  const rows = db.prepare(`
    SELECT DISTINCT person_id FROM thread_known_world_person_names
    WHERE thread_id=? AND person_id IN (${slots}) AND learned_at>=? AND learned_at<=?
  `).all(viewerThreadId, ...needLookup, epoch, at);
  const found = new Set(rows.map((r) => r.person_id));
  if (cache?.placePeople instanceof Map) cache.placePeople.set(key, found);
  return found;
}

// Record how an adult talk with a World person struck this Thread (append-only,
// separate from `thread_happenings` reading='live' so it never crowds LIVE_LIMIT).
export function recordWorldPersonTone(db, { threadId, entityRef = null, personId = null, at, struck, sourceRef } = {}) {
  assertId("world person tone threadId", threadId);
  const cleanPersonId = bareWorldPersonId(entityRef ?? personId);
  assertIsoTimestamp("world person tone at", at);
  assertNonEmpty("world person tone sourceRef", sourceRef);
  const cleanStruck = typeof struck === "string" ? struck.trim() : "";
  if (TONES.struck[cleanStruck] === undefined) {
    throw new TypeError(`world person tone struck "${struck}" is invalid`);
  }
  const cleanSource = sourceRef.trim().slice(0, 240);
  const inserted = db.prepare(`
    INSERT INTO thread_world_person_tones(thread_id,person_id,at,source_ref,struck)
    VALUES (?,?,?,?,?) ON CONFLICT DO NOTHING
  `).run(threadId, cleanPersonId, at, cleanSource, cleanStruck).changes === 1;
  return Object.freeze({
    threadId,
    personId: cleanPersonId,
    entityRef: `world_person:${cleanPersonId}`,
    at,
    struck: cleanStruck,
    tone: TONES.struck[cleanStruck],
    sourceRef: cleanSource,
    inserted,
  });
}

// Read adult talk tones for one World person (PK prefix seek, epoch-clamped).
export function listWorldPersonTones(db, threadId, entityRef, { before, limit = 48 } = {}) {
  assertId("world person tones threadId", threadId);
  assertId("world person tones entityRef", entityRef);
  assertIsoTimestamp("world person tones before", before);
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 96) {
    throw new TypeError("world person tones limit must be 1-96");
  }
  if (!worldTableExists(db, "thread_world_person_tones")) return Object.freeze([]);
  const cleanPersonId = bareWorldPersonId(entityRef);
  const epoch = threadLifeEpoch(db, threadId) ?? "";
  if (epoch >= before) return Object.freeze([]);
  const rows = db.prepare(`
    SELECT at,struck,source_ref FROM thread_world_person_tones
    WHERE thread_id=? AND person_id=? AND at>=? AND at<?
    ORDER BY at DESC,source_ref DESC LIMIT ?
  `).all(threadId, cleanPersonId, epoch, before, limit);
  return Object.freeze(rows.map((row) => Object.freeze({
    at: row.at,
    struck: row.struck,
    tone: TONES.struck[row.struck],
    sourceRef: row.source_ref,
  })));
}
