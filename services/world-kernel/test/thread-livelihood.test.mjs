import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync,readFileSync,rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { installedWorldStateStorage } from "./support/world-state-storage-fixture.mjs";
import { openWorldStore } from "../src/persistence.mjs";
import { openLivedNowStore } from "../src/lived-now-store.mjs";
import { openLivedExperienceStore } from "../src/lived-experience-store.mjs";
import { openAutobiographicalMemoryStore } from "../src/autobiographical-memory-store.mjs";
import { openSemanticStateStore } from "../src/semantic-state-store.mjs";
import { selectDevelopedSelfEvidence } from "../src/interior-cognition.mjs";
import { formPersonalLivedPlan } from "../src/lived-plan-cognition.mjs";
import { configureJourneys } from "../src/journeys.mjs";
import { createJourneyTables, journeyFacts } from "../src/journey-store.mjs";
import { worldPlaceRef } from "../src/live-world-geography.mjs";
import { attendedHours, formLivelihood, livelihoodForPlanning, livelihoodPlaceOffer, strandedLivelihood } from "../src/thread-livelihood.mjs";
import { LIVE_WORLD_PLACE_POLICY } from "../src/live-world-place.mjs";

const seed=JSON.parse(readFileSync(new URL("../../../fixtures/threads/mina.thread.json",import.meta.url),"utf8"));
const SELF="thr_livelihood_hana",AT="2026-11-21T09:00:00.000Z";
const STALL="A phone repair stall in Merkato, Addis Ababa, Ethiopia";
const memory=(memoryId,content)=>({memoryId,rememberedContent:content,rememberedMeaning:null,salience:0.8});
const MEMORIES=[memory("mem_kiosk","For years after school I fixed cracked phone screens at my uncle's stall."),
  memory("mem_sister","My sister and I kept the stall's accounts in a school notebook.")];

function world(run){
  return async()=>{
    const directory=mkdtempSync(join(tmpdir(),"fibre-livelihood-"));
    const storage=installedWorldStateStorage(join(directory,"world.sqlite"));
    const stores={world:openWorldStore(storage),livedNow:openLivedNowStore(storage),
      experience:openLivedExperienceStore(storage),
      memory:openAutobiographicalMemoryStore(storage),semantic:openSemanticStateStore(storage)};
    try{
      const thread=structuredClone(seed);
      thread.threadId=SELF;thread.identity.name="Hana Tesfaye";thread.provenance.lastEventId="evt_"+SELF;
      stores.world.seedThread(thread);
      await run({...stores,thread:stores.world.getThread(SELF)});
    }finally{
      for(const store of Object.values(stores))store.close();
      rmSync(directory,{recursive:true,force:true});
    }
  };
}

const answer=(output)=>{
  const calls=[];
  return {calls,adapter:{async invoke(request){calls.push(request);return {output};}}};
};

test("a Thread finds what it can do and what it does with its life in its own past, once, and nothing it did not live",
  world(async({experience,thread})=>{
    const {calls,adapter}=answer({
      skills:[{skill:"Fixing phone screens",how:"I learned it at my uncle's stall.",evidenceRefs:["mem_kiosk","mem_not_mine"]},
        {skill:"Surgery",how:"Nothing I lived.",evidenceRefs:["mem_not_mine"]}],
      situation:{now:"I work at my uncle's stall most days.",place:STALL,rhythm:"Six days a week, mornings to dusk.",
        hopes:"A stall of my own.",worries:"That the work dries up.",openQuestions:["Should I learn to fix laptops?"],
        evidenceRefs:["mem_kiosk"]},
    });
    const form=()=>formLivelihood({thread,memories:MEMORIES,experienceStore:experience,modelAdapter:adapter,asOf:AT,
      places:[{ref:"wpl_library",displayName:"Abrehot Library",placeKind:"library_or_learning"}],city:"Addis Ababa, Ethiopia"});
    await form();
    await form();
    assert.equal(calls.length,1,"a Thread re-formed its account of its life");
    const skills=experience.listCurrentSkills(SELF);
    assert.deepEqual(skills.map(skill=>[skill.skill,[...skill.evidenceRefs]]),[["Fixing phone screens",["mem_kiosk"]]],
      "a skill rested on a memory the Thread does not have");
    const life=experience.getCurrentLivelihood(SELF);
    assert.equal(life.placeRef,worldPlaceRef({threadId:SELF,name:"A phone repair stall in Merkato",
      city:"Addis Ababa",country:"Ethiopia"}),"where its days are spent is not the place it will find by that name");

    const evidence=selectDevelopedSelfEvidence({threadId:SELF,at:AT,sourceStores:{
      identityStore:{getCurrentIdentityView:threadId=>({threadId,assertions:[]})},
      situatedLifeStore:{listCurrentLifeRelations:()=>[]},
      semanticStateStore:{listCurrentState:()=>[]},memoryStore:{listCurrentMemories:()=>[]},experienceStore:experience,
    }});
    assert.ok(["livelihood","skill"].every(kind=>evidence.some(item=>item.kind===kind)),
      "its life and skills did not reach its own developed-self evidence");
  }));

test("the day plan knows where its days are spent, but going there stays its own choice", world(async({experience,thread})=>{
  const {adapter}=answer({skills:[],situation:{now:"I work at my uncle's stall.",place:STALL,rhythm:"Most days.",
    hopes:"x",worries:"y",openQuestions:[],evidenceRefs:["mem_kiosk"]}});
  await formLivelihood({thread,memories:MEMORIES,experienceStore:experience,modelAdapter:adapter,asOf:AT});
  const stall=experience.getCurrentLivelihood(SELF).placeRef;
  const notYet=livelihoodForPlanning({experienceStore:experience,livedNowStore:{getWorldPlace:()=>null},threadId:SELF});
  assert.equal(notYet.newPlace,STALL,"a place it has never been to was not offered by name");
  const known=livelihoodForPlanning({experienceStore:experience,threadId:SELF,
    livedNowStore:{getWorldPlace:(_id,ref)=>ref===stall?{ref,displayName:"Phone repair stall"}:null}});
  assert.equal(known.placeRef,stall,"a place it knows was not offered as itself");

  const home="per:hana_home:1";
  const plan=await formPersonalLivedPlan({threadId:SELF,authoredAt:AT,horizonEnd:"2026-11-21T15:00:00.000Z",
    startingPlaceRef:home,availablePlaceRefs:[home,stall],livelihood:known,sourceReferences:["evt_day"],
    sourceStores:{
      worldStore:{getThread:()=>thread},identityStore:{getCurrentIdentityView:()=>({threadId:SELF,assertions:[]})},
      semanticStateStore:{listCurrentState:()=>[]},memoryStore:{listCurrentMemories:()=>[]},
      situatedLifeStore:{listCurrentPlaceEpisodes:()=>[],listCurrentLifeRelations:()=>[]},
      livedNowStore:{getWorldPlace:(_id,ref)=>({ref,placeKind:"residence",displayName:ref===home?"Home":"Stall"})},
    },
    modelAdapter:{async invoke(call){
      const stallKey=call.input.concern.externalContext.availablePlaces.find(place=>place.displayName==="Stall")?.ref;
      assert.equal(call.input.concern.externalContext.livelihood.placeRef,stallKey,"the plan did not see where its days are spent");
      return {output:{result:{stops:[{startAt:AT,endAt:"2026-11-21T15:00:00.000Z",physicalPlaceRef:call.input.concern.externalContext.startingPlaceRef,
        presenceMode:"physical",wakefulness:"awake",mediatedContext:"",activity:"Staying home with my sister today",
        outwardActivity:"resting",purpose:"I need a day off",travelFromPrevious:""}]},
      evidenceRefs:[],conflictingMotives:[],uncertainty:null},provenance:{provider:"fixture",modelId:"day"}};
    }},
  });
  assert.deepEqual(plan.stops.map(stop=>stop.physicalPlaceRef),[home],"a day that skips work was not its own to choose");
}));

test("attendance counts only the hours World enacted it at the place of its livelihood", () => {
  const at=(hour)=>`2026-11-21T${String(hour).padStart(2,"0")}:00:00.000Z`;
  const situation=(hour,location)=>({establishedAt:at(hour),location});
  const hours=attendedHours({placeRef:"wpl_stall",from:at(6),to:at(18),situations:[
    situation(5,{kind:"place",placeRef:"per:home"}),
    situation(8,{kind:"transit",fromPlaceRef:"per:home",toPlaceRef:"wpl_stall"}),
    situation(9,{kind:"place",placeRef:"wpl_stall"}),
    situation(13,{kind:"place",placeRef:"wpl_cafe"}),
    situation(14,{kind:"place",placeRef:"wpl_stall"}),
    situation(16,{kind:"place",placeRef:"per:home"}),
  ]});
  assert.equal(hours,6,"time on the way, or elsewhere, counted as being there");
});

// The learning-place gap (Nov 29): L1 offered Genesis contexts with no real
// venue, and all eight living Threads named one. A Thread whose account names
// somewhere it cannot go reconsiders where its days are spent, in its own
// reflection, from real places only; World never names another for it.
test("a Thread whose life is spent somewhere it cannot go reconsiders where, in its own words, once",
  world(async({experience,thread})=>{
    const context={ref:"wpl_genesis_learning",displayName:"Learning place",placeKind:"library_or_learning",
      authority:LIVE_WORLD_PLACE_POLICY.version};
    const venue={ref:"wpl_public_cafe",displayName:"Tomoca Coffee",placeKind:"cafe",physicalVenue:{ref:"venue_cafe"}};
    const places={getWorldPlace:(_id,ref)=>[context,venue].find(place=>place.ref===ref)??null};
    experience.recordLivelihood({threadId:SELF,evidenceRefs:["mem_kiosk"],formedBy:"formative_reflection",
      sourceRef:"formative_reflection",asOf:AT,livelihood:{now:"I study most days.",place:context.ref,placeRef:context.ref,
        rhythm:"Weekdays.",hopes:"x",worries:"y",openQuestions:[]}});
    assert.equal(livelihoodForPlanning({experienceStore:experience,livedNowStore:places,threadId:SELF}).placeRef,undefined,
      "a day plan was offered somewhere the Thread cannot go");
    const stranded=strandedLivelihood({experienceStore:experience,livedNowStore:places,threadId:SELF});
    assert.ok(stranded!==null,"a life spent somewhere it cannot go was not noticed");
    const {calls,adapter}=answer({situation:{now:"I fix phones and read at the cafe on slow days.",place:venue.ref,
      rhythm:"Six days a week.",hopes:"x",worries:"y",openQuestions:[],evidenceRefs:["mem_kiosk"]}});
    const reconsider=()=>formLivelihood({thread,memories:MEMORIES,experienceStore:experience,modelAdapter:adapter,asOf:AT,
      places:livelihoodPlaceOffer([context,venue]),reconsider:{livelihood:stranded,sourceRef:"exc_reconsidered"}});
    await reconsider();
    await reconsider();
    assert.equal(calls.length,1,"a reconsidered account was reconsidered again");
    assert.deepEqual(calls[0].input.places.map(place=>place.placeRef),[venue.ref],"a place it cannot go was offered");
    assert.equal(calls[0].input.earlier.now,"I study most days.","it reconsidered without its own earlier account");
    const life=experience.getCurrentLivelihood(SELF);
    assert.equal(life.placeRef,venue.ref,"its reconsidered account does not name where it now says its days are spent");
    assert.equal(strandedLivelihood({experienceStore:experience,livedNowStore:places,threadId:SELF}),null,
      "a reconsidered account still names somewhere it cannot go");
    assert.equal(experience.listCurrentSkills(SELF).length,0,"reconsidering where its days are spent rewrote its skills");
  }));

test("a re-genesised Thread with admitted formative skills forms its own adult livelihood and workplace without duplicating skills",
  world(async({experience,thread})=>{
    experience.recordSkill({
      threadId:SELF,skillId:"skl_v4_bench",status:"current",
      skill:{skill:"Repairing small radios",how:"Practised beside my grandfather in Merkato."},
      evidenceRefs:["mem_kiosk"],formedBy:"formative_reflection",sourceRef:"pilot_re_genesis_v4_skl_1",asOf:AT,
    });
    const {calls,adapter}=answer({
      situation:{
        now:"I repair small radios and chargers six days a week in Merkato.",
        place:"A radio repair stall in Merkato, Addis Ababa, Ethiopia",
        rhythm:"Monday to Saturday mornings through late afternoon.",
        hopes:"Steady regulars who bring good work.",
        worries:"Spare parts running short.",
        openQuestions:["Whether to share rent on a bigger bench."],
        evidenceRefs:["mem_kiosk"],
      },
    });
    await formLivelihood({thread,memories:MEMORIES,experienceStore:experience,modelAdapter:adapter,asOf:AT});
    assert.equal(calls.length,1);
    assert.deepEqual(calls[0].responseSchema.required,["situation"],"does not re-ask for skills already admitted");
    assert.equal(calls[0].input.skills?.length,1,"passes existing childhood skills into livelihood formation");
    assert.equal(experience.listCurrentSkills(SELF).length,1,"keeps admitted v4 skills without duplicating");
    const life=experience.getCurrentLivelihood(SELF);
    assert.equal(life.place,"A radio repair stall in Merkato, Addis Ababa, Ethiopia");
    assert.match(life.placeRef,/^wpl_/u);
  }));

test("after re-genesis epoch, formLivelihood records once under an epoch-scoped sourceRef instead of colliding with v3 formative_reflection",
  world(async({experience,thread})=>{
    // Prior v3 life formed livelihood and skill with source_ref = "formative_reflection".
    experience.recordSkill({
      threadId:SELF,skillId:"skl_v3_old",status:"current",
      skill:{skill:"Reading museum captions",how:"Practised in v3."},
      evidenceRefs:["mem_kiosk"],formedBy:"formative_reflection",sourceRef:"formative_reflection",asOf:"2026-11-28T10:00:00.000Z",
    });
    experience.recordLivelihood({
      threadId:SELF,evidenceRefs:["mem_kiosk"],formedBy:"formative_reflection",
      sourceRef:"formative_reflection",asOf:"2026-11-28T10:00:00.000Z",
      livelihood:{now:"Old v3 library days.",place:"Abrehot Library, Addis Ababa, Ethiopia",placeRef:"wpl_old_lib",
        rhythm:"Every morning.",hopes:"x",worries:"y",openQuestions:[]},
    });
    // Retract v3 via life epoch (append-only; v3 row stays in thread_livelihood).
    const epoch="2026-12-22T00:00:00.000Z";
    experience.recordLifeEpoch({threadId:SELF,startedAt:epoch,reason:"pilot_re_genesis",recordedAt:epoch});
    assert.equal(experience.getCurrentLivelihood(SELF),null,"v3 livelihood is hidden after life epoch");

    const {calls,adapter}=answer({
      skills:[{skill:"Bicycle wheel truing",how:"Fixed neighbourhood bikes in Akaki Kality.",evidenceRefs:["mem_kiosk"]}],
      situation:{
        now:"I repair bicycles six days a week at a workshop in Akaki Kality.",
        place:"A bicycle repair shop in Akaki Kality, Addis Ababa, Ethiopia",
        rhythm:"Monday to Saturday mornings and afternoons.",
        hopes:"Steady customers.",worries:"Rising spoke prices.",openQuestions:[],
        evidenceRefs:["mem_kiosk"],
      },
    });
    // Retract old skill so needSkills exercises recordSkill too, then call formLivelihood twice.
    experience.recordSkill({
      threadId:SELF,skillId:"skl_v3_old",status:"let_go",
      skill:{skill:"Reading museum captions",how:"Retracted."},
      evidenceRefs:["mem_kiosk"],formedBy:"consolidation",sourceRef:"pilot_re_genesis_retract",asOf:epoch,
    });
    await formLivelihood({thread,memories:MEMORIES,experienceStore:experience,modelAdapter:adapter,asOf:"2026-12-22T09:00:00.000Z"});
    await formLivelihood({thread,memories:MEMORIES,experienceStore:experience,modelAdapter:adapter,asOf:"2026-12-22T12:00:00.000Z"});
    assert.equal(calls.length,1,"formLivelihood must run exactly once per life epoch, never loop");
    const after=experience.getCurrentLivelihood(SELF);
    assert.equal(after?.revision,2,"records a new revision beside preserved v3 revision 1");
    assert.equal(after?.place,"A bicycle repair shop in Akaki Kality, Addis Ababa, Ethiopia");
    assert.equal(experience.listCurrentSkills(SELF).length,1,"new epoch skill records cleanly beside v3 skill");
  }));

test("formLivelihood immediately resolves a newly named workplace into known World places for planning",
  world(async({experience,livedNow,thread})=>{
    const BAKERY="An injera bakery in Akaki Kality, Addis Ababa, Ethiopia";
    const {adapter}=answer({
      skills:[{skill:"Stacking injera bundles",how:"Before sunrise three mornings a week.",evidenceRefs:["mem_kiosk"]}],
      situation:{
        now:"I work three mornings a week at an injera bakery in Akaki Kality.",
        place:BAKERY,rhythm:"Three mornings a week before sunrise.",
        hopes:"Steadier work.",worries:"Missing shifts.",openQuestions:[],evidenceRefs:["mem_kiosk"],
      },
    });
    await formLivelihood({thread,memories:MEMORIES,experienceStore:experience,livedNowStore:livedNow,modelAdapter:adapter,asOf:AT});
    const life=experience.getCurrentLivelihood(SELF);
    const knownPlace=livedNow.getWorldPlace(SELF,life.placeRef,{required:false});
    assert.ok(knownPlace,"newly named livelihood place must be resolved immediately into world_places");
    assert.equal(knownPlace.displayName,"An injera bakery in Akaki Kality");
    assert.equal(knownPlace.locality,"Addis Ababa");
    assert.ok(livedNow.listKnownPlaces(SELF).some(p=>p.ref===life.placeRef),
      "workplace must appear in thread_known_places for Flight Plan availablePlaces");
    const forPlan=livelihoodForPlanning({experienceStore:experience,livedNowStore:livedNow,threadId:SELF});
    assert.equal(forPlan.placeRef,life.placeRef,"livelihoodForPlanning exposes workplace by placeRef immediately");
    assert.equal(forPlan.placeName,"An injera bakery in Akaki Kality");
    assert.equal(forPlan.newPlace,undefined,"resolved workplace no longer requires newPlace discovery");
  }));

test("when city waysOfGoing is active, resolveNewPlaces defers zero-gap timing to O6 enactJourneys and checkPlanTravel",
  world(async({livedNow,thread})=>{
    const home=livedNow.resolvePlace({threadId:SELF,name:"Kirkos",city:"Addis Ababa",country:"Ethiopia",kind:"place"}).place;
    const journeyDb=new DatabaseSync(":memory:");
    createJourneyTables(journeyDb);
    const facts=journeyFacts(journeyDb);
    const officeName="A municipal office in Bole, Addis Ababa, Ethiopia";
    configureJourneys({
      facts,
      route:async()=>({ms:15*60_000,distanceM:4200,
        from:{lat:9.0025,long:38.763},to:{lat:9.0319,long:38.738},
        source:{provider:"google-routes",travelMode:"DRIVE"}}),
    });
    try{
      const plan=await formPersonalLivedPlan({
        threadId:SELF,authoredAt:"2026-12-23T03:00:00.000Z",horizonEnd:"2026-12-23T12:00:00.000Z",
        worldTimeZone:"Africa/Addis_Ababa",startingPlaceRef:home.ref,availablePlaceRefs:[home.ref],
        sourceReferences:["evt_o6_new_place"],
        sourceStores:{
          worldStore:{getThread:()=>thread},identityStore:{getCurrentIdentityView:()=>({threadId:SELF,assertions:[]})},
          semanticStateStore:{listCurrentState:()=>[]},memoryStore:{listCurrentMemories:()=>[]},
          situatedLifeStore:{listCurrentPlaceEpisodes:()=>[],listCurrentLifeRelations:()=>[]},
          livedNowStore:livedNow,
        },
        modelAdapter:{async invoke(){
          return {output:{result:{stops:[
            {startAt:"2026-12-23T03:00:00.000Z",endAt:"2026-12-23T05:00:00.000Z",physicalPlaceRef:home.ref,
              presenceMode:"physical",wakefulness:"awake",mediatedContext:"",activity:"Eat and prepare for work",
              outwardActivity:"eating",purpose:"Start the morning",travelFromPrevious:"",wayOfGoing:""},
            {startAt:"2026-12-23T05:00:00.000Z",endAt:"2026-12-23T12:00:00.000Z",physicalPlaceRef:officeName,
              presenceMode:"physical",wakefulness:"awake",mediatedContext:"",activity:"Sort municipal enquiry records",
              outwardActivity:"working at a desk",purpose:"Work day",travelFromPrevious:"Take a minibus taxi to the office.",wayOfGoing:"minibus taxi"},
          ]},evidenceRefs:[],conflictingMotives:[],uncertainty:null},provenance:{provider:"fixture",modelId:"day"}};
        }},
      });
      assert.equal(plan.stops.length,2);
      assert.match(plan.stops[1].physicalPlaceRef,/^wpl_/u,"new destination resolved to World placeRef");
      assert.ok(Date.parse(plan.stops[1].startAt)>Date.parse(plan.stops[0].endAt),
        "O6 enactJourneys shifted arrival forward instead of resolveNewPlaces rejecting the zero-gap stop");

      // Without a valid wayOfGoing (and with zero gap), checkPlanTravel still refuses.
      await assert.rejects(formPersonalLivedPlan({
        threadId:SELF,authoredAt:"2026-12-23T03:00:00.000Z",horizonEnd:"2026-12-23T12:00:00.000Z",
        worldTimeZone:"Africa/Addis_Ababa",startingPlaceRef:home.ref,availablePlaceRefs:[home.ref],
        sourceReferences:["evt_o6_no_way"],
        sourceStores:{
          worldStore:{getThread:()=>thread},identityStore:{getCurrentIdentityView:()=>({threadId:SELF,assertions:[]})},
          semanticStateStore:{listCurrentState:()=>[]},memoryStore:{listCurrentMemories:()=>[]},
          situatedLifeStore:{listCurrentPlaceEpisodes:()=>[],listCurrentLifeRelations:()=>[]},
          livedNowStore:livedNow,
        },
        modelAdapter:{async invoke(){
          return {output:{result:{stops:[
            {startAt:"2026-12-23T03:00:00.000Z",endAt:"2026-12-23T05:00:00.000Z",physicalPlaceRef:home.ref,
              presenceMode:"physical",wakefulness:"awake",mediatedContext:"",activity:"At home",
              outwardActivity:"resting",purpose:"Morning",travelFromPrevious:"",wayOfGoing:""},
            {startAt:"2026-12-23T05:00:00.000Z",endAt:"2026-12-23T12:00:00.000Z",physicalPlaceRef:"A workshop in Bole, Addis Ababa, Ethiopia",
              presenceMode:"physical",wakefulness:"awake",mediatedContext:"",activity:"Work",
              outwardActivity:"working",purpose:"Work",travelFromPrevious:"Go there.",wayOfGoing:""},
          ]},evidenceRefs:[],conflictingMotives:[],uncertainty:null},provenance:{provider:"fixture",modelId:"day"}};
        }},
      }),/without elapsed transit time/u);
    }finally{
      configureJourneys({});
      journeyDb.close();
    }
  }));

test("structured newPlace { name, city, country } resolves workplaces and Flight Plan destinations without comma splitting",
  world(async({experience,livedNow,thread})=>{
    const {adapter}=answer({
      skills:[{skill:"Organising municipal records",how:"Sorting enquiry logs.",evidenceRefs:["mem_kiosk"]}],
      situation:{
        now:"I sort municipal enquiry files.",
        place:null,
        newPlace:{name:"A municipal office",city:"Addis Ababa",country:"Ethiopia"},
        rhythm:"Weekdays.",hopes:"Steady post.",worries:"Backlogs.",openQuestions:[],evidenceRefs:["mem_kiosk"],
      },
    });
    await formLivelihood({thread,memories:MEMORIES,experienceStore:experience,livedNowStore:livedNow,modelAdapter:adapter,asOf:AT});
    const life=experience.getCurrentLivelihood(SELF);
    const office=livedNow.getWorldPlace(SELF,life.placeRef,{required:false});
    assert.ok(office,"structured livelihood newPlace resolved immediately into world_places");
    assert.equal(office.placeKind,"place","structured { name, city, country } never misclassifies a workplace as a city");
    assert.equal(office.displayName,"A municipal office");
    assert.equal(office.locality,"Addis Ababa");
    assert.equal(office.country,"Ethiopia");

    // Structured stop.newPlace in Flight Plan (specific place + whole city) with physicalPlaceRef: "".
    const home=livedNow.resolvePlace({threadId:SELF,name:"Kirkos",city:"Addis Ababa",country:"Ethiopia",kind:"place"}).place;
    const journeyDb=new DatabaseSync(":memory:");
    createJourneyTables(journeyDb);
    const facts=journeyFacts(journeyDb);
    configureJourneys({
      facts,
      route:async()=>({ms:12*60_000,distanceM:3500,
        from:{lat:9.0025,long:38.763},to:{lat:9.0319,long:38.738},
        source:{provider:"google-routes",travelMode:"DRIVE"}}),
    });
    try{
      const plan=await formPersonalLivedPlan({
        threadId:SELF,authoredAt:"2026-12-23T03:00:00.000Z",horizonEnd:"2026-12-23T12:00:00.000Z",
        worldTimeZone:"Africa/Addis_Ababa",startingPlaceRef:home.ref,availablePlaceRefs:[home.ref],
        sourceReferences:["evt_structured_new_place"],
        sourceStores:{
          worldStore:{getThread:()=>thread},identityStore:{getCurrentIdentityView:()=>({threadId:SELF,assertions:[]})},
          semanticStateStore:{listCurrentState:()=>[]},memoryStore:{listCurrentMemories:()=>[]},
          situatedLifeStore:{listCurrentPlaceEpisodes:()=>[],listCurrentLifeRelations:()=>[]},
          livedNowStore:livedNow,
        },
        modelAdapter:{async invoke(){
          return {output:{result:{stops:[
            {startAt:"2026-12-23T03:00:00.000Z",endAt:"2026-12-23T05:00:00.000Z",physicalPlaceRef:home.ref,newPlace:null,
              presenceMode:"physical",wakefulness:"awake",mediatedContext:"",activity:"Eat breakfast",
              outwardActivity:"eating",purpose:"Morning",travelFromPrevious:"",wayOfGoing:""},
            {startAt:"2026-12-23T05:00:00.000Z",endAt:"2026-12-23T12:00:00.000Z",physicalPlaceRef:"",
              newPlace:{name:"A neighbourhood tailoring shop",city:"Addis Ababa",country:"Ethiopia"},
              presenceMode:"physical",wakefulness:"awake",mediatedContext:"",activity:"Pick up a mended coat",
              outwardActivity:"visiting a shop",purpose:"Errand",travelFromPrevious:"Take a minibus taxi.",wayOfGoing:"minibus taxi"},
          ]},evidenceRefs:[],conflictingMotives:[],uncertainty:null},provenance:{provider:"fixture",modelId:"day"}};
        }},
      });
      const resolvedShop=livedNow.getWorldPlace(SELF,plan.stops[1].physicalPlaceRef,{required:false});
      assert.equal(resolvedShop.placeKind,"place");
      assert.equal(resolvedShop.displayName,"A neighbourhood tailoring shop");
      assert.equal(resolvedShop.locality,"Addis Ababa");
      assert.ok(Date.parse(plan.stops[1].startAt)>Date.parse(plan.stops[0].endAt),"O6 timed structured newPlace journey");
    }finally{
      configureJourneys({});
      journeyDb.close();
    }
  }));

test("livelihoodPlace maps exact unique offered place labels to their refs and refuses ambiguous labels",
  world(async({experience,livedNow,thread})=>{
    const gulele=livedNow.resolvePlace({threadId:SELF,name:"Gulele",city:"Addis Ababa",country:"Ethiopia",kind:"place"}).place;
    const rooms=livedNow.resolvePlace({threadId:SELF,name:"the family's rooms in Kirkos",city:"Addis Ababa",country:"Ethiopia",kind:"place"}).place;
    const offered=[
      {ref:gulele.ref,displayName:"Gulele",placeKind:"place"},
      {ref:rooms.ref,displayName:"the family's rooms in Kirkos",placeKind:"place"},
      {ref:"wpl_dup_1",displayName:"a café",placeKind:"place"},
      {ref:"wpl_dup_2",displayName:"a café",placeKind:"place"},
    ];

    // 1. Exact unique label in situation.place ("Gulele") resolves to its offered ref.
    const {adapter:a1}=answer({
      skills:[{skill:"Painting ironwork",how:"Small local jobs.",evidenceRefs:["mem_kiosk"]}],
      situation:{now:"I take odd jobs around Gulele.",place:"Gulele",newPlace:null,
        rhythm:"When jobs come.",hopes:"Steadier work.",worries:"Slow weeks.",openQuestions:[],evidenceRefs:["mem_kiosk"]},
    });
    await formLivelihood({thread,memories:MEMORIES,places:offered,experienceStore:experience,livedNowStore:livedNow,modelAdapter:a1,asOf:AT});
    assert.equal(experience.getCurrentLivelihood(SELF)?.placeRef,gulele.ref,
      "exact unique offered displayName maps to its existing placeRef");

    // 2. Offered displayName placed inside structured newPlace reuses the existing ref instead of creating a duplicate.
    const epoch2="2026-12-01T00:00:00.000Z";
    experience.recordLifeEpoch({threadId:SELF,startedAt:epoch2,reason:"pilot_re_genesis",recordedAt:epoch2});
    const {adapter:a2}=answer({
      skills:[],
      situation:{now:"Helping at home while preparing for university.",place:null,
        newPlace:{name:"the family's rooms in Kirkos",city:"Addis Ababa",country:"Ethiopia"},
        rhythm:"Daily at home.",hopes:"University.",worries:"Costs.",openQuestions:[],evidenceRefs:["mem_kiosk"]},
    });
    await formLivelihood({thread,memories:MEMORIES,places:offered,experienceStore:experience,livedNowStore:livedNow,modelAdapter:a2,asOf:"2026-12-01T09:00:00.000Z"});
    assert.equal(experience.getCurrentLivelihood(SELF)?.placeRef,rooms.ref,
      "offered displayName inside newPlace reuses the admitted ref");

    // 3. Ambiguous label ("a café") never guesses and leaves placeRef null.
    const epoch3="2026-12-10T00:00:00.000Z";
    experience.recordLifeEpoch({threadId:SELF,startedAt:epoch3,reason:"pilot_re_genesis",recordedAt:epoch3});
    const {adapter:a3}=answer({
      skills:[],
      situation:{now:"Helping at a café.",place:"a café",newPlace:null,
        rhythm:"Mornings.",hopes:"Steady shifts.",worries:"None.",openQuestions:[],evidenceRefs:["mem_kiosk"]},
    });
    await formLivelihood({thread,memories:MEMORIES,places:offered,experienceStore:experience,livedNowStore:livedNow,modelAdapter:a3,asOf:"2026-12-10T09:00:00.000Z"});
    assert.equal(experience.getCurrentLivelihood(SELF)?.placeRef,null,
      "ambiguous offered label must never guess a placeRef");
  }));
