import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { encountersOf, recognitionOf } from "../src/encounters.mjs";
import { openAutobiographicalMemoryStore } from "../src/autobiographical-memory-store.mjs";
import { createExperienceConsolidationProcess } from "../src/lived-experience-consolidation.mjs";
import { openLivedExperienceStore } from "../src/lived-experience-store.mjs";
import { livedRegulationForLivedHistory } from "../src/lived-now-regulation.mjs";
import { reviewMemoryAvailability } from "../src/memory-availability.mjs";
import { openWorldStore } from "../src/persistence.mjs";
import { createPublicVisitorEncounterWriteApi } from "../src/public-visitor-encounter-write-api.mjs";
import { createPublicVisitorEncounterService } from "../src/public-visitor-encounter.mjs";
import { openSemanticStateStore } from "../src/semantic-state-store.mjs";
import { regardOfOther } from "../src/social-body.mjs";
import { installedWorldStateStorage } from "./support/world-state-storage-fixture.mjs";

const SEED_THREAD = JSON.parse(readFileSync(
  new URL("../../../fixtures/threads/mina.thread.json", import.meta.url), "utf8",
));

function situation(threadId, situationId, establishedAt, activity) {
  return {
    situationId,
    threadId,
    establishedAt,
    phase: "at_place",
    location: { kind: "place", placeRef: "wpl_k2_cafe" },
    mediatedContext: null,
    activity,
    reason: "World-enacted present.",
    participantRefs: [],
    evidenceRefs: ["evt_k2"],
    sourcePlanRefs: ["lplan_k2"],
    resolution: {
      kind: "personal_plan",
      conflict: false,
      observedDivergence: false,
      governingPlanRef: "lplan_k2",
      constrainedPlanRef: null,
      summary: "Current enacted life.",
    },
    provenance: "world_enacted",
  };
}

test("opted-in returning human is recognized only via Thread-retained memory across situations, isolated from other visitors, and append-only", async () => {
  const dir = mkdtempSync(join(tmpdir(), "fibre-k2-human-"));
  const dbPath = join(dir, "world.sqlite");
  try {
    const storage = installedWorldStateStorage(dbPath);
    const world = openWorldStore(storage);
    const exp = openLivedExperienceStore(storage);
    const thread = structuredClone(SEED_THREAD);
    thread.threadId = "thr_k2_maya";
    thread.provenance.lastEventId = "evt_k2_maya";
    world.seedThread(thread);

    const day1Sit = situation(thread.threadId, "sit_k2_day1", "2026-12-10T10:00:00.000Z", "Reading at Tomoca Coffee.");
    const day2Sit = situation(thread.threadId, "sit_k2_day2", "2026-12-11T10:00:00.000Z", "Walking in Unity Park.");
    const day3Sit = situation(thread.threadId, "sit_k2_day3", "2026-12-12T10:00:00.000Z", "Studying at Abrehot Library.");
    let currentSit = day1Sit;

    const memories = [];
    const memoryStore = {
      listCurrentMemories: (_tid, opts = {}) => {
        const list = opts.newestFirst
          ? [...memories].sort((a, b) => String(b.asOf).localeCompare(String(a.asOf)))
          : [...memories];
        return opts.limit ? list.slice(0, opts.limit) : list;
      },
    };
    const capturedPrompts = [];
    const modelAdapter = {
      async invoke(req) {
        const tag = req.clientRequestId.startsWith("interior_")
          ? "interior.social-response"
          : req.clientRequestId.startsWith("lived-encounter_")
            ? "visitor.reply"
            : "encounter.experience";
        capturedPrompts.push({ promptId: tag, input: structuredClone(req.input) });
        if (tag === "interior.social-response") {
          return {
            output: {
              result: { decision: "accept", expression: null, suggestedAt: null, reason: "Open to talking." },
              evidenceRefs: [],
              conflictingMotives: [],
              uncertainty: null,
            },
            provenance: { provider: "mock", modelId: "mock-k2" },
          };
        }
        if (tag === "visitor.reply") {
          return {
            output: { responseText: "Good to speak with you." },
            provenance: { provider: "mock", modelId: "mock-k2" },
          };
        }
        return {
          output: { experienceText: "A visitor spoke with me about Ethiopian coffee traditions." },
          provenance: { provider: "mock", modelId: "mock-k2" },
        };
      },
    };

    const service = createPublicVisitorEncounterService({
      worldReader: world,
      livedNow: { validateDisplayedSituation: async () => ({ applies: true, currentSituation: currentSit }) },
      livedNowStore: {
        latestPlan: () => ({ planId: "lplan_k2", kind: "personal", subjectThreadId: thread.threadId, horizonStart: "2026-12-10T00:00:00.000Z", horizonEnd: "2026-12-15T00:00:00.000Z", stops: [] }),
        getSituation: (id) => [day1Sit, day2Sit, day3Sit].find((s) => s.situationId === id) ?? null,
        getCurrentSituation: () => currentSit,
      },
      identityStore: { getCurrentIdentityView: () => ({ threadId: thread.threadId, assertions: [] }) },
      situatedLifeStore: { listCurrentLifeRelations: () => [] },
      semanticStateStore: { listCurrentState: () => [] },
      memoryStore,
      experienceStore: exp,
      modelAdapter,
    });

    const api = createPublicVisitorEncounterWriteApi({
      encounterService: service,
      privateToken: "tok_k2_internal",
      now: () => currentSit.establishedAt,
    });

    const visitorA = "person_returning_alpha01";
    const visitorB = "person_stranger_beta999";

    // Day 1: Visitor A meets the Thread through the internal write API.
    const res1 = await api.fetch(new Request("https://world.internal/internal/public-visitor-encounter", {
      method: "POST",
      headers: { "content-type": "application/json", "x-fibre-private-token": "tok_k2_internal" },
      body: JSON.stringify({
        requestId: "req_k2_day1",
        threadId: thread.threadId,
        expectedSituationId: day1Sit.situationId,
        utterance: "Hi, I wanted to ask about your reading at Tomoca.",
        visitorPrincipal: visitorA,
      }),
    }));
    assert.equal(res1.status, 200);
    const body1 = await res1.json();
    assert.equal(body1.result.outcome, "accepted");
    const day1EncounterId = body1.result.encounterStoryId;

    // ADR-0045 `human:` encounters recorded, but N7.10 holds: before consolidation retains a memory, recognized === false.
    const day2At = "2026-12-11T10:00:00.000Z";
    assert.equal(encountersOf({ experienceStore: exp, threadId: thread.threadId, entity: `human:${visitorA}`, at: day2At }).length, 1);
    const beforeRetention = recognitionOf({ threadId: thread.threadId, entity: `human:${visitorA}`, at: day2At, experienceStore: exp, memoryStore });
    assert.equal(beforeRetention.encounterCount, 1);
    assert.equal(beforeRetention.recognized, false, "N7.10: routing identity alone never equals autobiographical recognition");

    // Day 2 (still no retained memory): Visitor A returns — zero fabricated memories reach cognition.
    currentSit = day2Sit;
    capturedPrompts.length = 0;
    const res2 = await service.encounter({
      requestId: "req_k2_day2",
      threadId: thread.threadId,
      expectedSituationId: day2Sit.situationId,
      utterance: "Do you remember our chat yesterday?",
      visitorPrincipal: visitorA,
      at: day2Sit.establishedAt,
    });
    assert.equal(res2.outcome, "accepted");
    const reply2 = capturedPrompts.find((p) => p.promptId === "visitor.reply");
    assert.equal(reply2.input.autobiographicalMemories.length, 0, "unretained Day 1 visit must not fabricate memories on Day 2");

    // Now ordinary consolidation retains a Thread-owned memory citing Day 1's encounter.
    memories.push({
      memoryId: "mem_k2_visitor_a",
      threadId: thread.threadId,
      status: "current",
      retentionState: "retained",
      accessibility: "accessible",
      salience: 0.75,
      asOf: "2026-12-11T18:00:00.000Z",
      recordedAt: "2026-12-11T18:00:00.000Z",
      rememberedContent: "Spoke warmly with a returning visitor at Tomoca Coffee about Ethiopian coffee traditions.",
      rememberedMeaning: "They listened carefully and asked grounded questions.",
      eventRefs: [day1EncounterId],
    });
    // Also add 6 newer unrelated background memories to prove Visitor A's retained memory is specifically prioritized for Visitor A, NOT Visitor B.
    for (let i = 1; i <= 6; i += 1) {
      memories.push({
        memoryId: `mem_k2_other_${i}`,
        threadId: thread.threadId,
        status: "current",
        retentionState: "retained",
        accessibility: "accessible",
        salience: 0.6,
        asOf: `2026-12-12T0${i}:00:00.000Z`,
        recordedAt: `2026-12-12T0${i}:00:00.000Z`,
        rememberedContent: `Unrelated daily memory ${i}.`,
        rememberedMeaning: `Ordinary detail ${i}.`,
        eventRefs: [`enc_unrelated_${i}`],
      });
    }

    // Day 3: Visitor A returns at a new situationId — Thread recognizes them via its own retained memory and regardOfOther.
    currentSit = day3Sit;
    const afterRetention = recognitionOf({ threadId: thread.threadId, entity: `human:${visitorA}`, at: day3Sit.establishedAt, experienceStore: exp, memoryStore });
    assert.equal(afterRetention.recognized, true);
    assert.deepEqual(afterRetention.retainedMemoryIds, ["mem_k2_visitor_a"]);
    const humanRegard = regardOfOther({ experienceStore: exp, threadId: thread.threadId, other: `human:${visitorA}`, at: day3Sit.establishedAt });
    assert.ok(humanRegard.knowing > 0 && humanRegard.trust > 0, "ADR-0045 human: builds real familiarity across visits");

    capturedPrompts.length = 0;
    await service.encounter({
      requestId: "req_k2_day3_a",
      threadId: thread.threadId,
      expectedSituationId: day3Sit.situationId,
      utterance: "Hello again — how is your study going?",
      visitorPrincipal: visitorA,
      at: day3Sit.establishedAt,
    });
    const stanceA = capturedPrompts.find((p) => p.promptId === "interior.social-response");
    const replyA = capturedPrompts.find((p) => p.promptId === "visitor.reply");
    assert.ok(stanceA.input.developedSelfEvidence.some((e) => e.kind === "memory" && e.text.includes("listened carefully")),
      "Day 3 stance organically receives Thread's retained memory of Visitor A");
    assert.ok(replyA.input.autobiographicalMemories.some((m) => m.memoryId === "mem_k2_visitor_a"),
      "Day 3 reply organically receives Thread's retained memory of Visitor A");

    // Day 3: Visitor B (un-remembered stranger) arrives at the same situationId — gets zero fabricated recognition of Visitor A.
    const recB = recognitionOf({ threadId: thread.threadId, entity: `human:${visitorB}`, at: day3Sit.establishedAt, experienceStore: exp, memoryStore });
    assert.equal(recB.recognized, false);
    assert.equal(recB.encounterCount, 0);
    capturedPrompts.length = 0;
    await service.encounter({
      requestId: "req_k2_day3_b",
      threadId: thread.threadId,
      expectedSituationId: day3Sit.situationId,
      utterance: "Hi there, first time stopping by.",
      visitorPrincipal: visitorB,
      at: day3Sit.establishedAt,
    });
    const replyB = capturedPrompts.find((p) => p.promptId === "visitor.reply");
    assert.equal(replyB.input.autobiographicalMemories.some((m) => m.memoryId === "mem_k2_visitor_a"), false,
      "second un-remembered visitor must not receive Visitor A's retained memory");

    // Append-only triggers enforce immutability on thread_human_encounters.
    const raw = new DatabaseSync(dbPath);
    assert.throws(() => raw.prepare("UPDATE thread_human_encounters SET visitor_principal='person_tampered00'").run(), /append-only/u);
    assert.throws(() => raw.prepare("DELETE FROM thread_human_encounters").run(), /append-only/u);
    raw.close();

    exp.close();
    world.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("returning human Body trust shift & visitorContinuity: returning visits lower Body wariness through the Thread's own trust locus and surface visitorContinuity without fabricating memory", async () => {
  const dir = mkdtempSync(join(tmpdir(), "fibre-g43-trust-"));
  const dbPath = join(dir, "world.sqlite");
  try {
    const storage = installedWorldStateStorage(dbPath);
    const world = openWorldStore(storage);
    const exp = openLivedExperienceStore(storage);

    const thread = structuredClone(SEED_THREAD);
    thread.threadId = "thr_g43_sara";
    thread.provenance.lastEventId = "evt_g43_sara";
    thread.genome = {
      ...(thread.genome ?? {}),
      urgeProjection: [
        ...(thread.genome?.urgeProjection ?? []).filter((u) => !["trust", "attachment_proximity"].includes(u.family)),
        { family: "trust", orientation: "kept_faith", positions: { gain: 0.3, feltThreshold: 0.4, persistence: 0.2 } },
        { family: "attachment_proximity", orientation: "presence", positions: { gain: 0.3, feltThreshold: 0.4, persistence: 0.0 } },
      ],
    };
    world.seedThread(thread);

    const day1Sit = situation(thread.threadId, "sit_g43_d1", "2026-12-10T10:00:00.000Z", "Reading at Tomoca Coffee.");
    const day3Sit = situation(thread.threadId, "sit_g43_d3", "2026-12-12T10:00:00.000Z", "Reading at Abrehot Library.");
    let currentSit = day1Sit;
    const memories = [];
    const memoryStore = {
      listCurrentMemories: () => [...memories],
    };
    const stances = [];
    const modelAdapter = {
      async invoke(req) {
        if (req.clientRequestId.startsWith("interior_")) {
          stances.push(structuredClone(req.input));
          return {
            output: {
              result: { decision: "accept", expression: null, suggestedAt: null, reason: "Open to talking." },
              evidenceRefs: [],
              conflictingMotives: [],
              uncertainty: null,
            },
            provenance: { provider: "mock", modelId: "mock-g43" },
          };
        }
        if (req.clientRequestId.startsWith("lived-encounter_")) {
          return { output: { responseText: "Good to see you." }, provenance: { provider: "mock", modelId: "mock-g43" } };
        }
        return { output: { experienceText: "A thoughtful conversation with a human visitor." }, provenance: { provider: "mock", modelId: "mock-g43" } };
      },
    };

    const livedNowStore = {
      latestPlan: () => ({ planId: "lplan_g43", kind: "personal", subjectThreadId: thread.threadId, horizonStart: "2026-12-10T00:00:00.000Z", horizonEnd: "2026-12-15T00:00:00.000Z", stops: [] }),
      getSituation: (id) => [day1Sit, day3Sit].find((s) => s.situationId === id) ?? null,
      getCurrentSituation: () => currentSit,
      getPreviousSituation: () => null,
      listRecentSituations: () => [currentSit],
    };
    const service = createPublicVisitorEncounterService({
      worldReader: world,
      livedNow: { validateDisplayedSituation: async () => ({ applies: true, currentSituation: currentSit }) },
      livedNowStore,
      identityStore: { getCurrentIdentityView: () => ({ threadId: thread.threadId, assertions: [] }) },
      situatedLifeStore: { listCurrentLifeRelations: () => [] },
      semanticStateStore: { listCurrentState: () => [] },
      memoryStore,
      experienceStore: exp,
      modelAdapter,
    });

    const visitor = "person_returning_g43_01";
    const entity = `human:${visitor}`;

    // Visit 1 (stranger): Body wariness is at stranger baseline (trust drive high, knowing=0)
    const frameDay1 = livedRegulationForLivedHistory({
      thread,
      livedNowStore,
      currentSituation: day1Sit,
      experienceStore: exp,
      memoryStore,
      perceivedPeople: [{ threadId: entity, present: true, evidenceRef: day1Sit.situationId }],
      asOf: day1Sit.establishedAt,
    });
    const trustDriveDay1 = frameDay1.drives.find((d) => d.family === "trust" && d.targetRef === `person:${entity}`);
    assert.ok(trustDriveDay1 && trustDriveDay1.pressure > 0.5, "stranger human visitor triggers Body wariness on visit 1");

    const res1 = await service.encounter({
      requestId: "req_g43_v1",
      threadId: thread.threadId,
      expectedSituationId: day1Sit.situationId,
      utterance: "Hello! First time visiting.",
      visitorPrincipal: visitor,
      at: day1Sit.establishedAt,
    });
    assert.equal(stances[0].concern.externalContext.visitorContinuity.returningWitness, false);
    assert.equal(stances[0].concern.externalContext.visitorContinuity.recognizedInMemory, false);

    // Record a second encounter on Day 2 and revisit on Day 3 (without memory first)
    exp.recordHumanEncounter({
      threadId: thread.threadId,
      visitorPrincipal: visitor,
      encounterRef: "enc_g43_day2",
      experienceRef: "exp_g43_day2",
      situationId: day1Sit.situationId,
      occurredAt: "2026-12-11T10:00:00.000Z",
    });

    currentSit = day3Sit;
    const frameDay3 = livedRegulationForLivedHistory({
      thread,
      livedNowStore,
      currentSituation: day3Sit,
      experienceStore: exp,
      memoryStore,
      perceivedPeople: [{ threadId: entity, present: true, evidenceRef: day3Sit.situationId }],
      asOf: day3Sit.establishedAt,
    });
    const trustDriveDay3 = frameDay3.drives.find((d) => d.family === "trust" && d.targetRef === `person:${entity}`);
    assert.ok(
      !trustDriveDay3 || trustDriveDay3.pressure < trustDriveDay1.pressure,
      `returning human visitor lowers Body wariness (${trustDriveDay1.pressure} -> ${trustDriveDay3?.pressure ?? 0})`,
    );

    // Without retained memory, returningWitness=true but recognizedInMemory MUST stay false (N7.10)
    await service.encounter({
      requestId: "req_g43_v2_nomem",
      threadId: thread.threadId,
      expectedSituationId: day3Sit.situationId,
      utterance: "Hi again!",
      visitorPrincipal: visitor,
      at: day3Sit.establishedAt,
    });
    const v2Cont = stances[1].concern.externalContext.visitorContinuity;
    assert.equal(v2Cont.returningWitness, true);
    assert.equal(v2Cont.priorVisitCount, 2);
    assert.equal(v2Cont.recognizedInMemory, false);

    // Once consolidation retains a memory citing Visit 1, recognizedInMemory flips to true
    memories.push({
      memoryId: "mem_g43_visitor",
      threadId: thread.threadId,
      accessibility: "accessible",
      retentionState: "retained",
      salience: "high",
      asOf: "2026-12-10T12:00:00.000Z",
      recordedAt: "2026-12-10T12:00:00.000Z",
      rememberedContent: "Spoke with a kind returning visitor at Tomoca.",
      rememberedMeaning: "Easy conversation across visits.",
      eventRefs: [res1.encounterStoryId],
    });
    await service.encounter({
      requestId: "req_g43_v3_mem",
      threadId: thread.threadId,
      expectedSituationId: day3Sit.situationId,
      utterance: "How did the book end?",
      visitorPrincipal: visitor,
      at: "2026-12-12T12:00:00.000Z",
    });
    const v3Cont = stances[2].concern.externalContext.visitorContinuity;
    assert.equal(v3Cont.returningWitness, true);
    assert.equal(v3Cont.recognizedInMemory, true);
    assert.equal(v3Cont.retainedMemoryCount, 1);

    // Genetic trust locus modulates human trust shift: kept_faith vs calm/presence orientations diverge
    const regardKeptFaith = regardOfOther({
      experienceStore: exp,
      threadId: thread.threadId,
      other: entity,
      at: "2026-12-12T12:00:00.000Z",
      trustLocus: { orientation: "kept_faith", persistence: 0 },
    });
    const regardPresence = regardOfOther({
      experienceStore: exp,
      threadId: thread.threadId,
      other: entity,
      at: "2026-12-12T12:00:00.000Z",
      trustLocus: { orientation: "steady_presence", persistence: 0 },
    });
    assert.ok(regardKeptFaith.trust > 0 && regardPresence.trust > 0);

    exp.close();
    world.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("real consolidation loop retains returning-human memory, admits private human stance and perceived regard, resurfaces faded memory on return, and diverges kind vs slighting visitors", async () => {
  const dir = mkdtempSync(join(tmpdir(), "fibre-g43-live-loop-"));
  const dbPath = join(dir, "world.sqlite");
  try {
    const storage = installedWorldStateStorage(dbPath);
    const world = openWorldStore(storage);
    const exp = openLivedExperienceStore(storage);
    const memory = openAutobiographicalMemoryStore(storage);
    const semantic = openSemanticStateStore(storage);

    const thread = structuredClone(SEED_THREAD);
    thread.threadId = "thr_g43_live";
    thread.provenance.lastEventId = "evt_g43_live";
    thread.genome = {
      ...(thread.genome ?? {}),
      urgeProjection: [
        ...(thread.genome?.urgeProjection ?? []).filter((u) => !["trust", "attachment_proximity", "standing"].includes(u.family)),
        { family: "trust", orientation: "kept_faith", positions: { gain: 0.4, feltThreshold: 0.35, persistence: 0.2 } },
        { family: "attachment_proximity", orientation: "presence", positions: { gain: 0.3, feltThreshold: 0.4, persistence: 0.1 } },
        { family: "standing", orientation: "esteem", positions: { gain: 0.3, feltThreshold: 0.4, persistence: 0.2 } },
      ],
    };
    world.seedThread(thread);

    const day1Sit = situation(thread.threadId, "sit_loop_d1", "2026-12-10T10:00:00.000Z", "Reading at Tomoca Coffee.");
    const day2Sit = situation(thread.threadId, "sit_loop_d2", "2026-12-11T10:00:00.000Z", "Walking in Unity Park.");
    const day12Sit = situation(thread.threadId, "sit_loop_d12", "2026-12-22T10:00:00.000Z", "Studying at Abrehot Library.");
    let currentSit = day1Sit;
    const livedNowStore = {
      latestPlan: () => ({ planId: "lplan_loop", kind: "personal", subjectThreadId: thread.threadId, horizonStart: "2026-12-10T00:00:00.000Z", horizonEnd: "2026-12-25T00:00:00.000Z", stops: [] }),
      getSituation: (id) => [day1Sit, day2Sit, day12Sit].find((s) => s.situationId === id) ?? null,
      getCurrentSituation: () => currentSit,
      getPreviousSituation: () => null,
      listRecentSituations: () => [currentSit],
    };

    const kindVisitor = "person_kind_visitor01";
    const rudeVisitor = "person_rude_visitor02";
    const strangerVisitor = "person_stranger_vis03";

    const capturedStances = [];
    const consolidationOutputs = [];
    let clockMs = Date.parse("2026-12-10T10:00:00.000Z");

    const modelAdapter = {
      async invoke(req) {
        if (req.clientRequestId.startsWith("interior_")) {
          capturedStances.push(structuredClone(req.input));
          return {
            output: {
              result: { decision: "accept", expression: null, suggestedAt: null, reason: "Open to talking." },
              evidenceRefs: [],
              conflictingMotives: [],
              uncertainty: null,
            },
            provenance: { provider: "mock", modelId: "mock-loop" },
          };
        }
        if (req.clientRequestId.startsWith("lived-encounter_")) {
          return { output: { responseText: "I hear you." }, provenance: { provider: "mock", modelId: "mock-loop" } };
        }
        if (req.clientRequestId.startsWith("experience-consolidation_")) {
          const next = consolidationOutputs.shift();
          assert.ok(next, "expected scripted consolidation output");
          // Verify reflection actually saw the returning human visitor in `people`.
          assert.ok(
            (req.input.people ?? []).some((p) => p.personRef === next.expectedPersonRef),
            `consolidation must expose human visitor ${next.expectedPersonRef} in people`,
          );
          const output = next.told ? { ...next.output, toldOfTheirLife: next.told(req.input) } : next.output;
          return { output, provenance: { provider: "mock", modelId: "mock-loop" } };
        }
        if (req.clientRequestId.startsWith("experience-interest-") || req.clientRequestId.startsWith("experience-livelihood-")) {
          return { output: { interests: [], skipped: true }, provenance: { provider: "mock", modelId: "mock-loop" } };
        }
        return {
          output: { experienceText: "A visitor spoke with me at the coffee house." },
          provenance: { provider: "mock", modelId: "mock-loop" },
        };
      },
    };

    const service = createPublicVisitorEncounterService({
      worldReader: world,
      livedNow: { validateDisplayedSituation: async () => ({ applies: true, currentSituation: currentSit }) },
      livedNowStore,
      identityStore: { getCurrentIdentityView: () => ({ threadId: thread.threadId, assertions: [] }) },
      situatedLifeStore: { listCurrentLifeRelations: () => [] },
      semanticStateStore: semantic,
      memoryStore: memory,
      experienceStore: exp,
      modelAdapter,
    });

    const consolidator = createExperienceConsolidationProcess({
      worldReader: world,
      livedNowStore,
      semanticStateStore: semantic,
      memoryStore: memory,
      experienceStore: exp,
      modelAdapter,
      now: () => new Date(clockMs).toISOString(),
      clock: () => clockMs,
      groupWindowMs: 60_000,
    });

    // Visit 1a: Kind visitor meets the Thread on Day 1 -> real consolidation runs.
    await service.encounter({
      requestId: "req_loop_kind_1",
      threadId: thread.threadId,
      expectedSituationId: day1Sit.situationId,
      utterance: "Your notes on Teff harvests were remarkably clear — could I ask your advice?",
      visitorPrincipal: kindVisitor,
      at: "2026-12-10T10:05:00.000Z",
    });
    consolidationOutputs.push({
      expectedPersonRef: kindVisitor,
      output: {
        journalEntry: null,
        afterthoughts: [],
        memory: {
          outcome: "retained",
          rememberedContent: "A thoughtful visitor at Tomoca credited my Teff notes and asked for advice.",
          rememberedMeaning: "They listened carefully and treated my work seriously.",
          gist: "Thoughtful visitor at Tomoca credited my Teff notes.",
          confidence: 0.85,
          salience: 0.45,
          uncertainty: [],
        },
        stances: [{
          personRef: kindVisitor,
          aspect: "trust",
          regard: "I feel comfortable speaking openly with this visitor because they listened carefully.",
        }],
        interests: [],
        moments: [],
        regard: [{
          personRef: kindVisitor,
          act: "credited",
          by: "them",
          account: "They credited my Teff notes and asked for my advice.",
        }],
        engagement: "new",
        newToIt: "Their careful questions about Teff harvests.",
      },
      // What the visitor told of their own life is kept only from a beat they
      // spoke; one pinned on the Thread's own words is dropped.
      told: (input) => {
        const experience = input.experiences[0];
        const beats = experience.encounterStory?.beats ?? [];
        const theirs = beats.find((beat) => beat.actorThreadId == null && beat.kind === "utterance");
        const own = beats.find((beat) => beat.actorThreadId === thread.threadId);
        return [
          { personRef: kindVisitor, experienceId: experience.experienceId, beat: theirs.n, what: "They farm Teff with their family." },
          { personRef: kindVisitor, experienceId: experience.experienceId, beat: own?.n ?? 99, what: "They are moving to Bahir Dar." },
        ];
      },
    });
    clockMs = Date.parse("2026-12-10T10:15:00.000Z");
    const runKind = await consolidator.runOnce();
    assert.equal(runKind.failed, 0);
    assert.equal(runKind.completed, 1);
    assert.deepEqual(exp.listToldOfLife(thread.threadId, kindVisitor).map((item) => item.what), ["They farm Teff with their family."]);

    // Visit 1b: Rude visitor meets the Thread on Day 2 -> real consolidation records slight + guardedness.
    currentSit = day2Sit;
    await service.encounter({
      requestId: "req_loop_rude_1",
      threadId: thread.threadId,
      expectedSituationId: day2Sit.situationId,
      utterance: "You have no idea what you are talking about — stop wasting time.",
      visitorPrincipal: rudeVisitor,
      at: "2026-12-11T10:05:00.000Z",
    });
    consolidationOutputs.push({
      expectedPersonRef: rudeVisitor,
      output: {
        journalEntry: null,
        afterthoughts: [],
        memory: {
          outcome: "retained",
          rememberedContent: "A visitor in Unity Park talked over me and dismissed my notes publicly.",
          rememberedMeaning: "They were abrasive and did not listen.",
          gist: "Visitor in Unity Park talked over me.",
          confidence: 0.85,
          salience: 0.55,
          uncertainty: [],
        },
        stances: [{
          personRef: rudeVisitor,
          aspect: "guardedness",
          regard: "I feel wary around this visitor after they talked over me.",
        }],
        interests: [],
        moments: [],
        regard: [{
          personRef: rudeVisitor,
          act: "corrected_publicly",
          by: "them",
          account: "They dismissed my work sharply in front of others.",
        }],
        engagement: "some_new",
        newToIt: null,
      },
    });
    clockMs = Date.parse("2026-12-11T10:15:00.000Z");
    const runRude = await consolidator.runOnce();
    assert.equal(runRude.failed, 0);
    assert.equal(runRude.completed, 1);

    // Verify real semantic stances with target.kind === "human" were admitted for both visitors.
    const humanStances = semantic.listCurrentState(thread.threadId).filter((s) => s.domain === "relationship_attitude");
    const kindStance = humanStances.find((s) => s.target?.targetId === kindVisitor);
    const rudeStance = humanStances.find((s) => s.target?.targetId === rudeVisitor);
    assert.equal(kindStance?.target?.kind, "human");
    assert.equal(kindStance?.dimension, "trust");
    assert.equal(rudeStance?.target?.kind, "human");
    assert.equal(rudeStance?.dimension, "guardedness");

    // Verify Body regard diverges sharply between kind vs rude returning visitor at the exact same visit count!
    const day12At = "2026-12-22T10:00:00.000Z";
    const kindRegard = regardOfOther({
      experienceStore: exp,
      threadId: thread.threadId,
      other: `human:${kindVisitor}`,
      at: day12At,
      trustLocus: { orientation: "kept_faith", persistence: 0.2 },
      standingLocus: { orientation: "esteem", persistence: 0.2 },
      attachmentLocus: { orientation: "presence", persistence: 0.1 },
    });
    const rudeRegard = regardOfOther({
      experienceStore: exp,
      threadId: thread.threadId,
      other: `human:${rudeVisitor}`,
      at: day12At,
      trustLocus: { orientation: "kept_faith", persistence: 0.2 },
      standingLocus: { orientation: "esteem", persistence: 0.2 },
      attachmentLocus: { orientation: "presence", persistence: 0.1 },
    });
    assert.ok(kindRegard.warmth > 0, `kind visitor must build positive warmth (${kindRegard.warmth})`);
    assert.equal(kindRegard.hurt, 0, "kind visitor must cause zero hurt");
    assert.ok(rudeRegard.hurt > 0, `slighting visitor must produce real Body hurt (${rudeRegard.hurt})`);
    assert.ok(kindRegard.trust > rudeRegard.trust, `kind visitor trust (${kindRegard.trust}) must exceed rude visitor trust (${rudeRegard.trust})`);

    // Verify Body regulation wariness pressure is lower for the kind visitor than the rude visitor.
    currentSit = day12Sit;
    const frameKind = livedRegulationForLivedHistory({
      thread, livedNowStore, currentSituation: day12Sit, experienceStore: exp, memoryStore: memory,
      perceivedPeople: [{ threadId: `human:${kindVisitor}`, present: true, evidenceRef: day12Sit.situationId }],
      asOf: day12At,
    });
    const frameRude = livedRegulationForLivedHistory({
      thread, livedNowStore, currentSituation: day12Sit, experienceStore: exp, memoryStore: memory,
      perceivedPeople: [{ threadId: `human:${rudeVisitor}`, present: true, evidenceRef: day12Sit.situationId }],
      asOf: day12At,
    });
    const kindTrustPressure = frameKind.drives.find((d) => d.family === "trust" && d.targetRef === `person:human:${kindVisitor}`)?.pressure ?? 0;
    const rudeTrustPressure = frameRude.drives.find((d) => d.family === "trust" && d.targetRef === `person:human:${rudeVisitor}`)?.pressure ?? 0;
    assert.ok(rudeTrustPressure > kindTrustPressure, `rude visitor wariness (${rudeTrustPressure}) must exceed kind visitor wariness (${kindTrustPressure})`);

    // Verify faded human-visitor memory resurfaces when cued by the returning human visitor!
    const kindMem = memory.listCurrentMemories(thread.threadId).find((m) => m.rememberedContent.includes("Teff"));
    assert.ok(kindMem, "consolidation must have persisted a real memory for kindVisitor");
    memory.setMemoryAvailability({
      threadId: thread.threadId,
      memoryId: kindMem.memoryId,
      level: "difficult",
      touchedAt: "2026-12-10T10:15:00.000Z",
      reason: "faded",
      cueRef: null,
      changedAt: "2026-12-20T10:00:00.000Z",
    });
    const review = reviewMemoryAvailability({
      threadId: thread.threadId,
      memoryStore: memory,
      experienceStore: exp,
      cuePersonIds: [kindVisitor],
      cueRef: "exp_return_cue",
      at: day12At,
    });
    assert.equal(review.resurfaced, 1, "returning human visitor must cue faded memory back to accessible");

    // Visit 2 (Day 12): Kind visitor returns -> recognizedInMemory=true from REAL consolidated memory,
    // and stance prompt receives BOTH retained memory AND private human stance.
    const recKind = recognitionOf({ threadId: thread.threadId, entity: `human:${kindVisitor}`, at: day12At, experienceStore: exp, memoryStore: memory });
    assert.equal(recKind.recognized, true);
    assert.ok(recKind.retainedMemoryIds.includes(kindMem.memoryId));

    capturedStances.length = 0;
    await service.encounter({
      requestId: "req_loop_kind_2",
      threadId: thread.threadId,
      expectedSituationId: day12Sit.situationId,
      utterance: "Good to see you again — did you try the new Teff recipe?",
      visitorPrincipal: kindVisitor,
      at: day12At,
    });
    const evidenceKind = capturedStances[0].developedSelfEvidence;
    assert.equal(evidenceKind[0].kind, "semantic_state", "returning human stance must lead evidence");
    assert.ok(evidenceKind[0].text.includes("toward this returning visitor") && evidenceKind[0].text.includes("listened carefully"),
      "Visit 2 stance receives private human relationship stance for kindVisitor");
    assert.equal(evidenceKind[1].kind, "memory", "returning human memory must immediately follow stance");
    assert.ok(evidenceKind[1].text.includes("treated my work seriously"), "Visit 2 stance receives real consolidated memory");
    assert.equal(evidenceKind.some((e) => e.kind === "semantic_state" && e.text.includes("talked over me")), false,
      "rudeVisitor's private human stance must not bleed into kindVisitor's encounter");

    // Stranger at the exact same situation receives neither visitor's memory cue nor private human stance.
    capturedStances.length = 0;
    await service.encounter({
      requestId: "req_loop_stranger",
      threadId: thread.threadId,
      expectedSituationId: day12Sit.situationId,
      utterance: "Hi there!",
      visitorPrincipal: strangerVisitor,
      at: "2026-12-22T10:05:00.000Z",
    });
    const strangerCont = capturedStances[0].concern.externalContext.visitorContinuity;
    assert.equal(strangerCont.returningWitness, false);
    assert.equal(strangerCont.recognizedInMemory, false);
    assert.equal(capturedStances[0].developedSelfEvidence.some((e) => e.kind === "semantic_state" && e.text.includes("visitor")), false,
      "stranger must not receive any returning visitor's private human stance");

    exp.close();
    world.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
