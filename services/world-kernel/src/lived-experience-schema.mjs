// Role in Fibre: Install-time DDL and additive migrations for all Thread lived-experience tables
// (`createLivedExperienceTables`). Never invoked during normal runtime ticks (`schemaReady: true`).
//
// Table clusters defined here:
// 1. Encounter Stories, presence, derived participation counts, timeline index & public visitor seams
//    (`encounter_story_records`, `encounter_story_thread_presence`, `encounter_story_participation`,
//    `thread_encounter_story_timeline`, `public_encounter_*`, `social_interaction_records`).
// 2. World opportunity, arrival-perception, social-opportunity, ambience & follow-up queues
//    (`world_environment_*`, `world_ambient_scene_frontier`, `world_arrival_perception_work`,
//    `world_social_opportunities`, `world_observed_social_opportunities`, `world_ambience_records`).
// 3. Observer-owned attention, private Thread experiences, consolidation pipeline & mutable pending
//    work frontier (`thread_encounter_attention`, `thread_encounter_experiences`,
//    `thread_experience_consolidation*`, `thread_experience_pending_work`, `thread_journal_entries`).
// 4. Thread self-development, regard, engagement & semantic ground (`thread_interests`,
//    `thread_social_moments`, `thread_skills`, `thread_livelihood`,
//    `thread_engagement_readings`, `exchange_meanings`, `thread_repeated_ground`).
// 5. Reading, closure, their-shoes, appointments & ADR-0045 unified cross-channel encounters
//    (`venue_holdings`, `library_book_texts*`, `thread_glances`, `thread_knowledge_events`, `thread_hearsay`, `world_place_marks`,
//    `thread_readings`, `thread_reading_sittings`, `thread_reading_questions`,
//    `thread_figure_links`, `thread_human_encounters`, `thread_appointments*`).
// 6. What a Thread perceived happen (ADR-0052 §4): `thread_happenings` (happenings-schema.mjs),
//    into which perceived regard, people in stories and hearsay moved once.
// 7. Append-only triggers & one-time install migrations (`widenEngagementReadings`,
//    additive columns, and one-time K5/pending-work backfills).
//
// Note for next scheduled schema deploy: `thread_reading_sittings` and
// `thread_reading_questions` currently enforce `_no_update` triggers and should gain matching
// `_no_delete` triggers when the next staging schema digest bump is planned.
import { createHappeningsTable } from "./happenings-schema.mjs";
import { createDecisionRecordTables } from "./decision-record-schema.mjs";
import { createToldOfLifeTable } from "./told-of-life-schema.mjs";
import { createDayLivedTable } from "./day-lived-schema.mjs";
import { createCityNewsTables } from "./city-news-schema.mjs";
import { createWorldPersonToneTables } from "./world-people-names.mjs";
import { createDevelopmentSnapshotTables } from "./thread-development-snapshots.mjs";
import { createThreadFirstsTables } from "./thread-firsts-store.mjs";

const readingsTableSql=`
    CREATE TABLE IF NOT EXISTS thread_engagement_readings (
      reading_id TEXT PRIMARY KEY,
      thread_id TEXT NOT NULL,
      reading TEXT NOT NULL CHECK (reading IN ('new','some_new','nothing_new',
        'absorbed','engaged','going_through_motions','weary')),
      source_kind TEXT NOT NULL CHECK (source_kind IN ('turn','reflection','sitting','occasion','occasion_with_people')),
      source_ref TEXT NOT NULL,
      at TEXT NOT NULL,
      note TEXT CHECK (note IS NULL OR length(note)<=200),
      FOREIGN KEY (thread_id) REFERENCES threads(thread_id)
    ) STRICT;`;

function widenEngagementReadings(database){
  // Install-only migration (S5b repair): readings become what was new, with
  // the Thread's phrase for it; and (book life, Dec 8) a sitting with a book
  // is read as talk is; and (E4, Dec 29) how new a World occasion was to it.
  // Earlier readings are kept as they were.
  const sql=database.prepare(
    "SELECT sql FROM sqlite_master WHERE type='table' AND name='thread_engagement_readings'").get()?.sql??"";
  if(sql===""||sql.includes("'occasion_with_people'"))return;
  const columns=`reading_id,thread_id,reading,source_kind,source_ref,at${sql.includes("'nothing_new'")?",note":""}`;
  database.exec(`
    DROP TABLE IF EXISTS thread_engagement_readings_kept;
    CREATE TABLE thread_engagement_readings_kept AS SELECT ${columns} FROM thread_engagement_readings;
    DROP TABLE thread_engagement_readings;
    ${readingsTableSql}
    INSERT INTO thread_engagement_readings(${columns}) SELECT ${columns} FROM thread_engagement_readings_kept;
    DROP TABLE thread_engagement_readings_kept;
  `);
}

function upgradeEmptyFeltLedgerToWithoutRowid(database){
  // Install-only upgrade (Living Loop P2): staging installed thread_felt_ledger
  // as a ROWID table with a secondary index at f2ce4e4 (write weight 3). When
  // the table is still empty, drop it so CREATE TABLE recreates it as WITHOUT
  // ROWID (weight 1). If rows already exist, keep them untouched.
  const sql=database.prepare(
    "SELECT sql FROM sqlite_master WHERE type='table' AND name='thread_felt_ledger'").get()?.sql??"";
  if(sql===""||/WITHOUT\s+ROWID/iu.test(sql))return;
  if(database.prepare("SELECT COUNT(*) AS n FROM thread_felt_ledger").get().n===0){
    database.exec("DROP TABLE thread_felt_ledger");
  }
}

export function createLivedExperienceTables(database) {
  widenEngagementReadings(database);
  upgradeEmptyFeltLedgerToWithoutRowid(database);
  const needsStoryTimeline=database.prepare(`
    SELECT 1 FROM sqlite_master WHERE type='table'
      AND name='thread_encounter_story_timeline'
  `).get()===undefined;
  const needsStoryParticipation=database.prepare(`
    SELECT 1 FROM sqlite_master WHERE type='table'
      AND name='encounter_story_participation'
  `).get()===undefined;
  const needsPendingWork=database.prepare(`
    SELECT 1 FROM sqlite_master WHERE type='table'
      AND name='thread_experience_pending_work'
  `).get()===undefined;
  database.exec(`
    CREATE TABLE IF NOT EXISTS thread_journal_profiles (
      thread_id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      presentation_style TEXT NOT NULL,
      aesthetic_note TEXT NOT NULL
    ) STRICT;

    CREATE TABLE IF NOT EXISTS lived_encounter_records (
      event_id TEXT PRIMARY KEY,
      thread_id TEXT NOT NULL,
      situation_id TEXT NOT NULL,
      occurred_at TEXT NOT NULL,
      visitor_utterance TEXT NOT NULL,
      response_text TEXT NOT NULL,
      record_digest TEXT NOT NULL CHECK (record_digest LIKE 'sha256:%'),
      FOREIGN KEY (thread_id) REFERENCES threads(thread_id)
    ) STRICT;

    CREATE TABLE IF NOT EXISTS encounter_story_records (
      encounter_id TEXT PRIMARY KEY,
      occurred_at TEXT NOT NULL,
      story_json TEXT NOT NULL CHECK (json_valid(story_json)),
      visualization_prompt TEXT NOT NULL,
      visualization_prompt_digest TEXT NOT NULL CHECK (visualization_prompt_digest LIKE 'sha256:%'),
      visualization_source_refs_json TEXT NOT NULL CHECK (json_valid(visualization_source_refs_json)),
      depicted_thread_refs_json TEXT NOT NULL CHECK (json_valid(depicted_thread_refs_json)),
      record_digest TEXT NOT NULL CHECK (record_digest LIKE 'sha256:%')
    ) STRICT;

    CREATE INDEX IF NOT EXISTS idx_encounter_story_occurred_at
      ON encounter_story_records(occurred_at);

    CREATE TABLE IF NOT EXISTS world_environment_opportunities (
      situation_id TEXT PRIMARY KEY,
      thread_id TEXT NOT NULL,
      due_at TEXT NOT NULL,
      decision_json TEXT CHECK (decision_json IS NULL OR json_valid(decision_json)),
      result_encounter_ref TEXT,
      completed_at TEXT,
      FOREIGN KEY (thread_id) REFERENCES threads(thread_id)
    ) STRICT;

    CREATE INDEX IF NOT EXISTS idx_world_environment_opportunities_due
      ON world_environment_opportunities(due_at)
      WHERE completed_at IS NULL;

    -- A second, one-shot chance during a genuinely long enacted stay.
    -- Separate from arrival so deployed arrival authority/digests stay intact.
    CREATE TABLE IF NOT EXISTS world_environment_stay_opportunities (
      situation_id TEXT PRIMARY KEY,
      thread_id TEXT NOT NULL,
      due_at TEXT NOT NULL,
      decision_json TEXT CHECK (decision_json IS NULL OR json_valid(decision_json)),
      result_encounter_ref TEXT,
      completed_at TEXT,
      FOREIGN KEY (thread_id) REFERENCES threads(thread_id)
    ) STRICT;

    CREATE INDEX IF NOT EXISTS idx_world_environment_stay_due
      ON world_environment_stay_opportunities(due_at)
      WHERE completed_at IS NULL;

    -- A single speculative ambient consideration per grounded active scene.
    -- Completed scenes can rearm on later enacted activity, not a timer tick.
    CREATE TABLE IF NOT EXISTS world_ambient_scene_frontier (
      scene_ref TEXT PRIMARY KEY,
      thread_id TEXT NOT NULL,
      situation_id TEXT NOT NULL,
      due_at TEXT NOT NULL,
      decision_json TEXT CHECK (decision_json IS NULL OR json_valid(decision_json)),
      result_encounter_ref TEXT,
      completed_at TEXT,
      FOREIGN KEY (thread_id) REFERENCES threads(thread_id)
    ) STRICT;
    CREATE INDEX IF NOT EXISTS idx_world_ambient_scene_due
      ON world_ambient_scene_frontier(due_at)
      WHERE completed_at IS NULL;


    -- An enacted physical arrival can become perceptible to people already
    -- there. Preserve the event-time witness set for delayed sparse processing.
    -- The objective arrival remains CurrentSituation, not this work row.
    CREATE TABLE IF NOT EXISTS world_arrival_perception_work (
      situation_id TEXT PRIMARY KEY,
      venue_ref TEXT NOT NULL,
      due_at TEXT NOT NULL,
      witness_situations_json TEXT NOT NULL CHECK (json_valid(witness_situations_json)),
      result_encounter_ref TEXT,
      completed_at TEXT
    ) STRICT;
    CREATE INDEX IF NOT EXISTS idx_world_arrival_perception_due
      ON world_arrival_perception_work(due_at) WHERE completed_at IS NULL;

    -- Enacted co-presence may earn one bounded social consideration.
    -- Starting an attempt is durable: interrupted cognition is not silently rerolled.
    CREATE TABLE IF NOT EXISTS world_social_opportunities (
      situation_id TEXT PRIMARY KEY,
      thread_id TEXT NOT NULL,
      due_at TEXT NOT NULL,
      started_at TEXT,
      completed_at TEXT,
      outcome TEXT,
      decision_json TEXT CHECK (decision_json IS NULL OR json_valid(decision_json)),
      FOREIGN KEY (thread_id) REFERENCES threads(thread_id)
    ) STRICT;
    CREATE INDEX IF NOT EXISTS idx_world_social_thread_due
      ON world_social_opportunities(thread_id,due_at);
    CREATE INDEX IF NOT EXISTS idx_world_social_opportunities_due
      ON world_social_opportunities(due_at)
      WHERE started_at IS NULL;

    -- A witnessed actor arrival can matter after a prior, separate
    -- arrival-based social chance has already been spent. One observation,
    -- one witnessed person, one durable chance to choose freely.
    CREATE TABLE IF NOT EXISTS world_observed_social_opportunities (
      encounter_ref TEXT NOT NULL,
      thread_id TEXT NOT NULL,
      situation_id TEXT NOT NULL,
      counterparty_thread_id TEXT NOT NULL,
      venue_ref TEXT NOT NULL,
      due_at TEXT NOT NULL,
      started_at TEXT,
      completed_at TEXT,
      outcome TEXT,
      decision_json TEXT CHECK (decision_json IS NULL OR json_valid(decision_json)),
      source_kind TEXT NOT NULL DEFAULT 'arrival'
        CHECK(source_kind IN ('arrival','social_act')),
      PRIMARY KEY(encounter_ref,thread_id),
      FOREIGN KEY(encounter_ref) REFERENCES encounter_story_records(encounter_id),
      FOREIGN KEY(thread_id) REFERENCES threads(thread_id)
    ) STRICT;
    CREATE INDEX IF NOT EXISTS idx_world_observed_social_thread_due
      ON world_observed_social_opportunities(thread_id,due_at);
    CREATE INDEX IF NOT EXISTS idx_world_observed_social_due
      ON world_observed_social_opportunities(due_at)
      WHERE started_at IS NULL;

    CREATE TABLE IF NOT EXISTS world_environment_followups (
      source_encounter_ref TEXT PRIMARY KEY,
      place_ref TEXT NOT NULL,
      due_at TEXT NOT NULL,
      decision_json TEXT CHECK (decision_json IS NULL OR json_valid(decision_json)),
      result_encounter_ref TEXT,
      completed_at TEXT,
      FOREIGN KEY (source_encounter_ref) REFERENCES encounter_story_records(encounter_id)
    ) STRICT;

    CREATE INDEX IF NOT EXISTS idx_world_environment_followups_due
      ON world_environment_followups(due_at)
      WHERE completed_at IS NULL;

    CREATE TABLE IF NOT EXISTS encounter_story_thread_presence (
      encounter_ref TEXT NOT NULL,
      thread_id TEXT NOT NULL,
      situation_id TEXT NOT NULL,
      PRIMARY KEY (encounter_ref, thread_id),
      FOREIGN KEY (encounter_ref) REFERENCES encounter_story_records(encounter_id),
      FOREIGN KEY (thread_id) REFERENCES threads(thread_id)
    ) STRICT;

    -- What each Thread did in a recorded Story, counted once when the Story
    -- is recorded (K5, Dec 4): how many times it spoke, how often it was cut
    -- off, and the name it told. Per-person reads (how well a person is
    -- known, memories of them, whether they gave their name) then never
    -- unpack every shared Story again. Derived; the Story stays authoritative.
    CREATE TABLE IF NOT EXISTS encounter_story_participation (
      encounter_ref TEXT NOT NULL,
      thread_id TEXT NOT NULL,
      utterances INTEGER NOT NULL CHECK (utterances>=0),
      interrupted INTEGER NOT NULL CHECK (interrupted>=0),
      disclosed_name TEXT,
      PRIMARY KEY (encounter_ref, thread_id),
      FOREIGN KEY (encounter_ref) REFERENCES encounter_story_records(encounter_id)
    ) STRICT, WITHOUT ROWID;

    -- An indexed time dimension for participant-owned story browsing.
    CREATE TABLE IF NOT EXISTS thread_encounter_story_timeline (
      thread_id TEXT NOT NULL,
      encounter_ref TEXT NOT NULL,
      occurred_at TEXT NOT NULL,
      PRIMARY KEY(thread_id,occurred_at,encounter_ref),
      FOREIGN KEY (thread_id) REFERENCES threads(thread_id),
      FOREIGN KEY (encounter_ref) REFERENCES encounter_story_records(encounter_id)
    ) STRICT;
    CREATE TRIGGER IF NOT EXISTS encounter_presence_update_timeline
      AFTER INSERT ON encounter_story_thread_presence
      BEGIN
        INSERT INTO thread_encounter_story_timeline(thread_id,encounter_ref,occurred_at)
        SELECT NEW.thread_id,NEW.encounter_ref,occurred_at
        FROM encounter_story_records WHERE encounter_id=NEW.encounter_ref;
      END;

    CREATE TABLE IF NOT EXISTS public_encounter_admissions (
      request_id TEXT PRIMARY KEY,
      thread_id TEXT NOT NULL,
      request_digest TEXT NOT NULL CHECK (request_digest LIKE 'sha256:%'),
      encounter_ref TEXT NOT NULL UNIQUE,
      FOREIGN KEY (thread_id) REFERENCES threads(thread_id),
      FOREIGN KEY (encounter_ref) REFERENCES encounter_story_records(encounter_id)
    ) STRICT;

    CREATE TABLE IF NOT EXISTS public_encounter_checkpoints (
      request_id TEXT NOT NULL,
      position INTEGER NOT NULL CHECK (position >= 0),
      encounter_ref TEXT NOT NULL UNIQUE,
      PRIMARY KEY (request_id,position),
      FOREIGN KEY (request_id) REFERENCES public_encounter_admissions(request_id),
      FOREIGN KEY (encounter_ref) REFERENCES encounter_story_records(encounter_id)
    ) STRICT;

    CREATE TABLE IF NOT EXISTS public_encounter_receipts (
      request_id TEXT PRIMARY KEY,
      thread_id TEXT NOT NULL,
      request_digest TEXT NOT NULL CHECK (request_digest LIKE 'sha256:%'),
      result_json TEXT NOT NULL CHECK (json_valid(result_json)),
      recorded_at TEXT NOT NULL,
      FOREIGN KEY (thread_id) REFERENCES threads(thread_id)
    ) STRICT;

    CREATE TABLE IF NOT EXISTS social_interaction_records (
      interaction_id TEXT PRIMARY KEY,
      occurred_at TEXT NOT NULL,
      initiator_thread_id TEXT NOT NULL,
      recipient_thread_id TEXT NOT NULL,
      initiator_situation_id TEXT NOT NULL,
      recipient_situation_id TEXT NOT NULL,
      request_text TEXT NOT NULL,
      response_decision TEXT NOT NULL CHECK (response_decision IN ('accept','decline','defer')),
      response_expression TEXT,
      suggested_at TEXT,
      record_digest TEXT NOT NULL CHECK (record_digest LIKE 'sha256:%'),
      FOREIGN KEY (initiator_thread_id) REFERENCES threads(thread_id),
      FOREIGN KEY (recipient_thread_id) REFERENCES threads(thread_id)
    ) STRICT;

    CREATE TABLE IF NOT EXISTS thread_encounter_attention (
      thread_id TEXT NOT NULL,
      encounter_ref TEXT NOT NULL,
      situation_id TEXT NOT NULL,
      occurred_at TEXT NOT NULL,
      outcome TEXT NOT NULL CHECK (outcome IN ('noticed','not_noticed')),
      passed_reason TEXT CHECK (passed_reason IS NULL OR length(passed_reason)<=300),
      record_digest TEXT NOT NULL CHECK (record_digest LIKE 'sha256:%'),
      PRIMARY KEY (thread_id, encounter_ref),
      FOREIGN KEY (thread_id) REFERENCES threads(thread_id),
      FOREIGN KEY (encounter_ref) REFERENCES encounter_story_records(encounter_id)
    ) STRICT;

    CREATE TABLE IF NOT EXISTS thread_encounter_experiences (
      experience_id TEXT PRIMARY KEY,
      thread_id TEXT NOT NULL,
      encounter_ref TEXT NOT NULL,
      situation_id TEXT NOT NULL,
      occurred_at TEXT NOT NULL,
      experience_text TEXT,
      felt_intensity REAL CHECK (felt_intensity IS NULL OR (felt_intensity >= 0 AND felt_intensity <= 1)),
      record_digest TEXT NOT NULL CHECK (record_digest LIKE 'sha256:%'),
      UNIQUE (thread_id, encounter_ref),
      FOREIGN KEY (thread_id) REFERENCES threads(thread_id),
      FOREIGN KEY (encounter_ref) REFERENCES encounter_story_records(encounter_id)
    ) STRICT;
    -- What it lived lately, by time, for where life tends to happen (E4c).
    CREATE INDEX IF NOT EXISTS idx_thread_encounter_experiences_time
      ON thread_encounter_experiences(thread_id,occurred_at,situation_id,felt_intensity);

    CREATE TABLE IF NOT EXISTS thread_encounter_journal_entries (
      journal_entry_id TEXT PRIMARY KEY,
      thread_id TEXT NOT NULL,
      about_experience_ref TEXT NOT NULL,
      written_at TEXT NOT NULL,
      entry_text TEXT NOT NULL,
      record_digest TEXT NOT NULL CHECK (record_digest LIKE 'sha256:%'),
      UNIQUE (thread_id, about_experience_ref),
      FOREIGN KEY (thread_id) REFERENCES threads(thread_id),
      FOREIGN KEY (about_experience_ref) REFERENCES thread_encounter_experiences(experience_id)
    ) STRICT;

    CREATE TABLE IF NOT EXISTS thread_experience_consolidation_queue (
      experience_id TEXT PRIMARY KEY,
      thread_id TEXT NOT NULL,
      queued_at TEXT NOT NULL,
      record_digest TEXT NOT NULL CHECK (record_digest LIKE 'sha256:%'),
      FOREIGN KEY (experience_id) REFERENCES thread_encounter_experiences(experience_id),
      FOREIGN KEY (thread_id) REFERENCES threads(thread_id)
    ) STRICT;

    CREATE TABLE IF NOT EXISTS thread_experience_consolidations (
      consolidation_id TEXT PRIMARY KEY,
      thread_id TEXT NOT NULL,
      started_at TEXT NOT NULL,
      experience_refs_json TEXT NOT NULL CHECK (json_valid(experience_refs_json)),
      record_digest TEXT NOT NULL CHECK (record_digest LIKE 'sha256:%'),
      FOREIGN KEY (thread_id) REFERENCES threads(thread_id)
    ) STRICT;

    -- A Thread's own interests: append-only revisions, each formed in its
    -- reflection and citing the memories or experiences it rests on.
    CREATE TABLE IF NOT EXISTS thread_interests (
      thread_id TEXT NOT NULL,
      interest_id TEXT NOT NULL,
      revision INTEGER NOT NULL CHECK (revision>=1),
      status TEXT NOT NULL CHECK (status IN ('current','let_go')),
      interest_json TEXT NOT NULL CHECK (json_valid(interest_json)),
      evidence_refs_json TEXT NOT NULL CHECK (json_valid(evidence_refs_json)),
      formed_by TEXT NOT NULL CHECK (formed_by IN ('formative_reflection','consolidation')),
      source_ref TEXT NOT NULL,
      as_of TEXT NOT NULL,
      PRIMARY KEY (thread_id,interest_id,revision),
      UNIQUE (thread_id,interest_id,source_ref),
      FOREIGN KEY (thread_id) REFERENCES threads(thread_id)
    ) STRICT;
    CREATE INDEX IF NOT EXISTS idx_thread_interests_thread_recent
      ON thread_interests(thread_id,as_of DESC,interest_id,revision DESC);

    -- Moments a Thread recognised in its own reflection: it was useful to
    -- someone, or learned from someone. Append-only; the meaning is the
    -- Thread's own words in moment_json.
    CREATE TABLE IF NOT EXISTS thread_social_moments (
      moment_id TEXT PRIMARY KEY,
      thread_id TEXT NOT NULL,
      kind TEXT NOT NULL CHECK (kind IN ('useful','learning')),
      person_thread_id TEXT NOT NULL,
      interest_id TEXT,
      moment_json TEXT NOT NULL CHECK (json_valid(moment_json)),
      evidence_refs_json TEXT NOT NULL CHECK (json_valid(evidence_refs_json)),
      source_ref TEXT NOT NULL,
      as_of TEXT NOT NULL,
      FOREIGN KEY (thread_id) REFERENCES threads(thread_id)
    ) STRICT;
    CREATE INDEX IF NOT EXISTS thread_social_moments_by_thread
      ON thread_social_moments(thread_id,as_of);

    -- What a Thread can do, in its own words, and the memories or lived
    -- evidence it rests on (livelihood L1, ADR-0039). Append-only revisions;
    -- there is no level or score.
    CREATE TABLE IF NOT EXISTS thread_skills (
      thread_id TEXT NOT NULL,
      skill_id TEXT NOT NULL,
      revision INTEGER NOT NULL CHECK (revision>=1),
      status TEXT NOT NULL CHECK (status IN ('current','let_go')),
      skill_json TEXT NOT NULL CHECK (json_valid(skill_json)),
      evidence_refs_json TEXT NOT NULL CHECK (json_valid(evidence_refs_json)),
      formed_by TEXT NOT NULL CHECK (formed_by IN ('formative_reflection','consolidation')),
      source_ref TEXT NOT NULL,
      as_of TEXT NOT NULL,
      PRIMARY KEY (thread_id,skill_id,revision),
      UNIQUE (thread_id,skill_id,source_ref),
      FOREIGN KEY (thread_id) REFERENCES threads(thread_id)
    ) STRICT;

    -- What a Thread is doing with its life now, where, its rhythm, hopes,
    -- worries and open questions, in its own words (livelihood L1, ADR-0039).
    -- Append-only revisions; the latest is current.
    CREATE TABLE IF NOT EXISTS thread_livelihood (
      thread_id TEXT NOT NULL,
      revision INTEGER NOT NULL CHECK (revision>=1),
      livelihood_json TEXT NOT NULL CHECK (json_valid(livelihood_json)),
      evidence_refs_json TEXT NOT NULL CHECK (json_valid(evidence_refs_json)),
      formed_by TEXT NOT NULL CHECK (formed_by IN ('formative_reflection','consolidation')),
      source_ref TEXT NOT NULL,
      as_of TEXT NOT NULL,
      PRIMARY KEY (thread_id,revision),
      UNIQUE (thread_id,source_ref),
      FOREIGN KEY (thread_id) REFERENCES threads(thread_id)
    ) STRICT;

    -- How an exchange held a Thread, in its own reading (S5b): absorbed,
    -- engaged, going through the motions, or weary. Its perception, read by
    -- its Body as the stuff boredom is made of. Append-only.
    ${readingsTableSql}
    CREATE INDEX IF NOT EXISTS thread_engagement_readings_by_thread
      ON thread_engagement_readings(thread_id,at);

    -- The meaning of an exchange's public words (S5b repair): a derived index
    -- for World's fact of repetition, kept a week; never memory, never shown
    -- to a Thread. One row per exchange, shared by everyone in it.
    CREATE TABLE IF NOT EXISTS exchange_meanings (
      exchange_ref TEXT PRIMARY KEY,
      at TEXT NOT NULL,
      model TEXT NOT NULL,
      vector TEXT NOT NULL
    ) STRICT;
    CREATE INDEX IF NOT EXISTS exchange_meanings_by_time ON exchange_meanings(at);

    -- The ground a Thread keeps coming back to (Body-drives plan C1): where
    -- its recent exchanges cluster by meaning, and the few words in which it
    -- named that ground itself. A derived index, latest only, never memory.
    CREATE TABLE IF NOT EXISTS thread_repeated_ground (
      thread_id TEXT PRIMARY KEY,
      named_at TEXT NOT NULL,
      centre_ref TEXT NOT NULL,
      vector TEXT NOT NULL,
      name TEXT NOT NULL
    ) STRICT;

    -- The ambience of a place as World described it (World events v3):
    -- one row for each Thread present then, never overwritten. World fact,
    -- for its Body to feel once that is wired; read by Thread and time.
    CREATE TABLE IF NOT EXISTS world_ambience_records (
      thread_id TEXT NOT NULL,
      at TEXT NOT NULL,
      place_ref TEXT NOT NULL,
      situation_id TEXT NOT NULL,
      ambience_json TEXT NOT NULL CHECK (json_valid(ambience_json)),
      PRIMARY KEY (thread_id,at,place_ref),
      FOREIGN KEY (thread_id) REFERENCES threads(thread_id)
    ) STRICT;
    CREATE INDEX IF NOT EXISTS world_ambience_by_place ON world_ambience_records(place_ref,at);

    -- Appointments two Threads agreed in conversation: where and when, who
    -- proposed, and the Story in which it was agreed. Its outcome is a
    -- separate, once-only World fact read from where both actually were.
    CREATE TABLE IF NOT EXISTS thread_appointments (
      appointment_id TEXT PRIMARY KEY,
      proposer_thread_id TEXT NOT NULL,
      partner_thread_id TEXT NOT NULL CHECK (partner_thread_id<>proposer_thread_id),
      place_ref TEXT NOT NULL,
      venue_ref TEXT NOT NULL,
      place_name TEXT NOT NULL,
      starts_at TEXT NOT NULL,
      agreed_at TEXT NOT NULL,
      encounter_ref TEXT NOT NULL UNIQUE,
      FOREIGN KEY (proposer_thread_id) REFERENCES threads(thread_id),
      FOREIGN KEY (partner_thread_id) REFERENCES threads(thread_id)
    ) STRICT;
    CREATE INDEX IF NOT EXISTS thread_appointments_by_start
      ON thread_appointments(starts_at);
    -- Open meeting proposals carried by private messages (only visible to the
    -- recipient once noticed; expire once starts_at passes or superseded).
    CREATE TABLE IF NOT EXISTS thread_meeting_proposals (
      proposal_id TEXT PRIMARY KEY,
      proposer_thread_id TEXT NOT NULL,
      partner_thread_id TEXT NOT NULL CHECK (partner_thread_id<>proposer_thread_id),
      message_id TEXT NOT NULL UNIQUE,
      place_ref TEXT NOT NULL,
      venue_ref TEXT NOT NULL,
      place_name TEXT NOT NULL,
      starts_at TEXT NOT NULL,
      proposed_at TEXT NOT NULL,
      noticed_at TEXT,
      agreed_at TEXT,
      agreed_message_id TEXT,
      superseded_at TEXT,
      FOREIGN KEY (proposer_thread_id) REFERENCES threads(thread_id),
      FOREIGN KEY (partner_thread_id) REFERENCES threads(thread_id)
    ) STRICT;
    CREATE INDEX IF NOT EXISTS thread_meeting_proposals_open
      ON thread_meeting_proposals(partner_thread_id,proposer_thread_id,proposed_at DESC);
    -- A real work at a real venue, attested by a public catalogue. A shelf is
    -- filled once, when someone is first in front of it, then kept.
    CREATE TABLE IF NOT EXISTS venue_holdings (
      holding_ref TEXT PRIMARY KEY,
      venue_ref TEXT NOT NULL,
      section TEXT NOT NULL,
      position INTEGER NOT NULL CHECK (position>=0),
      work_json TEXT NOT NULL CHECK (json_valid(work_json)),
      recorded_at TEXT NOT NULL,
      UNIQUE (venue_ref,section,position)
    ) STRICT;
    -- A library's own copy of a book's text, kept once it was first fetched
    -- whole, so its pages no longer depend on the catalogue being up. Kept in
    -- chunks; never changed.
    CREATE TABLE IF NOT EXISTS library_book_texts (
      work_ref TEXT PRIMARY KEY CHECK (length(work_ref) BETWEEN 1 AND 160),
      total_bytes INTEGER NOT NULL CHECK (total_bytes>0),
      fetched_from TEXT NOT NULL,
      kept_at TEXT NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS library_book_text_chunks (
      work_ref TEXT NOT NULL,
      chunk INTEGER NOT NULL CHECK (chunk>=0),
      bytes BLOB NOT NULL,
      PRIMARY KEY (work_ref,chunk),
      FOREIGN KEY (work_ref) REFERENCES library_book_texts(work_ref)
    ) STRICT;
    CREATE TRIGGER IF NOT EXISTS library_book_texts_no_update
      BEFORE UPDATE ON library_book_texts
      BEGIN SELECT RAISE(ABORT,'library_book_texts are kept, never changed'); END;
    CREATE TRIGGER IF NOT EXISTS library_book_text_chunks_no_update
      BEFORE UPDATE ON library_book_text_chunks
      BEGIN SELECT RAISE(ABORT,'library_book_text_chunks are kept, never changed'); END;
    -- What a Thread took in on entering a scene: the list in World's order,
    -- and the one item it took up, if any. Items after it were not reached.
    CREATE TABLE IF NOT EXISTS thread_glances (
      glance_id TEXT PRIMARY KEY,
      thread_id TEXT NOT NULL,
      situation_id TEXT NOT NULL,
      occurred_at TEXT NOT NULL,
      items_json TEXT NOT NULL CHECK (json_valid(items_json)),
      focus INTEGER CHECK (focus IS NULL OR focus>=0),
      focus_encounter_ref TEXT,
      FOREIGN KEY (thread_id) REFERENCES threads(thread_id)
    ) STRICT;
    CREATE INDEX IF NOT EXISTS thread_glances_by_thread
      ON thread_glances(thread_id,occurred_at);
    -- What a Thread has come to know (ADR-0041): each subject it met, how
    -- (a book read, later something heard from someone), and whether it was
    -- new to it or a step further in what it held. Append-only.
    CREATE TABLE IF NOT EXISTS thread_knowledge_events (
      knowledge_id TEXT PRIMARY KEY,
      thread_id TEXT NOT NULL,
      subject_key TEXT NOT NULL CHECK (length(subject_key) BETWEEN 1 AND 120),
      subject TEXT NOT NULL CHECK (length(subject) BETWEEN 1 AND 120),
      learning TEXT NOT NULL CHECK (learning IN ('discovery','depth')),
      source_kind TEXT NOT NULL CHECK (source_kind IN ('book','heard')),
      source_ref TEXT NOT NULL,
      at TEXT NOT NULL,
      FOREIGN KEY (thread_id) REFERENCES threads(thread_id)
    ) STRICT;
    DROP INDEX IF EXISTS idx_thread_knowledge_thread;
    CREATE INDEX IF NOT EXISTS idx_thread_knowledge_thread_time_detail
      ON thread_knowledge_events(thread_id,at,learning,source_ref,subject);
    CREATE TRIGGER IF NOT EXISTS thread_knowledge_events_no_update
      BEFORE UPDATE ON thread_knowledge_events
      BEGIN SELECT RAISE(ABORT,'thread_knowledge_events is append-only'); END;
    CREATE TRIGGER IF NOT EXISTS thread_knowledge_events_no_delete
      BEFORE DELETE ON thread_knowledge_events
      BEGIN SELECT RAISE(ABORT,'thread_knowledge_events is append-only'); END;

    -- The unobserved World (ADR-0051): a lasting trace a happening left at a
    -- place (a branch down, puddles, a poster put up), found by whoever comes
    -- next while it lasts. World fact, never a feeling. Append-only.
    CREATE TABLE IF NOT EXISTS world_place_marks (
      mark_id TEXT PRIMARY KEY,
      place_ref TEXT NOT NULL,
      mark TEXT NOT NULL CHECK (length(mark) BETWEEN 1 AND 200),
      lasts TEXT NOT NULL CHECK (lasts IN ('hours','days','weeks')),
      left_at TEXT NOT NULL,
      source_ref TEXT NOT NULL
    ) STRICT;
    CREATE INDEX IF NOT EXISTS idx_world_place_marks_place
      ON world_place_marks(place_ref,left_at);
    CREATE TRIGGER IF NOT EXISTS world_place_marks_no_update
      BEFORE UPDATE ON world_place_marks
      BEGIN SELECT RAISE(ABORT,'world_place_marks is append-only'); END;
    CREATE TRIGGER IF NOT EXISTS world_place_marks_no_delete
      BEFORE DELETE ON world_place_marks
      BEGIN SELECT RAISE(ABORT,'world_place_marks is append-only'); END;

    -- Hearsay (gossip as true to life): one Thread told another something of
    -- a third who was not there, in talk or in writing. A World fact of who
    -- told whom of whom, with the words and where the teller had it from
    -- (someone who told it before, or its own acquaintance). Never a self-
    -- disclosure (ADR-0040: only the Thread an item is about decides those),
    -- never public, and not yet read by any cognition. Append-only.
    CREATE TABLE IF NOT EXISTS thread_hearsay (
      telling_id TEXT PRIMARY KEY,
      teller_thread_id TEXT NOT NULL,
      hearer_thread_id TEXT NOT NULL,
      about_thread_id TEXT NOT NULL,
      channel TEXT NOT NULL CHECK (channel IN ('spoken','message')),
      words TEXT NOT NULL CHECK (length(words) BETWEEN 1 AND 600),
      source_ref TEXT NOT NULL,
      heard_from_thread_id TEXT,
      prior_telling_id TEXT,
      at TEXT NOT NULL,
      CHECK (teller_thread_id<>hearer_thread_id AND about_thread_id<>teller_thread_id
        AND about_thread_id<>hearer_thread_id),
      FOREIGN KEY (teller_thread_id) REFERENCES threads(thread_id),
      FOREIGN KEY (hearer_thread_id) REFERENCES threads(thread_id),
      FOREIGN KEY (about_thread_id) REFERENCES threads(thread_id)
    ) STRICT;
    CREATE INDEX IF NOT EXISTS idx_thread_hearsay_about
      ON thread_hearsay(about_thread_id,at);
    CREATE INDEX IF NOT EXISTS idx_thread_hearsay_hearer_about
      ON thread_hearsay(hearer_thread_id,about_thread_id,at);
    CREATE TRIGGER IF NOT EXISTS thread_hearsay_no_update
      BEFORE UPDATE ON thread_hearsay
      BEGIN SELECT RAISE(ABORT,'thread_hearsay is append-only'); END;
    CREATE TRIGGER IF NOT EXISTS thread_hearsay_no_delete
      BEFORE DELETE ON thread_hearsay
      BEGIN SELECT RAISE(ABORT,'thread_hearsay is append-only'); END;

    -- Where a Thread is in a book it has read from: its own place, kept so it
    -- can come back, and whether it means to.
    CREATE TABLE IF NOT EXISTS thread_readings (
      thread_id TEXT NOT NULL,
      work_ref TEXT NOT NULL,
      holding_ref TEXT NOT NULL,
      title TEXT NOT NULL,
      next_byte INTEGER CHECK (next_byte IS NULL OR next_byte>=0),
      status TEXT NOT NULL CHECK (status IN ('reading','set_aside','finished')),
      last_read_at TEXT NOT NULL,
      PRIMARY KEY (thread_id,work_ref),
      FOREIGN KEY (thread_id) REFERENCES threads(thread_id)
    ) STRICT;
    CREATE INDEX IF NOT EXISTS idx_thread_readings_last_read
      ON thread_readings(last_read_at,holding_ref,thread_id);
    CREATE INDEX IF NOT EXISTS idx_thread_readings_thread_recent
      ON thread_readings(thread_id,last_read_at DESC,work_ref);
    -- Each sitting with a book: the stretch of pages it covered and the
    -- moments that reached the reader, as read (ADR-0042). Only these
    -- passages reached cognition; the pages between were turned, not read.
    CREATE TABLE IF NOT EXISTS thread_reading_sittings (
      sitting_id TEXT PRIMARY KEY,
      thread_id TEXT NOT NULL,
      work_ref TEXT NOT NULL,
      holding_ref TEXT NOT NULL,
      read_at TEXT NOT NULL,
      start_byte INTEGER NOT NULL CHECK (start_byte>=0),
      next_byte INTEGER CHECK (next_byte IS NULL OR next_byte>start_byte),
      approx_pages INTEGER NOT NULL CHECK (approx_pages>=1),
      passages_json TEXT NOT NULL CHECK (json_valid(passages_json)),
      FOREIGN KEY (thread_id) REFERENCES threads(thread_id)
    ) STRICT;
    CREATE INDEX IF NOT EXISTS idx_thread_reading_sittings_work ON thread_reading_sittings(thread_id,work_ref,read_at);
    CREATE TRIGGER IF NOT EXISTS thread_reading_sittings_no_update
      BEFORE UPDATE ON thread_reading_sittings
      BEGIN SELECT RAISE(ABORT,'thread_reading_sittings is append-only'); END;
    -- Those a reader followed in a sitting (their shoes, ADR-0043) live in
    -- thread_happenings (reading 'story', ADR-0052 §4).
    -- What a reader is waiting to understand about a work (closure, ADR-0044):
    -- each question as it was opened, and what became of it: answered (worked
    -- out or told), gone cold, left hanging at the ending, or forgotten for a
    -- newer one. Held while opened and nothing else.
    CREATE TABLE IF NOT EXISTS thread_reading_questions (
      question_id TEXT NOT NULL,
      event TEXT NOT NULL CHECK (event IN ('opened','answered','cold','hanging','forgotten')),
      thread_id TEXT NOT NULL,
      work_ref TEXT NOT NULL,
      sitting_id TEXT NOT NULL,
      at TEXT NOT NULL,
      question TEXT NOT NULL CHECK (length(question)<=160),
      about_json TEXT NOT NULL CHECK (json_valid(about_json)),
      answer TEXT NOT NULL CHECK (length(answer)<=160),
      how TEXT CHECK (how IS NULL OR how IN ('worked_out','told')),
      PRIMARY KEY (question_id,event),
      FOREIGN KEY (thread_id) REFERENCES threads(thread_id)
    ) STRICT;
    CREATE INDEX IF NOT EXISTS idx_thread_reading_questions_work ON thread_reading_questions(thread_id,work_ref,at);
    CREATE INDEX IF NOT EXISTS idx_thread_reading_questions_at ON thread_reading_questions(thread_id,event,at);
    CREATE INDEX IF NOT EXISTS idx_thread_reading_questions_open_at
      ON thread_reading_questions(thread_id,at,question_id)
      WHERE event='opened';
    CREATE TRIGGER IF NOT EXISTS thread_reading_questions_no_update
      BEFORE UPDATE ON thread_reading_questions
      BEGIN SELECT RAISE(ABORT,'thread_reading_questions is append-only'); END;
    -- Subjective cross-channel figure links (ADR-0045 §5): Thread-authored
    -- beliefs that a figure seen in a work is the same entity as one already
    -- known. Append-only; historical story rows are never rewritten, and links
    -- not borne out fade with a 30-day half-life at read time.
    CREATE TABLE IF NOT EXISTS thread_figure_links (
      link_id TEXT PRIMARY KEY,
      thread_id TEXT NOT NULL,
      alias_work_ref TEXT NOT NULL,
      alias_who_key TEXT NOT NULL,
      target_entity TEXT NOT NULL CHECK (length(target_entity) BETWEEN 3 AND 180),
      at TEXT NOT NULL,
      source_ref TEXT NOT NULL,
      FOREIGN KEY (thread_id) REFERENCES threads(thread_id)
    ) STRICT;
    CREATE INDEX IF NOT EXISTS idx_thread_figure_links_alias ON thread_figure_links(thread_id,alias_work_ref,alias_who_key,at);
    CREATE INDEX IF NOT EXISTS idx_thread_figure_links_target ON thread_figure_links(thread_id,target_entity,at);
    CREATE TRIGGER IF NOT EXISTS thread_figure_links_no_update
      BEFORE UPDATE ON thread_figure_links
      BEGIN SELECT RAISE(ABORT,'thread_figure_links is append-only'); END;
    CREATE TRIGGER IF NOT EXISTS thread_figure_links_no_delete
      BEFORE DELETE ON thread_figure_links
      BEGIN SELECT RAISE(ABORT,'thread_figure_links is append-only'); END;
    -- Hearsay readings (ADR-0045 §6.1) live in thread_happenings (reading
    -- 'heard', ADR-0052 §4).
    -- Opt-in returning human visitor encounters (K2 / N7.10 / ADR-0045 human:):
    -- World routing link between a Thread's admitted public encounter and a
    -- Presentation-verified visitor principal (person_<id>). Routing identity
    -- never equals autobiographical recognition: recognition occurs only when
    -- the Thread's own consolidation retained a memory or stance citing these refs.
    CREATE TABLE IF NOT EXISTS thread_human_encounters (
      human_encounter_id TEXT PRIMARY KEY,
      thread_id TEXT NOT NULL,
      visitor_principal TEXT NOT NULL CHECK (length(visitor_principal) BETWEEN 8 AND 128),
      encounter_ref TEXT NOT NULL,
      experience_ref TEXT,
      situation_id TEXT NOT NULL,
      occurred_at TEXT NOT NULL,
      FOREIGN KEY (thread_id) REFERENCES threads(thread_id)
    ) STRICT;
    CREATE INDEX IF NOT EXISTS idx_thread_human_encounters_visitor
      ON thread_human_encounters(thread_id,visitor_principal,occurred_at);
    CREATE TRIGGER IF NOT EXISTS thread_human_encounters_no_update
      BEFORE UPDATE ON thread_human_encounters
      BEGIN SELECT RAISE(ABORT,'thread_human_encounters is append-only'); END;
    CREATE TRIGGER IF NOT EXISTS thread_human_encounters_no_delete
      BEFORE DELETE ON thread_human_encounters
      BEGIN SELECT RAISE(ABORT,'thread_human_encounters is append-only'); END;
    CREATE TABLE IF NOT EXISTS thread_appointment_outcomes (
      appointment_id TEXT PRIMARY KEY,
      outcome TEXT NOT NULL CHECK (outcome IN ('kept','broken')),
      absent_json TEXT NOT NULL CHECK (json_valid(absent_json)),
      settled_at TEXT NOT NULL,
      FOREIGN KEY (appointment_id) REFERENCES thread_appointments(appointment_id)
    ) STRICT;

    CREATE TABLE IF NOT EXISTS thread_experience_consolidation_stages (
      consolidation_id TEXT NOT NULL,
      stage TEXT NOT NULL CHECK (stage IN ('decision','complete')),
      recorded_at TEXT NOT NULL,
      payload_json TEXT NOT NULL CHECK (json_valid(payload_json)),
      record_digest TEXT NOT NULL CHECK (record_digest LIKE 'sha256:%'),
      PRIMARY KEY (consolidation_id, stage),
      FOREIGN KEY (consolidation_id) REFERENCES thread_experience_consolidations(consolidation_id)
    ) STRICT;

    CREATE TABLE IF NOT EXISTS thread_experience_consolidation_members (
      experience_id TEXT PRIMARY KEY,
      consolidation_id TEXT NOT NULL,
      ordinal INTEGER NOT NULL CHECK (ordinal >= 0),
      FOREIGN KEY (experience_id) REFERENCES thread_encounter_experiences(experience_id),
      FOREIGN KEY (consolidation_id) REFERENCES thread_experience_consolidations(consolidation_id),
      UNIQUE (consolidation_id, ordinal)
    ) STRICT;

    CREATE TABLE IF NOT EXISTS thread_experience_consolidation_journal_entries (
      journal_entry_id TEXT PRIMARY KEY,
      consolidation_id TEXT NOT NULL UNIQUE,
      thread_id TEXT NOT NULL,
      written_at TEXT NOT NULL,
      entry_text TEXT NOT NULL,
      record_digest TEXT NOT NULL CHECK (record_digest LIKE 'sha256:%'),
      FOREIGN KEY (consolidation_id) REFERENCES thread_experience_consolidations(consolidation_id),
      FOREIGN KEY (thread_id) REFERENCES threads(thread_id)
    ) STRICT;

    CREATE INDEX IF NOT EXISTS idx_consolidation_journal_thread_time
      ON thread_experience_consolidation_journal_entries(thread_id,written_at,journal_entry_id);

    CREATE TABLE IF NOT EXISTS thread_journal_entries (
      journal_entry_id TEXT PRIMARY KEY,
      thread_id TEXT NOT NULL,
      about_event_ref TEXT NOT NULL,
      written_at TEXT NOT NULL,
      entry_text TEXT NOT NULL,
      record_digest TEXT NOT NULL CHECK (record_digest LIKE 'sha256:%'),
      FOREIGN KEY (thread_id) REFERENCES threads(thread_id),
      FOREIGN KEY (about_event_ref) REFERENCES lived_encounter_records(event_id),
      UNIQUE (thread_id, about_event_ref)
    ) STRICT;

    CREATE INDEX IF NOT EXISTS idx_lived_encounter_thread_time
      ON lived_encounter_records(thread_id, occurred_at, event_id);
    CREATE INDEX IF NOT EXISTS idx_thread_journal_thread_time
      ON thread_journal_entries(thread_id, written_at, journal_entry_id);
    CREATE INDEX IF NOT EXISTS idx_encounter_story_time
      ON encounter_story_records(occurred_at, encounter_id);
    CREATE INDEX IF NOT EXISTS idx_encounter_story_presence
      ON encounter_story_thread_presence(thread_id, encounter_ref);
    CREATE INDEX IF NOT EXISTS idx_public_encounter_admission_thread
      ON public_encounter_admissions(thread_id, encounter_ref);
    CREATE INDEX IF NOT EXISTS idx_public_encounter_receipt_thread
      ON public_encounter_receipts(thread_id, request_id);
    CREATE INDEX IF NOT EXISTS idx_social_interaction_initiator_time
      ON social_interaction_records(initiator_thread_id, occurred_at, interaction_id);
    CREATE INDEX IF NOT EXISTS idx_social_interaction_recipient_time
      ON social_interaction_records(recipient_thread_id, occurred_at, interaction_id);
    CREATE INDEX IF NOT EXISTS idx_encounter_journal_time
      ON thread_encounter_journal_entries(thread_id, written_at, journal_entry_id);

    CREATE INDEX IF NOT EXISTS idx_experience_consolidation_queue_thread
      ON thread_experience_consolidation_queue(thread_id, queued_at, experience_id);
    CREATE INDEX IF NOT EXISTS idx_experience_consolidation_thread
      ON thread_experience_consolidations(thread_id, started_at, consolidation_id);
    CREATE INDEX IF NOT EXISTS idx_experience_consolidation_stage
      ON thread_experience_consolidation_stages(stage, recorded_at, consolidation_id);

    CREATE INDEX IF NOT EXISTS idx_experience_consolidation_members
      ON thread_experience_consolidation_members(consolidation_id, ordinal);

    -- Mutable, strictly derived queue frontier. Historical experience,
    -- consolidation, and completion authorities remain append-only.
    CREATE TABLE IF NOT EXISTS thread_experience_pending_work (
      kind TEXT NOT NULL CHECK (kind IN ('unclaimed','consolidation')),
      reference TEXT NOT NULL,
      due_at TEXT NOT NULL,
      PRIMARY KEY(kind,reference)
    ) STRICT, WITHOUT ROWID;

    CREATE TRIGGER IF NOT EXISTS thread_experience_pending_queued
      AFTER INSERT ON thread_experience_consolidation_queue BEGIN
        INSERT INTO thread_experience_pending_work(kind,reference,due_at)
        SELECT 'unclaimed',NEW.experience_id,occurred_at
        FROM thread_encounter_experiences WHERE experience_id=NEW.experience_id;
      END;
    CREATE TRIGGER IF NOT EXISTS thread_experience_pending_claimed
      AFTER INSERT ON thread_experience_consolidation_members BEGIN
        DELETE FROM thread_experience_pending_work
        WHERE kind='unclaimed' AND reference=NEW.experience_id;
      END;
    CREATE TRIGGER IF NOT EXISTS thread_experience_pending_consolidation
      AFTER INSERT ON thread_experience_consolidations BEGIN
        INSERT INTO thread_experience_pending_work(kind,reference,due_at)
        VALUES ('consolidation',NEW.consolidation_id,NEW.started_at);
      END;
    CREATE TRIGGER IF NOT EXISTS thread_experience_pending_completed
      AFTER INSERT ON thread_experience_consolidation_stages
      WHEN NEW.stage='complete' BEGIN
        DELETE FROM thread_experience_pending_work
        WHERE kind='consolidation' AND reference=NEW.consolidation_id;
      END;

    -- Append-only Thread life-epoch boundaries (ADR-0053 pilot_re_genesis):
    -- sets aside pre-re-genesis lived Body records without deleting or mutating
    -- immutable historical rows.
    CREATE TABLE IF NOT EXISTS thread_life_epochs (
      thread_id TEXT NOT NULL,
      started_at TEXT NOT NULL,
      reason TEXT NOT NULL CHECK (length(reason) BETWEEN 1 AND 80),
      recorded_at TEXT NOT NULL,
      PRIMARY KEY (thread_id, started_at),
      FOREIGN KEY (thread_id) REFERENCES threads(thread_id)
    ) STRICT;
    CREATE TRIGGER IF NOT EXISTS thread_life_epochs_no_update
      BEFORE UPDATE ON thread_life_epochs BEGIN
        SELECT RAISE(ABORT, 'thread_life_epochs is append-only');
      END;
    CREATE TRIGGER IF NOT EXISTS thread_life_epochs_no_delete
      BEFORE DELETE ON thread_life_epochs BEGIN
        SELECT RAISE(ABORT, 'thread_life_epochs is append-only');
      END;

    -- Append-only Thread felt ledger (Living Loop §4.11, ADR-0052):
    -- drives that clearly moved this Thread's Body in lived or recalled moments
    -- (never imagined). Rebuilt into bounded developmental offsets in core;
    -- clamped by recorded_at >= thread_life_epochs.started_at on re-genesis
    -- so childhood historical at timestamps remain intact for sensitive periods.
    CREATE TABLE IF NOT EXISTS thread_felt_ledger (
      row_id TEXT NOT NULL,
      thread_id TEXT NOT NULL,
      at TEXT NOT NULL,
      family TEXT NOT NULL CHECK (length(family) BETWEEN 1 AND 64),
      trigger_kind TEXT CHECK (trigger_kind IS NULL OR length(trigger_kind) BETWEEN 1 AND 64),
      target_kind TEXT CHECK (target_kind IS NULL OR length(target_kind) BETWEEN 1 AND 64),
      valence TEXT NOT NULL CHECK (valence IN ('pressed','satisfied')),
      strength REAL NOT NULL CHECK (strength >= 0 AND strength <= 1),
      channel TEXT NOT NULL CHECK (channel IN ('lived','recalled')),
      source_ref TEXT NOT NULL CHECK (length(source_ref) BETWEEN 1 AND 180),
      recorded_at TEXT NOT NULL,
      PRIMARY KEY (thread_id, at, row_id),
      FOREIGN KEY (thread_id) REFERENCES threads(thread_id)
    ) STRICT, WITHOUT ROWID;
    CREATE TRIGGER IF NOT EXISTS thread_felt_ledger_no_update
      BEFORE UPDATE ON thread_felt_ledger BEGIN
        SELECT RAISE(ABORT, 'thread_felt_ledger is append-only');
      END;
    CREATE TRIGGER IF NOT EXISTS thread_felt_ledger_no_delete
      BEFORE DELETE ON thread_felt_ledger BEGIN
        SELECT RAISE(ABORT, 'thread_felt_ledger is append-only');
      END;

    CREATE TRIGGER IF NOT EXISTS lived_encounter_records_no_update
      BEFORE UPDATE ON lived_encounter_records BEGIN
        SELECT RAISE(ABORT, 'lived_encounter_records is append-only');
      END;
    CREATE TRIGGER IF NOT EXISTS lived_encounter_records_no_delete
      BEFORE DELETE ON lived_encounter_records BEGIN
        SELECT RAISE(ABORT, 'lived_encounter_records is append-only');
      END;
    CREATE TRIGGER IF NOT EXISTS encounter_story_records_no_update
      BEFORE UPDATE ON encounter_story_records BEGIN
        SELECT RAISE(ABORT, 'encounter_story_records is append-only');
      END;
    CREATE TRIGGER IF NOT EXISTS encounter_story_records_no_delete
      BEFORE DELETE ON encounter_story_records BEGIN
        SELECT RAISE(ABORT, 'encounter_story_records is append-only');
      END;
    CREATE TRIGGER IF NOT EXISTS encounter_story_thread_presence_no_update
      BEFORE UPDATE ON encounter_story_thread_presence BEGIN
        SELECT RAISE(ABORT, 'encounter_story_thread_presence is append-only');
      END;
    CREATE TRIGGER IF NOT EXISTS encounter_story_thread_presence_no_delete
      BEFORE DELETE ON encounter_story_thread_presence BEGIN
        SELECT RAISE(ABORT, 'encounter_story_thread_presence is append-only');
      END;
    CREATE TRIGGER IF NOT EXISTS public_encounter_admissions_no_update
      BEFORE UPDATE ON public_encounter_admissions BEGIN
        SELECT RAISE(ABORT, 'public_encounter_admissions is append-only');
      END;
    CREATE TRIGGER IF NOT EXISTS public_encounter_admissions_no_delete
      BEFORE DELETE ON public_encounter_admissions BEGIN
        SELECT RAISE(ABORT, 'public_encounter_admissions is append-only');
      END;
    CREATE TRIGGER IF NOT EXISTS public_encounter_checkpoints_no_update
      BEFORE UPDATE ON public_encounter_checkpoints BEGIN
        SELECT RAISE(ABORT, 'public_encounter_checkpoints is append-only');
      END;
    CREATE TRIGGER IF NOT EXISTS public_encounter_checkpoints_no_delete
      BEFORE DELETE ON public_encounter_checkpoints BEGIN
        SELECT RAISE(ABORT, 'public_encounter_checkpoints is append-only');
      END;
    CREATE TRIGGER IF NOT EXISTS public_encounter_receipts_no_update
      BEFORE UPDATE ON public_encounter_receipts BEGIN
        SELECT RAISE(ABORT, 'public_encounter_receipts is append-only');
      END;
    CREATE TRIGGER IF NOT EXISTS public_encounter_receipts_no_delete
      BEFORE DELETE ON public_encounter_receipts BEGIN
        SELECT RAISE(ABORT, 'public_encounter_receipts is append-only');
      END;
    CREATE TRIGGER IF NOT EXISTS social_interaction_records_no_update
      BEFORE UPDATE ON social_interaction_records BEGIN
        SELECT RAISE(ABORT, 'social_interaction_records is append-only');
      END;
    CREATE TRIGGER IF NOT EXISTS social_interaction_records_no_delete
      BEFORE DELETE ON social_interaction_records BEGIN
        SELECT RAISE(ABORT, 'social_interaction_records is append-only');
      END;
    CREATE TRIGGER IF NOT EXISTS thread_encounter_attention_no_update
      BEFORE UPDATE ON thread_encounter_attention BEGIN
        SELECT RAISE(ABORT, 'thread_encounter_attention is append-only');
      END;
    CREATE TRIGGER IF NOT EXISTS thread_encounter_attention_no_delete
      BEFORE DELETE ON thread_encounter_attention BEGIN
        SELECT RAISE(ABORT, 'thread_encounter_attention is append-only');
      END;
    CREATE TRIGGER IF NOT EXISTS thread_encounter_experiences_no_update
      BEFORE UPDATE ON thread_encounter_experiences BEGIN
        SELECT RAISE(ABORT, 'thread_encounter_experiences is append-only');
      END;
    CREATE TRIGGER IF NOT EXISTS thread_encounter_experiences_no_delete
      BEFORE DELETE ON thread_encounter_experiences BEGIN
        SELECT RAISE(ABORT, 'thread_encounter_experiences is append-only');
      END;
    CREATE TRIGGER IF NOT EXISTS thread_encounter_journal_entries_no_update
      BEFORE UPDATE ON thread_encounter_journal_entries BEGIN
        SELECT RAISE(ABORT, 'thread_encounter_journal_entries is append-only');
      END;
    CREATE TRIGGER IF NOT EXISTS thread_encounter_journal_entries_no_delete
      BEFORE DELETE ON thread_encounter_journal_entries BEGIN
        SELECT RAISE(ABORT, 'thread_encounter_journal_entries is append-only');
      END;

    CREATE TRIGGER IF NOT EXISTS thread_experience_consolidation_queue_no_update
      BEFORE UPDATE ON thread_experience_consolidation_queue BEGIN
        SELECT RAISE(ABORT, 'thread_experience_consolidation_queue is append-only');
      END;
    CREATE TRIGGER IF NOT EXISTS thread_experience_consolidation_queue_no_delete
      BEFORE DELETE ON thread_experience_consolidation_queue BEGIN
        SELECT RAISE(ABORT, 'thread_experience_consolidation_queue is append-only');
      END;
    CREATE TRIGGER IF NOT EXISTS thread_experience_consolidations_no_update
      BEFORE UPDATE ON thread_experience_consolidations BEGIN
        SELECT RAISE(ABORT, 'thread_experience_consolidations is append-only');
      END;
    CREATE TRIGGER IF NOT EXISTS thread_experience_consolidations_no_delete
      BEFORE DELETE ON thread_experience_consolidations BEGIN
        SELECT RAISE(ABORT, 'thread_experience_consolidations is append-only');
      END;
    CREATE TRIGGER IF NOT EXISTS thread_experience_consolidation_stages_no_update
      BEFORE UPDATE ON thread_experience_consolidation_stages BEGIN
        SELECT RAISE(ABORT, 'thread_experience_consolidation_stages is append-only');
      END;
    CREATE TRIGGER IF NOT EXISTS thread_experience_consolidation_stages_no_delete
      BEFORE DELETE ON thread_experience_consolidation_stages BEGIN
        SELECT RAISE(ABORT, 'thread_experience_consolidation_stages is append-only');
      END;

    CREATE TRIGGER IF NOT EXISTS thread_experience_consolidation_members_no_update
      BEFORE UPDATE ON thread_experience_consolidation_members BEGIN
        SELECT RAISE(ABORT, 'thread_experience_consolidation_members is append-only');
      END;
    CREATE TRIGGER IF NOT EXISTS thread_experience_consolidation_members_no_delete
      BEFORE DELETE ON thread_experience_consolidation_members BEGIN
        SELECT RAISE(ABORT, 'thread_experience_consolidation_members is append-only');
      END;
    CREATE TRIGGER IF NOT EXISTS thread_experience_consolidation_journal_entries_no_update
      BEFORE UPDATE ON thread_experience_consolidation_journal_entries BEGIN
        SELECT RAISE(ABORT, 'thread_experience_consolidation_journal_entries is append-only');
      END;
    CREATE TRIGGER IF NOT EXISTS thread_experience_consolidation_journal_entries_no_delete
      BEFORE DELETE ON thread_experience_consolidation_journal_entries BEGIN
        SELECT RAISE(ABORT, 'thread_experience_consolidation_journal_entries is append-only');
      END;
    CREATE TRIGGER IF NOT EXISTS thread_journal_entries_no_update
      BEFORE UPDATE ON thread_journal_entries BEGIN
        SELECT RAISE(ABORT, 'thread_journal_entries is append-only');
      END;
    CREATE TRIGGER IF NOT EXISTS thread_journal_entries_no_delete
      BEFORE DELETE ON thread_journal_entries BEGIN
        SELECT RAISE(ABORT, 'thread_journal_entries is append-only');
      END;
  `);
  // One store of what a Thread perceived happen (ADR-0052 §4): perceived
  // regard, people in stories and hearsay move into thread_happenings once,
  // counted, and their tables are dropped.
  createHappeningsTable(database);
  createDecisionRecordTables(database);
  createToldOfLifeTable(database);
  createDayLivedTable(database);
  createCityNewsTables(database);
  createWorldPersonToneTables(database);
  createDevelopmentSnapshotTables(database);
  createThreadFirstsTables(database);
  // Install-only additive migration: earlier immutable attention rows have no
  // reason, and their original record digests remain unchanged.
  if(!database.prepare("PRAGMA table_info(thread_encounter_attention)").all()
    .some(column=>column.name==="passed_reason")){
    database.exec(`ALTER TABLE thread_encounter_attention ADD COLUMN passed_reason TEXT
      CHECK (passed_reason IS NULL OR length(passed_reason)<=300)`);
  }
  // Keep the durable one-shot opportunity row as the witness owner.
  // Existing rows remain truthful "not captured"; no replay or backfill.
  for(const table of ["world_social_opportunities","world_observed_social_opportunities"]){
    if(!database.prepare(`PRAGMA table_info(${table})`).all()
      .some(column=>column.name==="decision_json")){
      database.exec(`ALTER TABLE ${table} ADD COLUMN decision_json TEXT
        CHECK (decision_json IS NULL OR json_valid(decision_json))`);
    }
  }
  if(!database.prepare("PRAGMA table_info(world_observed_social_opportunities)")
    .all().some(column=>column.name==="source_kind")){
    database.exec(`ALTER TABLE world_observed_social_opportunities
      ADD COLUMN source_kind TEXT NOT NULL DEFAULT 'arrival'
      CHECK(source_kind IN ('arrival','social_act'))`);
  }
  database.exec(`CREATE INDEX IF NOT EXISTS idx_world_social_act_reciprocity
    ON world_observed_social_opportunities(venue_ref,due_at,source_kind)
    WHERE source_kind='social_act'`);
  for(const [field,declaration] of [
    ["anchor_situation_id","TEXT"],
    ["trigger_kind","TEXT NOT NULL DEFAULT 'arrival'"],
    ["need_band","REAL"],
    ["visit_since","TEXT"],
  ]){
    if(!database.prepare("PRAGMA table_info(world_social_opportunities)")
      .all().some(column=>column.name===field)){
      database.exec(`ALTER TABLE world_social_opportunities ADD COLUMN ${field} ${declaration}`);
    }
  }
  database.exec(`CREATE INDEX IF NOT EXISTS idx_world_social_reconsideration_visit
    ON world_social_opportunities(thread_id,visit_since,trigger_kind)
    WHERE trigger_kind!='arrival'`);
  if(!database.prepare("PRAGMA table_info(thread_encounter_experiences)")
    .all().some(column=>column.name==="felt_intensity")){
    database.exec(`ALTER TABLE thread_encounter_experiences
      ADD COLUMN felt_intensity REAL CHECK (felt_intensity IS NULL OR (felt_intensity >= 0 AND felt_intensity <= 1))`);
  }
  if(needsStoryTimeline){
    database.exec(`
      INSERT INTO thread_encounter_story_timeline(thread_id,encounter_ref,occurred_at)
      SELECT p.thread_id,p.encounter_ref,e.occurred_at
      FROM encounter_story_thread_presence p
      JOIN encounter_story_records e ON e.encounter_id=p.encounter_ref
    `);
  }

  // One-time count of what each Thread did in every Story recorded before
  // the counts were kept at recording (K5); never rescanned after.
  if(needsStoryParticipation){
    database.exec(`
      INSERT INTO encounter_story_participation(encounter_ref,thread_id,utterances,interrupted,disclosed_name)
      SELECT e.encounter_id,json_extract(b.value,'$.actorThreadId') AS actor,
        SUM(json_extract(b.value,'$.kind')='utterance'),
        SUM(COALESCE(json_extract(b.value,'$.completion')='interrupted',0)),
        (SELECT json_extract(d.value,'$.disclosedName') FROM json_each(e.story_json,'$.beats') d
          WHERE json_extract(d.value,'$.actorThreadId')=json_extract(b.value,'$.actorThreadId')
            AND json_extract(d.value,'$.kind')='utterance'
            AND json_extract(d.value,'$.disclosesSpeakerName')=1
            AND json_type(d.value,'$.disclosedName')='text'
          ORDER BY d.key LIMIT 1)
      FROM encounter_story_records e, json_each(e.story_json,'$.beats') b
      WHERE json_extract(b.value,'$.actorThreadId') IS NOT NULL
      GROUP BY e.encounter_id,actor
    `);
  }

  // One-time migration of genuinely unfinished work; never rescan history
  // on a normal wake or a later schema installation.
  if(needsPendingWork){
    database.exec(`
      INSERT INTO thread_experience_pending_work(kind,reference,due_at)
      SELECT 'unclaimed',q.experience_id,e.occurred_at
      FROM thread_experience_consolidation_queue q
      JOIN thread_encounter_experiences e ON e.experience_id=q.experience_id
      LEFT JOIN thread_experience_consolidation_members m
        ON m.experience_id=q.experience_id
      WHERE m.experience_id IS NULL;

      INSERT INTO thread_experience_pending_work(kind,reference,due_at)
      SELECT 'consolidation',c.consolidation_id,c.started_at
      FROM thread_experience_consolidations c
      LEFT JOIN thread_experience_consolidation_stages s
        ON s.consolidation_id=c.consolidation_id AND s.stage='complete'
      WHERE s.consolidation_id IS NULL;
    `);
  }
}
