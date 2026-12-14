import assert from "node:assert/strict";
import test from "node:test";
import { evaluateIntrinsicRegulation } from "#core/src/intrinsic-regulation.mjs";
import { latelyLivedByFamily, othersInMind, vicariousMoodMoments } from "../src/vicarious.mjs";

const AT = "2026-12-12T15:00:00.000Z";

test("closeToHome eases vicarious damping in the regulation core from 1/2 toward 1 without exceeding first-person", () => {
  const evalWith = (closeToHome) => evaluateIntrinsicRegulation({
    perceptFrame: {
      asOf: AT,
      evidenceRefs: ["test:close"],
      others: [{
        otherRef: "story:book:1:alice",
        family: "standing",
        size: -0.8,
        attitude: 0.75,
        situation: "humiliated_publicly",
        open: false,
        ...(closeToHome === undefined ? {} : { closeToHome }),
        evidenceRefs: ["sitting:s1"],
      }],
    },
    runtimeBaselines: {},
    urgeProjection: null,
    organismPolicy: null,
  }).drives.find((d) => d.vicarious);

  const base = evalWith(undefined);
  const partial = evalWith(0.6);
  const full = evalWith(1);
  assert.ok(Math.abs(base.pressure - 0.3) < 1e-6, "default damping stays 0.5 (0.8 * 0.75 * 0.5 = 0.30)");
  assert.ok(Math.abs(partial.pressure - 0.48) < 1e-6, "closeToHome=0.6 eases damping to 0.8 (0.48)");
  assert.ok(Math.abs(full.pressure - 0.6) < 1e-6, "closeToHome=1.0 reaches 1.0 * |size| * |attitude| = 0.60");
  assert.ok(full.pressure <= 0.8, "vicarious pressure never exceeds first-person intensity");
  assert.ok(partial.progressError < base.progressError, "signed valence strengthens with closeToHome");
});

test("lately lived standing or attachment events heighten matching vicarious story moments and fade over days", () => {
  const freshLately = latelyLivedByFamily({
    at: AT,
    self: { felt: [{ at: "2026-12-12T12:00:00.000Z", value: -0.8 }] },
    bonds: [{ longing: 0.5, joy: 0 }],
  });
  const oldLately = latelyLivedByFamily({
    at: AT,
    self: { felt: [{ at: "2026-12-03T12:00:00.000Z", value: -0.8 }] },
    bonds: [],
  });
  assert.ok(freshLately.standing > 0.7, "recent slight produces strong standing closeToHome");
  assert.ok(oldLately.standing < freshLately.standing / 4, "standing closeToHome fades with a 3-day half-life");
  assert.equal(freshLately.attachment_proximity, 0.5);
  assert.equal(freshLately.safety_threat, 0);

  const rows = [
    { sittingId: "s1", workRef: "story:1", whoKey: "joseph", who: "Joseph", at: "2026-12-12T14:00:00.000Z", happened: "humiliated_publicly", struck: "admire" },
  ];
  const experienceStore = {
    storyPeopleRead: () => rows,
    storyAppearances: (_tid, _w, _who, { before }) =>
      rows.filter((r) => r.at < before).map((r) => ({ at: r.at, struck: r.struck, happened: r.happened })),
  };
  const distant = othersInMind({ experienceStore, threadId: "thr_1", at: AT, lately: {} });
  const close = othersInMind({ experienceStore, threadId: "thr_1", at: AT, lately: freshLately });
  assert.equal(distant[0].closeToHome, undefined);
  assert.ok(close[0].closeToHome > 0.7);

  const moodDistant = vicariousMoodMoments({ experienceStore, threadId: "thr_1", at: AT, lately: {} });
  const moodClose = vicariousMoodMoments({ experienceStore, threadId: "thr_1", at: AT, lately: freshLately });
  assert.ok(Math.abs(moodClose[0].value) > Math.abs(moodDistant[0].value), "closeToHome eases vicarious mood spillover too");
});

test("a hurt from someone is not danger lived: it brings no story's danger closer to home", () => {
  const lately = latelyLivedByFamily({ at:AT, trust:[{ personRef:"thr_b", trust:0.2, hurt:0.9 }] });
  assert.equal(lately.safety_threat, 0, "a hurt from a person was taken as danger lived");
});
