// Role in Fibre: What a Thread may say happened, in every cognition that
// perceives (ADR-0052 §4): one module for the words each reading may use, the
// schema it answers in, how its answer is kept, and how it is admitted to the
// one store. The words are core's (core/src/happening.mjs); a reading only
// chooses which of them it asks about.
//
// Readings today:
//   regard  the day's reflection (experience.consolidation): moments where
//           regard showed between this Thread and one person, by whom;
//   story   a book sitting (encounter.reading): who it followed in the pages,
//           what just happened to them, how their doings struck it.
//   live    a meeting with a visitor (interior.social-response, ADR-0052 P5a):
//           what happened, this turn, to this Thread, to the person in front
//           of it, or to someone they spoke of, and by whom.
// The regard and story item shapes are kept as the model has always answered
// them (P4b). Regard in a meeting stays the day's reflection's to read, so it
// is never counted twice.
import { canonicalJson, sha256 } from "./persistence-common.mjs";
import { HAPPENINGS, TONES } from "#core/src/happening.mjs";

const known=(words)=>{
  for(const word of words)if(!HAPPENINGS[word]&&word!=="nothing_much")throw new TypeError(`reading word ${word} is not a happening`);
  return Object.freeze([...words]);
};

// Regard (ADR-0037): the acts a reflection may name, in the order it is asked.
export const REGARD_LIMIT=3;
export const REGARD_WORDS=known(["credited","overlooked","asked_advice","corrected","corrected_publicly",
  "talked_over","gave_way","held_ground","left_out"]);
// A story (ADR-0043): what may have happened to someone read of, and how
// their doings may have struck the reader.
export const STORY_WORDS=known([...Object.keys(HAPPENINGS).filter(word=>{
  const item=HAPPENINGS[word];
  return item.other&&!item.proposed&&!item.otherProposed;
}),"nothing_much"]);
export const STRUCK_WORDS=Object.freeze(Object.keys(TONES.struck));
export const STORY_LIMIT=3;
// A meeting (P5a): what may happen to this Thread, done by someone (what
// pushes it or holds it close), and what may happen to anyone else.
export const LIVE_LIMIT=3;
export const LIVE_SELF_WORDS=known(Object.keys(HAPPENINGS).filter(word=>{
  const self=HAPPENINGS[word].self;
  return self&&(self.provocation||self.remorse||self.safety||(self.valued&&self.lift===undefined));
}));
export const LIVE_OTHER_WORDS=known(Object.keys(HAPPENINGS).filter(word=>HAPPENINGS[word].other&&!HAPPENINGS[word].otherProposed));
const LIVE_WORDS=Object.freeze([...new Set([...LIVE_SELF_WORDS,...LIVE_OTHER_WORDS])]);

// The schema each reading answers in.
export function readingSchema(reading,{knownFigures=0}={}){
  if(reading==="regard")return Object.freeze({
    type:"array",maxItems:REGARD_LIMIT,
    items:{type:"object",additionalProperties:false,
      required:["personRef","act","by","account"],
      properties:{
        personRef:{type:"string",minLength:1},
        act:{type:"string",enum:[...REGARD_WORDS]},
        by:{type:"string",enum:["them","me"]},
        account:{type:"string",minLength:1,maxLength:300},
      }},
  });
  if(reading==="story")return Object.freeze({type:"array",maxItems:STORY_LIMIT,items:{type:"object",additionalProperties:false,
    required:["who","wants","fears","happened","struck",...(knownFigures>0?["sameAs"]:[])],
    properties:{who:{type:"string",minLength:1,maxLength:60},wants:{type:"string",maxLength:160},fears:{type:"string",maxLength:160},
      happened:{type:"string",enum:[...STORY_WORDS]},struck:{type:"string",enum:[...STRUCK_WORDS]},
      ...(knownFigures>0?{sameAs:{anyOf:[{type:"integer",minimum:0,maximum:knownFigures-1},{type:"null"}]}}:{})}}});
  if(reading==="live")return Object.freeze({type:"array",maxItems:LIVE_LIMIT,items:{type:"object",additionalProperties:false,
    required:["who","happened","by","account"],
    properties:{who:{type:"string",minLength:1,maxLength:60},happened:{type:"string",enum:[...LIVE_WORDS]},
      by:{type:"string",minLength:1,maxLength:60},account:{type:"string",minLength:1,maxLength:300}}}});
  throw new TypeError(`unknown reading ${reading}`);
}

// What a reading's answer keeps: each item it may stand behind, or nothing.
export function keptRegard(items){
  return Object.freeze((Array.isArray(items)?items:[]).slice(0,REGARD_LIMIT).map(item=>{
    if(item===null||typeof item!=="object")return null;
    const account=typeof item.account==="string"&&item.account.trim()!==""&&item.account.trim().length<=300
      ?item.account.trim():null;
    if(typeof item.personRef!=="string"||!REGARD_WORDS.includes(item.act)
      ||!["them","me"].includes(item.by)||account===null)return null;
    return Object.freeze({personRef:item.personRef,act:item.act,by:item.by,account});
  }));
}
export function keptStoryPeople(people,knownFigures=[]){
  if(!Array.isArray(people))return [];
  const named=new Set();
  return people.slice(0,STORY_LIMIT).flatMap(person=>{
    const who=typeof person?.who==="string"?person.who.trim().replace(/\s+/gu," "):"";
    const key=who.toLowerCase();
    if(!who||who.length>60||named.has(key)||!STORY_WORDS.includes(person.happened)||!STRUCK_WORDS.includes(person.struck))return [];
    named.add(key);
    const words=(value)=>typeof value==="string"?value.trim().slice(0,160):"";
    const sameAs=Number.isInteger(person.sameAs)&&person.sameAs>=0&&person.sameAs<knownFigures.length?person.sameAs:null;
    return [{who,wants:words(person.wants),fears:words(person.fears),happened:person.happened,struck:person.struck,sameAs}];
  });
}

// Regard names someone who acted here, or it is dropped. Recording again
// after an interruption adds nothing.
export function admitRegard({experienceStore,threadId,regard,people,sourceRef,asOf}){
  const admitted=[];
  let dropped=0;
  regard.forEach((item,ordinal)=>{
    const person=item===null?undefined:people.find(entry=>entry.personRef===item.personRef);
    if(person===undefined){dropped+=1;return;}
    admitted.push(experienceStore.recordPerceivedRegard({
      regardId:`reg_${sha256(canonicalJson({threadId,sourceRef,ordinal})).slice(0,32)}`,
      threadId,personThreadId:person.personRef,act:item.act,
      actorThreadId:item.by==="me"?threadId:person.personRef,account:item.account,
      evidenceRefs:[...person.evidenceRefs],sourceRef,asOf,
    }).regardId);
  });
  return Object.freeze({admitted:Object.freeze(admitted),dropped});
}

// A meeting's reading keeps what it can stand behind: to me, done by them or
// by someone they spoke of, only what can happen to me; to them or to someone
// named, only what can happen to anyone. One item per person and word.
const nameOf=(value)=>typeof value==="string"?value.trim().replace(/\s+/gu," "):"";
export function keptLive(items){
  if(!Array.isArray(items))return Object.freeze([]);
  const seen=new Set();
  return Object.freeze(items.slice(0,LIVE_LIMIT).flatMap(item=>{
    const who=nameOf(item?.who),by=nameOf(item?.by),happened=item?.happened;
    const account=nameOf(item?.account);
    if(!who||who.length>60||!by||by.length>60||!account||account.length>300)return [];
    const whoKey=who.toLowerCase(),byKey=by.toLowerCase();
    if(whoKey==="me"?!LIVE_SELF_WORDS.includes(happened)||byKey==="me"||byKey==="none":!LIVE_OTHER_WORDS.includes(happened))return [];
    if(whoKey!=="me"&&whoKey!=="them"&&whoKey===byKey)return [];
    const key=`${whoKey}\u0000${happened}`;
    if(seen.has(key))return [];
    seen.add(key);
    return [Object.freeze({who,happened,by,account})];
  }));
}

// What a meeting's reading becomes in the one store: to this Thread or to the
// visitor, met; to someone the visitor spoke of, told about by the visitor.
// Each item once per turn and position: a retried turn adds nothing.
export function admitLive({experienceStore,threadId,visitorPrincipal,happenings,sourceRef,evidenceRefs,at}){
  const visitor=`human:${visitorPrincipal}`;
  const refOf=(name)=>{
    const key=name.toLowerCase();
    if(key==="me")return "self";
    if(key==="them")return visitor;
    if(key==="none")return null;
    return `figure:visit:${visitorPrincipal}:${key}`;
  };
  const rows=happenings.map((item,ordinal)=>{
    const subject=refOf(item.who),named=subject.startsWith("figure:");
    return Object.freeze({
      happeningId:`live_${sha256(canonicalJson({threadId,sourceRef,ordinal})).slice(0,32)}`,
      subject,subjectName:named?item.who:null,whoKey:named?item.who.toLowerCase():null,
      channel:named?"told_about":"met",viaRef:named?visitor:null,
      happened:item.happened,byRef:refOf(item.by),account:item.account,
    });
  });
  return experienceStore.recordLiveHappenings({threadId,party:visitorPrincipal,at,sourceRef,evidenceRefs,happenings:rows});
}
