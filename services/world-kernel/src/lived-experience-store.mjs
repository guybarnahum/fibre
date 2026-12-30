// Role in Fibre: Primary facade for Thread lived-experience persistence in World State.
// Owns append-only Encounter Stories, public encounter admissions/checkpoints/receipts,
// observer attention, private Thread experiences, and legacy journals directly, and
// composes focused domain sub-stores for:
// - opportunities & ambience (`lived-experience-opportunities-store.mjs`)
// - consolidation & reflection (`lived-experience-consolidation-store.mjs`)
// - interests, skills, livelihood, regard & knowledge (`lived-experience-development-store.mjs`)
// - reading, closure, their-shoes, appointments & unified encounters (`lived-experience-reading-store.mjs`)
// - social interactions, exposures & shared contact (`lived-experience-social-contact-store.mjs`)
// - operator inspection & journal read projections (`lived-experience-inspection-store.mjs`)
// - hearsay: who told whom of whom (`lived-experience-hearsay-store.mjs`)
// - place marks: lasting traces at a place (`lived-experience-place-marks-store.mjs`)
// - stateless story normalization & IDs (`lived-experience-story-normalization.mjs`)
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
} from "./persistence-common.mjs";
import { migrateDatabase, translateStorageError } from "./persistence-sqlite.mjs";
import { createLivedExperienceTables } from "./lived-experience-schema.mjs";
import { openWorldStateDatabase, threadLifeEpoch } from "./world-state-storage.mjs";
import { spokenNameDisclosure } from "./spoken-name.mjs";
import { recordStoryRelationalActs } from "./relationship-doors.mjs";
import { recordStoryFirstMeetings } from "./thread-firsts-store.mjs";
import { createOpportunitiesStoreMethods } from "./lived-experience-opportunities-store.mjs";
import { createConsolidationStoreMethods } from "./lived-experience-consolidation-store.mjs";
import { createDevelopmentStoreMethods } from "./lived-experience-development-store.mjs";
import { createDecisionStoreMethods } from "./lived-experience-decision-store.mjs";
import { createToldOfLifeStoreMethods } from "./lived-experience-told-store.mjs";
import { createDayLivedStoreMethods } from "./lived-experience-day-store.mjs";
import { createCityNewsStoreMethods } from "./lived-experience-city-news-store.mjs";
import { createReadingStoreMethods } from "./lived-experience-reading-store.mjs";
import { createSocialContactStoreMethods } from "./lived-experience-social-contact-store.mjs";
import { createInspectionStoreMethods } from "./lived-experience-inspection-store.mjs";
import { createHearsayStoreMethods } from "./lived-experience-hearsay-store.mjs";
import { createPlaceMarksStoreMethods } from "./lived-experience-place-marks-store.mjs";
import {
  digest,
  encounterEventId,
  encounterStoryId,
  journalEntryId,
  normalizeStory,
  normalizeVisualization,
  threadExperienceId,
} from "./lived-experience-story-normalization.mjs";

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
        createDecisionStoreMethods(this.#database),
        createToldOfLifeStoreMethods(this.#database),
        createDayLivedStoreMethods(this.#database),
        createCityNewsStoreMethods(this.#database, this),
        createReadingStoreMethods(this.#database),
        createSocialContactStoreMethods(this.#database),
        createInspectionStoreMethods(this.#database, this),
        createHearsayStoreMethods(this.#database),
        createPlaceMarksStoreMethods(this.#database),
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
        recordStoryFirstMeetings(this.#database,record);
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
    const feltIntensity = candidate.feltIntensity === undefined || candidate.feltIntensity === null
      ? null
      : Number(candidate.feltIntensity);
    if (feltIntensity !== null && (!Number.isFinite(feltIntensity) || feltIntensity < 0 || feltIntensity > 1)) {
      throw new TypeError("Thread experience.feltIntensity must be in [0, 1] or null");
    }
    const stampedIntensity = feltIntensity === null ? null : Math.round(feltIntensity * 1000) / 1000;
    const normalizedCandidate = {
      threadId: candidate.threadId,
      encounterRef: candidate.encounterRef,
      situationId: candidate.situationId,
      occurredAt: candidate.occurredAt,
      experienceText: candidate.experienceText ?? null,
    };
    const experienceId = threadExperienceId(normalizedCandidate);
    const record = { experienceId, ...normalizedCandidate };
    // Preserve historical experience digest contract; feltIntensity is Body
    // measurement metadata recorded beside the experience text.
    const recordDigest = digest(record);
    const fullRecord = { ...record, feltIntensity: stampedIntensity };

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
          "SELECT record_digest,felt_intensity FROM thread_encounter_experiences WHERE experience_id=?",
        ).get(experienceId);
        if (prior !== undefined) {
          if (prior.record_digest !== recordDigest) throw new TypeError(`Thread experience ${experienceId} conflicts`);
          return { ...record, feltIntensity: prior.felt_intensity ?? null };
        }
        this.#database.prepare(`
          INSERT INTO thread_encounter_experiences(
            experience_id,thread_id,encounter_ref,situation_id,occurred_at,experience_text,felt_intensity,record_digest
          ) VALUES (?,?,?,?,?,?,?,?)
        `).run(
          experienceId,normalizedCandidate.threadId,normalizedCandidate.encounterRef,
          normalizedCandidate.situationId,normalizedCandidate.occurredAt,
          normalizedCandidate.experienceText,stampedIntensity,recordDigest,
        );
        return fullRecord;
      });
    } catch (error) { throw translateStorageError(error); }
  }

  getThreadExperience(experienceId,{required=true}={}) {
    assertId("Thread experienceId",experienceId);
    const row=this.#database.prepare(`
      SELECT experience_id,thread_id,encounter_ref,situation_id,occurred_at,experience_text,felt_intensity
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
      feltIntensity:row.felt_intensity ?? null,
    };
  }

  // What it lived in a window, newest first: where (the situation) and how
  // much it moved it (E4c, where life tends to happen). Covering index.
  listLivedExperiences(threadId, { since, until, limit = 96 } = {}) {
    assertId("lived experiences threadId", threadId);
    assertIsoTimestamp("lived experiences since", since); assertIsoTimestamp("lived experiences until", until);
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 192) throw new TypeError("lived experiences limit must be 1-192");
    const epoch = threadLifeEpoch(this.#database, threadId); // only this life's, never one before a re-genesis
    if (epoch !== null && epoch > since) since = epoch;
    return Object.freeze(this.#database.prepare(`
      SELECT situation_id AS situationId, occurred_at AS occurredAt, felt_intensity AS feltIntensity
      FROM thread_encounter_experiences WHERE thread_id=? AND occurred_at>=? AND occurred_at<=?
      ORDER BY occurred_at DESC LIMIT ?
    `).all(threadId, since, until, limit).map((row) => Object.freeze({ ...row })));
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
          SELECT experience_id,thread_id,encounter_ref,situation_id,occurred_at,experience_text,felt_intensity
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
        feltIntensity:experience.felt_intensity ?? null,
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
          const feltIntensity = candidate.feltIntensity === undefined || candidate.feltIntensity === null
            ? null
            : Number(candidate.feltIntensity);
          if (feltIntensity !== null && (!Number.isFinite(feltIntensity) || feltIntensity < 0 || feltIntensity > 1)) {
            throw new TypeError("attention.feltIntensity must be in [0, 1] or null");
          }
          const stampedIntensity = feltIntensity === null ? null : Math.round(feltIntensity * 1000) / 1000;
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
              experience_id,thread_id,encounter_ref,situation_id,occurred_at,experience_text,felt_intensity,record_digest
            ) VALUES (?,?,?,?,?,?,?,?)
          `).run(
            experienceId,candidate.threadId,candidate.encounterRef,candidate.situationId,
            candidate.occurredAt,candidate.experienceText,stampedIntensity,digest(experienceRecord),
          );
          experience = { ...experienceRecord, feltIntensity: stampedIntensity };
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
