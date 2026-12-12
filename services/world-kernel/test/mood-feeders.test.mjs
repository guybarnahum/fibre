import assert from "node:assert/strict";
import test from "node:test";
import { vicariousMoodMoments } from "../src/vicarious.mjs";
import { closureMoodMoments } from "../src/reading-closure.mjs";
import { moodOf } from "../src/social-body.mjs";

const AT = "2026-12-11T15:00:00.000Z";

test("vicarious story moments dip mood for admired loss and lift it when an open danger fate resolves safely", () => {
  const rows = [
    { sittingId: "s1", workRef: "story:1", whoKey: "moses", who: "Moses", at: "2026-12-10T10:00:00.000Z", happened: "in_danger", struck: "admire" },
    { sittingId: "s2", workRef: "story:1", whoKey: "moses", who: "Moses", at: "2026-12-11T14:00:00.000Z", happened: "safe_again", struck: "admire" },
    { sittingId: "s3", workRef: "story:1", whoKey: "nimrod", who: "Nimrod", at: "2026-12-11T14:30:00.000Z", happened: "achieved", struck: "dislike" },
  ];
  const experienceStore = {
    storyPeopleRead: () => rows,
    storyAppearances: (_tid, _workRef, who, { before }) =>
      rows.filter((r) => r.who === who && r.at < before).map((r) => ({ at: r.at, struck: r.struck, happened: r.happened })),
  };
  const moments = vicariousMoodMoments({ experienceStore, threadId: "thr_1", at: AT });
  assert.equal(moments.length, 3);
  assert.ok(moments[0].value < 0, "admired character in danger dips mood");
  assert.ok(moments[1].value > Math.abs(moments[0].value), "resolving open danger in relief lifts mood stronger than ordinary damping");
  assert.ok(moments[2].value < 0, "disliked character achieving flips sign into sour mood");
});

test("closure answer joy lifts mood through doing, stronger when worked out than when told", () => {
  const experienceStore = {
    readingContacts: () => [
      { at: "2026-12-10T09:00:00.000Z", passages: 3 },
      { at: "2026-12-11T09:00:00.000Z", passages: 3 },
    ],
    listEngagementReadings: () => [
      { at: "2026-12-10T09:00:00.000Z", reading: "new" },
      { at: "2026-12-11T09:00:00.000Z", reading: "new" },
    ],
    questionsAnswered: () => [
      { questionId: "q1", workRef: "book:1", at: "2026-12-11T13:00:00.000Z", how: "told" },
      { questionId: "q2", workRef: "book:1", at: "2026-12-11T14:00:00.000Z", how: "worked_out" },
    ],
  };
  const moments = closureMoodMoments({ experienceStore, threadId: "thr_1", at: AT });
  assert.equal(moments.length, 2);
  assert.ok(moments[0].value > 0 && moments[1].value > moments[0].value, "worked_out answer lifts mood more than told");
  const baseMood = moodOf({ people: [], doing: [], at: AT });
  const liftedMood = moodOf({ people: [], doing: moments, at: AT });
  assert.ok(liftedMood.level > baseMood.level + 0.3, "closure answer joy materially lifts mood level");
});
