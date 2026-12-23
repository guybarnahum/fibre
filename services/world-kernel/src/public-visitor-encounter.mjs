// Role in Fibre: Public human-visitor encounter orchestrator (K2 / ADR-0045 / ADR-0046).
// Validates enacted scene continuity, computes the Thread's felt social Body,
// runs embodied consent (accept / defer / decline) via formVisitorMeetingStance,
// streams or generates reply speech, records human encounters, and queues consolidation.
import { formVisitorMeetingStance } from "./lived-meeting-cognition.mjs";
import { respondToLivedEncounter, streamLivedEncounterResponse } from "./lived-encounter-cognition.mjs";
import { feltIntensity } from "#core/src/felt-intensity.mjs";
import { feltLedgerRows } from "#core/src/development.mjs";
import { livedRegulationForLivedHistory } from "./lived-now-regulation.mjs";
import { feltSocialBody, feltTowardPeople } from "./interoceptive-cognition.mjs";
import { recognitionOf } from "./encounters.mjs";
import { createLiveEncounter } from "./live-encounter.mjs";
import { pushLiveEncounterSceneChange } from "./live-encounter-world.mjs";
import { sameEnactedScene } from "./lived-now-service.mjs";
import { createEncounterVisualization } from "./lived-encounter-visualization.mjs";
import { formThreadEncounterExperience } from "./lived-thread-experience-cognition.mjs";
import { queueThreadExperienceConsolidation } from "./lived-experience-consolidation-queue.mjs";
import { admitLive } from "./happening-readings.mjs";
import {
  assertExactKeys,
  assertId,
  assertIsoTimestamp,
  assertNonEmpty,
  assertPlainObject,
  canonicalJson,
  sha256,
} from "./persistence-common.mjs";

const MEMORY_LIMIT = 6;
const CONTINUATION_LIMIT = 6;

function requireMethod(owner, name, method) {
  if (!owner || typeof owner[method] !== "function") {
    throw new TypeError(`${name} must expose ${method}()`);
  }
}

function recentEncounterStories({
  experienceStore,
  threadId,
  priorEncounterStoryId,
  at,
}) {
  if (priorEncounterStoryId === null) return [];

  const stories = [];
  const seen = new Set();
  let encounterId = priorEncounterStoryId;
  for (let depth = 0; encounterId !== null && depth < CONTINUATION_LIMIT; depth += 1) {
    if (seen.has(encounterId)) return null;
    seen.add(encounterId);

    const record = experienceStore.getEncounterStory(encounterId, { required:false });
    if (record === null) return null;
    const presence = record.threadPresence.find((item) => item.threadId === threadId);
    if (presence === undefined) return null;
    if (Date.parse(record.occurredAt) > Date.parse(at)) return null;

    stories.push({
      encounterId:record.encounterId,
      occurredAt:record.occurredAt,
      story:{
        storyVersion:record.story.storyVersion,
        ...(record.story.continuationOfEncounterRef === undefined
          ? {}
          : { continuationOfEncounterRef:record.story.continuationOfEncounterRef }),
        beats:structuredClone(record.story.beats),
      },
    });
    encounterId = record.story?.continuationOfEncounterRef ?? null;
  }

  return stories.reverse();
}

const VISITOR_PRINCIPAL_PATTERN = /^person_[A-Za-z0-9_-]{8,120}$/u;

function assertVisitorPrincipal(value) {
  if (typeof value !== "string" || !VISITOR_PRINCIPAL_PATTERN.test(value)) {
    throw new TypeError("public visitor encounter.visitorPrincipal must be a valid person_<id>");
  }
}

function publicEncounterRequestDigest(input) {
  return `sha256:${sha256(canonicalJson({
    threadId:input.threadId,
    expectedSituationId:input.expectedSituationId,
    utterance:input.utterance,
    priorEncounterStoryId:input.priorEncounterStoryId ?? null,
    ...(input.visitorPrincipal === undefined ? {} : { visitorPrincipal:input.visitorPrincipal }),
  }))}`;
}

function livedContext({
  threadId,
  situation,
  worldReader,
  semanticStateStore,
  memoryStore,
  experienceStore = null,
  visitorPrincipal = null,
  at = null,
}) {
  const thread = worldReader.getThread(threadId, { required:false });
  if (thread === null) throw new TypeError(`Thread ${threadId} was not found`);
  const background = memoryStore.listCurrentMemories(threadId, {
    inMind:"background",
    limit:MEMORY_LIMIT,
    newestFirst:true,
  });
  let selected = background;
  if (visitorPrincipal !== null && typeof experienceStore?.listHumanExperienceRefs === "function") {
    // N7.10: surface only memories this Thread's own consolidation retained
    // referencing prior encounters with this human; never fabricate familiarity.
    const sharedRefs = new Set(experienceStore.listHumanExperienceRefs(threadId, visitorPrincipal, { before:at, limit:64 }));
    if (sharedRefs.size > 0) {
      const retained = (memoryStore.listCurrentMemories(threadId, { inMind:"deliberate" }) ?? [])
        .filter((memory) => memory.accessibility !== "inaccessible"
          && memory.retentionState !== "unavailable"
          && (memory.eventRefs ?? []).some((ref) => sharedRefs.has(ref)))
        .sort((left, right) => String(right.asOf ?? "").localeCompare(String(left.asOf ?? "")));
      if (retained.length > 0) {
        const seen = new Set(retained.map((m) => m.memoryId));
        selected = [...retained, ...background.filter((m) => !seen.has(m.memoryId))].slice(0, MEMORY_LIMIT);
      }
    }
  }
  return Object.freeze({
    thread:structuredClone(thread),
    situation:structuredClone(situation),
    semanticStates:Object.freeze(
      semanticStateStore.listCurrentState(threadId)
        .filter((state) => !(state.domain === "relationship_attitude"
          && state.target?.kind === "human"
          && state.target?.targetId !== visitorPrincipal))
        .map((state) => structuredClone(state)),
    ),
    memories:Object.freeze(selected.map((memory) => structuredClone(memory))),
  });
}

export function createPublicVisitorEncounterService({
  worldReader,
  livedNow,
  livedNowStore,
  identityStore,
  situatedLifeStore,
  semanticStateStore,
  memoryStore,
  experienceStore,
  modelAdapter,
  onExperienceQueued = null,
  now = () => new Date().toISOString(),
}) {
  requireMethod(worldReader, "public visitor worldReader", "getThread");
  requireMethod(livedNow, "public visitor livedNow", "validateDisplayedSituation");
  requireMethod(livedNowStore, "public visitor livedNowStore", "latestPlan");
  requireMethod(livedNowStore, "public visitor livedNowStore", "getSituation");
  requireMethod(livedNowStore, "public visitor livedNowStore", "getCurrentSituation");
  requireMethod(identityStore, "public visitor identityStore", "getCurrentIdentityView");
  requireMethod(situatedLifeStore, "public visitor situatedLifeStore", "listCurrentLifeRelations");
  requireMethod(semanticStateStore, "public visitor semanticStateStore", "listCurrentState");
  requireMethod(memoryStore, "public visitor memoryStore", "listCurrentMemories");
  requireMethod(experienceStore, "public visitor experienceStore", "recordEncounterStory");
  requireMethod(experienceStore, "public visitor experienceStore", "getEncounterStory");
  requireMethod(experienceStore, "public visitor experienceStore", "getPublicEncounterReceipt");
  requireMethod(experienceStore, "public visitor experienceStore", "getPublicEncounterAdmission");
  requireMethod(experienceStore, "public visitor experienceStore", "listPublicEncounterCheckpointStories");
  requireMethod(experienceStore, "public visitor experienceStore", "getThreadEncounterAttention");
  requireMethod(experienceStore, "public visitor experienceStore", "recordPublicEncounterReceipt");
  requireMethod(experienceStore, "public visitor experienceStore", "recordThreadEncounterAttention");
  requireMethod(experienceStore, "public visitor experienceStore", "queueThreadExperienceConsolidation");
  requireMethod(modelAdapter, "public visitor modelAdapter", "invoke");
  if(typeof now!=="function")throw new TypeError("public visitor now must be a function");
  if (onExperienceQueued !== null && typeof onExperienceQueued !== "function") {
    throw new TypeError("public visitor onExperienceQueued must be a function or null");
  }

  return Object.freeze({
    async encounter(input,{onLiveEvent=null,signal=null}={}) {
      if(onLiveEvent!==null&&typeof onLiveEvent!=="function")throw new TypeError("live event observer must be a function");
      if(signal!==null&&onLiveEvent===null)throw new TypeError("live cancellation needs an event observer");
      assertPlainObject("public visitor encounter", input);
      const keys = [
        "requestId", "threadId", "expectedSituationId", "utterance", "at",
        ...(Object.hasOwn(input, "priorEncounterStoryId") ? ["priorEncounterStoryId"] : []),
        ...(Object.hasOwn(input, "visitorPrincipal") ? ["visitorPrincipal"] : []),
      ];
      assertExactKeys("public visitor encounter", input, keys);
      assertId("public visitor encounter.requestId", input.requestId);
      assertId("public visitor encounter.threadId", input.threadId);
      assertId("public visitor encounter.expectedSituationId", input.expectedSituationId);
      assertNonEmpty("public visitor encounter.utterance", input.utterance);
      if (Object.hasOwn(input, "priorEncounterStoryId")) {
        assertId("public visitor encounter.priorEncounterStoryId", input.priorEncounterStoryId);
      }
      if (Object.hasOwn(input, "visitorPrincipal")) {
        assertVisitorPrincipal(input.visitorPrincipal);
      }
      assertIsoTimestamp("public visitor encounter.at", input.at);

      const requestDigest=publicEncounterRequestDigest(input);
      const priorReceipt=experienceStore.getPublicEncounterReceipt(input.requestId);
      if(priorReceipt!==null){
        if(priorReceipt.threadId!==input.threadId||priorReceipt.requestDigest!==requestDigest){
          throw new TypeError(`public encounter request ${input.requestId} conflicts with its existing receipt`);
        }
        return Object.freeze(structuredClone(priorReceipt.result));
      }
      const complete=(result)=>{
        const frozen=Object.freeze(structuredClone(result));
        experienceStore.recordPublicEncounterReceipt({
          requestId:input.requestId,
          threadId:input.threadId,
          requestDigest,
          result:frozen,
          recordedAt:input.at,
        });
        return frozen;
      };


      const finishAccepted=async(encounterStory,priorContext=null,{stories=[encounterStory],interrupted=false,currentSituationId=null,body=[],feltIntensity:stampedIntensity=null,frame=null,concerned=new Set()}={})=>{
        const spokenStory=stories.length===1?encounterStory:{
          ...encounterStory,
          story:{
            ...encounterStory.story,
            beats:stories.flatMap((item)=>item.story.beats),
          },
        };
        const situationId=encounterStory.threadPresence.find((item)=>item.threadId===input.threadId)?.situationId;
        if(!situationId)throw new TypeError("admitted encounter has no participating Thread");
        let attention=experienceStore.getThreadEncounterAttention(input.threadId,encounterStory.encounterId);
        if(attention===null){
          const originalSituation=priorContext?.situation ?? livedNowStore.getSituation(situationId);
          const context=priorContext ?? livedContext({
            threadId:input.threadId,
            situation:originalSituation,
            worldReader,
            semanticStateStore,
            memoryStore,
            experienceStore,
            visitorPrincipal:input.visitorPrincipal ?? null,
            at:encounterStory.occurredAt,
          });
          const experienceText=await formThreadEncounterExperience({
            thread:context.thread,
            situation:context.situation,
            encounterStory:spokenStory,
            semanticStates:context.semanticStates,
            memories:context.memories,
            body,
            modelAdapter,latency:"live",
          });
          attention=experienceStore.recordThreadEncounterAttention({
            threadId:input.threadId,
            encounterRef:encounterStory.encounterId,
            situationId,
            occurredAt:encounterStory.occurredAt,
            outcome:"noticed",
            experienceText,
            ...(stampedIntensity===null?{}:{feltIntensity:stampedIntensity}),
          });
          if(frame!==null&&typeof experienceStore.appendFeltLedgerRows==="function"){
            const ledgerRows=feltLedgerRows(frame,{
              at:encounterStory.occurredAt,
              channel:"lived",
              sourceRef:attention.experience?.experienceId??encounterStory.encounterId,
              concerned,
            });
            if(ledgerRows.length>0){
              experienceStore.appendFeltLedgerRows(input.threadId,ledgerRows,{recordedAt:encounterStory.occurredAt});
            }
          }
        }
        if (input.visitorPrincipal !== undefined) {
          experienceStore.recordHumanEncounter?.({
            threadId:input.threadId,
            visitorPrincipal:input.visitorPrincipal,
            encounterRef:encounterStory.encounterId,
            experienceRef:attention.experience?.experienceId ?? null,
            situationId,
            occurredAt:encounterStory.occurredAt,
          });
        }
        await queueThreadExperienceConsolidation({
          experienceStore,
          experienceRecord:attention.experience,
          queuedAt:encounterStory.occurredAt,
          onQueued:onExperienceQueued,
        });
        const responseText=stories.flatMap((item)=>item.story.beats)
          .filter((beat)=>beat.actorThreadId===input.threadId&&beat.kind==="utterance")
          .map((beat)=>beat.text).join("");
        if(!responseText)throw new TypeError("admitted encounter is missing outward expression");
        return complete({
          outcome:"accepted",
          situationId,
          responseText,
          encounterStoryId:encounterStory.encounterId,
          ...(interrupted||stories.some((item)=>item.story.beats.some((beat)=>beat.completion==="interrupted"))
            ?{completion:"interrupted"}:{}),
          ...(currentSituationId===null?{}:{currentSituationId}),
        });
      };

      const sceneChangeSince=(situation)=>{
        const current=livedNowStore.getCurrentSituation(input.threadId);
        if(current===null)throw new TypeError("public encounter lost its World situation");
        return sameEnactedScene(situation,current)?null:complete({
          outcome:"scene_changed",
          currentSituationId:current.situationId,
        });
      };

      const admission=experienceStore.getPublicEncounterAdmission(input.requestId);
      if(admission!==null){
        if(admission.threadId!==input.threadId||admission.requestDigest!==requestDigest){
          throw new TypeError(`public encounter request ${input.requestId} conflicts with its existing admission`);
        }
        const checkpoints=experienceStore.listPublicEncounterCheckpointStories(input.requestId);
        if(checkpoints.length>0){
          return finishAccepted(checkpoints.at(-1),null,{stories:checkpoints,interrupted:true});
        }
        return finishAccepted(experienceStore.getEncounterStory(admission.encounterRef));
      }

      const validation = await livedNow.validateDisplayedSituation({
        threadId:input.threadId,
        situationId:input.expectedSituationId,
        at:input.at,
      });
      if (!validation.applies) {
        return complete({
          outcome:"scene_changed",
          currentSituationId:validation.currentSituation.situationId,
        });
      }

      // An asleep Thread cannot produce an immediate outward refusal without a World wake transition.
      if(validation.currentSituation.wakefulness==="asleep"){
        return complete({
          outcome:"unavailable",
          situationId:validation.currentSituation.situationId,
          reason:"asleep",
        });
      }

      const immediateHistory = recentEncounterStories({
        experienceStore,
        threadId:input.threadId,
        priorEncounterStoryId:input.priorEncounterStoryId ?? null,
        at:input.at,
      });
      if (immediateHistory === null) {
        return complete({
          outcome:"scene_changed",
          currentSituationId:validation.currentSituation.situationId,
        });
      }

      const context = livedContext({
        threadId:input.threadId,
        situation:validation.currentSituation,
        worldReader,
        semanticStateStore,
        memoryStore,
        experienceStore,
        visitorPrincipal:input.visitorPrincipal ?? null,
        at:input.at,
      });
      const plan = livedNowStore.latestPlan(input.threadId, "personal", { at:input.at });
      const sourceStores = {
        worldStore:worldReader,
        identityStore,
        semanticStateStore,
        memoryStore,
        situatedLifeStore,
        experienceStore,
      };
      const visitorEntity = input.visitorPrincipal ? `human:${input.visitorPrincipal}` : null;
      const readVisitorBody = (asOf = input.at) => {
        const frame = typeof livedNowStore.listRecentSituations === "function"
          ? livedRegulationForLivedHistory({
            thread:context.thread,
            livedNowStore,
            currentSituation:context.situation,
            experienceStore,
            memoryStore,
            ...(visitorEntity === null ? {} : {
              perceivedPeople:[{ threadId:visitorEntity, present:true, evidenceRef:context.situation.situationId }],
            }),
            asOf,
          })
          : null;
        const toward = visitorEntity === null || frame === null
          ? []
          : (feltTowardPeople(frame).get(visitorEntity) ?? []);
        return {
          frame,
          toward,
          body:[...new Set([...(frame === null ? [] : feltSocialBody(frame)), ...toward])],
        };
      };
      let { frame: visitorFrame, toward: feltTowardVisitor, body: visitorBody } = readVisitorBody();
      // N7.10 / G4.3: World routing witness (`person_<id>`) never fabricates
      // autobiographical recognition; `recognizedInMemory` is true ONLY when
      // the Thread's own consolidation retained an accessible shared memory.
      const visitorRecognition = visitorEntity === null
        ? null
        : recognitionOf({
          threadId:input.threadId,
          entity:visitorEntity,
          at:input.at,
          experienceStore,
          memoryStore,
        });
      const visitorContinuity = visitorRecognition === null
        ? null
        : Object.freeze({
          returningWitness:visitorRecognition.encounterCount > 0,
          priorVisitCount:visitorRecognition.encounterCount,
          recognizedInMemory:visitorRecognition.recognized,
          retainedMemoryCount:visitorRecognition.retainedMemoryIds.length,
          ...(feltTowardVisitor.length > 0 ? { feltTowardVisitor:Object.freeze([...feltTowardVisitor]) } : {}),
        });
      const stance = await formVisitorMeetingStance({
        threadId:input.threadId,
        at:input.at,
        plan,
        situation:context.situation,
        requestText:input.utterance,
        recentEncounterStories:immediateHistory,
        visitorPrincipal:input.visitorPrincipal ?? null,
        visitorContinuity,
        body:visitorBody,
        sourceStores,
        modelAdapter,
      });

      const afterStance=sceneChangeSince(context.situation);
      if(afterStance!==null)return afterStance;

      // What happened this turn, as the Thread read it, joins the one store
      // (ADR-0052 P5a), whatever it answered. Refresh the Body frame when new
      // live happenings land so reply and stamped intensity feel this turn too.
      if(input.visitorPrincipal!==undefined&&stance.happenings?.length>0
        &&typeof experienceStore.recordLiveHappenings==="function"){
        const admittedLive=admitLive({experienceStore,threadId:input.threadId,visitorPrincipal:input.visitorPrincipal,
          happenings:stance.happenings,sourceRef:`visit_turn_${input.requestId}`,
          evidenceRefs:[context.situation.situationId],at:input.at});
        if(admittedLive.length>0){
          ({ frame: visitorFrame, toward: feltTowardVisitor, body: visitorBody } = readVisitorBody(
            new Date(Date.parse(input.at)+1).toISOString(),
          ));
        }
      }

      const visitorConcerned=new Set(visitorEntity===null?[]:[visitorEntity]);
      // A refusal is lived too (ADR-0046, reversed Dec 18): the approach and the
      // Thread's answer become an Encounter Story, so later in the visit the
      // Thread still knows what this visitor asked and that it said no. Still
      // no acceptance and no contract, and no experience call is spent on it.
      if (stance.decision !== "accept") {
        const continuation=input.priorEncounterStoryId;
        const expression=typeof stance.expression==="string"&&stance.expression.trim()!==""
          ?stance.expression:null;
        const story={
          storyVersion:"encounter-story-v0.1",
          ...(continuation===undefined?{}:{continuationOfEncounterRef:continuation}),
          beats:[
            {actorThreadId:null,kind:"utterance",text:input.utterance},
            ...(expression===null?[]:[{actorThreadId:input.threadId,kind:"utterance",text:expression}]),
          ],
        };
        const refusal=experienceStore.recordEncounterStory({
          occurredAt:input.at,
          threadPresence:[{threadId:input.threadId,situationId:context.situation.situationId}],
          story,
          visualization:createEncounterVisualization({
            occurredAt:input.at,
            story,
            scene:"A website visitor approaches a Thread in the ordinary World-owned life already underway.",
            sourceReferences:[...new Set([
              input.expectedSituationId,
              context.situation.situationId,
              ...(continuation===undefined?[]:[continuation]),
            ])],
            depictedThreadRefs:[input.threadId],
          }),
        });
        if (input.visitorPrincipal !== undefined) {
          experienceStore.recordHumanEncounter?.({
            threadId:input.threadId,
            visitorPrincipal:input.visitorPrincipal,
            encounterRef:refusal.encounterId,
            experienceRef:null,
            situationId:context.situation.situationId,
            occurredAt:input.at,
          });
        }
        if(visitorFrame!==null&&typeof experienceStore.appendFeltLedgerRows==="function"){
          const ledgerRows=feltLedgerRows(visitorFrame,{
            at:input.at,
            channel:"lived",
            sourceRef:refusal.encounterId,
            concerned:visitorConcerned,
          });
          if(ledgerRows.length>0){
            experienceStore.appendFeltLedgerRows(input.threadId,ledgerRows,{recordedAt:input.at});
          }
        }
        return complete({
          outcome:stance.decision,
          situationId:context.situation.situationId,
          expression:stance.expression,
          suggestedAt:stance.suggestedAt,
          encounterStoryId:refusal.encounterId,
        });
      }

      const admitSpeech=(response,{occurredAt=input.at,checkpoint=null,previous=null}={})=>{
        const continuation=previous?.encounterId??input.priorEncounterStoryId;
        const story={
          storyVersion:"encounter-story-v0.1",
          ...(continuation===undefined
            ?{}
            :{continuationOfEncounterRef:continuation}),
          beats:[
            ...(previous===null?[{actorThreadId:null,kind:"utterance",text:input.utterance}]:[]),
            {
              actorThreadId:input.threadId,
              kind:"utterance",
              text:response.responseText,
              ...(response.completion==="interrupted"?{completion:"interrupted"}:{}),
            },
          ],
        };
        const sourceReferences=[...new Set([
          input.expectedSituationId,
          context.situation.situationId,
          ...(continuation===undefined?[]:[continuation]),
        ])];
        return experienceStore.recordEncounterStory({
          occurredAt,
          threadPresence:[{
            threadId:input.threadId,
            situationId:context.situation.situationId,
          }],
          story,
          visualization:createEncounterVisualization({
            occurredAt,
            story,
            scene:"A website visitor approaches a Thread in the ordinary World-owned life already underway.",
            sourceReferences,
            depictedThreadRefs:[input.threadId],
          }),
        },{
          ...(previous===null?{publicRequest:{
            requestId:input.requestId,
            threadId:input.threadId,
            requestDigest,
          }}:{}),
          ...(checkpoint===null?{}:{publicCheckpoint:{
            requestId:input.requestId,
            threadId:input.threadId,
            requestDigest,
            position:checkpoint,
          }}),
        });
      };

      if(onLiveEvent!==null){
        const visitorId=`visitor_${input.requestId}`;
        const live=createLiveEncounter({participantIds:[visitorId,input.threadId]});
        const admitted=[];
        let exposedText="";
        let persistedLength=0;
        let changedSituationId=null;
        const observeScene=()=>{
          if(changedSituationId!==null)return;
          const current=livedNowStore.getCurrentSituation(input.threadId);
          if(current===null)throw new TypeError("public live encounter lost its World situation");
          if(pushLiveEncounterSceneChange({
            liveEncounter:live,
            participantId:input.threadId,
            previousSituation:context.situation,
            currentSituation:current,
          })){
            changedSituationId=current.situationId;
          }
        };
        const checkpoint=(completion=null)=>{
          const next=exposedText.slice(persistedLength);
          if(next.trim()==="")return;
          const previous=admitted.at(-1)??null;
          admitted.push(admitSpeech({
            responseText:next,
            completion,
          },{
            occurredAt:now(),
            checkpoint:admitted.length,
            previous,
          }));
          persistedLength=exposedText.length;
        };
        const expose=(event)=>{
          const visible=event.type==="speech_end"&&event.actorId===input.threadId
            ?{...event,text:exposedText,
              completion:changedSituationId===null&&exposedText===event.text
                ?event.completion:"interrupted"}
            :event.type==="speaking_opportunity"&&event.sourceActorId===input.threadId
              ?{...event,heardText:exposedText}
              :event;
          const acknowledgment=onLiveEvent(visible);
          if(acknowledgment?.then)throw new TypeError("live observer must acknowledge synchronously");
        };
        const unsubscribe=live.subscribe(visitorId,(event)=>{
          if(event.type==="speech_end"&&event.actorId===input.threadId){
            checkpoint(event.completion==="interrupted"||changedSituationId!==null
              ?"interrupted":null);
            expose(event);
            return;
          }
          expose(event);
          if(event.type==="speech_delta"&&event.actorId===input.threadId){
            exposedText+=event.text;
          }
          if(event.type==="speaking_opportunity"
            &&event.sourceActorId===input.threadId
            &&["sentence","pause","end"].includes(event.reason)
            &&!signal?.aborted){
            if(event.reason!=="end")checkpoint();
            observeScene();
          }
        });
        let expression;
        try{
          live.pushSpeechDelta({actorId:visitorId,text:input.utterance});
          live.endSpeech({actorId:visitorId});
          expression=await streamLivedEncounterResponse({
            livedContext:context,
            encounter:{utterance:input.utterance,occurredAt:input.at},
            recentEncounterStories:immediateHistory,
            body:visitorBody,
            liveEncounter:live,
            participantId:input.threadId,
            modelAdapter,
            signal,
          });
        }finally{
          unsubscribe();
        }
        if(admitted.length===0){
          return complete({
            outcome:changedSituationId===null?"interrupted":"scene_changed",
            ...(changedSituationId===null?{}:{currentSituationId:changedSituationId}),
            situationId:context.situation.situationId,
          });
        }
        const turnIntensity=visitorFrame===null?null
          :feltIntensity(visitorFrame,{concerned:visitorConcerned});
        return finishAccepted(admitted.at(-1),context,{
          stories:admitted,
          interrupted:expression.completion==="interrupted"||changedSituationId!==null,
          currentSituationId:changedSituationId,
          body:visitorBody,
          feltIntensity:turnIntensity,
          frame:visitorFrame,
          concerned:visitorConcerned,
        });
      }

      const response=await respondToLivedEncounter({
        livedContext:context,
        encounter:{utterance:input.utterance,occurredAt:input.at},
        recentEncounterStories:immediateHistory,
        body:visitorBody,
        modelAdapter,
      });
      const afterResponse=sceneChangeSince(context.situation);
      if(afterResponse!==null)return afterResponse;

      const encounterStory=admitSpeech(response);
      const turnIntensity=visitorFrame===null?null
        :feltIntensity(visitorFrame,{concerned:visitorConcerned});
      return finishAccepted(encounterStory,context,{
        body:visitorBody,
        feltIntensity:turnIntensity,
        frame:visitorFrame,
        concerned:visitorConcerned,
      });
    },
  });
}
