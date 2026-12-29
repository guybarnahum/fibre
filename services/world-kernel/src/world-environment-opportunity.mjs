// Role in Fibre: World-authored ordinary happenings and place ambience
// (world.happening@4) grounded in real locality, venue, weekday, and hour.
import { resolveLocalityGeography } from "#core/src/locality-geography.mjs";
import { MARK_LASTS, markFrom, scheduleNow, sinceLastHere } from "./place-marks.mjs";
import { ensureCityNews } from "./city-news-authoring.mjs";
import { localMoment } from "./appointments.mjs";
import { promptRequest } from "./cognition-prompts.mjs";
import { genesisPlaceLabel } from "./genesis-place-presentation.mjs";
import { admitEncounterAttention } from "./lived-encounter-attention.mjs";
import { createEncounterVisualization } from "./lived-encounter-visualization.mjs";
import { placeForSituation } from "./lived-environmental-encounter.mjs";
import { hereOf } from "./place-presence.mjs";
import { STORIES_READ, featuringOf, peopleHere } from "./world-people-perception.mjs";
import { heardProvenance, newsAsHeard, nextNewsFor } from "./world-news-draw.mjs";
import { liveWorldTalk } from "./world-person-talk.mjs";
import {
  assertExactKeys,assertNonEmpty,assertPlainObject,canonicalJson,sha256,
} from "./persistence-common.mjs";

const FRESH_MS=60*60_000;
const AMBIENT_MINUTE_MS=60_000;
const FOLLOWUP_MS=30*60_000;
const LATELY_MS=24*60*60_000;

// The ambience of a place now (G, November 26: "how ambience affects the
// body"): World fact authored with each occasion, never a feeling. Kept with
// the occasion's decision for its Body to feel through the inherited urges
// that answer it (sensory_load, thermal_comfort, ambient company), once that
// wiring is dry-run; until then it is recorded and shown, not felt.
export const AMBIENCE=Object.freeze({
  sound:Object.freeze(["silent","quiet","murmur","lively","loud"]),
  crowding:Object.freeze(["alone","few","some","busy","crowded"]),
  light:Object.freeze(["dark","dim","soft","bright","glaring"]),
  warmth:Object.freeze(["cold","cool","mild","warm","hot"]),
});
const AMBIENCE_SCHEMA=Object.freeze({type:"object",additionalProperties:false,
  required:["texture","sound","crowding","light","warmth"],
  properties:{texture:{type:"string",minLength:1,maxLength:240},
    ...Object.fromEntries(Object.entries(AMBIENCE).map(([key,values])=>[key,{type:"string",enum:[...values]}]))}});
// What the World answers for one occasion (world.happening): how likely a
// happening is here now, the one that would come, who could perceive it, and
// the place's ambience.
// And (ADR-0051) whether that happening, should it come, leaves a lasting
// mark for whoever comes next, and how long it would last.
export const HAPPENING_SCHEMA=Object.freeze({type:"object",additionalProperties:false,
  required:["likelihood","occurrenceText","potentialObserverThreadIds","ambience","leavesMark","markLasts","heardAroundHere","featuring","addresses"],
  properties:{
    likelihood:{type:"number",minimum:0,maximum:1},
    occurrenceText:{type:"string",minLength:1,maxLength:800},
    potentialObserverThreadIds:{type:"array",maxItems:2,items:{type:"string"}},
    ambience:AMBIENCE_SCHEMA,
    leavesMark:{anyOf:[{type:"string",minLength:1,maxLength:200},{type:"null"}]},
    markLasts:{anyOf:[{type:"string",enum:Object.keys(MARK_LASTS)},{type:"null"}]},
    heardAroundHere:{type:"boolean"},
    // Which of peopleHere the happening comes from or shows (their keys).
    featuring:{type:"array",maxItems:2,items:{type:"string"}},
    // The key of the one of peopleHere whose happening is said or done to the
    // person (P3: they may answer); null otherwise.
    addresses:{anyOf:[{type:"string"},{type:"null"}]},
  }});

// Whether the happening comes is chance (World events v4, Nov 27). Asked once
// per occasion whether something happens "now and then", a model answers
// always or never (v3 replay: 0 of 39 at home, 15 of 16 in public), so it says
// how likely a happening is and the World draws. The draw is fixed by the
// occasion, so the same occasion always comes out the same way.
export function happeningChance(input){
  return Number.parseInt(sha256(`${input?.initiatingSituation?.situationId}|${input?.occurrenceAt}`).slice(0,13),16)/2**52;
}
// What came of an occasion; answers under an earlier prompt chose it
// themselves. A happening nobody present could perceive does not come.
export function happeningOutcome(input,output){
  if(output?.outcome!==undefined)return output.outcome;
  return Number.isFinite(output?.likelihood)&&(output.potentialObserverThreadIds?.length??0)>0
    &&happeningChance(input)<output.likelihood?"changed":"no_change";
}
function ambienceOf(value){
  assertPlainObject("World ambience",value);
  assertExactKeys("World ambience",value,["texture","sound","crowding","light","warmth"]);
  assertNonEmpty("World ambience texture",value.texture);
  for(const [key,values] of Object.entries(AMBIENCE))
    if(!values.includes(value[key]))throw new TypeError(`World ambience ${key} is invalid`);
  return {texture:value.texture.trim().slice(0,240),sound:value.sound,crowding:value.crowding,
    light:value.light,warmth:value.warmth};
}

// Only the initiating Thread's private scene is available to this World
// consideration. A private place never implies a shared venue or bystander.
// What the World knows of a place, as an ordinary happening's ingredients
// (Nov 25): its name, its kind, what people do there, its town and its civil
// time. Only the World's own place records speak; a setting the World has no
// record of is named as such, never guessed.
const PLACE_KINDS=Object.freeze({
  public_venue:"public venue",library_or_learning:"library or place of learning",
  school:"school",market_or_commerce:"market or shops",
  residence:"home",study:"place of study",work:"workplace",
});

function worldPlaceFacts({livedNowStore,situatedLifeStore,threadId,situation,origin}){
  const lived=origin===null&&situatedLifeStore
    ?placeForSituation(threadId,situation,situatedLifeStore,livedNowStore):null;
  const named=origin?.displayName??origin?.specificPlace??lived?.displayName??null;
  const label=genesisPlaceLabel(named);
  const kind=PLACE_KINDS[origin?.placeKind??lived?.placeKind]
    ??(label===null?null:label.toLowerCase());
  return {
    name:(label??named??"a setting the World has no record of").slice(0,320),
    kind:kind??null,
    shared:origin?.physicalVenue!=null,
    affordances:[...(origin?.affordances??[])],
    locality:origin?.locality??origin?.physicalVenue?.locality??lived?.location?.locality??null,
    country:origin?.country??origin?.physicalVenue?.country??null,
    timeZone:origin?.timeZone
      ??livedNowStore.getWorldContext?.(threadId,{required:false})?.timeZone??null,
  };
}

// The World's own happenings this person was present for in the past day,
// newest first, at most five.
export function latelyShown({experienceStore,threadId,at,stories=null}){
  return (stories??experienceStore.listEncounterStories?.(threadId,{limit:12})??[])
    .filter(story=>story!==null&&Date.parse(story.occurredAt)<=Date.parse(at)
      &&Date.parse(at)-Date.parse(story.occurredAt)<=LATELY_MS)
    .flatMap(story=>(story.story?.beats??[]).filter(beat=>beat.kind==="occurrence"&&beat.actorThreadId===null)
      .map(beat=>String(beat.text).slice(0,200))).slice(0,5);
}

function observedPlace(livedNowStore,threadId,placeRef,initiatorThreadId){
  if(placeRef.startsWith("per:")){
    return threadId===initiatorThreadId
      ?livedNowStore.getPrivatePlace?.(threadId,placeRef)??null:null;
  }
  return livedNowStore.getWorldPlace(threadId,placeRef,{required:false});
}

// An occupied, waking scene may earn one *ambient consideration* at the
// next civil minute. The minute is only a scheduling/coalescing granularity:
// no event is required, and there is no repeating minute tick. Arrivals are
// already enacted World facts and do not wait for this opportunity.
export function worldStayOpportunityDueAt(situation,nextBoundaryAt){
  if(situation?.location?.kind!=="place"||situation.wakefulness==="asleep"
    ||nextBoundaryAt===null)return null;
  const start=Date.parse(situation.establishedAt);
  const boundary=Date.parse(nextBoundaryAt);
  if(!Number.isFinite(start)||!Number.isFinite(boundary))return null;
  const due=Math.floor(start/AMBIENT_MINUTE_MS+1)*AMBIENT_MINUTE_MS;
  return boundary>due?new Date(due).toISOString():null;
}

// Ambient opportunities are keyed to an attested shared physical venue, or to
// an individual's own scoped place. Similar descriptions cannot make co-presence.
export function worldAmbientScene({situation,place,nextBoundaryAt}){
  const dueAt=worldStayOpportunityDueAt(situation,nextBoundaryAt);
  if(dueAt===null)return null;
  const venue=place?.physicalVenue?.ref??null;
  return Object.freeze({
    sceneRef:venue===null
      ?`personal:${situation.threadId}:${situation.location.placeRef}`
      :`venue:${venue}`,
    dueAt,
  });
}

// The deployed World's time when no World clock is passed in (a rehearsal
// passes its own); the World environment processes share this one reading.
export const deployedNow=()=>new Date().toISOString();

// Where a city's talk may be about: its public places, and the neighbourhoods
// this Thread knows in it (places directly in the city), read once a day.
function cityPlacesFor({livedNowStore,threadId,venue}){
  const venues=livedNowStore.listPublicPlacesByLocality?.({locality:venue.locality,countryCode:venue.countryCode??null,limit:12})??[];
  const neighbourhoods=(livedNowStore.listKnownPlaces?.(threadId,{limit:64})??[]).filter(known=>known.parentRef
    &&known.locality===venue.locality&&livedNowStore.getWorldPlace?.(threadId,known.parentRef,{required:false})?.placeKind==="city")
    .map(known=>({displayName:known.displayName,neighbourhood:true}));
  return [...neighbourhoods,...venues];
}

// The country a venue is in: its public record carries the code; the venue
// projection does not (p3-probe, Dec 28: every news item offered was the
// city's), so fall back to Fibre's locality data.
export function countryCodeOf({origin,physicalVenue}){
  return origin?.countryCode??physicalVenue?.countryCode
    ??resolveLocalityGeography([physicalVenue?.locality,physicalVenue?.country].filter(Boolean).join(", "))?.countryCode??null;
}

// The one of peopleHere who addressed the person, as the talk needs them:
// how the person knows them, their own record for the World's side, and
// where and when (P3).
function addressedByOf({here,key,viewerId,opening,place,localTime}){
  const ref=here.refs.get(key),shown=here.input.find(person=>person.key===key);
  return {entityRef:ref.entityRef,viewerThreadId:viewerId,opening,as:shown?.name??shown?.role??"someone here",
    household:shown?.household===true,place:place.name,localTime,timeZone:place.timeZone,
    person:{entityRef:ref.entityRef,displayName:ref.name,role:shown?.role??"",...(shown?.manner?{manner:shown.manner}:{}),
      ...(shown?.lifeLately?{lifeLately:shown.lifeLately}:{}),...(ref.holds?.length?{holds:ref.holds}:{})}};
}

// One bounded earned opportunity, never a standing weather loop. A distant
// observer is eligible for consideration: physics/scene evidence, not a radius,
// determines whether the particular occurrence can reach them.
export function createWorldEnvironmentOpportunity({
  experienceStore,livedNowStore,worldReader,semanticStateStore,memoryStore,
  modelAdapter,situatedLifeStore=null,identityStore=null,onExperienceQueued=null,now=deployedNow,log=null,
}={}){
  for(const method of [
    "listDueEnvironmentalOpportunities","nextEnvironmentalOpportunityAt",
    "recordEnvironmentalOpportunityDecision","completeEnvironmentalOpportunity",
    "recordEncounterStory","getThreadEncounterAttention",
  ]){
    if(typeof experienceStore?.[method]!=="function"){
      throw new TypeError(`World initial opportunity requires ${method}()`);
    }
  }
  if(typeof livedNowStore?.getSituation!=="function"
    ||typeof livedNowStore?.getCurrentSituation!=="function"
    ||typeof livedNowStore?.getWorldPlace!=="function"
    ||typeof livedNowStore?.listRecentCurrentSituations!=="function"
    ||typeof worldReader?.getThread!=="function"
    ||typeof modelAdapter?.invoke!=="function"){
    throw new TypeError("World initial opportunity lacks lived/exterior authority");
  }

  return Object.freeze({
    async runOnce(){
      const at=now();
      const due=experienceStore.listDueEnvironmentalOpportunities({at,limit:1});
      let noticed=0;
      let failed=0;
      const results=[];
      for(const opportunity of due){
        try{
          const situation=livedNowStore.getSituation(opportunity.situationId,{
            required:false,
          });
          let decision=opportunity.decision;
          if(decision===null){
            const current=livedNowStore.getCurrentSituation(opportunity.threadId);
            const age=Date.parse(at)-Date.parse(situation?.establishedAt??"");
            const overdue=Date.parse(at)-Date.parse(opportunity.dueAt);
            const timed=situation!==null
              &&situation.location?.kind==="place"
              &&overdue>=0&&overdue<=FRESH_MS&&age>=0;
            const origin=timed
              ?observedPlace(livedNowStore,opportunity.threadId,
                situation.location.placeRef,opportunity.threadId):null;
            const originHere=timed
              ?hereOf(livedNowStore,opportunity.threadId,situation.location.placeRef):null;
            const physicalVenue=origin?.physicalVenue??null;
            const coPresenceKey=physicalVenue?.ref
              ??(originHere?.kind==="private"
                &&(typeof livedNowStore.isInsidePrivatePlace!=="function"
                  ||livedNowStore.isInsidePrivatePlace({
                    placeRef:originHere.hereRef,ownerThreadId:originHere.ownerThreadId,
                    threadId:opportunity.threadId,at:opportunity.dueAt,
                  }))
                ?originHere.hereRef:null);
            const venueCandidates=timed&&coPresenceKey!==null
              &&typeof livedNowStore.listCurrentVenueSituations==="function"
              ?livedNowStore.listCurrentVenueSituations({
                venueRef:coPresenceKey,at:opportunity.dueAt,limit:8,
              }):[];
            const venueObservers=venueCandidates.filter((item)=>
              item.location?.kind==="place"
              &&item.wakefulness!=="asleep"
              &&Date.parse(item.establishedAt)<=Date.parse(opportunity.dueAt));
            const anchorPresent=current?.situationId===situation?.situationId
              &&current?.wakefulness!=="asleep";
            const eligible=timed
              &&(opportunity.kind==="scene"
                ?(physicalVenue===null?anchorPresent
                  :venueObservers.length>0)
                :anchorPresent
                  &&(opportunity.kind==="stay"
                    ?Date.parse(opportunity.dueAt)>Date.parse(situation.establishedAt)
                    :age<=FRESH_MS));
            // A private scene exposes only people actually inside (owner and
            // visitors whose door was opened). A verified public venue uses the
            // presence index plus recent exterior situations for distant events.
            const recentCandidates=eligible&&physicalVenue!==null
              ?livedNowStore.listRecentCurrentSituations({
                at:opportunity.dueAt,
                since:new Date(Date.parse(opportunity.dueAt)-FRESH_MS).toISOString(),
                limit:8,
              }):[];
            const byThread=new Map();
            const privateInsideIds=originHere?.kind==="private"
              ?new Set(venueObservers.map((item)=>item.threadId))
              :null;
            for(const candidate of [current,...venueCandidates,...recentCandidates]){
              if(candidate?.location?.kind!=="place"
                ||candidate.wakefulness==="asleep"
                ||Date.parse(candidate.establishedAt)>Date.parse(opportunity.dueAt))continue;
              if(physicalVenue===null&&candidate.threadId!==opportunity.threadId
                &&!(privateInsideIds?.has(candidate.threadId)))continue;
              if(!byThread.has(candidate.threadId))byThread.set(candidate.threadId,candidate);
              if(byThread.size===8)break;
            }
            const observableCandidates=eligible?[...byThread.values()]:[];
            const candidateScenes=observableCandidates.map((item)=>{
              // A moved former scene anchor must resolve its *current*
              // place, never inherit the venue it left.
              const place=item.situationId===opportunity.situationId
                ?origin:observedPlace(livedNowStore,item.threadId,
                  item.location.placeRef,opportunity.threadId);
              return {
                threadId:item.threadId,situationId:item.situationId,
                physicalVenueRef:place?.physicalVenue?.ref??null,
                placeName:(place?.physicalVenue?.displayName??place?.displayName
                  ??place?.specificPlace??"").slice(0,300),
                activity:item.outwardActivity?.slice(0,220)??null,
              };
            });
            const existing=physicalVenue===null?null
              :experienceStore.getSharedEnvironmentalStory?.({
                occurredAt:opportunity.dueAt,placeRef:physicalVenue.ref,
              })??null;
            const hasGroundedObserver=opportunity.kind==="scene"
              &&physicalVenue!==null
              ?candidateScenes.some((item)=>item.physicalVenueRef===physicalVenue.ref)
              :candidateScenes.some((item)=>item.threadId===opportunity.threadId);
            if(!eligible||existing!==null||!hasGroundedObserver){
              decision={
                outcome:"not_observable",occurrenceText:null,presence:[],
                occurredAt:opportunity.dueAt,
              };
            }else{
              // The original scene witness may have departed. Another
              // independently present visitor can still observe this scene.
              const sceneWitness=opportunity.kind==="scene"&&physicalVenue!==null
                ?venueObservers[0]:null;
              const place=worldPlaceFacts({livedNowStore,situatedLifeStore,
                threadId:opportunity.threadId,situation,origin});
              // What the World has already shown this person in the past day,
              // so the same rooster is not news twice (World events v3, Nov 26).
              // Whose eyes the occasion is seen through: the one present now
              // (a scene's first witness may have left; Gemini's audit, Dec 28).
              const viewerId=sceneWitness?.threadId??opportunity.threadId;
              const stories=experienceStore.listRecentOccurrenceStories?.(viewerId,{until:opportunity.dueAt,limit:STORIES_READ})
                ??experienceStore.listEncounterStories?.(viewerId,{limit:STORIES_READ})??[];
              const lately=latelyShown({experienceStore,threadId:viewerId,at:opportunity.dueAt,stories});
              // The World people here now (P2 "seen"): the place's regulars or
              // the household at home, as presence physics puts them here. With
              // more than one possible observer, nothing one Thread privately
              // knows of them shapes what another reads.
              const here=peopleHere({livedNowStore,identityStore,stories,viewerThreadId:viewerId,shared:candidateScenes.length>1,
                hereRef:physicalVenue?.ref??(originHere?.kind==="private"?originHere.hereRef:null),
                at:opportunity.dueAt,timeZone:place.timeZone});
              // The unobserved World (ADR-0051): the place caught up at $0 for
              // this same call. What its own schedule says of now, and since
              // anyone was last here, the marks still to be found.
              const marksRef=physicalVenue?.ref??situation.location.placeRef;
              const listing=physicalVenue===null?null
                :livedNowStore.getPublicPlace?.(situation.location.placeRef)?.discovery??null;
              const placeNow=scheduleNow(listing,opportunity.dueAt,place.timeZone);
              const sinceAnyoneWasLastHere=typeof experienceStore.listPlaceMarks==="function"
                ?sinceLastHere({lastSeenAt:experienceStore.placeLastSeenAt(marksRef,{before:opportunity.dueAt}),
                  marks:experienceStore.listPlaceMarks(marksRef,{at:opportunity.dueAt}),at:opportunity.dueAt}):null;
              // What the city talks about today, written the first time anyone
              // settles in it that day (city-news-authoring.mjs); news is never
              // worth a lost happening, so a failure here is only logged.
              if(physicalVenue!==null&&physicalVenue.locality){
                try{
                  await ensureCityNews({experienceStore,locality:physicalVenue.locality,countryCode:physicalVenue.countryCode??null,
                    timeZone:place.timeZone??null,at:opportunity.dueAt,modelAdapter,
                    placesOf:()=>cityPlacesFor({livedNowStore,threadId:opportunity.threadId,venue:physicalVenue})});
                }catch(error){
                  log?.(JSON.stringify({event:"city-news-authoring-failed",locality:physicalVenue.locality,message:String(error?.message??error).slice(0,200)}));
                }
              }
              const cityNewsItem=physicalVenue!==null&&physicalVenue.locality
                ?nextNewsFor({experienceStore,threadId:viewerId,locality:physicalVenue.locality,
                  countryCode:countryCodeOf({origin,physicalVenue}),at:opportunity.dueAt})
                :null;
              const input={
                place,
                occurrenceAt:opportunity.dueAt,
                localTime:place.timeZone===null?null
                  :localMoment(opportunity.dueAt,place.timeZone),
                initiatingSituation:{
                  situationId:sceneWitness?.situationId??situation.situationId,
                  activity:(sceneWitness?.outwardActivity??situation.outwardActivity)?.slice(0,220)??null,
                  physicalVenue:physicalVenue===null?null:{
                    ref:physicalVenue.ref,name:physicalVenue.displayName,
                    locality:physicalVenue.locality??null,country:physicalVenue.country??null,
                  },
                },
                potentialObservers:candidateScenes,
                lately,
                ...(here.input.length===0?{}:{peopleHere:here.input}),
                ...(placeNow===null?{}:{placeNow}),
                ...(sinceAnyoneWasLastHere===null?{}:{sinceAnyoneWasLastHere}),
                ...(cityNewsItem===null?{}:{heardAroundHere:newsAsHeard(cityNewsItem)}),
              };
              const result=await modelAdapter.invoke({
                ...promptRequest("world.happening"),
                input,
                responseSchema:HAPPENING_SCHEMA,
                clientRequestId:`world-initial-opportunity_${sha256(canonicalJson(input))}`,
              });
              assertPlainObject("World initial opportunity output",result.output);
              assertExactKeys("World initial opportunity output",result.output,[
                "likelihood","occurrenceText","potentialObserverThreadIds","ambience","leavesMark","markLasts","heardAroundHere","featuring","addresses",
              ]);
              const output=result.output;
              if(typeof output.likelihood!=="number"||!(output.likelihood>=0&&output.likelihood<=1)
                ||!Array.isArray(output.potentialObserverThreadIds)
                ||(output.heardAroundHere!==undefined&&typeof output.heardAroundHere!=="boolean")){
                throw new TypeError("World initial outcome is invalid");
              }
              assertNonEmpty("World initial occurrence",output.occurrenceText);
              const outcome=happeningOutcome(input,output);
              const featuring=outcome==="changed"?featuringOf(output.featuring,here.refs):Object.freeze([]);
              const byId=new Map(candidateScenes.map((scene)=>[scene.threadId,scene]));
              const selected=(outcome==="changed"?output.potentialObserverThreadIds:[]).map((id)=>{
                const scene=byId.get(id);
                if(scene===undefined)throw new TypeError("World selected an unknown observer");
                return {threadId:id,situationId:scene.situationId};
              });
              if(new Set(selected.map((x)=>x.threadId)).size!==selected.length){
                throw new TypeError("World repeated an initial event observer");
              }
              decision={
                outcome,
                occurrenceText:outcome==="changed"?output.occurrenceText.trim():null,
                presence:selected,occurredAt:opportunity.dueAt,
                ambience:ambienceOf(output.ambience),likelihood:output.likelihood,
                ...(outcome==="changed"&&markFrom(output)!==null?{mark:markFrom(output)}:{}),
                ...(outcome==="changed"&&featuring.length>0?{featuring:[...featuring],
                  // As the observers know each: by name only where given.
                  featuringAs:featuring.map(entityRef=>{
                    const shown=here.input.find(person=>here.refs.get(person.key)?.entityRef===entityRef);
                    return {entityRef,as:shown?.name??shown?.role??"someone here"};
                  })}:{}),
                // Who, if anyone, said or did it to the person: they may answer.
                ...(outcome==="changed"&&typeof output.addresses==="string"&&here.refs.has(output.addresses)
                  &&featuring.includes(here.refs.get(output.addresses).entityRef)
                  &&selected.some(item=>item.threadId===viewerId)?{addressedBy:addressedByOf({here,key:output.addresses,
                    viewerId,opening:output.occurrenceText.trim(),place,localTime:place.timeZone===null?null:localMoment(opportunity.dueAt,place.timeZone)})}:{}),
                ...(outcome==="changed"&&cityNewsItem!==null&&output.heardAroundHere===true
                  ?{cityNews:{
                    newsId:cityNewsItem.newsId,headline:cityNewsItem.headline,
                    subjectName:cityNewsItem.subjectName,happened:cityNewsItem.happened,
                    ...heardProvenance(cityNewsItem),
                  }}:{}),
              };
              // Everyone present at the place shares its ambience: at a shared
              // venue each visitor there now, elsewhere the person alone; one
              // row each, never overwritten (review, Nov 26).
              const venueRef=physicalVenue?.ref??null;
              const present=venueRef===null
                ?[{threadId:opportunity.threadId,situationId:situation.situationId}]
                :candidateScenes.filter(item=>item.physicalVenueRef===venueRef)
                  .map(item=>({threadId:item.threadId,situationId:item.situationId}));
              experienceStore.recordAmbience?.({at:opportunity.dueAt,
                placeRef:venueRef??situation.location.placeRef,ambience:decision.ambience,present});
            }
            decision=experienceStore.recordEnvironmentalOpportunityDecision({
              situationId:opportunity.situationId,sceneRef:opportunity.sceneRef,
              decision,kind:opportunity.kind,
            });
          }

          let encounterId=null;
          if(decision.outcome==="changed"){
            const origin=livedNowStore.getWorldPlace(
              opportunity.threadId,situation.location.placeRef,{required:false},
            );
            const venue=origin?.physicalVenue??null;
            const story={
              storyVersion:"encounter-story-v0.1",
              beats:[{actorThreadId:null,kind:"occurrence",text:decision.occurrenceText,
                ...(Array.isArray(decision.featuring)&&decision.featuring.length>0?{featuring:decision.featuring}:{})}],
            };
            const encounter=experienceStore.recordEncounterStory({
              occurredAt:decision.occurredAt,
              threadPresence:decision.presence,
              story,
              visualization:createEncounterVisualization({
                occurredAt:decision.occurredAt,
                scene:venue===null
                  ?"In an ordinary personally situated place."
                  :`At ${venue.displayName}, ${venue.locality}.`,
                story,
                sourceReferences:[venue?.ref??opportunity.situationId],
                depictedThreadRefs:[],
              }),
            },{
              uniquePlaceOccurrenceRef:venue?.ref??null,
              followupAfterMs:venue===null?null:FOLLOWUP_MS,
            });
            encounterId=encounter.encounterId;
            // What it leaves stays to be found by whoever comes next.
            if(decision.mark&&typeof experienceStore.recordPlaceMark==="function"){
              experienceStore.recordPlaceMark({placeRef:venue?.ref??situation.location.placeRef,
                mark:decision.mark.text,lasts:decision.mark.lasts,leftAt:decision.occurredAt,sourceRef:encounterId});
            }
            // Situated civic news heard by observers present at this public venue.
            if(decision.cityNews&&venue!==null&&typeof experienceStore.recordHeardCityNews==="function"){
              const where=venue.displayName;
              for(const observer of decision.presence){
                experienceStore.recordHeardCityNews({
                  threadId:observer.threadId,
                  newsId:decision.cityNews.newsId,
                  heardAt:decision.occurredAt,
                  what:decision.cityNews.headline,
                  where,
                  from:`overheard at ${where}`,
                  sourceRef:encounterId,
                  subjectName:decision.cityNews.subjectName??null,
                  happened:decision.cityNews.happened??null,
                  scope:decision.cityNews.scope??"city",isReal:decision.cityNews.isReal===true,
                  attribution:decision.cityNews.attribution??null,license:decision.cityNews.license??null,url:decision.cityNews.url??null,
                });
              }
            }
            for(const presence of encounter.threadPresence){
              const observerSituation=livedNowStore.getSituation(presence.situationId,{
                required:false,
              });
              const thread=worldReader.getThread(presence.threadId,{required:false});
              if(observerSituation?.threadId!==presence.threadId||thread===null){
                throw new TypeError("World initial observer lost situated authority");
              }
              const already=experienceStore.getThreadEncounterAttention(
                presence.threadId,encounterId,
              );
              const attention=await admitEncounterAttention({
                thread,situation:observerSituation,
                encounterStory:encounter,
                semanticStates:already===null
                  ?semanticStateStore.listCurrentState(presence.threadId):[],
                memories:already===null
                  ?memoryStore.listCurrentMemories(presence.threadId,{inMind:"background",
                    limit:6,newestFirst:true,
                  }):[],
                experienceStore,modelAdapter,onExperienceQueued,worldReader,livedNowStore,memoryStore,
                peopleInIt:(decision.featuringAs??[]).map((person,index)=>({key:`p${index+1}`,as:person.as,entityRef:person.entityRef})),
              });
              if(attention.outcome==="noticed")noticed+=1;
              // Addressed, and it noticed: it may answer (P3).
              if(attention.outcome==="noticed"&&decision.addressedBy?.viewerThreadId===presence.threadId){
                try{
                  await liveWorldTalk({thread,situation:observerSituation,addressedBy:decision.addressedBy,
                    place:decision.addressedBy.place,localTime:decision.addressedBy.localTime,timeZone:decision.addressedBy.timeZone,
                    at:encounter.occurredAt,modelAdapter,onExperienceQueued,stores:{experienceStore,livedNowStore,worldReader,
                      identityStore,semanticStateStore,memoryStore,situatedLifeStore}});
                }catch(error){
                  log?.(JSON.stringify({event:"world-talk-failed",message:String(error?.message??error).slice(0,200)}));
                }
              }
            }
          }
          experienceStore.completeEnvironmentalOpportunity({
            situationId:opportunity.situationId,sceneRef:opportunity.sceneRef,
            kind:opportunity.kind,resultEncounterRef:encounterId,completedAt:at,
          });
          results.push({situationId:opportunity.situationId,
            outcome:decision.outcome,encounterId});
        }catch(error){
          failed+=1;
          results.push({
            situationId:opportunity.situationId,
            outcome:"failed",
            message:String(error?.message??error).slice(0,180),
          });
        }
      }
      const nextDueAt=experienceStore.nextEnvironmentalOpportunityAt();
      return Object.freeze({
        attempted:due.length,failed,noticed,nextDueAt,
        hasDue:nextDueAt!==null&&Date.parse(nextDueAt)<=Date.parse(at),
        results:Object.freeze(results),
      });
    },
  });
}

/** Reuse the existing World reconciliation alarm for both earned event kinds. */
export function combineWorldEnvironmentProcesses(...processes){
  for(const process of processes){
    if(typeof process?.runOnce!=="function"){
      throw new TypeError("World occurrence processes must expose runOnce()");
    }
  }
  return Object.freeze({
    async runOnce(){
      const runs=[];
      for(const process of processes)runs.push(await process.runOnce());
      const due=runs.map((run)=>run.nextDueAt).filter(Boolean).sort()[0]??null;
      return Object.freeze({
        attempted:runs.reduce((n,run)=>n+run.attempted,0),
        failed:runs.reduce((n,run)=>n+run.failed,0),
        noticed:runs.reduce((n,run)=>n+run.noticed,0),
        hasDue:runs.some((run)=>run.hasDue),
        nextDueAt:due,
        results:Object.freeze(runs.flatMap((run)=>run.results)),
      });
    },
  });
}
