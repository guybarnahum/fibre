// Role in Fibre: Atomic Genesis birth-bundle publication transaction and origin-witness
// verification helpers extracted from `GenesisStore` (`genesis-store.mjs`).
//
// Invariants enforced here:
// - Birth admission is all-or-nothing inside one SQLite transaction with exact-payload
//   idempotency (`genesis_birth_publications`); partial births roll back completely.
// - Source-derived origins (`thread_parent`, `echo`, `homage`, `fork`) verify live parent
//   canonical history or signed origin authority witnesses inside the admission transaction.
// - Pass-A life episodes, situated continuity, genome/lineage, autobiographical memories,
//   historical envelope, manifest, and live world places bind atomically to one Thread version.
import {
  IntegrityError,
  ThreadAlreadyExistsError,
  UNCOMMANDED_EVENT_TYPES,
  assertId,
  canonicalJson,
  sha256,
  threadStateHash,
} from "./persistence-common.mjs";
import {
  applyEventToThread,
  normalizeSeedSnapshot,
  rowToEvent,
  validateThreadSnapshot,
} from "./persistence-domain.mjs";
import { translateStorageError } from "./persistence-sqlite.mjs";
import {
  ensureMemoryVisualCompanion,
  persistLegacySeedIdentity,
} from "./identity-schema.mjs";
import {
  THREAD_LIFE_EPISODE_RECORDED,
  applyGenesisLifeEpisodeEventToThread,
  genesisLifeEpisodeEventId,
  normalizePublishedGenesisEpisode,
} from "./genesis-life-episode.mjs";
import {
  AUTOBIOGRAPHICAL_MEMORY_FORMAT_V2,
  normalizeAutobiographicalMemory,
} from "./autobiographical-memory-domain.mjs";
import {
  appendAutobiographicalMemoryRevisionInTransaction,
  assertAutobiographicalMemoryRevisionCompatibility,
} from "./autobiographical-memory-persistence.mjs";
import { normalizeGenesisManifest } from "./genesis-domain.mjs";
import {
  genesisOriginAuthorityDigest,
  normalizeGenesisOriginAuthority,
} from "./genesis-origin-authority.mjs";
import {
  assertForkBoundaryAgainstCanonicalEvents,
  assertGenesisOriginAuthorityWitness,
  normalizeGenesisOriginIntegrityFixture,
} from "./genesis-origin-source-integrity.mjs";
import { bindBirthGenomeAndLineageInTransaction } from "./genesis-birth-genome-lineage.mjs";
import { publishGenesisSituatedContinuityInTransaction } from "./genesis-birth-situated-continuity.mjs";
import { assertGenesisHistoricalEnvelopePublication } from "./genesis-historical-envelope-authority.mjs";
import { worldTableExists } from "./world-state-storage.mjs";
import { materializeLiveWorldPlacesForWorld } from "./live-world-place.mjs";

const SOURCE_DERIVED_ORIGIN_MODES = Object.freeze([
  "thread_parent",
  "echo",
  "homage",
  "fork",
]);

function parseRecord(name, json) {
  try { return JSON.parse(json); }
  catch (error) { throw new IntegrityError(`${name} is not valid JSON: ${error.message}`); }
}

function assertExactReferenceList(name, actual, expected, GenesisConflictError) {
  if (canonicalJson(actual) !== canonicalJson(expected)) {
    throw new GenesisConflictError(`${name} does not exactly match the verified origin witness`);
  }
}

function birthPublicationRequestDigest(request) {
  return `sha256:${sha256(canonicalJson(request))}`;
}

function exactBirthPublicationReplay(database, { genesisId, threadId, requestDigest, GenesisConflictError }) {
  if (!worldTableExists(database, "genesis_birth_publications")) return null;
  const row = database.prepare(`
    SELECT genesis_id,thread_id,request_digest,result_json
    FROM genesis_birth_publications
    WHERE genesis_id=? OR thread_id=?
    LIMIT 1
  `).get(genesisId, threadId);
  if (row === undefined) return null;
  if (row.genesis_id !== genesisId || row.thread_id !== threadId || row.request_digest !== requestDigest) {
    throw new GenesisConflictError(
      `Genesis birth replay conflicts with existing publication for ${genesisId}/${threadId}`,
    );
  }
  const result = parseRecord(`Genesis birth publication ${genesisId}`, row.result_json);
  if (canonicalJson(result) !== row.result_json) {
    throw new IntegrityError(`Genesis birth publication ${genesisId} failed canonical verification`);
  }
  return Object.freeze({ ...structuredClone(result), idempotent: true });
}

function canonicalThreadEventsInTransaction(database, threadId, GenesisConflictError) {
  assertId("origin source threadId", threadId);
  const rows = database.prepare(`
    SELECT event_id, thread_id, sequence, expected_version, resulting_version,
           event_type, command_id, command_digest, payload_json, actor_json,
           occurred_at, state_hash, authorization_id, causation_id, correlation_id,
           payload_schema_version, provenance_json
    FROM thread_events WHERE thread_id=? ORDER BY sequence ASC
  `).all(threadId);
  if (rows.length === 0) {
    throw new GenesisConflictError(`origin source Thread ${threadId} has no canonical history`);
  }

  const events = rows.map(rowToEvent);
  let replayed = null;
  for (const [index, event] of events.entries()) {
    if (event.sequence !== index + 1) {
      throw new IntegrityError(`origin source Thread ${threadId} event sequence has a gap`);
    }
    if (!UNCOMMANDED_EVENT_TYPES.has(event.eventType)) {
      const command = database.prepare(`
        SELECT command_digest, expected_version, resulting_version, event_id, created_at
        FROM commands WHERE thread_id=? AND command_id=?
      `).get(event.threadId, event.commandId);
      if (command === undefined) {
        throw new IntegrityError(`origin source event ${event.eventId} has no accepted command witness`);
      }
      if (
        command.command_digest !== event.commandDigest ||
        Number(command.expected_version) !== event.expectedVersion ||
        Number(command.resulting_version) !== event.resultingVersion ||
        command.event_id !== event.eventId ||
        command.created_at !== event.occurredAt
      ) {
        throw new IntegrityError(`origin source event ${event.eventId} disagrees with its command witness`);
      }
    }
    replayed = applyEventToThread(replayed, event);
    if (threadStateHash(replayed) !== event.stateHash) {
      throw new IntegrityError(`origin source event ${event.eventId} state hash failed replay`);
    }
  }

  const projection = database.prepare(`
    SELECT thread_id,version,status,state_hash,last_event_id
    FROM threads WHERE thread_id=?
  `).get(threadId);
  if (projection === undefined) {
    throw new GenesisConflictError(`origin source Thread ${threadId} does not exist`);
  }
  if (
    replayed.threadId !== threadId ||
    Number(projection.version) !== replayed.version ||
    projection.status !== replayed.status ||
    projection.state_hash !== threadStateHash(replayed) ||
    projection.last_event_id !== replayed.provenance.lastEventId
  ) {
    throw new IntegrityError(`origin source Thread ${threadId} projection disagrees with canonical replay`);
  }
  return events;
}

function originAuthorityInTransaction(database, authorityRef, GenesisConflictError) {
  assertId("origin authorityRef", authorityRef);
  const row = database.prepare(
    "SELECT record_json,record_digest FROM genesis_origin_authorities WHERE authority_ref=?",
  ).get(authorityRef);
  if (row === undefined) {
    throw new GenesisConflictError(`Genesis origin authority ${authorityRef} was not found`);
  }
  const record = normalizeGenesisOriginAuthority(
    parseRecord(`Genesis origin authority ${authorityRef}`, row.record_json),
  );
  const recordDigest = genesisOriginAuthorityDigest(record);
  if (recordDigest !== row.record_digest || canonicalJson(record) !== row.record_json) {
    throw new IntegrityError(`Genesis origin authority ${authorityRef} failed canonical/digest verification`);
  }
  return { record, recordDigest };
}

function assertBirthOriginWitnessesInTransaction(database, manifest, originFixtureCandidate, GenesisConflictError) {
  const sourceDerived = SOURCE_DERIVED_ORIGIN_MODES.includes(manifest.originMode);
  if (!sourceDerived) {
    if (originFixtureCandidate !== null && originFixtureCandidate !== undefined) {
      throw new GenesisConflictError(`${manifest.originMode} birth cannot carry a source-derived origin fixture`);
    }
    if (manifest.sourceBundleRefs.length !== 0) {
      throw new GenesisConflictError(`${manifest.originMode} birth cannot publish sourceBundleRefs`);
    }
    return null;
  }

  if (originFixtureCandidate === null || originFixtureCandidate === undefined) {
    throw new GenesisConflictError(`${manifest.originMode} birth requires a verified originFixture`);
  }
  const fixture = normalizeGenesisOriginIntegrityFixture(originFixtureCandidate);
  if (fixture.threadId !== manifest.threadId) {
    throw new GenesisConflictError("originFixture/thread identity mismatch");
  }
  if (fixture.originKind !== manifest.originMode) {
    throw new GenesisConflictError("originFixture/originMode mismatch");
  }

  if (fixture.originKind === "thread_parent") {
    if (manifest.sourceBundleRefs.length !== 0) {
      throw new GenesisConflictError("thread-parent birth cannot publish sourceBundleRefs");
    }
    assertExactReferenceList(
      "manifest.parentOrAncestorRefs",
      manifest.parentOrAncestorRefs,
      fixture.threadParent.parentThreadRefs,
      GenesisConflictError,
    );
    for (const parentThreadRef of fixture.threadParent.parentThreadRefs) {
      canonicalThreadEventsInTransaction(database, parentThreadRef, GenesisConflictError);
    }
    return fixture;
  }

  if (fixture.originKind === "echo" || fixture.originKind === "homage") {
    if (manifest.parentOrAncestorRefs.length !== 0) {
      throw new GenesisConflictError(`${fixture.originKind} birth cannot publish parentOrAncestorRefs`);
    }
    const authorityRef = fixture.originKind === "echo"
      ? fixture.sourceBundle.consentAuthorityRef
      : fixture.sourceBundle.subjectStatusAttestationRef;
    assertExactReferenceList("manifest.sourceBundleRefs", manifest.sourceBundleRefs, [authorityRef], GenesisConflictError);
    assertGenesisOriginAuthorityWitness({
      originFixture: fixture,
      resolvedAuthority: originAuthorityInTransaction(database, authorityRef, GenesisConflictError),
      ErrorType: GenesisConflictError,
    });
    return fixture;
  }

  if (fixture.originKind === "fork") {
    if (manifest.sourceBundleRefs.length !== 0) {
      throw new GenesisConflictError("fork birth cannot publish sourceBundleRefs");
    }
    assertExactReferenceList(
      "manifest.parentOrAncestorRefs",
      manifest.parentOrAncestorRefs,
      [fixture.fork.sourceThreadRef],
      GenesisConflictError,
    );
    assertForkBoundaryAgainstCanonicalEvents({
      originFixture: fixture,
      canonicalEvents: canonicalThreadEventsInTransaction(database, fixture.fork.sourceThreadRef, GenesisConflictError),
      ErrorType: GenesisConflictError,
    });
    return fixture;
  }

  throw new GenesisConflictError(`unsupported source-derived origin mode ${manifest.originMode}`);
}

function normalizeBirthEpisodes(candidates, manifest, GenesisConflictError) {
  if (!Array.isArray(candidates)) throw new TypeError("publishBirth episodes must be an array");
  const normalized = candidates.map((candidate) => normalizePublishedGenesisEpisode(candidate));
  const episodeIds = new Set();
  let previousOccurredAt = null;
  for (const { episode } of normalized) {
    if (episodeIds.has(episode.episodeId)) {
      throw new GenesisConflictError(`duplicate published Genesis episode ${episode.episodeId}`);
    }
    episodeIds.add(episode.episodeId);
    if (Date.parse(episode.occurredAt) > Date.parse(manifest.entry.chronologyEndsAt)) {
      throw new GenesisConflictError(`Genesis episode ${episode.episodeId} exceeds chronologyEndsAt`);
    }
    if (previousOccurredAt !== null && Date.parse(episode.occurredAt) <= Date.parse(previousOccurredAt)) {
      throw new GenesisConflictError("published Genesis episodes must advance lived chronology");
    }
    previousOccurredAt = episode.occurredAt;
  }
  return normalized;
}

function normalizeBirthMemories(candidates, { manifest, threadId, lifeEventIds, GenesisConflictError }) {
  if (!Array.isArray(candidates)) throw new TypeError("publishBirth memories must be an array");
  const normalized = candidates.map((candidate) => normalizeAutobiographicalMemory(candidate));
  const revisionKeys = new Set();
  for (const record of normalized) {
    if (record.recordFormat !== AUTOBIOGRAPHICAL_MEMORY_FORMAT_V2) {
      throw new GenesisConflictError("Genesis birth may publish only explicit autobiographical_memory_v2 records");
    }
    if (record.threadId !== threadId) throw new GenesisConflictError("Genesis memory belongs to another Thread");
    if (record.authorship.kind !== "fibre_genesis_authored") {
      throw new GenesisConflictError("Genesis birth memory must use fibre_genesis_authored authorship");
    }
    if (record.recordedAt !== manifest.publication.publishedAt) {
      throw new GenesisConflictError("Genesis memory recordedAt must equal birth publication time");
    }
    if (Date.parse(record.asOf) > Date.parse(manifest.entry.chronologyEndsAt)) {
      throw new GenesisConflictError(`Genesis memory ${record.memoryId} asOf exceeds chronologyEndsAt`);
    }
    for (const ref of record.eventRefs) {
      if (!lifeEventIds.has(ref)) {
        throw new GenesisConflictError(
          `Genesis memory ${record.memoryId} subject event ${ref} is not an admitted Pass-A life event`,
        );
      }
    }
    const revisionKey = `${record.memoryId}:${record.revision}`;
    if (revisionKeys.has(revisionKey)) throw new GenesisConflictError(`duplicate Genesis memory revision ${revisionKey}`);
    revisionKeys.add(revisionKey);
  }

  normalized.sort((left, right) =>
    left.memoryId.localeCompare(right.memoryId) || left.revision - right.revision);
  const previousByMemory = new Map();
  for (const record of normalized) {
    const previous = previousByMemory.get(record.memoryId) ?? null;
    if (previous === null) {
      if (record.revision !== 1) throw new GenesisConflictError(`Genesis memory ${record.memoryId} must begin at revision 1`);
    } else {
      assertAutobiographicalMemoryRevisionCompatibility(previous, record, GenesisConflictError);
    }
    previousByMemory.set(record.memoryId, record);
  }
  return normalized;
}

export function publishBirthInStore({
  database,
  readOnly,
  request: {
    manifest: manifestCandidate,
    thread: threadCandidate,
    episodes: episodeCandidates = [],
    memories: memoryCandidates = [],
    lifeRelations: lifeRelationCandidates = [],
    initialRoster: initialRosterCandidate = null,
    lifeContinuity: lifeContinuityCandidate = null,
    historicalEnvelopePlan: historicalEnvelopePlanCandidate = null,
    originFixture: originFixtureCandidate = null,
  },
  testHooks: {
    failAfterSeedForTest = false,
    failAfterFirstMemoryForTest = false,
    failAfterLineageForTest = false,
    failAfterSituatedContinuityForTest = false,
    failAfterManifestForTest = false,
  } = {},
  getWorldSpec,
  assertCurrentPublicationValidators,
  insertManifest,
  insertHistoricalEnvelopePlan,
  GenesisConflictError,
}) {
  if (readOnly) throw new GenesisConflictError("read-only Genesis store cannot publish birth");
  const manifest = normalizeGenesisManifest(manifestCandidate);
  if (manifest.publication.status !== "published") {
    throw new TypeError("publishBirth requires publication.status=published");
  }
  validateThreadSnapshot(threadCandidate);
  const seedSnapshot = normalizeSeedSnapshot(threadCandidate);
  const normalizedEpisodes = normalizeBirthEpisodes(episodeCandidates, manifest, GenesisConflictError);
  if (manifest.threadId !== seedSnapshot.threadId) throw new GenesisConflictError("manifest/thread identity mismatch");
  const hasSituatedContinuity = initialRosterCandidate !== null || lifeContinuityCandidate !== null;
  if (hasSituatedContinuity && (initialRosterCandidate === null || lifeContinuityCandidate === null)) {
    throw new GenesisConflictError("Genesis situated continuity requires both initialRoster and lifeContinuity");
  }
  if (normalizedEpisodes.length > 0 && !hasSituatedContinuity) {
    throw new GenesisConflictError("Genesis prior-life birth requires initialRoster and lifeContinuity");
  }
  if (hasSituatedContinuity && normalizedEpisodes.length === 0) {
    throw new GenesisConflictError("Genesis situated continuity requires admitted life episodes");
  }

  const publicationRequest = {
    manifest: manifestCandidate,
    thread: threadCandidate,
    episodes: episodeCandidates,
    memories: memoryCandidates,
    lifeRelations: lifeRelationCandidates,
    initialRoster: initialRosterCandidate,
    lifeContinuity: lifeContinuityCandidate,
    historicalEnvelopePlan: historicalEnvelopePlanCandidate,
    originFixture: originFixtureCandidate,
  };
  const publicationRequestDigest = birthPublicationRequestDigest(publicationRequest);
  const replay = exactBirthPublicationReplay(database, {
    genesisId: manifest.genesisId,
    threadId: seedSnapshot.threadId,
    requestDigest: publicationRequestDigest,
    GenesisConflictError,
  });
  if (replay !== null) return replay;

  let historicalEnvelopePlan = null;
  if (normalizedEpisodes.length > 0) {
    if (historicalEnvelopePlanCandidate === null || historicalEnvelopePlanCandidate === undefined) {
      throw new GenesisConflictError("Genesis prior-life birth requires its authoritative historicalEnvelopePlan");
    }
    historicalEnvelopePlan = assertGenesisHistoricalEnvelopePublication({
      manifest,
      episodes: normalizedEpisodes.map(({ episode }) => episode),
      historicalEnvelopePlan: historicalEnvelopePlanCandidate,
      ErrorType: GenesisConflictError,
    });
  } else if (historicalEnvelopePlanCandidate !== null && historicalEnvelopePlanCandidate !== undefined) {
    throw new GenesisConflictError("Genesis birth without prior-life episodes cannot publish a historicalEnvelopePlan");
  }

  const { record: worldSpecRecord } = getWorldSpec(manifest.worldSpecRef);
  assertCurrentPublicationValidators(manifest);
  if (database.prepare("SELECT 1 AS present FROM threads WHERE thread_id=?").get(seedSnapshot.threadId) !== undefined) {
    throw new ThreadAlreadyExistsError(`Thread ${seedSnapshot.threadId} already exists`);
  }

  const publishedAt = manifest.publication.publishedAt;
  if (Date.parse(publishedAt) < Date.parse(seedSnapshot.provenance.createdAt)) {
    throw new GenesisConflictError("birth publication cannot predate Thread creation provenance");
  }

  const seedEventId = seedSnapshot.provenance.lastEventId;
  const actor = {
    entityId: seedSnapshot.provenance.createdBy,
    kind: "other",
    displayName: seedSnapshot.provenance.createdBy,
  };
  const actorJson = canonicalJson(actor);
  const seedStateHash = threadStateHash(seedSnapshot);
  const seedPayloadJson = canonicalJson({ snapshot: seedSnapshot });
  const seedProvenanceJson = canonicalJson({
    source: "genesis_birth",
    genesisId: manifest.genesisId,
    worldSpecRef: manifest.worldSpecRef,
  });

  let publishedThread = seedSnapshot;
  const publishedEpisodes = normalizedEpisodes.map(({ episode, payload }, index) => {
    const eventId = genesisLifeEpisodeEventId({
      threadId: seedSnapshot.threadId,
      genesisId: manifest.genesisId,
      episode,
    });
    const provenance = {
      source: "genesis_birth",
      genesisId: manifest.genesisId,
      worldSpecRef: manifest.worldSpecRef,
      episodeId: episode.episodeId,
      pass: "A",
    };
    const event = {
      eventId,
      threadId: seedSnapshot.threadId,
      sequence: index + 2,
      expectedVersion: publishedThread.version,
      resultingVersion: publishedThread.version + 1,
      eventType: THREAD_LIFE_EPISODE_RECORDED,
      commandId: null,
      commandDigest: null,
      payload,
      actor,
      occurredAt: episode.occurredAt,
      stateHash: "sha256:" + "0".repeat(64),
      authorizationId: null,
      causationId: seedEventId,
      correlationId: manifest.genesisId,
      payloadSchemaVersion: 1,
      provenance,
    };
    const nextThread = applyGenesisLifeEpisodeEventToThread(publishedThread, event, IntegrityError);
    event.stateHash = threadStateHash(nextThread);
    publishedThread = nextThread;
    return { event, payloadJson: canonicalJson(payload), provenanceJson: canonicalJson(provenance) };
  });

  const lifeEventIds = new Set(publishedEpisodes.map(({ event }) => event.eventId));
  const normalizedMemories = normalizeBirthMemories(memoryCandidates, {
    manifest,
    threadId: seedSnapshot.threadId,
    lifeEventIds,
    GenesisConflictError,
  });
  const derivedFirstLiveVersion = seedSnapshot.version + publishedEpisodes.length + normalizedMemories.length;
  if (manifest.publication.resultingThreadVersion !== derivedFirstLiveVersion) {
    throw new GenesisConflictError(
      `manifest first-live version ${manifest.publication.resultingThreadVersion} does not match derived event-chain version ${derivedFirstLiveVersion}`,
    );
  }

  validateThreadSnapshot(publishedThread);
  const episodeStateJson = canonicalJson(publishedThread);
  const episodeStateHash = threadStateHash(publishedThread);

  try {
    return database.transaction(() => {
      // Re-check inside the transaction so concurrent identical retries return idempotently.
      const racedReplay = exactBirthPublicationReplay(database, {
        genesisId: manifest.genesisId,
        threadId: seedSnapshot.threadId,
        requestDigest: publicationRequestDigest,
        GenesisConflictError,
      });
      if (racedReplay !== null) return racedReplay;
      assertBirthOriginWitnessesInTransaction(database, manifest, originFixtureCandidate, GenesisConflictError);
      database.prepare(`
        INSERT INTO threads(
          thread_id,version,status,state_json,state_hash,last_event_id,created_at,updated_at
        ) VALUES (?,?,?,?,?,?,?,?)
      `).run(
        publishedThread.threadId,
        publishedThread.version,
        publishedThread.status,
        episodeStateJson,
        episodeStateHash,
        publishedThread.provenance.lastEventId,
        seedSnapshot.provenance.createdAt,
        publishedAt,
      );
      database.prepare(`
        INSERT INTO thread_events(
          event_id,thread_id,sequence,expected_version,resulting_version,event_type,
          command_id,command_digest,payload_json,actor_json,occurred_at,state_hash,
          authorization_id,causation_id,correlation_id,payload_schema_version,provenance_json
        ) VALUES (?,?,1,0,?,'THREAD_SEEDED',NULL,NULL,?,?,?,?,NULL,?,?,1,?)
      `).run(
        seedEventId,
        seedSnapshot.threadId,
        seedSnapshot.version,
        seedPayloadJson,
        actorJson,
        publishedAt,
        seedStateHash,
        seedEventId,
        manifest.genesisId,
        seedProvenanceJson,
      );

      // Live identity/visual validators/triggers remain authority inside the same transaction.
      persistLegacySeedIdentity(database, seedSnapshot, { sourceEventId: seedEventId });
      for (const memoryRef of seedSnapshot.memoryRefs) {
        ensureMemoryVisualCompanion(database, {
          threadId: seedSnapshot.threadId,
          memoryRef,
          recordedAt: seedSnapshot.provenance.createdAt,
          createdFrom: "legacy_memory_reference",
        });
      }

      if (failAfterSeedForTest) throw new GenesisConflictError("simulated Slice-A publication failure");

      for (const { event, payloadJson, provenanceJson } of publishedEpisodes) {
        database.prepare(`
          INSERT INTO thread_events(
            event_id,thread_id,sequence,expected_version,resulting_version,event_type,
            command_id,command_digest,payload_json,actor_json,occurred_at,state_hash,
            authorization_id,causation_id,correlation_id,payload_schema_version,provenance_json
          ) VALUES (?,?,?,?,?,'THREAD_LIFE_EPISODE_RECORDED',NULL,NULL,?,?,?,?,NULL,?,?,1,?)
        `).run(
          event.eventId,
          event.threadId,
          event.sequence,
          event.expectedVersion,
          event.resultingVersion,
          payloadJson,
          actorJson,
          event.occurredAt,
          event.stateHash,
          event.causationId,
          event.correlationId,
          provenanceJson,
        );
      }

      let situatedContinuity = null;
      if (hasSituatedContinuity) {
        situatedContinuity = publishGenesisSituatedContinuityInTransaction(database, {
          manifest,
          worldSpec: worldSpecRecord,
          initialRoster: initialRosterCandidate,
          episodes: normalizedEpisodes.map(({ episode }) => episode),
          lifeContinuity: lifeContinuityCandidate,
          seedEventId,
          ErrorType: GenesisConflictError,
        });
        if (failAfterSituatedContinuityForTest) {
          throw new GenesisConflictError("simulated situated-continuity publication failure");
        }
      }

      bindBirthGenomeAndLineageInTransaction(database, {
        manifest,
        lifeRelationCandidates,
        seedEventId,
        ErrorType: GenesisConflictError,
      });
      if (failAfterLineageForTest) {
        throw new GenesisConflictError("simulated Stage-8 lineage publication failure");
      }

      const memoryHeadById = new Map();
      for (let index = 0; index < normalizedMemories.length; index += 1) {
        const record = normalizedMemories[index];
        const previous = memoryHeadById.get(record.memoryId) ?? null;
        const appended = appendAutobiographicalMemoryRevisionInTransaction(database, record, {
          previousRecord: previous?.record ?? null,
          previousDigest: previous?.recordDigest ?? null,
          ConflictErrorType: GenesisConflictError,
          createdFrom: "genesis_birth",
        });
        publishedThread = appended.thread;
        memoryHeadById.set(record.memoryId, appended);
        if (failAfterFirstMemoryForTest && index === 0) {
          throw new GenesisConflictError("simulated Slice-D memory publication failure");
        }
      }

      validateThreadSnapshot(publishedThread);
      if (publishedThread.version !== derivedFirstLiveVersion) {
        throw new IntegrityError("derived Genesis Thread version disagrees with complete birth event chain");
      }
      let historicalEnvelopeRecordDigest = null;
      if (historicalEnvelopePlan !== null) {
        historicalEnvelopeRecordDigest = insertHistoricalEnvelopePlan(manifest, historicalEnvelopePlan);
      }
      const manifestDigest = insertManifest(manifest);
      // Birth has established its WorldSpec and historical envelope;
      // materialize their exterior projection once, inside this admission.
      if (worldTableExists(database, "live_world_contexts")) {
        materializeLiveWorldPlacesForWorld(database, manifest.worldSpecRef, {
          recordedAt: publishedAt,
        });
      }
      if (failAfterManifestForTest) {
        throw new GenesisConflictError("simulated post-manifest publication failure");
      }
      const result = {
        thread: structuredClone(publishedThread),
        manifest: structuredClone(manifest),
        manifestDigest,
        historicalEnvelopePlan: historicalEnvelopePlan === null ? null : structuredClone(historicalEnvelopePlan),
        historicalEnvelopeRecordDigest,
        situatedContinuity: situatedContinuity === null ? null : structuredClone(situatedContinuity),
      };
      database.prepare(`
        INSERT INTO genesis_birth_publications(
          genesis_id,thread_id,request_digest,result_json,published_at
        ) VALUES (?,?,?,?,?)
      `).run(
        manifest.genesisId,
        seedSnapshot.threadId,
        publicationRequestDigest,
        canonicalJson(result),
        publishedAt,
      );
      return Object.freeze({ ...result, idempotent: false });
    });
  } catch (error) {
    throw translateStorageError(error);
  }
}
