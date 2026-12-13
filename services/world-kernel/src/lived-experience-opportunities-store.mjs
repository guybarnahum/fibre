// Role in Fibre: World opportunity & ambience persistence for LivedExperienceStore.
// Owns arrival perceptions, social-opportunity queues (arrival + witnessed + reciprocity),
// environmental arrival/stay/scene happenings, ambience snapshots, and environmental
// follow-up continuation scheduling.
//
// Invariants enforced here:
// - All due-queue queries exclude resting Threads (`thread_life_rest`) and unresolved
//   `lived_now_next_boundaries` debt directly in SQL before applying row limits (K5).
// - Claiming a social opportunity (`started_at`) is durable so interrupted cognition is
//   never silently rerolled; completed opportunities preserve decision evidence idempotently.
import {
  assertId,
  assertIsoTimestamp,
  assertNonEmpty,
  assertPlainObject,
  canonicalJson,
  sha256,
} from "./persistence-common.mjs";
import { translateStorageError } from "./persistence-sqlite.mjs";
import { worldTableExists } from "./world-state-storage.mjs";

function digest(value) {
  return `sha256:${sha256(canonicalJson(value))}`;
}

// A fixed internal SQL table selection, never a value authored by cognition.
function environmentOpportunityTable(kind){
  if(kind==="arrival")return "world_environment_opportunities";
  if(kind==="stay")return "world_environment_stay_opportunities";
  if(kind==="scene")return "world_ambient_scene_frontier";
  throw new TypeError("World opportunity kind must be arrival, stay, or scene");
}

export function createOpportunitiesStoreMethods(database, store) {
  return {
  // ---------------------------------------------------------------------------
  // Arrival Perception Queue (Enacted Arrivals & Co-Present Witnesses)
  // ---------------------------------------------------------------------------

  enqueueArrivalPerception({situationId,venueRef,dueAt,witnesses}){
    assertId("arrival situation",situationId);
    assertId("arrival venue",venueRef);
    assertIsoTimestamp("arrival occurrence time",dueAt);
    // The arriver always perceives its arrival (an empty library still has
    // books); at most two others already present may witness it.
    if(!Array.isArray(witnesses)||witnesses.length>2){
      throw new TypeError("arrival has at most two grounded observers");
    }
    const seen=new Set();
    for(const person of witnesses){
      assertId("arrival witness Thread",person.threadId);
      assertId("arrival witness situation",person.situationId);
      if(seen.has(person.threadId))throw new TypeError("arrival witnesses must be distinct");
      seen.add(person.threadId);
    }
    const inserted=database.prepare(`
      INSERT OR IGNORE INTO world_arrival_perception_work(
        situation_id,venue_ref,due_at,witness_situations_json
      ) VALUES(?,?,?,?)
    `).run(situationId,venueRef,dueAt,canonicalJson(witnesses)).changes===1;
    return Object.freeze({situationId,dueAt,inserted});
  },

  nextArrivalPerceptionAt(){
    const debtFilter=worldTableExists(database,"lived_now_next_boundaries")?`
        AND NOT EXISTS (
          SELECT 1 FROM lived_now_next_boundaries b
          WHERE (b.thread_id=(SELECT s.thread_id FROM current_situation_records s
                               WHERE s.situation_id=w.situation_id)
            OR b.thread_id IN (
              SELECT json_extract(value,'$.threadId')
              FROM json_each(w.witness_situations_json)
            ))
            AND (b.failed_attempts>0 OR b.due_at<=w.due_at)
            AND NOT EXISTS (SELECT 1 FROM thread_life_rest life_rest WHERE life_rest.thread_id=b.thread_id)
        )`:"";
    return database.prepare(`
      SELECT w.due_at FROM world_arrival_perception_work w
      WHERE w.completed_at IS NULL
        ${debtFilter}
      ORDER BY w.due_at LIMIT 1
    `).get()?.due_at??null;
  },

  listDueArrivalPerceptions({at}){
    assertIsoTimestamp("arrival perception now",at);
    const debtFilter=worldTableExists(database,"lived_now_next_boundaries")?`
        AND NOT EXISTS (
          SELECT 1 FROM lived_now_next_boundaries b
          WHERE (b.thread_id=(SELECT s.thread_id FROM current_situation_records s
                               WHERE s.situation_id=w.situation_id)
            OR b.thread_id IN (
              SELECT json_extract(value,'$.threadId')
              FROM json_each(w.witness_situations_json)
            ))
            AND (b.failed_attempts>0 OR b.due_at<=w.due_at)
            AND NOT EXISTS (SELECT 1 FROM thread_life_rest life_rest WHERE life_rest.thread_id=b.thread_id)
        )`:"";
    // Only affected witnesses wait; an unrelated later event can go first.
    const row=database.prepare(`
      SELECT w.situation_id,w.venue_ref,w.due_at,w.witness_situations_json
      FROM world_arrival_perception_work w
      WHERE w.completed_at IS NULL AND w.due_at<=?
        ${debtFilter}
      ORDER BY w.due_at,w.situation_id LIMIT 1
    `).get(at);
    return row===undefined?[]:[Object.freeze({
      situationId:row.situation_id,venueRef:row.venue_ref,dueAt:row.due_at,
      witnesses:Object.freeze(JSON.parse(row.witness_situations_json)),
    })];
  },

  arrivalPerceptionPending(situationId){
    assertId("arrival social prerequisite",situationId);
    return database.prepare(`
      SELECT 1 FROM world_arrival_perception_work
      WHERE situation_id=? AND completed_at IS NULL
    `).get(situationId)!==undefined;
  },

  completeArrivalPerception({situationId,encounterRef=null,at}){
    assertId("arrival perception situation",situationId);
    if(encounterRef!==null)assertId("arrival perception story",encounterRef);
    assertIsoTimestamp("arrival perception completed",at);
    try{
      const prior=database.prepare(`
        SELECT result_encounter_ref,completed_at FROM world_arrival_perception_work
        WHERE situation_id=?
      `).get(situationId);
      if(prior===undefined)throw new TypeError("arrival perception work missing");
      if(prior.completed_at!==null){
        if(prior.result_encounter_ref!==encounterRef)throw new TypeError("arrival perception conflicts");
        return;
      }
      database.prepare(`
        UPDATE world_arrival_perception_work
        SET result_encounter_ref=?,completed_at=?
        WHERE situation_id=? AND completed_at IS NULL
      `).run(encounterRef,at,situationId);
    }catch(error){throw translateStorageError(error);}
  },

  // ---------------------------------------------------------------------------
  // Social Opportunity Queue (Arrival, Need-Band, Witnessed & Reciprocity)
  // ---------------------------------------------------------------------------

  enqueueSocialOpportunity({
    threadId,situationId,dueAt,trigger="arrival",needBand=null,visitSince=null,
  }){
    assertId("social opportunity Thread",threadId);
    assertId("social opportunity situation",situationId);
    assertIsoTimestamp("social opportunity due",dueAt);
    if(!["arrival","activity_change","need_band"].includes(trigger)){
      throw new TypeError("social opportunity trigger is invalid");
    }
    if(trigger!=="arrival")assertIsoTimestamp("social visit start",visitSince);
    if(trigger==="need_band"&&![0.4,0.6].includes(needBand)){
      throw new TypeError("social need band is invalid");
    }
    return database.transaction(()=>{
      // A Body crossing belongs to a continuous lived visit, not to each
      // situation enacted inside that visit. Completed rows remain evidence
      // and cannot be replayed by subsequent activity changes or renewals.
      const key=trigger==="arrival"?situationId
        :`social_${sha256(canonicalJson(trigger==="need_band"
          ?{threadId,visitSince,trigger,needBand}
          :{threadId,situationId,trigger,needBand}))}`;
      if(trigger!=="arrival"){
        if(trigger==="need_band"&&database.prepare(`
          SELECT 1 FROM world_social_opportunities WHERE situation_id=?
        `).get(key)!==undefined){
          return Object.freeze({inserted:false,alreadyScheduled:true,dueAt});
        }
        const used=database.prepare(`
          SELECT COUNT(*) AS n FROM world_social_opportunities
          WHERE thread_id=? AND visit_since=? AND trigger_kind!='arrival'
        `).get(threadId,visitSince).n;
        if(used>=3)return Object.freeze({inserted:false,capped:true,dueAt});
      }
      const inserted=database.prepare(`
        INSERT OR IGNORE INTO world_social_opportunities(
          situation_id,anchor_situation_id,thread_id,due_at,
          trigger_kind,need_band,visit_since
        ) VALUES(?,?,?,?,?,?,?)
      `).run(key,trigger==="arrival"?null:situationId,threadId,dueAt,
        trigger,needBand,visitSince).changes===1;
      return Object.freeze({inserted,capped:false,dueAt});
    });
  },

  socialChoicesThisVisit({threadId,counterpartyThreadId,visitSince,limit=3}){
    assertId("social choice Thread",threadId);
    assertId("social choice counterpart",counterpartyThreadId);
    assertIsoTimestamp("social shared visit",visitSince);
    return database.prepare(`
      SELECT due_at,decision_json FROM (
        SELECT due_at,decision_json
        FROM world_social_opportunities
        WHERE thread_id=? AND due_at>=? AND completed_at IS NOT NULL
        UNION ALL
        SELECT due_at,decision_json
        FROM world_observed_social_opportunities
        WHERE thread_id=? AND due_at>=? AND completed_at IS NOT NULL
      ) WHERE decision_json IS NOT NULL
        AND (json_extract(decision_json,'$.counterpartyThreadId')=?
          OR EXISTS (SELECT 1 FROM json_each(decision_json,'$.consideredThreadIds')
            WHERE value=?))
        AND json_extract(decision_json,'$.initiation.act') IS NOT NULL
      ORDER BY due_at DESC LIMIT ?
    `).all(threadId,visitSince,threadId,visitSince,counterpartyThreadId,
      counterpartyThreadId,limit)
      .reverse().map(row=>{
        const witness=JSON.parse(row.decision_json);
        return Object.freeze({
          at:row.due_at,act:witness.initiation?.act??null,
          towardThreadId:witness.counterpartyThreadId??null,
          expression:witness.initiation?.expression??null,
          reportedReason:witness.initiation?.reportedReason??null,
        });
      });
  },

  reconsiderationCountForPair({threadId,counterpartyThreadId,visitSince}){
    assertId("reconsideration Thread",threadId);
    assertId("reconsideration counterpart",counterpartyThreadId);
    assertIsoTimestamp("reconsideration visit start",visitSince);
    return database.prepare(`
      SELECT COUNT(*) AS n FROM world_social_opportunities
      WHERE thread_id=? AND visit_since=? AND trigger_kind!='arrival'
        AND completed_at IS NOT NULL
        AND (json_extract(decision_json,'$.counterpartyThreadId')=?
          OR EXISTS (SELECT 1 FROM json_each(decision_json,'$.consideredThreadIds')
            WHERE value=?))
    `).get(threadId,visitSince,counterpartyThreadId,counterpartyThreadId).n;
  },

  // A conversation between two people answers the one-shot chances they still
  // held toward each other; settle them rather than start a parallel talk.
  supersedePairSocialOpportunities({threadIds,at,encounterRef}){
    const [first,second]=threadIds;
    assertId("conversation participant",first);
    assertId("conversation participant",second);
    assertIsoTimestamp("conversation time",at);
    assertId("conversation encounterRef",encounterRef);
    return database.prepare(`
      UPDATE world_observed_social_opportunities
      SET started_at=?,completed_at=?,outcome='superseded_by_conversation',
        decision_json=json_object('counterpartyThreadId',counterparty_thread_id,
          'encounterRef',?)
      WHERE started_at IS NULL
        AND ((thread_id=? AND counterparty_thread_id=?)
          OR (thread_id=? AND counterparty_thread_id=?))
    `).run(at,at,encounterRef,first,second,second,first).changes;
  },

  enqueueObservedSocialOpportunity({
    encounterRef,threadId,situationId,counterpartyThreadId,venueRef,dueAt,
    sourceKind="arrival",visitSince=null,
  }){
    for(const [name,id] of Object.entries({
      encounterRef,threadId,situationId,counterpartyThreadId,venueRef,
    }))assertId(`noticed social ${name}`,id);
    assertIsoTimestamp("noticed social time",dueAt);
    if(threadId===counterpartyThreadId)throw new TypeError("social observer must be another person");
    if(!["arrival","social_act"].includes(sourceKind)){
      throw new TypeError("social opportunity source is invalid");
    }
    if(sourceKind==="social_act")assertIsoTimestamp("shared visit start",visitSince);
    return database.transaction(()=>{
      if(sourceKind==="social_act"){
        const count=database.prepare(`
          SELECT COUNT(*) AS n FROM world_observed_social_opportunities
          WHERE source_kind='social_act' AND venue_ref=?
            AND due_at>=? AND due_at<=?
            AND ((thread_id=? AND counterparty_thread_id=?)
              OR (thread_id=? AND counterparty_thread_id=?))
        `).get(venueRef,visitSince,dueAt,threadId,counterpartyThreadId,
          counterpartyThreadId,threadId).n;
        if(count>=4)return Object.freeze({inserted:false,capped:true,dueAt});
      }
      const inserted=database.prepare(`
        INSERT OR IGNORE INTO world_observed_social_opportunities(
          encounter_ref,thread_id,situation_id,counterparty_thread_id,
          venue_ref,due_at,source_kind
        ) VALUES(?,?,?,?,?,?,?)
      `).run(encounterRef,threadId,situationId,counterpartyThreadId,venueRef,
        dueAt,sourceKind).changes===1;
      return Object.freeze({inserted,capped:false,dueAt});
    });
  },

  nextSocialOpportunityAt({after=null,asOf=null}={}){
    if(after!==null)assertIsoTimestamp("social opportunity after",after);
    if(asOf!==null)assertIsoTimestamp("social opportunity asOf",asOf);
    const hasDebt=worldTableExists(database,"lived_now_next_boundaries");
    const debtFilter=hasDebt?`
        AND NOT EXISTS (
          SELECT 1 FROM lived_now_next_boundaries b
          WHERE (b.thread_id=o.thread_id OR b.thread_id=o.counterparty_thread_id)
            AND (b.failed_attempts>0 OR b.due_at<=o.due_at
              OR (? IS NOT NULL AND b.due_at<=?))
        )`:"";
    return database.prepare(`
      SELECT o.due_at FROM (
        SELECT thread_id,NULL AS counterparty_thread_id,due_at
        FROM world_social_opportunities WHERE started_at IS NULL
        UNION ALL
        SELECT thread_id,counterparty_thread_id,due_at
        FROM world_observed_social_opportunities WHERE started_at IS NULL
      ) o
      WHERE (? IS NULL OR o.due_at>?)
        AND NOT EXISTS (SELECT 1 FROM thread_life_rest life_rest WHERE life_rest.thread_id IN (o.thread_id,o.counterparty_thread_id))
        ${debtFilter}
      ORDER BY o.due_at LIMIT 1
    `).get(...(hasDebt?[after,after,asOf,asOf]:[after,after]))?.due_at??null;
  },

  listDueSocialOpportunities({at,limit=8}){
    assertIsoTimestamp("social opportunity now",at);
    const hasDebt=worldTableExists(database,"lived_now_next_boundaries");
    const debtFilter=hasDebt?`
      AND NOT EXISTS (
        SELECT 1 FROM lived_now_next_boundaries b
        WHERE (b.thread_id=o.thread_id OR b.thread_id=o.counterparty_thread_id)
          AND (b.failed_attempts>0 OR b.due_at<=?)
      )`:"";
    if(!Number.isSafeInteger(limit)||limit<1||limit>16){
      throw new TypeError("bounded social opportunity read requires 1-16 entries");
    }
    // Filter known parties' unresolved life in SQL *before* the bound.
    // Arrival candidates must additionally be checked against their venue.
    return database.prepare(`
      SELECT o.* FROM (
        SELECT 'arrival' AS kind,NULL AS encounter_ref,thread_id,
          COALESCE(anchor_situation_id,situation_id) AS situation_id,
          situation_id AS opportunity_id,trigger_kind,need_band,visit_since,
          NULL AS counterparty_thread_id,NULL AS venue_ref,NULL AS source_kind,due_at
        FROM world_social_opportunities WHERE started_at IS NULL AND due_at<=?
        UNION ALL
        SELECT 'observed' AS kind,encounter_ref,thread_id,situation_id,
          NULL AS opportunity_id,'observed' AS trigger_kind,NULL AS need_band,
          NULL AS visit_since,counterparty_thread_id,venue_ref,source_kind,due_at
        FROM world_observed_social_opportunities
        WHERE started_at IS NULL AND due_at<=?
      ) o
      WHERE NOT EXISTS (SELECT 1 FROM thread_life_rest life_rest WHERE life_rest.thread_id IN (o.thread_id,o.counterparty_thread_id))
        ${debtFilter}
      ORDER BY o.due_at,o.kind,o.situation_id LIMIT ?
    `).all(...(hasDebt?[at,at,at,limit]:[at,at,limit])).map(row=>Object.freeze({
      kind:row.kind,sourceEncounterRef:row.encounter_ref,
      threadId:row.thread_id,situationId:row.situation_id,
      opportunityId:row.opportunity_id,trigger:row.trigger_kind,
      needBand:row.need_band,visitSince:row.visit_since,
      counterpartyThreadId:row.counterparty_thread_id,
      venueRef:row.venue_ref,sourceKind:row.source_kind,dueAt:row.due_at,
    }));
  },

  isClaimedSpokenSocialOpportunity({encounterRef,threadId,counterpartyThreadId}){
    assertId("claimed social encounterRef",encounterRef);
    assertId("claimed social Thread",threadId);
    assertId("claimed social counterpart",counterpartyThreadId);
    return database.prepare(`
      SELECT 1 FROM world_observed_social_opportunities
      WHERE encounter_ref=? AND thread_id=? AND counterparty_thread_id=?
        AND source_kind='social_act' AND started_at IS NOT NULL
        AND completed_at IS NULL
      LIMIT 1
    `).get(encounterRef,threadId,counterpartyThreadId)!==undefined;
  },

  claimDueSocialOpportunity({at,selected=null}){
    assertIsoTimestamp("social opportunity now",at);
    return database.transaction(()=>{
      const row=database.prepare(`
        SELECT * FROM (
          SELECT 'arrival' AS kind,NULL AS encounter_ref,thread_id,
            COALESCE(anchor_situation_id,situation_id) AS situation_id,
            situation_id AS opportunity_id,trigger_kind,need_band,visit_since,
            NULL AS counterparty_thread_id,NULL AS venue_ref,NULL AS source_kind,due_at
          FROM world_social_opportunities
          WHERE started_at IS NULL AND due_at<=?
          UNION ALL
          SELECT 'observed' AS kind,encounter_ref,thread_id,situation_id,
            NULL AS opportunity_id,'observed' AS trigger_kind,NULL AS need_band,
            NULL AS visit_since,counterparty_thread_id,venue_ref,source_kind,due_at
          FROM world_observed_social_opportunities
          WHERE started_at IS NULL AND due_at<=?
        ) o
        WHERE NOT EXISTS (SELECT 1 FROM thread_life_rest life_rest WHERE life_rest.thread_id IN (o.thread_id,o.counterparty_thread_id))
          AND (? IS NULL OR (o.kind=? AND o.thread_id=?
          AND COALESCE(o.opportunity_id,o.situation_id)=?
          AND (? IS NULL OR o.encounter_ref=?)))
        ORDER BY o.due_at,o.kind,o.situation_id LIMIT 1
      `).get(at,at,selected?.kind??null,selected?.kind??null,
        selected?.threadId??null,selected?.opportunityId??selected?.situationId??null,
        selected?.sourceEncounterRef??null,selected?.sourceEncounterRef??null);
      if(row===undefined)return null;
      const observed=row.kind==="observed";
      const changed=observed
        ?database.prepare(`
          UPDATE world_observed_social_opportunities SET started_at=?
          WHERE encounter_ref=? AND thread_id=? AND started_at IS NULL
        `).run(at,row.encounter_ref,row.thread_id).changes
        :database.prepare(`
          UPDATE world_social_opportunities SET started_at=?
          WHERE situation_id=? AND started_at IS NULL
        `).run(at,row.opportunity_id).changes;
      if(changed!==1)return null;
      return Object.freeze({
        kind:row.kind,sourceEncounterRef:row.encounter_ref,
        threadId:row.thread_id,situationId:row.situation_id,
        opportunityId:row.opportunity_id,trigger:row.trigger_kind,
        needBand:row.need_band,visitSince:row.visit_since,
        counterpartyThreadId:row.counterparty_thread_id,
        venueRef:row.venue_ref,sourceKind:row.source_kind,dueAt:row.due_at,
      });
    });
  },

  completeSocialOpportunity({
    situationId,at,outcome,sourceEncounterRef=null,threadId=null,decision=null,
    opportunityId=null,
  }){
    assertId("social opportunity situation",situationId);
    const observed=sourceEncounterRef!==null;
    if(observed){
      assertId("observed social source",sourceEncounterRef);
      assertId("observed social Thread",threadId);
    }
    assertIsoTimestamp("social opportunity completion",at);
    if(!["no_co_presence","missed_window","expired","life_unresolved","background","not_initiated","acted","not_met","met","scene_changed",
      "need_unreached","pair_limit","interrupted"].includes(outcome)){
      throw new TypeError("social opportunity outcome is invalid");
    }
    const table=observed
      ?"world_observed_social_opportunities":"world_social_opportunities";
    const where=observed?"encounter_ref=? AND thread_id=?":"situation_id=?";
    const args=observed?[sourceEncounterRef,threadId]:[opportunityId??situationId];
    if(decision!==null&&(typeof decision!=="object"||Array.isArray(decision))){
      throw new TypeError("social decision witness must be structured evidence");
    }
    const decisionJson=decision===null?null:canonicalJson(decision);
    try{
      const row=database.prepare(`
        SELECT started_at,completed_at,outcome,decision_json FROM ${table} WHERE ${where}
      `).get(...args);
      if(!row?.started_at)throw new TypeError("social opportunity was not started");
      if(row.completed_at!==null){
        if(row.outcome!==outcome||row.decision_json!==decisionJson){
          throw new TypeError("social opportunity outcome or evidence conflicts");
        }
        return;
      }
      database.prepare(`
        UPDATE ${table} SET completed_at=?,outcome=?,decision_json=?
        WHERE ${where} AND completed_at IS NULL
      `).run(at,outcome,decisionJson,...args);
    }catch(error){throw translateStorageError(error);}
  },

  inspectSocialOpportunities(threadId,{limit=12}={}){
    assertId("social opportunity Thread",threadId);
    if(!Number.isSafeInteger(limit)||limit<1||limit>40){
      throw new TypeError("social opportunity inspection limit must be 1-40");
    }
    return database.prepare(`
      SELECT * FROM (
        SELECT 'arrival' AS kind,NULL AS encounter_ref,
          COALESCE(anchor_situation_id,situation_id) AS situation_id,
          due_at,started_at,completed_at,outcome,decision_json,
          trigger_kind,need_band,visit_since
        FROM world_social_opportunities WHERE thread_id=?
        UNION ALL
        SELECT 'observed' AS kind,encounter_ref,
          situation_id,due_at,started_at,completed_at,outcome,decision_json,
          CASE WHEN source_kind='social_act' THEN 'social_act'
            ELSE 'observed' END AS trigger_kind,
          NULL AS need_band,NULL AS visit_since
        FROM world_observed_social_opportunities WHERE thread_id=?
      ) ORDER BY due_at DESC LIMIT ?
    `).all(threadId,threadId,limit).map(row=>Object.freeze({
      kind:row.kind,sourceEncounterRef:row.encounter_ref,
      situationId:row.situation_id,dueAt:row.due_at,
      trigger:row.trigger_kind,needBand:row.need_band,
      visitSince:row.visit_since,startedAt:row.started_at,
      outcome:row.outcome??(row.started_at===null?"pending":"interrupted"),
      decision:row.decision_json===null?null:JSON.parse(row.decision_json),
      completedAt:row.completed_at,
    }));
  },

  // ---------------------------------------------------------------------------
  // Environmental Arrival / Stay / Ambient Scene Opportunities & Place Ambience
  // ---------------------------------------------------------------------------

  enqueueEnvironmentalOpportunity({threadId,situationId,dueAt,kind="arrival"}){
    assertId("World opportunity threadId",threadId);
    assertId("World opportunity situationId",situationId);
    assertIsoTimestamp("World opportunity dueAt",dueAt);
    if(kind!=="arrival"&&kind!=="stay"){
      throw new TypeError("World environmental opportunity kind must be arrival or stay");
    }
    const table=environmentOpportunityTable(kind);
    const inserted=database.prepare(`
      INSERT OR IGNORE INTO ${table}(situation_id,thread_id,due_at)
      VALUES(?,?,?)
    `).run(situationId,threadId,dueAt).changes===1;
    return Object.freeze({threadId,situationId,dueAt,kind,inserted});
  },

  enqueueSceneAmbientOpportunity({sceneRef,threadId,situationId,dueAt}){
    assertId("World ambient scene",sceneRef);
    assertId("World ambient Thread",threadId);
    assertId("World ambient situation",situationId);
    assertIsoTimestamp("World ambient consideration",dueAt);
    const inserted=database.prepare(`
      INSERT INTO world_ambient_scene_frontier(scene_ref,thread_id,situation_id,due_at)
      VALUES(?,?,?,?)
      ON CONFLICT(scene_ref) DO UPDATE SET
        thread_id=excluded.thread_id,situation_id=excluded.situation_id,
        due_at=excluded.due_at,decision_json=NULL,
        result_encounter_ref=NULL,completed_at=NULL
      WHERE world_ambient_scene_frontier.completed_at IS NOT NULL
        AND excluded.due_at>world_ambient_scene_frontier.due_at
    `).run(sceneRef,threadId,situationId,dueAt).changes===1;
    return Object.freeze({sceneRef,threadId,situationId,dueAt,inserted});
  },

  inspectEnvironmentalOpportunities(threadId,{limit=12}={}){
    assertId("World opportunity Thread",threadId);
    if(!Number.isSafeInteger(limit)||limit<1||limit>40){
      throw new TypeError("World opportunity inspection limit must be 1-40");
    }
    return database.prepare(`
      SELECT * FROM (
        SELECT 'arrival' AS kind,situation_id,due_at,decision_json,result_encounter_ref,completed_at
        FROM world_environment_opportunities WHERE thread_id=?
        UNION ALL
        SELECT 'stay' AS kind,situation_id,due_at,decision_json,result_encounter_ref,completed_at
        FROM world_environment_stay_opportunities WHERE thread_id=?
        UNION ALL
        SELECT 'scene' AS kind,situation_id,due_at,decision_json,result_encounter_ref,completed_at
        FROM world_ambient_scene_frontier WHERE thread_id=?
      ) ORDER BY due_at DESC,situation_id DESC LIMIT ?
    `).all(threadId,threadId,threadId,limit).map((row)=>Object.freeze({
      kind:row.kind,
      situationId:row.situation_id,
      dueAt:row.due_at,
      outcome:row.decision_json===null?"pending":JSON.parse(row.decision_json).outcome,
      encounterId:row.result_encounter_ref,
      completedAt:row.completed_at,
    }));
  },

  nextEnvironmentalOpportunityAt(){
    return database.prepare(`
      SELECT due_at FROM (
        SELECT thread_id,due_at FROM world_environment_opportunities WHERE completed_at IS NULL
        UNION ALL
        SELECT thread_id,due_at FROM world_environment_stay_opportunities WHERE completed_at IS NULL
        UNION ALL
        SELECT thread_id,due_at FROM world_ambient_scene_frontier WHERE completed_at IS NULL
      ) o WHERE NOT EXISTS (SELECT 1 FROM thread_life_rest life_rest WHERE life_rest.thread_id=o.thread_id)
      ORDER BY due_at LIMIT 1
    `).get()?.due_at??null;
  },

  listDueEnvironmentalOpportunities({at,limit=1}){
    assertIsoTimestamp("World opportunity at",at);
    if(!Number.isSafeInteger(limit)||limit<1||limit>4){
      throw new TypeError("World opportunity limit must be 1-4");
    }
    return database.prepare(`
      SELECT * FROM (
        SELECT 'arrival' AS kind,NULL AS scene_ref,thread_id,situation_id,due_at,decision_json
        FROM world_environment_opportunities
        WHERE completed_at IS NULL AND due_at<=?
        UNION ALL
        SELECT 'stay' AS kind,NULL AS scene_ref,thread_id,situation_id,due_at,decision_json
        FROM world_environment_stay_opportunities
        WHERE completed_at IS NULL AND due_at<=?
        UNION ALL
        SELECT 'scene' AS kind,scene_ref,thread_id,situation_id,due_at,decision_json
        FROM world_ambient_scene_frontier
        WHERE completed_at IS NULL AND due_at<=?
      ) o WHERE NOT EXISTS (SELECT 1 FROM thread_life_rest life_rest WHERE life_rest.thread_id=o.thread_id)
      ORDER BY due_at,situation_id LIMIT ?
    `).all(at,at,at,limit).map((row)=>Object.freeze({
      kind:row.kind,sceneRef:row.scene_ref,
      threadId:row.thread_id,situationId:row.situation_id,dueAt:row.due_at,
      decision:row.decision_json===null?null:JSON.parse(row.decision_json),
    }));
  },

  recordEnvironmentalOpportunityDecision({situationId,sceneRef=null,decision,kind="arrival"}){
    assertId("World opportunity situationId",situationId);
    const table=environmentOpportunityTable(kind);
    const key=kind==="scene"?sceneRef:situationId;
    if(kind==="scene")assertId("World ambient scene",key);
    if(!["no_change","changed","not_observable"].includes(decision?.outcome)
      ||typeof decision.occurredAt!=="string"
      ||(decision.outcome==="changed")!==
        (typeof decision.occurrenceText==="string"&&decision.occurrenceText.trim().length>0)
      ||!Array.isArray(decision.presence)
      ||(decision.outcome==="changed")!==(decision.presence.length>0)
      ||decision.presence.length>2){
      throw new TypeError("World initial event decision is invalid");
    }
    assertIsoTimestamp("World initial occurredAt",decision.occurredAt);
    for(const item of decision.presence){
      assertId("World potential observer",item.threadId);
      assertId("World observer situation",item.situationId);
    }
    if(new Set(decision.presence.map((item)=>item.threadId)).size!==decision.presence.length){
      throw new TypeError("World initial observers must be distinct");
    }
    const body=canonicalJson(decision);
    try{
      database.prepare(`
        UPDATE ${table} SET decision_json=?
        WHERE ${kind==="scene"?"scene_ref":"situation_id"}=? AND decision_json IS NULL AND completed_at IS NULL
      `).run(body,key);
      const recorded=database.prepare(`
        SELECT decision_json FROM ${table} WHERE ${kind==="scene"?"scene_ref":"situation_id"}=?
      `).get(key);
      if(recorded?.decision_json!==body)throw new TypeError("World initial decision conflicts");
      return Object.freeze(JSON.parse(body));
    }catch(error){throw translateStorageError(error);}
  },

  // The ambience the World described of a place, kept for each Thread
  // present then (World events v3).
  recordAmbience({at,placeRef,ambience,present}){
    assertIsoTimestamp("ambience at",at);
    assertNonEmpty("ambience place",placeRef);
    assertPlainObject("ambience",ambience);
    if(!Array.isArray(present)||present.length>8)throw new TypeError("ambience presence must be bounded");
    if(!worldTableExists(database,"world_ambience_records"))return;
    const insert=database.prepare(`INSERT OR IGNORE INTO world_ambience_records(thread_id,at,place_ref,situation_id,ambience_json)
      VALUES (?,?,?,?,?)`);
    for(const {threadId,situationId} of present){
      assertId("ambience Thread",threadId);
      assertId("ambience situation",situationId);
      insert.run(threadId,at,placeRef,situationId,canonicalJson(ambience));
    }
  },
  // The ambience of the places this Thread was in, newest first.
  listAmbience(threadId,{since,until,limit=24}={}){
    assertId("ambience threadId",threadId);
    assertIsoTimestamp("ambience since",since);
    assertIsoTimestamp("ambience until",until);
    if(!Number.isSafeInteger(limit)||limit<1||limit>48)throw new TypeError("ambience must be bounded");
    if(!worldTableExists(database,"world_ambience_records"))return Object.freeze([]);
    return Object.freeze(database.prepare(`SELECT at,place_ref AS placeRef,situation_id AS situationId,ambience_json
      FROM world_ambience_records WHERE thread_id=? AND at>=? AND at<=? ORDER BY at DESC LIMIT ?`)
      .all(threadId,since,until,limit).map(({ambience_json,...row})=>Object.freeze({...row,...JSON.parse(ambience_json)})));
  },

  // The ambience World described of one place while this Thread was there,
  // newest first, over the last week.
  listAmbienceAt(threadId,placeRef,{until,limit=12}={}){
    assertId("ambience threadId",threadId);
    assertNonEmpty("ambience place",placeRef);
    assertIsoTimestamp("ambience until",until);
    if(!Number.isSafeInteger(limit)||limit<1||limit>24)throw new TypeError("ambience must be bounded");
    if(!worldTableExists(database,"world_ambience_records"))return Object.freeze([]);
    return Object.freeze(database.prepare(`SELECT at,place_ref AS placeRef,situation_id AS situationId,ambience_json
      FROM world_ambience_records WHERE thread_id=? AND place_ref=? AND at>=? AND at<=? ORDER BY at DESC LIMIT ?`)
      .all(threadId,placeRef,new Date(Date.parse(until)-7*86_400_000).toISOString(),until,limit)
      .map(({ambience_json,...row})=>Object.freeze({...row,...JSON.parse(ambience_json)})));
  },

  completeEnvironmentalOpportunity({situationId,sceneRef=null,resultEncounterRef=null,completedAt,kind="arrival"}){
    assertId("World opportunity situationId",situationId);
    const table=environmentOpportunityTable(kind);
    const key=kind==="scene"?sceneRef:situationId;
    if(kind==="scene")assertId("World ambient scene",key);
    if(resultEncounterRef!==null)assertId("World initial result",resultEncounterRef);
    assertIsoTimestamp("World initial completedAt",completedAt);
    try{
      const row=database.prepare(`
        SELECT decision_json,result_encounter_ref,completed_at
        FROM ${table} WHERE ${kind==="scene"?"scene_ref":"situation_id"}=?
      `).get(key);
      if(!row?.decision_json)throw new TypeError("World initial decision not recorded");
      const decision=JSON.parse(row.decision_json);
      if((decision.outcome==="changed")!==(resultEncounterRef!==null)){
        throw new TypeError("World initial result conflicts with decision");
      }
      if(row.completed_at!==null){
        if(row.result_encounter_ref!==resultEncounterRef){
          throw new TypeError("World initial completion conflicts");
        }
        return;
      }
      database.prepare(`
        UPDATE ${table} SET result_encounter_ref=?,completed_at=?
        WHERE ${kind==="scene"?"scene_ref":"situation_id"}=? AND completed_at IS NULL
      `).run(resultEncounterRef,completedAt,key);
    }catch(error){throw translateStorageError(error);}
  },

  // ---------------------------------------------------------------------------
  // Environmental Story Lookup & Follow-Up Continuation Queue
  // ---------------------------------------------------------------------------

  getThreadEnvironmentalStory({threadId,situationId,occurredAt}){
    assertId("environmental story Thread",threadId);
    assertId("environmental story situation",situationId);
    assertIsoTimestamp("environmental story time",occurredAt);
    const row=database.prepare(`
      SELECT e.encounter_id FROM encounter_story_records e
      JOIN encounter_story_thread_presence p ON p.encounter_ref=e.encounter_id
      WHERE e.occurred_at=? AND p.thread_id=? AND p.situation_id=?
        AND json_array_length(json_extract(e.story_json,'$.beats'))=1
        AND json_extract(e.story_json,'$.beats[0].kind')='occurrence'
        AND json_extract(e.story_json,'$.beats[0].actorThreadId') IS NULL
        AND (SELECT COUNT(*) FROM encounter_story_thread_presence other
          WHERE other.encounter_ref=e.encounter_id)=1
      ORDER BY e.encounter_id LIMIT 1
    `).get(occurredAt,threadId,situationId);
    return row===undefined?null:store.getEncounterStory(row.encounter_id);
  },

  getSharedEnvironmentalStory({occurredAt,placeRef}) {
    assertIsoTimestamp("shared occurrence occurredAt",occurredAt);
    assertId("shared occurrence placeRef",placeRef);
    const row=database.prepare(`
      SELECT encounter_id FROM encounter_story_records
      WHERE occurred_at=?
        AND json_array_length(json_extract(story_json,'$.beats'))=1
        AND json_extract(story_json,'$.beats[0].kind')='occurrence'
        AND json_extract(story_json,'$.beats[0].actorThreadId') IS NULL
        AND EXISTS (
          SELECT 1 FROM json_each(visualization_source_refs_json)
          WHERE value=?
        )
      ORDER BY encounter_id LIMIT 1
    `).get(occurredAt,placeRef);
    return row===undefined?null:store.getEncounterStory(row.encounter_id);
  },

  inspectEnvironmentalFollowup(sourceEncounterRef) {
    assertId("World follow-up source",sourceEncounterRef);
    const row=database.prepare(`
      SELECT place_ref,due_at,decision_json,result_encounter_ref,completed_at
      FROM world_environment_followups WHERE source_encounter_ref=?
    `).get(sourceEncounterRef);
    if(row===undefined)return null;
    return Object.freeze({
      sourceEncounterRef,
      placeRef:row.place_ref,
      dueAt:row.due_at,
      outcome:row.decision_json===null?"pending":JSON.parse(row.decision_json).outcome,
      completedAt:row.completed_at,
      continuation:row.result_encounter_ref===null
        ?null:store.getEncounterStory(row.result_encounter_ref),
    });
  },

  nextEnvironmentalFollowupAt() {
    const row=database.prepare(`
      SELECT due_at FROM world_environment_followups
      WHERE completed_at IS NULL ORDER BY due_at LIMIT 1
    `).get();
    return row?.due_at??null;
  },

  listDueEnvironmentalFollowups({at,limit=2}) {
    assertIsoTimestamp("World follow-up at",at);
    if(!Number.isSafeInteger(limit)||limit<1||limit>8){
      throw new TypeError("World follow-up limit must be 1-8");
    }
    return database.prepare(`
      SELECT source_encounter_ref,place_ref,due_at,decision_json
      FROM world_environment_followups
      WHERE completed_at IS NULL AND due_at<=?
      ORDER BY due_at,source_encounter_ref LIMIT ?
    `).all(at,limit).map((row)=>Object.freeze({
      sourceEncounterRef:row.source_encounter_ref,
      placeRef:row.place_ref,
      dueAt:row.due_at,
      decision:row.decision_json===null?null:JSON.parse(row.decision_json),
    }));
  },

  recordEnvironmentalFollowupDecision({sourceEncounterRef,decision}) {
    assertId("World follow-up source",sourceEncounterRef);
    if(!["not_observable","no_change","changed","unobserved"].includes(decision?.outcome)){
      throw new TypeError("World follow-up outcome is invalid");
    }
    if((decision.outcome==="changed")!==(
      typeof decision.occurrenceText==="string"&&decision.occurrenceText.trim()!==""
    )){
      throw new TypeError("World follow-up occurrence is inconsistent");
    }
    if(!Array.isArray(decision.potentialObservers)||decision.potentialObservers.length>4
      ||(decision.outcome==="changed"&&decision.potentialObservers.length===0)
      ||(decision.outcome!=="changed"&&decision.potentialObservers.length!==0)){
      throw new TypeError("World change requires potential observers");
    }
    const ids=new Set();
    for(const observer of decision.potentialObservers){
      assertId("World observer Thread",observer.threadId);
      assertId("World observer situation",observer.situationId);
      if(ids.has(observer.threadId))throw new TypeError("World observer is duplicated");
      ids.add(observer.threadId);
    }
    const body=canonicalJson({
      outcome:decision.outcome,
      occurrenceText:decision.outcome==="changed"?decision.occurrenceText.trim():null,
      potentialObservers:decision.potentialObservers,
    });
    try{
      database.prepare(`
        UPDATE world_environment_followups SET decision_json=?
        WHERE source_encounter_ref=? AND decision_json IS NULL AND completed_at IS NULL
      `).run(body,sourceEncounterRef);
      const row=database.prepare(`
        SELECT decision_json FROM world_environment_followups WHERE source_encounter_ref=?
      `).get(sourceEncounterRef);
      if(row===undefined||row.decision_json!==body){
        throw new TypeError("World follow-up decision conflicts");
      }
      return Object.freeze(JSON.parse(body));
    }catch(error){throw translateStorageError(error);}
  },

  // superseded: it was to change the scene, but the place and minute already
  // hold another happening; it completes with no result of its own.
  completeEnvironmentalFollowup({sourceEncounterRef,resultEncounterRef=null,superseded=false,completedAt}) {
    assertId("World follow-up source",sourceEncounterRef);
    if(resultEncounterRef!==null)assertId("World follow-up result",resultEncounterRef);
    assertIsoTimestamp("World follow-up completedAt",completedAt);
    try{
      const row=database.prepare(`
        SELECT decision_json,result_encounter_ref,completed_at FROM world_environment_followups
        WHERE source_encounter_ref=?
      `).get(sourceEncounterRef);
      if(row===undefined||row.decision_json===null){
        throw new TypeError("World follow-up must be decided before completion");
      }
      const decision=JSON.parse(row.decision_json);
      if(superseded?decision.outcome!=="changed"||resultEncounterRef!==null
        :(decision.outcome==="changed")!==(resultEncounterRef!==null)){
        throw new TypeError("World follow-up result contradicts decision");
      }
      if(row.completed_at!==null){
        if(row.result_encounter_ref!==resultEncounterRef){
          throw new TypeError("World follow-up completion conflicts");
        }
        return Object.freeze({sourceEncounterRef,resultEncounterRef,completedAt:row.completed_at});
      }
      database.prepare(`
        UPDATE world_environment_followups SET result_encounter_ref=?,completed_at=?
        WHERE source_encounter_ref=? AND completed_at IS NULL
      `).run(resultEncounterRef,completedAt,sourceEncounterRef);
      return Object.freeze({sourceEncounterRef,resultEncounterRef,completedAt});
    }catch(error){throw translateStorageError(error);}
  }
  };
}
