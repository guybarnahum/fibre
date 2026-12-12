import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { encountersOf, recognitionOf } from "../src/encounters.mjs";
import { openLivedExperienceStore } from "../src/lived-experience-store.mjs";
import { openWorldStore } from "../src/persistence.mjs";
import { createPublicVisitorEncounterWriteApi } from "../src/public-visitor-encounter-write-api.mjs";
import { createPublicVisitorEncounterService } from "../src/public-visitor-encounter.mjs";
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

test("K2 / N7.10: opted-in returning human is recognized only via Thread-retained memory across situations, isolated from other visitors, and append-only", async () => {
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
