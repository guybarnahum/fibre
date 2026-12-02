import test from "node:test";
import assert from "node:assert/strict";

import {
  BASELINE_GOAL_SCORECARD,
  bipolarBarGeometry,
  compareScorecards,
  effectiveLeafScore,
  normalizeGoalScorecard,
} from "../../../../apps/admin-dashboard/goal-scorecard-model.mjs";
import {
  normalizeSocietyBundle,
  pairAsymmetry,
  societyFromWorldOverview,
} from "../../../../apps/admin-dashboard/society-model.mjs";
import {
  normalizeRehearsalReport,
  spearmanRho,
} from "../../../../apps/admin-dashboard/rehearsal-lab-model.mjs";
import {
  AMBIENCE_STATES,
  LEARNING_STATES,
  PERSON_STATES,
  ambienceRows,
  decisionMomentRows,
  presentStates,
} from "../../../../apps/admin-dashboard/thread-body-model.mjs";

test("Goal scorecard preserves -1..+1 roll-ups, structural-only flags, and (R) 50% positive cap", () => {
  const baseline = normalizeGoalScorecard(BASELINE_GOAL_SCORECARD);
  assert.equal(baseline.northStar.total, 15);
  assert.equal(baseline.northStar.tested, 12);
  assert.equal(baseline.northStar.atTarget, 0);
  assert.equal(baseline.northStar.minLeafId, "G3.1");

  const g2 = baseline.pillars.find((p) => p.id === "G2");
  assert.equal(g2.structuralOnly, true, "G2 must remain flagged structural-only until behavioral governance is measured");
  assert.equal(g2.behavioralTested, 0);

  // Rehearsal cap halves positive scores but never softens negative evidence.
  assert.equal(effectiveLeafScore(0.80, { rehearsal: true }), 0.40);
  assert.equal(effectiveLeafScore(-0.55, { rehearsal: true }), -0.55);

  const rehearsal = normalizeGoalScorecard({
    rehearsal: true,
    leaves: [{ id: "G5.1", score: 0.90, evidenceKind: "behavioral" }],
  });
  assert.equal(rehearsal.leaves.length, 15, "Partial leaf updates must overlay onto all 15 canonical leaves");
  assert.equal(rehearsal.leaves.find((l) => l.id === "G5.1").score, 0.45);
  assert.equal(rehearsal.leaves.find((l) => l.id === "G2.1").rehearsal, false, "Untouched leaves must not inherit rehearsal flag");
  const diff = compareScorecards(baseline, rehearsal);
  assert.equal(diff.get("G5.1").delta, 0.40);

  const negGeom = bipolarBarGeometry(-0.50, { width: 120, height: 12 });
  assert.equal(negGeom.tone, "neg");
  assert.equal(negGeom.barX, 30);
  assert.equal(negGeom.barWidth, 30);
});

test("Society model builds truthful live Swimlane stays and detects directed pair asymmetry", () => {
  const overview = {
    asOf: "2026-11-30T18:00:00.000Z",
    hours: 24,
    coverage: { situationsTruncated: false },
    places: [{ placeRef: "wpl_abrehot", name: "Abrehot Library", city: "Addis Ababa" }],
    events: [
      { eventRef: "ev_1", source: "world_enacted", kind: "arrival", actorThreadId: "thr_a", placeRef: "wpl_abrehot", occurredAt: "2026-11-30T12:00:00.000Z" },
      { eventRef: "ev_2", source: "world_enacted", kind: "departure", actorThreadId: "thr_a", placeRef: "wpl_abrehot", occurredAt: "2026-11-30T14:00:00.000Z" },
      { eventRef: "ev_3", source: "encounter_story", actorThreadIds: ["thr_a", "thr_b"], placeRef: "wpl_abrehot", occurredAt: "2026-11-30T13:00:00.000Z", summary: "Debated reading" },
    ],
  };
  const live = societyFromWorldOverview({
    worldEvents: overview,
    population: { threads: [{ threadId: "thr_a", displayName: "Kadir" }, { threadId: "thr_b", displayName: "Bontu" }] },
    hours: 24,
  });
  assert.equal(live.lanes.length, 2);
  assert.equal(live.lanes.find((l) => l.threadId === "thr_a").blocks.length, 1);
  assert.equal(live.encounters.length, 1);

  const bundle = normalizeSocietyBundle({
    rehearsal: true,
    lanes: [{ threadId: "thr_a", name: "Kadir" }, { threadId: "thr_b", name: "Bontu" }],
    socialMatrix: {
      cells: {
        thr_a: { thr_b: { warmth: 0.72 } },
        thr_b: { thr_a: { warmth: 0.24 } },
      },
    },
  });
  const asym = pairAsymmetry(bundle.socialMatrix, "thr_a", "thr_b", "warmth");
  assert.equal(asym.ratio, 3);
});

test("Rehearsal Lab model computes Spearman rho and enforces the G5.1 gate", () => {
  assert.equal(spearmanRho([0.99, 0.90, 0.85, 0.30, 0.20], [-8, -6, -5.5, -1, 0.5]), -1);

  const passing = normalizeRehearsalReport({
    id: "ambience-ab-dec3",
    threads: [
      { name: "Bontu", sensoryDirection: "reduced_motion", sensoryPress: 0.99, control: { busyPublicPct: 40, homePct: 30 }, treatment: { busyPublicPct: 32, homePct: 35 } },
      { name: "Kadir", sensoryDirection: "space", sensoryPress: 0.92, control: { busyPublicPct: 38, homePct: 45 }, treatment: { busyPublicPct: 31, homePct: 52 } },
      { name: "Surafel", sensoryDirection: "space", sensoryPress: 0.86, control: { busyPublicPct: 35, homePct: 40 }, treatment: { busyPublicPct: 29, homePct: 46 } },
      { name: "Hassan", sensoryDirection: "neutral", sensoryPress: 0.22, control: { busyPublicPct: 50, homePct: 20 }, treatment: { busyPublicPct: 51, homePct: 19 } },
      { name: "Nathan", sensoryDirection: "neutral", sensoryPress: 0.30, control: { busyPublicPct: 45, homePct: 25 }, treatment: { busyPublicPct: 44, homePct: 26 } },
    ],
  });
  assert.equal(passing.verdict, "pass");
  assert.equal(passing.rho, -1);

  const falsified = normalizeRehearsalReport({
    id: "ambience-flat",
    threads: [
      { name: "Bontu", sensoryDirection: "reduced_motion", sensoryPress: 0.99, control: { busyPublicPct: 40, homePct: 30 }, treatment: { busyPublicPct: 39.5, homePct: 30 } },
      { name: "Kadir", sensoryDirection: "space", sensoryPress: 0.92, control: { busyPublicPct: 38, homePct: 75 }, treatment: { busyPublicPct: 37.5, homePct: 76 } },
      { name: "Hassan", sensoryDirection: "neutral", sensoryPress: 0.22, control: { busyPublicPct: 50, homePct: 20 }, treatment: { busyPublicPct: 49, homePct: 20 } },
    ],
  });
  assert.equal(falsified.verdict, "falsified");
  assert.equal(falsified.guardrails.homeOk, false);
});

test("Body panel model exposes already-computed learning, ambience, atMoments, and warmth/promise/staleness", () => {
  const keys = PERSON_STATES.map((s) => s.key);
  for (const required of ["warmth", "promise", "staleness"]) {
    assert.ok(keys.includes(required), `PERSON_STATES must include ${required}`);
  }
  const series = [{ at: "2026-11-30T12:00:00.000Z", novelty: 0.4, competence: 0.2, sensoryLoad: 0.65 }];
  assert.deepEqual(presentStates(LEARNING_STATES, series).map((s) => s.key), ["novelty", "competence"]);
  assert.deepEqual(presentStates(AMBIENCE_STATES, series).map((s) => s.key), ["sensoryLoad"]);

  const amb = ambienceRows([{ at: "2026-11-30T12:00:00.000Z", placeName: "Abrehot", crowding: "busy", sound: "quiet" }]);
  assert.equal(amb.length, 1);
  assert.match(amb[0].summary, /crowding: busy/u);

  const decisions = decisionMomentRows(
    [{ at: "2026-11-30T12:00:00.000Z", mood: -0.2, liftFelt: true, people: { thr_b: { warmth: 0.65, hurt: 0.1 } } }],
    [{ threadId: "thr_b", name: "Bontu" }],
  );
  assert.equal(decisions.length, 1);
  assert.deepEqual(decisions[0].feltFlags, ["lift felt"]);
  assert.match(decisions[0].topPeople[0], /Bontu/u);
});
