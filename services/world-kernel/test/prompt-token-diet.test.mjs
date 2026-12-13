import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { decideLaterContact } from "../src/lived-contact-cognition.mjs";
import { formSocialEncounterRequest } from "../src/lived-meeting-cognition.mjs";

const MINA = JSON.parse(readFileSync(
  new URL("../../../fixtures/threads/mina.thread.json", import.meta.url), "utf8",
));

test("G5.3 Token Diet: contact.decision strips opaque story/venue hex provenance refs while keeping semantic roles", async () => {
  const seenInputs = [];
  const modelAdapter = {
    async invoke(req) {
      seenInputs.push(structuredClone(req.input));
      return {
        output: { decision: "keep_private", recipientPartyId: null, reason: "Quiet evening." },
        provenance: { provider: "mock", modelId: "mock-diet" },
      };
    },
  };

  await decideLaterContact({
    thread: MINA,
    afterthoughts: [{ kind: "reflection", text: "Thinking about the essay." }],
    candidates: [
      {
        partyId: "thr_0d3f276016a51d102e04976ba1b8a206055f8f52",
        recipientKind: "thread",
        displayName: "Kadir Hundessa",
        relationKind: "social_contact",
        factualRoleRefs: [
          "peer",
          "story_ee4ea8292d5c7b335c3d17559d51f027fbfd9f1a39882a20",
          "venue_0ad7c3b830e0f6d207fb9e5b702bf3da0f12f8dc27bb03d2c580677d30772d16",
        ],
        relationshipFacts: ["Met at Abrehot Library."],
      },
      {
        partyId: "thr_f174ab75a7424d0e6ec3bb24c8bda128214ec803",
        recipientKind: "thread",
        displayName: "Habiba Duguma",
        relationKind: "social_contact",
        factualRoleRefs: [
          "story_24587f7fc94c0918f59b75fa6cbfca5877a5e79e2eba1044",
          "venue_26292d62abcf381b14550e4539a2855615fd7ed616a183459e728b51f333a8b5",
        ],
        relationshipFacts: ["Shared notes on civic spaces."],
      },
    ],
    modelAdapter,
  });

  const [kadir, habiba] = seenInputs[0].routableKnownParties;
  assert.deepEqual(kadir.factualRoleRefs, ["peer"], "semantic role label kept; opaque story/venue refs stripped");
  assert.equal(habiba.factualRoleRefs, undefined, "empty factualRoleRefs omitted entirely after stripping opaque refs");
});

test("G5.3 Token Diet: interior.social-initiation strips unreferenced provenance arrays from model input while keeping World audit intact", async () => {
  const seenInputs = [];
  const modelAdapter = {
    async invoke(req) {
      seenInputs.push(structuredClone(req.input));
      return {
        output: {
          result: { act: "none", expression: null, experienceText: null, reason: "Keeping quiet.", introducesSelf: false },
          evidenceRefs: [],
          conflictingMotives: [],
          uncertainty: null,
        },
        provenance: { provider: "mock", modelId: "mock-diet" },
      };
    },
  };

  const sourceStores = {
    worldStore: { getThread: () => MINA },
    identityStore: { getCurrentIdentityView: () => ({ threadId: MINA.threadId, assertions: [] }) },
    semanticStateStore: { listCurrentState: () => [] },
    memoryStore: { listCurrentMemories: () => [] },
    situatedLifeStore: { listCurrentLifeRelations: () => [] },
  };
  const situatedPercept = {
    observerThreadId: MINA.threadId,
    sourceReferences: [
      "sit_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      "venue_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
    ],
    observed: [{
      threadId: "thr_0d3f276016a51d102e04976ba1b8a206055f8f52",
      displayName: "Kadir",
      familiarity: {
        experiences: [{
          encounterRef: "enc_cccccccccccccccccccccccccccccccccccccccc",
          gist: "We exchanged a brief greeting yesterday.",
        }],
      },
    }],
    opportunities: [{
      kind: "co_present_person",
      sourceReferences: ["sit_dddddddddddddddddddddddddddddddddddddddd"],
    }],
  };
  const interoception = {
    asOf: "2026-12-12T10:00:00.000Z",
    drives: [],
    affect: { activation: 0.2 },
    evidenceRefs: ["sit_eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee"],
  };

  const decision = await formSocialEncounterRequest({
    threadId: MINA.threadId,
    at: "2026-12-12T10:00:00.000Z",
    plan: { planId: "lplan_1", kind: "personal", subjectThreadId: MINA.threadId, horizonStart: "2026-12-12T00:00:00.000Z", horizonEnd: "2026-12-13T00:00:00.000Z", stops: [] },
    situatedPercept,
    interoception,
    sourceStores,
    modelAdapter,
  });

  const ext = seenInputs[0].concern.externalContext;
  assert.equal(ext.situatedPercept.sourceReferences, undefined);
  assert.equal(ext.situatedPercept.opportunities[0].sourceReferences, undefined);
  assert.equal(ext.situatedPercept.observed[0].familiarity.experiences[0].encounterRef, undefined);
  assert.equal(ext.situatedPercept.observed[0].familiarity.experiences[0].gist, "We exchanged a brief greeting yesterday.");
  assert.equal(ext.interoception.evidenceRefs, undefined);
  // World audit record retains the complete unstripped interoception
  assert.deepEqual(decision.decisionContext.interoception.evidenceRefs, ["sit_eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee"]);
});
