// Role in Fibre: What a meeting does to the Thread itself (ADR-0052 P5a).
// Being pressed after a no, threatened or guilted by someone met is felt by
// this Body's provocation locus: each push a spike that builds over the visit
// and fades with the Thread's own persistence (its genes choose the way:
// confront, withdraw, appease, deflect). Being guilted also tugs, mildly, at
// remorse. The words and their sizes are core/src/happening.mjs's; World only
// measures what is still with it now (npm run dry-run:live-meeting).
import { bodyLevel, fade, HOUR_MS, inheritedHalfLife } from "#core/src/body-level.mjs";
import { HAPPENINGS } from "#core/src/happening.mjs";
import { meetingHappenings } from "./happenings.mjs";

const HALF_LIFE_MS=HOUR_MS;
// Looked back over as many half-lives as leave less than a few percent.
const HALF_LIVES_KEPT=5;
const FELT_AT_LEAST=0.02;
const PEOPLE_FELT=4;
const round=(value)=>Math.round(value*1e6)/1e6;

// The provocation percept and the remorse triggers at `at`: per person who
// pushed, strongest first.
export function meetingPercept({experienceStore,threadId,at,provocationPersistence=0,remorsePersistence=0}){
  const pushedFor=inheritedHalfLife(HALF_LIFE_MS,provocationPersistence);
  const guiltFor=inheritedHalfLife(HALF_LIFE_MS,remorsePersistence);
  const since=new Date(Date.parse(at)-HALF_LIVES_KEPT*Math.max(pushedFor,guiltFor)).toISOString();
  const byPerson=new Map();
  for(const h of meetingHappenings({experienceStore,threadId,since,until:at}))
    byPerson.set(h.by,[...(byPerson.get(h.by)??[]),h]);
  const provocation=[],urgeTriggers=[];
  for(const [personRef,done] of byPerson){
    const pushes=done.filter(h=>HAPPENINGS[h.happened]?.self?.provocation);
    const intensity=pushes.length===0?0:bodyLevel({at,halfLife:pushedFor,bound:{min:0,max:1},
      events:pushes.map(h=>({at:h.at,size:HAPPENINGS[h.happened].self.provocation}))}).level;
    if(intensity>=FELT_AT_LEAST)provocation.push({personRef,intensity:round(intensity),kind:pushes.at(-1).happened,
      evidenceRefs:[...new Set(pushes.map(h=>h.source))]});
    const guilt=done.findLast(h=>HAPPENINGS[h.happened]?.self?.remorse);
    const pressure=guilt===undefined?0:fade(HAPPENINGS[guilt.happened].self.remorse,Date.parse(at)-Date.parse(guilt.at),guiltFor);
    if(pressure>=FELT_AT_LEAST)urgeTriggers.push({family:"remorse",kind:"guilted",personRef,pressure:round(pressure),
      evidenceRefs:[guilt.source]});
  }
  const strongest=(key)=>(a,b)=>b[key]-a[key];
  return Object.freeze({provocation:provocation.sort(strongest("intensity")).slice(0,PEOPLE_FELT),
    urgeTriggers:urgeTriggers.sort(strongest("pressure")).slice(0,PEOPLE_FELT)});
}
