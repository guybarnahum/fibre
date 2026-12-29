import assert from "node:assert/strict";
import test from "node:test";
import { livedPlanId, plannedPositionAt } from "../src/lived-now.mjs";
import { observationFromPlan } from "../src/lived-now-planning.mjs";

// What a Thread means to do at a place, as one of the place's own activities
// (E4), goes with the stop into what the World enacts, so a thing first done
// is known by the World without reading prose.
const authoredAt = "2026-12-24T07:00:00.000Z";
const horizonEnd = "2026-12-24T09:00:00.000Z";
const plan = (extra) => ({
  planId: livedPlanId({ threadId: "thr_doing", kind: "personal", authoredAt }),
  kind: "personal", subjectThreadId: "thr_doing", owner: { partyId: "thr_doing", kind: "thread" },
  authoredAt, horizonStart: authoredAt, horizonEnd,
  stops: [{ startAt: authoredAt, endAt: horizonEnd, physicalPlaceRef: "wpl_cafe", mediatedContext: null,
    activity: "Play a game of chess by the window.", outwardActivity: "playing chess", wakefulness: "awake",
    purpose: "I want to try it.", companionRefs: [], travelFromPrevious: null, ...extra }],
  sourceReferences: ["evt_doing"],
  cognition: { provider: "fixture", modelId: "fixture", providerRequestId: "req_doing" },
});

test("the activity a stop means to do at its place is carried into the World's observation", () => {
  const at = "2026-12-24T08:00:00.000Z";
  assert.equal(plannedPositionAt(plan({ doing: "play chess" }), at).doing, "play chess");
  assert.equal(observationFromPlan(plan({ doing: "play chess" }), at).doing, "play chess");
  assert.equal(Object.hasOwn(observationFromPlan(plan({}), at), "doing"), false, "a stop with nothing named carries none");
  assert.throws(() => plannedPositionAt(plan({ doing: "" }), at));
});
