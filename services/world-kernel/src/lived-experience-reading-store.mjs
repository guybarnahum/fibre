// Role in Fibre: Reading, cultural works, unified encounters, and appointments
// persistence for LivedExperienceStore. Owns venue holdings, kept book texts,
// reading sittings (ADR-0041/0042), story people & closure questions
// (ADR-0043/0044), figure links, hearsay & human encounters (ADR-0045),
// scene glances, and agreed appointments.
import { cleanCatalogueTitle } from "#core/src/catalogue-title.mjs";
import {
  assertId,
  assertIsoTimestamp,
  assertNonEmpty,
  assertPlainObject,
  canonicalJson,
  sha256,
} from "./persistence-common.mjs";
import { translateStorageError } from "./persistence-sqlite.mjs";
import { clampSinceToEpoch, threadLifeEpoch, worldTableExists } from "./world-state-storage.mjs";
import {
  recordAppointmentOutcomeActs,
  recordAppointmentRelationalActs,
} from "./relationship-doors.mjs";
import { recordHumanMeetingFirst } from "./thread-firsts-store.mjs";

const BOOK_CHUNK_BYTES=1_000_000;
const PASSAGE_TEXT_LIMIT=1_500;
const READING_CONTACTS_KEPT=24;
const storyWhoKey=(who)=>String(who).trim().replace(/\s+/gu," ").toLowerCase();

const cleanTitle=(raw)=>typeof raw==="string"?cleanCatalogueTitle(raw)??raw:raw;

function workFromJson(json){
  const work=JSON.parse(json);
  return Object.freeze(typeof work?.title==="string"?{...work,title:cleanTitle(work.title)}:work);
}

function readingFromRow(row){
  return Object.freeze({threadId:row.thread_id,workRef:row.work_ref,holdingRef:row.holding_ref,title:cleanTitle(row.title),
    nextByte:row.next_byte,status:row.status,lastReadAt:row.last_read_at});
}

function glanceFromRow(row){
  return Object.freeze({glanceId:row.glance_id,threadId:row.thread_id,situationId:row.situation_id,
    occurredAt:row.occurred_at,items:Object.freeze(JSON.parse(row.items_json)),focus:row.focus,
    focusEncounterRef:row.focus_encounter_ref});
}

function appointmentFromRow(row){
  return Object.freeze({
    appointmentId:row.appointment_id,proposerThreadId:row.proposer_thread_id,
    partnerThreadId:row.partner_thread_id,placeRef:row.place_ref,venueRef:row.venue_ref,
    placeName:row.place_name,
    startsAt:row.starts_at,agreedAt:row.agreed_at,encounterRef:row.encounter_ref,
    outcome:row.outcome??null,absent:row.absent_json?Object.freeze(JSON.parse(row.absent_json)):null,
    settledAt:row.settled_at??null,
  });
}

export function createReadingStoreMethods(database) {
  return {
  // An appointment agreed in a Story, once; agreeing opens the time door.
  // A shelf is filled once, from attested works, and then kept: a second
  // filling of the same section keeps the first.
  recordVenueHoldings({venueRef,section,works,at}){
    assertId("holdings venue",venueRef);
    assertNonEmpty("holdings section",section);
    assertIsoTimestamp("holdings recordedAt",at);
    if(!Array.isArray(works)||works.length<1||works.length>64)throw new TypeError("a shelf holds a bounded set of works");
    for(const work of works){
      if(typeof work?.source!=="string"||typeof work?.sourceId!=="string"||typeof work?.evidenceRef!=="string"){
        throw new TypeError("a holding must be a catalogue-attested work");
      }
    }
    database.transaction(()=>{
      if(database.prepare("SELECT 1 FROM venue_holdings WHERE venue_ref=? AND section=? LIMIT 1")
        .get(venueRef,section)!==undefined)return;
      const insert=database.prepare(`INSERT INTO venue_holdings(holding_ref,venue_ref,section,position,work_json,recorded_at)
        VALUES (?,?,?,?,?,?) ON CONFLICT DO NOTHING`);
      works.forEach((work,position)=>insert.run(
        `hld_${sha256(canonicalJson([venueRef,section,work.source,work.sourceId])).slice(0,40)}`,
        venueRef,section,position,canonicalJson(work),at));
    });
    return this.listVenueHoldings(venueRef,section);
  },

  listVenueHoldings(venueRef,section){
    assertId("holdings venue",venueRef);
    assertNonEmpty("holdings section",section);
    return Object.freeze(database.prepare(`SELECT * FROM venue_holdings
      WHERE venue_ref=? AND section=? ORDER BY position`).all(venueRef,section)
      .map(row=>Object.freeze({holdingRef:row.holding_ref,venueRef:row.venue_ref,section:row.section,
        position:row.position,work:workFromJson(row.work_json)})));
  },

  // Books others read here lately and put back: what is on the returns cart.
  listVenueReturns(venueRef,{since,exceptThreadId,limit=4}){
    assertId("returns venue",venueRef);
    assertIsoTimestamp("returns since",since);
    assertId("returns reader",exceptThreadId);
    if(!Number.isSafeInteger(limit)||limit<1||limit>8)throw new TypeError("a returns cart is short");
    return Object.freeze(database.prepare(`SELECT h.* FROM venue_holdings h
      WHERE h.venue_ref=? AND h.holding_ref IN (SELECT r.holding_ref FROM thread_readings r
        WHERE r.thread_id<>? AND r.last_read_at>=?)
      ORDER BY h.holding_ref LIMIT ?`).all(venueRef,exceptThreadId,since,limit)
      .map(row=>Object.freeze({holdingRef:row.holding_ref,venueRef:row.venue_ref,section:row.section,
        position:row.position,work:workFromJson(row.work_json)})));
  },

  // A library's own copy of a book (keptBookText): its length and a way to
  // read any part of it, or null when it has none yet.
  keepBookText({workRef,bytes,fetchedFrom,at}){
    assertNonEmpty("kept book",workRef);
    assertNonEmpty("kept book source",fetchedFrom);
    assertIsoTimestamp("kept book at",at);
    if(!(bytes instanceof Uint8Array)||bytes.length===0)throw new TypeError("a kept book has its text");
    database.transaction(()=>{
      if(database.prepare("SELECT 1 FROM library_book_texts WHERE work_ref=?").get(workRef)!==undefined)return;
      database.prepare(`INSERT INTO library_book_texts(work_ref,total_bytes,fetched_from,kept_at)
        VALUES (?,?,?,?)`).run(workRef,bytes.length,fetchedFrom,at);
      const insert=database.prepare("INSERT INTO library_book_text_chunks(work_ref,chunk,bytes) VALUES (?,?,?)");
      for(let chunk=0;chunk*BOOK_CHUNK_BYTES<bytes.length;chunk+=1)
        insert.run(workRef,chunk,bytes.subarray(chunk*BOOK_CHUNK_BYTES,(chunk+1)*BOOK_CHUNK_BYTES));
    });
    return this.keptBookText(workRef);
  },

  // Books on a library's shelves it has no copy of yet, the newest shelved
  // first (this week's display before older shelves), each work once; and how
  // many works it holds and keeps.
  listUnkeptBooks({limit=8}={}){
    if(!Number.isSafeInteger(limit)||limit<1||limit>32)throw new TypeError("unkept books must be bounded");
    const rows=database.prepare(`SELECT h.* FROM venue_holdings h
      WHERE NOT EXISTS (SELECT 1 FROM library_book_texts t
        WHERE t.work_ref=json_extract(h.work_json,'$.source')||':'||json_extract(h.work_json,'$.sourceId'))
      ORDER BY h.recorded_at DESC,h.holding_ref`).all();
    const seen=new Set(),books=[];
    for(const row of rows){
      const work=JSON.parse(row.work_json),workRef=`${work.source}:${work.sourceId}`;
      if(seen.has(workRef))continue;
      seen.add(workRef);
      books.push(Object.freeze({holdingRef:row.holding_ref,venueRef:row.venue_ref,section:row.section,
        position:row.position,work:Object.freeze(work)}));
      if(books.length===limit)break;
    }
    return Object.freeze(books);
  },

  libraryKeeping(){
    const works=database.prepare(`SELECT COUNT(DISTINCT json_extract(work_json,'$.source')||':'||json_extract(work_json,'$.sourceId')) AS n
      FROM venue_holdings`).get().n;
    const kept=database.prepare("SELECT COUNT(*) AS n FROM library_book_texts").get().n;
    return Object.freeze({works,kept});
  },

  keptBookText(workRef){
    assertNonEmpty("kept book",workRef);
    const row=database.prepare("SELECT total_bytes FROM library_book_texts WHERE work_ref=?").get(workRef);
    if(row===undefined)return null;
    const chunkAt=database.prepare("SELECT bytes FROM library_book_text_chunks WHERE work_ref=? AND chunk=?");
    const length=row.total_bytes;
    // A sitting reads several places in one stretch; the part in hand is kept.
    let held=null;
    const piece=(chunk)=>{
      if(held?.chunk!==chunk)held={chunk,bytes:new Uint8Array(chunkAt.get(workRef,chunk).bytes)};
      return held.bytes;
    };
    return Object.freeze({length,read:(from,want)=>{
      const start=Math.max(0,Math.min(from,length)),end=Math.min(length,start+Math.max(0,want));
      const out=new Uint8Array(end-start);
      for(let chunk=Math.floor(start/BOOK_CHUNK_BYTES);chunk*BOOK_CHUNK_BYTES<end;chunk+=1){
        const part=piece(chunk);
        const base=chunk*BOOK_CHUNK_BYTES,lo=Math.max(start,base),hi=Math.min(end,base+part.length);
        out.set(part.subarray(lo-base,hi-base),lo-start);
      }
      return out;
    }});
  },

  getVenueHolding(holdingRef){
    assertId("holding",holdingRef);
    const row=database.prepare("SELECT * FROM venue_holdings WHERE holding_ref=?").get(holdingRef);
    return row===undefined?null:Object.freeze({holdingRef:row.holding_ref,venueRef:row.venue_ref,
      section:row.section,position:row.position,work:workFromJson(row.work_json)});
  },

  getThreadReading(threadId,workRef){
    assertId("reading threadId",threadId);
    assertNonEmpty("reading work",workRef);
    const row=database.prepare("SELECT * FROM thread_readings WHERE thread_id=? AND work_ref=?")
      .get(threadId,workRef);
    if(row===undefined)return null;
    const epoch=threadLifeEpoch(database,threadId);
    if(epoch!==null&&row.last_read_at<epoch)return null;
    return readingFromRow(row);
  },

  recordThreadReading({threadId,workRef,holdingRef,title,nextByte,status,at}){
    assertId("reading threadId",threadId);
    assertNonEmpty("reading work",workRef);
    assertId("reading holding",holdingRef);
    assertNonEmpty("reading title",title);
    if(nextByte!==null&&(!Number.isSafeInteger(nextByte)||nextByte<0))throw new TypeError("a reading position is a byte offset");
    if(!["reading","set_aside","finished"].includes(status))throw new TypeError("reading status is invalid");
    assertIsoTimestamp("reading at",at);
    database.prepare(`INSERT INTO thread_readings(thread_id,work_ref,holding_ref,title,next_byte,status,last_read_at)
      VALUES (?,?,?,?,?,?,?) ON CONFLICT(thread_id,work_ref) DO UPDATE SET holding_ref=excluded.holding_ref,
      next_byte=excluded.next_byte,status=excluded.status,last_read_at=excluded.last_read_at`)
      .run(threadId,workRef,holdingRef,title.trim(),nextByte,status,at);
    return this.getThreadReading(threadId,workRef);
  },

  // One sitting with a book, as it was read: the stretch covered and the
  // passages that reached the reader. A retried reading keeps the first.
  recordReadingSitting({threadId,workRef,holdingRef,at,sittingSpan,passagesRead}){
    assertId("sitting threadId",threadId);
    assertNonEmpty("sitting work",workRef);
    assertId("sitting holding",holdingRef);
    assertIsoTimestamp("sitting at",at);
    const {startByte,nextByte,approxPages}=sittingSpan??{};
    if(!Number.isSafeInteger(startByte)||startByte<0)throw new TypeError("a sitting starts at a byte");
    if(nextByte!==null&&(!Number.isSafeInteger(nextByte)||nextByte<=startByte))throw new TypeError("a sitting moves on through the book");
    if(!Number.isSafeInteger(approxPages)||approxPages<1)throw new TypeError("a sitting covers pages");
    if(!Array.isArray(passagesRead)||passagesRead.length<1||passagesRead.length>4)throw new TypeError("a sitting dwells on a few passages");
    const passages=passagesRead.map(({position,startByte:from,endByte,digest,text})=>{
      if(typeof text!=="string"||!text||text.length>PASSAGE_TEXT_LIMIT)throw new TypeError("a passage is a page or so of text");
      if(!/^[0-9a-f]{64}$/u.test(digest))throw new TypeError("a passage is known by its digest");
      return {position,startByte:from,endByte,digest,text};
    });
    const sittingId=`sit_${sha256(canonicalJson({threadId,workRef,at,startByte})).slice(0,32)}`;
    database.prepare(`INSERT INTO thread_reading_sittings(sitting_id,thread_id,work_ref,holding_ref,read_at,
      start_byte,next_byte,approx_pages,passages_json) VALUES (?,?,?,?,?,?,?,?,?) ON CONFLICT(sitting_id) DO NOTHING`)
      .run(sittingId,threadId,workRef,holdingRef,at,startByte,nextByte,approxPages,JSON.stringify(passages));
    return sittingId;
  },

  // Time spent with a book, as the people machinery reads time with a person
  // (book life, Dec 8): each sitting before `before`, with how many passages
  // reached the reader; the latest, oldest first.
  readingContacts(threadId,workRef,{before}){
    assertId("reading contacts threadId",threadId);
    assertNonEmpty("reading contacts work",workRef);
    assertIsoTimestamp("reading contacts before",before);
    const epoch=threadLifeEpoch(database,threadId);
    if(epoch!==null&&epoch>=before)return Object.freeze([]);
    return Object.freeze(database.prepare(`SELECT read_at,json_array_length(passages_json) AS passages
      FROM thread_reading_sittings WHERE thread_id=? AND work_ref=? AND read_at>=? AND read_at<? ORDER BY read_at DESC LIMIT ?`)
      .all(threadId,workRef,epoch??"",before,READING_CONTACTS_KEPT).reverse()
      .map(row=>Object.freeze({at:row.read_at,passages:row.passages})));
  },

  // Those the reader followed in one sitting (their shoes, ADR-0043), as it
  // read them. The same name in the same work is the same person.
  recordStoryPeople({threadId,workRef,sittingId,at,people}){
    assertId("story people threadId",threadId);
    assertNonEmpty("story people work",workRef);
    assertNonEmpty("story people sitting",sittingId);
    assertIsoTimestamp("story people at",at);
    if(!Array.isArray(people)||people.length>3)throw new TypeError("a sitting follows at most three people");
    // Each one a happening in the one store (ADR-0052 §4), read of in this work.
    const insert=database.prepare(`INSERT INTO thread_happenings(happening_id,thread_id,reading,channel,at,party,subject,
      subject_name,happened,appraisal,wants,fears,work_ref,who_key,source_ref,evidence_refs_json)
      VALUES (?,?,'story','read',?,?,?,?,?,?,?,?,?,?,?,'[]') ON CONFLICT(happening_id) DO NOTHING`);
    for(const {who,wants,fears,happened,struck} of people){
      const whoKey=storyWhoKey(who),figure=`figure:${workRef}:${whoKey}`;
      if(who.trim().length<1||who.trim().length>60)throw new TypeError("a person in a story is named in 1-60 characters");
      if(!["admire","ordinary","dislike"].includes(struck))throw new TypeError("how their doings struck it is admire, ordinary or dislike");
      insert.run(`${sittingId}:${whoKey}`,threadId,at,figure,figure,who.trim(),happened,struck,wants,fears,workRef,whoKey,sittingId);
    }
  },

  // Each time someone in a story was read of before `before`, oldest first:
  // when, and how their doings struck the reader.
  storyAppearances(threadId,workRef,who,{before}){
    assertId("story appearances threadId",threadId);
    assertNonEmpty("story appearances work",workRef);
    assertIsoTimestamp("story appearances before",before);
    const epoch=threadLifeEpoch(database,threadId);
    if(epoch!==null&&epoch>=before)return Object.freeze([]);
    return Object.freeze(database.prepare(`SELECT at AS read_at,appraisal AS struck,happened FROM thread_happenings
      WHERE thread_id=? AND work_ref=? AND work_ref IS NOT NULL AND who_key=? AND at>=? AND at<? ORDER BY at DESC LIMIT ?`)
      .all(threadId,workRef,storyWhoKey(who),epoch??"",before,READING_CONTACTS_KEPT).reverse()
      .map(row=>Object.freeze({at:row.read_at,struck:row.struck,happened:row.happened})));
  },

  // Everyone it read of in stories between `since` and `until`, oldest
  // first; with `endangered`, only those it read of in danger then.
  storyPeopleRead(threadId,{since,until,endangered=false,limit=240}){
    assertId("story people threadId",threadId);
    assertIsoTimestamp("story people since",since);
    assertIsoTimestamp("story people until",until);
    if(!Number.isSafeInteger(limit)||limit<1||limit>480)throw new TypeError("story people must be bounded");
    const floor=clampSinceToEpoch(since,threadLifeEpoch(database,threadId));
    if(floor>=until)return Object.freeze([]);
    return Object.freeze(database.prepare(`SELECT work_ref,who_key,subject_name AS who,happened,appraisal AS struck,
        at AS read_at,source_ref AS sitting_id
      FROM thread_happenings AS seen WHERE thread_id=? AND reading='story' AND at>=? AND at<?
      ${endangered?`AND EXISTS (SELECT 1 FROM thread_happenings AS danger WHERE danger.thread_id=seen.thread_id
        AND danger.reading='story' AND danger.party=seen.party AND danger.happened='in_danger'
        AND danger.at>=? AND danger.at<?)`:""}
      ORDER BY at DESC LIMIT ?`)
      .all(threadId,floor,until,...(endangered?[floor,until]:[]),limit).reverse().map(row=>Object.freeze({workRef:row.work_ref,whoKey:row.who_key,
        who:row.who,happened:row.happened,struck:row.struck,at:row.read_at,sittingId:row.sitting_id})));
  },

  // What a sitting did to the questions a reader holds about a work (closure,
  // ADR-0044): those it opened, and those it answered, let go cold, left
  // hanging at the ending or forgot for a newer one.
  recordReadingQuestions({threadId,workRef,sittingId,at,opened=[],closed=[]}){
    assertId("questions threadId",threadId);
    assertNonEmpty("questions work",workRef);
    assertNonEmpty("questions sitting",sittingId);
    assertIsoTimestamp("questions at",at);
    if(!Array.isArray(opened)||opened.length>2||!Array.isArray(closed)||closed.length>6)throw new TypeError("a sitting settles few questions");
    const insert=database.prepare(`INSERT INTO thread_reading_questions(question_id,event,thread_id,work_ref,sitting_id,at,
      question,about_json,answer,how) VALUES (?,?,?,?,?,?,?,?,?,?) ON CONFLICT(question_id,event) DO NOTHING`);
    database.transaction(()=>{
      for(const {questionId,event,answer="",how=null} of closed){
        if(!["answered","cold","hanging","forgotten"].includes(event))throw new TypeError("a question is answered, goes cold, is left hanging or is forgotten");
        insert.run(questionId,event,threadId,workRef,sittingId,at,"","[]",String(answer).slice(0,160),event==="answered"?how:null);
      }
      opened.forEach(({question,about=[]},index)=>{
        const questionId=`q_${sha256(canonicalJson({threadId,workRef,sittingId,index})).slice(0,32)}`;
        insert.run(questionId,"opened",threadId,workRef,sittingId,at,String(question).trim().slice(0,160),
          JSON.stringify(about.slice(0,3).map(item=>String(item).slice(0,60))),"",null);
      });
    });
  },

  // The questions a reader still holds before `before`, oldest first: about
  // one work, or every work.
  heldQuestions(threadId,{workRef=null,before}){
    assertId("held questions threadId",threadId);
    assertIsoTimestamp("held questions before",before);
    const epoch=threadLifeEpoch(database,threadId);
    if(epoch!==null&&epoch>=before)return Object.freeze([]);
    return Object.freeze(database.prepare(`SELECT question_id,work_ref,question,about_json,at FROM thread_reading_questions AS q
      WHERE thread_id=? AND event='opened' AND at>=? AND at<? ${workRef===null?"":"AND work_ref=?"}
      AND NOT EXISTS (SELECT 1 FROM thread_reading_questions AS c WHERE c.question_id=q.question_id AND c.event<>'opened' AND c.at<?)
      ORDER BY at,question_id LIMIT 24`).all(threadId,epoch??"",before,...(workRef===null?[]:[workRef]),before)
      .map(row=>Object.freeze({questionId:row.question_id,workRef:row.work_ref,question:row.question,
        about:Object.freeze(JSON.parse(row.about_json)),openedAt:row.at})));
  },

  // Questions it found answered between `since` and `until`, oldest first.
  questionsAnswered(threadId,{since,until}){
    assertId("answered threadId",threadId);
    assertIsoTimestamp("answered since",since);
    assertIsoTimestamp("answered until",until);
    const floor=clampSinceToEpoch(since,threadLifeEpoch(database,threadId));
    if(floor>=until)return Object.freeze([]);
    return Object.freeze(database.prepare(`SELECT question_id,work_ref,at,how,sitting_id FROM thread_reading_questions
      WHERE thread_id=? AND event='answered' AND at>=? AND at<? ORDER BY at LIMIT 48`).all(threadId,floor,until)
      .map(row=>Object.freeze({questionId:row.question_id,workRef:row.work_ref,at:row.at,how:row.how,sittingId:row.sitting_id})));
  },

  // Thread-authored subjective belief that a figure in a work is an already
  // known entity (ADR-0045 §5). Append-only; fades at read time if unborne out.
  recordFigureLink({threadId,aliasWorkRef,aliasWho,targetEntity,at,sourceRef}){
    assertId("figure link threadId",threadId);
    assertNonEmpty("figure link aliasWorkRef",aliasWorkRef);
    assertNonEmpty("figure link aliasWho",aliasWho);
    assertNonEmpty("figure link targetEntity",targetEntity);
    assertIsoTimestamp("figure link at",at);
    assertNonEmpty("figure link sourceRef",sourceRef);
    const aliasWhoKey=storyWhoKey(aliasWho);
    const target=String(targetEntity).trim();
    const linkId=`flink_${sha256(canonicalJson({threadId,aliasWorkRef,aliasWhoKey,target,at,sourceRef})).slice(0,32)}`;
    database.prepare(`INSERT INTO thread_figure_links(link_id,thread_id,alias_work_ref,alias_who_key,target_entity,at,source_ref)
      VALUES (?,?,?,?,?,?,?) ON CONFLICT(link_id) DO NOTHING`)
      .run(linkId,threadId,aliasWorkRef,aliasWhoKey,target,at,sourceRef);
    return linkId;
  },

  // Latest subjective link(s) authored from a work figure before `before`.
  figureLinksFrom(threadId,workRef,who,{before,limit=16}){
    assertId("figure links threadId",threadId);
    assertNonEmpty("figure links work",workRef);
    assertIsoTimestamp("figure links before",before);
    if(!worldTableExists(database,"thread_figure_links"))return Object.freeze([]);
    const epoch=threadLifeEpoch(database,threadId);
    if(epoch!==null&&epoch>=before)return Object.freeze([]);
    return Object.freeze(database.prepare(`SELECT target_entity,MAX(at) AS confirmed_at
      FROM thread_figure_links WHERE thread_id=? AND alias_work_ref=? AND alias_who_key=? AND at>=? AND at<?
      GROUP BY target_entity ORDER BY confirmed_at DESC LIMIT ?`)
      .all(threadId,workRef,storyWhoKey(who),epoch??"",before,limit)
      .map(row=>Object.freeze({targetEntity:row.target_entity,confirmedAt:row.confirmed_at})));
  },

  // Aliases subjectively linked to `targetEntity` before `before`, with latest confirmation time.
  figureLinksTo(threadId,targetEntity,{before,limit=16}){
    assertId("figure links threadId",threadId);
    assertNonEmpty("figure links target",targetEntity);
    assertIsoTimestamp("figure links before",before);
    if(!worldTableExists(database,"thread_figure_links"))return Object.freeze([]);
    const epoch=threadLifeEpoch(database,threadId);
    if(epoch!==null&&epoch>=before)return Object.freeze([]);
    return Object.freeze(database.prepare(`SELECT alias_work_ref,alias_who_key,MAX(at) AS confirmed_at
      FROM thread_figure_links WHERE thread_id=? AND target_entity=? AND at>=? AND at<?
      GROUP BY alias_work_ref,alias_who_key ORDER BY confirmed_at DESC LIMIT ?`)
      .all(threadId,String(targetEntity).trim(),epoch??"",before,limit)
      .map(row=>Object.freeze({aliasWorkRef:row.alias_work_ref,aliasWhoKey:row.alias_who_key,confirmedAt:row.confirmed_at})));
  },

  // Best-known figures this Thread has read of before `before` (bounded to 6 for
  // subjective cross-work recognition, ADR-0045 §5; optionally excluding one work).
  knownFigures(threadId,{before,excludeWorkRef=null,limit=6}){
    assertId("known figures threadId",threadId);
    assertIsoTimestamp("known figures before",before);
    if(!Number.isSafeInteger(limit)||limit<1||limit>12)throw new TypeError("known figures must be bounded");
    const epoch=threadLifeEpoch(database,threadId);
    if(epoch!==null&&epoch>=before)return Object.freeze([]);
    return Object.freeze(database.prepare(`SELECT sp.work_ref,sp.who_key,MAX(sp.subject_name) AS who,
        COUNT(*) AS appearances,MAX(sp.at) AS last_at,COALESCE(tr.title,sp.work_ref) AS work_title
      FROM thread_happenings AS sp
      LEFT JOIN thread_readings AS tr ON tr.thread_id=sp.thread_id AND tr.work_ref=sp.work_ref
      WHERE sp.thread_id=? AND sp.reading='story' AND sp.at>=? AND sp.at<? ${excludeWorkRef===null?"":"AND sp.work_ref<>?"}
      GROUP BY sp.work_ref,sp.who_key
      ORDER BY appearances DESC,last_at DESC LIMIT ?`)
      .all(threadId,epoch??"",before,...(excludeWorkRef===null?[]:[excludeWorkRef]),limit)
      .map(row=>Object.freeze({entity:`figure:${row.work_ref}:${row.who_key}`,workRef:row.work_ref,
        whoKey:row.who_key,who:row.who,from:row.work_title,appearances:row.appearances,lastAt:row.last_at})));
  },

  // Listener's private reading of hearsay about another entity (ADR-0045 §2, §6.1).
  recordHeardEncounter({threadId,entity,tellerThreadId,disclosureRef=null,at,tone,happened="nothing_much",sourceRef}){
    assertId("heard threadId",threadId);
    assertNonEmpty("heard entity",entity);
    assertId("heard tellerThreadId",tellerThreadId);
    assertIsoTimestamp("heard at",at);
    assertNonEmpty("heard sourceRef",sourceRef);
    const clamped=Math.max(-1,Math.min(1,Number(tone)));
    if(!Number.isFinite(clamped))throw new TypeError("heard tone must be finite");
    const target=String(entity).trim();
    const heardId=`heard_${sha256(canonicalJson({threadId,target,tellerThreadId,at,sourceRef,happened})).slice(0,32)}`;
    if(target.length<3||target.length>180)throw new TypeError("heard entity must be 3-180 characters");
    // A happening heard of, in the one store (ADR-0052 §4), through its teller.
    database.prepare(`INSERT INTO thread_happenings(happening_id,thread_id,reading,channel,at,party,subject,happened,
      via_ref,tone,disclosure_ref,source_ref,evidence_refs_json)
      VALUES (?,?,'heard','told_about',?,?,?,?,?,?,?,?,'[]') ON CONFLICT(happening_id) DO NOTHING`)
      .run(heardId,threadId,at,target,target,String(happened||"nothing_much"),`thread:${tellerThreadId}`,clamped,disclosureRef??null,sourceRef);
    return heardId;
  },

  // Bounded hearsay readings for one entity or across all entities in a time window.
  heardEncounters(threadId,{entity=null,since=null,until,limit=48}){
    assertId("heard threadId",threadId);
    assertIsoTimestamp("heard until",until);
    if(since!==null)assertIsoTimestamp("heard since",since);
    if(!Number.isSafeInteger(limit)||limit<1||limit>120)throw new TypeError("heard encounters must be bounded");
    const floor=clampSinceToEpoch(since,threadLifeEpoch(database,threadId));
    if(floor!==null&&floor>=until)return Object.freeze([]);
    const clauses=["thread_id=?","reading='heard'","at<?"];
    const params=[threadId,until];
    if(entity!==null){clauses.push("party=?");params.push(String(entity).trim());}
    if(floor!==null){clauses.push("at>=?");params.push(floor);}
    return Object.freeze(database.prepare(`SELECT happening_id AS heard_id,party AS entity,substr(via_ref,8) AS teller_thread_id,
        disclosure_ref,at,tone,happened,source_ref
      FROM thread_happenings WHERE ${clauses.join(" AND ")} ORDER BY at DESC LIMIT ?`)
      .all(...params,limit).reverse()
      .map(row=>Object.freeze({heardId:row.heard_id,entity:row.entity,tellerThreadId:row.teller_thread_id,
        disclosureRef:row.disclosure_ref,at:row.at,tone:row.tone,happened:row.happened,sourceRef:row.source_ref})));
  },

  // World routing record of an accepted encounter with an opted-in returning
  // human visitor (K2 / N7.10 / ADR-0045 human:). Append-only.
  recordHumanEncounter({threadId,visitorPrincipal,encounterRef,experienceRef=null,situationId,occurredAt}){
    assertId("human encounter threadId",threadId);
    if(typeof visitorPrincipal!=="string"||!/^person_[A-Za-z0-9_-]{8,120}$/u.test(visitorPrincipal))
      throw new TypeError("visitorPrincipal must be a valid person_<id>");
    assertId("human encounter encounterRef",encounterRef);
    if(experienceRef!==null)assertId("human encounter experienceRef",experienceRef);
    assertId("human encounter situationId",situationId);
    assertIsoTimestamp("human encounter occurredAt",occurredAt);
    const humanEncounterId=`henc_${sha256(canonicalJson({threadId,visitorPrincipal,encounterRef,experienceRef,situationId,occurredAt})).slice(0,32)}`;
    database.prepare(`INSERT INTO thread_human_encounters
      (human_encounter_id,thread_id,visitor_principal,encounter_ref,experience_ref,situation_id,occurred_at)
      VALUES (?,?,?,?,?,?,?) ON CONFLICT(human_encounter_id) DO NOTHING`)
      .run(humanEncounterId,threadId,visitorPrincipal,encounterRef,experienceRef,situationId,occurredAt);
    recordHumanMeetingFirst(database,{threadId,visitorPrincipal,occurredAt,encounterRef});
    return humanEncounterId;
  },

  // Bounded encounters between this Thread and a returning human visitor, oldest first.
  listHumanEncounters(threadId,visitorPrincipal,{before=null,limit=24}={}){
    assertId("human encounters threadId",threadId);
    if(typeof visitorPrincipal!=="string"||!/^person_[A-Za-z0-9_-]{8,120}$/u.test(visitorPrincipal))
      throw new TypeError("visitorPrincipal must be a valid person_<id>");
    if(before!==null)assertIsoTimestamp("human encounters before",before);
    if(!Number.isSafeInteger(limit)||limit<1||limit>64)throw new TypeError("human encounters must be bounded");
    if(!worldTableExists(database,"thread_human_encounters"))return Object.freeze([]);
    const epoch=threadLifeEpoch(database,threadId);
    if(epoch!==null&&before!==null&&epoch>=before)return Object.freeze([]);
    return Object.freeze(database.prepare(`SELECT human_encounter_id,encounter_ref,experience_ref,situation_id,occurred_at
      FROM thread_human_encounters WHERE thread_id=? AND visitor_principal=? AND occurred_at>=? ${before===null?"":"AND occurred_at<?"}
      ORDER BY occurred_at DESC LIMIT ?`)
      .all(threadId,visitorPrincipal,epoch??"",...(before===null?[]:[before]),limit).reverse()
      .map(row=>Object.freeze({humanEncounterId:row.human_encounter_id,encounterRef:row.encounter_ref,
        experienceRef:row.experience_ref,situationId:row.situation_id,occurredAt:row.occurred_at})));
  },

  // Encounter and experience refs shared with a returning human visitor, for
  // Thread-owned memory lookup (N7.10: never fabricates memories).
  listHumanExperienceRefs(threadId,visitorPrincipal,{before=null,limit=64}={}){
    const rows=this.listHumanEncounters(threadId,visitorPrincipal,{before,limit:Math.min(64,limit)});
    const refs=[];
    for(const row of rows){
      refs.push(row.encounterRef);
      if(row.experienceRef)refs.push(row.experienceRef);
    }
    return Object.freeze([...new Set(refs)]);
  },

  // Map encounter refs back to their verified returning-visitor principal for
  // reflection/consolidation (K2 / G4.3) without reading outside the cluster.
  humanPrincipalsForEncounters(threadId,encounterRefs){
    assertId("human encounters threadId",threadId);
    const refs=[...new Set((encounterRefs??[]).filter((ref)=>typeof ref==="string"&&ref.trim()!==""))].slice(0,32);
    const map=new Map();
    if(refs.length===0||!worldTableExists(database,"thread_human_encounters"))return map;
    const placeholders=refs.map(()=>"?").join(",");
    const rows=database.prepare(`SELECT encounter_ref,visitor_principal FROM thread_human_encounters
      WHERE thread_id=? AND encounter_ref IN (${placeholders})`).all(threadId,...refs);
    for(const row of rows)map.set(row.encounter_ref,row.visitor_principal);
    return map;
  },

  listReadingSittings(threadId,workRef,{limit=12}={}){
    assertId("sittings threadId",threadId);
    assertNonEmpty("sittings work",workRef);
    if(!Number.isSafeInteger(limit)||limit<1||limit>48)throw new TypeError("sittings must be bounded");
    const floor=threadLifeEpoch(database,threadId)??"";
    return Object.freeze(database.prepare(`SELECT * FROM thread_reading_sittings WHERE thread_id=? AND work_ref=? AND read_at>=?
      ORDER BY read_at DESC LIMIT ?`).all(threadId,workRef,floor,limit).map(row=>Object.freeze({sittingId:row.sitting_id,
      readAt:row.read_at,sittingSpan:Object.freeze({startByte:row.start_byte,nextByte:row.next_byte,approxPages:row.approx_pages}),
      passagesRead:Object.freeze(JSON.parse(row.passages_json))})));
  },

  listThreadReadings(threadId,{limit=12}={}){
    assertId("readings threadId",threadId);
    if(!Number.isSafeInteger(limit)||limit<1||limit>48)throw new TypeError("readings must be bounded");
    const floor=threadLifeEpoch(database,threadId)??"";
    return Object.freeze(database.prepare(`SELECT * FROM thread_readings WHERE thread_id=? AND last_read_at>=?
      ORDER BY last_read_at DESC,work_ref LIMIT ?`).all(threadId,floor,limit).map(readingFromRow));
  },

  // One glance per entered scene; a retried arrival keeps the first.
  recordThreadGlance({threadId,situationId,occurredAt,items,focus,focusEncounterRef=null}){
    assertId("glance threadId",threadId);
    assertId("glance situationId",situationId);
    assertIsoTimestamp("glance occurredAt",occurredAt);
    if(!Array.isArray(items)||items.length<1||items.length>8)throw new TypeError("a glance is a short list");
    if(focus!==null&&(!Number.isSafeInteger(focus)||focus<0||focus>=items.length))throw new TypeError("a glance focus is one of its items");
    if(focusEncounterRef!==null)assertId("glance focus encounter",focusEncounterRef);
    const glanceId=`glance_${sha256(canonicalJson({threadId,situationId})).slice(0,40)}`;
    database.prepare(`INSERT INTO thread_glances(glance_id,thread_id,situation_id,occurred_at,items_json,focus,focus_encounter_ref)
      VALUES (?,?,?,?,?,?,?) ON CONFLICT DO NOTHING`)
      .run(glanceId,threadId,situationId,occurredAt,canonicalJson(items),focus,focusEncounterRef);
    return this.getThreadGlance(threadId,situationId);
  },

  getThreadGlance(threadId,situationId){
    assertId("glance threadId",threadId);
    assertId("glance situationId",situationId);
    const row=database.prepare("SELECT * FROM thread_glances WHERE thread_id=? AND situation_id=?")
      .get(threadId,situationId);
    if(row===undefined)return null;
    const epoch=threadLifeEpoch(database,threadId);
    if(epoch!==null&&row.occurred_at<epoch)return null;
    return glanceFromRow(row);
  },

  listThreadGlances(threadId,{limit=12}={}){
    assertId("glances threadId",threadId);
    if(!Number.isSafeInteger(limit)||limit<1||limit>48)throw new TypeError("glances must be bounded");
    const floor=threadLifeEpoch(database,threadId)??"";
    return Object.freeze(database.prepare(`SELECT * FROM thread_glances WHERE thread_id=? AND occurred_at>=?
      ORDER BY occurred_at DESC,glance_id LIMIT ?`).all(threadId,floor,limit).map(glanceFromRow));
  },

  recordAppointment({appointmentId,proposerThreadId,partnerThreadId,placeRef,venueRef,placeName,
    startsAt,agreedAt,encounterRef}){
    assertId("appointment id",appointmentId);
    assertId("appointment proposer",proposerThreadId);
    assertId("appointment partner",partnerThreadId);
    assertId("appointment place",placeRef);
    assertId("appointment venue",venueRef);
    assertNonEmpty("appointment place name",placeName);
    assertIsoTimestamp("appointment startsAt",startsAt);
    assertIsoTimestamp("appointment agreedAt",agreedAt);
    assertId("appointment encounter",encounterRef);
    if(Date.parse(startsAt)<=Date.parse(agreedAt))throw new TypeError("an appointment is for later");
    const appointment=Object.freeze({appointmentId,proposerThreadId,partnerThreadId,placeRef,
      venueRef,placeName:placeName.trim(),startsAt,agreedAt,encounterRef});
    return database.transaction(()=>{
      const inserted=database.prepare(`
        INSERT INTO thread_appointments(appointment_id,proposer_thread_id,partner_thread_id,
          place_ref,venue_ref,place_name,starts_at,agreed_at,encounter_ref)
        VALUES (?,?,?,?,?,?,?,?,?) ON CONFLICT DO NOTHING
      `).run(appointmentId,proposerThreadId,partnerThreadId,placeRef,venueRef,appointment.placeName,
        startsAt,agreedAt,encounterRef).changes===1;
      if(inserted)recordAppointmentRelationalActs(database,appointment);
      return Object.freeze({...appointment,inserted});
    });
  },

  // A Thread's appointments, newest first, each with its outcome once settled.
  listAppointments(threadId,{from=null,to=null,limit=12}={}){
    assertId("appointments threadId",threadId);
    if(from!==null)assertIsoTimestamp("appointments from",from);
    if(to!==null)assertIsoTimestamp("appointments to",to);
    if(!Number.isSafeInteger(limit)||limit<1||limit>48)throw new TypeError("appointments must be bounded");
    const floor=threadLifeEpoch(database,threadId)??"";
    return database.prepare(`
      SELECT a.*,o.outcome,o.absent_json,o.settled_at FROM thread_appointments a
      LEFT JOIN thread_appointment_outcomes o ON o.appointment_id=a.appointment_id
      WHERE (a.proposer_thread_id=? OR a.partner_thread_id=?) AND a.agreed_at>=?
        AND (? IS NULL OR a.starts_at>=?) AND (? IS NULL OR a.starts_at<=?)
      ORDER BY a.starts_at DESC,a.appointment_id LIMIT ?
    `).all(threadId,threadId,floor,from,from,to,to,limit).map(appointmentFromRow);
  },

  listDueAppointments({before,limit=4}){
    assertIsoTimestamp("due appointments before",before);
    return database.prepare(`
      SELECT a.*,NULL AS outcome,NULL AS absent_json,NULL AS settled_at FROM thread_appointments a
      WHERE a.starts_at<=? AND NOT EXISTS (
        SELECT 1 FROM thread_appointment_outcomes o WHERE o.appointment_id=a.appointment_id)
      ORDER BY a.starts_at,a.appointment_id LIMIT ?
    `).all(before,limit).map(appointmentFromRow);
  },

  nextUnsettledAppointmentStart(){
    return database.prepare(`
      SELECT MIN(a.starts_at) AS at FROM thread_appointments a WHERE NOT EXISTS (
        SELECT 1 FROM thread_appointment_outcomes o WHERE o.appointment_id=a.appointment_id)
    `).get().at??null;
  },

  // Whether each came, once: the outcome and its time-door acts together.
  settleAppointment({appointmentId,absent,settledAt}){
    assertId("appointment id",appointmentId);
    assertIsoTimestamp("appointment settledAt",settledAt);
    return database.transaction(()=>{
      const row=database.prepare(
        "SELECT * FROM thread_appointments WHERE appointment_id=?").get(appointmentId);
      if(row===undefined)throw new TypeError("appointment was not found");
      const appointment=appointmentFromRow(row);
      const parties=[appointment.proposerThreadId,appointment.partnerThreadId];
      if(!Array.isArray(absent)||absent.some(id=>!parties.includes(id)))
        throw new TypeError("only a party to an appointment can be absent from it");
      const outcome=absent.length===0?"kept":"broken";
      const inserted=database.prepare(`
        INSERT INTO thread_appointment_outcomes(appointment_id,outcome,absent_json,settled_at)
        VALUES (?,?,?,?) ON CONFLICT DO NOTHING
      `).run(appointmentId,outcome,canonicalJson([...new Set(absent)].sort()),settledAt).changes===1;
      if(inserted)recordAppointmentOutcomeActs(database,{appointment,absent,at:settledAt});
      return Object.freeze({appointmentId,outcome,inserted});
    });
  },

  recordMeetingProposal({proposalId,proposerThreadId,partnerThreadId,messageId,
    placeRef,venueRef,placeName,startsAt,proposedAt}){
    assertId("meeting proposal id",proposalId);
    assertId("meeting proposal proposer",proposerThreadId);
    assertId("meeting proposal partner",partnerThreadId);
    assertId("meeting proposal messageId",messageId);
    assertId("meeting proposal place",placeRef);
    assertId("meeting proposal venue",venueRef);
    assertNonEmpty("meeting proposal placeName",placeName);
    assertIsoTimestamp("meeting proposal startsAt",startsAt);
    assertIsoTimestamp("meeting proposal proposedAt",proposedAt);
    if(Date.parse(startsAt)<=Date.parse(proposedAt))throw new TypeError("a meeting proposal is for later");
    const proposal=Object.freeze({proposalId,proposerThreadId,partnerThreadId,messageId,
      placeRef,venueRef,placeName:placeName.trim(),startsAt,proposedAt});
    const inserted=database.prepare(`
      INSERT INTO thread_meeting_proposals(proposal_id,proposer_thread_id,partner_thread_id,
        message_id,place_ref,venue_ref,place_name,starts_at,proposed_at)
      VALUES (?,?,?,?,?,?,?,?,?) ON CONFLICT DO NOTHING
    `).run(proposalId,proposerThreadId,partnerThreadId,messageId,placeRef,venueRef,
      proposal.placeName,startsAt,proposedAt).changes===1;
    return Object.freeze({...proposal,inserted});
  },

  markMeetingProposalNoticed({messageId,noticedAt}){
    assertId("meeting proposal messageId",messageId);
    assertIsoTimestamp("meeting proposal noticedAt",noticedAt);
    return database.transaction(()=>{
      const updated=database.prepare(`
        UPDATE thread_meeting_proposals SET noticed_at=?
        WHERE message_id=? AND noticed_at IS NULL AND agreed_at IS NULL AND superseded_at IS NULL
      `).run(noticedAt,messageId).changes===1;
      if(!updated)return Object.freeze({messageId,updated:false,proposal:null});
      const row=database.prepare(`
        SELECT proposal_id,proposer_thread_id,partner_thread_id,message_id,
          place_ref,venue_ref,place_name,starts_at,proposed_at,noticed_at
        FROM thread_meeting_proposals WHERE message_id=?
      `).get(messageId);
      const proposal=row?Object.freeze({
        proposalId:row.proposal_id,proposerThreadId:row.proposer_thread_id,
        partnerThreadId:row.partner_thread_id,messageId:row.message_id,
        placeRef:row.place_ref,venueRef:row.venue_ref,placeName:row.place_name,
        startsAt:row.starts_at,proposedAt:row.proposed_at,noticedAt:row.noticed_at,
      }):null;
      return Object.freeze({messageId,updated:true,proposal});
    });
  },

  listNoticedOpenProposalsFrom({partnerThreadId,proposerThreadId,at,limit=1}){
    assertId("meeting proposal partner",partnerThreadId);
    assertId("meeting proposal proposer",proposerThreadId);
    assertIsoTimestamp("meeting proposal at",at);
    if(!Number.isSafeInteger(limit)||limit<1||limit>12)throw new TypeError("meeting proposals limit must be 1-12");
    const floor=threadLifeEpoch(database,partnerThreadId)??"";
    return Object.freeze(database.prepare(`
      SELECT proposal_id,proposer_thread_id,partner_thread_id,message_id,
        place_ref,venue_ref,place_name,starts_at,proposed_at,noticed_at
      FROM thread_meeting_proposals
      WHERE partner_thread_id=? AND proposer_thread_id=?
        AND proposed_at>=? AND noticed_at IS NOT NULL
        AND agreed_at IS NULL AND superseded_at IS NULL AND starts_at>?
      ORDER BY proposed_at DESC,proposal_id DESC LIMIT ?
    `).all(partnerThreadId,proposerThreadId,floor,at,limit).map((row)=>Object.freeze({
      proposalId:row.proposal_id,proposerThreadId:row.proposer_thread_id,
      partnerThreadId:row.partner_thread_id,messageId:row.message_id,
      placeRef:row.place_ref,venueRef:row.venue_ref,placeName:row.place_name,
      startsAt:row.starts_at,proposedAt:row.proposed_at,noticedAt:row.noticed_at,
    })));
  },

  // True when any unexpired open or noticed meeting proposal exists between
  // two Threads in either direction.
  hasOpenProposalBetween({threadId,otherThreadId,at}){
    assertId("meeting proposal threadId",threadId);
    assertId("meeting proposal otherThreadId",otherThreadId);
    assertIsoTimestamp("meeting proposal at",at);
    const floorA=threadLifeEpoch(database,threadId)??"";
    const floorB=threadLifeEpoch(database,otherThreadId)??"";
    const floor=floorA>=floorB?floorA:floorB;
    return database.prepare(`
      SELECT 1 FROM thread_meeting_proposals
      WHERE ((proposer_thread_id=? AND partner_thread_id=?)
          OR (proposer_thread_id=? AND partner_thread_id=?))
        AND proposed_at>=? AND agreed_at IS NULL AND superseded_at IS NULL AND starts_at>?
      LIMIT 1
    `).get(threadId,otherThreadId,otherThreadId,threadId,floor,at)!==undefined;
  },

  agreeMeetingProposal({proposalId,agreedAt,agreedMessageId}){
    assertId("meeting proposal id",proposalId);
    assertIsoTimestamp("meeting proposal agreedAt",agreedAt);
    assertId("meeting proposal agreedMessageId",agreedMessageId);
    const updated=database.prepare(`
      UPDATE thread_meeting_proposals SET agreed_at=?,agreed_message_id=?
      WHERE proposal_id=? AND noticed_at IS NOT NULL AND agreed_at IS NULL AND superseded_at IS NULL
    `).run(agreedAt,agreedMessageId,proposalId).changes===1;
    return Object.freeze({proposalId,updated});
  },

  supersedeMeetingProposals({proposerThreadId,partnerThreadId,supersededAt}){
    assertId("meeting proposal proposer",proposerThreadId);
    assertId("meeting proposal partner",partnerThreadId);
    assertIsoTimestamp("meeting proposal supersededAt",supersededAt);
    const superseded=database.prepare(`
      UPDATE thread_meeting_proposals SET superseded_at=?
      WHERE ((proposer_thread_id=? AND partner_thread_id=?)
          OR (proposer_thread_id=? AND partner_thread_id=?))
        AND agreed_at IS NULL AND superseded_at IS NULL
    `).run(supersededAt,proposerThreadId,partnerThreadId,partnerThreadId,proposerThreadId).changes;
    return Object.freeze({superseded});
  }

  };
}
