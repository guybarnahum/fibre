// In their shoes (ADR-0043, row 1: books). While reading, a Thread says
// privately who it followed in the pages, what just happened to them in the
// words World uses for its own life, and how their doings struck it. Here
// World measures what of that is still with it now, for the regulation core
// to feel through the reader's own genes, as if it were its own, damped and
// signed by its attitude toward them (G, Dec 8–9: "we need the Threads to
// relate socially and emotionally to others, putting themselves in their
// shoes"; one way of feeling toward others across channels).
//
// Two things reach the Body: what just happened to someone (fresh, fading
// over hours), and the open fate of someone it left in danger, held as
// missing is held (a week, then easing toward a floor its bond with them
// sets: someone read of has only the one door reading opens, so it eases to
// almost nothing; npm run dry-run:their-shoes). A later reading of them safe,
// or of their loss or failure, settles it.
import { bodyLevel, DAY_MS, HOUR_MS, fade } from "#core/src/body-level.mjs";
import { HAPPENINGS, vividness } from "#core/src/happening.mjs";
import { READING_DOORS, bondOf, missingKept, regardOfOther } from "./social-body.mjs";
import { happeningsOf, otherOf, otherRefOf } from "./happenings.mjs";

// What happened to someone, the urge family its own life would feel it
// through, and how much, signed: good or bad for them (core/src/happening.mjs).
// The words only a meeting reads (P5a: alone, harmed, threatened, held
// close) are felt as any other.
const feltAs=(happened)=>{
  const item=HAPPENINGS[happened];
  return item?.other&&!item.otherProposed?item.other:undefined;
};

const FRESH_FOR_MS=24*HOUR_MS;
const FRESH_HALF_LIFE_MS=3*HOUR_MS;
const REMEMBERED_DAYS=180;
const MOOD_WINDOW_DAYS=7;
const CLOSE_WINDOW_DAYS=14;
const CLOSE_HALF_LIFE_MS=3*DAY_MS;
const VICARIOUS_MOOD=0.5;
const FATE_CLOSE_MOOD=0.75;
export const OTHERS_FELT=4;
const unsettled=(happened)=>happened==="in_danger"||happened==="nothing_much";
const closesDanger=(happened)=>happened==="safe_again"||happened==="lost_someone"||happened==="failed";

// Close to home (ADR-0043 row 4 / ADR-0045 §6.2; dry-run:encounters): what
// this Thread has lately lived itself in each vicarious family, fading with a
// 3-day half-life (0..1). Eases vicarious damping smoothly from 1/2 toward 1
// in the regulation core without ever exceeding first-person intensity.
export function latelyLivedByFamily({experienceStore=null,threadId=null,at,self=null,bonds=[],trust=[]}){
  const standingEvents=(self?.felt??[]).filter(item=>item.at<=at)
    .map(item=>({at:item.at,size:Math.abs(item.value)}));
  const standing=standingEvents.length===0?0
    :round(Math.min(1,bodyLevel({at,halfLife:CLOSE_HALF_LIFE_MS,events:standingEvents}).deviation));
  const attachment=round(Math.min(1,(bonds??[]).reduce((max,item)=>
    Math.max(max,item.longing??0,item.joy??0),0)));
  // Danger it has not lived: a hurt from someone is the trust family's, not
  // safety's; real World hazards are deferred (ADR-0043), so nothing yet.
  const safety=0;
  let mastery=0;
  if(threadId&&typeof experienceStore?.listLearning==="function"){
    const since=new Date(Date.parse(at)-CLOSE_WINDOW_DAYS*DAY_MS).toISOString();
    const learning=(experienceStore.listLearning(threadId,{since,until:at})??[])
      .filter(item=>item.learning==="depth"||item.learning==="discovery")
      .map(item=>({at:item.at,size:item.learning==="depth"?0.45:0.25}));
    if(learning.length>0)mastery=round(Math.min(1,bodyLevel({at,halfLife:CLOSE_HALF_LIFE_MS,events:learning}).deviation));
  }
  return Object.freeze({standing,attachment_proximity:attachment,safety_threat:safety,mastery_itch:mastery});
}

// Those still with this Thread at `at`, strongest first, whatever the channel
// it came to know them by (ADR-0052: a story read, someone heard of): who,
// what of them it feels (the family and its signed size) and its attitude
// toward them (warmth, as toward anyone it knows; for someone only heard of
// and not yet warmed to, the tone it was told with).
export function othersInMind({experienceStore,threadId,at,attachmentLocus=null,keeps=1,lately={}}){
  if(typeof experienceStore?.storyPeopleRead!=="function")return [];
  const since=(ms)=>new Date(Date.parse(at)-ms).toISOString();
  // Whoever it met with today, and whoever was in danger in the months before.
  const happenings=[...happeningsOf({experienceStore,threadId,since:since(REMEMBERED_DAYS*DAY_MS),until:at,endangered:true}),
    ...happeningsOf({experienceStore,threadId,since:since(FRESH_FOR_MS),until:at})];
  const bySubject=new Map();
  for(const h of happenings.sort((a,b)=>Date.parse(a.at)-Date.parse(b.at))){
    const seen=bySubject.get(h.subject)??[];
    if(!seen.some(item=>item.source===h.source))bySubject.set(h.subject,[...seen,h]);
  }
  const felt=[];
  for(const seen of bySubject.values()){
    const last=seen.at(-1);
    const danger=seen.findLastIndex(h=>h.happened==="in_danger");
    const open=danger>=0&&seen.slice(danger+1).every(h=>unsettled(h.happened));
    const fresh=Date.parse(at)-Date.parse(last.at)<=FRESH_FOR_MS&&!unsettled(last.happened)?last:null;
    if(!open&&fresh===null)continue;
    const regard=regardOfOther({experienceStore,threadId,other:otherOf(last),at,attachmentLocus});
    const attitude=regard.warmth!==0?regard.warmth:(last.tone??0);
    if(attitude===0)continue;
    // Met in the flesh, or told of by the one met, felt as vividly as its
    // channel (ADR-0052); with the doer, when someone did it.
    const met=last.live?{vividness:vividness(last.channel),...(last.by?{doerRef:last.by}:{})}:{};
    const other={otherRef:otherRefOf(last),who:last.subjectName,workRef:last.workRef??null,attitude,...met};
    if(open){
      const held=missingKept({bond:bondOf({regard,doors:READING_DOORS}),apart:(Date.parse(at)-Date.parse(last.at))/DAY_MS,
        persistence:attachmentLocus?.persistence??0,keeps});
      const closeToHome=lately.safety_threat??0;
      felt.push({...other,family:"safety_threat",size:round(feltAs("in_danger")[1]*held),situation:"in_danger",open:true,
        ...(closeToHome>0?{closeToHome}:{}),evidenceRefs:[seen[danger].source]});
    }
    if(fresh!==null&&feltAs(fresh.happened)){
      const [family,size]=feltAs(fresh.happened);
      const closeToHome=lately[family]??0;
      felt.push({...other,family,size:round(fade(size,Date.parse(at)-Date.parse(fresh.at),FRESH_HALF_LIFE_MS)),
        situation:fresh.happened,open:false,...(closeToHome>0?{closeToHome}:{}),evidenceRefs:[fresh.source]});
    }
  }
  const weight=(item)=>Math.abs(item.size*item.attitude)*(0.5+0.5*(item.closeToHome??0));
  return felt.filter(item=>item.size!==0)
    .sort((a,b)=>weight(b)-weight(a)).slice(0,OTHERS_FELT);
}

// Vicarious moments from the last week that spill into mood (ADR-0043,
// ADR-0038 B5; dry-run:mood-feeders): what happened to someone, read of or
// heard of alike, damped to half strength (eased toward 1 when close to
// home, or 0.75 when settling an open danger fate in relief or grief) and
// signed by attitude.
export function vicariousMoodMoments({experienceStore,threadId,at,attachmentLocus=null,lately={}}){
  const since=new Date(Date.parse(at)-MOOD_WINDOW_DAYS*DAY_MS).toISOString();
  const moments=[];
  const inDanger=new Set();
  for(const h of happeningsOf({experienceStore,threadId,since,until:at})){
    const entry=feltAs(h.happened);
    if(entry===undefined)continue;
    const after=new Date(Date.parse(h.at)+1).toISOString();
    const regard=regardOfOther({experienceStore,threadId,other:otherOf(h),at:after,attachmentLocus});
    const attitude=regard.warmth!==0?regard.warmth:(h.tone??0);
    if(attitude===0)continue;
    const closing=inDanger.has(h.subject)&&closesDanger(h.happened);
    if(h.happened==="in_danger")inDanger.add(h.subject);
    else if(closing)inDanger.delete(h.subject);
    const close=lately[entry[0]]??0;
    const baseScale=closing?FATE_CLOSE_MOOD:VICARIOUS_MOOD;
    const scale=baseScale+(1-baseScale)*close;
    const value=round(entry[1]*attitude*scale);
    if(value!==0)moments.push(Object.freeze({at:h.at,value}));
  }
  return Object.freeze(moments.sort((a,b)=>a.at.localeCompare(b.at)));
}
const round=(value)=>(Math.round(value*1e6)/1e6)||0;
