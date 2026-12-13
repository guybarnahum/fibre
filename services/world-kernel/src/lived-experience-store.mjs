// Role in Fibre: Primary facade for Thread lived-experience persistence in World State.
// Owns append-only Encounter Stories, public encounter admissions/checkpoints/receipts,
// social interactions, observer attention, private Thread experiences, and legacy journals
// directly, and composes focused domain sub-stores for:
// - opportunities & ambience (`lived-experience-opportunities-store.mjs`)
// - consolidation & reflection (`lived-experience-consolidation-store.mjs`)
// - interests, skills, livelihood, regard & knowledge (`lived-experience-development-store.mjs`)
// - reading, closure, their-shoes, appointments & unified encounters (`lived-experience-reading-store.mjs`)
//
// Invariants enforced here:
// - Encounter Stories and social interactions are content-addressed, append-only, and idempotent.
// - Name disclosures are admitted only when verified in spoken attributed text (`spokenNameDisclosure`).
// - Private attention (`noticed` / `not_noticed`) and Thread experiences remain strictly observer-owned.
import {
  assertId,
  assertIsoTimestamp,
  assertNonEmpty,
  assertPlainObject,
  canonicalJson,
  sha256,
} from "./persistence-common.mjs";
import { migrateDatabase, translateStorageError } from "./persistence-sqlite.mjs";
import { createLivedExperienceTables } from "./lived-experience-schema.mjs";
import { openWorldStateDatabase, worldTableExists } from "./world-state-storage.mjs";
import { spokenNameDisclosure } from "./spoken-name.mjs";
import {
  recordInvitationRelationalActs,recordStoryRelationalActs,
} from "./relationship-doors.mjs";
import { createOpportunitiesStoreMethods } from "./lived-experience-opportunities-store.mjs";
import { createConsolidationStoreMethods } from "./lived-experience-consolidation-store.mjs";
import { createDevelopmentStoreMethods } from "./lived-experience-development-store.mjs";
import { createReadingStoreMethods } from "./lived-experience-reading-store.mjs";

// ---------------------------------------------------------------------------
// Deterministic Content-Addressed IDs & Story / Visualization Normalizers
// ---------------------------------------------------------------------------

function digest(value) {
  return `sha256:${sha256(canonicalJson(value))}`;
}

function encounterEventId(record) {
  return `enc_${sha256(canonicalJson({
    threadId:record.threadId,
    situationId:record.situationId,
    occurredAt:record.occurredAt,
    visitorUtterance:record.visitorUtterance,
    responseText:record.responseText,
  })).slice(0, 48)}`;
}

function encounterStoryId(record) {
  return `story_${sha256(canonicalJson({
    occurredAt:record.occurredAt,
    threadPresence:record.threadPresence,
    story:record.story,
    sourceReferences:record.visualization?.visualizationSourceReferences ?? [],
  })).slice(0, 48)}`;
}

function socialInteractionId(record) {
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

function threadExperienceId({ threadId, encounterRef }) {
  return `exp_${sha256(canonicalJson({ threadId, encounterRef })).slice(0, 48)}`;
}

function journalEntryId({ threadId, aboutEventRef, writtenAt, entryText }) {
  return `journal_${sha256(canonicalJson({ threadId, aboutEventRef, writtenAt, entryText })).slice(0, 48)}`;
}

function normalizeVisualization(candidate, participantIds) {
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

function normalizeStory(candidate, participantIds) {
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
      if (!["utterance","action","occurrence"].includes(beat.kind)) {
        throw new TypeError("encounter story beat kind is invalid");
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
      };
    }),
  };
}

export class LivedExperienceStore {
  #database;

  constructor(storage,{readOnly=false}={}) {
    this.#database = openWorldStateDatabase(storage, {
      readOnly,storeName:"LivedExperienceStore",
    });
    try {
      if(!readOnly && !storage.schemaReady){
        migrateDatabase(this.#database);
        this.#database.transaction(()=>createLivedExperienceTables(this.#database));
      }
      Object.assign(
        this,
        createOpportunitiesStoreMethods(this.#database, this),
        createConsolidationStoreMethods(this.#database),
        createDevelopmentStoreMethods(this.#database),
        createReadingStoreMethods(this.#database),
      );
    } catch (error) {
      this.#database.close();
      throw error;
    }
  }

  close() { this.#database.close(); }

  // ---------------------------------------------------------------------------
  // Encounter Stories & Public Visitor Admission / Checkpoint / Receipt Seams
  // ---------------------------------------------------------------------------

  recordEncounterStory(candidate,{uniquePlaceOccurrenceRef=null,followupAfterMs=null,publicRequest=null,publicCheckpoint=null}={}) {
    if(publicRequest!==null){
      assertId("public encounter requestId",publicRequest.requestId);
      assertId("public encounter threadId",publicRequest.threadId);
      assertNonEmpty("public encounter requestDigest",publicRequest.requestDigest);
      if(!publicRequest.requestDigest.startsWith("sha256:"))throw new TypeError("public encounter request digest is invalid");
      if(candidate.threadPresence?.length!==1||candidate.threadPresence[0].threadId!==publicRequest.threadId){
        throw new TypeError("public encounter admission must name its participating Thread");
      }
    }
    if(publicCheckpoint!==null){
      assertId("public checkpoint requestId",publicCheckpoint.requestId);
      assertId("public checkpoint threadId",publicCheckpoint.threadId);
      assertNonEmpty("public checkpoint requestDigest",publicCheckpoint.requestDigest);
      if(!publicCheckpoint.requestDigest.startsWith("sha256:")
        ||!Number.isSafeInteger(publicCheckpoint.position)
        ||publicCheckpoint.position<0){
        throw new TypeError("public encounter checkpoint identity is invalid");
      }
      if(candidate.threadPresence?.length!==1
        ||candidate.threadPresence[0].threadId!==publicCheckpoint.threadId
        ||(publicCheckpoint.position===0&&(
          publicRequest?.requestId!==publicCheckpoint.requestId
          ||publicRequest.requestDigest!==publicCheckpoint.requestDigest))
        ||(publicCheckpoint.position>0&&publicRequest!==null)){
        throw new TypeError("public checkpoint must continue its admitted request");
      }
    }
    assertIsoTimestamp("encounter story.occurredAt", candidate.occurredAt);
    if(followupAfterMs!==null&&(
      uniquePlaceOccurrenceRef===null||!Number.isSafeInteger(followupAfterMs)
      ||followupAfterMs<60_000||followupAfterMs>3_600_000
    )){
      throw new TypeError("World follow-up requires shared place and 1-60 minute delay");
    }
    if(uniquePlaceOccurrenceRef!==null){
      assertId("shared occurrence placeRef",uniquePlaceOccurrenceRef);
      if(candidate.story?.beats?.length!==1
        ||candidate.story.beats[0]?.kind!=="occurrence"
        ||candidate.story.beats[0]?.actorThreadId!==null
        ||!candidate.visualization?.visualizationSourceReferences?.includes(uniquePlaceOccurrenceRef)){
        throw new TypeError("shared occurrence must be one place-grounded objective beat");
      }
    }
    if (!Array.isArray(candidate.threadPresence)||candidate.threadPresence.length<1){
      throw new TypeError("encounter story requires a potentially perceiving Thread");
    }
    const participantIds = new Set();
    const threadPresence = candidate.threadPresence.map((participant) => {
      if (participant === null || typeof participant !== "object" || Array.isArray(participant)) {
        throw new TypeError("encounter story Thread presence must be an object");
      }
      assertId("encounter story presence.threadId", participant.threadId);
      assertId("encounter story presence.situationId", participant.situationId);
      if (participantIds.has(participant.threadId)) throw new TypeError("encounter story Thread presence is duplicated");
      participantIds.add(participant.threadId);
      return { threadId:participant.threadId, situationId:participant.situationId };
    });
    const story = normalizeStory(candidate.story, participantIds);
    for(const beat of story.beats){
      if(!beat.disclosesSpeakerName)continue;
      const speaker=this.#database.prepare(`
        SELECT state_json FROM threads WHERE thread_id=?
      `).get(beat.actorThreadId);
      const name=speaker===undefined?null:JSON.parse(speaker.state_json)
        .identity?.name;
      // World only admits the name part present in spoken, attributed words.
      const heard=spokenNameDisclosure(beat.spokenText??beat.text,name);
      if(heard===null){
        delete beat.disclosesSpeakerName;
        delete beat.disclosedName;
      }else{
        beat.disclosedName=heard;
      }
    }
    const visualization = normalizeVisualization(candidate.visualization, participantIds);
    const normalized = { occurredAt:candidate.occurredAt, threadPresence, story, visualization };
    const encounterId = encounterStoryId(normalized);
    const record = { encounterId, ...normalized };
    const recordDigest = digest(record);

    try {
      return this.#database.transaction(() => {
        if(publicRequest!==null){
          const previous=this.getPublicEncounterAdmission(publicRequest.requestId);
          if(previous!==null){
            if(previous.threadId!==publicRequest.threadId||previous.requestDigest!==publicRequest.requestDigest){
              throw new TypeError(`public encounter request ${publicRequest.requestId} conflicts with its existing admission`);
            }
            return this.getEncounterStory(previous.encounterRef);
          }
        }
        if(publicCheckpoint!==null&&publicCheckpoint.position>0){
          const admission=this.getPublicEncounterAdmission(publicCheckpoint.requestId);
          if(admission===null
            ||admission.threadId!==publicCheckpoint.threadId
            ||admission.requestDigest!==publicCheckpoint.requestDigest){
            throw new TypeError("public checkpoint has no matching admitted request");
          }
          const latest=this.#database.prepare(`
            SELECT position,encounter_ref FROM public_encounter_checkpoints
            WHERE request_id=? ORDER BY position DESC LIMIT 1
          `).get(publicCheckpoint.requestId);
          if(latest===undefined)throw new TypeError("public checkpoint lost its first Story");
          if(latest.position>=publicCheckpoint.position){
            const saved=this.#database.prepare(`
              SELECT encounter_ref FROM public_encounter_checkpoints
              WHERE request_id=? AND position=?
            `).get(publicCheckpoint.requestId,publicCheckpoint.position);
            if(saved===undefined)throw new TypeError("public checkpoints are not contiguous");
            return this.getEncounterStory(saved.encounter_ref);
          }
          if(latest.position!==publicCheckpoint.position-1
            ||story.continuationOfEncounterRef!==latest.encounter_ref){
            throw new TypeError("public checkpoint must continue the last admitted Story");
          }
        }
        const admitRequest=()=>{
          if(publicRequest===null)return;
          this.#database.prepare(`
            INSERT INTO public_encounter_admissions(request_id,thread_id,request_digest,encounter_ref)
            VALUES(?,?,?,?)
          `).run(publicRequest.requestId,publicRequest.threadId,publicRequest.requestDigest,encounterId);
        };
        const admitCheckpoint=()=>{
          if(publicCheckpoint===null)return;
          this.#database.prepare(`
            INSERT INTO public_encounter_checkpoints(request_id,position,encounter_ref)
            VALUES(?,?,?)
          `).run(publicCheckpoint.requestId,publicCheckpoint.position,encounterId);
        };
        if(uniquePlaceOccurrenceRef!==null){
          const admitted=this.getSharedEnvironmentalStory({
            occurredAt:normalized.occurredAt,placeRef:uniquePlaceOccurrenceRef,
          });
          if(admitted!==null)return admitted;
        }
        if (story.continuationOfEncounterRef !== undefined) {
          const prior = this.#database.prepare(
            "SELECT occurred_at FROM encounter_story_records WHERE encounter_id=?",
          ).get(story.continuationOfEncounterRef);
          if (prior === undefined) {
            throw new TypeError(`continued Encounter Story ${story.continuationOfEncounterRef} was not found`);
          }
          if (Date.parse(prior.occurred_at) > Date.parse(normalized.occurredAt)) {
            throw new TypeError("Encounter Story continuation cannot point forward in time");
          }
          if(uniquePlaceOccurrenceRef!==null){
            const source=this.getEncounterStory(story.continuationOfEncounterRef);
            if(source.story.beats.length!==1||source.story.beats[0].kind!=="occurrence"
              ||!source.visualization.visualizationSourceReferences.includes(uniquePlaceOccurrenceRef)){
              throw new TypeError("World continuation requires an objective prior occurrence at the same place");
            }
          }
        }
        for (const participant of threadPresence) {
          const thread = this.#database.prepare(
            "SELECT 1 AS present FROM threads WHERE thread_id=?",
          ).get(participant.threadId);
          if (thread === undefined) throw new TypeError(`Thread ${participant.threadId} was not found`);
        }
        const prior = this.#database.prepare(
          "SELECT record_digest FROM encounter_story_records WHERE encounter_id=?",
        ).get(encounterId);
        if (prior !== undefined) {
          if (prior.record_digest !== recordDigest) throw new TypeError(`encounter story ${encounterId} conflicts`);
          admitRequest();
          admitCheckpoint();
          return record;
        }
        this.#database.prepare(`
          INSERT INTO encounter_story_records(
            encounter_id,occurred_at,story_json,visualization_prompt,visualization_prompt_digest,
            visualization_source_refs_json,depicted_thread_refs_json,record_digest
          ) VALUES (?,?,?,?,?,?,?,?)
        `).run(
          encounterId,
          normalized.occurredAt,
          canonicalJson(story),
          visualization.visualizationPrompt,
          visualization.visualizationPromptDigest,
          canonicalJson(visualization.visualizationSourceReferences),
          canonicalJson(visualization.depictedThreadRefs),
          recordDigest,
        );
        const insertPresence = this.#database.prepare(`
          INSERT INTO encounter_story_thread_presence(encounter_ref,thread_id,situation_id)
          VALUES (?,?,?)
        `);
        for (const participant of threadPresence) {
          insertPresence.run(encounterId,participant.threadId,participant.situationId);
        }
        const insertParticipation=this.#database.prepare(`
          INSERT INTO encounter_story_participation(encounter_ref,thread_id,utterances,interrupted,disclosed_name)
          VALUES (?,?,?,?,?)`);
        for(const [threadId,acted] of storyParticipation(story))
          insertParticipation.run(encounterId,threadId,acted.utterances,acted.interrupted,acted.disclosedName);
        recordStoryRelationalActs(this.#database,record);
        if(followupAfterMs!==null){
          const dueAt=new Date(Date.parse(normalized.occurredAt)+followupAfterMs).toISOString();
          this.#database.prepare(`
            INSERT INTO world_environment_followups(source_encounter_ref,place_ref,due_at)
            VALUES (?,?,?)
          `).run(encounterId,uniquePlaceOccurrenceRef,dueAt);
        }
        admitRequest();
        admitCheckpoint();
        return record;
      });
    } catch (error) { throw translateStorageError(error); }
  }

  getEncounterStory(encounterId, { required = true } = {}) {
    assertId("encounterId", encounterId);
    const row = this.#database.prepare(
      "SELECT encounter_id,occurred_at,story_json,visualization_prompt,visualization_prompt_digest,visualization_source_refs_json,depicted_thread_refs_json FROM encounter_story_records WHERE encounter_id=?",
    ).get(encounterId);
    if (row === undefined) {
      if (!required) return null;
      throw new TypeError(`encounter story ${encounterId} was not found`);
    }
    const threadPresence = this.#database.prepare(`
      SELECT thread_id,situation_id
      FROM encounter_story_thread_presence
      WHERE encounter_ref=?
      ORDER BY thread_id
    `).all(encounterId).map((participant) => ({
      threadId:participant.thread_id,
      situationId:participant.situation_id,
    }));
    return {
      encounterId:row.encounter_id,
      occurredAt:row.occurred_at,
      threadPresence,
      story:JSON.parse(row.story_json),
      visualization:{
        visualizationPrompt:row.visualization_prompt,
        visualizationPromptDigest:row.visualization_prompt_digest,
        visualizationSourceReferences:JSON.parse(row.visualization_source_refs_json),
        depictedThreadRefs:JSON.parse(row.depicted_thread_refs_json),
      },
    };
  }

  getPublicEncounterAdmission(requestId) {
    assertId("public encounter admission requestId",requestId);
    const row=this.#database.prepare(`
      SELECT request_id,thread_id,request_digest,encounter_ref
      FROM public_encounter_admissions WHERE request_id=?
    `).get(requestId);
    return row===undefined?null:{
      requestId:row.request_id,
      threadId:row.thread_id,
      requestDigest:row.request_digest,
      encounterRef:row.encounter_ref,
    };
  }

  listPublicEncounterCheckpointStories(requestId) {
    assertId("public checkpoint requestId",requestId);
    return this.#database.prepare(`
      SELECT encounter_ref FROM public_encounter_checkpoints
      WHERE request_id=? ORDER BY position
    `).all(requestId).map((row)=>this.getEncounterStory(row.encounter_ref));
  }

  getPublicEncounterReceipt(requestId, { required = false } = {}) {
    assertId("public encounter receipt requestId", requestId);
    const row = this.#database.prepare(
      "SELECT request_id,thread_id,request_digest,result_json,recorded_at FROM public_encounter_receipts WHERE request_id=?",
    ).get(requestId);
    if (row === undefined) {
      if (required) throw new TypeError(`public encounter receipt ${requestId} was not found`);
      return null;
    }
    return {
      requestId:row.request_id,
      threadId:row.thread_id,
      requestDigest:row.request_digest,
      result:JSON.parse(row.result_json),
      recordedAt:row.recorded_at,
    };
  }

  recordPublicEncounterReceipt(candidate) {
    assertId("public encounter receipt.requestId", candidate.requestId);
    assertId("public encounter receipt.threadId", candidate.threadId);
    assertNonEmpty("public encounter receipt.requestDigest", candidate.requestDigest);
    if (!candidate.requestDigest.startsWith("sha256:")) {
      throw new TypeError("public encounter receipt requestDigest is invalid");
    }
    assertIsoTimestamp("public encounter receipt.recordedAt", candidate.recordedAt);
    if (candidate.result === null || typeof candidate.result !== "object" || Array.isArray(candidate.result)) {
      throw new TypeError("public encounter receipt result must be an object");
    }
    const record = {
      requestId:candidate.requestId,
      threadId:candidate.threadId,
      requestDigest:candidate.requestDigest,
      result:structuredClone(candidate.result),
      recordedAt:candidate.recordedAt,
    };
    try {
      return this.#database.transaction(() => {
        const thread = this.#database.prepare(
          "SELECT 1 AS present FROM threads WHERE thread_id=?",
        ).get(record.threadId);
        if (thread === undefined) throw new TypeError(`Thread ${record.threadId} was not found`);

        const prior = this.getPublicEncounterReceipt(record.requestId);
        if (prior !== null) {
          if (prior.threadId !== record.threadId
            || prior.requestDigest !== record.requestDigest
            || canonicalJson(prior.result) !== canonicalJson(record.result)) {
            throw new TypeError(`public encounter receipt ${record.requestId} conflicts`);
          }
          return prior;
        }

        this.#database.prepare(`
          INSERT INTO public_encounter_receipts(
            request_id,thread_id,request_digest,result_json,recorded_at
          ) VALUES (?,?,?,?,?)
        `).run(
          record.requestId,
          record.threadId,
          record.requestDigest,
          canonicalJson(record.result),
          record.recordedAt,
        );
        return record;
      });
    } catch (error) { throw translateStorageError(error); }
  }

  // ---------------------------------------------------------------------------
  // Social Interactions, Co-Presence & Relationship Contact Queries
  // ---------------------------------------------------------------------------

  recordSocialInteraction(candidate) {
    assertIsoTimestamp("social interaction.occurredAt", candidate.occurredAt);
    assertId("social interaction.initiatorThreadId", candidate.initiatorThreadId);
    assertId("social interaction.recipientThreadId", candidate.recipientThreadId);
    if (candidate.initiatorThreadId === candidate.recipientThreadId) {
      throw new TypeError("social interaction requires two different Threads");
    }
    assertId("social interaction.initiatorSituationId", candidate.initiatorSituationId);
    assertId("social interaction.recipientSituationId", candidate.recipientSituationId);
    assertNonEmpty("social interaction.requestText", candidate.requestText);
    if (!["accept","decline","defer"].includes(candidate.responseDecision)) {
      throw new TypeError("social interaction responseDecision is invalid");
    }
    if (candidate.responseExpression !== null && candidate.responseExpression !== undefined) {
      assertNonEmpty("social interaction.responseExpression", candidate.responseExpression);
    }
    if (candidate.suggestedAt !== null && candidate.suggestedAt !== undefined) {
      assertIsoTimestamp("social interaction.suggestedAt", candidate.suggestedAt);
    }

    const normalized = {
      occurredAt:candidate.occurredAt,
      initiatorThreadId:candidate.initiatorThreadId,
      recipientThreadId:candidate.recipientThreadId,
      initiatorSituationId:candidate.initiatorSituationId,
      recipientSituationId:candidate.recipientSituationId,
      requestText:candidate.requestText,
      responseDecision:candidate.responseDecision,
      responseExpression:candidate.responseExpression ?? null,
      suggestedAt:candidate.suggestedAt ?? null,
    };
    const interactionId = socialInteractionId(normalized);
    const record = { interactionId, ...normalized };
    const recordDigest = digest(record);

    try {
      return this.#database.transaction(() => {
        for (const threadId of [record.initiatorThreadId,record.recipientThreadId]) {
          const thread = this.#database.prepare(
            "SELECT 1 AS present FROM threads WHERE thread_id=?",
          ).get(threadId);
          if (thread === undefined) throw new TypeError(`Thread ${threadId} was not found`);
        }
        const prior = this.#database.prepare(
          "SELECT record_digest FROM social_interaction_records WHERE interaction_id=?",
        ).get(interactionId);
        if (prior !== undefined) {
          if (prior.record_digest !== recordDigest) {
            throw new TypeError(`social interaction ${interactionId} conflicts`);
          }
          return record;
        }
        this.#database.prepare(`
          INSERT INTO social_interaction_records(
            interaction_id,occurred_at,initiator_thread_id,recipient_thread_id,
            initiator_situation_id,recipient_situation_id,request_text,response_decision,
            response_expression,suggested_at,record_digest
          ) VALUES (?,?,?,?,?,?,?,?,?,?,?)
        `).run(
          record.interactionId,record.occurredAt,record.initiatorThreadId,record.recipientThreadId,
          record.initiatorSituationId,record.recipientSituationId,record.requestText,record.responseDecision,
          record.responseExpression,record.suggestedAt,recordDigest,
        );
        recordInvitationRelationalActs(this.#database,record);
        return record;
      });
    } catch (error) { throw translateStorageError(error); }
  }

  listSocialInteractions(threadId, { withThreadId = null, limit = 8, newestFirst = true } = {}) {
    assertId("social interaction threadId", threadId);
    if (withThreadId !== null) assertId("social interaction withThreadId", withThreadId);
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100) {
      throw new TypeError("social interaction limit must be 1-100");
    }
    if (typeof newestFirst !== "boolean") throw new TypeError("social interaction newestFirst must be boolean");

    const rows = this.#database.prepare(`
      SELECT interaction_id,occurred_at,initiator_thread_id,recipient_thread_id,
        initiator_situation_id,recipient_situation_id,request_text,response_decision,
        response_expression,suggested_at
      FROM social_interaction_records
      WHERE (initiator_thread_id=? OR recipient_thread_id=?)
        AND (? IS NULL OR initiator_thread_id=? OR recipient_thread_id=?)
      ORDER BY occurred_at ${newestFirst?"DESC":"ASC"}, interaction_id ${newestFirst?"DESC":"ASC"}
      LIMIT ?
    `).all(threadId,threadId,withThreadId,withThreadId,withThreadId,limit).map((row) => ({
      interactionId:row.interaction_id,
      occurredAt:row.occurred_at,
      initiatorThreadId:row.initiator_thread_id,
      recipientThreadId:row.recipient_thread_id,
      initiatorSituationId:row.initiator_situation_id,
      recipientSituationId:row.recipient_situation_id,
      requestText:row.request_text,
      responseDecision:row.response_decision,
      responseExpression:row.response_expression,
      suggestedAt:row.suggested_at,
    }));
    return rows;
  }

  // A prior accepted exchange alone is not acquaintance. Both people
  // must also share a later admitted spoken Encounter Story.
  hasMetEncounter(observerId,otherId,{before}={}){
    assertId("known person observer",observerId);
    assertId("known person candidate",otherId);
    assertIsoTimestamp("known person before",before);
    return this.#database.prepare(`
      SELECT 1 FROM social_interaction_records i
      WHERE i.response_decision='accept' AND i.occurred_at<?
        AND ((i.initiator_thread_id=? AND i.recipient_thread_id=?)
          OR (i.initiator_thread_id=? AND i.recipient_thread_id=?))
        AND EXISTS (
          SELECT 1 FROM encounter_story_records e
          JOIN encounter_story_thread_presence p1
            ON p1.encounter_ref=e.encounter_id AND p1.thread_id=?
          JOIN encounter_story_thread_presence p2
            ON p2.encounter_ref=e.encounter_id AND p2.thread_id=?
          WHERE e.occurred_at=i.occurred_at
            AND EXISTS (
              SELECT 1 FROM json_each(e.story_json,'$.beats') beat
              WHERE json_extract(beat.value,'$.kind')='utterance'
            )
        ) LIMIT 1
    `).get(before,observerId,otherId,otherId,observerId,observerId,otherId)!==undefined;
  }

  // Conversations this Thread took part in: it spoke and someone spoke with it.
  // A one-shot small act holds one speaker, so a greeting alone never qualifies.
  listReciprocalConversations(threadId,{since,until,limit=8}={}){
    assertId("Reciprocal conversation threadId",threadId);
    assertIsoTimestamp("Reciprocal conversation since",since);
    assertIsoTimestamp("Reciprocal conversation until",until);
    if(!Number.isSafeInteger(limit)||limit<1||limit>32){
      throw new TypeError("Reciprocal conversation limit must be 1-32");
    }
    return this.#database.prepare(`
      SELECT own.encounter_ref AS encounterRef,own.occurred_at AS occurredAt
      FROM thread_encounter_story_timeline own
      JOIN encounter_story_records e ON e.encounter_id=own.encounter_ref
      WHERE own.thread_id=? AND own.occurred_at BETWEEN ? AND ?
        AND EXISTS (SELECT 1 FROM json_each(e.story_json,'$.beats') beat
          WHERE json_extract(beat.value,'$.kind')='utterance'
            AND json_extract(beat.value,'$.actorThreadId')=?)
        AND EXISTS (SELECT 1 FROM json_each(e.story_json,'$.beats') beat
          WHERE json_extract(beat.value,'$.kind')='utterance'
            AND json_extract(beat.value,'$.actorThreadId')<>?)
      ORDER BY own.occurred_at DESC,own.encounter_ref DESC
      LIMIT ?
    `).all(threadId,since,until,threadId,threadId,limit);
  }

  // Lived social exposure in a window, newest first: each conversation the
  // Thread spoke in (with how many turns passed and who else spoke) and each
  // message it sent or received. Facts for the social Body; no judgment.
  listSocialExposures(threadId,{since,until,limit=16}={}){
    assertId("social exposure threadId",threadId);
    assertIsoTimestamp("social exposure since",since);
    assertIsoTimestamp("social exposure until",until);
    if(!Number.isSafeInteger(limit)||limit<1||limit>32)throw new TypeError("social exposure limit must be 1-32");
    const talk=this.#database.prepare(`
      SELECT own.encounter_ref AS ref,own.occurred_at AS at,e.story_json AS story
      FROM thread_encounter_story_timeline own
      JOIN encounter_story_records e ON e.encounter_id=own.encounter_ref
      WHERE own.thread_id=? AND own.occurred_at BETWEEN ? AND ?
        AND EXISTS (SELECT 1 FROM json_each(e.story_json,'$.beats') beat
          WHERE json_extract(beat.value,'$.kind')='utterance'
            AND json_extract(beat.value,'$.actorThreadId')=?)
      ORDER BY own.occurred_at DESC,own.encounter_ref DESC LIMIT ?
    `).all(threadId,since,until,threadId,limit).map(row=>{
      const spoken=JSON.parse(row.story).beats.filter(beat=>beat.kind==="utterance");
      const other=spoken.find(beat=>beat.actorThreadId!==threadId)??null;
      return {kind:"conversation",ref:row.ref,at:row.at,turns:spoken.length,
        otherThreadId:other?.actorThreadId??null};
    });
    const messages=!worldTableExists(this.#database,"thread_contact_messages")?[]:this.#database.prepare(`
      SELECT message_id AS ref,sent_at AS at,sender_thread_id AS sender,recipient_party_id AS recipient,
        recipient_kind AS recipientKind
      FROM thread_contact_messages
      WHERE (sender_thread_id=? OR (recipient_kind='thread' AND recipient_party_id=?))
        AND sent_at BETWEEN ? AND ?
      ORDER BY sent_at DESC,message_id DESC LIMIT ?
    `).all(threadId,threadId,since,until,limit).map(row=>{
      const other=row.sender===threadId?row.recipient:row.sender;
      return {kind:"message",ref:row.ref,at:row.at,turns:1,
        otherThreadId:other.startsWith("thr_")?other:null};
    });
    return Object.freeze([...talk,...messages]
      .sort((a,b)=>b.at.localeCompare(a.at)||b.ref.localeCompare(a.ref)).slice(0,limit)
      .map(item=>Object.freeze(item)));
  }

  // The relational acts World recorded between two Threads before a time,
  // newest first: facts (offered, accepted, declined, kept, broken, …), each
  // by the Thread that did it.
  listPairActs(threadId,otherThreadId,{before,limit=48}={}){
    assertId("relational acts Thread",threadId);
    assertId("relational acts person",otherThreadId);
    assertIsoTimestamp("relational acts before",before);
    if(!Number.isSafeInteger(limit)||limit<1||limit>96)throw new TypeError("relational acts must be bounded");
    if(threadId===otherThreadId||!worldTableExists(this.#database,"relationship_ledger"))return Object.freeze([]);
    const [a,b]=threadId<otherThreadId?[threadId,otherThreadId]:[otherThreadId,threadId];
    return Object.freeze(this.#database.prepare(`
      SELECT door,kind,actor_thread_id AS actorThreadId,occurred_at AS occurredAt FROM relationship_ledger
      WHERE thread_a=? AND thread_b=? AND occurred_at<?
      ORDER BY occurred_at DESC LIMIT ?
    `).all(a,b,before,limit).map(row=>Object.freeze({...row})));
  }

  // The doors two Threads have open to each other at a time: facts, for the
  // social Body's bond (ADR-0036 R2).
  // Who this Thread has been in a Story with since a moment (presence): the
  // people it has seen during a visit.
  listSeenSince(threadId,{since}={}){
    assertId("seen-since Thread",threadId);
    assertIsoTimestamp("seen since",since);
    return Object.freeze(this.#database.prepare(`
      SELECT DISTINCT other.thread_id AS threadId
      FROM thread_encounter_story_timeline own
      JOIN encounter_story_thread_presence other ON other.encounter_ref=own.encounter_ref
      WHERE own.thread_id=? AND own.occurred_at>=? AND other.thread_id<>?
      LIMIT 16
    `).all(threadId,since,threadId).map(row=>row.threadId));
  }

  listOpenDoors(threadId,otherThreadId,{before}={}){
    assertId("open doors Thread",threadId);
    assertId("open doors person",otherThreadId);
    assertIsoTimestamp("open doors before",before);
    if(threadId===otherThreadId||!worldTableExists(this.#database,"relationship_doors"))return Object.freeze([]);
    const [a,b]=threadId<otherThreadId?[threadId,otherThreadId]:[otherThreadId,threadId];
    return Object.freeze(this.#database.prepare(`
      SELECT door FROM relationship_doors WHERE thread_a=? AND thread_b=? AND opened_at<? ORDER BY door
    `).all(a,b,before).map(row=>row.door));
  }

  // What this Thread has lived with another, newest first, for the social
  // Body: Stories with both present that it noticed or in which both spoke
  // (a conversation, with its turns), and messages between them. The most
  // recent are enough: past sixty-odd contacts a person is fully known.
  listSharedContact(threadId,otherThreadId,{before,limit=64}={}){
    assertId("shared contact Thread",threadId);
    assertId("shared contact person",otherThreadId);
    assertIsoTimestamp("shared contact before",before);
    if(!Number.isSafeInteger(limit)||limit<1||limit>96)throw new TypeError("shared contact must be bounded");
    const stories=this.#database.prepare(`
      SELECT t.occurred_at AS at,
        COALESCE(own.utterances,0) AS mine,COALESCE(theirs_.utterances,0) AS theirs,
        COALESCE(own.interrupted,0) AS mineCut,COALESCE(theirs_.interrupted,0) AS theirsCut,
        (SELECT COUNT(*) FROM encounter_story_thread_presence present WHERE present.encounter_ref=t.encounter_ref) AS present
      FROM thread_encounter_story_timeline t
      JOIN encounter_story_thread_presence other
        ON other.encounter_ref=t.encounter_ref AND other.thread_id=?
      LEFT JOIN encounter_story_participation own
        ON own.encounter_ref=t.encounter_ref AND own.thread_id=t.thread_id
      LEFT JOIN encounter_story_participation theirs_
        ON theirs_.encounter_ref=t.encounter_ref AND theirs_.thread_id=other.thread_id
      LEFT JOIN thread_encounter_attention a
        ON a.encounter_ref=t.encounter_ref AND a.thread_id=t.thread_id
      WHERE t.thread_id=? AND t.occurred_at<?
        AND (a.outcome='noticed' OR (mine>0 AND theirs>0))
      ORDER BY t.occurred_at DESC LIMIT ?
    `).all(otherThreadId,threadId,before,limit)
      .map(row=>row.mine>0&&row.theirs>0
        ?{at:row.at,kind:"conversation",turns:row.mine+row.theirs,
          interrupted:{me:row.mineCut,them:row.theirsCut},witnesses:Math.max(0,row.present-2)}
        :{at:row.at,kind:"noticed",turns:0});
    const messages=!worldTableExists(this.#database,"thread_contact_messages")?[]:this.#database.prepare(`
      SELECT sent_at AS at FROM thread_contact_messages
      WHERE ((sender_thread_id=? AND recipient_party_id=?) OR (sender_thread_id=? AND recipient_party_id=?))
        AND sent_at<?
      ORDER BY sent_at DESC LIMIT ?
    `).all(threadId,otherThreadId,otherThreadId,threadId,before,limit).map(row=>({at:row.at,kind:"message",turns:1}));
    return Object.freeze([...stories,...messages].sort((a,b)=>b.at.localeCompare(a.at)).slice(0,limit)
      .map(item=>Object.freeze(item)));
  }

  listAcceptedHumanMeetings(threadId,{since,until,limit=8}={}){
    assertId("Human meeting threadId",threadId);
    assertIsoTimestamp("Human meeting since",since);
    assertIsoTimestamp("Human meeting until",until);
    if(!Number.isSafeInteger(limit)||limit<1||limit>32){
      throw new TypeError("Human meeting limit must be 1-32");
    }
    return this.#database.prepare(`
      SELECT a.encounter_ref AS encounterRef,e.occurred_at AS occurredAt
      FROM public_encounter_admissions a
      JOIN encounter_story_records e ON e.encounter_id=a.encounter_ref
      WHERE a.thread_id=? AND e.occurred_at BETWEEN ? AND ?
      ORDER BY e.occurred_at DESC,e.encounter_id DESC
      LIMIT ?
    `).all(threadId,since,until,limit);
  }

  // ---------------------------------------------------------------------------
  // Observer-Owned Attention & Private Thread Experience
  // ---------------------------------------------------------------------------

  recordThreadExperience(candidate) {
    assertId("Thread experience.threadId", candidate.threadId);
    assertId("Thread experience.encounterRef", candidate.encounterRef);
    assertId("Thread experience.situationId", candidate.situationId);
    assertIsoTimestamp("Thread experience.occurredAt", candidate.occurredAt);
    if (candidate.experienceText !== null && candidate.experienceText !== undefined) {
      assertNonEmpty("Thread experience.experienceText", candidate.experienceText);
    }
    const normalizedCandidate = {
      threadId: candidate.threadId,
      encounterRef: candidate.encounterRef,
      situationId: candidate.situationId,
      occurredAt: candidate.occurredAt,
      experienceText: candidate.experienceText ?? null,
    };
    const experienceId = threadExperienceId(normalizedCandidate);
    const record = { experienceId, ...normalizedCandidate };
    const recordDigest = digest(record);

    try {
      return this.#database.transaction(() => {
        const presence = this.#database.prepare(`
          SELECT situation_id FROM encounter_story_thread_presence
          WHERE encounter_ref=? AND thread_id=?
        `).get(normalizedCandidate.encounterRef, normalizedCandidate.threadId);
        if (presence === undefined) throw new TypeError("Thread experience requires admitted encounter presence");
        if (presence.situation_id !== normalizedCandidate.situationId) {
          throw new TypeError("Thread experience situation does not match encounter presence");
        }
        const encounter = this.#database.prepare(
          "SELECT occurred_at FROM encounter_story_records WHERE encounter_id=?",
        ).get(normalizedCandidate.encounterRef);
        if (encounter === undefined) throw new TypeError(`encounter story ${normalizedCandidate.encounterRef} was not found`);
        if (encounter.occurred_at !== normalizedCandidate.occurredAt) {
          throw new TypeError("Thread experience time must match encounter story");
        }
        const prior = this.#database.prepare(
          "SELECT record_digest FROM thread_encounter_experiences WHERE experience_id=?",
        ).get(experienceId);
        if (prior !== undefined) {
          if (prior.record_digest !== recordDigest) throw new TypeError(`Thread experience ${experienceId} conflicts`);
          return record;
        }
        this.#database.prepare(`
          INSERT INTO thread_encounter_experiences(
            experience_id,thread_id,encounter_ref,situation_id,occurred_at,experience_text,record_digest
          ) VALUES (?,?,?,?,?,?,?)
        `).run(
          experienceId,normalizedCandidate.threadId,normalizedCandidate.encounterRef,
          normalizedCandidate.situationId,normalizedCandidate.occurredAt,
          normalizedCandidate.experienceText,recordDigest,
        );
        return record;
      });
    } catch (error) { throw translateStorageError(error); }
  }

  getThreadExperience(experienceId,{required=true}={}) {
    assertId("Thread experienceId",experienceId);
    const row=this.#database.prepare(`
      SELECT experience_id,thread_id,encounter_ref,situation_id,occurred_at,experience_text
      FROM thread_encounter_experiences
      WHERE experience_id=?
    `).get(experienceId);
    if(row===undefined){
      if(!required)return null;
      throw new TypeError(`Thread experience ${experienceId} was not found`);
    }
    return {
      experienceId:row.experience_id,
      threadId:row.thread_id,
      encounterRef:row.encounter_ref,
      situationId:row.situation_id,
      occurredAt:row.occurred_at,
      experienceText:row.experience_text,
    };
  }

  getThreadEncounterAttention(threadId, encounterRef) {
    assertId("attention threadId", threadId);
    assertId("attention encounterRef", encounterRef);
    const row = this.#database.prepare(`
      SELECT thread_id,encounter_ref,situation_id,occurred_at,outcome,passed_reason
      FROM thread_encounter_attention
      WHERE thread_id=? AND encounter_ref=?
    `).get(threadId,encounterRef);
    if (row === undefined) return null;
    const experience = row.outcome === "noticed"
      ? this.#database.prepare(`
          SELECT experience_id,thread_id,encounter_ref,situation_id,occurred_at,experience_text
          FROM thread_encounter_experiences
          WHERE thread_id=? AND encounter_ref=?
        `).get(threadId,encounterRef)
      : null;
    if (row.outcome === "noticed" && experience === undefined) {
      throw new TypeError("noticed encounter is missing Thread Experience");
    }
    return {
      threadId:row.thread_id,
      encounterRef:row.encounter_ref,
      situationId:row.situation_id,
      occurredAt:row.occurred_at,
      outcome:row.outcome,
      passedReason:row.passed_reason,
      experience:experience === null ? null : {
        experienceId:experience.experience_id,
        threadId:experience.thread_id,
        encounterRef:experience.encounter_ref,
        situationId:experience.situation_id,
        occurredAt:experience.occurred_at,
        experienceText:experience.experience_text,
      },
    };
  }

  recordThreadEncounterAttention(candidate) {
    assertId("attention.threadId", candidate.threadId);
    assertId("attention.encounterRef", candidate.encounterRef);
    assertId("attention.situationId", candidate.situationId);
    assertIsoTimestamp("attention.occurredAt", candidate.occurredAt);
    if (!["noticed","not_noticed"].includes(candidate.outcome)) {
      throw new TypeError("attention outcome is invalid");
    }
    if (candidate.outcome === "noticed") assertNonEmpty("attention.experienceText", candidate.experienceText);
    if (candidate.outcome === "not_noticed" && candidate.experienceText !== null) {
      throw new TypeError("not_noticed cannot carry experience text");
    }
    const passedReason=candidate.passedReason??null;
    if(passedReason!==null){
      if(candidate.outcome!=="not_noticed")
        throw new TypeError("noticed cannot carry a passed reason");
      assertNonEmpty("attention.passedReason",passedReason);
      if(passedReason.length>300)throw new TypeError("attention.passedReason exceeds 300 characters");
    }
    const attention = {
      threadId:candidate.threadId,
      encounterRef:candidate.encounterRef,
      situationId:candidate.situationId,
      occurredAt:candidate.occurredAt,
      outcome:candidate.outcome,
    };
    // Preserve the historical digest contract: this private explanation
    // is not part of the immutable attention identity or replay digest.
    const attentionDigest = digest(attention);

    try {
      return this.#database.transaction(() => {
        const presence = this.#database.prepare(`
          SELECT situation_id FROM encounter_story_thread_presence
          WHERE encounter_ref=? AND thread_id=?
        `).get(candidate.encounterRef,candidate.threadId);
        if (presence === undefined) throw new TypeError("attention requires admitted encounter presence");
        if (presence.situation_id !== candidate.situationId) {
          throw new TypeError("attention situation does not match encounter presence");
        }
        const encounter = this.#database.prepare(
          "SELECT occurred_at FROM encounter_story_records WHERE encounter_id=?",
        ).get(candidate.encounterRef);
        if (encounter === undefined || encounter.occurred_at !== candidate.occurredAt) {
          throw new TypeError("attention time must match Encounter Story");
        }

        const prior = this.#database.prepare(`
          SELECT record_digest,passed_reason FROM thread_encounter_attention
          WHERE thread_id=? AND encounter_ref=?
        `).get(candidate.threadId,candidate.encounterRef);
        if (prior !== undefined) {
          if (prior.record_digest !== attentionDigest||prior.passed_reason!==passedReason)
            throw new TypeError("encounter attention conflicts");
          return this.getThreadEncounterAttention(candidate.threadId,candidate.encounterRef);
        }

        this.#database.prepare(`
          INSERT INTO thread_encounter_attention(
            thread_id,encounter_ref,situation_id,occurred_at,outcome,passed_reason,record_digest
          ) VALUES (?,?,?,?,?,?,?)
        `).run(
          candidate.threadId,candidate.encounterRef,candidate.situationId,
          candidate.occurredAt,candidate.outcome,passedReason,attentionDigest,
        );

        let experience = null;
        if (candidate.outcome === "noticed") {
          const experienceId = threadExperienceId(candidate);
          const experienceRecord = {
            experienceId,
            threadId:candidate.threadId,
            encounterRef:candidate.encounterRef,
            situationId:candidate.situationId,
            occurredAt:candidate.occurredAt,
            experienceText:candidate.experienceText,
          };
          this.#database.prepare(`
            INSERT INTO thread_encounter_experiences(
              experience_id,thread_id,encounter_ref,situation_id,occurred_at,experience_text,record_digest
            ) VALUES (?,?,?,?,?,?,?)
          `).run(
            experienceId,candidate.threadId,candidate.encounterRef,candidate.situationId,
            candidate.occurredAt,candidate.experienceText,digest(experienceRecord),
          );
          experience = experienceRecord;
        }

        return { ...attention,passedReason, experience };
      });
    } catch (error) { throw translateStorageError(error); }
  }


  // ---------------------------------------------------------------------------
  // Direct Lived Encounters, Journals & Bounded Observatory Inspections
  // ---------------------------------------------------------------------------

  recordEncounter(candidate) {
    assertId("encounter.threadId", candidate.threadId);
    assertId("encounter.situationId", candidate.situationId);
    assertIsoTimestamp("encounter.occurredAt", candidate.occurredAt);
    assertNonEmpty("encounter.visitorUtterance", candidate.visitorUtterance);
    assertNonEmpty("encounter.responseText", candidate.responseText);
    const core = {
      threadId:candidate.threadId,
      situationId:candidate.situationId,
      occurredAt:candidate.occurredAt,
      visitorUtterance:candidate.visitorUtterance,
      responseText:candidate.responseText,
    };
    const eventId = encounterEventId(core);
    const record = { eventId, ...core };
    const recordDigest = digest(record);

    try {
      return this.#database.transaction(() => {
        const thread = this.#database.prepare(
          "SELECT 1 AS present FROM threads WHERE thread_id=?",
        ).get(core.threadId);
        if (thread === undefined) throw new TypeError(`Thread ${core.threadId} was not found`);
        const prior = this.#database.prepare(
          "SELECT record_digest FROM lived_encounter_records WHERE event_id=?",
        ).get(eventId);
        if (prior !== undefined) {
          if (prior.record_digest !== recordDigest) throw new TypeError(`encounter ${eventId} conflicts with its existing record`);
          return record;
        }
        this.#database.prepare(`
          INSERT INTO lived_encounter_records(
            event_id,thread_id,situation_id,occurred_at,visitor_utterance,response_text,record_digest
          ) VALUES (?,?,?,?,?,?,?)
        `).run(
          eventId,core.threadId,core.situationId,core.occurredAt,
          core.visitorUtterance,core.responseText,recordDigest,
        );
        return record;
      });
    } catch (error) { throw translateStorageError(error); }
  }

  recordJournalEntry(candidate) {
    assertId("journal.threadId", candidate.threadId);
    assertId("journal.aboutEventRef", candidate.aboutEventRef);
    assertIsoTimestamp("journal.writtenAt", candidate.writtenAt);
    assertNonEmpty("journal.entryText", candidate.entryText);
    const core = {
      threadId: candidate.threadId,
      aboutEventRef: candidate.aboutEventRef,
      writtenAt: candidate.writtenAt,
      entryText: candidate.entryText,
    };
    const journalEntryIdValue = journalEntryId(core);
    const record = { journalEntryId:journalEntryIdValue, ...core };
    const recordDigest = digest(record);

    try {
      return this.#database.transaction(() => {
        const encounter = this.#database.prepare(
          "SELECT thread_id,occurred_at FROM lived_encounter_records WHERE event_id=?",
        ).get(core.aboutEventRef);
        if (encounter === undefined) throw new TypeError(`journal event ${core.aboutEventRef} was not found`);
        if (encounter.thread_id !== core.threadId) {
          throw new TypeError("journal entry cannot cite another Thread's encounter");
        }
        if (Date.parse(core.writtenAt) < Date.parse(encounter.occurred_at)) {
          throw new TypeError("journal entry cannot predate its encounter");
        }
        const prior = this.#database.prepare(
          "SELECT journal_entry_id,entry_text,written_at FROM thread_journal_entries WHERE thread_id=? AND about_event_ref=?",
        ).get(core.threadId, core.aboutEventRef);
        if (prior !== undefined) {
          if (prior.journal_entry_id !== journalEntryIdValue
            || prior.entry_text !== core.entryText
            || prior.written_at !== core.writtenAt) {
            throw new TypeError(`encounter ${core.aboutEventRef} already has a different journal entry`);
          }
          return record;
        }
        this.#database.prepare(`
          INSERT INTO thread_journal_entries(
            journal_entry_id,thread_id,about_event_ref,written_at,entry_text,record_digest
          ) VALUES (?,?,?,?,?,?)
        `).run(
          journalEntryIdValue,core.threadId,core.aboutEventRef,
          core.writtenAt,core.entryText,recordDigest,
        );
        return record;
      });
    } catch (error) { throw translateStorageError(error); }
  }

  // One bounded newest-first operator read: story, presence, this Thread's
  // experienced attention, enacted situation and World follow-up are joined
  // after selecting the recent stories. No per-story store calls.
  inspectRecentEncounterStories(threadId,{limit=12}={}){
    assertId("story inspection Thread",threadId);
    if(!Number.isSafeInteger(limit)||limit<1||limit>24){
      throw new TypeError("recent story inspection must be bounded");
    }
    const rows=this.#database.prepare(`
      WITH recent AS (
        SELECT e.* FROM thread_encounter_story_timeline own
        JOIN encounter_story_records e ON e.encounter_id=own.encounter_ref
        WHERE own.thread_id=?
        ORDER BY own.occurred_at DESC,own.encounter_ref DESC LIMIT ?
      )
      SELECT e.*,
        p.thread_id AS participant_thread_id,p.situation_id AS participant_situation_id,
        sit.record_json AS situation_json,
        a.situation_id AS attention_situation_id,a.occurred_at AS attention_at,
        a.outcome AS attention_outcome,a.passed_reason AS attention_passed_reason,
        x.experience_id,x.situation_id AS experience_situation_id,
        x.occurred_at AS experience_at,x.experience_text,
        f.place_ref AS followup_place,f.due_at AS followup_due,
        f.decision_json AS followup_decision,
        f.result_encounter_ref AS followup_result,f.completed_at AS followup_completed,
        c.encounter_id AS continuation_id,c.occurred_at AS continuation_at,
        c.story_json AS continuation_story,
        c.visualization_prompt AS continuation_prompt,
        c.visualization_prompt_digest AS continuation_digest,
        c.visualization_source_refs_json AS continuation_sources,
        c.depicted_thread_refs_json AS continuation_depicted,
        cp.thread_id AS continuation_thread_id,cp.situation_id AS continuation_situation_id
      FROM recent e
      JOIN encounter_story_thread_presence p ON p.encounter_ref=e.encounter_id
      LEFT JOIN encounter_story_thread_presence own
        ON own.encounter_ref=e.encounter_id AND own.thread_id=?
      LEFT JOIN current_situation_records sit ON sit.situation_id=own.situation_id
      LEFT JOIN thread_encounter_attention a
        ON a.encounter_ref=e.encounter_id AND a.thread_id=?
      LEFT JOIN thread_encounter_experiences x
        ON x.encounter_ref=e.encounter_id AND x.thread_id=?
      LEFT JOIN world_environment_followups f ON f.source_encounter_ref=e.encounter_id
      LEFT JOIN encounter_story_records c ON c.encounter_id=f.result_encounter_ref
      LEFT JOIN encounter_story_thread_presence cp ON cp.encounter_ref=c.encounter_id
      ORDER BY e.occurred_at DESC,e.encounter_id DESC,p.thread_id,cp.thread_id
    `).all(threadId,limit,threadId,threadId,threadId);
    const stories=new Map();
    for(const row of rows){
      let story=stories.get(row.encounter_id);
      if(story===undefined){
        if(row.attention_outcome==="noticed"&&row.experience_id===null){
          throw new TypeError("noticed encounter is missing Thread Experience");
        }
        const continuation=row.continuation_id===null?null:{
          encounterId:row.continuation_id,occurredAt:row.continuation_at,
          threadPresence:[],story:JSON.parse(row.continuation_story),
          visualization:{
            visualizationPrompt:row.continuation_prompt,
            visualizationPromptDigest:row.continuation_digest,
            visualizationSourceReferences:JSON.parse(row.continuation_sources),
            depictedThreadRefs:JSON.parse(row.continuation_depicted),
          },
        };
        story={
          encounterId:row.encounter_id,occurredAt:row.occurred_at,
          threadPresence:[],story:JSON.parse(row.story_json),
          visualization:{
            visualizationPrompt:row.visualization_prompt,
            visualizationPromptDigest:row.visualization_prompt_digest,
            visualizationSourceReferences:JSON.parse(row.visualization_source_refs_json),
            depictedThreadRefs:JSON.parse(row.depicted_thread_refs_json),
          },
          situation:row.situation_json===null?null:JSON.parse(row.situation_json),
          attention:row.attention_outcome===null?null:{
            threadId,encounterRef:row.encounter_id,
            situationId:row.attention_situation_id,occurredAt:row.attention_at,
            outcome:row.attention_outcome,
            passedReason:row.attention_passed_reason,
            experience:row.experience_id===null?null:{
              experienceId:row.experience_id,threadId,
              encounterRef:row.encounter_id,situationId:row.experience_situation_id,
              occurredAt:row.experience_at,experienceText:row.experience_text,
            },
          },
          worldEnvironmentFollowup:row.followup_place===null?null:{
            sourceEncounterRef:row.encounter_id,placeRef:row.followup_place,
            dueAt:row.followup_due,
            outcome:row.followup_decision===null?"pending":JSON.parse(row.followup_decision).outcome,
            completedAt:row.followup_completed,continuation,
          },
        };
        stories.set(row.encounter_id,story);
      }
      if(!story.threadPresence.some(p=>p.threadId===row.participant_thread_id)){
        story.threadPresence.push({
          threadId:row.participant_thread_id,
          situationId:row.participant_situation_id,
        });
      }
      const continued=story.worldEnvironmentFollowup?.continuation;
      if(continued&&row.continuation_thread_id!==null
        &&!continued.threadPresence.some(p=>p.threadId===row.continuation_thread_id)){
        continued.threadPresence.push({
          threadId:row.continuation_thread_id,
          situationId:row.continuation_situation_id,
        });
      }
    }
    return [...stories.values()];
  }

  // Indexed, observer-owned noticed history of one actual co-present person.
  // The bounded read never substitutes another participant's private attention.
  listNoticedSharedHistory(observerThreadId,otherThreadId,{before,limit=12}={}){
    assertId("familiarity observer",observerThreadId);
    assertId("familiarity counterpart",otherThreadId);
    assertIsoTimestamp("familiarity before",before);
    if(!Number.isSafeInteger(limit)||limit<1||limit>24)
      throw new TypeError("familiarity history must be bounded");
    return this.#database.prepare(`
      SELECT a.encounter_ref,a.occurred_at,a.situation_id,
        x.experience_text
      FROM thread_encounter_story_timeline t
      JOIN encounter_story_thread_presence other
        ON other.encounter_ref=t.encounter_ref AND other.thread_id=?
      JOIN thread_encounter_attention a
        ON a.encounter_ref=t.encounter_ref AND a.thread_id=t.thread_id
      JOIN thread_encounter_experiences x
        ON x.encounter_ref=a.encounter_ref AND x.thread_id=a.thread_id
      WHERE t.thread_id=? AND t.occurred_at<? AND a.outcome='noticed'
      ORDER BY t.occurred_at DESC,t.encounter_ref DESC LIMIT ?
    `).all(otherThreadId,observerThreadId,before,limit).map(row=>Object.freeze({
      encounterRef:row.encounter_ref,occurredAt:row.occurred_at,
      situationId:row.situation_id,experienceText:row.experience_text,
    }));
  }

  // Prefer a Memory for a particular person only when that person acted in
  // the Thread's noticed Story. Mere bystander presence does not establish
  // what the observer's Experience was about. Other Memories remain eligible
  // for ordinary (non-person-specific) retrieval.
  listSharedExperienceRefs(threadId,otherThreadId,{before,limit=64}={}){
    assertId("social memory Thread",threadId);
    assertId("social memory person",otherThreadId);
    assertIsoTimestamp("social memory before",before);
    if(!Number.isSafeInteger(limit)||limit<1||limit>128)
      throw new TypeError("social memory linkage must be bounded");
    return this.#database.prepare(`
      SELECT x.experience_id
      FROM thread_encounter_story_timeline t
      JOIN encounter_story_thread_presence other
        ON other.encounter_ref=t.encounter_ref AND other.thread_id=?
      JOIN thread_encounter_experiences x
        ON x.encounter_ref=t.encounter_ref AND x.thread_id=t.thread_id
      JOIN encounter_story_participation acted
        ON acted.encounter_ref=t.encounter_ref AND acted.thread_id=other.thread_id
      WHERE t.thread_id=? AND t.occurred_at<=?
      ORDER BY t.occurred_at DESC,t.encounter_ref DESC LIMIT ?
    `).all(otherThreadId,threadId,before,limit)
      .map(row=>row.experience_id);
  }

  heardSelfIntroductionName(observerThreadId,otherThreadId,{before}={}){
    assertId("heard introduction observer",observerThreadId);
    assertId("heard introduction speaker",otherThreadId);
    assertIsoTimestamp("heard introduction before",before);
    return this.#database.prepare(`
      SELECT told.disclosed_name AS name
      FROM thread_encounter_story_timeline t
      JOIN encounter_story_thread_presence speaker
        ON speaker.encounter_ref=t.encounter_ref AND speaker.thread_id=?
      JOIN thread_encounter_attention attention
        ON attention.thread_id=t.thread_id
          AND attention.encounter_ref=t.encounter_ref
          AND attention.outcome='noticed'
      JOIN encounter_story_participation told
        ON told.encounter_ref=t.encounter_ref AND told.thread_id=speaker.thread_id
          AND told.disclosed_name IS NOT NULL
      WHERE t.thread_id=? AND t.occurred_at<?
      ORDER BY t.occurred_at DESC,t.encounter_ref DESC
      LIMIT 1
    `).get(otherThreadId,observerThreadId,before)?.name??null;
  }

  listEncounterStories(threadId,{limit=null}={}) {
    assertId("threadId", threadId);
    if(limit!==null&&(!Number.isSafeInteger(limit)||limit<1||limit>100)){
      throw new TypeError("recent Encounter Story limit must be 1-100");
    }
    const rows=limit===null?this.#database.prepare(`
      SELECT encounter_ref FROM encounter_story_thread_presence
      WHERE thread_id=? ORDER BY encounter_ref
    `).all(threadId):this.#database.prepare(`
      SELECT encounter_ref FROM thread_encounter_story_timeline
      WHERE thread_id=? ORDER BY occurred_at DESC,encounter_ref DESC LIMIT ?
    `).all(threadId,limit);
    return rows.map(({encounter_ref})=>this.getEncounterStory(encounter_ref));
  }

  listThreadJournalEntries(threadId) {
    assertId("journal threadId",threadId);
    return this.#database.prepare(`
      SELECT journal_entry_id AS journalEntryId,
             written_at AS writtenAt, entry_text AS entryText
      FROM thread_experience_consolidation_journal_entries WHERE thread_id=?
      UNION ALL
      SELECT journal_entry_id, written_at, entry_text
      FROM thread_encounter_journal_entries WHERE thread_id=?
      UNION ALL
      SELECT journal_entry_id, written_at, entry_text
      FROM thread_journal_entries WHERE thread_id=?
      ORDER BY writtenAt,journalEntryId
    `).all(threadId,threadId,threadId);
  }


  listThreadExperienceJournal(threadId,{limit=null}={}) {
    assertId("threadId", threadId);
    if(limit!==null&&(!Number.isSafeInteger(limit)||limit<1||limit>100)){
      throw new TypeError("experience journal inspection must be bounded");
    }
    const rows=limit===null?this.#database.prepare(`
      SELECT journal_entry_id,thread_id,about_experience_ref,written_at,entry_text
      FROM thread_encounter_journal_entries
      WHERE thread_id=? ORDER BY written_at,journal_entry_id
    `).all(threadId):this.#database.prepare(`
      SELECT journal_entry_id,thread_id,about_experience_ref,written_at,entry_text
      FROM thread_encounter_journal_entries
      WHERE thread_id=? ORDER BY written_at DESC,journal_entry_id DESC LIMIT ?
    `).all(threadId,limit);
    return rows.map((row) => ({
      journalEntryId:row.journal_entry_id,
      threadId:row.thread_id,
      aboutExperienceRef:row.about_experience_ref,
      writtenAt:row.written_at,
      entryText:row.entry_text,
    }));
  }

  listEncounters(threadId) {
    assertId("threadId", threadId);
    return this.#database.prepare(`
      SELECT event_id,thread_id,situation_id,occurred_at,visitor_utterance,response_text
      FROM lived_encounter_records WHERE thread_id=? ORDER BY occurred_at,event_id
    `).all(threadId).map((row) => ({
      eventId:row.event_id,
      threadId:row.thread_id,
      situationId:row.situation_id,
      occurredAt:row.occurred_at,
      visitorUtterance:row.visitor_utterance,
      responseText:row.response_text,
    }));
  }

  listJournal(threadId) {
    assertId("threadId", threadId);
    return this.#database.prepare(`
      SELECT journal_entry_id,thread_id,about_event_ref,written_at,entry_text
      FROM thread_journal_entries WHERE thread_id=? ORDER BY written_at,journal_entry_id
    `).all(threadId).map((row) => ({
      journalEntryId:row.journal_entry_id,
      threadId:row.thread_id,
      aboutEventRef:row.about_event_ref,
      writtenAt:row.written_at,
      entryText:row.entry_text,
    }));
  }
}

// What each Thread did in a Story, as the recorded beats say: how many times
// it spoke, how often it was cut off, and the first name it told.
export function storyParticipation(story){
  const acted=new Map();
  for(const beat of story?.beats??[]){
    if(typeof beat?.actorThreadId!=="string")continue;
    const row=acted.get(beat.actorThreadId)??{utterances:0,interrupted:0,disclosedName:null};
    if(beat.kind==="utterance")row.utterances+=1;
    if(beat.completion==="interrupted")row.interrupted+=1;
    if(row.disclosedName===null&&beat.kind==="utterance"&&beat.disclosesSpeakerName===true
      &&typeof beat.disclosedName==="string")row.disclosedName=beat.disclosedName;
    acted.set(beat.actorThreadId,row);
  }
  return acted;
}

export function openLivedExperienceStore(storage) {
  return new LivedExperienceStore(storage);
}

export function openLivedExperienceInspectionStore(storage){
  return new LivedExperienceStore(storage,{readOnly:true});
}
