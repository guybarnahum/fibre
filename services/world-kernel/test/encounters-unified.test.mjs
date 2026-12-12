import assert from "node:assert/strict";
import test from "node:test";
import {
  doorsForEntity,
  encountersOf,
  entityRefOf,
  NON_MET_DOORS,
  normalizeEntity,
  recognitionOf,
} from "../src/encounters.mjs";
import { bondOf, regardOfOther } from "../src/social-body.mjs";

const AT = "2026-12-11T15:00:00.000Z";

test("encountersOf projects threads, works, and story figures into one typed encounter shape", () => {
  const experienceStore = {
    listSocialContacts: () => [
      { at: "2026-12-09T10:00:00.000Z", kind: "conversation", turns: 4 },
      { at: "2026-12-10T10:00:00.000Z", kind: "message", turns: 1 },
    ],
    readingContacts: () => [
      { at: "2026-12-10T08:00:00.000Z", passages: 3 },
    ],
    storyAppearances: () => [
      { at: "2026-12-10T08:00:00.000Z", struck: "admire", happened: "in_danger" },
    ],
  };

  const threadEnc = encountersOf({ experienceStore, threadId: "thr_self", entity: "thread:thr_other", at: AT });
  assert.deepEqual(threadEnc.map((e) => [e.entity, e.channel, e.depth]), [
    ["thread:thr_other", "met", 4],
    ["thread:thr_other", "messaged", 1],
  ]);

  const workEnc = encountersOf({ experienceStore, threadId: "thr_self", entity: "work:gutenberg:2848", at: AT });
  assert.deepEqual(workEnc, [{ entity: "work:gutenberg:2848", channel: "read", at: "2026-12-10T08:00:00.000Z", depth: 3 }]);

  const figEnc = encountersOf({ experienceStore, threadId: "thr_self", entity: { kind: "story", workRef: "gutenberg:2848", who: "Moses" }, at: AT });
  assert.deepEqual(figEnc, [{
    entity: "figure:gutenberg:2848:moses",
    channel: "read",
    at: "2026-12-10T08:00:00.000Z",
    depth: 1,
    tone: 1,
    happened: "in_danger",
  }]);
  assert.equal(entityRefOf(normalizeEntity("figure:gutenberg:2848:Moses")), "figure:gutenberg:2848:moses");
});

test("regardOfOther accepts canonical refs and descriptors identically while non-met channels stay conversation-gated", () => {
  const experienceStore = {
    readingContacts: () => [
      { at: "2026-12-08T08:00:00.000Z", passages: 3 },
      { at: "2026-12-10T08:00:00.000Z", passages: 3 },
    ],
    listEngagementReadings: () => [
      { at: "2026-12-08T08:00:00.000Z", reading: "new", sourceKind: "sitting" },
      { at: "2026-12-10T08:00:00.000Z", reading: "new", sourceKind: "sitting" },
    ],
    storyAppearances: () => [
      { at: "2026-12-08T08:00:00.000Z", struck: "admire", happened: "achieved" },
      { at: "2026-12-10T08:00:00.000Z", struck: "admire", happened: "achieved" },
    ],
    listOpenDoors: () => ["conversation", "contact", "time", "place"],
  };

  const workByObj = regardOfOther({ experienceStore, threadId: "thr_1", other: { kind: "work", workRef: "book:1" }, at: AT });
  const workByRef = regardOfOther({ experienceStore, threadId: "thr_1", other: "work:book:1", at: AT });
  assert.deepEqual(workByRef, workByObj);
  assert.ok(workByRef.knowing > 0 && workByRef.warmth > 0);

  const figByObj = regardOfOther({ experienceStore, threadId: "thr_1", other: { kind: "story", workRef: "book:1", who: "Alice" }, at: AT });
  const figByRef = regardOfOther({ experienceStore, threadId: "thr_1", other: "figure:book:1:Alice", at: AT });
  assert.deepEqual(figByRef, figByObj);

  const figDoors = doorsForEntity({ experienceStore, threadId: "thr_1", entity: "figure:book:1:Alice", at: AT });
  const friendDoors = doorsForEntity({ experienceStore, threadId: "thr_1", entity: "thread:thr_friend", at: AT });
  assert.deepEqual(figDoors, NON_MET_DOORS);
  assert.ok(bondOf({ regard: figByRef, doors: figDoors }) < 0.35, "conversation-door ceiling keeps figures acquaintance-sized");
  assert.ok(bondOf({ regard: figByRef, doors: friendDoors }) > bondOf({ regard: figByRef, doors: figDoors }), "met interpersonal doors outweigh non-met channels");
});

test("recognitionOf unifies thread, work, figure, and place recognition while preserving ADR-0029 and active-vs-historical work boundaries", () => {
  const worldReader = {
    getThread: (id) => ({ identity: { name: id === "thr_met" ? "Kaleb Bekele" : "Stranger Thread" } }),
  };
  const experienceStore = {
    heardSelfIntroductionName: () => null,
    hasMetEncounter: (_obs, target) => target === "thr_met",
    getThreadReading: (_tid, ref) => (ref === "book:done" ? { status: "finished" } : ref === "book:aside" ? { status: "set_aside" } : null),
    storyAppearances: (_tid, ref, who) => (ref === "book:done" && who === "moses" ? [{ at: "2026-12-10T08:00:00.000Z", struck: "admire", happened: "safe_again" }] : []),
  };
  const livedNowStore = {
    getWorldPlace: (_tid, ref) => (ref === "wpl_cafe" ? { physicalVenue: { displayName: "Tomoca Coffee" } } : null),
  };

  const met = recognitionOf({ threadId: "thr_self", entity: "thread:thr_met", at: AT, worldReader, experienceStore });
  const unmet = recognitionOf({ threadId: "thr_self", entity: "thread:thr_unmet", at: AT, worldReader, experienceStore });
  assert.equal(met.knownAs, "Kaleb Bekele");
  assert.equal(unmet.knownAs, null);

  const doneNoPull = recognitionOf({ threadId: "thr_self", entity: "work:book:done", experienceStore, frame: { drives: [] } });
  assert.equal(doneNoPull.readBefore, "You have read this through already.");
  assert.equal(doneNoPull.yours, null);

  const asideClosure = recognitionOf({
    threadId: "thr_self",
    entity: "work:book:aside",
    experienceStore,
    frame: { drives: [{ targetRef: "work:book:aside", family: "closure", felt: true, pressure: 0.4, attained: false }] },
  });
  assert.equal(asideClosure.readBefore, "You began this once and put it aside.");
  assert.equal(asideClosure.yours, "You put this aside, but something in it still puzzles you.");

  const fig = recognitionOf({ threadId: "thr_self", entity: "figure:book:done:moses", at: AT, experienceStore });
  assert.equal(fig.recognized, true);
  assert.equal(fig.count, 1);

  const place = recognitionOf({ threadId: "thr_self", entity: "place:wpl_cafe", livedNowStore });
  assert.equal(place.recognized, true);
  assert.equal(place.name, "Tomoca Coffee");
});
