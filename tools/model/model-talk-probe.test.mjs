import assert from "node:assert/strict";
import test from "node:test";
import { closes, leaner, onlyWorn, quiet, tiredAt, turnOf, withLeave } from "./model-talk-probe.mjs";
import { promptFor } from "../../services/world-kernel/src/cognition-prompts.mjs";

const input = { thread: { threadId: "thr_a" },
  developedSelfEvidence: [{ kind: "interest", text: "Weighing claims" }, { kind: "semantic_state", text: "warm toward Bontu" },
    { kind: "livelihood", text: "Reading at the library" }, { kind: "skill", text: "Notes" }],
  liveInteraction: { body: ["Talking has begun to tire you a little.", "Time alone would restore you.", "You feel at ease with them."] } };

// The probe changes exactly one thing in a recorded turn: how tired of talk
// the Body is, or how much of its own evidence it carries; the rest stays.
test("a recorded turn is asked again with only its tiredness of talk, or its own evidence, changed", () => {
  assert.deepEqual(tiredAt(input, "worn").liveInteraction.body,
    ["You are worn out by talk.", "Time alone would restore you.", "You feel at ease with them."], "tiredness was not set, or other felt lines changed");
  assert.deepEqual(tiredAt(input, "none").liveInteraction.body, ["You feel at ease with them."],
    "a Body not tired at all still felt tired, or still wanted restoring");
  assert.deepEqual(leaner(input).developedSelfEvidence.map((item) => item.kind), ["semantic_state"],
    "the leaner evidence kept interests, livelihood or skills, or lost its states");
  assert.deepEqual(onlyWorn(input).liveInteraction.body, ["You are worn out by talk."], "worn out alone carried other felt lines");
  assert.equal(input.liveInteraction.body[0], "Talking has begun to tire you a little.", "the recorded turn itself was changed");
});

test("what a turn did is read from its own first words and act", () => {
  assert.deepEqual(turnOf("nothing_new held_ground SAY: No, it is east."), { reading: "nothing_new", regard: "held_ground", did: "spoke", said: "No, it is east." });
  assert.equal(quiet(turnOf("some_new ordinary PAUSE: a nod")), true, "a pause was not read as going quiet");
  assert.equal(quiet(turnOf("new credited ACT: hands over the map")), false, "an act was read as going quiet");
  assert.equal(closes(turnOf("nothing_new ordinary SAY: Good talk. I'll head back to my notes.")), true, "a spoken goodbye was not read as closing the talk");
});

// The exit arms offer leaving as an act in the live-turn prompt as it is.
test("the live-turn prompt can be offered a LEAVE act, and leaving is read as closing the talk", () => {
  const text = promptFor("social.live-turn").text;
  assert.ok(withLeave(text) !== text && withLeave(text).includes("LEAVE:"), "the live-turn prompt no longer has the line the LEAVE act follows");
  assert.equal(closes(turnOf("nothing_new ordinary LEAVE: I need a rest. Goodbye.")), true, "leaving was not read as closing the talk");
});
