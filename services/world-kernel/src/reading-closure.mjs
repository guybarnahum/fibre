// Closure (ADR-0044; Guy, Dec 8: "the key for closure is the answering of a
// question; until it arrives we have some open question, and resolving it
// gives joy"). While reading, a Thread may come away burning to understand
// something about a work (cognition's, in its own words: never what will
// happen to someone, which it lives through the people, ADR-0043). Here
// World measures, for the regulation core, what those questions do to its
// Body: the pull of each work's open questions, toward going back to it,
// easing as missing eases while the work is set down; the joy of one lately
// answered, more when it worked the answer out itself; and, once a work is
// finished, the contentment that holds back missing it.
import { bodyLevel, DAY_MS, fade, heldFade, HOUR_MS, inheritedHalfLife } from "#core/src/body-level.mjs";
import { regardOfOther } from "./social-body.mjs";

// At most three held about a work; opening a fourth forgets the oldest.
export const HELD_QUESTIONS=3;
const TENSION=0.3;                 // a question's pull, more from a work it warms to
const HOLDS_DAYS=7,EASES_HALF_LIFE_DAYS=21;   // as missing eases (ADR-0038 B3, Dec 8)
const WORKED_OUT=1.5;              // worked out is sweeter than told
const UNDERSTOOD_HALF_LIFE_MS=8*HOUR_MS;
const CONTENTMENT_HALF_LIFE_DAYS=30;
const MOOD_WINDOW_DAYS=7;
const MAX_CLOSURE_MOOD=0.85;
const rounded=(value)=>Math.round(value*1e6)/1e6;

// How much a finished work still contents it, from 1 at the ending, halving every month.
export function contentmentOf({finishedAt,at}){
  return rounded(fade(1,Date.parse(at)-Date.parse(finishedAt),CONTENTMENT_HALF_LIFE_DAYS*DAY_MS));
}

// How much a question about a work pulls, by its warmth toward the work.
function tensionOf({experienceStore,threadId,workRef,at,attachmentLocus}){
  const {warmth}=regardOfOther({experienceStore,threadId,other:{kind:"work",workRef},at,attachmentLocus});
  return TENSION*(1+Math.max(0,warmth));
}

// The open questions' pull on each work (the three strongest) and the joy of
// answers come lately, from 0 to 1. Persistence is the closure locus's.
export function closureOf({experienceStore,threadId,at,closureLocus=null,attachmentLocus=null}){
  if(typeof experienceStore?.heldQuestions!=="function")return null;
  const persistence=closureLocus?.persistence??0;
  const byWork=new Map();
  for(const question of experienceStore.heldQuestions(threadId,{before:at}))
    byWork.set(question.workRef,[...(byWork.get(question.workRef)??[]),question]);
  const works=[...byWork].map(([workRef,held])=>{
    const last=experienceStore.readingContacts?.(threadId,workRef,{before:at}).at(-1)?.at??held.at(-1).openedAt;
    const apart=Math.max(0,(Date.parse(at)-Date.parse(last))/DAY_MS);
    const eases=heldFade(1,apart*DAY_MS,HOLDS_DAYS*DAY_MS,inheritedHalfLife(EASES_HALF_LIFE_DAYS*DAY_MS,persistence));
    return {workRef,pull:rounded(Math.min(1,held.length*tensionOf({experienceStore,threadId,workRef,at,attachmentLocus})*eases)),
      question:held.at(-1).question,evidenceRefs:held.map(item=>`question:${item.questionId}`)};
  }).filter(item=>item.pull>0).sort((a,b)=>b.pull-a.pull).slice(0,3);
  const answered=experienceStore.questionsAnswered(threadId,{since:new Date(Date.parse(at)-3*DAY_MS).toISOString(),until:at});
  const understood=answered.length===0?0:rounded(bodyLevel({at,bound:{saturate:1},
    halfLife:inheritedHalfLife(UNDERSTOOD_HALF_LIFE_MS,persistence),
    events:answered.map(item=>({at:item.at,size:tensionOf({experienceStore,threadId,workRef:item.workRef,at:item.at,attachmentLocus})
      *(item.how==="worked_out"?WORKED_OUT:1)}))}).level);
  return Object.freeze({works:Object.freeze(works),understood,
    evidenceRefs:Object.freeze(answered.map(item=>`question:${item.questionId}`).slice(-4))});
}

// Answered burning questions of the last week as positive doing moments for
// mood (ADR-0044, ADR-0038 B5; dry-run:mood-feeders): working an answer out
// lifts mood more than being told.
export function closureMoodMoments({experienceStore,threadId,at,attachmentLocus=null}){
  if(typeof experienceStore?.questionsAnswered!=="function")return [];
  const since=new Date(Date.parse(at)-MOOD_WINDOW_DAYS*DAY_MS).toISOString();
  const answered=experienceStore.questionsAnswered(threadId,{since,until:at});
  if(answered.length===0)return [];
  return Object.freeze(answered.map(item=>{
    const value=rounded(Math.min(MAX_CLOSURE_MOOD,
      tensionOf({experienceStore,threadId,workRef:item.workRef,at:item.at,attachmentLocus})
      *(item.how==="worked_out"?WORKED_OUT:1)));
    return Object.freeze({at:item.at,value});
  }).filter(item=>item.value>0));
}
