// Role in Fibre: Live turn-by-turn social cognition (social.live-turn) with
// Body signal shaping, perceived-regard reading, and revocable consent.
import { relayExpressionIntoLiveEncounter } from "./live-encounter-expression.mjs";
import { promptRequest } from "./cognition-prompts.mjs";
import { RECORDED_READINGS } from "./engagement.mjs";
import { MOMENT_WORDS } from "#core/src/happening.mjs";
import { liveTurnSocialBody } from "./interoceptive-cognition.mjs";
import {
  assertId,
  assertPlainObject,
  canonicalJson,
  sha256,
} from "./persistence-common.mjs";

const LIVE_VERBOSE_KINDS=new Set(["interest","livelihood"]);
const LIVE_EVIDENCE_MAX_CHARS=260;
// Keep full meaning-bearing interest/livelihood prose in storage and consolidation,
// while trimming multi-paragraph blocks during live turns so Body and scene stay legible.
export function compactLiveSelfEvidence({kind,text}){
  const raw=String(text??"").trim();
  if(!LIVE_VERBOSE_KINDS.has(kind)||raw.length<=LIVE_EVIDENCE_MAX_CHARS)return {kind,text:raw};
  const slice=raw.slice(0,LIVE_EVIDENCE_MAX_CHARS);
  const stop=Math.max(slice.lastIndexOf(". "),slice.lastIndexOf("? "),slice.lastIndexOf("! "));
  if(stop>=Math.floor(LIVE_EVIDENCE_MAX_CHARS*0.45))return {kind,text:slice.slice(0,stop+1).trim()};
  const space=slice.lastIndexOf(" ");
  return {kind,text:`${(space>80?slice.slice(0,space):slice).trim()}…`};
}

function requestId(kind, input) {
  return `${kind}_${sha256(canonicalJson(input))}`;
}

function socialLiveInput({
  thread,
  situation,
  perspective,
  story,
  liveEncounter,
  opportunity,
  body=[],
  sameGround=null,
}){
  assertPlainObject("live social Thread",thread);
  assertId("live social Thread.threadId",thread.threadId);
  assertPlainObject("live social situation",situation);
  assertPlainObject("live social perspective",perspective);
  if(!Array.isArray(perspective.counterparts)||perspective.counterparts.length<1){
    throw new TypeError("live social perspective requires the people this Thread is with");
  }
  assertPlainObject("live social story",story);
  if(!Array.isArray(story.beats)||story.beats.length<1){
    throw new TypeError("live social story requires observable history");
  }
  if(!liveEncounter||typeof liveEncounter.heardSoFar!=="function"
    ||typeof liveEncounter.perceivedWorldEvents!=="function"){
    throw new TypeError("live social cognition requires Live Encounter state");
  }
  assertPlainObject("live social opportunity",opportunity);

  const spokenSoFar=story.beats.filter(beat=>beat.kind==="utterance").length;
  const liveBody=liveTurnSocialBody(body,{dull:Boolean(sameGround),spokenSoFar});

  // The Thread speaks from its own developed self and present, and perceives
  // the other person only as it can: observable appearance, a name it actually
  // knows, and what it noticed of them before.
  return Object.freeze({
    thread:{
      threadId:thread.threadId,
      name:thread.identity?.name??null,
      selfModel:thread.currentState?.selfModel??"",
    },
    developedSelfEvidence:(perspective.developedSelfEvidence??[])
      .map(compactLiveSelfEvidence),
    currentSituation:{
      since:situation.establishedAt??null,
      place:perspective.placeName??null,
      activity:situation.activity??null,
      outwardActivity:situation.outwardActivity??null,
      purpose:situation.reason??null,
      wakefulness:situation.wakefulness??null,
      // The book it has in hand here, if any (ADR-0035).
      ...(perspective.bookInHand?{bookInHand:perspective.bookInHand}:{}),
    },
    // Civic news this Thread actually heard lately (Slice N1, max 2 within 48 h).
    ...(Array.isArray(perspective.heardLately)&&perspective.heardLately.length>0
      ?{heardLately:structuredClone(perspective.heardLately)}:{}),
    // Its local day and time and public places it knows, with what is on
    // there this week (M1): where and when it could meet someone again.
    ...(perspective.whenAndWhere?{whenAndWhere:structuredClone(perspective.whenAndWhere)}:{}),
    counterparties:structuredClone(perspective.counterparts),
    story:structuredClone(story),
    liveInteraction:{
      // How long they have been talking, in turns spoken, so a person can
      // feel a conversation running its course.
      spokenSoFar,
      heardSoFar:liveEncounter.heardSoFar(thread.threadId),
      perceivedWorldEvents:liveEncounter.perceivedWorldEvents(thread.threadId),
      opportunity:structuredClone(opportunity),
      // How this Body feels the talk now, in words (ADR-0036; top pressure-first signals).
      ...(liveBody.length===0?{}:{body:liveBody}),
      // A fact, for this Thread's own judgment: whether this talk goes over
      // ground it has covered lately (S5b).
      ...(sameGround?{sameGround}:{}),
    },
  });
}

// One streamed call per speaking opportunity. Its text opens with a turn
// marker; speech streams live as soon as "SAY:" and the first words arrive.
// "INTRODUCE:" is speech in which the Thread chooses to tell its own name;
// World still admits only the part of the name actually spoken.
// "PROPOSE:" is speech proposing to meet again at a place and time; "AGREE:"
// is speech agreeing to the other's proposal. Both are ordinary speech.
// "PAUSE:" is a non-verbal moment in the talk (a smile, a laugh, a nod).
const TURN_MARKERS=Object.freeze([
  ["SAY:","speak"],
  ["INTRODUCE:","introduce"],
  ["PROPOSE:","propose"],
  ["AGREE:","agree"],
  ["ACT:","act"],
  ["PAUSE:","pause"],
  ["SILENT","silent"],
]);
const SILENCE=Object.freeze({decision:"silent"});
const SPEECH=new Set(["speak","introduce","propose","agree"]);
const MARKER_LENGTH=Math.max(...TURN_MARKERS.map(([marker])=>marker.length));

// Models sometimes dress the marker as markdown ("**SAY:** ..."); that styling
// is not part of the turn.
const MARKER_STYLE=/^[\s*_`#>]+/u;

// A turn may first say, in one word, what the talk just brought was to this
// Thread (S5b repair): new, some_new, nothing_new, or none before anything
// has been said; and then, in one more, how the other's last words or
// gesture treated it (ADR-0037 C3b). Both are its own private readings,
// never spoken; a reading in the older words is still understood. undefined
// while the opening could still become one.
const READINGS=Object.freeze([...RECORDED_READINGS,"none"]);
export const HEARD=Object.freeze(["credited","asked_advice","corrected","talked_over","gave_way",
  "held_ground","overlooked","ordinary","none"]);
// And in one more, how what was just said or done touched it (the world's
// moments, Dec 30): the species' words, or none, as most moments do not.
export const MOMENTS=Object.freeze([...MOMENT_WORDS,"none"]);
function splitReading(text){
  let opening=text.replace(MARKER_STYLE,"");
  const found=[];
  for(const words of [READINGS,HEARD,MOMENTS]){
    const word=/^([A-Za-z_]+)[\s|:,;.-]+/u.exec(opening);
    if(word!==null&&words.includes(word[1].toLowerCase())){
      found.push(word[1].toLowerCase());
      opening=opening.slice(word[0].length).replace(MARKER_STYLE,"");
      continue;
    }
    if(/^[A-Za-z_]*$/u.test(opening)&&words.some(item=>item.startsWith(opening.toLowerCase())))return undefined;
    found.push(null);
    if(found[0]===null)return {reading:null,heard:null,rest:text};
    break;
  }
  return {reading:found[0],heard:found[1]??null,moment:found[2]??null,rest:opening};
}

// undefined while the opening could still become a marker; null when it cannot.
function turnMarker(text){
  const split=splitReading(text);
  if(split===undefined)return undefined;
  const opening=split.rest.replace(MARKER_STYLE,"");
  const head=opening.slice(0,MARKER_LENGTH).toUpperCase();
  for(const [marker,decision] of TURN_MARKERS){
    if(head.startsWith(marker)){
      return {decision,reading:split.reading,heard:split.heard,moment:split.moment,rest:opening.slice(marker.length).replace(/^[*_`]+/u,"")};
    }
  }
  return TURN_MARKERS.some(([marker])=>marker.startsWith(head))?undefined:null;
}

function iterable(events){
  return {[Symbol.asyncIterator]:()=>events};
}

async function remainder(events){
  let text="";
  let provenance=null;
  for await(const event of iterable(events)){
    if(event?.type==="expression_delta")text+=event.text;
    if(event?.type==="expression_complete")provenance=event.provenance??null;
  }
  return {text,provenance};
}

// A turn that does not open recognizably is silence for this opportunity only:
// the conversation continues, and no words are logged.
function unclearTurn(text){
  console.warn(JSON.stringify({
    event:"live-social-turn-unclear",outcome:"silent",chars:text.length,
  }));
  return SILENCE;
}

// Aborting signal ends the turn: before it opens it is silence; once speaking,
// only the audible prefix survives. The caller decides when to abort.
export async function takeLiveSocialTurn({
  thread,
  situation,
  perspective,
  story,
  liveEncounter,
  opportunity,
  modelAdapter,
  feltBody=null,
  onReading=null,
  onHeard=null,
  onMoment=null,
  sameGround=null,
  signal=null,
}={}){
  const input=socialLiveInput({
    thread,
    situation,
    perspective,
    story,
    liveEncounter,
    opportunity,
    body:feltBody===null?[]:feltBody(story),
    sameGround:sameGround===null?null:await sameGround(story),
  });
  const events=modelAdapter.streamExpression({
    ...promptRequest("social.live-turn",{threadId:thread.threadId}),
    // Within one conversation the Thread, its present and the person it faces
    // stay the same across back-to-back turns; explicit caching reuses that
    // prefix across turns while only what has been said grows.
    cacheMode:"explicit",
    cacheThrough:"counterparties",
    input,
    clientRequestId:requestId("social-live-turn",input),
    signal,
  })[Symbol.asyncIterator]();

  let text="";
  let turn;
  for(;;){
    const {value,done}=await events.next();
    if(done||signal?.aborted)break;
    if(value?.type!=="expression_delta")continue;
    text+=value.text;
    turn=turnMarker(text);
    if(turn===undefined)continue;
    if(turn===null||!SPEECH.has(turn.decision)||turn.rest.trim()!=="")break;
  }
  if(signal?.aborted){
    await events.return?.();
    return SILENCE;
  }
  if(turn?.reading&&turn.reading!=="none")await onReading?.(turn.reading,story);
  if(turn?.heard&&turn.heard!=="none")onHeard?.(turn.heard);
  if(turn?.moment&&turn.moment!=="none")onMoment?.(turn.moment);
  if(!turn||SPEECH.has(turn.decision)&&turn.rest.trim()===""){
    await remainder(events);
    return unclearTurn(text);
  }
  if(turn.decision==="silent"){
    await remainder(events);
    return SILENCE;
  }
  if(turn.decision==="act"||turn.decision==="pause"){
    const rest=await remainder(events);
    const actionText=(turn.rest+rest.text).trim();
    if(actionText==="")return unclearTurn(text);
    return Object.freeze({decision:turn.decision,actionText,provenance:rest.provenance});
  }

  const expression=await relayExpressionIntoLiveEncounter({
    encounter:liveEncounter,
    actorId:thread.threadId,
    signal,
    open:async function*(){
      yield {type:"expression_delta",text:turn.rest.trimStart()};
      yield* iterable(events);
    },
  });
  if(expression.text==="")return SILENCE;
  return Object.freeze({decision:"speak",expression,introducesSelf:turn.decision==="introduce",
    ...(turn.decision==="propose"?{proposesMeeting:true}:{}),
    ...(turn.decision==="agree"?{agreesToMeet:true}:{})});
}
