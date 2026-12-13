import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";

import { openWorldStore } from "../src/persistence.mjs";
import { openIdentityStore } from "../src/identity-store.mjs";
import { openSemanticStateStore } from "../src/semantic-state-store.mjs";
import { openAutobiographicalMemoryStore } from "../src/autobiographical-memory-store.mjs";
import { formPersonalLivedPlan } from "../src/lived-plan-cognition.mjs";
import { meetingPresenceCompatible } from "../src/lived-meeting-cognition.mjs";
import {
  developmentalContextForThread,
  FLIGHT_PLAN_TRAVEL_INFEASIBLE,
  livedPlanId,
  livedSituationId,
  plannedPositionAt,
  resolveCurrentSituation,
} from "../src/lived-now.mjs";
import {
  LivedNowConflictError,
  openLivedNowStore,
} from "../src/lived-now-store.mjs";
import { readPublicSociety } from "../src/public-society.mjs";
import { openInformationDisclosureStore } from "../src/information-disclosure-store.mjs";
import { admitWorldPrivatePlace } from "../src/live-world-geography.mjs";
import {
  lifeRelationId,
  placeEpisodeId,
} from "../src/situated-life-domain.mjs";
import {
  lifeRelationRevisionRef,
  placeEpisodeRevisionRef,
} from "../src/situated-life-evidence.mjs";
import { openSituatedLifeStore } from "../src/situated-life-store.mjs";
import { resolveSituatedReference } from "../src/situated-identity-grounding.mjs";
import { localWorldStateStorage } from "./support/world-state-storage-fixture.mjs";

const mina = JSON.parse(
  readFileSync(new URL("../../../fixtures/threads/mina.thread.json", import.meta.url), "utf8"),
);

function childThread() {
  const thread = structuredClone(mina);
  thread.threadId = "thr_m2_maya_001";
  thread.identity = {
    ...thread.identity,
    name: "Maya Vale",
    birthDate: "2016-02-08",
    selfDescription: "I am ten, curious about animals and drawing, and I like finishing what I am absorbed in before switching plans.",
  };
  thread.currentState = {
    needs: ["Have enough unhurried time to explore things that catch my attention."],
    feelings: ["absorbed and curious"],
    selfModel: "I learn by watching closely, sketching details, and asking why things change.",
    unresolvedIntentions: ["Finish watching the octopus feed and sketch what I notice."],
  };
  thread.relationshipRefs = [];
  thread.memoryRefs = [];
  thread.provenance = {
    createdAt: "2026-09-10T05:00:00Z",
    createdBy: "m2-lived-now-test",
  };
  return thread;
}

async function withDatabase(run) {
  const directory = mkdtempSync(join(tmpdir(), "fibre-lived-now-"));
  const databasePath = join(directory, "world.sqlite");
  try { return await run(databasePath); } finally { rmSync(directory, { recursive: true, force: true }); }
}

function seedLife(databasePath) {
  const thread = childThread();
  const world = openWorldStore(localWorldStateStorage(databasePath));
  const seeded = world.seedThread(thread).thread;
  world.close();

  const database = new DatabaseSync(databasePath, { enableForeignKeyConstraints: true });
  const sourceEvent = database.prepare(
    "SELECT event_id FROM thread_events WHERE thread_id=? AND event_type='THREAD_SEEDED'",
  ).get(thread.threadId).event_id;
  database.close();

  const situated = openSituatedLifeStore(localWorldStateStorage(databasePath));
  const home = situated.recordPlaceEpisode({
    episodeId: placeEpisodeId({ thread: thread.threadId, place: "home-haifa" }),
    revision: 1,
    threadId: thread.threadId,
    episodeKind: "residence",
    place: {
      placeId: "place.il.haifa.home",
      displayName: "Home in Haifa",
      countryCode: "IL",
      region: "Haifa District",
      locality: "Haifa",
      precision: "locality",
    },
    startAt: "2024-08-01T00:00:00Z",
    endAt: null,
    sourceReferences: [sourceEvent],
    visibility: "private",
    provenance: "thread_history",
    recordedAt: "2026-09-10T05:01:00Z",
  });
  const parent = situated.recordLifeRelation({
    relationId: lifeRelationId({ child: thread.threadId, parent: "maya-mother" }),
    revision: 1,
    threadId: thread.threadId,
    relatedParty: {
      partyId: "human_maya_mother",
      kind: "human_source",
      displayName: "Maya's mother",
    },
    relationKind: "social_parent",
    geneticContributionRole: "none",
    relationshipFacts: ["She coordinates Maya's household care and appointments."],
    sourceReferences: [sourceEvent],
    validFrom: "2016-02-08T00:00:00Z",
    validTo: null,
    visibility: "private",
    provenance: "thread_history",
    recordedAt: "2026-09-10T05:02:00Z",
  });
  situated.close();

  return {
    thread: seeded,
    sourceEvent,
    homeRef: placeEpisodeRevisionRef(home),
    parentRef: lifeRelationRevisionRef(parent),
  };
}

test("a home's city is public when World already discloses it through the Thread's own Genesis context, never when that context is hidden",async()=>{
  await withDatabase(async databasePath=>{
    const thread=childThread();
    const world=openWorldStore(localWorldStateStorage(databasePath));
    world.seedThread(thread);
    world.close();
    const database=new DatabaseSync(databasePath,{enableForeignKeyConstraints:true});
    const sourceEvent=database.prepare(
      "SELECT event_id FROM thread_events WHERE thread_id=? AND event_type='THREAD_SEEDED'",
    ).get(thread.threadId).event_id;
    database.close();
    const situated=openSituatedLifeStore(localWorldStateStorage(databasePath));
    const genesisPlace=(seed,kind)=>placeEpisodeRevisionRef(situated.recordPlaceEpisode({
      episodeId:placeEpisodeId({thread:thread.threadId,place:`${seed}-${kind}`}),revision:1,threadId:thread.threadId,
      episodeKind:"formative_presence",
      place:{placeId:`place_modern_${seed}_${kind}`,displayName:`An ordinary ${kind} place`,
        countryCode:null,region:null,locality:null,precision:"unspecified"},
      startAt:"2024-08-01T00:00:00Z",endAt:null,sourceReferences:[sourceEvent],
      visibility:"private",provenance:"genesis_created",recordedAt:"2026-09-10T05:01:00Z",
    }));
    const home=genesisPlace("4572b13ec97a","home"),transit=genesisPlace("4572b13ec97a","transit");
    const hiddenHome=genesisPlace("97e4cb643db2","home"),hiddenTransit=genesisPlace("97e4cb643db2","transit");
    situated.close();
    const lived=openLivedNowStore(localWorldStateStorage(databasePath));
    // Each sibling was located while the Thread was there; only the attestations matter here.
    const admit=(placeRef,publicGranularity)=>{
      const db=new DatabaseSync(databasePath,{enableForeignKeyConstraints:true});
      try{admitWorldPrivatePlace(db,{
        threadId:thread.threadId,placeRef,specificPlace:"A known place",streetAddress:null,
        locality:"Addis Ababa",country:"Ethiopia",countryCode:"ET",lat:null,long:null,
        timeZone:"Africa/Addis_Ababa",evidenceRef:"operator_birth_city_default:"+thread.threadId,publicGranularity,
      });}finally{db.close();}
    };
    try{
      assert.equal(lived.coarseCurrentPlace(thread.threadId,home),undefined,
        "a city was named with nothing in World to disclose it");
      admit(transit,"city");
      admit(hiddenTransit,"hidden");
      assert.deepEqual(lived.coarseCurrentPlace(thread.threadId,home),{displayName:"Addis Ababa, Ethiopia",region:null},
        "a home whose city World already discloses stayed without one in public");
      assert.equal(lived.coarseCurrentPlace(thread.threadId,hiddenHome),undefined,
        "a hidden sibling's city escaped into public view");
    }finally{lived.close();}
  });
});

test("Thread chooses a previously unknown place; World remembers it without inventing a visit",async()=>{
  await withDatabase(async databasePath=>{
    const life=seedLife(databasePath),storage=localWorldStateStorage(databasePath);
    const worldStore=openWorldStore(storage);
    const identityStore=openIdentityStore(storage);
    const semanticStateStore=openSemanticStateStore(storage);
    const memoryStore=openAutobiographicalMemoryStore(storage);
    const situatedLifeStore=openSituatedLifeStore(storage);
    const livedNowStore=openLivedNowStore(storage);
    try{
      const model=cognition(life.homeRef);
      let lookups=0;
      const plan=await formPersonalLivedPlan({
        threadId:life.thread.threadId,
        authoredAt:"2026-09-10T05:03:00Z",
        horizonEnd:"2026-09-10T06:00:00Z",
        startingPlaceRef:life.homeRef,
        availablePlaceRefs:[life.homeRef],
        sourceReferences:[life.sourceEvent],
        sourceStores:{worldStore,identityStore,semanticStateStore,memoryStore,
          situatedLifeStore,livedNowStore},
        modelAdapter:{...model.adapter,async invoke(request){
          const output=await model.adapter.invoke(request);
          output.output.result.stops[1].physicalPlaceRef="Porto, Portugal";
          output.output.result.stops[1].travelFromPrevious="Travel to Porto.";
          return output;
        }},
        resolveDestinationGeography:async({city,country})=>{
          lookups++;
          assert.equal(city,"Porto");assert.equal(country,"Portugal");
          return {locality:"Porto",country:"Portugal",countryCode:"PT",
            lat:41.1496,long:-8.6109,timeZone:"Europe/Lisbon",
            evidenceRef:"fixture:verified-city-porto"};
        },
      });
      const destination=plan.stops[1].physicalPlaceRef;
      assert.ok(destination.startsWith("wpl_"),"chosen place lacks a World reference");
      assert.equal(lookups,1,"geography was looked up unnecessarily");
      assert.equal(plan.sourceReferences.includes(destination),true,
        "plan does not cite the Thread's chosen World place");
      assert.equal(livedNowStore.getWorldPlace(life.thread.threadId,destination)?.placeKind,
        "city","World did not represent Porto as a city");
      assert.equal(livedNowStore.listKnownPlaces(life.thread.threadId)
        .some(place=>place.ref===destination),true,
        "a known destination was not retained for future life");
      assert.equal(livedNowStore.getCurrentSituation(life.thread.threadId),null,
        "knowing a city fabricated a visit");
      assert.equal(livedNowStore.recordPlan(plan).stops[1].physicalPlaceRef,destination,
        "World rejected the chosen place after resolving it");

      const unresolved=livedNowStore.resolvePlace({
        threadId:life.thread.threadId,name:"Imaginary Hamlet",
        kind:"city",city:"Imaginary Hamlet",country:"Portugal",
      });
      assert.equal(unresolved.status,"unlocated","World invented unknown coordinates");
      assert.equal(livedNowStore.getWorldPlace(life.thread.threadId,unresolved.place.ref)?.lat,
        null,"unlocated place was not retained as a real World entity");
    }finally{
      livedNowStore.close();situatedLifeStore.close();memoryStore.close();
      semanticStateStore.close();identityStore.close();worldStore.close();
    }
  });
});

test("prospective personal life reserves transit for distinct places without inventing travel within one place",async()=>{
  await withDatabase(async databasePath=>{
    const life=seedLife(databasePath);
    const lived=openLivedNowStore(localWorldStateStorage(databasePath));
    try{
      const destination=lived.resolvePlace({
        threadId:life.thread.threadId,name:"Neighborhood park",kind:"place",
        city:"Haifa",country:"Israel",
      }).place;
      const baseline=personalPlanFixture({
        threadId:life.thread.threadId,
        sourceEvent:life.sourceEvent,homeRef:life.homeRef,
      });
      const next={...baseline.stops[0],
        startAt:"2026-09-10T05:30:00Z",
        physicalPlaceRef:destination.ref,mediatedContext:null,
        activity:"Walk in the park.",
        travelFromPrevious:"Walk from home to the park.",
      };
      const instant={...baseline,
        sourceReferences:[...baseline.sourceReferences,destination.ref],
        stops:[{...baseline.stops[0],endAt:next.startAt},next],
      };
      assert.throws(()=>lived.recordPlan(instant),
        error=>error?.fibreReason===FLIGHT_PLAN_TRAVEL_INFEASIBLE,
        "World allowed an instantaneous change of physical place");
      assert.equal(lived.listPlans(life.thread.threadId).length,0,
        "rejected travel entered the Thread's life");
      const feasible={...instant,stops:[
        {...instant.stops[0],endAt:"2026-09-10T05:25:00Z"},
        next,
      ]};
      const accepted=lived.recordPlan(feasible);
      assert.equal(plannedPositionAt(accepted,"2026-09-10T05:27:00Z").kind,
        "in_transit","reserved travel did not become a transit situation");
    }finally{lived.close();}
  });
});

test("World reuses city geography for distinct places and never equates knowledge with presence",async()=>{
  await withDatabase(async databasePath=>{
    const {thread}=seedLife(databasePath);
    const other=childThread();
    other.threadId="thr_independent_geo";
    const world=openWorldStore(localWorldStateStorage(databasePath));
    world.seedThread(other);world.close();
    const life=openLivedNowStore(localWorldStateStorage(databasePath));
    try{
      const geo={
        locality:"Porto",country:"Portugal",countryCode:"PT",
        lat:41.1496,long:-8.6109,timeZone:"Europe/Lisbon",
        evidenceRef:"fixture:city-porto",
      };
      const city=life.resolvePlace({
        threadId:thread.threadId,name:"Porto",kind:"city",
        city:"Porto",country:"Portugal",geography:geo,
      });
      const library=life.resolvePlace({
        threadId:thread.threadId,name:"A local library",kind:"place",
        city:"Porto",country:"Portugal",
      });
      const cafe=life.resolvePlace({
        threadId:thread.threadId,name:"A neighborhood café",kind:"place",
        city:"Porto",country:"Portugal",
      });
      assert.equal(city.status,"located","Porto has no geography");
      assert.equal(library.status,"located","a local place lost its city's mapped context");
      assert.equal(library.place.lat,geo.lat,"place did not reuse city geography");
      assert.equal(library.place.parentRef,city.place.ref,
        "known neighborhood setting lost its World city");
      assert.notEqual(library.place.ref,cafe.place.ref,
        "two different places collapsed into the same venue");
      const sharedCity=life.resolvePlace({
        threadId:other.threadId,name:"Porto",kind:"city",
        city:"Porto",country:"Portugal",
      });
      assert.equal(sharedCity.place.ref,city.place.ref,
        "two Threads discovered different entities for the same city");
      assert.equal(meetingPresenceCompatible(
        {location:{kind:"place",placeRef:city.place.ref}},
        {location:{kind:"place",placeRef:sharedCity.place.ref}},
        {leftWorldPlaces:[city.place],rightWorldPlaces:[sharedCity.place]},
      ),false,"knowing the same city fabricated physical co-presence");
      assert.equal(life.getCurrentSituation(thread.threadId),null,
        "World knowledge created a false presence");
      assert.equal(life.listPlans(thread.threadId).length,0,
        "resolving a place created an unwanted Flight Plan");
    }finally{life.close();}
  });
});

function cognition(homeRef) {
  let invocation = null;
  return {
    invocation: () => invocation,
    adapter: {
      provider: "fixture",
      modelId: "fixture-lived-plan-v2",
      async invoke(input) {
        invocation = structuredClone(input);
        return {
          output: {
            result: {
              stops: [
                {
                  startAt: "2026-09-10T05:03:00Z",
                  endAt: "2026-09-10T05:30:00Z",
                  physicalPlaceRef: homeRef,
                  presenceMode: "mediated",
                  wakefulness:"awake",
                  mediatedContext: "Monterey Bay Aquarium live octopus feed",
                  activity: "Watch the octopus livestream closely and sketch the changes I notice.",
                  outwardActivity: "watching a livestream and sketching",
                  purpose: "I want to understand how octopuses change their appearance before I stop for the afternoon.",
                  travelFromPrevious: "",
                },
                {
                  startAt: "2026-09-10T05:35:00Z",
                  endAt: "2026-09-10T06:00:00Z",
                  physicalPlaceRef: homeRef,
                  presenceMode: "physical",
                  wakefulness:"awake",
                  mediatedContext: "",
                  activity: "Finish the sketch from memory and mark the details I want to look up later.",
                  outwardActivity: "sketching",
                  purpose: "I want to keep the parts of the observation that still seem interesting after the stream ends.",
                  travelFromPrevious: "",
                },
              ],
            },
            evidenceRefs: [],
            conflictingMotives: [],
            uncertainty: null,
          },
          provenance: {
            provider: "fixture",
            modelId: "fixture-lived-plan-v2",
            providerRequestId: "req_maya_personal_plan_001",
          },
        };
      },
    },
  };
}

function stop({ startAt, endAt, homeRef, mediatedContext, activity, purpose, companionRefs = [] }) {
  return {
    startAt,
    endAt,
    physicalPlaceRef: homeRef,
    mediatedContext,
    activity,
    purpose,
    companionRefs,
    travelFromPrevious: null,
  };
}

function personalPlanFixture({ threadId, sourceEvent, homeRef }) {
  const authoredAt = "2026-09-10T05:03:00Z";
  const horizonEnd = "2026-09-10T06:00:00Z";
  return {
    planId: livedPlanId({ threadId, kind: "personal", authoredAt }),
    kind: "personal",
    subjectThreadId: threadId,
    owner: { partyId: threadId, kind: "thread" },
    authoredAt,
    horizonStart: authoredAt,
    horizonEnd,
    stops: [stop({
      startAt: authoredAt,
      endAt: horizonEnd,
      homeRef,
      mediatedContext: "Monterey Bay Aquarium live octopus feed",
      activity: "Watch the octopus livestream closely and sketch the changes I notice.",
      purpose: "I want to understand how octopuses change their appearance before I stop for the afternoon.",
    })],
    sourceReferences: [sourceEvent, homeRef],
    cognition: {
      provider: "fixture",
      modelId: "fixture-lived-plan-v1",
      providerRequestId: "req_fixture_boundary",
    },
  };
}

function carePlan({ threadId, homeRef, parentRef, ownerId = "human_maya_mother" }) {
  const authoredAt = "2026-09-10T05:05:00Z";
  const horizonEnd = "2026-09-10T05:30:00Z";
  return {
    planId: livedPlanId({ threadId, kind: "care", authoredAt, ownerId }),
    kind: "care",
    subjectThreadId: threadId,
    owner: { partyId: ownerId, kind: "human_source" },
    authoredAt,
    horizonStart: authoredAt,
    horizonEnd,
    stops: [stop({
      startAt: authoredAt,
      endAt: horizonEnd,
      homeRef,
      mediatedContext: null,
      activity: "Put the tablet away and get ready to leave for the dental appointment.",
      purpose: "Keep the scheduled appointment and leave enough time for the household to get there.",
      companionRefs: ["human_maya_mother"],
    })],
    sourceReferences: [parentRef, homeRef],
    authority: {
      relationRef: parentRef,
      scope: "Same-day household care and appointment coordination.",
      constraint: "required",
    },
  };
}

function homeObservation(life, {
  mediatedContext = "Monterey Bay Aquarium live octopus feed",
  activity = "Watch the octopus livestream closely and sketch the changes I notice.",
  reason = "World observation shows Maya is still absorbed in the octopus stream.",
  participantRefs = [],
} = {}) {
  return {
    phase: "at_place",
    location: { kind: "place", placeRef: life.homeRef },
    mediatedContext,
    activity,
    reason,
    participantRefs,
    evidenceRefs: [life.sourceEvent],
  };
}

test("A1/A2: Thread cognition forms personal will; care can govern without fabricating observed life", async () =>
  withDatabase(async (databasePath) => {
    const life = seedLife(databasePath);
    const witnesses = new DatabaseSync(databasePath, { enableForeignKeyConstraints:true });
    try {
      assert.deepEqual(resolveSituatedReference(witnesses,life.thread.threadId,life.homeRef),
        {kind:"place_episode_revision",reference:life.homeRef},
        "grounded place evidence became unavailable to World life");
      assert.deepEqual(resolveSituatedReference(witnesses,life.thread.threadId,life.parentRef),
        {kind:"life_relation_revision",reference:life.parentRef},
        "grounded relationship evidence became unavailable");
      assert.equal(resolveSituatedReference(witnesses,"thr_unrelated_thread",life.homeRef),null,
        "a Thread could claim someone else's place evidence");
    } finally { witnesses.close(); }
    const context = developmentalContextForThread(life.thread, "2026-09-10T05:03:00Z");
    assert.equal(context.ageYears, 10);
    assert.equal(context.birthDate, "2016-02-08");
    assert.match(context.selfDescription, /curious about animals/);
    assert.deepEqual(context.feelings, ["absorbed and curious"]);

    const storage = localWorldStateStorage(databasePath);
    const worldStore = openWorldStore(storage);
    const identityStore = openIdentityStore(storage);
    const semanticStateStore = openSemanticStateStore(storage);
    const memoryStore = openAutobiographicalMemoryStore(storage);
    const situatedLifeStore = openSituatedLifeStore(storage);
    const planner = cognition(life.homeRef);
    const formed = await formPersonalLivedPlan({
      threadId: life.thread.threadId,
      authoredAt: "2026-09-10T05:03:00Z",
      horizonEnd: "2026-09-10T06:00:00Z",
      availablePlaceRefs: [life.homeRef],
      sourceReferences: [life.sourceEvent],
      sourceStores:{
        worldStore,
        identityStore,
        semanticStateStore,
        memoryStore,
        situatedLifeStore,
        livedNowStore:openLivedNowStore(storage),
      },
      modelAdapter: planner.adapter,
    });
    assert.equal(planner.invocation().input.concern.kind, "lived_planning");
    assert.equal(planner.invocation().input.concern.externalContext.horizon.endAt, "2026-09-10T06:00:00Z");
    assert.deepEqual(planner.invocation().input.thread.currentState.unresolvedIntentions, [
      "Finish watching the octopus feed and sketch what I notice.",
    ]);
    situatedLifeStore.close();
    memoryStore.close();
    semanticStateStore.close();
    identityStore.close();
    worldStore.close();
    assert.equal(formed.owner.partyId, life.thread.threadId);
    assert.equal(formed.cognition.modelId, "fixture-lived-plan-v2");
    assert.equal(formed.stops.length, 2);
    assert.equal(formed.stops[0].mediatedContext, "Monterey Bay Aquarium live octopus feed");
    assert.match(formed.stops[1].activity, /Finish the sketch/);

    let lived = openLivedNowStore(localWorldStateStorage(databasePath));
    const personal = lived.recordPlan(formed);
    const first = lived.enactCurrentSituation({
      threadId: life.thread.threadId,
      situationId: livedSituationId({ threadId: life.thread.threadId, step: "before-care" }),
      establishedAt: "2026-09-10T05:04:00Z",
      observation: homeObservation(life),
    });
    assert.equal(first.resolution.kind, "personal_plan");
    assert.equal(first.resolution.conflict, false);
    assert.equal(first.resolution.observedDivergence, false);
    const observedAsleep=resolveCurrentSituation({
      situationId:"sit_observed_sleep_against_waking_plan",
      establishedAt:"2026-09-10T05:04:00Z",
      personalPlan:personal,
      carePlan:null,
      observation:{...homeObservation(life),wakefulness:"asleep"},
    });
    assert.equal(observedAsleep.resolution.observedDivergence,true,
      "explicitly observed sleep must contradict an awake plan");
    assert.equal(observedAsleep.wakefulness,"asleep",
      "observed sleep must remain World truth");
    assert.equal(first.resolution.governingPlanRef, personal.planId);
    assert.equal(first.phase, "at_place");
    assert.deepEqual(first.location, { kind: "place", placeRef: life.homeRef });
    assert.equal(first.mediatedContext, "Monterey Bay Aquarium live octopus feed");
    assert.deepEqual(first.evidenceRefs, [life.sourceEvent]);
    assert.deepEqual(first.sourcePlanRefs, [personal.planId]);
    lived.close();
    const society=readPublicSociety(localWorldStateStorage(databasePath),
      {threadIds:[life.thread.threadId],now:"2026-09-10T05:05:00Z"});
    assert.equal(society.presents[0]?.present.situationId,first.situationId,
      "the public society did not show where a living Thread is now");
    assert.equal(JSON.stringify(society).includes("Home in Haifa"),false,"the public society named a private home");
    const disclosures=openInformationDisclosureStore(localWorldStateStorage(databasePath));
    try{
      disclosures.record({aboutThreadId:life.thread.threadId,itemKind:"whereabouts.now",audience:"public",
        extent:"none",form:"transparent",channel:"registry",decidedBy:life.thread.threadId,
        occurredAt:"2026-09-10T05:04:30Z",reason:"I would rather people not know where I am."});
    }finally{disclosures.close();}
    const withheld=readPublicSociety(localWorldStateStorage(databasePath),
      {threadIds:[life.thread.threadId],now:"2026-09-10T05:05:00Z"});
    assert.deepEqual(withheld.presents[0]?.present.location,{kind:"withheld"},
      "the public still saw where a Thread is after it told the registry to keep it private");

    lived = openLivedNowStore(localWorldStateStorage(databasePath));
    assert.deepEqual(lived.getCurrentSituation(life.thread.threadId), first);

    const care = lived.recordPlan(carePlan({
      threadId: life.thread.threadId,
      homeRef: life.homeRef,
      parentRef: life.parentRef,
    }));
    const second = lived.enactCurrentSituation({
      threadId: life.thread.threadId,
      situationId: livedSituationId({ threadId: life.thread.threadId, step: "care-conflict" }),
      establishedAt: "2026-09-10T05:06:00Z",
      observation: homeObservation(life),
    });

    assert.equal(second.resolution.kind, "care_constraint");
    assert.equal(second.resolution.conflict, true);
    assert.equal(second.resolution.observedDivergence, true);
    assert.equal(second.resolution.governingPlanRef, care.planId);
    assert.equal(second.resolution.constrainedPlanRef, personal.planId);
    assert.match(second.activity, /octopus livestream/);
    assert.equal(second.phase, "at_place");
    assert.deepEqual(second.location, { kind: "place", placeRef: life.homeRef });
    assert.equal(second.mediatedContext, "Monterey Bay Aquarium live octopus feed");
    assert.deepEqual(second.sourcePlanRefs, [personal.planId, care.planId]);
    assert.deepEqual(lived.latestPlan(life.thread.threadId, "personal", { at: second.establishedAt }), personal);
    assert.deepEqual(
      lived.getPreviousSituation(life.thread.threadId, second.establishedAt),
      first,
      "later lived cognition should be able to recover the immediately preceding World observation",
    );
    assert.deepEqual(
      lived.listCurrentSituations({ at:second.establishedAt }),
      [second],
      "World should expose one latest current situation per Thread for scene discovery",
    );
    assert.deepEqual(
      lived.listRecentCurrentSituations({
        at:second.establishedAt,since:"2026-09-10T05:05:00Z",limit:2,
      }),
      [second],
      "bounded World noticeability read lost the latest enacted situation",
    );
    assert.deepEqual(
      lived.listRecentCurrentSituations({
        at:second.establishedAt,since:"2026-09-10T05:07:00Z",limit:2,
      }),
      [],
      "World noticeability must not infer presence from a stale situation",
    );
    assert.deepEqual(
      lived.listRecentCurrentSituations({
        at:"2026-09-10T05:05:00Z",since:"2026-09-10T05:03:00Z",limit:2,
      }),
      [first],
      "delayed World observation lost the earlier enacted situation",
    );
    assert.deepEqual(
      lived.listRecentCurrentSituations({
        at:"2026-09-10T05:05:00Z",since:"2026-09-10T05:04:01Z",limit:2,
      }),
      [],
      "delayed World observation invented presence outside its time window",
    );
    const locationSnapshot = lived.listCurrentLocationEvidence({ at:second.establishedAt });
    const mayaNow = locationSnapshot.find((entry) => entry.threadId === life.thread.threadId);
    assert.equal(mayaNow.currentSituation.situationId, second.situationId, "live map lost the current situation");
    assert.equal(mayaNow.lifeContinuity?.planHorizonEnd,personal.horizonEnd,
      "population lost Thread-authored plan coverage");
    assert.equal(mayaNow.lifeContinuity?.nextAutonomousBoundary,null,
      "World invented an autonomous wake for an unarmed life");
    const wakeAt="2026-09-10T05:07:00Z";
    lived.scheduleNextLivedBoundary({
      threadId:life.thread.threadId,situationId:second.situationId,dueAt:wakeAt,
    });
    const withWake=lived.listCurrentLocationEvidence({at:second.establishedAt})
      .find(entry=>entry.threadId===life.thread.threadId);
    assert.equal(withWake.lifeContinuity?.nextAutonomousBoundary?.dueAt,wakeAt,
      "population lost the Thread's durable next wake");
    assert.equal(mayaNow.placeEpisodes[0].place.locality, "Haifa", "live map lost current place evidence");
    assert.equal(mayaNow.privatePlace,null,"World invented an operator-attested location");
    lived.admitPrivatePlace({
      threadId:life.thread.threadId,placeRef:life.homeRef,
      specificPlace:"Home in Haifa",streetAddress:null,
      locality:"Haifa",country:"Israel",countryCode:"IL",
      lat:null,long:null,timeZone:"Asia/Jerusalem",
      evidenceRef:"operator_birth_city_default:"+life.thread.threadId,
      publicGranularity:"city",
    });
    const located=lived.listCurrentLocationEvidence({at:second.establishedAt})
      .find(entry=>entry.threadId===life.thread.threadId);
    assert.equal(located.privatePlace?.placeRef,life.homeRef,
      "admitted locality was not joined to enacted presence");
    assert.equal(located.privatePlace?.locality,"Haifa",
      "admitted locality was not available to the Thread directory");
    assert.equal(located.privatePlace?.streetAddress,null,
      "locality admission fabricated a residential address");
    const anchors=lived.listLocatedGenesisContexts([life.thread.threadId]);
    assert.equal(anchors.length,1,
      "indexed situated-place anchor lookup lost a previously attested locality");
    assert.equal(anchors[0].privatePlace.locality,"Haifa");
    assert.equal(anchors[0].placeEpisode.place.placeId,"place.il.haifa.home");
    assert.equal(lived.listLocatedGenesisContexts([]).length,0,
      "no target Threads should mean no additional World place queries");
    assert.match(personal.stops[0].activity, /octopus livestream/);
    assert.match(personal.stops[1].activity, /Finish the sketch/);
    lived.close();

    lived = openLivedNowStore(localWorldStateStorage(databasePath));
    assert.deepEqual(lived.getCurrentSituation(life.thread.threadId), second);
    assert.equal(lived.listPlans(life.thread.threadId).length, 2);
    lived.close();

    // The deployed operational reader trusts separately installed schema,
    // but must retain exactly the same current and past World.
    const managed={...localWorldStateStorage(databasePath),schemaReady:true};
    lived=openLivedNowStore(managed);
    assert.deepEqual(lived.getCurrentSituation(life.thread.threadId),second,
      "deployment-managed World lost the actual present");
    assert.deepEqual(lived.getPreviousSituation(life.thread.threadId,second.establishedAt),first,
      "deployment-managed World rewrote prior lived history");
    lived.close();
  }));

test("A1/A2 authority boundaries reject unauthored will, visitor-authored now, and unrelated caregiver authority", async () =>
  withDatabase(async (databasePath) => {
    const life = seedLife(databasePath);
    const lived = openLivedNowStore(localWorldStateStorage(databasePath));
    const personal = personalPlanFixture({
      threadId: life.thread.threadId,
      sourceEvent: life.sourceEvent,
      homeRef: life.homeRef,
    });
    const { cognition: ignored, ...withoutCognition } = personal;
    assert.throws(() => lived.recordPlan(withoutCognition), /requires Thread cognition provenance/);
    lived.recordPlan(personal);

    assert.throws(() => lived.enactCurrentSituation({
      threadId: life.thread.threadId,
      situationId: "sit_visitor_authored",
      establishedAt: "2026-09-10T05:04:00Z",
      observation: homeObservation(life),
      activity: "Do what the visitor asked.",
    }), /activity is not allowed/);

    assert.throws(() => lived.recordPlan(carePlan({
      threadId: life.thread.threadId,
      homeRef: life.homeRef,
      parentRef: life.parentRef,
      ownerId: "human_unrelated_visitor",
    })), LivedNowConflictError);

    const current = lived.enactCurrentSituation({
      threadId: life.thread.threadId,
      situationId: "sit_still_personal",
      establishedAt: "2026-09-10T05:04:30Z",
      observation: homeObservation(life),
    });
    assert.equal(current.resolution.kind, "personal_plan");
    assert.equal(current.resolution.conflict, false);
    assert.equal(current.resolution.observedDivergence, false);
    assert.match(current.activity, /octopus livestream/);
    lived.close();
  }));

test("a grounded World venue is a shared possibility, not an invented visit",async()=>
  withDatabase(async(databasePath)=>{
    const life=seedLife(databasePath);
    const lived=openLivedNowStore(localWorldStateStorage(databasePath));
    try{
      const place=lived.admitPublicPlace({
        venueIdentity:"fixture:haifa-library",
        displayName:"Example Haifa Library",
        streetAddress:"2 Example Street, Haifa",
        locality:"Haifa",country:"Israel",countryCode:"IL",
        lat:32.815,long:34.99,timeZone:"Asia/Jerusalem",
        evidenceRef:"fixture:independently-sourced-library",
        affordances:["Reading","Study"],
      });
      assert.equal(
        lived.getWorldPlace(life.thread.threadId,place.ref).physicalVenue.ref,
        place.physicalVenue.ref,
        "public place was not resolvable by the ordinary World authority",
      );
      assert.equal(lived.getCurrentSituation(life.thread.threadId),null,
        "admitting a venue manufactured a Thread visit");
      assert.equal(lived.listWorldPlaces(life.thread.threadId).some(item=>
        item.ref===place.ref),false,
        "a library was presented as an already-enacted Thread place");
    }finally{lived.close();}
  }));

test("plannedPositionAt does not ghost an earlier stop at horizonEnd and carePlan requires kind care", () =>
  withDatabase((databasePath) => {
    const life = seedLife(databasePath);
    const plan = personalPlanFixture({
      threadId: life.thread.threadId,
      sourceEvent: life.sourceEvent,
      homeRef: life.homeRef,
    });
    const earlyEndPlan = {
      ...plan,
      horizonEnd: "2026-09-10T07:00:00Z",
      stops: [{ ...plan.stops[0], endAt: "2026-09-10T06:00:00Z" }],
    };
    assert.equal(
      plannedPositionAt(earlyEndPlan, "2026-09-10T07:00:00Z"),
      null,
      "an ended stop reappeared at horizonEnd despite ending an hour earlier",
    );
    assert.throws(
      () => resolveCurrentSituation({
        situationId: "sit_invalid_care_kind",
        establishedAt: "2026-09-10T05:05:00Z",
        personalPlan: plan,
        carePlan: plan,
        observation: homeObservation(life),
      }),
      /carePlan must have kind care/,
    );
  }));
