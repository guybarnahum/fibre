import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { normalizeSocietyBundle } from "#apps/admin-dashboard/society-model.mjs";
import { installedWorldStateStorage } from "./support/world-state-storage-fixture.mjs";
import { openWorldStore } from "../src/persistence.mjs";
import { openLivedNowStore } from "../src/lived-now-store.mjs";
import { openLivedExperienceStore } from "../src/lived-experience-store.mjs";
import { readSocietyOverview } from "../src/society-overview.mjs";

const mina = JSON.parse(
  readFileSync(new URL("../../../fixtures/threads/mina.thread.json", import.meta.url), "utf8"),
);

test("readSocietyOverview projects bounded live Swimlane, canonical regard Social Matrix, and Divergence radar", () => {
  const dir = mkdtempSync(join(tmpdir(), "fibre-society-overview-"));
  const storage = installedWorldStateStorage(join(dir, "world.sqlite"));
  const world = openWorldStore(storage);
  const livedNow = openLivedNowStore(storage);
  const experience = openLivedExperienceStore(storage);

  try {
    const T0 = "2026-12-14T08:00:00.000Z";
    const T1 = "2026-12-14T09:00:00.000Z";
    const T2 = "2026-12-14T10:00:00.000Z";

    const a = structuredClone(mina);
    a.threadId = "thr_soc_alpha";
    a.identity.name = "Tigist Alemayehu";
    a.provenance = { ...a.provenance, lastEventId: "evt_seed_alpha" };
    world.seedThread(a);
    const eventA = world.listEvents(a.threadId)[0].eventId;

    const b = structuredClone(mina);
    b.threadId = "thr_soc_beta";
    b.identity.name = "Dawit Lemma";
    b.provenance = { ...b.provenance, lastEventId: "evt_seed_beta" };
    world.seedThread(b);
    const eventB = world.listEvents(b.threadId)[0].eventId;

    const abrehot = livedNow.admitPublicPlace({
      venueIdentity: "fixture:society-abrehot",
      displayName: "Abrehot Library",
      streetAddress: "King George VI St",
      locality: "Addis Ababa",
      country: "Ethiopia",
      countryCode: "ET",
      lat: 9.033,
      long: 38.763,
      timeZone: "Africa/Addis_Ababa",
      evidenceRef: "https://example.org/abrehot",
      affordances: ["Reading", "Conversation"],
    });
    const unity = livedNow.admitPublicPlace({
      venueIdentity: "fixture:society-unity",
      displayName: "Unity Park",
      streetAddress: "Menelik II Palace",
      locality: "Addis Ababa",
      country: "Ethiopia",
      countryCode: "ET",
      lat: 9.025,
      long: 38.764,
      timeZone: "Africa/Addis_Ababa",
      evidenceRef: "https://example.org/unity",
      affordances: ["Walking", "Conversation"],
    });

    const makePlan = (thread, sourceEventId, placeRef, activity) => ({
      planId: `plan_${thread.threadId}`,
      kind: "personal",
      subjectThreadId: thread.threadId,
      owner: { partyId: thread.threadId, kind: "thread" },
      authoredAt: T0,
      horizonStart: T0,
      horizonEnd: T2,
      stops: [{
        startAt: T0,
        endAt: T2,
        physicalPlaceRef: placeRef,
        mediatedContext: null,
        activity,
        purpose: "Ordinary day.",
        companionRefs: [],
        travelFromPrevious: null,
      }],
      sourceReferences: [sourceEventId, placeRef],
      cognition: { provider: "fixture", modelId: "fixture-plan", providerRequestId: `req_${thread.threadId}` },
    });
    livedNow.recordPlan(makePlan(a, eventA, abrehot.ref, "Reading at Abrehot Library."));
    livedNow.recordPlan(makePlan(b, eventB, unity.ref, "Walking at Unity Park."));

    const sitA = livedNow.enactCurrentSituation({
      threadId: a.threadId,
      situationId: "sit_alpha_1",
      establishedAt: T0,
      observation: {
        phase: "at_place",
        location: { kind: "place", placeRef: abrehot.ref },
        mediatedContext: null,
        activity: "Reading at Abrehot Library.",
        reason: "Arrived to read.",
        participantRefs: [],
        evidenceRefs: [eventA],
      },
    });
    const sitB = livedNow.enactCurrentSituation({
      threadId: b.threadId,
      situationId: "sit_beta_1",
      establishedAt: T0,
      observation: {
        phase: "at_place",
        location: { kind: "place", placeRef: unity.ref },
        mediatedContext: null,
        activity: "Walking at Unity Park.",
        reason: "Morning walk.",
        participantRefs: [],
        evidenceRefs: [eventB],
      },
    });
    assert.ok(sitA.situationId && sitB.situationId);

    experience.recordLivelihood({
      threadId: a.threadId,
      livelihood: { work: "Civic archiving", placeRef: abrehot.ref, placeName: "Abrehot Library" },
      evidenceRefs: ["sit_alpha_1"],
      formedBy: "consolidation",
      sourceRef: "src_live_a",
      asOf: T0,
    });
    experience.recordLivelihood({
      threadId: b.threadId,
      livelihood: { work: "Urban botany notes", placeRef: unity.ref, placeName: "Unity Park" },
      evidenceRefs: ["sit_beta_1"],
      formedBy: "consolidation",
      sourceRef: "src_live_b",
      asOf: T0,
    });

    experience.recordInterest({
      threadId: a.threadId,
      interestId: "int_a1",
      status: "current",
      interest: { subject: "Urban architecture", draw: "Reading rooms", selfImage: "Curious reader", openQuestions: [] },
      evidenceRefs: ["sit_alpha_1"],
      formedBy: "consolidation",
      sourceRef: "src_int_a1",
      asOf: T0,
    });
    experience.recordInterest({
      threadId: b.threadId,
      interestId: "int_b1",
      status: "current",
      interest: { subject: "Botany", draw: "Public parks", selfImage: "Careful observer", openQuestions: [] },
      evidenceRefs: ["sit_beta_1"],
      formedBy: "consolidation",
      sourceRef: "src_int_b1",
      asOf: T0,
    });

    experience.recordKnowledge({
      threadId: b.threadId,
      learning: "discovery",
      subjects: [{ key: "woodworking_joinery", subject: "Woodworking joinery" }],
      sourceKind: "heard",
      sourceRef: `thread:${a.threadId}`,
      at: T1,
    });
    experience.recordSocialInteraction({
      interactionId: "intx_soc_1",
      occurredAt: T1,
      initiatorThreadId: a.threadId,
      recipientThreadId: b.threadId,
      initiatorSituationId: "sit_alpha_1",
      recipientSituationId: "sit_beta_1",
      requestText: "Do you have a moment to talk?",
      responseDecision: "accept",
      responseExpression: "Sure, happy to.",
      suggestedAt: null,
    });

    const overview = readSocietyOverview(storage, { hours: 24, now: T2 });
    assert.equal(overview.contract, "fibre-society-overview-v1");
    assert.equal(overview.mode, "live");
    assert.equal(overview.lanes.length, 2);
    assert.equal(overview.divergence.livelihoodClusters, 2);
    assert.equal(overview.divergence.interestJaccard, 0);
    assert.equal(overview.divergence.modernDomainsAvg, 0.5);

    const alphaLane = overview.lanes.find((l) => l.threadId === a.threadId);
    const betaLane = overview.lanes.find((l) => l.threadId === b.threadId);
    assert.equal(alphaLane.livelihood, "Abrehot Library");
    assert.equal(alphaLane.livelihoodVisited7d, true);
    assert.equal(betaLane.livelihood, "Unity Park");
    assert.deepEqual(betaLane.modernDomains, ["Woodworking joinery"]);

    // Directed social matrix captures approaches & peer teaching asymmetrically
    assert.equal(overview.socialMatrix.cells[a.threadId][b.threadId].approaches, 1);
    assert.equal(overview.socialMatrix.cells[a.threadId][b.threadId].teaching, 1);
    assert.equal(overview.socialMatrix.cells[b.threadId][a.threadId]?.approaches ?? 0, 0);

    // Round-trips cleanly into Admin Dashboard society-model.mjs while staying mode="live"
    const normalized = normalizeSocietyBundle(overview);
    assert.equal(normalized.mode, "live");
    assert.equal(normalized.lanes.length, 2);
    assert.equal(normalized.divergence.livelihoodClusters, 2);
  } finally {
    experience.close();
    livedNow.close();
    world.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
