// Role in Fibre: Durable World physics store for World people (`world_people`
// and append-only `world_person_facts`, `docs/operations/world-people-design.md`,
// P0/P1). A World person is a small World record — never a mind or pseudo-Thread.
//
// Physics only (AGENTS.md): stores who is anchored to a home (private) or public
// place (public), their authored presence windows (or derived-backfill windows
// for older labs), what they hold, and dated World facts. Behaviour never lives
// here. Provider-neutral and Cloudflare DO safe (zero `node:fs` or wall-clock).
import { civilParts, isTimeZone } from "#core/src/civil-time.mjs";
import { HAPPENINGS, TONES } from "#core/src/happening.mjs";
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
import { normalizeVenueSchedule } from "./venue-schedule.mjs";
import { IDENTITY_CONCERNS, MAX_IDENTITY_CONCERNS } from "./identity-provenance-domain.mjs";
import { householdMemberPartyId } from "./childhood-household-relations.mjs";
import { dayOf } from "./household-presence.mjs";
import { isInsidePrivatePlace } from "./place-presence.mjs";
import {
  THREAD_KNOWN_WORLD_PERSON_NAMES_SQL,
  batchKnownNamesForViewer,
  hasLearnedWorldPersonName,
  learnWorldPersonName,
} from "./world-people-names.mjs";

export { hasLearnedWorldPersonName, learnWorldPersonName };

export const NEIGHBOURHOOD_PEOPLE_SCHEMA = "fibre.neighbourhood-people.v1";
export const PRESENCE_SOURCES = Object.freeze(["authored", "derived-backfill"]);
export const WORLD_PERSON_VISIBILITIES = Object.freeze(["private", "public"]);

const ALL_DAYS = Object.freeze([0, 1, 2, 3, 4, 5, 6]);
const WEEKDAYS = Object.freeze([1, 2, 3, 4, 5]);
const WORKDAYS = Object.freeze([1, 2, 3, 4, 5, 6]);
const WEEKEND = Object.freeze([0, 6]);
const WEEKDAY_NUM = Object.freeze({
  Sunday: 0, Monday: 1, Tuesday: 2, Wednesday: 3, Thursday: 4, Friday: 5, Saturday: 6,
});

// Matches `household-presence.mjs` STAYS_HOME (1/7 deterministic day-in-seven draw).
const DERIVED_WORKER_STAYS_HOME = 1 / 7;

const digestOf = (value) => `sha256:${sha256(canonicalJson(value))}`;
const cleanText = (value, max) => {
  if (typeof value !== "string") return null;
  const trimmed = value.trim().replace(/\s+/gu, " ");
  if (!trimmed) return null;
  return trimmed.length <= max ? trimmed : `${trimmed.slice(0, max - 1).trimEnd()}…`;
};

function parseClockMinutes(hhmm) {
  const [hh, mm] = String(hhmm).split(":").map(Number);
  return hh * 60 + mm;
}

function deterministicDraw(seedObj) {
  return Number.parseInt(sha256(canonicalJson(seedObj)).slice(0, 8), 16) / 0x100000000;
}

// Install-only DDL for `world_people` and `world_person_facts`.
// Called from `createLiveWorldGeographyTables` during World schema setup.
export function createWorldPeopleTables(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS world_people(
      scope_ref TEXT NOT NULL,
      person_id TEXT NOT NULL,
      here_ref TEXT NOT NULL,
      visibility TEXT NOT NULL CHECK(visibility IN ('private','public')),
      owner_thread_id TEXT,
      display_name TEXT NOT NULL,
      role TEXT NOT NULL,
      presence_source TEXT NOT NULL CHECK(presence_source IN ('authored','derived-backfill')),
      source_relation_id TEXT,
      recorded_at TEXT NOT NULL,
      record_json TEXT NOT NULL CHECK(json_valid(record_json)),
      record_digest TEXT NOT NULL CHECK(record_digest LIKE 'sha256:%'),
      PRIMARY KEY(scope_ref,person_id)
    ) STRICT, WITHOUT ROWID;
    CREATE INDEX IF NOT EXISTS idx_world_people_here
      ON world_people(here_ref,scope_ref,person_id);

    CREATE TABLE IF NOT EXISTS world_person_facts(
      person_id TEXT NOT NULL,
      at TEXT NOT NULL,
      fact_id TEXT NOT NULL,
      fact TEXT NOT NULL,
      source_ref TEXT NOT NULL,
      recorded_at TEXT NOT NULL,
      PRIMARY KEY(person_id,at,fact_id)
    ) STRICT, WITHOUT ROWID;
    CREATE TRIGGER IF NOT EXISTS world_person_facts_no_update
      BEFORE UPDATE ON world_person_facts
      BEGIN SELECT RAISE(ABORT,'world_person_facts is append-only'); END;
    CREATE TRIGGER IF NOT EXISTS world_person_facts_no_delete
      BEFORE DELETE ON world_person_facts
      BEGIN SELECT RAISE(ABORT,'world_person_facts is append-only'); END;
    ${THREAD_KNOWN_WORLD_PERSON_NAMES_SQL}
  `);
}

export function placePersonId({ hereRef, name, role }) {
  assertId("place person hereRef", hereRef);
  const cleanName = String(name ?? "").trim().toLowerCase();
  const cleanRole = String(role ?? "").trim().toLowerCase().replace(/[^a-z0-9]+/gu, "_").replace(/^_|_$/gu, "");
  if (!cleanName || !cleanRole) throw new TypeError("place person requires name and role");
  return `person_pl_${sha256(canonicalJson({ hereRef, name: cleanName, role: cleanRole })).slice(0, 24)}`;
}

// Backfill presence windows mirroring today's `membersHomeAt` (`household-presence.mjs`).
// Used ONLY when Birth Center did not author explicit `presenceWindows` (older labs).
// Always stamped `presenceSource: "derived-backfill"`. Never add new role -> hours rules here.
export function derivedHouseholdPresenceWindows(dailySchedule) {
  if (dailySchedule === "works") {
    return Object.freeze([
      Object.freeze({ days: [0], from: "00:00", to: "23:59" }),
      Object.freeze({ days: [...WORKDAYS], from: "18:00", to: "07:00" }),
    ]);
  }
  if (dailySchedule === "studies") {
    return Object.freeze([
      Object.freeze({ days: [...WEEKEND], from: "00:00", to: "23:59" }),
      Object.freeze({ days: [...WEEKDAYS], from: "13:00", to: "07:00" }),
    ]);
  }
  return Object.freeze([
    Object.freeze({ days: [...ALL_DAYS], from: "00:00", to: "23:59" }),
  ]);
}

function normalizeHolds(rawHolds) {
  if (!Array.isArray(rawHolds) || rawHolds.length === 0) return Object.freeze([]);
  const out = [];
  const seen = new Set();
  for (const item of rawHolds) {
    if (!item || typeof item !== "object") continue;
    const claim = cleanText(item.claim, 300);
    if (!claim) continue;
    const key = claim.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const concerns = Array.isArray(item.concerns)
      ? [...new Set(item.concerns.filter((c) => IDENTITY_CONCERNS.includes(c)))].slice(0, MAX_IDENTITY_CONCERNS)
      : [];
    out.push(Object.freeze({ claim, concerns: Object.freeze(concerns) }));
    if (out.length >= 4) break;
  }
  return Object.freeze(out);
}

// Validate & freeze the lived childhood history emitted by Birth Center's
// `childhood-bonds.mjs` (`historyOf`): stays, met moments, perceived regard,
// and pair acts. Kept inside the household member's `world_people` row so
// day-1 social Body reads cost 0 extra tables and 0 extra row reads.
function normalizeChildhoodHistory(raw) {
  if (raw === null || raw === undefined) return null;
  if (typeof raw !== "object" || Array.isArray(raw)) {
    throw new TypeError("world person childhoodHistory must be a plain object or null");
  }
  const isoOrNull = (value) => {
    if (typeof value !== "string" || !value.trim()) return null;
    const ms = Date.parse(value);
    return Number.isFinite(ms) ? value.trim() : null;
  };
  const stays = [];
  for (const stay of Array.isArray(raw.stays) ? raw.stays : []) {
    const from = isoOrNull(stay?.from);
    const to = isoOrNull(stay?.to);
    if (from === null || to === null || Date.parse(to) <= Date.parse(from)) continue;
    stays.push(Object.freeze({ from, to }));
    if (stays.length >= 16) break;
  }
  const met = [];
  for (const item of Array.isArray(raw.met) ? raw.met : []) {
    const at = isoOrNull(item?.at);
    const turns = Number(item?.turns);
    if (at === null || !Number.isInteger(turns) || turns < 1) continue;
    met.push(Object.freeze({ at, turns: Math.min(20, turns) }));
    if (met.length >= 256) break;
  }
  const regard = [];
  for (const item of Array.isArray(raw.regard) ? raw.regard : []) {
    const at = isoOrNull(item?.at);
    const act = typeof item?.act === "string" ? item.act.trim() : "";
    const by = item?.by;
    if (at === null || HAPPENINGS[act]?.self?.lift === undefined || (by !== "self" && by !== "them")) continue;
    const witnesses = Number.isInteger(item?.witnesses) && item.witnesses >= 0 ? Math.min(32, item.witnesses) : 0;
    regard.push(Object.freeze({ at, act, by, witnesses }));
    if (regard.length >= 128) break;
  }
  const acts = [];
  for (const item of Array.isArray(raw.acts) ? raw.acts : []) {
    const at = isoOrNull(item?.at);
    const act = cleanText(item?.act, 60);
    const by = item?.by;
    const door = cleanText(item?.door, 40);
    if (at === null || act === null || door === null || (by !== "self" && by !== "them")) continue;
    acts.push(Object.freeze({ at, act, by, door }));
    if (acts.length >= 128) break;
  }
  const felt = [];
  for (const item of Array.isArray(raw.felt) ? raw.felt : []) {
    const at = isoOrNull(item?.at);
    const struck = typeof item?.struck === "string" ? item.struck.trim() : "";
    if (at === null || TONES.struck[struck] === undefined) continue;
    felt.push(Object.freeze({ at, struck }));
    if (felt.length >= 256) break;
  }
  return Object.freeze({
    stays: Object.freeze(stays),
    met: Object.freeze(met),
    regard: Object.freeze(regard),
    acts: Object.freeze(acts),
    felt: Object.freeze(felt),
  });
}

// Convert venue-schedule windows into minute ranges per weekday (0..6),
// splitting overnight windows across midnight into day[from..1440) + nextDay[0..to).
function dayIntervalsOf(windows) {
  const byDay = Array.from({ length: 7 }, () => []);
  for (const win of windows) {
    const from = parseClockMinutes(win.from);
    const to = parseClockMinutes(win.to);
    for (const day of win.days) {
      if (to > from) {
        byDay[day].push([from, to === 1439 ? 1440 : to]);
      } else {
        byDay[day].push([from, 1440]);
        byDay[(day + 1) % 7].push([0, to]);
      }
    }
  }
  return byDay;
}

// Validate that every interval of `presenceWindows` falls inside `openingHours`.
export function windowsWithinOpeningHours(presenceWindows, openingHours) {
  const normPresence = normalizeVenueSchedule({ openingHours: presenceWindows }).openingHours;
  const normOpening = normalizeVenueSchedule({ openingHours }).openingHours;
  const pDays = dayIntervalsOf(normPresence);
  const oDays = dayIntervalsOf(normOpening);
  for (let day = 0; day < 7; day += 1) {
    const open = oDays[day];
    for (const [start, end] of pDays[day]) {
      // Check full coverage by merging overlapping open ranges on this weekday.
      const merged = open
        .map(([a, b]) => [a, b])
        .sort((a, b) => a[0] - b[0]);
      let covered = start;
      for (const [a, b] of merged) {
        if (b <= covered) continue;
        if (a > covered) break;
        covered = Math.max(covered, b);
        if (covered >= end) break;
      }
      if (covered < end) return false;
    }
  }
  return true;
}

// Evaluate whether local civil time at `(at, timeZone)` falls inside `presenceWindows`.
export function isWithinPresenceWindows(windows, { at, timeZone }) {
  if (!Array.isArray(windows) || windows.length === 0) return false;
  if (!isTimeZone(timeZone)) return false;
  const parts = civilParts(at, timeZone);
  const weekday = WEEKDAY_NUM[parts.weekday];
  if (weekday === undefined) return false;
  const prevWeekday = (weekday + 6) % 7;
  const mins = Number(parts.hour) * 60 + Number(parts.minute);
  for (const win of windows) {
    const from = parseClockMinutes(win.from);
    const to = parseClockMinutes(win.to);
    if (to > from) {
      const end = to === 1439 ? 1440 : to;
      if (win.days.includes(weekday) && mins >= from && mins < end) return true;
    } else {
      // Overnight window: [from, 24:00) on `day`, plus [00:00, to) on `day + 1`.
      if (win.days.includes(weekday) && mins >= from) return true;
      if (win.days.includes(prevWeekday) && mins < to) return true;
    }
  }
  return false;
}

function storedWorldPerson(row, trusted = false) {
  if (!row) return null;
  const value = JSON.parse(row.record_json);
  if (!trusted && (row.record_digest !== digestOf(value) || canonicalJson(value) !== row.record_json)) {
    throw new IntegrityError("world_people failed World record integrity");
  }
  return Object.freeze(value);
}

// Admit one World person into `world_people`. Idempotent on identical records;
// allows upgrading a `derived-backfill` record when `authored` data arrives.
export function admitWorldPerson(db, input) {
  assertPlainObject("world person", input);
  const {
    scopeRef,
    personId,
    hereRef,
    visibility,
    ownerThreadId = null,
    displayName,
    role,
    manner = null,
    presenceWindows,
    presenceSource = "authored",
    absenceRate = 0,
    dailySchedule = null,
    birthYear = null,
    occupation = null,
    holds = [],
    childhoodHistory = null,
    sourceRelationId = null,
    sourcePartyId = null,
    sourceReferences = [],
    recordedAt,
  } = input;

  assertNonEmpty("world person scopeRef", scopeRef);
  assertId("world person personId", personId);
  assertId("world person hereRef", hereRef);
  if (!WORLD_PERSON_VISIBILITIES.includes(visibility)) {
    throw new TypeError("world person visibility must be private or public");
  }
  if (visibility === "private") {
    assertId("private world person ownerThreadId", ownerThreadId);
  } else if (ownerThreadId !== null) {
    throw new TypeError("public world person cannot have ownerThreadId");
  }
  const cleanName = cleanText(displayName, 120);
  const cleanRole = cleanText(role, 120);
  if (!cleanName || !cleanRole) throw new TypeError("world person requires displayName and role");
  if (!PRESENCE_SOURCES.includes(presenceSource)) {
    throw new TypeError("world person presenceSource must be authored or derived-backfill");
  }
  if (typeof absenceRate !== "number" || !Number.isFinite(absenceRate) || absenceRate < 0 || absenceRate >= 1) {
    throw new TypeError("world person absenceRate must be in [0, 1)");
  }
  assertIsoTimestamp("world person recordedAt", recordedAt);
  const normalizedWindows = normalizeVenueSchedule({ openingHours: presenceWindows }).openingHours;
  const normalizedHolds = normalizeHolds(holds);
  const normalizedChildhoodHistory = normalizeChildhoodHistory(childhoodHistory);
  const cleanManner = cleanText(manner, 160);
  const cleanOccupation = cleanText(occupation, 140);
  if (sourceRelationId !== null) assertId("world person sourceRelationId", sourceRelationId);
  if (sourcePartyId !== null) assertId("world person sourcePartyId", sourcePartyId);

  const record = Object.freeze({
    scopeRef: scopeRef.trim(),
    personId,
    entityRef: `world_person:${personId}`,
    hereRef,
    visibility,
    ownerThreadId: ownerThreadId ?? null,
    displayName: cleanName,
    role: cleanRole,
    manner: cleanManner,
    presenceWindows: Object.freeze(normalizedWindows.map((w) => Object.freeze({ ...w, days: Object.freeze([...w.days]) }))),
    presenceSource,
    absenceRate,
    dailySchedule: typeof dailySchedule === "string" ? dailySchedule : null,
    birthYear: Number.isSafeInteger(birthYear) ? birthYear : null,
    occupation: cleanOccupation,
    holds: normalizedHolds,
    ...(normalizedChildhoodHistory === null ? {} : { childhoodHistory: normalizedChildhoodHistory }),
    sourceRelationId: sourceRelationId ?? null,
    sourcePartyId: sourcePartyId ?? personId,
    sourceReferences: Object.freeze([...new Set((Array.isArray(sourceReferences) ? sourceReferences : []).filter((s) => typeof s === "string" && s.trim()))]),
    recordedAt,
  });
  const json = canonicalJson(record);
  const digest = digestOf(record);

  const priorRow = db.prepare(
    "SELECT presence_source,recorded_at,record_json,record_digest FROM world_people WHERE scope_ref=? AND person_id=?",
  ).get(record.scopeRef, record.personId);
  if (priorRow !== undefined) {
    if (priorRow.record_json === json && priorRow.record_digest === digest) {
      return Object.freeze({ ...record, inserted: false, updated: false });
    }
    // Allow refreshing `derived-backfill` -> `authored`, or re-admitting on a newer epoch.
    const sameWithoutTime = (raw) => {
      const { recordedAt: _r, ...rest } = JSON.parse(raw);
      return canonicalJson(rest);
    };
    const isUpgradingBackfill = priorRow.presence_source === "derived-backfill" && record.presenceSource === "authored";
    const isNewerEpoch = Date.parse(record.recordedAt) > Date.parse(priorRow.recorded_at);
    if (!isUpgradingBackfill && !isNewerEpoch && sameWithoutTime(priorRow.record_json) === sameWithoutTime(json)) {
      return Object.freeze({ ...storedWorldPerson(priorRow, worldSchemaReady(db)), inserted: false, updated: false });
    }
    db.prepare(`
      UPDATE world_people
      SET here_ref=?,visibility=?,owner_thread_id=?,display_name=?,role=?,
          presence_source=?,source_relation_id=?,recorded_at=?,record_json=?,record_digest=?
      WHERE scope_ref=? AND person_id=?
    `).run(
      record.hereRef, record.visibility, record.ownerThreadId, record.displayName, record.role,
      record.presenceSource, record.sourceRelationId, record.recordedAt, json, digest,
      record.scopeRef, record.personId,
    );
    return Object.freeze({ ...record, inserted: false, updated: true });
  }

  db.prepare(`
    INSERT INTO world_people(
      scope_ref,person_id,here_ref,visibility,owner_thread_id,display_name,role,
      presence_source,source_relation_id,recorded_at,record_json,record_digest
    ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)
  `).run(
    record.scopeRef, record.personId, record.hereRef, record.visibility, record.ownerThreadId,
    record.displayName, record.role, record.presenceSource, record.sourceRelationId,
    record.recordedAt, json, digest,
  );
  return Object.freeze({ ...record, inserted: true, updated: false });
}

export function appendWorldPersonFact(db, { personId, at, fact, sourceRef, recordedAt }) {
  assertId("world person fact personId", personId);
  assertIsoTimestamp("world person fact at", at);
  const cleanFact = cleanText(fact, 240);
  if (!cleanFact) throw new TypeError("world person fact text is required");
  assertNonEmpty("world person fact sourceRef", sourceRef);
  assertIsoTimestamp("world person fact recordedAt", recordedAt);
  const factId = `wpf_${sha256(canonicalJson({ personId, at, fact: cleanFact, sourceRef: sourceRef.trim() })).slice(0, 24)}`;
  const changes = db.prepare(`
    INSERT INTO world_person_facts(person_id,at,fact_id,fact,source_ref,recorded_at)
    VALUES (?,?,?,?,?,?)
    ON CONFLICT(person_id,at,fact_id) DO NOTHING
  `).run(personId, at, factId, cleanFact, sourceRef.trim(), recordedAt).changes;
  return Object.freeze({ factId, personId, at, fact: cleanFact, sourceRef: sourceRef.trim(), recordedAt, inserted: changes > 0 });
}

export function listWorldPersonFacts(db, personId, { before = null, limit = 3 } = {}) {
  assertId("world person facts personId", personId);
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 16) {
    throw new TypeError("world person facts limit must be 1-16");
  }
  if (!worldTableExists(db, "world_person_facts")) return Object.freeze([]);
  const rows = before === null
    ? db.prepare(`
        SELECT fact_id,person_id,at,fact,source_ref,recorded_at
        FROM world_person_facts WHERE person_id=?
        ORDER BY at DESC,fact_id DESC LIMIT ?
      `).all(personId, limit)
    : db.prepare(`
        SELECT fact_id,person_id,at,fact,source_ref,recorded_at
        FROM world_person_facts WHERE person_id=? AND at<=?
        ORDER BY at DESC,fact_id DESC LIMIT ?
      `).all(personId, before, limit);
  return Object.freeze(rows.map((row) => Object.freeze({
    factId: row.fact_id,
    personId: row.person_id,
    at: row.at,
    fact: row.fact,
    sourceRef: row.source_ref,
    recordedAt: row.recorded_at,
  })));
}

export function resolveHereTimeZone(db, hereRef) {
  if (typeof hereRef !== "string" || !hereRef) return null;
  if (worldTableExists(db, "world_public_places")) {
    const pub = db.prepare(`
      SELECT json_extract(record_json,'$.timeZone') AS tz
      FROM world_public_places WHERE venue_ref=? OR place_ref=? LIMIT 1
    `).get(hereRef, hereRef);
    if (typeof pub?.tz === "string" && isTimeZone(pub.tz)) return pub.tz;
  }
  if (hereRef.startsWith("wpl_") && worldTableExists(db, "world_places")) {
    const row = db.prepare(`
      SELECT json_extract(record_json,'$.timeZone') AS tz
      FROM world_places WHERE place_ref=? LIMIT 1
    `).get(hereRef);
    if (typeof row?.tz === "string" && isTimeZone(row.tz)) return row.tz;
  }
  return null;
}

// Read all `world_people` rows anchored at `hereRef`, memoized per pass in
// `cache.placePeople`. Enforces epoch clamping and private-home door privacy.
// When uncached with `viewerThreadId` + `at`, joins `thread_known_world_person_names`
// in the same query (`nameKnownToViewer`) at 0 extra per-person queries.
export function listWorldPeopleAtHere(db, { hereRef, viewerThreadId = null, at = null, cache = null } = {}) {
  if (typeof hereRef !== "string" || !hereRef) return Object.freeze([]);
  if (!worldTableExists(db, "world_people")) return Object.freeze([]);

  let rawRecords = cache?.placePeople instanceof Map ? cache.placePeople.get(hereRef) : undefined;
  let joinedKnown = null;
  if (rawRecords === undefined) {
    const trusted = worldSchemaReady(db);
    const joinNames = viewerThreadId !== null && at !== null
      && !(cache?.placePeople instanceof Map)
      && worldTableExists(db, "thread_known_world_person_names");
    if (joinNames) {
      const epoch = threadLifeEpoch(db, viewerThreadId) ?? "";
      const rows = db.prepare(`
        SELECT p.record_json,p.record_digest,
          EXISTS(
            SELECT 1 FROM thread_known_world_person_names k
            WHERE k.thread_id=? AND k.person_id=p.person_id AND k.learned_at>=? AND k.learned_at<=?
          ) AS name_known
        FROM world_people p
        WHERE p.here_ref=? ORDER BY p.scope_ref,p.person_id LIMIT 32
      `).all(viewerThreadId, epoch, at, hereRef);
      joinedKnown = new Set();
      rawRecords = Object.freeze(rows.map((row) => {
        const person = storedWorldPerson(row, trusted);
        if (row.name_known === 1) joinedKnown.add(person.personId);
        return person;
      }));
    } else {
      const rows = db.prepare(`
        SELECT record_json,record_digest FROM world_people
        WHERE here_ref=? ORDER BY scope_ref,person_id LIMIT 32
      `).all(hereRef);
      rawRecords = Object.freeze(rows.map((row) => storedWorldPerson(row, trusted)));
      if (cache?.placePeople instanceof Map) cache.placePeople.set(hereRef, rawRecords);
    }
  }

  const visible = [];
  for (const person of rawRecords) {
    if (person.visibility === "private" && person.ownerThreadId) {
      const epoch = threadLifeEpoch(db, person.ownerThreadId);
      if (epoch !== null && person.recordedAt < epoch) continue;
      if (viewerThreadId !== null && viewerThreadId !== person.ownerThreadId) {
        if (!at || !isInsidePrivatePlace(db, {
          placeRef: person.hereRef,
          ownerThreadId: person.ownerThreadId,
          threadId: viewerThreadId,
          at,
        })) {
          continue;
        }
      }
    }
    visible.push(joinedKnown === null
      ? person
      : Object.freeze({ ...person, nameKnownToViewer: (person.visibility === "private" && person.ownerThreadId === viewerThreadId) || joinedKnown.has(person.personId) }));
  }
  return Object.freeze(visible);
}

// Evaluate which World people anchored at `hereRef` are physically present at
// `(at, timeZone)`, attaching latest dated `world_person_facts` (`LIMIT 3`) and
// `nameKnownToViewer` (joined in 1 query when uncached, batched when cached).
// When `timeZone` is omitted/null, resolves it from the place via
// `resolveHereTimeZone` (cached per pass when `cache` is passed). When `limit`
// is provided, stops before reading facts for people past the cap.
export function listPresentWorldPeople(db, {
  hereRef,
  at,
  timeZone = null,
  viewerThreadId = null,
  includeFacts = true,
  limit = null,
  cache = null,
} = {}) {
  if (typeof hereRef !== "string" || !hereRef) return Object.freeze([]);
  assertIsoTimestamp("world people presence at", at);
  if (limit !== null && (!Number.isSafeInteger(limit) || limit < 1 || limit > 32)) {
    throw new TypeError("world people presence limit must be 1-32");
  }
  let zone = typeof timeZone === "string" && isTimeZone(timeZone) ? timeZone : null;
  if (zone === null) {
    const tzKey = `tz\0${hereRef}`;
    if (cache?.placePeople instanceof Map && cache.placePeople.has(tzKey)) {
      zone = cache.placePeople.get(tzKey);
    } else {
      zone = resolveHereTimeZone(db, hereRef);
      if (cache?.placePeople instanceof Map) cache.placePeople.set(tzKey, zone);
    }
  }
  if (!isTimeZone(zone)) return Object.freeze([]);

  const anchored = listWorldPeopleAtHere(db, { hereRef, viewerThreadId, at, cache });
  if (anchored.length === 0) return Object.freeze([]);
  const batchedKnown = batchKnownNamesForViewer(db, { viewerThreadId, hereRef, at, people: anchored, cache });

  const parts = civilParts(at, zone);
  const localDate = `${parts.year}-${parts.month}-${parts.day}`;
  const present = [];
  for (const person of anchored) {
    if (limit !== null && present.length >= limit) break;
    let hereNow = isWithinPresenceWindows(person.presenceWindows, { at, timeZone: zone });
    if (!hereNow && person.presenceSource === "derived-backfill" && person.dailySchedule === "works") {
      // Matches legacy `household-presence.mjs`: ~1 day in 7 a worker stays home.
      hereNow = deterministicDraw({ partyId: person.sourcePartyId ?? person.personId, date: localDate, draw: "stays-home" })
        < DERIVED_WORKER_STAYS_HOME;
    }
    if (!hereNow) continue;
    if (person.absenceRate > 0) {
      const away = deterministicDraw({ personId: person.personId, date: localDate, draw: "world-person-away" }) < person.absenceRate;
      if (away) continue;
    }
    const factsKey = `facts\0${person.personId}\0${at}`;
    let recentFacts = Object.freeze([]);
    if (includeFacts) {
      if (cache?.placePeople instanceof Map && cache.placePeople.has(factsKey)) {
        recentFacts = cache.placePeople.get(factsKey);
      } else {
        recentFacts = listWorldPersonFacts(db, person.personId, { before: at, limit: 3 });
        if (cache?.placePeople instanceof Map) cache.placePeople.set(factsKey, recentFacts);
      }
    }
    const nameKnownToViewer = viewerThreadId !== null && (
      typeof person.nameKnownToViewer === "boolean"
        ? person.nameKnownToViewer
        : ((person.visibility === "private" && person.ownerThreadId === viewerThreadId) || batchedKnown.has(person.personId))
    );
    present.push(Object.freeze({
      personId: person.personId,
      entityRef: person.entityRef,
      sourceRelationId: person.sourceRelationId,
      sourcePartyId: person.sourcePartyId,
      scopeRef: person.scopeRef,
      hereRef: person.hereRef,
      visibility: person.visibility,
      ownerThreadId: person.ownerThreadId,
      displayName: person.displayName,
      role: person.role,
      manner: person.manner,
      holds: person.holds,
      recentFacts,
      presenceSource: person.presenceSource,
      birthYear: person.birthYear,
      occupation: person.occupation,
      nameKnownToViewer,
    }));
  }
  return Object.freeze(present);
}

// 1-row PRIMARY KEY point lookup for a household World person's childhood
// lived history (`world_people`, `scope_ref = household:<threadId>`). Skips
// public regulars cleanly (0 SQL reads) and clamps at `threadLifeEpoch`.
export function getWorldPersonChildhoodHistory(db, { threadId, personId } = {}) {
  if (typeof threadId !== "string" || !threadId || typeof personId !== "string" || !personId) return null;
  const cleanId = personId.startsWith("world_person:") ? personId.slice("world_person:".length) : personId;
  if (!cleanId.startsWith("person_hh_")) return null;
  if (!worldTableExists(db, "world_people")) return null;
  const row = db.prepare(`
    SELECT recorded_at,record_json,record_digest
    FROM world_people
    WHERE scope_ref=? AND person_id=?
  `).get(`household:${threadId}`, cleanId);
  if (row === undefined) return null;
  const epoch = threadLifeEpoch(db, threadId);
  if (epoch !== null && row.recorded_at < epoch) return null;
  const person = storedWorldPerson(row, worldSchemaReady(db));
  return person?.childhoodHistory ?? null;
}

// Admit living, at-home household members into `world_people` anchored at `homePlaceRef`.
// Prefers authored `member.presenceWindows` (`presenceSource: "authored"`), falling
// back to `derivedHouseholdPresenceWindows` (`presenceSource: "derived-backfill"`)
// only when authored windows are absent.
export function admitHouseholdWorldPeople({
  database,
  threadId,
  homePlaceRef,
  household,
  householdRelations = [],
  sourceReferences = [],
  recordedAt,
} = {}) {
  if (!database || typeof database.prepare !== "function") {
    throw new TypeError("admitHouseholdWorldPeople requires a World database");
  }
  assertId("household world people threadId", threadId);
  assertId("household world people homePlaceRef", homePlaceRef);
  assertIsoTimestamp("household world people recordedAt", recordedAt);
  const members = Array.isArray(household?.members) ? household.members : [];
  if (members.length === 0) return Object.freeze({ people: Object.freeze([]), created: 0, updated: 0 });

  const relationByPartyId = new Map();
  for (const rel of Array.isArray(householdRelations) ? householdRelations : []) {
    const pid = rel?.relatedParty?.partyId;
    if (typeof pid === "string" && typeof rel?.relationId === "string") {
      relationByPartyId.set(pid, rel.relationId);
    }
  }

  const people = [];
  let created = 0;
  let updated = 0;
  for (const member of members) {
    if (!member || typeof member !== "object") continue;
    if (member.aliveAtEntry === false) continue;
    const livesAtHome = typeof member.livesAtHome === "boolean"
      ? member.livesAtHome
      : (member.livedWithChild !== false);
    if (!livesAtHome) continue;
    const name = cleanText(member.name, 120);
    const role = cleanText(member.role, 120);
    if (!name || !role) continue;
    const personId = householdMemberPartyId({ threadId, name, role });
    const hasAuthoredWindows = Array.isArray(member.presenceWindows) && member.presenceWindows.length > 0;
    const schedule = typeof member.dailySchedule === "string" && ["home", "works", "studies"].includes(member.dailySchedule)
      ? member.dailySchedule
      : dayOf(member.occupation);
    const presenceWindows = hasAuthoredWindows
      ? member.presenceWindows
      : derivedHouseholdPresenceWindows(schedule);
    const presenceSource = hasAuthoredWindows ? "authored" : "derived-backfill";
    const admitted = admitWorldPerson(database, {
      scopeRef: `household:${threadId}`,
      personId,
      hereRef: homePlaceRef,
      visibility: "private",
      ownerThreadId: threadId,
      displayName: name,
      role,
      manner: member.manner ?? null,
      presenceWindows,
      presenceSource,
      absenceRate: 0,
      dailySchedule: schedule,
      birthYear: Number.isSafeInteger(member.birthYear) ? member.birthYear : null,
      occupation: member.occupation ?? null,
      holds: member.holds ?? [],
      childhoodHistory: member.childhoodHistory ?? null,
      sourceRelationId: relationByPartyId.get(personId) ?? null,
      sourcePartyId: personId,
      sourceReferences,
      recordedAt,
    });
    if (admitted.inserted) created += 1;
    if (admitted.updated) updated += 1;
    people.push(admitted);
  }
  return Object.freeze({ people: Object.freeze(people), created, updated });
}
