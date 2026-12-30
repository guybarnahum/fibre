// Role in Fibre: Thread development, perceived regard, knowing, and novelty
// persistence for LivedExperienceStore. Owns interests, skills, livelihood,
// social moments, ADR-0037 perceived regard, ADR-0041 knowledge events,
// engagement readings, and exchange meaning / repeated-ground tracking.
import {
  assertId,
  assertIsoTimestamp,
  assertNonEmpty,
  assertPlainObject,
  canonicalJson,
  sha256,
} from "./persistence-common.mjs";
import { translateStorageError } from "./persistence-sqlite.mjs";
import { clampSinceToEpoch, invalidateThreadLifeEpoch, threadLifeEpoch, worldTableExists } from "./world-state-storage.mjs";
import { decodeMeaning } from "./meaning-vectors.mjs";
import { HAPPENINGS } from "#core/src/happening.mjs";
import { getWorldPersonChildhoodHistory as readWorldPersonChildhoodHistory } from "./world-people-store.mjs";
import {
  listWorldPersonTones as readWorldPersonTones,
  recordWorldPersonTone as writeWorldPersonTone,
} from "./world-people-names.mjs";
import {
  developmentOffsetsForThread,
  getDevelopmentSnapshot as readDevelopmentSnapshot,
} from "./thread-development-snapshots.mjs";
import {
  recordThreadFirst as writeThreadFirst,
} from "./thread-firsts-store.mjs";

// One act of regard as this Thread perceived it, with how many others saw it.
function regardFromRow(row){
  return Object.freeze({regardId:row.regard_id,personThreadId:row.person_thread_id,act:row.act,
    actorThreadId:row.actor_thread_id,account:row.account,
    evidenceRefs:Object.freeze(JSON.parse(row.evidence_refs_json)),sourceRef:row.source_ref,asOf:row.as_of,
    witnesses:Math.max(0,Number(row.present)-2)});
}

export function createDevelopmentStoreMethods(database) {
  return {
  // Append-only life-epoch boundary (ADR-0053 pilot_re_genesis): sets aside
  // pre-epoch lived Body history without deleting or mutating historical rows.
  recordLifeEpoch({threadId,startedAt,reason,recordedAt=startedAt}){
    assertId("life epoch threadId",threadId);
    assertIsoTimestamp("life epoch startedAt",startedAt);
    assertIsoTimestamp("life epoch recordedAt",recordedAt);
    assertNonEmpty("life epoch reason",reason);
    const trimmedReason=reason.trim();
    if(trimmedReason.length>80)throw new TypeError("life epoch reason must be at most 80 characters");
    const inserted=database.prepare(`
      INSERT INTO thread_life_epochs(thread_id,started_at,reason,recorded_at)
      VALUES (?,?,?,?) ON CONFLICT(thread_id,started_at) DO NOTHING
    `).run(threadId,startedAt,trimmedReason,recordedAt).changes===1;
    if(inserted)invalidateThreadLifeEpoch(database,threadId);
    return Object.freeze({threadId,startedAt,reason:trimmedReason,recordedAt,inserted});
  },

  latestLifeEpoch(threadId){
    assertId("life epoch threadId",threadId);
    return threadLifeEpoch(database,threadId);
  },

  // Append-only felt ledger (Living Loop §4.11, ADR-0052): drives that clearly
  // moved this Thread's Body in lived or recalled moments (never imagined).
  // `recordedAt` tracks World admission time so childhood historical `at`
  // timestamps stay intact while re-genesis epochs clamp cleanly on `recorded_at`.
  appendFeltLedgerRows(threadId,rows,{recordedAt=null}={}){
    assertId("felt ledger threadId",threadId);
    if(!Array.isArray(rows))throw new TypeError("felt ledger rows must be an array");
    if(recordedAt!==null)assertIsoTimestamp("felt ledger recordedAt",recordedAt);
    if(rows.length===0)return Object.freeze({inserted:0,rowIds:Object.freeze([])});
    const insert=database.prepare(`
      INSERT INTO thread_felt_ledger(
        row_id,thread_id,at,family,trigger_kind,target_kind,valence,strength,channel,source_ref,recorded_at
      ) VALUES (?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT DO NOTHING
    `);
    const epoch=threadLifeEpoch(database,threadId)??"";
    let inserted=0;
    const rowIds=[];
    database.transaction(()=>{
      for(const row of rows){
        assertPlainObject("felt ledger row",row);
        assertIsoTimestamp("felt ledger at",row.at);
        assertNonEmpty("felt ledger family",row.family);
        const family=row.family.trim();
        if(family.length>64)throw new TypeError("felt ledger family must be at most 64 characters");
        const triggerKind=row.triggerKind===undefined||row.triggerKind===null?null:String(row.triggerKind).trim();
        if(triggerKind!==null&&(triggerKind.length===0||triggerKind.length>64)){
          throw new TypeError("felt ledger triggerKind must be null or 1-64 characters");
        }
        const targetKind=row.targetKind===undefined||row.targetKind===null?null:String(row.targetKind).trim();
        if(targetKind!==null&&(targetKind.length===0||targetKind.length>64)){
          throw new TypeError("felt ledger targetKind must be null or 1-64 characters");
        }
        if(row.valence!=="pressed"&&row.valence!=="satisfied"){
          throw new TypeError("felt ledger valence must be pressed or satisfied");
        }
        const rawStrength=Number(row.strength);
        if(!Number.isFinite(rawStrength)||rawStrength<0||rawStrength>1){
          throw new TypeError("felt ledger strength must be in [0, 1]");
        }
        const strength=Math.round(rawStrength*1000)/1000;
        if(row.channel!=="lived"&&row.channel!=="recalled"){
          throw new TypeError(`felt ledger channel must be lived or recalled, never ${row.channel}`);
        }
        assertNonEmpty("felt ledger sourceRef",row.sourceRef);
        const sourceRef=row.sourceRef.trim();
        if(sourceRef.length>180)throw new TypeError("felt ledger sourceRef must be at most 180 characters");
        const rowRecordedAt=row.recordedAt??recordedAt??row.at;
        assertIsoTimestamp("felt ledger recordedAt",rowRecordedAt);
        const rowId=`flr_${sha256(canonicalJson([
          threadId,epoch,row.at,family,triggerKind,targetKind,row.valence,strength,row.channel,sourceRef,
        ])).slice(0,40)}`;
        const changes=insert.run(
          rowId,threadId,row.at,family,triggerKind,targetKind,row.valence,strength,row.channel,sourceRef,rowRecordedAt,
        ).changes;
        if(changes===1)inserted+=1;
        rowIds.push(rowId);
      }
    });
    return Object.freeze({inserted,rowIds:Object.freeze(rowIds)});
  },

  // Chronological felt ledger rows for this Thread in its current life epoch
  // (clamped by `recorded_at >= threadLifeEpoch`, bounded by `at < before`).
  listFeltLedger(threadId,{before=null,limit=2000}={}){
    assertId("felt ledger threadId",threadId);
    if(before!==null)assertIsoTimestamp("felt ledger before",before);
    if(!Number.isSafeInteger(limit)||limit<1||limit>5000){
      throw new TypeError("felt ledger limit must be 1-5000");
    }
    if(!worldTableExists(database,"thread_felt_ledger"))return Object.freeze([]);
    const epoch=threadLifeEpoch(database,threadId)??"";
    return Object.freeze(database.prepare(`
      SELECT row_id,at,family,trigger_kind,target_kind,valence,strength,channel,source_ref,recorded_at
      FROM thread_felt_ledger
      WHERE thread_id=? AND recorded_at>=? AND (? IS NULL OR at<?)
      ORDER BY at ASC,row_id ASC
      LIMIT ?
    `).all(threadId,epoch,before,before,limit).map(row=>Object.freeze({
      rowId:row.row_id,
      at:row.at,
      family:row.family,
      triggerKind:row.trigger_kind,
      targetKind:row.target_kind,
      valence:row.valence,
      strength:row.strength,
      channel:row.channel,
      sourceRef:row.source_ref,
      recordedAt:row.recorded_at,
    })));
  },

  // A Thread's current interests: the latest revision of each not let go.
  listCurrentInterests(threadId,{limit=4}={}){
    assertId("interests threadId",threadId);
    return database.prepare(`
      SELECT i.interest_id,i.revision,i.interest_json,i.evidence_refs_json,i.as_of
      FROM thread_interests i
      WHERE i.thread_id=? AND i.status='current' AND i.revision=(
        SELECT MAX(revision) FROM thread_interests
        WHERE thread_id=i.thread_id AND interest_id=i.interest_id)
      ORDER BY i.as_of DESC,i.interest_id LIMIT ?
    `).all(threadId,limit).map(row=>Object.freeze({
      interestId:row.interest_id,revision:row.revision,asOf:row.as_of,
      ...JSON.parse(row.interest_json),
      evidenceRefs:Object.freeze(JSON.parse(row.evidence_refs_json)),
    }));
  },

  hasFormedInterests(threadId){
    assertId("interests threadId",threadId);
    const floor=threadLifeEpoch(database,threadId)??"";
    return database.prepare(
      "SELECT 1 FROM thread_interests WHERE thread_id=? AND as_of>=? LIMIT 1",
    ).get(threadId,floor)!==undefined;
  },

  // One revision of one interest, once per source: a retried reflection
  // returns what it already recorded rather than a second revision.
  recordInterest({threadId,interestId,status,interest,evidenceRefs,formedBy,sourceRef,asOf}){
    assertId("interest threadId",threadId);
    assertId("interestId",interestId);
    assertId("interest sourceRef",sourceRef);
    assertIsoTimestamp("interest asOf",asOf);
    if(!["current","let_go"].includes(status))throw new TypeError("interest status is invalid");
    if(!Array.isArray(evidenceRefs)||evidenceRefs.length===0)
      throw new TypeError("an interest rests on at least one memory or experience");
    return database.transaction(()=>{
      const existing=database.prepare(`
        SELECT revision FROM thread_interests
        WHERE thread_id=? AND interest_id=? AND source_ref=?
      `).get(threadId,interestId,sourceRef);
      if(existing!==undefined)return Object.freeze({interestId,revision:existing.revision,inserted:false});
      const revision=(database.prepare(`
        SELECT MAX(revision) AS r FROM thread_interests WHERE thread_id=? AND interest_id=?
      `).get(threadId,interestId).r??0)+1;
      database.prepare(`
        INSERT INTO thread_interests(thread_id,interest_id,revision,status,interest_json,
          evidence_refs_json,formed_by,source_ref,as_of)
        VALUES (?,?,?,?,?,?,?,?,?)
      `).run(threadId,interestId,revision,status,canonicalJson(interest),
        canonicalJson(evidenceRefs),formedBy,sourceRef,asOf);
      return Object.freeze({interestId,revision,inserted:true});
    });
  },

  // A Thread's current skills: the latest revision of each not let go.
  listCurrentSkills(threadId,{limit=6}={}){
    assertId("skills threadId",threadId);
    return database.prepare(`
      SELECT s.skill_id,s.revision,s.skill_json,s.evidence_refs_json,s.as_of
      FROM thread_skills s
      WHERE s.thread_id=? AND s.status='current' AND s.revision=(
        SELECT MAX(revision) FROM thread_skills WHERE thread_id=s.thread_id AND skill_id=s.skill_id)
      ORDER BY s.as_of DESC,s.skill_id LIMIT ?
    `).all(threadId,limit).map(row=>Object.freeze({
      skillId:row.skill_id,revision:row.revision,asOf:row.as_of,...JSON.parse(row.skill_json),
      evidenceRefs:Object.freeze(JSON.parse(row.evidence_refs_json)),
    }));
  },

  // One revision of one skill, once per source.
  recordSkill({threadId,skillId,status="current",skill,evidenceRefs,formedBy,sourceRef,asOf}){
    assertId("skill threadId",threadId);
    assertId("skillId",skillId);
    assertId("skill sourceRef",sourceRef);
    assertIsoTimestamp("skill asOf",asOf);
    if(!["current","let_go"].includes(status))throw new TypeError("skill status is invalid");
    if(!Array.isArray(evidenceRefs)||evidenceRefs.length===0)
      throw new TypeError("a skill rests on at least one memory or experience");
    return database.transaction(()=>{
      const existing=database.prepare(`SELECT revision FROM thread_skills
        WHERE thread_id=? AND skill_id=? AND source_ref=?`).get(threadId,skillId,sourceRef);
      if(existing!==undefined)return Object.freeze({skillId,revision:existing.revision,inserted:false});
      const revision=(database.prepare(`SELECT MAX(revision) AS r FROM thread_skills
        WHERE thread_id=? AND skill_id=?`).get(threadId,skillId).r??0)+1;
      database.prepare(`INSERT INTO thread_skills(thread_id,skill_id,revision,status,skill_json,
        evidence_refs_json,formed_by,source_ref,as_of) VALUES (?,?,?,?,?,?,?,?,?)`)
        .run(threadId,skillId,revision,status,canonicalJson(skill),canonicalJson(evidenceRefs),formedBy,sourceRef,asOf);
      return Object.freeze({skillId,revision,inserted:true});
    });
  },

  // What a Thread is doing with its life now: its latest own account, or null.
  getCurrentLivelihood(threadId){
    assertId("livelihood threadId",threadId);
    const floor=threadLifeEpoch(database,threadId)??"";
    const row=database.prepare(`SELECT revision,livelihood_json,evidence_refs_json,as_of
      FROM thread_livelihood WHERE thread_id=? AND as_of>=? ORDER BY revision DESC LIMIT 1`).get(threadId,floor);
    return row===undefined?null:Object.freeze({revision:row.revision,asOf:row.as_of,
      ...JSON.parse(row.livelihood_json),evidenceRefs:Object.freeze(JSON.parse(row.evidence_refs_json))});
  },

  // One revision of its account of its life, once per source.
  recordLivelihood({threadId,livelihood,evidenceRefs,formedBy,sourceRef,asOf}){
    assertId("livelihood threadId",threadId);
    assertId("livelihood sourceRef",sourceRef);
    assertIsoTimestamp("livelihood asOf",asOf);
    if(!Array.isArray(evidenceRefs)||evidenceRefs.length===0)
      throw new TypeError("a life situation rests on at least one memory or experience");
    return database.transaction(()=>{
      const existing=database.prepare(`SELECT revision FROM thread_livelihood
        WHERE thread_id=? AND source_ref=?`).get(threadId,sourceRef);
      if(existing!==undefined)return Object.freeze({revision:existing.revision,inserted:false});
      const revision=(database.prepare("SELECT MAX(revision) AS r FROM thread_livelihood WHERE thread_id=?")
        .get(threadId).r??0)+1;
      database.prepare(`INSERT INTO thread_livelihood(thread_id,revision,livelihood_json,
        evidence_refs_json,formed_by,source_ref,as_of) VALUES (?,?,?,?,?,?,?)`)
        .run(threadId,revision,canonicalJson(livelihood),canonicalJson(evidenceRefs),formedBy,sourceRef,asOf);
      return Object.freeze({revision,inserted:true});
    });
  },

  // A moment, once per reflection and position: a retried reflection adds nothing.
  recordSocialMoment({momentId,threadId,kind,personThreadId,interestId,moment,evidenceRefs,sourceRef,asOf}){
    assertId("moment id",momentId);
    assertId("moment threadId",threadId);
    assertId("moment person",personThreadId);
    if(interestId!==null)assertId("moment interestId",interestId);
    assertId("moment sourceRef",sourceRef);
    assertIsoTimestamp("moment asOf",asOf);
    if(!["useful","learning"].includes(kind))throw new TypeError("moment kind is invalid");
    if(!Array.isArray(evidenceRefs)||evidenceRefs.length===0)
      throw new TypeError("a moment rests on at least one experience");
    const inserted=database.prepare(`
      INSERT INTO thread_social_moments(moment_id,thread_id,kind,person_thread_id,interest_id,
        moment_json,evidence_refs_json,source_ref,as_of)
      VALUES (?,?,?,?,?,?,?,?,?) ON CONFLICT(moment_id) DO NOTHING
    `).run(momentId,threadId,kind,personThreadId,interestId,canonicalJson(moment),
      canonicalJson(evidenceRefs),sourceRef,asOf).changes===1;
    return Object.freeze({momentId,inserted});
  },

  // Perceived regard, once per reflection and position: a retried reflection
  // adds nothing.
  recordPerceivedRegard({regardId,threadId,personThreadId,act,actorThreadId,account,evidenceRefs,sourceRef,asOf,channel="met"}){
    assertId("regard id",regardId);
    assertId("regard threadId",threadId);
    assertId("regard person",personThreadId);
    assertId("regard sourceRef",sourceRef);
    assertIsoTimestamp("regard asOf",asOf);
    assertNonEmpty("regard account",account);
    if(!Array.isArray(evidenceRefs)||evidenceRefs.length===0)
      throw new TypeError("perceived regard rests on at least one experience");
    if(HAPPENINGS[act]?.self?.lift===undefined)throw new TypeError(`perceived regard act ${act} is not regard`);
    // One happening in the one store (ADR-0052 §4), from this Thread's side.
    const person=/^(?:human|thread|figure|world_person):/u.test(personThreadId)
      ?personThreadId
      :personThreadId.startsWith("person_hh_")||personThreadId.startsWith("person_pl_")
        ?`world_person:${personThreadId}`
        :personThreadId.startsWith("person_")
          ?`human:${personThreadId}`
          :`thread:${personThreadId}`;
    const party=person.startsWith("world_person:")?person:personThreadId;
    const actorIsSelf=actorThreadId===threadId;
    const actorIsPerson=actorThreadId===personThreadId||actorThreadId===party||actorThreadId===person;
    if(!actorIsSelf&&!actorIsPerson)throw new TypeError("perceived regard is between the Thread and the person");
    const inserted=database.prepare(`
      INSERT INTO thread_happenings(happening_id,thread_id,reading,channel,at,party,subject,happened,by_ref,account,
        source_ref,evidence_refs_json)
      VALUES (?,?,'regard',?,?,?,?,?,?,?,?,?) ON CONFLICT(happening_id) DO NOTHING
    `).run(regardId,threadId,channel,asOf,party,actorIsSelf?person:"self",act,
      actorIsSelf?"self":person,account,sourceRef,canonicalJson(evidenceRefs)).changes===1;
    return Object.freeze({regardId,inserted});
  },

  // What happened in one turn of a meeting with a visitor, as this Thread
  // read it (ADR-0052 P5a), once per turn and position.
  recordLiveHappenings({threadId,party,at,sourceRef,evidenceRefs,happenings}){
    assertId("live threadId",threadId);
    assertId("live party",party);
    assertId("live sourceRef",sourceRef);
    assertIsoTimestamp("live at",at);
    if(!Array.isArray(evidenceRefs)||evidenceRefs.length===0)throw new TypeError("a meeting's happenings rest on its situation");
    const insert=database.prepare(`
      INSERT INTO thread_happenings(happening_id,thread_id,reading,channel,at,party,subject,subject_name,happened,by_ref,via_ref,
        account,who_key,source_ref,evidence_refs_json)
      VALUES (?,?,'live',?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(happening_id) DO NOTHING`);
    const admitted=[];
    for(const item of happenings){
      if(!HAPPENINGS[item.happened])throw new TypeError(`live happening ${item.happened} is not a happening`);
      if(insert.run(item.happeningId,threadId,item.channel,at,party,item.subject,item.subjectName,item.happened,item.byRef,
        item.viaRef,item.account,item.whoKey,sourceRef,canonicalJson(evidenceRefs)).changes===1)admitted.push(item.happeningId);
    }
    return Object.freeze(admitted);
  },

  // A meeting's happenings in a window, with one visitor or with any
  // (party null), oldest first.
  listLiveHappenings(threadId,party,{since,before,limit=48}){
    assertId("live threadId",threadId);
    if(party!==null)assertId("live party",party);
    assertIsoTimestamp("live since",since);
    assertIsoTimestamp("live before",before);
    if(!Number.isSafeInteger(limit)||limit<1||limit>96)throw new TypeError("live happenings must be bounded");
    const floor=clampSinceToEpoch(since,threadLifeEpoch(database,threadId));
    if(floor>=before)return Object.freeze([]);
    return Object.freeze(database.prepare(`
      SELECT happening_id,party,channel,at,subject,subject_name,happened,by_ref,via_ref,account,source_ref
      FROM thread_happenings WHERE thread_id=? AND reading='live' ${party===null?"":"AND party=?"} AND at>=? AND at<?
      ORDER BY at DESC,happening_id LIMIT ?`).all(threadId,...(party===null?[]:[party]),floor,before,limit).reverse()
      .map(row=>Object.freeze({happeningId:row.happening_id,party:row.party,channel:row.channel,at:row.at,subject:row.subject,
        subjectName:row.subject_name,happened:row.happened,by:row.by_ref,via:row.via_ref,account:row.account,
        sourceRef:row.source_ref})));
  },

  // How a moment touched this Thread itself, kept under reading='moment' so
  // occasions and talk turns never crowd reading='live' safety hurts or
  // visitor-meeting happenings.
  recordMomentHappening({happeningId,threadId,party,channel,at,happened,account,sourceRef,evidenceRefs}){
    assertId("moment happeningId",happeningId);
    assertId("moment threadId",threadId);
    assertId("moment party",party);
    assertId("moment sourceRef",sourceRef);
    assertIsoTimestamp("moment at",at);
    if(channel!=="met"&&channel!=="witnessed")throw new TypeError(`moment channel ${channel} is invalid`);
    if(HAPPENINGS[happened]?.self?.moment===undefined)throw new TypeError(`moment happening ${happened} is not a moment`);
    if(!Array.isArray(evidenceRefs)||evidenceRefs.length===0)throw new TypeError("a moment rests on its situation or experience");
    const inserted=database.prepare(`
      INSERT INTO thread_happenings(happening_id,thread_id,reading,channel,at,party,subject,subject_name,happened,by_ref,via_ref,
        account,who_key,source_ref,evidence_refs_json)
      VALUES (?,?,'moment',?,?,?,'self',NULL,?,NULL,NULL,?,NULL,?,?) ON CONFLICT(happening_id) DO NOTHING`)
      .run(happeningId,threadId,channel,at,party,happened,account,sourceRef,canonicalJson(evidenceRefs)).changes===1;
    return Object.freeze(inserted?[happeningId]:[]);
  },

  // Moments that touched this Thread in a window (with one party or any when
  // party is null), epoch-clamped and ordered oldest first.
  listMoments(threadId,party,{since,before,limit=96}){
    assertId("moment threadId",threadId);
    if(party!==null)assertId("moment party",party);
    assertIsoTimestamp("moment since",since);
    assertIsoTimestamp("moment before",before);
    if(!Number.isSafeInteger(limit)||limit<1||limit>96)throw new TypeError("moments must be bounded");
    const floor=clampSinceToEpoch(since,threadLifeEpoch(database,threadId));
    if(floor>=before)return Object.freeze([]);
    return Object.freeze(database.prepare(`
      SELECT happening_id,party,channel,at,subject,subject_name,happened,by_ref,via_ref,account,source_ref
      FROM thread_happenings WHERE thread_id=? AND reading='moment' ${party===null?"":"AND party=?"} AND at>=? AND at<?
      ORDER BY at DESC,happening_id LIMIT ?`).all(threadId,...(party===null?[]:[party]),floor,before,limit).reverse()
      .map(row=>Object.freeze({happeningId:row.happening_id,party:row.party,channel:row.channel,at:row.at,subject:row.subject,
        subjectName:row.subject_name,happened:row.happened,by:row.by_ref,via:row.via_ref,account:row.account,
        sourceRef:row.source_ref})));
  },

  // Occasion moments (reading='moment', party='world') lived while another
  // Thread was co-present in the same Encounter Story (observable World truth
  // via encounter_story_thread_presence PK), epoch-clamped, oldest first.
  listSharedMoments(threadId,otherThreadId,{since,before,limit=96}){
    assertId("shared moment threadId",threadId);
    assertId("shared moment otherThreadId",otherThreadId);
    assertIsoTimestamp("shared moment since",since);
    assertIsoTimestamp("shared moment before",before);
    if(!Number.isSafeInteger(limit)||limit<1||limit>96)throw new TypeError("shared moments must be bounded");
    if(otherThreadId===threadId)return Object.freeze([]);
    const floor=clampSinceToEpoch(since,threadLifeEpoch(database,threadId));
    if(floor>=before)return Object.freeze([]);
    return Object.freeze(database.prepare(`
      SELECT m.happening_id,m.party,m.channel,m.at,m.subject,m.subject_name,m.happened,m.by_ref,m.via_ref,m.account,m.source_ref
      FROM thread_happenings m
      WHERE m.thread_id=? AND m.reading='moment' AND m.party='world' AND m.at>=? AND m.at<?
        AND EXISTS (SELECT 1 FROM encounter_story_thread_presence p WHERE p.encounter_ref=m.source_ref AND p.thread_id=?)
      ORDER BY m.at DESC,m.happening_id LIMIT ?`).all(threadId,floor,before,otherThreadId,limit).reverse()
      .map(row=>Object.freeze({happeningId:row.happening_id,party:row.party,channel:row.channel,at:row.at,subject:row.subject,
        subjectName:row.subject_name,happened:row.happened,by:row.by_ref,via:row.via_ref,account:row.account,
        sourceRef:row.source_ref})));
  },

  // The regard this Thread perceived with one person before a time, newest
  // first, each with how many others witnessed it (others present in the
  // Story its experience belongs to).
  listPerceivedRegard(threadId,personThreadId,{before,limit=48}={}){
    assertId("regard threadId",threadId);
    assertId("regard person",personThreadId);
    assertIsoTimestamp("regard before",before);
    if(!Number.isSafeInteger(limit)||limit<1||limit>96)throw new TypeError("perceived regard must be bounded");
    const epoch=threadLifeEpoch(database,threadId);
    if(epoch!==null&&epoch>=before)return Object.freeze([]);
    const isWorldPerson=personThreadId.startsWith("world_person:")
      ||personThreadId.startsWith("person_hh_")
      ||personThreadId.startsWith("person_pl_");
    if(isWorldPerson){
      const canonical=personThreadId.startsWith("world_person:")?personThreadId:`world_person:${personThreadId}`;
      const bare=canonical.slice("world_person:".length);
      return Object.freeze(database.prepare(`
        SELECT r.happening_id AS regard_id,? AS person_thread_id,r.happened AS act,
          CASE WHEN r.by_ref='self' THEN r.thread_id ELSE ? END AS actor_thread_id,
          r.account,r.evidence_refs_json,r.source_ref,r.at AS as_of,
          (SELECT COUNT(*) FROM thread_encounter_experiences e
            JOIN encounter_story_thread_presence p ON p.encounter_ref=e.encounter_ref
            WHERE e.experience_id=json_extract(r.evidence_refs_json,'$[0]')) AS present
        FROM thread_happenings r WHERE r.thread_id=? AND r.reading='regard' AND r.party IN (?,?) AND r.at>=? AND r.at<?
        ORDER BY r.at DESC,r.happening_id LIMIT ?
      `).all(canonical,canonical,threadId,canonical,bare,epoch??"",before,limit).map(regardFromRow));
    }
    return Object.freeze(database.prepare(`
      SELECT r.happening_id AS regard_id,r.party AS person_thread_id,r.happened AS act,
        CASE WHEN r.by_ref='self' THEN r.thread_id ELSE r.party END AS actor_thread_id,
        r.account,r.evidence_refs_json,r.source_ref,r.at AS as_of,
        (SELECT COUNT(*) FROM thread_encounter_experiences e
          JOIN encounter_story_thread_presence p ON p.encounter_ref=e.encounter_ref
          WHERE e.experience_id=json_extract(r.evidence_refs_json,'$[0]')) AS present
      FROM thread_happenings r WHERE r.thread_id=? AND r.reading='regard' AND r.party=? AND r.at>=? AND r.at<?
      ORDER BY r.at DESC,r.happening_id LIMIT ?
    `).all(threadId,personThreadId,epoch??"",before,limit).map(regardFromRow));
  },

  // 1-row PK lookup for a household World person's admitted childhood history
  // (epoch-clamped on world_people.recorded_at; 0 reads for public regulars).
  getWorldPersonChildhoodHistory(threadId,entityRef){
    assertId("childhood history threadId",threadId);
    assertId("childhood history entityRef",entityRef);
    return readWorldPersonChildhoodHistory(database,{threadId,personId:entityRef});
  },

  // Childhood perceived regard for a household World person in listPerceivedRegard
  // shape, so regardOfOther merges childhood + adult regard cleanly on day 1.
  childhoodRegardOf(threadId,entityRef,{before}={}){
    assertId("childhood regard threadId",threadId);
    assertId("childhood regard entityRef",entityRef);
    assertIsoTimestamp("childhood regard before",before);
    const canonical=entityRef.startsWith("world_person:")?entityRef:`world_person:${entityRef}`;
    const history=readWorldPersonChildhoodHistory(database,{threadId,personId:canonical});
    if(history===null||!Array.isArray(history.regard)||history.regard.length===0)return Object.freeze([]);
    const beforeMs=Date.parse(before);
    const out=[];
    history.regard.forEach((item,index)=>{
      if(Date.parse(item.at)>=beforeMs)return;
      out.push(Object.freeze({
        regardId:`chreg_${sha256(canonicalJson({threadId,entity:canonical,index,at:item.at,act:item.act})).slice(0,24)}`,
        act:item.act,
        actorThreadId:item.by==="self"?threadId:canonical,
        personThreadId:canonical,
        asOf:item.at,
        witnesses:item.witnesses??0,
      }));
    });
    return Object.freeze(out);
  },

  // Childhood pair acts for a household World person in listPairActs shape.
  childhoodActsOf(threadId,entityRef,{before}={}){
    assertId("childhood acts threadId",threadId);
    assertId("childhood acts entityRef",entityRef);
    assertIsoTimestamp("childhood acts before",before);
    const canonical=entityRef.startsWith("world_person:")?entityRef:`world_person:${entityRef}`;
    const history=readWorldPersonChildhoodHistory(database,{threadId,personId:canonical});
    if(history===null||!Array.isArray(history.acts)||history.acts.length===0)return Object.freeze([]);
    const beforeMs=Date.parse(before);
    const out=[];
    history.acts.forEach((item,index)=>{
      if(Date.parse(item.at)>=beforeMs)return;
      out.push(Object.freeze({
        occurredAt:item.at,
        actorThreadId:item.by==="self"?threadId:canonical,
        kind:item.act,
        door:item.door,
        source:`chact_${sha256(canonicalJson({threadId,entity:canonical,index,at:item.at,act:item.act})).slice(0,24)}`,
      }));
    });
    return Object.freeze(out);
  },

  // Adult talk tone toward a World person (append-only, separate from reading='live').
  recordWorldPersonTone(input){
    return writeWorldPersonTone(database,input);
  },

  listWorldPersonTones(threadId,entityRef,options){
    return readWorldPersonTones(database,threadId,entityRef,options);
  },

  // Daily persisted developmental offsets (E3): 0 reads at plasticity 0, 1 PK
  // read on cold wakes, 0 reads within a pass when cached.
  getDevelopmentOffsets(threadId,options={}){
    return developmentOffsetsForThread(database,{...options,threadId});
  },

  getDevelopmentSnapshot(threadId){
    return readDevelopmentSnapshot(database,threadId);
  },

  // Lived firsts (where-to-look facts for couldBringAt): append-only, epoch-clamped.
  recordThreadFirst(input){
    return writeThreadFirst(database,input);
  },

  // The regard this Thread perceived with anyone, newest first: its own
  // record of how it has been treated and has treated others.
  listRecentPerceivedRegard(threadId,{before,limit=96}={}){
    assertId("regard threadId",threadId);
    assertIsoTimestamp("regard before",before);
    if(!Number.isSafeInteger(limit)||limit<1||limit>96)throw new TypeError("perceived regard must be bounded");
    const epoch=threadLifeEpoch(database,threadId);
    if(epoch!==null&&epoch>=before)return Object.freeze([]);
    return Object.freeze(database.prepare(`
      SELECT r.happening_id AS regard_id,r.party AS person_thread_id,r.happened AS act,
        CASE WHEN r.by_ref='self' THEN r.thread_id ELSE r.party END AS actor_thread_id,
        r.account,r.evidence_refs_json,r.source_ref,r.at AS as_of,
        (SELECT COUNT(*) FROM thread_encounter_experiences e
          JOIN encounter_story_thread_presence p ON p.encounter_ref=e.encounter_ref
          WHERE e.experience_id=json_extract(r.evidence_refs_json,'$[0]')) AS present
      FROM thread_happenings r WHERE r.thread_id=? AND r.reading='regard' AND r.at>=? AND r.at<?
      ORDER BY r.at DESC,r.happening_id LIMIT ?
    `).all(threadId,epoch??"",before,limit).map(regardFromRow));
  },

  // How an exchange held this Thread, in its own reading; once per source.
  recordEngagementReading({threadId,reading,sourceKind,sourceRef,at,note=null}){
    assertId("engagement threadId",threadId);
    assertNonEmpty("engagement source",sourceRef);
    assertIsoTimestamp("engagement at",at);
    if(note!==null&&(typeof note!=="string"||note.length>200))throw new TypeError("engagement note must be short");
    const readingId=`eng_${sha256(canonicalJson({threadId,sourceKind,sourceRef})).slice(0,32)}`;
    database.prepare(`
      INSERT INTO thread_engagement_readings(reading_id,thread_id,reading,source_kind,source_ref,at,note)
      VALUES (?,?,?,?,?,?,?) ON CONFLICT(reading_id) DO NOTHING
    `).run(readingId,threadId,reading,sourceKind,sourceRef,at,note);
    return Object.freeze({readingId});
  },

  // Its own readings in a window, newest first.
  // What a Thread came to know from one encounter (ADR-0041): a row per
  // subject, kept once per source and subject.
  recordKnowledge({threadId,learning,subjects,sourceKind,sourceRef,at}){
    assertId("knowledge threadId",threadId);
    if(!["discovery","depth"].includes(learning))throw new TypeError("learning is a discovery or a step deeper");
    if(!["book","heard"].includes(sourceKind))throw new TypeError("knowledge comes from a book or from someone");
    assertNonEmpty("knowledge source",sourceRef);
    assertIsoTimestamp("knowledge at",at);
    if(!Array.isArray(subjects)||subjects.length<1||subjects.length>6)throw new TypeError("knowledge names a few subjects");
    const insert=database.prepare(`INSERT INTO thread_knowledge_events
      (knowledge_id,thread_id,subject_key,subject,learning,source_kind,source_ref,at)
      VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(knowledge_id) DO NOTHING`);
    database.transaction(()=>{for(const {key,subject} of subjects){
      assertNonEmpty("knowledge subject",subject);
      insert.run(`know_${sha256(canonicalJson([threadId,key,sourceKind,sourceRef,at])).slice(0,40)}`,
        threadId,key,subject,learning,sourceKind,sourceRef,at);
    }});
  },

  // Each subject this Thread holds, with how often it met it and when first.
  subjectsHeld(threadId,{until=null}={}){
    assertId("knowledge threadId",threadId);
    if(until!==null)assertIsoTimestamp("knowledge until",until);
    const epoch=threadLifeEpoch(database,threadId);
    if(epoch!==null&&until!==null&&epoch>=until)return new Map();
    return new Map(database.prepare(`SELECT subject_key,MIN(subject) AS subject,COUNT(*) AS encounters,
      MIN(at) AS first_at,MAX(at) AS last_at FROM thread_knowledge_events
      WHERE thread_id=? AND at>=? AND (? IS NULL OR at<?) GROUP BY subject_key ORDER BY first_at`)
      .all(threadId,epoch??"",until,until).map(row=>[row.subject_key,Object.freeze({subject:row.subject,
        encounters:row.encounters,firstAt:row.first_at,lastAt:row.last_at})]));
  },

  // Each subject this Thread holds with where it came from (a work it read,
  // or someone it heard it from), most lately met first.
  knowledgeSources(threadId,{until,limit=60}){
    assertId("knowledge threadId",threadId);
    assertIsoTimestamp("knowledge until",until);
    const epoch=threadLifeEpoch(database,threadId);
    if(epoch!==null&&epoch>=until)return Object.freeze([]);
    return Object.freeze(database.prepare(`SELECT subject_key,MIN(subject) AS subject,source_kind,source_ref,MAX(at) AS last_at
      FROM thread_knowledge_events WHERE thread_id=? AND at>=? AND at<? GROUP BY subject_key,source_kind,source_ref
      ORDER BY last_at DESC LIMIT ?`).all(threadId,epoch??"",until,limit).map(row=>Object.freeze({key:row.subject_key,subject:row.subject,
        sourceKind:row.source_kind,sourceRef:row.source_ref,lastAt:row.last_at})));
  },

  // Learning lived lately, for the Body: one entry per encounter and kind.
  listLearning(threadId,{since,until}){
    assertId("knowledge threadId",threadId);
    assertIsoTimestamp("knowledge since",since);
    assertIsoTimestamp("knowledge until",until);
    const floor=clampSinceToEpoch(since,threadLifeEpoch(database,threadId));
    if(floor>until)return Object.freeze([]);
    return Object.freeze(database.prepare(`SELECT learning,source_ref AS sourceRef,at,
      json_group_array(subject) AS subjects FROM thread_knowledge_events
      WHERE thread_id=? AND at>=? AND at<=? GROUP BY learning,source_ref,at ORDER BY at`)
      .all(threadId,floor,until).map(row=>Object.freeze({...row,subjects:Object.freeze(JSON.parse(row.subjects))})));
  },

  // Timestamps when `hearerThreadId` recorded a genuinely new `heard` discovery
  // from `tellerThreadId` (O2 / ADR-0041 W3), indexed on (thread_id, at).
  listPairTeaching({hearerThreadId,tellerThreadId,since,until,limit=16}){
    assertId("teaching hearerThreadId",hearerThreadId);
    assertId("teaching tellerThreadId",tellerThreadId);
    assertIsoTimestamp("teaching since",since);
    assertIsoTimestamp("teaching until",until);
    if(!Number.isSafeInteger(limit)||limit<1||limit>32)throw new TypeError("teaching query limit must be 1..32");
    const floor=clampSinceToEpoch(since,threadLifeEpoch(database,hearerThreadId));
    if(floor>until)return Object.freeze([]);
    return Object.freeze(database.prepare(`SELECT DISTINCT at FROM thread_knowledge_events
      WHERE thread_id=? AND at>=? AND at<=? AND learning='discovery' AND source_kind='heard' AND source_ref=?
      ORDER BY at DESC LIMIT ?`)
      .all(hearerThreadId,floor,until,`thread:${tellerThreadId}`,limit).map(row=>row.at));
  },

  listEngagementReadings(threadId,{since,until,limit=48}={}){
    assertId("engagement threadId",threadId);
    assertIsoTimestamp("engagement since",since);
    assertIsoTimestamp("engagement until",until);
    if(!Number.isSafeInteger(limit)||limit<1||limit>96)throw new TypeError("engagement readings must be bounded");
    const floor=clampSinceToEpoch(since,threadLifeEpoch(database,threadId));
    if(floor>=until)return Object.freeze([]);
    return Object.freeze(database.prepare(`
      SELECT reading,source_kind AS sourceKind,source_ref AS sourceRef,at,note,reading_id AS readingId FROM thread_engagement_readings
      WHERE thread_id=? AND at>=? AND at<? ORDER BY at DESC LIMIT ?
    `).all(threadId,floor,until,limit).map(row=>Object.freeze({...row})));
  },

  // The measured meaning of exchanges, by ref (S5b repair); unmeasured ones
  // are absent.
  exchangeMeanings(refs){
    if(!Array.isArray(refs)||refs.length>48)throw new TypeError("exchange meanings must be bounded");
    if(refs.length===0||!worldTableExists(database,"exchange_meanings"))return new Map();
    const rows=database.prepare(`
      SELECT exchange_ref AS ref,at,model,vector FROM exchange_meanings
      WHERE exchange_ref IN (${refs.map(()=>"?").join(",")})
    `).all(...refs);
    return new Map(rows.map(row=>[row.ref,Object.freeze({at:row.at,model:row.model,vector:decodeMeaning(row.vector)})]));
  },

  // Keeps the meaning of newly measured exchanges, and lets go of those
  // older than a week: a derived index, not history.
  recordExchangeMeanings(items){
    if(!Array.isArray(items)||items.length>48)throw new TypeError("exchange meanings must be bounded");
    if(items.length===0)return;
    const insert=database.prepare(`
      INSERT INTO exchange_meanings(exchange_ref,at,model,vector) VALUES (?,?,?,?)
      ON CONFLICT(exchange_ref) DO NOTHING`);
    for(const {ref,at,model,vector} of items){
      assertNonEmpty("exchange meaning ref",ref);
      assertIsoTimestamp("exchange meaning at",at);
      assertNonEmpty("exchange meaning model",model);
      assertNonEmpty("exchange meaning vector",vector);
      insert.run(ref,at,model,vector);
    }
    const newest=items.map(item=>item.at).sort().at(-1);
    database.prepare("DELETE FROM exchange_meanings WHERE at<?")
      .run(new Date(Date.parse(newest)-7*86_400_000).toISOString());
  },

  // The ground this Thread keeps coming back to, as it last named it.
  getRepeatedGround(threadId){
    assertId("repeated ground threadId",threadId);
    if(!worldTableExists(database,"thread_repeated_ground"))return null;
    const row=database.prepare(`SELECT named_at AS at,centre_ref AS centreRef,vector,name
      FROM thread_repeated_ground WHERE thread_id=?`).get(threadId);
    if(row===undefined)return null;
    const epoch=threadLifeEpoch(database,threadId);
    if(epoch!==null&&row.at<epoch)return null;
    return Object.freeze({...row,vector:decodeMeaning(row.vector)});
  },
  recordRepeatedGround({threadId,at,centreRef,vector,name}){
    assertId("repeated ground threadId",threadId);
    assertIsoTimestamp("repeated ground at",at);
    assertNonEmpty("repeated ground centre",centreRef);
    assertNonEmpty("repeated ground vector",vector);
    assertNonEmpty("repeated ground name",name);
    if(name.length>120)throw new TypeError("repeated ground name must be a few words");
    database.prepare(`INSERT INTO thread_repeated_ground(thread_id,named_at,centre_ref,vector,name)
      VALUES (?,?,?,?,?) ON CONFLICT(thread_id) DO UPDATE SET named_at=excluded.named_at,
      centre_ref=excluded.centre_ref,vector=excluded.vector,name=excluded.name`).run(threadId,at,centreRef,vector,name);
  },

  forgetRepeatedGround(threadId){
    assertId("repeated ground threadId",threadId);
    if(worldTableExists(database,"thread_repeated_ground"))
      database.prepare("DELETE FROM thread_repeated_ground WHERE thread_id=?").run(threadId);
  },

  // What this Thread's recent exchanges said, newest first: the words of the
  // conversations it spoke in and of the messages it sent or received.
  // Facts, for measuring how much a new exchange repeats them.
  listRecentExchangeTexts(threadId,{since,until,limit=12}={}){
    assertId("exchanges threadId",threadId);
    assertIsoTimestamp("exchanges since",since);
    assertIsoTimestamp("exchanges until",until);
    if(!Number.isSafeInteger(limit)||limit<1||limit>24)throw new TypeError("recent exchanges must be bounded");
    const floor=clampSinceToEpoch(since,threadLifeEpoch(database,threadId));
    if(floor>=until)return Object.freeze([]);
    const talk=database.prepare(`
      SELECT own.occurred_at AS at,own.encounter_ref AS ref,
        (SELECT group_concat(json_extract(beat.value,'$.text'),' ') FROM json_each(e.story_json,'$.beats') beat
          WHERE json_extract(beat.value,'$.kind')='utterance') AS text
      FROM thread_encounter_story_timeline own
      JOIN encounter_story_records e ON e.encounter_id=own.encounter_ref
      WHERE own.thread_id=? AND own.occurred_at>=? AND own.occurred_at<?
        AND EXISTS (SELECT 1 FROM json_each(e.story_json,'$.beats') beat
          WHERE json_extract(beat.value,'$.kind')='utterance'
            AND json_extract(beat.value,'$.actorThreadId')=?)
      ORDER BY own.occurred_at DESC LIMIT ?
    `).all(threadId,floor,until,threadId,limit);
    const messages=!worldTableExists(database,"thread_contact_messages")?[]:database.prepare(`
      SELECT sent_at AS at,message_id AS ref,message_text AS text FROM thread_contact_messages
      WHERE (sender_thread_id=? OR (recipient_kind='thread' AND recipient_party_id=?))
        AND sent_at>=? AND sent_at<?
      ORDER BY sent_at DESC LIMIT ?
    `).all(threadId,threadId,floor,until,limit);
    return Object.freeze([...talk,...messages].filter(item=>typeof item.text==="string"&&item.text.trim()!=="")
      .sort((a,b)=>b.at.localeCompare(a.at)).slice(0,limit).map(item=>Object.freeze({...item})));
  },

  // A Thread's newest moments, optionally only those with some people.
  listSocialMoments(threadId,{limit=6,personIds=null}={}){
    assertId("moments threadId",threadId);
    if(!Number.isSafeInteger(limit)||limit<1||limit>48)throw new TypeError("moments must be bounded");
    const people=personIds===null?null:[...personIds];
    if(people!==null&&people.length===0)return [];
    const floor=threadLifeEpoch(database,threadId)??"";
    const rows=database.prepare(`
      SELECT moment_id,kind,person_thread_id,interest_id,moment_json,evidence_refs_json,source_ref,as_of
      FROM thread_social_moments WHERE thread_id=? AND as_of>=?
        ${people===null?"":`AND person_thread_id IN (${people.map(()=>"?").join(",")})`}
      ORDER BY as_of DESC,moment_id LIMIT ?
    `).all(threadId,floor,...(people??[]),limit);
    return rows.map(row=>Object.freeze({
      momentId:row.moment_id,kind:row.kind,personThreadId:row.person_thread_id,
      interestId:row.interest_id,...JSON.parse(row.moment_json),
      evidenceRefs:Object.freeze(JSON.parse(row.evidence_refs_json)),
      sourceRef:row.source_ref,asOf:row.as_of,
    }));
  },

  inspectThreadInterests(threadId,{limit=24}={}){
    assertId("interests threadId",threadId);
    return database.prepare(`
      SELECT interest_id,revision,status,interest_json,evidence_refs_json,formed_by,source_ref,as_of
      FROM thread_interests WHERE thread_id=? ORDER BY as_of DESC,interest_id,revision DESC LIMIT ?
    `).all(threadId,limit).map(row=>({
      interestId:row.interest_id,revision:row.revision,status:row.status,
      ...JSON.parse(row.interest_json),evidenceRefs:JSON.parse(row.evidence_refs_json),
      formedBy:row.formed_by,sourceRef:row.source_ref,asOf:row.as_of,
    }));
  }

  };
}
