// Role in Fibre: Durable SQLite store for Flight Plans, enacted
// CurrentSituations, hot frontiers, and wake deadlines.
import {
  IntegrityError,
  assertExactKeys,
  assertId,
  assertIsoTimestamp,
  assertPlainObject,
  canonicalJson,
  sha256,
} from "./persistence-common.mjs";
import { migrateDatabase, translateStorageError } from "./persistence-sqlite.mjs";
import {openWorldStateDatabase,worldSchemaReady,worldTableExists} from "./world-state-storage.mjs";
import {
  normalizeLivedPlan,
  normalizeCurrentSituation,
  resolveCurrentSituation,
  invalidFlightPlanTravel,
} from "./lived-now.mjs";
import {
  resolveSituatedReference,
} from "./situated-identity-grounding.mjs";
import {
  normalizeLifeRelation,
  normalizePlaceEpisode,
  situatedLifeRecordIsCurrent,
} from "./situated-life-domain.mjs";
import { placeEpisodeRevisionRef } from "./situated-life-evidence.mjs";
import {genesisContextLocations,isModernGenesisPlace,isModernGenesisWorldPlace} from "./current-thread-location.mjs";
import {publicWhereaboutsIn} from "./information-disclosure-store.mjs";
import {resolveLocalityGeography,countryCodeForCountry} from "#core/src/locality-geography.mjs";
import {
  bindLivePhysicalVenue,
  createLiveWorldPlaceTables,
  ensureLiveWorldPlaces,
  genesisWorldPlacesForThread,
  liveWorldContext,
  listLiveWorldPlaces,
  resolveLivePhysicalVenue,
  resolveLiveWorldPlace,
} from "./live-world-place.mjs";

import {
  admitWorldPublicPlace,admitWorldPrivatePlace,createLiveWorldGeographyTables,
  listDiscoverableWorldPublicPlaces,setWorldPublicPlaceDiscovery,setWorldPublicPlaceAppearance,
  getWorldPrivatePlace,getWorldPublicPlace,getWorldPlaceEntity,publicVenueOf,
  listKnownWorldPlaces,listLocalWorldPublicPlaces,resolveWorldPlace,coarseWorldPlace,
  learnWorldPublicPlace,learnVisitedWorldPublicPlaces,listKnownWorldPublicPlaces,
} from "./live-world-geography.mjs";

export class LivedNowConflictError extends Error {}
export class LivedNowNotFoundError extends Error {}

const CARE_AUTHORITY_RELATION_KINDS = new Set([
  "biological_parent",
  "adoptive_parent",
  "social_parent",
]);

// Optimistic lower bound, not a route or transport-mode prediction.
// Below 25 km, available evidence may be only a city centroid; avoid
// pretending that two local venues have measurable separation.
function minimumTravelMilliseconds(from,to){
  if(!from||!to)return 0;
  const radians=Math.PI/180;
  const lat1=from.lat*radians,lat2=to.lat*radians;
  const angle=2*Math.asin(Math.min(1,Math.sqrt(
    Math.sin((lat2-lat1)/2)**2
    +Math.cos(lat1)*Math.cos(lat2)*Math.sin((to.long-from.long)*radians/2)**2,
  )));
  const km=6371*angle;
  if(km<25)return 0;
  // Regional land travel or an optimistic flight including departure and
  // arrival time. No assumptions about roads, stations, or actual routes.
  const minutes=km<=150?km/120*60:Math.max(75,40+km/900*60);
  return Math.ceil(minutes*60_000);
}

function digest(record) {
  return `sha256:${sha256(canonicalJson(record))}`;
}

function createTables(database, { installedAt = null } = {}) {
  const needsFrontier=database.prepare(`
    SELECT 1 FROM sqlite_master
    WHERE type='table' AND name='current_situation_frontier'
  `).get()===undefined;
  const needsRecoveryAdoption=database.prepare(`
    SELECT 1 FROM sqlite_master
    WHERE type='table' AND name='lived_now_recovery_adopted'
  `).get()===undefined;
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
  // No reader addresses history by the JSON place expression: co-presence
  // reads the indexed current frontier. Remove this costly legacy index.
  database.exec("DROP INDEX IF EXISTS idx_current_situations_place");
  // One-time migration from append-only evidence, using the existing
  // (thread_id,established_at,situation_id) index. Never replay histories
  // during ordinary runtime initialization after the frontier exists.
  if(needsFrontier){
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
  if(needsRecoveryAdoption){
    database.exec(`
      CREATE TABLE lived_now_recovery_adopted (completed INTEGER PRIMARY KEY);
    `);
    const stranded=database.prepare(`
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
    const adopt=database.prepare(`
      INSERT INTO lived_now_next_boundaries
        (thread_id,situation_id,due_at,blocked_reason,failed_attempts)
      VALUES(?,?,?,NULL,0)
      ON CONFLICT(thread_id) DO UPDATE SET
        situation_id=excluded.situation_id,due_at=excluded.due_at
      WHERE lived_now_next_boundaries.due_at IS NULL
    `);
    const parsedInstalledAt=installedAt!==null?Date.parse(installedAt):Number.NaN;
    const base=Number.isFinite(parsedInstalledAt)?parsedInstalledAt:Date.now();
    for(const [index,entry] of stranded.entries()){
      const dueAt=new Date(base+(index+1)*15*60_000).toISOString();
      adopt.run(entry.thread_id,entry.situation_id,dueAt);
    }
    database.prepare("INSERT INTO lived_now_recovery_adopted(completed) VALUES(1)").run();
  }
  createLiveWorldPlaceTables(database);
  createLiveWorldGeographyTables(database);
}

function parseJson(name, value) {
  try {
    return JSON.parse(value);
  } catch (error) {
    throw new IntegrityError(`${name} is not valid JSON: ${error.message}`);
  }
}

function worldPlaceEvidence(ref, json, storedDigest) {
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

function privatePlaceEvidence(threadId, placeRef, json, storedDigest) {
  const record = parseJson(`private World place ${placeRef}`, json);
  if (record.threadId !== threadId || record.placeRef !== placeRef
    || canonicalJson(record) !== json || digest(record) !== storedDigest) {
    throw new IntegrityError(`private World place ${placeRef} failed integrity`);
  }
  return Object.freeze(record);
}

function placeEpisodeEvidence(ref, json, recordDigest, witnessDigest) {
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

function planFromRow(row,trusted=false) {
  if(trusted)return parseJson(`lived plan ${row.plan_id}`,row.record_json);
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

function situationFromRow(row,trusted=false) {
  if(trusted)return parseJson(`current situation ${row.situation_id}`,row.record_json);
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

function physicalPlaceRefs(plan) {
  return [...new Set(plan.stops.map((stop) => stop.physicalPlaceRef))];
}

function observedPlaceRefs(situation) {
  if (situation.location.kind === "place") return [situation.location.placeRef];
  return [situation.location.fromPlaceRef, situation.location.toPlaceRef];
}

export class LivedNowStore {
  #database;
  #readOnly;

  constructor(storage, { readOnly = false, installedAt = null } = {}) {
    this.#readOnly = readOnly;
    this.#database = openWorldStateDatabase(storage, { readOnly, storeName: "LivedNowStore" });
    try {
      if (!readOnly && !storage.schemaReady) {
        migrateDatabase(this.#database);
        this.#database.transaction(() => createTables(this.#database, { installedAt }));
      }
    } catch (error) {
      this.#database.close();
      throw error;
    }
  }

  close() { this.#database.close(); }
  queryOnly() { return this.#readOnly; }

  #requireThread(threadId) {
    assertId("threadId", threadId);
    const row = this.#database.prepare(
      "SELECT created_at FROM threads WHERE thread_id=?",
    ).get(threadId);
    if (row === undefined) throw new LivedNowNotFoundError(`Thread ${threadId} was not found`);
    return row;
  }

  #requireThreadTime(threadId, name, at) {
    const thread = this.#requireThread(threadId);
    if (Date.parse(at) < Date.parse(thread.created_at)) {
      throw new LivedNowConflictError(`${name} cannot precede Thread creation`);
    }
  }

  #resolveLivedReference(threadId, reference) {
    const situated = resolveSituatedReference(this.#database, threadId, reference);
    if (situated !== null) return situated;
    const worldPlace = resolveLiveWorldPlace(this.#database, threadId, reference)
      ??getWorldPlaceEntity(this.#database,threadId,reference)
      ??getWorldPublicPlace(this.#database,reference);
    if (worldPlace !== null) return { kind:"world_place", reference, worldPlace };
    if(!worldTableExists(this.#database,"inside_fibre_work_commitments"))return null;
    const work = this.#database.prepare(`
      SELECT commitment_id
      FROM inside_fibre_work_commitments
      WHERE commitment_id=? AND thread_id=?
    `).get(reference,threadId);
    return work === undefined
      ? null
      : { kind:"work_commitment", reference };
  }

  #resolveLivedReferences(threadId, references) {
    return references.map((reference) => {
      const witness = this.#resolveLivedReference(threadId, reference);
      if (witness === null) {
        throw new IntegrityError(`unresolved lived reference ${reference} for Thread ${threadId}`);
      }
      return witness;
    });
  }

  #requirePlace(threadId, reference) {
    const witness = this.#resolveLivedReference(threadId, reference);
    if (!["place_episode_revision","world_place"].includes(witness?.kind)) {
      throw new LivedNowConflictError(
        `physical place ${reference} must resolve to situated or shared World-place authority`,
      );
    }
  }

  #requireCareAuthority(plan) {
    const witness = this.#database.prepare(`
      SELECT source_id,revision
      FROM situated_evidence_witnesses
      WHERE reference=? AND thread_id=? AND witness_kind='life_relation_revision'
    `).get(plan.authority.relationRef, plan.subjectThreadId);
    if (witness === undefined) {
      throw new LivedNowConflictError("care plan authority must resolve to a life relation revision");
    }
    const latest = this.#database.prepare(`
      SELECT MAX(revision) AS revision
      FROM life_relation_records
      WHERE relation_id=? AND thread_id=?
    `).get(witness.source_id, plan.subjectThreadId);
    if (Number(latest.revision) !== Number(witness.revision)) {
      throw new LivedNowConflictError("care plan authority must use the current relation revision");
    }
    const row = this.#database.prepare(`
      SELECT record_json
      FROM life_relation_records
      WHERE relation_id=? AND revision=? AND thread_id=?
    `).get(witness.source_id, witness.revision, plan.subjectThreadId);
    const relation = normalizeLifeRelation(parseJson("care authority relation", row.record_json));
    if (!situatedLifeRecordIsCurrent(relation)) {
      throw new LivedNowConflictError("care plan authority relation is not current");
    }
    if (!CARE_AUTHORITY_RELATION_KINDS.has(relation.relationKind)) {
      throw new LivedNowConflictError("care plan authority requires a current parent relation");
    }
    if (
      relation.relatedParty.partyId !== plan.owner.partyId ||
      relation.relatedParty.kind !== plan.owner.kind
    ) {
      throw new LivedNowConflictError("care plan owner does not match its authority relation");
    }
  }

  #travelPoint(threadId,placeRef){
    const world=this.getWorldPlace(threadId,placeRef,{required:false});
    if(Number.isFinite(world?.lat)&&Number.isFinite(world?.long)){
      return {lat:world.lat,long:world.long};
    }
    const privatePlace=getWorldPrivatePlace(this.#database,threadId,placeRef);
    if(Number.isFinite(privatePlace?.lat)&&Number.isFinite(privatePlace?.long)){
      return {lat:privatePlace.lat,long:privatePlace.long};
    }
    if(privatePlace!==null){
      const city=resolveLocalityGeography(`${privatePlace.country}/${privatePlace.locality}`);
      if(city?.countryCode===privatePlace.countryCode)return city;
    }
    return null;
  }

  #requireFeasibleTravel(plan){
    const points=new Map();
    const point=ref=>{
      if(!points.has(ref))points.set(ref,this.#travelPoint(plan.subjectThreadId,ref));
      return points.get(ref);
    };
    for(let i=1;i<plan.stops.length;i++){
      const from=plan.stops[i-1],to=plan.stops[i];
      if(from.physicalPlaceRef===to.physicalPlaceRef)continue;
      const available=Date.parse(to.startAt)-Date.parse(from.endAt);
      // A distinct physical place cannot be reached at the exact instant
      // the previous stay ends, even if both map to the same city centroid.
      // Historical Flight Plans remain immutable and readable.
      if(plan.kind==="personal"&&plan.materialization===undefined&&available<=0){
        throw invalidFlightPlanTravel(
          `Flight Plan place change requires elapsed transit time: stops ${i} and ${i+1}; `
          +`stop ${i} ends at ${from.endAt}, stop ${i+1} starts at ${to.startAt}. `
          +"Stay at one place for activities within it, or allow journey time.",
          LivedNowConflictError,
        );
      }
      const minimum=minimumTravelMilliseconds(point(from.physicalPlaceRef),point(to.physicalPlaceRef));
      if(available<minimum){
        throw invalidFlightPlanTravel(
          "Flight Plan arrival is too soon for the geographical distance",
          LivedNowConflictError,
        );
      }
    }
  }

  recordPlan(candidate) {
    if (this.#readOnly) throw new LivedNowConflictError("read-only lived-now store cannot write");
    const record = normalizeLivedPlan(candidate);
    this.#requireThreadTime(record.subjectThreadId, "lived plan", record.authoredAt);

    try {
      return this.#database.transaction(() => {
        const existingRow = this.#database.prepare(
          "SELECT * FROM lived_now_plans WHERE plan_id=?",
        ).get(record.planId);
        if (existingRow !== undefined) {
          const existing = planFromRow(existingRow,worldSchemaReady(this.#database));
          if (canonicalJson(existing) === canonicalJson(record)) return existing;
          throw new LivedNowConflictError(`lived plan ${record.planId} already exists differently`);
        }

        const placeRefs = physicalPlaceRefs(record);
        placeRefs.forEach((reference) => this.#requirePlace(record.subjectThreadId, reference));
        this.#requireFeasibleTravel(record);
        const resolved = this.#resolveLivedReferences(
          record.subjectThreadId,
          record.sourceReferences,
        );
        for (const reference of placeRefs) {
          if (!record.sourceReferences.includes(reference)) {
            throw new LivedNowConflictError("lived plan must cite each physical place authority");
          }
        }
        if (record.kind === "personal") {
          if (!resolved.some((item) => item.kind === "thread_event")) {
            throw new LivedNowConflictError(
              "personal plan requires a Thread-event witness from the life it was formed within",
            );
          }
        } else {
          this.#requireCareAuthority(record);
        }

        const recordJson = canonicalJson(record);
        this.#database.prepare(`
          INSERT INTO lived_now_plans(
            plan_id,subject_thread_id,plan_kind,owner_party_id,authored_at,record_json,record_digest
          ) VALUES (?,?,?,?,?,?,?)
        `).run(
          record.planId,
          record.subjectThreadId,
          record.kind,
          record.owner.partyId,
          record.authoredAt,
          recordJson,
          digest(record),
        );
        return record;
      });
    } catch (error) {
      throw translateStorageError(error);
    }
  }

  getPlan(threadId,planId){
    this.#requireThread(threadId);
    assertId("Flight Plan reference",planId);
    const row=this.#database.prepare(`
      SELECT * FROM lived_now_plans
      WHERE subject_thread_id=? AND plan_id=?
    `).get(threadId,planId);
    return row===undefined?null:planFromRow(row,worldSchemaReady(this.#database));
  }

  listPlans(threadId, { kind = null } = {}) {
    this.#requireThread(threadId);
    if (kind !== null && !["personal", "care"].includes(kind)) {
      throw new TypeError("plan kind is invalid");
    }
    const rows = kind === null
      ? this.#database.prepare(`
          SELECT * FROM lived_now_plans
          WHERE subject_thread_id=? ORDER BY authored_at,plan_id
        `).all(threadId)
      : this.#database.prepare(`
          SELECT * FROM lived_now_plans
          WHERE subject_thread_id=? AND plan_kind=? ORDER BY authored_at,plan_id
        `).all(threadId, kind);
    return rows.map(planFromRow);
  }

  latestPlan(threadId, kind, { at } = {}) {
    if (!at) throw new TypeError("latestPlan requires an at timestamp");
    assertIsoTimestamp("latestPlan at", at);
    this.#requireThread(threadId);
    if (!["personal", "care"].includes(kind)) throw new TypeError("plan kind is invalid");
    const row = this.#database.prepare(`
      SELECT * FROM lived_now_plans
      WHERE subject_thread_id=? AND plan_kind=?
        AND authored_at<=?
        AND json_extract(record_json,'$.horizonStart')<=?
        AND json_extract(record_json,'$.horizonEnd')>=?
      ORDER BY authored_at DESC,plan_id DESC
      LIMIT 1
    `).get(threadId, kind, at, at, at);
    return row === undefined ? null : planFromRow(row,worldSchemaReady(this.#database));
  }

  ensureWorldPlaces(threadId) {
    this.#requireThread(threadId);
    if (this.#readOnly) {
      throw new LivedNowConflictError("read-only LivedNow store cannot admit shared World places");
    }
    return ensureLiveWorldPlaces(this.#database, threadId);
  }

  getWorldContext(threadId, { required = false } = {}) {
    this.#requireThread(threadId);
    const context = liveWorldContext(this.#database, threadId);
    if (context === null && required) {
      throw new LivedNowNotFoundError(`live World context was not found for Thread ${threadId}`);
    }
    return context;
  }

  listWorldPlaces(threadId) {
    this.#requireThread(threadId);
    const historic=listLiveWorldPlaces(this.#database,threadId);
    // Include enacted destinations (and transit endpoints), never every
    // place the Thread knows. Knowing a place is not being present there.
    const situation=this.getCurrentSituation(threadId);
    const refs=situation===null?[]:observedPlaceRefs(situation);
    const additional=refs.map(ref=>
      getWorldPlaceEntity(this.#database,threadId,ref)
      ??getWorldPublicPlace(this.#database,ref),
    ).filter(Boolean);
    const seen=new Set(historic.map(place=>place.ref));
    return [...historic,...additional.filter(place=>{
      if(seen.has(place.ref))return false;
      seen.add(place.ref);
      return true;
    })];
  }

  admitPublicPlace(candidate){
    if(this.#readOnly)throw new LivedNowConflictError("read-only World cannot admit a public venue");
    return this.#database.transaction(()=>admitWorldPublicPlace(this.#database,candidate));
  }

  // A place is World knowledge; a visit is enacted separately by LivedNow.
  // Unknown geography is an ordinary, explicit property, not an admission failure.
  resolvePlace({threadId,name,city=null,country=null,kind="place",geography=null}={}){
    if(this.#readOnly)throw new LivedNowConflictError("read-only World cannot resolve a place");
    this.#requireThread(threadId);
    const title=typeof name==="string"?name.trim():"";
    const locality=kind==="city"?title:city;
    const countryName=country;
    const known=locality&&countryName
      ?resolveLocalityGeography(`${countryName}/${locality}`):null;
    const location=geography??(known?{
      locality:known.city,country:known.country,countryCode:known.countryCode,
      lat:known.lat,long:known.long,
      timeZone:known.timeZone??null,
      evidenceRef:`fibre:locality-catalog:${known.countryCode}/${known.city}`,
    }:null);
    return this.#database.transaction(()=>{
      const parent=kind==="place"&&locality&&countryName
        ?resolveWorldPlace(this.#database,{
          threadId,name:locality,country:countryName,kind:"city",geography:location,
        }):null;
      const cityGeography=parent?.lat===null||parent===null?null:{
        locality:parent.locality,country:parent.country,
        countryCode:parent.countryCode,lat:parent.lat,long:parent.long,
        timeZone:parent.timeZone,evidenceRef:parent.evidenceRef,
      };
      const place=resolveWorldPlace(this.#database,{
        threadId,name,city,country,kind,geography:location??cityGeography,
        parentRef:parent?.ref??null,
      });
      return Object.freeze({place,parent,status:place.lat===null?"unlocated":"located"});
    });
  }

  listKnownPlaces(threadId,{limit=24}={}){
    this.#requireThread(threadId);
    return listKnownWorldPlaces(this.#database,threadId,{limit});
  }

  // A public venue this Thread was told of becomes one it can plan to visit.
  learnPublicPlace(threadId,placeRef){
    if(this.#readOnly)throw new LivedNowConflictError("read-only World cannot teach a place");
    this.#requireThread(threadId);
    learnWorldPublicPlace(this.#database,threadId,placeRef);
  }

  // Every public venue it was enacted at, learned at once (before arriving
  // taught it); returns how many were new to it.
  learnVisitedPublicPlaces(threadId){
    if(this.#readOnly)throw new LivedNowConflictError("read-only World cannot teach a place");
    this.#requireThread(threadId);
    return learnVisitedWorldPublicPlaces(this.#database,threadId);
  }

  listKnownPublicPlaces(threadId,{limit=12}={}){
    this.#requireThread(threadId);
    return listKnownWorldPublicPlaces(this.#database,threadId,{limit});
  }

  admitPrivatePlace(candidate){
    if(this.#readOnly)throw new LivedNowConflictError("read-only World cannot locate a private place");
    this.#requireThread(candidate.threadId);
    const current=this.getCurrentSituation(candidate.threadId);
    if(current?.phase!=="at_place"||current.location?.kind!=="place"
      ||current.location.placeRef!==candidate.placeRef){
      throw new LivedNowConflictError("private location must describe the Thread's enacted present");
    }
    return this.#database.transaction(()=>admitWorldPrivatePlace(this.#database,candidate));
  }

  getPrivatePlace(threadId,placeRef){
    this.#requireThread(threadId);
    return getWorldPrivatePlace(this.#database,threadId,placeRef);
  }

  getPublicPlace(placeRef){
    return getWorldPublicPlace(this.#database,placeRef);
  }

  listPublicPlacesByLocality({locality,countryCode,limit=12}){
    return listLocalWorldPublicPlaces(this.#database,{locality,countryCode,limit});
  }

  setPublicPlaceDiscovery(input){
    if(this.#readOnly)throw new LivedNowConflictError("read-only World cannot edit discovery");
    return this.#database.transaction(()=>setWorldPublicPlaceDiscovery(this.#database,input));
  }

  setPublicPlaceAppearance(input){
    if(this.#readOnly)throw new LivedNowConflictError("read-only World cannot edit appearance");
    return this.#database.transaction(()=>setWorldPublicPlaceAppearance(this.#database,input));
  }

  listDiscoverablePublicPlaces({locality,countryCode,limit=6}={}){
    return listDiscoverableWorldPublicPlaces(this.#database,{locality,countryCode,limit});
  }

  listPublicPlacesNearCurrentLife(threadId,{limit=12}={}){
    const situation=this.getCurrentSituation(threadId);
    if(situation?.location?.kind!=="place")return [];
    const privatePlace=this.getPrivatePlace(threadId,situation.location.placeRef);
    if(privatePlace===null)return [];
    return listLocalWorldPublicPlaces(this.#database,{
      locality:privatePlace.locality,countryCode:privatePlace.countryCode,limit,
    });
  }

  publicVenue(threadId,placeRef){
    return publicVenueOf(this.#database,threadId,placeRef);
  }

  // What the public knows of where this Thread lives and is (ADR-0040).
  publicWhereabouts(threadId){
    return publicWhereaboutsIn(this.#database,[threadId]).get(threadId);
  }

  coarseCurrentPlace(threadId,placeRef){
    const privatePlace=this.getPrivatePlace(threadId,placeRef);
    // undefined: no World disclosure authority; null: explicitly hidden.
    if(privatePlace!==null)return coarseWorldPlace(privatePlace);
    // No home on record: the city World already discloses for this Thread's
    // own Genesis context (a sibling place admitted at city level), the same
    // rule the Thread directory uses. A hidden sibling discloses nothing.
    const city=this.#genesisContextCity(threadId,placeRef);
    return city===null?undefined:Object.freeze({displayName:`${city.city}, ${city.country}`,region:null});
  }

  #genesisContextCity(threadId,placeRef){
    const row=this.#database.prepare(`
      SELECT p.record_json,p.record_digest,e.record_digest AS witness_digest
      FROM situated_evidence_witnesses e
      JOIN place_episode_records p
        ON p.thread_id=e.thread_id AND p.episode_id=e.source_id AND p.revision=e.revision
      WHERE e.thread_id=? AND e.reference=? AND e.witness_kind='place_episode_revision'
    `).get(threadId,placeRef);
    const episode=row===undefined?null
      :placeEpisodeEvidence(placeRef,row.record_json,row.record_digest,row.witness_digest);
    const worldPlace=this.getWorldPlace(threadId,placeRef,{required:false});
    if(!isModernGenesisPlace(episode)&&!isModernGenesisWorldPlace(worldPlace))return null;
    return genesisContextLocations(episode===null?[]:[episode],this.listLocatedGenesisContexts([threadId]),
      {worldPlaces:worldPlace===null?[]:[worldPlace],threadId})
      .find(item=>item.placeRef===placeRef)?.geography??null;
  }

  currentLocationTimeZone(threadId){
    const situation=this.getCurrentSituation(threadId);
    // During transit, local civil time follows the known departure context.
    // It switches only once World enacts arrival at the destination.
    const ref=situation?.location?.kind==="place"?situation.location.placeRef
      :situation?.location?.kind==="transit"?situation.location.fromPlaceRef:null;
    if(ref===null)return null;
    return this.getPrivatePlace(threadId,ref)?.timeZone
      ??this.getWorldPlace(threadId,ref,{required:false})?.timeZone
      ??null;
  }

  bindPhysicalVenue(candidate){
    if(this.#readOnly)throw new LivedNowConflictError("read-only World cannot attest a physical venue");
    return this.#database.transaction(()=>bindLivePhysicalVenue(this.#database,candidate));
  }

  getPhysicalVenue(reference){
    return resolveLivePhysicalVenue(this.#database,reference);
  }

  listGenesisWorldPlaces(threadId){
    this.#requireThread(threadId);
    return genesisWorldPlacesForThread(this.#database,threadId);
  }

  getWorldPlace(threadId, reference, { required = true } = {}) {
    this.#requireThread(threadId);
    const place = resolveLiveWorldPlace(this.#database, threadId, reference)
      ??getWorldPlaceEntity(this.#database,threadId,reference)
      ??getWorldPublicPlace(this.#database,reference);
    if (place === null && required) {
      throw new LivedNowNotFoundError(`shared World place ${reference} was not found for Thread ${threadId}`);
    }
    return place;
  }

  getSituation(situationId, { required = true } = {}) {
    assertId("situationId", situationId);
    const row = this.#database.prepare(
      "SELECT * FROM current_situation_records WHERE situation_id=?",
    ).get(situationId);
    if (row === undefined) {
      if (!required) return null;
      throw new LivedNowNotFoundError(`current situation ${situationId} was not found`);
    }
    return situationFromRow(row,worldSchemaReady(this.#database));
  }

  scheduleNextLivedBoundary({threadId,situationId,dueAt}){
    if(this.#readOnly)throw new LivedNowConflictError("read-only lived-now store cannot schedule");
    assertId("lived boundary threadId",threadId);
    assertId("lived boundary situationId",situationId);
    if(dueAt!==null)assertIsoTimestamp("lived boundary dueAt",dueAt);
    const current=this.getCurrentSituation(threadId);
    if(current?.situationId!==situationId)return {scheduled:false,stale:true};
    const prior=this.#database.prepare(`
      SELECT situation_id,due_at FROM lived_now_next_boundaries WHERE thread_id=?
    `).get(threadId);
    if(prior?.situation_id===situationId&&prior.due_at===dueAt){
      return {scheduled:false,stale:false};
    }
    this.#database.prepare(`
      INSERT INTO lived_now_next_boundaries(thread_id,situation_id,due_at,blocked_reason,failed_attempts)
      VALUES(?,?,?,NULL,0)
      ON CONFLICT(thread_id) DO UPDATE SET
        situation_id=excluded.situation_id,
        due_at=excluded.due_at,
        blocked_reason=NULL,
        failed_attempts=0
    `).run(threadId,situationId,dueAt);
    return {scheduled:dueAt!==null,stale:false};
  }

  // The daily continuity audit only repairs missing or obsolete wake debt.
  // Healthy deadlines, including delayed retries, are never reconsidered.
  repairLostLivedBoundaries({at,limit=32}={}){
    if(this.#readOnly)throw new LivedNowConflictError("read-only lived-now store cannot repair life");
    assertIsoTimestamp("life recovery at",at);
    if(!Number.isSafeInteger(limit)||limit<1||limit>64){
      throw new TypeError("life recovery limit must be 1-64");
    }
    return this.#database.transaction(()=>{
      const lost=this.#database.prepare(`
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
      `).all(limit+1);
      const repair=this.#database.prepare(`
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
      const repaired=[];
      for(const [index,item] of lost.slice(0,limit).entries()){
        const dueAt=new Date(Date.parse(at)+(index+1)*15*60_000).toISOString();
        if(repair.run(item.thread_id,item.situation_id,dueAt).changes===1){
          repaired.push(Object.freeze({
            threadId:item.thread_id,situationId:item.situation_id,dueAt,
          }));
        }
      }
      return Object.freeze({
        repaired:Object.freeze(repaired),
        hasMore:lost.length>limit,
        nextWakeAt:repaired[0]?.dueAt??null,
      });
    });
  }

  continuityAuditDue(at){
    assertIsoTimestamp("continuity audit at",at);
    const next=this.#database.prepare(
      "SELECT next_due_at FROM lived_now_continuity_audit WHERE id=1",
    ).get()?.next_due_at??null;
    return next===null||next<=at;
  }

  recordContinuityAudit({at,hasMore=false}={}){
    if(this.#readOnly)throw new LivedNowConflictError("read-only lived-now store cannot record audit");
    assertIsoTimestamp("continuity audit at",at);
    const nextDueAt=new Date(Date.parse(at)+(hasMore?3_600_000:86_400_000)).toISOString();
    this.#database.prepare(`
      INSERT INTO lived_now_continuity_audit(id,next_due_at)
      VALUES(1,?)
      ON CONFLICT(id) DO UPDATE SET next_due_at=excluded.next_due_at
    `).run(nextDueAt);
    return nextDueAt;
  }

  nextLivedBoundaryAt(){
    return this.#database.prepare(`
      SELECT b.due_at FROM lived_now_next_boundaries b
      WHERE b.due_at IS NOT NULL AND NOT EXISTS (SELECT 1 FROM thread_life_rest life_rest WHERE life_rest.thread_id=b.thread_id)
      ORDER BY b.due_at LIMIT 1
    `).get()?.due_at??null;
  }

  listDueLivedBoundaries({at,limit=1}){
    assertIsoTimestamp("due lived boundaries at",at);
    if(!Number.isSafeInteger(limit)||limit<1||limit>4){
      throw new TypeError("lived boundary limit must be 1-4");
    }
    return this.#database.prepare(`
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
    `).all(at,limit).map((row)=>Object.freeze({
      threadId:row.thread_id,situationId:row.situation_id,dueAt:row.due_at,
      failedAttempts:row.failed_attempts,
    }));
  }

  failLivedBoundary({threadId,situationId,dueAt,message,at=new Date().toISOString(),unavailable=false}){
    if(this.#readOnly)throw new LivedNowConflictError("read-only lived-now store cannot fail");
    assertId("failed lived boundary threadId",threadId);
    assertId("failed lived boundary situationId",situationId);
    assertIsoTimestamp("failed lived boundary dueAt",dueAt);
    assertIsoTimestamp("failed lived boundary at",at);
    if(typeof message!=="string"||!message||message.length>180){
      throw new TypeError("failed lived boundary needs short error");
    }
    const prior=this.#database.prepare(`
      SELECT failed_attempts FROM lived_now_next_boundaries
      WHERE thread_id=? AND situation_id=? AND due_at=?
    `).get(threadId,situationId,dueAt);
    if(prior===undefined)return {stale:true,blocked:false,attempts:0};
    const attempts=prior.failed_attempts+1;
    // Keep one durable recovery deadline even after repeated failure.
    // A persistent coverage failure waits a day; transient failures back off.
    const delay=unavailable||attempts>=4
      ?24*60*60_000:60_000*2**(attempts-1);
    const nextAt=new Date(Date.parse(at)+delay).toISOString();
    this.#database.prepare(`
      UPDATE lived_now_next_boundaries
      SET failed_attempts=?,blocked_reason=?,due_at=?
      WHERE thread_id=? AND situation_id=? AND due_at=?
    `).run(attempts,unavailable||attempts>=3?message:null,nextAt,
      threadId,situationId,dueAt);
    return {blocked:unavailable||attempts>=3,attempts,nextDueAt:nextAt};
  }

  // A resting life is not advanced, perceived, or offered to others.
  threadLifeRests(threadId){
    assertId("life rest Thread",threadId);
    return this.#database.prepare(
      "SELECT 1 FROM thread_life_rest WHERE thread_id=?",
    ).get(threadId)!==undefined;
  }

  inspectLivedBoundary(threadId){
    this.#requireThread(threadId);
    // An existing World may be inspected before its first post-upgrade
    // writable LivedNow session creates this optional frontier.
    if(this.#readOnly&&!worldTableExists(this.#database,"lived_now_next_boundaries"))return null;
    const row=this.#database.prepare(`
      SELECT situation_id,due_at,blocked_reason,failed_attempts
      FROM lived_now_next_boundaries WHERE thread_id=?
    `).get(threadId);
    return row===undefined?null:Object.freeze({
      situationId:row.situation_id,dueAt:row.due_at,
      blockedReason:row.blocked_reason,failedAttempts:row.failed_attempts,
    });
  }

  settleLivedBoundary({threadId,situationId,dueAt,blockedReason=null}){
    if(this.#readOnly)throw new LivedNowConflictError("read-only lived-now store cannot settle");
    assertId("settled lived boundary threadId",threadId);
    assertId("settled lived boundary situationId",situationId);
    assertIsoTimestamp("settled lived boundary dueAt",dueAt);
    if(blockedReason!==null&&(typeof blockedReason!=="string"
      ||blockedReason.length===0||blockedReason.length>180)){
      throw new TypeError("lived boundary reason must be short");
    }
    return this.#database.prepare(`
      UPDATE lived_now_next_boundaries
      SET due_at=NULL,blocked_reason=?
      WHERE thread_id=? AND situation_id=? AND due_at=?
    `).run(blockedReason,threadId,situationId,dueAt).changes===1;
  }

  getCurrentSituation(threadId) {
    this.#requireThread(threadId);
    const row = this.#database.prepare(`
      SELECT situation_id,thread_id,established_at,record_json,record_digest
      FROM current_situation_frontier WHERE thread_id=?
    `).get(threadId);
    return row === undefined ? null : situationFromRow(row,worldSchemaReady(this.#database));
  }

  // Historical scene reads must resolve the latest situation at the
  // occurrence instant, including a departure enacted at that same instant.
  getSituationAt(threadId,at){
    this.#requireThread(threadId);
    assertIsoTimestamp("historical situation at",at);
    const row=this.#database.prepare(`
      SELECT situation_id,thread_id,established_at,record_json,record_digest
      FROM current_situation_records
      WHERE thread_id=? AND established_at<=?
      ORDER BY established_at DESC,situation_id DESC LIMIT 1
    `).get(threadId,at);
    return row===undefined?null:situationFromRow(row,worldSchemaReady(this.#database));
  }

  // Every enacted situation that held at some moment in [from, to].
  listSituationsDuring(threadId,from,to){
    this.#requireThread(threadId);
    assertIsoTimestamp("situations during from",from);
    assertIsoTimestamp("situations during to",to);
    const opening=this.getSituationAt(threadId,from);
    const later=this.#database.prepare(`
      SELECT situation_id,thread_id,established_at,record_json,record_digest
      FROM current_situation_records
      WHERE thread_id=? AND established_at>? AND established_at<=?
      ORDER BY established_at,situation_id LIMIT 32
    `).all(threadId,from,to).map(row=>situationFromRow(row,worldSchemaReady(this.#database)));
    return [...(opening===null?[]:[opening]),...later];
  }

  getPreviousSituation(threadId, before) {
    this.#requireThread(threadId);
    assertIsoTimestamp("previous situation before", before);
    const row = this.#database.prepare(`
      SELECT * FROM current_situation_records
      WHERE thread_id=? AND established_at<?
      ORDER BY established_at DESC,situation_id DESC LIMIT 1
    `).get(threadId, before);
    return row === undefined ? null : situationFromRow(row,worldSchemaReady(this.#database));
  }

  listRecentSituations(threadId,{limit=8}={}){
    this.#requireThread(threadId);
    if(!Number.isSafeInteger(limit)||limit<1||limit>16){
      throw new TypeError("recent Thread situation read must be bounded");
    }
    return this.#database.prepare(`
      SELECT situation_id,thread_id,established_at,record_json,record_digest
      FROM current_situation_records WHERE thread_id=?
      ORDER BY established_at DESC,situation_id DESC LIMIT ?
    `).all(threadId,limit).map(situationFromRow);
  }

  listCurrentSituations({ at, livingOnly = false, includeLifeContinuity = false } = {}) {
    if (!at) throw new TypeError("listCurrentSituations requires an at timestamp");
    assertIsoTimestamp("listCurrentSituations at", at);
    const rows = this.#database.prepare(`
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
    `).all(at,at,at);
    return rows.map(row=>{
      const situation=situationFromRow(row,worldSchemaReady(this.#database));
      if(!includeLifeContinuity)return situation;
      return Object.freeze({
        ...situation,
        lifeContinuity:Object.freeze({
          currentAt:situation.establishedAt,
          planHorizonEnd:row.life_horizon_end??null,
          nextAutonomousBoundary:row.life_boundary_situation_id===null?null:Object.freeze({
            situationId:row.life_boundary_situation_id,
            dueAt:row.life_due_at,
            blockedReason:row.life_blocked_reason,
            failedAttempts:row.life_failed_attempts,
          }),
        }),
      });
    });
  }

  // The venue index narrows the search; the result limit applies only after
  // resolving each Thread's latest enacted presence, not to historical bindings.
  listCurrentVenueSituations({venueRef,at,limit=8,excludeThreadId=null}={}){
    assertId("shared venue reference",venueRef);
    assertIsoTimestamp("venue presence time",at);
    if(excludeThreadId!==null)assertId("excluded venue Thread",excludeThreadId);
    if(!Number.isSafeInteger(limit)||limit<1||limit>16){
      throw new TypeError("venue presence limit must be 1-16");
    }
    const rows=this.#database.prepare(`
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
        AND s.thread_id IN (SELECT thread_id FROM threads WHERE status<>'retired')
        AND NOT EXISTS (SELECT 1 FROM thread_life_rest life_rest WHERE life_rest.thread_id=s.thread_id)
      ORDER BY v.thread_id LIMIT ?
    `).all(at,at,venueRef,excludeThreadId,excludeThreadId,limit);
    // Newly admitted public venues have a shared wpl_* ref and do not need
    // one historical binding per Thread. Search the indexed enacted ref,
    // then confirm it is still that person's latest actual situation.
    const publicRows=this.#database.prepare(`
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
      venueRef,at,excludeThreadId,excludeThreadId,
      venueRef,at,at,excludeThreadId,excludeThreadId,limit,
    );
    const present=new Map([...rows,...publicRows]
      .map(row=>[row.thread_id,situationFromRow(row,worldSchemaReady(this.#database))]));
    return [...present.values()].sort((a,b)=>a.threadId.localeCompare(b.threadId))
      .slice(0,limit);
  }

  listRecentCurrentSituations({at,since,limit=8}={}){
    assertIsoTimestamp("recent situations at",at);
    assertIsoTimestamp("recent situations since",since);
    if(!Number.isSafeInteger(limit)||limit<1||limit>32){
      throw new TypeError("recent situations limit must be 1-32");
    }
    const rows=this.#database.prepare(`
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
    `).all(since,at,since,at,at,limit);
    return rows.map(situationFromRow);
  }

  listLocatedGenesisContexts(threadIds){
    if(!Array.isArray(threadIds)||threadIds.length===0)return [];
    const rows=this.#database.prepare(`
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
    return rows.map(row=>Object.freeze({
      threadId:row.thread_id,
      privatePlace:privatePlaceEvidence(row.thread_id,row.place_ref,
        row.private_json,row.private_digest),
      placeEpisode:placeEpisodeEvidence(row.place_ref,row.episode_json,
        row.episode_digest,row.witness_digest),
    }));
  }

  listCurrentLocationEvidence({ at } = {}) {
    const situations = this.listCurrentSituations({ at, livingOnly:true, includeLifeContinuity:true });
    if (situations.length === 0) return [];

    const references = [...new Set(situations.flatMap(observedPlaceRefs))];
    const rows = this.#database.prepare(`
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
      worldPlace:worldPlaceEvidence(row.ref, row.world_json, row.world_digest),
      placeEpisode:placeEpisodeEvidence(
        row.ref,
        row.place_json,
        row.place_digest,
        row.witness_digest,
      ),
    })]));

    // One indexed lookup for present privately located places. A private
    // address stays in World; only a locality-level projection leaves here.
    const privateTargets = situations
      .filter(situation => situation.location.kind === "place"
        && (situation.location.placeRef.startsWith("per:")
          || situation.location.placeRef.startsWith("wpl_")))
      .map(situation => [situation.threadId, situation.location.placeRef]);
    const privateRows = privateTargets.length === 0 ? [] : this.#database.prepare(`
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
    const privateByThread = new Map(privateRows.map(row => [
      row.thread_id,privatePlaceEvidence(
        row.thread_id,row.place_ref,row.record_json,row.record_digest,
      ),
    ]));

    const needsContext=[...new Set(situations.filter(situation=>
      observedPlaceRefs(situation).some(ref=>{
        const evidence=evidenceByRef.get(ref);
        return isModernGenesisPlace(evidence?.placeEpisode)
          ||isModernGenesisWorldPlace(evidence?.worldPlace);
      })&&!privateByThread.has(situation.threadId)
    ).map(situation=>situation.threadId))];
    const anchorsByThread=new Map();
    for(const anchor of this.listLocatedGenesisContexts(needsContext)){
      const items=anchorsByThread.get(anchor.threadId)??[];
      items.push(anchor);
      anchorsByThread.set(anchor.threadId,items);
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
      const worldPlaces=observedPlaceRefs(currentSituation)
        .map(ref=>this.getWorldPlace(currentSituation.threadId,ref,{required:false}))
        .filter(Boolean);
      const placeEpisodes=evidence.map(item=>item.placeEpisode).filter(Boolean);
      const anchors=anchorsByThread.get(currentSituation.threadId)??[];
      const ownedWorld={
        worldPlaces,threadId:currentSituation.threadId,
      };
      return Object.freeze({
        threadId:currentSituation.threadId,
        currentSituation,
        lifeContinuity:currentSituation.lifeContinuity??null,
        privatePlace:privateByThread.get(currentSituation.threadId)??null,
        contextLocations:Object.freeze(genesisContextLocations(
          placeEpisodes,anchors,ownedWorld,
        )),
        privateContextLocations:Object.freeze(genesisContextLocations(
          placeEpisodes,anchors,{...ownedWorld,privatePerspective:true},
        )),
        worldPlaces:Object.freeze(worldPlaces),
        placeEpisodes:Object.freeze(placeEpisodes),
      });
    });
  }

  enactCurrentSituation(input) {
    if (this.#readOnly) throw new LivedNowConflictError("read-only lived-now store cannot write");
    assertPlainObject("enact current situation input", input);
    assertExactKeys("enact current situation input", input, [
      "threadId",
      "situationId",
      "establishedAt",
      "observation",
      "materialization",
    ]);
    assertId("enact current situation input.threadId", input.threadId);
    assertId("enact current situation input.situationId", input.situationId);
    assertIsoTimestamp("enact current situation input.establishedAt", input.establishedAt);
    this.#requireThreadTime(input.threadId, "current situation", input.establishedAt);

    try {
      return this.#database.transaction(() => {
        const personalPlan = this.latestPlan(input.threadId, "personal", { at: input.establishedAt });
        if (personalPlan === null) {
          throw new LivedNowConflictError("World cannot establish a current situation without a personal plan");
        }
        const carePlan = this.latestPlan(input.threadId, "care", { at: input.establishedAt });
        const situation = resolveCurrentSituation({
          situationId: input.situationId,
          establishedAt: input.establishedAt,
          personalPlan,
          carePlan,
          observation: input.observation,
          ...(input.materialization === undefined ? {} : { materialization: input.materialization }),
        });

        for (const reference of observedPlaceRefs(situation)) {
          this.#requirePlace(input.threadId, reference);
        }
        this.#resolveLivedReferences(
          input.threadId,
          situation.evidenceRefs,
        );

        const existing = this.getSituation(input.situationId, { required: false });
        if (existing !== null) {
          if (canonicalJson(existing) === canonicalJson(situation)) return existing;
          throw new LivedNowConflictError(
            `current situation ${input.situationId} already exists differently`,
          );
        }

        const recordJson = canonicalJson(situation);
        this.#database.prepare(`
          INSERT INTO current_situation_records(
            situation_id,thread_id,established_at,record_json,record_digest
          ) VALUES (?,?,?,?,?)
        `).run(
          situation.situationId,
          situation.threadId,
          situation.establishedAt,
          recordJson,
          digest(situation),
        );
        // Arriving at a public venue is how a Thread comes to know it, so it
        // can choose to go back (learning-place gap, Nov 29).
        const arrivedAt=situation.phase==="at_place"&&situation.location?.kind==="place"
          ?situation.location.placeRef:null;
        if(arrivedAt!==null&&getWorldPublicPlace(this.#database,arrivedAt)!==null){
          learnWorldPublicPlace(this.#database,situation.threadId,arrivedAt);
        }
        return situation;
      });
    } catch (error) {
      throw translateStorageError(error);
    }
  }
}

export function openLivedNowStore(storage, options) {
  return new LivedNowStore(storage, options);
}

export function openLivedNowInspectionStore(storage) {
  return new LivedNowStore(storage, { readOnly: true });
}
