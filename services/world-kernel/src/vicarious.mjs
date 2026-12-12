// In their shoes (ADR-0043, row 1: books). While reading, a Thread says
// privately who it followed in the pages, what just happened to them in the
// words World uses for its own life, and how their doings struck it. Here
// World measures what of that is still with it now, for the regulation core
// to feel through the reader's own genes, as if it were its own, damped and
// signed by its attitude toward them (Guy, Dec 8–9: "we need the Threads to
// relate socially and emotionally to others, putting themselves in their
// shoes"; one way of feeling toward others across channels).
//
// Two things reach the Body: what just happened to someone (fresh, fading
// over hours), and the open fate of someone it left in danger, held as
// missing is held (a week, then easing toward a floor its bond with them
// sets: someone read of has only the one door reading opens, so it eases to
// almost nothing; npm run dry-run:their-shoes). A later reading of them safe,
// or of their loss or failure, settles it.
import { DAY_MS, HOUR_MS, fade } from "#core/src/body-level.mjs";
import { READING_DOORS, bondOf, missingKept, regardOfOther } from "./social-body.mjs";

// What happened to someone, the urge family its own life would feel it
// through, and how much, signed: good or bad for them.
export const HAPPENED=Object.freeze({
  credited:Object.freeze(["standing",0.5]),asked_advice:Object.freeze(["standing",0.4]),
  corrected:Object.freeze(["standing",-0.4]),overlooked:Object.freeze(["standing",-0.4]),
  humiliated_publicly:Object.freeze(["standing",-0.8]),left_out:Object.freeze(["standing",-0.6]),
  lost_someone:Object.freeze(["attachment_proximity",-0.8]),parted_from_loved:Object.freeze(["attachment_proximity",-0.5]),
  reunited_with_loved:Object.freeze(["attachment_proximity",0.6]),
  in_danger:Object.freeze(["safety_threat",-0.7]),safe_again:Object.freeze(["safety_threat",0.7]),
  achieved:Object.freeze(["mastery_itch",0.5]),failed:Object.freeze(["mastery_itch",-0.5]),
});
export const HAPPENED_WORDS=Object.freeze([...Object.keys(HAPPENED),"nothing_much"]);
export const STRUCK_WORDS=Object.freeze(["admire","ordinary","dislike"]);

const FRESH_FOR_MS=24*HOUR_MS;
const FRESH_HALF_LIFE_MS=3*HOUR_MS;
const REMEMBERED_DAYS=180;
const MOOD_WINDOW_DAYS=7;
const VICARIOUS_MOOD=0.5;
const FATE_CLOSE_MOOD=0.75;
export const OTHERS_FELT=4;
const unsettled=(happened)=>happened==="in_danger"||happened==="nothing_much";
const closesDanger=(happened)=>happened==="safe_again"||happened==="lost_someone"||happened==="failed";

// Those in stories still with this Thread at `at`, strongest first: who, in
// which work, what of them it feels (the family and its signed size) and its
// attitude toward them (warmth, as toward anyone it knows).
export function othersInMind({experienceStore,threadId,at,attachmentLocus=null,keeps=1}){
  if(typeof experienceStore?.storyPeopleRead!=="function")return [];
  const since=(ms)=>new Date(Date.parse(at)-ms).toISOString();
  // Whoever it read of today, and whoever it read of in danger in the months before.
  const rows=[...experienceStore.storyPeopleRead(threadId,{since:since(REMEMBERED_DAYS*DAY_MS),until:at,endangered:true}),
    ...experienceStore.storyPeopleRead(threadId,{since:since(FRESH_FOR_MS),until:at})];
  const byWho=new Map();
  for(const row of rows.sort((a,b)=>Date.parse(a.at)-Date.parse(b.at))){
    const key=`${row.workRef}\u0000${row.whoKey}`,seen=byWho.get(key)??[];
    if(!seen.some(item=>item.sittingId===row.sittingId))byWho.set(key,[...seen,row]);
  }
  const felt=[];
  for(const seen of byWho.values()){
    const last=seen.at(-1);
    const danger=seen.findLastIndex(row=>row.happened==="in_danger");
    const open=danger>=0&&seen.slice(danger+1).every(row=>unsettled(row.happened));
    const fresh=Date.parse(at)-Date.parse(last.at)<=FRESH_FOR_MS&&!unsettled(last.happened)?last:null;
    if(!open&&fresh===null)continue;
    const regard=regardOfOther({experienceStore,threadId,other:{kind:"story",workRef:last.workRef,who:last.who},at,attachmentLocus});
    if(regard.warmth===0)continue;
    const other={otherRef:`story:${last.workRef}:${last.whoKey}`,who:last.who,workRef:last.workRef,attitude:regard.warmth};
    if(open){
      const held=missingKept({bond:bondOf({regard,doors:READING_DOORS}),apart:(Date.parse(at)-Date.parse(last.at))/DAY_MS,
        persistence:attachmentLocus?.persistence??0,keeps});
      felt.push({...other,family:"safety_threat",size:round(HAPPENED.in_danger[1]*held),situation:"in_danger",open:true,
        evidenceRefs:[`sitting:${seen[danger].sittingId}`]});
    }
    if(fresh!==null){
      const [family,size]=HAPPENED[fresh.happened];
      felt.push({...other,family,size:round(fade(size,Date.parse(at)-Date.parse(fresh.at),FRESH_HALF_LIFE_MS)),
        situation:fresh.happened,open:false,evidenceRefs:[`sitting:${fresh.sittingId}`]});
    }
  }
  return felt.filter(item=>item.size!==0)
    .sort((a,b)=>Math.abs(b.size*b.attitude)-Math.abs(a.size*a.attitude)).slice(0,OTHERS_FELT);
}

// Vicarious moments from the last week that spill into mood (ADR-0043,
// ADR-0038 B5; dry-run:mood-feeders): what happened to someone followed in a
// story, damped to half strength (or 0.75 when settling an open danger fate in
// relief or grief) and signed by the reader's attitude toward them.
export function vicariousMoodMoments({experienceStore,threadId,at,attachmentLocus=null}){
  if(typeof experienceStore?.storyPeopleRead!=="function")return [];
  const since=new Date(Date.parse(at)-MOOD_WINDOW_DAYS*DAY_MS).toISOString();
  const rows=experienceStore.storyPeopleRead(threadId,{since,until:at})
    .slice().sort((a,b)=>Date.parse(a.at)-Date.parse(b.at));
  if(rows.length===0)return [];
  const inDanger=new Set();
  const moments=[];
  for(const row of rows){
    const key=`${row.workRef}\u0000${row.whoKey}`;
    const entry=HAPPENED[row.happened];
    if(entry===undefined)continue;
    const afterRead=new Date(Date.parse(row.at)+1).toISOString();
    const regard=regardOfOther({experienceStore,threadId,other:{kind:"story",workRef:row.workRef,who:row.who},at:afterRead,attachmentLocus});
    if(regard.warmth===0)continue;
    const closing=inDanger.has(key)&&closesDanger(row.happened);
    if(row.happened==="in_danger")inDanger.add(key);
    else if(closing)inDanger.delete(key);
    const value=round(entry[1]*regard.warmth*(closing?FATE_CLOSE_MOOD:VICARIOUS_MOOD));
    if(value!==0)moments.push(Object.freeze({at:row.at,value}));
  }
  return Object.freeze(moments);
}
const round=(value)=>Math.round(value*1e6)/1e6;
