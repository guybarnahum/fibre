// Role in Fibre: how the places a Thread could go to today are felt by its
// Body (Body-drives plan C3; exploration E4, E4c): where it has been again and
// again lately or not lately (weariness), and, while it is hungry for
// something new, how much life it has found there lately, or the chance of
// something valuable where it has little to go on, new being only where to
// look (its experience potential,
// learned from its own stays), and what, in its own flavour. Felt,
// never listed: a sated Body feels none of it, and the Mind chooses.
import { COULD_BRING_FLAVOUR } from "./could-bring.mjs";
import { potentialFor } from "./experience-potential.mjs";

const FLAVOURS=Object.freeze(["places","people","ideas","making"]);
// And on the places it could go today (C3): where it has been again and
// again lately, and where it has not been, from where World enacted it; and,
// while it is hungry for something new, what each place could bring that
// would be new to it, in its own flavour (E4: the hunger is for new
// experience, not new places; a known place can answer it).
const COULD_BRING_LINE=Object.freeze({
  never_been:"Somewhere you have never been.",
  people_not_met:"There are people there you have not met.",
  books_not_read:"There are books there you have not read.",
  on_today:"Something is on there today.",
  not_done:"There are things to do there you have never done.",
});
// How likely something valuable is there, for a Body hungry for it (E4c): where
// it has often come its way, or where there is a good chance of it.
// What it has lived there lately, or, where it has little to go on, a good
// chance of something valuable, judged by where to look (new is a heuristic
// for value, never the value: Article XIV). The chance line only above what
// merely being lively gives a place (e4c rehearsal, Dec 30: at 0.25 it was on
// two thirds of places away from home), and the lived line from half a
// recent stay (a stay a day ago weighs about 0.8).
const LIVED_THERE="A good deal has happened for you there lately.";
const CHANCE_VALUE="There is a good chance of something valuable for you there.";
const LEARNED_FROM=0.5,LATELY_FROM=0.5,CHANCE_FROM=0.35,MAX_CHANCE_PLACES=3;
const hungryFlavour=(regulationFrame)=>{
  const novelty=(regulationFrame?.drives??[]).find(item=>item.family==="exploration"&&item.targetRef==="world:novelty")??null;
  if(novelty===null||novelty.attained||novelty.felt===false||!(novelty.pressure>0))return null;
  return FLAVOURS.includes(novelty.inheritedDirection)?novelty.inheritedDirection:"any";
};
const livelinessScore=(liveliness,ref)=>{
  const value=liveliness?.get?.(ref);
  if(typeof value==="number"&&Number.isFinite(value))return value;
  return typeof value?.score==="number"&&Number.isFinite(value.score)?value.score:0;
};
// `liveliness`: optional Map<placeRef, { score, visits, visitors, presentNow, regulars } | number>
// from `livedNowStore.publicVenueLiveliness` (strictly anonymous public-venue aggregate).
// Unlearned prior chance cues are capped to the top `maxChancePlaces` (default 3)
// ranked by potential, active programme (`on_today`), and public liveliness so
// the search cue singles out promising places instead of tagging half the map.
// Where it has itself seen someone it would like to see again (liking, D, Dec 30).
const SEEN_HERE=Object.freeze(["Someone you would like to see again has been here when you were.",
  "People you would like to see again have been here when you were."]);
export function feltOnPlaces(regulationFrame,{
  places=[],
  seenAgain=new Map(),
  visits=new Map(),
  couldBring=new Map(),
  potential=new Map(),
  liveliness=new Map(),
  maxChancePlaces=MAX_CHANCE_PLACES,
}={}){
  const weary=(regulationFrame?.drives??[]).find(item=>item.family==="exploration"&&item.targetRef==="self:weariness"
    &&item.felt!==false&&item.pressure>0)??null;
  const hungry=hungryFlavour(regulationFrame);
  let allowedChance=null;
  if(hungry!==null&&Number.isSafeInteger(maxChancePlaces)&&maxChancePlaces>=0){
    const candidates=[];
    places.forEach((ref,index)=>{
      const entry=potential.get(ref)??null;
      if((entry?.stays??0)>=LEARNED_FROM)return;
      const score=potentialFor(entry,hungry);
      if(score<CHANCE_FROM)return;
      const onToday=(couldBring.get(ref)??[]).includes("on_today")?1:0;
      candidates.push({ref,index,score,onToday,live:livelinessScore(liveliness,ref)});
    });
    candidates.sort((a,b)=>b.score-a.score||b.onToday-a.onToday||b.live-a.live||a.index-b.index);
    allowedChance=new Set(candidates.slice(0,maxChancePlaces).map(item=>item.ref));
  }
  return new Map(places.flatMap(ref=>{
    const times=visits.get(ref)??0;
    const entry=potential.get(ref)??null,score=potentialFor(entry,hungry);
    // Where it has lived enough to know, what it lived there speaks (the
    // catch); where it has not, where to look (the search): Article XIV.
    const learned=(entry?.stays??0)>=LEARNED_FROM;
    const chance=hungry===null?null:learned?(score>=LATELY_FROM?LIVED_THERE:null)
      :(score>=CHANCE_FROM&&(allowedChance===null||allowedChance.has(ref))?CHANCE_VALUE:null);
    const answers=chance===null?[]:(couldBring.get(ref)??[])
      .filter(kind=>COULD_BRING_LINE[kind]!==undefined&&(hungry==="any"||COULD_BRING_FLAVOUR[kind]===hungry))
      .map(kind=>COULD_BRING_LINE[kind]);
    const seen=seenAgain.get(ref)??0;
    const lines=[
      ...(seen===0?[]:[SEEN_HERE[seen>1?1:0]]),
      ...(weary===null?[]:times>=3?["You have been here again and again lately."]:times===0?["Somewhere you have not been lately."]:[]),
      ...(chance===null?[]:[chance]),...answers,
    ];
    return lines.length===0?[]:[[ref,lines.join(" ")]];
  }));
}
