import assert from "node:assert/strict";
import test from "node:test";
import { happeningsOf, otherOf, otherRefOf, readableHeardEntity } from "../src/happenings.mjs";

// ADR-0052 §3: one reader; a story read and something heard become the same shape.
test("people in stories and things heard become one shape, oldest first, each with its durable source", () => {
  const experienceStore = {
    storyPeopleRead: (_threadId, { endangered }) => (endangered ? [] : [
      { workRef: "book:exodus", whoKey: "moses", who: "Moses", happened: "in_danger", struck: "admire", at: "2026-12-01T10:00:00.000Z", sittingId: "sit_1" },
    ]),
    heardEncounters: () => [
      { entity: "figure:marta_bekele", happened: "credited", tone: 0.4, at: "2026-12-01T12:00:00.000Z", sourceRef: "enc_2" },
      { entity: "thread:thr_0000000000000000000000000000000000000009", happened: "in_danger", tone: 0.6, at: "2026-12-01T09:00:00.000Z", sourceRef: "enc_1" },
    ],
  };
  const all = happeningsOf({ experienceStore, threadId: "thr_self", since: "2026-11-01T00:00:00.000Z", until: "2026-12-02T00:00:00.000Z" });
  assert.deepEqual(all.map((h) => [h.channel, h.subject, h.happened, h.source]), [
    ["told_about", "thread:thr_0000000000000000000000000000000000000009", "in_danger", "enc_1"],
    ["read", "figure:book:exodus:moses", "in_danger", "sitting:sit_1"],
    ["told_about", "figure:marta_bekele", "credited", "enc_2"],
  ]);
  assert.equal(all[0].subjectName, "someone you heard about");
  assert.equal(otherRefOf(all[1]), "story:book:exodus:moses");
  assert.deepEqual(otherOf(all[1]), { kind: "story", workRef: "book:exodus", who: "Moses" });
  assert.equal(otherRefOf(all[2]), "heard:figure:marta_bekele");
  const endangered = happeningsOf({ experienceStore, threadId: "thr_self", since: "2026-11-01T00:00:00.000Z", until: "2026-12-02T00:00:00.000Z", endangered: true });
  assert.deepEqual(endangered.map((h) => h.source), ["enc_1"], "only those once in danger are held as fates");
  assert.equal(readableHeardEntity("human:person_neighbour01"), "person neighbour01");
});
