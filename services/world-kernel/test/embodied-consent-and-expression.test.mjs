import test from "node:test";
import assert from "node:assert/strict";
import { expressLaterContact } from "../src/lived-contact-cognition.mjs";
import { respondToLivedEncounter } from "../src/lived-encounter-cognition.mjs";
import { formVisitorMeetingStance } from "../src/lived-meeting-cognition.mjs";

const THREAD = Object.freeze({
  threadId: "thr_embodied_body_test_001",
  version: 1,
  identity: {
    name: "Tigist Alemayehu",
    selfDescription: "A thoughtful reader in Addis Ababa.",
  },
  currentState: {
    selfModel: "I pace my energy and value genuine conversation.",
    unresolvedIntentions: [],
  },
});

const SITUATION = Object.freeze({
  situationId: "sit_embodied_001",
  threadId: THREAD.threadId,
  establishedAt: "2026-12-12T08:00:00.000Z",
  location: { kind: "place", placeRef: "wpl_abrehot" },
  activity: "Reading quietly",
  outwardActivity: "reading",
  wakefulness: "awake",
  presenceMode: "physical",
});

test("ADR-0046 embodied consent, contact messages, and visitor replies receive felt Body lines", async () => {
  const captured = [];
  const adapter = {
    async invoke(req) {
      captured.push(req);
      if (req.responseSchema?.required?.includes("result")) {
        return {
          output: {
            result: {
              decision: "decline",
              expression: "I am worn out from talking today; maybe another afternoon.",
              suggestedAt: null,
              reason: "Body social battery is spent.",
            },
            evidenceRefs: [],
            conflictingMotives: [],
            uncertainty: null,
          },
          provenance: { provider: "test", modelId: "test-model" },
        };
      }
      if (req.responseSchema?.required?.includes("messageText")) {
        return {
          output: { messageText: "Thinking of you — still resting after a long afternoon.", meetingIntent: "none" },
          provenance: { provider: "test", modelId: "test-model" },
        };
      }
      return {
        output: { responseText: "Hello — I am a bit quiet today, just finishing a page." },
        provenance: { provider: "test", modelId: "test-model" },
      };
    },
  };

  const feltLines = ["Talk has worn you out; you need quiet right now."];

  // 1. Visitor consent stance (interior.social-response)
  const stance = await formVisitorMeetingStance({
    threadId: THREAD.threadId,
    at: "2026-12-12T08:30:00.000Z",
    plan: null,
    situation: SITUATION,
    requestText: "Hi, do you have a minute to chat?",
    body: feltLines,
    sourceStores: {
      worldStore: { getThread: () => THREAD },
      identityStore: { getCurrentIdentityView: () => ({ threadId: THREAD.threadId, assertions: [] }) },
      semanticStateStore: { listCurrentState: () => [] },
      memoryStore: { listCurrentMemories: () => [] },
      situatedLifeStore: { listCurrentLifeRelations: () => [] },
      experienceStore: { listCurrentInterests: () => [], getCurrentLivelihood: () => null, listCurrentSkills: () => [] },
    },
    modelAdapter: adapter,
  });
  assert.equal(stance.decision, "decline");
  assert.deepEqual(captured[0].input.concern.externalContext.body, feltLines);

  // 2. Contact message expression (contact.message)
  await expressLaterContact({
    thread: THREAD,
    afterthoughts: [{ text: "Want to share a passage later." }],
    currentSituation: SITUATION,
    body: feltLines,
    candidate: {
      partyId: "thr_other_002",
      recipientKind: "thread",
      displayName: "Dawit",
      relationKind: "friend",
      relationshipFacts: [],
    },
    privateDecision: { decision: "contact", recipientPartyId: "thr_other_002", reason: "Check in" },
    modelAdapter: adapter,
  });
  assert.deepEqual(captured[1].input.body, feltLines);
  assert.equal(captured[1].cacheThrough, "autobiographicalMemories");

  // 3. Visitor reply expression (visitor.reply)
  await respondToLivedEncounter({
    livedContext: {
      thread: THREAD,
      situation: SITUATION,
      semanticStates: [],
      memories: [],
    },
    encounter: { utterance: "What are you reading?", occurredAt: "2026-12-12T08:35:00.000Z" },
    body: feltLines,
    modelAdapter: adapter,
  });
  assert.deepEqual(captured[2].input.body, feltLines);
  assert.equal(captured[2].cacheThrough, "autobiographicalMemories");
});
