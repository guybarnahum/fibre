// Role in Fibre: Body-grounded delayed-contact cognition deciding whether
// to write, go over in person, or keep private, and drafting outward notes.
import { situationInMind } from "./situation-in-mind.mjs";
import { memoryInMind } from "./memory-in-mind.mjs";
import { promptRequest } from "./cognition-prompts.mjs";
import { decisionSystemPrompt, prepareDecision, recordLightDecision } from "./decision-light-tier.mjs";
import { stableSemanticStatesForPrompt } from "./semantic-state.mjs";
import {
  assertExactKeys,
  assertId,
  assertNonEmpty,
  assertPlainObject,
  canonicalJson,
  sha256,
} from "./persistence-common.mjs";

function requestId(prefix,input){
  return `${prefix}_${sha256(canonicalJson(input))}`;
}

function boundedMemories(memories){
  return (Array.isArray(memories)?memories:[]).slice(0,8).map((memory)=>({
    memoryId:memory.memoryId,
    ...memoryInMind(memory),
  }));
}

function semanticContext(states){
  return stableSemanticStatesForPrompt(states);
}

const OPAQUE_PROVENANCE_REF = /^[a-z][a-z0-9]{1,11}_[0-9a-f]{16,}$/u;

function semanticRoleLabels(refs) {
  return (refs ?? []).filter((ref) => typeof ref === "string" && !OPAQUE_PROVENANCE_REF.test(ref));
}

function candidateContext(candidates){
  if(!Array.isArray(candidates)||candidates.length<1){
    throw new TypeError("contact cognition requires at least one routable candidate");
  }
  return candidates.map((candidate)=>{
    assertPlainObject("contact candidate",candidate);
    assertId("contact candidate.partyId",candidate.partyId);
    if(!["thread","person"].includes(candidate.recipientKind)){
      throw new TypeError("contact candidate recipientKind is invalid");
    }
    assertNonEmpty("contact candidate.displayName",candidate.displayName);
    const roles = semanticRoleLabels(candidate.factualRoleRefs);
    return {
      partyId:candidate.partyId,
      recipientKind:candidate.recipientKind,
      displayName:candidate.displayName,
      relationKind:candidate.relationKind,
      ...(roles.length > 0 ? { factualRoleRefs: roles } : {}),
      relationshipFacts:[...(candidate.relationshipFacts??[])],
      // How this Thread's Body takes them now, in words (ADR-0036).
      ...(typeof candidate.felt==="string"?{felt:candidate.felt}:{}),
      // Whether they are here, in the same place, so it could go over to
      // them; and whether it can write to them (presence).
      ...(typeof candidate.here==="string"?{here:candidate.here}:{}),
      canWrite:candidate.canWrite!==false,
      ...(candidate.pendingProposalFromThem!==null&&candidate.pendingProposalFromThem!==undefined
        ?{pendingProposalFromThem:structuredClone(candidate.pendingProposalFromThem)}:{}),
    };
  });
}

export async function decideLaterContact({
  thread,
  afterthoughts = [],
  openedBy = "reflection",
  currentSituation=null,
  semanticStates=[],
  memories=[],
  candidates,
  body=[],
  sameGround=null,
  modelAdapter,
  // Living Loop light tier: its relevant self-images and habit, recorded
  // choice (decision-light-tier.mjs); nothing when absent or the flag is off.
  decisionStores=null,
  at=null,
}={}){
  assertPlainObject("contact Thread",thread);
  assertId("contact Thread.threadId",thread.threadId);
  if(!Array.isArray(afterthoughts)||(openedBy!=="body"&&afterthoughts.length<1)){
    throw new TypeError("contact cognition requires delayed private residue");
  }
  const routableCandidates=candidateContext(candidates);
  // Writing needs a way to reach them; going over needs them here.
  const reachable=(decision,partyId)=>routableCandidates.some(candidate=>candidate.partyId===partyId
    &&(decision==="go_over"?typeof candidate.here==="string":candidate.canWrite));
  const choices=[
    ...(routableCandidates.some(candidate=>candidate.canWrite)?["contact"]:[]),
    ...(routableCandidates.some(candidate=>typeof candidate.here==="string")?["go_over"]:[]),
    "keep_private"];
  const decision={ callKind:"contact-decision", context:{}, options:choices,
    choiceOf:(result)=>result.decision, whyOf:(result)=>result.reason };
  const prepared=decisionStores===null||at===null?null:prepareDecision({threadId:thread.threadId,at,decision,sourceStores:decisionStores});
  const input={
    thread:{
      threadId:thread.threadId,
      name:thread.identity?.name??null,
      selfDescription:thread.identity?.selfDescription??"",
      selfModel:thread.currentState?.selfModel??"",
      unresolvedIntentions:[...(thread.currentState?.unresolvedIntentions??[])],
    },
    // Stable self first and this moment's residue last, for a shared prompt prefix.
    semanticStates:semanticContext(semanticStates),
    autobiographicalMemories:boundedMemories(memories),
    routableKnownParties:routableCandidates,
    currentSituation:situationInMind(currentSituation),
    // How this Body feels about company now, in words (ADR-0036).
    ...(body.length===0?{}:{body:[...body]}),
    ...(prepared?.input?{livingLoop:prepared.input}:{}),
    ...(afterthoughts.length===0?{}:{delayedPrivateResidue:afterthoughts.map((item)=>structuredClone(item))}),
    // A fact for its own judgment: whether this residue goes over ground it
    // has covered with people lately (S5b).
    ...(sameGround?{sameGround}:{}),
  };
  const invocation=await modelAdapter.invoke({
    ...decisionSystemPrompt(prepared,promptRequest("contact.decision",{threadId:thread.threadId})),
    cacheThrough:"autobiographicalMemories",
    input,
    responseSchema:{
      type:"object",
      additionalProperties:false,
      required:["decision","recipientPartyId","reason"],
      properties:{
        decision:{type:"string",enum:choices},
        recipientPartyId:{anyOf:[{type:"string",minLength:1},{type:"null"}]},
        reason:{type:"string",minLength:1,maxLength:800},
      },
    },
    clientRequestId:requestId("later-contact-decision",input),
  });
  assertPlainObject("later contact decision",invocation.output);
  assertExactKeys("later contact decision",invocation.output,[
    "decision","recipientPartyId","reason",
  ]);
  assertNonEmpty("later contact reason",invocation.output.reason);
  if(!choices.includes(invocation.output.decision)){
    throw new TypeError("later contact decision is invalid");
  }
  recordLightDecision({prepared,threadId:thread.threadId,at,decision,result:invocation.output,sourceStores:decisionStores});
  if(invocation.output.decision==="keep_private"){
    if(invocation.output.recipientPartyId!==null){
      throw new TypeError("keep_private cannot select a recipient");
    }
  }else{
    assertId("later contact recipientPartyId",invocation.output.recipientPartyId);
    if(!reachable(invocation.output.decision,invocation.output.recipientPartyId)){
      throw new TypeError("later contact selected a party it cannot reach that way");
    }
  }
  return Object.freeze({
    decision:invocation.output.decision,
    recipientPartyId:invocation.output.recipientPartyId,
    reason:invocation.output.reason.trim(),
    provenance:Object.freeze(structuredClone(invocation.provenance??{})),
  });
}

export const MEETING_INTENTS = Object.freeze(["none", "propose", "agree"]);

export async function expressLaterContact({
  thread,
  afterthoughts,
  currentSituation=null,
  semanticStates=[],
  memories=[],
  body=[],
  whenAndWhere=null,
  pendingProposalFromThem=null,
  candidate,
  privateDecision,
  modelAdapter,
}={}){
  assertPlainObject("contact Thread",thread);
  assertId("contact Thread.threadId",thread.threadId);
  assertPlainObject("contact candidate",candidate);
  assertId("contact candidate.partyId",candidate.partyId);
  assertPlainObject("contact privateDecision",privateDecision);
  if(privateDecision.decision!=="contact"||privateDecision.recipientPartyId!==candidate.partyId){
    throw new TypeError("contact expression requires matching private contact decision");
  }
  const input={
    thread:{
      threadId:thread.threadId,
      name:thread.identity?.name??null,
      selfDescription:thread.identity?.selfDescription??"",
      selfModel:thread.currentState?.selfModel??"",
    },
    semanticStates:semanticContext(semanticStates),
    autobiographicalMemories:boundedMemories(memories),
    currentSituation:situationInMind(currentSituation),
    ...(Array.isArray(body)&&body.length>0?{body:[...body]}:{}),
    ...(whenAndWhere!==null&&whenAndWhere!==undefined?{whenAndWhere:structuredClone(whenAndWhere)}:{}),
    ...(pendingProposalFromThem!==null&&pendingProposalFromThem!==undefined
      ?{pendingProposalFromThem:structuredClone(pendingProposalFromThem)}:{}),
    ...(Array.isArray(afterthoughts)&&afterthoughts.length>0
      ?{delayedPrivateResidue:afterthoughts.map((item)=>structuredClone(item))}:{}),
    recipient:{
      partyId:candidate.partyId,
      recipientKind:candidate.recipientKind,
      displayName:candidate.displayName,
      relationKind:candidate.relationKind,
      relationshipFacts:[...(candidate.relationshipFacts??[])],
    },
    privateContactIntent:{
      reason:privateDecision.reason,
    },
  };
  const invocation=await modelAdapter.invoke({
    ...promptRequest("contact.message",{threadId:thread.threadId}),
    cacheThrough:"autobiographicalMemories",
    input,
    responseSchema:{
      type:"object",
      additionalProperties:false,
      required:["messageText","meetingIntent"],
      properties:{
        messageText:{type:"string",minLength:1,maxLength:1200},
        meetingIntent:{type:"string",enum:[...MEETING_INTENTS]},
      },
    },
    clientRequestId:requestId("later-contact-expression",input),
  });
  assertPlainObject("later contact expression",invocation.output);
  assertExactKeys("later contact expression",invocation.output,["messageText","meetingIntent"]);
  assertNonEmpty("later contact messageText",invocation.output.messageText);
  if(!MEETING_INTENTS.includes(invocation.output.meetingIntent)){
    throw new TypeError("later contact meetingIntent must be none, propose, or agree");
  }
  const meetingIntent=invocation.output.meetingIntent==="agree"
    &&(pendingProposalFromThem===null||pendingProposalFromThem===undefined)
    ?"none"
    :invocation.output.meetingIntent;
  return Object.freeze({
    messageText:invocation.output.messageText.trim(),
    meetingIntent,
    provenance:Object.freeze(structuredClone(invocation.provenance??{})),
  });
}
