import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync,readFileSync,rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { installedWorldStateStorage } from "./support/world-state-storage-fixture.mjs";
import { openWorldStore } from "../src/persistence.mjs";
import { openLivedNowStore } from "../src/lived-now-store.mjs";
import { openSituatedLifeStore } from "../src/situated-life-store.mjs";
import { placeEpisodeId } from "../src/situated-life-domain.mjs";
import { placeEpisodeRevisionRef } from "../src/situated-life-evidence.mjs";
import { openLivedExperienceStore } from "../src/lived-experience-store.mjs";
import { openAutobiographicalMemoryStore } from "../src/autobiographical-memory-store.mjs";
import { AUTOBIOGRAPHICAL_MEMORY_POLICY,autobiographicalMemoryId } from "../src/autobiographical-memory-domain.mjs";
import { openSemanticStateStore } from "../src/semantic-state-store.mjs";
import { createExperienceConsolidationProcess } from "../src/lived-experience-consolidation.mjs";
import { createEncounterVisualization } from "../src/lived-encounter-visualization.mjs";
import { selectDevelopedSelfEvidence } from "../src/interior-cognition.mjs";
import { recallMemories,resurfaceCuedMemories,reviewMemoryAvailability } from "../src/memory-availability.mjs";
import { missingMoments } from "../src/social-body.mjs";

const seed=JSON.parse(readFileSync(
  new URL("../../../fixtures/threads/mina.thread.json",import.meta.url),"utf8",
));
const T0=Date.parse("2026-11-08T09:00:00.000Z");
const at=minutes=>new Date(T0+minutes*60_000).toISOString();
const DAY=24*60;
const SELF="thr_recall_kaleo",NOOR="thr_recall_noor",SELA="thr_recall_sela",SITUATION="sit_recall_cafe";

test("unused memories fade, anchored ones stay, and meeting someone again brings one back",async()=>{
  const directory=mkdtempSync(join(tmpdir(),"fibre-availability-"));
  const storage=installedWorldStateStorage(join(directory,"world.sqlite"));
  const world=openWorldStore(storage),experience=openLivedExperienceStore(storage);
  const memory=openAutobiographicalMemoryStore(storage),semantic=openSemanticStateStore(storage);
  try{
    for(const [threadId,name] of [[SELF,"Kaleo Akana"],[NOOR,"Noor Haddad"],[SELA,"Sela Tupou"]]){
      const thread=structuredClone(seed);
      thread.threadId=threadId;thread.identity.name=name;thread.provenance.lastEventId="evt_"+threadId;
      world.seedThread(thread);
    }
    const outputs=[];
    let clock=T0;
    const process=createExperienceConsolidationProcess({
      worldReader:world,semanticStateStore:semantic,memoryStore:memory,experienceStore:experience,
      livedNowStore:{getSituation:()=>({situationId:SITUATION,threadId:SELF,establishedAt:at(0),
        location:{kind:"place",placeRef:"wpl_cafe"},mediatedContext:null,activity:"At the café.",evidenceRefs:[]})},
      modelAdapter:{async invoke(request){if(String(request?.clientRequestId).startsWith("livelihood-formation_"))return {output:{skills:[],situation:null}};
        if(request.clientRequestId.startsWith("memory-gist_"))return {output:{gists:[]}};
        if(request.clientRequestId.startsWith("interest-formation_"))return {output:{interests:[]}};
        return {output:outputs.shift(),provenance:{provider:"fixture",modelId:"fixture"}};
      }},
      now:()=>new Date(clock).toISOString(),clock:()=>clock,groupWindowMs:60_000,
    });
    // A memory weighs as its moments moved the Body; one the Thread found a
    // lasting meaning in holds at the meaning floor (the Living Loop, Dec 21).
    const live=async(minutes,person,recollection,meaning=null)=>{
      const story={storyVersion:"encounter-story-v0.1",beats:[
        {actorThreadId:person,kind:"utterance",text:"Hello again."},
        {actorThreadId:SELF,kind:"utterance",text:"Hello."},
      ]};
      const record=experience.recordEncounterStory({occurredAt:at(minutes),story,
        threadPresence:[[person,"sit_"+person],[SELF,SITUATION]].map(([threadId,situationId])=>({threadId,situationId})),
        visualization:createEncounterVisualization({occurredAt:at(minutes),story,scene:"At a café.",
          sourceReferences:[SITUATION],depictedThreadRefs:[]})});
      const attention=experience.recordThreadEncounterAttention({threadId:SELF,encounterRef:record.encounterId,
        situationId:SITUATION,occurredAt:at(minutes),outcome:"noticed",experienceText:"We talked."});
      experience.queueThreadExperienceConsolidation({experienceId:attention.experience.experienceId,queuedAt:at(minutes)});
      outputs.push({journalEntry:null,afterthoughts:[],stances:[],interests:[],memory:{outcome:"retained",
        rememberedContent:recollection,rememberedMeaning:meaning,gist:null,confidence:0.9,uncertainty:[]}});
      clock=T0+(minutes+2)*60_000;
      assert.equal((await process.runOnce()).failed,0,"a reflection failed");
      return memory.listCurrentMemories(SELF).find(item=>item.rememberedContent===recollection);
    };
    const withNoor=await live(0,NOOR,"Noor showed me how she presses flowers between book pages.");
    const withSela=await live(30,SELA,"Sela and I compared the bus routes across the city.");
    const cherished=await live(60,SELA,"Sela told me my sketches made her want to draw again.",
      "What I make can move someone to make things too.");
    const followed=await live(90,SELA,"Sela mentioned a bookbinder near the market.");
    experience.recordInterest({threadId:SELF,interestId:"int_bookbinding",status:"current",
      interest:{subject:"Bookbinding",draw:"Old books and the bindery Sela mentioned.",
        selfImage:"Someone who could repair a family's books.",openQuestions:[]},
      evidenceRefs:[followed.memoryId],formedBy:"consolidation",sourceRef:"src_test",asOf:at(95)});

    const later=at(20*DAY);
    reviewMemoryAvailability({threadId:SELF,memoryStore:memory,experienceStore:experience,
      semanticStateStore:semantic,at:later});
    const inMind=mode=>memory.listCurrentMemories(SELF,{inMind:mode}).map(item=>item.memoryId);
    assert.deepEqual(new Set(inMind("background")),new Set([followed.memoryId]),
      "unused memories did not fade, or anchored ones faded");
    assert.ok(inMind("deliberate").includes(cherished.memoryId)&&!inMind("deliberate").includes(withSela.memoryId),
      "a memory with a lasting meaning faded as fast as an ordinary one");
    assert.equal(memory.listCurrentMemories(SELF).find(item=>item.memoryId===withNoor.memoryId)
      ?.rememberedContent,withNoor.rememberedContent,"fading changed or lost the memory itself");
    const evidence=()=>selectDevelopedSelfEvidence({threadId:SELF,at:later,sourceStores:{
      identityStore:{getCurrentIdentityView:threadId=>({threadId,assertions:[]})},
      situatedLifeStore:{listCurrentLifeRelations:()=>[]},
      semanticStateStore:semantic,memoryStore:memory,experienceStore:experience,
    }}).map(item=>item.ref);
    assert.ok(!evidence().includes(withNoor.memoryId),"a memory out of reach still reached deliberate thought");

    reviewMemoryAvailability({threadId:SELF,memoryStore:memory,experienceStore:experience,
      semanticStateStore:semantic,cuePersonIds:[NOOR],cueRef:"exp_meeting_noor_again",at:later});
    assert.ok(inMind("deliberate").includes(withNoor.memoryId)&&!inMind("background").includes(withNoor.memoryId),
      "meeting Noor again did not bring her memory one step back");
    assert.ok(!inMind("deliberate").includes(withSela.memoryId),"a cue revived a memory of someone else");
    // The few newest in mind for a moment are the same, in the same order,
    // whether walked newest first to the limit or read all and filtered (K5).
    for(const mode of ["background","deliberate"])for(const limit of [1,2,4]){
      const newest=memory.listCurrentMemories(SELF,{inMind:mode,newestFirst:true}).slice(0,limit).map(item=>item.memoryId);
      assert.deepEqual(memory.listCurrentMemories(SELF,{inMind:mode,newestFirst:true,limit}).map(item=>item.memoryId),newest,
        `the newest ${limit} memories in ${mode} mind differ from reading them all`);
    }

    recallMemories({memoryStore:memory,threadId:SELF,memoryIds:[withNoor.memoryId],at:later});
    assert.ok(inMind("background").includes(withNoor.memoryId),"a recalled memory did not come back to mind");
    const apart=missingMoments({experienceStore:experience,memoryStore:memory,threadId:SELF,at:at(20*DAY+1)});
    assert.deepEqual([apart.remindersOf(NOOR),apart.remindersOf(SELA)],[[later],[]],
      "a memory of Noor coming back to mind did not bring her to mind, or brought someone else");
  }finally{
    semantic.close();memory.close();experience.close();world.close();
    rmSync(directory,{recursive:true,force:true});
  }
});

test("returning to a place or taking up a familiar craft/book resurfaces matching faded memories without flooding",async()=>{
  const directory=mkdtempSync(join(tmpdir(),"fibre-availability-cues-"));
  const storage=installedWorldStateStorage(join(directory,"world.sqlite"));
  const world=openWorldStore(storage),livedNow=openLivedNowStore(storage);
  const experience=openLivedExperienceStore(storage),memory=openAutobiographicalMemoryStore(storage);
  const semantic=openSemanticStateStore(storage);
  try{
    const thread=structuredClone(seed);
    thread.threadId=SELF;thread.identity.name="Kaleo Akana";thread.provenance.lastEventId="evt_"+SELF;
    world.seedThread(thread);

    const srcEvt=world.listEvents(SELF)[0].eventId;
    const situated=openSituatedLifeStore(storage);
    const seedPlace=(label,displayName)=>placeEpisodeRevisionRef(situated.recordPlaceEpisode({
      episodeId:placeEpisodeId({threadId:SELF,label}),revision:1,
      threadId:SELF,episodeKind:"formative_presence",
      place:{placeId:`place.cue.${label}`,displayName,countryCode:"ET",region:"Addis Ababa",locality:"Addis Ababa",precision:"locality"},
      startAt:"2025-01-01T00:00:00Z",endAt:null,sourceReferences:[srcEvt],visibility:"private",provenance:"thread_history",recordedAt:at(0),
    }));
    const cafeRef=seedPlace("piassa_cafe","Tomoca Café"),parkRef=seedPlace("entoto_park","Entoto Ridge");
    situated.close();
    livedNow.recordPlan({
      planId:"plan_cue_test_01",kind:"personal",subjectThreadId:SELF,owner:{partyId:SELF,kind:"thread"},
      authoredAt:at(0),horizonStart:at(0),horizonEnd:at(120),
      stops:[
        {startAt:at(0),endAt:at(45),physicalPlaceRef:cafeRef,mediatedContext:null,
          activity:"Reading at Tomoca Café.",purpose:"Quiet reading.",companionRefs:[],travelFromPrevious:null},
        {startAt:at(60),endAt:at(120),physicalPlaceRef:parkRef,mediatedContext:null,
          activity:"Walking along Entoto.",purpose:"Fresh air.",companionRefs:[],travelFromPrevious:"Walk uphill."},
      ],
      sourceReferences:[srcEvt,cafeRef,parkRef],
      cognition:{provider:"fixture",modelId:"fixture-plan",providerRequestId:"req_cue_plan"},
    });
    const sitCafe=livedNow.enactCurrentSituation({
      threadId:SELF,situationId:"sit_piassa_cafe",establishedAt:at(0),
      observation:{
        phase:"at_place",location:{kind:"place",placeRef:cafeRef},mediatedContext:null,
        activity:"Reading at Tomoca Café.",reason:"World observation at the café.",participantRefs:[],
        evidenceRefs:[srcEvt],
      },
    });
    const sitPark=livedNow.enactCurrentSituation({
      threadId:SELF,situationId:"sit_entoto_park",establishedAt:at(60),
      observation:{
        phase:"at_place",location:{kind:"place",placeRef:parkRef},mediatedContext:null,
        activity:"Walking along Entoto.",reason:"World observation on the ridge.",participantRefs:[],
        evidenceRefs:[srcEvt],
      },
    });

    const recordLivedAt=(minutes,situation,recollection,salience)=>{
      const story={storyVersion:"encounter-story-v0.1",beats:[
        {actorThreadId:SELF,kind:"action",text:"Paused to look around."},
      ]};
      const enc=experience.recordEncounterStory({occurredAt:at(minutes),story,
        threadPresence:[{threadId:SELF,situationId:situation.situationId}],
        visualization:createEncounterVisualization({occurredAt:at(minutes),story,scene:"In the city.",
          sourceReferences:[situation.situationId],depictedThreadRefs:[]})});
      const att=experience.recordThreadEncounterAttention({threadId:SELF,encounterRef:enc.encounterId,
        situationId:situation.situationId,occurredAt:at(minutes),outcome:"noticed",experienceText:recollection});
      const memId=autobiographicalMemoryId({threadId:SELF,originReference:att.experience.experienceId,slot:`slot_${minutes}`});
      memory.recordMemory({
        recordFormat:"autobiographical_memory_v2",memoryId:memId,revision:1,threadId:SELF,
        subject:{originEventRef:att.experience.experienceId,slot:`slot_${minutes}`},
        subjectPeriod:{startAt:at(minutes),endAt:at(minutes)},
        eventRefs:[att.experience.experienceId],
        rememberedContent:recollection,meaningOutcome:"no_durable_meaning",rememberedMeaning:null,meaningParts:[],
        gist:recollection,asOf:at(minutes),confidence:0.7,uncertainty:[],salience,
        accessibility:"accessible",retentionState:"fragmentary",
        authorship:{kind:"fibre_policy_derived",entityId:"fibre.world-kernel",policy:{...AUTOBIOGRAPHICAL_MEMORY_POLICY}},
        supportingEvidenceRefs:[att.experience.experienceId],contradictingEvidenceRefs:[],
        visibility:"private",status:"current",recordedAt:at(minutes),
      });
      return memId;
    };

    const cafeMem=recordLivedAt(5,sitCafe,"Watched rain streak the tall glass window while roasting beans scented the room.",0.25);
    const parkMem=recordLivedAt(65,sitPark,"Heard eucalyptus branches creak above the uphill path.",0.25);
    const krarMem=recordLivedAt(90,sitPark,"Uncle Tesfaye tuned the six-string krar before the evening meal.",0.35);
    const piassaMem=recordLivedAt(120,sitPark,"Walked past the blue cinema awning in Piassa carrying cloth parcels.",0.30);

    // O(1) no-op when nothing is faded yet.
    const noop=resurfaceCuedMemories({
      threadId:SELF,memoryStore:memory,experienceStore:experience,
      cuePlaceRefs:[cafeRef],cueSubjects:["krar"],cueRef:"sit_early",at:at(180),
    });
    assert.equal(noop.resurfaced,0);

    // Fade all four memories to difficult (after 12 days, 0.25..0.35 salience crosses 1 step).
    const later=at(12*DAY);
    reviewMemoryAvailability({threadId:SELF,memoryStore:memory,experienceStore:experience,semanticStateStore:semantic,at:later});
    for(const id of [cafeMem,parkMem,krarMem,piassaMem]){
      assert.equal(memory.memoryAvailability(SELF).get(id)?.level,"difficult",`${id} should have faded to difficult`);
    }

    // Generic city/venue names must NOT trigger false resurfacing.
    const generic=resurfaceCuedMemories({
      threadId:SELF,memoryStore:memory,experienceStore:experience,
      cuePlaceNames:["Addis Ababa Coffee House"],cueRef:"sit_generic",at:later,
    });
    assert.equal(generic.resurfaced,0,"generic city/venue stopwords must not resurface unrelated memories");

    // Returning to cafeRef + naming Piassa resurfaces cafeMem (by placeRef) and piassaMem (by placeName), not parkMem or krarMem.
    const placeCue=resurfaceCuedMemories({
      threadId:SELF,memoryStore:memory,experienceStore:experience,
      cuePlaceRefs:[cafeRef],cuePlaceNames:["Piassa Café"],cueRef:"sit_return_piassa",at:later,
    });
    assert.deepEqual(new Set(placeCue.memoryIds),new Set([cafeMem,piassaMem]));
    assert.equal(memory.memoryAvailability(SELF).get(cafeMem)?.level,"accessible");
    assert.equal(memory.memoryAvailability(SELF).get(piassaMem)?.level,"accessible");
    assert.equal(memory.memoryAvailability(SELF).get(parkMem)?.level,"difficult");
    assert.equal(memory.memoryAvailability(SELF).get(krarMem)?.level,"difficult");

    // Picking up a book on the Krar resurfaces krarMem without touching parkMem.
    const bookCue=resurfaceCuedMemories({
      threadId:SELF,memoryStore:memory,experienceStore:experience,
      cueSubjects:["Krar","Music of Ethiopia"],cueRef:"hold_krar_1",at:at(12*DAY+5),
    });
    assert.deepEqual(bookCue.memoryIds,[krarMem]);
    assert.equal(memory.memoryAvailability(SELF).get(krarMem)?.level,"accessible");
    assert.equal(memory.memoryAvailability(SELF).get(parkMem)?.level,"difficult");
  }finally{
    semantic.close();memory.close();experience.close();livedNow.close();world.close();
    rmSync(directory,{recursive:true,force:true});
  }
});
