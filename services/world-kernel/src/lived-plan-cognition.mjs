// Role in Fibre: Thread-owned daily Flight Plan formation grounded in Body
// interoception, livelihood, appointments, city venues, and unfinished books.
import { enactJourneys, waysOfGoing } from "./journeys.mjs";
import { partOf, walkFolds } from "./place-containment.mjs";
import { civilMoment, isTimeZone } from "#core/src/civil-time.mjs";
import { projectDailyRhythm } from "./daily-rhythm.mjs";
import {genesisPlaceLabel} from "./genesis-place-presentation.mjs";
import {
  assertExactKeys,
  assertId,
  assertIsoTimestamp,
  assertJsonValue,
  assertNonEmpty,
  assertPlainObject,
  assertStringArray,
  canonicalJson,
} from "./persistence-common.mjs";
import { runInteriorCognition } from "./interior-cognition.mjs";
import { placeEpisodeRevisionRef } from "./situated-life-evidence.mjs";
import { NEW_PLACE_SCHEMA, proposedPlace, qualifiedPlaceName } from "./live-world-geography.mjs";
import {
  livedPlanId,
  normalizeLivedPlan,
  invalidFlightPlanTravel,
} from "./lived-now.mjs";

const STOP_SCHEMA = Object.freeze({
  type: "object",
  additionalProperties: false,
  required: [
    "startAt",
    "endAt",
    "physicalPlaceRef",
    "newPlace",
    "presenceMode",
    "mediatedContext",
    "activity",
    "outwardActivity",
    "wakefulness",
    "purpose",
    "travelFromPrevious",
    "wayOfGoing",
    "doing",
  ],
  properties: {
    startAt: { type: "string" },
    endAt: { type: "string" },
    physicalPlaceRef: { type: "string" },
    newPlace: { anyOf: [NEW_PLACE_SCHEMA, { type: "null" }] },
    presenceMode: { type: "string", enum: ["physical", "mediated"] },
    mediatedContext: { type: "string" },
    activity: { type: "string", minLength: 1, maxLength: 500 },
    outwardActivity: { type:"string", minLength:1, maxLength:60 },
    wakefulness: { type:"string", enum:["awake","asleep","unknown"] },
    purpose: { type: "string", minLength: 1, maxLength: 500 },
    travelFromPrevious: { type: "string" },
    wayOfGoing: { type: "string" },
    // One of the chosen place's own activities, or none (E4: what it means to
    // do there, as the World offers it, so a thing first done is known).
    doing: { anyOf: [{ type: "string" }, { type: "null" }] },
  },
});

const PERSONAL_PLAN_SCHEMA = Object.freeze({
  type: "object",
  additionalProperties: false,
  required: ["stops"],
  properties: {
    stops: {
      type: "array",
      minItems: 1,
      maxItems: 8,
      items: STOP_SCHEMA,
    },
  },
});

const FLIGHT_PLAN_ADAPTER = Object.freeze({
  id:"lived-planning",
  prompt:"interior.flight-plan",
  resultSchema:PERSONAL_PLAN_SCHEMA,
});

// Retrospective intention is composed from knowledge available at the
// historical horizon. New place discovery belongs only to future planning.
// Constrain *form*, never choose an activity or destination for the Thread.
// Keep `doing` a static nullable string in the schema so the provider prompt
// cache is never busted by per-Thread activity enums; `normalizeCognitiveStop`
// drops any value not offered by the chosen place.
function flightPlanAdapter({materializedAt,knownKeys}){
  if(materializedAt===null)return FLIGHT_PLAN_ADAPTER;
  return {
    ...FLIGHT_PLAN_ADAPTER,
    prompt:"interior.flight-plan.retrospective",
    resultSchema:{
      ...PERSONAL_PLAN_SCHEMA,
      properties:{
        ...PERSONAL_PLAN_SCHEMA.properties,
        stops:{
          ...PERSONAL_PLAN_SCHEMA.properties.stops,
          items:{
            ...STOP_SCHEMA,
            properties:{
              ...STOP_SCHEMA.properties,
              physicalPlaceRef:{type:"string",enum:knownKeys},
              newPlace:{type:"null"},
            },
          },
        },
      },
    },
  };
}

// Short opaque keys (`p1`..`pN`) keep 68-character `wpl_` hashes out of the
// Flight Plan prompt and output tokens, and map back to real World refs before
// anything touches World resolution or persistence.
function planPlaceKeys(places){
  const refToKey=new Map();
  const keyToRef=new Map();
  places.forEach((place,index)=>{
    const key=`p${index+1}`;
    refToKey.set(place.ref,key);
    keyToRef.set(key,place.ref);
  });
  return {refToKey,keyToRef};
}

const localCivilMoment = (at, timeZone) => civilMoment(at, timeZone);

function normalizeTimeZone(value) {
  if (value === null) return null;
  assertNonEmpty("personal plan worldTimeZone", value);
  if (!isTimeZone(value)) throw new TypeError("personal plan worldTimeZone must be an IANA time zone");
  return value;
}

function planningPlaceFromEpisode(reference, episode, privatelyKnownPlace = null, description = null) {
  const location = Object.fromEntries(
    Object.entries({
      countryCode:episode.place.countryCode,
      region:episode.place.region,
      locality:episode.place.locality,
    }).filter(([, value]) => value !== null),
  );
  return Object.freeze({
    ref:reference,
    displayName:episode.provenance==="genesis_created"
      ?genesisPlaceLabel(episode.place.placeId)??episode.place.displayName
      :episode.place.displayName,
    placeKind:episode.episodeKind,
    ...(description===null?{}:{description}),
    ...(Object.keys(location).length === 0 ? {} : { location:Object.freeze(location) }),
    // Cognition receives the Thread's own admitted physical knowledge.
    // This is never part of a public CurrentPresent projection.
    ...(privatelyKnownPlace === null ? {} : {
      privatelyKnownLocation:Object.freeze({
        specificPlace:privatelyKnownPlace.specificPlace,
        streetAddress:privatelyKnownPlace.streetAddress,
        locality:privatelyKnownPlace.locality,
        country:privatelyKnownPlace.country,
        timeZone:privatelyKnownPlace.timeZone,
      }),
    }),
  });
}

function planningPlaceFromWorld(reference, place, displayName = place.displayName) {
  const description = place.description === undefined || place.description === null || place.description === place.displayName
    ? displayName
    : place.description;
  return Object.freeze({
    ref:reference,
    displayName,
    placeKind:place.placeKind,
    description,
    // What it offers to do, as the World holds it (E4).
    ...(Array.isArray(place.affordances)&&place.affordances.length>0?{activities:[...place.affordances]}:{}),
    ...(place.locality&&place.country?{
      location:{city:place.locality,country:place.country,
        ...(Number.isFinite(place.lat)&&Number.isFinite(place.long)
          ?{lat:place.lat,long:place.long}:{}),
      },
    }:{}),
  });
}

// A known public place it has never been to in this life (exploration E1):
// what is new and within reach, for a restless Body to find. Its first visit
// is kept by the venue it stands in, as the World records arrivals. Reuses the
// per-plan `placeCache` populated by `resolvePlaces` so marking adds 0 SQL reads.
export function neverBeenHereFor({ threadId, livedNowStore, placeCache = null }) {
  if (typeof livedNowStore?.visitedPlaceKeys !== "function") return () => false;
  const visited = livedNowStore.visitedPlaceKeys(threadId);
  return (place) => {
    const cached = placeCache instanceof Map ? placeCache.get(`${threadId}\0${place.ref}`) : undefined;
    const worldPlace = cached !== undefined
      ? (cached?.place?.placeKind === "public_venue" ? cached.place : null)
      : (livedNowStore.getPublicPlace?.(place.ref) ?? null);
    const venue = worldPlace?.physicalVenue?.ref ?? null;
    return venue !== null && !visited.has(venue) && !visited.has(place.ref);
  };
}

function resolvePlaces(threadId, references, sourceStores, placeCache = new Map()) {
  return resolvedPlaces(threadId, references, sourceStores).map((place) => {
    // A part of a larger place is known as such: the yard of its home.
    const holder = partOf({ threadId, ref: place.ref, livedNowStore: sourceStores.livedNowStore, cache: placeCache });
    return holder === null ? place : { ...place, partOf: holder };
  });
}

function resolvedPlaces(threadId, references, sourceStores) {
  assertStringArray("personal plan availablePlaceRefs", references);
  if (references.length === 0) {
    throw new TypeError("personal plan cognition requires at least one available place");
  }
  if (new Set(references).size !== references.length) {
    throw new TypeError("personal plan availablePlaceRefs must be unique");
  }
  references.forEach((reference, index) =>
    assertId(`personal plan availablePlaceRefs[${index}]`, reference));

  const situatedLifeStore = sourceStores?.situatedLifeStore;
  if (!situatedLifeStore || typeof situatedLifeStore.listCurrentPlaceEpisodes !== "function") {
    throw new TypeError("personal plan sourceStores.situatedLifeStore must expose listCurrentPlaceEpisodes()");
  }
  const livedNowStore = sourceStores?.livedNowStore;
  if (!livedNowStore || typeof livedNowStore.getWorldPlace !== "function") {
    throw new TypeError("personal plan sourceStores.livedNowStore must expose getWorldPlace()");
  }

  const situated = new Map(
    situatedLifeStore.listCurrentPlaceEpisodes(threadId)
      .map((episode) => [placeEpisodeRevisionRef(episode), episode]),
  );

  let genesisDescriptions=null;
  const resolvedWorldPlaces=new Map();
  for(const reference of references){
    if(situated.has(reference))continue;
    const worldPlace=livedNowStore.getWorldPlace(threadId,reference,{required:false});
    if(worldPlace!==null)resolvedWorldPlaces.set(reference,worldPlace);
  }
  const allWorldPlaces=[...resolvedWorldPlaces.values()];
  return references.map((reference) => {
    const episode = situated.get(reference);
    if (episode !== undefined) {
      if(episode.provenance==="genesis_created"&&genesisDescriptions===null){
        genesisDescriptions=new Map((livedNowStore.listGenesisWorldPlaces?.(threadId)??[])
          .map(place=>[place.placeId,place.description]));
      }
      return planningPlaceFromEpisode(
        reference,episode,livedNowStore.getPrivatePlace?.(threadId,reference)??null,
        episode.provenance==="genesis_created"
          ?genesisDescriptions.get(episode.place.placeId)??null:null,
      );
    }
    const worldPlace = resolvedWorldPlaces.get(reference) ?? null;
    if (worldPlace !== null) {
      const displayName = worldPlace.placeKind === "public_venue"
        ? qualifiedPlaceName(livedNowStore, worldPlace, allWorldPlaces)
        : worldPlace.displayName;
      return planningPlaceFromWorld(reference, worldPlace, displayName);
    }
    throw new TypeError(`personal plan available place ${reference} lacks World/situated authority`);
  });
}

function normalizePlanningInteroception(value) {
  if (value === null) return null;
  assertPlainObject("personal plan interoception", value);
  assertIsoTimestamp("personal plan interoception.asOf", value.asOf);
  if (!Array.isArray(value.drives)) {
    throw new TypeError("personal plan interoception.drives must be an array");
  }
  assertPlainObject("personal plan interoception.affect", value.affect);
  assertStringArray("personal plan interoception.evidenceRefs", value.evidenceRefs);
  assertJsonValue("personal plan interoception", value);
  return structuredClone(value);
}

function normalizeRequiredWorkCommitments(value, threadId, horizonStart, horizonEnd) {
  if (!Array.isArray(value)) throw new TypeError("personal plan requiredWorkCommitments must be an array");
  return value.map((item, index) => {
    assertPlainObject(`requiredWorkCommitments[${index}]`, item);
    assertExactKeys(`requiredWorkCommitments[${index}]`, item, [
      "commitmentId",
      "kind",
      "offerId",
      "threadId",
      "acceptedAt",
      "startAt",
      "endAt",
      "mediatedContext",
      "purpose",
      "compensation",
      "cognition",
    ]);
    assertId(`requiredWorkCommitments[${index}].commitmentId`, item.commitmentId);
    assertId(`requiredWorkCommitments[${index}].threadId`, item.threadId);
    if (item.threadId !== threadId) {
      throw new TypeError("personal plan work commitment must belong to its Thread");
    }
    assertIsoTimestamp(`requiredWorkCommitments[${index}].startAt`, item.startAt);
    assertIsoTimestamp(`requiredWorkCommitments[${index}].endAt`, item.endAt);
    if (
      Date.parse(item.startAt) < Date.parse(horizonStart)
      || Date.parse(item.endAt) > Date.parse(horizonEnd)
    ) {
      throw new TypeError("personal plan work commitment must fit inside the planning horizon");
    }
    assertNonEmpty(`requiredWorkCommitments[${index}].mediatedContext`, item.mediatedContext);
    assertNonEmpty(`requiredWorkCommitments[${index}].purpose`, item.purpose);
    assertPlainObject(`requiredWorkCommitments[${index}].compensation`, item.compensation);
    assertExactKeys(`requiredWorkCommitments[${index}].compensation`, item.compensation, ["fibreCredits"]);
    if (!Number.isSafeInteger(item.compensation.fibreCredits) || item.compensation.fibreCredits < 1) {
      throw new TypeError("personal plan work commitment compensation must be positive Fibre Credits");
    }
    return Object.freeze({
      commitmentId:item.commitmentId,
      startAt:item.startAt,
      endAt:item.endAt,
      mediatedContext:item.mediatedContext,
      purpose:item.purpose,
      compensation:Object.freeze({ fibreCredits:item.compensation.fibreCredits }),
    });
  });
}

function normalizeCognitiveStop(output, index, places, horizonStart, horizonEnd) {
  assertPlainObject(`personal plan cognition stops[${index}]`, output);
  assertIsoTimestamp(`personal plan cognition stops[${index}].startAt`, output.startAt);
  assertIsoTimestamp(`personal plan cognition stops[${index}].endAt`, output.endAt);
  if (Date.parse(output.startAt) < Date.parse(horizonStart) || Date.parse(output.endAt) > Date.parse(horizonEnd)) {
    throw new TypeError(`personal plan cognition stops[${index}] falls outside the offered horizon`);
  }
  if (Date.parse(output.endAt) <= Date.parse(output.startAt)) {
    throw new TypeError(`personal plan cognition stops[${index}] must end after it starts`);
  }
  const offered = new Set(places.map((place) => place.ref));
  if (!offered.has(output.physicalPlaceRef)) {
    throw new TypeError("personal plan cognition selected a place outside its offered World context");
  }
  if (output.presenceMode === "physical" && output.mediatedContext !== "") {
    throw new TypeError("physical personal plan cognition must leave mediatedContext empty");
  }
  if (output.presenceMode === "mediated") {
    assertNonEmpty(`personal plan cognition stops[${index}].mediatedContext`, output.mediatedContext);
  }
  assertNonEmpty(`personal plan cognition stops[${index}].activity`, output.activity);
  assertNonEmpty(`personal plan cognition stops[${index}].outwardActivity`,output.outwardActivity);
  if(output.outwardActivity.trim().length>60||/[\r\n]/u.test(output.outwardActivity)){
    throw new TypeError("Flight Plan outwardActivity must be short observable text");
  }
  if(!["awake","asleep","unknown"].includes(output.wakefulness)){
    throw new TypeError("personal Flight Plan must declare wakefulness");
  }
  assertNonEmpty(`personal plan cognition stops[${index}].purpose`, output.purpose);
  if (typeof output.travelFromPrevious !== "string") {
    throw new TypeError(`personal plan cognition stops[${index}].travelFromPrevious must be a string`);
  }
  // An activity of another place than the one chosen is not done here.
  const chosen = places.find((place) => place.ref === output.physicalPlaceRef);
  const doing = typeof output.doing === "string" && (chosen?.activities ?? []).includes(output.doing) ? output.doing : null;
  return {
    startAt: output.startAt,
    endAt: output.endAt,
    physicalPlaceRef: output.physicalPlaceRef,
    mediatedContext: output.presenceMode === "physical" ? null : output.mediatedContext,
    activity: output.activity,
    outwardActivity:output.outwardActivity.trim(),
    ...(doing === null || output.presenceMode !== "physical" ? {} : { doing }),
    wakefulness:output.wakefulness,
    purpose: output.purpose,
    companionRefs: [],
    travelFromPrevious: output.travelFromPrevious.trim() === "" ? null : output.travelFromPrevious.trim(),
  };
}

// Give the same Thread enough precise timing to reconsider its own journey.
// World never inserts a gap or selects an alternative on the Thread's behalf.
function infeasibleTravelBetween(previous,next,index){
  return invalidFlightPlanTravel(
    `Flight Plan stops ${index} and ${index+1} change physical place without elapsed transit time: `
    +`stop ${index} ends at ${previous.endAt}; stop ${index+1} starts at ${next.startAt}. `
    +"End the prior stop earlier, start the destination later, or choose to stay at the same place.",
  );
}

// A new physical place is a journey, not an instantaneous scene switch.
// The positive gap is enacted as World transit by the existing scheduler.
// Inside one place (the yard of home, another gallery of the museum) the
// walk is short and part of the next stop (place-containment.mjs).
export function checkPlanTravel({threadId,stops,livedNowStore,cache=new Map()}){
  for(let i=1;i<stops.length;i++){
    const previous=stops[i-1],next=stops[i];
    if(previous.physicalPlaceRef===next.physicalPlaceRef)continue;
    const availableMs=Date.parse(next.startAt)-Date.parse(previous.endAt);
    const walk=walkFolds({threadId,fromRef:previous.physicalPlaceRef,
      toRef:next.physicalPlaceRef,availableMs,livedNowStore,cache});
    if(walk!==null){
      next.travelFromPrevious??=walk.scale==="dwelling"?"A few steps within home.":"A short walk within the same place.";
      continue;
    }
    if(Date.parse(next.startAt)<=Date.parse(previous.endAt)){
      throw infeasibleTravelBetween(previous,next,i);
    }
    if(next.travelFromPrevious===null){
      throw invalidFlightPlanTravel(
        `Flight Plan stop ${i+1} changes physical place but has no travelFromPrevious; `
        +"describe the intended journey or stay at the previous place.",
      );
    }
  }
  return stops;
}

async function resolveNewPlaces({
  threadId,stops,startingPlaceRef,materializedAt,sourceStores,
  resolveDestinationGeography,availablePlaces,city=null,
}){
  const offered=new Set(availablePlaces.map(place=>place.ref));
  const requestPayloads=new Map();
  // Prefer structured `stop.newPlace: { name, city, country }`. Exact unique
  // labels from supplied World context map to that known place; legacy comma
  // strings in `physicalPlaceRef` remain only for older recorded fixtures.
  const normalized=stops.map(stop=>{
    if(stop.newPlace!==null&&stop.newPlace!==undefined){
      if(materializedAt!==null)throw new TypeError("retrospective life cannot discover present-day places");
      if(offered.has(stop.physicalPlaceRef))return stop;
      const key=`new_place:${canonicalJson(stop.newPlace)}`;
      requestPayloads.set(key,stop.newPlace);
      return {...stop,physicalPlaceRef:key};
    }
    if(offered.has(stop.physicalPlaceRef)
      ||typeof stop.physicalPlaceRef!=="string")return stop;
    const label=stop.physicalPlaceRef.trim().toLocaleLowerCase("en-US");
    const matching=availablePlaces.filter(place=>
      place.displayName?.trim().toLocaleLowerCase("en-US")===label);
    return matching.length===1
      ?{...stop,physicalPlaceRef:matching[0].ref}:stop;
  });
  const requests=[...new Set(normalized.map(s=>s.physicalPlaceRef).filter(ref=>!offered.has(ref)))];
  if(requests.length===0)return {stops:normalized,places:[]};
  if(materializedAt!==null)throw new TypeError("retrospective life cannot discover present-day places");
  if(startingPlaceRef===null||normalized[0].physicalPlaceRef!==startingPlaceRef){
    throw new TypeError("new place cannot replace the starting location");
  }
  if(requests.length>2)throw new TypeError("Flight Plan may discover at most two new places");
  const store=sourceStores?.livedNowStore;
  if(typeof store?.resolvePlace!=="function")
    throw new TypeError("World place resolution is required");
  const choices=[],resolved=new Map();
  for(const request of requests){
    const place=proposedPlace(requestPayloads.get(request)??request);
    // Without O6 city waysOfGoing, enforce manual travel gaps before creating
    // a new World place. When waysOfGoing is supplied, enactJourneys times the
    // trip first and checkPlanTravel enforces any untimed zero-gap transition.
    if(city===null){
      for(let index=1;index<normalized.length;index++){
        const stop=normalized[index];
        if(stop.physicalPlaceRef!==request)continue;
        const previous=normalized[index-1];
        if(previous.physicalPlaceRef!==request){
          if(Date.parse(stop.startAt)<=Date.parse(previous.endAt)){
            throw infeasibleTravelBetween(previous,stop,index);
          }
          if(!stop.travelFromPrevious?.trim()){
            throw invalidFlightPlanTravel(
              `Flight Plan stop ${index+1} changes physical place but has no travelFromPrevious; `
              +"describe the intended journey or stay at the previous place.",
            );
          }
        }
      }
    }
    let result=store.resolvePlace({threadId,...place});
    // Geography enriches the entity, not the Thread's permission to know it.
    if((result.status==="unlocated"||result.place.timeZone===null)
      &&typeof resolveDestinationGeography==="function"){
      try{
        const geography=await resolveDestinationGeography({city:place.city,country:place.country});
        if(geography!==null)result=store.resolvePlace({threadId,...place,geography});
      }catch{
        // Preserve the place with unknown geography if the provider fails.
      }
    }
    resolved.set(request,result.place.ref);
    choices.push({
      ref:result.place.ref,displayName:result.place.displayName,
      placeKind:result.place.placeKind,
    });
  }
  return {places:choices,stops:normalized.map(stop=>({
    ...stop,physicalPlaceRef:resolved.get(stop.physicalPlaceRef)??stop.physicalPlaceRef,
  }))};
}

// What later cognition sees of a Flight Plan: the Thread's intended stops and
// their purposes. The plan's stored cognition provenance stays with the record;
// a past body state beside the current one would only contradict it.
// What is still ahead in the Thread's own plan: the stop underway and the
// next two. Stops already lived are history, not intention.
const REMAINING_PLAN_STOPS=3;
export function remainingPlanForCognition(plan,at) {
  if (plan === null || plan === undefined) return null;
  const instant=Date.parse(at);
  if(!Number.isFinite(instant))throw new TypeError("remaining plan requires the present instant");
  return {
    horizonStart:plan.horizonStart??null,
    horizonEnd:plan.horizonEnd??null,
    stops:structuredClone((plan.stops??[])
      .filter(stop=>Date.parse(stop.endAt)>instant)
      .slice(0,REMAINING_PLAN_STOPS)),
  };
}

export async function formPersonalLivedPlan({
  threadId,
  authoredAt,
  horizonEnd,
  availablePlaceRefs,
  sourceReferences,
  sourceStores,
  modelAdapter,
  materializedAt = null,
  startingPlaceRef = null,
  worldTimeZone = null,
  requiredWorkCommitments = [],
  interoception = null,
  body = [],
  placesFelt = new Map(),
  startingSituationId = null,
  cityGuidePlaces = [],
  agreedAppointments = [],
  booksToContinue = [],
  livelihood = null,
  resolveDestinationGeography = null,
  planningRejection = null,
  unobservedSince = null,
  lastRecoveryFailure = null,
}) {
  assertId("personal plan threadId", threadId);
  assertIsoTimestamp("personal plan authoredAt", authoredAt);
  assertIsoTimestamp("personal plan horizonEnd", horizonEnd);
  if (Date.parse(horizonEnd) <= Date.parse(authoredAt)) {
    throw new TypeError("personal plan horizonEnd must follow authoredAt");
  }
  if (materializedAt !== null) {
    assertIsoTimestamp("personal plan materializedAt", materializedAt);
    if (Date.parse(materializedAt) < Date.parse(horizonEnd)) {
      throw new TypeError("retrospective personal plan materializedAt cannot precede its lived horizon");
    }
  }
  if(planningRejection!==null)assertNonEmpty("personal plan planningRejection",planningRejection);
  if(unobservedSince!==null)assertIsoTimestamp("personal plan unobservedSince",unobservedSince);
  if(lastRecoveryFailure!==null)assertNonEmpty("personal plan lastRecoveryFailure",lastRecoveryFailure);
  const placeCache = new Map();
  const places = resolvePlaces(threadId, availablePlaceRefs, sourceStores, placeCache);
  if(!Array.isArray(cityGuidePlaces)||cityGuidePlaces.length>6
    ||cityGuidePlaces.some(place=>!places.some(available=>available.ref===place.ref))){
    throw new TypeError("City Guide may suggest only bounded available World places");
  }
  if (startingPlaceRef !== null) {
    assertId("personal plan startingPlaceRef", startingPlaceRef);
    if (!places.some((place) => place.ref === startingPlaceRef)) {
      throw new TypeError("personal plan startingPlaceRef must be one of the available places");
    }
  }
  assertStringArray("personal plan sourceReferences", sourceReferences);
  if (sourceReferences.length === 0) throw new TypeError("personal plan sourceReferences must not be empty");
  const workCommitments = normalizeRequiredWorkCommitments(
    requiredWorkCommitments,
    threadId,
    authoredAt,
    horizonEnd,
  );
  const planningInteroception = normalizePlanningInteroception(interoception);
  const timeZone = normalizeTimeZone(worldTimeZone);
  const localHorizon = timeZone === null
    ? null
    : Object.freeze({
        timeZone,
        start:localCivilMoment(authoredAt, timeZone),
        end:localCivilMoment(horizonEnd, timeZone),
      });
  const worldStore = sourceStores?.worldStore;
  if (!worldStore || typeof worldStore.getThread !== "function") {
    throw new TypeError("personal plan sourceStores.worldStore must expose getThread()");
  }
  const thread = worldStore.getThread(threadId);
  const city = [places.find((place) => place.ref === startingPlaceRef), ...places]
    .map((place) => waysOfGoing(place?.location ?? null)).find((found) => found !== null) ?? null;
  const dailyRhythm = timeZone === null
    ? null
    : projectDailyRhythm(thread?.genome?.runtimeBaselines ?? {});
  const { refToKey, keyToRef } = planPlaceKeys(places);
  const keyOf = (ref) => refToKey.get(ref) ?? ref;
  const offeredPlaces = places.map((place) => {
    const keyed = { ...place, ref: keyOf(place.ref) };
    return placesFelt.has(place.ref) ? { ...keyed, felt: placesFelt.get(place.ref) } : keyed;
  });
  const keyedLivelihood = livelihood === null ? null : {
    ...structuredClone(livelihood),
    ...(typeof livelihood.placeRef === "string" ? { placeRef: keyOf(livelihood.placeRef) } : {}),
  };
  const cognition = await runInteriorCognition({
    threadId,
    at:authoredAt,
    concern:{
      kind:"lived_planning",
      question:"How do I want to spend this lived horizon?",
      externalContext:{
        horizon:{ startAt:authoredAt, endAt:horizonEnd },
        ...(localHorizon === null ? {} : { localHorizon }),
        ...(dailyRhythm === null ? {} : { dailyRhythm:structuredClone(dailyRhythm) }),
        ...(planningInteroception === null ? {} : { interoception:planningInteroception }),
        // Its own Body in words, and how each place is felt (C3).
        ...(body.length === 0 ? {} : { body:[...body] }),
        availablePlaces:offeredPlaces,
        // How people get around this city (data/world/ways.json): World times
        // the journey by the way the Thread names (open-world plan, O6).
        ...(city === null ? {} : { waysOfGoing:city.ways.map(way=>({ way:way.name, ...(way.note ? { note:way.note } : {}) })) }),
        ...(planningRejection===null?{}:{planningRejection}),
        ...(lastRecoveryFailure===null?{}:{lastRecoveryFailure}),
        ...(unobservedSince===null?{}:{unobservedSince}),
        ...(materializedAt===null?{}:{retrospective:true}),
        ...(cityGuidePlaces.length===0?{}:{
          cityGuide:cityGuidePlaces.map(place=>({
            placeRef:keyOf(place.ref),description:place.description,
            activities:[...place.activities],source:{...place.source},
            lastRecommendedAt:place.lastRecommendedAt,
            ...(place.onDuringThisHorizon?{onDuringThisHorizon:place.onDuringThisHorizon.map(item=>({...item}))}:{}),
          })),
        }),
        ...(startingPlaceRef === null ? {} : { startingPlaceRef: keyOf(startingPlaceRef) }),
        // Its own agreements to meet someone: whether to go is its own choice.
        ...(agreedAppointments.length === 0 ? {} : {
          agreedAppointments:agreedAppointments.map(item=>({
            with:item.with,placeRef:keyOf(item.placeRef),placeName:item.placeName,
            ...(timeZone===null?{startsAt:item.startsAt}:{localStart:localCivilMoment(item.startsAt,timeZone)}),
            proposedBy:item.proposedBy,
          })),
        }),
        // Books it has been reading and meant to go on with, where they are kept.
        ...(booksToContinue.length === 0 ? {} : {
          booksToContinue:booksToContinue.slice(0,3).map(item=>({
            title:item.title,by:item.by,placeRef:keyOf(item.placeRef),placeName:item.placeName,
            ...(timeZone===null?{lastReadAt:item.lastReadAt}:{lastRead:localCivilMoment(item.lastReadAt,timeZone)}),
          })),
        }),
        // What it is doing with its life now, and where those days are spent.
        ...(keyedLivelihood === null ? {} : { livelihood:keyedLivelihood }),
        ...(workCommitments.length === 0 ? {} : {
          requiredWorkCommitments:workCommitments.map((item) => structuredClone(item)),
        }),
      },
    },
    adapter:flightPlanAdapter({materializedAt,knownKeys:[...keyToRef.keys()]}),
    sourceStores,
    modelAdapter,
    // The day's plan hears its Mind (work, family, promises); it is not one
    // choice among options, so nothing is recorded (Living Loop light tier).
    decision:{ callKind:"flight-plan", context:{ slot:"day" }, options:null },
  });
  assertPlainObject("personal plan cognition result", cognition.result);
  if (!Array.isArray(cognition.result.stops) || cognition.result.stops.length === 0) {
    throw new TypeError("personal plan cognition must return at least one stop");
  }
  if (cognition.result.stops.length > 8) {
    throw new TypeError("personal plan cognition may return at most eight stops");
  }
  assertNonEmpty("personal plan cognition provenance.provider", cognition.provenance.provider);
  assertNonEmpty("personal plan cognition provenance.modelId", cognition.provenance.modelId);

  const rawStops = cognition.result.stops.map((stop) => (
    stop && typeof stop === "object" && typeof stop.physicalPlaceRef === "string" && keyToRef.has(stop.physicalPlaceRef)
      ? { ...stop, physicalPlaceRef: keyToRef.get(stop.physicalPlaceRef) }
      : stop
  ));
  const discovery=await resolveNewPlaces({
    threadId,stops:rawStops,startingPlaceRef,materializedAt,
    sourceStores,resolveDestinationGeography,availablePlaces:places,city,
  });
  const available=[...places,...discovery.places];
  const stops = discovery.stops.map((stop, index) =>
    normalizeCognitiveStop(stop, index, available, authoredAt, horizonEnd));
  const livedNowStore=sourceStores?.livedNowStore??null;
  await enactJourneys({threadId,stops,ways:discovery.stops.map(stop=>String(stop.wayOfGoing??"").trim()),city,at:authoredAt,livedNowStore,cache:placeCache,
    folds:(previous,next)=>walkFolds({threadId,fromRef:previous.physicalPlaceRef,toRef:next.physicalPlaceRef,availableMs:0,livedNowStore,cache:placeCache})!==null,
    fixed:(stop)=>workCommitments.some(item=>item.startAt===stop.startAt&&item.endAt===stop.endAt),
    meeting:(stop)=>agreedAppointments.find(item=>item.placeRef===stop.physicalPlaceRef)??null});
  checkPlanTravel({threadId,stops,livedNowStore,cache:placeCache});
  if (stops[0].startAt !== authoredAt) {
    throw new TypeError("personal plan cognition must cover the horizon start");
  }
  if (startingPlaceRef !== null && stops[0].physicalPlaceRef !== startingPlaceRef) {
    throw new TypeError("personal plan cognition must continue from the supplied starting place");
  }
  if (stops.at(-1).endAt !== horizonEnd) {
    throw new TypeError("personal plan cognition must cover the horizon end");
  }
  for (const commitment of workCommitments) {
    const matches = stops.filter((stop) =>
      stop.startAt === commitment.startAt
      && stop.endAt === commitment.endAt
      && stop.mediatedContext === commitment.mediatedContext);
    if (matches.length !== 1) {
      throw new TypeError("personal Flight Plan must honor each accepted work commitment");
    }
  }
  const selectedPlaces = stops.map((stop) => stop.physicalPlaceRef);
  const materialization = materializedAt === null
    ? undefined
    : { mode: "retrospective", materializedAt };
  const plan = {
    planId: livedPlanId({
      threadId,
      kind: "personal",
      authoredAt,
      horizonEnd,
      stops,
      provider:cognition.provenance.provider,
      modelId:cognition.provenance.modelId,
      contextDigest:cognition.provenance.contextDigest,
      ...(materialization === undefined ? {} : { materialization }),
    }),
    kind: "personal",
    subjectThreadId: threadId,
    owner: { partyId: threadId, kind: "thread" },
    authoredAt,
    horizonStart: authoredAt,
    horizonEnd,
    stops,
    // Plan authority cites World facts; private Body evidence stays in
    // the planning concern, where it can affect choice without becoming authority.
    sourceReferences:[...new Set([
      ...sourceReferences,
      ...selectedPlaces,
      ...workCommitments.map((item) => item.commitmentId),
    ])],
    cognition:{
      provider:cognition.provenance.provider,
      modelId:cognition.provenance.modelId,
      providerRequestId:cognition.provenance.providerRequestId ?? null,
      implementationProfile:structuredClone(cognition.implementationProfile),
      sourceThreadVersion:cognition.provenance.sourceThreadVersion,
      selectedEvidenceRefs:[...cognition.provenance.selectedEvidenceRefs],
      evidenceRefs:[...cognition.evidenceRefs],
      contextDigest:cognition.provenance.contextDigest,
      decisionContext:{
        startingSituationId,
        offeredPlaceRefs:places.map(place=>place.ref),
        cityGuidePlaceRefs:cityGuidePlaces.map(place=>place.ref),
        ...(agreedAppointments.length===0?{}:{
          appointmentRefs:agreedAppointments.map(item=>item.appointmentRef)}),
        interoception:planningInteroception,
      },
    },
    ...(materialization === undefined ? {} : { materialization }),
  };

  return normalizeLivedPlan(plan);
}
