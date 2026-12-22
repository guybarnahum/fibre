// Role in Fibre: Experience consolidation & private journal persistence for
// LivedExperienceStore. Owns pending consolidation queues, durable stage records,
// consolidation journals, and completed afterthought listings.
//
// Where this sits in Fibre:
//   Layer 4 (Interiority & Memory Consolidation). Persists the append-only
//   pipeline from lived encounter experiences -> unclaimed queue -> claimed
//   consolidation batch -> decision/complete stages -> private consolidation
//   journal. Derived work-queue rows live in `thread_experience_pending_work`.
//
// Key invariants:
//   - All write operations execute read-check-insert atomically inside SQLite
//     transactions so concurrent retries resolve idempotently or raise conflicts.
//   - Consolidation claims bind each experience to at most one consolidation and
//     cannot predate their underlying encounter evidence.
//   - A consolidation cannot enter `complete` before a `decision` stage exists.
import {
  assertId,
  assertIsoTimestamp,
  assertNonEmpty,
  assertPlainObject,
  canonicalJson,
  sha256,
} from "./persistence-common.mjs";
import { translateStorageError } from "./persistence-sqlite.mjs";

// ---------------------------------------------------------------------------
// Deterministic Content-Addressed Identifiers & Digests
// ---------------------------------------------------------------------------

function digest(value) {
  return `sha256:${sha256(canonicalJson(value))}`;
}

function experienceJournalEntryId({ threadId, aboutExperienceRef, writtenAt, entryText }) {
  return `journal_${sha256(canonicalJson({ threadId, aboutExperienceRef, writtenAt, entryText })).slice(0, 48)}`;
}

function experienceConsolidationId({ threadId, experienceRefs }) {
  return `consolidation_${sha256(canonicalJson({ threadId, experienceRefs })).slice(0, 48)}`;
}

function consolidationJournalEntryId({ consolidationId, threadId, writtenAt, entryText }) {
  return `journal_${sha256(canonicalJson({ consolidationId, threadId, writtenAt, entryText })).slice(0, 48)}`;
}

// ---------------------------------------------------------------------------
// Consolidation & Private Journal Persistence Methods
// ---------------------------------------------------------------------------

export function createConsolidationStoreMethods(database) {
  return {
  recordThreadExperienceJournalEntry(candidate) {
    assertPlainObject("experience journal", candidate);
    assertId("experience journal.threadId", candidate.threadId);
    assertId("experience journal.aboutExperienceRef", candidate.aboutExperienceRef);
    assertIsoTimestamp("experience journal.writtenAt", candidate.writtenAt);
    assertNonEmpty("experience journal.entryText", candidate.entryText);
    const { threadId, aboutExperienceRef, writtenAt, entryText } = candidate;
    const journalEntryIdValue = experienceJournalEntryId({
      threadId,
      aboutExperienceRef,
      writtenAt,
      entryText,
    });
    // Explicit field projection prevents extra caller properties from altering recordDigest.
    const record = {
      journalEntryId: journalEntryIdValue,
      threadId,
      aboutExperienceRef,
      writtenAt,
      entryText,
    };
    const recordDigest = digest(record);

    try {
      return database.transaction(() => {
        const experience = database.prepare(`
          SELECT thread_id,occurred_at FROM thread_encounter_experiences
          WHERE experience_id=?
        `).get(aboutExperienceRef);
        if (experience === undefined) throw new TypeError(`Thread experience ${aboutExperienceRef} was not found`);
        if (experience.thread_id !== threadId) {
          throw new TypeError("experience journal cannot cite another Thread's experience");
        }
        if (Date.parse(writtenAt) < Date.parse(experience.occurred_at)) {
          throw new TypeError("experience journal cannot predate its experience");
        }
        const prior = database.prepare(`
          SELECT journal_entry_id,entry_text,written_at,record_digest
          FROM thread_encounter_journal_entries
          WHERE thread_id=? AND about_experience_ref=?
        `).get(threadId, aboutExperienceRef);
        if (prior !== undefined) {
          if (prior.journal_entry_id !== journalEntryIdValue
            || prior.entry_text !== entryText
            || prior.written_at !== writtenAt
            || prior.record_digest !== recordDigest) {
            throw new TypeError(`Thread experience ${aboutExperienceRef} already has a different journal entry`);
          }
          return record;
        }
        database.prepare(`
          INSERT INTO thread_encounter_journal_entries(
            journal_entry_id,thread_id,about_experience_ref,written_at,entry_text,record_digest
          ) VALUES (?,?,?,?,?,?)
        `).run(
          journalEntryIdValue, threadId, aboutExperienceRef,
          writtenAt, entryText, recordDigest,
        );
        return record;
      });
    } catch (error) { throw translateStorageError(error); }
  },

  queueThreadExperienceConsolidation({ experienceId, queuedAt }) {
    assertId("consolidation queue experienceId", experienceId);
    assertIsoTimestamp("consolidation queue queuedAt", queuedAt);
    try {
      return database.transaction(() => {
        const experience=database.prepare(`
          SELECT thread_id,occurred_at FROM thread_encounter_experiences WHERE experience_id=?
        `).get(experienceId);
        if(experience===undefined)throw new TypeError(`Thread experience ${experienceId} was not found`);
        if(Date.parse(queuedAt)<Date.parse(experience.occurred_at)){
          throw new TypeError("consolidation queue cannot predate its Thread experience");
        }
        const record={
          experienceId,
          threadId:experience.thread_id,
          queuedAt,
        };
        const recordDigest=digest(record);
        const prior=database.prepare(`
          SELECT thread_id,queued_at,record_digest
          FROM thread_experience_consolidation_queue
          WHERE experience_id=?
        `).get(experienceId);
        if(prior!==undefined){
          if(prior.thread_id!==record.threadId
            ||prior.queued_at!==record.queuedAt
            ||prior.record_digest!==recordDigest){
            throw new TypeError(`consolidation queue ${experienceId} conflicts`);
          }
          return record;
        }
        database.prepare(`
          INSERT INTO thread_experience_consolidation_queue(
            experience_id,thread_id,queued_at,record_digest
          ) VALUES (?,?,?,?)
        `).run(experienceId,record.threadId,queuedAt,recordDigest);
        return record;
      });
    }catch(error){throw translateStorageError(error);}
  },

  listUnclaimedExperienceConsolidationCandidates({ limit=32 }={}) {
    if(!Number.isSafeInteger(limit)||limit<1||limit>128){
      throw new TypeError("consolidation candidate limit must be 1-128");
    }
    return database.prepare(`
      SELECT q.experience_id,q.thread_id,q.queued_at,
        e.encounter_ref,e.situation_id,e.occurred_at,e.experience_text,e.felt_intensity
      FROM thread_experience_pending_work w
      JOIN thread_experience_consolidation_queue q ON q.experience_id=w.reference
      JOIN thread_encounter_experiences e ON e.experience_id=w.reference
      WHERE w.kind='unclaimed' AND NOT EXISTS (SELECT 1 FROM thread_life_rest life_rest WHERE life_rest.thread_id=q.thread_id)
      ORDER BY w.due_at,w.reference
      LIMIT ?
    `).all(limit).map((row)=>({
      experienceId:row.experience_id,
      threadId:row.thread_id,
      queuedAt:row.queued_at,
      encounterRef:row.encounter_ref,
      situationId:row.situation_id,
      occurredAt:row.occurred_at,
      experienceText:row.experience_text,
      feltIntensity:row.felt_intensity ?? null,
    }));
  },

  createThreadExperienceConsolidation({ threadId, experienceRefs, startedAt }) {
    assertId("experience consolidation threadId",threadId);
    assertIsoTimestamp("experience consolidation startedAt",startedAt);
    if(!Array.isArray(experienceRefs)||experienceRefs.length<1){
      throw new TypeError("experience consolidation requires experienceRefs");
    }
    const refs=[...new Set(experienceRefs)];
    if(refs.length!==experienceRefs.length)throw new TypeError("experience consolidation experienceRefs must be unique");
    for(const ref of refs)assertId("experience consolidation experienceRef",ref);
    const consolidationId=experienceConsolidationId({threadId,experienceRefs:refs});
    const record={consolidationId,threadId,startedAt,experienceRefs:refs};
    const recordDigest=digest(record);

    try{
      return database.transaction(()=>{
        for(const ref of refs){
          const row=database.prepare(`
            SELECT e.thread_id,e.occurred_at,q.experience_id AS queued_experience_id,
              m.consolidation_id AS claimed_by
            FROM thread_encounter_experiences e
            LEFT JOIN thread_experience_consolidation_queue q ON q.experience_id=e.experience_id
            LEFT JOIN thread_experience_consolidation_members m ON m.experience_id=e.experience_id
            WHERE e.experience_id=?
          `).get(ref);
          if(row===undefined||row.thread_id!==threadId){
            throw new TypeError("consolidation experience belongs to another Thread");
          }
          if(row.queued_experience_id===null){
            throw new TypeError("consolidation experience was not queued");
          }
          if(Date.parse(startedAt)<Date.parse(row.occurred_at)){
            throw new TypeError("experience consolidation cannot predate its lived evidence");
          }
          if(row.claimed_by!==null&&row.claimed_by!==consolidationId){
            throw new TypeError(`Thread experience ${ref} already belongs to another consolidation`);
          }
        }

        const prior=database.prepare(`
          SELECT thread_id,started_at,experience_refs_json,record_digest
          FROM thread_experience_consolidations WHERE consolidation_id=?
        `).get(consolidationId);
        if(prior!==undefined){
          if(prior.thread_id!==threadId||prior.started_at!==startedAt
            ||prior.experience_refs_json!==canonicalJson(refs)||prior.record_digest!==recordDigest){
            throw new TypeError(`experience consolidation ${consolidationId} conflicts`);
          }
          return record;
        }

        database.prepare(`
          INSERT INTO thread_experience_consolidations(
            consolidation_id,thread_id,started_at,experience_refs_json,record_digest
          ) VALUES (?,?,?,?,?)
        `).run(consolidationId,threadId,startedAt,canonicalJson(refs),recordDigest);

        const insertMember=database.prepare(`
          INSERT INTO thread_experience_consolidation_members(
            experience_id,consolidation_id,ordinal
          ) VALUES (?,?,?)
        `);
        refs.forEach((ref,ordinal)=>insertMember.run(ref,consolidationId,ordinal));
        return record;
      });
    }catch(error){throw translateStorageError(error);}
  },

  getThreadExperienceConsolidation(consolidationId,{required=true}={}) {
    assertId("experience consolidationId",consolidationId);
    const row=database.prepare(`
      SELECT consolidation_id,thread_id,started_at,experience_refs_json
      FROM thread_experience_consolidations WHERE consolidation_id=?
    `).get(consolidationId);
    if(row===undefined){
      if(!required)return null;
      throw new TypeError(`experience consolidation ${consolidationId} was not found`);
    }
    return {
      consolidationId:row.consolidation_id,
      threadId:row.thread_id,
      startedAt:row.started_at,
      experienceRefs:JSON.parse(row.experience_refs_json),
    };
  },

  listPendingThreadExperienceConsolidations({limit=4,dueBy=null}={}) {
    if(!Number.isSafeInteger(limit)||limit<1||limit>32){
      throw new TypeError("pending consolidation limit must be 1-32");
    }
    if(dueBy!==null)assertIsoTimestamp("pending consolidation dueBy",dueBy);
    return database.prepare(`
      SELECT c.consolidation_id,c.thread_id,c.started_at,c.experience_refs_json
      FROM thread_experience_pending_work w
      JOIN thread_experience_consolidations c ON c.consolidation_id=w.reference
      WHERE w.kind='consolidation' AND (? IS NULL OR w.due_at<=?)
        AND NOT EXISTS (SELECT 1 FROM thread_life_rest life_rest WHERE life_rest.thread_id=c.thread_id)
      ORDER BY w.due_at,w.reference
      LIMIT ?
    `).all(dueBy,dueBy,limit).map((row)=>({
      consolidationId:row.consolidation_id,
      threadId:row.thread_id,
      startedAt:row.started_at,
      experienceRefs:JSON.parse(row.experience_refs_json),
    }));
  },

  // -------------------------------------------------------------------------
  // Consolidation Stages (`decision` -> `complete`) & Consolidation Journals
  // -------------------------------------------------------------------------

  recordThreadExperienceConsolidationStage({
    consolidationId,
    stage,
    recordedAt,
    payload,
  }) {
    assertId("experience consolidation stage consolidationId",consolidationId);
    if(!["decision","complete"].includes(stage)){
      throw new TypeError("experience consolidation stage is invalid");
    }
    assertIsoTimestamp("experience consolidation stage recordedAt",recordedAt);
    if(payload===null||typeof payload!=="object"||Array.isArray(payload)){
      throw new TypeError("experience consolidation stage payload must be an object");
    }
    const record={consolidationId,stage,recordedAt,payload:structuredClone(payload)};
    const recordDigest=digest(record);
    try{
      return database.transaction(()=>{
        const consolidation=this.getThreadExperienceConsolidation(consolidationId,{required:false});
        if(consolidation===null){
          throw new TypeError(`experience consolidation ${consolidationId} was not found`);
        }
        if(Date.parse(recordedAt)<Date.parse(consolidation.startedAt)){
          throw new TypeError("experience consolidation stage cannot predate its claim");
        }
        if(stage==="complete"
          &&this.getThreadExperienceConsolidationStage(consolidationId,"decision")===null){
          throw new TypeError("experience consolidation cannot complete before its decision");
        }
        const prior=database.prepare(`
          SELECT recorded_at,payload_json,record_digest
          FROM thread_experience_consolidation_stages
          WHERE consolidation_id=? AND stage=?
        `).get(consolidationId,stage);
        if(prior!==undefined){
          if(prior.recorded_at!==recordedAt
            ||prior.payload_json!==canonicalJson(record.payload)
            ||prior.record_digest!==recordDigest){
            throw new TypeError(`experience consolidation ${consolidationId} stage ${stage} conflicts`);
          }
          return record;
        }
        database.prepare(`
          INSERT INTO thread_experience_consolidation_stages(
            consolidation_id,stage,recorded_at,payload_json,record_digest
          ) VALUES (?,?,?,?,?)
        `).run(consolidationId,stage,recordedAt,canonicalJson(record.payload),recordDigest);
        return record;
      });
    }catch(error){throw translateStorageError(error);}
  },

  getThreadExperienceConsolidationStage(consolidationId,stage) {
    assertId("experience consolidation stage consolidationId",consolidationId);
    if(!["decision","complete"].includes(stage)){
      throw new TypeError("experience consolidation stage is invalid");
    }
    const row=database.prepare(`
      SELECT recorded_at,payload_json
      FROM thread_experience_consolidation_stages
      WHERE consolidation_id=? AND stage=?
    `).get(consolidationId,stage);
    return row===undefined?null:{
      consolidationId,
      stage,
      recordedAt:row.recorded_at,
      payload:JSON.parse(row.payload_json),
    };
  },

  recordThreadExperienceConsolidationJournal({
    consolidationId,
    threadId,
    writtenAt,
    entryText,
  }) {
    assertId("consolidation journal consolidationId",consolidationId);
    assertId("consolidation journal threadId",threadId);
    assertIsoTimestamp("consolidation journal writtenAt",writtenAt);
    assertNonEmpty("consolidation journal entryText",entryText);
    const journalEntryIdValue=consolidationJournalEntryId({
      consolidationId,threadId,writtenAt,entryText,
    });
    const record={
      journalEntryId:journalEntryIdValue,
      consolidationId,
      threadId,
      writtenAt,
      entryText,
    };
    const recordDigest=digest(record);
    try{
      return database.transaction(()=>{
        const consolidation=this.getThreadExperienceConsolidation(consolidationId);
        if(consolidation.threadId!==threadId)throw new TypeError("consolidation journal belongs to another Thread");
        if(Date.parse(writtenAt)<Date.parse(consolidation.startedAt)){
          throw new TypeError("consolidation journal cannot predate its claim");
        }
        const prior=database.prepare(`
          SELECT journal_entry_id,written_at,entry_text,record_digest
          FROM thread_experience_consolidation_journal_entries
          WHERE consolidation_id=?
        `).get(consolidationId);
        if(prior!==undefined){
          if(prior.journal_entry_id!==journalEntryIdValue||prior.written_at!==writtenAt
            ||prior.entry_text!==entryText||prior.record_digest!==recordDigest){
            throw new TypeError(`experience consolidation ${consolidationId} already has a different journal entry`);
          }
          return record;
        }
        database.prepare(`
          INSERT INTO thread_experience_consolidation_journal_entries(
            journal_entry_id,consolidation_id,thread_id,written_at,entry_text,record_digest
          ) VALUES (?,?,?,?,?,?)
        `).run(journalEntryIdValue,consolidationId,threadId,writtenAt,entryText,recordDigest);
        return record;
      });
    }catch(error){throw translateStorageError(error);}
  },

  // -------------------------------------------------------------------------
  // Afterthought Inspection & Pending Work Frontier Scheduling
  // -------------------------------------------------------------------------

  getThreadExperienceConsolidationJournal(consolidationId) {
    assertId("consolidation journal consolidationId",consolidationId);
    const row=database.prepare(`
      SELECT journal_entry_id,consolidation_id,thread_id,written_at,entry_text
      FROM thread_experience_consolidation_journal_entries
      WHERE consolidation_id=?
    `).get(consolidationId);
    return row===undefined?null:{
      journalEntryId:row.journal_entry_id,
      consolidationId:row.consolidation_id,
      threadId:row.thread_id,
      writtenAt:row.written_at,
      entryText:row.entry_text,
    };
  },

  listCompletedAfterthoughtConsolidations({limit=64}={}) {
    if(!Number.isSafeInteger(limit)||limit<1||limit>256){
      throw new TypeError("completed afterthought consolidation limit must be 1-256");
    }
    return database.prepare(`
      SELECT c.consolidation_id,c.thread_id,c.started_at,c.experience_refs_json,
        decision.recorded_at AS decision_recorded_at,
        decision.payload_json AS decision_payload_json,
        complete.recorded_at AS completed_at
      FROM thread_experience_consolidations c
      JOIN thread_experience_consolidation_stages decision
        ON decision.consolidation_id=c.consolidation_id AND decision.stage='decision'
      JOIN thread_experience_consolidation_stages complete
        ON complete.consolidation_id=c.consolidation_id AND complete.stage='complete'
      ORDER BY complete.recorded_at DESC,c.consolidation_id DESC
      LIMIT ?
    `).all(limit).map((row)=>{
      const payload=JSON.parse(row.decision_payload_json);
      return Object.freeze({
        consolidationId:row.consolidation_id,
        threadId:row.thread_id,
        startedAt:row.started_at,
        completedAt:row.completed_at,
        decisionRecordedAt:row.decision_recorded_at,
        experienceRefs:Object.freeze(JSON.parse(row.experience_refs_json)),
        afterthoughts:Object.freeze(
          Array.isArray(payload.afterthoughts)
            ?payload.afterthoughts.map((item)=>Object.freeze(structuredClone(item)))
            :[],
        ),
      });
    }).filter((item)=>item.afterthoughts.length>0);
  },

  inspectThreadExperienceConsolidation(threadId,{limit=100}={}) {
    assertId("threadId",threadId);
    if(!Number.isSafeInteger(limit)||limit<1||limit>500){
      throw new TypeError("experience consolidation inspection limit must be 1-500");
    }

    const queued=database.prepare(`
      SELECT q.experience_id,q.queued_at,
        e.encounter_ref,e.situation_id,e.occurred_at,e.experience_text,e.felt_intensity
      FROM thread_experience_consolidation_queue q
      JOIN thread_encounter_experiences e ON e.experience_id=q.experience_id
      LEFT JOIN thread_experience_consolidation_members m ON m.experience_id=q.experience_id
      WHERE q.thread_id=? AND m.experience_id IS NULL
      ORDER BY e.occurred_at,q.experience_id
      LIMIT ?
    `).all(threadId,limit).map((row)=>({
      experienceId:row.experience_id,
      queuedAt:row.queued_at,
      encounterRef:row.encounter_ref,
      situationId:row.situation_id,
      occurredAt:row.occurred_at,
      experienceText:row.experience_text,
      feltIntensity:row.felt_intensity ?? null,
    }));

    const consolidations=database.prepare(`
      SELECT consolidation_id,started_at,experience_refs_json
      FROM thread_experience_consolidations
      WHERE thread_id=?
      ORDER BY started_at DESC,consolidation_id DESC
      LIMIT ?
    `).all(threadId,limit).map((row)=>{
      const consolidationId=row.consolidation_id;
      return {
        consolidationId,
        threadId,
        startedAt:row.started_at,
        experienceRefs:JSON.parse(row.experience_refs_json),
        decision:this.getThreadExperienceConsolidationStage(consolidationId,"decision"),
        complete:this.getThreadExperienceConsolidationStage(consolidationId,"complete"),
        journal:this.getThreadExperienceConsolidationJournal(consolidationId),
      };
    });

    return Object.freeze({
      queued:Object.freeze(queued),
      consolidations:Object.freeze(consolidations),
    });
  },

  nextExperienceConsolidationDueAt() {
    return database.prepare(`
      SELECT MIN(w.due_at) AS due_at FROM thread_experience_pending_work w
      JOIN thread_experience_consolidations c ON c.consolidation_id=w.reference
      WHERE w.kind='consolidation'
        AND NOT EXISTS (SELECT 1 FROM thread_life_rest life_rest WHERE life_rest.thread_id=c.thread_id)
    `).get()?.due_at??null;
  },

  // A reflection that failed waits before it is attempted again. Only the
  // derived work frontier moves; the claim and its history are untouched.
  deferThreadExperienceConsolidation({consolidationId,until}) {
    assertId("deferred consolidationId",consolidationId);
    assertIsoTimestamp("deferred consolidation until",until);
    try{
      database.prepare(`
        UPDATE thread_experience_pending_work SET due_at=?
        WHERE kind='consolidation' AND reference=?
      `).run(until,consolidationId);
    }catch(error){throw translateStorageError(error);}
  },

  hasPendingExperienceConsolidation() {
    return database.prepare(`
      SELECT 1 AS pending FROM thread_experience_pending_work w
      LEFT JOIN thread_experience_consolidation_queue q
        ON w.kind='unclaimed' AND q.experience_id=w.reference
      LEFT JOIN thread_experience_consolidations c
        ON w.kind='consolidation' AND c.consolidation_id=w.reference
      WHERE w.kind IN ('unclaimed','consolidation')
        AND NOT EXISTS (SELECT 1 FROM thread_life_rest life_rest WHERE life_rest.thread_id IN (q.thread_id,c.thread_id)) LIMIT 1
    `).get()!==undefined;
  }
  };
}
