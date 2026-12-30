// Role in Fibre: One reader of what happened (ADR-0052 §3): every record that
// tells the Body what happened to someone becomes one happening,
// { at, channel, subject, subjectName?, happened, by?, tone?, source }, so
// the Body's feeders read one shape whatever the channel. What a happening
// is, and how much it is felt, is core/src/happening.mjs's alone.
//
// P3b: what happened to others, as read (people in stories) and as told
// (hearsay); P5a: as met in a meeting with a visitor, or told by them.
// Each source keeps its own bounded, indexed read; the happening keeps the
// durable source the Body's evidence cites.
import { HAPPENINGS, TONES } from "#core/src/happening.mjs";
import { canonicalJson, sha256 } from "./persistence-common.mjs";

// Someone heard of, named as the hearer knows them, never by an opaque id.
export function readableHeardEntity(entity){
  const raw=String(entity??"").trim();
  if(raw.startsWith("world_person:")){
    const id=raw.slice("world_person:".length).trim();
    if(id&&!/^person_(?:hh|pl)_[0-9a-f]{12,}$/i.test(id))return id.replace(/[_-]+/g," ").trim();
    return "someone you heard about";
  }
  if(raw.startsWith("figure:")||raw.startsWith("human:")){
    const label=raw.slice(raw.indexOf(":")+1).replace(/[_-]+/g," ").trim();
    if(label&&!/^(?:thr|hum|fig|person_(?:hh|pl))_[0-9a-f]{12,}$/i.test(label)&&!/^person\s+(?:hh|pl)\s+[0-9a-f]{12,}$/i.test(label))return label;
    return "someone you heard about";
  }
  if(raw.startsWith("thread:")){
    const id=raw.slice("thread:".length).trim();
    if(id&&!/^thr_[0-9a-f]{12,}$/i.test(id))return id;
    return "someone you heard about";
  }
  return /^(?:thr|hum|fig|work|person_(?:hh|pl))_[0-9a-f]{12,}$/i.test(raw)?"someone you heard about":raw;
}

const HEARD_LIMIT=24;
const LIVE_LIMIT=48;
// Someone met in a meeting, as the Body names them; someone met strikes it
// as ordinary until it has reflected on them (TONES.struck).
const MET_NAME="the person you met";
const liveOf=(row)=>Object.freeze({at:row.at,channel:row.channel,subject:row.subject,
  subjectName:row.subjectName??MET_NAME,happened:row.happened,...(row.by===null||row.by==="self"?{}:{by:row.by}),
  tone:TONES.struck.ordinary,live:true,source:`live:${row.happeningId}`});
const liveRows=(experienceStore,threadId,since,until)=>typeof experienceStore?.listLiveHappenings!=="function"?[]
  :experienceStore.listLiveHappenings(threadId,null,{since,before:until,limit:LIVE_LIMIT});

// How a moment touched this Thread itself, in its own reading (the world's
// moments, Dec 30), kept under reading='moment' in thread_happenings so it
// never crowds reading='live' safety hurts or visitor happenings: an occasion's
// moment as the world's (party "world"), a talk's as with the person it was
// talking to.
export const momentValue=(happened)=>HAPPENINGS[happened]?.self?.moment;
export function recordMoment({experienceStore,threadId,party="world",moment,channel,at,sourceRef,evidenceRef,account}){
  if(typeof experienceStore?.recordMomentHappening!=="function"||momentValue(moment)===undefined)return [];
  return experienceStore.recordMomentHappening({
    happeningId:`moment_${sha256(canonicalJson({threadId,sourceRef,moment})).slice(0,32)}`,
    threadId,party,channel,at,happened:moment,
    account:String(account??moment).trim().slice(0,300),sourceRef,evidenceRefs:[evidenceRef],
  });
}
// Moments felt as a whole, as people remember one (peak and end): the
// moments of one talk (or one occasion) grouped by its start and whom it was
// with, in turn order. Peak is by largest |value|, ties going to the later
// moment.
const turnIndex=(row)=>Number(String(row.sourceRef??"").split(":").at(-1))||0;
export function momentsTogether(rows){
  const groups=new Map();
  for(const row of rows){
    const value=momentValue(row.happened);
    if(row.subject!=="self"||value===undefined)continue;
    const key=`${row.at}\0${row.party}`;
    groups.set(key,[...(groups.get(key)??[]),{...row,value}]);
  }
  return [...groups.values()].map(items=>{
    const ordered=items.slice().sort((x,y)=>turnIndex(x)-turnIndex(y));
    const peak=ordered.reduce((best,item)=>Math.abs(item.value)>=Math.abs(best)?item.value:best,ordered[0].value);
    const end=ordered.at(-1).value;
    return Object.freeze({at:ordered[0].at,party:ordered[0].party,channel:ordered[0].channel,peak,end,tone:(peak+end)/2,
      source:`live:${ordered.at(-1).happeningId}`});
  });
}

// What happened to others between `since` and `until`, oldest first. With
// `endangered`, only those of whom something was once in danger in that time
// (their fates, held open until settled).
export function happeningsOf({experienceStore,threadId,since,until,endangered=false}){
  const read=typeof experienceStore?.storyPeopleRead!=="function"?[]
    :experienceStore.storyPeopleRead(threadId,{since,until,endangered}).map(row=>Object.freeze({
      at:row.at,channel:"read",subject:`figure:${row.workRef}:${row.whoKey}`,subjectName:row.who,
      workRef:row.workRef,whoKey:row.whoKey,happened:row.happened,struck:row.struck,source:`sitting:${row.sittingId}`,
    }));
  const heardAll=typeof experienceStore?.heardEncounters!=="function"?[]
    :experienceStore.heardEncounters(threadId,{since,until,limit:HEARD_LIMIT});
  const endangeredHeard=new Set(heardAll.filter(item=>item.happened==="in_danger").map(item=>item.entity));
  const told=heardAll.filter(item=>!endangered||endangeredHeard.has(item.entity)).map(item=>Object.freeze({
    at:item.at,channel:"told_about",subject:item.entity,subjectName:readableHeardEntity(item.entity),
    happened:item.happened,...(item.tone===undefined?{}:{tone:item.tone}),source:item.sourceRef,
  }));
  const metAll=liveRows(experienceStore,threadId,since,until).filter(row=>row.subject!=="self");
  const endangeredMet=new Set(metAll.filter(row=>row.happened==="in_danger").map(row=>row.subject));
  const met=metAll.filter(row=>!endangered||endangeredMet.has(row.subject)).map(liveOf);
  return Object.freeze([...read,...told,...met].sort((a,b)=>Date.parse(a.at)-Date.parse(b.at)));
}

// What was done to this Thread itself in its meetings between `since` and
// `until`, oldest first: each by whom (P5a).
export function meetingHappenings({experienceStore,threadId,since,until}){
  return Object.freeze(liveRows(experienceStore,threadId,since,until)
    .filter(row=>row.subject==="self"&&row.by!==null&&row.by!=="self").map(liveOf));
}

// How the Body names someone it feels for: by the work and name it read them
// in, or as heard of. The regard it holds of them is read the same two ways.
export const otherRefOf=(h)=>h.workRef?`story:${h.workRef}:${h.whoKey}`:h.live?h.subject:`heard:${h.subject}`;
export const otherOf=(h)=>h.workRef?{kind:"story",workRef:h.workRef,who:h.subjectName}:h.subject;

// ---- What happened between this Thread and one person, lived first-hand ----
// (P3c: the one reader for regard, trust, warmth and ADR-0050 stability.)

const DAY=86_400_000;
// An impression forms per episode, not per sentence: the same act by the
// same person toward the same person within a day counts once. A run of
// messages, each reflected on, then weighs no more than one conversation.
const EPISODE_DAYS=1;
export function episodes(records){
  const kept=[];
  for(const record of [...records].sort((a,b)=>a.asOf.localeCompare(b.asOf)))
    if(!kept.some(item=>item.act===record.act&&item.actorThreadId===record.actorThreadId
      &&item.personThreadId===record.personThreadId&&(Date.parse(record.asOf)-Date.parse(item.asOf))/DAY<EPISODE_DAYS))kept.push(record);
  return kept;
}

// Regard it perceived in reflection (ADR-0037), one happening per episode,
// in the order the impressions formed.
export function regardHappenings({records,threadId}){
  return episodes(records).map(record=>{
    const person=`thread:${record.personThreadId}`;
    return Object.freeze({at:record.asOf,channel:"met",
      ...(record.actorThreadId===threadId?{subject:person,by:"self"}:{subject:"self",by:person}),
      happened:record.act,witnesses:record.witnesses??0,perceived:true,source:`regard:${record.regardId}`});
  });
}

// The regard shown between this Thread and one person: what it perceived in
// reflection, then each time one talked over the other in their talks.
export function regardShownHappenings({records,contacts,threadId,person}){
  const cut=contacts.filter(contact=>contact.interrupted).flatMap(contact=>[
    ...Array.from({length:contact.interrupted.me},()=>Object.freeze({at:contact.at,channel:"met",subject:"self",by:person,
      happened:"talked_over",witnesses:contact.witnesses??0,perceived:false,source:contact.source??null})),
    ...Array.from({length:contact.interrupted.them},()=>Object.freeze({at:contact.at,channel:"met",subject:person,by:"self",
      happened:"talked_over",witnesses:contact.witnesses??0,perceived:false,source:contact.source??null})),
  ]);
  return Object.freeze([...regardHappenings({records,threadId}),...cut]);
}

// How each talk with them felt (S5b readings), as a tone of time together:
// the peak and the end, a talk counting once (peak-end).
export function talkHappenings({experienceStore,threadId,otherThreadId=null,contacts,at,subject,tones,talksOf}){
  const together=new Set(contacts.filter(contact=>contact.kind!=="message").map(contact=>contact.at));
  if(together.size===0)return [];
  if(otherThreadId===null)return readTalkHappenings({experienceStore,threadId,together,at,subject,tones,talksOf});
  // A talk with another Thread is felt by the moments in it that touched this
  // Body (Article XIV: by what was lived, not by whether it was new); one
  // that touched it in none of these ways leaves its sense of them as it was.
  if(typeof experienceStore?.listMoments!=="function")return [];
  const since=[...together].reduce((first,when)=>when<first?when:first,at);
  const rows=experienceStore.listMoments(threadId,otherThreadId,{since,before:at,limit:96})
    .filter(row=>together.has(row.at)&&row.channel==="met");
  return momentsTogether(rows).map(talk=>Object.freeze({at:talk.at,channel:"met",subject,by:null,happened:"time_together",
    tone:talk.tone,peak:talk.peak,source:talk.source}));
}

// Time with a book, a World person or a visitor, by its own readings of
// each turn (these channels give no moments yet).
function readTalkHappenings({experienceStore,threadId,together,at,subject,tones,talksOf}){
  const since=[...together].reduce((first,when)=>when<first?when:first,at);
  const readings=(experienceStore.listEngagementReadings?.(threadId,{since,until:at,limit:96})??[])
    .filter(item=>together.has(item.at)&&tones[item.reading]!==undefined);
  return talksOf(readings).map(({at:when,readings:turns})=>{
    const peak=Math.max(...turns.map(item=>tones[item.reading]));
    const end=tones[turns.at(-1).reading];
    return Object.freeze({at:when,channel:"met",subject,by:null,happened:"time_together",tone:(peak+end)/2,peak,
      source:turns.at(-1).readingId?`reading:${turns.at(-1).readingId}`:`talk:${threadId}:${when}`});
  });
}

// Everything lived first-hand between this Thread and `otherThreadId` before
// `at`: the regard each showed, each time one talked over the other, the
// relational acts (ADR-0036 ledger), teaching within `teachingSince`. Each
// carries `subject` and `by` from this Thread's side. Talk tone is read with
// the contacts the caller already holds (talkHappenings).
export function personHappenings({experienceStore,threadId,otherThreadId,at,contacts,teachingSince=null}){
  const person=`thread:${otherThreadId}`;
  const sides=(actorThreadId)=>actorThreadId===threadId?{subject:person,by:"self"}:{subject:"self",by:person};
  const regard=regardShownHappenings({threadId,person,contacts,
    records:experienceStore.listPerceivedRegard?.(threadId,otherThreadId,{before:at})??[]});
  const ledger=(experienceStore.listPairActs?.(threadId,otherThreadId,{before:at})??[]).map(act=>Object.freeze({
    at:act.occurredAt,channel:"met",...sides(act.actorThreadId),happened:act.kind,door:act.door,source:act.source}));
  // Teaching (ADR-0041): what it learned from them, and what they took from it.
  const epoch=experienceStore.latestLifeEpoch?.(threadId)??null;
  const effectiveTeachingSince=teachingSince===null?null
    :(epoch!==null&&epoch>teachingSince?epoch:teachingSince);
  const teaching=(hearer,teller,happened)=>effectiveTeachingSince===null||contacts.length===0
    ||typeof experienceStore.listPairTeaching!=="function"||effectiveTeachingSince>at?[]
    :experienceStore.listPairTeaching({hearerThreadId:hearer,tellerThreadId:teller,since:effectiveTeachingSince,until:at})
      .map(when=>Object.freeze({at:when,channel:"met",subject:"self",by:person,happened,source:`teaching:${hearer}:${teller}:${when}`}));
  return Object.freeze({
    regard,
    ledger:Object.freeze(ledger),
    learned:Object.freeze(teaching(threadId,otherThreadId,"taught")),
    taught:Object.freeze(teaching(otherThreadId,threadId,"received_teaching")),
  });
}
