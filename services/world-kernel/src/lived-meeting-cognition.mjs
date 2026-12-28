// Role in Fibre: Living social initiation and consent cognition (ADR-0046).
// Runs Thread-owned interior cognition to decide whether and how to initiate
// with co-present Threads or respond (accept / defer / decline) to social and
// visitor invitations, grounded in Body interoception, memory, and Flight Plan.
import {
  assertExactKeys,
  assertId,
  assertIsoTimestamp,
  assertNonEmpty,
  assertPlainObject,
} from "./persistence-common.mjs";
import { runInteriorCognition } from "./interior-cognition.mjs";
import { remainingPlanForCognition } from "./lived-plan-cognition.mjs";
import { spokenNameDisclosure } from "./spoken-name.mjs";
import { spokenWords } from "./live-encounter-expression.mjs";
import { keptLive, readingSchema } from "./happening-readings.mjs";

const DECISIONS = Object.freeze(["accept", "decline", "defer"]);
const SOCIAL_ACTS = Object.freeze(["none","acknowledge","greet","remark","invite_conversation"]);

const SOCIAL_RESPONSE_ADAPTER = Object.freeze({
  id:"social-response",
  prompt:"interior.social-response",
  resultSchema:{
    type:"object",
    additionalProperties:false,
    required:["decision","expression","suggestedAt","reason"],
    properties:{
      decision:{ type:"string", enum:DECISIONS },
      expression:{ anyOf:[{ type:"string", minLength:1, maxLength:500 },{ type:"null" }] },
      suggestedAt:{ anyOf:[{ type:"string" },{ type:"null" }] },
      reason:{ type:"string", minLength:1, maxLength:500 },
    },
  },
});

const SOCIAL_INITIATION_ADAPTER = Object.freeze({
  id:"social-initiation",
  prompt:"interior.social-initiation",
  resultSchema:{
    type:"object",additionalProperties:false,
    required:["act","expression","experienceText","reason","introducesSelf"],
    properties:{
      act:{type:"string",enum:SOCIAL_ACTS},
      expression:{anyOf:[{type:"string",minLength:1,maxLength:500},{type:"null"}]},
      experienceText:{anyOf:[{type:"string",minLength:1,maxLength:1200},{type:"null"}]},
      reason:{type:"string",minLength:1,maxLength:500},
      introducesSelf:{type:"boolean"},
    },
  },
});

export function meetingPresenceCompatible(left, right, {
  leftWorldPlaces = [],
  rightWorldPlaces = [],
  leftHere = undefined,
  rightHere = undefined,
} = {}) {
  assertPlainObject("left current situation", left);
  assertPlainObject("right current situation", right);
  if (typeof left.mediatedContext === "string"
    && left.mediatedContext.trim() !== ""
    && left.mediatedContext === right.mediatedContext) return true;
  if (left.location?.kind !== "place" || right.location?.kind !== "place") return false;

  if (leftHere !== undefined || rightHere !== undefined) {
    return typeof leftHere?.hereRef === "string" && leftHere.hereRef === rightHere?.hereRef;
  }

  const leftVenue=leftWorldPlaces.find((place)=>
    place.ref===left.location.placeRef)?.physicalVenue?.ref;
  const rightVenue=rightWorldPlaces.find((place)=>
    place.ref===right.location.placeRef)?.physicalVenue?.ref;
  // Historical place descriptions are not evidence of a physical meeting.
  return typeof leftVenue==="string"&&leftVenue===rightVenue;
}

// Strip unreferenced provenance arrays before sending to the model (G5.3 Token
// Diet); World audit records keep full sourceReferences and evidenceRefs.
function perceptForPrompt(situatedPercept) {
  const copy = structuredClone(situatedPercept);
  delete copy.sourceReferences;
  if (Array.isArray(copy.opportunities)) {
    for (const opp of copy.opportunities) delete opp.sourceReferences;
  }
  if (Array.isArray(copy.observed)) {
    for (const person of copy.observed) {
      if (Array.isArray(person?.familiarity?.experiences)) {
        for (const exp of person.familiarity.experiences) delete exp.encounterRef;
      }
    }
  }
  return copy;
}

function interoceptionForPrompt(interoception) {
  const copy = structuredClone(interoception);
  delete copy.evidenceRefs;
  return copy;
}

export async function formSocialEncounterRequest({
  threadId,
  at,
  plan,
  situatedPercept,
  interoception=null,
  recentPersonalExperiences=[],
  priorSocialChoicesThisVisit=[],
  sourceStores,
  modelAdapter,
  continuationEligible=false,
  conversationAvailable=true,
  cameOverToSay=null,
}) {
  assertId("social encounter initiator Thread.threadId", threadId);
  assertIsoTimestamp("social encounter at", at);
  assertPlainObject("social encounter Situated Percept", situatedPercept);
  if (situatedPercept.observerThreadId !== threadId) {
    throw new TypeError("social encounter Situated Percept belongs to another Thread");
  }
  const observed=situatedPercept.observed;
  if (!Array.isArray(observed) || observed.length < 1) {
    throw new TypeError("social encounter initiation requires an observed actor opportunity");
  }
  // Among several people present, the Thread itself chooses whom, if anyone.
  const company=observed.length>1;
  const companyIds=observed.map(person=>person.threadId);
  if(continuationEligible&&(company||!conversationAvailable)){
    throw new TypeError("continuing an exchange concerns one available person");
  }
  // Someone already in a conversation cannot start a second one meanwhile.
  const acts=[...SOCIAL_ACTS.filter(act=>conversationAvailable||act!=="invite_conversation"),
    ...(continuationEligible?["continue_conversation"]:[])];
  const schema=SOCIAL_INITIATION_ADAPTER.resultSchema;
  const resultSchema=company?{
    ...schema,required:[...schema.required,"towardThreadId"],
    properties:{...schema.properties,act:{type:"string",enum:acts},
      towardThreadId:{anyOf:[{type:"string",enum:companyIds},{type:"null"}]}},
  }:{...schema,properties:{...schema.properties,act:{type:"string",enum:acts}}};

  const cognition = await runInteriorCognition({
    threadId,
    at,
    concern:{
      kind:"social_initiation",
      ...(company?{focusPartyIds:companyIds}:{focusPartyId:companyIds[0]}),
      question:company?"Whom here, if anyone, do I engage right now, and how?"
        :"How, if at all, do I engage this person right now?",
      externalContext:{
        situatedPercept:perceptForPrompt(situatedPercept),
        recentPersonalExperiences:structuredClone(recentPersonalExperiences),
        priorSocialChoicesThisVisit:structuredClone(priorSocialChoicesThisVisit),
        ...(interoception===null?{}:{interoception:interoceptionForPrompt(interoception)}),
        remainingFlightPlan:remainingPlanForCognition(plan,at),
        // What it had on its mind when it chose to go over (presence).
        ...(cameOverToSay===null?{}:{cameOverToSay:structuredClone(cameOverToSay)}),
      },
    },
    adapter:{
      ...SOCIAL_INITIATION_ADAPTER,
      prompt:company?"interior.social-initiation.company"
        :continuationEligible?"interior.social-initiation.ongoing-exchange"
          :SOCIAL_INITIATION_ADAPTER.prompt,
      resultSchema,
    },
    sourceStores,
    modelAdapter,
    decision:{ callKind:"social-initiation",
      context:company?{ placeRef:situatedPercept.placeRef??situatedPercept.location?.placeRef??null }:{ towardThreadId:companyIds[0] },
      options:acts, choiceOf:(result)=>result.act, whyOf:(result)=>result.reason },
  });

  assertPlainObject("social encounter request output", cognition.result);
  assertExactKeys("social act output",cognition.result,[
    "act","expression","experienceText","reason","introducesSelf",
    ...(company?["towardThreadId"]:[]),
  ]);
  if(!acts.includes(cognition.result.act)){
    throw new TypeError("social act is invalid");
  }
  const towardThreadId=company?cognition.result.towardThreadId:companyIds[0];
  if(company&&(cognition.result.act==="none")!==(towardThreadId===null)){
    throw new TypeError("a social act is toward one person present, and none toward no one");
  }
  if(towardThreadId!==null&&!companyIds.includes(towardThreadId)){
    throw new TypeError("a social act must be toward someone actually present");
  }
  assertNonEmpty("social act reason",cognition.result.reason);
  if(typeof cognition.result.introducesSelf!=="boolean"){
    throw new TypeError("social introduction choice must be boolean");
  }
  const requestedIntroduction=cognition.result.introducesSelf;
  const spoken=["greet","remark","invite_conversation","continue_conversation"].includes(cognition.result.act);
  const disclosedName=requestedIntroduction&&spoken
    ?spokenNameDisclosure(cognition.result.expression,
      sourceStores.worldStore.getThread(threadId)?.identity?.name)
    :null;
  // A claimed introduction without an audible name is an ordinary act.
  const introducesSelf=disclosedName!==null;
  if(cognition.result.act==="none"){
    if(cognition.result.expression!==null||cognition.result.experienceText!==null){
      throw new TypeError("no social act cannot create outward speech or Experience");
    }
  }else{
    assertNonEmpty("social act expression",cognition.result.expression);
    assertNonEmpty("social act experience",cognition.result.experienceText);
    // An intention to acknowledge is not an observed social act. The
    // independent decision must describe something actually performed.
    if(cognition.result.act==="acknowledge"
      &&/\b(?:if|would|could|might|should|will)\b/iu.test(cognition.result.expression)){
      throw new TypeError("social acknowledgment must be an observable act");
    }
  }

  return Object.freeze({
    act:cognition.result.act,
    towardThreadId:cognition.result.act==="none"&&company?null:towardThreadId,
    introducesSelf,
    disclosedName,
    expression:spoken?spokenWords(cognition.result.expression):cognition.result.expression,
    experienceText:cognition.result.experienceText,
    reason:cognition.result.reason,
    decisionContext:Object.freeze({
      interoception:interoception===null?null:structuredClone(interoception),
      observedThreadId:company?null:companyIds[0],
      ...(company?{consideredThreadIds:Object.freeze([...companyIds])}:{}),
      recentPersonalExperienceRefs:Object.freeze(recentPersonalExperiences
        .map(experience=>experience.experienceId).filter(Boolean)),
      priorSocialChoicesThisVisit:Object.freeze(
        structuredClone(priorSocialChoicesThisVisit)),
    }),
    cognition:Object.freeze({
      provider:cognition.provenance.provider,
      modelId:cognition.provenance.modelId,
      providerRequestId:cognition.provenance.providerRequestId ?? null,
      implementationProfile:structuredClone(cognition.implementationProfile),
      sourceThreadVersion:cognition.provenance.sourceThreadVersion,
      selectedEvidenceRefs:Object.freeze([...cognition.provenance.selectedEvidenceRefs]),
      evidenceRefs:Object.freeze([...cognition.evidenceRefs]),
      contextDigest:cognition.provenance.contextDigest,
    }),
  });
}

async function formSocialResponse({
  threadId,
  at,
  plan,
  socialRequest,
  observedContext,
  body = [],
  perceives = false,
  sourceStores,
  modelAdapter,
}) {
  // A meeting with a visitor is also perceived (ADR-0052 P5a): what happened
  // this turn, read on the same call.
  const schema=SOCIAL_RESPONSE_ADAPTER.resultSchema;
  const adapter=perceives?Object.freeze({...SOCIAL_RESPONSE_ADAPTER,resultSchema:{...schema,
    required:[...schema.required,"happenings"],properties:{...schema.properties,happenings:readingSchema("live")}}})
    :SOCIAL_RESPONSE_ADAPTER;
  const cognition = await runInteriorCognition({
    threadId,
    at,
    concern:{
      kind:"social_response",
      ...(observedContext.situatedPercept?.observed?.some(person=>
        person.threadId===socialRequest.initiatorThreadId)
        ?{focusPartyId:socialRequest.initiatorThreadId}
        :socialRequest.requesterKind==="person"&&typeof socialRequest.visitorPrincipal==="string"
          ?{focusPartyId:socialRequest.visitorPrincipal}:{}),
      question:"How do I want to respond to this concrete social request now?",
      externalContext:{
        socialRequest:structuredClone(socialRequest),
        ...structuredClone(observedContext),
        ...(Array.isArray(body) && body.length > 0 ? { body:[...body] } : {}),
        remainingFlightPlan:remainingPlanForCognition(plan,at),
      },
    },
    adapter,
    sourceStores,
    modelAdapter,
    decision:{ callKind:"social-response",
      context:{ fromThreadId:socialRequest.initiatorThreadId??socialRequest.visitorPrincipal??null },
      options:[...DECISIONS], choiceOf:(result)=>result.decision, whyOf:(result)=>result.reason },
  });

  assertPlainObject("meeting stance output", cognition.result);
  assertExactKeys("meeting stance output", cognition.result, [
    "decision","expression","suggestedAt","reason",...(perceives?["happenings"]:[]),
  ]);
  if (!DECISIONS.includes(cognition.result.decision)) {
    throw new TypeError("meeting stance decision is invalid");
  }
  if (cognition.result.expression !== null) {
    assertNonEmpty("meeting stance expression", cognition.result.expression);
  }
  assertNonEmpty("meeting stance reason", cognition.result.reason);
  if (cognition.result.suggestedAt !== null) {
    assertIsoTimestamp("meeting stance suggestedAt", cognition.result.suggestedAt);
    if (cognition.result.decision !== "defer") {
      throw new TypeError("only deferred meetings may suggest a time");
    }
    if (plan === null
      || Date.parse(cognition.result.suggestedAt) < Date.parse(at)
      || Date.parse(cognition.result.suggestedAt) > Date.parse(plan.horizonEnd)) {
      throw new TypeError("meeting stance suggested time must fit the current Flight Plan");
    }
  }
  if (cognition.result.decision === "defer" && cognition.result.suggestedAt === null) {
    throw new TypeError("deferred meeting requires a suggested time");
  }

  return Object.freeze({
    decision:cognition.result.decision,
    expression:cognition.result.expression,
    suggestedAt:cognition.result.suggestedAt,
    reason:cognition.result.reason,
    ...(perceives?{happenings:keptLive(cognition.result.happenings)}:{}),
    cognition:Object.freeze({
      provider:cognition.provenance.provider,
      modelId:cognition.provenance.modelId,
      providerRequestId:cognition.provenance.providerRequestId ?? null,
      implementationProfile:structuredClone(cognition.implementationProfile),
      sourceThreadVersion:cognition.provenance.sourceThreadVersion,
      selectedEvidenceRefs:Object.freeze([...cognition.provenance.selectedEvidenceRefs]),
      evidenceRefs:Object.freeze([...cognition.evidenceRefs]),
      contextDigest:cognition.provenance.contextDigest,
    }),
  });
}

export async function formMeetingStance({
  threadId,
  at,
  plan,
  request,
  situatedPercept,
  body = [],
  sourceStores,
  modelAdapter,
}) {
  assertId("meeting stance Thread.threadId", threadId);
  assertIsoTimestamp("meeting stance at", at);
  assertPlainObject("social encounter request", request);
  assertId("social encounter request.initiatorThreadId", request.initiatorThreadId);
  assertNonEmpty("social encounter request.text", request.text);
  if (request.initiatorThreadId === threadId) {
    throw new TypeError("meeting invitee cannot respond to their own request");
  }
  assertPlainObject("meeting stance Situated Percept", situatedPercept);
  if (situatedPercept.observerThreadId !== threadId) {
    throw new TypeError("meeting stance Situated Percept belongs to another Thread");
  }
  if (!Array.isArray(situatedPercept.observed)
    || !situatedPercept.observed.some((candidate) => candidate.threadId === request.initiatorThreadId)) {
    throw new TypeError("meeting stance must observe the requesting Thread");
  }

  return formSocialResponse({
    threadId,
    at,
    plan,
    socialRequest:request,
    observedContext:{ situatedPercept },
    body,
    sourceStores,
    modelAdapter,
  });
}

export async function formVisitorMeetingStance({
  threadId,
  at,
  plan,
  situation,
  requestText,
  recentEncounterStories = [],
  visitorPrincipal = null,
  visitorContinuity = null,
  body = [],
  sourceStores,
  modelAdapter,
}) {
  assertId("visitor meeting stance Thread.threadId", threadId);
  assertIsoTimestamp("visitor meeting stance at", at);
  assertPlainObject("visitor meeting current situation", situation);
  assertId("visitor meeting current situation.situationId", situation.situationId);
  if (situation.threadId !== threadId) {
    throw new TypeError("visitor meeting current situation belongs to another Thread");
  }
  assertNonEmpty("visitor social request", requestText);
  if (!Array.isArray(recentEncounterStories)) {
    throw new TypeError("visitor meeting recent Encounter Stories must be an array");
  }
  if (visitorPrincipal !== null && (typeof visitorPrincipal !== "string" || !/^person_[A-Za-z0-9_-]{8,120}$/u.test(visitorPrincipal))) {
    throw new TypeError("visitor meeting stance visitorPrincipal must be a valid person_<id>");
  }

  return formSocialResponse({
    threadId,
    at,
    plan,
    socialRequest:{
      requesterKind:"person",
      text:requestText.trim(),
      ...(visitorPrincipal === null ? {} : { visitorPrincipal }),
    },
    observedContext:{
      currentSituation:structuredClone(situation),
      recentEncounterStories:structuredClone(recentEncounterStories),
      ...(visitorContinuity === null ? {} : { visitorContinuity:structuredClone(visitorContinuity) }),
    },
    body,
    perceives:true,
    sourceStores,
    modelAdapter,
  });
}
