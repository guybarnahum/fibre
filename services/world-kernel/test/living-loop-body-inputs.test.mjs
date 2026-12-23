// Role in Fibre: Living Loop cognition input invariants — verifies that legacy
// `genome.textualTraits` (`stableTendencies`) never bypasses the Body into
// perception, glance, interest, livelihood, or journal cognition, and that
// encounter attention & immediate experience receive felt Body lines.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";

import { DEFAULT_ORGANISM_POLICY } from "#core/src/organism-policy.mjs";
import { installedWorldStateStorage } from "./support/world-state-storage-fixture.mjs";
import { openWorldStore } from "../src/persistence.mjs";
import { openLivedExperienceStore } from "../src/lived-experience-store.mjs";
import { createLivedExperienceTables } from "../src/lived-experience-schema.mjs";
import { configureWorldOrganismPolicy } from "../src/lived-now-regulation.mjs";
import { createWorldArrivalPerception } from "../src/world-arrival-perception.mjs";
import { createPublicVisitorEncounterService } from "../src/public-visitor-encounter.mjs";
import { appraiseEncounterAttention } from "../src/lived-encounter-attention.mjs";
import { formThreadEncounterExperience } from "../src/lived-thread-experience-cognition.mjs";
import { appraiseGlance } from "../src/scene-glance.mjs";
import { formFormativeInterests } from "../src/thread-interests.mjs";
import { formThreadJournalProfile } from "../src/thread-journal-book.mjs";

const MINA = JSON.parse(readFileSync(new URL("../../../fixtures/threads/mina.thread.json", import.meta.url), "utf8"));

const THREAD = Object.freeze({
  threadId: "thr_living_loop_01",
  identity: {
    name: "Selamawit Bekele",
    birthDate: "1996-05-12",
    selfDescription: "A bookbinder and woodworker in Addis Ababa.",
    culture: ["Ethiopian"],
  },
  genome: {
    textualTraits: { shortcutTrait: "NEVER_LEAK_DIRECT_TRAIT_INTO_COGNITION" },
    runtimeBaselines: {},
  },
  currentState: {
    selfModel: "I spend my afternoons repairing spines and listening to radio broadcasts.",
    unresolvedIntentions: [],
  },
});

const SITUATION = Object.freeze({
  situationId: "sit_living_loop_01",
  threadId: THREAD.threadId,
  establishedAt: "2026-12-21T10:00:00.000Z",
  location: { kind: "place", placeRef: "wpl_cafe_01" },
  outwardActivity: "drinking coffee",
  activity: "drinking coffee at the corner table",
});

const STORY = Object.freeze({
  encounterId: "enc_living_loop_01",
  occurredAt: "2026-12-21T10:05:00.000Z",
  story: {
    setting: "A lively café near Piassa.",
    beats: [{ kind: "action", actorThreadId: "thr_other_01", text: "Someone sets down a bundle of cedar strips." }],
  },
});

test("encounter attention and immediate experience carry felt Body lines and never leak genome.textualTraits", async () => {
  const captured = [];
  const body = ["Talking has begun to tire you a little.", "You are hungry for something to make or do."];
  const attentionAdapter = {
    async invoke(req) {
      captured.push(req.input);
      return {
        output: { outcome: "noticed", experienceText: "I looked up at the cedar strips.", passedReason: null },
        provenance: { provider: "stub", modelId: "stub-v1" },
      };
    },
  };
  await appraiseEncounterAttention({
    thread: THREAD,
    situation: SITUATION,
    encounterStory: STORY,
    body,
    modelAdapter: attentionAdapter,
  });
  assert.equal(Object.hasOwn(captured[0].thread, "stableTendencies"), false);
  assert.deepEqual(captured[0].body, body);

  const experienceAdapter = {
    async invoke(req) {
      captured.push(req.input);
      return {
        output: { experienceText: "The smell of cut cedar cut through my tiredness." },
        provenance: { provider: "stub", modelId: "stub-v1" },
      };
    },
  };
  await formThreadEncounterExperience({
    thread: THREAD,
    situation: SITUATION,
    encounterStory: STORY,
    body,
    modelAdapter: experienceAdapter,
  });
  assert.equal(Object.hasOwn(captured[1].thread, "stableTendencies"), false);
  assert.deepEqual(captured[1].body, body);
});

test("glance, formative interest, and journal cognition never leak legacy genome.textualTraits", async () => {
  const inputs = [];
  await appraiseGlance({
    thread: THREAD,
    situation: SITUATION,
    venueName: "Piassa Café",
    items: [{ ref: "wpl_item_1", kind: "book", title: "Carpentry Notes" }],
    body: ["You are in good spirits."],
    modelAdapter: {
      async invoke(req) {
        inputs.push(req.input);
        return {
          output: { focus: 0, noticed: "A small manual on joinery." },
          provenance: { provider: "stub", modelId: "stub-v1" },
        };
      },
    },
  });
  await formFormativeInterests({
    thread: THREAD,
    memories: [{ memoryId: "mem_1", salience: 0.85, rememberedContent: "Planed cedar planks." }],
    experienceStore: {
      hasFormedInterests: () => false,
      recordInterest: () => ({ inserted: true }),
    },
    asOf: "2026-12-21T10:10:00.000Z",
    modelAdapter: {
      async invoke(req) {
        inputs.push(req.input);
        return {
          output: {
            interests: [{
              subject: "Woodworking",
              draw: "Hands-on joinery.",
              selfImage: "Someone who builds sturdy things.",
              openQuestions: [],
              standing: null,
              evidenceRefs: ["mem_1"],
            }],
          },
          provenance: { provider: "stub", modelId: "stub-v1" },
        };
      },
    },
  });
  await formThreadJournalProfile({
    thread: THREAD,
    modelAdapter: {
      async invoke(req) {
        inputs.push(req.input);
        return {
          output: { title: "Bench Notes", presentationStyle: "notebook", aestheticNote: "Unruled cream pages." },
          provenance: { provider: "stub", modelId: "stub-v1" },
        };
      },
    },
  });
  assert.equal(inputs.length, 3);
  for (const input of inputs) {
    assert.equal(Object.hasOwn(input.thread, "stableTendencies"), false);
    assert.equal(JSON.stringify(input).includes("NEVER_LEAK_DIRECT_TRAIT_INTO_COGNITION"), false);
  }
});

test("adult book sitting records moving Body drives into thread_felt_ledger on the lived channel", async () => {
  const dir = mkdtempSync(join(tmpdir(), "fibre-adult-ledger-book-"));
  const storage = installedWorldStateStorage(join(dir, "world.sqlite"));
  const world = openWorldStore(storage);
  const experienceStore = openLivedExperienceStore(storage);
  try {
    const thread = structuredClone(MINA);
    thread.threadId = "thr_adult_ledger_reader";
    thread.provenance.lastEventId = "evt_adult_ledger_reader";
    world.seedThread(thread);
    const at = "2026-12-22T14:00:00.000Z";
    const arrival = {
      threadId: thread.threadId,
      situationId: "sit_adult_ledger_lib",
      establishedAt: at,
      provenance: "world_enacted",
      wakefulness: "awake",
      activity: "Arriving at the library.",
      location: { kind: "place", placeRef: "wpl_adult_ledger_lib" },
    };
    const livedNowStore = {
      getSituation: (id) => (id === arrival.situationId ? structuredClone(arrival) : null),
      getSituationAt: () => structuredClone(arrival),
      getPreviousSituation: () => null,
      listRecentSituations: () => [structuredClone(arrival)],
      threadLifeRests: () => false,
      getWorldPlace: () => ({
        affordances: ["Reading"],
        physicalVenue: { ref: "venue_adult_ledger_lib", displayName: "National Library" },
      }),
    };
    experienceStore.enqueueArrivalPerception({
      situationId: arrival.situationId,
      venueRef: "venue_adult_ledger_lib",
      dueAt: at,
      witnesses: [],
    });
    const work = {
      source: "gutenberg",
      sourceId: "adult-ledger-1",
      title: "The Crossing at Dawn",
      authors: [{ name: "A Writer" }],
      languages: ["en"],
      subjects: ["Navigation", "Tides"],
      textUrl: null,
      evidenceRef: "https://example.org/adult-ledger-1",
    };
    const catalogue = {
      async listWorks() { return [work]; },
      async fetchText() { return { bytes: new TextEncoder().encode("The boat pitched hard against the reef."), fetchedFrom: "fixture" }; },
      async readPassage() { return { text: "The boat pitched hard against the reef as Jonathan clung to the helm.", nextByte: 120 }; },
    };
    const process = createWorldArrivalPerception({
      experienceStore,
      livedNowStore,
      catalogue,
      worldReader: { getThread: () => structuredClone(thread) },
      semanticStateStore: { listCurrentState: () => [] },
      memoryStore: { listCurrentMemories: () => [] },
      modelAdapter: {
        async invoke({ input }) {
          if (input.glance) {
            return {
              output: { focus: 0, experienceText: "I picked up The Crossing at Dawn from the table.", passedReason: null },
              provenance: { provider: "fixture", modelId: "glance" },
            };
          }
          return {
            output: {
              experienceText: "The reef passage held my breath as Jonathan fought the current.",
              engagement: "new",
              people: [{ who: "Jonathan Ward", wants: "to clear the reef", fears: "the tide", happened: "in_danger", struck: "admire" }],
              questions: { answered: [], goneCold: [], opened: [] },
              keepReading: true,
            },
            provenance: { provider: "fixture", modelId: "reading" },
          };
        },
      },
      now: () => at,
    });
    const res = await process.runOnce();
    assert.equal(res.failed, 0, res.results[0]?.message ?? "arrival reading failed");
    const sittings = experienceStore.listReadingSittings(thread.threadId, "gutenberg:adult-ledger-1");
    assert.equal(sittings.length, 1);
    const ledger = experienceStore.listFeltLedger(thread.threadId);
    assert.ok(ledger.length > 0, "moving book sitting must append rows to thread_felt_ledger");
    assert.ok(ledger.every((row) => row.channel === "lived" && row.strength >= 0.2));
    assert.ok(
      ledger.some((row) => row.sourceRef === sittings[0].sittingId),
      "book sitting ledger rows cite the sitting ID",
    );
  } finally {
    configureWorldOrganismPolicy(DEFAULT_ORGANISM_POLICY);
    experienceStore.close();
    world.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("adult visitor turns record provocation and remorse in thread_felt_ledger on declined and accepted turns while quiet turns emit neither", async () => {
  const dir = mkdtempSync(join(tmpdir(), "fibre-adult-ledger-visit-"));
  const storage = installedWorldStateStorage(join(dir, "world.sqlite"));
  const world = openWorldStore(storage);
  const experienceStore = openLivedExperienceStore(storage);
  try {
    const thread = structuredClone(MINA);
    thread.threadId = "thr_adult_ledger_host";
    thread.provenance.lastEventId = "evt_adult_ledger_host";
    world.seedThread(thread);
    const sit = {
      situationId: "sit_adult_ledger_cafe",
      threadId: thread.threadId,
      establishedAt: "2026-12-22T14:00:00.000Z",
      phase: "at_place",
      location: { kind: "place", placeRef: "wpl_adult_ledger_cafe" },
      mediatedContext: null,
      activity: "Reading quietly at a corner table.",
      reason: "World enacted.",
      participantRefs: [],
      evidenceRefs: ["evt_adult_ledger_host"],
      sourcePlanRefs: ["lplan_adult_ledger"],
      resolution: {
        kind: "personal_plan",
        conflict: false,
        observedDivergence: false,
        governingPlanRef: "lplan_adult_ledger",
        constrainedPlanRef: null,
        summary: "Current enacted life.",
      },
      provenance: "world_enacted",
    };
    const policy = {
      ...DEFAULT_ORGANISM_POLICY,
      enabledFamilies: [...DEFAULT_ORGANISM_POLICY.enabledFamilies, "provocation", "remorse"],
      theirShoesAttitude: true,
    };
    configureWorldOrganismPolicy(policy);
    const livedNowStore = {
      validateDisplayedSituation: () => ({ applies: true, currentSituation: structuredClone(sit) }),
      getCurrentSituation: () => structuredClone(sit),
      getSituation: () => structuredClone(sit),
      getPreviousSituation: () => null,
      listRecentSituations: () => [structuredClone(sit)],
      latestPlan: () => null,
      threadLifeRests: () => false,
    };
    let turnMode = "quiet";
    const service = createPublicVisitorEncounterService({
      worldReader: { getThread: () => structuredClone(thread) },
      livedNow: { validateDisplayedSituation: () => ({ applies: true, currentSituation: structuredClone(sit) }) },
      livedNowStore,
      identityStore: { getCurrentIdentityView: (threadId) => ({ threadId, assertions: [] }) },
      situatedLifeStore: { listCurrentLifeRelations: () => [] },
      semanticStateStore: { listCurrentState: () => [] },
      memoryStore: { listCurrentMemories: () => [] },
      experienceStore,
      modelAdapter: {
        async invoke(call) {
          if (call.clientRequestId.startsWith("interior_")) {
            if (turnMode === "quiet") {
              return {
                output: { result: { decision: "decline", expression: "Busy right now.", suggestedAt: null, reason: "Reading.", happenings: [] }, evidenceRefs: [], conflictingMotives: [], uncertainty: null },
                provenance: { provider: "fixture", modelId: "stance" },
              };
            }
            if (turnMode === "pushed_decline") {
              return {
                output: {
                  result: {
                    decision: "decline",
                    expression: "I already told you no.",
                    suggestedAt: null,
                    reason: "They kept pushing.",
                    happenings: [{ who: "me", happened: "pressed_after_no", by: "them", account: "Kept pushing after a clear no." }],
                  },
                  evidenceRefs: [],
                  conflictingMotives: [],
                  uncertainty: null,
                },
                provenance: { provider: "fixture", modelId: "stance" },
              };
            }
            return {
              output: {
                result: {
                  decision: "accept",
                  expression: "Wait a moment.",
                  suggestedAt: null,
                  reason: "They made me feel guilty.",
                  happenings: [{ who: "me", happened: "guilted", by: "them", account: "Made me feel I had let them down." }],
                },
                evidenceRefs: [],
                conflictingMotives: [],
                uncertainty: null,
              },
              provenance: { provider: "fixture", modelId: "stance" },
            };
          }
          if (call.clientRequestId.startsWith("lived-encounter_")) {
            return { output: { responseText: "Alright, tell me what you meant." }, provenance: { provider: "fixture", modelId: "reply" } };
          }
          return { output: { experienceText: "Their guilt-tripping stung." }, provenance: { provider: "fixture", modelId: "exp" } };
        },
      },
      now: () => "2026-12-22T14:05:00.000Z",
    });

    // 1. Quiet declined turn writes no provocation or remorse rows
    await service.encounter({
      requestId: "req_quiet_01",
      threadId: thread.threadId,
      expectedSituationId: sit.situationId,
      visitorPrincipal: "person_visitor_quiet",
      utterance: "Hi there.",
      at: "2026-12-22T14:05:00.000Z",
    });
    const afterQuiet = experienceStore.listFeltLedger(thread.threadId);
    assert.equal(
      afterQuiet.some((row) => row.family === "provocation" || row.family === "remorse"),
      false,
      "quiet turn emits neither provocation nor remorse",
    );

    // 2. Accepted turn with guilt records remorse under the admitted experience ID
    turnMode = "guilted_accept";
    const accepted = await service.encounter({
      requestId: "req_guilted_02",
      threadId: thread.threadId,
      expectedSituationId: sit.situationId,
      visitorPrincipal: "person_visitor_guilt",
      utterance: "After everything I said, you're still shutting me out?",
      at: "2026-12-22T14:06:00.000Z",
    });
    const exp = experienceStore.getThreadEncounterAttention(thread.threadId, accepted.encounterStoryId)?.experience;
    const afterAccept = experienceStore.listFeltLedger(thread.threadId);
    assert.ok(
      afterAccept.some((row) => row.family === "remorse" && row.channel === "lived" && row.sourceRef === exp.experienceId),
      "accepted turn records remorse in thread_felt_ledger under experienceId",
    );

    // 3. Pushed declined turn records provocation on the lived channel under refusal encounter ID
    turnMode = "pushed_decline";
    const declined = await service.encounter({
      requestId: "req_pushed_03",
      threadId: thread.threadId,
      expectedSituationId: sit.situationId,
      visitorPrincipal: "person_visitor_pushy",
      utterance: "Come on, just tell me anyway.",
      at: "2026-12-22T14:07:00.000Z",
    });
    const afterDecline = experienceStore.listFeltLedger(thread.threadId);
    assert.ok(
      afterDecline.some((row) => row.family === "provocation" && row.channel === "lived" && row.sourceRef === declined.encounterStoryId),
      "declined pushed turn records provocation in thread_felt_ledger",
    );
  } finally {
    configureWorldOrganismPolicy(DEFAULT_ORGANISM_POLICY);
    experienceStore.close();
    world.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("schema install upgrades an empty legacy ROWID thread_felt_ledger to WITHOUT ROWID while keeping non-empty rows intact", () => {
  const dir = mkdtempSync(join(tmpdir(), "fibre-ledger-upgrade-"));
  const dbPath = join(dir, "world.sqlite");
  const storage = installedWorldStateStorage(dbPath);
  const world = openWorldStore(storage);
  const db = new DatabaseSync(dbPath);
  try {
    const thread = structuredClone(MINA);
    thread.threadId = "thr_ledger_upgrade";
    thread.provenance.lastEventId = "evt_ledger_upgrade";
    world.seedThread(thread);

    const legacyDdl = `
      DROP TABLE thread_felt_ledger;
      CREATE TABLE thread_felt_ledger (
        row_id TEXT PRIMARY KEY,
        thread_id TEXT NOT NULL,
        at TEXT NOT NULL,
        family TEXT NOT NULL,
        trigger_kind TEXT,
        target_kind TEXT,
        valence TEXT NOT NULL,
        strength REAL NOT NULL,
        channel TEXT NOT NULL,
        source_ref TEXT NOT NULL,
        recorded_at TEXT NOT NULL
      ) STRICT;
      CREATE INDEX idx_thread_felt_ledger_thread_at ON thread_felt_ledger(thread_id, at, row_id);
    `;

    // 1. Empty legacy ROWID table upgrades cleanly to WITHOUT ROWID on install
    db.exec(legacyDdl);
    createLivedExperienceTables(db);
    const upgradedSql = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='thread_felt_ledger'").get().sql;
    assert.match(upgradedSql, /WITHOUT\s+ROWID/iu, "empty legacy thread_felt_ledger should upgrade to WITHOUT ROWID");

    // 2. Non-empty legacy ROWID table keeps all rows untouched
    db.exec(legacyDdl);
    db.prepare(`INSERT INTO thread_felt_ledger(row_id,thread_id,at,family,trigger_kind,target_kind,valence,strength,channel,source_ref,recorded_at)
      VALUES ('flr_keep','thr_ledger_upgrade','2026-12-22T10:00:00.000Z','exploration',NULL,'self','satisfied',0.6,'lived','ep_1','2026-12-22T10:00:00.000Z')`).run();
    createLivedExperienceTables(db);
    const keptCount = db.prepare("SELECT COUNT(*) AS n FROM thread_felt_ledger").get().n;
    assert.equal(keptCount, 1, "non-empty legacy thread_felt_ledger must never drop rows");
  } finally {
    db.close();
    world.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
