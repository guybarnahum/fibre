import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";

import { createSqliteStateInfraDriver } from "#infra/providers/local/sqlite-state";
import { openAutobiographicalMemoryStore } from "../src/autobiographical-memory-store.mjs";
import { createExperienceConsolidationProcess } from "../src/lived-experience-consolidation.mjs";
import { createLiveEncounterRegistry } from "../src/live-encounter-registry.mjs";
import { createThreadJournalBook } from "../src/thread-journal-book.mjs";
import { openLivedExperienceStore } from "../src/lived-experience-store.mjs";
import { createEncounterVisualization } from "../src/lived-encounter-visualization.mjs";
import { openWorldStore } from "../src/persistence.mjs";
import { createSocialMeetingService } from "../src/lived-social-meeting.mjs";

const seed=JSON.parse(
  readFileSync(new URL("../../../fixtures/threads/mina.thread.json",import.meta.url),"utf8"),
);

function activeThread(){
  const thread=structuredClone(seed);
  thread.threadId="thr_n75_kaleo";
  thread.identity.name="Kaleo";
  thread.relationshipRefs=[];
  thread.memoryRefs=[];
  thread.provenance={
    createdAt:"2026-10-07T17:00:00.000Z",
    createdBy:"fibre.test",
    lastEventId:"evt_n75_seed",
  };
  return thread;
}

function story(experienceStore,{threadId,situationId,occurredAt,text,continuationOf=null}){
  const objective={
    storyVersion:"encounter-story-v0.1",
    ...(continuationOf===null?{}:{continuationOfEncounterRef:continuationOf}),
    beats:[
      {actorThreadId:null,kind:"utterance",text:`G: ${text}`},
      {actorThreadId:threadId,kind:"utterance",text:`Kaleo responds to ${text}`},
    ],
  };
  return experienceStore.recordEncounterStory({
    occurredAt,
    threadPresence:[{threadId,situationId}],
    story:objective,
    visualization:createEncounterVisualization({
      occurredAt,
      story:objective,
      scene:"Kaleo is eating breakfast while talking with G.",
      sourceReferences:[situationId,...(continuationOf===null?[]:[continuationOf])],
      depictedThreadRefs:[threadId],
    }),
  });
}

function experience(experienceStore,{threadId,situationId,occurredAt,encounterRef,text}){
  const attention=experienceStore.recordThreadEncounterAttention({
    threadId,
    encounterRef,
    situationId,
    occurredAt,
    outcome:"noticed",
    experienceText:text,
  });
  experienceStore.queueThreadExperienceConsolidation({
    experienceId:attention.experience.experienceId,
    queuedAt:occurredAt,
  });
  return attention.experience;
}

test("consolidation clusters nearby experience and forms memory at consolidation time",async()=>{
  const directory=mkdtempSync(join(tmpdir(),"fibre-n75-consolidation-"));
  const storage={
    infraDriver:createSqliteStateInfraDriver({scopes:{world:join(directory,"world.sqlite")}}),
    stateScopeId:"world",
  };
  const thread=activeThread();
  const world=openWorldStore(storage);
  const experienceStore=openLivedExperienceStore(storage);
  const memoryStore=openAutobiographicalMemoryStore(storage);
  const journalBook=createThreadJournalBook({storage,experienceStore});
  try{
    world.seedThread(thread);
    const situationId="sit_n75_breakfast";
    const firstStory=story(experienceStore,{
      threadId:thread.threadId,
      situationId,
      occurredAt:"2026-10-07T18:00:00.000Z",
      text:"I like drawing fish.",
    });
    const secondStory=story(experienceStore,{
      threadId:thread.threadId,
      situationId,
      occurredAt:"2026-10-07T18:02:00.000Z",
      text:"The act of drawing changes how I see.",
      continuationOf:firstStory.encounterId,
    });
    const laterStory=story(experienceStore,{
      threadId:thread.threadId,
      situationId,
      occurredAt:"2026-10-07T18:30:00.000Z",
      text:"I have to go.",
      continuationOf:secondStory.encounterId,
    });

    const first=experience(experienceStore,{
      threadId:thread.threadId,
      situationId,
      occurredAt:firstStory.occurredAt,
      encounterRef:firstStory.encounterId,
      text:"I was curious about why G draws fish.",
    });
    const second=experience(experienceStore,{
      threadId:thread.threadId,
      situationId,
      occurredAt:secondStory.occurredAt,
      encounterRef:secondStory.encounterId,
      text:"His distinction between fish and drawing made me reconsider what he meant.",
    });
    experience(experienceStore,{
      threadId:thread.threadId,
      situationId,
      occurredAt:laterStory.occurredAt,
      encounterRef:laterStory.encounterId,
      text:"The conversation ended naturally.",
    });

    const calls=[];
    let profileCalls=0;
    const decisions=[
      {
        journalEntry:"G's point about drawing stayed with me more than the fish themselves. I liked having to revise what I thought he meant.",
        afterthoughts:[
          {
            kind:"question",
            text:"Would drawing something myself change what I notice about it?",
          },
        ],
        memory:{
          outcome:"retained",
          rememberedContent:"I remember talking with G over breakfast about drawing fish, and realizing he cared more about how drawing changes attention than about fish themselves.",
          rememberedMeaning:"A conversation can become more interesting when I let a correction change the question instead of defending my first interpretation.",
          confidence:0.88,
          salience:0.7,
          uncertainty:[],
        },
      },
      {
        journalEntry:null,
        afterthoughts:[],
        memory:{
          outcome:"not_remembered",
          rememberedContent:null,
          rememberedMeaning:null,
          confidence:null,
          salience:null,
          uncertainty:[],
        },
      },
    ];
    const modelAdapter={
      async invoke(request){if(String(request?.clientRequestId).startsWith("livelihood-formation_"))return {output:{skills:[],situation:null}};
        if(request.clientRequestId.startsWith("journal-profile_")){
          profileCalls++;
          return {output:{
            title:"Kaleo's Notebook",
            presentationStyle:"notebook",
            aestheticNote:"Quiet, careful pages.",
          }};
        }
        if(request.clientRequestId.startsWith("interest-formation_"))return {output:{interests:[]}};
        if(request.clientRequestId.startsWith("memory-gist_"))return {output:{gists:[]}};
        calls.push(structuredClone(request.input));
        return {
          output:structuredClone(decisions[calls.length-1]),
          provenance:{provider:"fixture",modelId:"fixture-n75"},
        };
      },
    };
    const liveEncounterRegistry=createLiveEncounterRegistry();
    const publishedAfterthoughts=[];
    const unregisterAfterthought=liveEncounterRegistry.register(
      thread.threadId,
      (event)=>publishedAfterthoughts.push(structuredClone(event)),
    );
    const times=[
      "2026-10-07T19:00:00.000Z",
      "2026-10-07T19:00:01.000Z",
      "2026-10-07T19:00:02.000Z",
      "2026-10-07T19:00:03.000Z",
      "2026-10-07T19:00:04.000Z",
      "2026-10-07T19:00:05.000Z",
    ];
    let consolidationClock=Date.parse("2026-10-07T18:05:00.000Z");
    const process=createExperienceConsolidationProcess({
      worldReader:world,
      clock:()=>consolidationClock,
      livedNowStore:{
        getSituation(){
          return {
            situationId,
            threadId:thread.threadId,
            establishedAt:"2026-10-07T17:43:55.775Z",
            location:{kind:"place",placeRef:"place_home"},
            mediatedContext:null,
            activity:"eating breakfast and getting ready",
            evidenceRefs:[],
          };
        },
      },
      semanticStateStore:{listCurrentState:()=>[]},
      memoryStore,
      experienceStore,
      modelAdapter,
      journalBook,
      onAfterthoughts:(event)=>liveEncounterRegistry.publishAfterthoughts(event),
      now:()=>times.shift(),
      batchLimit:1,
      groupLimit:8,
      groupWindowMs:15*60*1000,
    });

    const early=await process.runOnce();
    assert.equal(early.attempted,0,"Early alarm consolidated before the shared window");
    assert.equal(early.nextDueAt,"2026-10-07T18:15:00.000Z",
      "First experience did not anchor its reflection deadline");
    assert.equal(early.hasPending,false,"Future reflection forced immediate retry");
    assert.equal(calls.length,0,"Early World alarm called reflective cognition");
    assert.equal(memoryStore.listCurrentMemories(thread.threadId).length,0,
      "Memory formed before the window closed");
    assert.equal(experienceStore.listUnclaimedExperienceConsolidationCandidates({limit:8}).length,3,
      "Delaying reflection dropped raw lived experiences");
    consolidationClock=Date.parse("2026-10-07T18:16:00.000Z");
    const firstRun=await process.runOnce();
    assert.equal(firstRun.completed,1,"first consolidation did not complete");
    assert.equal(firstRun.results[0].experienceCount,2,
      "nearby conversational experiences were not consolidated together");
    assert.equal(firstRun.hasPending,false,"Future cluster forced an immediate retry");
    assert.equal(firstRun.nextDueAt,"2026-10-07T18:45:00.000Z",
      "Later cluster lost its scheduled reflection deadline");
    assert.equal(calls.length,1,"one consolidation cluster used more than one cognition call");
    const book=await journalBook.read(thread.threadId);
    assert.equal(book?.profile.title,"Kaleo's Notebook",
      "first personal reflection did not create the Thread's chosen Journal");
    assert.ok(book.document.includes(decisions[0].journalEntry),
      "Journal failed to render its admitted private reflection");
    assert.equal(profileCalls,1,"Journal formation resampled the Thread's aesthetic");
    assert.deepEqual(firstRun.results[0].afterthoughts,[{
      kind:"question",
      text:"Would drawing something myself change what I notice about it?",
    }],"delayed consolidation lost its private afterthought");
    assert.equal(firstRun.results[0].afterthoughtDelivery.ok,true,
      "durable afterthought was not offered to the live encounter registry");
    assert.equal(firstRun.results[0].afterthoughtDelivery.result.activeEncounters,1,
      "active Thread encounter was not discovered for delayed thought");
    assert.deepEqual(
      publishedAfterthoughts[0]?.afterthoughts,
      firstRun.results[0].afterthoughts,
      "live afterthought publication drifted from the durable consolidation decision",
    );
    assert.deepEqual(
      calls[0].experiences.map((item)=>item.experienceId),
      [first.experienceId,second.experienceId],
      "consolidation cognition lost its bounded lived cluster",
    );

    const memories=memoryStore.listCurrentMemories(thread.threadId);
    assert.equal(memories.length,1,"retained consolidation did not form one memory");
    assert.deepEqual(memories[0].eventRefs,[first.experienceId,second.experienceId],
      "cluster memory did not cite all contributing experiences");
    assert.equal(memories[0].subjectPeriod.startAt,first.occurredAt,
      "memory subject did not begin at lived experience time");
    assert.equal(memories[0].subjectPeriod.endAt,second.occurredAt,
      "memory subject did not end at lived experience time");
    assert.equal(memories[0].recordedAt,"2026-10-07T19:00:02.000Z",
      "delayed memory did not use its durable formation time");

    consolidationClock=Date.parse("2026-10-07T18:46:00.000Z");
    const secondRun=await process.runOnce();
    assert.equal(secondRun.completed,1,"no-consequence consolidation did not complete");
    assert.equal(secondRun.hasPending,false,"consolidation frontier did not become quiescent");
    assert.equal(calls.length,2,"later cluster did not get exactly one cognition opportunity");
    assert.equal(profileCalls,1,"later experience unnecessarily reformed the Journal");
    assert.equal(memoryStore.listCurrentMemories(thread.threadId).length,1,
      "not_remembered cluster fabricated a memory");
    assert.equal(secondRun.results[0].afterthoughtDelivery.attempted,false,
      "empty delayed residue manufactured a live opportunity");
    unregisterAfterthought();

    const inspection=experienceStore.inspectThreadExperienceConsolidation(thread.threadId);
    assert.equal(inspection.queued.length,0,
      "completed consolidation left experience at the frontier");
    assert.equal(inspection.consolidations.length,2,
      "Observatory inspection lost a completed consolidation cluster");
    assert.equal(
      inspection.consolidations.every((item)=>item.decision!==null&&item.complete!==null),
      true,
      "Observatory inspection hid consolidation stages",
    );
    assert.equal(
      inspection.consolidations.some((item)=>item.journal!==null),
      true,
      "Observatory inspection lost delayed Journal authority",
    );
    assert.equal(
      inspection.consolidations.some((item)=>
        item.decision?.payload?.afterthoughts?.some((thought)=>thought.kind==="question")),
      true,
      "live opportunity consumed the durable delayed thought",
    );

    const idle=await process.runOnce();
    assert.equal(idle.attempted,0,"completed experience reentered consolidation");
    assert.equal(calls.length,2,"quiescent consolidation resampled cognition");
  }finally{
    journalBook.close();
    memoryStore.close();
    experienceStore.close();
    world.close();
    rmSync(directory,{recursive:true,force:true});
  }
});

test("a failed reflection waits, then resumes from its durable decision",async()=>{
  const directory=mkdtempSync(join(tmpdir(),"fibre-n75-retry-"));
  const storage={
    infraDriver:createSqliteStateInfraDriver({scopes:{world:join(directory,"world.sqlite")}}),
    stateScopeId:"world",
  };
  const thread=activeThread();
  thread.threadId="thr_n75_retry";
  const world=openWorldStore(storage);
  const experienceStore=openLivedExperienceStore(storage);
  const memoryStore=openAutobiographicalMemoryStore(storage);
  try{
    world.seedThread(thread);
    const situationId="sit_n75_retry";
    const encounter=story(experienceStore,{
      threadId:thread.threadId,
      situationId,
      occurredAt:"2026-10-07T18:00:00.000Z",
      text:"Something worth remembering.",
    });
    experience(experienceStore,{
      threadId:thread.threadId,
      situationId,
      occurredAt:encounter.occurredAt,
      encounterRef:encounter.encounterId,
      text:"This landed harder than I expected.",
    });

    let cognitionCalls=0;
    const modelAdapter={
      async invoke(request){if(String(request?.clientRequestId).startsWith("livelihood-formation_"))return {output:{skills:[],situation:null}};
        if(request.clientRequestId.startsWith("interest-formation_"))return {output:{interests:[]}};
        if(request.clientRequestId.startsWith("memory-gist_"))return {output:{gists:[]}};
        cognitionCalls+=1;
        return {
          output:{
            journalEntry:null,
            afterthoughts:[],
            memory:{
              outcome:"retained",
              rememberedContent:"I remember one conversation landing more strongly than I expected.",
              rememberedMeaning:null,
              confidence:0.8,
              salience:0.7,
              uncertainty:[],
            },
          },
          provenance:{provider:"fixture",modelId:"fixture-n75-retry"},
        };
      },
    };
    let failOnce=true;
    const attemptedRecordedAt=[];
    let clockMs=Date.parse("2026-10-07T19:00:00.000Z");
    const logged=[];
    const flakyMemoryStore={
      listCurrentMemories:(...args)=>memoryStore.listCurrentMemories(...args),
      memoryHistory:(...args)=>memoryStore.memoryHistory(...args),
      recordMemory(candidate){
        attemptedRecordedAt.push(candidate.recordedAt);
        if(failOnce){
          failOnce=false;
          throw new Error("simulated memory persistence interruption");
        }
        return memoryStore.recordMemory(candidate);
      },
    };
    const process=createExperienceConsolidationProcess({
      worldReader:world,
      livedNowStore:{
        getSituation(){
          return {
            situationId,
            threadId:thread.threadId,
            establishedAt:"2026-10-07T17:50:00.000Z",
            location:{kind:"place",placeRef:"place_home"},
            mediatedContext:null,
            activity:"talking over breakfast",
            evidenceRefs:[],
          };
        },
      },
      semanticStateStore:{listCurrentState:()=>[]},
      memoryStore:flakyMemoryStore,
      experienceStore,
      modelAdapter,
      now:(()=>{
        const times=[
          "2026-10-07T19:00:00.000Z",
          "2026-10-07T19:00:01.000Z",
          "2026-10-07T19:31:00.000Z",
          "2026-10-07T19:31:01.000Z",
        ];
        return ()=>times.shift();
      })(),
      clock:()=>clockMs,
      log:(line)=>logged.push(JSON.parse(line)),
      batchLimit:1,
    });

    const failed=await process.runOnce();
    assert.equal(failed.failed,1,"simulated persistence failure did not leave consolidation retryable");
    assert.equal(failed.nextDueAt,"2026-10-07T19:30:00.000Z","the failed reflection lost its retry deadline");
    assert.equal(failed.hasPending,false,"a failed reflection was retried at once");
    assert.deepEqual(logged.map((entry)=>[entry.event,entry.message]),
      [["experience-consolidation-failed","simulated memory persistence interruption"]],
      "the failure and its reason were not logged");

    clockMs=Date.parse("2026-10-07T19:10:00.000Z");
    assert.equal((await process.runOnce()).attempted,0,"the reflection was attempted before its wait ended");
    clockMs=Date.parse("2026-10-07T19:31:00.000Z");
    assert.equal(cognitionCalls,1,"first consolidation did not form one decision");
    assert.notEqual(
      experienceStore.listPendingThreadExperienceConsolidations({limit:1}).length,
      0,
      "failed consolidation was incorrectly marked complete",
    );

    const retried=await process.runOnce();
    assert.equal(retried.completed,1,"retry did not finish consolidation");
    assert.equal(cognitionCalls,1,"retry resampled the Thread's consolidation decision");
    assert.deepEqual(
      attemptedRecordedAt,
      ["2026-10-07T19:00:01.000Z","2026-10-07T19:31:00.000Z"],
      "retry backdated memory materialization instead of preserving the decision and advancing formation time",
    );
    assert.equal(memoryStore.listCurrentMemories(thread.threadId).length,1,
      "retry did not materialize the retained memory");
    assert.equal(
      memoryStore.listCurrentMemories(thread.threadId)[0].recordedAt,
      "2026-10-07T19:31:00.000Z",
      "retried memory did not record when it actually became durable",
    );
  }finally{
    memoryStore.close();
    experienceStore.close();
    world.close();
    rmSync(directory,{recursive:true,force:true});
  }
});

test("queued experiences and interrupted consolidation recover without duplicating life",()=>{
  const directory=mkdtempSync(join(tmpdir(),"fibre-experience-frontier-"));
  const path=join(directory,"world.sqlite");
  const storage={
    infraDriver:createSqliteStateInfraDriver({scopes:{world:path}}),
    stateScopeId:"world",
  };
  let world,store;
  try{
    world=openWorldStore(storage);
    store=openLivedExperienceStore(storage);
    const author=activeThread();
    world.seedThread(author);
    const first=story(store,{
      threadId:author.threadId,situationId:"sit_frontier_a",
      occurredAt:"2026-10-07T18:00:00.000Z",text:"The first encounter.",
    });
    const later=story(store,{
      threadId:author.threadId,situationId:"sit_frontier_b",
      occurredAt:"2026-10-07T18:05:00.000Z",text:"A later encounter.",
    });
    const a=experience(store,{
      threadId:author.threadId,situationId:"sit_frontier_a",
      occurredAt:first.occurredAt,encounterRef:first.encounterId,
      text:"The first encounter mattered.",
    });
    const b=experience(store,{
      threadId:author.threadId,situationId:"sit_frontier_b",
      occurredAt:later.occurredAt,encounterRef:later.encounterId,
      text:"The later encounter also mattered.",
    });
    const claimed=store.createThreadExperienceConsolidation({
      threadId:author.threadId,experienceRefs:[a.experienceId],
      startedAt:"2026-10-07T19:00:00.000Z",
    });
    store.recordThreadExperienceConsolidationStage({
      consolidationId:claimed.consolidationId,stage:"decision",
      recordedAt:"2026-10-07T19:01:00.000Z",
      payload:{afterthoughts:[],memory:{outcome:"not_remembered"}},
    });
    store.close();world.close();store=null;world=null;
    // Simulate schema installation on a World with existing durable history.
    const db=new DatabaseSync(path);
    try{db.exec("DROP TABLE thread_experience_pending_work");}
    finally{db.close();}
    world=openWorldStore(storage);
    store=openLivedExperienceStore(storage);

    assert.deepEqual(store.listUnclaimedExperienceConsolidationCandidates({limit:8})
      .map(item=>item.experienceId),[b.experienceId],
      "unclaimed lived experience vanished on upgrade");
    assert.deepEqual(store.listPendingThreadExperienceConsolidations({limit:8})
      .map(item=>item.consolidationId),[claimed.consolidationId],
      "interrupted consolidation vanished on upgrade");

    store.recordThreadExperienceConsolidationStage({
      consolidationId:claimed.consolidationId,stage:"complete",
      recordedAt:"2026-10-07T19:02:00.000Z",payload:{outcome:"not_remembered"},
    });
    const next=store.createThreadExperienceConsolidation({
      threadId:author.threadId,experienceRefs:[b.experienceId],
      startedAt:"2026-10-07T19:03:00.000Z",
    });
    store.recordThreadExperienceConsolidationStage({
      consolidationId:next.consolidationId,stage:"decision",
      recordedAt:"2026-10-07T19:04:00.000Z",
      payload:{afterthoughts:[],memory:{outcome:"not_remembered"}},
    });
    store.recordThreadExperienceConsolidationStage({
      consolidationId:next.consolidationId,stage:"complete",
      recordedAt:"2026-10-07T19:05:00.000Z",payload:{outcome:"not_remembered"},
    });
    assert.equal(store.hasPendingExperienceConsolidation(),false,
      "completed experiences stayed on the work frontier");
    assert.equal(store.inspectThreadExperienceConsolidation(author.threadId)
      .consolidations.length,2,
      "quiescence discarded lived consolidation history");
  }finally{
    store?.close();world?.close();
    rmSync(directory,{recursive:true,force:true});
  }
});


test("retained lived Memory, not archived history, changes a later voluntary social act",async()=>{
  const occurredAt="2026-10-17T10:00:00.000Z";
  const rememberedAt="2026-10-17T11:00:00.000Z";
  const laterAt="2026-10-18T18:00:00.000Z";
  const memoryMeaning="I valued being welcomed into a quiet exchange at the café.";

  async function liveAfterConsolidation(retain){
    const directory=mkdtempSync(join(tmpdir(),"fibre-memory-consequence-"));
    const storage={
      infraDriver:createSqliteStateInfraDriver({
        scopes:{world:join(directory,"world.sqlite")},
      }),
      stateScopeId:"world",
    };
    const world=openWorldStore(storage);
    const experienceStore=openLivedExperienceStore(storage);
    const memoryStore=openAutobiographicalMemoryStore(storage);
    try{
      const observer=activeThread();
      observer.threadId="thr_memory_observer";
      observer.identity.name="Kaleo";
      observer.provenance.lastEventId="evt_memory_observer";
      const newcomer=activeThread();
      newcomer.threadId="thr_memory_newcomer";
      newcomer.identity.name="Nia";
      newcomer.provenance.lastEventId="evt_memory_newcomer";
      world.seedThread(observer);
      world.seedThread(newcomer);
      const encounter=experienceStore.recordEncounterStory({
        occurredAt,
        threadPresence:[
          {threadId:observer.threadId,situationId:"sit_memory_observer_arrival"},
          {threadId:newcomer.threadId,situationId:"sit_memory_newcomer_arrival"},
        ],
        story:{
          storyVersion:"encounter-story-v0.1",
          beats:[{
            actorThreadId:newcomer.threadId,kind:"action",
            text:"Nia arrives at the neighborhood café.",
          }],
        },
        visualization:createEncounterVisualization({
          occurredAt,
          story:{beats:[{actorThreadId:newcomer.threadId,kind:"action",
            text:"Nia arrives at the neighborhood café."}]},
          scene:"A shared neighborhood café.",
          sourceReferences:["venue_memory_cafe"],
          depictedThreadRefs:[],
        }),
      });
      const witnessed=experience(experienceStore,{
        threadId:observer.threadId,
        situationId:"sit_memory_observer_arrival",
        occurredAt,encounterRef:encounter.encounterId,
        text:"I felt unexpectedly comfortable as Nia arrived.",
      });
      const consolidation=createExperienceConsolidationProcess({
        worldReader:world,
        livedNowStore:{getSituation:()=>({
          situationId:"sit_memory_observer_arrival",
          threadId:observer.threadId,establishedAt:occurredAt,
          location:{kind:"place",placeRef:"wpl_memory_cafe"},
          activity:"Sitting quietly.",evidenceRefs:[],
        })},
        semanticStateStore:{listCurrentState:()=>[]},
        memoryStore,experienceStore,
        modelAdapter:{async invoke(request){const {input}=request;if(String(request?.clientRequestId).startsWith("livelihood-formation_"))return {output:{skills:[],situation:null}};
          assert.deepEqual(input.experiences.map(item=>item.experienceId),
            [witnessed.experienceId],"retention did not derive from lived Experience");
          return {output:{
            journalEntry:null,afterthoughts:[],
            memory:retain?{
              outcome:"retained",
              rememberedContent:"I remember Nia's arrival at the café.",
              rememberedMeaning:memoryMeaning,
              confidence:0.8,salience:0.8,uncertainty:[],
            }:{
              outcome:"not_remembered",
              rememberedContent:null,rememberedMeaning:null,
              confidence:null,salience:null,uncertainty:[],
            },
          },provenance:{provider:"fixture",modelId:"memory-consequence"}};
        }},
        now:()=>rememberedAt,
        batchLimit:1,
      });
      const formed=await consolidation.runOnce();
      assert.equal(formed.failed,0,
        formed.results[0]?.message??"consolidation failed");
      assert.equal(formed.completed,1,"lived experience was not consolidated");
      const admitted=memoryStore.listCurrentMemories(observer.threadId);
      assert.equal(admitted.length,retain?1:0,
        "memory retention did not govern durable recollection");
      if(retain){
        assert.deepEqual(admitted[0].eventRefs,[witnessed.experienceId],
          "remembered meaning lost its lived provenance");
        assert.equal(admitted[0].rememberedMeaning,memoryMeaning,
          "actual retained meaning was replaced");
      }

      const current=new Map([observer,newcomer].map(person=>[
        person.threadId,{
          threadId:person.threadId,
          situationId:`sit_next_day_${person.threadId}`,
          establishedAt:"2026-10-18T17:30:00.000Z",
          wakefulness:"awake",
          activity:"Visiting the café again.",
          location:{kind:"place",placeRef:"wpl_memory_cafe"},
          participantRefs:person.threadId===observer.threadId
            ?[newcomer.threadId]:[],
        },
      ]));
      const place={ref:"wpl_memory_cafe",displayName:"The neighborhood café",
        physicalVenue:{ref:"venue_memory_cafe",displayName:"The café"}};
      let decisions=0;
      const meeting=createSocialMeetingService({
        worldReader:world,
        livedNow:{ensure:async()=>{}},
        livedNowStore:{
          getCurrentSituation:id=>current.get(id)??null,
          getPreviousSituation:()=>null,
          listCurrentSituations:()=>[...current.values()],
          listWorldPlaces:()=>[place],
          getWorldPlace:()=>place,
          latestPlan:()=>null,
        },
        identityStore:{getCurrentIdentityView:id=>({threadId:id,assertions:[]})},
        situatedLifeStore:{
          listCurrentLifeRelations:()=>[],
          listCurrentPlaceEpisodes:()=>[],
        },
        semanticStateStore:{listCurrentState:()=>[]},
        memoryStore,experienceStore,
        modelAdapter:{
          provider:"fixture",modelId:"social-fixture",configuration:{transport:"fixture"},
          async invoke(request){const {input}=request;if(String(request?.clientRequestId).startsWith("livelihood-formation_"))return {output:{skills:[],situation:null}};
            const kind=input?.concern?.kind;
            if(kind==="social_initiation"){
              decisions++;
              assert.deepEqual(input.concern.externalContext.recentPersonalExperiences,[],
                "yesterday's Experience was reopened as immediate awareness");
              assert.deepEqual(input.concern.externalContext.situatedPercept.recentEvents,[],
                "yesterday's World event was treated as present recollection");
              const references=input.developedSelfEvidence.filter(item=>item.kind==="memory");
              assert.equal(references.length,retain?1:0,
                "later judgment did not respect selective autobiographical retention");
              if(retain){
                assert.equal(references[0].text,memoryMeaning,
                  "the retained personal meaning did not reach private judgment");
              }
              const recall=references.length>0;
              return {output:{
                result:{
                  act:recall?"invite_conversation":"none",
                  introducesSelf:false,
                  expression:recall?"Would you like to talk for a moment?":null,
                  experienceText:recall?"I felt ready to approach.":null,
                  reason:recall?"The remembered encounter matters to me.":
                    "I do not feel like starting a conversation.",
                },
                evidenceRefs:recall?[references[0].ref]:[],
                conflictingMotives:[],uncertainty:null,
              },provenance:{provider:"fixture",modelId:"memory-choice"}};
            }
            if(kind==="social_response")return {output:{
              result:{decision:"decline",expression:"Not right now.",
                suggestedAt:null,reason:"I prefer quiet."},
              evidenceRefs:[],conflictingMotives:[],uncertainty:null,
            },provenance:{provider:"fixture",modelId:"memory-choice"}};
            throw new Error("unexpected social cognition");
          },
          async *streamExpression(){throw Error("declined invitation must not speak live");},
        },
      });
      const later=await meeting.meet({
        initiatorThreadId:observer.threadId,at:laterAt,
      });
      assert.equal(decisions,1,"later encounter did not reach social judgment");
      assert.equal(later.attempts[0]?.outcome,retain?"not_met":"not_initiated",
        "remembering did not change the later choice");
      const outward=experienceStore.listSocialInteractions(observer.threadId);
      assert.equal(outward.length,retain?1:0,
        "memory retention had no consequence for shared social history");
      return {decision:later.attempts[0].initiation.act,
        memoryId:admitted[0]?.memoryId??null,
        outward:outward.length};
    }finally{
      memoryStore.close();experienceStore.close();world.close();
      rmSync(directory,{recursive:true,force:true});
    }
  }

  const retained=await liveAfterConsolidation(true);
  const unretained=await liveAfterConsolidation(false);
  assert.deepEqual([retained.decision,unretained.decision],
    ["invite_conversation","none"],
    "one objective experience led to identical later choices despite different retention");
  assert.equal(retained.outward,1,"remembered encounter produced no social act");
  assert.equal(unretained.outward,0,"unremembered encounter became invented contact");
});

test("same-situation consolidation flushes at stay end or at 60 minutes, whichever comes first", async () => {
  const directory = mkdtempSync(join(tmpdir(), "fibre-stay-batch-"));
  const storage = {
    infraDriver: createSqliteStateInfraDriver({ scopes: { world: join(directory, "world.sqlite") } }),
    stateScopeId: "world",
  };
  const world = openWorldStore(storage);
  const memoryStore = openAutobiographicalMemoryStore(storage);
  const experienceStore = openLivedExperienceStore(storage);
  try {
    const threadA = { ...activeThread(), threadId: "thr_stay_batch_a", identity: { ...activeThread().identity, name: "Dawit Lemma" } };
    const threadB = { ...activeThread(), threadId: "thr_stay_batch_b", identity: { ...activeThread().identity, name: "Selamawit Desta" } };
    world.seedThread(threadA);
    world.seedThread(threadB);
    const t = (minute) => new Date(Date.parse("2026-10-18T08:00:00.000Z") + minute * 60_000).toISOString();

    const storyA1 = story(experienceStore, {
      threadId: threadA.threadId, situationId: "sit_a_stay1", occurredAt: t(0),
      text: "Morning sunlight crosses the table.",
    });
    const storyA2 = story(experienceStore, {
      threadId: threadA.threadId, situationId: "sit_a_stay1", occurredAt: t(25),
      text: "Someone sets down two fresh cups.",
    });
    const storyB1 = story(experienceStore, {
      threadId: threadB.threadId, situationId: "sit_b_stay1", occurredAt: t(5),
      text: "A neighbour waves across the street.",
    });

    const expA1 = experience(experienceStore, {
      threadId: threadA.threadId, situationId: "sit_a_stay1", occurredAt: t(0),
      encounterRef: storyA1.encounterId, text: "I settled in for the morning.",
    });
    const expA2 = experience(experienceStore, {
      threadId: threadA.threadId, situationId: "sit_a_stay1", occurredAt: t(25),
      encounterRef: storyA2.encounterId, text: "I smelled fresh coffee.",
    });
    const expB1 = experience(experienceStore, {
      threadId: threadB.threadId, situationId: "sit_b_stay1", occurredAt: t(5),
      encounterRef: storyB1.encounterId, text: "I waved back on my way through.",
    });

    const currentSituations = new Map([
      [threadA.threadId, { situationId: "sit_a_stay1", threadId: threadA.threadId, establishedAt: t(0), location: { kind: "place", placeRef: "wpl_a" }, activity: "Resting.", evidenceRefs: [] }],
      [threadB.threadId, { situationId: "sit_b_stay1", threadId: threadB.threadId, establishedAt: t(5), location: { kind: "place", placeRef: "wpl_b" }, activity: "Waiting.", evidenceRefs: [] }],
    ]);
    let clockMs = Date.parse(t(30));
    const batches = [];
    const process = createExperienceConsolidationProcess({
      worldReader: world,
      livedNowStore: {
        getSituation: (id) => ({
          situationId: id,
          threadId: id.startsWith("sit_a") ? threadA.threadId : threadB.threadId,
          establishedAt: t(0),
          location: { kind: "place", placeRef: id.startsWith("sit_a") ? "wpl_a" : "wpl_b" },
          activity: "At a place.",
          evidenceRefs: [],
        }),
        getCurrentSituation: (threadId) => currentSituations.get(threadId) ?? null,
      },
      semanticStateStore: { listCurrentState: () => [] },
      memoryStore,
      experienceStore,
      modelAdapter: {
        async invoke(request) {
          if (String(request?.clientRequestId).startsWith("livelihood-formation_")) {
            return { output: { skills: [], situation: null }, provenance: { provider: "fixture", modelId: "stay-batch" } };
          }
          batches.push({
            threadId: request.input.thread.threadId,
            experiences: request.input.experiences.map((item) => item.experienceId),
          });
          return {
            output: {
              journalEntry: null,
              afterthoughts: [],
              memory: {
                outcome: "not_remembered",
                rememberedContent: null,
                rememberedMeaning: null,
                confidence: null,
                salience: null,
                uncertainty: [],
              },
            },
            provenance: { provider: "fixture", modelId: "stay-batch" },
          };
        },
      },
      now: () => new Date(clockMs).toISOString(),
      clock: () => clockMs,
      batchLimit: 4,
    });

    // At +30 min, both stays are still open: neither should flush yet.
    const early = await process.runOnce();
    assert.equal(early.completed, 0, "open stays should wait up to 60 minutes before consolidating");
    assert.equal(early.nextDueAt, t(60), "nextDueAt should point to the 60-minute window");

    // Thread B leaves sit_b_stay1 at +35 min while Thread A is still in sit_a_stay1.
    // Thread B's ended stay must flush immediately without being blocked by Thread A's open stay.
    clockMs = Date.parse(t(35));
    currentSituations.set(threadB.threadId, {
      situationId: "sit_b_stay2", threadId: threadB.threadId, establishedAt: t(35),
      location: { kind: "place", placeRef: "wpl_b2" }, activity: "Walking on.", evidenceRefs: [],
    });
    const afterBEnded = await process.runOnce();
    assert.equal(afterBEnded.completed, 1, "ended stay must flush immediately even before 60 minutes");
    assert.deepEqual(batches, [{ threadId: threadB.threadId, experiences: [expB1.experienceId] }]);

    // At +60 min, Thread A is still in sit_a_stay1: both experiences flush together as one batch.
    clockMs = Date.parse(t(60));
    const atSixty = await process.runOnce();
    assert.equal(atSixty.completed, 1, "open stay must flush as one cluster at 60 minutes");
    assert.deepEqual(batches[1], {
      threadId: threadA.threadId,
      experiences: [expA1.experienceId, expA2.experienceId],
    });
  } finally {
    memoryStore.close();
    experienceStore.close();
    world.close();
    rmSync(directory, { recursive: true, force: true });
  }
});
