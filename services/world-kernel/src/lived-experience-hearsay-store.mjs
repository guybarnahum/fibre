// Role in Fibre: Hearsay persistence for LivedExperienceStore: who told whom
// of whom, in talk or in writing, and where the teller had it from. World
// fact, append-only and idempotent; never public and not read by cognition
// (gossip, claude/gossip-dry-run.md). Also the people a Thread has shared a
// recorded Story with, the ones it may speak of by name.
import { assertId, assertIsoTimestamp, assertNonEmpty, canonicalJson, sha256 } from "./persistence-common.mjs";
import { threadLifeEpoch } from "./world-state-storage.mjs";

export const HEARSAY_CHANNELS = Object.freeze(["spoken", "message"]);
const WORDS_AT_MOST = 600;

const tellingFromRow = (row) => Object.freeze({
  tellingId: row.telling_id, tellerThreadId: row.teller_thread_id, hearerThreadId: row.hearer_thread_id,
  aboutThreadId: row.about_thread_id, channel: row.channel, words: row.words, sourceRef: row.source_ref,
  heardFromThreadId: row.heard_from_thread_id, priorTellingId: row.prior_telling_id, at: row.at,
});

function bounded(name, value, max) {
  if (!Number.isSafeInteger(value) || value < 1 || value > max) throw new TypeError(`${name} must be 1-${max}`);
  return value;
}

export function createHearsayStoreMethods(database) {
  return {
    // One telling. Where the teller had it from is World fact too: the latest
    // telling of the same person it heard before this one, if any.
    recordHearsay({ tellerThreadId, hearerThreadId, aboutThreadId, channel, words, sourceRef, at }) {
      assertId("hearsay teller", tellerThreadId);
      assertId("hearsay hearer", hearerThreadId);
      assertId("hearsay about", aboutThreadId);
      if (new Set([tellerThreadId, hearerThreadId, aboutThreadId]).size !== 3) {
        throw new TypeError("hearsay is one Thread telling another of a third");
      }
      if (!HEARSAY_CHANNELS.includes(channel)) throw new TypeError("hearsay is spoken or written");
      assertNonEmpty("hearsay words", words);
      assertNonEmpty("hearsay source", sourceRef);
      assertIsoTimestamp("hearsay at", at);
      const said = words.trim().slice(0, WORDS_AT_MOST);
      const prior = database.prepare(`SELECT telling_id,teller_thread_id FROM thread_hearsay
        WHERE hearer_thread_id=? AND about_thread_id=? AND at<?
        ORDER BY at DESC,telling_id DESC LIMIT 1`).get(tellerThreadId, aboutThreadId, at) ?? null;
      const tellingId = `hear_${sha256(canonicalJson([tellerThreadId, hearerThreadId, aboutThreadId, channel, sourceRef, at, said])).slice(0, 40)}`;
      database.prepare(`INSERT INTO thread_hearsay
        (telling_id,teller_thread_id,hearer_thread_id,about_thread_id,channel,words,source_ref,
         heard_from_thread_id,prior_telling_id,at)
        VALUES (?,?,?,?,?,?,?,?,?,?) ON CONFLICT(telling_id) DO NOTHING`).run(
        tellingId, tellerThreadId, hearerThreadId, aboutThreadId, channel, said, sourceRef,
        prior?.teller_thread_id ?? null, prior?.telling_id ?? null, at);
      return tellingFromRow(database.prepare("SELECT * FROM thread_hearsay WHERE telling_id=?").get(tellingId));
    },

    // What was told of one Thread, oldest first (observation; not shown to any Thread).
    listHearsayAbout(aboutThreadId, { since = null, until = null, limit = 100 } = {}) {
      assertId("hearsay about", aboutThreadId);
      if (since !== null) assertIsoTimestamp("hearsay since", since);
      if (until !== null) assertIsoTimestamp("hearsay until", until);
      return Object.freeze(database.prepare(`SELECT * FROM thread_hearsay WHERE about_thread_id=?
        AND (? IS NULL OR at>=?) AND (? IS NULL OR at<?) ORDER BY at,telling_id LIMIT ?`)
        .all(aboutThreadId, since, since, until, until, bounded("hearsay limit", limit, 500)).map(tellingFromRow));
    },

    // What one Thread has heard of others, newest first.
    listHearsayHeard(hearerThreadId, { aboutThreadId = null, until = null, limit = 50 } = {}) {
      assertId("hearsay hearer", hearerThreadId);
      if (aboutThreadId !== null) assertId("hearsay about", aboutThreadId);
      if (until !== null) assertIsoTimestamp("hearsay until", until);
      const epoch = threadLifeEpoch(database, hearerThreadId);
      if (epoch !== null && until !== null && epoch >= until) return Object.freeze([]);
      return Object.freeze(database.prepare(`SELECT * FROM thread_hearsay WHERE hearer_thread_id=? AND at>=?
        AND (? IS NULL OR about_thread_id=?) AND (? IS NULL OR at<?) ORDER BY at DESC,telling_id DESC LIMIT ?`)
        .all(hearerThreadId, epoch ?? "", aboutThreadId, aboutThreadId, until, until, bounded("hearsay limit", limit, 200)).map(tellingFromRow));
    },

    // The other Threads present in a recorded Story with this one, most lately first.
    listPeopleEncountered(threadId, { before, limit = 48 } = {}) {
      assertId("people encountered threadId", threadId);
      assertIsoTimestamp("people encountered before", before);
      const epoch = threadLifeEpoch(database, threadId);
      if (epoch !== null && epoch >= before) return Object.freeze([]);
      return Object.freeze(database.prepare(`SELECT other.thread_id AS thread_id,MAX(e.occurred_at) AS last_at
        FROM encounter_story_thread_presence self
        JOIN encounter_story_records e ON e.encounter_id=self.encounter_ref
        JOIN encounter_story_thread_presence other
          ON other.encounter_ref=self.encounter_ref AND other.thread_id<>self.thread_id
        WHERE self.thread_id=? AND e.occurred_at>=? AND e.occurred_at<?
        GROUP BY other.thread_id ORDER BY last_at DESC,other.thread_id LIMIT ?`)
        .all(threadId, epoch ?? "", before, bounded("people encountered limit", limit, 200)).map((row) => row.thread_id));
    },
  };
}
