import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

import { openWorldStore } from "../src/persistence.mjs";
import { openLivedNowStore } from "../src/lived-now-store.mjs";
import { openLivedExperienceStore } from "../src/lived-experience-store.mjs";
import { openSituatedLifeStore } from "../src/situated-life-store.mjs";
import { openContactStore } from "../src/contact-store.mjs";
import { openSemanticStateStore } from "../src/semantic-state-store.mjs";
import { openAutobiographicalMemoryStore } from "../src/autobiographical-memory-store.mjs";
import { createContactTables } from "../src/contact-schema.mjs";
import { createEncounterVisualization } from "../src/lived-encounter-visualization.mjs";
import { maybeOpenBodyLedContact } from "../src/body-contact-opening.mjs";
import { createThreadContactProcess } from "../src/thread-contact-process.mjs";
import { canonicalJson, sha256 } from "../src/persistence-common.mjs";
import { installedWorldStateStorage } from "./support/world-state-storage-fixture.mjs";
import { SYNTHETIC_THREAD_ROSTER } from "../../../tools/test-infra/synthetic-threads.mjs";

const SEED = JSON.parse(readFileSync(
  new URL("../../../fixtures/threads/mina.thread.json", import.meta.url), "utf8",
));
const A = SYNTHETIC_THREAD_ROSTER[0].threadId;
const B = SYNTHETIC_THREAD_ROSTER[1].threadId;
const C = SYNTHETIC_THREAD_ROSTER[2].threadId;
const D = SYNTHETIC_THREAD_ROSTER[3].threadId;

function setupFixture() {
  const dir = mkdtempSync(join(tmpdir(), "fibre-body-contact-opening-"));
  const sqlitePath = join(dir, "world.sqlite");
  const storage = installedWorldStateStorage(sqlitePath);
  const world = openWorldStore(storage);
  const lived = openLivedNowStore(storage);
  const experience = openLivedExperienceStore(storage);
  const situated = openSituatedLifeStore(storage);
  const contact = openContactStore(storage);
  const semantic = openSemanticStateStore(storage);
  const memory = openAutobiographicalMemoryStore(storage);
  const db = new DatabaseSync(sqlitePath);

  const admitThread = (idx) => {
    const info = SYNTHETIC_THREAD_ROSTER[idx];
    const t = structuredClone(SEED);
    t.threadId = info.threadId;
    t.identity.name = info.name;
    t.provenance.lastEventId = `evt_create_${info.threadId}`;
    t.genome = {
      ...(t.genome ?? {}),
      urgeProjection: [
        { family: "social_contact", orientation: "familiar_person", threshold: 0.15, gain: 1.2 },
        { family: "attachment_proximity", orientation: "warmth", persistence: 0 },
      ],
    };
    world.seedThread(t);
    return world.getThread(t.threadId);
  };

  const threads = [admitThread(0), admitThread(1), admitThread(2), admitThread(3)];
  const homeA = lived.admitPublicPlace({
    venueIdentity: "fixture:home-a",
    displayName: "Home A",
    streetAddress: "Street A",
    locality: "Addis Ababa",
    country: "Ethiopia",
    countryCode: "ET",
    lat: 9.01,
    long: 38.74,
    timeZone: "Africa/Addis_Ababa",
    evidenceRef: "https://example.org/home-a",
    affordances: ["Rest"],
  });
  const homeB = lived.admitPublicPlace({
    venueIdentity: "fixture:home-b",
    displayName: "Home B",
    streetAddress: "Street B",
    locality: "Addis Ababa",
    country: "Ethiopia",
    countryCode: "ET",
    lat: 9.02,
    long: 38.74,
    timeZone: "Africa/Addis_Ababa",
    evidenceRef: "https://example.org/home-b",
    affordances: ["Rest"],
  });
  const cafe = lived.admitPublicPlace({
    venueIdentity: "fixture:body-open-cafe",
    displayName: "Corner Cafe",
    streetAddress: "Main St",
    locality: "Addis Ababa",
    country: "Ethiopia",
    countryCode: "ET",
    lat: 9.03,
    long: 38.75,
    timeZone: "Africa/Addis_Ababa",
    evidenceRef: "https://example.org/cafe",
    affordances: ["Coffee"],
  });
  lived.learnPublicPlace(A, cafe.ref);

  const linkRelation = (fromId, toId) => {
    const sourceEvent = world.listEvents(fromId)[0].eventId;
    situated.recordLifeRelation({
      relationId: `rel_${fromId}_${toId}`,
      revision: 1,
      threadId: fromId,
      relationKind: "social_contact",
      geneticContributionRole: "none",
      relatedParty: { kind: "thread", partyId: toId, displayName: world.getThread(toId).identity.name },
      factualRoleRefs: ["peer"],
      relationshipFacts: ["Met at the cafe."],
      validFrom: "2026-11-05T10:00:00.000Z",
      validTo: null,
      visibility: "restricted",
      provenance: "world_recorded",
      recordedAt: "2026-11-05T10:00:00.000Z",
      sourceReferences: [sourceEvent],
    });
  };
  for (const other of [B, C, D]) linkRelation(A, other);

  const enact = (threadId, at, place, { wakefulness = "awake" } = {}) => {
    const situation = Object.freeze({
      situationId: `sit_${threadId}_${Date.parse(at)}`,
      threadId,
      establishedAt: at,
      phase: "at_place",
      location: { kind: "place", placeRef: place.ref },
      mediatedContext: null,
      activity: "Ordinary day.",
      wakefulness,
      reason: "Test",
      participantRefs: [],
      evidenceRefs: [`evt_create_${threadId}`],
      sourcePlanRefs: [`plan_${threadId}`],
      resolution: {
        kind: "personal_plan",
        conflict: false,
        observedDivergence: false,
        governingPlanRef: `plan_${threadId}`,
        constrainedPlanRef: null,
        summary: "Enacted.",
      },
      provenance: "world_enacted",
    });
    const json = canonicalJson(situation);
    db.prepare(`INSERT INTO current_situation_records(situation_id,thread_id,established_at,record_json,record_digest)
      VALUES (?,?,?,?,?)`).run(situation.situationId, threadId, at, json, `sha256:${sha256(json)}`);
    return situation;
  };

  // Seed warm history between A and partner at talkAt so partner is a warm candidate
  // with strong warmth and pressing liked pull once A is apart and wants company.
  const seedWarmthWith = (partnerId, talkAt) => {
    const sitA = enact(A, talkAt, cafe);
    const sitOther = enact(partnerId, talkAt, cafe);
    const story = {
      storyVersion: "encounter-story-v0.1",
      beats: [
        { actorThreadId: A, kind: "utterance", text: "Good to see you." },
        { actorThreadId: partnerId, kind: "utterance", text: "Glad we talked." },
      ],
    };
    const enc = experience.recordEncounterStory({
      occurredAt: talkAt,
      threadPresence: [
        { threadId: A, situationId: sitA.situationId },
        { threadId: partnerId, situationId: sitOther.situationId },
      ],
      story,
      visualization: createEncounterVisualization({
        occurredAt: talkAt,
        story,
        scene: "At the cafe.",
        sourceReferences: [cafe.ref],
        depictedThreadRefs: [],
      }),
    });
    db.prepare(`INSERT INTO thread_happenings
      (happening_id, thread_id, reading, channel, at, party, subject, happened, source_ref, evidence_refs_json)
      VALUES (?, ?, 'moment', 'met', ?, ?, 'self', 'delighted', ?, '[]')`)
      .run(`mom_${partnerId}_${Date.parse(talkAt)}`, A, talkAt, partnerId, `moment:${A}:${talkAt}:0`);
    return enc;
  };

  const close = () => {
    db.close();
    memory.close();
    semantic.close();
    contact.close();
    situated.close();
    experience.close();
    lived.close();
    world.close();
    storage.close?.();
    rmSync(dir, { recursive: true, force: true });
  };

  return { storage, world, lived, experience, situated, contact, semantic, memory, db, threads, homeA, homeB, cafe, enact, seedWarmthWith, close };
}

test("pressing apart liked pull opens a bounded Body-led contact decision without LLM calls and runs cleanly through contact process", async () => {
  const f = setupFixture();
  try {
    const threadA = f.threads[0];
    // Warm talks with B, C, D the previous day.
    f.seedWarmthWith(B, "2026-11-08T08:00:00.000Z");
    f.seedWarmthWith(C, "2026-11-08T08:30:00.000Z");
    f.seedWarmthWith(D, "2026-11-08T09:00:00.000Z");

    // Continuous waking history at homeA so social_contact unmet hours build cleanly.
    f.enact(A, "2026-11-08T15:00:00.000Z", f.homeA);
    f.enact(A, "2026-11-08T23:00:00.000Z", f.homeA);
    f.enact(B, "2026-11-08T23:00:00.000Z", f.homeB);

    const at = "2026-11-09T07:00:00.000Z";
    const sitAwake = f.enact(A, at, f.homeA, { wakefulness: "awake" });
    const pressingFrame = { drives: [{ family: "social_contact", targetRef: "self:connection", felt: true, pressure: 0.7 }] };
    const quietFrame = { drives: [{ family: "social_contact", targetRef: "self:connection", felt: false, pressure: 0.05 }] };

    // 1. Not while asleep.
    const asleep = maybeOpenBodyLedContact({
      thread: threadA,
      situation: { ...sitAwake, wakefulness: "asleep" },
      regulationFrame: pressingFrame,
      livedNowStore: f.lived,
      experienceStore: f.experience,
      contactStore: f.contact,
      situatedLifeStore: f.situated,
      worldReader: f.world,
      at,
    });
    assert.equal(asleep, null, "must never open a Body-led contact decision while asleep");

    // 2. Not when self:connection is not felt on the boundary frame.
    const notFelt = maybeOpenBodyLedContact({
      thread: threadA,
      situation: sitAwake,
      regulationFrame: quietFrame,
      livedNowStore: f.lived,
      experienceStore: f.experience,
      contactStore: f.contact,
      situatedLifeStore: f.situated,
      worldReader: f.world,
      at,
    });
    assert.equal(notFelt, null, "must not open when self:connection is not felt");

    // 3. Not when co-present, not within 2h of contact, and not when open proposal or appointment exists.
    // Put B co-present at cafe while A is at cafe -> B skipped; put C with recent message -> C skipped;
    // put D with an open proposal -> D skipped!
    const atCafe = "2026-11-09T07:05:00.000Z";
    const sitACafe = f.enact(A, atCafe, f.cafe);
    f.enact(B, atCafe, f.cafe);
    f.experience.recordMeetingProposal({
      proposalId: "mprop_open_ad",
      proposerThreadId: A,
      partnerThreadId: D,
      messageId: "msg_open_ad",
      placeRef: f.cafe.ref,
      venueRef: f.cafe.physicalVenue.ref,
      placeName: "Corner Cafe",
      startsAt: "2026-11-10T10:00:00.000Z",
      proposedAt: "2026-11-08T12:00:00.000Z",
    });
    // Seed a recent message with C 1h before atCafe (< 2h cooldown).
    const recentAttempt = f.contact.openBodyAttempt({
      threadId: C,
      partnerThreadId: A,
      triggerRef: "body_pull:seed_recent_c",
      startedAt: "2026-11-09T06:00:00.000Z",
    });
    f.contact.recordMessage({
      contactAttemptId: recentAttempt.contactAttemptId,
      senderThreadId: C,
      recipientPartyId: A,
      recipientKind: "thread",
      sentAt: "2026-11-09T06:05:00.000Z",
      messageText: "Hey there.",
      sourceConsolidationId: null,
    });
    f.contact.recordStage({
      contactAttemptId: recentAttempt.contactAttemptId,
      stage: "decision",
      recordedAt: "2026-11-09T06:04:00.000Z",
      payload: { openedBy: "body", decision: "contact", recipientPartyId: A, reason: "Say hi." },
    });
    f.contact.recordStage({
      contactAttemptId: recentAttempt.contactAttemptId,
      stage: "complete",
      recordedAt: "2026-11-09T06:05:00.000Z",
      payload: { outcome: "delivered", recipientPartyId: A, messageId: null },
    });
    const allBlocked = maybeOpenBodyLedContact({
      thread: threadA,
      situation: sitACafe,
      regulationFrame: pressingFrame,
      livedNowStore: f.lived,
      experienceStore: f.experience,
      contactStore: f.contact,
      situatedLifeStore: f.situated,
      worldReader: f.world,
      at: atCafe,
    });
    assert.equal(allBlocked, null, "co-present partner, <2h recent contact, and open proposal must all block opening");

    // 4. Move A back home (now B is apart, >2h since yesterday's talk, no proposal/appointment) -> opens Body-led attempt for B!
    const atOpen1 = "2026-11-09T07:10:00.000Z";
    const sitHome1 = f.enact(A, atOpen1, f.homeA);
    const first = maybeOpenBodyLedContact({
      thread: threadA,
      situation: sitHome1,
      regulationFrame: pressingFrame,
      livedNowStore: f.lived,
      experienceStore: f.experience,
      contactStore: f.contact,
      situatedLifeStore: f.situated,
      worldReader: f.world,
      at: atOpen1,
    });
    assert.ok(first?.opened, "pressing apart liked pull must open a Body-led contact attempt");
    assert.equal(first.partnerThreadId, B);
    assert.equal(first.attempt.openedBy, "body");
    assert.equal(first.attempt.consolidationId, null);

    // 5. Same pair on the same simulated day is bounded to 1 -> must NOT open a second attempt for B!
    const dupSamePair = maybeOpenBodyLedContact({
      thread: threadA,
      situation: sitHome1,
      regulationFrame: pressingFrame,
      livedNowStore: f.lived,
      experienceStore: f.experience,
      contactStore: f.contact,
      situatedLifeStore: f.situated,
      worldReader: f.world,
      at: "2026-11-09T07:20:00.000Z",
    });
    assert.equal(dupSamePair, null, "at most 1 Body-opened decision per pair per day");

    // 6. Run the Body-opened attempt through createThreadContactProcess -> passes felt line, NO delayedPrivateResidue,
    //    and delivers a message with sourceConsolidationId=null!
    const seenInputs = [];
    const contactProcess = createThreadContactProcess({
      worldReader: f.world,
      livedNow: { ensure: async () => sitHome1 },
      situatedLifeStore: f.situated,
      semanticStateStore: f.semantic,
      memoryStore: f.memory,
      experienceStore: f.experience,
      contactStore: f.contact,
      livedNowStore: f.lived,
      now: () => "2026-11-09T07:12:00.000Z",
      modelAdapter: {
        async invoke(req) {
          const promptId = String(req.promptRef ?? "").split("@")[0];
          seenInputs.push({ promptId, input: req.input });
          if (promptId === "contact.decision") {
            return {
              output: { decision: "contact", recipientPartyId: B, reason: "Would like to see them again." },
              provenance: { provider: "fixture", modelId: "test" },
            };
          }
          return {
            output: { messageText: "Thinking of our talk at the cafe — how have you been?", meetingIntent: "none" },
            provenance: { provider: "fixture", modelId: "test" },
          };
        },
      },
    });
    assert.equal(contactProcess.hasPending(), true);
    const runResult = await contactProcess.runOnce();
    assert.equal(runResult.completed, 1, `expected completed=1, got ${JSON.stringify(runResult)}`);
    assert.equal(runResult.results[0].outcome, "delivered");

    const decisionReq = seenInputs.find((item) => item.promptId === "contact.decision");
    assert.ok(decisionReq, "Body-opened attempt must run contact.decision");
    assert.equal("delayedPrivateResidue" in decisionReq.input, false, "Body-opened decision must not fabricate delayedPrivateResidue");
    const bCand = decisionReq.input.routableKnownParties.find((p) => p.partyId === B);
    assert.match(bCand?.felt ?? "", /see them again/iu, "felt line toward the partner must reach contact.decision");
    const inspected = f.contact.inspectThreadContact(A);
    assert.equal(inspected.attempts[0].openedBy, "body");
    assert.equal(inspected.attempts[0].decision.payload.openedBy, "body");
    assert.equal(inspected.sent[0].sourceConsolidationId, null);

    // 7. Per-Thread daily cap (2 per day): after 2h passes, C becomes eligible (2nd opening today -> allowed);
    //    then once D's proposal is superseded, D would be a 3rd opening today -> blocked by the 2/Thread/day cap!
    const laterAt = "2026-11-09T09:00:00.000Z";
    const sitLater = f.enact(A, laterAt, f.homeA);
    const secondToday = maybeOpenBodyLedContact({
      thread: threadA,
      situation: sitLater,
      regulationFrame: pressingFrame,
      livedNowStore: f.lived,
      experienceStore: f.experience,
      contactStore: f.contact,
      situatedLifeStore: f.situated,
      worldReader: f.world,
      at: laterAt,
    });
    assert.ok(secondToday?.opened && secondToday.partnerThreadId === C, "second distinct partner on same day is allowed");

    f.experience.supersedeMeetingProposals({ proposerThreadId: A, partnerThreadId: D, supersededAt: laterAt });
    const thirdToday = maybeOpenBodyLedContact({
      thread: threadA,
      situation: sitLater,
      regulationFrame: pressingFrame,
      livedNowStore: f.lived,
      experienceStore: f.experience,
      contactStore: f.contact,
      situatedLifeStore: f.situated,
      worldReader: f.world,
      at: "2026-11-09T09:05:00.000Z",
    });
    assert.equal(thirdToday, null, "at most 2 Body-opened decisions per Thread per day");
  } finally {
    f.close();
  }
});

test("createContactTables migrates legacy non-null consolidation contact tables cleanly under PRAGMA foreign_keys=ON", () => {
  const db = new DatabaseSync(":memory:");
  try {
    db.exec(`
      PRAGMA foreign_keys=ON;
      CREATE TABLE threads (thread_id TEXT PRIMARY KEY);
      CREATE TABLE thread_experience_consolidations (consolidation_id TEXT PRIMARY KEY);
      CREATE TABLE thread_experience_consolidation_stages (consolidation_id TEXT, stage TEXT, recorded_at TEXT, payload_json TEXT);
      CREATE TABLE thread_life_rest (thread_id TEXT PRIMARY KEY);
      CREATE TABLE thread_contact_attempts (
        contact_attempt_id TEXT PRIMARY KEY,
        thread_id TEXT NOT NULL,
        consolidation_id TEXT NOT NULL UNIQUE,
        started_at TEXT NOT NULL,
        record_digest TEXT NOT NULL CHECK (record_digest LIKE 'sha256:%'),
        FOREIGN KEY (thread_id) REFERENCES threads(thread_id),
        FOREIGN KEY (consolidation_id) REFERENCES thread_experience_consolidations(consolidation_id)
      ) STRICT;
      CREATE TABLE thread_contact_attempt_stages (
        contact_attempt_id TEXT NOT NULL,
        stage TEXT NOT NULL CHECK (stage IN ('decision','expression','complete')),
        recorded_at TEXT NOT NULL,
        payload_json TEXT NOT NULL CHECK (json_valid(payload_json)),
        record_digest TEXT NOT NULL CHECK (record_digest LIKE 'sha256:%'),
        PRIMARY KEY (contact_attempt_id,stage),
        FOREIGN KEY (contact_attempt_id) REFERENCES thread_contact_attempts(contact_attempt_id)
      ) STRICT;
      CREATE TABLE thread_contact_messages (
        message_id TEXT PRIMARY KEY,
        contact_attempt_id TEXT NOT NULL UNIQUE,
        sender_thread_id TEXT NOT NULL,
        recipient_party_id TEXT NOT NULL,
        recipient_kind TEXT NOT NULL CHECK (recipient_kind IN ('thread','person')),
        sent_at TEXT NOT NULL,
        message_text TEXT NOT NULL,
        source_consolidation_id TEXT NOT NULL,
        record_digest TEXT NOT NULL CHECK (record_digest LIKE 'sha256:%'),
        FOREIGN KEY (contact_attempt_id) REFERENCES thread_contact_attempts(contact_attempt_id),
        FOREIGN KEY (sender_thread_id) REFERENCES threads(thread_id),
        FOREIGN KEY (source_consolidation_id) REFERENCES thread_experience_consolidations(consolidation_id)
      ) STRICT;
      CREATE TABLE thread_contact_receptions (
        message_id TEXT PRIMARY KEY,
        recipient_thread_id TEXT NOT NULL,
        due_at TEXT NOT NULL,
        situation_id TEXT,
        perceived_at TEXT,
        sender_name TEXT,
        completed_at TEXT,
        blocked_reason TEXT,
        failed_attempts INTEGER NOT NULL DEFAULT 0,
        FOREIGN KEY (message_id) REFERENCES thread_contact_messages(message_id),
        FOREIGN KEY (recipient_thread_id) REFERENCES threads(thread_id)
      ) STRICT;
      INSERT INTO threads VALUES ('thr_a'), ('thr_b');
      INSERT INTO thread_experience_consolidations VALUES ('cons_1');
      INSERT INTO thread_contact_attempts VALUES ('cat_1', 'thr_a', 'cons_1', '2026-12-01T10:00:00.000Z', 'sha256:1');
      INSERT INTO thread_contact_attempt_stages VALUES ('cat_1', 'decision', '2026-12-01T10:00:00.000Z', '{"decision":"contact"}', 'sha256:2');
      INSERT INTO thread_contact_messages VALUES ('cmsg_1', 'cat_1', 'thr_a', 'thr_b', 'thread', '2026-12-01T10:00:00.000Z', 'Hi', 'cons_1', 'sha256:3');
      INSERT INTO thread_contact_receptions(message_id, recipient_thread_id, due_at) VALUES ('cmsg_1', 'thr_b', '2026-12-01T10:00:00.000Z');
    `);
    createContactTables(db);
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), [], "migration must preserve all foreign keys");
    const migrated = db.prepare("SELECT contact_attempt_id, opened_by, consolidation_id FROM thread_contact_attempts").get();
    assert.equal(migrated.contact_attempt_id, "cat_1");
    assert.equal(migrated.opened_by, "reflection");
    assert.equal(migrated.consolidation_id, "cons_1");
    const migratedRec = db.prepare("SELECT message_id, reoffered_count, asleep_deferred_count, last_situation_id, noticed_at FROM thread_contact_receptions").get();
    assert.equal(migratedRec.message_id, "cmsg_1");
    assert.equal(migratedRec.reoffered_count, 0);
    assert.equal(migratedRec.asleep_deferred_count, 0);
    assert.equal(migratedRec.last_situation_id, null);
    assert.equal(migratedRec.noticed_at, null);
    // Now inserting a Body-opened attempt with NULL consolidation_id succeeds.
    db.prepare(`INSERT INTO thread_contact_attempts
      (contact_attempt_id, thread_id, consolidation_id, opened_by, trigger_ref, trigger_partner_id, started_at, record_digest)
      VALUES ('cat_body', 'thr_a', NULL, 'body', 'body_pull:1', 'thr_b', '2026-12-02T10:00:00.000Z', 'sha256:4')`).run();
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM thread_contact_attempts").get().n, 2);
  } finally {
    db.close();
  }
});
