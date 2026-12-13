// Role in Fibre: Materializes personal and shared World places from Genesis
// contexts and admitted public venues for LivedNow enactment.
import { worldTableExists,worldSchemaReady } from "./world-state-storage.mjs";
import {
  IntegrityError,
  canonicalJson,
  sha256,
} from "./persistence-common.mjs";
import { normalizeGenesisWorldSpec } from "./genesis-domain.mjs";
import {genesisPlaceLabel} from "./genesis-place-presentation.mjs";
import { normalizeGenesisHistoricalEnvelopePlan } from "./genesis-historical-envelope-authority.mjs";

// One admission of Genesis places into the live World. Its version names the
// identity namespace and authority of every admitted place, so it stays fixed
// and each admitted place keeps its reference. Which kinds are admitted grows:
// a school and a market joined learning places on November 21, 2026, so a
// life can be more than one library (livelihood L1, ADR-0039).
export const LIVE_WORLD_PLACE_POLICY = Object.freeze({
  version:"live-world-place-admission-v1",
  admittedPlaceKinds:Object.freeze(["library_or_learning","school","market_or_commerce"]),
});

const tableExists=worldTableExists;

// A Genesis context World admitted with no real venue bound to it: a
// description of where a childhood was spent, not somewhere a Thread can go
// today (the learning-place gap, Nov 29). A Thread in one may stay; none is
// offered as a new destination or kept as where its days are spent.
export const unboundContext=(place)=>place?.authority===LIVE_WORLD_PLACE_POLICY.version
  &&(place.physicalVenue??null)===null;

function parseRecord(name, value) {
  try { return JSON.parse(value); }
  catch (error) { throw new IntegrityError(`${name} is not valid JSON: ${error.message}`); }
}

function digest(record) {
  return `sha256:${sha256(canonicalJson(record))}`;
}

export function liveWorldRef(sourceWorldRef) {
  return `lworld_${sha256(canonicalJson({
    policy:LIVE_WORLD_PLACE_POLICY.version,
    sourceWorldRef,
  }))}`;
}

export function liveWorldPlaceRef({ sourceWorldRef, sourcePlaceId, placeKind }) {
  return `wpl_${sha256(canonicalJson({
    policy:LIVE_WORLD_PLACE_POLICY.version,
    sourceWorldRef,
    sourcePlaceId,
    placeKind,
  }))}`;
}

export function createLiveWorldPlaceTables(database) {
  database.exec(`
    CREATE TABLE IF NOT EXISTS live_world_contexts (
      source_world_ref TEXT PRIMARY KEY,
      time_zone TEXT,
      recorded_at TEXT NOT NULL
    ) STRICT;

    CREATE TABLE IF NOT EXISTS live_world_source_places (
      source_world_ref TEXT NOT NULL,
      source_place_id TEXT NOT NULL,
      ordinal INTEGER NOT NULL CHECK(ordinal>=0),
      record_json TEXT NOT NULL CHECK(json_valid(record_json)),
      PRIMARY KEY(source_world_ref,source_place_id)
    ) STRICT;

    CREATE TABLE IF NOT EXISTS live_world_place_records (
      place_ref TEXT PRIMARY KEY,
      live_world_ref TEXT NOT NULL,
      source_world_ref TEXT NOT NULL,
      source_place_id TEXT NOT NULL,
      place_kind TEXT NOT NULL,
      record_json TEXT NOT NULL CHECK (json_valid(record_json)),
      record_digest TEXT NOT NULL CHECK (record_digest LIKE 'sha256:%'),
      UNIQUE(source_world_ref,source_place_id,place_kind)
    ) STRICT;

    CREATE INDEX IF NOT EXISTS idx_live_world_places_world
      ON live_world_place_records(source_world_ref,place_kind,place_ref);

    -- External, independently attested physical identity: Genesis kind is
    -- historical context and is never a physical-venue admission decision.
    CREATE TABLE IF NOT EXISTS live_physical_venue_bindings (
      thread_id TEXT NOT NULL,
      context_place_ref TEXT NOT NULL,
      venue_ref TEXT NOT NULL,
      display_name TEXT NOT NULL,
      locality TEXT NOT NULL,
      country TEXT NOT NULL,
      evidence_ref TEXT NOT NULL,
      PRIMARY KEY (thread_id,context_place_ref),
      FOREIGN KEY (context_place_ref) REFERENCES live_world_place_records(place_ref)
    ) STRICT;

    CREATE INDEX IF NOT EXISTS idx_live_physical_venue_bindings_venue
      ON live_physical_venue_bindings(venue_ref);

    CREATE TRIGGER IF NOT EXISTS live_world_place_records_no_update
      BEFORE UPDATE ON live_world_place_records
      BEGIN SELECT RAISE(ABORT,'live_world_place_records is immutable'); END;
    CREATE TRIGGER IF NOT EXISTS live_world_place_records_no_delete
      BEFORE DELETE ON live_world_place_records
      BEGIN SELECT RAISE(ABORT,'live_world_place_records is immutable'); END;
  `);
}

function worldRefForThread(database, threadId) {
  if (!tableExists(database, "fibre_civil_registrations")) return null;
  return database.prepare(
    "SELECT world_ref FROM fibre_civil_registrations WHERE thread_id=?",
  ).get(threadId)?.world_ref ?? null;
}

function envelopeAuthorityForWorld(database, sourceWorldRef) {
  const kinds = new Map();
  let timeZone = null;
  if (!tableExists(database, "genesis_historical_envelope_plans")) {
    return { kinds, timeZone };
  }
  const rows = database.prepare(
    "SELECT record_json FROM genesis_historical_envelope_plans WHERE world_spec_id=? ORDER BY thread_id",
  ).all(sourceWorldRef);
  for (const row of rows) {
    const plan = normalizeGenesisHistoricalEnvelopePlan(
      parseRecord(`historical-envelope plan for ${sourceWorldRef}`, row.record_json),
      IntegrityError,
    );
    if (timeZone !== null && timeZone !== plan.timeZone) {
      throw new IntegrityError(`Genesis World ${sourceWorldRef} has conflicting time zones`);
    }
    timeZone = plan.timeZone;
    for (const envelope of plan.envelopes) {
      const previous = kinds.get(envelope.placeRef);
      if (previous !== undefined && previous !== envelope.placeKind) {
        throw new IntegrityError(
          `Genesis place ${envelope.placeRef} has conflicting kinds ${previous}/${envelope.placeKind}`,
        );
      }
      kinds.set(envelope.placeRef, envelope.placeKind);
    }
  }
  return { kinds, timeZone };
}

function worldSpecFor(database, sourceWorldRef) {
  if (!tableExists(database, "genesis_world_specs")) return null;
  const row = database.prepare(
    "SELECT record_json FROM genesis_world_specs WHERE world_spec_id=?",
  ).get(sourceWorldRef);
  if (row === undefined) return null;
  return normalizeGenesisWorldSpec(
    parseRecord(`Genesis WorldSpec ${sourceWorldRef}`, row.record_json),
  );
}

function recordFromRow(row,trusted=false) {
  const record = parseRecord(`live World place ${row.place_ref}`, row.record_json);
  if(trusted)return Object.freeze(record);
  if (canonicalJson(record) !== row.record_json || digest(record) !== row.record_digest) {
    throw new IntegrityError(`live World place ${row.place_ref} failed canonical/digest verification`);
  }
  return Object.freeze(record);
}

function presentedLivePlace(record,physicalVenue=null){
  // Immutable stored descriptions remain authoritative even after relabeling.
  return Object.freeze({
    ...record,
    displayName:physicalVenue?.displayName
      ??genesisPlaceLabel(record.sourcePlaceId)??record.displayName,
    description:record.displayName,
    ...(physicalVenue===null?{}:{physicalVenue}),
  });
}

export function genesisWorldPlacesForThread(database,threadId){
  const worldRef=worldRefForThread(database,threadId);
  if(worldRef===null)return Object.freeze([]);
  if(worldSchemaReady(database))return Object.freeze(database.prepare(`
    SELECT record_json FROM live_world_source_places
    WHERE source_world_ref=? ORDER BY ordinal
  `).all(worldRef).map(row=>parseRecord("admitted Genesis place",row.record_json)));
  return Object.freeze(worldSpecFor(database,worldRef)?.places??[]);
}

// Called only when Genesis publishes a birth or installation backfills Worlds.
// It is deliberately never invoked by runtime planning or read projection.
export function materializeLiveWorldPlacesForWorld(database,sourceWorldRef,{
  recordedAt=new Date().toISOString(),
}={}){
  const world=worldSpecFor(database,sourceWorldRef);
  if(world===null)return;
  const {kinds,timeZone}=envelopeAuthorityForWorld(database,sourceWorldRef);
  database.prepare(`INSERT INTO live_world_contexts(source_world_ref,time_zone,recorded_at)
    VALUES(?,?,?) ON CONFLICT(source_world_ref) DO UPDATE SET
      time_zone=COALESCE(excluded.time_zone,live_world_contexts.time_zone),
      recorded_at=excluded.recorded_at`).run(sourceWorldRef,timeZone,recordedAt);
  const admittedKinds=new Set(LIVE_WORLD_PLACE_POLICY.admittedPlaceKinds);
  const liveWorld=liveWorldRef(sourceWorldRef);
  for(const [ordinal,place] of world.places.entries()){
    database.prepare(`INSERT OR IGNORE INTO live_world_source_places(
      source_world_ref,source_place_id,ordinal,record_json
    ) VALUES(?,?,?,?)`).run(sourceWorldRef,place.placeId,ordinal,canonicalJson(place));
    const placeKind=kinds.get(place.placeId)??null;
    if(!admittedKinds.has(placeKind))continue;
    const record=Object.freeze({
      ref:liveWorldPlaceRef({sourceWorldRef,sourcePlaceId:place.placeId,placeKind}),
      liveWorldRef:liveWorld,sourceWorldRef,sourcePlaceId:place.placeId,
      placeKind,displayName:place.description,authority:LIVE_WORLD_PLACE_POLICY.version,
    });
    database.prepare(`INSERT OR IGNORE INTO live_world_place_records(
      place_ref,live_world_ref,source_world_ref,source_place_id,place_kind,
      record_json,record_digest
    ) VALUES (?,?,?,?,?,?,?)`).run(
      record.ref,record.liveWorldRef,record.sourceWorldRef,record.sourcePlaceId,
      record.placeKind,canonicalJson(record),digest(record),
    );
  }
}

export function ensureLiveWorldPlaces(database,threadId,{recordedAt=undefined}={}){
  if(worldSchemaReady(database))return listLiveWorldPlaces(database,threadId);
  const sourceWorldRef=worldRefForThread(database,threadId);
  if(sourceWorldRef===null)return Object.freeze([]);
  materializeLiveWorldPlacesForWorld(database,sourceWorldRef,
    recordedAt===undefined?{}:{recordedAt});
  return listLiveWorldPlaces(database,threadId);
}

// A stable, externally grounded physical identity is explicit World authority.
// A Genesis WorldSpec place kind, shared text, or matching source ID isn't one.
export function bindLivePhysicalVenue(database,{
  threadId,contextPlaceRef,venueIdentity,displayName,locality,country,evidenceRef,
}){
  const source=resolveLiveWorldPlace(database,threadId,contextPlaceRef);
  if(source===null)throw new TypeError("physical venue requires an admitted context place");
  for(const [name,value] of Object.entries({
    venueIdentity,displayName,locality,country,evidenceRef,
  })){
    if(typeof value!=="string"||value.trim()===""){
      throw new TypeError(`physical venue ${name} is required`);
    }
  }
  // Identity must distinguish even same-named venues in one locality.
  const venueRef=`venue_${sha256(canonicalJson({
    identity:venueIdentity.trim(),
    country:country.trim(),
  }))}`;
  const sameVenue=database.prepare(`
    SELECT display_name,locality,country
    FROM live_physical_venue_bindings WHERE venue_ref=? LIMIT 1
  `).get(venueRef);
  if(sameVenue!==undefined&&(sameVenue.display_name!==displayName.trim()
    ||sameVenue.locality!==locality.trim()||sameVenue.country!==country.trim())){
    throw new IntegrityError("physical venue identity contradicts admitted locality or name");
  }
  const row=database.prepare(`
    SELECT venue_ref,display_name,locality,country,evidence_ref
    FROM live_physical_venue_bindings WHERE thread_id=? AND context_place_ref=?
  `).get(threadId,contextPlaceRef);
  const record={
    venueRef,displayName:displayName.trim(),locality:locality.trim(),
    country:country.trim(),evidenceRef:evidenceRef.trim(),
  };
  if(row!==undefined){
    if(row.venue_ref!==record.venueRef||row.display_name!==record.displayName
      ||row.locality!==record.locality||row.country!==record.country
      ||row.evidence_ref!==record.evidenceRef){
      throw new IntegrityError("physical venue already has different authority");
    }
  }else{
    database.prepare(`
      INSERT INTO live_physical_venue_bindings(
        thread_id,context_place_ref,venue_ref,display_name,locality,country,evidence_ref
      ) VALUES (?,?,?,?,?,?,?)
    `).run(threadId,contextPlaceRef,venueRef,record.displayName,record.locality,
      record.country,record.evidenceRef);
  }
  return physicalVenueFor(database,threadId,contextPlaceRef);
}

export function resolveLivePhysicalVenue(database,venueRef){
  if(typeof venueRef!=="string"||!venueRef.startsWith("venue_")
    ||!tableExists(database,"live_physical_venue_bindings"))return null;
  const row=database.prepare(`
    SELECT venue_ref,display_name,locality,country,evidence_ref
    FROM live_physical_venue_bindings WHERE venue_ref=? LIMIT 1
  `).get(venueRef);
  return row===undefined?null:Object.freeze({
    ref:row.venue_ref,displayName:row.display_name,locality:row.locality,
    country:row.country,evidenceRef:row.evidence_ref,
  });
}

function physicalVenueFor(database,threadId,contextPlaceRef){
  if(!tableExists(database,"live_physical_venue_bindings"))return null;
  const row=database.prepare(`
    SELECT venue_ref,display_name,locality,country,evidence_ref
    FROM live_physical_venue_bindings WHERE thread_id=? AND context_place_ref=?
  `).get(threadId,contextPlaceRef);
  return row===undefined?null:Object.freeze({
    ref:row.venue_ref,
    displayName:row.display_name,
    locality:row.locality,
    country:row.country,
    evidenceRef:row.evidence_ref,
  });
}

export function listLiveWorldPlaces(database, threadId) {
  const sourceWorldRef = worldRefForThread(database, threadId);
  if (sourceWorldRef === null || !tableExists(database, "live_world_place_records")) {
    return Object.freeze([]);
  }
  const rows = database.prepare(`
    SELECT place_ref,record_json,record_digest
    FROM live_world_place_records
    WHERE source_world_ref=?
    ORDER BY place_kind,place_ref
  `).all(sourceWorldRef);
  const venueRows=tableExists(database,"live_physical_venue_bindings")
    ?database.prepare(`
      SELECT b.context_place_ref,b.venue_ref,b.display_name,b.locality,
        b.country,b.evidence_ref
      FROM live_physical_venue_bindings b
      JOIN live_world_place_records w ON w.place_ref=b.context_place_ref
      WHERE b.thread_id=? AND w.source_world_ref=?
    `).all(threadId,sourceWorldRef)
    :[];
  const venues=new Map(venueRows.map((row)=>[row.context_place_ref,Object.freeze({
    ref:row.venue_ref,displayName:row.display_name,
    locality:row.locality,country:row.country,evidenceRef:row.evidence_ref,
  })]));
  return Object.freeze(rows.map((row)=>{
    const record=recordFromRow(row,worldSchemaReady(database));
    const physicalVenue=venues.get(record.ref);
    return presentedLivePlace(record,physicalVenue??null);
  }));
}

export function resolveLiveWorldPlace(database, threadId, reference) {
  if (typeof reference !== "string" || !reference.startsWith("wpl_")) return null;
  const sourceWorldRef=worldRefForThread(database,threadId);
  if(sourceWorldRef===null||!tableExists(database,"live_world_place_records"))return null;
  // A single plan reference needs one place, not every historical place in
  // this World. Preserve Thread-specific physical-venue authority.
  const row=database.prepare(`
    SELECT place_ref,record_json,record_digest FROM live_world_place_records
    WHERE place_ref=? AND source_world_ref=?
  `).get(reference,sourceWorldRef);
  if(row===undefined)return null;
  const record=recordFromRow(row,worldSchemaReady(database));
  const physicalVenue=physicalVenueFor(database,threadId,reference);
  return presentedLivePlace(record,physicalVenue);
}

export function liveWorldContext(database, threadId) {
  const sourceWorldRef = worldRefForThread(database, threadId);
  if (sourceWorldRef === null) return null;
  const timeZone=worldSchemaReady(database)
    ?database.prepare("SELECT time_zone FROM live_world_contexts WHERE source_world_ref=?")
      .get(sourceWorldRef)?.time_zone??null
    :envelopeAuthorityForWorld(database,sourceWorldRef).timeZone;
  if (timeZone === null) return null;
  return Object.freeze({
    sourceWorldRef,
    liveWorldRef:liveWorldRef(sourceWorldRef),
    timeZone,
    places:listLiveWorldPlaces(database, threadId),
  });
}
