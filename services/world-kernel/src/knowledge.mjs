// Knowing (ADR-0041 W2): what a Thread has come to know, as World fact, and
// the Body levels learning moves. Width is a subject new to it (novelty, for
// its inherited `exploration` urge); depth is going further in one it holds
// (competence, for `mastery_itch`). They are measured here with the shared
// Body level component; what they mean to the Body, hunger or satisfaction,
// and how strongly, is the regulation core's and the genome's, as for every
// other urge. Nothing here judges what is worth knowing; subjects are the
// catalogue's own words for a work.
import { HOUR_MS } from "#core/src/body-level.mjs";
import { NOVELTY_OF, competenceFrom, noveltyFrom } from "#core/src/learning-level.mjs";
import { contentWords } from "./conversation-shape.mjs";
import { closeness } from "./meaning-vectors.mjs";
import { sha256 } from "./persistence-common.mjs";

// Catalogue groupings that name a collection, not what a work is about.
const COLLECTION=/^(best books|harvard classics|banned books|movie books|bestsellers|gutenberg|contemporary reviews)\b/iu;

// The subjects a work is about, as the catalogue words them: a heading's
// first part, so "Tarzan (Fictitious character) -- Fiction" is Tarzan.
export function subjectsOf(work){
  const seen=new Map();
  for(const raw of work?.subjects??[]){
    const subject=String(raw).replace(/^Browsing:\s*/iu,"").split(" -- ")[0]
      .replace(/\s*\([^)]*\)\s*$/u,"").trim();
    if(!subject||COLLECTION.test(subject))continue;
    const key=subject.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/gu,"")
      .replace(/[^a-z0-9]+/gu," ").trim();
    if(key&&!seen.has(key))seen.set(key,Object.freeze({key,subject:subject.slice(0,120)}));
  }
  return Object.freeze([...seen.values()].slice(0,6));
}

// What reading a work was for this Thread, from what it already held: a
// discovery when a subject is new to it, deeper when every subject is known
// or it goes on with a book it began.
export function learningFromReading({held,work,continuing}){
  const subjects=subjectsOf(work);
  if(subjects.length===0)return null;
  const unknown=subjects.filter(item=>!held.has(item.key));
  return Object.freeze({learning:!continuing&&unknown.length>0?"discovery":"depth",subjects});
}

// Learning from someone (ADR-0041 W3: "World records that the hearer learned
// it from the teller"; Gemini's review, Dec 11: by what was actually said).
// When what someone said or wrote reached this Thread as new or somewhat
// new, by its own reading, and those words were about something the teller
// knows and this Thread does not (a work it read, by its title, author or
// subjects, or what it heard from someone), it now knows those subjects,
// from them. By meaning where measured; else by the work's own names in the
// words (an English heuristic, a named limit). Talk about the weather passes
// nothing on; a teller's reading never spoken of leaks nothing. Heard
// knowledge can be passed on in turn (book → Thread → Thread). Once per telling.
const ABOUT=0.5;
const TOLD_AT_MOST=3;
const WORKS_IN_MIND=8;
export async function learnedFromTelling({experienceStore,meaning=null,hearerThreadId,tellerThreadId,reading,text,at}){
  if(!["new","some_new"].includes(reading)||hearerThreadId===tellerThreadId||typeof text!=="string"||!text.trim())return null;
  if(typeof experienceStore?.knowledgeSources!=="function"||typeof experienceStore.recordKnowledge!=="function")return null;
  const held=experienceStore.subjectsHeld(hearerThreadId,{until:at});
  // What the teller knows that the hearer does not, by where it came from.
  const sources=new Map();
  for(const item of experienceStore.knowledgeSources(tellerThreadId,{until:at})){
    if(held.has(item.key))continue;
    const source=sources.get(item.sourceRef)??{sourceRef:item.sourceRef,sourceKind:item.sourceKind,subjects:[]};
    source.subjects.push(Object.freeze({key:item.key,subject:item.subject}));
    sources.set(item.sourceRef,source);
  }
  const candidates=[...sources.values()].slice(0,WORKS_IN_MIND).map(source=>{
    const read=source.sourceKind==="book"?experienceStore.getThreadReading?.(tellerThreadId,source.sourceRef)??null:null;
    const holding=read===null?null:experienceStore.getVenueHolding?.(read.holdingRef)??null;
    const names=[read?.title??"",...(holding?.work?.authors??[]).map(author=>author.name)].filter(Boolean);
    return {...source,names,about:`${names.join(", ")}${names.length?": ":""}${source.subjects.map(item=>item.subject).join("; ")}`};
  });
  if(candidates.length===0)return null;
  const said=wordsOf([text]);
  const named=(candidate)=>[...wordsOf([...candidate.names,...candidate.subjects.map(item=>item.subject)])].some(word=>said.has(word));
  let near=new Set();
  if(meaning?.measured){
    try{
      const vectors=await meaning.measure([{ref:`told:${hearerThreadId}:${at}:${sha(text)}`,at,text},
        ...candidates.map(candidate=>({ref:`known-of:${candidate.sourceRef}`,at,text:candidate.about}))]);
      const spoken=vectors.get(`told:${hearerThreadId}:${at}:${sha(text)}`);
      if(spoken)near=new Set(candidates.filter(candidate=>{
        const vector=vectors.get(`known-of:${candidate.sourceRef}`);
        return vector&&closeness(spoken,vector)>=ABOUT;
      }).map(candidate=>candidate.sourceRef));
    }catch{ /* Embedding unavailable; fall back cleanly to name/subject word overlap below. */ }
  }
  const told=candidates.filter(candidate=>near.has(candidate.sourceRef)||named(candidate))
    .flatMap(candidate=>candidate.subjects).slice(0,TOLD_AT_MOST);
  if(told.length===0)return null;
  experienceStore.recordKnowledge({threadId:hearerThreadId,learning:"discovery",subjects:told,
    sourceKind:"heard",sourceRef:`thread:${tellerThreadId}`,at});
  return Object.freeze({from:tellerThreadId,subjects:Object.freeze(told)});
}
const sha=(text)=>sha256(text).slice(0,16);
// Content words, a possessive read as its name ("Josephus's" is Josephus).
const wordsOf=(texts)=>new Set([...contentWords(texts)].map(word=>word.replace(/['’]s$/u,"")));

const WEEK_HOURS=168;
const hoursBetween=(from,to)=>Math.max(0,(Date.parse(to)-Date.parse(from))/HOUR_MS);
const weekBefore=(at)=>new Date(Date.parse(at)-WEEK_HOURS*HOUR_MS).toISOString();
const learningOf=({experienceStore,threadId,at})=>experienceStore?.listLearning?.(threadId,{since:weekBefore(at),until:at})??[];

// How fresh something new is for this Thread (ADR-0041), as a Body level for
// its `exploration` urge: a subject new to it adds the most; an exchange it
// read as new half that, one read as somewhat new a quarter (a remark is less
// than a new subject, Nov 23: two "somewhat new" turns in a dull day were
// felt as a lift worth telling). It fades with the hours, more slowly the
// more persistent its inherited exploration. The Body's core reads it as it
// reads any novelty: below the species floor, hunger for something new;
// above it, something new has just answered it.
export function noveltyLevel({experienceStore,threadId,at,persistence=0}){
  const readings=experienceStore?.listEngagementReadings?.(threadId,{since:weekBefore(at),until:at,limit:96})??[];
  const events=[...learningOf({experienceStore,threadId,at}).filter(item=>item.learning==="discovery")
    .map(item=>({at:item.at,size:NOVELTY_OF.discovery})),
    ...readings.filter(item=>NOVELTY_OF[item.reading]!==undefined&&item.reading!=="discovery")
      .map(item=>({at:item.at,size:NOVELTY_OF[item.reading]}))];
  return noveltyFrom({at,events,persistence});
}

// What was new to this Thread in the last week, by flavour of exploration
// (exploration-and-caution E1), for the core to weigh by its inheritance:
// ideas from what it discovered and books that felt new; people from talks that brought something new
// and people first met; places from places, neighbourhoods and kinds of place
// first been to; making from things first done. A kind of place never been to
// is as new as a subject newly learned; any other first, as a talk that
// brought something new.
// A book sitting or a day thought over that felt new is new in ideas; any
// other felt-new moment came in talk, with someone.
const IDEA_SOURCES=new Set(["sitting","reflection"]);
// An occasion that felt new with no one in it is new in places (E4).
const PLACE_SOURCES=new Set(["occasion"]);
const FIRST_NOVELTY=Object.freeze({place:NOVELTY_OF.new,neighbourhood:NOVELTY_OF.new,place_kind:NOVELTY_OF.discovery,
  person:NOVELTY_OF.new,doing:NOVELTY_OF.new});
export function noveltyByFlavour({experienceStore,threadId,at,persistence=0,cache=null}){
  const since=weekBefore(at);
  const firsts=experienceStore?.listRecentFirstsByFlavour?.(threadId,{since,until:at,limit:48,cache})??null;
  const readings=experienceStore?.listEngagementReadings?.(threadId,{since,until:at,limit:96})??[];
  const ofFirsts=(items)=>(items??[]).map(item=>({at:item.at,size:FIRST_NOVELTY[item.kind]??NOVELTY_OF.new}));
  const level=(events)=>noveltyFrom({at,events,persistence});
  const felt=readings.filter(item=>NOVELTY_OF[item.reading]!==undefined&&item.reading!=="discovery")
    .map(item=>({at:item.at,size:NOVELTY_OF[item.reading],ideas:IDEA_SOURCES.has(item.sourceKind),places:PLACE_SOURCES.has(item.sourceKind)}));
  return Object.freeze({
    ideas:level([...learningOf({experienceStore,threadId,at}).filter(item=>item.learning==="discovery")
      .map(item=>({at:item.at,size:NOVELTY_OF.discovery})),...felt.filter(item=>item.ideas)]),
    people:level([...felt.filter(item=>!item.ideas&&!item.places),...ofFirsts(firsts?.people)]),
    places:level([...felt.filter(item=>item.places),...ofFirsts(firsts?.places)]),
    making:level(ofFirsts(firsts?.making)),
  });
}

// What learning lately did for this Thread, as felt moments its mood takes
// a share of (ADR-0038 B5): a subject new to it lifts it most, going deeper
// in one it holds a little.
const LIFT_OF=Object.freeze({discovery:0.2,depth:0.1});
export function learningMoments({experienceStore,threadId,at}){
  return Object.freeze(learningOf({experienceStore,threadId,at}).filter(item=>LIFT_OF[item.learning]!==undefined)
    .map(item=>Object.freeze({at:item.at,value:LIFT_OF[item.learning]})));
}

// How much going deeper in what it knows has lately satisfied it, as a Body
// level for its `mastery_itch` urge, fading with the hours as its inheritance
// makes it.
export function competenceLevel({experienceStore,threadId,at,persistence=0}){
  const events=learningOf({experienceStore,threadId,at}).filter(item=>item.learning==="depth");
  return competenceFrom({at,events,persistence});
}

// Books this Thread began and means to go on with, for its Body: how long
// since it last read on, and what each is (ADR-0041). One it set aside, or
// finished, leaves no itch.
export function unfinishedLearning({readings,at}){
  return Object.freeze(readings.filter(item=>item.status==="reading").slice(0,3).map(item=>Object.freeze({
    workRef:item.workRef,title:item.title,hoursSince:Math.round(hoursBetween(item.lastReadAt,at)*1000)/1000,
    evidenceRefs:Object.freeze([item.holdingRef])})));
}

// What it last learned from, within a day: the work it read, as it is
// called, and the subjects it met there. A World fact the felt words may
// name when the Body wants to tell of something; never a feeling itself.
const LATELY_HOURS=24;
export function latelyLearned({experienceStore,threadId,at,readings=[]}){
  const last=learningOf({experienceStore,threadId,at}).filter(item=>hoursBetween(item.at,at)<=LATELY_HOURS).at(-1);
  if(last===undefined)return null;
  const subjects=Object.freeze([...(last.subjects??[])].slice(0,3));
  if(last.sourceKind==="heard"){
    return Object.freeze({workRef:last.sourceRef,title:null,heard:true,learning:last.learning,subjects});
  }
  const title=readings.find(item=>item.workRef===last.sourceRef)?.title
    ??experienceStore?.getThreadReading?.(threadId,last.sourceRef)?.title
    ??null;
  return title===null?null:Object.freeze({workRef:last.sourceRef,title,learning:last.learning,subjects});
}

// For observation only, never shown to a Thread: how many subjects it holds
// (width) and how far it has gone in its deepest (depth).
export function knowledgeMeasures(held){
  const counts=[...held.values()].map(item=>item.encounters);
  return Object.freeze({width:held.size,depth:counts.length===0?0:Math.max(...counts)});
}
