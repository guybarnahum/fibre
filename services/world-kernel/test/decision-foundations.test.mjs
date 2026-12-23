import { installedWorldStateStorage } from "./support/world-state-storage-fixture.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openWorldStore } from "../src/persistence.mjs";
import { openLivedExperienceStore } from "../src/lived-experience-store.mjs";
import { DECISION_FIDELITY, assembleVoices, identificationsOf, mindVoice, withFidelity } from "../src/decision-voices.mjs";
import { DECISION_SITUATIONS, situationOf } from "../src/decision-situations.mjs";
import { habitFor } from "../src/decision-habit.mjs";
import { IDENTITY_CONCERNS } from "../src/identity-provenance-domain.mjs";

const seed = JSON.parse(readFileSync(new URL("../../../fixtures/threads/mina.thread.json", import.meta.url), "utf8"));
const THREAD = "thr_decision_test";

function fixture() {
  const directory = mkdtempSync(join(tmpdir(), "fibre-decisions-"));
  const storage = installedWorldStateStorage(join(directory, "world.sqlite"));
  const world = openWorldStore(storage), experience = openLivedExperienceStore(storage);
  const thread = structuredClone(seed);
  thread.threadId = THREAD; thread.provenance.lastEventId = `evt_${THREAD}`;
  world.seedThread(thread);
  return { experience, close() { experience.close(); world.close(); rmSync(directory, { recursive: true, force: true }); } };
}

test("a voice with nothing of the Thread's own is silent, and only self-images that bear on the decision speak", () => {
  const view = { assertions: [
    { domain: "self_authored_identity", kind: "identification", status: "current", meaning: "I know a lie can make someone pay for what I took", concerns: ["honesty_and_truth"] },
    { domain: "self_authored_identity", kind: "identification", status: "current", meaning: "I will not be talked over", concerns: ["respect_and_standing"] },
    { domain: "self_authored_identity", kind: "identification", status: "current", meaning: "an older self without concerns" },
    { domain: "self_authored_identity", kind: "identification", status: "retracted", meaning: "a retracted self", concerns: ["honesty_and_truth"] },
    { domain: "self_authored_identity", kind: "self_description", status: "current", meaning: "prose", concerns: ["honesty_and_truth"] },
  ] };
  const own = identificationsOf(view);
  assert.equal(own.length, 3);
  assert.deepEqual(mindVoice(own, situationOf({ callKind: "work-offer" }).concerns), ["I know a lie can make someone pay for what I took"]);
  assert.deepEqual(mindVoice(own, situationOf({ callKind: "social-initiation" }).concerns), ["I will not be talked over"]);
  assert.deepEqual(mindVoice(own, situationOf({ callKind: "commons-entry" }).concerns), ["I will not be talked over"]);
  assert.equal(mindVoice(own, null).length, 3, "live talk hears every self-image");
  const voices = assembleVoices({ body: ["  "], mind: [], selfInterest: ["3,000 birr is three weeks of what your household lives on."], theirShoes: ["You are not sorry to see him brought low."] });
  assert.deepEqual(Object.keys(voices), ["selfInterest", "theirShoes"]);
  assert.ok(withFidelity("Choose.").endsWith(DECISION_FIDELITY));
  assert.equal(withFidelity(withFidelity("Choose.")), withFidelity("Choose."), "the framing is added once");
});

test("decision kinds speak the self-image vocabulary, and the same moment is recognized again by its key", () => {
  for (const [kind, s] of Object.entries(DECISION_SITUATIONS)) {
    if (s.concerns !== null) assert.ok(s.concerns.every((c) => IDENTITY_CONCERNS.includes(c)), `${kind} names an unknown concern`);
  }
  assert.equal(situationOf({ callKind: "social-initiation", context: { towardThreadId: "thr_b" } }).key, "social-initiation:thr_b");
  assert.equal(situationOf({ callKind: "flight-plan", context: {} }).key, "flight-plan:day");
  assert.throws(() => situationOf({ callKind: "dream" }), /unknown decision kind/u);
});

test("decisions are recorded append-only with their voices and options, outcomes link to them, and habit is rebuilt from them", () => {
  const { experience, close } = fixture();
  try {
    const key = "social-initiation:thr_b";
    const options = [{ id: "greet", source: "world" }, { id: "none", source: "world" }];
    const make = (at, choice) => experience.recordDecision({ threadId: THREAD, callKind: "social-initiation", situationKey: key, at, tier: "light",
      options, voices: { mind: ["I will not be talked over"] }, choice, why: "As I would." });
    const first = make("2026-12-23T08:00:00.000Z", "greet");
    assert.equal(first.inserted, true);
    assert.equal(make("2026-12-23T08:00:00.000Z", "greet").inserted, false, "the same decision twice is one record");
    for (const [i, choice] of ["greet", "none", "greet", "greet", "greet"].entries()) make(`2026-12-2${4 + i}T08:00:00.000Z`, choice);
    experience.linkDecisionOutcome({ decisionId: first.decisionId, outcomeRef: "meeting:abc", at: "2026-12-23T09:00:00.000Z" });
    const decisions = experience.listDecisions(THREAD, { situationKey: key });
    assert.equal(decisions.length, 6);
    assert.equal(decisions.at(-1).outcomeRefs[0], "meeting:abc");
    assert.deepEqual(decisions[0].voices, { mind: ["I will not be talked over"] });
    const habit = habitFor(decisions);
    assert.equal(habit.usual, "greet");
    assert.equal(habit.times, 5);
    assert.equal(habit.ledSomewhere, 1);
    assert.ok(habit.strength > 0.8 && habit.strength <= 1);
    assert.equal(habitFor([]), null, "no history, no habit");
    assert.throws(() => experience.recordDecision({ threadId: THREAD, callKind: "social-initiation", situationKey: key, at: "2026-12-30T08:00:00.000Z",
      tier: "light", options, voices: {}, choice: "shout" }), /chooses one of its options/u);
    assert.throws(() => experience.recordDecision({ threadId: THREAD, callKind: "social-initiation", situationKey: key, at: "2026-12-30T08:00:00.000Z",
      tier: "separated", options, voices: {}, choice: "greet" }), /tier/u);
    // A decision about an offer links its outcome inside the World by the offer,
    // never by an id another service could see.
    const offer = experience.recordDecision({ threadId: THREAD, callKind: "work-offer", situationKey: "work-offer:translation", subjectRef: "offer:o1",
      at: "2026-12-28T10:00:00.000Z", tier: "light", options: [{ id: "accept", source: "world" }, { id: "decline", source: "world" }], voices: {}, choice: "accept" });
    assert.equal(experience.linkOutcomeBySubject(THREAD, "offer:o1", { outcomeRef: "contract:c1", at: "2026-12-28T12:00:00.000Z" }).decisionId, offer.decisionId);
    assert.equal(experience.linkOutcomeBySubject(THREAD, "offer:none", { outcomeRef: "contract:c2", at: "2026-12-28T12:00:00.000Z" }).decisionId, null);
    assert.deepEqual(experience.listDecisions(THREAD, { situationKey: "work-offer:translation" })[0].outcomeRefs, ["contract:c1"]);
    // A new life sets earlier decisions aside without deleting them.
    experience.recordLifeEpoch({ threadId: THREAD, startedAt: "2026-12-29T00:00:00.000Z", reason: "pilot_re_genesis", recordedAt: "2026-12-29T00:00:00.000Z" });
    assert.equal(experience.listDecisions(THREAD).length, 0);
  } finally { close(); }
});
