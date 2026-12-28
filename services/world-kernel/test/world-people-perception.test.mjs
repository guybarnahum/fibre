import {installedWorldStateStorage} from "./support/world-state-storage-fixture.mjs";
import assert from "node:assert/strict";
import { mkdtempSync,readFileSync,rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { openWorldStore } from "../src/persistence.mjs";
import { openLivedExperienceStore } from "../src/lived-experience-store.mjs";
import { createWorldEnvironmentOpportunity } from "../src/world-environment-opportunity.mjs";
import { featuredLately,featuringOf,peopleHere } from "../src/world-people-perception.mjs";
import { normalizeStory } from "../src/lived-experience-story-normalization.mjs";

const AT="2026-12-23T08:10:00.000Z";
const DUE="2026-12-23T08:11:00.000Z";
const ALMAZ="world_person:person_pl_almaz01";
const person=(personId,displayName,extra={})=>({personId,entityRef:`world_person:${personId}`,displayName,role:"keeps the coffee room",
  manner:"Quick with a joke, slow with credit.",visibility:"public",holds:[],recentFacts:[],...extra});
const view=(meaning,concerns)=>({domain:"self_authored_identity",kind:"view",status:"current",meaning,concerns});

test("the people here are offered by key, their views only where they touch one this Thread holds, with what was shown of them lately", () => {
  const stories=[{occurredAt:"2026-12-20T08:00:00.000Z",story:{beats:[{kind:"occurrence",text:"Almaz raises the price of a second cup.",featuring:[ALMAZ]}]}},
    {occurredAt:"2026-11-01T08:00:00.000Z",story:{beats:[{kind:"occurrence",text:"Too old to count.",featuring:[ALMAZ]}]}}];
  const livedNowStore={listPresentWorldPeople:({hereRef,timeZone})=>hereRef==="venue_cafe"&&timeZone==="Africa/Addis_Ababa"?[
    person("person_pl_almaz01","Almaz Tadesse",{holds:[{claim:"Credit ruins a shop.",concerns:["money_and_property"]},{claim:"Saints keep a house.",concerns:["faith_and_practice"]}],
      recentFacts:[{fact:"Her landlord raised the rent."}]}),
    person("person_hh_grandpa01","Tesfa",{role:"grandfather",visibility:"private",ownerThreadId:"thr_a"})]:[]};
  const identityStore={getCurrentIdentityView:()=>({assertions:[view("Debts should be paid on time.",["money_and_property"])]})};
  const here=peopleHere({livedNowStore,identityStore,stories,viewerThreadId:"thr_a",hereRef:"venue_cafe",at:AT,timeZone:"Africa/Addis_Ababa"});
  assert.deepEqual(here.input.map(p=>[p.key,p.name??null,p.holds??null,p.seenBefore,p.household??false]),
    [["p1",null,["Credit ruins a shop."],1,false],["p2","Tesfa",null,0,true]],"a regular is unnamed until learned; its own household by name");
  assert.deepEqual(here.input[0].withThisPersonLately,["Almaz raises the price of a second cup."]);
  assert.deepEqual(here.input[0].lifeLately,["Her landlord raised the rent."]);
  assert.doesNotMatch(JSON.stringify(here.input),/person_pl_|person_hh_|world_person:/u,"no opaque ids reach the World's words");
  assert.deepEqual(featuringOf(["p1"],here.refs),[ALMAZ]);
  assert.deepEqual(featuringOf(undefined,here.refs),[]);
  assert.throws(()=>featuringOf(["p9"],here.refs),/not here/u);
  assert.throws(()=>featuringOf(["p1","p1"],here.refs),/twice/u);
  assert.equal(peopleHere({livedNowStore,viewerThreadId:"thr_a",hereRef:null,at:AT,timeZone:"Africa/Addis_Ababa"}).input.length,0);
  assert.equal(featuredLately({stories,at:AT}).get(ALMAZ).length,1,"only the last two weeks count");
  // A guest at another's home does not know its household's names.
  const guest=peopleHere({livedNowStore,identityStore,stories,viewerThreadId:"thr_guest",hereRef:"venue_cafe",at:AT,timeZone:"Africa/Addis_Ababa"});
  assert.deepEqual([guest.input[1].name??null,guest.input[1].theirHousehold],[null,true]);
  // Shared with another possible observer: nothing private to one Thread.
  const shared=peopleHere({livedNowStore,identityStore,stories,viewerThreadId:"thr_a",hereRef:"venue_cafe",at:AT,timeZone:"Africa/Addis_Ababa",shared:true});
  assert.ok(shared.input.every(p=>p.name===undefined&&p.holds===undefined&&p.seenBefore===undefined&&p.withThisPersonLately===undefined));
});

test("only a World occurrence can feature World people, and only by their World entity", () => {
  const ids=new Set(["thr_a"]);
  const ok=normalizeStory({beats:[{actorThreadId:null,kind:"occurrence",text:"Almaz laughs.",featuring:[ALMAZ]}]},ids);
  assert.deepEqual(ok.beats[0].featuring,[ALMAZ]);
  assert.throws(()=>normalizeStory({beats:[{actorThreadId:"thr_a",kind:"utterance",text:"Hi",featuring:[ALMAZ]}]},ids),/World occurrence or a stretch/u);
  assert.throws(()=>normalizeStory({beats:[{actorThreadId:null,kind:"occurrence",text:"x",featuring:["thread:thr_a"]}]},ids),/World occurrence or a stretch/u);
});

test("a happening at a place can come from a regular who is there, and the story keeps who it came from", async () => {
  const seed=JSON.parse(readFileSync(new URL("../../../fixtures/threads/mina.thread.json",import.meta.url),"utf8"));
  const directory=mkdtempSync(join(tmpdir(),"fibre-world-people-seen-"));
  const storage=installedWorldStateStorage(join(directory,"world.sqlite"));
  const world=openWorldStore(storage);
  const thread=structuredClone(seed);thread.threadId="thr_seen_a";thread.provenance.lastEventId="evt_seen_a";
  world.seedThread(thread);world.close();
  const situation={threadId:thread.threadId,situationId:"sit_seen_a",establishedAt:AT,phase:"at_place",
    location:{kind:"place",placeRef:"wpl_cafe"},activity:"Drinking coffee.",outwardActivity:"drinking coffee"};
  const experience=openLivedExperienceStore(storage);
  try{
    experience.enqueueEnvironmentalOpportunity({threadId:thread.threadId,situationId:situation.situationId,dueAt:DUE,kind:"stay"});
    const inputs=[],attentionInputs=[],talkInputs=[],learned=[],logs=[];
    const process=createWorldEnvironmentOpportunity({
      experienceStore:experience,
      livedNowStore:{
        getSituation:()=>structuredClone(situation),getCurrentSituation:()=>structuredClone(situation),
        getWorldPlace:()=>({ref:"wpl_cafe",displayName:"the coffee rooms",timeZone:"Africa/Addis_Ababa",
          physicalVenue:{ref:"venue_cafe",displayName:"the coffee rooms",locality:null,country:"Ethiopia"}}),
        listCurrentVenueSituations:()=>[structuredClone(situation)],
        listRecentCurrentSituations:()=>[structuredClone(situation)],
        listPresentWorldPeople:()=>[person("person_pl_almaz01","Almaz Tadesse")],
        learnWorldPersonName:(input)=>learned.push(input),
        getPreviousSituation:()=>null,
      },
      worldReader:{getThread:()=>structuredClone(thread)},
      semanticStateStore:{listCurrentState:()=>[]},memoryStore:{listCurrentMemories:()=>[]},
      modelAdapter:{async invoke(request){
        if(request.clientRequestId.startsWith("world-initial-opportunity_")){
          inputs.push(request.input);
          return {output:{likelihood:1,occurrenceText:"The woman at the counter sets down a second cup and names its new price.",
            potentialObserverThreadIds:[thread.threadId],ambience:{texture:"Cups and steam.",sound:"murmur",crowding:"few",light:"soft",warmth:"warm"},
            leavesMark:null,markLasts:null,heardAroundHere:false,featuring:["p1"],addresses:"p1"}};
        }
        if(request.promptRef?.startsWith("encounter.world-talk")){
          talkInputs.push(request.input);
          return {output:{says:"Yes, the usual, thank you.",goesOn:true,struck:"admire",happenings:[{happened:"credited",by:"them",account:"She remembered my usual."}]}};
        }
        if(request.promptRef?.startsWith("world.person-reply")){
          return {output:{says:"Almaz, by the way. You come every morning now.",ends:true,givesName:true}};
        }
        if(request.clientRequestId.startsWith("encounter-experience_")){
          return {output:{experienceText:"She knew my usual."},provenance:{provider:"fixture",modelId:"experience"}};
        }
        attentionInputs.push({input:request.input,schema:request.responseSchema});
        return {output:{outcome:"noticed",experienceText:"I notice the price.",passedReason:null,
          happenings:[{key:"p1",happened:"overlooked",by:"them",account:"She served the man behind me first."}]},provenance:{provider:"fixture",modelId:"attention"}};
      }},
      now:()=>DUE,log:(line)=>logs.push(line),
    });
    const run=await process.runOnce();
    assert.equal(run.failed,0,JSON.stringify(run.results));
    assert.equal(inputs[0].peopleHere[0].role,"keeps the coffee room");
    assert.equal(inputs[0].peopleHere[0].name,undefined,"a regular is not named before the Thread learns the name");
    const [story]=experience.listEncounterStories(thread.threadId);
    assert.deepEqual(story.story.beats[0].featuring,[ALMAZ]);
    // Felt: the Thread's own attention reads what she showed it, as it knows her.
    assert.deepEqual(attentionInputs[0].input.peopleInIt,[{key:"p1",as:"keeps the coffee room"}]);
    assert.doesNotMatch(JSON.stringify(attentionInputs[0].input),/world_person:|person_pl_/u,"no World ids reach the Thread");
    assert.deepEqual(logs,[]);
    const regard=experience.listPerceivedRegard(thread.threadId,ALMAZ,{before:"2027-01-01T00:00:00.000Z"});
    assert.deepEqual(regard.map(r=>[r.act,r.actorThreadId]).sort(),[["credited",ALMAZ],["overlooked",ALMAZ]]);
    // Addressed and noticed: it answered her, she gave her name, and the talk is a story it lives back.
    assert.equal(talkInputs[0].them,"keeps the coffee room","the Thread knows her only as she is seen, until she says her name");
    const talked=experience.listEncounterStories(thread.threadId).find(item=>item.story.beats.some(beat=>beat.kind==="utterance"));
    assert.deepEqual(talked.story.beats.map(beat=>beat.kind),["occurrence","utterance","occurrence"]);
    assert.equal(learned.length,1,"a name given is learned");
  }finally{experience.close();rmSync(directory,{recursive:true,force:true});}
});
