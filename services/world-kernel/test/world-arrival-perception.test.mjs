import {installedWorldStateStorage} from "./support/world-state-storage-fixture.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import {mkdtempSync,readFileSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {openWorldStore} from "../src/persistence.mjs";
import {openLivedExperienceStore} from "../src/lived-experience-store.mjs";
import {createWorldArrivalPerception} from "../src/world-arrival-perception.mjs";
import {createWorldSocialOpportunity} from "../src/world-social-opportunity.mjs";
import {projectSituatedPercept} from "../src/situated-percept.mjs";
import {evaluateSalience} from "../src/salience-gate.mjs";
import {embodimentSpecificationDigest} from "../src/embodiment-domain.mjs";
import {latelyLearned} from "../src/knowledge.mjs";
import {sha256} from "../src/persistence-common.mjs";
import {readGutenbergPassage} from "#integrations/books/gutenberg-text.mjs";
import {booksToContinueAt,booksWithinReach,displayHoldings,glanceItems,keepBookText,keepLibraryBooks,keepOneMoreBook,LIBRARY_SHELVES,readHolding} from "../src/scene-glance.mjs";

const seed=JSON.parse(readFileSync(
  new URL("../../../fixtures/threads/mina.thread.json",import.meta.url),"utf8",
));
const AT="2026-10-18T14:00:00.000Z";
// A book the catalogue cannot give is logged by World for operators; a test
// that means to cause it keeps the log to itself.
async function quietly(work){
  const warn=console.warn;
  console.warn=()=>{};
  try{return await work();}finally{console.warn=warn;}
}
function setup(){
  const dir=mkdtempSync(join(tmpdir(),"fibre-arrival-witness-"));
  const storage=installedWorldStateStorage(join(dir,"world.sqlite"));
  const ids=["thr_arrival_actor","thr_arrival_reader","thr_arrival_worker"];
  const world=openWorldStore(storage);
  const threads=new Map();
  for(const id of ids){
    const thread=structuredClone(seed);
    thread.threadId=id;thread.provenance.lastEventId=`evt_${id}`;
    world.seedThread(thread);threads.set(id,thread);
  }
  world.close();
  const situations=ids.map((threadId,i)=>({
    threadId,situationId:["sit_real_arrival","sit_reader","sit_worker"][i],
    establishedAt:i===0?AT:"2026-10-18T13:00:00.000Z",
    provenance:"world_enacted",wakefulness:"awake",
    activity:i===0?"Entering the café.":"Reading in the café.",
    location:{kind:"place",placeRef:"wpl_verified_cafe"},
  }));
  const bySituation=new Map(situations.map(s=>[s.situationId,s]));
  const store=openLivedExperienceStore(storage);
  const work={situationId:situations[0].situationId,
    venueRef:"venue_verified_cafe",dueAt:AT,
    witnesses:situations.slice(1).map(s=>({
      threadId:s.threadId,situationId:s.situationId,
    }))};
  const livedNowStore={
    getSituation:id=>structuredClone(bySituation.get(id)??null),
    getSituationAt:(id,at)=>structuredClone(situations.find(s=>
      s.threadId===id&&s.establishedAt<=at)??null),
    getPreviousSituation:()=>null,
    threadLifeRests:()=>false,
    getWorldPlace:()=>({physicalVenue:{
      ref:"venue_verified_cafe",displayName:"An attested café",
    }}),
  };
  return {ids,situations,threads,store,work,livedNowStore,
    close(){store.close();rmSync(dir,{recursive:true,force:true});}};
}

test("an event-time departure cannot remain an arrival witness",async()=>{
  const ctx=setup();
  try{
    ctx.store.enqueueArrivalPerception(ctx.work);
    const original=ctx.livedNowStore.getSituationAt;
    ctx.livedNowStore.getSituationAt=(id,at)=>{
      const scene=original(id,at);
      return id===ctx.ids[0]?scene:{
        ...scene,establishedAt:at,
        location:{kind:"transit",fromPlaceRef:"wpl_verified_cafe",
          toPlaceRef:"per:home",progress:0},
      };
    };
    let calls=0;
    const process=createWorldArrivalPerception({
      experienceStore:ctx.store,livedNowStore:ctx.livedNowStore,
      worldReader:{getThread:()=>null},
      semanticStateStore:{listCurrentState:()=>[]},
      memoryStore:{listCurrentMemories:()=>[]},
      modelAdapter:{async invoke(){calls++;throw Error("invented notice");}},
      now:()=>AT,
    });
    const result=await process.runOnce();
    assert.equal(result.failed,0,"World could not settle the invalid witness set");
    assert.equal(result.results[0].outcome,"not_observable",
      "departed people became event-time witnesses");
    assert.equal(ctx.store.listEncounterStories(ctx.ids[0]).length,0,
      "simultaneous departure invented an Encounter Story");
    assert.equal(calls,0,"absent witnesses received personal attention cognition");
  }finally{ctx.close();}
});

test("one enacted arrival permits distinct noticing and missed attention with retry",async()=>{
  const ctx=setup();
  try{
    const {ids,store,work,livedNowStore,threads}=ctx;
    // The bystander may have already spent the social chance earned by
    // their own earlier arrival. This is a different witnessed event.
    const reader=ctx.situations[1];
    store.enqueueSocialOpportunity({
      threadId:reader.threadId,situationId:reader.situationId,
      dueAt:reader.establishedAt,
    });
    const earlier=store.claimDueSocialOpportunity({at:reader.establishedAt});
    assert.equal(earlier.threadId,reader.threadId,
      "the earlier independent social chance was lost");
    store.completeSocialOpportunity({
      situationId:earlier.situationId,at:reader.establishedAt,
      outcome:"not_initiated",
    });
    assert.equal(store.enqueueArrivalPerception(work).inserted,true);
    assert.equal(store.enqueueArrivalPerception(work).inserted,false,
      "arrival was scheduled twice");
    let calls=0,interrupt=true;
    const attentionInputs=[];
    const process=createWorldArrivalPerception({
      experienceStore:store,livedNowStore,
      worldReader:{getThread:id=>structuredClone(threads.get(id)??null)},
      semanticStateStore:{listCurrentState:()=>[]},
      memoryStore:{listCurrentMemories:()=>[]},
      modelAdapter:{async invoke({input}){
        calls++;
        attentionInputs.push(structuredClone(input));
        if(input.glance)return {output:{focus:null,experienceText:null,
          passedReason:"I went straight to a free seat."},provenance:{provider:"fixture",modelId:"glance"}};
        assert.equal(input.encounterStory.occurredAt,AT,"World changed event time");
        assert.equal(input.encounterStory.story.beats[0].actorThreadId,ids[0],
          "actor was misattributed");
        const own=input.encounterStory.story.beats.filter(beat=>beat.self);
        assert.deepEqual(own.map(beat=>beat.actorThreadId),[input.thread.threadId],
          "attention failed to distinguish own beat from other people");
        assert.ok(input.encounterStory.story.beats.every(beat=>
          beat.self===(beat.actorThreadId===input.thread.threadId)),
        "observer-relative self markers contradict the objective actors");
        if(input.thread.threadId===ids[2]&&interrupt){
          interrupt=false;throw new Error("model interrupted");
        }
        return {output:input.thread.threadId===ids[1]
          ?{outcome:"noticed",experienceText:"I see the arrival.",passedReason:null}
          :{outcome:"not_noticed",experienceText:null,
            passedReason:"I stayed absorbed in the book before me."},
          provenance:{provider:"fixture",modelId:"attention"}};
      }},
      now:()=>AT,
    });
    assert.equal((await process.runOnce()).failed,1,
      "partial attention was falsely declared complete");
    const recovered=await process.runOnce();
    assert.equal(recovered.failed,0,recovered.results[0]?.message??"perception failed");
    const stories=store.listEncounterStories(ids[1]);
    assert.equal(stories.length,1,"World duplicated its arrival Story");
    const story=stories[0];
    const admittedVenue=livedNowStore.getWorldPlace(
      ids[0],ctx.situations[0].location.placeRef,
    ).physicalVenue.displayName;
    assert.ok(story.story.beats[0].text.endsWith(" arrives at "+admittedVenue+"."),
      "objective arrival did not name its admitted venue");
    const arrivingInput=attentionInputs.find(input=>input.thread.threadId===ids[0]);
    assert.equal(arrivingInput?.glance.arrivedAt,admittedVenue,
      "arriver's glance was at a different venue");
    assert.deepEqual(arrivingInput.glance.items.map(item=>item.kind),["person","person"],
      "the arriver's glance did not hold the people already present");
    assert.deepEqual(story.threadPresence.map(x=>x.threadId).sort(),[...ids].sort(),
      "independently situated witnesses were lost");
    assert.deepEqual(story.visualization.visualizationSourceReferences,
      [work.situationId,work.venueRef],"event lost its enacted source");
    assert.equal(story.story.beats.length,3,
      "real arrival did not identify its already-present witnesses");
    assert.ok(story.story.beats.every(beat=>!Object.hasOwn(beat,"self")),
      "observer identity was written into the objective World Story");
    assert.ok(story.story.beats.every(beat=>!beat.text.includes("Thread")),
      "lived Story leaked internal ontology");
    const noticed=store.getThreadEncounterAttention(ids[1],story.encounterId);
    const ignored=store.getThreadEncounterAttention(ids[2],story.encounterId);
    assert.equal(noticed?.outcome,"noticed","first witness did not notice");
    assert.ok(noticed?.experience?.experienceId,"noticed event has no Experience");
    assert.equal(ignored?.outcome,"not_noticed","second witness was forced to notice");
    assert.equal(ignored?.experience,null,"missed event became an Experience");
    assert.ok(ignored?.passedReason?.length>0,
      "missed attention had no private explanation");
    assert.equal(noticed?.passedReason,null,
      "noticed attention invented a passing explanation");
    assert.equal(story.story.beats.some(beat=>
      beat.text.includes(ignored.passedReason)),false,
      "private missed-attention reason entered objective World history");
    const observerStories=store.inspectRecentEncounterStories(ids[2]);
    assert.equal(observerStories[0]?.attention?.passedReason,ignored.passedReason,
      "personal Observatory did not show the missed-attention reason");
    assert.equal(store.inspectRecentEncounterStories(ids[1])[0]?.attention?.passedReason,
      null,"another Thread's Observatory disclosed private missed attention");
    assert.ok(attentionInputs.every(input=>
      !JSON.stringify(input).includes(ignored.passedReason)),
      "private passing reason entered someone else's cognition");
    assert.equal(store.getThreadEncounterAttention(ids[0],story.encounterId)?.outcome,
      "not_noticed","arriver was not given independent attention");
    assert.equal(calls,4,"replay rerolled admitted personal attention");
    assert.equal(store.nextArrivalPerceptionAt(),null,"completed event kept polling");

    // An observed arrival is a personal causal input, not generic
    // co-presence. Its impact on salience is grounded in noticed attention.
    const perceptFor=(threadId)=>projectSituatedPercept({
      observerThreadId:threadId,
      situation:ctx.situations.find(x=>x.threadId===threadId),
      at:AT,
      observedThreads:[{
        threadId:ids[0],name:"Newcomer",situation:ctx.situations[0],
      }],
      situatedLifeStore:{listCurrentPlaceEpisodes:()=>[]},
      livedNowStore,experienceStore:store,
    });
    const noticedPercept=perceptFor(ids[1]);
    const missedPercept=perceptFor(ids[2]);
    assert.equal(noticedPercept.recentEvents.length,1,
      "lived attention did not influence later social context");
    assert.equal(Object.hasOwn(noticedPercept.recentEvents[0],"personalExperience"),false,
      "private Experience leaked into exterior Situated Percept");
    const past=projectSituatedPercept({
      observerThreadId:ids[1],
      situation:ctx.situations[1],
      at:"2026-10-18T21:00:00.000Z",
      observedThreads:[{
        threadId:ids[0],name:"Newcomer",situation:ctx.situations[0],
      }],
      situatedLifeStore:{listCurrentPlaceEpisodes:()=>[]},
      livedNowStore,experienceStore:store,
    });
    assert.equal(past.recentEvents.length,0,
      "old World history was silently promoted to lifelong recollection");
    assert.equal(missedPercept.recentEvents.length,0,
      "a missed occurrence leaked into private social knowledge");
    const salient=evaluateSalience({
      opportunity:noticedPercept.opportunities[0],
      situatedPercept:noticedPercept,
    });
    const background=evaluateSalience({
      opportunity:missedPercept.opportunities[0],
      situatedPercept:missedPercept,
    });
    assert.equal(salient.outcome,"salient",
      "noticing a person did not matter to social consideration");
    assert.equal(background.outcome,"background",
      "mere co-presence forced social attention");

    const bystander=store.inspectSocialOpportunities(ids[1]);
    assert.equal(bystander.length,2,
      "later noticing did not earn a distinct social chance");
    assert.equal(bystander[0].sourceEncounterRef,story.encounterId,
      "social consideration lost its actual perceived cause");
    assert.equal(store.inspectSocialOpportunities(ids[2]).length,0,
      "a bystander who missed the arrival was forced into social consideration");
    let approached=0;
    const social=createWorldSocialOpportunity({
      experienceStore:store,
      livedNowStore:{
        getCurrentSituation:id=>ctx.situations.find(x=>x.threadId===id)??null,
        inspectLivedBoundary:()=>null,
        getSituationAt:livedNowStore.getSituationAt,
        getPreviousSituation:()=>null,
        getWorldPlace:livedNowStore.getWorldPlace,
        listCurrentVenueSituations:()=>{throw Error("targeted attention must not scan population");},
      },
      meetingService:{async meet(input){
        approached++;
        assert.equal(input.initiatorThreadId,ids[1],
          "the wrong person initiated the observed social choice");
        assert.equal(input.counterpartyThreadId,ids[0],
          "observation targeted a different person");
        return {attempts:[{outcome:"not_initiated"}]};
      }},
      now:()=>AT,
    });
    const considered=await social.runOnce();
    assert.equal(considered.failed,0,
      considered.results[0]?.message??"observed social choice failed");
    assert.equal(considered.results[0]?.outcome,"not_initiated",
      "bystander lost the freedom not to approach");
    assert.equal(approached,1,"noticed arrival prompted repeated social inference");
    assert.equal((await social.runOnce()).attempted,0,
      "completed observed social choice did not settle");
    assert.equal(store.listSocialInteractions(ids[1]).length,0,
      "choosing not to approach created shared interaction history");
  }finally{ctx.close();}
});

test("an arriver's own noticed company changes later social salience",async()=>{
  for(const noticed of [false,true]){
    const ctx=setup();
    try{
      const {ids,store,livedNowStore,threads}=ctx;
      store.enqueueArrivalPerception(ctx.work);
      const process=createWorldArrivalPerception({
        experienceStore:store,livedNowStore,
        worldReader:{getThread:id=>structuredClone(threads.get(id)??null)},
        semanticStateStore:{listCurrentState:()=>[]},
        memoryStore:{listCurrentMemories:()=>[]},
        modelAdapter:{async invoke({input}){
          if(input.glance)return {output:noticed
            ?{focus:0,experienceText:"I notice someone reading by the window.",passedReason:null}
            :{focus:null,experienceText:null,passedReason:"I was focused on my own thoughts."},
            provenance:{provider:"fixture",modelId:"arrival-glance"}};
          return {
            output:input.thread.threadId===ids[0]&&noticed
              ?{outcome:"noticed",experienceText:"I became aware of a reader.",passedReason:null}
              :{outcome:"not_noticed",experienceText:null,
                passedReason:"I was focused on my own thoughts."},
            provenance:{provider:"fixture",modelId:"arrival-attention"},
          };
        }},
        now:()=>AT,
      });
      assert.equal((await process.runOnce()).failed,0,
        "arrival attention did not settle");
      const scene=store.listEncounterStories(ids[0])[0];
      const attention=store.getThreadEncounterAttention(ids[0],scene.encounterId);
      assert.equal(attention.outcome,noticed?"noticed":"not_noticed",
        "arriver's attention was imposed by bystanders");
      const percept=projectSituatedPercept({
        observerThreadId:ids[0],situation:ctx.situations[0],at:AT,
        observedThreads:[{
          threadId:ids[1],name:"Unknown reader",situation:ctx.situations[1],
        }],
        situatedLifeStore:{
          listCurrentPlaceEpisodes:()=>[],listCurrentLifeRelations:()=>[],
        },
        livedNowStore,experienceStore:store,
      });
      const gate=evaluateSalience({
        opportunity:percept.opportunities[0],situatedPercept:percept,
      });
      assert.equal(percept.observed[0].name,null,
        "a stranger's name became visible without acquaintance");
      assert.equal(gate.outcome,noticed?"salient":"background",
        "an arriver's independently noticed company did not change salience");
      assert.equal(gate.anchors.includes("recent_observable_history"),noticed,
        "arriver's perceived occurrence was not causally available");
    }finally{ctx.close();}
  }
});

test("objective arrivals redact full and partial names from public portrait and activity",async()=>{
  const ctx=setup();
  try{
    const {ids,threads,store,work,livedNowStore}=ctx;
    const name="Mina Rivera";
    threads.get(ids[0]).identity.name=name;
    ctx.situations[0].activity="Mina reads quietly by the window.";
    const specification={
      subject:{partyId:ids[0],
        description:"Mina Rivera has dark eyes and a small freckle. Mina wears short hair."},
      method:"canonical synthetic portrait specification",
      description:"A neutral visual portrayal of a real person, without invented motives.",
      model:"reference-renderer",
    };
    const portrait={
      embodimentId:"emb_named_arrival",revision:1,threadId:ids[0],
      kind:"portrait",representationKind:"synthetic_generation",
      truthStatus:"synthetic_representation_not_historical_evidence",
      rightsBasis:"thread_self_owned",permissionReferences:[],
      sourceReferences:["evt_"+ids[0]],specification,
      specificationDigest:embodimentSpecificationDigest(specification),
      respecification:null,status:"available",unavailableReason:null,
      asset:{assetRef:"asset://embodiment/arrival-reference",
        referenceObjectRef:"asset_named_arrival_reference",
        sha256:"sha256:"+"a".repeat(64),mediaType:"image/webp",
        width:512,height:512,durationMs:null},
      visibility:"public",recordedAt:AT,
    };
    store.enqueueArrivalPerception(work);
    const process=createWorldArrivalPerception({
      experienceStore:store,livedNowStore,
      worldReader:{getThread:id=>structuredClone(threads.get(id)??null)},
      embodimentStore:{listCurrent:id=>id===ids[0]?[portrait]:[]},
      semanticStateStore:{listCurrentState:()=>[]},
      memoryStore:{listCurrentMemories:()=>[]},
      modelAdapter:{async invoke(){return{
        output:{outcome:"not_noticed",experienceText:null,
          passedReason:"I was occupied with something else."},
        provenance:{provider:"fixture",modelId:"attention"},
      };}},
      now:()=>AT,
    });
    const result=await process.runOnce();
    assert.equal(result.failed,0,result.results[0]?.message??"arrival failed");
    const story=store.listEncounterStories(ids[0])[0];
    const recorded=story.story.beats.map(beat=>beat.text).join(" ");
    const venueName=livedNowStore.getWorldPlace(
      ids[0],ctx.situations[0].location.placeRef,
    ).physicalVenue.displayName;
    assert.ok(recorded.includes("arrives at "+venueName+"."),
      "the arrival disappeared from its admitted venue");
    assert.doesNotMatch(recorded,/freckle|short hair/i,
      "legacy portrait rendering prose became objective perception");
    assert.doesNotMatch(recorded,/\b(?:Mina|Rivera)\b/i,
      "objective arrival revealed a private name token");
  }finally{ctx.close();}
});

test("a witness sees someone it has met by name, a stranger stays described, and the World Story names no one",async()=>{
  const ctx=setup();
  try{
    const {ids,threads,store,work,livedNowStore}=ctx;
    threads.get(ids[0]).identity.name="Abel Girma";
    // Only the reader has met the arriver before.
    const experienceStore=new Proxy(store,{get:(target,key)=>key==="hasMetEncounter"
      ?(observer,other)=>observer===ids[1]&&other===ids[0]
      :typeof target[key]==="function"?target[key].bind(target):target[key]});
    store.enqueueArrivalPerception(work);
    const seen={};
    const process=createWorldArrivalPerception({
      experienceStore,livedNowStore,
      worldReader:{getThread:id=>structuredClone(threads.get(id)??null)},
      semanticStateStore:{listCurrentState:()=>[]},
      memoryStore:{listCurrentMemories:()=>[]},
      modelAdapter:{async invoke({input}){
        seen[input.thread.threadId]=input.glance??input.encounterStory.story.beats.find(beat=>beat.actorThreadId===ids[0]);
        return {output:input.glance?{focus:null,experienceText:null,passedReason:"I was looking for a seat."}
          :{outcome:"not_noticed",experienceText:null,passedReason:"I was reading."},
          provenance:{provider:"fixture",modelId:"attention"}};
      }},
      now:()=>AT,
    });
    assert.equal((await process.runOnce()).failed,0,"arrival attention did not settle");
    assert.equal(seen[ids[1]].knownAs,"Abel Girma","a witness did not recognize someone it has met");
    assert.equal(seen[ids[2]].knownAs,undefined,"a stranger was recognized without having met");
    assert.ok(seen[ids[0]].items.every(item=>item.kind==="person"&&item.knownAs===undefined),
      "the arriver recognized people it has never met");
    assert.ok(store.listEncounterStories(ids[0])[0].story.beats.every(beat=>!("knownAs" in beat)),
      "one observer's recognition entered the objective World Story");
  }finally{ctx.close();}
});

const WORKS=["Walden","The Souls of Black Folk","Meditations","The Prince","Leaves of Grass"].map((title,i)=>({
  source:"gutenberg",sourceId:String(100+i),title,authors:[{name:`Author ${i}`,birthYear:null,deathYear:null}],
  languages:["en"],subjects:[`Subject ${i}`],textUrl:`https://example.org/${i}.txt`,
  evidenceRef:`https://www.gutenberg.org/ebooks/${100+i}`}));

test("a library's display is filled once from attested works and kept; an unreachable catalogue invents nothing",async()=>{
  const ctx=setup();
  try{
    let fetched=0;
    const catalogue={async listWorks(){fetched++;return WORKS;}};
    const first=await displayHoldings({venueRef:"venue_verified_cafe",catalogue,experienceStore:ctx.store,at:AT});
    const again=await displayHoldings({venueRef:"venue_verified_cafe",catalogue,experienceStore:ctx.store,at:AT});
    assert.deepEqual(again.map(item=>item.holdingRef),first.map(item=>item.holdingRef),"the same shelf held different books");
    assert.equal(fetched,1,"a kept shelf was filled again");
    assert.ok(first.every(item=>item.work.evidenceRef.startsWith("https://")),"a holding has no catalogue attestation");
    const offline={async listWorks(){throw new Error("catalogue unreachable");}};
    assert.deepEqual(await displayHoldings({venueRef:"venue_other",catalogue:offline,experienceStore:ctx.store,at:AT,
      warn:()=>{}}),[],
      "books were invented when the catalogue could not be reached");
  }finally{ctx.close();}
});

test("a glance looks over everything before taking one thing up: the rest is seen and passed, and taking up a book is an act the Thread experiences",async()=>{
  const ctx=setup();
  try{
    const {ids,threads,store,work}=ctx;
    const livedNowStore={...ctx.livedNowStore,getWorldPlace:()=>({affordances:["Reading"],
      physicalVenue:{ref:"venue_verified_cafe",displayName:"An attested library"}})};
    store.enqueueArrivalPerception({...work,witnesses:work.witnesses.slice(0,1)});
    const glances=[],bodies=[];
    const process=createWorldArrivalPerception({
      experienceStore:store,livedNowStore,catalogue:{async listWorks(){return WORKS;}},
      worldReader:{getThread:id=>structuredClone(threads.get(id)??null)},
      semanticStateStore:{listCurrentState:()=>[]},
      memoryStore:{listCurrentMemories:()=>[]},
      modelAdapter:{async invoke({input}){
        if(!input.glance)return {output:{outcome:"not_noticed",experienceText:null,passedReason:"Reading."},
          provenance:{provider:"fixture",modelId:"attention"}};
        glances.push(input.glance);
        bodies.push(input.body);
        // The arriver takes up the last book in the list.
        const focus=input.glance.items.findLastIndex(item=>item.kind==="book");
        return {output:{focus,experienceText:"The worn spine pulls me in; I take it down.",
          passedReason:"Nothing else held me."},provenance:{provider:"fixture",modelId:"glance"}};
      }},
      now:()=>AT,
    });
    assert.equal((await process.runOnce()).failed,0,"the arrival glance did not settle");
    assert.ok(Array.isArray(bodies[0]),"the Body never reached the moment of choosing");
    const [seen]=glances;
    assert.deepEqual(seen.items.map(item=>item.kind).sort(),["book","book","person"],
      "the glance did not hold the books within reach (the display and the shelf passed) and the person present");
    const glance=store.getThreadGlance(ids[0],work.situationId);
    const book=glance.items[glance.focus];
    const story=store.listEncounterStories(ids[0]).find(item=>item.encounterId===glance.focusEncounterRef);
    assert.equal(story.story.beats[0].holdingRef,book.ref,"taking up the book was not an admitted act on that book");
    assert.equal(store.getThreadEncounterAttention(ids[0],story.encounterId)?.experience?.experienceText,
      "The worn spine pulls me in; I take it down.","meeting the book did not become the Thread's experience");
    const arrival=store.listEncounterStories(ids[1])[0];
    const towardPeople=store.getThreadEncounterAttention(ids[0],arrival.encounterId);
    assert.equal(towardPeople.outcome,"not_noticed","a person was noticed while attention was on a book");
    assert.equal(towardPeople.passedReason,"Nothing else held me.",
      "a person seen and passed was given no reason");
  }finally{ctx.close();}
});

test("a Thread reads a book in sittings: each covers a stretch from where it stopped, only the passages it dwelt on reach it, and the book ends",async()=>{
  const ctx=setup();
  try{
    const [holding]=await displayHoldings({venueRef:"venue_verified_cafe",
      catalogue:{async listWorks(){return WORKS;}},experienceStore:ctx.store,at:AT});
    const body=Array.from({length:900},(_,i)=>`Passage ${i}. When I wrote the following pages, I lived alone, in the woods, a mile from any neighbour, in a house I had built myself.`).join("\n\n");
    const bytes=new TextEncoder().encode(`The Project Gutenberg eBook of Walden\n\n*** START OF THE PROJECT GUTENBERG EBOOK WALDEN ***\n\n${body}`
      +"\n\n*** END OF THE PROJECT GUTENBERG EBOOK WALDEN ***\n\n"+"Redistribution is subject to the Project Gutenberg License. ".repeat(400));
    const catalogue={readPassage:(args)=>readGutenbergPassage({...args,fetchImpl:async(url,{headers})=>{
      const [,from,to]=/bytes=(\d+)-(\d+)/u.exec(headers.Range);
      return new Response(bytes.slice(Number(from),Number(to)+1),{status:206});}})};
    const seen=[],readings=[];
    for(let day=12;day<31&&readings.at(-1)?.status!=="finished";day+=1)readings.push(await readHolding({thread:ctx.threads.get(ctx.ids[0]),
      situation:{...ctx.situations[0],establishedAt:`2026-10-${day}T14:00:00.000Z`},holdingRef:holding.holdingRef,describeSelf:"A person",
      catalogue,experienceStore:ctx.store,
      modelAdapter:{async invoke({input}){seen.push(input.reading);
        return {output:{experienceText:"The plainness of it holds me.",engagement:"some_new",keepReading:true}};}}}));
    assert.ok(readings.length>=3&&readings.length<=6&&readings.at(-1).status==="finished"
      &&readings.slice(0,-1).every(reading=>reading.status==="reading"),"a book was not read through in a few sittings of many pages each");
    assert.equal(seen[1].where,"where you left off","a returning reader was told it was starting over");
    const sittings=ctx.store.listReadingSittings(ctx.ids[0],`gutenberg:${holding.work.sourceId}`).toReversed();
    assert.ok(sittings.slice(1).every((sitting,i)=>sitting.sittingSpan.startByte>=sittings[i].sittingSpan.nextByte
      &&!new TextDecoder().decode(bytes.slice(sittings[i].sittingSpan.nextByte,sitting.sittingSpan.startByte)).trim()),
      "a sitting did not take up where the last one stopped");
    assert.ok(sittings[0].sittingSpan.approxPages>=15,"a sitting covered a few lines, not a stretch of the book");
    sittings.forEach((sitting,i)=>{
      assert.deepEqual(seen[i].passages,sitting.passagesRead.map(({position,text})=>({position,text})),
        "what reached the reader is not what was recorded as read");
      assert.ok(sitting.passagesRead.every(passage=>body.includes(passage.text)&&passage.text.length<=1_500
        &&passage.digest===sha256(passage.text)),"a passage was not the book's own words, as read");
    });
    assert.ok(sittings.reduce((sum,sitting)=>sum+sitting.passagesRead.reduce((n,passage)=>n+passage.text.length,0),0)<body.length/4,
      "the pages turned between passages reached the reader as if read");
    assert.ok(sittings.at(-1).passagesRead.at(-1).text.endsWith("Passage 899. When I wrote the following pages, I lived alone, in the woods, a mile from any neighbour, in a house I had built myself."),
      "the reader did not reach the book's last words");
    assert.ok(ctx.store.subjectsHeld(ctx.ids[0]).get("subject 0")?.encounters>=2,
      "what the Thread came to know from the book is not World fact");
    assert.deepEqual(ctx.store.listLearning(ctx.ids[0],{since:"2026-10-01T00:00:00.000Z",until:"2026-10-31T00:00:00.000Z"}).map(item=>item.learning).slice(0,2),
      ["discovery","depth"],"a first meeting with a subject was not a discovery, or going on with the book not a step deeper");
    const lately=latelyLearned({experienceStore:ctx.store,threadId:ctx.ids[0],at:new Date(Date.parse(readings.at(-1).lastReadAt)+3_600_000).toISOString(),
      readings:ctx.store.listThreadReadings(ctx.ids[0],{limit:8})});
    assert.ok(lately?.title===holding.work.title&&lately.subjects.length>0,"what it last learned from could not be named");
  }finally{ctx.close();}
});

test("a book is warmed to as a person is, from how each sitting felt in the reader's own word: one that keeps bringing it something new carries it further",async()=>{
  const ctx=setup();
  try{
    const [holding]=await displayHoldings({venueRef:"venue_verified_cafe",
      catalogue:{async listWorks(){return WORKS;}},experienceStore:ctx.store,at:AT});
    const body=Array.from({length:8000},(_,i)=>`Passage ${i}. The tide came in over the flats, and the birds rose before it.`).join("\n\n");
    const bytes=new TextEncoder().encode(`*** START OF THE PROJECT GUTENBERG EBOOK TIDES ***\n\n${body}\n\n*** END OF THE PROJECT GUTENBERG EBOOK TIDES ***\n`);
    const catalogue={readPassage:(args)=>readGutenbergPassage({...args,fetchImpl:null,kept:{read:(from,length)=>bytes.slice(from,from+length)}})};
    const read=(threadId,day,engagement)=>readHolding({thread:ctx.threads.get(threadId),
      situation:{...ctx.situations[0],establishedAt:`2026-10-${day}T14:00:00.000Z`},holdingRef:holding.holdingRef,describeSelf:"A person",
      catalogue,experienceStore:ctx.store,modelAdapter:{async invoke(){return {output:{experienceText:"So it goes.",engagement,keepReading:true}};}}});
    const pages=(threadId)=>ctx.store.listReadingSittings(threadId,`gutenberg:${holding.work.sourceId}`).map(item=>item.sittingSpan.approxPages);
    const [keen,dull]=ctx.ids;
    for(const day of [18,19,20,21]){await read(keen,day,"new");await read(dull,day,"nothing_new");}
    assert.equal(pages(keen).at(-1),pages(dull).at(-1),"two readers new to a book did not begin alike");
    assert.ok(pages(keen)[0]>pages(dull)[0]+10,"a book that kept bringing its reader something new carried it no further than one that brought nothing new");
    assert.deepEqual(ctx.store.listEngagementReadings(keen,{since:AT,until:"2026-10-22T00:00:00.000Z"}).map(item=>[item.sourceKind,item.reading])[0],
      ["sitting","new"],"how a sitting felt was not kept as talk keeps how a turn felt");
  }finally{ctx.close();}
});

test("a reader keeps who it followed in the pages, what happened to them and how they struck it, as it read them; a name World cannot use is followed no further",async()=>{
  const ctx=setup();
  try{
    const [holding]=await displayHoldings({venueRef:"venue_verified_cafe",
      catalogue:{async listWorks(){return WORKS;}},experienceStore:ctx.store,at:AT});
    const bytes=new TextEncoder().encode(`*** START OF THE PROJECT GUTENBERG EBOOK TIDES ***\n\n${"The tide came in. ".repeat(4000)}\n`);
    const catalogue={readPassage:(args)=>readGutenbergPassage({...args,fetchImpl:null,kept:{read:(from,length)=>bytes.slice(from,from+length)}})};
    const people=[{who:"Jonathan  Ward",wants:"to cross before the tide",fears:"the water",happened:"in_danger",struck:"admire"},
      {who:"jonathan ward",wants:"",fears:"",happened:"achieved",struck:"admire"},
      {who:"The Ferryman",wants:"his fare",fears:"nothing",happened:"seized_the_day",struck:"dislike"}];
    let asked=null;
    await readHolding({thread:ctx.threads.get(ctx.ids[0]),situation:ctx.situations[0],holdingRef:holding.holdingRef,describeSelf:"A person",
      catalogue,experienceStore:ctx.store,modelAdapter:{async invoke(request){asked=request.responseSchema;
        return {output:{experienceText:"I hold my breath for him.",engagement:"new",people,keepReading:true}};}}});
    assert.ok(asked.required.includes("people"),"the reading did not ask whom it followed");
    const workRef=`gutenberg:${holding.work.sourceId}`;
    const seen=ctx.store.storyAppearances(ctx.ids[0],workRef,"JONATHAN WARD",{before:"2026-10-19T00:00:00.000Z"});
    assert.deepEqual(seen.map(item=>[item.happened,item.struck]),[["in_danger","admire"]],
      "someone followed was not kept once, as the reader first named them");
    assert.equal(ctx.store.storyAppearances(ctx.ids[0],workRef,"The Ferryman",{before:"2026-10-19T00:00:00.000Z"}).length,0,
      "what happened was kept in words World does not use");
  }finally{ctx.close();}
});

test("a reader carries the questions a work leaves it burning to understand from sitting to sitting, until the pages answer them",async()=>{
  const ctx=setup();
  try{
    const [holding]=await displayHoldings({venueRef:"venue_verified_cafe",
      catalogue:{async listWorks(){return WORKS;}},experienceStore:ctx.store,at:AT});
    const bytes=new TextEncoder().encode(`*** START OF THE PROJECT GUTENBERG EBOOK TIDES ***\n\n${"The tide came in. ".repeat(40000)}\n`);
    const catalogue={readPassage:(args)=>readGutenbergPassage({...args,fetchImpl:null,kept:{read:(from,length)=>bytes.slice(from,from+length)}})};
    const seen=[];
    const read=(day,questions)=>readHolding({thread:ctx.threads.get(ctx.ids[0]),situation:{...ctx.situations[0],establishedAt:`2026-10-${day}T14:00:00.000Z`},
      holdingRef:holding.holdingRef,describeSelf:"A person",catalogue,experienceStore:ctx.store,
      modelAdapter:{async invoke({input}){seen.push(input.story?.openQuestions??[]);
        return {output:{experienceText:"Why the tide?",engagement:"new",people:[],questions,keepReading:true}};}}});
    await read(18,{answered:[],goneCold:[],opened:[{question:"Why does the tide keep coming?",about:["the tide"]}]});
    await read(19,{answered:[],goneCold:[],opened:[]});
    await read(20,{answered:[{index:0,answer:"The moon.",how:"worked_out"}],goneCold:[],opened:[]});
    assert.deepEqual(seen.map(list=>list.map(item=>item.question)),[[],["Why does the tide keep coming?"],["Why does the tide keep coming?"]],
      "the question it opened was not carried to the next sittings");
    assert.equal(ctx.store.heldQuestions(ctx.ids[0],{before:"2026-10-21T00:00:00.000Z"}).length,0,"an answered question was still held");
    assert.deepEqual(ctx.store.questionsAnswered(ctx.ids[0],{since:AT,until:"2026-10-21T00:00:00.000Z"}).map(item=>item.how),["worked_out"],
      "how it came to the answer was not kept");
  }finally{ctx.close();}
});

test("the library keeps its own copy of a book, and its pages are read from it when the catalogue is down",async()=>quietly(async()=>{
  const ctx=setup();
  try{
    const [holding,other]=await displayHoldings({venueRef:"venue_verified_cafe",
      catalogue:{async listWorks(){return WORKS;}},experienceStore:ctx.store,at:AT});
    const text=new TextEncoder().encode("*** START OF THE PROJECT GUTENBERG EBOOK X ***\n"+"A long book. ".repeat(200_000));
    let up=true,fetched=0;
    const catalogue={
      async fetchText(){if(!up)throw new Error("book text 503");fetched+=1;return {bytes:text,fetchedFrom:"www.gutenberg.org"};},
      async readPassage({kept}){if(kept===null)throw new Error("book text 503");
        return {text:new TextDecoder().decode(kept.read(1_999_990,40)),nextByte:2_000_030};},
    };
    assert.equal((await keepBookText({catalogue,experienceStore:ctx.store,holding,at:AT})).kept,true,"the library kept no copy");
    assert.equal((await keepBookText({catalogue,experienceStore:ctx.store,holding,at:AT})).kept,false,"a kept book was fetched again");
    assert.equal(fetched,1,"a kept book was fetched again");
    up=false;
    const reading=await readHolding({thread:ctx.threads.get(ctx.ids[0]),situation:ctx.situations[0],
      holdingRef:holding.holdingRef,describeSelf:"A person",catalogue,experienceStore:ctx.store,
      modelAdapter:{async invoke({input}){assert.equal(input.reading.passages[0].text,
        new TextDecoder().decode(text.subarray(1_999_990,2_000_030)),"the kept copy gave other pages than the book's");
        return {output:{experienceText:"It holds me.",engagement:"new",keepReading:true}};}}});
    assert.ok(reading!==null,"a kept book could not be read while the catalogue was down");
    assert.equal((await keepOneMoreBook({catalogue,experienceStore:ctx.store,holdings:[holding,other],at:AT})).kept,false,
      "a book that cannot be fetched now was counted as kept");
    up=true;
    const kept=await keepLibraryBooks({catalogue,experienceStore:ctx.store,at:AT,pause:async()=>{}});
    assert.ok(kept.results.every(item=>item.kept)&&kept.library.kept===kept.library.works,
      "keeping the library left books on its shelves without a copy");
  }finally{ctx.close();}
}));

test("a book whose text cannot be had never keeps the library from keeping the others",async()=>quietly(async()=>{
  const ctx=setup();
  try{
    const holdings=await displayHoldings({venueRef:"venue_verified_cafe",
      catalogue:{async listWorks(){return WORKS;}},experienceStore:ctx.store,at:AT});
    const lost=holdings[0].work.sourceId;
    const catalogue={async fetchText({sourceId}){if(sourceId===lost)throw new Error("book text 404");
      return {bytes:new TextEncoder().encode("A short book."),fetchedFrom:"gutenberg.pglaf.org"};}};
    for(let hour=0;hour<holdings.length*2;hour+=1)
      await keepOneMoreBook({catalogue,experienceStore:ctx.store,holdings,at:new Date(Date.parse(AT)+hour*3_600_000).toISOString()});
    assert.equal(ctx.store.libraryKeeping().kept,new Set(holdings.map(h=>h.work.sourceId)).size-1,
      "one book without a text kept the library from keeping the others");
  }finally{ctx.close();}
}));

test("a book a Thread has been reading is in its glance where it left it, and someone reading is seen with the book in hand",async()=>{
  const ctx=setup();
  try{
    const {ids,threads,store,work}=ctx;
    const livedNowStore={...ctx.livedNowStore,getWorldPlace:()=>({affordances:["Reading"],
      physicalVenue:{ref:"venue_verified_cafe",displayName:"An attested library"}})};
    const shelf=await displayHoldings({venueRef:"venue_verified_cafe",catalogue:{async listWorks(){return WORKS;}},
      experienceStore:store,at:AT});
    const [own,inHand]=[shelf.at(-1),shelf[0]];
    const reading=(threadId,holding,at)=>store.recordThreadReading({threadId,workRef:`gutenberg:${holding.work.sourceId}`,
      holdingRef:holding.holdingRef,title:holding.work.title,nextByte:900,status:"reading",at});
    reading(ids[0],own,"2026-10-17T10:00:00.000Z");
    reading(ids[1],inHand,"2026-10-18T13:30:00.000Z");
    store.enqueueArrivalPerception({...work,witnesses:work.witnesses.slice(0,1)});
    const glances=[];
    const process=createWorldArrivalPerception({
      experienceStore:store,livedNowStore,catalogue:{async listWorks(){return WORKS;}},
      worldReader:{getThread:id=>structuredClone(threads.get(id)??null)},
      semanticStateStore:{listCurrentState:()=>[]},memoryStore:{listCurrentMemories:()=>[]},
      modelAdapter:{async invoke({input}){
        if(!input.glance)return {output:{outcome:"not_noticed",experienceText:null,passedReason:"Reading."},
          provenance:{provider:"fixture",modelId:"attention"}};
        glances.push(input.glance);
        return {output:{focus:null,experienceText:null,passedReason:"Not now."},provenance:{provider:"fixture",modelId:"glance"}};
      }},
      now:()=>AT,
    });
    assert.equal((await process.runOnce()).failed,0,"the arrival glance did not settle");
    const items=glances[0].items;
    assert.ok(items.some(item=>item.kind==="book"&&item.title===own.work.title&&item.yours),
      "the book it had been reading was not where it left it");
    assert.ok(items.find(item=>item.kind==="person").text.includes(inHand.work.title),
      "a person reading was not seen with the book in hand");
    assert.ok(store.listEncounterStories(ids[1])[0].story.beats.some(beat=>beat.text.includes(inHand.work.title)),
      "the book in hand is not part of what World saw");
    assert.deepEqual(booksToContinueAt({experienceStore:store,livedNowStore,threadId:ids[0],
      placeRefs:["wpl_verified_cafe"]}).map(item=>[item.title,item.placeRef]),[[own.work.title,"wpl_verified_cafe"]],
      "a plan could not find where the book it was reading is kept");
  }finally{ctx.close();}
});

test("different visits find different books from the same kept shelf, and a glance stays short",()=>{
  const holdings=WORKS.map((work,position)=>({holdingRef:`hld_${position}`,work}));
  const people=[{kind:"person",ref:"thr_a",text:"A woman is reading."},{kind:"person",ref:"thr_b",text:"A man is writing."}];
  const visits=["2026-10-18T14:00:00.000Z","2026-10-19T09:00:00.000Z","2026-10-20T11:30:00.000Z"]
    .map(at=>glanceItems({people,holdings,venueRef:"venue_library",at}));
  assert.ok(visits.every(items=>items.length<=6),"a glance was longer than a glance");
  assert.ok(new Set(visits.map(items=>items.filter(item=>item.kind==="book").map(item=>item.ref).sort().join())).size>1,
    "every visit found the same books on the table");
});

test("late inspection retains arrival truth without inventing old psychology",async()=>{
  const ctx=setup();
  try{
    const {ids,store,work,livedNowStore,threads}=ctx;
    store.enqueueArrivalPerception(work);
    const process=createWorldArrivalPerception({
      experienceStore:store,livedNowStore,
      worldReader:{getThread:id=>structuredClone(threads.get(id)??null)},
      semanticStateStore:{listCurrentState:()=>{throw new Error("no retro state");}},
      memoryStore:{listCurrentMemories:()=>{throw new Error("no retro memory");}},
      modelAdapter:{invoke:()=>{throw new Error("no retro model");}},
      now:()=> "2026-10-18T16:00:00.000Z",
    });
    const result=await process.runOnce();
    assert.equal(result.failed,0,result.results[0]?.message??"late arrival failed");
    const story=store.listEncounterStories(ids[1])[0];
    assert.equal(story.occurredAt,AT,"late processing moved the event");
    assert.equal(store.getThreadEncounterAttention(ids[1],story.encounterId),null,
      "late processing invented attention");
    assert.equal(store.nextArrivalPerceptionAt(),null,
      "late historical work kept rescheduling");
    assert.equal(store.nextSocialOpportunityAt(),null,
      "late arrival fabricated a present-day social opportunity");
  }finally{ctx.close();}
});

test("a library offers books by chance: a weekly display, the shelf a walk passes, and what others put back, never chosen by interest",async()=>{
  const sections=new Map();
  const store={
    listVenueHoldings:(venueRef,section)=>sections.get(`${venueRef}/${section}`)??[],
    recordVenueHoldings:({venueRef,section,works})=>{
      const held=works.map((work,position)=>({holdingRef:`hld_${section}_${position}`,venueRef,section,position,work}));
      sections.set(`${venueRef}/${section}`,held);return held;
    },
    listVenueReturns:({},{exceptThreadId})=>exceptThreadId==="thr_kadir"
      ?[{holdingRef:"hld_returned",venueRef:"venue_library",section:"shelf:science",position:0,
        work:{...WORKS[0],sourceId:"returned",title:"Tigist's book on the stars"}}]:[],
  };
  const asked=[];
  const catalogue={async listWorks(query){asked.push(query);
    return WORKS.map((work,index)=>({...work,sourceId:`${query.topic??"display"}-${query.page}-${index}`,
      title:`${query.topic??"display"} ${index}`}));}};
  const reach=(threadId,at)=>booksWithinReach({venueRef:"venue_library",threadId,catalogue,experienceStore:store,at});
  const monday=await reach("thr_kadir","2026-11-23T10:00:00.000Z");
  assert.ok(LIBRARY_SHELVES.some(shelf=>monday.shelf.name===shelf.name),"no shelf was passed");
  assert.equal(monday.returns[0]?.work.title,"Tigist's book on the stars","what another Thread read here did not reach the returns cart");
  const habiba=await reach("thr_habiba","2026-11-23T10:00:00.000Z");
  assert.deepEqual(habiba.shelf.holdings.map(item=>item.holdingRef),monday.shelf.holdings.map(item=>item.holdingRef),
    "two Threads on the same walk were offered different shelves: reach followed the person, not the place and moment");
  const nextWeek=await reach("thr_kadir","2026-11-30T10:00:00.000Z");
  assert.notDeepEqual(nextWeek.display.map(item=>item.work.sourceId),monday.display.map(item=>item.work.sourceId),
    "the display did not change from one week to the next");
  const walks=await Promise.all(Array.from({length:24},(_,hour)=>reach("thr_kadir",`2026-11-23T${String(hour).padStart(2,"0")}:00:00.000Z`)));
  assert.ok(new Set(walks.map(walk=>walk.shelf.name)).size>=6,"walks through the library passed too few kinds of shelf");
  const items=glanceItems({venueRef:"venue_library",at:"2026-11-23T10:00:00.000Z",holdings:monday.display,
    shelf:monday.shelf,returns:monday.returns});
  assert.deepEqual(items.map(item=>item.where).sort(),["on the display table",`on the ${monday.shelf.name} shelf you are walking past`,
    "on the returns cart"].sort(),"a glance did not hold one book from each place within reach");
});

// ADR-0042 §6: where the catalogue keeps modern works, a reading place has a
// newspaper table (the week's news) and a reference corner; nothing is asked
// for before it appeared, a glance and a reading say what each work is, and a
// catalogue of books alone leaves the library as it was.
test("a place keeps the rack its kind of place keeps: a café its reading rack, a library its stories and plays, met as what they are",async()=>{
  const sections=new Map();
  const store={listVenueHoldings:(venueRef,section)=>sections.get(`${venueRef}/${section}`)??[],
    recordVenueHoldings:({venueRef,section,works})=>{
      const held=works.map((work,position)=>({holdingRef:`hld_${section}_${position}`,venueRef,section,position,work}));
      sections.set(`${venueRef}/${section}`,held);return held;}};
  const story=(i)=>({source:"wikisource",sourceId:`story-${i}`,title:`Story ${i}`,authors:[{name:"A writer"}],languages:["en"],
    subjects:["Fiction"],textUrl:null,evidenceRef:`https://example.org/story/${i}`,kind:"story",publishedAt:"1900-01-01T00:00:00Z"});
  const asked=[];
  const catalogue={kinds:["book","story"],async listWorks(query){asked.push(query);return query.shelf?[0,1].map(story):WORKS;}};
  const at="2026-11-23T10:00:00.000Z";
  const cafe=await booksWithinReach({venueRef:"venue_cafe",threadId:"thr_kadir",catalogue,experienceStore:store,at,shelves:["cafe"]});
  const library=await booksWithinReach({venueRef:"venue_library",threadId:"thr_kadir",catalogue,experienceStore:store,at,shelves:["library","fiction"]});
  assert.deepEqual([cafe.display,cafe.shelf,cafe.returns],[[],null,[]],"a café was given a library's display, shelf and returns cart");
  assert.deepEqual(asked.filter(query=>query.shelf).map(query=>query.shelf),["cafe","fiction"],"a place's rack was not the one its kind of place keeps");
  assert.deepEqual([cafe.modern.at(-1).where,library.modern.at(-1).where],["on the café's reading rack","on the stories and plays shelf"]);
  const items=Array.from({length:24},(_,h)=>glanceItems({venueRef:"venue_cafe",at:`2026-11-23T${String(h).padStart(2,"0")}:00:00.000Z`,
    holdings:cafe.display,shelf:cafe.shelf,returns:[],modern:cafe.modern})).flat();
  assert.equal(items.find(item=>item.where==="on the café's reading rack")?.what,"a short story","a story on the rack was met as a book");
  const plain=await booksWithinReach({venueRef:"venue_plain",threadId:"thr_kadir",catalogue:{kinds:["book"],async listWorks(){return WORKS;}},
    experienceStore:store,at,shelves:["cafe"]});
  assert.deepEqual(plain.modern,[],"a catalogue without stories gave a place a rack of them");
});

test("modern works stand in their own corners, never before they appeared, and are met and read as what they are",async()=>{
  const sections=new Map();
  const store={
    listVenueHoldings:(venueRef,section)=>sections.get(`${venueRef}/${section}`)??[],
    recordVenueHoldings:({venueRef,section,works})=>{
      const held=works.map((work,position)=>({holdingRef:`hld_${section}_${position}`,venueRef,section,position,work}));
      sections.set(`${venueRef}/${section}`,held);return held;
    },
  };
  const modern=(kind,i)=>({source:kind==="news"?"globalvoices":"wikipedia",sourceId:`${kind}-${i}`,title:`${kind} ${i}`,
    authors:[{name:"A writer"}],languages:["en"],subjects:[`Topic ${i}`],textUrl:null,
    evidenceRef:`https://example.org/${kind}/${i}`,kind,publishedAt:"2026-11-20T08:00:00Z"});
  const asked=[];
  const catalogue={kinds:["book","news","article"],async listWorks(query){asked.push(query);
    return query.kind===undefined?WORKS:[0,1,2].map(i=>modern(query.kind,i));}};
  const at="2026-11-23T10:00:00.000Z";
  const reach=await booksWithinReach({venueRef:"venue_library",threadId:"thr_kadir",catalogue,experienceStore:store,at});
  assert.deepEqual(reach.modern.map(corner=>corner.where),["on the newspaper table","in the reference corner"],
    "a reading place whose catalogue keeps news and articles had no corner for them");
  assert.ok(asked.every(query=>query.before===at),"the catalogue was asked for works without the World's now");
  assert.deepEqual(asked.filter(query=>query.kind).map(query=>query.kind),["news","article"],"a corner asked for the wrong kind");
  const items=glanceItems({venueRef:"venue_library",at,holdings:reach.display,shelf:reach.shelf,returns:[],modern:reach.modern});
  const read=items.filter(item=>item.kind==="book");
  assert.ok(read.length<=4,"a glance took in more within reach than the eye does");
  const news=Array.from({length:24},(_,h)=>glanceItems({venueRef:"venue_library",at:`2026-11-23T${String(h).padStart(2,"0")}:00:00.000Z`,
    holdings:reach.display,shelf:reach.shelf,returns:[],modern:reach.modern})).flat().find(item=>item.where==="on the newspaper table");
  assert.deepEqual([news?.what,news?.published],["a news piece","2026-11-20"],"a news piece was met as a book, or undated");
  assert.ok(items.filter(item=>item.where!=="on the newspaper table"&&item.where!=="in the reference corner").every(item=>item.what===undefined),
    "a book was labelled as something else");
  const books=await booksWithinReach({venueRef:"venue_books_only",threadId:"thr_kadir",
    catalogue:{async listWorks(){return WORKS;}},experienceStore:store,at});
  assert.deepEqual(books.modern,[],"a catalogue of books alone gave a library modern corners");

  const ctx=setup();
  try{
    const [holding]=await displayHoldings({venueRef:"venue_verified_cafe",
      catalogue:{async listWorks(){return [modern("news",7)];}},experienceStore:ctx.store,at:AT});
    let seen=null;
    await readHolding({thread:ctx.threads.get(ctx.ids[0]),situation:ctx.situations[0],holdingRef:holding.holdingRef,
      describeSelf:"A person",catalogue:{async readPassage(){return {text:"Buses now run every five minutes.",nextByte:null};}},
      experienceStore:ctx.store,modelAdapter:{async invoke({input}){seen=input.book;
        return {output:{experienceText:"Useful to know.",engagement:"some_new",keepReading:false}};}}});
    assert.deepEqual([seen?.what,seen?.published],["a news piece","2026-11-20"],"a news piece reached the reader as a book");
  }finally{ctx.close();}
});
