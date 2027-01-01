// Role in Fibre: Live World public place registry, venue admission, and
// locality lookup grounding where Threads travel, gather, and work.
import {isTimeZone} from "#core/src/civil-time.mjs";
import {
  IntegrityError,assertId,assertNonEmpty,
  assertPlainObject,canonicalJson,sha256,
} from "./persistence-common.mjs";
import { resolveLivePhysicalVenue,resolveLiveWorldPlace } from "./live-world-place.mjs";
import {worldSchemaReady} from "./world-state-storage.mjs";
import {normalizeVenueSchedule} from "./venue-schedule.mjs";
import {normalizeShelves} from "./venue-shelves.mjs";
import {MOVE_MS} from "./place-containment.mjs";
import {createPlacePresenceTables,getKnownPrivatePlace} from "./place-presence.mjs";
import {createWorldPeopleTables} from "./world-people-store.mjs";

const WORLD_PLACE_AUTHORITY="world-public-place-v1";
const PRIVATE_PLACE_AUTHORITY="world-private-place-v1";

function placeScale(value){
  if(value===null||value===undefined)return null;
  if(typeof value!=="string"||!Object.hasOwn(MOVE_MS,value)){
    throw new TypeError("World place scale must be dwelling, compound, building, or complex");
  }
  return value;
}

function digest(value){return `sha256:${sha256(canonicalJson(value))}`;}
function text(name,value){assertNonEmpty(name,value);return value.trim();}
function coordinates(lat,long){
  if(!Number.isFinite(lat)||lat < -90||lat > 90
    ||!Number.isFinite(long)||long < -180||long > 180){
    throw new TypeError("World place requires valid geographical coordinates");
  }
}
function timeZone(value){
  text("World place timeZone",value);
  if(!isTimeZone(value))throw new TypeError("World place timeZone must be an IANA zone");
}
function stored(row,label,trusted=false){
  if(!row)return null;
  const value=JSON.parse(row.record_json);
  if(!trusted&&(row.record_digest!==digest(value)||canonicalJson(value)!==row.record_json)){
    throw new IntegrityError(`${label} failed World record integrity`);
  }
  return Object.freeze(value);
}

export function createLiveWorldGeographyTables(db){
  db.exec(`
    CREATE TABLE IF NOT EXISTS world_public_places(
      place_ref TEXT PRIMARY KEY,
      venue_ref TEXT NOT NULL UNIQUE,
      locality TEXT NOT NULL,
      country_code TEXT NOT NULL,
      record_json TEXT NOT NULL CHECK(json_valid(record_json)),
      record_digest TEXT NOT NULL,
      discovery_json TEXT NOT NULL DEFAULT 'null' CHECK(json_valid(discovery_json)),
      appearance_json TEXT NOT NULL DEFAULT 'null' CHECK(json_valid(appearance_json))
    ) STRICT;
    CREATE INDEX IF NOT EXISTS idx_world_public_places_locality
      ON world_public_places(country_code,locality,place_ref);
    CREATE INDEX IF NOT EXISTS idx_world_public_places_city
      ON world_public_places(locality COLLATE NOCASE,place_ref);
    CREATE TABLE IF NOT EXISTS world_private_place_locations(
      thread_id TEXT NOT NULL,
      place_ref TEXT NOT NULL,
      record_json TEXT NOT NULL CHECK(json_valid(record_json)),
      record_digest TEXT NOT NULL,
      PRIMARY KEY(thread_id,place_ref)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS world_places(
      place_ref TEXT PRIMARY KEY,
      record_json TEXT NOT NULL CHECK(json_valid(record_json)),
      record_digest TEXT NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS thread_known_places(
      thread_id TEXT NOT NULL,
      place_ref TEXT NOT NULL,
      learned_from_thread_id TEXT,
      source_ref TEXT,
      learned_at TEXT,
      PRIMARY KEY(thread_id,place_ref)
    ) STRICT;
  `);
  // Migrate old World venue rows at schema installation, never per request.
  const columns=db.prepare("PRAGMA table_info(world_public_places)").all();
  if(!columns.some(column=>column.name==="discovery_json")){
    db.exec("ALTER TABLE world_public_places ADD COLUMN discovery_json TEXT NOT NULL DEFAULT 'null' CHECK(json_valid(discovery_json))");
  }
  if(!columns.some(column=>column.name==="appearance_json")){
    db.exec("ALTER TABLE world_public_places ADD COLUMN appearance_json TEXT NOT NULL DEFAULT 'null' CHECK(json_valid(appearance_json))");
  }
  const knownCols=db.prepare("PRAGMA table_info(thread_known_places)").all();
  if(!knownCols.some(column=>column.name==="learned_from_thread_id")){
    db.exec("ALTER TABLE thread_known_places ADD COLUMN learned_from_thread_id TEXT");
  }
  if(!knownCols.some(column=>column.name==="source_ref")){
    db.exec("ALTER TABLE thread_known_places ADD COLUMN source_ref TEXT");
  }
  if(!knownCols.some(column=>column.name==="learned_at")){
    db.exec("ALTER TABLE thread_known_places ADD COLUMN learned_at TEXT");
  }
  db.exec(`CREATE INDEX IF NOT EXISTS idx_world_public_places_discovery
    ON world_public_places(country_code,locality,place_ref)
    WHERE json_extract(discovery_json,'$.listed')=1`);
  createPlacePresenceTables(db);
  createWorldPeopleTables(db);
}

function placeKey(value){return text("World place name",value).normalize("NFKC").toLocaleLowerCase("en-US");}

// One World entity for a shared city, sub-city, or neighbourhood. An unverified
// specific place is scoped to its discoverer until its physical identity is established.
export function getSharedWorldPlace(db,placeRef){
  if(typeof placeRef!=="string"||!placeRef.startsWith("wpl_"))return null;
  const row=db.prepare("SELECT record_json,record_digest FROM world_places WHERE place_ref=?").get(placeRef);
  const place=stored(row,"World place",worldSchemaReady(db));
  return place!==null&&["city","sub_city","neighbourhood"].includes(place.placeKind)?place:null;
}

export function getWorldPlaceEntity(db,threadId,placeRef){
  if(typeof placeRef!=="string"||!placeRef.startsWith("wpl_"))return null;
  const row=db.prepare(`SELECT p.record_json,p.record_digest
    FROM world_places p JOIN thread_known_places k ON k.place_ref=p.place_ref
    WHERE p.place_ref=? AND k.thread_id=?`).get(placeRef,threadId);
  const place=stored(row,"World place",worldSchemaReady(db));
  if(place!==null&&place.placeKind==="place"&&place.ownerThreadId&&place.ownerThreadId!==threadId){
    return getKnownPrivatePlace(db,threadId,place.ref)===null?null:place;
  }
  return place;
}

export function listKnownWorldPlaces(db,threadId,{limit=24}={}){
  assertId("known World Thread",threadId);
  if(!Number.isSafeInteger(limit)||limit<1||limit>64)
    throw new TypeError("known World places need bounded limit");
  return Object.freeze(db.prepare(`SELECT p.record_json,p.record_digest
    FROM thread_known_places k JOIN world_places p ON p.place_ref=k.place_ref
    WHERE k.thread_id=? AND json_extract(p.record_json,'$.supersededBy') IS NULL ORDER BY p.place_ref LIMIT ?`
  ).all(threadId,limit).map(row=>stored(row,"World place",worldSchemaReady(db))));
}

// A Thread's private copy of a place that is now one shared place (a pre-N0
// neighbourhood): kept, never deleted, but no longer among what the Thread
// knows to go to, so it cannot go to its own copy instead of where its
// neighbours are.
export function supersedeWorldPlace(db,placeRef,byRef){
  assertId("superseded World place",placeRef);assertId("superseding World place",byRef);
  const place=stored(db.prepare("SELECT record_json,record_digest FROM world_places WHERE place_ref=?").get(placeRef),"World place");
  if(place===null||place.placeKind!=="place")return null;
  if(place.supersededBy===byRef)return place;
  const record=Object.freeze({...place,supersededBy:byRef});
  db.prepare("UPDATE world_places SET record_json=?,record_digest=? WHERE place_ref=?").run(canonicalJson(record),digest(record),placeRef);
  return record;
}

// Structured shape for a Thread-proposed new destination: never relies on
// comma-splitting Thread prose (`name: null` names a whole city).
export const NEW_PLACE_SCHEMA=Object.freeze({
  type:"object",
  additionalProperties:false,
  required:["name","city","country"],
  properties:{
    name:{anyOf:[{type:"string",minLength:1,maxLength:120},{type:"null"}]},
    city:{type:"string",minLength:1,maxLength:120},
    country:{type:"string",minLength:1,maxLength:120},
  },
});

export function formatProposedPlace(place){
  return place.kind==="city"?`${place.city}, ${place.country}`:`${place.name}, ${place.city}, ${place.country}`;
}

// A place name is a fleeting Thread-authored proposal, never durable
// World authority. Every admitted Flight Plan still cites physical place refs.
// Accepts structured `{ name, city, country }` first, with legacy comma-separated
// string parsing kept only for older recorded fixtures and replays.
export function proposedPlace(value){
  if(value&&typeof value==="object"&&!Array.isArray(value)){
    const city=typeof value.city==="string"?value.city.trim():"";
    const country=typeof value.country==="string"?value.country.trim():"";
    const rawName=value.name===null||value.name===undefined?"":(typeof value.name==="string"?value.name.trim():null);
    if(rawName===null||!city||!country||city.length>120||country.length>120||rawName.length>120
      ||/^(?:wpl_|per:)/u.test(city)||/^(?:wpl_|per:)/u.test(country)||/^(?:wpl_|per:)/u.test(rawName)){
      throw new TypeError("new destination needs a valid city and country");
    }
    const isCity=rawName===""||placeKey(rawName)===placeKey(city);
    return {
      name:isCity?city:rawName,
      kind:isCity?"city":"place",
      city,
      country,
    };
  }
  const parts=typeof value==="string"?value.split(",").map(s=>s.trim()).filter(Boolean):[];
  if(parts.length<2||parts.some(s=>s.length>120)
    ||value.startsWith("wpl_")||value.startsWith("per:")){
    throw new TypeError("new destination needs a place and country");
  }
  const country=parts.at(-1),city=parts.at(-2);
  return {
    name:parts.length===2?city:parts.slice(0,-2).join(", "),
    kind:parts.length===2?"city":"place",city,country,
  };
}

// The reference a named place has, or will have once a Thread discovers it:
// cities, sub-cities, and neighbourhoods are shared across residents (no threadId;
// a neighbourhood is keyed by city + sub-city + neighbourhood); private Thread
// places keep their threadId scope.
export function worldPlaceRef({threadId=null,name,city=null,subCity=null,country=null,kind="place"}){
  const title=text("World place name",name);
  if(!["city","sub_city","neighbourhood","place"].includes(kind)){
    throw new TypeError("World place kind must be city, sub_city, neighbourhood, or place");
  }
  const locality=kind==="city"?title:(city===null?null:text("World place city",city));
  const nation=country===null?null:text("World place country",country);
  const sub=subCity===null||subCity===undefined?null:text("World place subCity",subCity);
  if((kind==="sub_city"||kind==="neighbourhood")&&(locality===null||nation===null)){
    throw new TypeError(`World ${kind} requires city and country`);
  }
  return `wpl_${sha256(canonicalJson({
    kind,
    name:placeKey(title),
    ...(kind==="neighbourhood"?{subCity:sub===null?null:placeKey(sub)}:{}),
    city:locality===null?null:placeKey(locality),
    country:nation===null?null:placeKey(nation),
    ...(kind==="place"?{threadId}:{}),
  }))}`;
}

export function resolveWorldPlace(db,{threadId=null,name,city=null,subCity=null,country=null,kind="place",geography=null,parentRef=null,scale=null}={}){
  if(kind==="place"||threadId!==null)assertId("World place Thread",threadId);
  const title=text("World place name",name);
  const locality=kind==="city"?title:(city===null?null:text("World place city",city));
  const nation=country===null?null:text("World place country",country);
  const sub=subCity===null||subCity===undefined?null:text("World place subCity",subCity);
  const explicitScale=placeScale(scale);
  const ref=worldPlaceRef({threadId,name,city,subCity:sub,country,kind});
  const row=db.prepare("SELECT record_json,record_digest FROM world_places WHERE place_ref=?").get(ref);
  const prior=stored(row,"World place");
  if(geography!==null){
    assertPlainObject("World place geography",geography);
    if(nation===null||locality===null
      ||placeKey(geography.locality)!==placeKey(locality)
      ||placeKey(geography.country)!==placeKey(nation)){
      throw new TypeError("World place geography must match its named city and country");
    }
    coordinates(geography.lat,geography.long);
    if(geography.timeZone!==null&&geography.timeZone!==undefined)timeZone(geography.timeZone);
  }
  // The existing World entity wins over a later approximate city lookup.
  // Choosing the same place must not fail because two map catalogs round a
  // city's centroid differently.
  const knownGeo=prior!==null&&prior.lat!==null?{
    locality:prior.locality,country:prior.country,countryCode:prior.countryCode,
    lat:prior.lat,long:prior.long,
    timeZone:prior.timeZone??geography?.timeZone??null,
    evidenceRef:prior.evidenceRef,
  }:geography;
  const resolvedScale=explicitScale??prior?.scale??null;
  const resolvedParent=parentRef??prior?.parentRef??null;
  const record=Object.freeze({
    ref,displayName:kind==="city"&&nation!==null?`${title}, ${nation}`:title,
    placeKind:kind,locality,country:nation,
    countryCode:knownGeo?.countryCode??null,
    lat:knownGeo?.lat??null,long:knownGeo?.long??null,
    timeZone:knownGeo?.timeZone??null,evidenceRef:knownGeo?.evidenceRef??null,
    mapPrecision:knownGeo===null?null:"city",
    ...(kind==="place"?{ownerThreadId:threadId,parentRef:resolvedParent}:{}),
    ...(kind==="sub_city"?{parentRef:resolvedParent}:{}),
    ...(kind==="neighbourhood"?{...(sub!==null?{subCity:sub}:{}),parentRef:resolvedParent}:{}),
    ...(resolvedScale!==null?{scale:resolvedScale}:{}),
    authority:"world-place-v1",
  });
  if(prior===null){
    db.prepare(`INSERT INTO world_places(place_ref,record_json,record_digest)
      VALUES(?,?,?)`).run(ref,canonicalJson(record),digest(record));
  }else if(canonicalJson(prior)!==canonicalJson(record)){
    db.prepare(`UPDATE world_places SET record_json=?,record_digest=?
      WHERE place_ref=?`).run(canonicalJson(record),digest(record),ref);
  }
  if(threadId!==null){
    db.prepare(`INSERT OR IGNORE INTO thread_known_places(thread_id,place_ref)
      VALUES(?,?)`).run(threadId,ref);
  }
  return record;
}

export function admitWorldPublicPlace(db,input){
  assertPlainObject("public World place",input);
  const {
    venueIdentity,displayName,streetAddress,locality,country,countryCode,
    lat,long,timeZone:zone,evidenceRef,affordances,scale=null,parentRef=null,mapPrecision=null,
  }=input;
  for(const [name,value] of Object.entries({
    venueIdentity,displayName,streetAddress,locality,country,countryCode,
    timeZone:zone,evidenceRef,
  }))text(`public World place ${name}`,value);
  coordinates(lat,long);timeZone(zone);
  if(mapPrecision!==null&&!["address","neighbourhood","city"].includes(mapPrecision)){
    throw new TypeError("public World place mapPrecision must be address, neighbourhood, or city");
  }
  const resolvedScale=placeScale(scale);
  if(parentRef!==null){
    assertId("public World place parentRef",parentRef);
    const parentVenue=getWorldPublicPlace(db,parentRef);
    const parentNeighbourhood=parentVenue===null?getSharedWorldPlace(db,parentRef):null;
    if(parentVenue===null&&parentNeighbourhood?.placeKind!=="neighbourhood"){
      throw new TypeError("public World place parentRef must name an admitted public venue or shared neighbourhood");
    }
  }
  if(!Array.isArray(affordances)||affordances.length===0||affordances.length>8
    ||affordances.some((item)=>typeof item!=="string"||!item.trim())){
    throw new TypeError("public World place requires bounded real affordances");
  }
  const venueRef=`venue_${sha256(canonicalJson({
    identity:venueIdentity.trim(),country:country.trim(),
  }))}`;
  const priorVenue=resolveLivePhysicalVenue(db,venueRef);
  if(priorVenue!==null&&(priorVenue.displayName!==displayName.trim()
    ||priorVenue.locality!==locality.trim()||priorVenue.country!==country.trim())){
    throw new IntegrityError("public World venue contradicts an existing attestation");
  }
  const placeRef=`wpl_${sha256(canonicalJson({venueRef}))}`;
  if(parentRef!==null&&parentRef===placeRef){
    throw new TypeError("public World place cannot be its own parent");
  }
  const record=Object.freeze({
    ref:placeRef,
    placeKind:"public_venue",
    displayName:displayName.trim(),streetAddress:streetAddress.trim(),
    locality:locality.trim(),country:country.trim(),countryCode:countryCode.trim(),
    lat,long,timeZone:zone,evidenceRef:evidenceRef.trim(),
    ...(mapPrecision!==null?{mapPrecision}:{}),
    affordances:Object.freeze([...new Set(affordances.map(s=>s.trim()))]),
    ...(parentRef!==null?{parentRef}:{}),
    ...(resolvedScale!==null?{scale:resolvedScale}:{}),
    physicalVenue:Object.freeze({
      ref:venueRef,displayName:displayName.trim(),locality:locality.trim(),
      country:country.trim(),evidenceRef:evidenceRef.trim(),
    }),
    authority:WORLD_PLACE_AUTHORITY,
  });
  const existing=stored(db.prepare(
    "SELECT record_json,record_digest,discovery_json,appearance_json FROM world_public_places WHERE place_ref=?",
  ).get(record.ref),"public World place");
  if(existing!==null){
    if(canonicalJson(existing)!==canonicalJson(record)){
      throw new IntegrityError("public World venue identity has conflicting facts");
    }
    return existing;
  }
  db.prepare(`INSERT INTO world_public_places(
    place_ref,venue_ref,locality,country_code,record_json,record_digest
  ) VALUES(?,?,?,?,?,?)`).run(
    record.ref,venueRef,record.locality,record.countryCode,canonicalJson(record),digest(record),
  );
  return record;
}

function publicPlaceFromRow(row,db){
  const place=stored(row,"public World place",worldSchemaReady(db));
  if(place===null)return null;
  return Object.freeze({
    ...place,
    ...(row.discovery_json&&row.discovery_json!=="null"
      ?{discovery:Object.freeze(JSON.parse(row.discovery_json))}:{}),
    ...(row.appearance_json&&row.appearance_json!=="null"
      ?{appearance:Object.freeze(JSON.parse(row.appearance_json))}:{}),
  });
}

// The public name of a place, when it is a real public venue: an admitted
// City Guide venue, or a Genesis place this Thread's life binds to a physical
// venue. Anything else (a home, an unverified place a Thread named) has none.
export function publicVenueOf(db,threadId,placeRef){
  const venue=getWorldPublicPlace(db,placeRef)?.physicalVenue
    ??resolveLiveWorldPlace(db,threadId,placeRef)?.physicalVenue??null;
  return venue===null?null:Object.freeze({displayName:venue.displayName,locality:venue.locality});
}

// Public venues this Thread has been told of (for example, as a place to meet
// or named by a friend in talk). Knowing a venue is not being there.
// Optional provenance (`learnedFromThreadId`, `sourceRef`, `learnedAt`) is
// recorded only when the place is newly learned; already-known places are never
// overwritten (idempotent by `(thread_id, place_ref)`). Returns true if new.
export function learnWorldPublicPlace(db,threadId,placeRef,{learnedFromThreadId=null,sourceRef=null,learnedAt=null}={}){
  assertId("learning Thread",threadId);
  if(getWorldPublicPlace(db,placeRef)===null)throw new TypeError("only an admitted public venue can be learned");
  if(learnedFromThreadId!==null)assertId("teller Thread",learnedFromThreadId);
  if(sourceRef!==null)assertId("learning sourceRef",sourceRef);
  if(learnedAt!==null&&!Number.isFinite(Date.parse(learnedAt)))throw new TypeError("learnedAt must be an ISO timestamp");
  return db.prepare(`INSERT OR IGNORE INTO thread_known_places(
      thread_id,place_ref,learned_from_thread_id,source_ref,learned_at)
    VALUES(?,?,?,?,?)`).run(threadId,placeRef,learnedFromThreadId,sourceRef,learnedAt).changes===1;
}

// Public venues this Thread learned from another Thread (M1 gate provenance).
export function listFriendLearnedWorldPublicPlaces(db,threadId,{since=null,until=null,limit=64}={}){
  assertId("known venues Thread",threadId);
  if(!Number.isSafeInteger(limit)||limit<1||limit>128){
    throw new TypeError("friend-learned public places need bounded limit");
  }
  return Object.freeze(db.prepare(`
    SELECT k.place_ref,k.learned_from_thread_id,k.source_ref,k.learned_at,
      json_extract(p.record_json,'$.displayName') AS display_name,p.locality
    FROM thread_known_places k
    JOIN world_public_places p ON p.place_ref=k.place_ref
    WHERE k.thread_id=? AND k.learned_from_thread_id IS NOT NULL
      AND (? IS NULL OR k.learned_at>=?)
      AND (? IS NULL OR k.learned_at<=?)
    ORDER BY k.learned_at DESC,k.place_ref LIMIT ?
  `).all(threadId,since,since,until,until,limit).map((row)=>Object.freeze({
    placeRef:row.place_ref,
    displayName:row.display_name,
    locality:row.locality,
    learnedFromThreadId:row.learned_from_thread_id,
    sourceRef:row.source_ref,
    learnedAt:row.learned_at,
  })));
}

// The public venues World enacted this Thread at, once known to it: going
// somewhere is how one comes to know it (learning-place gap, Nov 29). One
// statement over its own enacted moments, for a Thread that went before
// arriving taught it.
export function learnVisitedWorldPublicPlaces(db,threadId){
  assertId("visiting Thread",threadId);
  return db.prepare(`INSERT OR IGNORE INTO thread_known_places(thread_id,place_ref)
    SELECT DISTINCT r.thread_id,p.place_ref FROM current_situation_records r
    JOIN world_public_places p ON p.place_ref=json_extract(r.record_json,'$.location.placeRef')
    WHERE r.thread_id=? AND json_extract(r.record_json,'$.phase')='at_place'`).run(threadId).changes;
}

// Order known public places by local relevance (own known neighbourhood or
// requested parent first, then recent visits when supplied, then locality and
// display name) rather than hash order, so growing place lists never drop local
// or recently visited places by SHA-256 prefix.
export function listKnownWorldPublicPlaces(db,threadId,{limit=24,nearParentRef=null,recentPlaceRefs=null}={}){
  assertId("known venues Thread",threadId);
  if(!Number.isSafeInteger(limit)||limit<1||limit>64){
    throw new TypeError("known World public places need bounded limit");
  }
  const hasRecent=Array.isArray(recentPlaceRefs)&&recentPlaceRefs.length>0;
  const recentRank=hasRecent?new Map(recentPlaceRefs.map((ref,idx)=>[ref,idx])):null;
  const sql=`SELECT p.place_ref,p.locality,p.record_json,p.record_digest,p.discovery_json,p.appearance_json,
      CASE
        WHEN ? IS NOT NULL AND json_extract(p.record_json,'$.parentRef')=? THEN 0
        WHEN EXISTS (
          SELECT 1 FROM thread_known_places kh
          JOIN world_places hp ON hp.place_ref=kh.place_ref
          WHERE kh.thread_id=k.thread_id
            AND json_extract(hp.record_json,'$.placeKind')='neighbourhood'
            AND hp.place_ref=json_extract(p.record_json,'$.parentRef')
        ) THEN 1
        ELSE 2
      END AS near_rank
    FROM thread_known_places k JOIN world_public_places p ON p.place_ref=k.place_ref
    WHERE k.thread_id=?
    ORDER BY near_rank ASC,p.locality COLLATE NOCASE,json_extract(p.record_json,'$.displayName') COLLATE NOCASE,p.place_ref
    LIMIT ?`;
  const fetchLimit=hasRecent?Math.min(64,Math.max(limit*2,48)):limit;
  const rows=db.prepare(sql).all(nearParentRef,nearParentRef,threadId,fetchLimit);
  if(recentRank!==null){
    rows.sort((a,b)=>{
      const ra=recentRank.get(a.place_ref);
      const rb=recentRank.get(b.place_ref);
      const ha=ra!==undefined?0:1;
      const hb=rb!==undefined?0:1;
      if(ha!==hb)return ha-hb;
      if(ra!==undefined&&rb!==undefined&&ra!==rb)return ra-rb;
      return a.near_rank-b.near_rank;
    });
  }
  return Object.freeze(rows.slice(0,limit).map(row=>publicPlaceFromRow(row,db)));
}

export function getWorldPublicPlace(db,placeRef){
  if(typeof placeRef!=="string"||!placeRef.startsWith("wpl_"))return null;
  return publicPlaceFromRow(db.prepare(
    "SELECT record_json,record_digest,discovery_json,appearance_json FROM world_public_places WHERE place_ref=?",
  ).get(placeRef),db);
}

// Look up a place's displayName across both public venues (`world_public_places`)
// and geographic parent areas (`world_places`, such as neighbourhoods like
// Saris Abo or Balcha) by primary key.
export function getWorldPlaceDisplayName(db,placeRef){
  if(typeof placeRef!=="string"||!placeRef.startsWith("wpl_"))return null;
  const pub=db.prepare(
    "SELECT json_extract(record_json,'$.displayName') AS name FROM world_public_places WHERE place_ref=?",
  ).get(placeRef);
  if(typeof pub?.name==="string"&&pub.name.trim())return pub.name.trim();
  const area=db.prepare(
    "SELECT json_extract(record_json,'$.displayName') AS name FROM world_places WHERE place_ref=?",
  ).get(placeRef);
  return typeof area?.name==="string"&&area.name.trim()?area.name.trim():null;
}

// Qualify a place's displayName with its parentRef's displayName when the name
// is ambiguous among offered places or at neighbourhood precision (and does not
// already contain the parent's name). Unique city venues stay unchanged.
export function qualifiedPlaceName(livedNowStore,place,allPlaces=null){
  const base=String(place?.displayName??"").trim();
  if(!base)return base;
  const lower=base.toLowerCase();
  const ambiguous=Array.isArray(allPlaces)
    &&allPlaces.filter(item=>String(item?.displayName??"").trim().toLowerCase()===lower).length>1;
  const neighbourhood=place?.mapPrecision==="neighbourhood";
  if(!ambiguous&&!neighbourhood)return base;
  const parentRef=typeof place?.parentRef==="string"?place.parentRef:null;
  if(!parentRef)return base;
  const parentName=livedNowStore?.getPlaceDisplayName?.(parentRef)?.trim()
    ??livedNowStore?.getPublicPlace?.(parentRef)?.displayName?.trim()
    ??null;
  if(!parentName||lower.includes(parentName.toLowerCase()))return base;
  return `${base} (${parentName})`;
}

// A visual seed describes one possible view; it never becomes evidence of
// the place's actual geometry or of events that happened there.
export function setWorldPublicPlaceAppearance(db,{placeRef,appearance}={}){
  if(getWorldPublicPlace(db,placeRef)===null){
    throw new TypeError("appearance requires an admitted public World place");
  }
  if(appearance!==null){
    assertPlainObject("World place appearance",appearance);
    const keys=Object.keys(appearance).sort();
    if(canonicalJson(keys)!==canonicalJson(["assetRef","projection","prompt","viewpoint"])){
      throw new TypeError("appearance requires prompt, viewpoint, projection and assetRef");
    }
    text("World place appearance prompt",appearance.prompt);
    text("World place appearance viewpoint",appearance.viewpoint);
    if(!["perspective","equirectangular"].includes(appearance.projection)){
      throw new TypeError("World place projection must be perspective or equirectangular");
    }
    if(appearance.assetRef!==null){
      text("World place appearance assetRef",appearance.assetRef);
    }
  }
  const json=appearance===null?"null":canonicalJson({
    prompt:appearance.prompt.trim(),viewpoint:appearance.viewpoint.trim(),
    projection:appearance.projection,assetRef:appearance.assetRef,
  });
  db.prepare("UPDATE world_public_places SET appearance_json=? WHERE place_ref=?")
    .run(json,placeRef);
  return getWorldPublicPlace(db,placeRef);
}

// Activities at this public place that are pursuits (craft, learning, art,
// practice — not everyday errands or transit; E4d). Explicit `discovery.pursuits`
// (including `[]` for everyday-only places like minibus stops or kiosks) is
// authoritative; falls back to `affordances` only for uncurated legacy venues.
export function pursuitsOf(place){
  if(Array.isArray(place?.discovery?.pursuits))return place.discovery.pursuits;
  if(Array.isArray(place?.pursuits))return place.pursuits;
  return Array.isArray(place?.affordances)?place.affordances:[];
}

// Curating a venue is not changing its attested physical identity.
export function setWorldPublicPlaceDiscovery(db,{placeRef,discovery}={}){
  const existing=getWorldPublicPlace(db,placeRef);
  if(existing===null){
    throw new TypeError("discovery requires an admitted public World place");
  }
  if(discovery!==null){
    assertPlainObject("World place discovery",discovery);
    const keys=Object.keys(discovery);
    const required=["description","lastRecommendedAt","listed"];
    if(required.some(key=>!keys.includes(key))
      ||keys.some(key=>!required.includes(key)&&!["openingHours","programs","shelves","kind","pursuits"].includes(key))){
      throw new TypeError("discovery requires listed, description and lastRecommendedAt (and may add openingHours, programs, shelves, kind and pursuits)");
    }
    if(typeof discovery.listed!=="boolean")throw new TypeError("discovery listed must be boolean");
    text("discovery description",discovery.description);
    if(discovery.kind!==undefined&&discovery.kind!==null)text("discovery kind",discovery.kind,80);
    if(discovery.pursuits!==undefined){
      if(!Array.isArray(discovery.pursuits)||discovery.pursuits.length>8
        ||discovery.pursuits.some(item=>typeof item!=="string"||!item.trim())){
        throw new TypeError("discovery pursuits must be a bounded list of place activities");
      }
      const offered=new Set(existing.affordances??[]);
      for(const item of discovery.pursuits){
        if(!offered.has(item.trim())){
          throw new TypeError(`discovery pursuit "${item.trim()}" is not one of this place's affordances`);
        }
      }
    }
    if(typeof discovery.lastRecommendedAt!=="string"
      ||!/^\d{4}-\d{2}-\d{2}$/u.test(discovery.lastRecommendedAt)
      ||!Number.isFinite(Date.parse(discovery.lastRecommendedAt+"T00:00:00Z"))){
      throw new TypeError("discovery requires a valid recommendation date");
    }
  }
  // Opening hours and programs are curated World facts read in the venue's own clock.
  const schedule=discovery===null?{}:normalizeVenueSchedule(discovery);
  // What it keeps to read, as the Library's shelf profiles (venue-shelves.mjs).
  if(discovery?.shelves!==undefined)schedule.shelves=normalizeShelves(discovery.shelves);
  if(typeof discovery?.kind==="string"&&discovery.kind.trim()!=="")schedule.kind=discovery.kind.trim();
  if(discovery?.pursuits!==undefined){
    schedule.pursuits=[...new Set(discovery.pursuits.map(item=>item.trim()))];
  }
  const json=discovery===null?"null":canonicalJson({
    listed:discovery.listed,description:discovery.description.trim(),
    lastRecommendedAt:discovery.lastRecommendedAt,...schedule,
  });
  db.prepare("UPDATE world_public_places SET discovery_json=? WHERE place_ref=?")
    .run(json,placeRef);
  return getWorldPublicPlace(db,placeRef);
}

// The city guide at a moment (`at`): among the places listed and already
// recommended by then, a few chosen anew each week by the locality and the
// week, as a library's display table is, never by who is reading it. With
// more places listed than the guide shows, each has its weeks.
const GUIDE_POOL=24;
const WEEK_MS=7*86_400_000;
export function listDiscoverableWorldPublicPlaces(db,{locality,countryCode,limit=6,at=null}={}){
  text("World locality",locality);
  text("World countryCode",countryCode);
  if(!Number.isSafeInteger(limit)||limit<1||limit>12){
    throw new TypeError("World discoverable places need bounded limit");
  }
  if(at===null)return Object.freeze(db.prepare(`SELECT record_json,record_digest,discovery_json
    FROM world_public_places
    WHERE country_code=? AND locality=? COLLATE NOCASE
      AND json_extract(discovery_json,'$.listed')=1
    ORDER BY place_ref LIMIT ?`
  ).all(countryCode,locality,limit).map((row)=>publicPlaceFromRow(row,db)));
  if(!Number.isFinite(Date.parse(at)))throw new TypeError("World guide moment must be a time");
  const week=Math.floor(Date.parse(at)/WEEK_MS);
  return Object.freeze(db.prepare(`SELECT place_ref,record_json,record_digest,discovery_json
    FROM world_public_places
    WHERE country_code=? AND locality=? COLLATE NOCASE
      AND json_extract(discovery_json,'$.listed')=1
      AND json_extract(discovery_json,'$.lastRecommendedAt')<=?
    ORDER BY place_ref LIMIT ?`
  ).all(countryCode,locality,String(at).slice(0,10),GUIDE_POOL)
    .map((row)=>({order:sha256(canonicalJson([countryCode,locality.toLowerCase(),week,row.place_ref])),row}))
    .sort((a,b)=>a.order.localeCompare(b.order)).slice(0,limit)
    .map(({row})=>publicPlaceFromRow(row,db)));
}

export function listLocalWorldPublicPlaces(db,{locality,countryCode=null,limit=12}){
  text("World locality",locality);
  if(countryCode!==null)text("World countryCode",countryCode);
  if(!Number.isSafeInteger(limit)||limit<1||limit>20){
    throw new TypeError("World venue discovery must be bounded");
  }
  const sql=countryCode===null
    ?`SELECT record_json,record_digest,discovery_json,appearance_json FROM world_public_places
       WHERE locality=? COLLATE NOCASE ORDER BY place_ref LIMIT ?`
    :`SELECT record_json,record_digest,discovery_json,appearance_json FROM world_public_places
       WHERE country_code=? AND locality=? COLLATE NOCASE
       ORDER BY place_ref LIMIT ?`;
  const rows=countryCode===null
    ?db.prepare(sql).all(locality,limit)
    :db.prepare(sql).all(countryCode,locality,limit);
  return rows.map((row)=>publicPlaceFromRow(row,db));
}

// This is a current-life World attestation, never a rewriting of Genesis history.
export function admitWorldPrivatePlace(db,input){
  assertPlainObject("private World place",input);
  const {
    threadId,placeRef,specificPlace,streetAddress,locality,country,countryCode,
    lat,long,timeZone:zone,evidenceRef,publicGranularity="city",
  }=input;
  assertId("private World Thread",threadId);
  assertId("private World placeRef",placeRef);
  for(const [name,value] of Object.entries({
    specificPlace,locality,country,countryCode,timeZone:zone,evidenceRef,
  }))text(`private World place ${name}`,value);
  if(streetAddress!==null&&streetAddress!==undefined)text("private World streetAddress",streetAddress);
  if((lat===null||lat===undefined)!==(long===null||long===undefined)){
    throw new TypeError("private World coordinates must be known together");
  }
  if(lat!==null&&lat!==undefined)coordinates(lat,long);
  if((streetAddress===null||streetAddress===undefined)
    &&lat!==null&&lat!==undefined){
    throw new TypeError("private World precise coordinates need an attested street address");
  }
  timeZone(zone);
  if(!["hidden","country","city"].includes(publicGranularity)){
    throw new TypeError("private place publicGranularity must be hidden, country or city");
  }
  if(placeRef.startsWith("wpl_")){
    // Genesis World learning/home contexts have historically used wpl_ refs,
    // but they are not independently attested public venues. A locality
    // attestation belongs to this Thread's context only.
    const context=resolveLiveWorldPlace(db,threadId,placeRef);
    if((context?.authority!=="live-world-place-admission-v1"||context.physicalVenue)
      &&getWorldPlaceEntity(db,threadId,placeRef)===null){
      throw new TypeError("private World locality requires an owned nonpublic place");
    }
  }else{
    const evidence=db.prepare(`SELECT 1 AS present FROM situated_evidence_witnesses
      WHERE thread_id=? AND reference=? AND witness_kind='place_episode_revision'
      LIMIT 1`).get(threadId,placeRef);
    if(!evidence)throw new TypeError("private World place requires a Thread-owned situated place");
  }
  const record=Object.freeze({
    threadId,placeRef,specificPlace:specificPlace.trim(),
    streetAddress:streetAddress==null?null:streetAddress.trim(),
    locality:locality.trim(),country:country.trim(),countryCode:countryCode.trim(),
    lat:lat??null,long:long??null,timeZone:zone,
    evidenceRef:evidenceRef.trim(),publicGranularity,
    authority:PRIVATE_PLACE_AUTHORITY,
  });
  const existing=getWorldPrivatePlace(db,threadId,placeRef);
  if(existing!==null){
    if(canonicalJson(existing)!==canonicalJson(record)){
      throw new IntegrityError("private World place has conflicting identity; admit a new lived place instead");
    }
    return existing;
  }
  db.prepare(`INSERT INTO world_private_place_locations(
    thread_id,place_ref,record_json,record_digest
  ) VALUES(?,?,?,?)`).run(threadId,placeRef,canonicalJson(record),digest(record));
  return record;
}

export function getWorldPrivatePlace(db,threadId,placeRef){
  if(typeof placeRef!=="string"||(!placeRef.startsWith("per:")
    &&!placeRef.startsWith("wpl_")))return null;
  return stored(db.prepare(`SELECT record_json,record_digest
    FROM world_private_place_locations WHERE thread_id=? AND place_ref=?`
  ).get(threadId,placeRef),"private World place");
}

export function coarseWorldPlace(privatePlace){
  if(privatePlace===null||privatePlace.publicGranularity==="hidden")return null;
  return Object.freeze({
    displayName:privatePlace.publicGranularity==="city"
      ?`${privatePlace.locality}, ${privatePlace.country}`
      :privatePlace.country,
    region:null,
  });
}
