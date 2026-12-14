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
import { bodyLevel, DAY_MS, HOUR_MS, fade } from "#core/src/body-level.mjs";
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

// Those in stories still with this Thread at `at`, strongest first: who, in
// which work, what of them it feels (the family and its signed size) and its
// attitude toward them (warmth, as toward anyone it knows).
export function othersInMind({experienceStore,threadId,at,attachmentLocus=null,keeps=1,lately={}}){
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
      const closeToHome=lately.safety_threat??0;
      felt.push({...other,family:"safety_threat",size:round(HAPPENED.in_danger[1]*held),situation:"in_danger",open:true,
        ...(closeToHome>0?{closeToHome}:{}),evidenceRefs:[`sitting:${seen[danger].sittingId}`]});
    }
    if(fresh!==null){
      const [family,size]=HAPPENED[fresh.happened];
      const closeToHome=lately[family]??0;
      felt.push({...other,family,size:round(fade(size,Date.parse(at)-Date.parse(fresh.at),FRESH_HALF_LIFE_MS)),
        situation:fresh.happened,open:false,...(closeToHome>0?{closeToHome}:{}),evidenceRefs:[`sitting:${fresh.sittingId}`]});
    }
  }
  // Hearsay vicarious feelings (ADR-0043 row 3 / ADR-0045 §6.1): what was heard
  // lately about another entity, felt through the same family & genes.
  // Deduplicate by entity (strongest faded feeling wins) and never leak raw
  // opaque thread:thr_... IDs into felt Body words.
  if(typeof experienceStore?.heardEncounters==="function"){
    const heard=experienceStore.heardEncounters(threadId,{since:since(FRESH_FOR_MS),until:at,limit:24});
    const bestHeardByEntity=new Map();
    for(const item of heard){
      const entry=HAPPENED[item.happened];
      if(entry===undefined)continue;
      const regard=regardOfOther({experienceStore,threadId,other:item.entity,at,attachmentLocus});
      const attitude=regard.warmth!==0?regard.warmth:item.tone;
      if(attitude===0)continue;
      const [family,size]=entry;
      const closeToHome=lately[family]??0;
      const faded=round(fade(size,Date.parse(at)-Date.parse(item.at),FRESH_HALF_LIFE_MS));
      if(faded===0)continue;
      const candidate={
        otherRef:`heard:${item.entity}`,
        who:readableHeardEntity(item.entity),
        workRef:null,
        attitude,
        family,
        size:faded,
        situation:item.happened,
        open:false,
        ...(closeToHome>0?{closeToHome}:{}),
        evidenceRefs:[item.sourceRef],
      };
      const prior=bestHeardByEntity.get(item.entity);
      const score=(x)=>Math.abs(x.size*x.attitude)*(0.5+0.5*(x.closeToHome??0));
      if(prior===undefined||score(candidate)>score(prior))bestHeardByEntity.set(item.entity,candidate);
    }
    felt.push(...bestHeardByEntity.values());
  }
  const weight=(item)=>Math.abs(item.size*item.attitude)*(0.5+0.5*(item.closeToHome??0));
  return felt.filter(item=>item.size!==0)
    .sort((a,b)=>weight(b)-weight(a)).slice(0,OTHERS_FELT);
}

function readableHeardEntity(entity){
  const raw=String(entity??"").trim();
  if(raw.startsWith("figure:")||raw.startsWith("human:")){
    const label=raw.slice(raw.indexOf(":")+1).replace(/[_-]+/g," ").trim();
    if(label&&!/^(?:thr|hum|fig)_[0-9a-f]{12,}$/i.test(label))return label;
  }
  if(raw.startsWith("thread:")){
    const id=raw.slice("thread:".length).trim();
    if(id&&!/^thr_[0-9a-f]{12,}$/i.test(id))return id;
    return "someone you heard about";
  }
  return /^(?:thr|hum|fig|work)_[0-9a-f]{12,}$/i.test(raw)?"someone you heard about":raw;
}

// Vicarious moments from the last week that spill into mood (ADR-0043,
// ADR-0038 B5; dry-run:mood-feeders): what happened to someone followed in a
// story or heard of in hearsay, damped to half strength (eased toward 1 when
// close to home, or 0.75 when settling an open danger fate in relief or grief)
// and signed by attitude.
export function vicariousMoodMoments({experienceStore,threadId,at,attachmentLocus=null,lately={}}){
  const since=new Date(Date.parse(at)-MOOD_WINDOW_DAYS*DAY_MS).toISOString();
  const moments=[];
  if(typeof experienceStore?.storyPeopleRead==="function"){
    const rows=experienceStore.storyPeopleRead(threadId,{since,until:at})
      .slice().sort((a,b)=>Date.parse(a.at)-Date.parse(b.at));
    const inDanger=new Set();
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
      const close=lately[entry[0]]??0;
      const baseScale=closing?FATE_CLOSE_MOOD:VICARIOUS_MOOD;
      const scale=baseScale+(1-baseScale)*close;
      const value=round(entry[1]*regard.warmth*scale);
      if(value!==0)moments.push(Object.freeze({at:row.at,value}));
    }
  }
  if(typeof experienceStore?.heardEncounters==="function"){
    for(const item of experienceStore.heardEncounters(threadId,{since,until:at,limit:24})){
      const entry=HAPPENED[item.happened];
      if(entry===undefined)continue;
      const afterHeard=new Date(Date.parse(item.at)+1).toISOString();
      const regard=regardOfOther({experienceStore,threadId,other:item.entity,at:afterHeard,attachmentLocus});
      const attitude=regard.warmth!==0?regard.warmth:item.tone;
      if(attitude===0)continue;
      const close=lately[entry[0]]??0;
      const scale=VICARIOUS_MOOD+(1-VICARIOUS_MOOD)*close;
      const value=round(entry[1]*attitude*scale);
      if(value!==0)moments.push(Object.freeze({at:item.at,value}));
    }
  }
  return Object.freeze(moments.sort((a,b)=>a.at.localeCompare(b.at)));
}
const round=(value)=>Math.round(value*1e6)/1e6;
