// Role in Fibre: Living Loop cognition input invariants — verifies that legacy
// `genome.textualTraits` (`stableTendencies`) never bypasses the Body into
// perception, glance, interest, livelihood, or journal cognition, and that
// encounter attention & immediate experience receive felt Body lines.
import assert from "node:assert/strict";
import test from "node:test";

import { appraiseEncounterAttention } from "../src/lived-encounter-attention.mjs";
import { formThreadEncounterExperience } from "../src/lived-thread-experience-cognition.mjs";
import { appraiseGlance } from "../src/scene-glance.mjs";
import { formFormativeInterests } from "../src/thread-interests.mjs";
import { formThreadJournalProfile } from "../src/thread-journal-book.mjs";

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
