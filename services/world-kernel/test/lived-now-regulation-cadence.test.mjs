import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { localWorldStateStorage } from "./support/world-state-storage-fixture.mjs";
import { openWorldStore } from "../src/persistence.mjs";
import { openIdentityStore } from "../src/identity-store.mjs";
import { openSemanticStateStore } from "../src/semantic-state-store.mjs";
import { openAutobiographicalMemoryStore } from "../src/autobiographical-memory-store.mjs";
import { openSituatedLifeStore } from "../src/situated-life-store.mjs";
import { openLivedNowStore } from "../src/lived-now-store.mjs";
import { createLivedNowService } from "../src/lived-now-service.mjs";
import { runLivedNowRegulationPulse } from "../src/lived-now-regulation.mjs";

const fixtureThread = JSON.parse(
  readFileSync(new URL("../../../fixtures/threads/mina.thread.json", import.meta.url), "utf8"),
);

function withTempWorld(run) {
  const dir = mkdtempSync(join(tmpdir(), "fibre-interoception-cadence-"));
  const dbPath = join(dir, "world.sqlite");
  const storage = localWorldStateStorage(dbPath);
  const worldStore = openWorldStore(storage);
  const identityStore = openIdentityStore(storage);
  const semanticStateStore = openSemanticStateStore(storage);
  const memoryStore = openAutobiographicalMemoryStore(storage);
  const situatedLifeStore = openSituatedLifeStore(storage);
  const livedNowStore = openLivedNowStore(storage);
  return Promise.resolve()
    .then(() => run({ worldStore, identityStore, semanticStateStore, memoryStore, situatedLifeStore, livedNowStore }))
    .finally(() => {
      livedNowStore.close();
      situatedLifeStore.close();
      memoryStore.close();
      semanticStateStore.close();
      identityStore.close();
      worldStore.close();
      rmSync(dir, { recursive: true, force: true });
    });
}

function seedThread(worldStore, threadId, name, createdAt) {
  const thread = structuredClone(fixtureThread);
  thread.threadId = threadId;
  thread.identity.name = name;
  thread.relationshipRefs = [];
  thread.memoryRefs = [];
  thread.provenance = { createdAt, createdBy: "fibre.test", lastEventId: `evt_${threadId}` };
  worldStore.seedThread(thread);
  const sourceEvent = worldStore.listEvents(thread.threadId)[0].eventId;
  return { thread, sourceEvent };
}

test("body.interoception enforces a 60-minute cooldown on unchangedPlannedPresent across restarts, while firing on real transitions and threshold crossings", async () => {
  await withTempWorld(async ({ worldStore, identityStore, semanticStateStore, memoryStore, situatedLifeStore, livedNowStore }) => {
    const { thread, sourceEvent } = seedThread(worldStore, "thr_intero_cadence", "Dawit Lemma", "2026-10-18T00:00:00.000Z");
    const home = livedNowStore.resolvePlace({
      threadId: thread.threadId,
      name: "Home",
      city: "Addis Ababa",
      country: "Ethiopia",
      geography: { locality: "Addis Ababa", country: "Ethiopia", countryCode: "ET", timeZone: "Africa/Addis_Ababa", lat: 9.0192, long: 38.7525 },
    }).place;
    const cafe = livedNowStore.resolvePlace({
      threadId: thread.threadId,
      name: "Corner Cafe",
      city: "Addis Ababa",
      country: "Ethiopia",
      geography: { locality: "Addis Ababa", country: "Ethiopia", countryCode: "ET", timeZone: "Africa/Addis_Ababa", lat: 9.0205, long: 38.7540 },
    }).place;

    // A long stay from 06:00 to 16:00 followed by transit and arrival at cafe.
    // Over 10 hours alone at home, social_contact pressure crosses 0.6 and exploration builds.
    livedNowStore.recordPlan({
      planId: "plan_cadence_1",
      kind: "personal",
      subjectThreadId: thread.threadId,
      owner: { partyId: thread.threadId, kind: "thread" },
      authoredAt: "2026-10-18T06:00:00.000Z",
      horizonStart: "2026-10-18T06:00:00.000Z",
      horizonEnd: "2026-10-18T18:00:00.000Z",
      stops: [
        {
          startAt: "2026-10-18T06:00:00.000Z",
          endAt: "2026-10-18T16:00:00.000Z",
          physicalPlaceRef: home.ref,
          mediatedContext: null,
          activity: "Rest and read at home.",
          outwardActivity: "resting",
          wakefulness: "awake",
          purpose: "Take a quiet day.",
          companionRefs: [],
          travelFromPrevious: null,
        },
        {
          startAt: "2026-10-18T16:30:00.000Z",
          endAt: "2026-10-18T18:00:00.000Z",
          physicalPlaceRef: cafe.ref,
          mediatedContext: null,
          activity: "Sit at Corner Cafe.",
          outwardActivity: "drinking coffee",
          wakefulness: "awake",
          purpose: "Get out for coffee.",
          companionRefs: [],
          travelFromPrevious: "Walk to Corner Cafe.",
        },
      ],
      sourceReferences: [sourceEvent, home.ref, cafe.ref],
      cognition: {
        provider: "fixture",
        modelId: "fixture-cadence",
        providerRequestId: null,
        implementationProfile: { id: "fixture", version: "1" },
        sourceThreadVersion: 1,
        selectedEvidenceRefs: [],
        evidenceRefs: [],
        contextDigest: "sha256:" + "1".repeat(64),
        decisionContext: { startingSituationId: null, offeredPlaceRefs: [home.ref, cafe.ref], cityGuidePlaceRefs: [], interoception: null },
      },
    });

    const interoceptionCalls = [];
    const modelAdapter = {
      async invoke(request) {
        if (request.input?.interoception) {
          interoceptionCalls.push(request.input.interoception.asOf);
          return {
            output: {
              states: [{ domain: "need", dimension: "connection", state: "I feel a quiet pull toward company." }],
            },
            provenance: { provider: "fixture", modelId: "fixture-intero", providerRequestId: request.clientRequestId },
          };
        }
        throw new Error(`unexpected model call: ${request.clientRequestId}`);
      },
    };

    const makeService = () => createLivedNowService({
      livedNowStore,
      worldStore,
      identityStore,
      semanticStateStore,
      memoryStore,
      situatedLifeStore,
      modelAdapter,
    });

    const service = makeService();
    const first = await service.ensure({ threadId: thread.threadId, at: "2026-10-18T06:00:00.000Z" });
    assert.equal(first.location.placeRef, home.ref);

    // Non-vacuous check on thresholdOnly:
    // 1. A genuine threshold crossing (home 10:00 -> cafe 10:30) MUST bypass thresholdOnly: true.
    const stayLater = { ...first, establishedAt: "2026-10-18T10:00:00.000Z" };
    const cafeSit = {
      ...first,
      situationId: "sit_cafe_probe",
      establishedAt: "2026-10-18T10:30:00.000Z",
      location: { kind: "place", placeRef: cafe.ref },
      outwardActivity: "drinking coffee",
    };
    const beforeThreshold = interoceptionCalls.length;
    const crossed = await runLivedNowRegulationPulse({
      threadId: thread.threadId,
      previousSituation: stayLater,
      currentSituation: cafeSit,
      worldStore,
      livedNowStore,
      semanticStateStore,
      modelAdapter,
      thresholdOnly: true,
    });
    assert.equal(crossed.attention?.reason, "threshold", "thresholdOnly must pass genuine threshold crossings");
    assert.equal(interoceptionCalls.length, beforeThreshold + 1, "new threshold crossing must invoke body.interoception");

    // 2. A non-threshold attention event (e.g. attainment on returning from cafe -> home, or entering sleep)
    //    fires when thresholdOnly: false and is suppressed when thresholdOnly: true.
    const backHome = {
      ...first,
      situationId: "sit_home_return_probe",
      establishedAt: "2026-10-18T10:35:00.000Z",
      location: { kind: "place", placeRef: home.ref },
      wakefulness: "asleep",
      outwardActivity: "sleeping",
    };
    const nonThreshold = await runLivedNowRegulationPulse({
      threadId: thread.threadId,
      previousSituation: cafeSit,
      currentSituation: backHome,
      worldStore,
      livedNowStore,
      semanticStateStore,
      modelAdapter,
      thresholdOnly: false,
    });
    assert.ok(nonThreshold.attention !== null, "cafe -> home sleep transition should trigger regulation attention");
    assert.notEqual(nonThreshold.attention.reason, "threshold", "cafe -> home sleep transition should be non-threshold");
    const beforeSuppress = interoceptionCalls.length;
    const suppressed = await runLivedNowRegulationPulse({
      threadId: thread.threadId,
      previousSituation: cafeSit,
      currentSituation: backHome,
      worldStore,
      livedNowStore,
      semanticStateStore,
      modelAdapter,
      thresholdOnly: true,
    });
    assert.equal(suppressed.attention, null, "thresholdOnly must suppress non-threshold attention during cooldown");
    assert.equal(interoceptionCalls.length, beforeSuppress, "suppressed pulse must not invoke body.interoception");

    // Seed a recent body.interoception state at 10:30 and restart service.
    // Repeat unchangedPlannedPresent ensure calls inside the 60-minute window must not spam body.interoception.
    semanticStateStore.recordState({
      threadId: thread.threadId,
      domain: "need",
      dimension: "connection",
      target: null,
      state: "I feel a quiet pull toward company.",
      evidenceReferences: [first.situationId],
      asOf: "2026-10-18T10:30:00.000Z",
      supersedes: semanticStateStore.listCurrentState(thread.threadId)
        .find((s) => s.domain === "need" && s.dimension === "connection")?.stateId ?? null,
      provenance: {
        author: thread.threadId,
        authorType: "thread_cognition",
        policyId: "intrinsic_regulation_interpretation",
        policyVersion: "1",
        validator: "semantic_state_validator",
        validatorVersion: "1",
      },
      visibility: "restricted",
      staleness: "current",
    });

    const restarted = makeService();
    const callsBeforeBurst = interoceptionCalls.length;
    await restarted.ensure({ threadId: thread.threadId, at: "2026-10-18T10:40:00.000Z" });
    await restarted.ensure({ threadId: thread.threadId, at: "2026-10-18T10:50:00.000Z" });
    await restarted.ensure({ threadId: thread.threadId, at: "2026-10-18T11:00:00.000Z" });
    await restarted.ensure({ threadId: thread.threadId, at: "2026-10-18T11:15:00.000Z" });
    assert.ok(interoceptionCalls.length - callsBeforeBurst <= 1,
      "repeat unchangedPlannedPresent ensures inside 60 minutes must not re-fire body.interoception unless a drive newly crosses threshold");

    // Real transition at 16:05 -> 16:30 proceeds without cooldown blocking.
    const transit = await restarted.ensure({ threadId: thread.threadId, at: "2026-10-18T16:05:00.000Z" });
    assert.equal(transit.location.kind, "transit");
    const arrived = await restarted.ensure({ threadId: thread.threadId, at: "2026-10-18T16:30:00.000Z" });
    assert.equal(arrived.location.placeRef, cafe.ref);
  });
});
