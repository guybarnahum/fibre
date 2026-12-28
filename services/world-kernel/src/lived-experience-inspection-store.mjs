// Role in Fibre: Sub-store read and operator-inspection queries for Encounter
// Stories, noticed shared history, heard self-introductions, and Thread
// journals, composed into `LivedExperienceStore`.
import {
  assertId,
  assertIsoTimestamp,
} from "./persistence-common.mjs";
import { threadLifeEpoch } from "./world-state-storage.mjs";

export function createInspectionStoreMethods(database, store) {
  return {
    // One bounded newest-first operator read: story, presence, this Thread's
    // experienced attention, enacted situation and World follow-up are joined
    // after selecting the recent stories. No per-story store calls.
    inspectRecentEncounterStories(threadId,{limit=12}={}){
      assertId("story inspection Thread",threadId);
      if(!Number.isSafeInteger(limit)||limit<1||limit>24){
        throw new TypeError("recent story inspection must be bounded");
      }
      const rows=database.prepare(`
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
    },

    // Indexed, observer-owned noticed history of one actual co-present person.
    // The bounded read never substitutes another participant's private attention.
    listNoticedSharedHistory(observerThreadId,otherThreadId,{before,limit=12}={}){
      assertId("familiarity observer",observerThreadId);
      assertId("familiarity counterpart",otherThreadId);
      assertIsoTimestamp("familiarity before",before);
      if(!Number.isSafeInteger(limit)||limit<1||limit>24)
        throw new TypeError("familiarity history must be bounded");
      const epoch=threadLifeEpoch(database,observerThreadId);
      if(epoch!==null&&epoch>=before)return [];
      return database.prepare(`
        SELECT a.encounter_ref,a.occurred_at,a.situation_id,
          x.experience_text
        FROM thread_encounter_story_timeline t
        JOIN encounter_story_thread_presence other
          ON other.encounter_ref=t.encounter_ref AND other.thread_id=?
        JOIN thread_encounter_attention a
          ON a.encounter_ref=t.encounter_ref AND a.thread_id=t.thread_id
        JOIN thread_encounter_experiences x
          ON x.encounter_ref=a.encounter_ref AND x.thread_id=a.thread_id
        WHERE t.thread_id=? AND t.occurred_at>=? AND t.occurred_at<? AND a.outcome='noticed'
        ORDER BY t.occurred_at DESC,t.encounter_ref DESC LIMIT ?
      `).all(otherThreadId,observerThreadId,epoch??"",before,limit).map(row=>Object.freeze({
        encounterRef:row.encounter_ref,occurredAt:row.occurred_at,
        situationId:row.situation_id,experienceText:row.experience_text,
      }));
    },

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
      const epoch=threadLifeEpoch(database,threadId);
      if(epoch!==null&&epoch>before)return [];
      return database.prepare(`
        SELECT x.experience_id
        FROM thread_encounter_story_timeline t
        JOIN encounter_story_thread_presence other
          ON other.encounter_ref=t.encounter_ref AND other.thread_id=?
        JOIN thread_encounter_experiences x
          ON x.encounter_ref=t.encounter_ref AND x.thread_id=t.thread_id
        JOIN encounter_story_participation acted
          ON acted.encounter_ref=t.encounter_ref AND acted.thread_id=other.thread_id
        WHERE t.thread_id=? AND t.occurred_at>=? AND t.occurred_at<=?
        ORDER BY t.occurred_at DESC,t.encounter_ref DESC LIMIT ?
      `).all(otherThreadId,threadId,epoch??"",before,limit)
        .map(row=>row.experience_id);
    },

    // Experiences this Thread lived at a specific World place, newest first:
    // lets returning to a familiar place resurface faded memories lived there.
    listPlaceExperienceRefs(threadId,placeRef,{before,limit=64}={}){
      assertId("place memory Thread",threadId);
      assertId("place memory placeRef",placeRef);
      assertIsoTimestamp("place memory before",before);
      if(!Number.isSafeInteger(limit)||limit<1||limit>128)
        throw new TypeError("place memory linkage must be bounded");
      const epoch=threadLifeEpoch(database,threadId);
      if(epoch!==null&&epoch>before)return [];
      return database.prepare(`
        SELECT x.experience_id
        FROM thread_encounter_experiences x
        JOIN current_situation_records s ON s.situation_id=x.situation_id
        WHERE x.thread_id=? AND x.occurred_at>=? AND x.occurred_at<=?
          AND json_extract(s.record_json,'$.location.placeRef')=?
        ORDER BY x.occurred_at DESC,x.experience_id DESC LIMIT ?
      `).all(threadId,epoch??"",before,placeRef,limit)
        .map(row=>row.experience_id);
    },

    heardSelfIntroductionName(observerThreadId,otherThreadId,{before}={}){
      assertId("heard introduction observer",observerThreadId);
      assertId("heard introduction speaker",otherThreadId);
      assertIsoTimestamp("heard introduction before",before);
      const epoch=threadLifeEpoch(database,observerThreadId);
      if(epoch!==null&&epoch>=before)return null;
      return database.prepare(`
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
        WHERE t.thread_id=? AND t.occurred_at>=? AND t.occurred_at<?
        ORDER BY t.occurred_at DESC,t.encounter_ref DESC
        LIMIT 1
      `).get(otherThreadId,observerThreadId,epoch??"",before)?.name??null;
    },

    listEncounterStories(threadId,{limit=null}={}) {
      assertId("threadId", threadId);
      if(limit!==null&&(!Number.isSafeInteger(limit)||limit<1||limit>100)){
        throw new TypeError("recent Encounter Story limit must be 1-100");
      }
      const rows=limit===null?database.prepare(`
        SELECT encounter_ref FROM encounter_story_thread_presence
        WHERE thread_id=? ORDER BY encounter_ref
      `).all(threadId):database.prepare(`
        SELECT encounter_ref FROM thread_encounter_story_timeline
        WHERE thread_id=? ORDER BY occurred_at DESC,encounter_ref DESC LIMIT ?
      `).all(threadId,limit);
      return rows.map(({encounter_ref})=>store.getEncounterStory(encounter_ref));
    },

    // One-query, epoch-clamped read of a Thread's recent Encounter Stories for
    // occurrence/featuring inspection (skips encounter_story_thread_presence).
    listRecentOccurrenceStories(threadId,{since=null,until,limit=24,noticedOnly=false}={}) {
      assertId("occurrence stories threadId", threadId);
      assertIsoTimestamp("occurrence stories until", until);
      if(since!==null&&since!==undefined)assertIsoTimestamp("occurrence stories since", since);
      if(!Number.isSafeInteger(limit)||limit<1||limit>100){
        throw new TypeError("recent occurrence stories limit must be 1-100");
      }
      const epoch=threadLifeEpoch(database,threadId);
      const floor=epoch!==null&&(since===null||since===undefined||epoch>since)?epoch:(since??"");
      if(floor>until)return Object.freeze([]);
      const rows=noticedOnly
        ?database.prepare(`
            SELECT t.encounter_ref,t.occurred_at,r.story_json
            FROM thread_encounter_story_timeline t
            JOIN encounter_story_records r ON r.encounter_id=t.encounter_ref
            JOIN thread_encounter_attention a
              ON a.thread_id=t.thread_id AND a.encounter_ref=t.encounter_ref AND a.outcome='noticed'
            WHERE t.thread_id=? AND t.occurred_at>=? AND t.occurred_at<=?
            ORDER BY t.occurred_at DESC,t.encounter_ref DESC LIMIT ?
          `).all(threadId,floor,until,limit)
        :database.prepare(`
            SELECT t.encounter_ref,t.occurred_at,r.story_json
            FROM thread_encounter_story_timeline t
            JOIN encounter_story_records r ON r.encounter_id=t.encounter_ref
            WHERE t.thread_id=? AND t.occurred_at>=? AND t.occurred_at<=?
            ORDER BY t.occurred_at DESC,t.encounter_ref DESC LIMIT ?
          `).all(threadId,floor,until,limit);
      return Object.freeze(rows.map((row)=>Object.freeze({
        encounterId:row.encounter_ref,
        occurredAt:row.occurred_at,
        story:JSON.parse(row.story_json),
      })));
    },

    listThreadJournalEntries(threadId) {
      assertId("journal threadId",threadId);
      const floor=threadLifeEpoch(database,threadId)??"";
      return database.prepare(`
        SELECT journal_entry_id AS journalEntryId,
               written_at AS writtenAt, entry_text AS entryText
        FROM thread_experience_consolidation_journal_entries WHERE thread_id=? AND written_at>=?
        UNION ALL
        SELECT journal_entry_id, written_at, entry_text
        FROM thread_encounter_journal_entries WHERE thread_id=? AND written_at>=?
        UNION ALL
        SELECT journal_entry_id, written_at, entry_text
        FROM thread_journal_entries WHERE thread_id=? AND written_at>=?
        ORDER BY writtenAt,journalEntryId
      `).all(threadId,floor,threadId,floor,threadId,floor);
    },

    listThreadExperienceJournal(threadId,{limit=null}={}) {
      assertId("threadId", threadId);
      if(limit!==null&&(!Number.isSafeInteger(limit)||limit<1||limit>100)){
        throw new TypeError("experience journal inspection must be bounded");
      }
      const floor=threadLifeEpoch(database,threadId)??"";
      const rows=limit===null?database.prepare(`
        SELECT journal_entry_id,thread_id,about_experience_ref,written_at,entry_text
        FROM thread_encounter_journal_entries
        WHERE thread_id=? AND written_at>=? ORDER BY written_at,journal_entry_id
      `).all(threadId,floor):database.prepare(`
        SELECT journal_entry_id,thread_id,about_experience_ref,written_at,entry_text
        FROM thread_encounter_journal_entries
        WHERE thread_id=? AND written_at>=? ORDER BY written_at DESC,journal_entry_id DESC LIMIT ?
      `).all(threadId,floor,limit);
      return rows.map((row) => ({
        journalEntryId:row.journal_entry_id,
        threadId:row.thread_id,
        aboutExperienceRef:row.about_experience_ref,
        writtenAt:row.written_at,
        entryText:row.entry_text,
      }));
    },

    listEncounters(threadId) {
      assertId("threadId", threadId);
      return database.prepare(`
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
    },

    listJournal(threadId) {
      assertId("threadId", threadId);
      return database.prepare(`
        SELECT journal_entry_id,thread_id,about_event_ref,written_at,entry_text
        FROM thread_journal_entries WHERE thread_id=? ORDER BY written_at,journal_entry_id
      `).all(threadId).map((row) => ({
        journalEntryId:row.journal_entry_id,
        threadId:row.thread_id,
        aboutEventRef:row.about_event_ref,
        writtenAt:row.written_at,
        entryText:row.entry_text,
      }));
    },
  };
}
