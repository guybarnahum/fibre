// Role in Fibre: after a talk between Threads, the public places each named
// in its own words that the other did not know (M1: a venue learned from a
// friend). The teller's own understanding of what it said picks them by key
// from the places it knows and the listener does not; World never reads names
// in prose, and the listener's cognition never sees the teller's places.
// Learning is World's (learnMentionedPublicPlaces): keys only, with provenance.
import { canonicalJson, sha256 } from "./persistence-common.mjs";
import { promptRequest } from "./cognition-prompts.mjs";
import { learnMentionedPublicPlaces } from "./appointments.mjs";

const PLACES_OFFERED=24,KNOWN=64;

// The teller's known public places the listener does not know: the only places a talk can teach.
export function placesToTell({livedNowStore,tellerThreadId,listenerThreadId}){
  const known=(threadId)=>livedNowStore.listKnownPublicPlaces?.(threadId,{limit:KNOWN})??[];
  const listener=new Set(known(listenerThreadId).map(place=>place.ref));
  return known(tellerThreadId).filter(place=>!listener.has(place.ref)
    &&(place.physicalVenue?.ref??livedNowStore.getPublicPlace?.(place.ref)?.physicalVenue?.ref))
    .slice(0,PLACES_OFFERED);
}

export async function admitPlacesNamed({encounterStory,threads,livedNowStore,modelAdapter,at}){
  if(typeof livedNowStore?.learnPublicPlace!=="function"||threads.length!==2)return [];
  const learned=[];
  for(const [teller,listener] of [[threads[0],threads[1]],[threads[1],threads[0]]]){
    const spoken=encounterStory.story.beats.filter(beat=>beat.kind==="utterance"&&beat.actorThreadId===teller.threadId
      &&typeof beat.text==="string"&&beat.text.trim()!=="").map(beat=>beat.text);
    if(spoken.length===0)continue;
    const places=placesToTell({livedNowStore,tellerThreadId:teller.threadId,listenerThreadId:listener.threadId});
    if(places.length===0)continue;
    const keys=places.map((_,index)=>`place_${index+1}`);
    const input={spoken,places:places.map((place,index)=>({key:keys[index],name:place.displayName}))};
    const invocation=await modelAdapter.invoke({
      ...promptRequest("social.places-named",{threadId:teller.threadId}),
      input,
      responseSchema:{type:"object",additionalProperties:false,required:["named"],
        properties:{named:{type:"array",maxItems:4,items:{type:"string",enum:keys}}}},
      clientRequestId:`places-named_${sha256(canonicalJson({teller:teller.threadId,encounter:encounterStory.encounterId,input})).slice(0,32)}`,
    });
    const named=Array.isArray(invocation.output?.named)?invocation.output.named:[];
    const placeRefs=named.map(key=>places[keys.indexOf(key)]?.ref).filter(ref=>typeof ref==="string");
    if(placeRefs.length===0)continue;
    learned.push(...learnMentionedPublicPlaces({livedNowStore,listenerThreadId:listener.threadId,tellerThreadId:teller.threadId,
      placeRefs,at,sourceRef:encounterStory.encounterId}).map(placeRef=>({listenerThreadId:listener.threadId,placeRef})));
  }
  return learned;
}
