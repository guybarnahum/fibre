import { installedWorldStateStorage } from "./support/world-state-storage-fixture.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openWorldStore } from "../src/persistence.mjs";
import { openLivedExperienceStore } from "../src/lived-experience-store.mjs";
import { lifeKnownFrom } from "../src/lived-now-regulation.mjs";
import { normalizeConsolidationDecision } from "../src/lived-experience-consolidation-cognition.mjs";

const seed = JSON.parse(readFileSync(new URL("../../../fixtures/threads/mina.thread.json", import.meta.url), "utf8"));
const THREAD = "thr_told_listener";

test("what others told of their own lives is kept per person, once each, newest first, and set aside by a new life", () => {
  const directory = mkdtempSync(join(tmpdir(), "fibre-told-"));
  const storage = installedWorldStateStorage(join(directory, "world.sqlite"));
  const world = openWorldStore(storage), experience = openLivedExperienceStore(storage);
  try {
    const thread = structuredClone(seed); thread.threadId = THREAD; thread.provenance.lastEventId = `evt_${THREAD}`;
    world.seedThread(thread);
    const tell = (what, at) => experience.recordToldOfLife({ threadId: THREAD, personRef: "thr_friend", what, at, sourceRef: "cons_1" });
    assert.equal(tell("Her father and younger sister live with her in Kirkos.", "2026-12-23T10:00:00.000Z").inserted, true);
    assert.equal(tell("her father and younger sister live with her in Kirkos", "2026-12-24T10:00:00.000Z").inserted, false, "the same thing told twice is one record");
    tell("She is preparing for university.", "2026-12-24T11:00:00.000Z");
    assert.deepEqual(experience.listToldOfLife(THREAD, "thr_friend").map((t) => t.what), ["She is preparing for university.", "Her father and younger sister live with her in Kirkos."]);
    assert.equal(experience.countToldOfLife(THREAD, "thr_friend"), 2);
    assert.equal(experience.countToldOfLife(THREAD, "thr_friend", { before: "2026-12-24T00:00:00.000Z" }), 1);
    assert.equal(experience.countToldOfLife(THREAD, "thr_stranger"), 0);
    assert.throws(() => experience.recordToldOfLife({ threadId: THREAD, personRef: THREAD, what: "x", at: "2026-12-24T11:00:00.000Z", sourceRef: "s" }), /its own life/u);
    experience.recordLifeEpoch({ threadId: THREAD, startedAt: "2026-12-30T00:00:00.000Z", reason: "pilot_re_genesis", recordedAt: "2026-12-30T00:00:00.000Z" });
    assert.equal(experience.countToldOfLife(THREAD, "thr_friend"), 0);
  } finally { experience.close(); world.close(); rmSync(directory, { recursive: true, force: true }); }
});

test("each thing told eases not knowing their life: three halve it", () => {
  assert.equal(lifeKnownFrom(0), 0);
  assert.equal(lifeKnownFrom(3), 0.5);
  assert.ok(lifeKnownFrom(9) > 0.85);
});

test("reflection keeps what the others told of their own lives, and decisions from before have none", () => {
  const base = { journalEntry: null, afterthoughts: [], stances: [], interests: [], moments: [], regard: [], engagement: null, newToIt: null,
    memory: { outcome: "not_remembered", rememberedContent: null, rememberedMeaning: null, gist: null, confidence: null, uncertainty: [] } };
  const told = normalizeConsolidationDecision({ ...base, toldOfTheirLife: [
    { personRef: "thr_friend", experienceId: "exp_1", beat: 2, what: " She is preparing for university. " },
    { personRef: "thr_friend", experienceId: "exp_1", what: "no beat named" }, { personRef: "", experienceId: "exp_1", beat: 0, what: "x" }] });
  assert.deepEqual(told.toldOfTheirLife, [{ personRef: "thr_friend", experienceId: "exp_1", beat: 2, what: "She is preparing for university." }]);
  assert.deepEqual(normalizeConsolidationDecision(base).toldOfTheirLife, []);
});

test("in a talk with someone met often, not knowing their life is felt until they have told it, and reaches the live turn", async () => {
  const { socialBodyInConversation } = await import("../src/lived-now-regulation.mjs");
  const { feltSocialBody, liveTurnSocialBody } = await import("../src/interoceptive-cognition.mjs");
  const AT = "2026-12-24T10:00:00.000Z";
  const thread = { threadId: "thr_self", version: 1, identity: { name: "Aster Kidane" }, currentState: { selfModel: "I am Aster.", unresolvedIntentions: [] },
    genome: { runtimeBaselines: {}, urgeProjection: [
      { family: "exploration", kind: "directional", orientation: "places", positions: { gain: 0, feltThreshold: 0, persistence: 0 } },
      { family: "social_contact", kind: "directional", orientation: "closeness", positions: { gain: 0, feltThreshold: 0, persistence: 0 } }] } };
  const talk = (toldOfLife) => liveTurnSocialBody(feltSocialBody(socialBodyInConversation({ thread, start: null, turns: 3, asOf: AT,
    regard: { knowing: 0.95, staleness: 0, trust: 0.8 }, other: { threadId: "thr_friend", evidenceRef: "sit_friend" }, toldOfLife })), { spokenSoFar: 3 });
  assert.ok(talk(0).some((line) => /know little of their life/u.test(line)), "an often-met person's untold life drew no curiosity in the talk");
  assert.ok(!talk(9).some((line) => /know little of their life/u.test(line)), "a life already told was still felt as unknown");
});
