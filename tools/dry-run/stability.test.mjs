// Role in Fibre: Verifies the $0 global `stability` (certainty/uncertainty) +
// pure `trust` (expected safety) Body dry run across a universal synthetic
// cohort (determinism, unknown-is-not-unstable, zero hardcoded crossing rules,
// honest-needy vs exploiter separation, single reform vs repeat volatility,
// non-trust venue dependability, gene shape, and all ablations).
import assert from "node:assert/strict";
import test from "node:test";
import { evaluateIntrinsicRegulation } from "#core/src/intrinsic-regulation.mjs";
import { DEFAULT_ORGANISM_POLICY, normalizeOrganismPolicy } from "#core/src/organism-policy.mjs";
import { stabilityFromOutcomes } from "#services/world-kernel/src/stability-body.mjs";
import {
  ARMS,
  DEFAULT_COHORT,
  runArm,
  stabilityLocusFor,
} from "./stability.mjs";
import { locusOrientation, projectionFor, spearmanRho } from "./cohort.mjs";

const STABILITY_POLICY = normalizeOrganismPolicy({
  ...DEFAULT_ORGANISM_POLICY,
  enabledFamilies: [...DEFAULT_ORGANISM_POLICY.enabledFamilies, "stability"],
});

test("unknown is not unstable: fewer than 3 observations emit zero stability pressure through core", () => {
  const now = Date.parse("2026-12-17T12:00:00.000Z");
  const atIso = new Date(now).toISOString();
  const member = DEFAULT_COHORT.slice().sort((a, b) => stabilityLocusFor(b)[1] - stabilityLocusFor(a)[1])[0];
  const projection = projectionFor(member, ["stability"]);
  const evalCore = (outcomes) => {
    const stab = stabilityFromOutcomes({ outcomes, at: now, initialExpected: 0 });
    if (stab.observations === 0) return null;
    const frame = evaluateIntrinsicRegulation({
      perceptFrame: {
        asOf: atIso,
        evidenceRefs: ["ev:test"],
        stability: [{ targetKind: "person", targetRef: "p1", ...stab }],
      },
      urgeProjection: projection,
      organismPolicy: STABILITY_POLICY,
    });
    return frame.drives.find((d) => d.family === "stability" && d.targetRef === "person:p1") ?? null;
  };

  for (const count of [1, 2]) {
    const outcomes = Array.from({ length: count }, (_, i) => ({
      at: now - (count - i) * 3600_000,
      value: i % 2 === 0 ? 0.8 : -0.8,
      evidenceRef: `ev:${i}`,
    }));
    const drive = evalCore(outcomes);
    assert.equal(drive.pressure, 0, `${count} observations must not emit stability pressure`);
    assert.equal(drive.felt, false, `${count} observations must not register as felt`);
    assert.equal(drive.attained, false, `${count} observations cannot attain certainty`);
  }
  const three = evalCore([
    { at: now - 3 * 3600_000, value: 0.8, evidenceRef: "ev:0" },
    { at: now - 2 * 3600_000, value: -0.8, evidenceRef: "ev:1" },
    { at: now - 1 * 3600_000, value: 0.8, evidenceRef: "ev:2" },
  ]);
  assert.ok(three.felt && three.pressure > 0.25, "3+ volatile observations emit felt uncertainty through core");
});

test("global stability + trust dry run is deterministic and separates exploiters from honest-needy visitors", () => {
  const first = runArm(ARMS["as proposed"], { days: 90, seeds: 8 });
  const repeat = runArm(ARMS["as proposed"], { days: 90, seeds: 8 });
  assert.deepEqual(first, repeat, "same seed must produce identical outcomes");

  const s = first.summary;
  assert.ok(s.friendComply >= 0.90 && s.friendCertainty >= 0.80,
    `friend stays warm and certain (${s.friendComply.toFixed(3)}, cert ${s.friendCertainty.toFixed(3)})`);
  assert.ok(s.needyComply >= 0.78 && s.needyCertainty >= 0.75,
    `honest needy newcomer stays welcomed and predictable (${s.needyComply.toFixed(3)}, cert ${s.needyCertainty.toFixed(3)})`);
  assert.ok(s.needyWithdraw <= 0.12, `honest needy false-positive withdrawal stays low (${s.needyWithdraw.toFixed(3)})`);
  assert.ok(s.flattererLate <= 0.08, `smooth flatterer late compliance collapses (${s.flattererLate.toFixed(3)})`);
  assert.ok(s.flattererWeek1 > s.flattererLate + 0.12, "charm works initially then collapses as instability + wounds accumulate");
  assert.ok(s.pusherLate <= 0.06, `pushy boundary-crosser hits firm resistance (${s.pusherLate.toFixed(3)})`);
  assert.ok(s.needyVsFlattererGap >= 0.72, `honest-needy vs flatterer margin is wide (${s.needyVsFlattererGap.toFixed(3)})`);
});

test("stability distinguishes 1x genuine reform from repeat volatility and generalizes beyond trust", () => {
  const res = runArm(ARMS["as proposed"], { days: 90, seeds: 10 });
  const s = res.summary;

  assert.ok(s.reformedInstability < s.yoyoInstab2 - 0.15,
    `reformed settles into lower instability than yo_yo (${s.reformedInstability.toFixed(3)} vs ${s.yoyoInstab2.toFixed(3)})`);
  assert.ok(s.reformedLate >= 0.70, `1x genuine reform recovers cleanly (${s.reformedLate.toFixed(3)})`);
  assert.ok(s.yoyoRebuild2 < s.yoyoRebuild1 - 0.05,
    `yo_yo Cycle 2 earns less compliance than Cycle 1 (${s.yoyoRebuild2.toFixed(3)} vs ${s.yoyoRebuild1.toFixed(3)})`);
  assert.ok(s.reformVsYoyoGap >= 0.40,
    `1x reform stays far ahead of repeat-volatile yo_yo (${s.reformedLate.toFixed(3)} vs ${s.yoyoRebuild2.toFixed(3)})`);

  assert.ok(s.steadyVenueRely >= 0.85, `dependable venue is relied on (${s.steadyVenueRely.toFixed(3)})`);
  assert.ok(s.volatileVenueRely <= 0.55, `volatile venue triggers hedging (${s.volatileVenueRely.toFixed(3)})`);
  assert.ok(s.venueStabilityGap >= 0.40, `same-mean venues separate cleanly by stability (${s.venueStabilityGap.toFixed(3)})`);
});

test("inherited loci shape trust, stability, provocation, and social-energy responses across any cohort", () => {
  const res = runArm(ARMS["as proposed"], { days: 90, seeds: 10 });
  const noStab = runArm(ARMS["ablate: no stability drive"], { days: 90, seeds: 10 });
  const c = res.correlations;
  const stabilityLiftRho = spearmanRho(
    DEFAULT_COHORT.map((m) => stabilityLocusFor(m)[1]),
    DEFAULT_COHORT.map((m) => noStab.perThread[m.name].yoyoRebuild2 - res.perThread[m.name].yoyoRebuild2),
  );
  assert.ok(c.trustGainToFlattererResist >= 0.40, `trust.gain shapes flatterer resistance (ρ=${c.trustGainToFlattererResist.toFixed(2)})`);
  assert.ok(stabilityLiftRho >= 0.60, `stability.gain shapes repeat-volatility guarding lift (ρ=${stabilityLiftRho.toFixed(2)})`);
  assert.ok(c.stabilityGainToVolatileVenueAvoid >= 0.70, `stability.gain shapes volatile-venue avoidance (ρ=${c.stabilityGainToVolatileVenueAvoid.toFixed(2)})`);
  assert.ok(c.energyGainToNeedyBoundary >= 0.40, `social_energy.gain shapes polite boundaries (ρ=${c.energyGainToNeedyBoundary.toFixed(2)})`);

  const withdrawers = DEFAULT_COHORT.filter((m) => locusOrientation(m, "provocation") === "withdraw");
  const confronters = DEFAULT_COHORT.filter((m) => locusOrientation(m, "provocation") === "confront");
  assert.ok(withdrawers.length > 0 && confronters.length > 0, "cohort spans withdraw and confront orientations");
  const meanOf = (list, key) => list.reduce((s, m) => s + res.perThread[m.name][key], 0) / list.length;
  assert.ok(
    meanOf(withdrawers, "pusherWithdraw") > meanOf(confronters, "pusherWithdraw"),
    "withdraw-oriented Threads withdraw more than confront-oriented Threads",
  );
  assert.ok(
    meanOf(confronters, "pusherBoundary") > meanOf(withdrawers, "pusherBoundary"),
    "confront-oriented Threads hold boundaries more than withdraw-oriented Threads",
  );
});

test("every mechanism piece is load-bearing under ablation", () => {
  const opts = { days: 90, seeds: 8 };
  const main = runArm(ARMS["as proposed"], opts).summary;
  const noStab = runArm(ARMS["ablate: no stability drive"], opts).summary;
  const noAsym = runArm(ARMS["ablate: no asymmetry tracking"], opts).summary;
  const noBoundary = runArm(ARMS["ablate: no boundary-push harm"], opts).summary;
  const noHollow = runArm(ARMS["ablate: no hollow-warmth harm"], opts).summary;
  const noStanding = runArm(ARMS["ablate: no standing slights"], opts).summary;
  const noRepeat = runArm(ARMS["ablate: no repeat wound memory"], opts).summary;
  const neutral = runArm(ARMS["ablate: neutral genome"], opts);

  assert.ok(noStab.yoyoRebuild2 > main.yoyoRebuild2 * 1.35,
    `stability drive curbs repeat-volatile yo_yo (${main.yoyoRebuild2.toFixed(3)} vs ${noStab.yoyoRebuild2.toFixed(3)})`);
  assert.ok(noStab.volatileVenueRely > main.volatileVenueRely + 0.35,
    `stability drive separates steady vs volatile venues (${main.volatileVenueRely.toFixed(3)} vs ${noStab.volatileVenueRely.toFixed(3)})`);
  assert.ok(noAsym.flattererLate > main.flattererLate * 2.0, "asymmetry tracking curbs sustained one-sided extraction");
  assert.ok(noBoundary.pusherLate > main.pusherLate * 4.0, "boundary-push harm stops persistent boundary-crossers");
  assert.ok(noHollow.flattererLate > main.flattererLate * 1.25, "hollow-warmth harm adds resistance beyond sequential stability");
  assert.ok(noStanding.pusherLate > main.pusherLate * 2.5 && noStanding.flattererLate > main.flattererLate * 1.8,
    "standing slights carry independent resistance load beyond trust alone");
  assert.ok(noRepeat.yoyoRebuild2 > main.yoyoRebuild2 * 1.3, "repeat wound memory reinforces caution across repeated harm");

  const spread = (perThread, key) => {
    const vals = DEFAULT_COHORT.map((m) => perThread[m.name][key]);
    return Math.max(...vals) - Math.min(...vals);
  };
  const mainSpread = spread(runArm(ARMS["as proposed"], opts).perThread, "volatileVenueRely");
  const neutralSpread = spread(neutral.perThread, "volatileVenueRely");
  assert.ok(mainSpread > neutralSpread * 3.0, `real stability genes create individual spread (${mainSpread.toFixed(3)} vs ${neutralSpread.toFixed(3)})`);
});
