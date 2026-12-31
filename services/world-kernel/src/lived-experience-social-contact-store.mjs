// Role in Fibre: Sub-store methods for social interactions, co-presence,
// reciprocal conversations, social exposures, open doors, and shared contact
// queries, composed into `LivedExperienceStore`.
import {
  assertId,
  assertIsoTimestamp,
  assertNonEmpty,
} from "./persistence-common.mjs";
import { translateStorageError } from "./persistence-sqlite.mjs";
import { clampSinceToEpoch, threadLifeEpoch, worldTableExists } from "./world-state-storage.mjs";
import { recordInvitationRelationalActs } from "./relationship-doors.mjs";
import { digest, socialInteractionId } from "./lived-experience-story-normalization.mjs";

export function createSocialContactStoreMethods(database) {
  return {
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
        return database.transaction(() => {
          for (const threadId of [record.initiatorThreadId,record.recipientThreadId]) {
            const thread = database.prepare(
              "SELECT 1 AS present FROM threads WHERE thread_id=?",
            ).get(threadId);
            if (thread === undefined) throw new TypeError(`Thread ${threadId} was not found`);
          }
          const prior = database.prepare(
            "SELECT record_digest FROM social_interaction_records WHERE interaction_id=?",
          ).get(interactionId);
          if (prior !== undefined) {
            if (prior.record_digest !== recordDigest) {
              throw new TypeError(`social interaction ${interactionId} conflicts`);
            }
            return record;
          }
          database.prepare(`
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
          recordInvitationRelationalActs(database,record);
          return record;
        });
      } catch (error) { throw translateStorageError(error); }
    },

    listSocialInteractions(threadId, { withThreadId = null, limit = 8, newestFirst = true } = {}) {
      assertId("social interaction threadId", threadId);
      if (withThreadId !== null) assertId("social interaction withThreadId", withThreadId);
      if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100) {
        throw new TypeError("social interaction limit must be 1-100");
      }
      if (typeof newestFirst !== "boolean") throw new TypeError("social interaction newestFirst must be boolean");

      const dir = newestFirst ? "DESC" : "ASC";
      const floor = threadLifeEpoch(database, threadId) ?? "";
      const rows = (withThreadId === null
        ? database.prepare(`
          SELECT * FROM (
            SELECT interaction_id,occurred_at,initiator_thread_id,recipient_thread_id,
              initiator_situation_id,recipient_situation_id,request_text,response_decision,
              response_expression,suggested_at
            FROM social_interaction_records
            WHERE initiator_thread_id=? AND occurred_at>=?
            ORDER BY occurred_at ${dir}, interaction_id ${dir}
            LIMIT ?
          )
          UNION ALL
          SELECT * FROM (
            SELECT interaction_id,occurred_at,initiator_thread_id,recipient_thread_id,
              initiator_situation_id,recipient_situation_id,request_text,response_decision,
              response_expression,suggested_at
            FROM social_interaction_records
            WHERE recipient_thread_id=? AND occurred_at>=?
            ORDER BY occurred_at ${dir}, interaction_id ${dir}
            LIMIT ?
          )
        `).all(threadId, floor, limit, threadId, floor, limit)
        : database.prepare(`
          SELECT * FROM (
            SELECT interaction_id,occurred_at,initiator_thread_id,recipient_thread_id,
              initiator_situation_id,recipient_situation_id,request_text,response_decision,
              response_expression,suggested_at
            FROM social_interaction_records
            WHERE initiator_thread_id=? AND recipient_thread_id=? AND occurred_at>=?
            ORDER BY occurred_at ${dir}, interaction_id ${dir}
            LIMIT ?
          )
          UNION ALL
          SELECT * FROM (
            SELECT interaction_id,occurred_at,initiator_thread_id,recipient_thread_id,
              initiator_situation_id,recipient_situation_id,request_text,response_decision,
              response_expression,suggested_at
            FROM social_interaction_records
            WHERE recipient_thread_id=? AND initiator_thread_id=? AND occurred_at>=?
            ORDER BY occurred_at ${dir}, interaction_id ${dir}
            LIMIT ?
          )
        `).all(threadId, withThreadId, floor, limit, threadId, withThreadId, floor, limit)
      )
        .sort((a, b) => {
          const cmp = a.occurred_at.localeCompare(b.occurred_at)
            || a.interaction_id.localeCompare(b.interaction_id);
          return newestFirst ? -cmp : cmp;
        })
        .slice(0, limit)
        .map((row) => ({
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
    },

    // A prior accepted exchange alone is not acquaintance. Both people
    // must also share a later admitted spoken Encounter Story.
    hasMetEncounter(observerId,otherId,{before}={}){
      assertId("known person observer",observerId);
      assertId("known person candidate",otherId);
      assertIsoTimestamp("known person before",before);
      const epoch=threadLifeEpoch(database,observerId);
      if(epoch!==null&&epoch>=before)return false;
      return database.prepare(`
        SELECT 1 FROM social_interaction_records i
        WHERE i.response_decision='accept' AND i.occurred_at>=? AND i.occurred_at<?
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
      `).get(epoch??"",before,observerId,otherId,otherId,observerId,observerId,otherId)!==undefined;
    },

    // Conversations this Thread took part in: it spoke and someone spoke with it.
    // A one-shot small act holds one speaker, so a greeting alone never qualifies.
    listReciprocalConversations(threadId,{since,until,limit=8}={}){
      assertId("Reciprocal conversation threadId",threadId);
      assertIsoTimestamp("Reciprocal conversation since",since);
      assertIsoTimestamp("Reciprocal conversation until",until);
      if(!Number.isSafeInteger(limit)||limit<1||limit>32){
        throw new TypeError("Reciprocal conversation limit must be 1-32");
      }
      const floor=clampSinceToEpoch(since,threadLifeEpoch(database,threadId));
      if(floor>until)return [];
      return database.prepare(`
        SELECT own.encounter_ref AS encounterRef,own.occurred_at AS occurredAt
        FROM thread_encounter_story_timeline own
        JOIN encounter_story_participation p
          ON p.encounter_ref=own.encounter_ref AND p.thread_id=own.thread_id AND p.utterances>0
        WHERE own.thread_id=? AND own.occurred_at BETWEEN ? AND ?
          AND EXISTS (SELECT 1 FROM encounter_story_participation other
            WHERE other.encounter_ref=own.encounter_ref
              AND other.thread_id<>own.thread_id AND other.utterances>0)
        ORDER BY own.occurred_at DESC,own.encounter_ref DESC
        LIMIT ?
      `).all(threadId,floor,until,limit);
    },

    // Lived social exposure in a window, newest first: each conversation the
    // Thread spoke in (with how many turns passed and who else spoke) and each
    // message it sent or received. Facts for the social Body; no judgment.
    listSocialExposures(threadId,{since,until,limit=16}={}){
      assertId("social exposure threadId",threadId);
      assertIsoTimestamp("social exposure since",since);
      assertIsoTimestamp("social exposure until",until);
      if(!Number.isSafeInteger(limit)||limit<1||limit>32)throw new TypeError("social exposure limit must be 1-32");
      const floor=clampSinceToEpoch(since,threadLifeEpoch(database,threadId));
      if(floor>until)return Object.freeze([]);
      const talk=database.prepare(`
        SELECT own.encounter_ref AS ref,own.occurred_at AS at,e.story_json AS story
        FROM thread_encounter_story_timeline own
        JOIN encounter_story_participation p
          ON p.encounter_ref=own.encounter_ref AND p.thread_id=own.thread_id AND p.utterances>0
        JOIN encounter_story_records e ON e.encounter_id=own.encounter_ref
        WHERE own.thread_id=? AND own.occurred_at BETWEEN ? AND ?
        ORDER BY own.occurred_at DESC,own.encounter_ref DESC LIMIT ?
      `).all(threadId,floor,until,limit).map(row=>{
        const spoken=JSON.parse(row.story).beats.filter(beat=>beat.kind==="utterance");
        const other=spoken.find(beat=>beat.actorThreadId!==threadId)??null;
        return {kind:"conversation",ref:row.ref,at:row.at,turns:spoken.length,
          otherThreadId:other?.actorThreadId??null};
      });
      const messages=!worldTableExists(database,"thread_contact_messages")?[]:database.prepare(`
        SELECT * FROM (
          SELECT message_id AS ref,sent_at AS at,sender_thread_id AS sender,recipient_party_id AS recipient,
            recipient_kind AS recipientKind
          FROM thread_contact_messages
          WHERE sender_thread_id=? AND sent_at BETWEEN ? AND ?
          ORDER BY sent_at DESC,message_id DESC LIMIT ?
        )
        UNION ALL
        SELECT * FROM (
          SELECT message_id AS ref,sent_at AS at,sender_thread_id AS sender,recipient_party_id AS recipient,
            recipient_kind AS recipientKind
          FROM thread_contact_messages
          WHERE recipient_party_id=? AND sent_at BETWEEN ? AND ?
            AND recipient_kind='thread' AND sender_thread_id<>?
          ORDER BY sent_at DESC,message_id DESC LIMIT ?
        )
      `).all(threadId,floor,until,limit,threadId,floor,until,threadId,limit).map(row=>{
        const other=row.sender===threadId?row.recipient:row.sender;
        return {kind:"message",ref:row.ref,at:row.at,turns:1,
          otherThreadId:other.startsWith("thr_")?other:null};
      });
      return Object.freeze([...talk,...messages]
        .sort((a,b)=>b.at.localeCompare(a.at)||b.ref.localeCompare(a.ref)).slice(0,limit)
        .map(item=>Object.freeze(item)));
    },

    // The relational acts World recorded between two Threads before a time,
    // newest first: facts (offered, accepted, declined, kept, broken, …), each
    // by the Thread that did it.
    listPairActs(threadId,otherThreadId,{before,limit=48}={}){
      assertId("relational acts Thread",threadId);
      assertId("relational acts person",otherThreadId);
      assertIsoTimestamp("relational acts before",before);
      if(!Number.isSafeInteger(limit)||limit<1||limit>96)throw new TypeError("relational acts must be bounded");
      if(threadId===otherThreadId||!worldTableExists(database,"relationship_ledger"))return Object.freeze([]);
      const epoch=threadLifeEpoch(database,threadId);
      if(epoch!==null&&epoch>=before)return Object.freeze([]);
      const [a,b]=threadId<otherThreadId?[threadId,otherThreadId]:[otherThreadId,threadId];
      return Object.freeze(database.prepare(`
        SELECT door,kind,actor_thread_id AS actorThreadId,occurred_at AS occurredAt,
          'ledger:'||thread_a||':'||thread_b||':'||door||':'||seq AS source FROM relationship_ledger
        WHERE thread_a=? AND thread_b=? AND occurred_at>=? AND occurred_at<?
        ORDER BY occurred_at DESC LIMIT ?
      `).all(a,b,epoch??"",before,limit).map(row=>Object.freeze({...row})));
    },

    // Who this Thread has been in a Story with since a moment (presence): the
    // people it has seen during a visit.
    listSeenSince(threadId,{since}={}){
      assertId("seen-since Thread",threadId);
      assertIsoTimestamp("seen since",since);
      const floor=clampSinceToEpoch(since,threadLifeEpoch(database,threadId));
      return Object.freeze(database.prepare(`
        SELECT DISTINCT other.thread_id AS threadId
        FROM thread_encounter_story_timeline own
        JOIN encounter_story_thread_presence other ON other.encounter_ref=own.encounter_ref
        WHERE own.thread_id=? AND own.occurred_at>=? AND other.thread_id<>?
        LIMIT 16
      `).all(threadId,floor,threadId).map(row=>row.threadId));
    },

    // The doors two Threads have open to each other at a time: facts, for the
    // social Body's bond (ADR-0036 R2).
    listOpenDoors(threadId,otherThreadId,{before}={}){
      assertId("open doors Thread",threadId);
      assertId("open doors person",otherThreadId);
      assertIsoTimestamp("open doors before",before);
      if(threadId===otherThreadId||!worldTableExists(database,"relationship_doors"))return Object.freeze([]);
      const epoch=threadLifeEpoch(database,threadId);
      if(epoch!==null&&epoch>=before)return Object.freeze([]);
      const [a,b]=threadId<otherThreadId?[threadId,otherThreadId]:[otherThreadId,threadId];
      return Object.freeze(database.prepare(`
        SELECT door FROM relationship_doors WHERE thread_a=? AND thread_b=? AND opened_at>=? AND opened_at<? ORDER BY door
      `).all(a,b,epoch??"",before).map(row=>row.door));
    },

    // What this Thread has lived with another, newest first, for the social
    // Body: Stories with both present that it noticed or in which both spoke
    // (a conversation, with its turns), and messages between them. The most
    // recent are enough: past sixty-odd contacts a person is fully known.
    listSharedContact(threadId,otherThreadId,{before,limit=64}={}){
      assertId("shared contact Thread",threadId);
      assertId("shared contact person",otherThreadId);
      assertIsoTimestamp("shared contact before",before);
      if(!Number.isSafeInteger(limit)||limit<1||limit>96)throw new TypeError("shared contact must be bounded");
      const epoch=threadLifeEpoch(database,threadId);
      if(epoch!==null&&epoch>=before)return Object.freeze([]);
      const floor=epoch??"";
      const stories=database.prepare(`
        SELECT t.occurred_at AS at,t.encounter_ref AS encounterRef,
          COALESCE(own.utterances,0) AS mine,COALESCE(theirs_.utterances,0) AS theirs,
          COALESCE(own.interrupted,0) AS mineCut,COALESCE(theirs_.interrupted,0) AS theirsCut,
          CASE WHEN COALESCE(own.utterances,0)>0 AND COALESCE(theirs_.utterances,0)>0
            THEN (SELECT COUNT(*) FROM encounter_story_thread_presence present WHERE present.encounter_ref=t.encounter_ref)
            ELSE 0 END AS present
        FROM thread_encounter_story_timeline t
        JOIN encounter_story_thread_presence other
          ON other.encounter_ref=t.encounter_ref AND other.thread_id=?
        LEFT JOIN encounter_story_participation own
          ON own.encounter_ref=t.encounter_ref AND own.thread_id=t.thread_id
        LEFT JOIN encounter_story_participation theirs_
          ON theirs_.encounter_ref=t.encounter_ref AND theirs_.thread_id=other.thread_id
        LEFT JOIN thread_encounter_attention a
          ON a.encounter_ref=t.encounter_ref AND a.thread_id=t.thread_id
        WHERE t.thread_id=? AND t.occurred_at>=? AND t.occurred_at<?
          AND (a.outcome='noticed' OR (COALESCE(own.utterances,0)>0 AND COALESCE(theirs_.utterances,0)>0))
        ORDER BY t.occurred_at DESC LIMIT ?
      `).all(otherThreadId,threadId,floor,before,limit)
        .map(row=>row.mine>0&&row.theirs>0
          ?{at:row.at,kind:"conversation",turns:row.mine+row.theirs,
            interrupted:{me:row.mineCut,them:row.theirsCut},witnesses:Math.max(0,row.present-2),source:`encounter:${row.encounterRef}`}
          :{at:row.at,kind:"noticed",turns:0,source:`encounter:${row.encounterRef}`});
      const messages=!worldTableExists(database,"thread_contact_messages")?[]:database.prepare(`
        SELECT at FROM (
          SELECT sent_at AS at FROM thread_contact_messages
          WHERE sender_thread_id=? AND recipient_party_id=? AND sent_at>=? AND sent_at<?
          ORDER BY sent_at DESC LIMIT ?
        )
        UNION ALL
        SELECT at FROM (
          SELECT sent_at AS at FROM thread_contact_messages
          WHERE sender_thread_id=? AND recipient_party_id=? AND sent_at>=? AND sent_at<?
          ORDER BY sent_at DESC LIMIT ?
        )
      `).all(threadId,otherThreadId,floor,before,limit,otherThreadId,threadId,floor,before,limit)
        .map(row=>({at:row.at,kind:"message",turns:1}));
      return Object.freeze([...stories,...messages].sort((a,b)=>b.at.localeCompare(a.at)).slice(0,limit)
        .map(item=>Object.freeze(item)));
    },

    listAcceptedHumanMeetings(threadId,{since,until,limit=8}={}){
      assertId("Human meeting threadId",threadId);
      assertIsoTimestamp("Human meeting since",since);
      assertIsoTimestamp("Human meeting until",until);
      if(!Number.isSafeInteger(limit)||limit<1||limit>32){
        throw new TypeError("Human meeting limit must be 1-32");
      }
      const floor=clampSinceToEpoch(since,threadLifeEpoch(database,threadId));
      if(floor>until)return [];
      return database.prepare(`
        SELECT a.encounter_ref AS encounterRef,e.occurred_at AS occurredAt
        FROM public_encounter_admissions a
        JOIN encounter_story_records e ON e.encounter_id=a.encounter_ref
        WHERE a.thread_id=? AND e.occurred_at BETWEEN ? AND ?
        ORDER BY e.occurred_at DESC,e.encounter_id DESC
        LIMIT ?
      `).all(threadId,floor,until,limit);
    },

    // Public venues where this Thread itself has observed each person in
    // `otherThreadIds` (strictly observable co-presence via
    // encounter_story_thread_presence joined to world_public_places — never
    // private homes, never unobserved visits), counted by distinct stays
    // (`other_p.situation_id`), epoch-clamped, bounded.
    listObservedPublicPlacesOf(threadId,otherThreadIds,{since=null,before,limit=2}={}){
      assertId("observed places threadId",threadId);
      if(!Array.isArray(otherThreadIds)||otherThreadIds.length>16){
        throw new TypeError("observed places otherThreadIds must be an array of at most 16 Thread ids");
      }
      if(since!==null&&since!==undefined)assertIsoTimestamp("observed places since",since);
      assertIsoTimestamp("observed places before",before);
      if(!Number.isSafeInteger(limit)||limit<1||limit>12){
        throw new TypeError("observed places limit must be 1-12");
      }
      const targets=[];
      const seen=new Set();
      for(const id of otherThreadIds){
        assertId("observed places otherThreadId",id);
        if(id===threadId||seen.has(id))continue;
        seen.add(id);
        targets.push(id);
      }
      const out=new Map(targets.map((id)=>[id,Object.freeze([])]));
      if(targets.length===0)return out;
      const epoch=threadLifeEpoch(database,threadId)??"";
      const floor=since===null||since===undefined?epoch:clampSinceToEpoch(since,epoch||null);
      if(floor>=before)return out;
      if(!worldTableExists(database,"world_public_places")||!worldTableExists(database,"current_situation_records")){
        return out;
      }
      const sorted=[...targets].sort();
      const placeholders=sorted.map(()=>"?").join(",");
      const rows=database.prepare(`
        SELECT
          other_p.thread_id AS other_thread_id,
          other_p.situation_id AS other_situation_id,
          json_extract(s.record_json,'$.location.placeRef') AS place_ref,
          json_extract(wp.record_json,'$.displayName') AS display_name,
          t.occurred_at AS at
        FROM thread_encounter_story_timeline t
        JOIN encounter_story_thread_presence other_p
          ON other_p.encounter_ref=t.encounter_ref
         AND other_p.thread_id IN (${placeholders})
        JOIN current_situation_records s
          ON s.situation_id=other_p.situation_id
         AND json_extract(s.record_json,'$.phase')='at_place'
        JOIN world_public_places wp
          ON wp.place_ref=json_extract(s.record_json,'$.location.placeRef')
        WHERE t.thread_id=? AND t.occurred_at>=? AND t.occurred_at<?
        ORDER BY t.occurred_at DESC,t.encounter_ref DESC
        LIMIT 256
      `).all(...sorted,threadId,floor,before);
      const byPerson=new Map();
      for(const row of rows){
        let places=byPerson.get(row.other_thread_id);
        if(places===undefined){
          places=new Map();
          byPerson.set(row.other_thread_id,places);
        }
        let entry=places.get(row.place_ref);
        if(entry===undefined){
          entry={placeRef:row.place_ref,displayName:row.display_name,stays:new Set(),lastAt:row.at};
          places.set(row.place_ref,entry);
        }
        entry.stays.add(row.other_situation_id);
        if(row.at>entry.lastAt)entry.lastAt=row.at;
      }
      for(const id of targets){
        const places=byPerson.get(id);
        if(!places)continue;
        const ranked=[...places.values()]
          .map((item)=>Object.freeze({
            placeRef:item.placeRef,
            displayName:item.displayName,
            count:item.stays.size,
            lastAt:item.lastAt,
          }))
          .sort((a,b)=>b.count-a.count||b.lastAt.localeCompare(a.lastAt)||a.placeRef.localeCompare(b.placeRef))
          .slice(0,limit);
        out.set(id,Object.freeze(ranked));
      }
      return out;
    },

    // Bounded, before- and epoch-clamped candidate Thread IDs for warmth/liking
    // evaluation (wantedPeople): Threads with whom this Thread had a talk
    // moment, shared world moment, perceived regard, or spoken conversation in
    // [since, before). Excludes silent passersby and non-Thread parties so
    // friends are never lost behind café strangers; ordered with moment/regard
    // partners first, then most recent timestamp DESC.
    listWarmCandidateThreads(threadId,{since=null,before,limit=12}={}){
      assertId("warm candidates threadId",threadId);
      if(since!==null&&since!==undefined)assertIsoTimestamp("warm candidates since",since);
      assertIsoTimestamp("warm candidates before",before);
      if(!Number.isSafeInteger(limit)||limit<1||limit>32){
        throw new TypeError("warm candidates limit must be 1-32");
      }
      const epoch=threadLifeEpoch(database,threadId)??"";
      const floor=since===null||since===undefined?epoch:clampSinceToEpoch(since,epoch||null);
      if(floor>=before)return Object.freeze([]);
      const candidates=new Map();
      const note=(otherId,at,warmSignal)=>{
        if(typeof otherId!=="string"||!otherId||otherId===threadId||otherId==="world")return;
        if(otherId.includes(":")||otherId.startsWith("person_"))return;
        const prev=candidates.get(otherId);
        if(prev===undefined){
          candidates.set(otherId,{threadId:otherId,latestAt:at,warmSignal});
          return;
        }
        if(at>prev.latestAt)prev.latestAt=at;
        if(warmSignal)prev.warmSignal=true;
      };
      if(worldTableExists(database,"thread_happenings")){
        for(const row of database.prepare(`
          SELECT party,at FROM thread_happenings
          WHERE thread_id=? AND reading='moment' AND party<>'world' AND at>=? AND at<?
          ORDER BY at DESC,happening_id LIMIT 96
        `).all(threadId,floor,before)){
          note(row.party,row.at,true);
        }
        for(const row of database.prepare(`
          SELECT party,at FROM thread_happenings
          WHERE thread_id=? AND reading='regard' AND at>=? AND at<?
          ORDER BY at DESC,happening_id LIMIT 96
        `).all(threadId,floor,before)){
          note(row.party,row.at,true);
        }
        for(const row of database.prepare(`
          SELECT p.thread_id AS party,m.at FROM thread_happenings m
          JOIN encounter_story_thread_presence p ON p.encounter_ref=m.source_ref AND p.thread_id<>m.thread_id
          WHERE m.thread_id=? AND m.reading='moment' AND m.party='world' AND m.at>=? AND m.at<?
          ORDER BY m.at DESC,m.happening_id LIMIT 96
        `).all(threadId,floor,before)){
          note(row.party,row.at,true);
        }
      }
      if(worldTableExists(database,"encounter_story_participation")){
        for(const row of database.prepare(`
          SELECT p.thread_id AS party,t.occurred_at AS at
          FROM thread_encounter_story_timeline t
          JOIN encounter_story_thread_presence p ON p.encounter_ref=t.encounter_ref AND p.thread_id<>t.thread_id
          JOIN encounter_story_participation sp ON sp.encounter_ref=t.encounter_ref AND sp.thread_id=p.thread_id AND sp.utterances>0
          WHERE t.thread_id=? AND t.occurred_at>=? AND t.occurred_at<?
          ORDER BY t.occurred_at DESC,t.encounter_ref DESC LIMIT 64
        `).all(threadId,floor,before)){
          note(row.party,row.at,false);
        }
      }
      if(candidates.size===0)return Object.freeze([]);
      const ids=[...candidates.keys()];
      const realThreads=new Set(
        database.prepare(`SELECT thread_id FROM threads WHERE thread_id IN (${ids.map(()=>"?").join(",")})`)
          .all(...ids).map((row)=>row.thread_id),
      );
      return Object.freeze([...candidates.values()]
        .filter((item)=>realThreads.has(item.threadId))
        .sort((a,b)=>Number(b.warmSignal)-Number(a.warmSignal)||b.latestAt.localeCompare(a.latestAt)||a.threadId.localeCompare(b.threadId))
        .slice(0,limit)
        .map((item)=>item.threadId));
    },
  };
}
