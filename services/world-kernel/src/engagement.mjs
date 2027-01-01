// Weariness of the same (ADR-0036 S5b, repaired on November 20 as a Body
// level, ADR-0038): habituation, the plain dulling of what repeats, is its
// baseline; the Thread's own reading of what was new to it moves it. World
// states the fact of repetition, by meaning where it can and by shared words
// otherwise; the Thread reads what in an exchange was new to it, with its own
// interests in view, so an enthusiast still finds the new in its subject.
import { bodyLevel, HOUR_MS, inheritedHalfLife, saturate } from "#core/src/body-level.mjs";
import { contentWords } from "./conversation-shape.mjs";
import { meaningSameness } from "./meaning-vectors.mjs";
import { momentsTogether } from "./happenings.mjs";

// What a Thread may answer now: what in the exchange was new to it.
export const ENGAGEMENT_READINGS=Object.freeze(["new","some_new","nothing_new"]);
// Readings recorded before November 20 (how the talk held it) stay as history.
export const RECORDED_READINGS=Object.freeze([...ENGAGEMENT_READINGS,"absorbed","engaged","going_through_motions","weary"]);
// What each reading adds to weariness. Relief has to be earned by something
// new, and eases less than one absorbing hour once did.
const WEIGHT=Object.freeze({new:-0.5,some_new:0.3,nothing_new:1,
  absorbed:-1,engaged:0,going_through_motions:0.5,weary:1});
// A reading in which something took its mind (new to it, or absorbing before
// November 20): what eases weariness, and for a while missing someone.
export const tookItsMind=(reading)=>(WEIGHT[reading]??0)<0;
const WEARINESS_HALF_LIFE_HOURS=12;
const WEARINESS_SCALE=2;
const RECENT_MS=2*86_400_000;

// How much words repeat what came before: the mean of the three closest
// earlier exchanges by shared content words. The fallback when meaning is not
// measured; an English heuristic (a named limit).
export function repetitionOf({current,earlier}){
  const words=contentWords([current]);
  if(words.size===0||earlier.length===0)return 0;
  const overlaps=earlier.map(text=>{
    const other=contentWords([text]);
    let shared=0;
    for(const word of words)if(other.has(word))shared+=1;
    const union=words.size+other.size-shared;
    return union===0?0:shared/union;
  }).sort((a,b)=>b-a).slice(0,3);
  return Math.round(overlaps.reduce((sum,value)=>sum+value,0)/overlaps.length*1e6)/1e6;
}

// The fact, in words, for the Thread's own judgment; nothing when it is new.
// Sameness is 0–1 (meaningSameness); word overlap keeps its own scale.
const SAME_GROUND=Object.freeze({
  meaning:Object.freeze([[0.5,null],[0.8,"covered"],[1.01,"several"]]),
  words:Object.freeze([[0.2,null],[0.35,"covered"],[1.01,"several"]]),
});
const SAME_GROUND_WORDS=Object.freeze({
  covered:"This is ground you have already covered with people lately.",
  several:"You have been over this same ground several times lately.",
});
export function sameGround(repetition,{measure="words"}={}){
  if(repetition===null||repetition===undefined)return null;
  const step=SAME_GROUND[measure].find(([upper])=>repetition<upper)[1];
  return step===null?null:SAME_GROUND_WORDS[step];
}

// This Thread's earlier exchanges, the newest first (one already under way
// is left out by its ref).
export function recentExchanges({experienceStore,threadId,at,excludeRefs=[]}){
  if(typeof experienceStore?.listRecentExchangeTexts!=="function")return [];
  return experienceStore.listRecentExchangeTexts(threadId,{
    since:new Date(Date.parse(at)-RECENT_MS).toISOString(),until:at})
    .filter(item=>!excludeRefs.includes(item.ref));
}
export const recentExchangeTexts=(options)=>recentExchanges(options).map(item=>item.text);

// The fact for an exchange by shared words, against this Thread's earlier
// ones. An earlier exchange whose words are within this one is this one.
export function sameGroundNow({experienceStore,threadId,text,at,excludeRefs=[]}){
  if(!text)return null;
  return sameGround(repetitionOf({current:text,
    earlier:recentExchangeTexts({experienceStore,threadId,at,excludeRefs})
      .filter(earlier=>!text.includes(earlier.trim()))}));
}

// Habituation: how much each of this Thread's recent exchanges went over
// ground it had already covered, by meaning, as World measured it. Exchanges
// not yet measured add nothing.
function habituationEvents({experienceStore,threadId,at}){
  if(typeof experienceStore?.exchangeMeanings!=="function")return [];
  const exchanges=recentExchanges({experienceStore,threadId,at}).slice().reverse();
  const meanings=experienceStore.exchangeMeanings(exchanges.map(item=>item.ref));
  const events=[];
  const earlier=[];
  for(const exchange of exchanges){
    const vector=meanings.get(exchange.ref)?.vector;
    if(!vector)continue;
    if(earlier.length>0)events.push({at:exchange.at,toBaseline:meaningSameness(vector,earlier)});
    earlier.push(vector);
  }
  return events;
}

// A talk is felt as a whole, as people remember one (peak and end): its
// turns' readings grouped by the talk they belong to (turns of one live talk
// share its start), in turn order. A sitting with a book is one such
// exchange, read once (book life, Dec 8).
const TALKED=Object.freeze(["turn","sitting"]);
// A World occasion noticed in passing (E4): one that brought something new
// eases weariness as anything new does; an unremarkable one is not a
// draining one (e4 rehearsal, Dec 29: 99 of 127 occasions read nothing new
// left 40 of 50 plans and every live turn weary).
const OCCASIONS=Object.freeze(["occasion","occasion_with_people"]);
// Reflecting on a stretch of its life re-reads what it already read as it
// lived it: what it found new there eases weariness, but finding little new
// does not weary it again (moments-2, Dec 30: reflections read nothing_new
// were most of every live turn's weariness, median 0.35 vs 0.12 without;
// Article XIV: whether a day was new is not what it was worth).
const REFLECTION="reflection";
const wearies=(item)=>!(OCCASIONS.includes(item.sourceKind)&&item.reading==="nothing_new")
  &&!(item.sourceKind===REFLECTION&&WEIGHT[item.reading]>0);
export const turnOf=(reading)=>Number(String(reading.sourceRef??"").split(":").at(-1))||0;
export function talksOf(readings){
  const talks=new Map();
  for(const item of readings)if(TALKED.includes(item.sourceKind))talks.set(item.at,[...(talks.get(item.at)??[]),item]);
  return [...talks].map(([at,items])=>({at,readings:items.slice().sort((a,b)=>turnOf(a)-turnOf(b))}));
}

// Weariness as a Body level: habituation as its baseline, its own readings
// as spikes, each fading with the hours, more slowly the more persistent its
// exploration locus. 0 none, toward 1 thoroughly weary. A talk counts once,
// by its freshest moment and how it ended (Nov 25: counted turn by turn, one
// dull talk of ten turns filled it, and it read 1 all day on staging, so it
// said nothing).
export function wearinessLevel({experienceStore,threadId,at,persistence=0}){
  const readings=experienceStore?.listEngagementReadings?.(threadId,{
    since:new Date(Date.parse(at)-RECENT_MS).toISOString(),until:at})??[];
  // A subject new to it, met in a book, eases it as something new in talk does (ADR-0041 W2).
  const discoveries=(experienceStore?.listLearning?.(threadId,{since:new Date(Date.parse(at)-RECENT_MS).toISOString(),until:at})??[])
    .filter(item=>item.learning==="discovery");
  const halfLife=inheritedHalfLife(WEARINESS_HALF_LIFE_HOURS*HOUR_MS,persistence);
  const level=bodyLevel({at,
    events:[...habituationEvents({experienceStore,threadId,at}),
      ...readings.filter(item=>!TALKED.includes(item.sourceKind)&&WEIGHT[item.reading]!==undefined&&wearies(item))
        .map(item=>({at:item.at,size:WEIGHT[item.reading]})),
      ...talksOf(readings.filter(item=>WEIGHT[item.reading]!==undefined)).map(({at:when,readings:turns})=>({at:when,
        size:(Math.min(...turns.map(item=>WEIGHT[item.reading]))+WEIGHT[turns.at(-1).reading])/2})),
      ...discoveries.map(item=>({at:item.at,size:WEIGHT.new})),
      // A moment that touched it (the world's moments, Dec 30): one that
      // delighted, moved or comforted it eases weariness as something new
      // does; one that irritated or unsettled it wears on it. A talk or an
      // occasion counts once, by its peak and its end.
      ...momentsTogether(experienceStore?.listMoments?.(threadId,null,{since:new Date(Date.parse(at)-RECENT_MS).toISOString(),
        before:at,limit:96})??[]).map(item=>({at:item.at,size:(-item.tone)||0}))],
    halfLife,baseline:{accumulate:{share:0,halfLife}},bound:{saturate:WEARINESS_SCALE}});
  return Object.freeze({level:(Math.round(level.level*1e6)/1e6)||0,baseline:(Math.round(saturate(level.baseline,WEARINESS_SCALE)*1e6)/1e6)||0});
}
export const wearinessOf=(options)=>wearinessLevel(options).level;
