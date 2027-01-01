// Role in Fibre: Delivers received private messages into a Thread lived
// experience stream so they are noticed, read, and consolidated. Unread
// messages wait in the recipient's inbox across sleep or busy moments and
// re-surface at the next awake lived boundary (bounded to 24 h from sending).
import { teachNoticedMeetingProposalPlace } from "./appointments.mjs";
import { admitEncounterAttention } from "./lived-encounter-attention.mjs";
import { nextLivedBoundary } from "./lived-now-boundary.mjs";
import { sha256 } from "./persistence-common.mjs";

const INBOX_WINDOW_MS = 24 * 3_600_000;
const FALLBACK_DEFER_MS = 60 * 60_000;
const BOUNDARY_SETTLE_OFFSET_MS = 1_000;
const MAX_AWAKE_REOFFERS = 3;

function requirePort(owner,name){
  if(typeof owner?.[name]!=="function")
    throw new TypeError(`recipient perception requires ${name}()`);
}

// Compute the next awake lived boundary strictly after `at` so unread
// messages wait until the recipient wakes up or moves to a new situation,
// never firing twice in the same situation or looping while asleep.
function nextInboxBoundaryAt(livedNowStore,situation,at){
  const nowMs=Date.parse(at);
  const arrivals=[];
  const fallbacks=[];
  if(typeof livedNowStore.latestPlan==="function"){
    const personal=livedNowStore.latestPlan(situation.threadId,"personal",{at});
    if(personal!==null){
      for(const stop of personal.stops??[]){
        const startMs=Date.parse(stop.startAt);
        if(Number.isFinite(startMs)&&startMs>nowMs&&stop.wakefulness!=="asleep"){
          arrivals.push(startMs+BOUNDARY_SETTLE_OFFSET_MS);
        }
      }
      const horizonMs=Date.parse(personal.horizonEnd);
      if(Number.isFinite(horizonMs)&&horizonMs>=nowMs){
        fallbacks.push(horizonMs+2*BOUNDARY_SETTLE_OFFSET_MS);
      }
    }
    const next=nextLivedBoundary(livedNowStore,situation);
    const nextMs=next===null?NaN:Date.parse(next);
    if(Number.isFinite(nextMs)&&nextMs>nowMs){
      fallbacks.push(nextMs+BOUNDARY_SETTLE_OFFSET_MS);
    }
  }
  arrivals.sort((a,b)=>a-b);
  fallbacks.sort((a,b)=>a-b);
  const chosen=arrivals[0]??fallbacks[0]??(nowMs+FALLBACK_DEFER_MS);
  return new Date(Math.max(chosen,nowMs+BOUNDARY_SETTLE_OFFSET_MS)).toISOString();
}

// A delivered private message is an exterior fact for its addressee only.
// Admission into World history says "available", never "read", "answered"
// or "the sender was physically here".
export function createThreadContactPerception({
  contactStore,livedNow,livedNowStore,worldReader,semanticStateStore,
  memoryStore,experienceStore,modelAdapter,onExperienceQueued=null,
  now=()=>new Date().toISOString(),
}={}){
  for(const method of [
    "listDueContactReceptions","nextContactReceptionAt","claimContactReception",
    "settleContactReception","failContactReception",
  ])requirePort(contactStore,method);
  requirePort(livedNow,"ensure");
  requirePort(livedNowStore,"getSituation");
  requirePort(worldReader,"getThread");
  requirePort(semanticStateStore,"listCurrentState");
  requirePort(memoryStore,"listCurrentMemories");
  for(const method of [
    "recordEncounterStory","getThreadEncounterAttention",
  ])requirePort(experienceStore,method);
  requirePort(modelAdapter,"invoke");

  return Object.freeze({
    async runOnce(){
      const at=now();
      const due=contactStore.listDueContactReceptions({at,limit:1});
      let failed=0;
      let noticed=0;
      const results=[];
      for(const message of due){
        try{
          const sender=worldReader.getThread(message.senderThreadId,{required:false});
          if(sender===null)throw new TypeError("addressed message sender no longer exists");
          const canDefer=typeof contactStore.deferContactReception==="function";
          const sentMs=message.sentAt?Date.parse(message.sentAt):NaN;
          const deadlineMs=Number.isFinite(sentMs)?sentMs+INBOX_WINDOW_MS:NaN;
          let claim={
            situationId:message.situationId,perceivedAt:message.perceivedAt,
            senderName:message.senderName,
          };
          if(claim.situationId===null){
            const current=await livedNow.ensure({
              threadId:message.recipientThreadId,at,
            });
            // World physics: a written message waits while the recipient is
            // asleep or in transit (no attention call burned) and is offered at
            // most once per lived boundary/situation.
            const asleep=current.wakefulness==="asleep";
            const inTransit=current.phase==="in_transit";
            const sameSituation=message.lastSituationId!==null&&message.lastSituationId===current.situationId;
            if(canDefer&&(asleep||inTransit||sameSituation)){
              const nextDue=nextInboxBoundaryAt(livedNowStore,current,at);
              const withinWindow=!Number.isFinite(deadlineMs)||Date.parse(nextDue)<=deadlineMs;
              if(withinWindow){
                contactStore.deferContactReception({
                  messageId:message.messageId,
                  dueAt:nextDue,
                  lastSituationId:current.situationId,
                  countReoffer:false,
                  countAsleep:asleep,
                });
                results.push({
                  messageId:message.messageId,
                  recipientThreadId:message.recipientThreadId,
                  outcome:asleep?"deferred_asleep":inTransit?"deferred_in_transit":"deferred_same_situation",
                  nextDueAt:nextDue,
                });
                continue;
              }
              contactStore.settleContactReception({
                messageId:message.messageId,completedAt:now(),noticedAt:null,
              });
              results.push({
                messageId:message.messageId,
                recipientThreadId:message.recipientThreadId,
                outcome:"expired_unread",
              });
              continue;
            }
            claim=contactStore.claimContactReception({
              messageId:message.messageId,
              threadId:message.recipientThreadId,
              situationId:current.situationId,perceivedAt:at,
              senderName:sender.identity?.name??message.senderThreadId,
            });
          }
          const recipient=worldReader.getThread(message.recipientThreadId,{required:false});
          const situation=livedNowStore.getSituation(claim.situationId,{required:false});
          if(recipient===null||situation?.threadId!==message.recipientThreadId){
            throw new TypeError("addressed contact lost its lived sender/recipient authority");
          }
          const story={
            storyVersion:"encounter-story-v0.1",
            beats:[{
              actorThreadId:null,kind:"occurrence",
              text:`A private addressed message from ${claim.senderName} becomes available: ${message.messageText}`,
              // Its sender is not there, but wrote it: someone the reader's regard may move toward.
              authorThreadId:message.senderThreadId,
            }],
          };
          // An addressed message has no objective image, public place, or
          // physical co-presence. Never put private text in a render prompt.
          const prompt="Private addressed message delivery; no visual reconstruction.";
          const encounter=experienceStore.recordEncounterStory({
            occurredAt:claim.perceivedAt,
            threadPresence:[{
              threadId:message.recipientThreadId,
              situationId:claim.situationId,
            }],
            story,
            visualization:{
              visualizationPrompt:prompt,
              visualizationPromptDigest:`sha256:${sha256(prompt)}`,
              visualizationSourceReferences:[message.messageId],
              depictedThreadRefs:[],
            },
          });
          const existing=experienceStore.getThreadEncounterAttention(
            message.recipientThreadId,encounter.encounterId,
          );
          const attention=await admitEncounterAttention({
            thread:recipient,situation,encounterStory:encounter,
            semanticStates:existing===null
              ?semanticStateStore.listCurrentState(message.recipientThreadId):[],
            memories:existing===null
              ?memoryStore.listCurrentMemories(message.recipientThreadId,{inMind:"background",
                limit:6,newestFirst:true,
              }):[],
            experienceStore,modelAdapter,onExperienceQueued,worldReader,
          });
          if(attention.outcome==="noticed"){
            noticed++;
            const noticedAt=now();
            const marked=experienceStore.markMeetingProposalNoticed?.({
              messageId:message.messageId,
              noticedAt,
            });
            if(marked?.updated&&marked.proposal){
              teachNoticedMeetingProposalPlace({
                livedNowStore,
                proposal:marked.proposal,
                at:noticedAt,
              });
            }
            contactStore.settleContactReception({
              messageId:message.messageId,completedAt:noticedAt,noticedAt,
            });
          }else if(canDefer&&Number.isFinite(deadlineMs)&&(message.reofferedCount??0)<MAX_AWAKE_REOFFERS){
            const nextDue=nextInboxBoundaryAt(livedNowStore,situation,at);
            if(Date.parse(nextDue)<=deadlineMs){
              contactStore.deferContactReception({
                messageId:message.messageId,
                dueAt:nextDue,
                lastSituationId:situation.situationId,
                countReoffer:true,
              });
              results.push({
                messageId:message.messageId,
                recipientThreadId:message.recipientThreadId,
                outcome:attention.outcome,
                deferred:true,
                nextDueAt:nextDue,
                encounterId:encounter.encounterId,
                experienceId:null,
              });
              continue;
            }
            contactStore.settleContactReception({
              messageId:message.messageId,completedAt:now(),noticedAt:null,
            });
          }else{
            contactStore.settleContactReception({
              messageId:message.messageId,completedAt:now(),noticedAt:null,
            });
          }
          results.push({
            messageId:message.messageId,recipientThreadId:message.recipientThreadId,
            outcome:attention.outcome,encounterId:encounter.encounterId,
            experienceId:attention.experience?.experienceId??null,
          });
        }catch(error){
          const reason=String(error?.message??error).slice(0,180);
          const blocked=contactStore.failContactReception({
            messageId:message.messageId,reason,
          });
          if(!blocked)failed++;
          results.push({
            messageId:message.messageId,outcome:blocked?"blocked":"failed",
            message:reason,
          });
        }
      }
      const nextDueAt=contactStore.nextContactReceptionAt();
      return Object.freeze({
        attempted:due.length,failed,noticed,nextDueAt,
        hasDue:nextDueAt!==null&&Date.parse(nextDueAt)<=Date.parse(at),
        results:Object.freeze(results),
      });
    },
  });
}
