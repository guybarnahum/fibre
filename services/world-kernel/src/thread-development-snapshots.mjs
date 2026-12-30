// Role in Fibre: Persisted daily developmental offset snapshots (E3,
// docs/operations/exploration-and-caution-design.md). Materializes
// `core/src/development.mjs` (`developmentFrom`) once per Thread per local day
// from `thread_felt_ledger` (childhood + newest adult rows, never truncating
// recent hurts) so Cloudflare DO hibernations cost 1 PK row read per cold wake
// and 0 reads inside a pass via `BodyReadCache.development`. Purely derived and
// 100% rebuildable from the append-only felt ledger; short-circuits with 0 SQL
// reads while organism policy plasticity is 0.
import { isTimeZone } from "#core/src/civil-time.mjs";
import { developmentFrom } from "#core/src/development.mjs";
import { assertId, assertIsoTimestamp, canonicalJson, sha256 } from "./persistence-common.mjs";
import { threadLifeEpoch, worldTableExists } from "./world-state-storage.mjs";

const CHILDHOOD_LEDGER_LIMIT = 500;
const ADULT_LEDGER_LIMIT = 1000;
const LEGACY_LEDGER_LIMIT = 1500;

export const THREAD_DEVELOPMENT_SNAPSHOTS_SQL = `
    CREATE TABLE IF NOT EXISTS thread_development_snapshots (
      thread_id TEXT PRIMARY KEY,
      as_of_day TEXT NOT NULL,
      epoch_at TEXT NOT NULL,
      policy_digest TEXT NOT NULL,
      ledger_count INTEGER NOT NULL CHECK (ledger_count >= 0),
      offsets_json TEXT NOT NULL CHECK (json_valid(offsets_json)),
      FOREIGN KEY (thread_id) REFERENCES threads(thread_id)
    ) STRICT, WITHOUT ROWID;
`;

export function createDevelopmentSnapshotTables(database) {
  database.exec(THREAD_DEVELOPMENT_SNAPSHOTS_SQL);
}

export function developmentPolicyDigest(policy) {
  return sha256(canonicalJson({
    plasticity: Number(policy?.plasticity ?? 0),
    plasticityHalfLifeDays: Number(policy?.plasticityHalfLifeDays ?? 30),
  })).slice(0, 16);
}

function localDayOf(at, timeZone) {
  const zone = typeof timeZone === "string" && isTimeZone(timeZone) ? timeZone : "UTC";
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: zone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(at));
}

// Resolve a Thread's local time zone for daily development snapshots (B3),
// cached per pass on `cache.timeZones`, with 0 SQL reads when plasticity is 0.
export function resolveDevelopmentTimeZone({ livedNowStore, threadId, currentSituation, policy, cache = null }) {
  if ((policy?.plasticity ?? 0) <= 0) return null;
  const placeRef = currentSituation?.location?.kind === "place" ? currentSituation.location.placeRef : null;
  const key = `${threadId}\0${placeRef ?? ""}`;
  if (cache?.timeZones instanceof Map && cache.timeZones.has(key)) return cache.timeZones.get(key);
  const place = placeRef === null ? null : livedNowStore?.getWorldPlace?.(threadId, placeRef, { required: false }) ?? null;
  const zone = place?.physicalVenue?.timeZone ?? place?.timeZone
    ?? livedNowStore?.getPrivatePlace?.(threadId)?.timeZone ?? null;
  if (cache?.timeZones instanceof Map) cache.timeZones.set(key, zone);
  return zone;
}

function mapLedgerRow(row) {
  return Object.freeze({
    at: row.at,
    family: row.family,
    triggerKind: row.trigger_kind ?? null,
    targetKind: row.target_kind ?? null,
    valence: row.valence,
    strength: row.strength,
    channel: row.channel,
    sourceRef: row.source_ref,
  });
}

// Read active felt-ledger rows without truncating recent adult hurts:
// childhood rows (`at < epoch`, preserved for sensitive periods) plus the
// newest `ADULT_LEDGER_LIMIT` adult rows (`at >= epoch AND at <= before`).
export function readDevelopmentLedgerRows(database, threadId, { before } = {}) {
  assertId("development ledger threadId", threadId);
  assertIsoTimestamp("development ledger before", before);
  if (!worldTableExists(database, "thread_felt_ledger")) return Object.freeze([]);
  const epoch = threadLifeEpoch(database, threadId) ?? "";
  if (epoch === "") {
    const rows = database.prepare(`
      SELECT at,family,trigger_kind,target_kind,valence,strength,channel,source_ref
      FROM thread_felt_ledger
      WHERE thread_id=? AND at<=?
      ORDER BY at DESC,row_id DESC LIMIT ?
    `).all(threadId, before, LEGACY_LEDGER_LIMIT);
    return Object.freeze(rows.reverse().map(mapLedgerRow));
  }
  const childhood = database.prepare(`
    SELECT at,family,trigger_kind,target_kind,valence,strength,channel,source_ref
    FROM thread_felt_ledger
    WHERE thread_id=? AND recorded_at>=? AND at<? AND at<=?
    ORDER BY at ASC,row_id ASC LIMIT ?
  `).all(threadId, epoch, epoch, before, CHILDHOOD_LEDGER_LIMIT);
  const adult = database.prepare(`
    SELECT at,family,trigger_kind,target_kind,valence,strength,channel,source_ref
    FROM thread_felt_ledger
    WHERE thread_id=? AND recorded_at>=? AND at>=? AND at<=?
    ORDER BY at DESC,row_id DESC LIMIT ?
  `).all(threadId, epoch, epoch, before, ADULT_LEDGER_LIMIT);
  return Object.freeze([...childhood, ...adult.reverse()].map(mapLedgerRow));
}

function freezeOffsets(raw) {
  if (!raw || typeof raw !== "object") return Object.freeze({});
  return Object.freeze(Object.fromEntries(
    Object.entries(raw).map(([family, value]) => [family, Object.freeze({ ...value })]),
  ));
}

export function getDevelopmentSnapshot(database, threadId) {
  assertId("development snapshot threadId", threadId);
  if (!worldTableExists(database, "thread_development_snapshots")) return null;
  const row = database.prepare(`
    SELECT thread_id,as_of_day,epoch_at,policy_digest,ledger_count,offsets_json
    FROM thread_development_snapshots WHERE thread_id=?
  `).get(threadId);
  if (row === undefined) return null;
  return Object.freeze({
    threadId: row.thread_id,
    asOfDay: row.as_of_day,
    epochAt: row.epoch_at,
    policyDigest: row.policy_digest,
    ledgerCount: row.ledger_count,
    offsets: freezeOffsets(JSON.parse(row.offsets_json)),
  });
}

// Compute or return the Thread's daily persisted developmental offsets.
// - plasticity <= 0: returns {} with 0 SQL reads.
// - pass cache hit (`cache.development`): 0 SQL reads.
// - persisted daily snapshot hit (matching day, epoch, policy): 1 PK row read.
// - daily miss / epoch or policy change: rebuilds once and upserts 1 row.
export function developmentOffsetsForThread(database, {
  threadId,
  birthDate = null,
  at,
  timeZone = null,
  policy = null,
  readOnly = false,
  cache = null,
} = {}) {
  assertId("development offsets threadId", threadId);
  assertIsoTimestamp("development offsets at", at);
  if (!policy || (policy.plasticity ?? 0) <= 0) return Object.freeze({});

  const asOfDay = localDayOf(at, timeZone);
  const policyDigest = developmentPolicyDigest(policy);
  const cacheKey = `${threadId}\0${asOfDay}\0${policyDigest}`;
  if (cache?.development instanceof Map && cache.development.has(cacheKey)) {
    return cache.development.get(cacheKey);
  }

  const epoch = threadLifeEpoch(database, threadId) ?? "";
  const hasTable = worldTableExists(database, "thread_development_snapshots");
  if (hasTable) {
    const existing = database.prepare(`
      SELECT as_of_day,epoch_at,policy_digest,offsets_json
      FROM thread_development_snapshots WHERE thread_id=?
    `).get(threadId);
    if (existing !== undefined
      && existing.as_of_day === asOfDay
      && existing.epoch_at === epoch
      && existing.policy_digest === policyDigest) {
      const offsets = freezeOffsets(JSON.parse(existing.offsets_json));
      if (cache?.development instanceof Map) cache.development.set(cacheKey, offsets);
      return offsets;
    }
  }

  const ledger = readDevelopmentLedgerRows(database, threadId, { before: at });
  const offsets = developmentFrom({ ledger, at, birthDate, policy });
  if (hasTable && !readOnly) {
    database.prepare(`
      INSERT INTO thread_development_snapshots(
        thread_id,as_of_day,epoch_at,policy_digest,ledger_count,offsets_json
      ) VALUES (?,?,?,?,?,?)
      ON CONFLICT(thread_id) DO UPDATE SET
        as_of_day=excluded.as_of_day,
        epoch_at=excluded.epoch_at,
        policy_digest=excluded.policy_digest,
        ledger_count=excluded.ledger_count,
        offsets_json=excluded.offsets_json
    `).run(threadId, asOfDay, epoch, policyDigest, ledger.length, canonicalJson(offsets));
  }
  if (cache?.development instanceof Map) cache.development.set(cacheKey, offsets);
  return offsets;
}
