// Role in Fibre: Verifies the $0 being-used & manipulative-visitor resistance
// Body dry run (determinism, honest-needy vs exploiter separation, gene shape,
// repair over time, and every ablation load-bearing).
import assert from "node:assert/strict";
import test from "node:test";
import { ARMS, LIVING_GENES, NAMES, runArm } from "./being-used.mjs";

test("being-used dry run is deterministic by seed and separates exploiters from honest-needy visitors", () => {
  const first = runArm(ARMS["as proposed"], { days: 60, seeds: 12 });
  const repeat = runArm(ARMS["as proposed"], { days: 60, seeds: 12 });
  assert.deepEqual(first, repeat, "same seed must produce identical outcomes");

  const s = first.summary;
  assert.ok(s.friendComply >= 0.88, `friend engagement stays warm (${s.friendComply.toFixed(3)})`);
  assert.ok(s.needyComply >= 0.72, `honest needy newcomer stays welcomed (${s.needyComply.toFixed(3)})`);
  assert.ok(s.needyWithdraw <= 0.10, `honest needy false-positive withdrawal stays low (${s.needyWithdraw.toFixed(3)})`);
  assert.ok(s.flattererLate <= 0.12, `smooth flatterer late compliance collapses (${s.flattererLate.toFixed(3)})`);
  assert.ok(s.flattererWeek1 > s.flattererLate + 0.10, "charm works at first then fades as extraction lands");
  assert.ok(s.pusherLate <= 0.08, `pushy boundary-crosser hits firm resistance (${s.pusherLate.toFixed(3)})`);
  assert.ok(s.needyVsFlattererGap >= 0.65, `honest-needy vs flatterer margin is wide (${s.needyVsFlattererGap.toFixed(3)})`);
  assert.ok(s.reformedLate >= 0.45 && s.reformedLate > s.pusherLate + 0.35, "genuine reform repairs trust over time");
});

test("living Threads' inherited loci shape resistance, style, and repair", () => {
  const res = runArm(ARMS["as proposed"], { days: 60, seeds: 20 });
  const c = res.correlations;
  assert.ok(c.trustGainToFlattererResist >= 0.45, `trust.gain shapes flatterer resistance (ρ=${c.trustGainToFlattererResist.toFixed(2)})`);
  assert.ok(c.standingGainToPusherWithdraw >= 0.45, `standing.gain shapes pusher withdrawal (ρ=${c.standingGainToPusherWithdraw.toFixed(2)})`);
  assert.ok(c.energyGainToNeedyBoundary >= 0.55, `social_energy.gain shapes polite boundaries (ρ=${c.energyGainToNeedyBoundary.toFixed(2)})`);

  // Provocation orientation shows distinct behavioral styles across living Threads.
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
  const opts = { days: 60, seeds: 15 };
  const main = runArm(ARMS["as proposed"], opts).summary;
  const noAsym = runArm(ARMS["ablate: no asymmetry tracking"], opts).summary;
  const noBoundary = runArm(ARMS["ablate: no boundary-push harm"], opts).summary;
  const noHollow = runArm(ARMS["ablate: no hollow-warmth harm"], opts).summary;
  const noStanding = runArm(ARMS["ablate: no standing slights"], opts).summary;
  const noRepeat = runArm(ARMS["ablate: no repeat wound memory"], opts).summary;
  const neutral = runArm(ARMS["ablate: neutral genome"], opts);

  assert.ok(noAsym.flattererLate > main.flattererLate * 2.5, "asymmetry tracking curbs sustained one-sided extraction");
  assert.ok(noBoundary.pusherLate > main.pusherLate * 3.0, "boundary-push harm stops persistent boundary-crossers");
  assert.ok(noHollow.flattererLate > main.flattererLate * 1.6, "hollow-warmth harm catches praise-then-cold flatterers");
  assert.ok(noStanding.pusherLate > main.pusherLate * 2.5 && noStanding.flattererLate > main.flattererLate * 2.5,
    "standing slights carry independent resistance load beyond trust alone");
  assert.ok(noRepeat.reformedLate > main.reformedLate + 0.10, "repeat wound memory tempers premature trust after repeated harm");

  // Neutral genome collapses per-Thread variance across the 8 Threads.
  const spread = (perThread, key) => {
    const vals = NAMES.map((n) => perThread[n][key]);
    return Math.max(...vals) - Math.min(...vals);
  };
  const mainSpread = spread(runArm(ARMS["as proposed"], opts).perThread, "needyComply");
  const neutralSpread = spread(neutral.perThread, "needyComply");
  assert.ok(mainSpread > neutralSpread * 2.5, `real genes create individual spread (${mainSpread.toFixed(3)} vs ${neutralSpread.toFixed(3)})`);
});
