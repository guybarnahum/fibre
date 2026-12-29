// Role in Fibre: Evaluates multi-beat environmental continuations when an
// ordinary World happening evolves before a Thread moves on.
import { promptRequest } from "./cognition-prompts.mjs";
import { createEncounterVisualization } from "./lived-encounter-visualization.mjs";
import { admitEncounterAttention } from "./lived-encounter-attention.mjs";
import { WORLD_LIFE_CONTINUITY_POLICY } from "./world-life-continuity-policy.mjs";
import {
  assertExactKeys,
  assertNonEmpty,
  assertPlainObject,
  canonicalJson,
  sha256,
} from "./persistence-common.mjs";

const MAX_CANDIDATES=8;
const MAX_POTENTIAL_OBSERVERS=2;
const MAX_SITUATION_AGE_MS=60*60_000;

// One read of already-enacted situations. No LivedNow waking or geographic radius.
// World cognition, not a distance heuristic, determines whether the external
// event could actually be perceived from any of these independent scenes.
function currentObservers(livedNowStore,at){
  const due=Date.parse(at);
  return livedNowStore.listRecentCurrentSituations({
    at,since:new Date(due-MAX_SITUATION_AGE_MS).toISOString(),
    limit:MAX_CANDIDATES,
  }).filter((situation)=>situation.location?.kind==="place"
      && Number.isFinite(Date.parse(situation.establishedAt))
      && due-Date.parse(situation.establishedAt)>=0
      && due-Date.parse(situation.establishedAt)<=MAX_SITUATION_AGE_MS)
    .sort((a,b)=>Date.parse(b.establishedAt)-Date.parse(a.establishedAt))
    .slice(0,MAX_CANDIDATES)
    .map((situation)=>{
      const place=livedNowStore.getWorldPlace(
        situation.threadId,situation.location.placeRef,{required:false},
      );
      return Object.freeze({
        threadId:situation.threadId,
        situationId:situation.situationId,
        physicalPlaceRef:situation.location.placeRef,
        placeName:place?.physicalVenue?.displayName??place?.displayName??null,
        physicalVenueRef:place?.physicalVenue?.ref??null,
        activity:situation.activity??null,
        establishedAt:situation.establishedAt,
      });
    });
}

export function createWorldEnvironmentEvolution({
  experienceStore,
  livedNowStore,
  worldReader,
  semanticStateStore,
  memoryStore,
  modelAdapter,
  onExperienceQueued=null,
  now=()=>new Date().toISOString(),
  batchLimit=2,
}={}){
  for(const method of [
    "listDueEnvironmentalFollowups","nextEnvironmentalFollowupAt",
    "getEncounterStory","recordEnvironmentalFollowupDecision",
    "recordEncounterStory","completeEnvironmentalFollowup",
    "getThreadEncounterAttention","recordThreadEncounterAttention",
    "queueThreadExperienceConsolidation",
  ]){
    if(typeof experienceStore?.[method]!=="function"){
      throw new TypeError(`World environmental evolution requires ${method}()`);
    }
  }
  for(const method of ["listRecentCurrentSituations","getWorldPlace","getSituation","threadLifeRests"]){
    if(typeof livedNowStore?.[method]!=="function"){
      throw new TypeError(`World environmental evolution requires ${method}()`);
    }
  }
  if(typeof worldReader?.getThread!=="function"
    ||typeof semanticStateStore?.listCurrentState!=="function"
    ||typeof memoryStore?.listCurrentMemories!=="function"){
    throw new TypeError("World environmental evolution requires Thread perception authorities");
  }
  if(onExperienceQueued!==null&&typeof onExperienceQueued!=="function"){
    throw new TypeError("World environmental evolution onExperienceQueued must be a function or null");
  }
  if(typeof modelAdapter?.invoke!=="function")throw new TypeError("World environmental evolution requires cognition");
  if(!Number.isSafeInteger(batchLimit)||batchLimit<1||batchLimit>4){
    throw new TypeError("World environmental evolution batchLimit must be 1-4");
  }

  return Object.freeze({
    async runOnce(){
      const at=now();
      const due=experienceStore.listDueEnvironmentalFollowups({at,limit:batchLimit});
      let failed=0;
      let noticed=0;
      const results=[];
      for(const opportunity of due){
        try{
          const source=experienceStore.getEncounterStory(opportunity.sourceEncounterRef);
          let decision=opportunity.decision;
          // A delayed, unobserved World change cannot be authored at yesterday's
          // instant. A decision already durably made still completes on replay.
          if(decision===null&&Date.parse(at)-Date.parse(opportunity.dueAt)
            >WORLD_LIFE_CONTINUITY_POLICY.unobservedGapMs){
            decision=experienceStore.recordEnvironmentalFollowupDecision({
              sourceEncounterRef:opportunity.sourceEncounterRef,
              decision:{outcome:"unobserved",occurrenceText:null,potentialObservers:[]},
            });
          }
          if(decision===null){
            const candidates=currentObservers(livedNowStore,opportunity.dueAt);
            if(candidates.length===0){
              // No one could notice it: do not even invoke World event cognition.
              decision=experienceStore.recordEnvironmentalFollowupDecision({
                sourceEncounterRef:opportunity.sourceEncounterRef,
                decision:{
                  outcome:"not_observable",occurrenceText:null,potentialObservers:[],
                },
              });
            }else{
              const sourcePlace=livedNowStore.getPhysicalVenue?.(opportunity.placeRef)
                ??source.threadPresence
                .map((presence)=>{
                  const situation=livedNowStore.getSituation(presence.situationId,{
                    required:false,
                  });
                  if(situation?.location?.kind!=="place")return null;
                  return livedNowStore.getWorldPlace(
                    presence.threadId,situation.location.placeRef,{required:false},
                  )?.physicalVenue??null;
                })
                .find((place)=>place?.ref===opportunity.placeRef)??null;
              const input={
                placeRef:opportunity.placeRef,
                sourcePlace:sourcePlace===null?null:{
                  displayName:sourcePlace.displayName,
                  placeKind:sourcePlace.placeKind??null,
                },
                previousOccurrence:{
                  occurredAt:source.occurredAt,
                  text:source.story.beats[0].text,
                },
                considerationAt:opportunity.dueAt,
                potentialObservers:candidates,
              };
              const invocation=await modelAdapter.invoke({
                ...promptRequest("world.continuation"),
                input,
                responseSchema:{
                  type:"object",
                  additionalProperties:false,
                  required:["outcome","occurrenceText","potentialObserverThreadIds"],
                  properties:{
                    outcome:{type:"string",enum:["not_observable","no_change","changed"]},
                    occurrenceText:{anyOf:[{type:"string",minLength:1,maxLength:800},{type:"null"}]},
                    potentialObserverThreadIds:{
                      type:"array",items:{type:"string"},maxItems:MAX_POTENTIAL_OBSERVERS,
                    },
                  },
                },
                clientRequestId:`world-environment-followup_${sha256(canonicalJson(input))}`,
              });
              assertPlainObject("World follow-up cognition",invocation.output);
              assertExactKeys("World follow-up cognition",invocation.output,[
                "outcome","occurrenceText","potentialObserverThreadIds",
              ]);
              const answered=invocation.output;
              if(!["not_observable","no_change","changed"].includes(answered.outcome)
                ||!Array.isArray(answered.potentialObserverThreadIds)){
                throw new TypeError("World follow-up outcome is invalid");
              }
              // The outcome is the World's answer: when nothing changed, any
              // text or observers it also wrote describe nothing and are set
              // aside, not failed on (re-genesis day-1 rehearsal, Dec 23: 30 of
              // 34 continuations failed this way).
              const output=answered.outcome==="changed"?answered
                :{...answered,occurrenceText:null,potentialObserverThreadIds:[]};
              if(output.outcome==="changed"){
                assertNonEmpty("World follow-up change",output.occurrenceText);
                if(output.potentialObserverThreadIds.length===0){
                  throw new TypeError("World change requires a potentially perceiving Thread");
                }
              }
              const byId=new Map(candidates.map((item)=>[item.threadId,item]));
              const selected=output.potentialObserverThreadIds.map((threadId)=>{
                const observer=byId.get(threadId);
                if(observer===undefined)throw new TypeError("World selected an ungrounded observer");
                return {threadId:observer.threadId,situationId:observer.situationId};
              });
              if(new Set(selected.map((item)=>item.threadId)).size!==selected.length){
                throw new TypeError("World selected the same observer twice");
              }
              decision=experienceStore.recordEnvironmentalFollowupDecision({
                sourceEncounterRef:opportunity.sourceEncounterRef,
                decision:{
                  outcome:output.outcome,
                  occurrenceText:output.occurrenceText,
                  potentialObservers:selected,
                },
              });
            }
          }

          let encounterId=null;
          if(decision.outcome==="changed"){
            const story={
              storyVersion:"encounter-story-v0.1",
              continuationOfEncounterRef:source.encounterId,
              beats:[{
                actorThreadId:null,kind:"occurrence",text:decision.occurrenceText,
              }],
            };
            const recorded=experienceStore.recordEncounterStory({
              occurredAt:opportunity.dueAt,
              // Perceptible physical scenes need not be co-located. Presence
              // identifies potential observers, never guaranteed attention.
              threadPresence:decision.potentialObservers,
              story,
              visualization:createEncounterVisualization({
                occurredAt:opportunity.dueAt,
                scene:`At shared World place ${opportunity.placeRef}.`,
                story,
                sourceReferences:[opportunity.placeRef,source.encounterId],
                depictedThreadRefs:[],
              }),
            },{uniquePlaceOccurrenceRef:opportunity.placeRef});
            // The place and minute already hold another happening (a fresh
            // one landing where this follow-up falls): that is what happened
            // there then, so this one is superseded, never retried forever.
            if(recorded.story.continuationOfEncounterRef!==source.encounterId){
              experienceStore.completeEnvironmentalFollowup({sourceEncounterRef:opportunity.sourceEncounterRef,
                superseded:true,completedAt:at});
              results.push(Object.freeze({sourceEncounterRef:opportunity.sourceEncounterRef,
                outcome:"superseded",encounterId:recorded.encounterId}));
              continue;
            }
            encounterId=recorded.encounterId;
            // Perceptibility is not attention. Each admitted possible observer
            // independently considers the same objective story. Complete the
            // World follow-up only once every decision is durable; retry must
            // resume partial attention without rerolling the occurrence.
            for(const presence of recorded.threadPresence){
              // A life that began resting since the decision perceives nothing.
              if(livedNowStore.threadLifeRests(presence.threadId))continue;
              const situation=livedNowStore.getSituation(presence.situationId,{required:false});
              const thread=worldReader.getThread(presence.threadId,{required:false});
              if(situation?.threadId!==presence.threadId||thread===null){
                throw new TypeError("World observer lacks the admitted lived situation");
              }
              const already=experienceStore.getThreadEncounterAttention(
                presence.threadId,recorded.encounterId,
              );
              const attention=await admitEncounterAttention({
                thread,
                situation,
                encounterStory:recorded,
                semanticStates:already===null
                  ?semanticStateStore.listCurrentState(presence.threadId):[],
                memories:already===null
                  ?memoryStore.listCurrentMemories(presence.threadId,{inMind:"background",
                    limit:6,newestFirst:true,
                  }):[],
                experienceStore,
                modelAdapter,
                onExperienceQueued,
                worldReader,
                livedNowStore,memoryStore,
              });
              if(attention.outcome==="noticed")noticed+=1;
            }
          }
          experienceStore.completeEnvironmentalFollowup({
            sourceEncounterRef:opportunity.sourceEncounterRef,
            resultEncounterRef:encounterId,
            completedAt:at,
          });
          results.push(Object.freeze({
            sourceEncounterRef:opportunity.sourceEncounterRef,
            outcome:decision.outcome,
            encounterId,
          }));
        }catch(error){
          failed+=1;
          results.push(Object.freeze({
            sourceEncounterRef:opportunity.sourceEncounterRef,
            outcome:"failed",
            message:String(error?.message??error).slice(0,220),
          }));
        }
      }
      const nextDueAt=experienceStore.nextEnvironmentalFollowupAt();
      return Object.freeze({
        attempted:due.length,
        completed:due.length-failed,
        failed,
        noticed,
        nextDueAt,
        hasDue:nextDueAt!==null&&Date.parse(nextDueAt)<=Date.parse(at),
        results:Object.freeze(results),
      });
    },
  });
}
