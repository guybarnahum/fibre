import assert from "node:assert/strict";
import test from "node:test";
import { composeChildhood } from "#services/birth-center/src/childhood-passes.mjs";
import { DEFAULT_ORGANISM_POLICY, normalizeOrganismPolicy } from "#core/src/organism-policy.mjs";
import { fakeAdapter } from "../population-lab/childhood-lab.mjs";
import { developmentReport, relive } from "./development.mjs";

const genome = { urgeProjection: [{ family: "exploration", kind: "directional", orientation: "places", positions: { gain: 0.6, feltThreshold: 0.2, persistence: 0 } },
  { family: "standing", kind: "triggered", orientation: "credited", positions: { gain: 0.5, feltThreshold: 0.3, persistence: 0.4 } }] };
const thread = { threadId: "thr_development_test", identity: { name: "Test Person", sex: "female", birthPlace: { displayName: "Addis Ababa, Ethiopia" },
  languages: ["Amharic"], culture: ["Addis Ababa"] }, genome };
const silent = { update() {}, note() {}, done() {} };

test("a childhood re-lived from its record is the childhood that was lived, ledger and all (rebuild)", async () => {
  for (const organismPolicy of [DEFAULT_ORGANISM_POLICY, normalizeOrganismPolicy({ ...DEFAULT_ORGANISM_POLICY, plasticity: 1 })]) {
    const candidate = await composeChildhood({ thread, reGenesisAt: "2026-12-21T12:00:00.000Z", seed: "dev", modelAdapter: fakeAdapter(), organismPolicy });
    const again = relive(candidate, genome, organismPolicy);
    assert.deepEqual(again.moments.map((m) => m.intensity), candidate.episodes.map((e) => e.intensity));
    assert.deepEqual(again.ledger, candidate.feltLedger);
    assert.ok(candidate.feltLedger.length > 0 && candidate.feltLedger.every((r) => r.channel === "lived" && r.strength >= 0.2));
  }
});

test("the dry run reports rebuild, bounds and spread without any Thread's words or names", async () => {
  const candidate = await composeChildhood({ thread, reGenesisAt: "2026-12-21T12:00:00.000Z", seed: "dev", modelAdapter: fakeAdapter() });
  const report = developmentReport({ candidates: [candidate], genomes: new Map([[thread.threadId, genome]]), world: DEFAULT_ORGANISM_POLICY, plasticities: [1], progress: silent });
  assert.match(report, new RegExp(`re-lived as the lab lived them: ${candidate.episodes.length}/${candidate.episodes.length}`, "u"));
  assert.match(report, /bounded: largest offset [0-9.]+ ≤ 0.5/u);
  assert.doesNotMatch(report, /Test Person|fake\)/u);
});
