import {installedWorldStateStorage} from "./support/world-state-storage-fixture.mjs";
import assert from "node:assert/strict";
import { mkdtempSync,readFileSync,rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { openWorldStore } from "../src/persistence.mjs";
import { openLivedExperienceStore } from "../src/lived-experience-store.mjs";
import { localMoment } from "../src/appointments.mjs";
import { createWorldEnvironmentOpportunity,happeningOutcome,latelyShown,worldStayOpportunityDueAt,worldAmbientScene } from "../src/world-environment-opportunity.mjs";

const seed=JSON.parse(readFileSync(
  new URL("../../../fixtures/threads/mina.thread.json",import.meta.url),"utf8",
));
const AT="2026-10-08T17:24:00.000Z";
const DUE="2026-10-08T17:25:00.000Z";

test("World environment author sees observable activity but not private purpose",async()=>{
  const directory=mkdtempSync(join(tmpdir(),"fibre-world-arrival-"));
  const storage=installedWorldStateStorage(join(directory,"world.sqlite"));
  const threads=new Map();
  const situations=new Map();
  const world=openWorldStore(storage);
  for(const [i,situationId] of ["sit_arrival_a","sit_arrival_b"].entries()){
    const thread=structuredClone(seed);
    thread.threadId=`thr_world_arrival_${i}`;
    thread.provenance.lastEventId=`evt_world_arrival_${i}`;
    world.seedThread(thread);
    threads.set(thread.threadId,thread);
    situations.set(situationId,{
      threadId:thread.threadId,situationId,establishedAt:AT,
      location:{kind:"place",placeRef:i===0?"per:home_study:1":`wpl_home_study_${i}`},
      activity:"Privately plan an important reunion without expecting conversation.",
       ...(i===0?{outwardActivity:"reading"}:{}),
    });
  }
  world.close();
  const experience=openLivedExperienceStore(storage);
  try{
    const all=[...situations.values()];
    for(const situation of all){
      const first=experience.enqueueEnvironmentalOpportunity({
        threadId:situation.threadId,situationId:situation.situationId,dueAt:DUE,kind:"stay",
      });
      const second=experience.enqueueEnvironmentalOpportunity({
        threadId:situation.threadId,situationId:situation.situationId,dueAt:DUE,kind:"stay",
      });
      assert.equal(first.inserted,true,"the World lost an already earned ambient opportunity");
      assert.equal(second.inserted,false,"same situation earned duplicate opportunities");
    }
    const calls=[];
    const queued=[];
    const process=createWorldEnvironmentOpportunity({
      experienceStore:experience,
      livedNowStore:{
        getSituation:(id)=>structuredClone(situations.get(id)??null),
        getCurrentSituation:(id)=>structuredClone(
          all.find((item)=>item.threadId===id)??null,
        ),
        getWorldPlace:(_threadId,ref)=>ref.startsWith("per:")?null:({
          ref:"wpl_home",displayName:"Homework is done at a dining table or on a bed.",
        }),
        getPrivatePlace:(_threadId,ref)=>ref==="per:home_study:1"
          ?{specificPlace:"A reading nook beside a private home's window.",
            timeZone:"Africa/Addis_Ababa"}:null,
        listRecentCurrentSituations:()=>structuredClone(all),
      },
      worldReader:{getThread:(id)=>structuredClone(threads.get(id)??null)},
      semanticStateStore:{listCurrentState:()=>[]},
      memoryStore:{listCurrentMemories:()=>[]},
      onExperienceQueued:async(item)=>queued.push(item.experienceId),
      modelAdapter:{
        async invoke(request){
          calls.push(request.clientRequestId);
          if(request.clientRequestId.startsWith("world-initial-opportunity_")){
            assert.equal(request.input.initiatingSituation.physicalVenue,null,
              "home study incorrectly became a public venue");
            const expectedActivity=request.input.initiatingSituation.situationId==="sit_arrival_a"
              ?"reading":null;
            assert.equal(request.input.initiatingSituation.activity,expectedActivity,
              "World model used private activity instead of an observable fact");
            assert.ok(request.input.potentialObservers.every(item=>
              item.activity===expectedActivity),
              "World model used private candidate activity instead of an observable fact");
            assert.doesNotMatch(JSON.stringify(request.input),/important reunion|without expecting conversation/u,
              "another person's private plan entered World event cognition");
            if(request.input.initiatingSituation.situationId==="sit_arrival_a"){
              assert.equal(request.input.place.name,
                "A reading nook beside a private home's window.",
                "World considered a private life without its actual setting");
              assert.equal(request.input.localTime,localMoment(DUE,"Africa/Addis_Ababa"),
                "World considered a place without its own hour");
              assert.equal(request.input.potentialObservers.length,1,
                "private home incorrectly acquired a social observer");
            }
            const isFirst=request.input.initiatingSituation.situationId==="sit_arrival_a";
            return {output:{
              likelihood:isFirst?1:0,
              occurrenceText:"A gust rattles the nearby window.",
              potentialObserverThreadIds:[all[0].threadId],
              ambience:{texture:"A quiet room; traffic murmurs outside.",sound:"quiet",crowding:"few",light:"soft",warmth:"mild"},
            }};
          }
          if(request.clientRequestId.startsWith("encounter-attention_")){
            return {output:{
              outcome:"noticed",experienceText:"I hear the window rattle.",passedReason:null,
            },provenance:{provider:"fixture",modelId:"attention"}};
          }
          throw new Error("unexpected World cognition");
        },
      },
      now:()=>DUE,
    });

    const first=await process.runOnce();
    const second=await process.runOnce();
    assert.equal(first.failed+second.failed,0,
      "bounded World initial opportunity failed");
    assert.equal(first.results[0].outcome,"changed",
      "ordinary physical scene was unable to admit a perceptible change");
    assert.equal(second.results[0].outcome,"no_change",
      "World forced an event from an ordinary quiet scene");
    const story=experience.listEncounterStories(all[0].threadId);
    assert.equal(story.length,1,"one lived situation produced multiple World stories");
    assert.deepEqual(story[0].threadPresence,[{
      threadId:all[0].threadId,situationId:all[0].situationId,
    }],"private home setting invited an unrelated Thread");
    assert.equal(experience.getThreadEncounterAttention(
      all[0].threadId,story[0].encounterId,
    )?.outcome,"noticed","World occurrence did not become private attention");
    assert.equal(experience.listEncounterStories(all[1].threadId).length,0,
      "a no-change decision fabricated objective history");
    assert.equal(experience.listAmbience(all[1].threadId,{since:"2026-01-01T00:00:00.000Z",until:"2030-01-01T00:00:00.000Z"})[0]?.sound,
      "quiet","the place's ambience was lost when nothing happened");
    assert.equal(experience.nextEnvironmentalOpportunityAt(),null,
      "completed World opportunity left a polling wake");
    const noScene=experience.enqueueEnvironmentalOpportunity({
      threadId:all[0].threadId,situationId:"sit_e7_nonexistent",dueAt:DUE,kind:"stay",
    });
    assert.equal(noScene.inserted,true);
    const rejected=await process.runOnce();
    assert.equal(rejected.results[0].outcome,"not_observable",
      "an absent lived scene became a World event");
    await process.runOnce();
    assert.equal(calls.filter((id)=>id.startsWith("world-initial-opportunity_")).length,2,
      "World spent cognition on a missing scene or resampled settled history");
    assert.equal(queued.length,1,
      "only independently noticed Experience may enter selective consolidation");
  }finally{
    experience.close();rmSync(directory,{recursive:true,force:true});
  }
});


test("a scene has one sparse ambient consideration with independently perceiving visitors",async()=>{
  const directory=mkdtempSync(join(tmpdir(),"fibre-world-extended-stay-"));
  const storage=installedWorldStateStorage(join(directory,"world.sqlite"));
  const arrive="2026-10-08T10:00:00.000Z";
  const stayDue="2026-10-08T10:01:00.000Z";
  const people=["thr_world_stay_a","thr_world_stay_b"];
  const world=openWorldStore(storage);
  const threads=new Map(people.map((threadId)=> {
    const thread={...structuredClone(seed),threadId};
    thread.provenance.lastEventId=`evt_${threadId}`;
    world.seedThread(thread);
    return [threadId,thread];
  }));
  world.close();
  const first={
    threadId:people[0],situationId:"sit_long_stay_a",establishedAt:arrive,
    wakefulness:"awake",activity:"Reading near the café window.",
    location:{kind:"place",placeRef:"wpl_long_cafe"},
  };
  const second={
    threadId:people[1],situationId:"sit_cafe_arrival_b",
    establishedAt:"2026-10-08T10:00:45.000Z",
    activity:"Having a quiet coffee.",wakefulness:"awake",
    location:{kind:"place",placeRef:"wpl_long_cafe"},
  };
  const situations=new Map([first,second].map(item=>[item.situationId,item]));
  const store=openLivedExperienceStore(storage);
  try{
    assert.equal(worldStayOpportunityDueAt(first,"2026-10-08T13:00:00.000Z"),stayDue,
      "admitted long residence did not earn a later World occasion");
    assert.equal(worldStayOpportunityDueAt(first,"2026-10-08T10:00:30.000Z"),null,
      "a scene with no future observer time earned an ambient event");
    assert.equal(worldStayOpportunityDueAt({...first,wakefulness:"asleep"},
      "2026-10-08T13:00:00.000Z"),null,
      "known sleeping life earned a waking encounter opportunity");

    const scene=worldAmbientScene({
      situation:first,nextBoundaryAt:"2026-10-08T13:00:00.000Z",
      place:{physicalVenue:{ref:"venue_stay_cafe"}},
    });
    assert.equal(store.enqueueSceneAmbientOpportunity({
      ...scene,threadId:first.threadId,situationId:first.situationId,
    }).inserted,true,"occupied scene earned no ambient consideration");
    const sameScene=worldAmbientScene({
      situation:second,nextBoundaryAt:"2026-10-08T13:00:00.000Z",
      place:{physicalVenue:{ref:"venue_stay_cafe"}},
    });
    assert.equal(sameScene.sceneRef,scene.sceneRef,
      "two visitors did not share one physical World scene");
    assert.equal(store.enqueueSceneAmbientOpportunity({
      ...sameScene,threadId:second.threadId,situationId:second.situationId,
    }).inserted,false,"two visitors created duplicate ambient considerations");

    let at=stayDue;
    const invoked=[];
    const queued=[];
    let interruptWitness=true;
    const process=createWorldEnvironmentOpportunity({
      experienceStore:store,
      livedNowStore:{
        getSituation:id=>structuredClone(situations.get(id)??null),
        getCurrentSituation:id=>structuredClone(people[0]===id?first:second),
        listCurrentVenueSituations:()=>[structuredClone(first),structuredClone(second)],
        getWorldPlace:()=>({
          displayName:"The neighborhood café",
          physicalVenue:{ref:"venue_stay_cafe",displayName:"The neighborhood café",
            locality:"Tucson",country:"US"},
        }),
        listRecentCurrentSituations:()=>[structuredClone(second)],
      },
      worldReader:{getThread:id=>structuredClone(threads.get(id)??null)},
      semanticStateStore:{listCurrentState:()=>[]},
      memoryStore:{listCurrentMemories:()=>[]},
      modelAdapter:{
        async invoke(request){
          invoked.push(request.clientRequestId);
          if(request.clientRequestId.startsWith("world-initial-opportunity_")){
            const changed=true;
            assert.equal(request.input.initiatingSituation.situationId,first.situationId);
            assert.deepEqual(request.input.sinceAnyoneWasLastHere,{lastSeen:"no one has been seen here before",marks:[]},
              "the World was not told what is still to be found here (ADR-0051)");
            return {output:{
              likelihood:1,
              occurrenceText:"A sudden shower patters against the café windows.",
              potentialObserverThreadIds:people,
              ambience:{texture:"A quiet room; traffic murmurs outside.",sound:"quiet",crowding:"few",light:"soft",warmth:"mild"},
              leavesMark:"puddles by the café door",markLasts:"hours",
            }};
          }
          if(request.clientRequestId.startsWith("encounter-attention_")){
            const observed=request.input.thread.threadId;
            if(observed===people[1]&&interruptWitness){
              interruptWitness=false;
              throw new Error("temporary attention interruption");
            }
            return {output:observed===people[0]
              ?{outcome:"noticed",experienceText:"I hear the rain begin at the window.",passedReason:null}
              :{outcome:"not_noticed",experienceText:null,
                passedReason:"I was concentrating on my own task."},
              provenance:{provider:"fixture",modelId:"world-attention"}};
          }
          throw new Error("unexpected World cognition");
        },
      },
      onExperienceQueued:async(item)=>queued.push(item.experienceId),
      now:()=>at,
    });
     const interrupted=await process.runOnce();
    assert.equal(interrupted.failed,1,
      "interrupted witness should leave the event pending for exact replay");
    const recovered=await process.runOnce();
    assert.equal(recovered.failed,0,
      "pending World attention could not resume");
    const stories=store.listEncounterStories(first.threadId);
    assert.equal(stories.length,1,"long residence authored duplicate World occurrences");
    assert.deepEqual(stories[0].threadPresence.map(item=>item.threadId),people,
      "one World event did not preserve two independently present observers");
    assert.equal(store.getThreadEncounterAttention(people[0],stories[0].encounterId)?.outcome,
      "noticed","first person lost independently admitted experience");
    assert.equal(store.getThreadEncounterAttention(people[1],stories[0].encounterId)?.outcome,
      "not_noticed","second person was forced to notice the rain");
    assert.equal(store.getThreadEncounterAttention(people[1],stories[0].encounterId)?.experience,
      null,"a missed event became a private experience");
    const window={since:"2026-01-01T00:00:00.000Z",until:"2030-01-01T00:00:00.000Z"};
    assert.deepEqual(people.map(id=>store.listAmbience(id,window).length),[1,1],
      "a visitor present at a shared place did not share its ambience");
    assert.equal(new Set(queued).size,1,
      "one noticed Experience produced multiple selective aftermath identities");
    assert.equal(invoked.filter(id=>id.startsWith("world-initial-opportunity_")).length,1,
      "retry rerolled exterior World history");
    assert.equal(store.nextEnvironmentalOpportunityAt(),null,
      "finished long stay retained a recurring World wake");
    assert.deepEqual(store.listPlaceMarks("venue_stay_cafe",{at:"2026-10-08T12:00:00.000Z"})
      .map(mark=>[mark.mark,mark.lasts,mark.sourceRef]),[["puddles by the café door","hours",stories[0].encounterId]],
      "the shower left nothing for whoever comes next (ADR-0051)");
    assert.equal(store.placeLastSeenAt("venue_stay_cafe",{before:"2026-10-08T12:00:00.000Z"}),stayDue);
  }finally{
    store.close();
    rmSync(directory,{recursive:true,force:true});
  }
});

test("the shared World scene stays observable after its first visitor leaves",async()=>{
  const directory=mkdtempSync(join(tmpdir(),"fibre-scene-handoff-"));
  const storage=installedWorldStateStorage(join(directory,"world.sqlite"));
  const threadIds=["thr_scene_handoff_a","thr_scene_handoff_b"];
  const world=openWorldStore(storage);
  try{
    for(const threadId of threadIds){
      const thread={...structuredClone(seed),threadId};
      thread.provenance.lastEventId=`evt_${threadId}`;
      world.seedThread(thread);
    }
  }finally{world.close();}
  const at="2026-10-08T10:01:00.000Z";
  const original={
    threadId:threadIds[0],situationId:"sit_scene_original",
    establishedAt:"2026-10-08T10:00:00.000Z",wakefulness:"awake",
    location:{kind:"place",placeRef:"wpl_shared_cafe"},
    activity:"Reading.",
  };
  const departed={
    ...original,situationId:"sit_scene_departed",
    establishedAt:"2026-10-08T10:00:30.000Z",
    location:{kind:"place",placeRef:"wpl_elsewhere"},
  };
  const present={
    threadId:threadIds[1],situationId:"sit_scene_still_here",
    establishedAt:"2026-10-08T10:00:40.000Z",wakefulness:"awake",
    location:{kind:"place",placeRef:"wpl_shared_cafe"},activity:"Drinking coffee.",
  };
  const store=openLivedExperienceStore(storage);
  try{
    const scene=worldAmbientScene({
      situation:original,nextBoundaryAt:"2026-10-08T11:00:00.000Z",
      place:{physicalVenue:{ref:"venue_shared_cafe"}},
    });
    store.enqueueSceneAmbientOpportunity({
      ...scene,threadId:original.threadId,situationId:original.situationId,
    });
    let calls=0;
    const process=createWorldEnvironmentOpportunity({
      experienceStore:store,
      livedNowStore:{
        getSituation:id=>id===original.situationId?structuredClone(original):null,
        getCurrentSituation:id=>structuredClone(id===threadIds[0]?departed:present),
        getWorldPlace:(_threadId,placeRef)=>({
          displayName:placeRef,
          physicalVenue:{ref:placeRef==="wpl_shared_cafe"
            ?"venue_shared_cafe":"venue_elsewhere",displayName:placeRef},
        }),
        listCurrentVenueSituations:()=>[structuredClone(present)],
        listRecentCurrentSituations:()=>[],
      },
      worldReader:{getThread:()=>null},
      semanticStateStore:{listCurrentState:()=>[]},
      memoryStore:{listCurrentMemories:()=>[]},
      modelAdapter:{async invoke({input}){
        calls++;
        assert.equal(input.initiatingSituation.situationId,present.situationId,
          "World made the departed visitor the scene witness");
        assert.equal(input.potentialObservers.find(x=>x.threadId===departed.threadId)
          ?.physicalVenueRef,"venue_elsewhere",
          "World moved the departed visitor back into the café");
        return {output:{
          likelihood:0,occurrenceText:"A cup clinks on a saucer.",potentialObserverThreadIds:[],
          ambience:{texture:"A quiet room; traffic murmurs outside.",sound:"quiet",crowding:"few",light:"soft",warmth:"mild"},
        }};
      }},
      now:()=>at,
    });
    const result=await process.runOnce();
    assert.equal(result.failed,0,
      result.results[0]?.message??"shared World scene processing failed");
    assert.equal(result.results[0]?.outcome,"no_change",
      "World lost an active scene when its first visitor departed");
    assert.equal(calls,1,"World did not consider the still-observed scene");
    assert.equal(store.nextEnvironmentalOpportunityAt(),null,
      "a quiet scene remained on a polling clock");
  }finally{store.close();rmSync(directory,{recursive:true,force:true});}
});

test("the World knows what it has already shown a person today, so the same rooster is not news twice", () => {
  const at = "2026-11-26T08:00:00.000Z";
  const story = (hoursAgo, beats) => ({ occurredAt:new Date(Date.parse(at) - hoursAgo * 3_600_000).toISOString(), story:{ beats } });
  const experienceStore = { listEncounterStories:() => [
    story(2, [{ actorThreadId:null, kind:"occurrence", text:"A rooster crows outside." }]),
    story(3, [{ actorThreadId:"thr_a", kind:"utterance", text:"Good morning." }]),
    story(30, [{ actorThreadId:null, kind:"occurrence", text:"Rain begins to fall." }]),
  ] };
  assert.deepEqual(latelyShown({ experienceStore, threadId:"thr_a", at }), ["A rooster crows outside."],
    "the World's recent happenings for this person were not what it was told, or a Thread's own words were among them");
});

// World events v4 (Nov 27): asked per occasion, a model made something happen
// always or never; it now says how likely a happening is and the World draws.
test("a World happening comes about as often as its likelihood, and the same occasion always comes out the same way",()=>{
  const occasions=Array.from({length:2000},(_,i)=>({initiatingSituation:{situationId:`sit_${i%40}`},
    occurrenceAt:new Date(Date.parse(DUE)+i*600_000).toISOString()}));
  const rate=(likelihood)=>occasions.filter(input=>happeningOutcome(input,{likelihood,potentialObserverThreadIds:["thr_a"]})==="changed").length/occasions.length;
  assert.ok(Math.abs(rate(0.1)-0.1)<0.03,"a rare happening came far more or less often than its likelihood");
  assert.ok(Math.abs(rate(0.6)-0.6)<0.04,"a likely happening came far more or less often than its likelihood");
  assert.equal(rate(0),0,"a happening the World judged impossible came");
  const half={likelihood:0.5,potentialObserverThreadIds:["thr_a"]};
  assert.ok(occasions.every(input=>happeningOutcome(input,half)===happeningOutcome(structuredClone(input),half)),
    "the same occasion came out differently");
  assert.equal(happeningOutcome(occasions[0],{likelihood:1,potentialObserverThreadIds:[]}),"no_change",
    "a happening nobody could perceive came");
});
