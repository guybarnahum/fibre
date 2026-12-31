import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { openAutobiographicalMemoryStore } from "../src/autobiographical-memory-store.mjs";
import { createEncounterVisualization } from "../src/lived-encounter-visualization.mjs";
import { openLivedExperienceStore } from "../src/lived-experience-store.mjs";
import {
  AUTOBIOGRAPHICAL_MEMORY_FORMAT_V2,
  AUTOBIOGRAPHICAL_MEMORY_POLICY,
  autobiographicalMeaningPartId,
  autobiographicalMemoryId,
} from "../src/autobiographical-memory-domain.mjs";
import { openIdentityStore } from "../src/identity-store.mjs";
import { formPersonalLivedPlan, neverBeenHereFor } from "../src/lived-plan-cognition.mjs";
import {
  assertOpenAIStrictResponseSchema,projectOpenAIStructuredOutputSchema,
} from "#integrations/ai/reasoning/openai.mjs";
import { explorationInteroceptionForLivedContinuity } from "../src/lived-now-regulation.mjs";
import { openWorldStore } from "../src/persistence.mjs";
import { openSemanticStateStore } from "../src/semantic-state-store.mjs";
import { placeEpisodeId } from "../src/situated-life-domain.mjs";
import { placeEpisodeRevisionRef } from "../src/situated-life-evidence.mjs";
import { openSituatedLifeStore } from "../src/situated-life-store.mjs";
import { openLivedNowStore } from "../src/lived-now-store.mjs";
import { localWorldStateStorage } from "./support/world-state-storage-fixture.mjs";

const mina = JSON.parse(
  readFileSync(new URL("../../../fixtures/threads/mina.thread.json", import.meta.url), "utf8"),
);

async function withDatabase(run) {
  const directory = mkdtempSync(join(tmpdir(), "fibre-lived-planning-interior-"));
  const databasePath = join(directory, "world.sqlite");
  try {
    return await run(databasePath);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

function seedThread(worldStore, threadId, name, createdAt, runtimeBaselines = null) {
  const thread = structuredClone(mina);
  thread.threadId = threadId;
  thread.identity = {
    ...thread.identity,
    name,
    selfDescription: "I am still learning what kinds of ordinary surroundings help me do good work.",
  };
  if (runtimeBaselines !== null) thread.genome.runtimeBaselines = structuredClone(runtimeBaselines);
  thread.currentState = {
    needs: [],
    feelings: [],
    selfModel: "I am still learning what kinds of ordinary surroundings help me do good work.",
    unresolvedIntentions: [],
  };
  thread.relationshipRefs = [];
  thread.memoryRefs = [];
  thread.provenance = {
    createdAt,
    createdBy: "lived-planning-interior-test",
  };
  worldStore.seedThread(thread);
  return worldStore.listEvents(threadId)[0];
}

function recordMeaning(memoryStore, { threadId, event, rememberedMeaning, recordedAt }) {
  const subject = { originEventRef:event.eventId, slot:"ordinary-company-meaning" };
  const memoryId = autobiographicalMemoryId({
    threadId,
    originReference:subject.originEventRef,
    slot:subject.slot,
  });
  memoryStore.recordMemory({
    memoryId,
    revision:1,
    threadId,
    subject,
    subjectPeriod:{ startAt:event.occurredAt, endAt:event.occurredAt },
    eventRefs:[event.eventId],
    rememberedMeaning,
    asOf:recordedAt,
    confidence:0.9,
    uncertainty:[],
    salience:0.95,
    accessibility:"accessible",
    retentionState:"retained",
    authorship:{
      kind:"fibre_policy_derived",
      entityId:"fibre.world-kernel",
      policy:{ ...AUTOBIOGRAPHICAL_MEMORY_POLICY },
    },
    supportingEvidenceRefs:[],
    contradictingEvidenceRefs:[],
    visibility:"private",
    status:"current",
    recordedAt,
  });
  return memoryId;
}

function planningPlaceAuthority(records) {
  const byRef=new Map(records.map((record)=>[record.ref,record]));
  return {
    getWorldPlace(_threadId,reference,{ required=true }={}){
      const place=byRef.get(reference)??null;
      if(place!==null)return structuredClone(place);
      if(required)throw new TypeError(`missing planning place ${reference}`);
      return null;
    },
  };
}

function fixturePlanningModel() {
  let sharedExternalContext = null;
  return {
    provider:"fixture",
    modelId:"fixture-lived-planning",
    async invoke(call) {
      assert.doesNotThrow(()=>assertOpenAIStrictResponseSchema(
        projectOpenAIStructuredOutputSchema(call.responseSchema),
      ),"Flight Plan response is not strict-valid");
      const stopSchema=call.responseSchema.properties.result.properties.stops.items;
      assert.ok(stopSchema.required.includes("outwardActivity"),
        "Flight Plan must require observable activity");
      const external = call.input.concern.externalContext;
      if (sharedExternalContext === null) {
        sharedExternalContext = structuredClone(external);
      } else {
        assert.deepEqual(external, sharedExternalContext, "planning World conditions must stay equivalent");
      }

      const memory = call.input.developedSelfEvidence.find((item) => item.kind === "memory");
      assert.ok(memory, "persisted remembered meaning should reach planning");
      const welcomesCompany = /quiet company restored me/u.test(memory.text);
      return {
        output:{
          result:{
            stops:[{
              startAt:external.horizon.startAt,
              endAt:external.horizon.endAt,
              physicalPlaceRef:external.startingPlaceRef,
              presenceMode:"physical",
              wakefulness:"awake",
              mediatedContext:"",
              activity:welcomesCompany
                ? "Read and sketch while sharing the room quietly with other people."
                : "Read and sketch alone, keeping the room quiet and interruption-free.",
              purpose:welcomesCompany
                ? "Quiet company has helped me settle into focused work before."
                : "Background social presence has made focused work harder for me before.",
              outwardActivity:"reading",
              travelFromPrevious:"",
            }],
          },
          evidenceRefs:[memory.ref],
          conflictingMotives:[],
          uncertainty:null,
        },
        provenance:{
          provider:"fixture",
          modelId:"fixture-lived-planning",
          providerRequestId:call.clientRequestId,
          usage:{ inputTokens:160, outputTokens:55, totalTokens:215 },
        },
      };
    },
  };
}

function x4PlanningModel() {
  let sharedExternalContext=null;
  return {
    provider:"fixture",
    modelId:"fixture-x4-planning",
    async invoke(call) {
      const external=call.input.concern.externalContext;
      if(sharedExternalContext===null){
        sharedExternalContext=structuredClone(external);
      }else{
        assert.deepEqual(external,sharedExternalContext,"X4 planning World conditions changed");
      }
      const memory=call.input.developedSelfEvidence.find((item)=>item.kind==="memory")??null;
      const meaning=memory?.text??"";
      const enriching=/unfamiliar people can broaden my thinking/u.test(meaning);
      const aversive=/unstructured interruption made me protective of quiet/u.test(meaning);
      return {
        output:{
          result:{
            stops:[{
              startAt:external.horizon.startAt,
              endAt:external.horizon.endAt,
              physicalPlaceRef:enriching?"place_x4_library":"place_x4_home",
              presenceMode:"physical",
              wakefulness:"awake",
              mediatedContext:"",
              activity:enriching
                ?"Spend the afternoon at the library and leave room for an unfamiliar workshop or conversation."
                :aversive
                  ?"Work alone at home and protect a quiet uninterrupted afternoon."
                  :"Continue an ordinary quiet afternoon at home.",
              purpose:enriching
                ?"A retained experience made unfamiliar perspectives feel worth seeking again."
                :aversive
                  ?"A retained experience made unstructured social interruption feel costly."
                  :"Follow the ordinary day without reconstructing meaning from old history.",
              outwardActivity:"reading",
              travelFromPrevious:"",
            }],
          },
          evidenceRefs:memory===null?[]:[memory.ref],
          conflictingMotives:[],
          uncertainty:null,
        },
        provenance:{
          provider:"fixture",
          modelId:"fixture-x4-planning",
          providerRequestId:call.clientRequestId,
        },
      };
    },
  };
}

// What three Threads kept of one shared workshop, written as the World keeps it
// (an experience of the shared story, a private journal entry where it meant
// something, an autobiographical memory where it was retained), so planning is
// tested against durable records whatever cognition formed them (the retired
// per-encounter journal and memory jobs no longer run; consolidation does).
const X4_KEPT = Object.freeze({
  thr_x4_enriching: {
    journal: "I went in expecting another forgettable demonstration, but the unfamiliar method actually shook me out of my usual groove. I liked being surprised by someone else's way of seeing the problem.",
    memory: {
      rememberedContent: "I remember an unfamiliar workshop demonstration changing how I approached the problem.",
      rememberedMeaning: "Meeting unfamiliar people can broaden my thinking without taking over the whole day.",
      confidence: 0.9, salience: 0.85, uncertainty: [],
    },
  },
  thr_x4_aversive: {
    journal: "I felt patronized. Maybe they meant to be helpful, but I experienced the demonstration as someone intruding on work I was already handling perfectly well.",
    memory: {
      rememberedContent: "I remember feeling interrupted and talked down to during a workshop demonstration.",
      rememberedMeaning: "An unstructured interruption made me protective of quiet when I want to focus.",
      confidence: 0.9, salience: 0.85,
      uncertainty: ["I may have read more condescension into it than was objectively there."],
    },
  },
  thr_x4_forgotten: { journal: null, memory: null },
});

function x4Memory({ threadId, eventId, occurredAt, kept }) {
  const slot = "encounter-story";
  const memoryId = autobiographicalMemoryId({ threadId, originReference: eventId, slot });
  return {
    recordFormat: AUTOBIOGRAPHICAL_MEMORY_FORMAT_V2,
    memoryId, revision: 1, threadId,
    subject: { originEventRef: eventId, slot },
    subjectPeriod: { startAt: occurredAt, endAt: occurredAt },
    eventRefs: [eventId],
    rememberedContent: kept.rememberedContent,
    rememberedMeaning: kept.rememberedMeaning,
    meaningOutcome: "durable_meaning",
    meaningParts: [{ meaningPartId: autobiographicalMeaningPartId({ memoryId, ordinal: 1 }), meaning: kept.rememberedMeaning }],
    asOf: occurredAt,
    confidence: kept.confidence, uncertainty: kept.uncertainty, salience: kept.salience,
    accessibility: "accessible", retentionState: "retained",
    authorship: { kind: "fibre_policy_derived", entityId: "fibre.world-kernel", policy: { ...AUTOBIOGRAPHICAL_MEMORY_POLICY } },
    supportingEvidenceRefs: [eventId], contradictingEvidenceRefs: [],
    visibility: "private", status: "current", recordedAt: occurredAt,
  };
}

async function x4Afters({
  threads,
  experienceStore,
  memoryStore,
}) {
  const occurredAt="2026-09-21T15:00:00.000Z";
  const situationIds=Object.fromEntries(
    threads.map((thread)=>[thread.threadId,`sit_x4_${thread.threadId}`]),
  );
  const storyBeats=[
    {
      actorThreadId:null,
      kind:"occurrence",
      text:"At an open community workshop, a visiting attendee demonstrates an unfamiliar way to solve the same practical problem.",
    },
    {
      actorThreadId:null,
      kind:"occurrence",
      text:"The demonstration ends and the shared tables return to ordinary workshop activity.",
    },
  ];
  const story=experienceStore.recordEncounterStory({
    occurredAt,
    threadPresence:threads.map((thread)=>({
      threadId:thread.threadId,
      situationId:situationIds[thread.threadId],
    })),
    story:{ beats:storyBeats },
    visualization:createEncounterVisualization({
      occurredAt,
      story:{ beats:storyBeats },
      scene:"An open community workshop with shared tables.",
      sourceReferences:Object.values(situationIds),
      depictedThreadRefs:[],
    }),
  });

  const results={ story };
  for(const thread of threads){
    const threadId=thread.threadId;
    const kept=X4_KEPT[threadId];
    const experienceRecord=experienceStore.recordThreadExperience({
      threadId,encounterRef:story.encounterId,situationId:situationIds[threadId],occurredAt,experienceText:null,
    });
    const journalEntry=kept.journal===null?null:experienceStore.recordThreadExperienceJournalEntry({
      threadId,aboutExperienceRef:experienceRecord.experienceId,writtenAt:occurredAt,entryText:kept.journal,
    });
    const memory=kept.memory===null
      ?{ outcome:"not_remembered",memory:null }
      :{ outcome:"retained",memory:memoryStore.recordMemory(x4Memory({
        threadId,eventId:experienceRecord.experienceId,occurredAt,kept:kept.memory,
      })) };
    results[threadId]={ experienceRecord,journalEntry,memory };
  }
  return results;
}

test("X4 subjective aftermath bends later planning while forgotten history stays only history", async () =>
  withDatabase(async (databasePath) => {
    const storage=localWorldStateStorage(databasePath);
    const worldStore=openWorldStore(storage);
    const events=new Map();
    for(const threadId of [
      "thr_x4_enriching",
      "thr_x4_aversive",
      "thr_x4_forgotten",
    ]){
      events.set(threadId,seedThread(
        worldStore,
        threadId,
        "Mira Vale",
        "2026-09-20T08:00:00.000Z",
      ));
    }

    const identityStore=openIdentityStore(storage);
    const semanticStateStore=openSemanticStateStore(storage);
    const memoryStore=openAutobiographicalMemoryStore(storage);
    const situatedLifeStore=openSituatedLifeStore(storage);
    const experienceStore=openLivedExperienceStore(storage);

    const threads=[
      worldStore.getThread("thr_x4_enriching"),
      worldStore.getThread("thr_x4_aversive"),
      worldStore.getThread("thr_x4_forgotten"),
    ];
    const aftermath=await x4Afters({
      threads,
      experienceStore,
      memoryStore,
    });
    const enriching=aftermath.thr_x4_enriching;
    const aversive=aftermath.thr_x4_aversive;
    const forgotten=aftermath.thr_x4_forgotten;

    assert.equal(
      enriching.experienceRecord.encounterRef,
      aftermath.story.encounterId,
      "enriching experience lost shared objective story",
    );
    assert.equal(
      aversive.experienceRecord.encounterRef,
      aftermath.story.encounterId,
      "aversive experience lost shared objective story",
    );
    assert.equal(
      forgotten.experienceRecord.encounterRef,
      aftermath.story.encounterId,
      "forgotten experience lost shared objective story",
    );
    assert.ok(enriching.journalEntry,"meaningful enriching experience did not reach private journal");
    assert.ok(aversive.journalEntry,"meaningful aversive experience did not reach private journal");
    assert.equal(forgotten.journalEntry,null,"trivial experience was forced into the journal");
    assert.notEqual(
      enriching.journalEntry.entryText,
      aversive.journalEntry.entryText,
      "one objective story collapsed into one subjective journal truth",
    );
    assert.equal(
      JSON.stringify(aftermath.story.story).includes("patronized"),
      false,
      "objective story was contaminated by private interpretation",
    );
    assert.match(
      aversive.journalEntry.entryText,
      /patronized/u,
      "private journal could not disagree with objective history",
    );

    assert.equal(enriching.memory.outcome,"retained");
    assert.equal(aversive.memory.outcome,"retained");
    assert.equal(forgotten.memory.outcome,"not_remembered");
    assert.equal(forgotten.memory.memory,null,"not_remembered created autobiographical residue");
    assert.equal(
      experienceStore.listEncounterStories("thr_x4_forgotten").length,
      1,
      "forgotten exploration lost objective history",
    );

    const sourceStores={
      worldStore,
      identityStore,
      semanticStateStore,
      memoryStore,
      situatedLifeStore,
      livedNowStore:planningPlaceAuthority([
        { ref:"place_x4_home",placeKind:"residence",displayName:"Home" },
        { ref:"place_x4_library",placeKind:"library_or_learning",displayName:"Neighborhood library with public programs" },
      ]),
    };
    const plans={};
    const observedEvidence=new Map();
    const planningModel=x4PlanningModel();
    const base={
      authoredAt:"2026-09-22T13:00:00.000Z",
      horizonEnd:"2026-09-22T17:00:00.000Z",
      availablePlaceRefs:["place_x4_home","place_x4_library"],
      startingPlaceRef:null,
      sourceStores,
      modelAdapter:{
        ...planningModel,
        async invoke(call){
          observedEvidence.set(
            call.input.thread.threadId,
            structuredClone(call.input.developedSelfEvidence),
          );
          return planningModel.invoke(call);
        },
      },
    };

    for(const threadId of [
      "thr_x4_enriching",
      "thr_x4_aversive",
      "thr_x4_forgotten",
    ]){
      plans[threadId]=await formPersonalLivedPlan({
        ...base,
        threadId,
        sourceReferences:[events.get(threadId).eventId],
      });
    }

    assert.equal(
      plans.thr_x4_enriching.stops[0].physicalPlaceRef,
      "place_x4_library",
      "enriching lived meaning did not bend later exploration",
    );
    assert.equal(
      plans.thr_x4_aversive.stops[0].physicalPlaceRef,
      "place_x4_home",
      "aversive lived meaning did not protect later quiet",
    );
    assert.equal(
      plans.thr_x4_forgotten.stops[0].physicalPlaceRef,
      "place_x4_home",
      "forgotten history reconstructed exploratory meaning",
    );
    assert.notEqual(
      plans.thr_x4_enriching.stops[0].activity,
      plans.thr_x4_aversive.stops[0].activity,
      "different retained outcomes did not bend later life differently",
    );

    const enrichingEvidence=observedEvidence.get("thr_x4_enriching");
    const aversiveEvidence=observedEvidence.get("thr_x4_aversive");
    const forgottenEvidence=observedEvidence.get("thr_x4_forgotten");
    assert.equal(
      enrichingEvidence.some((item)=>item.ref===enriching.journalEntry.journalEntryId),
      false,
      "journal bypassed memory authority in later planning",
    );
    assert.equal(
      aversiveEvidence.some((item)=>item.ref===aversive.journalEntry.journalEntryId),
      false,
      "journal bypassed memory authority in later planning",
    );
    assert.equal(
      forgottenEvidence.some((item)=>item.kind==="memory"),
      false,
      "not_remembered history reached later planning as memory",
    );
    assert.equal(
      forgottenEvidence.some((item)=>
        item.ref===aftermath.story.encounterId
        || item.ref===forgotten.experienceRecord.experienceId),
      false,
      "World encounter history bypassed memory authority",
    );
    assert.equal(
      plans.thr_x4_forgotten.cognition.evidenceRefs.length,
      0,
      "forgotten encounter became private causal planning evidence",
    );

    experienceStore.close();
    situatedLifeStore.close();
    memoryStore.close();
    semanticStateStore.close();
    identityStore.close();
    worldStore.close();
  }));

test("personal Flight Plan admission keeps private cognition evidence separate from situated authority", async () =>
  withDatabase(async (databasePath) => {
    const storage = localWorldStateStorage(databasePath);
    const worldStore = openWorldStore(storage);
    const event = seedThread(
      worldStore,
      "thr_lived_plan_admission",
      "Cara Vale",
      "2026-09-20T08:00:00.000Z",
    );
    const identityStore = openIdentityStore(storage);
    const semanticStateStore = openSemanticStateStore(storage);
    const memoryStore = openAutobiographicalMemoryStore(storage);
    const situatedLifeStore = openSituatedLifeStore(storage);
    const livedNowStore = openLivedNowStore(storage);

    const memoryId = recordMeaning(memoryStore, {
      threadId:"thr_lived_plan_admission",
      event,
      rememberedMeaning:"After a long solitary stretch, quiet company restored me without disrupting my work.",
      recordedAt:"2026-09-21T12:00:00.000Z",
    });
    const place = situatedLifeStore.recordPlaceEpisode({
      episodeId:placeEpisodeId({ threadId:"thr_lived_plan_admission", place:"reading-room" }),
      revision:1,
      threadId:"thr_lived_plan_admission",
      episodeKind:"residence",
      place:{
        placeId:"place.test.reading-room",
        displayName:"Reading room",
        countryCode:"US",
        region:"Arizona",
        locality:"Tucson",
        precision:"locality",
      },
      startAt:"2026-09-20T08:00:00.000Z",
      endAt:null,
      sourceReferences:[event.eventId],
      visibility:"private",
      provenance:"thread_history",
      recordedAt:"2026-09-20T08:01:00.000Z",
    });
    const placeRef = placeEpisodeRevisionRef(place);

    const plan = await formPersonalLivedPlan({
      threadId:"thr_lived_plan_admission",
      authoredAt:"2026-09-22T09:00:00.000Z",
      horizonEnd:"2026-09-22T13:00:00.000Z",
      availablePlaceRefs:[placeRef],
      startingPlaceRef:placeRef,
      sourceReferences:[event.eventId],
      sourceStores:{
        worldStore,
        identityStore,
        semanticStateStore,
        memoryStore,
        situatedLifeStore,
        livedNowStore,
      },
      modelAdapter:fixturePlanningModel(),
    });

    const admitted = livedNowStore.recordPlan(plan);
    assert.equal(admitted.stops[0].outwardActivity,"reading",
      "Thread-authored outward activity did not survive plan admission");
    const invalidModel=fixturePlanningModel();
    await assert.rejects(()=>formPersonalLivedPlan({
      threadId:"thr_lived_plan_admission",
      authoredAt:"2026-09-22T09:00:00.000Z",
      horizonEnd:"2026-09-22T13:00:00.000Z",
      availablePlaceRefs:[placeRef],startingPlaceRef:placeRef,
      sourceReferences:[event.eventId],
      sourceStores:{worldStore,identityStore,semanticStateStore,
        memoryStore,situatedLifeStore,livedNowStore},
      modelAdapter:{...invalidModel,async invoke(call){
        const answer=await invalidModel.invoke(call);
        delete answer.output.result.stops[0].outwardActivity;
        return answer;
      }},
    }),/outwardActivity/u,"new plans must not omit outward activity");
    assert.deepEqual(
      admitted.sourceReferences.sort(),
      [event.eventId, placeRef].sort(),
      "World plan evidence should contain only situated/event authority",
    );
    assert.deepEqual(
      admitted.cognition.evidenceRefs,
      [memoryId],
      "private causal memory should remain inspectable in cognition provenance",
    );

    livedNowStore.close();
    situatedLifeStore.close();
    memoryStore.close();
    semanticStateStore.close();
    identityStore.close();
    worldStore.close();
  }));



test("Flight Planning receives actual local civil time for a non-UTC World", async () =>
  withDatabase(async (databasePath) => {
    const storage = localWorldStateStorage(databasePath);
    const worldStore = openWorldStore(storage);
    const event = seedThread(
      worldStore,
      "thr_lived_plan_local_time",
      "Nino Vale",
      "2026-09-20T08:00:00.000Z",
      {
        circadianPhaseOffsetMinutes:90,
        sleepNeedMinutes:480,
        regulatorRestSensitivity:1.05,
      },
    );
    const identityStore = openIdentityStore(storage);
    const semanticStateStore = openSemanticStateStore(storage);
    const memoryStore = openAutobiographicalMemoryStore(storage);
    const situatedLifeStore = openSituatedLifeStore(storage);

    let observedLocalHorizon = null;
    let observedDailyRhythm = null;
    const modelAdapter = {
      async invoke(call) {
        const external = call.input.concern.externalContext;
        observedLocalHorizon = structuredClone(external.localHorizon);
        observedDailyRhythm = structuredClone(external.dailyRhythm);
        return {
          output:{
            result:{
              stops:[{
                startAt:external.horizon.startAt,
                endAt:external.horizon.endAt,
                physicalPlaceRef:external.startingPlaceRef,
                presenceMode:"physical",
                wakefulness:"awake",
                mediatedContext:"",
                activity:"Continue the ordinary day from the current place.",
                purpose:"Follow the life already underway.",
                outwardActivity:"reading",
                travelFromPrevious:"",
              }],
            },
            evidenceRefs:[],
            conflictingMotives:[],
            uncertainty:null,
          },
          provenance:{
            provider:"fixture",
            modelId:"fixture-local-civil-time",
            providerRequestId:call.clientRequestId,
          },
        };
      },
    };

    await formPersonalLivedPlan({
      threadId:"thr_lived_plan_local_time",
      authoredAt:"2026-09-23T04:30:00.000Z",
      horizonEnd:"2026-09-23T16:30:00.000Z",
      availablePlaceRefs:["place_current"],
      startingPlaceRef:"place_current",
      sourceReferences:[event.eventId],
      sourceStores:{
        worldStore,
        identityStore,
        semanticStateStore,
        memoryStore,
        situatedLifeStore,
        livedNowStore:planningPlaceAuthority([{
          ref:"place_current",
          placeKind:"library_or_learning",
          displayName:"Current place",
        }]),
      },
      modelAdapter,
      worldTimeZone:"Asia/Tbilisi",
    });

    assert.deepEqual(observedLocalHorizon, {
      timeZone:"Asia/Tbilisi",
      start:{ date:"2026-09-23", time:"08:30", weekday:"Wednesday" },
      end:{ date:"2026-09-23", time:"20:30", weekday:"Wednesday" },
    }, "planning should see the World's local civil horizon rather than the UTC clock");
    assert.equal(observedDailyRhythm.sleepNeedHours, 8, "inherited sleep need should reach planning");
    assert.equal(observedDailyRhythm.flexibility, "soft", "rhythm should remain a tendency, not a schedule");
    assert.equal(
      "circadianPhaseOffsetMinutes" in observedDailyRhythm
        || "regulatorRestSensitivity" in observedDailyRhythm,
      false,
      "planning should receive a derived rhythm cue rather than raw genome baselines",
    );

    situatedLifeStore.close();
    memoryStore.close();
    semanticStateStore.close();
    identityStore.close();
    worldStore.close();
  }));


test("X1 grounded exploration reaches the existing planning mind without becoming World authority", async () =>
  withDatabase(async (databasePath) => {
    const storage = localWorldStateStorage(databasePath);
    const worldStore = openWorldStore(storage);
    const event = seedThread(
      worldStore,
      "thr_x1_exploration",
      "Mira Vale",
      "2026-09-20T08:00:00.000Z",
    );
    const thread = worldStore.getThread("thr_x1_exploration");
    const identityStore = openIdentityStore(storage);
    const semanticStateStore = openSemanticStateStore(storage);
    const memoryStore = openAutobiographicalMemoryStore(storage);
    const situatedLifeStore = openSituatedLifeStore(storage);
    const sourceStores = {
      worldStore,
      identityStore,
      semanticStateStore,
      memoryStore,
      situatedLifeStore,
      livedNowStore:planningPlaceAuthority([
        { ref:"place_x1_home",placeKind:"residence",displayName:"Home" },
        { ref:"place_x1_library",placeKind:"library_or_learning",displayName:"Neighborhood library" },
      ]),
    };
    const previousSituation = {
      situationId:"sit_x1_same_1",
      threadId:thread.threadId,
      establishedAt:"2026-09-22T08:00:00.000Z",
      phase:"at_place",
      location:{ kind:"place", placeRef:"place_x1_home" },
      mediatedContext:null,
      activity:"Reading technical notes at home.",
      participantRefs:[],
    };
    const currentSituation = {
      ...previousSituation,
      situationId:"sit_x1_same_2",
      establishedAt:"2026-09-22T08:30:00.000Z",
    };
    const interoception = explorationInteroceptionForLivedContinuity({
      thread,
      previousSituation,
      currentSituation,
    });
    assert.ok(interoception, "sustained sameness did not produce planning interoception");

    const calls = [];
    const modelAdapter = {
      provider:"fixture",
      modelId:"fixture-x1-planning",
      async invoke(call) {
        calls.push(structuredClone(call));
        const external = call.input.concern.externalContext;
        const exploring = external.interoception?.drives.some((drive) =>
          drive.family === "exploration" && drive.pressure > 0) ?? false;
        return {
          output:{
            result:{
              stops:[{
                startAt:external.horizon.startAt,
                endAt:external.horizon.endAt,
                physicalPlaceRef:exploring ? "place_x1_library" : "place_x1_home",
                presenceMode:"physical",
                wakefulness:"awake",
                mediatedContext:"",
                activity:exploring
                  ? "Spend the afternoon somewhere different and browse unfamiliar material."
                  : "Keep reading technical notes at home.",
                purpose:exploring
                  ? "I want some variety and a chance to run into ideas outside this morning's groove."
                  : "I want to keep following the work already in front of me.",
                outwardActivity:"reading",
                travelFromPrevious:"",
              }],
            },
            evidenceRefs:[],
            conflictingMotives:[],
            uncertainty:null,
          },
          provenance:{
            provider:"fixture",
            modelId:"fixture-x1-planning",
            providerRequestId:call.clientRequestId,
          },
        };
      },
    };
    const base = {
      threadId:thread.threadId,
      authoredAt:"2026-09-22T09:00:00.000Z",
      horizonEnd:"2026-09-22T13:00:00.000Z",
      availablePlaceRefs:["place_x1_home","place_x1_library"],
      sourceReferences:[event.eventId],
      sourceStores,
      modelAdapter,
    };

    const ordinary = await formPersonalLivedPlan({
      ...base,
      startingPlaceRef:null,
    });
    const exploratory = await formPersonalLivedPlan({
      ...base,
      startingPlaceRef:null,
      interoception,
    });

    assert.equal(calls.length, 2, "X1 added more than the existing planning call");
    assert.equal(
      calls[0].input.concern.externalContext.interoception,
      undefined,
      "ordinary planning invented exploration",
    );
    assert.deepEqual(
      calls[1].input.concern.externalContext.interoception,
      interoception,
      "grounded exploration did not reach planning",
    );
    assert.notEqual(
      ordinary.stops[0].physicalPlaceRef,
      exploratory.stops[0].physicalPlaceRef,
      "exploration did not bend planning",
    );
    assert.deepEqual(
      semanticStateStore.listCurrentState(thread.threadId),
      [],
      "X1 minted semantic state instead of reusing planning",
    );
    assert.equal(
      exploratory.sourceReferences.includes(previousSituation.situationId)
        || exploratory.sourceReferences.includes(currentSituation.situationId),
      false,
      "private exploration evidence became World plan authority",
    );
    assert.deepEqual(
      interoception.evidenceRefs.sort(),
      [previousSituation.situationId, currentSituation.situationId].sort(),
      "planning exploration lost its lived grounding",
    );
    assert.deepEqual(exploratory.cognition.decisionContext.interoception,interoception,
      "a meaningful Body difference changed the plan but lost its decision-time witness");
    assert.equal(ordinary.cognition.decisionContext.interoception,null,
      "an unwitnessed Body drive was retroactively attributed to a choice");

    situatedLifeStore.close();
    memoryStore.close();
    semanticStateStore.close();
    identityStore.close();
    worldStore.close();
  }));


test("X2 planning place meaning comes from World/situated authority, not caller decoration", async () =>
  withDatabase(async (databasePath) => {
    const storage=localWorldStateStorage(databasePath);
    const worldStore=openWorldStore(storage);
    const event=seedThread(
      worldStore,
      "thr_x2_places",
      "Lina Vale",
      "2026-09-20T08:00:00.000Z",
    );
    const identityStore=openIdentityStore(storage);
    const semanticStateStore=openSemanticStateStore(storage);
    const memoryStore=openAutobiographicalMemoryStore(storage);
    const situatedLifeStore=openSituatedLifeStore(storage);
    const livedNowStore=openLivedNowStore(storage);

    const place=(label,episodeKind,displayName)=>{
      const record=situatedLifeStore.recordPlaceEpisode({
        episodeId:placeEpisodeId({ threadId:"thr_x2_places",label }),
        revision:1,
        threadId:"thr_x2_places",
        episodeKind,
        place:{
          placeId:`place.x2.${label}`,
          displayName,
          countryCode:"US",
          region:"Arizona",
          locality:"Tucson",
          precision:"locality",
        },
        startAt:"2026-09-20T08:00:00.000Z",
        endAt:null,
        sourceReferences:[event.eventId],
        visibility:"private",
        provenance:"thread_history",
        recordedAt:"2026-09-20T08:01:00.000Z",
      });
      return placeEpisodeRevisionRef(record);
    };
    const homeRef=place("home","residence","Home");
    const libraryRef=place("library","study","Neighborhood library");

    let observedPlaces=null;
    const modelAdapter={
      provider:"fixture",
      modelId:"fixture-x2-planning",
      async invoke(call){
        observedPlaces=structuredClone(call.input.concern.externalContext.availablePlaces);
        const library=observedPlaces.find((candidate)=>candidate.placeKind==="study");
        assert.ok(library,"planning lost admitted place meaning");
        return {
          output:{
            result:{
              stops:[{
                startAt:call.input.concern.externalContext.horizon.startAt,
                endAt:call.input.concern.externalContext.horizon.endAt,
                physicalPlaceRef:library.ref,
                presenceMode:"physical",
                wakefulness:"awake",
                mediatedContext:"",
                activity:"Read somewhere already known as a place of study.",
                purpose:"Use the real alternatives available in my world.",
                outwardActivity:"reading",
                travelFromPrevious:"",
              }],
            },
            evidenceRefs:[],
            conflictingMotives:[],
            uncertainty:null,
          },
          provenance:{
            provider:"fixture",
            modelId:"fixture-x2-planning",
            providerRequestId:call.clientRequestId,
          },
        };
      },
    };

    const plan=await formPersonalLivedPlan({
      threadId:"thr_x2_places",
      authoredAt:"2026-09-22T09:00:00.000Z",
      horizonEnd:"2026-09-22T13:00:00.000Z",
      availablePlaceRefs:[homeRef,libraryRef],
      // Deliberately ignored: callers no longer own place meaning.
      availablePlaces:[{
        ref:libraryRef,
        displayName:"Exclusive nightclub with guaranteed exciting strangers",
      }],
      sourceReferences:[event.eventId],
      sourceStores:{
        worldStore,
        identityStore,
        semanticStateStore,
        memoryStore,
        situatedLifeStore,
        livedNowStore,
      },
      modelAdapter,
    });

    assert.deepEqual(observedPlaces,[
      {
        ref:"p1",
        displayName:"Home",
        placeKind:"residence",
        location:{ countryCode:"US",region:"Arizona",locality:"Tucson" },
      },
      {
        ref:"p2",
        displayName:"Neighborhood library",
        placeKind:"study",
        location:{ countryCode:"US",region:"Arizona",locality:"Tucson" },
      },
    ],"planning place meaning did not come from authority");
    assert.equal(
      JSON.stringify(observedPlaces).includes("nightclub"),
      false,
      "caller decoration reached planning",
    );
    assert.equal(plan.stops[0].physicalPlaceRef,libraryRef);

    livedNowStore.close();
    situatedLifeStore.close();
    memoryStore.close();
    semanticStateStore.close();
    identityStore.close();
    worldStore.close();
  }));

test("dormant Flight Plan cognition cannot request a destination outside its historical World",async()=>withDatabase(async path=>{
  const storage=localWorldStateStorage(path);
  const worldStore=openWorldStore(storage);
  const threadId="thr_retrospective_world_context";
  const event=seedThread(worldStore,threadId,"Nino Vale","2026-09-20T08:00:00.000Z");
  const identityStore=openIdentityStore(storage);
  const semanticStateStore=openSemanticStateStore(storage);
  const memoryStore=openAutobiographicalMemoryStore(storage);
  const situatedLifeStore=openSituatedLifeStore(storage);
  const home="place_retrospective_home";
  const sourceStores={worldStore,identityStore,semanticStateStore,memoryStore,
    situatedLifeStore,livedNowStore:planningPlaceAuthority([
      {ref:home,displayName:"Known home",placeKind:"residence"},
    ])};
  const authoredAt="2026-10-19T08:00:00.000Z";
  const horizonEnd="2026-10-19T20:00:00.000Z";
  let observedSchema=null,observedContext=null;
  try{
    const plan=await formPersonalLivedPlan({
      threadId,authoredAt,horizonEnd,availablePlaceRefs:[home],
      startingPlaceRef:home,sourceReferences:[event.eventId],
      materializedAt:"2026-10-21T22:00:00.000Z",sourceStores,
      modelAdapter:{
        provider:"fixture",modelId:"fixture-historical-planning",
        async invoke(call){
          observedSchema=call.responseSchema;
          observedContext=call.input.concern.externalContext;
          return {output:{
            result:{stops:[{
              startAt:authoredAt,endAt:horizonEnd,
              // Simulate a fallible provider returning the exact offered
              // label in place of its canonical ref despite the schema.
              physicalPlaceRef:"Known home",presenceMode:"physical",
              mediatedContext:"",wakefulness:"awake",
              activity:"Read and think in a familiar place.",
              purpose:"Follow my existing interests without invented history.",
              outwardActivity:"reading",
              travelFromPrevious:"",
            }]},
            evidenceRefs:[],conflictingMotives:[],uncertainty:null,
          },provenance:{provider:"fixture",modelId:"fixture-historical-planning"}};
        },
      },
    });
    assert.deepEqual(
      observedSchema.properties.result.properties.stops.items.properties.physicalPlaceRef.enum,
      ["p1"],"historical planning permitted hallucinated World destinations");
    assert.equal(observedContext.retrospective,true,
      "historical cognition was not told that fresh discovery is unavailable");
    assert.equal(plan.stops[0].physicalPlaceRef,home,
      "a uniquely named offered place required an extra model call or was lost");
    assert.equal(plan.materialization.mode,"retrospective",
      "historical intent was recorded as forward planning");
  }finally{
    situatedLifeStore.close();memoryStore.close();semanticStateStore.close();
    identityStore.close();worldStore.close();
  }
}));

test("a known public place never yet been to is marked for the planning Body; home and visited places are not", () => {
  let publicReads = 0;
  const venues = { wpl_a:"venue_a", wpl_b:"venue_b" };
  const livedNowStore = {
    visitedPlaceKeys: () => new Set(["venue_a"]),
    getPublicPlace: (ref) => {
      publicReads += 1;
      return venues[ref] ? { physicalVenue:{ ref:venues[ref] } } : null;
    },
  };
  const neverBeen = neverBeenHereFor({ threadId:"thr_x", livedNowStore });
  assert.equal(neverBeen({ ref:"wpl_a" }), false);
  assert.equal(neverBeen({ ref:"wpl_b" }), true);
  assert.equal(neverBeen({ ref:"place.home" }), false);
  assert.equal(neverBeenHereFor({ threadId:"thr_x", livedNowStore:{} })({ ref:"wpl_b" }), false);

  // With the per-plan placeCache from resolvePlaces, marking performs 0 getPublicPlace reads.
  publicReads = 0;
  const placeCache = new Map([
    ["thr_x\0wpl_a", { ref:"wpl_a", place:{ placeKind:"public_venue", physicalVenue:{ ref:"venue_a" } } }],
    ["thr_x\0wpl_b", { ref:"wpl_b", place:{ placeKind:"public_venue", physicalVenue:{ ref:"venue_b" } } }],
    ["thr_x\0wpl_home", { ref:"wpl_home", place:{ placeKind:"place", physicalVenue:null } }],
    ["thr_x\0place.home", { ref:"place.home", place:null }],
  ]);
  const cachedNeverBeen = neverBeenHereFor({ threadId:"thr_x", livedNowStore, placeCache });
  assert.equal(cachedNeverBeen({ ref:"wpl_a" }), false);
  assert.equal(cachedNeverBeen({ ref:"wpl_b" }), true);
  assert.equal(cachedNeverBeen({ ref:"wpl_home" }), false);
  assert.equal(cachedNeverBeen({ ref:"place.home" }), false);
  assert.equal(publicReads, 0, "per-plan placeCache eliminates redundant getPublicPlace lookups");
});

test("Flight Plan uses a static doing schema, short p1..pN place keys mapped back to World refs, drops unoffered doing, and rejects unknown keys", async () => withDatabase(async (path) => {
  const storage = localWorldStateStorage(path);
  const worldStore = openWorldStore(storage);
  const threadId = "thr_plan_keys_and_schema";
  const event = seedThread(worldStore, threadId, "Selamawit Desta", "2026-10-01T06:00:00.000Z");
  const identityStore = openIdentityStore(storage);
  const semanticStateStore = openSemanticStateStore(storage);
  const memoryStore = openAutobiographicalMemoryStore(storage);
  const situatedLifeStore = openSituatedLifeStore(storage);
  const homeRef = "wpl_" + "a".repeat(64);
  const cafeRef = "wpl_" + "b".repeat(64);
  const yardRef = "wpl_" + "c".repeat(64);
  const bookPlaceRef = "wpl_" + "d".repeat(64);
  const placeCatalog = new Map([
    [homeRef, { ref:homeRef, displayName:"Home", placeKind:"place", scale:"dwelling", affordances:["Resting"] }],
    [cafeRef, { ref:cafeRef, displayName:"Corner Cafe", placeKind:"public_venue", affordances:["Drinking coffee", "Talking with regulars"] }],
    [yardRef, { ref:yardRef, displayName:"Home Yard", placeKind:"place", parentRef:homeRef, scale:"dwelling" }],
    [bookPlaceRef, { ref:bookPlaceRef, displayName:"Reading Room", placeKind:"public_venue", affordances:["Reading quietly"] }],
  ]);
  const livedNowStore = {
    getWorldPlace: (_tid, ref) => placeCatalog.get(ref) ?? null,
    getPrivatePlace: () => null,
    getPublicPlace: (ref) => {
      const p = placeCatalog.get(ref);
      return p?.placeKind === "public_venue" ? p : null;
    },
  };
  const sourceStores = { worldStore, identityStore, semanticStateStore, memoryStore, situatedLifeStore, livedNowStore };
  const authoredAt = "2026-10-02T07:00:00.000Z";
  const horizonEnd = "2026-10-02T15:00:00.000Z";
  const seenSchemas = [];
  let seenContext = null;

  try {
    const plan1 = await formPersonalLivedPlan({
      threadId,
      authoredAt,
      horizonEnd,
      startingPlaceRef:homeRef,
      availablePlaceRefs:[homeRef, cafeRef, yardRef, bookPlaceRef],
      cityGuidePlaces:[{
        ref:cafeRef,
        description:"A corner coffee house.",
        activities:["Drinking coffee", "Talking with regulars"],
        source:{ directory:"World-attested venue", url:"https://example.test/cafe" },
        lastRecommendedAt:"2026-10-01",
      }],
      agreedAppointments:[{
        appointmentRef:"appt_1",
        with:"Dawit Lemma",
        placeRef:cafeRef,
        placeName:"Corner Cafe",
        startsAt:"2026-10-02T10:00:00.000Z",
        proposedBy:"them",
      }],
      booksToContinue:[{
        title:"Short Stories",
        by:"Author",
        placeRef:bookPlaceRef,
        placeName:"Reading Room",
        lastReadAt:"2026-10-01T15:00:00.000Z",
      }],
      livelihood:{ now:"Serving at Corner Cafe.", placeRef:cafeRef, rhythm:"Mornings." },
      sourceReferences:[event.eventId],
      sourceStores,
      modelAdapter:{
        provider:"fixture",
        modelId:"fixture-plan-keys",
        async invoke(call) {
          seenSchemas.push(call.responseSchema);
          seenContext = call.input.concern.externalContext;
          return {
            output:{
              result:{
                stops:[
                  {
                    startAt:authoredAt,
                    endAt:"2026-10-02T09:00:00.000Z",
                    physicalPlaceRef:"p1",
                    newPlace:null,
                    presenceMode:"physical",
                    mediatedContext:"",
                    activity:"Have tea at home.",
                    outwardActivity:"having tea",
                    wakefulness:"awake",
                    purpose:"Start the morning.",
                    travelFromPrevious:"",
                    wayOfGoing:"",
                    doing:"Activity offered nowhere",
                  },
                  {
                    startAt:"2026-10-02T09:20:00.000Z",
                    endAt:horizonEnd,
                    physicalPlaceRef:"p2",
                    newPlace:null,
                    presenceMode:"physical",
                    mediatedContext:"",
                    activity:"Meet Dawit at Corner Cafe.",
                    outwardActivity:"drinking coffee",
                    wakefulness:"awake",
                    purpose:"Keep our agreement.",
                    travelFromPrevious:"Walk to Corner Cafe.",
                    wayOfGoing:"",
                    doing:"Drinking coffee",
                  },
                ],
              },
              evidenceRefs:[],
              conflictingMotives:[],
              uncertainty:null,
            },
            provenance:{ provider:"fixture", modelId:"fixture-plan-keys" },
          };
        },
      },
    });

    // No raw wpl_ hash reaches the Flight Plan prompt context.
    assert.equal(JSON.stringify(seenContext).includes("wpl_"), false,
      "raw World place hashes leaked into Flight Plan prompt");
    assert.equal(seenContext.startingPlaceRef, "p1");
    assert.deepEqual(seenContext.availablePlaces.map((p) => p.ref), ["p1", "p2", "p3", "p4"]);
    assert.equal(seenContext.availablePlaces[2].partOf, "your home", "partOf should preserve the parent place label");
    assert.equal(seenContext.cityGuide[0].placeRef, "p2");
    assert.equal(seenContext.agreedAppointments[0].placeRef, "p2");
    assert.equal(seenContext.booksToContinue[0].placeRef, "p4");
    assert.equal(seenContext.livelihood.placeRef, "p2");

    // Mapped back to real World refs before World persistence, unoffered doing dropped, offered doing kept.
    assert.deepEqual(plan1.stops.map((s) => s.physicalPlaceRef), [homeRef, cafeRef]);
    assert.equal(plan1.stops[0].doing, undefined, "unoffered doing should be dropped rather than failing the plan");
    assert.equal(plan1.stops[1].doing, "Drinking coffee");
    assert.deepEqual(plan1.cognition.decisionContext.offeredPlaceRefs, [homeRef, cafeRef, yardRef, bookPlaceRef]);
    assert.deepEqual(plan1.cognition.decisionContext.cityGuidePlaceRefs, [cafeRef]);

    // A second plan with completely different place activities gets the exact same static responseSchema.
    await formPersonalLivedPlan({
      threadId,
      authoredAt,
      horizonEnd,
      startingPlaceRef:bookPlaceRef,
      availablePlaceRefs:[bookPlaceRef],
      sourceReferences:[event.eventId],
      sourceStores,
      modelAdapter:{
        provider:"fixture",
        modelId:"fixture-plan-keys",
        async invoke(call) {
          seenSchemas.push(call.responseSchema);
          return {
            output:{
              result:{
                stops:[{
                  startAt:authoredAt,
                  endAt:horizonEnd,
                  physicalPlaceRef:"p1",
                  newPlace:null,
                  presenceMode:"physical",
                  mediatedContext:"",
                  activity:"Read quietly.",
                  outwardActivity:"reading",
                  wakefulness:"awake",
                  purpose:"Finish a chapter.",
                  travelFromPrevious:"",
                  wayOfGoing:"",
                  doing:null,
                }],
              },
              evidenceRefs:[],
              conflictingMotives:[],
              uncertainty:null,
            },
            provenance:{ provider:"fixture", modelId:"fixture-plan-keys" },
          };
        },
      },
    });
    assert.deepEqual(seenSchemas[0], seenSchemas[1],
      "forward Flight Plan responseSchema must stay static across different place activity sets");
    assert.deepEqual(
      seenSchemas[0].properties.result.properties.stops.items.properties.doing,
      { anyOf:[{ type:"string" }, { type:"null" }] },
      "doing schema must remain a static nullable string",
    );

    // An unknown short key ("p99") is rejected through the normal unknown-place path.
    await assert.rejects(
      () => formPersonalLivedPlan({
        threadId,
        authoredAt,
        horizonEnd,
        startingPlaceRef:homeRef,
        availablePlaceRefs:[homeRef, cafeRef],
        sourceReferences:[event.eventId],
        sourceStores,
        modelAdapter:{
          provider:"fixture",
          modelId:"fixture-plan-keys",
          async invoke() {
            return {
              output:{
                result:{
                  stops:[
                    {
                      startAt:authoredAt,
                      endAt:"2026-10-02T09:00:00.000Z",
                      physicalPlaceRef:"p1",
                      newPlace:null,
                      presenceMode:"physical",
                      mediatedContext:"",
                      activity:"Start at home.",
                      outwardActivity:"resting",
                      wakefulness:"awake",
                      purpose:"Wake up.",
                      travelFromPrevious:"",
                      wayOfGoing:"",
                      doing:null,
                    },
                    {
                      startAt:"2026-10-02T09:30:00.000Z",
                      endAt:horizonEnd,
                      physicalPlaceRef:"p99",
                      newPlace:null,
                      presenceMode:"physical",
                      mediatedContext:"",
                      activity:"Go somewhere unlisted.",
                      outwardActivity:"walking",
                      wakefulness:"awake",
                      purpose:"Explore.",
                      travelFromPrevious:"Walk.",
                      wayOfGoing:"",
                      doing:null,
                    },
                  ],
                },
                evidenceRefs:[],
                conflictingMotives:[],
                uncertainty:null,
              },
              provenance:{ provider:"fixture", modelId:"fixture-plan-keys" },
            };
          },
        },
      }),
      /place|resolution/iu,
      "an unknown short place key must be rejected just like an unknown place",
    );
  } finally {
    situatedLifeStore.close();
    memoryStore.close();
    semanticStateStore.close();
    identityStore.close();
    worldStore.close();
  }
}));
