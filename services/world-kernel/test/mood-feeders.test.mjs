import assert from "node:assert/strict";
import test from "node:test";
import { vicariousMoodMoments } from "../src/vicarious.mjs";
import { closureMoodMoments } from "../src/reading-closure.mjs";
import { moodOf, talkMoodMoments } from "../src/social-body.mjs";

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

test("talkMoodMoments feeds peak-end live talk engagement into people mood without double-counting sittings", () => {
  const experienceStore = {
    listEngagementReadings: () => [
      // Multi-turn dull talk (counts once as negative peak-end)
      { sourceKind: "turn", sourceRef: "enc_1:1", at: "2026-12-11T10:00:00.000Z", reading: "nothing_new" },
      { sourceKind: "turn", sourceRef: "enc_1:2", at: "2026-12-11T10:00:00.000Z", reading: "nothing_new" },
      // Sparkling talk (peak=1, end=1 -> positive lift)
      { sourceKind: "turn", sourceRef: "enc_2:1", at: "2026-12-11T13:30:00.000Z", reading: "some_new" },
      { sourceKind: "turn", sourceRef: "enc_2:2", at: "2026-12-11T13:30:00.000Z", reading: "new" },
      // Reading sitting must NOT enter talkMoodMoments (doing channel owns reading)
      { sourceKind: "sitting", sourceRef: "sit_1", at: "2026-12-11T14:00:00.000Z", reading: "new" },
    ],
  };
  const moments = talkMoodMoments({ experienceStore, threadId: "thr_1", at: AT });
  assert.equal(moments.length, 2, "two multi-turn talks collapse into two talk moments, excluding reading sittings");
  const dull = moments.find((m) => m.at === "2026-12-11T10:00:00.000Z");
  const spark = moments.find((m) => m.at === "2026-12-11T13:30:00.000Z");
  assert.ok(dull.value < -0.2, "all-nothing_new talk yields a mild negative mood moment");
  assert.ok(spark.value > 0.4, "sparkling new talk yields a clear positive mood moment");

  // Dull talks pull unearned bright mood down; people-oriented Threads feel it stronger than doing-oriented ones.
  const dullOnly = [dull];
  const peopleMood = moodOf({ people: dullOnly, doing: [], at: "2026-12-11T11:00:00.000Z", moodLocus: { orientation: "people" } });
  const doingMood = moodOf({ people: dullOnly, doing: [], at: "2026-12-11T11:00:00.000Z", moodLocus: { orientation: "doing" } });
  assert.ok(peopleMood.level < doingMood.level && peopleMood.level < -0.1, "dull talk sours people-oriented mood more than doing-oriented mood");
});
