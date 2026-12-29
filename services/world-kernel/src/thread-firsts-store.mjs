// Role in Fibre: Append-only, epoch-clamped store for a Thread's lived firsts
// (E1, docs/operations/exploration-and-caution-design.md): first place visited,
// first neighbourhood entered, first kind of place visited, first person met
// (Thread, non-household World person, or human visitor), and first doing.
//
// Indexed on `(thread_id, first_at DESC, kind)` for cheap 7-day novelty reads
// (~2–10 rows/frame, memoized in BodyReadCache.firsts) and PK-prefixed on
// `(thread_id, kind, target_key, first_at)` for 1-query unvisited-known-place
// lookups in Flight Plan (zero `current_situation_records` scans).
// Provider-neutral and Cloudflare DO safe.
import { assertId, assertIsoTimestamp, assertNonEmpty } from "./persistence-common.mjs";
import { threadLifeEpoch, worldTableExists } from "./world-state-storage.mjs";
import { getWorldPublicPlace, listKnownWorldPublicPlaces, pursuitsOf } from "./live-world-geography.mjs";
import { foldPrivatePlaceRoot } from "./place-presence.mjs";
import { doingKey } from "./could-bring.mjs";

export const THREAD_FIRST_KINDS = Object.freeze([
  "place",
  "neighbourhood",
  "place_kind",
  "person",
  "doing",
]);

export const FIRST_FLAVOUR_OF = Object.freeze({
  place: "places",
  neighbourhood: "places",
  place_kind: "places",
  person: "people",
  doing: "making",
});

const GENERIC_PLACE_KINDS = new Set(["place", "public_venue", "city", "sub_city", "neighbourhood", "residence"]);

export const THREAD_FIRSTS_SQL = `
    CREATE TABLE IF NOT EXISTS thread_firsts (
      thread_id TEXT NOT NULL,
      kind TEXT NOT NULL CHECK (kind IN ('place','neighbourhood','place_kind','person','doing')),
      target_key TEXT NOT NULL CHECK (length(target_key) BETWEEN 1 AND 200),
      first_at TEXT NOT NULL,
      source_ref TEXT NOT NULL CHECK (length(source_ref) BETWEEN 1 AND 200),
      PRIMARY KEY (thread_id, kind, target_key, first_at),
      FOREIGN KEY (thread_id) REFERENCES threads(thread_id)
    ) STRICT, WITHOUT ROWID;
    CREATE INDEX IF NOT EXISTS idx_thread_firsts_time
      ON thread_firsts (thread_id, first_at DESC, kind);
    CREATE TRIGGER IF NOT EXISTS thread_firsts_no_update
      BEFORE UPDATE ON thread_firsts BEGIN
        SELECT RAISE(ABORT, 'thread_firsts is append-only');
      END;
    CREATE TRIGGER IF NOT EXISTS thread_firsts_no_delete
      BEFORE DELETE ON thread_firsts BEGIN
        SELECT RAISE(ABORT, 'thread_firsts is append-only');
      END;
`;

export function createThreadFirstsTables(database) {
  database.exec(THREAD_FIRSTS_SQL);
}

const cleanKey = (value) => String(value ?? "").trim().replace(/\s+/gu, " ").slice(0, 200);
const slugPart = (value) => String(value ?? "").trim().toLowerCase().replace(/\s+/gu, " ").slice(0, 120);

// Record one first for `threadId` (append-only, idempotent within the current
// life epoch, re-discoverable in a new life epoch after re-genesis).
export function recordThreadFirst(database, { threadId, kind, targetKey, firstAt, sourceRef } = {}) {
  assertId("thread first threadId", threadId);
  if (!THREAD_FIRST_KINDS.includes(kind)) {
    throw new TypeError(`thread first kind "${kind}" is invalid`);
  }
  assertNonEmpty("thread first targetKey", targetKey);
  assertIsoTimestamp("thread first firstAt", firstAt);
  assertNonEmpty("thread first sourceRef", sourceRef);
  const cleanTarget = cleanKey(targetKey);
  const cleanSource = cleanKey(sourceRef);
  if (!worldTableExists(database, "thread_firsts")) {
    return Object.freeze({ threadId, kind, targetKey: cleanTarget, firstAt, sourceRef: cleanSource, inserted: false });
  }
  const epoch = threadLifeEpoch(database, threadId) ?? "";
  if (epoch !== "" && firstAt < epoch) {
    return Object.freeze({ threadId, kind, targetKey: cleanTarget, firstAt, sourceRef: cleanSource, inserted: false });
  }
  const existing = database.prepare(`
    SELECT first_at,source_ref FROM thread_firsts
    WHERE thread_id=? AND kind=? AND target_key=? AND first_at>=?
    ORDER BY first_at ASC LIMIT 1
  `).get(threadId, kind, cleanTarget, epoch);
  if (existing !== undefined) {
    return Object.freeze({
      threadId,
      kind,
      targetKey: cleanTarget,
      firstAt: existing.first_at,
      sourceRef: existing.source_ref,
      inserted: false,
    });
  }
  const inserted = database.prepare(`
    INSERT INTO thread_firsts(thread_id,kind,target_key,first_at,source_ref)
    VALUES (?,?,?,?,?) ON CONFLICT DO NOTHING
  `).run(threadId, kind, cleanTarget, firstAt, cleanSource).changes === 1;
  return Object.freeze({
    threadId,
    kind,
    targetKey: cleanTarget,
    firstAt,
    sourceRef: cleanSource,
    inserted,
  });
}

function readWorldPlaceJson(database, placeRef) {
  if (typeof placeRef !== "string" || !placeRef.startsWith("wpl_")) return null;
  if (!worldTableExists(database, "world_places")) return null;
  const row = database.prepare("SELECT record_json FROM world_places WHERE place_ref=?").get(placeRef);
  return row === undefined ? null : JSON.parse(row.record_json);
}

// Record arrival firsts (`place`, `neighbourhood`, `place_kind`, plus `doing`
// when the enacted stop names one) when a Thread arrives at a public venue or
// another Thread's home. Never treats a Thread's own private home (or its
// rooms/yard) as a novel place discovery, though an explicit stop `doing` still counts.
export function recordArrivalFirsts(database, { threadId, placeRef, at, situationId, doing = null } = {}) {
  if (!worldTableExists(database, "thread_firsts")) return Object.freeze([]);
  if (typeof placeRef !== "string" || !placeRef.trim()) return Object.freeze([]);
  const pub = placeRef.startsWith("wpl_") ? getWorldPublicPlace(database, placeRef) : null;
  const raw = pub === null ? readWorldPlaceJson(database, placeRef) : null;

  const inserted = [];
  const tryRecord = (kind, targetKey) => {
    if (!targetKey) return;
    const res = recordThreadFirst(database, { threadId, kind, targetKey, firstAt: at, sourceRef: situationId });
    if (res.inserted) inserted.push(res);
  };

  if (typeof doing === "string" && doing.trim()) {
    const trimmedDoing = doing.trim();
    const isPursuit = pub === null || pursuitsOf(pub).includes(trimmedDoing);
    if (isPursuit) {
      const key = doingKey(trimmedDoing);
      if (key !== "doing:") tryRecord("doing", key);
    }
  }

  if (pub === null && raw === null) return Object.freeze(inserted);

  // A Thread's own private home/rooms/yard are home base, not a first discovery.
  if (pub === null && raw.placeKind === "place" && raw.ownerThreadId === threadId) {
    return Object.freeze(inserted);
  }

  // 1. Canonical place key: physicalVenue.ref for public venues, folded home root for visited homes.
  const placeKey = pub?.physicalVenue?.ref
    ?? (raw?.placeKind === "place" ? (foldPrivatePlaceRoot(database, raw)?.ref ?? placeRef) : placeRef);
  tryRecord("place", placeKey);

  // 2. Neighbourhood (prefer shared neighbourhood wpl_ ref when parentRef is a neighbourhood).
  const parentRef = pub?.parentRef ?? raw?.parentRef ?? null;
  const parentPlace = typeof parentRef === "string" && parentRef.startsWith("wpl_")
    ? readWorldPlaceJson(database, parentRef)
    : null;
  if (parentPlace?.placeKind === "neighbourhood") {
    tryRecord("neighbourhood", parentPlace.ref);
  } else {
    const hoodName = slugPart(pub?.discovery?.neighbourhood ?? pub?.neighbourhood ?? raw?.neighbourhood ?? "");
    const cityName = slugPart(pub?.locality ?? raw?.locality ?? "");
    if (hoodName) tryRecord("neighbourhood", `neighbourhood:${cityName}:${hoodName}`);
  }

  // 3. Venue kind (authored kind on public venues, or specific non-generic placeKind).
  const rawKind = slugPart(pub?.discovery?.kind ?? "");
  const fallbackKind = slugPart(pub?.placeKind ?? raw?.placeKind ?? "");
  const venueKind = rawKind && !GENERIC_PLACE_KINDS.has(rawKind)
    ? rawKind
    : (fallbackKind && !GENERIC_PLACE_KINDS.has(fallbackKind) ? fallbackKind : "");
  if (venueKind) tryRecord("place_kind", venueKind);

  return Object.freeze(inserted);
}

function isOwnHouseholdWorldPerson(database, threadId, entityRef) {
  if (!worldTableExists(database, "world_people")) return false;
  const bare = entityRef.startsWith("world_person:") ? entityRef.slice("world_person:".length) : entityRef;
  if (!bare.startsWith("person_hh_")) return false;
  const row = database.prepare("SELECT 1 FROM world_people WHERE scope_ref=? AND person_id=?")
    .get(`household:${threadId}`, bare);
  return row !== undefined;
}

// Record first-meeting `person` entries when an Encounter Story records a
// conversation with another Thread or a non-household World person.
export function recordStoryFirstMeetings(database, { encounterId, occurredAt, threadPresence = [], story } = {}) {
  if (!worldTableExists(database, "thread_firsts")) return Object.freeze([]);
  const beats = Array.isArray(story?.beats) ? story.beats : [];
  const speakers = new Set(
    beats.filter((b) => b?.kind === "utterance" && typeof b.actorThreadId === "string").map((b) => b.actorThreadId),
  );
  if (speakers.size === 0) return Object.freeze([]);

  const inserted = [];
  const presentIds = [...new Set(threadPresence.map((p) => p?.threadId).filter((id) => typeof id === "string"))];

  // Thread-to-Thread exchange: record each counterpart as a first person met.
  if (presentIds.length >= 2) {
    for (const selfId of presentIds) {
      for (const otherId of presentIds) {
        if (otherId === selfId) continue;
        const res = recordThreadFirst(database, {
          threadId: selfId,
          kind: "person",
          targetKey: `thread:${otherId}`,
          firstAt: occurredAt,
          sourceRef: encounterId,
        });
        if (res.inserted) inserted.push(res);
      }
    }
  }

  // World-person talk: record non-household World people featured in the exchange.
  const featured = new Set(
    beats.flatMap((b) => (Array.isArray(b?.featuring) ? b.featuring : []))
      .filter((ref) => typeof ref === "string" && ref.startsWith("world_person:")),
  );
  if (featured.size > 0) {
    for (const speakerId of speakers) {
      for (const entityRef of featured) {
        if (isOwnHouseholdWorldPerson(database, speakerId, entityRef)) continue;
        const res = recordThreadFirst(database, {
          threadId: speakerId,
          kind: "person",
          targetKey: entityRef,
          firstAt: occurredAt,
          sourceRef: encounterId,
        });
        if (res.inserted) inserted.push(res);
      }
    }
  }

  return Object.freeze(inserted);
}

// Record first meeting with a human visitor (`human:<visitorPrincipal>`).
export function recordHumanMeetingFirst(database, { threadId, visitorPrincipal, occurredAt, encounterRef } = {}) {
  if (!worldTableExists(database, "thread_firsts")) return null;
  return recordThreadFirst(database, {
    threadId,
    kind: "person",
    targetKey: `human:${visitorPrincipal}`,
    firstAt: occurredAt,
    sourceRef: encounterRef,
  });
}

// 1 indexed range query on `idx_thread_firsts_time` for recent firsts (epoch-clamped).
export function listRecentFirsts(database, threadId, { since, until, limit = 48 } = {}) {
  assertId("recent firsts threadId", threadId);
  assertIsoTimestamp("recent firsts since", since);
  assertIsoTimestamp("recent firsts until", until);
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 128) {
    throw new TypeError("recent firsts limit must be 1-128");
  }
  if (!worldTableExists(database, "thread_firsts")) return Object.freeze([]);
  const epoch = threadLifeEpoch(database, threadId) ?? "";
  const floor = epoch !== "" && epoch > since ? epoch : since;
  if (floor > until) return Object.freeze([]);
  const rows = database.prepare(`
    SELECT kind,target_key,first_at,source_ref
    FROM thread_firsts
    WHERE thread_id=? AND first_at>=? AND first_at<=?
    ORDER BY first_at DESC,kind ASC,target_key ASC LIMIT ?
  `).all(threadId, floor, until, limit);
  return Object.freeze(rows.map((row) => Object.freeze({
    kind: row.kind,
    flavour: FIRST_FLAVOUR_OF[row.kind],
    targetKey: row.target_key,
    at: row.first_at,
    sourceRef: row.source_ref,
  })));
}

// 7-day novelty read grouped by exploration flavour (`places`, `people`, `ideas`,
// `making`), memoized per pass in `cache.firsts`.
export function listRecentFirstsByFlavour(database, threadId, { since, until, limit = 48, cache = null } = {}) {
  const key = `${threadId}\0${since}\0${until}\0${limit}`;
  if (cache?.firsts instanceof Map && cache.firsts.has(key)) {
    return cache.firsts.get(key);
  }
  const all = listRecentFirsts(database, threadId, { since, until, limit });
  const places = [];
  const people = [];
  const ideas = [];
  const making = [];
  for (const item of all) {
    if (item.flavour === "places") places.push(item);
    else if (item.flavour === "people") people.push(item);
    else if (item.flavour === "ideas") ideas.push(item);
    else if (item.flavour === "making") making.push(item);
  }
  const grouped = Object.freeze({
    places: Object.freeze(places),
    people: Object.freeze(people),
    ideas: Object.freeze(ideas),
    making: Object.freeze(making),
    all,
  });
  if (cache?.firsts instanceof Map) cache.firsts.set(key, grouped);
  return grouped;
}

// 1 PK prefix seek returning all visited place keys in this life epoch.
// Unary `+first_at` keeps SQLite on the PK `(thread_id, kind, target_key, first_at)`
// so only `kind='place'` rows are read in `target_key` order without a temp B-tree.
export function visitedPlaceKeysForThread(database, threadId) {
  assertId("visited places threadId", threadId);
  if (!worldTableExists(database, "thread_firsts")) return new Set();
  const epoch = threadLifeEpoch(database, threadId) ?? "";
  const rows = database.prepare(`
    SELECT DISTINCT target_key FROM thread_firsts
    WHERE thread_id=? AND kind='place' AND +first_at>=?
  `).all(threadId, epoch);
  return new Set(rows.map((r) => r.target_key));
}

// 1 PK prefix seek returning all doing-first target keys (`doing:<slug>`) in this life epoch.
export function doneDoingKeysForThread(database, threadId) {
  assertId("done doings threadId", threadId);
  if (!worldTableExists(database, "thread_firsts")) return new Set();
  const epoch = threadLifeEpoch(database, threadId) ?? "";
  const rows = database.prepare(`
    SELECT DISTINCT target_key FROM thread_firsts
    WHERE thread_id=? AND kind='doing' AND +first_at>=?
  `).all(threadId, epoch);
  return new Set(rows.map((r) => r.target_key));
}

function normalizeMetPartyKey(raw) {
  if (typeof raw !== "string") return null;
  const party = raw.trim();
  if (!party) return null;
  if (party.startsWith("world_person:") || party.startsWith("thread:") || party.startsWith("human:")) {
    return party;
  }
  if (party.startsWith("person_hh_") || party.startsWith("person_pl_")) {
    return `world_person:${party}`;
  }
  if (party.startsWith("thr_")) return `thread:${party}`;
  if (party.startsWith("person_")) return `human:${party}`;
  return null;
}

// Canonical keys (`world_person:<id>`, `thread:<id>`, `human:<principal>`) of
// everyone this Thread has met in its current life epoch: first meetings,
// learned names, perceived regard, world-person tones, and own household.
// Each source uses its PK or covering index (0 table scans, 0 temp B-trees).
export function metPeopleKeysForThread(database, threadId) {
  assertId("met people threadId", threadId);
  const epoch = threadLifeEpoch(database, threadId) ?? "";
  const met = new Set();

  if (worldTableExists(database, "thread_firsts")) {
    for (const row of database.prepare(`
      SELECT DISTINCT target_key FROM thread_firsts
      WHERE thread_id=? AND kind='person' AND +first_at>=?
    `).all(threadId, epoch)) {
      const key = normalizeMetPartyKey(row.target_key);
      if (key !== null) met.add(key);
    }
  }

  if (worldTableExists(database, "thread_known_world_person_names")) {
    for (const row of database.prepare(`
      SELECT DISTINCT person_id FROM thread_known_world_person_names
      WHERE thread_id=? AND +learned_at>=?
    `).all(threadId, epoch)) {
      met.add(`world_person:${row.person_id}`);
    }
  }

  if (worldTableExists(database, "thread_world_person_tones")) {
    for (const row of database.prepare(`
      SELECT DISTINCT person_id FROM thread_world_person_tones
      WHERE thread_id=? AND +at>=?
    `).all(threadId, epoch)) {
      met.add(`world_person:${row.person_id}`);
    }
  }

  if (worldTableExists(database, "thread_happenings")) {
    for (const row of database.prepare(`
      SELECT DISTINCT party FROM thread_happenings
      WHERE thread_id=? AND reading='regard' AND +at>=?
    `).all(threadId, epoch)) {
      const key = normalizeMetPartyKey(row.party);
      if (key !== null) met.add(key);
    }
  }

  if (worldTableExists(database, "world_people")) {
    for (const row of database.prepare(`
      SELECT person_id,recorded_at FROM world_people
      WHERE scope_ref=?
    `).all(`household:${threadId}`)) {
      if (epoch === "" || row.recorded_at >= epoch) {
        met.add(`world_person:${row.person_id}`);
      }
    }
  }

  return met;
}

// Known public places this Thread has never visited in its current life epoch
// (for Flight Plan offerings). Uses 1 PK prefix seek on `thread_firsts` instead
// of scanning `current_situation_records`.
export function listUnvisitedKnownPlaces(database, threadId, { limit = 12, nearParentRef = null } = {}) {
  assertId("unvisited places threadId", threadId);
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 48) {
    throw new TypeError("unvisited places limit must be 1-48");
  }
  const visited = visitedPlaceKeysForThread(database, threadId);
  const fetchLimit = Math.min(64, Math.max(limit * 3, 48));
  const known = listKnownWorldPublicPlaces(database, threadId, { limit: fetchLimit, nearParentRef });
  const unvisited = [];
  for (const place of known) {
    const venueRef = place.physicalVenue?.ref ?? null;
    if ((venueRef !== null && visited.has(venueRef)) || visited.has(place.ref)) continue;
    unvisited.push(place);
    if (unvisited.length >= limit) break;
  }
  return Object.freeze(unvisited);
}
