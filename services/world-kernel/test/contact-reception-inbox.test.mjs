import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";

import { SYNTHETIC_THREAD_ROSTER } from "../../../tools/test-infra/synthetic-threads.mjs";
import { formatMomentsAndM1Lines, measureMomentsAndM1 } from "../../../tools/validation/social-moments-metrics.mjs";
import { openAutobiographicalMemoryStore } from "../src/autobiographical-memory-store.mjs";
import { openContactStore } from "../src/contact-store.mjs";
import { openLivedExperienceStore } from "../src/lived-experience-store.mjs";
import { openLivedNowStore } from "../src/lived-now-store.mjs";
import { openWorldStore } from "../src/persistence.mjs";
import { openSemanticStateStore } from "../src/semantic-state-store.mjs";
import { openSituatedLifeStore } from "../src/situated-life-store.mjs";
import { createThreadContactPerception } from "../src/thread-contact-perception.mjs";
import { createThreadContactProcess } from "../src/thread-contact-process.mjs";
import { installedWorldStateStorage } from "./support/world-state-storage-fixture.mjs";

const SEED = JSON.parse(readFileSync(
  new URL("../../../fixtures/threads/mina.thread.json", import.meta.url), "utf8",
));

function seedThread(world, spec) {
  const snapshot = structuredClone(SEED);
  snapshot.threadId = spec.threadId;
  snapshot.status = "active";
  snapshot.identity.name = spec.name;
  snapshot.provenance.lastEventId = `evt_${spec.threadId}`;
  return world.seedThread(snapshot).thread;
}

function makeSituation({ id, threadId, placeRef, at, wakefulness = "awake" }) {
  return Object.freeze({
    situationId: id,
    threadId,
    establishedAt: at,
    phase: "at_place",
    location: { kind: "place", placeRef },
    mediatedContext: null,
    activity: wakefulness === "asleep" ? "Sleeping." : "At home.",
    wakefulness,
    reason: "Ordinary life.",
    participantRefs: [],
    evidenceRefs: [`evt_${threadId}`],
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
}

test("unread messages wait across sleep and busy moments, respect 1 re-offer per boundary and 24h expiry, preserve proposal privacy until noticed, and surface in contact.decision and readout", async () => {
  const dir = mkdtempSync(join(tmpdir(), "fibre-contact-inbox-"));
  const dbPath = join(dir, "world.sqlite");
  const storage = installedWorldStateStorage(dbPath);
  const world = openWorldStore(storage);
  const lived = openLivedNowStore(storage);
  const experience = openLivedExperienceStore(storage);
  const memory = openAutobiographicalMemoryStore(storage);
  const semantic = openSemanticStateStore(storage);
  const situated = openSituatedLifeStore(storage);
  const contact = openContactStore(storage);

  try {
    const sender = seedThread(world, SYNTHETIC_THREAD_ROSTER[0]);
    const recipient = seedThread(world, SYNTHETIC_THREAD_ROSTER[1]);
    const home = lived.admitPublicPlace({
      venueIdentity: "fixture:inbox-home",
      displayName: "Home rooms",
      streetAddress: "Home St",
      locality: "Addis Ababa",
      country: "Ethiopia",
      countryCode: "ET",
      lat: 9.01,
      long: 38.74,
      timeZone: "Africa/Addis_Ababa",
      evidenceRef: "https://example.org/inbox-home",
      affordances: ["Rest"],
    });
    const cafe = lived.admitPublicPlace({
      venueIdentity: "fixture:inbox-unity-park",
      displayName: "Unity Park",
      streetAddress: "Menelik II Square",
      locality: "Addis Ababa",
      country: "Ethiopia",
      countryCode: "ET",
      lat: 9.02,
      long: 38.76,
      timeZone: "Africa/Addis_Ababa",
      evidenceRef: "https://example.org/inbox-unity-park",
      affordances: ["Walking", "Conversation"],
    });
    lived.learnPublicPlace(sender.threadId, cafe.ref);
    lived.learnPublicPlace(recipient.threadId, home.ref);

    // Flight Plan: asleep 00:00–06:00, awake stop 1 at 06:00–10:00, awake stop 2 at 10:00–14:00.
    const recipientEvent = world.listEvents(recipient.threadId)[0].eventId;
    lived.recordPlan({
      planId: "plan_inbox_recipient_1",
      kind: "personal",
      subjectThreadId: recipient.threadId,
      owner: { partyId: recipient.threadId, kind: "thread" },
      authoredAt: "2026-12-25T00:00:00.000Z",
      horizonStart: "2026-12-25T00:00:00.000Z",
      horizonEnd: "2026-12-25T14:00:00.000Z",
      stops: [
        { startAt: "2026-12-25T00:00:00.000Z", endAt: "2026-12-25T06:00:00.000Z", physicalPlaceRef: home.ref, mediatedContext: null, activity: "Sleeping.", purpose: "Rest.", wakefulness: "asleep", companionRefs: [], travelFromPrevious: null },
        { startAt: "2026-12-25T06:00:00.000Z", endAt: "2026-12-25T10:00:00.000Z", physicalPlaceRef: home.ref, mediatedContext: null, activity: "Morning chores.", purpose: "Chores.", wakefulness: "awake", companionRefs: [], travelFromPrevious: null },
        { startAt: "2026-12-25T10:00:00.000Z", endAt: "2026-12-25T14:00:00.000Z", physicalPlaceRef: home.ref, mediatedContext: null, activity: "Reading.", purpose: "Reading.", wakefulness: "awake", companionRefs: [], travelFromPrevious: null },
      ],
      sourceReferences: [recipientEvent, home.ref],
      cognition: { provider: "fixture", modelId: "fixture-plan", providerRequestId: null },
    });

    // Proposal message sent at 03:16Z while recipient is asleep.
    const attempt1 = contact.openBodyAttempt({
      threadId: sender.threadId,
      triggerRef: "inbox_test:1",
      partnerThreadId: recipient.threadId,
      startedAt: "2026-12-25T03:16:00.000Z",
    });
    const msg1 = contact.recordMessage({
      contactAttemptId: attempt1.contactAttemptId,
      senderThreadId: sender.threadId,
      recipientPartyId: recipient.threadId,
      recipientKind: "thread",
      sentAt: "2026-12-25T03:16:00.000Z",
      messageText: "Would you like to meet at Unity Park tomorrow at 10:00?",
      sourceConsolidationId: null,
    });
    contact.recordStage({
      contactAttemptId: attempt1.contactAttemptId,
      stage: "decision",
      recordedAt: "2026-12-25T03:16:00.000Z",
      payload: { decision: "contact", recipientPartyId: recipient.threadId, reason: "Wanted to ask." },
    });
    contact.recordStage({
      contactAttemptId: attempt1.contactAttemptId,
      stage: "complete",
      recordedAt: "2026-12-25T03:16:00.000Z",
      payload: { outcome: "sent", recipientPartyId: recipient.threadId, messageId: msg1.messageId },
    });
    experience.recordMeetingProposal({
      proposalId: "mprop_inbox_test_1",
      proposerThreadId: sender.threadId,
      partnerThreadId: recipient.threadId,
      messageId: msg1.messageId,
      placeRef: cafe.ref,
      venueRef: cafe.physicalVenue.ref,
      placeName: "Unity Park",
      startsAt: "2026-12-26T07:00:00.000Z",
      proposedAt: "2026-12-25T03:16:00.000Z",
    });

    let clock = "2026-12-25T03:16:05.000Z";
    const sitAsleep = makeSituation({ id: "sit_inbox_asleep", threadId: recipient.threadId, placeRef: home.ref, at: "2026-12-25T00:00:00.000Z", wakefulness: "asleep" });
    const sitChores = makeSituation({ id: "sit_inbox_chores", threadId: recipient.threadId, placeRef: home.ref, at: "2026-12-25T06:00:00.000Z", wakefulness: "awake" });
    const sitReading = makeSituation({ id: "sit_inbox_reading", threadId: recipient.threadId, placeRef: home.ref, at: "2026-12-25T10:00:00.000Z", wakefulness: "awake" });
    const byId = new Map([
      [sitAsleep.situationId, sitAsleep],
      [sitChores.situationId, sitChores],
      [sitReading.situationId, sitReading],
    ]);
    let activeSit = sitAsleep;
    let attentionOutcome = "not_noticed";
    let attentionCalls = 0;

    const perception = createThreadContactPerception({
      contactStore: contact,
      livedNow: { ensure: async () => activeSit },
      livedNowStore: new Proxy(lived, {
        get(target, prop, receiver) {
          if (prop === "getSituation") return (id) => byId.get(id) ?? target.getSituation(id);
          const v = Reflect.get(target, prop, target);
          return typeof v === "function" ? v.bind(target) : v;
        },
      }),
      worldReader: world,
      semanticStateStore: semantic,
      memoryStore: memory,
      experienceStore: experience,
      now: () => clock,
      modelAdapter: {
        async invoke() {
          attentionCalls += 1;
          return {
            output: attentionOutcome === "noticed"
              ? { outcome: "noticed", experienceText: "Suggested Unity Park tomorrow.", passedReason: null, safety: null, newToMe: "new", moment: null, happenings: [] }
              : { outcome: "not_noticed", experienceText: null, passedReason: "Occupied with chores.", safety: null, newToMe: null, moment: null, happenings: [] },
            provenance: { provider: "fixture", modelId: "inbox-test" },
          };
        },
      },
    });

    // 1. Arrives while asleep: deferred to awake boundary 06:00:01Z, 0 LLM calls, 0 stories, proposal hidden & venue untaught.
    //    Asleep deferral counts in asleepDeferredCount, NOT in reofferedCount.
    const asleepRun = await perception.runOnce();
    assert.equal(asleepRun.results[0].outcome, "deferred_asleep");
    assert.equal(asleepRun.results[0].nextDueAt, "2026-12-25T06:00:01.000Z");
    assert.equal(attentionCalls, 0, "asleep deferral must burn zero encounter.attention calls");
    assert.equal(experience.listEncounterStories(recipient.threadId).length, 0);
    const afterAsleep = contact.inspectContactReceptions(recipient.threadId).find((r) => r.messageId === msg1.messageId);
    assert.equal(afterAsleep.asleepDeferredCount, 1, "asleep deferral must increment asleepDeferredCount");
    assert.equal(afterAsleep.reofferedCount, 0, "asleep deferral must not inflate reofferedCount");
    assert.deepEqual(
      experience.listNoticedOpenProposalsFrom({ partnerThreadId: recipient.threadId, proposerThreadId: sender.threadId, at: clock }),
      [],
    );
    assert.equal(lived.listFriendLearnedPublicPlaces(recipient.threadId).length, 0);

    // 2. Wakes up at 06:00:01Z (sitChores) and is busy -> not_noticed -> deferred to 10:00:01Z; still private.
    clock = "2026-12-25T06:00:01.000Z";
    activeSit = sitChores;
    attentionOutcome = "not_noticed";
    const busyRun = await perception.runOnce();
    assert.equal(busyRun.results[0].outcome, "not_noticed");
    assert.equal(busyRun.results[0].deferred, true);
    assert.equal(busyRun.results[0].nextDueAt, "2026-12-25T10:00:01.000Z");
    assert.equal(attentionCalls, 1);
    assert.deepEqual(
      experience.listNoticedOpenProposalsFrom({ partnerThreadId: recipient.threadId, proposerThreadId: sender.threadId, at: clock }),
      [],
      "unnoticed message must keep proposal hidden",
    );

    // 3. Same-situation guard: if 10:00:01Z arrives while still in sitChores, it defers without re-calling attention.
    clock = "2026-12-25T10:00:01.000Z";
    const sameSitRun = await perception.runOnce();
    assert.equal(sameSitRun.results[0].outcome, "deferred_same_situation");
    assert.equal(attentionCalls, 1, "must not re-offer twice in the same lived situation");

    // 3b. In-transit deferral: while walking/riding a minibus, message defers to next awake arrival with 0 attention calls.
    clock = "2026-12-25T10:00:05.000Z";
    activeSit = Object.freeze({
      ...sitChores,
      situationId: "sit_inbox_transit",
      establishedAt: "2026-12-25T10:00:02.000Z",
      phase: "in_transit",
      wakefulness: "unknown",
    });
    byId.set(activeSit.situationId, activeSit);
    contact.deferContactReception({
      messageId: msg1.messageId,
      dueAt: "2026-12-25T10:00:05.000Z",
      countReoffer: false,
      countAsleep: false,
    });
    const transitRun = await perception.runOnce();
    assert.equal(transitRun.results[0].outcome, "deferred_in_transit");
    assert.equal(attentionCalls, 1, "in-transit deferral must burn zero encounter.attention calls");

    // 4. New awake situation (sitReading) at 14:00:02Z -> re-offered and noticed -> proposal + venue taught!
    clock = "2026-12-25T14:00:02.000Z";
    activeSit = sitReading;
    attentionOutcome = "noticed";
    const noticedRun = await perception.runOnce();
    assert.equal(noticedRun.noticed, 1);
    assert.equal(noticedRun.results[0].outcome, "noticed");
    assert.equal(attentionCalls, 2);
    const openProposals = experience.listNoticedOpenProposalsFrom({
      partnerThreadId: recipient.threadId,
      proposerThreadId: sender.threadId,
      at: "2026-12-25T14:05:00.000Z",
    });
    assert.equal(openProposals.length, 1, "proposal must surface once noticed late");
    assert.equal(openProposals[0].placeName, "Unity Park");
    assert.equal(
      lived.listFriendLearnedPublicPlaces(recipient.threadId).some((p) => p.placeRef === cafe.ref),
      true,
      "venue must be taught upon late notice",
    );

    // 5. contact.decision now surfaces pendingProposalFromThem on the proposer's candidate entry.
    situated.recordLifeRelation({
      relationId: `rel_${recipient.threadId}_${sender.threadId}`,
      revision: 1,
      threadId: recipient.threadId,
      relationKind: "social_contact",
      geneticContributionRole: "none",
      relatedParty: { kind: "thread", partyId: sender.threadId, displayName: sender.identity.name },
      factualRoleRefs: ["peer"],
      relationshipFacts: ["Spoke at Abrehot Library."],
      validFrom: "2026-12-24T12:00:00.000Z",
      validTo: null,
      visibility: "restricted",
      provenance: "world_recorded",
      recordedAt: "2026-12-24T12:00:00.000Z",
      sourceReferences: [recipientEvent],
    });
    const decisionAttempt = contact.openBodyAttempt({
      threadId: recipient.threadId,
      triggerRef: "inbox_test:decision",
      partnerThreadId: sender.threadId,
      startedAt: "2026-12-25T14:05:00.000Z",
    });
    let seenDecisionInput = null;
    const contactProc = createThreadContactProcess({
      contactStore: contact,
      experienceStore: experience,
      worldReader: world,
      livedNow: { ensure: async () => sitReading },
      livedNowStore: lived,
      situatedLifeStore: situated,
      semanticStateStore: semantic,
      memoryStore: memory,
      now: () => "2026-12-25T14:05:00.000Z",
      modelAdapter: {
        async invoke(req) {
          if (String(req.promptRef ?? "").startsWith("contact.decision")) {
            seenDecisionInput = req.input;
            return {
              output: { decision: "keep_private", recipientPartyId: null, reason: "Will answer later." },
              provenance: { provider: "fixture", modelId: "inbox-test" },
            };
          }
          throw new Error(`unexpected prompt ${req.promptId}`);
        },
      },
    });
    await contactProc.runOnce();
    const senderCand = seenDecisionInput?.routableKnownParties?.find((p) => p.partyId === sender.threadId);
    assert.ok(senderCand?.pendingProposalFromThem, "contact.decision must show noticed pendingProposalFromThem on the proposer");
    assert.equal(senderCand.pendingProposalFromThem.placeName, "Unity Park");

    // 6. Second message sent at 14:10Z expires cleanly after 24h unread without looping.
    const attempt2 = contact.openBodyAttempt({
      threadId: sender.threadId,
      triggerRef: "inbox_test:2",
      partnerThreadId: recipient.threadId,
      startedAt: "2026-12-25T14:10:00.000Z",
    });
    const msg2 = contact.recordMessage({
      contactAttemptId: attempt2.contactAttemptId,
      senderThreadId: sender.threadId,
      recipientPartyId: recipient.threadId,
      recipientKind: "thread",
      sentAt: "2026-12-25T14:10:00.000Z",
      messageText: "Just checking in.",
      sourceConsolidationId: null,
    });
    clock = "2026-12-26T14:15:00.000Z";
    activeSit = makeSituation({ id: "sit_inbox_day2", threadId: recipient.threadId, placeRef: home.ref, at: "2026-12-26T14:00:00.000Z", wakefulness: "awake" });
    byId.set(activeSit.situationId, activeSit);
    attentionOutcome = "not_noticed";
    const expiredRun = await perception.runOnce();
    assert.equal(expiredRun.results[0].outcome, "not_noticed");
    assert.equal(expiredRun.results[0].deferred ?? false, false, "past-24h message must settle cleanly, not loop");
    const rec2 = contact.inspectContactReceptions(recipient.threadId).find((r) => r.messageId === msg2.messageId);
    assert.ok(rec2.completedAt, "past-24h message must be completed");
    assert.equal(rec2.noticedAt, null, "past-24h unnoticed message must remain unread");

    // 7. Readout reports unread, re-offered, and noticed-late counts cleanly.
    const roDb = new DatabaseSync(dbPath, { readOnly: true });
    try {
      const m1 = measureMomentsAndM1({
        db: roDb,
        experience,
        lived,
        living: [
          { threadId: sender.threadId, name: sender.identity.name },
          { threadId: recipient.threadId, name: recipient.identity.name },
        ],
        from: "2026-12-25T00:00:00.000Z",
        to: "2026-12-26T23:59:59.000Z",
      });
      assert.deepEqual(m1.inbox, {
        sent: 2,
        noticed: 1,
        unread: 1,
        waiting: 0,
        expired: 1,
        waitedAsleep: 1,
        reoffered: 1,
        noticedLate: 1,
      });
      const lines = formatMomentsAndM1Lines(m1);
      assert.ok(
        lines.some((line) => line.includes("Message inbox: sent=2 noticed=1 (noticed-late=1) · waited-asleep=1 · re-offered=1 · unread=1 (waiting=0, expired=1)")),
        `missing Message inbox line in: ${lines.join("\n")}`,
      );
    } finally {
      roDb.close();
    }
    assert.ok(decisionAttempt.contactAttemptId);
  } finally {
    contact.close();
    situated.close();
    semantic.close();
    memory.close();
    experience.close();
    lived.close();
    world.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
