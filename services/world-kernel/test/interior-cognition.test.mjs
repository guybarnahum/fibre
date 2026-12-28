import assert from "node:assert/strict";
import test from "node:test";

import { runInteriorCognition, selectDevelopedSelfEvidence } from "../src/interior-cognition.mjs";
import { formVisitorMeetingStance } from "../src/lived-meeting-cognition.mjs";

const AT = "2026-09-22T16:10:00.000Z";
const CONCERN = Object.freeze({
  kind:"quiet_shared_presence",
  question:"A quiet shared mediated room can remain open while I continue working. Do I want that background company right now?",
  externalContext:Object.freeze({
    physicalActivity:"working alone at a desk",
    interruptionRequired:false,
    conversationRequired:false,
  }),
});
const ADAPTER = Object.freeze({
  id:"presence_preference",
  instruction:"Return stance=welcome or avoid for the Thread's private preference toward the offered ambient presence.",
  resultSchema:Object.freeze({
    type:"object",
    additionalProperties:false,
    required:["stance"],
    properties:{ stance:{ type:"string", enum:["welcome","avoid"] } },
  }),
});

function sourceStores({ threadId, memoryId, rememberedMeaning }) {
  return {
    worldStore:{
      getThread(id) {
        assert.equal(id, threadId);
        return {
          threadId,
          version:3,
          identity:{ name:threadId.endsWith("a") ? "Ada" : "Ben" },
          currentState:{
            selfModel:"I am still figuring out how much company helps while I work.",
            needs:[],
            feelings:[],
            unresolvedIntentions:[],
          },
        };
      },
    },
    identityStore:{
      getCurrentIdentityView(id) {
        return { threadId:id, assertions:[] };
      },
    },
    semanticStateStore:{
      listCurrentState(id) {
        assert.equal(id, threadId);
        return [];
      },
    },
    memoryStore:{
      listCurrentMemories(id) {
        assert.equal(id, threadId);
        const expectedMemoryId = threadId === "thr_person_a" ? "mem-person-a" : "mem-person-b";
        assert.equal(memoryId, expectedMemoryId,
          "fixture must retain the authoritative memory ID before selection");
        return [{
          memoryId,
          threadId,
          status:"current",
          accessibility:"accessible",
          retentionState:"available",
          salience:0.9,
          asOf:"2026-09-21T12:00:00.000Z",
          recordedAt:"2026-09-21T12:00:00.000Z",
          rememberedMeaning,
          rememberedContent:"A prior ordinary experience.",
        }];
      },
    },
    situatedLifeStore:{
      listCurrentLifeRelations(id) {
        assert.equal(id, threadId);
        return [];
      },
    },
  };
}

function modelAdapter() {
  return {
    provider:"fixture",
    modelId:"fixture-interior",
    async invoke(call) {
      assert.deepEqual(call.input.concern, CONCERN, "same concern must reach both Threads");
      assert.equal(Object.hasOwn(call.input.thread, "genome"), false,
        "raw genome must not enter ordinary Interior Cognition");
      const memory = call.input.developedSelfEvidence.find((item) => item.kind === "memory");
      assert.ok(memory, "remembered meaning should reach private cognition");
      // Cognition cites by a short handle; the judgment maps it back to the
      // authoritative memory ID (asserted on ada and ben below).
      assert.match(memory.ref, /^e\d+$/u, "cognition was handed a raw record ID to cite");
      const welcome = /company restored me/u.test(memory.text);
      return {
        output:{
          result:{ stance:welcome ? "welcome" : "avoid" },
          evidenceRefs:[memory.ref],
          conflictingMotives:[],
          uncertainty:null,
        },
        provenance:{
          provider:"fixture",
          modelId:"fixture-interior",
          providerRequestId:`req_${call.input.thread.threadId}`,
          usage:{ inputTokens:120, outputTokens:18, totalTokens:138 },
        },
      };
    },
  };
}

test("Interior Cognition lets different lived meaning bend the same private concern", async () => {
  const adapter = modelAdapter();
  const [ada, ben] = await Promise.all([
    runInteriorCognition({
      threadId:"thr_person_a",
      at:AT,
      concern:CONCERN,
      adapter:ADAPTER,
      sourceStores:sourceStores({
        threadId:"thr_person_a",
        memoryId:"mem-person-a",
        rememberedMeaning:"After a long solitary stretch, quiet company restored me without disrupting my work.",
      }),
      modelAdapter:adapter,
    }),
    runInteriorCognition({
      threadId:"thr_person_b",
      at:AT,
      concern:CONCERN,
      adapter:ADAPTER,
      sourceStores:sourceStores({
        threadId:"thr_person_b",
        memoryId:"mem-person-b",
        rememberedMeaning:"When I let a shared room stay open while concentrating, I became tense and protected solitude afterward.",
      }),
      modelAdapter:adapter,
    }),
  ]);

  assert.equal(ada.result.stance, "welcome");
  assert.equal(ben.result.stance, "avoid");
  assert.deepEqual(ada.evidenceRefs, ["mem-person-a"]);
  assert.deepEqual(ben.evidenceRefs, ["mem-person-b"]);
  assert.equal(ada.metrics.modelCalls, 1);
  assert.equal(ada.metrics.usage.totalTokens, 138);
});


test("one Thread's repeated private judgments share a cacheable prefix and cite only its own evidence", async () => {
  const calls = [];
  const stores = sourceStores({
    threadId:"thr_person_a",
    memoryId:"mem-person-a",
    rememberedMeaning:"After a long solitary stretch, quiet company restored me without disrupting my work.",
  });
  const adapter = {
    provider:"fixture",
    modelId:"fixture-interior",
    async invoke(call) {
      calls.push(call);
      return {
        output:{ result:{ stance:"welcome" }, evidenceRefs:["mem-person-a", "mem-never-selected"], conflictingMotives:[], uncertainty:null },
        provenance:{ provider:"fixture", modelId:"fixture-interior", usage:{ inputTokens:120, outputTokens:18, totalTokens:138 } },
      };
    },
  };
  let judgment;
  for (const at of [AT, "2026-09-22T17:40:00.000Z"]) {
    judgment = await runInteriorCognition({
      threadId:"thr_person_a", at, concern:CONCERN, adapter:ADAPTER, sourceStores:stores, modelAdapter:adapter,
    });
  }
  assert.equal(JSON.stringify(calls[0].responseSchema), JSON.stringify(calls[1].responseSchema),
    "the response schema changed between calls, defeating prompt-cache reuse");
  assert.equal(calls[0].cacheKey, calls[1].cacheKey, "one Thread's judgments were routed to different caches");
  assert.equal(Object.keys(calls[1].input).at(-1), "at", "the moment of judgment preceded stable context");
  assert.deepEqual(judgment.evidenceRefs, ["mem-person-a"], "an unselected citation was recorded as evidence");
  assert.equal(judgment.metrics.ungroundedCitationsDropped, 1);
});

test("visitor participation is the Thread's existing social-response cognition in actual current life", async () => {
  const threadId = "thr_person_a";
  const situation = {
    situationId:"sit_n6_public_current",
    threadId,
    establishedAt:AT,
    phase:"at_place",
    location:{ kind:"place", placeRef:"wpl_n6_library" },
    mediatedContext:null,
    activity:"Reading and making notes at a library table.",
    reason:"This is the enacted World situation.",
    participantRefs:[],
    evidenceRefs:["evt_n6_public_current"],
    sourcePlanRefs:["lplan_n6_public"],
    resolution:{
      kind:"personal_plan",
      conflict:false,
      observedDivergence:false,
      governingPlanRef:"lplan_n6_public",
      constrainedPlanRef:null,
      summary:"The current situation follows the personal Flight Plan.",
    },
    provenance:"world_enacted",
  };
  const plan = {
    planId:"lplan_n6_public",
    kind:"personal",
    subjectThreadId:threadId,
    horizonStart:"2026-09-22T15:00:00.000Z",
    horizonEnd:"2026-09-22T20:00:00.000Z",
    stops:[],
  };

  const stance = await formVisitorMeetingStance({
    threadId,
    at:AT,
    plan,
    situation,
    requestText:"Could I talk with you for a minute?",
    sourceStores:sourceStores({
      threadId,
      memoryId:"mem-person-a",
      rememberedMeaning:"After a long solitary stretch, quiet company restored me without disrupting my work.",
    }),
    modelAdapter:{
      provider:"fixture",
      modelId:"fixture-public-participation",
      async invoke(call) {
        const context = call.input.concern.externalContext;
        assert.equal(call.input.concern.kind, "social_response",
          "visitor request must reuse social-response cognition");
        assert.equal(context.currentSituation.situationId, situation.situationId,
          "participation must see actual enacted life");
        assert.deepEqual(context.remainingFlightPlan.stops, plan.stops,
          "participation may consider the remaining intention without treating it as reality");
        assert.equal(Object.hasOwn(context.remainingFlightPlan, "cognition"), false,
          "a stale planning-time body state reached a later decision");
        assert.deepEqual(context.socialRequest, {
          requesterKind:"person",
          text:"Could I talk with you for a minute?",
        });
        assert.equal(Object.hasOwn(context, "situatedPercept"), false,
          "a public visitor must not be fabricated as a Thread");
        return {
          output:{
            result:{
              decision:"decline",
              expression:"Not right now, thanks.",
              suggestedAt:null,
              reason:"I want to finish what I am doing before taking on a conversation.",
            },
            evidenceRefs:[],
            conflictingMotives:[],
            uncertainty:null,
          },
          provenance:{
            provider:"fixture",
            modelId:"fixture-public-participation",
            providerRequestId:"req_public_participation",
          },
        };
      },
    },
  });

  assert.equal(stance.decision, "decline",
    "the Thread must retain agency over the visitor request");
  assert.equal(stance.expression, "Not right now, thanks.");
});

test("a later-admitted memory cannot advise an earlier decision",async()=>{
  const prior=await runInteriorCognition({
    threadId:"thr_person_a",
    at:"2026-09-21T11:00:00.000Z",
    concern:CONCERN,adapter:ADAPTER,
    sourceStores:sourceStores({
      threadId:"thr_person_a",
      memoryId:"mem-person-a",
      rememberedMeaning:"Something learned after this earlier decision.",
    }),
    modelAdapter:{
      async invoke({input}){
        assert.equal(input.developedSelfEvidence.some(item=>item.kind==="memory"),
          false,"future Memory rewrote yesterday's social judgment");
        return {
          output:{
            result:{stance:"avoid"},evidenceRefs:[],
            conflictingMotives:[],uncertainty:null,
          },
          provenance:{provider:"fixture",modelId:"time-bounded-interior"},
        };
      },
    },
  });
  assert.deepEqual(prior.evidenceRefs,[],
    "future recollection was cited as an earlier cause");
});

test("mature Thread evidence selection guarantees retained lived memories and focus-person history inside the 16-item cap", () => {
  const mkState = (i, targetId = null) => ({
    stateId: `st_${i}`,
    threadId: "thr_habiba",
    domain: targetId ? "relationship_attitude" : "general_attitude",
    dimension: `dim_${i}`,
    state: `Attitude summary ${i}`,
    asOf: `2026-09-20T1${i}:00:00.000Z`,
    ...(targetId ? { target: { targetId, displayName: "Dawit" } } : {}),
  });
  const mkMem = (i, eventRefs = []) => ({
    memoryId: `mem_${i}`,
    threadId: "thr_habiba",
    status: "current",
    accessibility: "accessible",
    retentionState: "available",
    salience: 0.9 - i * 0.05,
    asOf: `2026-09-20T0${i}:00:00.000Z`,
    recordedAt: `2026-09-20T0${i}:00:00.000Z`,
    rememberedMeaning: `Retained lived memory ${i} with concrete history.`,
    eventRefs,
  });
  const stores = {
    identityStore: {
      getCurrentIdentityView: () => ({
        threadId: "thr_habiba",
        assertions: [1, 2, 3].map((i) => ({
          assertionId: `id_${i}`,
          threadId: "thr_habiba",
          status: "current",
          behavioralStatus: "accepted_causal",
          visibility: "public",
          meaning: `Core identity ${i}`,
        })),
      }),
    },
    semanticStateStore: {
      listCurrentState: () => [
        mkState(1, "thr_kaleb"),
        mkState(2, "thr_kaleb"),
        mkState(3, "thr_kaleb"),
        mkState(4),
        mkState(5),
        mkState(6),
      ],
    },
    memoryStore: {
      listCurrentMemories: () => [
        mkMem(1, ["exp_shared_kaleb"]),
        mkMem(2),
        mkMem(3),
        mkMem(4),
      ],
    },
    situatedLifeStore: {
      listCurrentLifeRelations: () => [
        {
          relationId: "rel_kaleb",
          threadId: "thr_habiba",
          relationKind: "friend",
          relatedParty: { partyId: "thr_kaleb", displayName: "Dawit" },
          relationshipFacts: ["Often compares books at Abrehot Library."],
        },
        {
          relationId: "rel_surafel",
          threadId: "thr_habiba",
          relationKind: "acquaintance",
          relatedParty: { partyId: "thr_surafel", displayName: "Robel" },
          relationshipFacts: ["Met at a cafe."],
        },
      ],
    },
    experienceStore: {
      listSharedExperienceRefs: () => ["exp_shared_kaleb"],
      listSocialMoments: () => [
        { momentId: "mom_1", asOf: "2026-09-21T09:00:00.000Z", kind: "useful", person: "Dawit", moment: "Compared Josephus headings.", reaction: "Felt steady." },
        { momentId: "mom_2", asOf: "2026-09-21T10:00:00.000Z", kind: "learned", person: "Dawit", moment: "Debated ancient chronicles.", reaction: "Curious." },
      ],
      listCurrentInterests: () => [1, 2, 3, 4, 5].map((i) => ({
        interestId: `int_${i}`,
        subject: `Interest ${i}`,
        draw: `Deep ongoing draw ${i}.`,
        view: `Working view ${i}.`,
        openQuestions: [],
        standing: "",
      })),
      getCurrentLivelihood: () => ({
        revision: 2,
        asOf: "2026-09-20T00:00:00.000Z",
        now: "Cataloguing manuscripts at Abrehot Library.",
        rhythm: "Mornings at the stacks.",
        hope: "Steadier craft.",
        openQuestions: [],
      }),
      listCurrentSkills: () => [1, 2, 3].map((i) => ({
        skillId: `sk_${i}`,
        asOf: "2026-09-20T00:00:00.000Z",
        skill: `Skill ${i}`,
        how: `Practiced craft skill ${i}.`,
      })),
    },
  };

  // Live-turn view facing Dawit: must admit all 4 memories (with shared Dawit memory leading) + Dawit relationship.
  const facingKaleb = selectDevelopedSelfEvidence({
    threadId: "thr_habiba",
    sourceStores: stores,
    at: AT,
    focusPartyId: "thr_kaleb",
  });
  const liveMemories = facingKaleb.filter((item) => item.kind === "memory");
  assert.equal(facingKaleb.length, 16);
  assert.equal(liveMemories.length, 4, "all 4 retained memories must survive crowded live-turn evidence");
  assert.equal(
    facingKaleb.slice(0, 6).some((item) => item.ref === "mem_1"),
    true,
    "shared memory with the person in focus must lead developedSelfEvidence",
  );
  assert.equal(
    facingKaleb.some((item) => item.ref === "rel_kaleb"),
    true,
    "life relationship with the person in focus must not be starved out",
  );

  // Flight-plan view (no focus person): must admit all 4 retained memories alongside livelihood, interests, and skills.
  const flightPlan = selectDevelopedSelfEvidence({
    threadId: "thr_habiba",
    sourceStores: stores,
    at: AT,
    focusPartyId: null,
  });
  assert.equal(flightPlan.length, 16);
  assert.equal(
    flightPlan.filter((item) => item.kind === "memory").length,
    4,
    "all 4 retained memories must reach flight-plan cognition even when interests and states crowd the cap",
  );

  // Live talk hears a smaller self: the person faced and shared memories in
  // full, two interests, one skill, and its other people named briefly.
  const talking = selectDevelopedSelfEvidence({ threadId: "thr_habiba", sourceStores: stores, at: AT, focusPartyId: "thr_kaleb", talk: true });
  const count = (kind) => talking.filter((item) => item.kind === kind).length;
  assert.ok(talking.length <= 14);
  assert.equal(count("memory"), 4, "talk keeps every retained memory");
  assert.equal(count("interest"), 2);
  assert.ok(count("skill") <= 1);
  assert.equal(talking.find((item) => item.ref === "rel_kaleb")?.text, "friend with Dawit: Often compares books at Abrehot Library.");
  assert.ok(talking.filter((item) => item.kind === "relationship" && item.ref !== "rel_kaleb").every((item) => item.text.length <= 160));
  assert.ok(JSON.stringify(talking).length < JSON.stringify(facingKaleb).length);
});
