// A glance: what a Thread takes in on entering a place. World lists a few
// things it could take in now (people present, books within reach) in the
// order its eye falls on them; the Thread looks over them all and may take
// up one, wherever it falls. Everything else was seen and passed. World
// orders the list by the scene and the moment, never by what this Thread
// cares about.
import { situationInMind } from "./situation-in-mind.mjs";
import { memoryInMind } from "./memory-in-mind.mjs";
import { promptRequest } from "./cognition-prompts.mjs";
import { queueThreadExperienceConsolidation } from "./lived-experience-consolidation-queue.mjs";
import { createEncounterVisualization } from "./lived-encounter-visualization.mjs";
import { assertPlainObject, canonicalJson, sha256 } from "./persistence-common.mjs";
import { learningFromReading } from "./knowledge.mjs";
import { readSitting, sittingBytes } from "./reading-sitting.mjs";
import { regardOfOther } from "./social-body.mjs";
import { socialBodyLoci } from "./lived-now-regulation.mjs";
import { ENGAGEMENT_READINGS } from "./engagement.mjs";
import { HAPPENED_WORDS, STRUCK_WORDS } from "./vicarious.mjs";
import { HELD_QUESTIONS } from "./reading-closure.mjs";
import { recognitionOf } from "./encounters.mjs";

const DAY_MS=86_400_000;
// A library's shelves by subject (W1): each filled once from the public-domain
// catalogue the first time anyone passes it, and then kept. Which catalogue
// page fills a shelf is World's, fixed by the venue, so libraries differ.
export const LIBRARY_SHELVES=Object.freeze([
  {topic:"adventure",name:"adventure"},{topic:"science",name:"science"},
  {topic:"technology",name:"technology"},{topic:"history",name:"history"},
  {topic:"religion",name:"religion"},{topic:"philosophy",name:"philosophy"},
  {topic:"poetry",name:"poetry"},{topic:"children",name:"children's books"},
  {topic:"humor",name:"humour"},{topic:"travel",name:"travel"},
  {topic:"art",name:"art"},{topic:"detective",name:"mysteries"},
].map(Object.freeze));
const SHELF_PAGES=4;
// Modern works a reading place also keeps (ADR-0042 §6), each in its own
// corner, only where the catalogue holds that kind: the week's news on a
// table, set anew each week, and a reference corner, filled once.
const MODERN_SECTIONS=Object.freeze([
  {kind:"news",where:"on the newspaper table",section:(week)=>`table:week-${week}`,pages:8},
  {kind:"article",where:"in the reference corner",section:()=>"reference",pages:4},
].map(Object.freeze));
const WHAT=Object.freeze({article:"an article",news:"a news piece",abstract:"a paper's abstract",transcript:"a talk, written down",
  story:"a short story",essay:"an essay",play:"a play",discussion:"a discussion, written down"});
// The rack a place keeps by what it is (ADR-0042 venue shelves): a café its
// reading rack of news, stories, essays and talk; a library its stories and
// plays. By the place, never by the Thread.
const VENUE_RACKS=Object.freeze([
  {when:(affordances)=>affordances.includes("Coffee"),shelf:"cafe",where:"on the café's reading rack"},
  {when:()=>true,shelf:"fiction",where:"on the stories and plays shelf"},
].map(Object.freeze));
const RETURNS_DAYS=7;
const BOOKS_IN_REACH=4;
const MAX_ITEMS=6;
const CATALOGUE_PAGES=60;

// A venue whose admitted affordances include reading has shelves.
export function holdsBooks(place){
  return typeof place?.physicalVenue?.ref==="string"&&(place.affordances??[]).includes("Reading");
}

// Fill a section once from the catalogue and keep it. If the catalogue cannot
// be reached, the section stays unfilled and nothing is invented; a later
// visitor fills it.
async function sectionHoldings({venueRef,section,query,catalogue,experienceStore,at,warn}){
  const held=experienceStore.listVenueHoldings(venueRef,section);
  if(held.length>0||catalogue===null)return held;
  let works;
  // Nothing appears before it was published: the World's now bounds the catalogue.
  try{works=await catalogue.listWorks({...query,language:"en",before:at});}
  catch(error){
    warn(JSON.stringify({event:"venue-holdings-unavailable",venueRef,section,
      message:String(error?.message??error).slice(0,160)}));
    return held;
  }
  return works.length===0?held:experienceStore.recordVenueHoldings({venueRef,section,works:works.slice(0,32),at});
}

const pick=(seed,count)=>Number.parseInt(sha256(canonicalJson(seed)).slice(0,8),16)%count;
const weekOf=(at)=>Math.floor(Date.parse(at)/(7*DAY_MS));

// The display table near the entrance: set anew each week from across the
// catalogue, as a librarian would, by the venue and the week.
export async function displayHoldings({venueRef,catalogue,experienceStore,at,warn=console.warn}){
  const week=weekOf(at);
  return sectionHoldings({venueRef,section:`display:week-${week}`,query:{page:1+pick([venueRef,week],CATALOGUE_PAGES)},
    catalogue,experienceStore,at,warn});
}

// What is within reach on one visit (W1): the week's display, the one shelf
// this walk happens to pass (by the venue and the moment, never by what the
// Thread cares about), and the returns cart of books others read here lately.
export async function booksWithinReach({venueRef,threadId,catalogue,experienceStore,at,affordances=[],warn=console.warn}){
  const display=await displayHoldings({venueRef,catalogue,experienceStore,at,warn});
  const shelf=LIBRARY_SHELVES[pick([venueRef,at,"shelf"],LIBRARY_SHELVES.length)];
  const shelved=await sectionHoldings({venueRef,section:`shelf:${shelf.topic}`,
    query:{page:1+pick([venueRef,shelf.topic],SHELF_PAGES),topic:shelf.topic},catalogue,experienceStore,at,warn});
  const returns=experienceStore.listVenueReturns?.(venueRef,{exceptThreadId:threadId,
    since:new Date(Date.parse(at)-RETURNS_DAYS*DAY_MS).toISOString()})??[];
  const week=weekOf(at);
  const modern=[];
  for(const corner of MODERN_SECTIONS){
    if(!(catalogue?.kinds??[]).includes(corner.kind))continue;
    const holdings=await sectionHoldings({venueRef,section:corner.section(week),
      query:{page:1+pick([venueRef,corner.kind,week],corner.pages),kind:corner.kind},catalogue,experienceStore,at,warn});
    modern.push(Object.freeze({where:corner.where,holdings}));
  }
  // And the rack this kind of place keeps, when the catalogue holds stories.
  if((catalogue?.kinds??[]).includes("story")){
    const rack=VENUE_RACKS.find(item=>item.when(affordances));
    const holdings=await sectionHoldings({venueRef,section:`rack:${rack.shelf}:week-${week}`,
      query:{page:1+pick([venueRef,rack.shelf,week],4),shelf:rack.shelf},catalogue,experienceStore,at,warn});
    modern.push(Object.freeze({where:rack.where,holdings}));
  }
  return Object.freeze({display,shelf:Object.freeze({name:shelf.name,holdings:shelved}),returns,modern:Object.freeze(modern)});
}

const order=(seed,key)=>sha256(canonicalJson([seed,key]));
const author=(work)=>work.authors.map(item=>item.name).join(" and ")||"an unknown author";

// A readable work within reach. A modern one says what it is and when it
// appeared; a book is simply a book.
function bookItem(holding,where="on the display table"){
  const what=WHAT[holding.work.kind];
  return {kind:"book",ref:holding.holdingRef,where,
    title:holding.work.title,by:author(holding.work),about:holding.work.subjects.slice(0,3),
    ...(what?{what}:{}),...(what&&holding.work.publishedAt?{published:String(holding.work.publishedAt).slice(0,10)}:{})};
}

// What it already knows of a book it comes upon by chance (ADR-0045 `recognitionOf`):
// one read through, or begun and put aside, it recognizes. A World fact;
// whether it takes it up again is its own.
export function knownBooks({items,experienceStore,threadId}){
  return items.map(item=>{
    if(item.kind!=="book"||item.yours)return item;
    const holding=experienceStore.getVenueHolding?.(item.ref)??null;
    const rec=holding===null?null:recognitionOf({
      threadId,
      entity:{kind:"work",workRef:workRefOf(holding.work)},
      experienceStore,
    });
    return rec?.readBefore?{...item,readBefore:rec.readBefore}:item;
  });
}

// Books this Thread has been reading and means to go on with, newest first,
// each with the holding where it is kept: its own history, so it can come
// back to one.
export function booksInProgress({experienceStore,threadId,limit=3}){
  return (experienceStore.listThreadReadings?.(threadId,{limit:8})??[])
    .filter(reading=>reading.status==="reading")
    .map(reading=>({reading,holding:experienceStore.getVenueHolding?.(reading.holdingRef)??null}))
    .filter(item=>item.holding!==null).slice(0,limit);
}

// Its own books as its Body holds them on arriving (ADR-0044): one it is
// reading comes to its eye only while some pull toward it is felt (the itch
// to go on, missing it, a question it left open); one it finished, only while
// it is missed. A book it is reading that it no longer feels anything for,
// and has not opened for two weeks, it lets go: set aside, as it would have.
// Without a Body frame nothing is let go.
export const LET_GO_AFTER_DAYS=14;
export function ownBooksFelt({experienceStore,threadId,frame,at}){
  const readings=experienceStore.listThreadReadings?.(threadId,{limit:8})??[];
  const own=[];
  for(const reading of readings){
    const holding=experienceStore.getVenueHolding?.(reading.holdingRef)??null;
    if(holding===null)continue;
    const rec=recognitionOf({threadId,entity:{kind:"work",workRef:reading.workRef},frame,reading});
    if(rec.yours==="reading")own.push(holding);
    else if(rec.yours!==null)own.push({...holding,yours:rec.yours});
    else if(reading.status==="reading"&&frame!=null
      &&Date.parse(at)-Date.parse(reading.lastReadAt)>LET_GO_AFTER_DAYS*86_400_000)
      experienceStore.recordThreadReading({threadId,workRef:reading.workRef,holdingRef:reading.holdingRef,title:reading.title,
        nextByte:reading.nextByte??null,status:"set_aside",at:reading.lastReadAt});
  }
  return own;
}

// The books in progress a plan can go back to: each at a place this Thread
// knows whose venue keeps it.
export function booksToContinueAt({experienceStore,livedNowStore,threadId,placeRefs}){
  return booksInProgress({experienceStore,threadId}).flatMap(({reading,holding})=>{
    const placeRef=placeRefs.find(ref=>livedNowStore.getWorldPlace?.(threadId,ref,{required:false})
      ?.physicalVenue?.ref===holding.venueRef);
    if(placeRef===undefined)return [];
    const place=livedNowStore.getWorldPlace(threadId,placeRef,{required:false});
    return [Object.freeze({title:holding.work.title,by:author(holding.work),placeRef,
      placeName:place?.physicalVenue?.displayName??place?.displayName??null,lastReadAt:reading.lastReadAt})];
  });
}

// The book a Thread has in hand: one it is reading, at this venue, taken up
// within the last few hours and not put back. Observable, like any activity.
const IN_HAND_MS=3*3_600_000;
export function bookInHand({experienceStore,threadId,venueRef,at}){
  if(typeof venueRef!=="string")return null;
  const held=booksInProgress({experienceStore,threadId}).find(({reading,holding})=>
    holding.venueRef===venueRef&&Date.parse(at)-Date.parse(reading.lastReadAt)<=IN_HAND_MS
    &&Date.parse(reading.lastReadAt)<=Date.parse(at));
  return held===undefined?null:Object.freeze({title:held.holding.work.title,by:author(held.holding.work)});
}

// World's list for one entered scene: a book from each place within reach
// (the display, the shelf this walk passes, the returns cart; which ones, by
// the scene and the moment) and the people present, interleaved where the eye
// falls. A book this Thread has been reading here is among them, where it
// left it: its own history, not a preference.
export function glanceItems({people=[],holdings=[],shelf=null,returns=[],modern=[],venueRef,at,ownBooks=[]}){
  const seed=[venueRef,at];
  const own=ownBooks.filter(holding=>holding.venueRef===venueRef).slice(0,1);
  const taken=new Set(own.map(item=>item.work?.sourceId??item.holdingRef));
  const one=(list,where)=>{
    const choice=[...list].filter(holding=>!taken.has(holding.work?.sourceId??holding.holdingRef))
      .sort((a,b)=>order(seed,a.holdingRef).localeCompare(order(seed,b.holdingRef)))[0];
    if(choice===undefined)return [];
    taken.add(choice.work?.sourceId??choice.holdingRef);
    return [bookItem(choice,where)];
  };
  // More places within reach than the eye takes in: which it takes in is by
  // the scene and the moment.
  const found=[...one(holdings,"on the display table"),
    ...(shelf===null?[]:one(shelf.holdings,`on the ${shelf.name} shelf you are walking past`)),
    ...one(returns,"on the returns cart"),
    ...modern.flatMap(corner=>one(corner.holdings,corner.where))]
    .sort((a,b)=>order(seed,a.ref).localeCompare(order(seed,b.ref))).slice(0,BOOKS_IN_REACH-own.length);
  // Without a shelf or returns, the display offers what it can within reach.
  const more=shelf===null&&returns.length===0?[...holdings].filter(holding=>!taken.has(holding.work?.sourceId??holding.holdingRef))
    .sort((a,b)=>order(seed,a.holdingRef).localeCompare(order(seed,b.holdingRef)))
    .slice(0,BOOKS_IN_REACH-own.length-found.length).map(holding=>bookItem(holding)):[];
  const books=[...own.map(holding=>({...bookItem(holding),
    yours:holding.yours??"You have been reading this and meant to go on; it is where you left it."})),
  ...found,...more].slice(0,BOOKS_IN_REACH);
  return [...people.slice(0,MAX_ITEMS-books.length),...books]
    .sort((a,b)=>order(seed,a.ref).localeCompare(order(seed,b.ref)));
}

export async function appraiseGlance({thread,situation,venueName,items,semanticStates=[],memories=[],body=[],modelAdapter}){
  assertPlainObject("glance Thread",thread);
  const input={
    thread:{
      threadId:thread.threadId,
      name:thread.identity?.name??null,
      selfDescription:thread.identity?.selfDescription??"",
      selfModel:thread.currentState?.selfModel??"",
      stableTendencies:structuredClone(thread.genome?.textualTraits??{}),
      unresolvedIntentions:[...(thread.currentState?.unresolvedIntentions??[])],
    },
    semanticStates:semanticStates.map(state=>({domain:state.domain,dimension:state.dimension,
      target:state.target??null,state:state.state})),
    autobiographicalMemories:[...memories].slice(0,6).map(memory=>({memoryId:memory.memoryId,
      ...memoryInMind(memory)})),
    currentSituation:situationInMind(situation,{placeName:venueName}),
    body:[...body],
    glance:{arrivedAt:venueName,items:items.map(({ref,...seen},index)=>({index,...seen}))},
  };
  const invocation=await modelAdapter.invoke({
    ...promptRequest("encounter.glance",{threadId:thread.threadId}),
    cacheThrough:"autobiographicalMemories",
    input,
    responseSchema:{type:"object",additionalProperties:false,required:["focus","experienceText","passedReason"],
      properties:{
        focus:{anyOf:[{type:"integer",minimum:0,maximum:items.length-1},{type:"null"}]},
        experienceText:{anyOf:[{type:"string",minLength:1,maxLength:1200},{type:"null"}]},
        passedReason:{anyOf:[{type:"string",minLength:1,maxLength:300},{type:"null"}]},
      }},
    clientRequestId:`encounter-glance_${sha256(canonicalJson(input)).slice(0,40)}`,
  });
  const output=invocation.output;
  assertPlainObject("glance output",output);
  const focus=Number.isSafeInteger(output.focus)&&output.focus>=0&&output.focus<items.length
    &&typeof output.experienceText==="string"&&output.experienceText.trim()?output.focus:null;
  const passedReason=typeof output.passedReason==="string"&&output.passedReason.trim()
    &&!(focus!==null&&items.length===1)?output.passedReason.trim().slice(0,300):null;
  return Object.freeze({focus,experienceText:focus===null?null:output.experienceText.trim(),passedReason});
}

// What a glance leaves behind. Toward the people present (the arrival Story):
// noticed when one of them is the focus; otherwise seen and passed, with the
// Thread's reason. Taking up a book is itself an observable act: World admits
// it as a Story, and the Thread's experience of meeting the book belongs to it.
export async function admitGlance({thread,situation,arrivalStory=null,items,appraisal,
  describeSelf,experienceStore,onExperienceQueued=null}){
  const at=situation.establishedAt;
  const focused=appraisal.focus===null?null:items[appraisal.focus];
  let focusEncounterRef=null;
  const remember=async(encounterRef,experienceText)=>{
    const attention=experienceStore.recordThreadEncounterAttention({threadId:thread.threadId,encounterRef,
      situationId:situation.situationId,occurredAt:at,outcome:"noticed",experienceText});
    await queueThreadExperienceConsolidation({experienceStore,experienceRecord:attention.experience,
      queuedAt:at,onQueued:onExperienceQueued});
    return attention;
  };
  if(arrivalStory!==null&&experienceStore.getThreadEncounterAttention(thread.threadId,arrivalStory.encounterId)===null){
    if(focused?.kind==="person"){
      await remember(arrivalStory.encounterId,appraisal.experienceText);
      focusEncounterRef=arrivalStory.encounterId;
    }else{
      const passed=items.some(item=>item.kind==="person");
      experienceStore.recordThreadEncounterAttention({threadId:thread.threadId,
        encounterRef:arrivalStory.encounterId,situationId:situation.situationId,occurredAt:at,
        outcome:"not_noticed",experienceText:null,passedReason:passed?appraisal.passedReason:null});
    }
  }
  if(focused?.kind==="book"){
    const story={storyVersion:"encounter-story-v0.1",beats:[{actorThreadId:thread.threadId,kind:"action",
      text:`${describeSelf} takes "${focused.title}" by ${focused.by} from the display table.`,holdingRef:focused.ref}]};
    const encounter=experienceStore.recordEncounterStory({occurredAt:at,
      threadPresence:[{threadId:thread.threadId,situationId:situation.situationId}],
      story,visualization:createEncounterVisualization({occurredAt:at,story,
        scene:"At the display table of a library.",sourceReferences:[situation.situationId,focused.ref],
        depictedThreadRefs:[]})});
    if(experienceStore.getThreadEncounterAttention(thread.threadId,encounter.encounterId)===null){
      await remember(encounter.encounterId,appraisal.experienceText);
    }
    focusEncounterRef=encounter.encounterId;
  }
  return experienceStore.recordThreadGlance({threadId:thread.threadId,situationId:situation.situationId,
    occurredAt:at,items:items.map(({kind,ref,yours})=>({kind,ref,...(kind==="book"?{own:Boolean(yours)}:{})})),
    focus:appraisal.focus,focusEncounterRef});
}

const PASSAGE_CHARACTERS=1500;
const workRefOf=(work)=>`${work.source}:${work.sourceId}`;

// The library keeps its own copy of a book once it can (World's, never a
// Thread's), so its pages no longer depend on the catalogue being up. Best
// effort: a book it cannot fetch now is tried again another time.
export async function keepBookText({catalogue,experienceStore,holding,at}){
  const workRef=workRefOf(holding.work),title=holding.work.title??null;
  if(typeof catalogue?.fetchText!=="function"||typeof experienceStore.keepBookText!=="function")
    return Object.freeze({workRef,title,kept:false,error:"no way to keep books here"});
  if(experienceStore.keptBookText(workRef)!==null)return Object.freeze({workRef,title,kept:false,already:true});
  try{
    const {bytes,fetchedFrom}=await catalogue.fetchText({sourceId:holding.work.sourceId,textUrl:holding.work.textUrl});
    experienceStore.keepBookText({workRef,bytes,fetchedFrom,at});
    return Object.freeze({workRef,title,kept:true,fetchedFrom,bytes:bytes.length});
  }catch(error){
    const message=String(error?.message??error).slice(0,160);
    console.warn(JSON.stringify({event:"book-text-not-kept",workRef,message}));
    return Object.freeze({workRef,title,kept:false,error:message});
  }
}

// One more book within reach the library has no copy of yet, kept now, so a
// library comes to hold its own books over time. Which one turns with the
// hour, so a book whose text cannot be had (Nov 25: one 404 at every arrival)
// never stands in front of all the others.
export async function keepOneMoreBook({catalogue,experienceStore,holdings,at}){
  const missing=holdings.filter(holding=>experienceStore.keptBookText?.(workRefOf(holding.work))===null);
  if(missing.length===0)return null;
  const turn=Math.floor(Date.parse(at)/3_600_000)%missing.length;
  return keepBookText({catalogue,experienceStore,holding:missing[turn],at});
}

// For an operator: keep the library's books now, a few at a time and spaced
// out, so readings never wait on the catalogue and access is proven from
// where World runs. Says what happened to each book.
export async function keepLibraryBooks({catalogue,experienceStore,at,limit=6,pauseMs=2000,pause=(ms)=>new Promise(done=>setTimeout(done,ms))}){
  const results=[];
  for(const holding of experienceStore.listUnkeptBooks({limit})){
    if(results.length>0)await pause(pauseMs);
    results.push(await keepBookText({catalogue,experienceStore,holding,at}));
  }
  return Object.freeze({results:Object.freeze(results),library:experienceStore.libraryKeeping()});
}

// What a sitting did to the questions held about a work, as World records it.
// An index that names no held question is passed over.
export function questionsAfter({held,questions,ended}){
  const closed=new Map();
  const at=(index)=>Number.isSafeInteger(index)?held[index]??null:null;
  for(const item of Array.isArray(questions?.answered)?questions.answered:[]){
    const question=at(item?.index);
    if(question!==null&&!closed.has(question.questionId)&&typeof item.answer==="string"&&item.answer.trim())
      closed.set(question.questionId,{questionId:question.questionId,event:"answered",answer:item.answer.trim(),
        how:item.how==="worked_out"?"worked_out":"told"});
  }
  for(const index of Array.isArray(questions?.goneCold)?questions.goneCold:[]){
    const question=at(index);
    if(question!==null&&!closed.has(question.questionId))closed.set(question.questionId,{questionId:question.questionId,event:"cold"});
  }
  const still=held.filter(question=>!closed.has(question.questionId));
  if(ended){
    for(const question of still)closed.set(question.questionId,{questionId:question.questionId,event:"hanging"});
    return {opened:[],closed:[...closed.values()]};
  }
  const opened=(Array.isArray(questions?.opened)?questions.opened:[]).slice(0,1)
    .filter(item=>typeof item?.question==="string"&&item.question.trim())
    .map(item=>({question:item.question.trim(),about:Array.isArray(item.about)?item.about.filter(word=>typeof word==="string"&&word.trim()):[]}));
  for(const question of still.slice(0,Math.max(0,still.length+opened.length-HELD_QUESTIONS)))
    closed.set(question.questionId,{questionId:question.questionId,event:"forgotten"});
  return {opened,closed:[...closed.values()]};
}

// Those a reading followed, as World records them: named, in its words, each once.
function followedIn(people,knownFigures=[]){
  if(!Array.isArray(people))return [];
  const named=new Set();
  return people.slice(0,3).flatMap(person=>{
    const who=typeof person?.who==="string"?person.who.trim().replace(/\s+/gu," "):"";
    const key=who.toLowerCase();
    if(!who||who.length>60||named.has(key)||!HAPPENED_WORDS.includes(person.happened)||!STRUCK_WORDS.includes(person.struck))return [];
    named.add(key);
    const words=(value)=>typeof value==="string"?value.trim().slice(0,160):"";
    const sameAs=Number.isInteger(person.sameAs)&&person.sameAs>=0&&person.sameAs<knownFigures.length?person.sameAs:null;
    return [{who,wants:words(person.wants),fears:words(person.fears),happened:person.happened,struck:person.struck,sameAs}];
  });
}

// Reading a book one has taken up: World supplies the actual pages it reaches,
// from where this Thread left off; what it makes of them is its own. Its place
// in the book is kept, with whether it means to go on. If the pages cannot be
// fetched, nothing is read and nothing is invented.
export async function readHolding({thread,situation,holdingRef,describeSelf,catalogue,experienceStore,
  semanticStates=[],memories=[],modelAdapter,onExperienceQueued=null,body=[],felt=null}){
  const holding=experienceStore.getVenueHolding(holdingRef);
  if(holding===null||typeof catalogue?.readPassage!=="function")return null;
  const workRef=workRefOf(holding.work);
  const prior=experienceStore.getThreadReading(thread.threadId,workRef);
  const fromByte=prior?.status==="finished"?null:prior?.nextByte??null;
  const kept=experienceStore.keptBookText?.(workRef)??null;
  // A sitting: as far as its warmth toward the book so far carries it, and
  // the moments it dwells on.
  const {warmth}=regardOfOther({experienceStore,threadId:thread.threadId,other:{kind:"work",workRef},at:situation.establishedAt,
    attachmentLocus:socialBodyLoci(thread).attachment});
  let sitting;
  try{sitting=await readSitting({catalogue,holding,kept,fromByte,spanBytes:sittingBytes(warmth),maxChars:PASSAGE_CHARACTERS});}
  catch(error){
    console.warn(JSON.stringify({event:"book-pages-unavailable",holdingRef,
      message:String(error?.message??error).slice(0,160)}));
    return null;
  }
  if(sitting===null){
    console.warn(JSON.stringify({event:"book-pages-unavailable",holdingRef,message:"no text at this place in the book"}));
    return null;
  }
  const book=bookItem(holding);
  // What it has been waiting to understand about this work (ADR-0044) and the
  // best-known figures from other works it might recognize (ADR-0045 §5).
  const held=(experienceStore.heldQuestions?.(thread.threadId,{workRef,before:situation.establishedAt})??[]).slice(-HELD_QUESTIONS);
  const knownFigures=experienceStore.knownFigures?.(thread.threadId,{before:situation.establishedAt,excludeWorkRef:workRef,limit:6})??[];
  const storyContext={
    ...(held.length===0?{}:{openQuestions:held.map(({question,about})=>({question,about:[...about]}))}),
    ...(knownFigures.length===0?{}:{knownFigures:knownFigures.map(({who,from},i)=>({index:i,who,from}))}),
  };
  const input={
    thread:{threadId:thread.threadId,name:thread.identity?.name??null,
      selfDescription:thread.identity?.selfDescription??"",selfModel:thread.currentState?.selfModel??"",
      stableTendencies:structuredClone(thread.genome?.textualTraits??{})},
    semanticStates:semanticStates.map(state=>({domain:state.domain,dimension:state.dimension,
      target:state.target??null,state:state.state})),
    autobiographicalMemories:[...memories].slice(0,6).map(memory=>({memoryId:memory.memoryId,...memoryInMind(memory)})),
    currentSituation:situationInMind(situation),
    // How its own Body feels as it reads, and the book in its hands (C3).
    ...(body.length===0?{}:{body:[...body]}),
    book:{title:book.title,by:book.by,about:book.about,...(book.what?{what:book.what}:{}),
      ...(book.published?{published:book.published}:{}),...(felt===null?{}:{felt})},
    reading:{where:fromByte===null?"the first pages":"where you left off",pages:sitting.sittingSpan.approxPages,
      passages:sitting.passagesRead.map(({position,text})=>({position,text}))},
    ...(Object.keys(storyContext).length===0?{}:{story:storyContext}),
  };
  const index={type:"integer",minimum:0,maximum:HELD_QUESTIONS-1};
  const personRequired=["who","wants","fears","happened","struck",...(knownFigures.length>0?["sameAs"]:[])];
  const personProperties={who:{type:"string",minLength:1,maxLength:60},wants:{type:"string",maxLength:160},fears:{type:"string",maxLength:160},
    happened:{type:"string",enum:[...HAPPENED_WORDS]},struck:{type:"string",enum:[...STRUCK_WORDS]},
    ...(knownFigures.length>0?{sameAs:{anyOf:[{type:"integer",minimum:0,maximum:knownFigures.length-1},{type:"null"}]}}:{})};
  const invocation=await modelAdapter.invoke({
    ...promptRequest("encounter.reading",{threadId:thread.threadId}),
    cacheThrough:"autobiographicalMemories",
    input,
    responseSchema:{type:"object",additionalProperties:false,required:["experienceText","engagement","people","questions","keepReading"],
      properties:{experienceText:{type:"string",minLength:1,maxLength:1200},engagement:{type:"string",enum:[...ENGAGEMENT_READINGS]},
        people:{type:"array",maxItems:3,items:{type:"object",additionalProperties:false,required:personRequired,
          properties:personProperties}},
        questions:{type:"object",additionalProperties:false,required:["answered","opened","goneCold"],properties:{
          answered:{type:"array",maxItems:HELD_QUESTIONS,items:{type:"object",additionalProperties:false,required:["index","answer","how"],
            properties:{index,answer:{type:"string",minLength:1,maxLength:160},how:{type:"string",enum:["worked_out","told"]}}}},
          opened:{type:"array",maxItems:1,items:{type:"object",additionalProperties:false,required:["question","about"],
            properties:{question:{type:"string",minLength:1,maxLength:160},about:{type:"array",maxItems:3,items:{type:"string",minLength:1,maxLength:60}}}}},
          goneCold:{type:"array",maxItems:HELD_QUESTIONS,items:index}}},
        keepReading:{type:"boolean"}}},
    clientRequestId:`encounter-reading_${sha256(canonicalJson(input)).slice(0,40)}`,
  });
  const output=invocation.output;
  assertPlainObject("reading output",output);
  if(typeof output.experienceText!=="string"||!output.experienceText.trim())throw new TypeError("a reading needs its experience");
  if(!ENGAGEMENT_READINGS.includes(output.engagement))throw new TypeError("a reading says what in it was new to the reader");
  const at=situation.establishedAt;
  const story={storyVersion:"encounter-story-v0.1",beats:[{actorThreadId:thread.threadId,kind:"action",
    text:`${describeSelf} reads from "${book.title}".`,holdingRef}]};
  const encounter=experienceStore.recordEncounterStory({occurredAt:at,
    threadPresence:[{threadId:thread.threadId,situationId:situation.situationId}],
    story,visualization:createEncounterVisualization({occurredAt:at,story,scene:"Reading at a library table.",
      sourceReferences:[situation.situationId,holdingRef],depictedThreadRefs:[]})});
  if(experienceStore.getThreadEncounterAttention(thread.threadId,encounter.encounterId)===null){
    const attention=experienceStore.recordThreadEncounterAttention({threadId:thread.threadId,
      encounterRef:encounter.encounterId,situationId:situation.situationId,occurredAt:at,
      outcome:"noticed",experienceText:output.experienceText.trim()});
    await queueThreadExperienceConsolidation({experienceStore,experienceRecord:attention.experience,
      queuedAt:at,onQueued:onExperienceQueued});
  }
  // What it came to know (ADR-0041 W2): a subject new to it, or a step
  // further in what it held, as World fact; the Body feels it.
  const learned=learningFromReading({held:experienceStore.subjectsHeld?.(thread.threadId,{until:at})??new Map(),
    work:holding.work,continuing:prior!==null});
  if(learned!==null)experienceStore.recordKnowledge?.({threadId:thread.threadId,learning:learned.learning,
    subjects:learned.subjects,sourceKind:"book",sourceRef:workRef,at});
  // What the sitting covered and what reached it, kept with its history (ADR-0042, Dec 7).
  const sittingId=experienceStore.recordReadingSitting({threadId:thread.threadId,workRef,holdingRef,at,...sitting});
  // How the sitting felt, in the private word talk records of each turn: its
  // warmth toward the book is made of these, as toward a person (Dec 8).
  experienceStore.recordEngagementReading({threadId:thread.threadId,reading:output.engagement,sourceKind:"sitting",
    sourceRef:sittingId,at});
  // Those it followed in the pages (ADR-0043): its Body feels what happens to
  // them through how they struck it. A reading that names no one, or names
  // them in words World does not use, follows no one. Any Thread-authored
  // cross-work recognition (`sameAs`, ADR-0045 §5) is recorded as an
  // append-only subjective link.
  const followed=followedIn(output.people,knownFigures);
  experienceStore.recordStoryPeople?.({threadId:thread.threadId,workRef,sittingId,at,people:followed});
  for(const person of followed){
    if(person.sameAs!==null){
      experienceStore.recordFigureLink?.({threadId:thread.threadId,aliasWorkRef:workRef,aliasWho:person.who,
        targetEntity:knownFigures[person.sameAs].entity,at,sourceRef:sittingId});
    }
  }
  const nextByte=sitting.sittingSpan.nextByte;
  // What these pages did to the questions it holds (ADR-0044): answered,
  // gone cold, a new one opened (the oldest forgotten past three); at the
  // ending, whatever it still held is left hanging.
  experienceStore.recordReadingQuestions?.({threadId:thread.threadId,workRef,sittingId,at,
    ...questionsAfter({held,questions:output.questions,ended:nextByte===null})});
  return experienceStore.recordThreadReading({threadId:thread.threadId,workRef,holdingRef,title:book.title,
    nextByte,status:nextByte===null?"finished":output.keepReading===true?"reading":"set_aside",at});
}
