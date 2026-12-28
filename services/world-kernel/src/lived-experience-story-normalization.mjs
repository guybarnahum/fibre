// Role in Fibre: Stateless content-addressed IDs and Encounter Story /
// Visualization normalization for `LivedExperienceStore`.
// Keeps pure domain validation separate from SQLite persistence orchestration.
import { isWorldPersonEntity } from "./encounters.mjs";
import {
  assertId,
  assertNonEmpty,
  canonicalJson,
  sha256,
} from "./persistence-common.mjs";

export function digest(value) {
  return `sha256:${sha256(canonicalJson(value))}`;
}

export function encounterEventId(record) {
  return `enc_${sha256(canonicalJson({
    threadId:record.threadId,
    situationId:record.situationId,
    occurredAt:record.occurredAt,
    visitorUtterance:record.visitorUtterance,
    responseText:record.responseText,
  })).slice(0, 48)}`;
}

export function encounterStoryId(record) {
  return `story_${sha256(canonicalJson({
    occurredAt:record.occurredAt,
    threadPresence:record.threadPresence,
    story:record.story,
    sourceReferences:record.visualization?.visualizationSourceReferences ?? [],
  })).slice(0, 48)}`;
}

export function socialInteractionId(record) {
  return `social_${sha256(canonicalJson({
    occurredAt:record.occurredAt,
    initiatorThreadId:record.initiatorThreadId,
    recipientThreadId:record.recipientThreadId,
    initiatorSituationId:record.initiatorSituationId,
    recipientSituationId:record.recipientSituationId,
    requestText:record.requestText,
    responseDecision:record.responseDecision,
    responseExpression:record.responseExpression ?? null,
    suggestedAt:record.suggestedAt ?? null,
  })).slice(0, 48)}`;
}

export function threadExperienceId({ threadId, encounterRef }) {
  return `exp_${sha256(canonicalJson({ threadId, encounterRef })).slice(0, 48)}`;
}

export function journalEntryId({ threadId, aboutEventRef, writtenAt, entryText }) {
  return `journal_${sha256(canonicalJson({ threadId, aboutEventRef, writtenAt, entryText })).slice(0, 48)}`;
}

export function normalizeVisualization(candidate, participantIds) {
  if (candidate === null || typeof candidate !== "object" || Array.isArray(candidate)) {
    throw new TypeError("encounter visualization is required");
  }
  assertNonEmpty("encounter visualization.visualizationPrompt", candidate.visualizationPrompt);
  assertNonEmpty("encounter visualization.visualizationPromptDigest", candidate.visualizationPromptDigest);
  if (!candidate.visualizationPromptDigest.startsWith("sha256:")) {
    throw new TypeError("encounter visualization prompt digest is invalid");
  }
  if (!Array.isArray(candidate.visualizationSourceReferences)) {
    throw new TypeError("encounter visualization source references must be an array");
  }
  if (!Array.isArray(candidate.depictedThreadRefs)) {
    throw new TypeError("encounter visualization depicted Thread refs must be an array");
  }
  for (const ref of candidate.visualizationSourceReferences) {
    assertId("encounter visualization sourceReference", ref);
  }
  for (const threadId of candidate.depictedThreadRefs) {
    assertId("encounter visualization depictedThreadRef", threadId);
    if (!participantIds.has(threadId)) {
      throw new TypeError("depicted Thread must be present in Encounter Story");
    }
  }
  if (`sha256:${sha256(candidate.visualizationPrompt)}` !== candidate.visualizationPromptDigest) {
    throw new TypeError("encounter visualization prompt digest does not match prompt");
  }
  return {
    visualizationPrompt:candidate.visualizationPrompt,
    visualizationPromptDigest:candidate.visualizationPromptDigest,
    visualizationSourceReferences:[...new Set(candidate.visualizationSourceReferences)],
    depictedThreadRefs:[...new Set(candidate.depictedThreadRefs)],
  };
}

export function normalizeStory(candidate, participantIds) {
  if (candidate === null || typeof candidate !== "object" || Array.isArray(candidate)) {
    throw new TypeError("encounter story must be an object");
  }
  if (!Array.isArray(candidate.beats) || candidate.beats.length < 1) {
    throw new TypeError("encounter story requires at least one beat");
  }
  const continuationOfEncounterRef = candidate.continuationOfEncounterRef ?? null;
  if (continuationOfEncounterRef !== null) {
    assertId("encounter story.continuationOfEncounterRef", continuationOfEncounterRef);
  }
  return {
    storyVersion:candidate.storyVersion ?? "encounter-story-v0.1",
    ...(continuationOfEncounterRef === null ? {} : { continuationOfEncounterRef }),
    beats:candidate.beats.map((beat) => {
      if (beat === null || typeof beat !== "object" || Array.isArray(beat)) {
        throw new TypeError("encounter story beat must be an object");
      }
      // A stretch is a span of this Thread's own day, lived back at night
      // (lived-at-home-and-alone design, C); always its own.
      if (!["utterance","action","occurrence","stretch"].includes(beat.kind)) {
        throw new TypeError("encounter story beat kind is invalid");
      }
      if (beat.kind === "stretch" && (beat.actorThreadId ?? null) === null) {
        throw new TypeError("a stretch is the lived time of a present Thread");
      }
      if (beat.actorThreadId !== null && beat.actorThreadId !== undefined) {
        assertId("encounter story beat.actorThreadId", beat.actorThreadId);
        if (!participantIds.has(beat.actorThreadId)) {
          throw new TypeError("encounter story beat actor must be present");
        }
      }
      assertNonEmpty("encounter story beat.text", beat.text);
      const spokenText=beat.spokenText??null;
      if(spokenText!==null){
        if(beat.kind!=="utterance")
          throw new TypeError("only an utterance can contain spoken words");
        assertNonEmpty("encounter story beat.spokenText",spokenText);
      }
      const disclosesSpeakerName=beat.disclosesSpeakerName??false;
      if(typeof disclosesSpeakerName!=="boolean"
        ||(disclosesSpeakerName&&beat.kind!=="utterance")){
        throw new TypeError("self-introduction requires an actual spoken beat");
      }
      const completion=beat.completion??null;
      if(completion!==null){
        if(beat.kind!=="utterance"||completion!=="interrupted"){
          throw new TypeError("encounter story beat completion is invalid");
        }
      }
      // Proposing to meet, or agreeing to the other's proposal, is speech.
      const meeting=["proposesMeeting","agreesToMeet"].filter(key=>beat[key]===true);
      if(meeting.length>1||(meeting.length===1&&beat.kind!=="utterance"))
        throw new TypeError("proposing or agreeing to meet requires one spoken beat");
      // Taking up a thing at a place names the World holding it was.
      const holdingRef=beat.holdingRef??null;
      if(holdingRef!==null){
        if(beat.kind!=="action")throw new TypeError("only an action can take up a holding");
        assertId("encounter story beat.holdingRef",holdingRef);
      }
      // What an occurrence delivers may have an author who is not there: the
      // sender of a message. Named, so the one who reads it knows from whom.
      const authorThreadId=beat.authorThreadId??null;
      if(authorThreadId!==null){
        if(beat.kind!=="occurrence")throw new TypeError("only an occurrence can carry an absent author's words");
        assertId("encounter story beat.authorThreadId",authorThreadId);
      }
      // The World people an occurrence came from or showed (P2 "seen"), or
      // who were with the Thread in a stretch of its day (its household home).
      const featuring=beat.featuring??null;
      if(featuring!==null){
        const occurrence=beat.kind==="occurrence"&&(beat.actorThreadId??null)===null;
        if(!(occurrence||beat.kind==="stretch")||!Array.isArray(featuring)
          ||featuring.length===0||featuring.length>(occurrence?2:8)||!featuring.every(isWorldPersonEntity)
          ||new Set(featuring).size!==featuring.length){
          throw new TypeError("only a World occurrence or a stretch of a day can feature World people");
        }
      }
      // A pause: a non-verbal moment in talk (a smile, a nod, a doubt).
      const pause=beat.pause??false;
      if(typeof pause!=="boolean"||(pause&&beat.kind!=="action"))
        throw new TypeError("only an action can be a pause in talk");
      return {
        actorThreadId:beat.actorThreadId ?? null,
        kind:beat.kind,
        text:beat.text,
        ...(spokenText===null?{}:{spokenText}),
        ...(disclosesSpeakerName?{disclosesSpeakerName:true}:{}),
        ...(disclosesSpeakerName&&typeof beat.disclosedName==="string"
          ?{disclosedName:beat.disclosedName}:{}),
        ...(completion===null?{}:{completion}),
        ...(meeting.length===0?{}:{[meeting[0]]:true}),
        ...(holdingRef===null?{}:{holdingRef}),
        ...(pause?{pause:true}:{}),
        ...(authorThreadId===null?{}:{authorThreadId}),
        ...(featuring===null?{}:{featuring:[...featuring]}),
      };
    }),
  };
}
