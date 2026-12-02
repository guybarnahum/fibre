import test from "node:test";
import assert from "node:assert/strict";

import { applySocialFriction, buildGoalScorePayload, buildRehearsalAbReport } from "./cockpit-export.mjs";
import { normalizeGoalScorecard } from "../../apps/admin-dashboard/goal-scorecard-model.mjs";
import { normalizeRehearsalReport } from "../../apps/admin-dashboard/rehearsal-lab-model.mjs";
import { normalizeSocietyBundle } from "../../apps/admin-dashboard/society-model.mjs";

test("Cockpit exporter payloads round-trip cleanly into /goals and /lab/rehearsals models", () => {
  const controlRun = {
    from: "2026-12-01T00:00:00.000Z",
    to: "2026-12-03T00:00:00.000Z",
    living: [
      { threadId: "thr_bontu", name: "Bontu", sensory: "reduced_motion", contactWant: "ambient_company", busyRoomPress: 0.99, partners: ["thr_hassan"], hours: { awake: 30, home: 10, public: 20, busy: 12, amongSome: 14, topVenue: 12 }, livelihood: { place: "Abrehot Library", real: true, visits7d: 3 } },
      { threadId: "thr_kadir", name: "Kadir", sensory: "space", contactWant: "solitude", busyRoomPress: 0.92, partners: [], hours: { awake: 30, home: 12, public: 18, busy: 11, amongSome: 10, topVenue: 10 }, livelihood: { place: "Abrehot Library", real: true, visits7d: 2 } },
      { threadId: "thr_hassan", name: "Hassan", sensory: "neutral", contactWant: "ambient_company", busyRoomPress: 0.22, partners: ["thr_bontu"], hours: { awake: 30, home: 6, public: 24, busy: 14, amongSome: 16, topVenue: 12 }, livelihood: { place: "Abrehot Library", real: true, visits7d: 4 } },
    ],
  };
  const treatmentRun = {
    from: "2026-12-01T00:00:00.000Z",
    to: "2026-12-03T00:00:00.000Z",
    living: [
      { threadId: "thr_bontu", name: "Bontu", sensory: "reduced_motion", contactWant: "ambient_company", busyRoomPress: 0.99, partners: ["thr_hassan"], hours: { awake: 30, home: 11, public: 19, busy: 9, amongSome: 16, topVenue: 10 }, livelihood: { place: "Abrehot Library", real: true, visits7d: 3 } },
      { threadId: "thr_kadir", name: "Kadir", sensory: "space", contactWant: "solitude", busyRoomPress: 0.92, partners: [], hours: { awake: 30, home: 15, public: 15, busy: 8, amongSome: 8, topVenue: 9 }, livelihood: { place: "Abrehot Library", real: true, visits7d: 2 } },
      { threadId: "thr_hassan", name: "Hassan", sensory: "neutral", contactWant: "ambient_company", busyRoomPress: 0.22, partners: ["thr_bontu"], hours: { awake: 30, home: 6, public: 24, busy: 14.3, amongSome: 18, topVenue: 12 }, livelihood: { place: "Abrehot Library", real: true, visits7d: 4 } },
    ],
  };

  const abRaw = buildRehearsalAbReport({
    treatmentRun,
    controlRun,
    treatmentMeta: { label: "ambience-treat", gitSha: "c036dae", costUsd: 85 },
  });
  const ab = normalizeRehearsalReport(abRaw);
  assert.equal(ab.verdict, "pass");
  assert.equal(ab.threads.length, 3);
  assert.ok(ab.sensitiveMeanShift <= -5);

  const goalRaw = buildGoalScorePayload({ run: treatmentRun, rehearsal: true, label: "ambience-treat" });
  const scorecard = normalizeGoalScorecard(goalRaw);
  assert.equal(scorecard.leaves.length, 15);
  const g32 = scorecard.leaves.find((l) => l.id === "G3.2");
  // Raw G3.2 = -0.25 + 0.10 + 0.30 = +0.15; rehearsal (R) 50% cap -> +0.08
  assert.equal(g32.rehearsal, true);
  assert.equal(g32.score, 0.08);
});

test("Unscored encounters remain tone:null and social-friction.json populates encounter tone and pair frictionPct", () => {
  const unscored = normalizeSocietyBundle({
    lanes: [{ threadId: "thr_a", name: "Kadir" }, { threadId: "thr_b", name: "Bontu" }],
    encounters: [{ id: "enc_1", at: "2026-12-03T12:00:00.000Z", participants: ["thr_a", "thr_b"], placeName: "Abrehot" }],
    socialMatrix: { cells: { thr_a: { thr_b: { warmth: 0.4, frictionPct: null } } } },
  });
  assert.equal(unscored.encounters[0].tone, null, "Unscored encounter must never fabricate a tone label");

  const scored = applySocialFriction(unscored, {
    encounters: { enc_1: { turns: 8, friction: 2 } },
    pairs: { thr_a: { thr_b: { turns: 10, friction: 2 } } },
  });
  assert.equal(scored.encounters[0].tone, "friction");
  assert.equal(scored.encounters[0].frictionTurns, 2);
  assert.equal(scored.encounters[0].scoredTurns, 8);
  assert.equal(scored.socialMatrix.cells.thr_a.thr_b.frictionPct, 20);
});
