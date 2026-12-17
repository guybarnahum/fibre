// Role in Fibre: Verifies the $0 being-used, manipulative-visitor resistance,
// and retained trust-crossing history Body dry run (determinism, honest-needy
// vs exploiter separation, directional trust crossings, repeat-crossing memory,
// gene shape, and every ablation load-bearing).
import assert from "node:assert/strict";
import test from "node:test";
import { ARMS, LIVING_GENES, NAMES, runArm } from "./being-used.mjs";

test("being-used dry run is deterministic by seed and separates exploiters from honest-needy visitors", () => {
  const first = runArm(ARMS["as proposed"], { days: 90, seeds: 10 });
  const repeat = runArm(ARMS["as proposed"], { days: 90, seeds: 10 });
  assert.deepEqual(first, repeat, "same seed must produce identical outcomes");

  const s = first.summary;
  assert.ok(s.friendComply >= 0.88, `friend engagement stays warm (${s.friendComply.toFixed(3)})`);
  assert.ok(s.needyComply >= 0.75, `honest needy newcomer stays welcomed (${s.needyComply.toFixed(3)})`);
  assert.ok(s.needyWithdraw <= 0.10, `honest needy false-positive withdrawal stays low (${s.needyWithdraw.toFixed(3)})`);
  assert.ok(s.flattererLate <= 0.10, `smooth flatterer late compliance collapses (${s.flattererLate.toFixed(3)})`);
  assert.ok(s.flattererWeek1 > s.flattererLate + 0.12, "charm works at first then fades as extraction lands");
  assert.ok(s.pusherLate <= 0.08, `pushy boundary-crosser hits firm resistance (${s.pusherLate.toFixed(3)})`);
  assert.ok(s.needyVsFlattererGap >= 0.70, `honest-needy vs flatterer margin is wide (${s.needyVsFlattererGap.toFixed(3)})`);
});

test("trust-crossing history is retained in both directions, felt in mood, and weighs repeat crossings", () => {
  const res = runArm(ARMS["as proposed"], { days: 90, seeds: 15 });
  const s = res.summary;

  // Non-trust -> trust (honest newcomer earning trust) is retained and felt warmly.
  assert.ok(s.needyEnteredTrust >= 0.85, `honest needy newcomer crosses into trust (${s.needyEnteredTrust.toFixed(2)})`);
  assert.ok(s.needyCrossingMood > 0.05, `crossing into trust is felt warmly in mood (${s.needyCrossingMood.toFixed(3)})`);

  // Trust -> non-trust -> trust (single rupture, genuine steady reform) heals back.
  assert.ok(s.reformedFalls >= 0.90, `reformed records its trust fall (${s.reformedFalls.toFixed(2)})`);
  assert.ok(s.reformedRebuilds >= 0.75, `reformed crosses back into trust (${s.reformedRebuilds.toFixed(2)})`);
  assert.ok(s.reformedLate >= 0.70, `single-rupture genuine reform earns real repair (${s.reformedLate.toFixed(3)})`);

  // Crossing more than once (yo_yo) is noted, feels worse, and resists a second charm cycle.
  assert.ok(s.yoyoFalls > s.reformedFalls + 0.35, `yo_yo crosses out of trust more than once (${s.yoyoFalls.toFixed(2)})`);
  assert.ok(s.yoyoRepeatNoted >= 0.40, `repeat crossings are retained (${s.yoyoRepeatNoted.toFixed(2)})`);
  assert.ok(s.yoyoCrossingMood < s.reformedCrossingMood - 0.10, "repeat betrayal hurts mood more deeply than single reformed fall");
  assert.ok(s.yoyoRebuild2 < s.yoyoRebuild1 - 0.15,
    `same nice behavior after 2nd breach earns far less trust (${s.yoyoRebuild2.toFixed(3)} vs ${s.yoyoRebuild1.toFixed(3)})`);
  assert.ok(s.reformVsYoyoGap >= 0.45,
    `1x genuine reform stays far ahead of 2x+ yo-yo (${s.reformedLate.toFixed(3)} vs ${s.yoyoRebuild2.toFixed(3)})`);
});

test("living Threads' inherited loci shape resistance, style, and repeat-crossing guard", () => {
  const res = runArm(ARMS["as proposed"], { days: 90, seeds: 15 });
  const c = res.correlations;
  assert.ok(c.trustGainToFlattererResist >= 0.55, `trust.gain shapes flatterer resistance (ρ=${c.trustGainToFlattererResist.toFixed(2)})`);
  assert.ok(c.trustGainToYoyoGuard >= 0.45, `trust.gain shapes repeat-crosser guarding (ρ=${c.trustGainToYoyoGuard.toFixed(2)})`);
  assert.ok(c.standingGainToPusherWithdraw >= 0.45, `standing.gain shapes pusher withdrawal (ρ=${c.standingGainToPusherWithdraw.toFixed(2)})`);
  assert.ok(c.energyGainToNeedyBoundary >= 0.50, `social_energy.gain shapes polite boundaries (ρ=${c.energyGainToNeedyBoundary.toFixed(2)})`);

  assert.ok(
    res.perThread.Kaleb.pusherWithdraw > res.perThread.Kaleb.pusherBoundary,
    "withdraw-oriented Kaleb withdraws more than confronts",
  );
  assert.ok(
    res.perThread.Bontu.pusherBoundary > res.perThread.Bontu.pusherWithdraw,
    "confront-oriented Bontu holds firm boundaries more than withdraws",
  );
  assert.ok(
    res.perThread.Nathan.flattererWeek1 > res.perThread.Habiba.flattererWeek1 + 0.30,
    "warmth/appease Nathan is initially more vulnerable to flattery than guarded Habiba",
  );
  assert.equal(Object.keys(LIVING_GENES).length, 8);
  assert.equal(NAMES.length, 8);
});

test("every mechanism piece is load-bearing under ablation", () => {
  const opts = { days: 90, seeds: 12 };
  const main = runArm(ARMS["as proposed"], opts).summary;
  const noCrossing = runArm(ARMS["ablate: no crossing history"], opts).summary;
  const noAsym = runArm(ARMS["ablate: no asymmetry tracking"], opts).summary;
  const noBoundary = runArm(ARMS["ablate: no boundary-push harm"], opts).summary;
  const noHollow = runArm(ARMS["ablate: no hollow-warmth harm"], opts).summary;
  const noStanding = runArm(ARMS["ablate: no standing slights"], opts).summary;
  const noRepeat = runArm(ARMS["ablate: no repeat wound memory"], opts).summary;
  const neutral = runArm(ARMS["ablate: neutral genome"], opts);

  assert.ok(noCrossing.yoyoRebuild2 > main.yoyoRebuild2 * 1.5,
    `crossing history prevents yo-yo amnesia (${main.yoyoRebuild2.toFixed(3)} vs ${noCrossing.yoyoRebuild2.toFixed(3)})`);
  assert.ok(noAsym.flattererLate > main.flattererLate * 2.5, "asymmetry tracking curbs sustained one-sided extraction");
  assert.ok(noBoundary.pusherLate > main.pusherLate * 3.0, "boundary-push harm stops persistent boundary-crossers");
  assert.ok(noHollow.flattererLate > main.flattererLate * 1.5, "hollow-warmth harm catches praise-then-cold flatterers");
  assert.ok(noStanding.pusherLate > main.pusherLate * 2.5 && noStanding.flattererLate > main.flattererLate * 2.5,
    "standing slights carry independent resistance load beyond trust alone");
  assert.ok(noRepeat.yoyoRebuild2 > main.yoyoRebuild2 * 1.3, "repeat wound memory reinforces caution across repeated harm");

  const spread = (perThread, key) => {
    const vals = NAMES.map((n) => perThread[n][key]);
    return Math.max(...vals) - Math.min(...vals);
  };
  const mainSpread = spread(runArm(ARMS["as proposed"], opts).perThread, "needyComply");
  const neutralSpread = spread(neutral.perThread, "needyComply");
  assert.ok(mainSpread > neutralSpread * 2.5, `real genes create individual spread (${mainSpread.toFixed(3)} vs ${neutralSpread.toFixed(3)})`);
});
