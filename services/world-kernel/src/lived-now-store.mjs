// Role in Fibre: Durable SQLite store for Flight Plans, enacted
// CurrentSituations, hot frontiers, place/venue geography, and wake deadlines.
//
// Where this sits in Fibre:
//   Layer 2 (World, Places & Lived Time). Authoritative persistence facade for
//   where every Thread is, where it plans to go, and when World must next wake
//   its life. Delegates DDL/verifiers to `lived-now-store-schema.mjs` and
//   frontier/venue/boundary queries to `lived-now-store-queries.mjs`.
//
// Key invariants (for humans & AI):
//   - Flight Plans (`recordPlan`) and enacted situations (`enactCurrentSituation`)
//     are append-only and content-hashed; idempotent replays return the stored
//     record while conflicting payloads with the same ID throw `LivedNowConflictError`.
//   - Personal plans require a Thread-event witness and feasible geographical
//     transit time between distinct places; care plans require a current parent
//     relation revision in `life_relation_records`.
//   - Knowing a place (`resolvePlace` / `learnPublicPlace`) is distinct from
//     being enacted there (`enactCurrentSituation`); arriving at a public venue
//     automatically records that venue as known to the Thread.
import {
  IntegrityError,
  assertExactKeys,
  assertId,
  assertIsoTimestamp,
  assertPlainObject,
  canonicalJson,
} from "./persistence-common.mjs";
import { migrateDatabase, translateStorageError } from "./persistence-sqlite.mjs";
import { openWorldStateDatabase, worldSchemaReady, worldTableExists } from "./world-state-storage.mjs";
import {
  normalizeLivedPlan,
  resolveCurrentSituation,
  invalidFlightPlanTravel,
} from "./lived-now.mjs";
import { resolveSituatedReference } from "./situated-identity-grounding.mjs";
import {
  normalizeLifeRelation,
  situatedLifeRecordIsCurrent,
} from "./situated-life-domain.mjs";
import {
  genesisContextLocations,
  isModernGenesisPlace,
  isModernGenesisWorldPlace,
} from "./current-thread-location.mjs";
import { publicWhereaboutsIn } from "./information-disclosure-store.mjs";
import { walkFolds } from "./place-containment.mjs";
import { resolveLocalityGeography } from "#core/src/locality-geography.mjs";
import {
  bindLivePhysicalVenue,
  ensureLiveWorldPlaces,
  genesisWorldPlacesForThread,
  liveWorldContext,
  listLiveWorldPlaces,
  resolveLivePhysicalVenue,
  resolveLiveWorldPlace,
} from "./live-world-place.mjs";
import {
  admitWorldPublicPlace,
  admitWorldPrivatePlace,
  listDiscoverableWorldPublicPlaces,
  setWorldPublicPlaceDiscovery,
  setWorldPublicPlaceAppearance,
  getWorldPrivatePlace,
  getWorldPublicPlace,
  getWorldPlaceDisplayName,
  getWorldPlaceEntity,
  getSharedWorldPlace,
  publicVenueOf,
  listKnownWorldPlaces,
  listLocalWorldPublicPlaces,
  resolveWorldPlace,
  coarseWorldPlace,
  learnWorldPublicPlace,
  learnVisitedWorldPublicPlaces,
  listFriendLearnedWorldPublicPlaces,
  listKnownWorldPublicPlaces,
} from "./live-world-geography.mjs";
import {
  coarsePrivatePlaceForViewer,
  getKnownPrivatePlace as readKnownPrivatePlace,
  getPrivateDoorDecision as readPrivateDoorDecision,
  isInsidePrivatePlace as checkInsidePrivatePlace,
  learnWorldPrivatePlace,
  listKnownPrivatePlaces as readKnownPrivatePlaces,
  listPrivateDoorKnockers as readPrivateDoorKnockers,
  recordPrivateDoorDecision as writePrivateDoorDecision,
  resolveHerePlace,
} from "./place-presence.mjs";
import {
  admitWorldPerson as writeWorldPerson,
  appendWorldPersonFact as writeWorldPersonFact,
  learnWorldPersonName as writeLearnedWorldPersonName,
  listPresentWorldPeople as readPresentWorldPeople,
  listWorldPeopleAtHere as readWorldPeopleAtHere,
  resolveHereTimeZone,
} from "./world-people-store.mjs";
import { doneDoingKeysForThread, listUnvisitedKnownPlaces as readUnvisitedKnownPlaces, metPeopleKeysForThread, recordArrivalFirsts, recordThreadFirst as writeThreadFirst, visitedPlaceKeysForThread } from "./thread-firsts-store.mjs";
import {
  CARE_AUTHORITY_RELATION_KINDS,
  LivedNowConflictError,
  LivedNowNotFoundError,
  createLivedNowTables,
  digest,
  minimumTravelMilliseconds,
  observedPlaceRefs,
  parseJson,
  physicalPlaceRefs,
  placeEpisodeEvidence,
  planFromRow,
} from "./lived-now-store-schema.mjs";
import * as livedNowQueries from "./lived-now-store-queries.mjs";
import { publicVenueLiveliness as readPublicVenueLiveliness } from "./public-venue-liveliness.mjs";

export { LivedNowConflictError, LivedNowNotFoundError };

export class LivedNowStore {
  #database;
  #readOnly;
  #verifiedThreads = new Map();

  constructor(storage, { readOnly = false, installedAt = null } = {}) {
    this.#readOnly = readOnly;
    this.#database = openWorldStateDatabase(storage, { readOnly, storeName: "LivedNowStore" });
    try {
      if (!readOnly && !storage.schemaReady) {
        migrateDatabase(this.#database);
        this.#database.transaction(() => createLivedNowTables(this.#database, { installedAt }));
      }
    } catch (error) {
      this.#database.close();
      throw error;
    }
  }

  close() { this.#database.close(); }
  queryOnly() { return this.#readOnly; }

  // -------------------------------------------------------------------------
  // Authority & travel-feasibility guards (private helpers)
  // -------------------------------------------------------------------------

  #requireThread(threadId) {
    assertId("threadId", threadId);
    const cached = this.#verifiedThreads.get(threadId);
    if (cached !== undefined) return cached;
    const row = this.#database.prepare("SELECT created_at FROM threads WHERE thread_id=?").get(threadId);
    if (row === undefined) throw new LivedNowNotFoundError(`Thread ${threadId} was not found`);
    this.#verifiedThreads.set(threadId, row);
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
      ?? getWorldPlaceEntity(this.#database, threadId, reference)
      ?? getWorldPublicPlace(this.#database, reference)
      ?? getSharedWorldPlace(this.#database, reference);
    if (worldPlace !== null) return { kind: "world_place", reference, worldPlace };
    if (!worldTableExists(this.#database, "inside_fibre_work_commitments")) return null;
    const work = this.#database.prepare(`
      SELECT commitment_id
      FROM inside_fibre_work_commitments
      WHERE commitment_id=? AND thread_id=?
    `).get(reference, threadId);
    return work === undefined
      ? null
      : { kind: "work_commitment", reference };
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
    if (!["place_episode_revision", "world_place"].includes(witness?.kind)) {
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

  #travelPoint(threadId, placeRef) {
    const world = this.getWorldPlace(threadId, placeRef, { required: false });
    if (Number.isFinite(world?.lat) && Number.isFinite(world?.long)) {
      return { lat: world.lat, long: world.long };
    }
    const privatePlace = getWorldPrivatePlace(this.#database, threadId, placeRef);
    if (Number.isFinite(privatePlace?.lat) && Number.isFinite(privatePlace?.long)) {
      return { lat: privatePlace.lat, long: privatePlace.long };
    }
    if (privatePlace !== null) {
      const city = resolveLocalityGeography(`${privatePlace.country}/${privatePlace.locality}`);
      if (city?.countryCode === privatePlace.countryCode) return city;
    }
    return null;
  }

  #requireFeasibleTravel(plan) {
    const points = new Map();
    const placeCache = new Map();
    const point = (ref) => {
      if (!points.has(ref)) points.set(ref, this.#travelPoint(plan.subjectThreadId, ref));
      return points.get(ref);
    };
    for (let i = 1; i < plan.stops.length; i++) {
      const from = plan.stops[i - 1];
      const to = plan.stops[i];
      if (from.physicalPlaceRef === to.physicalPlaceRef) continue;
      const available = Date.parse(to.startAt) - Date.parse(from.endAt);
      if (walkFolds({ threadId: plan.subjectThreadId, fromRef: from.physicalPlaceRef, toRef: to.physicalPlaceRef, availableMs: available, livedNowStore: this, cache: placeCache }) !== null) continue;
      // Distinct places outside one walkable container need elapsed transit time.
      if (plan.kind === "personal" && plan.materialization === undefined && available <= 0) {
        throw invalidFlightPlanTravel(
          `Flight Plan place change requires elapsed transit time: stops ${i} and ${i + 1}; `
          + `stop ${i} ends at ${from.endAt}, stop ${i + 1} starts at ${to.startAt}. `
          + "Stay at one place for activities within it, or allow journey time.",
          LivedNowConflictError,
        );
      }
      if (available < minimumTravelMilliseconds(point(from.physicalPlaceRef), point(to.physicalPlaceRef))) {
        throw invalidFlightPlanTravel("Flight Plan arrival is too soon for the geographical distance", LivedNowConflictError);
      }
    }
  }

  // -------------------------------------------------------------------------
  // Flight Plan persistence & lookup
  // -------------------------------------------------------------------------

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
          const existing = planFromRow(existingRow, worldSchemaReady(this.#database));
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

  getPlan(threadId, planId) {
    this.#requireThread(threadId);
    assertId("Flight Plan reference", planId);
    const row = this.#database.prepare(`
      SELECT * FROM lived_now_plans
      WHERE subject_thread_id=? AND plan_id=?
    `).get(threadId, planId);
    return row === undefined ? null : planFromRow(row, worldSchemaReady(this.#database));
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
    return rows.map((row) => planFromRow(row));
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
    return row === undefined ? null : planFromRow(row, worldSchemaReady(this.#database));
  }

  // -------------------------------------------------------------------------
  // World places, public/private venues, whereabouts & time zone
  // -------------------------------------------------------------------------

  ensureWorldPlaces(threadId, { recordedAt } = {}) {
    this.#requireThread(threadId);
    if (this.#readOnly) {
      throw new LivedNowConflictError("read-only LivedNow store cannot admit shared World places");
    }
    return ensureLiveWorldPlaces(
      this.#database,
      threadId,
      recordedAt === undefined ? {} : { recordedAt },
    );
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
    const historic = listLiveWorldPlaces(this.#database, threadId);
    // Include enacted destinations (and transit endpoints), never every
    // place the Thread knows. Knowing a place is not being present there.
    const situation = this.getCurrentSituation(threadId);
    const refs = situation === null ? [] : observedPlaceRefs(situation);
    const additional = refs.map((ref) =>
      getWorldPlaceEntity(this.#database, threadId, ref)
      ?? getWorldPublicPlace(this.#database, ref),
    ).filter(Boolean);
    const seen = new Set(historic.map((place) => place.ref));
    return [...historic, ...additional.filter((place) => {
      if (seen.has(place.ref)) return false;
      seen.add(place.ref);
      return true;
    })];
  }

  admitPublicPlace(candidate) {
    if (this.#readOnly) throw new LivedNowConflictError("read-only World cannot admit a public venue");
    return this.#database.transaction(() => admitWorldPublicPlace(this.#database, candidate));
  }

  publicVenueLiveliness(options) {
    return readPublicVenueLiveliness(this.#database, options);
  }

  // A place is World knowledge; a visit is enacted separately by LivedNow.
  // Unknown geography is an ordinary, explicit property, not an admission failure.
  resolvePlace({ threadId, name, city = null, country = null, kind = "place", geography = null } = {}) {
    if (this.#readOnly) throw new LivedNowConflictError("read-only World cannot resolve a place");
    this.#requireThread(threadId);
    const title = typeof name === "string" ? name.trim() : "";
    const locality = kind === "city" ? title : city;
    const countryName = country;
    const known = locality && countryName
      ? resolveLocalityGeography(`${countryName}/${locality}`) : null;
    const location = geography ?? (known ? {
      locality: known.city,
      country: known.country,
      countryCode: known.countryCode,
      lat: known.lat,
      long: known.long,
      timeZone: known.timeZone ?? null,
      evidenceRef: `fibre:locality-catalog:${known.countryCode}/${known.city}`,
    } : null);
    return this.#database.transaction(() => {
      const parent = (kind === "place" || kind === "neighbourhood" || kind === "sub_city") && locality && countryName
        ? resolveWorldPlace(this.#database, {
          threadId, name: locality, country: countryName, kind: "city", geography: location,
        }) : null;
      const cityGeography = parent?.lat === null || parent === null ? null : {
        locality: parent.locality,
        country: parent.country,
        countryCode: parent.countryCode,
        lat: parent.lat,
        long: parent.long,
        timeZone: parent.timeZone,
        evidenceRef: parent.evidenceRef,
      };
      const place = resolveWorldPlace(this.#database, {
        threadId,
        name,
        city,
        country,
        kind,
        geography: location ?? cityGeography,
        parentRef: parent?.ref ?? null,
      });
      return Object.freeze({ place, parent, status: place.lat === null ? "unlocated" : "located" });
    });
  }

  listKnownPlaces(threadId, { limit = 24 } = {}) {
    this.#requireThread(threadId);
    return listKnownWorldPlaces(this.#database, threadId, { limit });
  }

  // A public venue this Thread was told of becomes one it can plan to visit.
  learnPublicPlace(threadId, placeRef, provenance) {
    if (this.#readOnly) throw new LivedNowConflictError("read-only World cannot teach a place");
    this.#requireThread(threadId);
    return learnWorldPublicPlace(this.#database, threadId, placeRef, provenance);
  }
  listFriendLearnedPublicPlaces(threadId, options = {}) {
    this.#requireThread(threadId);
    return listFriendLearnedWorldPublicPlaces(this.#database, threadId, options);
  }

  // Every public venue it was enacted at, learned at once (before arriving
  // taught it); returns how many were new to it.
  learnVisitedPublicPlaces(threadId) {
    if (this.#readOnly) throw new LivedNowConflictError("read-only World cannot teach a place");
    this.#requireThread(threadId);
    return learnVisitedWorldPublicPlaces(this.#database, threadId);
  }

  listKnownPublicPlaces(threadId, options = {}) {
    this.#requireThread(threadId);
    return listKnownWorldPublicPlaces(this.#database, threadId, options);
  }
  hereOf(threadId, placeRef) {
    if (threadId !== null && threadId !== undefined) this.#requireThread(threadId);
    return resolveHerePlace(this.#database, threadId, placeRef);
  }
  learnPrivatePlace(input) {
    if (this.#readOnly) throw new LivedNowConflictError("read-only World cannot teach a private place");
    this.#requireThread(input?.threadId);
    return this.#database.transaction(() => learnWorldPrivatePlace(this.#database, input));
  }
  getKnownPrivatePlace(threadId, placeRef) { this.#requireThread(threadId); return readKnownPrivatePlace(this.#database, threadId, placeRef); }
  listKnownPrivatePlaces(threadId, options) { this.#requireThread(threadId); return readKnownPrivatePlaces(this.#database, threadId, options); }
  recordPrivateDoorDecision(input) {
    if (this.#readOnly) throw new LivedNowConflictError("read-only World cannot record a door decision");
    this.#requireThread(input?.visitorThreadId);
    if (input?.decidedByKind === "host" && input?.outcome === "opened") {
      const inside = this.listCurrentVenueSituations({ venueRef: input.placeRef, at: input.decidedAt, limit: 8 });
      if (!inside.some((s) => s.threadId === input.decidedByRef)) {
        throw new LivedNowConflictError("host cannot open a private door while not awake inside");
      }
    }
    return this.#database.transaction(() => writePrivateDoorDecision(this.#database, input));
  }
  getPrivateDoorDecision(input) { return readPrivateDoorDecision(this.#database, input); }
  isInsidePrivatePlace(input) { return checkInsidePrivatePlace(this.#database, input); }
  listPrivateDoorKnockers(input) { return readPrivateDoorKnockers(this.#database, input); }
  admitWorldPerson(input) { if (this.#readOnly) throw new LivedNowConflictError("read-only World cannot admit a World person"); return this.#database.transaction(() => writeWorldPerson(this.#database, input)); }
  appendWorldPersonFact(input) { if (this.#readOnly) throw new LivedNowConflictError("read-only World cannot append a World person fact"); return this.#database.transaction(() => writeWorldPersonFact(this.#database, input)); }
  learnWorldPersonName(input) { if (this.#readOnly) throw new LivedNowConflictError("read-only World cannot record a learned World person name"); this.#requireThread(input?.threadId); return this.#database.transaction(() => writeLearnedWorldPersonName(this.#database, input)); }
  recordThreadFirst(input) { if (this.#readOnly) throw new LivedNowConflictError("read-only World cannot record a lived first"); this.#requireThread(input?.threadId); return this.#database.transaction(() => writeThreadFirst(this.#database, input)); }
  visitedPlaceKeys(threadId) { return visitedPlaceKeysForThread(this.#database, threadId); }
  doneDoingKeys(threadId) { return doneDoingKeysForThread(this.#database, threadId); }
  metPeopleKeys(threadId) { return metPeopleKeysForThread(this.#database, threadId); }
  listUnvisitedKnownPlaces(threadId, options) { return readUnvisitedKnownPlaces(this.#database, threadId, options); }
  listWorldPeopleAtHere(options) { return readWorldPeopleAtHere(this.#database, options); }
  listPresentWorldPeople(options) { return readPresentWorldPeople(this.#database, options); }
  presentAtHere({ hereRef, at, timeZone = null, viewerThreadId = null, excludeThreadId = null, limit = 8, includeFacts = true, cache = null } = {}) {
    const threads = this.listCurrentVenueSituations({ venueRef: hereRef, at, limit, excludeThreadId });
    const zone = timeZone ?? resolveHereTimeZone(this.#database, hereRef);
    const worldPeople = zone ? readPresentWorldPeople(this.#database, { hereRef, at, timeZone: zone, viewerThreadId, includeFacts, cache }) : Object.freeze([]);
    return Object.freeze({ hereRef, threads: Object.freeze(threads), worldPeople });
  }

  admitPrivatePlace(candidate) {
    if (this.#readOnly) throw new LivedNowConflictError("read-only World cannot locate a private place");
    this.#requireThread(candidate.threadId);
    const current = this.getCurrentSituation(candidate.threadId);
    if (current?.phase !== "at_place" || current.location?.kind !== "place"
      || current.location.placeRef !== candidate.placeRef) {
      throw new LivedNowConflictError("private location must describe the Thread's enacted present");
    }
    return this.#database.transaction(() => admitWorldPrivatePlace(this.#database, candidate));
  }

  listHousehold(threadId) {
    return livedNowQueries.householdRelations(this.#database, threadId, { isCurrent: situatedLifeRecordIsCurrent,
      parse: (json) => normalizeLifeRelation(parseJson("household relation", json)) });
  }

  getPrivatePlace(threadId, placeRef) {
    this.#requireThread(threadId);
    return getWorldPrivatePlace(this.#database, threadId, placeRef);
  }

  getPublicPlace(placeRef) { return getWorldPublicPlace(this.#database, placeRef); }
  getPlaceDisplayName(placeRef) { return getWorldPlaceDisplayName(this.#database, placeRef); }

  listPublicPlacesByLocality({ locality, countryCode, limit = 12 }) {
    return listLocalWorldPublicPlaces(this.#database, { locality, countryCode, limit });
  }

  setPublicPlaceDiscovery(input) {
    if (this.#readOnly) throw new LivedNowConflictError("read-only World cannot edit discovery");
    return this.#database.transaction(() => setWorldPublicPlaceDiscovery(this.#database, input));
  }

  setPublicPlaceAppearance(input) {
    if (this.#readOnly) throw new LivedNowConflictError("read-only World cannot edit appearance");
    return this.#database.transaction(() => setWorldPublicPlaceAppearance(this.#database, input));
  }

  listDiscoverablePublicPlaces({ locality, countryCode, limit = 6, at = null } = {}) {
    return listDiscoverableWorldPublicPlaces(this.#database, { locality, countryCode, limit, at });
  }

  listPublicPlacesNearCurrentLife(threadId, { limit = 12 } = {}) {
    const situation = this.getCurrentSituation(threadId);
    if (situation?.location?.kind !== "place") return [];
    const privatePlace = this.getPrivatePlace(threadId, situation.location.placeRef);
    if (privatePlace === null) return [];
    return listLocalWorldPublicPlaces(this.#database, {
      locality: privatePlace.locality, countryCode: privatePlace.countryCode, limit,
    });
  }

  publicVenue(threadId, placeRef) {
    return publicVenueOf(this.#database, threadId, placeRef);
  }

  // What the public knows of where this Thread lives and is (ADR-0040).
  publicWhereabouts(threadId) {
    return publicWhereaboutsIn(this.#database, [threadId]).get(threadId);
  }

  coarseCurrentPlace(threadId, placeRef) {
    const privatePlace = this.getPrivatePlace(threadId, placeRef);
    if (privatePlace !== null) return coarseWorldPlace(privatePlace);
    // Visiting another Thread's home (or a room/yard of a home): coarse locality only,
    // respecting the owner's hidden setting and never disclosing the home's identity.
    const privateCoarse = coarsePrivatePlaceForViewer(this.#database, {
      placeRef,
      getPrivatePlace: getWorldPrivatePlace,
      coarsePlace: coarseWorldPlace,
    });
    if (privateCoarse !== undefined) return privateCoarse;
    const city = this.#genesisContextCity(threadId, placeRef);
    return city === null ? undefined : Object.freeze({ displayName: `${city.city}, ${city.country}`, region: null });
  }

  #genesisContextCity(threadId, placeRef) {
    const row = this.#database.prepare(`
      SELECT p.record_json,p.record_digest,e.record_digest AS witness_digest
      FROM situated_evidence_witnesses e
      JOIN place_episode_records p
        ON p.thread_id=e.thread_id AND p.episode_id=e.source_id AND p.revision=e.revision
      WHERE e.thread_id=? AND e.reference=? AND e.witness_kind='place_episode_revision'
    `).get(threadId, placeRef);
    const episode = row === undefined ? null
      : placeEpisodeEvidence(placeRef, row.record_json, row.record_digest, row.witness_digest);
    const worldPlace = this.getWorldPlace(threadId, placeRef, { required: false });
    if (!isModernGenesisPlace(episode) && !isModernGenesisWorldPlace(worldPlace)) return null;
    return genesisContextLocations(episode === null ? [] : [episode], this.listLocatedGenesisContexts([threadId]),
      { worldPlaces: worldPlace === null ? [] : [worldPlace], threadId })
      .find((item) => item.placeRef === placeRef)?.geography ?? null;
  }

  currentLocationTimeZone(threadId) {
    const situation = this.getCurrentSituation(threadId);
    // During transit, local civil time follows the known departure context.
    // It switches only once World enacts arrival at the destination.
    const ref = situation?.location?.kind === "place" ? situation.location.placeRef
      : situation?.location?.kind === "transit" ? situation.location.fromPlaceRef : null;
    if (ref === null) return null;
    return this.getPrivatePlace(threadId, ref)?.timeZone
      ?? this.getWorldPlace(threadId, ref, { required: false })?.timeZone
      ?? null;
  }

  bindPhysicalVenue(candidate) {
    if (this.#readOnly) throw new LivedNowConflictError("read-only World cannot attest a physical venue");
    return this.#database.transaction(() => bindLivePhysicalVenue(this.#database, candidate));
  }

  getPhysicalVenue(reference) {
    return resolveLivePhysicalVenue(this.#database, reference);
  }

  listGenesisWorldPlaces(threadId) {
    this.#requireThread(threadId);
    return genesisWorldPlacesForThread(this.#database, threadId);
  }

  getWorldPlace(threadId, reference, { required = true } = {}) {
    this.#requireThread(threadId);
    const place = resolveLiveWorldPlace(this.#database, threadId, reference)
      ?? getWorldPlaceEntity(this.#database, threadId, reference)
      ?? getWorldPublicPlace(this.#database, reference)
      ?? getSharedWorldPlace(this.#database, reference);
    if (place === null && required) {
      throw new LivedNowNotFoundError(`shared World place ${reference} was not found for Thread ${threadId}`);
    }
    return place;
  }

  // Due-boundary wake queue & frontier queries (delegated to lived-now-store-queries)
  getSituation(situationId, options) { return livedNowQueries.getSituation(this.#database, situationId, options); }
  scheduleNextLivedBoundary(input) { return livedNowQueries.scheduleNextLivedBoundary(this.#database, this.#readOnly, (id) => this.getCurrentSituation(id), input); }
  repairLostLivedBoundaries(options) { return livedNowQueries.repairLostLivedBoundaries(this.#database, this.#readOnly, options); }
  continuityAuditDue(at) { return livedNowQueries.continuityAuditDue(this.#database, at); }
  recordContinuityAudit(options) { return livedNowQueries.recordContinuityAudit(this.#database, this.#readOnly, options); }
  nextLivedBoundaryAt() { return livedNowQueries.nextLivedBoundaryAt(this.#database); }
  listDueLivedBoundaries(options) { return livedNowQueries.listDueLivedBoundaries(this.#database, options); }
  failLivedBoundary(input) { return livedNowQueries.failLivedBoundary(this.#database, this.#readOnly, input); }
  threadLifeRests(threadId) { return livedNowQueries.threadLifeRests(this.#database, threadId); }
  inspectLivedBoundary(threadId) { return livedNowQueries.inspectLivedBoundary(this.#database, this.#readOnly, (id) => this.#requireThread(id), threadId); }
  settleLivedBoundary(input) { return livedNowQueries.settleLivedBoundary(this.#database, this.#readOnly, input); }
  getCurrentSituation(threadId) { return livedNowQueries.getCurrentSituation(this.#database, (id) => this.#requireThread(id), threadId); }
  getSituationAt(threadId, at) { return livedNowQueries.getSituationAt(this.#database, (id) => this.#requireThread(id), threadId, at); }
  listSituationsDuring(threadId, from, to) { return livedNowQueries.listSituationsDuring(this.#database, (id) => this.#requireThread(id), threadId, from, to); }
  getPreviousSituation(threadId, before) { return livedNowQueries.getPreviousSituation(this.#database, (id) => this.#requireThread(id), threadId, before); }
  listRecentSituations(threadId, options) { return livedNowQueries.listRecentSituations(this.#database, (id) => this.#requireThread(id), threadId, options); }
  listRecentPlaceStays(threadId, options) { return livedNowQueries.listRecentPlaceStays(this.#database, (id) => this.#requireThread(id), threadId, options); }
  listCurrentSituations(options) { return livedNowQueries.listCurrentSituations(this.#database, options); }
  listCurrentVenueSituations(options) { return livedNowQueries.listCurrentVenueSituations(this.#database, options); }
  listCurrentHereSituations(options) { return livedNowQueries.listCurrentVenueSituations(this.#database, options); }
  listRecentCurrentSituations(options) { return livedNowQueries.listRecentCurrentSituations(this.#database, options); }
  listLocatedGenesisContexts(threadIds) { return livedNowQueries.listLocatedGenesisContexts(this.#database, threadIds); }
  listCurrentLocationEvidence(options) { return livedNowQueries.listCurrentLocationEvidence(this.#database, (id, ref, opts) => this.getWorldPlace(id, ref, opts), options); }

  // -------------------------------------------------------------------------
  // Enacting CurrentSituation (append-only + frontier advance + venue learning)
  // -------------------------------------------------------------------------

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
        const arrivedAt = situation.phase === "at_place" && situation.location?.kind === "place"
          ? situation.location.placeRef : null;
        if (arrivedAt !== null) {
          if (getWorldPublicPlace(this.#database, arrivedAt) !== null) {
            learnWorldPublicPlace(this.#database, situation.threadId, arrivedAt);
          }
          const doing = situation.wakefulness === "asleep" ? null : (situation.doing ?? null);
          recordArrivalFirsts(this.#database, { threadId: situation.threadId, placeRef: arrivedAt, at: situation.establishedAt, situationId: situation.situationId, doing });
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
