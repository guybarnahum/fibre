import {URGE_FAMILIES} from "#core/src/inherited-urges.mjs";
import {DEFAULT_ORGANISM_POLICY} from "#core/src/organism-policy.mjs";
import assert from "node:assert/strict";
import test from "node:test";

import { evaluateIntrinsicRegulation } from "#core/src/intrinsic-regulation.mjs";
import {
  feltForOthers,
  feltSocialBody,
  feltStabilityOf,
  feltTowardPeople,
  interpretIntrinsicRegulation,
  liveTurnSocialBody,
  projectInteroception,
} from "../src/interoceptive-cognition.mjs";
import {
  normalizeSemanticStateRecord,
  semanticStateIdFor,
} from "../src/semantic-state.mjs";

function thread(threadId, selfModel) {
  return {
    threadId,
    identity: {
      selfDescription: "I am a persistent Fibre Thread with my own history and relationships.",
    },
    currentState: {
      selfModel,
      unresolvedIntentions: [],
    },
  };
}

function semanticStore(initial = []) {
  let current = structuredClone(initial);
  const recorded = [];
  return {
    recorded,
    listCurrentState() {
      return structuredClone(current);
    },
    recordState(candidate) {
      const state = normalizeSemanticStateRecord({
        ...candidate,
        stateId: semanticStateIdFor(candidate),
      });
      if (state.supersedes !== null) {
        current = current.filter((item) => item.stateId !== state.supersedes);
      }
      current.push(state);
      recorded.push(state);
      return { state, created: true };
    },
  };
}

function model(interpret) {
  const invocations = [];
  return {
    invocations,
    adapter: {
      async invoke(input) {
        invocations.push(structuredClone(input));
        return {
          output: interpret(input.input),
          provenance: {
            provider: "fixture",
            modelId: "fixture-interoception-v1",
            providerRequestId: `req_interoception_${invocations.length}`,
          },
        };
      },
    },
  };
}

function separatedFromCaregiver() {
  return evaluateIntrinsicRegulation({
    perceptFrame: {
      asOf: "2026-09-10T18:10:00Z",
      internal: { energy: 0.75, fatigue: 0.25 },
      environment: {
        temperatureC: 22,
        lightLevel: 0.5,
        soundLoad: 0.2,
        crowding: 0.2,
        openness: 0.8,
      },
      social: [{
        entityRef: "human_caregiver",
        proximity: 0.08,
        familiarity: 1,
        calm: 0.4,
        evidenceRefs: ["world:caregiver-across-space"],
      }],
      evidenceRefs: ["world:room-now"],
    },
    targets: [{
      targetId: "social_presence_caregiver",
      targetKind: "entity",
      targetRef: "human_caregiver",
      relation: "with",
      orientation: "approach",
      actualSatisfaction: null,
      expectedSatisfaction: 0.8,
      predictedSatisfaction: null,
      urgency: 0.5,
      evidenceRefs: ["lrr:caregiver:1", "sst:connection-context"],
    }],
  });
}

test("low-level regulation reaches cognition as evidence, then Thread cognition authors semantic state", async () => {
  const maya = thread(
    "thr_r3_maya",
    "When a demanding day unsettles me, familiar company helps me settle, though I still want room to decide what happens next.",
  );
  const store = semanticStore([{
    stateId: "sst_existing_attachment",
    domain: "relationship_attitude",
    dimension: "attachment",
    target: { targetId: "human_caregiver", kind: "human", displayName: "Caregiver" },
    state: "This person is important to me and has often been a steady presence.",
  }]);
  const cognition = model(() => ({
    states: [
      {
        domain: "emotion",
        dimension: "worry",
        state: "I feel unsettled while someone I expected nearby still feels out of reach.",
      },
      {
        domain: "need",
        dimension: "connection",
        state: "I want familiar company more than usual right now.",
      },
    ],
  }));
  const frame = separatedFromCaregiver();

  const result = await interpretIntrinsicRegulation({
    thread: maya,
    regulationFrame: frame,
    semanticStateStore: store,
    modelAdapter: cognition.adapter,
  });

  assert.deepEqual(result.states.map((state) => state.dimension), ["worry", "connection"]);
  assert.equal(result.states.every((state) => state.provenance.author === maya.threadId), true);
  assert.equal(result.states.every((state) => state.provenance.authorType === "thread_cognition"), true);
  assert.ok(result.states.every((state) => state.evidenceReferences.includes("world:caregiver-across-space")));
  assert.ok(result.states.every((state) => state.evidenceReferences.includes("lrr:caregiver:1")));

  const invocation = cognition.invocations[0].input;
  assert.equal(invocation.currentSemanticState[0].dimension, "attachment");
  assert.equal(invocation.currentSemanticState[0].stateId, undefined, "unreferenced opaque stateId stays out of body.interoception prompt");
  assert.equal(invocation.interoception.evidenceRefs, undefined, "unreferenced evidenceRefs stay out of body.interoception prompt");
  assert.equal(invocation.interoception.drives.some((drive) => drive.family === "presence"), true);
  const rawInteroception = JSON.stringify(invocation.interoception);
  assert.equal(rawInteroception.includes("worry"), false);
  assert.equal(rawInteroception.includes("lonely"), false);
  assert.equal(rawInteroception.includes("love"), false);
});

test("the same regulation can become different semantic experience for different Threads", async () => {
  const frame = separatedFromCaregiver();
  const interpreter = model((input) => {
    if (input.thread.selfModel.includes("separation becomes uncertainty")) {
      return {
        states: [{
          domain: "emotion",
          dimension: "worry",
          state: "I keep wondering whether the separation means something has gone wrong.",
        }],
      };
    }
    return {
      states: [{
        domain: "emotion",
        dimension: "frustration",
        state: "I dislike being stuck waiting for someone else when I was ready to move on.",
      }],
    };
  });

  const uncertain = await interpretIntrinsicRegulation({
    thread: thread(
      "thr_r3_uncertain",
      "Unexpected separation becomes uncertainty for me until I understand what changed.",
    ),
    regulationFrame: structuredClone(frame),
    semanticStateStore: semanticStore(),
    modelAdapter: interpreter.adapter,
  });
  const independent = await interpretIntrinsicRegulation({
    thread: thread(
      "thr_r3_independent",
      "I value closeness, but waiting around when I am ready to act tends to feel like blocked momentum.",
    ),
    regulationFrame: structuredClone(frame),
    semanticStateStore: semanticStore(),
    modelAdapter: interpreter.adapter,
  });

  assert.equal(uncertain.states[0].dimension, "worry");
  assert.equal(independent.states[0].dimension, "frustration");
  assert.deepEqual(
    projectInteroception(frame),
    projectInteroception(structuredClone(frame)),
  );
});

test("legacy and position-zero newborn feel the same evidence at the species threshold",async()=>{
  const species=(observedUnmetHours,urgeProjection=null)=>evaluateIntrinsicRegulation({
    perceptFrame:{
      asOf:"2026-10-28T12:00:00Z",
      evidenceRefs:["sit_current"],
      contact:{observedUnmetHours,evidenceRefs:["sit_prior"]},
    },
    organismPolicy:DEFAULT_ORGANISM_POLICY,
    urgeProjection,
  });
  const v2=[{family:"social_contact",kind:"directional",
    orientation:"ambient_company",
    positions:{gain:0,feltThreshold:0,persistence:0}}];

  // 2 hours of witnessed scarcity gives 0.067 pressure, above the 0.05
  // species threshold; 1 hour gives 0.033, below it.
  for(const hours of [1,2]){
    const legacy=species(hours);
    const newborn=species(hours,v2);
    const l=legacy.drives.find(d=>d.family==="social_contact");
    const n=newborn.drives.find(d=>d.family==="social_contact");
    assert.equal(l.pressure,n.pressure,"birth version changed species pressure");
    assert.equal(l.felt,n.felt,"birth version changed species awareness");
    assert.equal(l.felt,hours===2,"species threshold lost grounded social need");
    assert.deepEqual(projectInteroception(legacy).evidenceRefs,
      projectInteroception(newborn).evidenceRefs,
      "birth version changed evidence reaching cognition");
  }

  const below=species(1,v2);
  const cognition=model(()=>{throw new Error("unfelt urge invoked cognition");});
  const result=await interpretIntrinsicRegulation({
    thread:thread("thr_below_species_threshold","My life has its own meaning."),
    regulationFrame:below,semanticStateStore:semanticStore(),
    modelAdapter:cognition.adapter,
  });
  assert.equal(result.cognition,null);
  assert.equal(cognition.invocations.length,0);
});

test("ADR-0050 and ADR-0052 felt lines render stability, provocation, remorse, and G4 protective unease from drives only", () => {
  const frame = {
    asOf: "2026-12-18T12:00:00.000Z",
    otherNames: {
      "other:thread:thr_friend": { who: "Selam" },
      "human:person_x": { who: "this visitor" },
    },
    drives: [
      { family: "stability", targetRef: "person:human_a", pressure: 0.6, attained: false, felt: true },
      { family: "stability", targetRef: "person:human_steady", pressure: 0, attained: true, felt: true },
      { family: "stability", targetRef: "place:wpl_cafe", pressure: 0.6, attained: false, felt: true },
      { family: "stability", targetRef: "commitment:wk_1", pressure: 0.8, attained: false, felt: true },
      { family: "provocation", targetRef: "person:human_a", pressure: 0.5, inheritedDirection: "withdraw", felt: true },
      { family: "remorse", targetRef: "person:human_a", triggerKind: "guilted", pressure: 0.4, felt: true },
      { family: "remorse", targetRef: "self:urge:remorse:harshness", triggerKind: "harshness", pressure: 0.5, felt: true },
      { family: "trust", targetRef: "other:thread:thr_friend", doerRef: "human:person_x", vicarious: true, attitude: 0.7, pressure: 0.35, progressError: -0.35, felt: true },
    ],
  };

  const toward = feltTowardPeople(frame);
  assert.deepEqual(toward.get("human_a"), [
    "They have blown hot and cold with you; you hesitate to take them at face value.",
    "Their pushing makes you go cool and want distance.",
    "Their words tug at your conscience, though part of you bristles at being made to feel it.",
  ]);
  assert.deepEqual(toward.get("human_steady"), ["With them you know where you stand."]);
  assert.equal(feltStabilityOf(frame, "place").get("wpl_cafe"), "That place is hit or miss; you never quite know how it will feel.");
  assert.equal(feltStabilityOf(frame, "commitment").get("wk_1"), "You cannot count on this turning out the way it is promised.");
  assert.deepEqual(feltForOthers(frame), ["You are uneasy for Selam in dealing with this visitor."]);
  const prefixedDoerFrame = {
    otherNames: {
      "other:thread:thr_friend": { who: "Selam" },
      "other:human:person_x": { who: "this visitor" },
    },
    drives: [
      { family: "trust", targetRef: "other:thread:thr_friend", doerRef: "human:person_x", vicarious: true, attitude: 0.7, pressure: 0.35, progressError: -0.35, felt: true },
    ],
  };
  assert.deepEqual(feltForOthers(prefixedDoerFrame), ["You are uneasy for Selam in dealing with this visitor."]);

  const body = feltSocialBody(frame);
  assert.ok(body.includes("A sharp word you spoke still sits heavily with you."));
  const live = liveTurnSocialBody([...body, "People value you more than you expected.", "Discovering something new has lit you up."]);
  assert.ok(!live.includes("With them you know where you stand."), "calm steady control does not crowd live talk");
  assert.ok(live.includes("They have blown hot and cold with you; you hesitate to take them at face value."));
  const appeaseToward = feltTowardPeople({
    drives: [{ family: "provocation", targetRef: "person:human_a", pressure: 0.5, inheritedDirection: "appease", felt: true }],
  });
  assert.deepEqual(appeaseToward.get("human_a"), ["Their pushing makes you uneasy; you want to keep things calm rather than clash."]);
  assert.ok(liveTurnSocialBody(["Their pushing makes you uneasy; you want to keep things calm rather than clash.", "You are in good spirits."])
    .includes("Their pushing makes you uneasy; you want to keep things calm rather than clash."));
});
