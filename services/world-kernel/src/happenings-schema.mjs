// Role in Fibre: The one store of what a Thread perceived happen (ADR-0052 §4):
// `thread_happenings`, append-only and Thread-private. Each row is one
// happening as the Thread read it: perceived regard in its reflection
// (reading 'regard'), people followed in a story (reading 'story'), something
// heard of someone (reading 'heard'), what happened in a meeting with a
// visitor or own hurts (reading 'live', ADR-0052 P5a / E2), and how a moment
// touched the Thread itself (reading 'moment', Dec 30 — isolated so moments
// never crowd `reading='live'` safety hurts or visitor happenings). Objective
// World facts (contacts, relational acts, teaching, appointments) stay where
// they are.
//
// Install-only migration (P4): the three per-reading tables it replaces are
// copied in row for row, the copies counted against the originals, and only
// then dropped. A mismatch fails loudly and drops nothing.
import { HAPPENINGS } from "#core/src/happening.mjs";
import { IntegrityError } from "./persistence-common.mjs";

const MOMENT_WORDS=Object.freeze(Object.keys(HAPPENINGS).filter((word)=>HAPPENINGS[word]?.self?.moment!==undefined));
for(const word of MOMENT_WORDS){
  if(!/^[a-z_]+$/u.test(word))throw new IntegrityError(`invalid moment happening word: ${word}`);
}
const MOMENT_WORDS_SQL=MOMENT_WORDS.map((word)=>`'${word}'`).join(",");

const HAPPENINGS_COLUMNS=[
  "happening_id","thread_id","reading","channel","at","party","subject","subject_name",
  "happened","by_ref","via_ref","appraisal","tone","account","wants","fears",
  "work_ref","who_key","disclosure_ref","source_ref","evidence_refs_json",
].join(",");

export const HAPPENINGS_TABLE_SQL=`
    CREATE TABLE IF NOT EXISTS thread_happenings (
      happening_id TEXT PRIMARY KEY,
      thread_id TEXT NOT NULL,
      reading TEXT NOT NULL CHECK (reading IN ('regard','story','heard','live','moment')),
      channel TEXT NOT NULL CHECK (channel IN ('met','messaged','witnessed','seen','watched','read','told_about','recalled')),
      at TEXT NOT NULL,
      party TEXT NOT NULL CHECK (length(party) BETWEEN 1 AND 180),
      subject TEXT NOT NULL CHECK (length(subject) BETWEEN 1 AND 200),
      subject_name TEXT CHECK (subject_name IS NULL OR length(subject_name) BETWEEN 1 AND 60),
      happened TEXT NOT NULL,
      by_ref TEXT,
      via_ref TEXT,
      appraisal TEXT,
      tone REAL CHECK (tone IS NULL OR tone BETWEEN -1 AND 1),
      account TEXT CHECK (account IS NULL OR length(account)<=300),
      wants TEXT CHECK (wants IS NULL OR length(wants)<=160),
      fears TEXT CHECK (fears IS NULL OR length(fears)<=160),
      work_ref TEXT,
      who_key TEXT,
      disclosure_ref TEXT,
      source_ref TEXT NOT NULL,
      evidence_refs_json TEXT NOT NULL CHECK (json_valid(evidence_refs_json)),
      FOREIGN KEY (thread_id) REFERENCES threads(thread_id)
    ) STRICT;
    CREATE INDEX IF NOT EXISTS idx_thread_happenings_reading_at
      ON thread_happenings(thread_id,reading,at DESC,happening_id);
    CREATE INDEX IF NOT EXISTS idx_thread_happenings_party_at
      ON thread_happenings(thread_id,reading,party,at DESC,happening_id);
    CREATE INDEX IF NOT EXISTS idx_thread_happenings_work_who
      ON thread_happenings(thread_id,work_ref,who_key,at)
      WHERE work_ref IS NOT NULL;
    CREATE TRIGGER IF NOT EXISTS thread_happenings_no_update
      BEFORE UPDATE ON thread_happenings
      BEGIN SELECT RAISE(ABORT,'thread_happenings is append-only'); END;
    CREATE TRIGGER IF NOT EXISTS thread_happenings_no_delete
      BEFORE DELETE ON thread_happenings
      BEGIN SELECT RAISE(ABORT,'thread_happenings is append-only'); END;`;

const tableExists=(database,name)=>database.prepare(
  "SELECT 1 AS present FROM sqlite_master WHERE type='table' AND name=?").get(name)!==undefined;
const count=(database,sql,...params)=>Number(database.prepare(sql).get(...params).n);
// A person, as the subject or doer of a happening: a human visitor by their
// principal, anyone else as a Thread.
const PERSON_REF=(column)=>`CASE WHEN ${column} LIKE 'person\\_%' ESCAPE '\\' THEN 'human:'||${column} ELSE 'thread:'||${column} END`;

// The readings each retired table held, and how its rows become happenings.
const LEGACY=Object.freeze([
  {table:"thread_perceived_regard",reading:"regard",idOf:"regard_id",copy:`
    INSERT INTO thread_happenings(happening_id,thread_id,reading,channel,at,party,subject,happened,by_ref,account,
      source_ref,evidence_refs_json)
    SELECT regard_id,thread_id,'regard','met',as_of,person_thread_id,
      CASE WHEN actor_thread_id=thread_id THEN ${PERSON_REF("person_thread_id")} ELSE 'self' END,act,
      CASE WHEN actor_thread_id=thread_id THEN 'self' ELSE ${PERSON_REF("person_thread_id")} END,account,source_ref,evidence_refs_json
    FROM thread_perceived_regard WHERE true ON CONFLICT(happening_id) DO NOTHING`},
  {table:"thread_story_people",reading:"story",idOf:"sitting_id||':'||who_key",copy:`
    INSERT INTO thread_happenings(happening_id,thread_id,reading,channel,at,party,subject,subject_name,happened,appraisal,
      wants,fears,work_ref,who_key,source_ref,evidence_refs_json)
    SELECT sitting_id||':'||who_key,thread_id,'story','read',read_at,'figure:'||work_ref||':'||who_key,'figure:'||work_ref||':'||who_key,
      who,happened,struck,wants,fears,work_ref,who_key,sitting_id,'[]'
    FROM thread_story_people WHERE true ON CONFLICT(happening_id) DO NOTHING`},
  {table:"thread_heard_encounters",reading:"heard",idOf:"heard_id",copy:`
    INSERT INTO thread_happenings(happening_id,thread_id,reading,channel,at,party,subject,happened,via_ref,tone,
      disclosure_ref,source_ref,evidence_refs_json)
    SELECT heard_id,thread_id,'heard','told_about',at,entity,entity,happened,'thread:'||teller_thread_id,tone,
      disclosure_ref,source_ref,'[]'
    FROM thread_heard_encounters WHERE true ON CONFLICT(happening_id) DO NOTHING`},
]);

// Install-only (P5a / Dec 30): a store made before the 'live' or 'moment'
// readings is rebuilt with every row kept and counted, migrating self-moment
// rows out of 'live' into 'moment' and narrowing idx_thread_happenings_work_who
// to WHERE work_ref IS NOT NULL (cutting non-story writes from 4 to 3).
function upgradeHappeningsTable(database){
  const sql=database.prepare(
    "SELECT sql FROM sqlite_master WHERE type='table' AND name='thread_happenings'").get()?.sql??"";
  if(sql==="")return;
  if(!sql.includes("'live'")||!sql.includes("'moment'")){
    const original=count(database,"SELECT COUNT(*) AS n FROM thread_happenings");
    const migratedReading=MOMENT_WORDS.length>0
      ?`CASE WHEN reading='live' AND subject='self' AND by_ref IS NULL AND happened IN (${MOMENT_WORDS_SQL}) THEN 'moment' ELSE reading END`
      :"reading";
    const selectColumns=HAPPENINGS_COLUMNS.replace(",reading,",`,${migratedReading},`);
    database.exec(`
      DROP TABLE IF EXISTS thread_happenings_kept;
      CREATE TABLE thread_happenings_kept AS SELECT * FROM thread_happenings;
      DROP TABLE thread_happenings;
      ${HAPPENINGS_TABLE_SQL}
      INSERT INTO thread_happenings(${HAPPENINGS_COLUMNS}) SELECT ${selectColumns} FROM thread_happenings_kept;`);
    const moved=count(database,"SELECT COUNT(*) AS n FROM thread_happenings");
    if(moved!==original)throw new IntegrityError(`thread_happenings: ${moved} of ${original} rows rebuilt; keeping thread_happenings_kept`);
    database.exec("DROP TABLE thread_happenings_kept");
    return;
  }
  const workWhoSql=database.prepare(
    "SELECT sql FROM sqlite_master WHERE type='index' AND name='idx_thread_happenings_work_who'").get()?.sql??"";
  if(workWhoSql!==""&&!/WHERE\s+work_ref\s+IS\s+NOT\s+NULL/iu.test(workWhoSql)){
    database.exec("DROP INDEX idx_thread_happenings_work_who");
  }
}

// Creates the one store, then moves each retired table into it: copied,
// counted, and dropped only when every row is there.
export function createHappeningsTable(database){
  upgradeHappeningsTable(database);
  database.exec(HAPPENINGS_TABLE_SQL);
  for(const legacy of LEGACY){
    if(!tableExists(database,legacy.table))continue;
    database.exec(legacy.copy);
    const original=count(database,`SELECT COUNT(*) AS n FROM "${legacy.table}"`);
    const moved=count(database,`SELECT COUNT(*) AS n FROM thread_happenings
      WHERE reading=? AND happening_id IN (SELECT ${legacy.idOf} FROM "${legacy.table}")`,legacy.reading);
    if(moved!==original){
      throw new IntegrityError(`${legacy.table}: ${moved} of ${original} rows reached thread_happenings; refusing to drop it`);
    }
    database.exec(`DROP TABLE "${legacy.table}"`);
  }
}
