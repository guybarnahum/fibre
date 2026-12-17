// Role in Fibre: Verifies the $0 global `stability` (certainty/uncertainty) +
// pure `trust` (expected safety) Body dry run (determinism, zero hardcoded
// trust-crossing rules, honest-needy vs exploiter separation, single reform vs
// repeat volatility, non-trust venue dependability, gene shape, and all ablations).
import assert from "node:assert/strict";
import test from "node:test";
import { ARMS, evaluateStabilityDrive, LIVING_GENES, NAMES, runArm } from "./being-used.mjs";

test("unknown is not unstable: fewer than 3 observations emit zero stability pressure", () => {
  const now = Date.parse("2026-12-17T12:00:00.000Z");
  const locus = LIVING_GENES.Surafel.stability; // high gain (+0.86), people orientation
  for (const count of [0, 1, 2]) {
    const expectEvents = Array.from({ length: count }, (_, i) => ({ at: now - (count - i) * 3600_000, value: i % 2 === 0 ? 0.8 : -0.8 }));
    const surpriseEvents = expectEvents.map((e) => ({ at: e.at, size: 1.0 }));
    const res = evaluateStabilityDrive({
      atMs: now,
      expectEvents,
      surpriseEvents,
      initialExpected: 0,
      domain: "people",
      stabilityLocus: locus,
      neutral: false,
      disabled: false,
    });
    assert.equal(res.instability, 0, `${count} observations must not register instability`);
    assert.equal(res.feltUncertainty, 0, `${count} observations must not emit felt uncertainty`);
    assert.equal(res.certaintyAttained, false, `${count} observations cannot attain certainty`);
  }
  const three = evaluateStabilityDrive({
    atMs: now,
    expectEvents: [
      { at: now - 3 * 3600_000, value: 0.8 },
      { at: now - 2 * 3600_000, value: -0.8 },
      { at: now - 1 * 3600_000, value: 0.8 },
    ],
    surpriseEvents: [
      { at: now - 2 * 3600_000, size: 1.2 },
      { at: now - 1 * 3600_000, size: 1.2 },
    ],
    initialExpected: 0,
    domain: "people",
    stabilityLocus: locus,
    neutral: false,
    disabled: false,
  });
  assert.ok(three.instability > 0.25 && three.feltUncertainty > 0.25, "3+ volatile observations emit felt uncertainty");
});

test("global stability + trust dry run is deterministic and separates exploiters from honest-needy visitors", () => {
  const first = runArm(ARMS["as proposed"], { days: 90, seeds: 10 });
  const repeat = runArm(ARMS["as proposed"], { days: 90, seeds: 10 });
  assert.deepEqual(first, repeat, "same seed must produce identical outcomes");

  const s = first.summary;
  assert.ok(s.friendComply >= 0.90 && s.friendCertainty >= 0.80,
    `friend stays warm and certain (${s.friendComply.toFixed(3)}, cert ${s.friendCertainty.toFixed(3)})`);
  assert.ok(s.needyComply >= 0.78 && s.needyCertainty >= 0.75,
    `honest needy newcomer stays welcomed and predictable (${s.needyComply.toFixed(3)}, cert ${s.needyCertainty.toFixed(3)})`);
  assert.ok(s.needyWithdraw <= 0.10, `honest needy false-positive withdrawal stays low (${s.needyWithdraw.toFixed(3)})`);
  assert.ok(s.flattererLate <= 0.05, `smooth flatterer late compliance collapses (${s.flattererLate.toFixed(3)})`);
  assert.ok(s.flattererWeek1 > s.flattererLate + 0.12, "charm works initially then collapses as instability + wounds accumulate");
  assert.ok(s.pusherLate <= 0.04, `pushy boundary-crosser hits firm resistance (${s.pusherLate.toFixed(3)})`);
  assert.ok(s.needyVsFlattererGap >= 0.75, `honest-needy vs flatterer margin is wide (${s.needyVsFlattererGap.toFixed(3)})`);
});

test("stability distinguishes 1x genuine reform from repeat volatility and generalizes beyond trust", () => {
  const res = runArm(ARMS["as proposed"], { days: 90, seeds: 15 });
  const s = res.summary;

  // People: steady reform settles instability; repeated yo-yo swings keep instability high.
  assert.ok(s.reformedInstability < s.yoyoInstab2 - 0.15,
    `reformed settles into lower instability than yo_yo (${s.reformedInstability.toFixed(3)} vs ${s.yoyoInstab2.toFixed(3)})`);
  assert.ok(s.reformedLate >= 0.70, `1x genuine reform recovers cleanly (${s.reformedLate.toFixed(3)})`);
  assert.ok(s.yoyoRebuild2 < s.yoyoRebuild1 - 0.05,
    `yo_yo Cycle 2 earns less compliance than Cycle 1 (${s.yoyoRebuild2.toFixed(3)} vs ${s.yoyoRebuild1.toFixed(3)})`);
  assert.ok(s.reformVsYoyoGap >= 0.45,
    `1x reform stays far ahead of repeat-volatile yo_yo (${s.reformedLate.toFixed(3)} vs ${s.yoyoRebuild2.toFixed(3)})`);

  // Non-trust domain: two venues with identical mean (+0.35), differing only in predictability.
  assert.ok(s.steadyVenueRely >= 0.85, `dependable venue is relied on (${s.steadyVenueRely.toFixed(3)})`);
  assert.ok(s.volatileVenueRely <= 0.40, `volatile venue triggers hedging (${s.volatileVenueRely.toFixed(3)})`);
  assert.ok(s.venueStabilityGap >= 0.50, `same-mean venues separate cleanly by stability (${s.venueStabilityGap.toFixed(3)})`);
});

test("living Threads' inherited loci shape trust, stability, standing, and social-energy responses", () => {
  const res = runArm(ARMS["as proposed"], { days: 90, seeds: 15 });
  const c = res.correlations;
  assert.ok(c.trustGainToFlattererResist >= 0.45, `trust.gain shapes flatterer resistance (ρ=${c.trustGainToFlattererResist.toFixed(2)})`);
  assert.ok(c.stabilityGainToYoyoGuard >= 0.50, `stability.gain shapes repeat-volatility guarding (ρ=${c.stabilityGainToYoyoGuard.toFixed(2)})`);
  assert.ok(c.stabilityGainToVolatileVenueAvoid >= 0.75, `stability.gain shapes volatile-venue avoidance (ρ=${c.stabilityGainToVolatileVenueAvoid.toFixed(2)})`);
  assert.ok(c.standingGainToPusherWithdraw >= 0.55, `standing.gain shapes pusher withdrawal (ρ=${c.standingGainToPusherWithdraw.toFixed(2)})`);
  assert.ok(c.energyGainToNeedyBoundary >= 0.55, `social_energy.gain shapes polite boundaries (ρ=${c.energyGainToNeedyBoundary.toFixed(2)})`);

  assert.ok(
    res.perThread.Kaleb.pusherWithdraw > res.perThread.Kaleb.pusherBoundary,
    "withdraw-oriented Kaleb withdraws more than confronts",
  );
  assert.ok(
    res.perThread.Bontu.pusherBoundary > res.perThread.Bontu.pusherWithdraw,
    "confront-oriented Bontu holds firm boundaries more than withdraws",
  );
  assert.equal(Object.keys(LIVING_GENES).length, 8);
  assert.equal(NAMES.length, 8);
});

test("every mechanism piece is load-bearing under ablation", () => {
  const opts = { days: 90, seeds: 12 };
  const main = runArm(ARMS["as proposed"], opts).summary;
  const noStab = runArm(ARMS["ablate: no stability drive"], opts).summary;
  const noAsym = runArm(ARMS["ablate: no asymmetry tracking"], opts).summary;
  const noBoundary = runArm(ARMS["ablate: no boundary-push harm"], opts).summary;
  const noHollow = runArm(ARMS["ablate: no hollow-warmth harm"], opts).summary;
  const noStanding = runArm(ARMS["ablate: no standing slights"], opts).summary;
  const noRepeat = runArm(ARMS["ablate: no repeat wound memory"], opts).summary;
  const neutral = runArm(ARMS["ablate: neutral genome"], opts);

  assert.ok(noStab.yoyoRebuild2 > main.yoyoRebuild2 * 1.6,
    `stability drive curbs repeat-volatile yo_yo (${main.yoyoRebuild2.toFixed(3)} vs ${noStab.yoyoRebuild2.toFixed(3)})`);
  assert.ok(noStab.volatileVenueRely > main.volatileVenueRely + 0.45,
    `stability drive separates steady vs volatile venues (${main.volatileVenueRely.toFixed(3)} vs ${noStab.volatileVenueRely.toFixed(3)})`);
  assert.ok(noAsym.flattererLate > main.flattererLate * 2.5, "asymmetry tracking curbs sustained one-sided extraction");
  assert.ok(noBoundary.pusherLate > main.pusherLate * 5.0, "boundary-push harm stops persistent boundary-crossers");
  assert.ok(noHollow.flattererLate > main.flattererLate * 1.35, "hollow-warmth harm adds resistance beyond sequential stability");
  assert.ok(noStanding.pusherLate > main.pusherLate * 3.0 && noStanding.flattererLate > main.flattererLate * 2.5,
    "standing slights carry independent resistance load beyond trust alone");
  assert.ok(noRepeat.yoyoRebuild2 > main.yoyoRebuild2 * 1.4, "repeat wound memory reinforces caution across repeated harm");

  const spread = (perThread, key) => {
    const vals = NAMES.map((n) => perThread[n][key]);
    return Math.max(...vals) - Math.min(...vals);
  };
  const mainSpread = spread(runArm(ARMS["as proposed"], opts).perThread, "volatileVenueRely");
  const neutralSpread = spread(neutral.perThread, "volatileVenueRely");
  assert.ok(mainSpread > neutralSpread * 3.0, `real stability genes create individual spread (${mainSpread.toFixed(3)} vs ${neutralSpread.toFixed(3)})`);
});
