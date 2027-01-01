// Role in Fibre: Durable store for routable person/Thread contact channels,
// outreach state machines, and private inbox delivery.
import {
  assertId,
  assertIsoTimestamp,
  assertNonEmpty,
  canonicalJson,
  sha256,
} from "./persistence-common.mjs";
import {
  migrateDatabase,
  translateStorageError,
} from "./persistence-sqlite.mjs";
import { openWorldStateDatabase } from "./world-state-storage.mjs";
import { createContactTables } from "./contact-schema.mjs";
import { recordMessageRelationalActs } from "./relationship-doors.mjs";

function digest(value){
  return `sha256:${sha256(canonicalJson(value))}`;
}

function capabilityIdFor({partyId,registeredAt}){
  return `pcap_${sha256(canonicalJson({partyId,registeredAt}))}`;
}

function attemptIdFor({threadId,consolidationId}){
  return `cat_${sha256(canonicalJson({threadId,consolidationId}))}`;
}

function bodyAttemptIdFor({threadId,triggerRef}){
  return `cat_${sha256(canonicalJson({threadId,triggerRef}))}`;
}

function messageIdFor({contactAttemptId,recipientPartyId,messageText}){
  return `cmsg_${sha256(canonicalJson({contactAttemptId,recipientPartyId,messageText}))}`;
}

export class ContactStore {
  #database;

  constructor(storage,{readOnly=false}={}){
    this.#database=openWorldStateDatabase(storage,{readOnly,storeName:"ContactStore"});
    try{
      if(!readOnly && !storage.schemaReady){
        migrateDatabase(this.#database);
        createContactTables(this.#database);
      }
    }catch(error){
      this.#database.close();
      throw error;
    }
  }

  close(){ this.#database.close(); }

  registerPersonCapability({partyId,displayName,registeredAt}={}){
    assertId("person contact partyId",partyId);
    if(partyId.startsWith("thr_")){
      throw new TypeError("person contact capability cannot target a Thread id");
    }
    assertNonEmpty("person contact displayName",displayName);
    assertIsoTimestamp("person contact registeredAt",registeredAt);
    const capabilityId=capabilityIdFor({partyId,registeredAt});
    const record={capabilityId,partyId,displayName:displayName.trim(),registeredAt};
    const recordDigest=digest(record);
    try{
      const prior=this.#database.prepare(`
        SELECT party_id,display_name,registered_at,record_digest
        FROM person_contact_capabilities WHERE capability_id=?
      `).get(capabilityId);
      if(prior!==undefined){
        if(prior.party_id!==partyId||prior.display_name!==record.displayName
          ||prior.registered_at!==registeredAt||prior.record_digest!==recordDigest){
          throw new TypeError(`person contact capability ${capabilityId} conflicts`);
        }
        return Object.freeze(record);
      }
      this.#database.prepare(`
        INSERT INTO person_contact_capabilities(
          capability_id,party_id,display_name,registered_at,record_digest
        ) VALUES (?,?,?,?,?)
      `).run(capabilityId,partyId,record.displayName,registeredAt,recordDigest);
      return Object.freeze(record);
    }catch(error){ throw translateStorageError(error); }
  }

  revokePersonCapability({partyId,revokedAt,reason}={}){
    assertId("person contact partyId",partyId);
    assertIsoTimestamp("person contact revokedAt",revokedAt);
    assertNonEmpty("person contact revocation reason",reason);
    const capability=this.getPersonCapability(partyId,{required:true});
    const record={
      capabilityId:capability.capabilityId,
      revokedAt,
      reason:reason.trim(),
    };
    const recordDigest=digest(record);
    try{
      const prior=this.#database.prepare(`
        SELECT revoked_at,reason,record_digest
        FROM person_contact_capability_revocations WHERE capability_id=?
      `).get(capability.capabilityId);
      if(prior!==undefined){
        if(prior.revoked_at!==revokedAt||prior.reason!==record.reason||prior.record_digest!==recordDigest){
          throw new TypeError(`person contact capability ${capability.capabilityId} revocation conflicts`);
        }
        return Object.freeze(record);
      }
      this.#database.prepare(`
        INSERT INTO person_contact_capability_revocations(
          capability_id,revoked_at,reason,record_digest
        ) VALUES (?,?,?,?)
      `).run(capability.capabilityId,revokedAt,record.reason,recordDigest);
      return Object.freeze(record);
    }catch(error){ throw translateStorageError(error); }
  }

  getPersonCapability(partyId,{required=false}={}){
    assertId("person contact partyId",partyId);
    const row=this.#database.prepare(`
      SELECT c.capability_id,c.party_id,c.display_name,c.registered_at,
        r.revoked_at,r.reason
      FROM person_contact_capabilities c
      LEFT JOIN person_contact_capability_revocations r
        ON r.capability_id=c.capability_id
      WHERE c.party_id=?
      ORDER BY c.registered_at DESC,c.capability_id DESC
      LIMIT 1
    `).get(partyId);
    if(row===undefined){
      if(required)throw new TypeError(`person contact capability for ${partyId} was not found`);
      return null;
    }
    return Object.freeze({
      capabilityId:row.capability_id,
      partyId:row.party_id,
      displayName:row.display_name,
      registeredAt:row.registered_at,
      active:row.revoked_at===null,
      revokedAt:row.revoked_at,
      revocationReason:row.reason,
    });
  }

  claimAttempt({threadId,consolidationId,startedAt}={}){
    assertId("contact attempt threadId",threadId);
    assertId("contact attempt consolidationId",consolidationId);
    assertIsoTimestamp("contact attempt startedAt",startedAt);
    const contactAttemptId=attemptIdFor({threadId,consolidationId});
    const record={contactAttemptId,threadId,consolidationId,startedAt};
    const recordDigest=digest(record);
    try{
      const prior=this.#database.prepare(`
        SELECT contact_attempt_id,thread_id,consolidation_id,started_at,record_digest
        FROM thread_contact_attempts WHERE consolidation_id=?
      `).get(consolidationId);
      if(prior!==undefined){
        if(prior.contact_attempt_id!==contactAttemptId||prior.thread_id!==threadId
          ||prior.started_at!==startedAt||prior.record_digest!==recordDigest){
          throw new TypeError(`contact attempt for ${consolidationId} conflicts`);
        }
        return Object.freeze(record);
      }
      this.#database.prepare(`
        INSERT INTO thread_contact_attempts(
          contact_attempt_id,thread_id,consolidation_id,opened_by,started_at,record_digest
        ) VALUES (?,?,?,'reflection',?,?)
      `).run(contactAttemptId,threadId,consolidationId,startedAt,recordDigest);
      return Object.freeze({...record,openedBy:"reflection",triggerRef:null,triggerPartnerId:null});
    }catch(error){ throw translateStorageError(error); }
  }

  // Open a Body-led contact attempt (from a pressing apart liked pull) without
  // a reflection consolidation. Idempotent by triggerRef; the pending-work
  // trigger automatically enqueues it for createThreadContactProcess.
  openBodyAttempt({threadId,partnerThreadId,triggerRef,startedAt}={}){
    assertId("body contact threadId",threadId);
    assertId("body contact partnerThreadId",partnerThreadId);
    assertNonEmpty("body contact triggerRef",triggerRef);
    assertIsoTimestamp("body contact startedAt",startedAt);
    const contactAttemptId=bodyAttemptIdFor({threadId,triggerRef});
    const record={
      contactAttemptId,threadId,consolidationId:null,
      openedBy:"body",triggerRef,triggerPartnerId:partnerThreadId,startedAt,
    };
    const recordDigest=digest(record);
    try{
      const prior=this.#database.prepare(`
        SELECT contact_attempt_id,thread_id,consolidation_id,opened_by,trigger_ref,trigger_partner_id,started_at
        FROM thread_contact_attempts WHERE contact_attempt_id=?
      `).get(contactAttemptId);
      if(prior!==undefined){
        return Object.freeze({
          contactAttemptId:prior.contact_attempt_id,
          threadId:prior.thread_id,
          consolidationId:prior.consolidation_id,
          openedBy:prior.opened_by,
          triggerRef:prior.trigger_ref,
          triggerPartnerId:prior.trigger_partner_id,
          startedAt:prior.started_at,
          inserted:false,
        });
      }
      this.#database.prepare(`
        INSERT INTO thread_contact_attempts(
          contact_attempt_id,thread_id,consolidation_id,opened_by,trigger_ref,trigger_partner_id,started_at,record_digest
        ) VALUES (?,?,NULL,'body',?,?,?,?)
      `).run(contactAttemptId,threadId,triggerRef,partnerThreadId,startedAt,recordDigest);
      return Object.freeze({...record,inserted:true});
    }catch(error){ throw translateStorageError(error); }
  }

  countBodyAttemptsSince({threadId,partnerThreadId=null,since}={}){
    assertId("body contact threadId",threadId);
    if(partnerThreadId!==null)assertId("body contact partnerThreadId",partnerThreadId);
    assertIsoTimestamp("body contact since",since);
    if(partnerThreadId===null){
      return this.#database.prepare(`
        SELECT COUNT(*) AS n FROM thread_contact_attempts
        WHERE thread_id=? AND opened_by='body' AND started_at>=?
      `).get(threadId,since).n;
    }
    return this.#database.prepare(`
      SELECT COUNT(*) AS n FROM thread_contact_attempts
      WHERE thread_id=? AND opened_by='body' AND started_at>=? AND trigger_partner_id=?
    `).get(threadId,since,partnerThreadId).n;
  }

  lastMessageBetween({threadId,otherThreadId,before}={}){
    assertId("message pair threadId",threadId);
    assertId("message pair otherThreadId",otherThreadId);
    assertIsoTimestamp("message pair before",before);
    const a=this.#database.prepare(`
      SELECT sent_at FROM thread_contact_messages
      WHERE sender_thread_id=? AND recipient_party_id=? AND sent_at<=?
      ORDER BY sent_at DESC LIMIT 1
    `).get(threadId,otherThreadId,before)?.sent_at??null;
    const b=this.#database.prepare(`
      SELECT sent_at FROM thread_contact_messages
      WHERE sender_thread_id=? AND recipient_party_id=? AND sent_at<=?
      ORDER BY sent_at DESC LIMIT 1
    `).get(otherThreadId,threadId,before)?.sent_at??null;
    if(a===null)return b;
    if(b===null)return a;
    return a>=b?a:b;
  }

  getAttemptByConsolidation(consolidationId){
    assertId("contact consolidationId",consolidationId);
    const row=this.#database.prepare(`
      SELECT contact_attempt_id,thread_id,consolidation_id,started_at
      FROM thread_contact_attempts WHERE consolidation_id=?
    `).get(consolidationId);
    return row===undefined?null:Object.freeze({
      contactAttemptId:row.contact_attempt_id,
      threadId:row.thread_id,
      consolidationId:row.consolidation_id,
      startedAt:row.started_at,
    });
  }

  dismissUnroutableAfterthoughtSource(consolidationId){
    assertId("unroutable contact consolidationId",consolidationId);
    // Only discard the derived work item. Its completed consolidation,
    // private afterthoughts, and experience evidence remain immutable.
    this.#database.prepare(`
      DELETE FROM thread_contact_pending_work
      WHERE kind='afterthought' AND reference=?
    `).run(consolidationId);
  }

  listUnconsideredAfterthoughtSources({limit=4}={}){
    if(!Number.isSafeInteger(limit)||limit<1||limit>256){
      throw new TypeError("contact source limit must be 1-256");
    }
    return this.#database.prepare(`
      SELECT c.consolidation_id,c.thread_id,w.due_at AS completed_at
      FROM thread_contact_pending_work w
      JOIN thread_experience_consolidations c
        ON c.consolidation_id=w.reference
      WHERE w.kind='afterthought' AND NOT EXISTS (SELECT 1 FROM thread_life_rest life_rest WHERE life_rest.thread_id=c.thread_id)
      ORDER BY w.due_at,w.reference
      LIMIT ?
    `).all(limit).map((row)=>Object.freeze({
      consolidationId:row.consolidation_id,
      threadId:row.thread_id,
      completedAt:row.completed_at,
    }));
  }

  listPendingAttempts({limit=4}={}){
    if(!Number.isSafeInteger(limit)||limit<1||limit>32){
      throw new TypeError("contact pending limit must be 1-32");
    }
    return this.#database.prepare(`
      SELECT a.contact_attempt_id,a.thread_id,a.consolidation_id,a.opened_by,a.trigger_ref,a.trigger_partner_id,a.started_at
      FROM thread_contact_pending_work w
      JOIN thread_contact_attempts a ON a.contact_attempt_id=w.reference
      WHERE w.kind='attempt' AND NOT EXISTS (SELECT 1 FROM thread_life_rest life_rest WHERE life_rest.thread_id=a.thread_id)
      ORDER BY w.due_at,w.reference
      LIMIT ?
    `).all(limit).map((row)=>Object.freeze({
      contactAttemptId:row.contact_attempt_id,
      threadId:row.thread_id,
      consolidationId:row.consolidation_id,
      openedBy:row.opened_by??"reflection",
      triggerRef:row.trigger_ref??null,
      triggerPartnerId:row.trigger_partner_id??null,
      startedAt:row.started_at,
    }));
  }

  recordStage({contactAttemptId,stage,recordedAt,payload}={}){
    assertId("contact attempt id",contactAttemptId);
    if(!["decision","expression","complete"].includes(stage)){
      throw new TypeError("contact attempt stage is invalid");
    }
    assertIsoTimestamp("contact attempt stage recordedAt",recordedAt);
    if(payload===null||typeof payload!=="object"||Array.isArray(payload)){
      throw new TypeError("contact attempt stage payload must be an object");
    }
    const attempt=this.#database.prepare(`
      SELECT started_at FROM thread_contact_attempts WHERE contact_attempt_id=?
    `).get(contactAttemptId);
    if(attempt===undefined)throw new TypeError(`contact attempt ${contactAttemptId} was not found`);
    if(Date.parse(recordedAt)<Date.parse(attempt.started_at)){
      throw new TypeError("contact attempt stage cannot predate its attempt");
    }
    if(stage==="expression"&&this.getStage(contactAttemptId,"decision")===null){
      throw new TypeError("contact expression cannot precede contact decision");
    }
    if(stage==="complete"
      &&this.getStage(contactAttemptId,"decision")===null
      &&payload.outcome!=="no_route"){
      throw new TypeError("contact completion cannot precede contact decision");
    }
    const record={contactAttemptId,stage,recordedAt,payload:structuredClone(payload)};
    const recordDigest=digest(record);
    try{
      const prior=this.#database.prepare(`
        SELECT recorded_at,payload_json,record_digest
        FROM thread_contact_attempt_stages
        WHERE contact_attempt_id=? AND stage=?
      `).get(contactAttemptId,stage);
      if(prior!==undefined){
        if(prior.recorded_at!==recordedAt
          ||prior.payload_json!==canonicalJson(record.payload)
          ||prior.record_digest!==recordDigest){
          throw new TypeError(`contact attempt ${contactAttemptId} stage ${stage} conflicts`);
        }
        return Object.freeze(record);
      }
      this.#database.prepare(`
        INSERT INTO thread_contact_attempt_stages(
          contact_attempt_id,stage,recorded_at,payload_json,record_digest
        ) VALUES (?,?,?,?,?)
      `).run(contactAttemptId,stage,recordedAt,canonicalJson(record.payload),recordDigest);
      return Object.freeze(record);
    }catch(error){ throw translateStorageError(error); }
  }

  getStage(contactAttemptId,stage){
    assertId("contact attempt id",contactAttemptId);
    if(!["decision","expression","complete"].includes(stage)){
      throw new TypeError("contact attempt stage is invalid");
    }
    const row=this.#database.prepare(`
      SELECT recorded_at,payload_json
      FROM thread_contact_attempt_stages
      WHERE contact_attempt_id=? AND stage=?
    `).get(contactAttemptId,stage);
    return row===undefined?null:Object.freeze({
      contactAttemptId,
      stage,
      recordedAt:row.recorded_at,
      payload:JSON.parse(row.payload_json),
    });
  }

  recordMessage({
    contactAttemptId,
    senderThreadId,
    recipientPartyId,
    recipientKind,
    sentAt,
    messageText,
    sourceConsolidationId,
  }={}){
    assertId("contact message attempt",contactAttemptId);
    assertId("contact message senderThreadId",senderThreadId);
    assertId("contact message recipientPartyId",recipientPartyId);
    if(!["thread","person"].includes(recipientKind)){
      throw new TypeError("contact message recipientKind is invalid");
    }
    if(recipientKind==="thread"&&!recipientPartyId.startsWith("thr_")){
      throw new TypeError("Thread contact recipient must use a thr_ id");
    }
    if(recipientKind==="person"&&recipientPartyId.startsWith("thr_")){
      throw new TypeError("Person contact recipient cannot use a thr_ id");
    }
    assertIsoTimestamp("contact message sentAt",sentAt);
    assertNonEmpty("contact message text",messageText);
    const normalizedConsolidationId=sourceConsolidationId??null;
    if(normalizedConsolidationId!==null){
      assertId("contact message sourceConsolidationId",normalizedConsolidationId);
    }
    const messageId=messageIdFor({
      contactAttemptId,
      recipientPartyId,
      messageText:messageText.trim(),
    });
    const record={
      messageId,
      contactAttemptId,
      senderThreadId,
      recipientPartyId,
      recipientKind,
      sentAt,
      messageText:messageText.trim(),
      sourceConsolidationId:normalizedConsolidationId,
    };
    const recordDigest=digest(record);
    try{
      return this.#database.transaction(() => {
      const prior=this.#database.prepare(`
        SELECT message_id,sender_thread_id,recipient_party_id,recipient_kind,
          sent_at,message_text,source_consolidation_id,record_digest
        FROM thread_contact_messages WHERE contact_attempt_id=?
      `).get(contactAttemptId);
      if(prior!==undefined){
        if(prior.message_id!==messageId||prior.sender_thread_id!==senderThreadId
          ||prior.recipient_party_id!==recipientPartyId||prior.recipient_kind!==recipientKind
          ||prior.sent_at!==sentAt||prior.message_text!==record.messageText
          ||prior.source_consolidation_id!==normalizedConsolidationId||prior.record_digest!==recordDigest){
          throw new TypeError(`contact message for ${contactAttemptId} conflicts`);
        }
        return Object.freeze(record);
      }
      this.#database.prepare(`
        INSERT INTO thread_contact_messages(
          message_id,contact_attempt_id,sender_thread_id,recipient_party_id,
          recipient_kind,sent_at,message_text,source_consolidation_id,record_digest
        ) VALUES (?,?,?,?,?,?,?,?,?)
      `).run(
        messageId,contactAttemptId,senderThreadId,recipientPartyId,
        recipientKind,sentAt,record.messageText,normalizedConsolidationId,recordDigest,
      );
      if(recipientKind==="thread"){
        this.#database.prepare(`
          INSERT OR IGNORE INTO thread_contact_receptions(
            message_id,recipient_thread_id,due_at
          ) VALUES (?,?,?)
        `).run(messageId,recipientPartyId,sentAt);
      }
      recordMessageRelationalActs(this.#database,record);
      return Object.freeze(record);
      });
    }catch(error){ throw translateStorageError(error); }
  }

  nextContactReceptionAt(){
    return this.#database.prepare(`
      SELECT r.due_at FROM thread_contact_receptions r
      WHERE r.completed_at IS NULL AND r.blocked_reason IS NULL
        AND NOT EXISTS (SELECT 1 FROM thread_life_rest life_rest WHERE life_rest.thread_id=r.recipient_thread_id)
      ORDER BY r.due_at,r.message_id LIMIT 1
    `).get()?.due_at??null;
  }

  listDueContactReceptions({at,limit=1}={}){
    assertIsoTimestamp("contact reception at",at);
    if(!Number.isSafeInteger(limit)||limit<1||limit>4)
      throw new TypeError("contact reception limit must be 1-4");
    return this.#database.prepare(`
      SELECT m.message_id,m.sender_thread_id,m.recipient_party_id,
        m.sent_at,m.message_text,r.due_at,r.situation_id,r.perceived_at,
        r.sender_name,r.reoffered_count,r.asleep_deferred_count,r.last_situation_id
      FROM thread_contact_receptions r
      JOIN thread_contact_messages m ON m.message_id=r.message_id
      WHERE r.completed_at IS NULL AND r.blocked_reason IS NULL AND r.due_at<=?
        AND NOT EXISTS (SELECT 1 FROM thread_life_rest life_rest WHERE life_rest.thread_id=r.recipient_thread_id)
      ORDER BY r.due_at,r.message_id LIMIT ?
    `).all(at,limit).map((row)=>Object.freeze({
      messageId:row.message_id,senderThreadId:row.sender_thread_id,
      recipientThreadId:row.recipient_party_id,sentAt:row.sent_at,
      dueAt:row.due_at,
      messageText:row.message_text,situationId:row.situation_id,
      perceivedAt:row.perceived_at,senderName:row.sender_name,
      reofferedCount:Number(row.reoffered_count??0),
      asleepDeferredCount:Number(row.asleep_deferred_count??0),
      lastSituationId:row.last_situation_id??null,
    }));
  }

  claimContactReception({messageId,threadId,situationId,perceivedAt,senderName}){
    assertId("contact reception messageId",messageId);
    assertId("contact reception threadId",threadId);
    assertId("contact reception situationId",situationId);
    assertIsoTimestamp("contact reception perceivedAt",perceivedAt);
    assertNonEmpty("contact reception senderName",senderName);
    this.#database.prepare(`
      UPDATE thread_contact_receptions
      SET situation_id=?,perceived_at=?,sender_name=?
      WHERE message_id=? AND recipient_thread_id=? AND situation_id IS NULL
        AND completed_at IS NULL
    `).run(situationId,perceivedAt,senderName,messageId,threadId);
    const row=this.#database.prepare(`
      SELECT situation_id,perceived_at,sender_name FROM thread_contact_receptions
      WHERE message_id=? AND recipient_thread_id=?
    `).get(messageId,threadId);
    if(row===undefined)throw new TypeError("recipient contact reception was not found");
    return Object.freeze({
      situationId:row.situation_id,perceivedAt:row.perceived_at,
      senderName:row.sender_name,
    });
  }

  deferContactReception({messageId,dueAt,lastSituationId=null,countReoffer=true,countAsleep=false}){
    assertId("contact reception messageId",messageId);
    assertIsoTimestamp("contact reception dueAt",dueAt);
    if(lastSituationId!==null)assertId("contact reception lastSituationId",lastSituationId);
    const reofferDelta=countReoffer?1:0;
    const asleepDelta=countAsleep?1:0;
    this.#database.prepare(`
      UPDATE thread_contact_receptions
      SET due_at=?,situation_id=NULL,perceived_at=NULL,sender_name=NULL,
        last_situation_id=COALESCE(?,last_situation_id),
        reoffered_count=reoffered_count+?,
        asleep_deferred_count=asleep_deferred_count+?
      WHERE message_id=? AND completed_at IS NULL AND blocked_reason IS NULL
    `).run(dueAt,lastSituationId,reofferDelta,asleepDelta,messageId);
  }

  settleContactReception({messageId,completedAt,noticedAt=null}){
    assertId("contact reception messageId",messageId);
    assertIsoTimestamp("contact reception completedAt",completedAt);
    if(noticedAt!==null)assertIsoTimestamp("contact reception noticedAt",noticedAt);
    this.#database.prepare(`
      UPDATE thread_contact_receptions
      SET completed_at=?,noticed_at=COALESCE(?,noticed_at)
      WHERE message_id=? AND completed_at IS NULL
    `).run(completedAt,noticedAt,messageId);
  }

  failContactReception({messageId,reason}){
    assertId("contact reception messageId",messageId);
    assertNonEmpty("contact reception failure",reason);
    this.#database.prepare(`
      UPDATE thread_contact_receptions
      SET failed_attempts=failed_attempts+1,
        blocked_reason=CASE WHEN failed_attempts>=2 THEN ? ELSE NULL END
      WHERE message_id=? AND completed_at IS NULL AND blocked_reason IS NULL
    `).run(reason.slice(0,180),messageId);
    return this.#database.prepare(`
      SELECT blocked_reason IS NOT NULL AS blocked
      FROM thread_contact_receptions WHERE message_id=?
    `).get(messageId)?.blocked===1;
  }

  inspectContactReceptions(threadId,{limit=12}={}){
    assertId("contact reception threadId",threadId);
    if(!Number.isSafeInteger(limit)||limit<1||limit>40)
      throw new TypeError("contact reception inspection limit must be 1-40");
    return this.#database.prepare(`
      SELECT message_id,due_at,situation_id,perceived_at,completed_at,
        blocked_reason,failed_attempts,reoffered_count,asleep_deferred_count,
        last_situation_id,noticed_at
      FROM thread_contact_receptions
      WHERE recipient_thread_id=?
      ORDER BY due_at DESC,message_id DESC LIMIT ?
    `).all(threadId,limit).map((row)=>Object.freeze({
      messageId:row.message_id,dueAt:row.due_at,
      situationId:row.situation_id,perceivedAt:row.perceived_at,
      completedAt:row.completed_at,blockedReason:row.blocked_reason,
      failedAttempts:row.failed_attempts,
      reofferedCount:Number(row.reoffered_count??0),
      asleepDeferredCount:Number(row.asleep_deferred_count??0),
      lastSituationId:row.last_situation_id??null,
      noticedAt:row.noticed_at??null,
    }));
  }


  listInbox(partyId,{limit=100}={}){
    assertId("contact inbox partyId",partyId);
    if(!Number.isSafeInteger(limit)||limit<1||limit>500){
      throw new TypeError("contact inbox limit must be 1-500");
    }
    return this.#database.prepare(`
      SELECT message_id,contact_attempt_id,sender_thread_id,recipient_party_id,
        recipient_kind,sent_at,message_text,source_consolidation_id
      FROM thread_contact_messages
      WHERE recipient_party_id=?
      ORDER BY sent_at DESC,message_id DESC
      LIMIT ?
    `).all(partyId,limit).map((row)=>Object.freeze({
      messageId:row.message_id,
      contactAttemptId:row.contact_attempt_id,
      senderThreadId:row.sender_thread_id,
      recipientPartyId:row.recipient_party_id,
      recipientKind:row.recipient_kind,
      sentAt:row.sent_at,
      messageText:row.message_text,
      sourceConsolidationId:row.source_consolidation_id,
    }));
  }

  inspectThreadContact(threadId,{limit=100}={}){
    assertId("contact inspection threadId",threadId);
    if(!Number.isSafeInteger(limit)||limit<1||limit>500){
      throw new TypeError("contact inspection limit must be 1-500");
    }
    const rows=this.#database.prepare(`
      WITH recent AS (
        SELECT contact_attempt_id,thread_id,consolidation_id,opened_by,trigger_ref,trigger_partner_id,started_at
        FROM thread_contact_attempts
        WHERE thread_id=?
        ORDER BY started_at DESC,contact_attempt_id DESC LIMIT ?
      )
      SELECT a.*,s.stage,s.recorded_at,s.payload_json
      FROM recent a LEFT JOIN thread_contact_attempt_stages s
        ON s.contact_attempt_id=a.contact_attempt_id
      ORDER BY a.started_at DESC,a.contact_attempt_id DESC,s.stage
    `).all(threadId,limit);
    const byId=new Map();
    for(const row of rows){
      let attempt=byId.get(row.contact_attempt_id);
      if(!attempt){
        attempt={
          contactAttemptId:row.contact_attempt_id,threadId:row.thread_id,
          consolidationId:row.consolidation_id,openedBy:row.opened_by??"reflection",
          triggerRef:row.trigger_ref??null,triggerPartnerId:row.trigger_partner_id??null,
          startedAt:row.started_at,
          decision:null,expression:null,complete:null,
        };
        byId.set(row.contact_attempt_id,attempt);
      }
      if(row.stage!==null){
        attempt[row.stage]={
          contactAttemptId:row.contact_attempt_id,stage:row.stage,
          recordedAt:row.recorded_at,payload:JSON.parse(row.payload_json),
        };
      }
    }
    const attempts=[...byId.values()];
    return Object.freeze({
      attempts:Object.freeze(attempts),
      sent:Object.freeze(this.listSent(threadId,{limit})),
    });
  }

  listSent(threadId,{limit=100}={}){
    assertId("contact sent threadId",threadId);
    if(!Number.isSafeInteger(limit)||limit<1||limit>500){
      throw new TypeError("contact sent limit must be 1-500");
    }
    return this.#database.prepare(`
      SELECT message_id,contact_attempt_id,sender_thread_id,recipient_party_id,
        recipient_kind,sent_at,message_text,source_consolidation_id
      FROM thread_contact_messages
      WHERE sender_thread_id=?
      ORDER BY sent_at DESC,message_id DESC
      LIMIT ?
    `).all(threadId,limit).map((row)=>Object.freeze({
      messageId:row.message_id,
      contactAttemptId:row.contact_attempt_id,
      senderThreadId:row.sender_thread_id,
      recipientPartyId:row.recipient_party_id,
      recipientKind:row.recipient_kind,
      sentAt:row.sent_at,
      messageText:row.message_text,
      sourceConsolidationId:row.source_consolidation_id,
    }));
  }

  // How many times this Thread has gone over to a person since a moment
  // (presence): a decision to go over, whatever came of it.
  countApproaches({threadId,recipientPartyId,since}={}){
    assertId("approach Thread",threadId);
    assertId("approach person",recipientPartyId);
    assertIsoTimestamp("approaches since",since);
    return this.#database.prepare(`
      SELECT COUNT(*) AS n FROM thread_contact_attempt_stages s
      JOIN thread_contact_attempts a ON a.contact_attempt_id=s.contact_attempt_id
      WHERE a.thread_id=? AND s.stage='decision' AND s.recorded_at>=?
        AND json_extract(s.payload_json,'$.decision')='go_over'
        AND json_extract(s.payload_json,'$.recipientPartyId')=?
    `).get(threadId,since,recipientPartyId).n;
  }

  hasPendingAttempts(){
    return this.#database.prepare(`
      SELECT 1 AS pending FROM thread_contact_pending_work w
      JOIN thread_contact_attempts a ON a.contact_attempt_id=w.reference
      WHERE w.kind='attempt' AND NOT EXISTS (SELECT 1 FROM thread_life_rest life_rest WHERE life_rest.thread_id=a.thread_id) LIMIT 1
    `).get()!==undefined;
  }
}

export function openContactStore(storage){
  return new ContactStore(storage);
}

export function openContactInspectionStore(storage){
  return new ContactStore(storage,{readOnly:true});
}
