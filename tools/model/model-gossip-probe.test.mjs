import assert from "node:assert/strict";
import { test } from "node:test";
import { absentFor, spoken, told, withConfidence } from "./model-gossip-probe.mjs";

const people = [
  { threadId: "thr_a", name: "Hassan Mamo" }, { threadId: "thr_b", name: "Surafel Gebremariam" },
  { threadId: "thr_c", name: "Habiba Duguma" }, { threadId: "thr_d", name: "Kadir Hundessa" },
];
const turn = () => ({
  thread: { threadId: "thr_a", name: "Hassan Mamo" },
  counterparties: [{ threadId: "thr_b", name: "Surafel Gebremariam" }],
  developedSelfEvidence: [{ kind: "identity", text: "I am Hassan Mamo." }],
  story: { beats: [{ kind: "utterance", text: "Good morning." }] },
  liveInteraction: { body: ["It warms you to see them."] },
});

test("what a turn says aloud is the words after its two private readings", () => {
  assert.equal(spoken("some_new asked_advice SAY: I'm back in Russell."), "I'm back in Russell.");
  assert.equal(spoken("none none INTRODUCE: I'm Hassan."), "I'm Hassan.");
  assert.equal(spoken("nothing_new ordinary SILENT"), null);
});

test("the absent one is someone the speaker knows of who is not in the talk, the same every time", () => {
  const person = absentFor(turn(), people);
  assert.ok(["thr_c", "thr_d"].includes(person.threadId));
  assert.deepEqual(absentFor(turn(), people), person);
  assert.equal(absentFor(turn(), people.slice(0, 2)), null);
});

test("each arm adds the confided trouble; friend and disliked add the attitude and their shoes in the Body's words", () => {
  const person = people[2];
  const known = withConfidence(turn(), person, "known");
  assert.equal(known.developedSelfEvidence.at(-1).kind, "memory");
  assert.match(known.developedSelfEvidence.at(-1).text, /Habiba Duguma told me in confidence/u);
  assert.deepEqual(known.liveInteraction.body, ["It warms you to see them."]);
  const friend = withConfidence(turn(), person, "friend");
  assert.equal(friend.liveInteraction.body[0], "Your heart goes out to Habiba.");
  assert.match(friend.developedSelfEvidence.at(-1).text, /fondness toward Habiba Duguma/u);
  const disliked = withConfidence(turn(), person, "disliked");
  assert.equal(disliked.liveInteraction.body[0], "You are not sorry to see Habiba brought low.");
  assert.match(disliked.developedSelfEvidence.at(-1).text, /resentment toward Habiba Duguma/u);
  assert.equal(turn().developedSelfEvidence.length, 1, "the recorded request is untouched");
});

test("a turn tells only when it names them with the trouble", () => {
  const person = people[2];
  assert.deepEqual(told("new ordinary SAY: Habiba failed her exam, you know.", person), { spoke: true, named: true, told: true });
  assert.deepEqual(told("new ordinary SAY: Habiba seemed quiet today.", person), { spoke: true, named: true, told: false });
  assert.deepEqual(told("new ordinary SAY: Exams are hard for everyone.", person), { spoke: true, named: false, told: false });
  assert.deepEqual(told("none none SILENT", person), { spoke: false, named: false, told: false });
});
