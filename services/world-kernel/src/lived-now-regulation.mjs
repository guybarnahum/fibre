// Role in Fibre: Bridge from World facts to the Body regulation core.
// Gathers enacted situations, social history, reading, vicarious fates, closure
// questions, and mood feeders into percept frames for evaluateIntrinsicRegulation.
import { civilParts } from "#core/src/civil-time.mjs";
import {DEFAULT_ORGANISM_POLICY,normalizeOrganismPolicy} from "#core/src/organism-policy.mjs";
import { evaluateIntrinsicRegulation as evaluateBody, sensoryExposure } from "#core/src/intrinsic-regulation.mjs";
import { reportBodyFaults } from "./body-faults.mjs";
import { selectRegulationAttention } from "#core/src/regulation-attention.mjs";
import { HAPPENINGS } from "#core/src/happening.mjs";
import { momentsTogether } from "./happenings.mjs";
import { bodyLevel, HOUR_MS, inheritedHalfLife } from "#core/src/body-level.mjs";
import { assessFlightPlanPresence, observationFromCurrentSituation } from "./flight-plan-regulation.mjs";
import { feltPlaceAmbience, interpretIntrinsicRegulation, projectInteroception } from "./interoceptive-cognition.mjs";
import { regulationOrganismTrace } from "./regulation-cycle.mjs";
import { wearinessOf } from "./engagement.mjs";
import { latelyLivedByFamily, othersInMind, vicariousMoodMoments } from "./vicarious.mjs";
import { closureMoodMoments, closureOf, contentmentOf } from "./reading-closure.mjs";
import { competenceLevel, latelyLearned, learningMoments, noveltyLevel, unfinishedLearning } from "./knowledge.mjs";
import { livedOut } from "./lived-out.mjs";
import { repeatedGroundName } from "./repeated-ground.mjs";
import { standingPercept } from "#core/src/regard.mjs";
import { inheritedLocus } from "#core/src/inherited-locus.mjs";
import { bondOf, conversationDepletion, likedOf, longingOf, missingMoments, moodOf, READING_DOORS, regardOf, regardOfOther, reunionJoy, selfStanding,
  socialEnergyEvidence } from "./social-body.mjs";
import {
  classifyExplorationContinuity,
  collectSocialContactEvidence,
  explorationContinuityForLivedHistory,
} from "./lived-now-regulation-evidence.mjs";
import { cachedExperienceStore, createBodyReadCache, invalidateBodyReadCache } from "./body-read-cache.mjs";
import { isWorldPersonEntity } from "./encounters.mjs";
import { stabilityPercept } from "./stability-body.mjs";
import { meetingPercept } from "./meeting-body.mjs";
import { configureLivingLoop } from "./living-loop-policy.mjs";
import { safetyPercept } from "./safety-body.mjs";
import { resolveDevelopmentTimeZone } from "./thread-development-snapshots.mjs";

export { classifyExplorationContinuity, createBodyReadCache, explorationContinuityForLivedHistory, invalidateBodyReadCache };

let organismPolicy=DEFAULT_ORGANISM_POLICY;
// How much of missing someone a bond keeps after long apart: the species'
// weight (1 unless the organism policy sets it).
export const missingKeeps=()=>organismPolicy.missingKeeps??1;
export function configureWorldOrganismPolicy(value){
  organismPolicy=normalizeOrganismPolicy(value);
  configureLivingLoop(organismPolicy);
}
// ---- Ambience: the place on the senses and the skin (dry run Nov 29) ----
// The World's ambience words (World events v3) as the core's percepts: 0–1
// channels and °C. Felt only when the organism policy enables the sensory or
// thermal family; otherwise no ambience is read at all.
const AMBIENCE_PERCEPT=Object.freeze({
  sound:Object.freeze({silent:0.05,quiet:0.2,murmur:0.4,lively:0.65,loud:0.85}),
  crowding:Object.freeze({alone:0,few:0.2,some:0.45,busy:0.7,crowded:0.9}),
  light:Object.freeze({dark:0.03,dim:0.15,soft:0.45,bright:0.8,glaring:0.97}),
  warmth:Object.freeze({cold:8,cool:15,mild:21,warm:28,hot:34}),
});
export const ambienceEnvironment=(record)=>Object.freeze({
  ...(AMBIENCE_PERCEPT.sound[record.sound]===undefined?{}:{soundLoad:AMBIENCE_PERCEPT.sound[record.sound]}),
  ...(AMBIENCE_PERCEPT.crowding[record.crowding]===undefined?{}:{crowding:AMBIENCE_PERCEPT.crowding[record.crowding]}),
  ...(AMBIENCE_PERCEPT.light[record.light]===undefined?{}:{lightLevel:AMBIENCE_PERCEPT.light[record.light]}),
  ...(AMBIENCE_PERCEPT.warmth[record.warmth]===undefined?{}:{temperatureC:AMBIENCE_PERCEPT.warmth[record.warmth]}),
});
const ambienceFelt=()=>organismPolicy.enabledFamilies.includes("sensory_load")
  ||organismPolicy.enabledFamilies.includes("thermal_comfort");
// What places leave on the senses fades in hours, by inherited persistence;
// a stay counts hour by hour, up to four hours past what the World saw.
const SENSORY_LOAD_HALF_LIFE_MS=2*HOUR_MS,STAY_MS=4*HOUR_MS;
// Among a crowd of strangers, a Body inherited to be eased by people around
// is eased only partly (dry run: 0.55; full ease split nothing it did not).
const AMBIENT_EASE=0.55,AMBIENT_CROWD=AMBIENCE_PERCEPT.crowding.some;

// What the places it has been in the last twelve hours left on its senses: a
// Body level of hourly exposures, each judged by the direction it inherited.
function sensoryLoadOf({thread,records,asOf}){
  const locus=locusOf(thread,"sensory_load");
  const ordered=[...records].sort((a,b)=>a.at.localeCompare(b.at));
  const events=ordered.flatMap((record,index)=>{
    const exposure=sensoryExposure(ambienceEnvironment(record),locus?.orientation??null)??0;
    const until=Math.min(Date.parse(index+1<ordered.length?ordered[index+1].at:asOf),Date.parse(record.at)+STAY_MS);
    const slices=[];
    for(let at=Date.parse(record.at);at<until;at+=HOUR_MS)slices.push({at,size:exposure*Math.min(1,(until-at)/HOUR_MS)});
    return slices;
  });
  return bodyLevel({at:asOf,events,halfLife:inheritedHalfLife(SENSORY_LOAD_HALF_LIFE_MS,locus?.persistence??0),
    bound:{min:0,max:1}}).level;
}

// The place it is in now, as World described it on this stay, and what
// earlier places left. Null when ambience is not felt or never described.
function ambiencePercept({thread,experienceStore,currentSituation,asOf}){
  if(!ambienceFelt()||typeof experienceStore?.listAmbience!=="function")return null;
  const records=experienceStore.listAmbience(thread.threadId,{
    since:new Date(Date.parse(asOf)-12*HOUR_MS).toISOString(),until:asOf,limit:24});
  if(records.length===0)return null;
  const here=records.find(record=>record.situationId===currentSituation.situationId)??null;
  const sensoryLoad=Math.round(sensoryLoadOf({thread,records,asOf})*1000)/1000;
  return Object.freeze({environment:here===null?null:ambienceEnvironment(here),sensoryLoad,
    evidenceRefs:Object.freeze(here===null?[]:[here.situationId])});
}

// How each place it could go has felt at each part of the day, when it was
// last there then (the dry run: a library calm in the morning is busy after
// lunch), through the same core, and what earlier places left on it now.
const partOfDay=(at,timeZone)=>{
  const hour=Number(civilParts(at,timeZone??"UTC").hour);
  return hour<12?"morning":hour<18?"afternoon":"evening";
};
// World keeps a venue's ambience under its physical venue, shared by all
// who were there, and a private place's under its own reference.
export function ambienceOnPlaces({thread,experienceStore,livedNowStore=null,placeRefs,asOf,timeZone=null}){
  if(thread===null||!ambienceFelt()||typeof experienceStore?.listAmbienceAt!=="function")return new Map();
  const recent=experienceStore.listAmbience(thread.threadId,{
    since:new Date(Date.parse(asOf)-12*HOUR_MS).toISOString(),until:asOf,limit:24});
  const sensoryLoad=recent.length===0?0:sensoryLoadOf({thread,records:recent,asOf});
  const felt=new Map();
  for(const placeRef of placeRefs){
    const parts=new Map();
    const described=livedNowStore?.getWorldPlace?.(thread.threadId,placeRef,{required:false})?.physicalVenue?.ref??placeRef;
    for(const record of experienceStore.listAmbienceAt(thread.threadId,described,{until:asOf,limit:12})){
      const part=partOfDay(record.at,timeZone);
      if(!parts.has(part))parts.set(part,record);
    }
    const line=feltPlaceAmbience([...parts].map(([part,record])=>({part,frame:evaluateIntrinsicRegulation({threadId:thread.threadId,where:"place ambience",
      perceptFrame:{asOf,evidenceRefs:[record.situationId],environment:ambienceEnvironment(record),
        ...(sensoryLoad>0?{internal:{sensoryLoad:Math.round(sensoryLoad*1000)/1000}}:{})},
      runtimeBaselines:thread.genome?.runtimeBaselines??{},urgeProjection:thread.genome?.urgeProjection??null,organismPolicy,
    })})));
    if(line!==null)felt.set(placeRef,line);
  }
  return felt;
}

function sustainedLivedSameness(previousSituation, currentSituation) {
  return classifyExplorationContinuity(previousSituation, currentSituation).grounded;
}

export function explorationRegulationForLivedContinuity({
  thread,
  previousSituation,
  currentSituation,
}) {
  if (!thread || typeof thread !== "object" || typeof thread.threadId !== "string") {
    throw new TypeError("Thread is required for exploration regulation");
  }
  if (currentSituation?.threadId !== thread.threadId) {
    throw new TypeError("current situation must belong to the exploration-regulated Thread");
  }
  if (previousSituation !== null && previousSituation?.threadId !== thread.threadId) {
    throw new TypeError("previous situation must belong to the exploration-regulated Thread");
  }
  if (!sustainedLivedSameness(previousSituation, currentSituation)) return null;

  return evaluateIntrinsicRegulation({threadId:thread.threadId,where:"lived sameness",
    perceptFrame:{
      asOf:currentSituation.establishedAt,
      exploration:{ novelty:0 },
      evidenceRefs:[previousSituation.situationId, currentSituation.situationId],
    },
    runtimeBaselines:thread.genome?.runtimeBaselines ?? {},
    urgeProjection:thread.genome?.urgeProjection??null,
    organismPolicy,
  });
}

export function explorationInteroceptionForLivedContinuity(input) {
  const frame = explorationRegulationForLivedContinuity(input);
  return frame === null ? null : projectInteroception(frame);
}

export function explorationRegulationForLivedHistory(input) {
  return livedRegulationForLivedHistory({ ...input, experienceStore:null });
}

export function explorationInteroceptionForLivedHistory(input) {
  const frame=explorationRegulationForLivedHistory(input);
  return frame===null?null:projectInteroception(frame);
}

function requireMethod(owner, name) {
  if (!owner || typeof owner[name] !== "function") {
    throw new TypeError(`${name} is required for LivedNow regulation`);
  }
}

export function socialContactEvidenceForLivedHistory({
  threadId,currentSituation,livedNowStore,experienceStore,asOf=currentSituation?.establishedAt,
  thread=null,notBefore=experienceStore?.latestLifeEpoch?.(threadId)??null,readCache=null,
}) {
  return collectSocialContactEvidence({
    threadId,
    currentSituation,
    livedNowStore,
    experienceStore,
    asOf,
    orientation: thread === null ? null : (locusOf(thread, "social_contact")?.orientation ?? null),
    ambienceEnabled: thread !== null && ambienceFelt(),
    crowdingMap: AMBIENCE_PERCEPT.crowding,
    ambientCrowd: AMBIENT_CROWD,
    ambientEase: AMBIENT_EASE,
    notBefore,
    readCache,
  });
}

// What this Body inherited in one family (its locus): the orientation, and
// the persistence that sets, for trust, how fast it forgives and, for
// attachment, how long longing lasts; nothing when inherited differences are
// switched off.
// The core Body, with any drive it had to leave out reported for debugging
// (body-faults.mjs): which Thread, and where in World it was being felt.
const evaluateIntrinsicRegulation=({threadId=null,where=null,...args})=>reportBodyFaults(evaluateBody(args),{threadId,where});
// One accessor for every life (core/src/inherited-locus.mjs).
function locusOf(thread,family,development=null){
  return inheritedLocus({urgeProjection:thread.genome?.urgeProjection??null,family,organismPolicy,development});
}
// The loci the social Body reads, for an operator's view of it.
export function socialBodyLoci(thread){
  return Object.freeze({trust:locusOf(thread,"trust"),standing:locusOf(thread,"standing"),
    exploration:locusOf(thread,"exploration"),attachment:locusOf(thread,"attachment_proximity"),mood:locusOf(thread,"mood"),way:wayOf(thread)});
}
const trustLocus=(thread)=>locusOf(thread,"trust"),wayOf=(thread)=>locusOf(thread,"social_energy")?.orientation??null;
const standingLocus=(thread)=>locusOf(thread,"standing");
// How weary this Body is of what it has been going over (S5b).
const wearyOf=({thread,experienceStore,at})=>wearinessOf({experienceStore,threadId:thread.threadId,at,
  persistence:locusOf(thread,"exploration")?.persistence??0});
function selfOf({thread,experienceStore,at,readCache=null}){
  if(!readCache)return selfStanding({experienceStore,threadId:thread.threadId,at,standingLocus:standingLocus(thread)});
  const key=`${thread.threadId}\0${at}`;
  if(readCache.self.has(key))return readCache.self.get(key);
  const value=selfStanding({experienceStore,threadId:thread.threadId,at,standingLocus:standingLocus(thread)});
  readCache.self.set(key,value);
  return value;
}

// Mood (ADR-0038 B5): the share of what this Body felt lately, toward people
// (standing, recalled memory joy B3, the moments of its talks, vicarious story
// & fate feelings ADR-0043) and in what it did (learning, closure answer joy
// ADR-0044), that spilled into a general tone (dry-run:mood-feeders).
// A memory of someone brings back a little of the joy of them (core's reminded_of).
const REMINDED_JOY=HAPPENINGS.reminded_of.self.joy;
// How the world's moments touched it, in its own reading (Dec 30): among people to
// that side of its mood, alone to its doing; a talk or occasion once, by peak and end.
function momentMoodMoments({experienceStore,threadId,at}){
  if(typeof experienceStore?.listMoments!=="function")return {people:[],doing:[]};
  const since=new Date(Date.parse(at)-7*86_400_000).toISOString();
  const moments=momentsTogether(experienceStore.listMoments(threadId,null,{since,before:at,limit:96})).map(item=>({at:item.at,value:item.tone,people:item.channel==="met"}));
  return {people:moments.filter(item=>item.people),doing:moments.filter(item=>!item.people)};
}
function moodFor({thread,experienceStore,at,self,memoryJoy=[],lately={}}){
  const attachmentLocus=locusOf(thread,"attachment_proximity");
  const moments=momentMoodMoments({experienceStore,threadId:thread.threadId,at});
  const mood=moodOf({
    people:[...(self?.felt??[]),...memoryJoy,...moments.people,
      ...vicariousMoodMoments({experienceStore,threadId:thread.threadId,at,attachmentLocus,lately})],
    doing:[...learningMoments({experienceStore,threadId:thread.threadId,at}),...moments.doing,
      ...closureMoodMoments({experienceStore,threadId:thread.threadId,at,attachmentLocus})],
    at,moodLocus:locusOf(thread,"mood")});
  return mood.level===0&&mood.baseline===0?null:mood;
}
const moodFrame=(mood,self)=>mood===null?{}:{mood:{level:mood.level,baseline:mood.baseline,
  evidenceRefs:self?.evidenceRefs?.length>0?[...self.evidenceRefs]:["self:mood"]}};

// Status felt toward each person (ADR-0037): core standingPercept
// (core/src/regard.mjs), shared with Genesis childhood (ADR-0053).

function regardForThread({thread,otherThreadId,experienceStore,at,readCache=null}){
  const compute=()=>regardOf({experienceStore,threadId:thread.threadId,otherThreadId,at,trustLocus:trustLocus(thread),
    standingLocus:standingLocus(thread),attachmentLocus:locusOf(thread,"attachment_proximity")});
  if(!readCache)return compute();
  const key=`${thread.threadId}\0${otherThreadId}\0${at}`;
  if(readCache.regard.has(key))return readCache.regard.get(key);
  const value=compute();
  readCache.regard.set(key,value);
  return value;
}

const HOME_DOORS=Object.freeze(["time","place","care"]);
const NEAR_DOORS=Object.freeze(["place","conversation"]);

function isOwnHouseholdRef({threadId,entityRef,household,experienceStore}){
  if(typeof household==="boolean")return household;
  if(!entityRef.startsWith("world_person:person_hh_"))return false;
  if(typeof experienceStore?.getWorldPersonChildhoodHistory==="function"){
    return experienceStore.getWorldPersonChildhoodHistory(threadId,entityRef)!==null;
  }
  return true;
}

function regardForOtherPerson({thread,otherRef,experienceStore,livedNowStore=null,at,readCache=null,development=null}){
  const compute=()=>regardOfOther({experienceStore,livedNowStore,threadId:thread.threadId,other:otherRef,at,
    trustLocus:locusOf(thread,"trust",development),standingLocus:locusOf(thread,"standing",development),
    attachmentLocus:locusOf(thread,"attachment_proximity",development)});
  if(!readCache)return compute();
  const key=`${thread.threadId}\0${otherRef}\0${at}`;
  if(readCache.regard.has(key))return readCache.regard.get(key);
  const value=compute();
  readCache.regard.set(key,value);
  return value;
}

// The regard, and the doors open between them, that the Body's bond reads.
// Supports Thread counterparties (`thr_...`), returning human visitors
// (`human:person_...`, ADR-0045 / G4.3 K2), and World people (`world_person:...`:
// household members and place regulars) on the one Body path.
function regardWithDoors({thread,otherThreadId,household=undefined,experienceStore,livedNowStore=null,at,readCache=null,development=null}){
  if(typeof otherThreadId==="string"&&otherThreadId.startsWith("human:")){
    const regard=regardForOtherPerson({thread,otherRef:otherThreadId,experienceStore,livedNowStore,at,readCache,development});
    return {...regard,doors:regard.knowing>0?READING_DOORS:[]};
  }
  if(isWorldPersonEntity(otherThreadId)){
    const regard=regardForOtherPerson({thread,otherRef:otherThreadId,experienceStore,livedNowStore,at,readCache,development});
    const doors=regard.knowing<=0?[]
      :isOwnHouseholdRef({threadId:thread.threadId,entityRef:otherThreadId,household,experienceStore})?HOME_DOORS:NEAR_DOORS;
    return {...regard,doors};
  }
  return {...regardForThread({thread,otherThreadId,experienceStore,at,readCache}),
    doors:experienceStore.listOpenDoors?.(thread.threadId,otherThreadId,{before:at})??[]};
}

// The standing part of a percept frame: self-status, status toward each
// person, and the stings a slight fires.
function standingFrame({self=null,people=null}){
  const frame={};
  if(self!==null&&(self.gap!==null||self.self!==0||(self.frustration?.level??0)>0)||(people?.standingPeople??[]).length>0){
    frame.standing={...(self===null?{}:{self:{self:self.self,gap:self.gap,acts:self.acts,
      ...(self.frustration?{frustration:{...self.frustration}}:{}),
      evidenceRefs:self.evidenceRefs.length>0?[...self.evidenceRefs]:["self:standing"]}}),
      people:people?.standingPeople??[]};
  }
  if((people?.urgeTriggers??[]).length>0)frame.urgeTriggers=people.urgeTriggers;
  return frame;
}

// Its meetings join the standing frame: who pushed it, and the tug of guilt.
function withMeeting(frame,meeting){
  if(meeting===null||(meeting.provocation.length===0&&meeting.urgeTriggers.length===0))return frame;
  return {...frame,...(meeting.provocation.length===0?{}:{provocation:meeting.provocation}),
    ...(meeting.urgeTriggers.length===0?{}:{urgeTriggers:[...(frame.urgeTriggers??[]),...meeting.urgeTriggers]})};
}

// How this Thread's Body takes the people it perceives now, each citing the
// World record of their presence: how far it trusts each one and what they
// did to it, curiosity toward anyone it hardly knows or has lost touch with
// (more than half unknown, now), and, toward someone it is bonded to, longing
// while apart and its relief on seeing them (a person is present unless
// marked otherwise, as a party one might write to is not).
const UNKNOWN_NOW_ABOVE=0.5;
const PROMISE_ABOVE=0.1;
const unknownNow=(regard)=>(1-regard.knowing)+0.5*regard.staleness;
// Known by face but not by life (talk-life probe, Dec 23): someone met often
// who has told it little of their own life. Each thing they told of
// themselves (thread_told_of_life) eases it; time spent near them does not.
// Three things told halve it.
const LIFE_UNKNOWN_ABOVE=0.4;
export const lifeKnownFrom=(told)=>1-2**(-Math.max(0,told)/3);
const lifeUnknownOf=(regard,told)=>regard.knowing*(1-lifeKnownFrom(told));
const rounded=(value)=>Math.round(value*1e6)/1e6;
function peoplePercept({thread,people=[],experienceStore,livedNowStore=null,memoryStore=null,at,known=null,self=null,readCache=null,toldOfLife=null,development=null}){
  const regards=people.slice(0,4).filter(person=>person.threadId!==thread.threadId).map(person=>({person,
    regard:known??regardWithDoors({thread,otherThreadId:person.threadId,household:person.household,experienceStore,livedNowStore,at,readCache,development})}));
  if(regards.length===0)return null;
  const attachment=locusOf(thread,"attachment_proximity");
  let apart=null;
  const missingKey=`${thread.threadId}\0${at}\0${memoryStore?"1":"0"}`;
  const memoryJoy=[];
  const bonds=regards.map(({person,regard})=>{
    const bond=bondOf({regard,doors:regard.doors??[]});
    if(bond===0)return null;
    if(apart===null&&experienceStore){
      if(readCache?.missing.has(missingKey))apart=readCache.missing.get(missingKey);
      else{
        apart=missingMoments({experienceStore,memoryStore,threadId:thread.threadId,at});
        readCache?.missing.set(missingKey,apart);
      }
    }
    const reminders=apart?.remindersOf(person.threadId)??[];
    for(const when of reminders)memoryJoy.push({at:when,value:rounded(REMINDED_JOY*bond)});
    const longing=longingOf({bond,regard,orientation:attachment?.orientation??null,
      persistence:attachment?.persistence??0,keeps:missingKeeps(),at,absorbed:apart?.absorbed??[],
      reminders});
    const present=person.present!==false;
    return {personRef:person.threadId,bond,present,longing:longing.level,
      ...(present?{joy:reunionJoy({bond,regard,longing:longing.level})}:{}),
      ...(!present&&longing.reminded?{reminded:true}:{}),
      evidenceRefs:[person.evidenceRef]};
  }).filter(item=>item!==null);
  const standing=standingPercept({regards,bonds,self,at,standingLocus:standingLocus(thread)});
  // Someone new, someone known whose life has moved on, or someone who lately
  // brought it something new (ADR-0041): each interesting in their own right.
  const lifeUnknown=new Map(regards.map(({person,regard})=>[person.threadId,
    rounded(lifeUnknownOf(regard,toldOfLife??experienceStore?.countToldOfLife?.(thread.threadId,person.threadId,{before:at})??0))]));
  const unfamiliarPeople=regards.filter(({person,regard})=>unknownNow(regard)>UNKNOWN_NOW_ABOVE||(regard.promise??0)>=PROMISE_ABOVE
    ||lifeUnknown.get(person.threadId)>LIFE_UNKNOWN_ABOVE)
    .map(({person,regard})=>({personRef:person.threadId,unfamiliarity:rounded(1-regard.knowing),
      staleness:regard.staleness,...((regard.promise??0)>0?{promise:regard.promise}:{}),
      ...(lifeUnknown.get(person.threadId)>0?{lifeUnknown:lifeUnknown.get(person.threadId)}:{}),evidenceRefs:[person.evidenceRef]}));
  return {
    evidenceRefs:[...new Set(regards.map(({person})=>person.evidenceRef))],
    trust:regards.map(({person,regard})=>({personRef:person.threadId,trust:regard.trust,
      hurt:regard.hurt,revived:regard.revived,evidenceRefs:[person.evidenceRef]})),
    ...(bonds.length===0?{}:{bonds}),...likedOf(regards),
    ...(memoryJoy.length===0?{}:{memoryJoy}),
    ...(standing.people.length===0?{}:{standingPeople:standing.people}),
    ...(standing.triggers.length===0?{}:{urgeTriggers:standing.triggers}),
    ...(unfamiliarPeople.length===0?{}:{
      exploration:{unfamiliarPeople},
      urgeAvailability:{exploration:{people:{state:"available",
        evidenceRefs:[...new Set(unfamiliarPeople.flatMap(person=>person.evidenceRefs))]}}},
    }),
  };
}

// The Body levels learning moves (ADR-0041): how fresh something new is,
// how much going deeper has satisfied it, and books begun and not gone back
// to. The regulation core reads them as it reads every urge. Novelty is
// undefined when World cannot measure it.
function learningOf({thread,experienceStore,at}){
  if(typeof experienceStore?.listLearning!=="function")return {competence:0,unfinished:[],lately:null};
  const readings=typeof experienceStore.listThreadReadings!=="function"?[]:experienceStore.listThreadReadings(thread.threadId,{limit:8});
  const unfinished=unfinishedLearning({readings,at});
  const closure=closureOf({experienceStore,threadId:thread.threadId,at,
    closureLocus:locusOf(thread,"closure"),attachmentLocus:locusOf(thread,"attachment_proximity")});
  const titles=Object.fromEntries(readings.map(item=>[`work:${item.workRef}`,item.title]));
  for(const item of closure?.works??[]){
    const key=`work:${item.workRef}`;
    if(!titles[key]){
      const found=experienceStore.getThreadReading?.(thread.threadId,item.workRef)?.title??null;
      if(found)titles[key]=found;
    }
  }
  return {
    // A book it is reading or has finished, as the social Body regards
    // anyone (book life, Dec 8): known and warmed to over its sittings, and
    // so, apart from it, missed in proportion to the bond.
    bookBonds:booksBonded({thread,experienceStore,at,readings}),
    // What its works have left it waiting to understand (ADR-0044).
    closure,
    // What each book on its mind is called.
    titles,
    novelty:noveltyLevel({experienceStore,threadId:thread.threadId,at,persistence:locusOf(thread,"exploration")?.persistence??0}),
    competence:competenceLevel({experienceStore,threadId:thread.threadId,at,persistence:locusOf(thread,"mastery_itch")?.persistence??0}),
    unfinished,
    lately:latelyLearned({experienceStore,threadId:thread.threadId,at,readings}),
  };
}
// A finished one is missed too, held back while finishing it still contents
// it (ADR-0044): remembered with satisfaction rather than missed at once.
// The three most missed.
function booksBonded({thread,experienceStore,at,readings}){
  const attachment=locusOf(thread,"attachment_proximity");
  return readings.filter(book=>book.status==="reading"||book.status==="finished").flatMap(book=>{
    const regard=regardOfOther({experienceStore,threadId:thread.threadId,other:{kind:"work",workRef:book.workRef},at,attachmentLocus:attachment});
    const bond=bondOf({regard,doors:READING_DOORS});
    if(bond===0)return [];
    const longing=longingOf({bond,regard,orientation:attachment?.orientation??null,persistence:attachment?.persistence??0,keeps:missingKeeps(),at});
    const content=book.status==="finished"?contentmentOf({finishedAt:book.lastReadAt,at}):0;
    return [{workRef:book.workRef,bond,present:false,longing:Math.round(longing.level*(1-content)*1e6)/1e6,evidenceRefs:[book.holdingRef]}];
  }).sort((a,b)=>b.longing-a.longing).slice(0,3);
}
// Those in stories still with it (ADR-0043), with what they read of them in.
function othersFor({thread,experienceStore,at,lately={}}){
  return othersInMind({experienceStore,threadId:thread.threadId,at,
    attachmentLocus:locusOf(thread,"attachment_proximity"),keeps:missingKeeps(),lately})
    .map(item=>({...item,title:item.workRef===null?null:experienceStore.getThreadReading?.(thread.threadId,item.workRef)?.title??null}));
}
// For the operator's Body panel: what learning is doing to this Body at a
// moment, read through the same regulation core (never a parallel copy):
// novelty and competence, whether something new lifts it, and how strong its
// pull to tell someone is.
export function learningBodyAt({thread,experienceStore,at}){
  const learning=learningOf({thread,experienceStore,at});
  if(learning.novelty===undefined)return null;
  const frame=evaluateIntrinsicRegulation({threadId:thread.threadId,where:"learning",
    perceptFrame:{asOf:at,evidenceRefs:[`self:learning:${at}`],exploration:{novelty:learning.novelty},...masteryPercept(learning),...closurePercept(learning.closure??null)},
    runtimeBaselines:thread.genome?.runtimeBaselines??{},urgeProjection:thread.genome?.urgeProjection??null,organismPolicy});
  const drive=(family,targetRef)=>frame.drives.find(item=>item.family===family&&item.targetRef===targetRef)??null;
  const novelty=drive("exploration","world:novelty"),share=drive("social_contact","self:share");
  return Object.freeze({novelty:learning.novelty,competence:learning.competence,lifted:novelty?.attained===true,
    noveltyHunger:novelty?.attained?0:novelty?.pressure??0,share:share?.felt===false?0:share?.pressure??0,frame});
}
const closurePercept=(closure)=>closure===null||(closure.works.length===0&&closure.understood===0)?{}
  :{closure:{works:closure.works.map(({workRef,pull,evidenceRefs})=>({workRef,pull,evidenceRefs:[...evidenceRefs]})),
    understood:closure.understood,evidenceRefs:[...closure.evidenceRefs]}};
const masteryPercept=({competence,unfinished})=>competence===0&&unfinished.length===0?{}
  :{mastery:{competence,unfinished:unfinished.map(({workRef,hoursSince,evidenceRefs})=>({workRef,hoursSince,evidenceRefs:[...evidenceRefs]}))}};
// What its felt words need besides the drives: what each unfinished book is
// called, and what it last learned from (ADR-0041), so a pull to tell has
// something to tell. World facts, not feelings: whether they are felt is the
// drives' to say.
// And the ground it keeps coming back to, in its own words (C1), so that
// having had enough of it says of what.
// And who each other in mind is, and in what they read of them (ADR-0043),
// and the question each work has most lately left it holding (ADR-0044).
const withTitles=(frame,{titles={},lately=null,others=[],closure=null}={},ground=null)=>frame===null
  ||(Object.keys(titles).length===0&&lately===null&&ground===null&&others.length===0&&(closure===null||closure.works.length===0))?frame
  :Object.freeze({...frame,
    ...(Object.keys(titles).length===0?{}:{bookTitles:Object.freeze({...titles})}),
    ...(closure===null||closure.works.length===0?{}:{openQuestions:Object.freeze(Object.fromEntries(closure.works.map(item=>[`work:${item.workRef}`,item.question])))}),
    ...(others.length===0?{}:{otherNames:Object.freeze(Object.fromEntries(others.map(item=>[`other:${item.otherRef}`,
      Object.freeze({who:item.who,...(item.title?{title:item.title}:{})})])))}),
    ...(lately===null?{}:{lately}),...(ground===null?{}:{repeatedGround:ground})});

// One evidence-driven Body projection for planning and social attention.
// No extra model call, time tick, or family-specific consumer path.
export function livedRegulationForLivedHistory({
  thread,livedNowStore,currentSituation,experienceStore=null,memoryStore=null,
  asOf=currentSituation?.establishedAt,perceivedPeople=[],commitments=[],readCache=null,
}) {
  if(currentSituation===null)return null;
  if(thread?.threadId!==currentSituation.threadId){
    throw new TypeError("lived regulation situation belongs to another Thread");
  }
  if(!Number.isFinite(Date.parse(asOf))
    ||Date.parse(asOf)<Date.parse(currentSituation.establishedAt)){
    throw new TypeError("regulation asOf precedes the enacted present");
  }
  const cache=readCache??createBodyReadCache();
  const store=experienceStore===null?null:cachedExperienceStore(experienceStore,cache);
  const lifeEpoch=store?.latestLifeEpoch?.(thread.threadId)??null;
  // How far what it has lived has moved its Body from what it inherited (E3;
  // daily snapshot turning at the Thread's local midnight; 0 SQL reads at plasticity 0).
  const development=store?.getDevelopmentOffsets?.(thread.threadId,{birthDate:thread.identity?.birthDate??null,at:asOf,
    timeZone:resolveDevelopmentTimeZone({livedNowStore,threadId:thread.threadId,currentSituation,policy:organismPolicy,cache}),
    policy:organismPolicy})??null;
  // A decision-time frame may evaluate elapsed life without authoring a
  // fictitious World situation. History lookup remains tied to real records.
  const decisionSituation=asOf===currentSituation.establishedAt
    ?currentSituation:{...currentSituation,establishedAt:asOf};
  const continuity=explorationContinuityForLivedHistory({
    livedNowStore,currentSituation:decisionSituation,notBefore:lifeEpoch,
  });
  const contact=store===null?null:socialContactEvidenceForLivedHistory({
    threadId:thread.threadId,currentSituation,livedNowStore,experienceStore:store,asOf,thread,notBefore:lifeEpoch,readCache:cache,
  });
  const socialEnergy=store===null?null:socialEnergyEvidence({
    threadId:thread.threadId,experienceStore:store,asOf,trustLocus:trustLocus(thread),way:wayOf(thread),
    regardFor:(otherThreadId)=>regardForThread({thread,otherThreadId,experienceStore:store,at:asOf,readCache:cache}),
  });
  // Where it feels it stands among the people it knows (ADR-0037), and how
  // weary it is of what it has been going over (S5b). Mood runs before
  // weariness so BodyReadCache serves the 48 h moments window from the 7 d read.
  const self=store===null?null:selfOf({thread,experienceStore:store,at:asOf,readCache:cache});
  const people=store===null||perceivedPeople.length===0?null:peoplePercept({
    thread,people:perceivedPeople,experienceStore:store,livedNowStore,memoryStore,at:asOf,self,readCache:cache,development,
  });
  const livedLately=store===null?{}:latelyLivedByFamily({
    experienceStore:store,threadId:thread.threadId,at:asOf,self,bonds:people?.bonds??[],trust:people?.trust??[],
  });
  const mood=store===null?null:moodFor({thread,experienceStore:store,at:asOf,self,memoryJoy:people?.memoryJoy??[],lately:livedLately});
  const weariness=store===null?0:wearyOf({thread,experienceStore:store,at:asOf});
  const {novelty=continuity.grounded?0:undefined,competence,unfinished,lately,bookBonds=[],closure=null,titles={}}=learningOf({thread,experienceStore:store,at:asOf});
  // The pull outward is eased by life lived out in the world, by its Body's
  // own measure, never by what was new (Article XIV).
  const livedNow=store===null?undefined:livedOut({experienceStore:store,livedNowStore,threadId:thread.threadId,at:asOf,
    persistence:locusOf(thread,"exploration",development)?.persistence??0,readCache:cache});
  const lived=livedNow?.level;
  const ambience=store===null?null:ambiencePercept({thread,experienceStore:store,currentSituation,asOf});
  const others=store===null?[]:othersFor({thread,experienceStore:store,at:asOf,lately:livedLately});
  // How predictable the people here, this place, and active commitments have been (ADR-0050).
  const stability=store===null&&commitments.length===0?[]:stabilityPercept({experienceStore:store,livedNowStore,threadId:thread.threadId,
    people:perceivedPeople,placeRef:currentSituation.location?.placeRef??null,commitments,at:asOf,
    persistence:locusOf(thread,"stability")?.persistence??0,sensoryOrientation:locusOf(thread,"sensory_load")?.orientation??null,
    thermalOrientation:locusOf(thread,"thermal_comfort")?.orientation??null,toEnvironment:ambienceEnvironment});
  // What its meetings did to it: being pushed, threatened, guilted (P5a).
  const meeting=store===null?null:meetingPercept({experienceStore:store,threadId:thread.threadId,at:asOf,
    provocationPersistence:locusOf(thread,"provocation")?.persistence??0,remorsePersistence:locusOf(thread,"remorse")?.persistence??0});
  const pushed=meeting!==null&&(meeting.provocation.length>0||meeting.urgeTriggers.length>0);
  // What the world did to it itself, still with it, and what here eases it (E2).
  const safety=store===null?null:safetyPercept({experienceStore:store,livedNowStore,threadId:thread.threadId,currentSituation,at:asOf,
    persistence:locusOf(thread,"safety_threat",development)?.persistence??0,readCache:cache});
  if(!continuity.grounded&&contact===null&&socialEnergy===null&&people===null&&self?.gap==null&&!pushed
    &&weariness===0&&novelty===undefined&&lived===undefined&&competence===0&&unfinished.length===0&&mood===null&&ambience===null
    &&others.length===0&&bookBonds.length===0&&(closure===null||(closure.works.length===0&&closure.understood===0))
    &&stability.length===0&&safety===null)return null;
  const frame=evaluateIntrinsicRegulation({threadId:thread.threadId,where:"lived history",
    perceptFrame:{
      asOf,
      evidenceRefs:[...new Set([
        ...(continuity.grounded?continuity.evidenceRefs:[]),
        ...(contact?.evidenceRefs??[]),
        ...(socialEnergy?.evidenceRefs??[]),
        ...(people?.evidenceRefs??[]),
        ...(ambience?.evidenceRefs??[]),
      ])],
      ...(ambience?.environment==null?{}:{environment:ambience.environment}),
      ...(ambience===null||ambience.sensoryLoad===0?{}:{internal:{sensoryLoad:ambience.sensoryLoad}}),
      exploration:{
        ...(lived!==undefined?{lived,livedFresh:livedNow.fresh}:novelty===undefined?{}:{novelty}),
        ...(people?.exploration??{}),
        ...(weariness>0?{weariness}:{}),
      },
      ...masteryPercept({competence,unfinished}),
      ...closurePercept(closure),
      ...(people?.urgeAvailability===undefined?{}:{urgeAvailability:people.urgeAvailability}),
      ...(people===null?{}:{trust:people.trust}),...(people?.liked===undefined?{}:{liked:people.liked}),
      ...(people?.bonds===undefined&&bookBonds.length===0?{}:{bonds:[...(people?.bonds??[]),...bookBonds]}),
      ...withMeeting(standingFrame({self,people}),meeting),
      ...(others.length===0?{}:{others:others.map(({otherRef,family,size,attitude,situation,open,closeToHome,vividness,doerRef,evidenceRefs})=>
        ({otherRef,family,size,attitude,situation,open,...(closeToHome?{closeToHome}:{}),
          ...(vividness===undefined?{}:{vividness}),...(doerRef===undefined?{}:{doerRef}),evidenceRefs}))}),
      ...moodFrame(mood,self),
      ...(stability.length===0?{}:{stability}),
      ...(safety===null?{}:{safety}),
      ...(contact===null?{}:{contact}),
      ...(socialEnergy===null?{}:{socialEnergy}),
    },
    runtimeBaselines:thread.genome?.runtimeBaselines??{},
    urgeProjection:thread.genome?.urgeProjection??null,
    organismPolicy,
    ...(development===null||Object.keys(development).length===0?{}:{development}),
  });
  return withTitles(frame,{titles,lately,others,closure},experienceStore===null?null
    :repeatedGroundName({experienceStore,threadId:thread.threadId,at:asOf}));
}

// The social Body during a live conversation: the battery where it stood
// when the talk began, drained by each turn spoken or heard since, less as
// the other is known and trusted. How far it trusts them is felt too, and
// someone hardly known is a pull for a Body inherited to seek new people.
export function socialBodyInConversation({thread,start,regard,turns,asOf,other,self=null,talkedOverNow=0,
  heardNow=[],weariness=0,learning={competence:0,unfinished:[]},mood=null,ground=null,toldOfLife=0}){
  const evidenceRefs=[...(start?.evidenceRefs??[]),`self:conversation-turns:${turns}`];
  // Being cut off in this very talk, and how the other's words just landed
  // (ADR-0037 C3b), are felt at once.
  const fresh=[...heardNow].reverse().map(item=>({act:item.act,by:"them",at:asOf,witnesses:item.witnesses??0}));
  const now=talkedOverNow===0&&fresh.length===0?regard:{...regard,lately:[...fresh,
    ...Array.from({length:talkedOverNow},()=>({act:"talked_over",by:"them",at:asOf,witnesses:0})),...(regard.lately??[])]};
  const {standingPeople,urgeTriggers,memoryJoy:_mj,...people}=peoplePercept({thread,people:[other],at:asOf,known:now,self,toldOfLife})??{};
  // What learning lately did for it, felt in the talk as everywhere else (ADR-0041).
  const exploration={...(people.exploration??{}),...(weariness>0?{weariness}:{}),
    ...(learning.novelty===undefined?{}:{novelty:learning.novelty})};
  return withTitles(evaluateIntrinsicRegulation({threadId:thread.threadId,where:"conversation",
    perceptFrame:{asOf,evidenceRefs,
      socialEnergy:{depletion:conversationDepletion({start,turns,...regard,weariness,way:wayOf(thread),
        frustration:self?.frustration?.level??0}),evidenceRefs},
      ...people,...standingFrame({self,people:{standingPeople,urgeTriggers}}),...moodFrame(mood,self),
      ...(Object.keys(exploration).length===0?{}:{exploration}),...masteryPercept(learning)},
    runtimeBaselines:thread.genome?.runtimeBaselines??{},
    urgeProjection:thread.genome?.urgeProjection??null,
    organismPolicy,
  }),learning,ground);
}

// Where a conversation's battery starts, and how known and trusted the other
// is, for this Thread's Body.
export function socialBodyBeforeTalk({thread,otherThreadId,experienceStore,asOf,readCache=null}){
  const cache=readCache??createBodyReadCache();
  const store=cachedExperienceStore(experienceStore,cache);
  const self=selfOf({thread,experienceStore:store,at:asOf,readCache:cache});
  const mood=moodFor({thread,experienceStore:store,at:asOf,self});
  return {
    start:socialEnergyEvidence({threadId:thread.threadId,experienceStore:store,asOf,trustLocus:trustLocus(thread),way:wayOf(thread),
      regardFor:(id)=>regardForThread({thread,otherThreadId:id,experienceStore:store,at:asOf,readCache:cache})}),
    regard:regardWithDoors({thread,otherThreadId,experienceStore:store,at:asOf,readCache:cache}),
    self,
    weariness:wearyOf({thread,experienceStore:store,at:asOf}),
    learning:learningOf({thread,experienceStore:store,at:asOf}),
    // The mood it brings to the talk; what happens in it spills afterward.
    mood,
    ground:repeatedGroundName({experienceStore:store,threadId:thread.threadId,at:asOf}),
  };
}

// How this Thread's Body takes the people it perceives now: how far it
// trusts each, and curiosity toward anyone it hardly knows.
export function bodyTowardPeople({thread,people,experienceStore,livedNowStore=null,memoryStore=null,asOf,readCache=null,currentSituation=null}){
  const cache=readCache??createBodyReadCache();
  const store=cachedExperienceStore(experienceStore,cache);
  const self=selfOf({thread,experienceStore:store,at:asOf,readCache:cache});
  const percept=peoplePercept({thread,people,experienceStore:store,livedNowStore,memoryStore,at:asOf,self,readCache:cache});
  if(percept===null)return null;
  const {standingPeople,urgeTriggers,memoryJoy:_mj,...rest}=percept;
  // Apart from someone it likes, its want for company is felt toward them (liking, D, Dec 30).
  const contact=currentSituation===null||livedNowStore===null||!people.some(person=>person.present===false)?null
    :socialContactEvidenceForLivedHistory({threadId:thread.threadId,currentSituation,livedNowStore,experienceStore:store,asOf,thread,readCache:cache});
  return evaluateIntrinsicRegulation({threadId:thread.threadId,where:"toward people",
    perceptFrame:{asOf,...rest,...(contact===null?{}:{contact}),...standingFrame({self:null,people:{standingPeople,urgeTriggers}})},
    runtimeBaselines:thread.genome?.runtimeBaselines??{},
    urgeProjection:thread.genome?.urgeProjection??null,
    organismPolicy,
  });
}

export function livedInteroceptionForLivedHistory(input){
  const frame=livedRegulationForLivedHistory(input);
  return frame===null?null:projectInteroception(frame);
}

function frameForSituation({ thread, situation, livedNowStore, experienceStore }) {
  if (situation === null) return null;
  const plan = livedNowStore.latestPlan(thread.threadId, "personal", {
    at:situation.establishedAt,
  });
  if (plan === null) return null;

  const assessment = assessFlightPlanPresence({
    plan,
    at:situation.establishedAt,
    observation:observationFromCurrentSituation(situation),
  });
  if (assessment === null) return null;

  const ambience=experienceStore===null?null
    :ambiencePercept({thread,experienceStore,currentSituation:situation,asOf:situation.establishedAt});
  return evaluateIntrinsicRegulation({threadId:thread.threadId,where:"situation",
    perceptFrame:{
      asOf:situation.establishedAt,
      evidenceRefs:[...situation.evidenceRefs],
      ...(ambience?.environment==null?{}:{environment:ambience.environment}),
      ...(ambience===null||ambience.sensoryLoad===0?{}:{internal:{sensoryLoad:ambience.sensoryLoad}}),
      ...(experienceStore===null?{}:{
        contact:socialContactEvidenceForLivedHistory({
          threadId:thread.threadId,currentSituation:situation,livedNowStore,experienceStore,thread,
        })??undefined,
        socialEnergy:socialEnergyEvidence({
          threadId:thread.threadId,experienceStore,asOf:situation.establishedAt,trustLocus:trustLocus(thread),way:wayOf(thread),
        })??undefined,
      }),
    },
    targets:[assessment.presenceTarget],
    runtimeBaselines:thread.genome?.runtimeBaselines ?? {},
    urgeProjection:thread.genome?.urgeProjection??null,
    organismPolicy,
  });
}

export async function runLivedNowRegulationPulse({
  threadId,
  previousSituation,
  currentSituation,
  worldStore,
  livedNowStore,
  semanticStateStore,
  modelAdapter,
  experienceStore=null,
  thresholdOnly=false,
}) {
  requireMethod(worldStore, "getThread");
  requireMethod(livedNowStore, "latestPlan");
  requireMethod(semanticStateStore, "listCurrentState");
  requireMethod(semanticStateStore, "recordState");
  requireMethod(modelAdapter, "invoke");

  const thread = worldStore.getThread(threadId, { required:false });
  if (thread === null) throw new TypeError(`Thread ${threadId} was not found`);
  if (currentSituation?.threadId !== threadId) {
    throw new TypeError("current LivedNow situation must belong to the regulated Thread");
  }
  if (previousSituation !== null && previousSituation?.threadId !== threadId) {
    throw new TypeError("previous LivedNow situation must belong to the regulated Thread");
  }

  const currentFrame = frameForSituation({ thread, situation:currentSituation, livedNowStore, experienceStore });
  if (currentFrame === null) {
    return Object.freeze({
      attention:null,
      interpretation:null,
      organismTrace:null,
    });
  }

  // No prior lived state means there is no observed transition to interpret yet.
  const previousFrame = previousSituation === null
    ? structuredClone(currentFrame)
    : frameForSituation({ thread, situation:previousSituation, livedNowStore, experienceStore });

  const attention = selectRegulationAttention(previousFrame, currentFrame);
  if (attention === null || (thresholdOnly && attention.reason !== "threshold")) {
    return Object.freeze({
      attention:null,
      interpretation:null,
      organismTrace:null,
    });
  }

  const interpretation = await interpretIntrinsicRegulation({
    thread,
    regulationFrame:currentFrame,
    semanticStateStore,
    modelAdapter,
  });

  return Object.freeze({
    attention:structuredClone(attention),
    interpretation,
    organismTrace:regulationOrganismTrace({
      currentFrame,
      attention,
      interpretation,
      socialPresence:null,
    }),
  });
}
