// Role in Fibre: Evaluates what a Thread notices in an Encounter Story,
// projecting unified recognition (ADR-0045) without leaking unseen facts.
import { situationInMind } from "./situation-in-mind.mjs";
import { memoryInMind } from "./memory-in-mind.mjs";
import { promptRequest } from "./cognition-prompts.mjs";
import { stableSemanticStatesForPrompt } from "./semantic-state.mjs";
import { queueThreadExperienceConsolidation } from "./lived-experience-consolidation-queue.mjs";
import { recognitionOf } from "./encounters.mjs";
import { ENGAGEMENT_READINGS } from "./engagement.mjs";
import { threadExperienceId } from "./lived-experience-story-normalization.mjs";
import { HAPPENINGS, HAPPENING_WORDS, MOMENT_WORDS } from "#core/src/happening.mjs";
import { feltLedgerRows } from "#core/src/development.mjs";
import { feltIntensity as feltIntensityOf, moodMoved } from "#core/src/felt-intensity.mjs";
import { livedRegulationForLivedHistory } from "./lived-now-regulation.mjs";
import { feltSocialBody } from "./interoceptive-cognition.mjs";
import { recordMoment } from "./happenings.mjs";
import { interestText } from "./thread-interests.mjs";
const INTERESTS_IN_MIND=4;
import {
  assertExactKeys,
  assertId,
  assertNonEmpty,
  assertPlainObject,
  canonicalJson,
  sha256,
} from "./persistence-common.mjs";

const MAX_MEMORIES = 6;
// What one of the World's people in a noticed occasion did to this Thread,
// or it to them, as it read it itself (P2b "felt"): the regard words only.
// The World writes no feeling; the Thread's own reading goes to its regard,
// and its genes decide how that lands.
export const REGARD_WORDS = Object.freeze(HAPPENING_WORDS.filter((word) => HAPPENINGS[word]?.self?.lift !== undefined));
const FELT_MAX = 2;
// What the occasion did to this Thread itself, if anything, as it read it:
// the words that threaten it first-hand (exploration-and-caution E2).
export const SAFETY_WORDS = Object.freeze(HAPPENING_WORDS.filter((word) => HAPPENINGS[word]?.self?.safety > 0));
const SAFETY_SCHEMA = Object.freeze({ anyOf: [{ type: "null" }, { type: "object", additionalProperties: false,
  required: ["happened", "by", "account"], properties: { happened: { type: "string", enum: [...SAFETY_WORDS] },
    by: { type: "string" }, account: { type: "string", minLength: 1, maxLength: 300 } } }] });

function requestId(input) {
  return `encounter-attention_${sha256(canonicalJson(input))}`;
}

function boundedMemories(memories) {
  return [...(memories ?? [])]
    .sort((left, right) => Date.parse(right.asOf) - Date.parse(left.asOf))
    .slice(0, MAX_MEMORIES)
    .map((memory) => ({
      memoryId:memory.memoryId,
      ...memoryInMind(memory),
      salience:memory.salience,
      asOf:memory.asOf,
    }));
}

export async function appraiseEncounterAttention({
  thread,
  situation,
  encounterStory,
  semanticStates = [],
  memories = [],
  body = [],
  selfRole=null,
  venueName=null,
  knownAs=()=>null,
  peopleInIt=[],
  interests=[],
  modelAdapter,
}) {
  assertPlainObject("attention Thread", thread);
  assertId("attention Thread.threadId", thread.threadId);
  assertPlainObject("attention situation", situation);
  assertPlainObject("attention Encounter Story", encounterStory);
  assertId("attention Encounter Story.encounterId", encounterStory.encounterId);
  if(![null,"arriver","witness"].includes(selfRole))
    throw new TypeError("attention selfRole is invalid");

  const input = {
    thread:{
      threadId:thread.threadId,
      name:thread.identity?.name ?? null,
      selfDescription:thread.identity?.selfDescription ?? "",
      selfModel:thread.currentState?.selfModel ?? "",
      unresolvedIntentions:[...(thread.currentState?.unresolvedIntentions ?? [])],
    },
    // Stable self (identity, memories, interests) first so successive appraisals
    // across a stay share a single cacheable prefix; faster-moving semantic
    // states, scene, body, and the event follow.
    autobiographicalMemories:boundedMemories(memories),
    // What it cares about: its own subjects and questions (B, Dec 31), so what
    // touches it is read with its own life in view.
    ...(interests.length===0?{}:{interests:interests.slice(0,INTERESTS_IN_MIND).map(interestText)}),
    semanticStates:stableSemanticStatesForPrompt(semanticStates),
    currentSituation:situationInMind(situation,{placeName:venueName}),
    ...(Array.isArray(body) && body.length > 0 ? { body:[...body] } : {}),
    encounterStory:{
      occurredAt:encounterStory.occurredAt,
      story:{
        ...structuredClone(encounterStory.story),
        // Observer-relative cognition only; never alter World Story evidence.
        beats:encounterStory.story.beats.map(beat=>{
          const self=beat.actorThreadId===thread.threadId;
          const known=self||!beat.actorThreadId?null:knownAs(beat.actorThreadId);
          // Who an occurrence featured is World bookkeeping, never shown as ids.
          const {featuring:_featuring,...shown}=structuredClone(beat);
          return {
            ...shown,self,...(known?{knownAs:known}:{}),
            ...(self&&selfRole==="arriver"&&beat.kind==="action"
              ?{text:venueName?`You arrive at ${venueName}.`:"You arrive here."}
              :self&&selfRole==="witness"&&beat.kind==="occurrence"
                ?{text:situation.outwardActivity
                  ?`You are ${situation.outwardActivity} nearby.`:"You are nearby."}
                :{}),
          };
        }),
      },
    },
    ...(peopleInIt.length>0?{peopleInIt:peopleInIt.map(({key,as})=>({key,as}))}:{}),
  };
  const felt=peopleInIt.length>0;

  const invocation = await modelAdapter.invoke({
    ...promptRequest("encounter.attention",{threadId:thread.threadId}),
    // Appraisals across a stay burst within minutes share identity, memories,
    // and interests; explicit caching reuses that prefix without waiting for
    // the short developer+schema header to exceed the implicit threshold.
    cacheMode:"explicit",
    cacheThrough:interests.length>0?"interests":"autobiographicalMemories",
    input,
    responseSchema:{
      type:"object",
      additionalProperties:false,
      required:["outcome","experienceText","passedReason","safety","newToMe","moment",...(felt?["happenings"]:[])],
      properties:{
        outcome:{ type:"string", enum:["noticed","not_noticed"] },
        experienceText:{ anyOf:[{ type:"string", minLength:1, maxLength:1200 },{ type:"null" }] },
        passedReason:{ anyOf:[{type:"string",minLength:1,maxLength:300},{type:"null"}] },
        safety:SAFETY_SCHEMA,
        newToMe:{ anyOf:[{ type:"string", enum:[...ENGAGEMENT_READINGS] },{ type:"null" }] },
        moment:{ anyOf:[{ type:"string", enum:[...MOMENT_WORDS] },{ type:"null" }] },
        ...(felt?{happenings:{type:"array",maxItems:FELT_MAX,items:{type:"object",additionalProperties:false,
          required:["key","happened","by","account"],properties:{
            key:{type:"string",enum:peopleInIt.map(person=>person.key)},
            happened:{type:"string",enum:[...REGARD_WORDS]},
            by:{type:"string",enum:["me","them"]},
            account:{type:"string",minLength:1,maxLength:300}}}}}:{}),
      },
    },
    clientRequestId:requestId(input),
  });

  assertPlainObject("attention output", invocation.output);
  assertExactKeys("attention output", invocation.output, ["outcome","experienceText","passedReason","happenings","safety","newToMe","moment"]);
  if (!["noticed","not_noticed"].includes(invocation.output.outcome)) {
    throw new TypeError("attention outcome is invalid");
  }
  if (invocation.output.outcome === "noticed") {
    assertNonEmpty("attention experienceText", invocation.output.experienceText);
    if(invocation.output.passedReason!==null)
      throw new TypeError("noticed cannot carry a passed reason");
  } else {
    if(invocation.output.experienceText!==null)
      throw new TypeError("not_noticed cannot carry experience text");
    assertNonEmpty("attention passedReason",invocation.output.passedReason);
    if(invocation.output.passedReason.length>300)
      throw new TypeError("attention passedReason exceeds 300 characters");
  }

  const byKey=new Map(peopleInIt.map(person=>[person.key,person.entityRef]));
  const raw=invocation.output.outcome==="noticed"&&felt?invocation.output.happenings??[]:[];
  if(!Array.isArray(raw)||raw.length>FELT_MAX)throw new TypeError("attention happenings are invalid");
  const happenings=raw.map(item=>{
    assertPlainObject("attention happening",item);
    if(!byKey.has(item.key)||!REGARD_WORDS.includes(item.happened)||!["me","them"].includes(item.by))
      throw new TypeError("attention happening is invalid");
    assertNonEmpty("attention happening account",item.account);
    return Object.freeze({entityRef:byKey.get(item.key),happened:item.happened,by:item.by,account:item.account.trim().slice(0,300)});
  });
  // By whom: one of peopleInIt by key, or none (the world itself).
  const rawSafety=invocation.output.outcome==="noticed"?invocation.output.safety??null:null;
  if(rawSafety!==null&&(!SAFETY_WORDS.includes(rawSafety.happened)||(rawSafety.by!=="none"&&!byKey.has(rawSafety.by))))
    throw new TypeError("attention safety is invalid");
  if(rawSafety!==null)assertNonEmpty("attention safety account",rawSafety.account);
  const safety=rawSafety===null?null:Object.freeze({happened:rawSafety.happened,byRef:rawSafety.by==="none"?null:byKey.get(rawSafety.by),
    account:rawSafety.account.trim().slice(0,300)});
  // How new the occasion was to it, as it read it (E4): a known place can
  // bring something new; kept for its hunger for the new and its weariness.
  const rawNew=invocation.output.outcome==="noticed"?invocation.output.newToMe??null:null;
  if(rawNew!==null&&!ENGAGEMENT_READINGS.includes(rawNew))throw new TypeError("attention newToMe is invalid");
  // How the moment itself touched it, in its own reading (the world's
  // moments, Dec 30); most moments touch it in none of these ways.
  const moment=invocation.output.outcome==="noticed"?invocation.output.moment??null:null;
  if(moment!==null&&!MOMENT_WORDS.includes(moment))throw new TypeError("attention moment is invalid");
  return Object.freeze({
    outcome:invocation.output.outcome,
    newToMe:rawNew,
    moment,
    experienceText:invocation.output.experienceText,
    passedReason:invocation.output.passedReason,
    happenings:Object.freeze(happenings),
    safety,
    cognition:Object.freeze({
      provider:invocation.provenance.provider,
      modelId:invocation.provenance.modelId,
      providerRequestId:invocation.provenance.providerRequestId ?? null,
    }),
  });
}

// Whom an observer recognizes in a Story is the World's record of a meeting,
// an introduction or a life relation (ADR-0029, unified via ADR-0045
// `recognitionOf`); the objective Story names no one.
export function recognitionFor({thread,worldReader,situatedLifeStore=null,experienceStore,at}){
  if(!worldReader)return ()=>null;
  return threadId=>recognitionOf({
    threadId:thread.threadId,
    entity:{kind:"thread",threadId},
    at,
    worldReader,
    situatedLifeStore,
    experienceStore,
  }).knownAs;
}

const laterOf=(a,b)=>typeof b==="string"&&Date.parse(b)>Date.parse(a)?b:a;

// One thing the world did to this Thread itself, as its own live happening
// (subject self, by whom or none); the safety percept reads these.
export function recordOwnHurt({experienceStore,threadId,hurt,at,sourceRef,evidenceRef}){
  if(typeof experienceStore?.recordLiveHappenings!=="function")return [];
  return experienceStore.recordLiveHappenings({threadId,party:hurt.byRef??"world",at,sourceRef,evidenceRefs:[evidenceRef],
    happenings:[{happeningId:`hurt_${sha256(canonicalJson({threadId,sourceRef,happened:hurt.happened})).slice(0,32)}`,
      channel:hurt.byRef===null?"witnessed":"met",subject:"self",subjectName:null,happened:hurt.happened,
      byRef:hurt.byRef,viaRef:null,account:hurt.account,whoKey:null}]});
}

/** Admit one observer's attention to an already-admitted objective World story. */
export async function admitEncounterAttention({
  thread,
  situation,
  encounterStory,
  semanticStates=[],
  memories=[],
  body=[],
  feltIntensity=null,
  experienceStore,
  modelAdapter,
  onExperienceQueued=null,
  selfRole=null,
  venueName=null,
  worldReader=null,
  situatedLifeStore=null,
  peopleInIt=[],
  livedNowStore=null,
  memoryStore=null,
}){
  let attention=experienceStore.getThreadEncounterAttention(
    thread.threadId,encounterStory.encounterId,
  );
  if(attention===null){
    // Its own Body, when the World can read it here: how it comes to the
    // occasion colours what it makes of it, and how the occasion moved it is
    // kept for its development, as every lived moment is (One Body; E3).
    const bodyAt=livedNowStore===null||typeof livedNowStore.listRecentSituations!=="function"?null
      :(asOf)=>livedRegulationForLivedHistory({thread,livedNowStore,currentSituation:situation,experienceStore,memoryStore,asOf});
    const concerned=new Set([...peopleInIt.map(person=>person.entityRef),
      ...(situation.location?.placeRef?[situation.location.placeRef]:[])]);
    const before=bodyAt===null?null:bodyAt(laterOf(encounterStory.occurredAt,situation.establishedAt));
    if(before!==null&&body.length===0)body=feltSocialBody(before);
    if(before!==null&&feltIntensity===null)feltIntensity=feltIntensityOf(before,{concerned});
    const appraisal=await appraiseEncounterAttention({
      thread,situation,encounterStory,semanticStates,memories,body,modelAdapter,selfRole,venueName,
      knownAs:recognitionFor({thread,worldReader,situatedLifeStore,experienceStore,
        at:encounterStory.occurredAt}),
      peopleInIt,interests:experienceStore.listCurrentInterests?.(thread.threadId)??[],
    });
    const noticed=appraisal.outcome==="noticed";
    // The experience this occasion becomes, known before it is kept, so what
    // the occasion did is in the Body before its weight is stamped.
    const experienceRef=noticed?threadExperienceId({threadId:thread.threadId,encounterRef:encounterStory.encounterId})
      :encounterStory.encounterId;
    // What the occasion did to it itself (E2): kept as its own live happening,
    // which its safety percept reads.
    if(noticed&&appraisal.safety!==null)recordOwnHurt({experienceStore,threadId:thread.threadId,hurt:appraisal.safety,
      at:encounterStory.occurredAt,sourceRef:encounterStory.encounterId,evidenceRef:experienceRef});
    // How it read what one of the World's people showed it, in its own regard.
    for(const [index,item] of appraisal.happenings.entries()){
      experienceStore.recordPerceivedRegard?.({
        regardId:`regard_${sha256(canonicalJson({threadId:thread.threadId,encounter:encounterStory.encounterId,index})).slice(0,40)}`,
        threadId:thread.threadId,personThreadId:item.entityRef,act:item.happened,
        actorThreadId:item.by==="me"?thread.threadId:item.entityRef,account:item.account,
        evidenceRefs:[experienceRef],
        sourceRef:encounterStory.encounterId,asOf:encounterStory.occurredAt,
      });
    }
    // How new it was, in its own reading: people featured make it a meeting
    // with the new, otherwise the place's own.
    if(noticed&&appraisal.newToMe!==null)experienceStore.recordEngagementReading?.({threadId:thread.threadId,reading:appraisal.newToMe,
      sourceKind:peopleInIt.length>0?"occasion_with_people":"occasion",sourceRef:experienceRef,at:encounterStory.occurredAt});
    // Only an occasion that did something to it, or brought it something
    // new, moves the Body past where it already was; a quiet one is read once
    // (Gemini's audit, Dec 29).
    // How the moment itself touched it: kept as its own happening, which its
    // mood takes (the world's moments move the Body, Dec 30).
    if(noticed&&appraisal.moment!==null)recordMoment({experienceStore,threadId:thread.threadId,moment:appraisal.moment,
      channel:peopleInIt.length>0?"met":"witnessed",at:encounterStory.occurredAt,sourceRef:encounterStory.encounterId,evidenceRef:experienceRef,
      account:appraisal.experienceText});
    const moved=noticed&&(appraisal.safety!==null||appraisal.happenings.length>0||appraisal.newToMe==="new"||appraisal.moment!==null);
    const after=bodyAt===null||!moved?null
      :bodyAt(new Date(Date.parse(laterOf(encounterStory.occurredAt,situation.establishedAt))+1).toISOString());
    if(after!==null)feltIntensity=Math.max(feltIntensity??0,feltIntensityOf(after,{concerned}),moodMoved(before,after));
    attention=experienceStore.recordThreadEncounterAttention({
      threadId:thread.threadId,
      encounterRef:encounterStory.encounterId,
      situationId:situation.situationId,
      occurredAt:encounterStory.occurredAt,
      outcome:appraisal.outcome,
      experienceText:appraisal.experienceText,
      passedReason:appraisal.passedReason,
      ...(noticed&&feltIntensity!==null?{feltIntensity}:{}),
    });
    const rows=after===null?[]:feltLedgerRows(after,{at:encounterStory.occurredAt,channel:"lived",
      sourceRef:attention.experience?.experienceId??experienceRef,concerned,before});
    if(rows.length>0)experienceStore.appendFeltLedgerRows?.(thread.threadId,rows,{recordedAt:encounterStory.occurredAt});
  }
  if(attention.outcome==="noticed"){
    await queueThreadExperienceConsolidation({
      experienceStore,
      experienceRecord:attention.experience,
      queuedAt:attention.occurredAt,
      onQueued:onExperienceQueued,
    });
  }
  return attention;
}
