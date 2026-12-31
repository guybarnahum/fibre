import {reportTestEvidence} from "#tools/test-infra/test-evidence.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {DatabaseSync} from "node:sqlite";

import {localWorldStateStorage} from "./support/world-state-storage-fixture.mjs";
import {installWorldSchemas} from "../src/world-schema-installation.mjs";

// Read-only index plans on the real installed schema. These represent the hot
// boundary readers, historical readers and World venue co-presence lookup.
// Not a blanket claim that every source query has been exhaustively explained.
test("World boundary indexes serve history, current presence and semantic heads",()=>{
  const directory=mkdtempSync(join(tmpdir(),"fibre-world-index-plan-"));
  let db=null;
  try{
    const path=join(directory,"world.sqlite");
    installWorldSchemas(localWorldStateStorage(path));
    db=new DatabaseSync(path,{readOnly:true});
    const indexes={};
    for(const table of [
      "current_situation_records","current_situation_frontier",
      "lived_now_next_boundaries","semantic_state_records",
    ]){
      indexes[table]=db.prepare(`PRAGMA index_list("${table}")`).all()
        .map(row=>row.name).sort();
    }
    const candidates=[
      {name:"situation-by-id",index:"sqlite_autoindex_current_situation_records_1",
        sql:"SELECT record_json FROM current_situation_records WHERE situation_id=?",
        args:["sit_probe"]},
      {name:"historical-thread-situation",index:"idx_current_situations_thread_time",
        sql:`SELECT situation_id FROM current_situation_records
          WHERE thread_id=? AND established_at<=?
          ORDER BY established_at DESC,situation_id DESC LIMIT 1`,
        args:["thr_probe","2026-10-22T12:00:00Z"]},
      {name:"recent-global-situations",index:"idx_current_situations_recent",
        sql:`SELECT situation_id FROM current_situation_records
          WHERE established_at>=? ORDER BY established_at DESC LIMIT ?`,
        args:["2026-10-22T12:00:00Z",64]},
      {name:"current-thread-situation",index:"sqlite_autoindex_current_situation_frontier_1",
        sql:"SELECT situation_id FROM current_situation_frontier WHERE thread_id=?",
        args:["thr_probe"]},
      {name:"current-venue-presence",index:"idx_current_frontier_place",
        sql:`SELECT situation_id,thread_id FROM current_situation_frontier
          WHERE place_ref=? AND established_at<=?`,
        args:["wpl_probe","2026-10-22T12:00:00Z"]},
      {name:"next-due-boundary",index:"idx_lived_now_next_boundaries_due",
        sql:`SELECT thread_id,situation_id FROM lived_now_next_boundaries
          WHERE due_at IS NOT NULL AND due_at<=? ORDER BY due_at LIMIT ?`,
        args:["2026-10-22T12:00:00Z",4]},
      {name:"semantic-current-head",index:"USING PRIMARY KEY",
        sql:`SELECT r.state_id FROM semantic_state_current_heads h
          JOIN semantic_state_records r ON r.state_id=h.state_id
          WHERE h.thread_id=?
          ORDER BY r.domain,r.dimension,r.as_of,r.state_id`,
        args:["thr_probe"]},
      {name:"semantic-supersession",index:"idx_semantic_state_supersedes",
        sql:"SELECT state_id FROM semantic_state_records WHERE supersedes_state_id=?",
        args:["sst_probe"]},
      {name:"semantic-by-id",index:"sqlite_autoindex_semantic_state_records_1",
        sql:"SELECT state_text FROM semantic_state_records WHERE state_id=?",
        args:["sst_probe"]},
      {name:"venue-returns-recent-readings",index:"idx_thread_readings_last_read",
        sql:`SELECT h.* FROM venue_holdings h
          WHERE h.venue_ref=? AND h.holding_ref IN (
            SELECT r.holding_ref FROM thread_readings r WHERE r.thread_id<>? AND r.last_read_at>=?
          ) ORDER BY h.holding_ref LIMIT ?`,
        args:["wpl_probe","thr_probe","2026-10-20T00:00:00Z",4]},
      {name:"pair-teaching-knowledge",index:"idx_thread_knowledge_thread_time_detail",
        sql:`SELECT DISTINCT at FROM thread_knowledge_events
          WHERE thread_id=? AND at>=? AND at<=? AND learning='discovery' AND source_kind='heard' AND source_ref=?
          ORDER BY at DESC LIMIT ?`,
        args:["thr_probe","2026-10-01T00:00:00Z","2026-10-22T12:00:00Z","thread:thr_other",16],
        noTempBTree:true},
      {name:"recent-perceived-regard",index:"idx_thread_happenings_reading_at",
        sql:`SELECT happening_id,party,happened,at FROM thread_happenings
          WHERE thread_id=? AND reading='regard' AND at<? ORDER BY at DESC,happening_id LIMIT ?`,
        args:["thr_probe","2026-10-22T12:00:00Z",32],
        noTempBTree:true},
      {name:"pair-perceived-regard",index:"idx_thread_happenings_party_at",
        sql:`SELECT happening_id,happened,at FROM thread_happenings
          WHERE thread_id=? AND reading='regard' AND party=? AND at<? ORDER BY at DESC,happening_id LIMIT ?`,
        args:["thr_probe","thr_other","2026-10-22T12:00:00Z",32],
        noTempBTree:true},
      {name:"recent-moments",index:"idx_thread_happenings_reading_at",
        sql:`SELECT happening_id,party,happened,at FROM thread_happenings
          WHERE thread_id=? AND reading='moment' AND at>=? AND at<? ORDER BY at DESC,happening_id LIMIT ?`,
        args:["thr_probe","2026-10-15T12:00:00Z","2026-10-22T12:00:00Z",96],
        noTempBTree:true},
      {name:"pair-moments",index:"idx_thread_happenings_party_at",
        sql:`SELECT happening_id,happened,at FROM thread_happenings
          WHERE thread_id=? AND reading='moment' AND party=? AND at>=? AND at<? ORDER BY at DESC,happening_id LIMIT ?`,
        args:["thr_probe","thr_other","2026-10-01T12:00:00Z","2026-10-22T12:00:00Z",96],
        noTempBTree:true},
      {name:"shared-moments",index:"idx_thread_happenings_party_at",
        sql:`SELECT m.happening_id,m.party,m.channel,m.at,m.subject,m.subject_name,m.happened,m.by_ref,m.via_ref,m.account,m.source_ref
          FROM thread_happenings m
          WHERE m.thread_id=? AND m.reading='moment' AND m.party='world' AND m.at>=? AND m.at<?
            AND EXISTS (SELECT 1 FROM encounter_story_thread_presence p WHERE p.encounter_ref=m.source_ref AND p.thread_id=?)
          ORDER BY m.at DESC,m.happening_id LIMIT ?`,
        args:["thr_probe","2026-10-01T12:00:00Z","2026-10-22T12:00:00Z","thr_other",96],
        noTempBTree:true},
      {name:"observed-public-places-of",index:"sqlite_autoindex_thread_encounter_story_timeline_1",
        sql:`SELECT other_p.thread_id,other_p.situation_id,json_extract(s.record_json,'$.location.placeRef') AS place_ref,
            json_extract(wp.record_json,'$.displayName') AS display_name,t.occurred_at
          FROM thread_encounter_story_timeline t
          JOIN encounter_story_thread_presence other_p ON other_p.encounter_ref=t.encounter_ref AND other_p.thread_id IN (?,?)
          JOIN current_situation_records s ON s.situation_id=other_p.situation_id AND json_extract(s.record_json,'$.phase')='at_place'
          JOIN world_public_places wp ON wp.place_ref=json_extract(s.record_json,'$.location.placeRef')
          WHERE t.thread_id=? AND t.occurred_at>=? AND t.occurred_at<?
          ORDER BY t.occurred_at DESC,t.encounter_ref DESC LIMIT 256`,
        args:["thr_other_1","thr_other_2","thr_probe","2026-10-01T12:00:00Z","2026-10-22T12:00:00Z"],
        noTempBTree:true},
      {name:"warm-candidates-spoken-contact",index:"sqlite_autoindex_thread_encounter_story_timeline_1",
        sql:`SELECT p.thread_id AS party,t.occurred_at AS at
          FROM thread_encounter_story_timeline t
          JOIN encounter_story_thread_presence p ON p.encounter_ref=t.encounter_ref AND p.thread_id<>t.thread_id
          JOIN encounter_story_participation sp ON sp.encounter_ref=t.encounter_ref AND sp.thread_id=p.thread_id AND sp.utterances>0
          WHERE t.thread_id=? AND t.occurred_at>=? AND t.occurred_at<?
          ORDER BY t.occurred_at DESC,t.encounter_ref DESC LIMIT 64`,
        args:["thr_probe","2026-10-01T12:00:00Z","2026-10-22T12:00:00Z"],
        noTempBTree:true},
      {name:"story-appearances-partial-work-who",index:"idx_thread_happenings_work_who",
        sql:`SELECT at,appraisal,happened FROM thread_happenings
          WHERE thread_id=? AND work_ref=? AND work_ref IS NOT NULL AND who_key=? AND at>=? AND at<?
          ORDER BY at DESC LIMIT ?`,
        args:["thr_probe","work:test","fig_a","2026-10-01T00:00:00Z","2026-10-22T12:00:00Z",16],
        noTempBTree:true},
      {name:"relationship-ledger-pair-recent",index:"idx_relationship_ledger_pair_time",
        sql:`SELECT door,kind,actor_thread_id,occurred_at FROM relationship_ledger
          WHERE thread_a=? AND thread_b=? AND occurred_at<? ORDER BY occurred_at DESC LIMIT ?`,
        args:["thr_a","thr_b","2026-10-22T12:00:00Z",32],
        noTempBTree:true},
      {name:"recent-memory-recalls",index:"idx_thread_memory_availability_recalled",
        sql:`SELECT memory_id,touched_at FROM thread_memory_availability
          WHERE thread_id=? AND reason IN ('recalled','cue') AND touched_at>=? AND touched_at<=?
          ORDER BY touched_at DESC LIMIT ?`,
        args:["thr_probe","2026-10-20T00:00:00Z","2026-10-22T12:00:00Z",16],
        noTempBTree:true},
      {name:"recent-thread-readings",index:"idx_thread_readings_thread_recent",
        sql:`SELECT * FROM thread_readings
          WHERE thread_id=? ORDER BY last_read_at DESC,work_ref LIMIT ?`,
        args:["thr_probe",16],
        noTempBTree:true},
      {name:"open-reading-questions",index:"idx_thread_reading_questions_open_at",
        sql:`SELECT question_id,work_ref,question,at FROM thread_reading_questions
          WHERE thread_id=? AND event='opened' AND at<? ORDER BY at,question_id LIMIT 24`,
        args:["thr_probe","2026-10-22T12:00:00Z"],
        noTempBTree:true},
      {name:"due-contact-receptions-order",index:"idx_thread_contact_receptions_due_order",
        sql:`SELECT due_at FROM thread_contact_receptions
          WHERE completed_at IS NULL AND blocked_reason IS NULL
          ORDER BY due_at,message_id LIMIT 1`,
        args:[],
        noTempBTree:true},
      {name:"disclosures-about-thread",index:"idx_information_disclosure_about_time",
        sql:`SELECT record_json FROM information_disclosure_records
          WHERE about_thread_id=? ORDER BY occurred_at,disclosure_id`,
        args:["thr_probe"],
        noTempBTree:true},
      {name:"life-rest-events-order",index:"idx_thread_life_rest_events_thread_order",
        sql:`SELECT event_id,kind,occurred_at FROM thread_life_rest_events
          WHERE thread_id=? ORDER BY occurred_at,event_id`,
        args:["thr_probe"],
        noTempBTree:true},
      {name:"thread-interests-recent",index:"idx_thread_interests_thread_recent",
        sql:`SELECT interest_id,revision,as_of FROM thread_interests
          WHERE thread_id=? ORDER BY as_of DESC,interest_id,revision DESC LIMIT ?`,
        args:["thr_probe",24],
        noTempBTree:true},
      {name:"figure-links-by-alias",index:"idx_thread_figure_links_alias",
        sql:`SELECT target_entity FROM thread_figure_links
          WHERE thread_id=? AND alias_work_ref=? AND alias_who_key=? AND at<=? ORDER BY at DESC LIMIT ?`,
        args:["thr_probe","work:test","fig_a","2026-10-22T12:00:00Z",4]},
      {name:"heard-encounters-by-entity",index:"idx_thread_happenings_party_at",
        sql:`SELECT tone FROM thread_happenings
          WHERE thread_id=? AND reading='heard' AND party=? AND at<=? ORDER BY at DESC LIMIT ?`,
        args:["thr_probe","thread:thr_other","2026-10-22T12:00:00Z",16]},
      {name:"human-encounters-by-visitor",index:"idx_thread_human_encounters_visitor",
        sql:`SELECT encounter_ref FROM thread_human_encounters
          WHERE thread_id=? AND visitor_principal=? AND occurred_at<=? ORDER BY occurred_at DESC LIMIT ?`,
        args:["thr_probe","person_probe","2026-10-22T12:00:00Z",16]},
      {name:"shared-contact-messages-union",index:"idx_thread_contact_messages_pair",
        sql:`SELECT at FROM (
            SELECT sent_at AS at FROM thread_contact_messages
            WHERE sender_thread_id=? AND recipient_party_id=? AND sent_at<?
            ORDER BY sent_at DESC LIMIT ?
          ) UNION ALL SELECT at FROM (
            SELECT sent_at AS at FROM thread_contact_messages
            WHERE sender_thread_id=? AND recipient_party_id=? AND sent_at<?
            ORDER BY sent_at DESC LIMIT ?
          )`,
        args:["thr_a","thr_b","2026-10-22T12:00:00Z",64,"thr_b","thr_a","2026-10-22T12:00:00Z",64],
        noTempBTree:true},
      {name:"social-interactions-union",index:"idx_social_interaction_initiator_time",
        sql:`SELECT * FROM (
            SELECT interaction_id,occurred_at FROM social_interaction_records
            WHERE initiator_thread_id=? ORDER BY occurred_at DESC, interaction_id DESC LIMIT ?
          ) UNION ALL SELECT * FROM (
            SELECT interaction_id,occurred_at FROM social_interaction_records
            WHERE recipient_thread_id=? ORDER BY occurred_at DESC, interaction_id DESC LIMIT ?
          )`,
        args:["thr_probe",8,"thr_probe",8],
        noTempBTree:true},
      {name:"social-exposures-messages-union",index:"idx_thread_contact_messages_sender",
        sql:`SELECT * FROM (
            SELECT message_id,sent_at FROM thread_contact_messages
            WHERE sender_thread_id=? AND sent_at BETWEEN ? AND ?
            ORDER BY sent_at DESC,message_id DESC LIMIT ?
          ) UNION ALL SELECT * FROM (
            SELECT message_id,sent_at FROM thread_contact_messages
            WHERE recipient_party_id=? AND sent_at BETWEEN ? AND ?
              AND recipient_kind='thread' AND sender_thread_id<>?
            ORDER BY sent_at DESC,message_id DESC LIMIT ?
          )`,
        args:["thr_probe","2026-10-21T00:00:00Z","2026-10-22T12:00:00Z",16,"thr_probe","2026-10-21T00:00:00Z","2026-10-22T12:00:00Z","thr_probe",16],
        noTempBTree:true},
      {name:"reciprocal-conversations-participation",index:"USING PRIMARY KEY",
        sql:`SELECT own.encounter_ref,own.occurred_at
          FROM thread_encounter_story_timeline own
          JOIN encounter_story_participation p
            ON p.encounter_ref=own.encounter_ref AND p.thread_id=own.thread_id AND p.utterances>0
          WHERE own.thread_id=? AND own.occurred_at BETWEEN ? AND ?
            AND EXISTS (SELECT 1 FROM encounter_story_participation other
              WHERE other.encounter_ref=own.encounter_ref
                AND other.thread_id<>own.thread_id AND other.utterances>0)
          ORDER BY own.occurred_at DESC,own.encounter_ref DESC LIMIT ?`,
        args:["thr_probe","2026-10-21T00:00:00Z","2026-10-22T12:00:00Z",8],
        noTempBTree:true},
    ];
    const plans={};
    for(const {name,index,sql,args,noTempBTree=false} of candidates){
      const steps=db.prepare("EXPLAIN QUERY PLAN "+sql).all(...args)
        .map(row=>String(row.detail));
      plans[name]=steps;
      assert.ok(steps.some(detail=>detail.includes(index)
        ||(name==="current-thread-situation"&&detail.includes("USING PRIMARY KEY"))),
        name+" lost its indexed lookup: "+steps.join(" | "));
      if(noTempBTree){
        assert.ok(!steps.some(detail=>detail.includes("USE TEMP B-TREE")),
          name+" regressed into a TEMP B-TREE sort: "+steps.join(" | "));
      }
      if(name==="semantic-current-head")
        assert.ok(steps.some(detail=>/SEARCH h USING PRIMARY KEY.*thread_id=/u.test(detail)),
          "current semantic state reads grow with history");
    }
    reportTestEvidence("FIBRE-WORLD-BOUNDARY-QUERY-PLANS",{
      indexes,plans,
    });
  }finally{db?.close();rmSync(directory,{recursive:true,force:true});}
});
