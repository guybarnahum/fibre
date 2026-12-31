import { localWorldStateStorage } from "./support/world-state-storage-fixture.mjs";
// fibre-test-lifecycle: permanent
// fibre-test-scope: genesis-birth
// fibre-test-purpose: canonical-situated-life-publication-and-atomicity

import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";

import { GenesisStore } from "../src/genesis-store.mjs";
import { createLivedNowService } from "../src/lived-now-service.mjs";
import { createGenesisFirstLifeProcess } from "../src/genesis-first-life-process.mjs";
import { openGenesisFirstLifeStore } from "../src/genesis-first-life-store.mjs";
import { createLivedBoundaryProcess, nextLivedBoundary } from "../src/lived-now-boundary.mjs";
import { openLivedNowStore } from "../src/lived-now-store.mjs";
import { livedSituationId } from "../src/lived-now.mjs";
import { openWorldStore } from "../src/persistence.mjs";
import { openIdentityStore } from "../src/identity-store.mjs";
import { openSemanticStateStore } from "../src/semantic-state-store.mjs";
import { openAutobiographicalMemoryStore } from "../src/autobiographical-memory-store.mjs";
import { placeEpisodeRevisionRef } from "../src/situated-life-evidence.mjs";
import { openSituatedLifeStore } from "../src/situated-life-store.mjs";
import { publicationValidatorSetWitness } from "../src/genesis-domain.mjs";
import { deriveGenesisLifeContinuity } from "../src/genesis-life-continuity.mjs";
import { genesisLifeEpisodeEventId } from "../src/genesis-life-episode.mjs";
import { attachTestCivilRegistration } from "./support/civil-registration-fixture.mjs";
import { buildTestHistoricalEnvelopePlan } from "./support/historical-envelope-fixture.mjs";

const mina = JSON.parse(
  readFileSync(new URL("../../../fixtures/threads/mina.thread.json", import.meta.url), "utf8"),
);
const sha = (char) => `sha256:${char.repeat(64)}`;

async function withDatabase(run) {
  const directory = mkdtempSync(join(tmpdir(), "fibre-genesis-situated-"));
  const databasePath = join(directory, "world.sqlite");
  try { return await run(databasePath); }
  finally { rmSync(directory, { recursive: true, force: true }); }
}

function worldSpec() {
  return {
    worldSpecId: "world_genesis_situated_001",
    timeFrame: { startAt: "1990-01-01T00:00:00Z", endAt: "2026-08-20T00:00:00Z" },
    places: [
      { placeId: "place_home", description: "A modest family apartment used for ordinary household routines." },
      { placeId: "place_library", description: "A neighborhood public library used by local families and students." },
    ],
    householdShape: "A caregiver and two children share a stable household.",
    familyRelations: ["A caregiver and siblings share ordinary household responsibilities."],
    languages: ["English"],
    materialCircumstances: "Stable housing with ordinary budget constraints.",
    mobilityPattern: "Daily life is walkable and transit-accessible.",
    schoolingOrCommunityContext: "Public school, neighborhood library, and ordinary local commerce.",
    culturalContext: "Mixed neighborhood peer groups and family routines.",
    availableInstitutions: ["public_school", "public_library", "local_commerce"],
    intellectualEnvironment: "Books and ordinary family discussion are available.",
    affordedRoles: ["caregiver", "sibling", "peer"],
    worldAuthorship: {
      authorId: "human_g",
      sourcesConsulted: [],
      abstractionMethod: "Ordinary structural conditions only.",
      relocationWitness: "No source character or plot is retained.",
      familiarityProbe: null,
      createdAt: "2026-08-20T00:00:00Z",
    },
    createdAt: "2026-08-20T00:00:00Z",
  };
}

function thread() {
  const value = structuredClone(mina);
  value.threadId = "thr_genesis_situated_001";
  value.relationshipRefs = [];
  value.memoryRefs = [];
  value.provenance = {
    createdAt: "2026-08-20T00:01:00Z",
    createdBy: "fibre.genesis",
    lastEventId: "evt_genesis_situated_seed",
  };
  return value;
}

function initialRoster() {
  return [
    { participantId: "thr_genesis_situated_001", factualRoles: ["subject"], relationshipFacts: [] },
    {
      participantId: "person_situated_caregiver",
      factualRoles: ["caregiver"],
      relationshipFacts: ["Lives in the subject household and handles ordinary caregiver responsibilities."],
    },
    {
      participantId: "person_situated_sibling",
      factualRoles: ["sibling"],
      relationshipFacts: ["Lives in the subject household and is older than the subject."],
    },
  ];
}

function episodes() {
  const threadId = "thr_genesis_situated_001";
  return [
    {
      episodeId: "ep_situated_home_001",
      occurredAt: "2010-11-06T05:15:00Z",
      ageAtEvent: 6.2,
      placeRef: "place_home",
      participantRefs: [threadId, "person_situated_caregiver"],
      observableAction: "The child and caregiver sort groceries into cupboards and set aside two items for the next morning.",
      structureRef: null,
      introducedParticipants: [],
    },
    {
      episodeId: "ep_situated_library_001",
      occurredAt: "2012-06-09T11:30:00Z",
      ageAtEvent: 7.8,
      placeRef: "place_library",
      participantRefs: [threadId, "person_situated_peer"],
      observableAction: "The child and another child compare the return dates printed on two library receipts before choosing different shelves.",
      structureRef: null,
      introducedParticipants: [{
        provisionalPersonId: "person_situated_peer",
        roleRef: "peer",
        introducedAt: "2012-06-09T11:30:00Z",
      }],
    },
  ];
}

function cognition() {
  const surface = (char) => ({
    provider: "fixture",
    modelId: "fixture-model-v1",
    promptHash: sha(char),
    schemaHash: sha(char === "a" ? "b" : char),
    sampling: { temperature: 0, seed: 39 },
  });
  return {
    passA: surface("a"),
    passB: surface("c"),
    passC: surface("d"),
    recordRepair: surface("e"),
    policyVersion: "genesis-v1",
    eventStructurePoolDigest: sha("f"),
    publicationValidatorSetWitness: publicationValidatorSetWitness(),
  };
}

function manifest(seedThread, lifeEpisodes) {
  return {
    genesisId: "gen_genesis_situated_001",
    threadId: seedThread.threadId,
    originMode: "de_novo",
    entry: {
      stage: "young_adult",
      ageAtEntry: 22,
      chronologyEndsAt: "2026-08-19T23:59:59.999Z",
      justification: "The fixture admits bounded pre-entry life without a future role target.",
      policyRef: "entry-policy-v1",
    },
    worldSpecRef: "world_genesis_situated_001",
    sourceBundleRefs: [],
    parentOrAncestorRefs: [],
    genomeRef: null,
    cognition: cognition(),
    publication: {
      status: "published",
      publishedAt: "2026-08-20T00:02:00Z",
      resultingThreadVersion: seedThread.version + lifeEpisodes.length,
    },
    createdAt: "2026-08-20T00:00:30Z",
  };
}

function publicationCandidate() {
  const seedThread = thread();
  const lifeEpisodes = episodes();
  const world = worldSpec();
  const roster = initialRoster();
  const birth = {
    manifest: manifest(seedThread, lifeEpisodes),
    thread: seedThread,
    episodes: lifeEpisodes,
    initialRoster: roster,
    lifeContinuity: deriveGenesisLifeContinuity({
      threadId: seedThread.threadId,
      worldSpec: world,
      initialRoster: roster,
      episodes: lifeEpisodes,
    }),
    historicalEnvelopePlan: buildTestHistoricalEnvelopePlan({
      threadId: seedThread.threadId,
      worldSpec: world,
      episodes: lifeEpisodes,
    }),
  };
  return { world, birth: attachTestCivilRegistration(birth) };
}

function parseRows(database, table) {
  return database.prepare(`SELECT record_json FROM ${table} ORDER BY record_json`).all()
    .map((row) => JSON.parse(row.record_json));
}

test("Genesis birth publishes participant/place continuity through canonical situated-life authority", () =>
  withDatabase((databasePath) => {
    const { world, birth } = publicationCandidate();
    const genesis = new GenesisStore(localWorldStateStorage(databasePath));
    genesis.recordWorldSpec(world);
    const result = genesis.publishBirth(birth);
    assert.equal(genesis.publishBirth(birth).idempotent,true,
      "replayed birth did not preserve its one original publication");
    assert.ok(result.situatedContinuity);
    assert.equal(result.historicalEnvelopePlan.digest, birth.historicalEnvelopePlan.digest);
    genesis.close();

    const database = new DatabaseSync(databasePath, { enableForeignKeyConstraints: true });
    assert.equal(database.prepare(
      "SELECT 1 AS present FROM sqlite_master WHERE type='table' AND name='genesis_life_continuity'",
    ).get(), undefined);
    const seedEventId = database.prepare(
      "SELECT event_id FROM thread_events WHERE thread_id=? AND event_type='THREAD_SEEDED'",
    ).get(birth.thread.threadId).event_id;
    assert.deepEqual(database.prepare(`
      SELECT due_at,attempts,first_established_at
      FROM genesis_first_life_work WHERE thread_id=?
    `).all(birth.thread.threadId).map(row=>[
      row.due_at,row.attempts,row.first_established_at,
    ]),[[
      new Date(birth.manifest.publication.publishedAt).toISOString(),0,null,
    ]],"atomic birth or exact replay changed the unique first-life obligation");

    const relations = parseRows(database, "life_relation_records");
    const caregiver = relations.find((record) => record.relatedParty.partyId === "person_situated_caregiver");
    assert.deepEqual(caregiver.factualRoleRefs, ["caregiver"]);
    assert.deepEqual(caregiver.relationshipFacts, ["Lives in the subject household and handles ordinary caregiver responsibilities."]);
    assert.deepEqual(caregiver.sourceReferences, [seedEventId]);

    const sibling = relations.find((record) => record.relatedParty.partyId === "person_situated_sibling");
    assert.equal(sibling.relationKind, "sibling");
    assert.deepEqual(sibling.factualRoleRefs, ["sibling"]);
    assert.deepEqual(sibling.relationshipFacts, ["Lives in the subject household and is older than the subject."]);
    assert.deepEqual(sibling.sourceReferences, [seedEventId]);

    const peer = relations.find((record) => record.relatedParty.partyId === "person_situated_peer");
    assert.equal(peer.relationKind, "social_contact");
    assert.deepEqual(peer.factualRoleRefs, ["peer"]);
    assert.deepEqual(peer.relationshipFacts, []);
    assert.deepEqual(peer.sourceReferences, [genesisLifeEpisodeEventId({
      threadId: birth.thread.threadId,
      genesisId: birth.manifest.genesisId,
      episode: birth.episodes[1],
    })]);

    const places = parseRows(database, "place_episode_records");
    assert.deepEqual(places.map((record) => record.place.placeId).sort(), ["place_home", "place_library"]);
    assert.equal(places.every((record) => record.episodeKind === "formative_presence"), true);
    assert.equal(places.every((record) => record.sourceReferences.length === 1), true);
    database.close();
  }));

// The learning-place gap (Nov 29): a Genesis context with no real venue is a
// description of a childhood place, not somewhere a Thread can set out for.
test("a Genesis place with no real venue is never offered as somewhere to go", async () =>
  withDatabase(async (databasePath) => {
    const { world, birth } = publicationCandidate();
    const storage = localWorldStateStorage(databasePath);
    const genesis = new GenesisStore(storage);
    genesis.recordWorldSpec(world);
    genesis.publishBirth(birth);
    genesis.close();
    const stores = { worldStore: openWorldStore(storage), identityStore: openIdentityStore(storage),
      semanticStateStore: openSemanticStateStore(storage), memoryStore: openAutobiographicalMemoryStore(storage),
      situatedLifeStore: openSituatedLifeStore(storage), livedNowStore: openLivedNowStore(storage) };
    const [library] = stores.livedNowStore.ensureWorldPlaces(birth.thread.threadId);
    let offered = null;
    const modelAdapter = { async invoke(request) {
      if (request.input?.interoception) return { output: { states: [] }, provenance: { provider: "fixture", modelId: "fixture", providerRequestId: request.clientRequestId } };
      const context = request.input.concern.externalContext;
      offered = context.availablePlaces.map((place) => place.ref);
      return { output: { result: { stops: [{ startAt: context.horizon.startAt, endAt: context.horizon.endAt,
        physicalPlaceRef: context.startingPlaceRef, presenceMode: "physical", wakefulness: "awake", mediatedContext: "",
        activity: "Stay in.", purpose: "Rest.", outwardActivity: "resting", travelFromPrevious: "" }] },
        evidenceRefs: [], conflictingMotives: [], uncertainty: null },
        provenance: { provider: "fixture", modelId: "fixture", providerRequestId: request.clientRequestId } };
    } };
    await createLivedNowService({ ...stores, modelAdapter })
      .ensure({ threadId: birth.thread.threadId, at: birth.manifest.publication.publishedAt });
    assert.ok(offered !== null && !offered.includes(library.ref), "a Genesis place with no real venue was offered as a destination");
    for (const store of Object.values(stores)) store.close();
  }));

test("a Genesis public venue bound to a real venue can become live shared World presence without rewriting historical place evidence", async () =>
  withDatabase(async (databasePath) => {
    const { world, birth } = publicationCandidate();
    const storage = localWorldStateStorage(databasePath);
    const genesis = new GenesisStore(storage);
    genesis.recordWorldSpec(world);
    genesis.publishBirth(birth);
    genesis.close();

    const worldStore = openWorldStore(storage);
    const identityStore = openIdentityStore(storage);
    const semanticStateStore = openSemanticStateStore(storage);
    const memoryStore = openAutobiographicalMemoryStore(storage);
    const situatedLifeStore = openSituatedLifeStore(storage);
    const livedNowStore = openLivedNowStore(storage);

    const historicalPlaces = situatedLifeStore.listCurrentPlaceEpisodes(birth.thread.threadId);
    const sharedPlaces = livedNowStore.ensureWorldPlaces(birth.thread.threadId);
    assert.deepEqual(
      sharedPlaces.map((place) => place.sourcePlaceId),
      ["place_library"],
      "only a public Genesis venue should project into live shared World-place authority",
    );
    assert.equal(
      sharedPlaces.some((place) => place.sourcePlaceId === "place_home"),
      false,
      "private home history must not become shared physical space",
    );
    // World binds the Genesis library to a real venue; only then is it
    // somewhere to go (learning-place gap, Nov 29).
    livedNowStore.bindPhysicalVenue({ threadId: birth.thread.threadId, contextPlaceRef: sharedPlaces[0].ref,
      venueIdentity: "fixture:genesis-library", displayName: "Genesis public library", locality: "Example City",
      country: "Example Country", evidenceRef: "https://example.org/genesis-library" });
    const sharedLibrary = livedNowStore.ensureWorldPlaces(birth.thread.threadId)[0];

    const modelAdapter = {
      async invoke(request) {
        if (request.input?.interoception) {
          return {
            output:{ states:[] },
            provenance:{
              provider:"fixture",
              modelId:"fixture-shared-place-interoception",
              providerRequestId:request.clientRequestId,
            },
          };
        }
        const context = request.input.concern.externalContext;
        const starting = context.startingPlaceRef;
        assert.ok(starting, "first live plan should continue from admitted private history");
        const offeredLibrary = context.availablePlaces.find(
          (place) => place.displayName === sharedLibrary.displayName,
        );
        assert.ok(
          offeredLibrary,
          "Flight Planning should receive the shared public World venue as a real option",
        );
        assert.equal(context.localHorizon?.timeZone, "UTC",
          "Flight Planning should receive authoritative local civil-time context");
        const midpoint = new Date(Date.parse(context.horizon.startAt) + 30 * 60 * 1000).toISOString();
        const departure = new Date(Date.parse(midpoint) - 5 * 60 * 1000).toISOString();
        return {
          output:{
            result:{
              stops:[
                {
                  startAt:context.horizon.startAt,
                  endAt:departure,
                  physicalPlaceRef:starting,
                  presenceMode:"physical",
                  wakefulness:"awake",
                  mediatedContext:"",
                  activity:"Finish getting ready before going out.",
                  purpose:"Leave from the life already underway.",
                  outwardActivity:"reading",
                  travelFromPrevious:"",
                },
                {
                  startAt:midpoint,
                  endAt:context.horizon.endAt,
                  physicalPlaceRef:offeredLibrary.ref,
                  presenceMode:"physical",
                  wakefulness:"awake",
                  mediatedContext:"",
                  activity:"Read and work quietly at the public library.",
                  purpose:"Spend some time somewhere public with books and room to focus.",
                  outwardActivity:"reading",
                  travelFromPrevious:"Walk to the library.",
                },
              ],
            },
            evidenceRefs:[],
            conflictingMotives:[],
            uncertainty:null,
          },
          provenance:{
            provider:"fixture",
            modelId:"fixture-shared-world-place",
            providerRequestId:request.clientRequestId,
          },
        };
      },
    };

    const service = createLivedNowService({
      livedNowStore,
      worldStore,
      identityStore,
      semanticStateStore,
      memoryStore,
      situatedLifeStore,
      modelAdapter,
    });
    const bornAt = birth.manifest.publication.publishedAt;
    const first = await service.ensure({ threadId:birth.thread.threadId, at:bornAt });
    assert.notEqual(first.location.placeRef, sharedLibrary.ref,
      "Fibre birth should begin from admitted personal history, not teleport into a public venue");

    const laterAt = new Date(Date.parse(bornAt) + 60 * 60 * 1000).toISOString();
    const later = await service.ensure({ threadId:birth.thread.threadId, at:laterAt });
    assert.equal(later.location.placeRef, sharedLibrary.ref,
      "the Thread should be able to independently enact presence in shared World space");

    assert.deepEqual(
      situatedLifeStore.listCurrentPlaceEpisodes(birth.thread.threadId),
      historicalPlaces,
      "live public presence must not rewrite historical situated-life evidence",
    );

    livedNowStore.close();
    situatedLifeStore.close();
    memoryStore.close();
    semanticStateStore.close();
    identityStore.close();
    worldStore.close();
  }));

test("situated continuity is inside the atomic Genesis birth transaction", () =>
  withDatabase((databasePath) => {
    const { world, birth } = publicationCandidate();
    const genesis = new GenesisStore(localWorldStateStorage(databasePath));
    genesis.recordWorldSpec(world);
    assert.throws(
      () => genesis.publishBirth(birth, { failAfterSituatedContinuityForTest: true }),
      /simulated situated-continuity publication failure/u,
    );
    genesis.close();

    const database = new DatabaseSync(databasePath, { enableForeignKeyConstraints: true });
    for (const [table, column, value] of [
      ["threads", "thread_id", birth.thread.threadId],
      ["thread_events", "thread_id", birth.thread.threadId],
      ["life_relation_records", "thread_id", birth.thread.threadId],
      ["place_episode_records", "thread_id", birth.thread.threadId],
      ["genesis_historical_envelope_plans", "genesis_id", birth.manifest.genesisId],
      ["genesis_manifests", "genesis_id", birth.manifest.genesisId],
      ["fibre_civil_registrations", "thread_id", birth.thread.threadId],
      ["genesis_first_life_work", "thread_id", birth.thread.threadId],
    ]) {
      assert.equal(database.prepare(`SELECT count(*) AS n FROM ${table} WHERE ${column}=?`).get(value).n, 0);
    }
    database.close();
  }));


test("a born Thread without grounded place blocks first life instead of inventing one", () =>
  withDatabase(async databasePath=>{
    const {world,birth}=publicationCandidate();
    birth.episodes=[];
    birth.initialRoster=null;
    birth.lifeContinuity=null;
    birth.historicalEnvelopePlan=null;
    birth.manifest.publication.resultingThreadVersion=birth.thread.version;
    const storage=localWorldStateStorage(databasePath);
    const genesis=new GenesisStore(storage);
    genesis.recordWorldSpec(world);
    genesis.publishBirth(birth);
    genesis.close();

    const worldStore=openWorldStore(storage);
    const livedNowStore=openLivedNowStore(storage);
    const situatedLifeStore=openSituatedLifeStore(storage);
    const identityStore=openIdentityStore(storage);
    const semanticStateStore=openSemanticStateStore(storage);
    const memoryStore=openAutobiographicalMemoryStore(storage);
    const workStore=openGenesisFirstLifeStore(storage);
    let called=false;
    const livedNow=createLivedNowService({
      livedNowStore,worldStore,situatedLifeStore,
      identityStore,semanticStateStore,memoryStore,
      modelAdapter:{async invoke(){called=true;throw Error("ungrounded mind ran");}},
    });
    const process=createGenesisFirstLifeProcess({
      workStore,livedNow,livedNowStore,situatedLifeStore,
      worldReader:worldStore,now:()=>"2026-08-22T00:02:00Z",
    });
    try{
      const result=await process.runOnce();
      assert.equal(result.results[0]?.outcome,"blocked",
        "ungrounded birth invented a first life");
      assert.match(workStore.inspect(birth.thread.threadId)?.blocked_reason??"",
        /grounded place/u,"missing place did not explain blocked admission");
      assert.equal(workStore.nextDueAt(),null,"ungrounded birth entered a retry loop");
      assert.equal(livedNowStore.getCurrentSituation(birth.thread.threadId),null,
        "ungrounded birth claimed a physical present");
      assert.equal(called,false,"ungrounded birth invoked cognition");
    }finally{
      workStore.close();memoryStore.close();semanticStateStore.close();
      identityStore.close();situatedLifeStore.close();livedNowStore.close();worldStore.close();
    }
  }));

test("Birth earns one real first life, no invented dormant past, and a continuing autonomous boundary", () =>
  withDatabase(async (databasePath) => {
    const { world, birth } = publicationCandidate();
    const storage = localWorldStateStorage(databasePath);
    const genesis = new GenesisStore(storage);
    genesis.recordWorldSpec(world);
    genesis.publishBirth(birth);
    genesis.close();

    const worldStore = openWorldStore(storage);
    const identityStore = openIdentityStore(storage);
    const semanticStateStore = openSemanticStateStore(storage);
    const memoryStore = openAutobiographicalMemoryStore(storage);
    const situatedLifeStore = openSituatedLifeStore(storage);
    const livedNowStore = openLivedNowStore(storage);
    const places = situatedLifeStore.listCurrentPlaceEpisodes(birth.thread.threadId);
    const library = places.find((episode) => episode.place.placeId === "place_library");
    assert.ok(library, "Genesis should ground the latest lived place");
    const libraryRef = placeEpisodeRevisionRef(library);

    let cognitionCalls = 0;
    const modelAdapter = {
      async invoke(request) {
        cognitionCalls += 1;
        if (request.input?.interoception) {
          return {
            output:{ states:[] },
            provenance:{
              provider:"fixture",
              modelId:"fixture-genesis-interoception",
              providerRequestId:request.clientRequestId,
            },
          };
        }
        const context = request.input.concern.externalContext;
        const placeRef = context.startingPlaceRef ?? context.availablePlaces[0].ref;
        return {
          output: {
            result: {
              stops: [{
                startAt: context.horizon.startAt,
                endAt: context.horizon.endAt,
                physicalPlaceRef: placeRef,
                presenceMode: "physical",
                wakefulness:"awake",
                mediatedContext: "",
                activity: "Continue ordinary life from the place already reached.",
                purpose: "Carry existing life forward without inventing a meeting.",
                outwardActivity:"reading",
                travelFromPrevious: "",
              }],
            },
            evidenceRefs: [],
            conflictingMotives: [],
            uncertainty: null,
          },
          provenance: {
            provider: "fixture",
            modelId: "fixture-genesis-lived-now",
            providerRequestId: request.clientRequestId,
          },
        };
      },
    };

    const firstLifeStore=openGenesisFirstLifeStore(storage);
    const service = createLivedNowService({
      livedNowStore,
      worldStore,
      identityStore,
      semanticStateStore,
      memoryStore,
      situatedLifeStore,
      modelAdapter,
      onSituationResolved(situation){
        const dueAt=nextLivedBoundary(livedNowStore,situation);
        livedNowStore.scheduleNextLivedBoundary({
          threadId:situation.threadId,situationId:situation.situationId,dueAt,
        });
      },
    });
    const bornAt=birth.manifest.publication.publishedAt;
    const targetAt="2026-08-23T00:02:00Z";
    assert.equal(firstLifeStore.nextDueAt(),new Date(bornAt).toISOString(),
      "an admitted birth lacks its durable first-life obligation");
    const process=createGenesisFirstLifeProcess({
      workStore:firstLifeStore,livedNow:service,livedNowStore,situatedLifeStore,
      worldReader:worldStore,now:()=>targetAt,
    });
    const established=await process.runOnce();
    assert.equal(established.results[0]?.outcome,"established",
      "World did not establish the Thread's own first present");
    const current=livedNowStore.getCurrentSituation(birth.thread.threadId);
    assert.equal(current.establishedAt,targetAt);
    assert.equal(current.location.placeRef,libraryRef,
      "first life abandoned the place grounded by Genesis");
    assert.equal(firstLifeStore.inspect(birth.thread.threadId)?.first_established_at,targetAt,
      "first life did not settle its durable birth obligation");
    assert.equal(firstLifeStore.nextDueAt(),null,
      "completed birth remains scheduled for another first life");

    const plans=livedNowStore.listPlans(birth.thread.threadId,{kind:"personal"});
    assert.equal(plans.length,1,"first admission invented earlier personal history");
    assert.equal(plans[0].authoredAt,targetAt,
      "a delayed first life impersonated planning at birth");
    assert.equal(plans[0].materialization,undefined,
      "first lived moment became a fabricated retrospective plan");
    assert.equal(livedNowStore.getSituation(livedSituationId({
      kind:"ensure_lived_now_v1",threadId:birth.thread.threadId,
      at:bornAt,governingPlanRef:plans[0].planId,
    }),{required:false}),null,"first admission fabricated an earlier World situation");

    const callsAfterFirst=cognitionCalls;
    const replay=await process.runOnce();
    assert.equal(replay.attempted,0,"birth replay duplicated first-life work");
    assert.equal(cognitionCalls,callsAfterFirst,"first-life retry consumed cognition");
    const nextAt=livedNowStore.nextLivedBoundaryAt();
    assert.ok(nextAt&&nextAt>targetAt,
      "first life did not earn a future autonomous wake");
    const next=createLivedBoundaryProcess({
      livedNowStore,livedNow:service,now:()=>nextAt,
    });
    const advanced=await next.runOnce();
    assert.equal(advanced.results[0]?.outcome,"advanced",
      "Thread failed to continue its independently admitted life");
    assert.notEqual(livedNowStore.getCurrentSituation(birth.thread.threadId).situationId,
      current.situationId,"future World boundary did not advance the Thread");
    assert.equal(firstLifeStore.nextDueAt(),null,"continuing life requeued its own birth");
    firstLifeStore.close();

    livedNowStore.close();
    situatedLifeStore.close();
    memoryStore.close();
    semanticStateStore.close();
    identityStore.close();
    worldStore.close();
  }));

test("legacy birth recovery restores only missing First Life work without rewriting history",()=>
  withDatabase(databasePath=>{
    const {world,birth}=publicationCandidate();
    const genesis=new GenesisStore(localWorldStateStorage(databasePath));
    genesis.recordWorldSpec(world);
    genesis.publishBirth(birth);
    genesis.close();

    // Recovery runs in the installed World, where Genesis and LivedNow
    // share one schema. Initialize the frontier without enacting a life.
    const lived=openLivedNowStore(localWorldStateStorage(databasePath));
    lived.close();

    const database=new DatabaseSync(databasePath,{enableForeignKeyConstraints:true});
    database.prepare("DELETE FROM genesis_first_life_work WHERE thread_id=?")
      .run(birth.thread.threadId);
    database.close();

    const work=openGenesisFirstLifeStore(localWorldStateStorage(databasePath));
    try{
      const legacy=work.unstarted().find(row=>row.threadId===birth.thread.threadId);
      assert.equal(legacy?.state,"missing_obligation");
      assert.equal(legacy?.hasGroundedPlace,true,
        "recovery lacks a place from Thread-owned lived evidence");

      assert.throws(()=>work.enqueueMissing([
        birth.thread.threadId,"thr_nonexistent",
      ],"2026-08-21T00:00:00.000Z"),/first-life recovery requires/,
      "an invalid second Thread should abort the entire recovery");
      assert.equal(work.inspect(birth.thread.threadId),null,
        "failed recovery partially queued a Thread");

      const restored=work.enqueueMissing(
        [birth.thread.threadId],"2026-08-21T00:00:00.000Z");
      assert.equal(restored.enqueued,1);
      assert.equal(work.inspect(birth.thread.threadId)?.due_at,
        "2026-08-21T00:00:00.000Z",
        "old birth did not regain ordinary First Life scheduling");
      assert.throws(()=>work.enqueueMissing(
        [birth.thread.threadId],"2026-08-21T00:00:00.000Z"),
        /first-life recovery requires/,
        "recovery silently duplicated a published birth obligation");
    }finally{work.close();}
  }));
