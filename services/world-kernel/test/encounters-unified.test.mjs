import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import {
  doorsForEntity,
  encountersOf,
  entityRefOf,
  figureLinkStrength,
  NON_MET_DOORS,
  normalizeEntity,
  recognitionOf,
} from "../src/encounters.mjs";
import { openLivedExperienceStore } from "../src/lived-experience-store.mjs";
import { openWorldStore } from "../src/persistence.mjs";
import { bondOf, regardOf, regardOfOther } from "../src/social-body.mjs";
import { othersInMind, vicariousMoodMoments } from "../src/vicarious.mjs";
import { installedWorldStateStorage } from "./support/world-state-storage-fixture.mjs";

const SEED_THREAD = JSON.parse(readFileSync(
  new URL("../../../fixtures/threads/mina.thread.json", import.meta.url), "utf8",
));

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

test("unified encounters: subjective figure links carry cross-work knowing/warmth with 30-day fading, never name matching, and hearsay respects disclosure & safety trust", () => {
  const dir = mkdtempSync(join(tmpdir(), "fibre-u2b-"));
  const dbPath = join(dir, "world.sqlite");
  try {
    const storage = installedWorldStateStorage(dbPath);
    const world = openWorldStore(storage);
    const exp = openLivedExperienceStore(storage);
    const self = structuredClone(SEED_THREAD);
    self.threadId = "thr_self_u2b"; self.provenance.lastEventId = "evt_self_u2b";
    world.seedThread(self);
    const teller = structuredClone(SEED_THREAD);
    teller.threadId = "thr_teller_u2b"; teller.identity.name = "Kaleb Bekele"; teller.provenance.lastEventId = "evt_teller_u2b";
    world.seedThread(teller);
    const unmet = structuredClone(SEED_THREAD);
    unmet.threadId = "thr_unmet_u2b"; unmet.identity.name = "Bontu Jaalala"; unmet.provenance.lastEventId = "evt_unmet_u2b";
    world.seedThread(unmet);

    // Two distinct works mention "Moses": without a Thread-authored link, Book B starts at zero.
    exp.recordStoryPeople({
      threadId: self.threadId, workRef: "book:exodus", sittingId: "sit_a1", at: "2026-12-01T10:00:00.000Z",
      people: [{ who: "Moses", wants: "lead", fears: "pharaoh", happened: "in_danger", struck: "admire" }],
    });
    exp.recordStoryPeople({
      threadId: self.threadId, workRef: "book:exodus", sittingId: "sit_a2", at: "2026-12-02T10:00:00.000Z",
      people: [{ who: "Moses", wants: "safety", fears: "pursuit", happened: "safe_again", struck: "admire" }],
    });
    exp.recordStoryPeople({
      threadId: self.threadId, workRef: "book:josephus", sittingId: "sit_b1", at: "2026-12-05T10:00:00.000Z",
      people: [{ who: "Moses", wants: "law", fears: "rebellion", happened: "nothing_much", struck: "ordinary" }],
    });

    const unlinked = regardOfOther({ experienceStore: exp, threadId: self.threadId, other: "figure:book:josephus:moses", at: "2026-12-06T10:00:00.000Z" });
    const known = exp.knownFigures(self.threadId, { before: "2026-12-06T10:00:00.000Z", excludeWorkRef: "book:josephus", limit: 6 });
    assert.equal(known.length, 1);
    assert.equal(known[0].entity, "figure:book:exodus:moses");

    // Thread links Josephus's Moses -> Exodus's Moses: knowing and warmth immediately carry over.
    exp.recordFigureLink({
      threadId: self.threadId, aliasWorkRef: "book:josephus", aliasWho: "Moses",
      targetEntity: "figure:book:exodus:moses", at: "2026-12-05T10:00:00.000Z", sourceRef: "sit_b1",
    });
    const linked = regardOfOther({ experienceStore: exp, threadId: self.threadId, other: "figure:book:josephus:moses", at: "2026-12-06T10:00:00.000Z" });
    assert.ok(linked.knowing > unlinked.knowing, "subjective link carries cross-work knowing");
    assert.ok(linked.warmth > unlinked.warmth, "subjective link carries cross-work warmth");

    // Link fades with a 30-day half-life when unborne out.
    assert.ok(Math.abs(figureLinkStrength("2026-12-05T10:00:00.000Z", "2027-01-04T10:00:00.000Z") - 0.5) < 1e-4);
    assert.ok(Math.abs(figureLinkStrength("2026-12-05T10:00:00.000Z", "2027-02-03T10:00:00.000Z") - 0.25) < 1e-4);

    // Hearsay about an unmet real Thread gives faint warmth & vicarious feeling without safety trust or ADR-0029 name leak.
    exp.recordHeardEncounter({
      threadId: self.threadId, entity: `thread:${unmet.threadId}`, tellerThreadId: teller.threadId,
      at: "2026-12-11T14:00:00.000Z", tone: 0.8, happened: "humiliated_publicly", sourceRef: "enc_talk_1",
    });
    const heardRegard = regardOf({ experienceStore: exp, threadId: self.threadId, otherThreadId: unmet.threadId, at: AT });
    assert.ok(heardRegard.knowing > 0 && heardRegard.warmth > 0, "hearsay creates faint prior knowing and warmth");
    assert.equal(heardRegard.trust, 0, "ADR-0045 §3: hearsay never inflates interpersonal safety trust before meeting");

    const rec = recognitionOf({ threadId: self.threadId, entity: `thread:${unmet.threadId}`, at: AT, worldReader: world, experienceStore: exp });
    assert.equal(rec.knownAs, null, "ADR-0029: hearsay never grants visual face-to-name recognition");
    assert.equal(rec.heardOf, true);

    const others = othersInMind({ experienceStore: exp, threadId: self.threadId, at: AT });
    assert.ok(others.some((o) => o.otherRef === `heard:thread:${unmet.threadId}` && o.situation === "humiliated_publicly"),
      "hearsay situation reaches vicarious othersInMind");
    const moodMoments = vicariousMoodMoments({ experienceStore: exp, threadId: self.threadId, at: AT });
    assert.ok(moodMoments.some((m) => m.value < 0), "hearsay humiliation of liked person spills sour mood moment");

    // Place familiarity via encountersOf (read-only over livedNowStore situations).
    const livedNowStore = {
      listRecentSituations: () => [
        { location: { placeRef: "wpl_tomoca" }, establishedAt: "2026-12-09T09:00:00.000Z" },
        { location: { placeRef: "wpl_tomoca" }, establishedAt: "2026-12-10T09:00:00.000Z" },
        { location: { placeRef: "wpl_other" }, establishedAt: "2026-12-10T12:00:00.000Z" },
      ],
    };
    const placeEnc = encountersOf({ experienceStore: exp, livedNowStore, threadId: self.threadId, entity: "place:wpl_tomoca", at: AT });
    assert.equal(placeEnc.length, 2);
    assert.equal(placeEnc[0].channel, "witnessed");
    const placeRegard = regardOfOther({ experienceStore: exp, livedNowStore, threadId: self.threadId, other: "place:wpl_tomoca", at: AT });
    assert.ok(placeRegard.knowing > 0);

    // Append-only triggers reject updates and deletes on both new tables.
    const raw = new DatabaseSync(dbPath);
    assert.throws(() => raw.prepare("UPDATE thread_figure_links SET target_entity='x'").run(), /append-only/u);
    assert.throws(() => raw.prepare("DELETE FROM thread_figure_links").run(), /append-only/u);
    assert.throws(() => raw.prepare("UPDATE thread_heard_encounters SET tone=0").run(), /append-only/u);
    assert.throws(() => raw.prepare("DELETE FROM thread_heard_encounters").run(), /append-only/u);
    raw.close();

    exp.close();
    world.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("what came through a link counts as far as the link still holds, and being told of someone counts as a message does, in knowing as in warmth", () => {
  const appearances = { "book:exodus": Array.from({ length:6 }, (_, i) => ({ at:`2026-11-0${i + 1}T10:00:00.000Z`, struck:"admire", happened:"nothing_much" })) };
  const store = (linkedAt, heard = []) => ({
    storyAppearances:(threadId, workRef) => appearances[workRef] ?? [],
    figureLinksFrom:() => linkedAt === null ? [] : [{ targetEntity:"figure:book:exodus:moses", confirmedAt:linkedAt }],
    figureLinksTo:() => [],
    heardEncounters:() => heard,
  });
  const knowing = (s, at) => regardOfOther({ experienceStore:s, threadId:"thr_a", other:"figure:book:josephus:moses", at }).knowing;
  const at = "2027-03-01T10:00:00.000Z";
  assert.ok(knowing(store("2027-02-28T10:00:00.000Z"), at) > 2 * knowing(store("2026-12-01T10:00:00.000Z"), at),
    "a link three months unborne out carried as much knowing as one just made");
  const told = (n) => Array.from({ length:n }, (_, i) => ({ at:`2027-02-1${i}T10:00:00.000Z`, tone:0.5, tellerThreadId:"thr_b" }));
  const readOnce = { storyAppearances:() => [{ at:"2027-02-10T10:00:00.000Z", struck:"ordinary" }], figureLinksFrom:() => [], figureLinksTo:() => [], heardEncounters:() => [] };
  assert.ok(knowing(store(null, told(1)), at) < knowing(readOnce, at),
    "being told of someone once was known as well as reading of them");
});
