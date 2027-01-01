// Role in Fibre: Agreed meeting appointments between Threads — parsing
// spoken proposals, local-time resolution, planning injection, and settlement.
import { civilMomentText, instantOfLocal } from "#core/src/civil-time.mjs";
import { promptRequest } from "./cognition-prompts.mjs";
import { observablePerson } from "./world-observable-person.mjs";
import { createEncounterVisualization } from "./lived-encounter-visualization.mjs";
import { queueThreadExperienceConsolidation } from "./lived-experience-consolidation-queue.mjs";
import { planningLocalityForPlace,planningPublicDiscoveries } from "./lived-now-service.mjs";
import { assertId,assertIsoTimestamp,assertNonEmpty,assertPlainObject,canonicalJson,sha256 } from "./persistence-common.mjs";
import { hereOf, hereRefOf } from "./place-presence.mjs";
import { programSittings } from "./venue-schedule.mjs";

// Appointments: two Threads agree in conversation to meet at a place and time
// (the time door). Each later decides for itself whether to go; World reads
// only where both actually were and records kept or broken. What a missed
// meeting meant is each Thread's own. See docs/architecture/social-life.md §7.

// Kept when both were at the place at some moment in this window around the
// agreed time. Reversible constants, not social rules.
export const APPOINTMENT_EARLY_MS=15*60_000;
export const APPOINTMENT_LATE_MS=30*60_000;
const LATEST_MS=3*86_400_000;
const MINIMUM_NOTICE_MS=60*60_000;
const PLAN_BOUNDARY_BUFFER_MS=30*60_000;
// How long a check waits for a life not yet enacted through the window.
const SETTLE_PATIENCE_MS=6*3_600_000;
const RETRY_MS=10*60_000;
const MEETING_PLACE_LIMIT=12;

// The last proposal in a Story, and whether the other person then agreed to it.
export function meetingProposalIn(story){
  const beats=story?.beats??[];
  const index=beats.findLastIndex(beat=>beat.proposesMeeting===true);
  if(index<0)return null;
  const proposal=beats[index];
  const agreement=beats.slice(index+1).find(beat=>beat.agreesToMeet===true
    &&beat.actorThreadId!==proposal.actorThreadId)??null;
  return Object.freeze({proposerThreadId:proposal.actorThreadId,proposalText:proposal.text,
    agreedBy:agreement?.actorThreadId??null,agreementText:agreement?.text??null});
}

// Public venues this Thread knows and can reach: where it is, where it has
// recently been, what it was told of, and today's City Guide around it. Only a
// World-attested public venue is a place two people can actually share.
export function meetingPlacesFor({livedNowStore,situatedLifeStore=null,threadId,at}){
  const refs=[
    livedNowStore?.getCurrentSituation?.(threadId)?.location?.placeRef,
    ...(livedNowStore?.listRecentSituations?.(threadId,{limit:16})??[])
      .map(situation=>situation.location?.placeRef),
    ...(livedNowStore?.listKnownPublicPlaces?.(threadId)??[]).map(place=>place.ref),
  ];
  const current=livedNowStore?.getCurrentSituation?.(threadId)??null;
  if(current?.location?.kind==="place"){
    const locality=planningLocalityForPlace({livedNowStore,threadId,placeRef:current.location.placeRef,
      placeEpisodes:situatedLifeStore?.listCurrentPlaceEpisodes?.(threadId)??[]});
    refs.push(...planningPublicDiscoveries(livedNowStore,locality,at).map(place=>place.ref));
  }
  const places=new Map();
  for(const ref of refs){
    if(typeof ref!=="string"||places.has(ref))continue;
    const place=livedNowStore.getPublicPlace?.(ref)??null;
    if(place?.physicalVenue?.ref)places.set(ref,place);
  }
  return [...places.values()].slice(0,MEETING_PLACE_LIMIT);
}

// One earliest-meeting bound shared by live talk proposals, message proposals,
// and message agreements: at least MINIMUM_NOTICE_MS (60m) from now, and at
// least PLAN_BOUNDARY_BUFFER_MS (30m) past each relevant Thread's current
// personal plan horizonEnd so the meeting can enter the next plan with travel
// headroom (e.g. a 16:00 programme after a 15:01 plan rollover).
export function earliestMeetingAt({livedNowStore,threadIds,at}){
  const atMs=Date.parse(at);
  let earliestMs=atMs+MINIMUM_NOTICE_MS;
  for(const threadId of threadIds){
    const horizonEnd=livedNowStore?.latestPlan?.(threadId,"personal",{at})?.horizonEnd??null;
    const horizonMs=horizonEnd?Date.parse(horizonEnd):Number.NaN;
    if(Number.isFinite(horizonMs)){
      earliestMs=Math.max(earliestMs,horizonMs+PLAN_BOUNDARY_BUFFER_MS);
    }
  }
  return new Date(earliestMs).toISOString();
}

// Qualify a place's displayName with its parentRef's displayName when the name
// is ambiguous among offered places or at neighbourhood precision (and does not
// already contain the parent's name). Unique city venues stay unchanged.
export function qualifiedPlaceName(livedNowStore,place,allPlaces=null){
  const base=String(place?.displayName??"").trim();
  if(!base)return base;
  const lower=base.toLowerCase();
  const ambiguous=Array.isArray(allPlaces)
    &&allPlaces.filter(item=>String(item?.displayName??"").trim().toLowerCase()===lower).length>1;
  const neighbourhood=place?.mapPrecision==="neighbourhood";
  if(!ambiguous&&!neighbourhood)return base;
  const parentRef=typeof place?.parentRef==="string"?place.parentRef:null;
  if(!parentRef)return base;
  const parentName=livedNowStore?.getPublicPlace?.(parentRef)?.displayName?.trim()??null;
  if(!parentName||lower.includes(parentName.toLowerCase()))return base;
  return `${base} (${parentName})`;
}

// What a Thread in talk knows of when and where it could meet someone again
// (M1): its local day and time, and a few public places it knows, each with
// what is on there in the coming week, as the place's own programme says.
// World facts only; whether to propose, and where, is the Thread's.
const TALK_PLACES=4;
const WEEK_MS=7*86_400_000;
export function meetingContextFor({livedNowStore,situatedLifeStore=null,experienceStore=null,threadId,otherThreadId=null,at}){
  const timeZone=livedNowStore.currentLocationTimeZone?.(threadId)??null;
  const places=meetingPlacesFor({livedNowStore,situatedLifeStore,threadId,at});
  if(places.length===0||timeZone===null)return null;
  const endAt=new Date(Date.parse(at)+WEEK_MS).toISOString();
  const onThere=(place)=>place.discovery?.programs&&typeof place.timeZone==="string"
    ?programSittings(place.discovery.programs,{startAt:at,endAt},place.timeZone).slice(0,3).map(({day,from,to,what})=>({day,from,to,what})):[];
  const shown=places.map(place=>({place:qualifiedPlaceName(livedNowStore,place,places),on:onThere(place)}))
    .sort((a,b)=>b.on.length-a.on.length).slice(0,TALK_PLACES);
  // Own plan end only (never another Thread's plan), so the speaker knows when
  // its current horizon finishes and a future meeting could begin.
  const planEnd=livedNowStore.latestPlan?.(threadId,"personal",{at})?.horizonEnd??null;
  // Upcoming agreed meetings with this specific person only (World fact, no rule).
  const agreedMeetingsWithThem=experienceStore!==null&&typeof otherThreadId==="string"
    ?(experienceStore.listAppointments?.(threadId,{from:at,limit:12})??[])
      .filter(item=>item.outcome===null
        &&Date.parse(item.startsAt)>Date.parse(at)
        &&(item.proposerThreadId===otherThreadId||item.partnerThreadId===otherThreadId))
      .sort((a,b)=>a.startsAt.localeCompare(b.startsAt))
      .slice(0,4)
      .map(item=>{
        const pub=livedNowStore.getPublicPlace?.(item.placeRef)??null;
        const placeLabel=pub!==null?qualifiedPlaceName(livedNowStore,pub,places):item.placeName;
        return Object.freeze({place:placeLabel,when:localMoment(item.startsAt,timeZone)});
      })
    :[];
  return Object.freeze({localNow:localMoment(at,timeZone),
    ...(typeof planEnd==="string"?{currentPlanEndsAt:localMoment(planEnd,timeZone)}:{}),
    ...(agreedMeetingsWithThem.length===0?{}:{agreedMeetingsWithThem:Object.freeze(agreedMeetingsWithThem)}),
    placesYouKnow:shown.map(({place,on})=>Object.freeze({place,...(on.length===0?{}:{onThere:on})}))});
}

// Civil time is core's (civil-time.mjs); these names stay for their callers.
export const localMoment=(at,timeZone)=>civilMomentText(at,timeZone);
export { instantOfLocal };

function normalizeOfferedKeyMap(offered){
  const keyToRef=new Map();
  if(offered instanceof Map){
    for(const [k,v] of offered.entries()){
      const ref=typeof v==="string"?v:(v?.placeRef??v?.ref??null);
      if(typeof k==="string"&&k.trim()&&typeof ref==="string"&&ref.trim())keyToRef.set(k.trim(),ref.trim());
    }
  }else if(Array.isArray(offered)){
    for(const item of offered){
      const ref=item?.placeRef??item?.ref??null;
      if(typeof item?.key==="string"&&item.key.trim()&&typeof ref==="string"&&ref.trim())keyToRef.set(item.key.trim(),ref.trim());
    }
  }else if(offered&&typeof offered==="object"){
    for(const [k,v] of Object.entries(offered)){
      const ref=typeof v==="string"?v:(v?.placeRef??v?.ref??null);
      if(typeof k==="string"&&k.trim()&&typeof ref==="string"&&ref.trim())keyToRef.set(k.trim(),ref.trim());
    }
  }
  return keyToRef;
}

// Keys-only public-venue learning after a conversation (M1): the caller supplies
// public place keys already selected by structured cognition (never prose or
// names). World bounds learning strictly by the teller's known public places,
// ignores private places and anything the listener already knows, records
// friend provenance (`learnedFromThreadId`, `sourceRef`, `learnedAt`), and is
// idempotent by `(listenerThreadId, placeRef)` / `sourceRef`.
export function learnMentionedPublicPlaces({
  livedNowStore,
  listenerThreadId,
  tellerThreadId,
  placeRefs=[],
  at,
  sourceRef,
}={}){
  assertId("listenerThreadId",listenerThreadId);
  assertId("tellerThreadId",tellerThreadId);
  assertIsoTimestamp("learnMentionedPublicPlaces at",at);
  assertId("learnMentionedPublicPlaces sourceRef",sourceRef);
  if(typeof livedNowStore?.learnPublicPlace!=="function"||listenerThreadId===tellerThreadId
    ||!Array.isArray(placeRefs)||placeRefs.length===0){
    return Object.freeze([]);
  }
  const tellerKnown=new Set(
    (livedNowStore.listKnownPublicPlaces?.(tellerThreadId,{limit:64})??[]).map((place)=>place.ref),
  );
  const tellerCurrent=livedNowStore.getCurrentSituation?.(tellerThreadId)?.location?.placeRef ?? null;
  if(typeof tellerCurrent==="string"&&livedNowStore.getPublicPlace?.(tellerCurrent)?.physicalVenue?.ref){
    tellerKnown.add(tellerCurrent);
  }
  if(tellerKnown.size===0)return Object.freeze([]);

  const listenerKnown=new Set(
    (livedNowStore.listKnownPublicPlaces?.(listenerThreadId,{limit:64})??[]).map((place)=>place.ref),
  );
  const learned=[];
  const seen=new Set();
  for(const raw of placeRefs){
    if(typeof raw!=="string")continue;
    const placeRef=raw.trim();
    if(!placeRef||seen.has(placeRef))continue;
    seen.add(placeRef);
    if(!tellerKnown.has(placeRef)||listenerKnown.has(placeRef))continue;
    const pub=livedNowStore.getPublicPlace?.(placeRef)??null;
    if(!pub?.physicalVenue?.ref)continue;
    const inserted=livedNowStore.learnPublicPlace(listenerThreadId,placeRef,{
      learnedFromThreadId:tellerThreadId,
      sourceRef,
      learnedAt:at,
    });
    if(inserted!==false){
      listenerKnown.add(placeRef);
      learned.push(placeRef);
    }
  }
  return Object.freeze(learned);
}

// The proposer turns its own spoken words into one of the places it knows and
// a local time. Words it cannot ground stay just talk, with a structured drop
// reason (`place_unknown`, `time_missing`, `time_too_soon`, `time_too_late`).
async function resolveProposal({thread,proposal,places,livedNowStore=null,offeredPlaces=null,at,earliest,latest,modelAdapter}){
  const timeZone=places[0].timeZone;
  const keyToRef=normalizeOfferedKeyMap(offeredPlaces);
  const refToKey=new Map();
  for(const [k,ref] of keyToRef.entries()){
    if(!refToKey.has(ref))refToKey.set(ref,k);
  }
  const input={
    proposer:{threadId:thread.threadId,name:thread.identity?.name??null},
    spokenProposal:proposal.proposalText,
    reply:proposal.agreementText,
    now:localMoment(at,timeZone),
    earliest:localMoment(earliest,timeZone),
    latest:localMoment(latest,timeZone),
    places:places.map(place=>({placeRef:place.ref,name:qualifiedPlaceName(livedNowStore,place,places),
      ...(refToKey.has(place.ref)?{key:refToKey.get(place.ref)}:{}),
      ...(place.locality?{city:place.locality}:{})})),
  };
  const validPlaceTokens=[...new Set([...places.map(place=>place.ref),...refToKey.values()])];
  const invocation=await modelAdapter.invoke({
    ...promptRequest("social.meeting-proposal",{threadId:thread.threadId}),
    input,
    responseSchema:{type:"object",additionalProperties:false,required:["placeRef","localStart"],
      properties:{
        placeRef:{anyOf:[{type:"string",enum:validPlaceTokens},{type:"null"}]},
        localStart:{anyOf:[{type:"string",pattern:"^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}$"},{type:"null"}]},
      }},
    clientRequestId:`meeting-proposal_${sha256(canonicalJson(input)).slice(0,32)}`,
  });
  assertPlainObject("meeting proposal",invocation.output);
  const chosenToken=invocation.output.placeRef;
  const resolvedRef=typeof chosenToken==="string"?(keyToRef.get(chosenToken)??chosenToken):null;
  const place=places.find(item=>item.ref===resolvedRef)??null;
  if(place===null)return Object.freeze({ok:false,reason:"place_unknown"});
  const startsAt=instantOfLocal(invocation.output.localStart,place.timeZone??timeZone);
  if(startsAt===null)return Object.freeze({ok:false,reason:"time_missing"});
  if(Date.parse(startsAt)<Date.parse(earliest))return Object.freeze({ok:false,reason:"time_too_soon"});
  if(Date.parse(startsAt)>Date.parse(latest))return Object.freeze({ok:false,reason:"time_too_late"});
  const placeName=qualifiedPlaceName(livedNowStore,place,places);
  return Object.freeze({ok:true,place,placeName,startsAt});
}

// After a conversation: a proposal names a place the other is now told of,
// whatever it answered; an agreed one becomes an appointment. It must fall
// after both people's current plans end, so each meets it in its own next plan.
export async function admitMeetingProposal({encounterStory,threads,livedNowStore,situatedLifeStore=null,
  experienceStore,modelAdapter,at,offeredPlaces=null}){
  const proposal=meetingProposalIn(encounterStory.story);
  if(proposal===null)return null;
  const proposer=threads.find(thread=>thread.threadId===proposal.proposerThreadId);
  const partner=threads.find(thread=>thread.threadId!==proposal.proposerThreadId);
  if(proposer===undefined||partner===undefined)return null;
  const places=meetingPlacesFor({livedNowStore,situatedLifeStore,threadId:proposer.threadId,at});
  if(places.length===0||!places[0].timeZone)return Object.freeze({outcome:"no_meeting_place"});
  const earliest=earliestMeetingAt({livedNowStore,threadIds:[proposer.threadId,partner.threadId],at});
  const latest=new Date(Date.parse(at)+LATEST_MS).toISOString();
  const resolved=await resolveProposal({thread:proposer,proposal,places,livedNowStore,offeredPlaces,at,earliest,latest,modelAdapter});
  if(!resolved.ok)return Object.freeze({outcome:"unresolved",reason:resolved.reason});
  // Being told where is learning a place, whether or not one agrees to go.
  // Public venues enter `thread_known_places` with friend provenance; private
  // places (e.g. a home) carry factual provenance in `thread_known_private_places` (N1).
  const resolvedHere=hereOf(livedNowStore,proposer.threadId,resolved.place.ref);
  const hereRef=resolvedHere?.hereRef??resolved.place.physicalVenue?.ref??resolved.place.ref;
  if(resolved.place.physicalVenue?.ref){
    livedNowStore.learnPublicPlace(partner.threadId,resolved.place.ref,{
      learnedFromThreadId:proposer.threadId,
      sourceRef:encounterStory.encounterId,
      learnedAt:at,
    });
  }else if(typeof livedNowStore.learnPrivatePlace==="function"){
    livedNowStore.learnPrivatePlace({
      threadId:partner.threadId,
      placeRef:resolved.place.ref,
      learnedHow:"proposal",
      learnedFromThreadId:proposer.threadId,
      sourceRef:encounterStory.encounterId,
      learnedAt:at,
    });
  }
  if(proposal.agreedBy!==partner.threadId)return Object.freeze({outcome:"proposed",placeRef:resolved.place.ref});
  const appointment=experienceStore.recordAppointment({
    appointmentId:`apt_${sha256(canonicalJson({encounterRef:encounterStory.encounterId})).slice(0,32)}`,
    proposerThreadId:proposer.threadId,partnerThreadId:partner.threadId,
    placeRef:resolved.place.ref,venueRef:hereRef,
    placeName:resolved.placeName,startsAt:resolved.startsAt,agreedAt:at,
    encounterRef:encounterStory.encounterId,
  });
  return Object.freeze({outcome:"agreed",appointmentId:appointment.appointmentId,
    placeRef:appointment.placeRef,startsAt:appointment.startsAt});
}

// After a private message with meetingIntent="propose": ground the proposal in
// the proposer's own known public places, require a time clearing earliestMeetingAt,
// supersede prior open proposals between the pair, and store the open proposal.
// Venue teaching waits until the recipient actually notices the message
// (teachNoticedMeetingProposalPlace), so an ignored or unread message never
// leaks knowledge.
export async function admitMessageMeetingProposal({
  messageId,messageText,proposer,partner,livedNowStore,situatedLifeStore=null,
  experienceStore,modelAdapter,at,
}){
  assertId("message proposal messageId",messageId);
  assertNonEmpty("message proposal messageText",messageText);
  if(!proposer||!partner||proposer.threadId===partner.threadId)return null;
  const places=meetingPlacesFor({livedNowStore,situatedLifeStore,threadId:proposer.threadId,at});
  if(places.length===0||!places[0].timeZone)return Object.freeze({outcome:"no_meeting_place"});
  const earliest=earliestMeetingAt({livedNowStore,threadIds:[proposer.threadId,partner.threadId],at});
  const latest=new Date(Date.parse(at)+LATEST_MS).toISOString();
  const resolved=await resolveProposal({
    thread:proposer,
    proposal:{proposerThreadId:proposer.threadId,proposalText:messageText,agreementText:null},
    places,livedNowStore,at,earliest,latest,modelAdapter,
  });
  if(!resolved.ok)return Object.freeze({outcome:"unresolved",reason:resolved.reason});
  const resolvedHere=hereOf(livedNowStore,proposer.threadId,resolved.place.ref);
  const hereRef=resolvedHere?.hereRef??resolved.place.physicalVenue?.ref??resolved.place.ref;
  experienceStore.supersedeMeetingProposals?.({
    proposerThreadId:proposer.threadId,partnerThreadId:partner.threadId,supersededAt:at,
  });
  const proposal=experienceStore.recordMeetingProposal({
    proposalId:`mprop_${sha256(canonicalJson({messageId})).slice(0,32)}`,
    proposerThreadId:proposer.threadId,partnerThreadId:partner.threadId,
    messageId,placeRef:resolved.place.ref,venueRef:hereRef,
    placeName:resolved.placeName,startsAt:resolved.startsAt,proposedAt:at,
  });
  return Object.freeze({outcome:"proposed",proposalId:proposal.proposalId,
    placeRef:proposal.placeRef,placeName:proposal.placeName,startsAt:proposal.startsAt});
}

// Teach the recipient the proposed venue only once they actually notice the
// message carrying the proposal, with the same friend provenance.
export function teachNoticedMeetingProposalPlace({livedNowStore,proposal,at}){
  if(!livedNowStore||!proposal)return false;
  if(typeof livedNowStore.getPublicPlace==="function"&&livedNowStore.getPublicPlace(proposal.placeRef)!==null){
    if(typeof livedNowStore.learnPublicPlace!=="function")return false;
    livedNowStore.learnPublicPlace(proposal.partnerThreadId,proposal.placeRef,{
      learnedFromThreadId:proposal.proposerThreadId,
      sourceRef:proposal.messageId,
      learnedAt:at,
    });
    return true;
  }
  if(typeof livedNowStore.learnPrivatePlace==="function"){
    livedNowStore.learnPrivatePlace({
      threadId:proposal.partnerThreadId,
      placeRef:proposal.placeRef,
      learnedHow:"proposal",
      learnedFromThreadId:proposal.proposerThreadId,
      sourceRef:proposal.messageId,
      learnedAt:at,
    });
    return true;
  }
  return false;
}

// After a private message with meetingIntent="agree": promote the newest
// noticed, open, unexpired proposal from the other Thread into an appointment.
// Requires startsAt to clear the agreeing Thread's own current horizonEnd
// (plus MINIMUM_NOTICE_MS) so an unkeepable appointment is never recorded;
// otherwise returns outcome="too_soon" and lets the message stand.
// With no noticed open proposal, returns outcome="none" without throwing.
export function admitMessageMeetingAgreement({
  messageId,proposerThreadId,partnerThreadId,livedNowStore=null,experienceStore,at,
}){
  assertId("message agreement messageId",messageId);
  assertId("message agreement proposerThreadId",proposerThreadId);
  assertId("message agreement partnerThreadId",partnerThreadId);
  assertIsoTimestamp("message agreement at",at);
  const open=experienceStore.listNoticedOpenProposalsFrom?.({
    partnerThreadId,proposerThreadId,at,limit:1,
  })?.[0]??null;
  if(open===null)return Object.freeze({outcome:"none"});
  const earliest=earliestMeetingAt({livedNowStore,threadIds:[partnerThreadId],at});
  if(Date.parse(open.startsAt)<Date.parse(earliest)){
    return Object.freeze({outcome:"too_soon",proposalId:open.proposalId,startsAt:open.startsAt});
  }
  const agreed=experienceStore.agreeMeetingProposal({
    proposalId:open.proposalId,agreedAt:at,agreedMessageId:messageId,
  });
  if(!agreed.updated)return Object.freeze({outcome:"none"});
  const pub=livedNowStore?.getPublicPlace?.(open.placeRef)??null;
  const placeName=pub!==null?qualifiedPlaceName(livedNowStore,pub):open.placeName;
  const appointment=experienceStore.recordAppointment({
    appointmentId:`apt_${sha256(canonicalJson({messageId})).slice(0,32)}`,
    proposerThreadId:open.proposerThreadId,partnerThreadId:open.partnerThreadId,
    placeRef:open.placeRef,venueRef:open.venueRef,placeName,
    startsAt:open.startsAt,agreedAt:at,encounterRef:messageId,
  });
  return Object.freeze({outcome:"agreed",proposalId:open.proposalId,
    appointmentId:appointment.appointmentId,placeRef:appointment.placeRef,
    startsAt:appointment.startsAt});
}

// What a Thread's planning sees of its agreed appointments in a horizon.
export function appointmentsForPlanning({experienceStore,livedNowStore,embodimentStore=null,
  situatedLifeStore=null,worldReader,threadId,from,to}){
  return (experienceStore.listAppointments?.(threadId,{from,to})??[])
    .filter(item=>item.outcome===null)
    .map(item=>{
      const otherId=item.proposerThreadId===threadId?item.partnerThreadId:item.proposerThreadId;
      const other=worldReader.getThread(otherId,{required:false});
      const situation=livedNowStore.getCurrentSituation(otherId);
      const person=situation===null?null:observablePerson({threadId:otherId,situation,
        observerThreadId:threadId,at:from,name:other?.identity?.name??null,
        birthDate:other?.identity?.birthDate??null,sex:other?.identity?.sex??null,
        embodimentStore,situatedLifeStore,experienceStore});
      return Object.freeze({appointmentRef:item.appointmentId,
        with:person?.name??person?.observableDescription??"the person I agreed to meet",
        placeRef:item.placeRef,placeName:item.placeName,startsAt:item.startsAt,
        proposedBy:item.proposerThreadId===threadId?"me":"them"});
    });
}

function wasThere(livedNowStore,threadId,appointment){
  const from=new Date(Date.parse(appointment.startsAt)-APPOINTMENT_EARLY_MS).toISOString();
  const to=new Date(Date.parse(appointment.startsAt)+APPOINTMENT_LATE_MS).toISOString();
  return livedNowStore.listSituationsDuring(threadId,from,to).some(situation=>{
    if(situation.location?.kind!=="place"||situation.wakefulness==="asleep")return false;
    if(situation.location.placeRef===appointment.placeRef)return true;
    const here=hereRefOf(livedNowStore,threadId,situation.location.placeRef);
    return here!==null&&here===appointment.venueRef;
  });
}

// Each party's plain experience of the outcome: a fact, never its meaning.
function outcomeFact({appointment,threadId,absent,otherAs,where}){
  const place=appointment.placeName;
  if(!absent.includes(threadId)){
    return absent.length===0?null
      :`${otherAs} did not come to ${place} around the time we had agreed to meet there.`;
  }
  return `I had agreed to meet ${otherAs} at ${place}, and I was not there at that time${where?`; I was at ${where}`:""}.`;
}

export function createAppointmentProcess({experienceStore,livedNowStore,worldReader,
  embodimentStore=null,situatedLifeStore=null,onExperienceQueued=null,clock=Date.now}={}){
  for(const [name,store,method] of [["experienceStore",experienceStore,"listDueAppointments"],
    ["livedNowStore",livedNowStore,"listSituationsDuring"],["worldReader",worldReader,"getThread"]]){
    if(typeof store?.[method]!=="function")throw new TypeError(`${name}.${method} is required`);
  }

  async function experience({appointment,threadId,absent,at}){
    if(livedNowStore.threadLifeRests(threadId))return;
    const situation=livedNowStore.getSituationAt(threadId,at);
    if(situation===null)return;
    const otherId=appointment.proposerThreadId===threadId?appointment.partnerThreadId:appointment.proposerThreadId;
    const other=worldReader.getThread(otherId,{required:false});
    const person=observablePerson({threadId:otherId,situation,observerThreadId:threadId,at,
      name:other?.identity?.name??null,birthDate:other?.identity?.birthDate??null,
      sex:other?.identity?.sex??null,embodimentStore,situatedLifeStore,experienceStore});
    const where=situation.location?.kind==="place"
      ?livedNowStore.getWorldPlace(threadId,situation.location.placeRef,{required:false})?.displayName??null:null;
    const text=outcomeFact({appointment,threadId,absent,
      otherAs:person.name??person.observableDescription,where});
    if(text===null)return;
    const story={storyVersion:"encounter-story-v0.1",beats:[{actorThreadId:null,kind:"occurrence",text}]};
    const recorded=experienceStore.recordEncounterStory({
      occurredAt:at,threadPresence:[{threadId,situationId:situation.situationId}],story,
      visualization:createEncounterVisualization({occurredAt:at,story,
        scene:`An appointment at ${appointment.placeName}.`,
        sourceReferences:[appointment.appointmentId],depictedThreadRefs:[]}),
    });
    const attention=experienceStore.getThreadEncounterAttention(threadId,recorded.encounterId)
      ??experienceStore.recordThreadEncounterAttention({threadId,encounterRef:recorded.encounterId,
        situationId:situation.situationId,occurredAt:at,outcome:"noticed",experienceText:text});
    const record=attention.experience;
    if(record)await queueThreadExperienceConsolidation({experienceStore,experienceRecord:record,
      queuedAt:at,onQueued:onExperienceQueued});
  }

  return Object.freeze({
    async runOnce(){
      const now=clock();
      const due=experienceStore.listDueAppointments({
        before:new Date(now-APPOINTMENT_LATE_MS).toISOString(),limit:4});
      const results=[];
      let waiting=false;
      for(const appointment of due){
        const windowEnd=Date.parse(appointment.startsAt)+APPOINTMENT_LATE_MS;
        const parties=[appointment.proposerThreadId,appointment.partnerThreadId];
        // A life not yet enacted through the window has not yet been anywhere.
        const unresolved=parties.some(threadId=>{
          const due=livedNowStore.inspectLivedBoundary?.(threadId)?.dueAt;
          return due!=null&&Date.parse(due)<=windowEnd&&!livedNowStore.threadLifeRests(threadId);
        });
        if(unresolved&&now-windowEnd<SETTLE_PATIENCE_MS){waiting=true;continue;}
        const absent=parties.filter(threadId=>!wasThere(livedNowStore,threadId,appointment));
        const at=new Date(windowEnd).toISOString();
        const settled=experienceStore.settleAppointment({appointmentId:appointment.appointmentId,
          absent,settledAt:at});
        if(settled.inserted)for(const threadId of parties)
          await experience({appointment,threadId,absent,at});
        results.push(Object.freeze({appointmentId:appointment.appointmentId,outcome:settled.outcome,absent}));
      }
      const next=experienceStore.nextUnsettledAppointmentStart();
      const nextDueAt=waiting?new Date(now+RETRY_MS).toISOString()
        :next===null?null:new Date(Date.parse(next)+APPOINTMENT_LATE_MS).toISOString();
      return Object.freeze({attempted:due.length,completed:results.length,failed:0,
        hasPending:false,nextDueAt,results:Object.freeze(results)});
    },
  });
}
