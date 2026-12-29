// Role in Fibre: how the places a Thread could go to today are felt by its
// Body (Body-drives plan C3; exploration E4, E4c): where it has been again and
// again lately or not lately (weariness), and, while it is hungry for
// something new, how likely something new is there for it (its experience
// potential, learned from its own stays) and what, in its own flavour. Felt,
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
// How likely something new is there, for a Body hungry for it (E4c): where
// it has often come its way, or where there is a good chance of it.
const OFTEN_NEW="Something new has often come your way there.";
const CHANCE_NEW="There is a good chance of something new for you there.";
const OFTEN_FROM=0.5,CHANCE_FROM=0.25;
const hungryFlavour=(regulationFrame)=>{
  const novelty=(regulationFrame?.drives??[]).find(item=>item.family==="exploration"&&item.targetRef==="world:novelty")??null;
  if(novelty===null||novelty.attained||novelty.felt===false||!(novelty.pressure>0))return null;
  return FLAVOURS.includes(novelty.inheritedDirection)?novelty.inheritedDirection:"any";
};
export function feltOnPlaces(regulationFrame,{places=[],visits=new Map(),couldBring=new Map(),potential=new Map()}={}){
  const weary=(regulationFrame?.drives??[]).find(item=>item.family==="exploration"&&item.targetRef==="self:weariness"
    &&item.felt!==false&&item.pressure>0)??null;
  const hungry=hungryFlavour(regulationFrame);
  return new Map(places.flatMap(ref=>{
    const times=visits.get(ref)??0;
    const entry=potential.get(ref)??null,score=potentialFor(entry,hungry);
    const chance=hungry===null?null:entry?.stays>=1&&score>=OFTEN_FROM?OFTEN_NEW:score>=CHANCE_FROM?CHANCE_NEW:null;
    const answers=chance===null?[]:(couldBring.get(ref)??[])
      .filter(kind=>COULD_BRING_LINE[kind]!==undefined&&(hungry==="any"||COULD_BRING_FLAVOUR[kind]===hungry))
      .map(kind=>COULD_BRING_LINE[kind]);
    const lines=[
      ...(weary===null?[]:times>=3?["You have been here again and again lately."]:times===0?["Somewhere you have not been lately."]:[]),
      ...(chance===null?[]:[chance]),...answers,
    ];
    return lines.length===0?[]:[[ref,lines.join(" ")]];
  }));
}
