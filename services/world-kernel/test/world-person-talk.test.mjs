import assert from "node:assert/strict";
import test from "node:test";
import { DAILY, TURNS, exchangesToday, talkWithWorldPerson } from "../src/world-person-talk.mjs";
import { SYNTHETIC_THREAD_ROSTER } from "../../../tools/test-infra/synthetic-threads.mjs";

const SELF_NAME = SYNTHETIC_THREAD_ROSTER[0].name;

const MOTHER = { entityRef: "world_person:person_hh_mother01", displayName: "Almaz", role: "mother", manner: "Brisk, rarely sits down." };
const thread = { threadId: "thr_a", identity: { name: SELF_NAME } };
const adapter = (threadLines, personLines) => {
  const calls = [];
  return { calls, invoke: async (request) => {
    calls.push(request);
    if (request.promptRef.startsWith("encounter.world-talk")) return { output: threadLines.shift() };
    if (request.promptRef.startsWith("world.person-reply")) return { output: personLines.shift() };
    throw new Error(`unexpected ${request.promptRef}`);
  } };
};

test("a Thread may answer one of its world's people, or not; they answer back briefly, and a name given is noticed", async () => {
  const model = adapter([{ says: "I'll go after this chapter.", goesOn: true, struck: "ordinary", happenings: [] },
    { says: "Fine, fine.", goesOn: false, struck: "admire", happenings: [{ happened: "corrected", by: "them", account: "She told me the book can wait." }] }],
  [{ says: "The water won't fetch itself.", ends: false, givesName: false }]);
  const talk = await talkWithWorldPerson({ thread, person: MOTHER, knownAs: "Almaz", place: "the family's two rooms", localTime: "Tue 18:10",
    opening: { text: "Almaz asks you to fetch water before dark." }, speakingTo: SELF_NAME, modelAdapter: model });
  assert.deepEqual(talk.beats.map((b) => [b.kind, b.actorThreadId ?? null, b.featuring ?? null]), [
    ["occurrence", null, [MOTHER.entityRef]], ["utterance", "thr_a", null], ["occurrence", null, [MOTHER.entityRef]], ["utterance", "thr_a", null]]);
  assert.deepEqual(talk.happenings.map((h) => [h.happened, h.by]), [["corrected", "them"]]);
  assert.equal(talk.struck, "admire", "how being with her struck it, as of the last turn");
  const personInput = model.calls.find((c) => c.promptRef.startsWith("world.person-reply")).input;
  assert.equal(personInput.person.name, "Almaz");
  assert.deepEqual(personInput.talkSoFar.map((t) => t.who), ["you", "they"], "the World person speaks as themselves to the one in front of them");
  assert.doesNotMatch(JSON.stringify(model.calls.map((c) => c.input)), /person_hh_|world_person:/u, "no World ids reach either mind");

  const silent = await talkWithWorldPerson({ thread, person: MOTHER, knownAs: "Almaz", place: "home", localTime: "Tue 18:10",
    opening: { text: "Almaz asks you to fetch water." }, modelAdapter: adapter([{ says: null, goesOn: false, struck: "ordinary", happenings: [] }], []) });
  assert.equal(silent.spoke, false, "not answering is possible");
  const long = await talkWithWorldPerson({ thread, person: MOTHER, knownAs: "Almaz", place: "home", localTime: "Tue 18:10",
    opening: { text: "Almaz sighs." }, modelAdapter: adapter(Array.from({ length: 5 }, () => ({ says: "Mm.", goesOn: true, struck: "ordinary", happenings: [] })),
      Array.from({ length: 5 }, () => ({ says: "Yes.", ends: false, givesName: false }))) });
  assert.equal(long.beats.filter((b) => b.kind === "utterance").length, TURNS, "an exchange is a few turns at most");
});

test("a Thread-day holds only a couple of exchanges with World people", () => {
  const story = (at, utterance = true) => ({ occurredAt: at, story: { beats: [{ kind: "occurrence", featuring: [MOTHER.entityRef] },
    ...(utterance ? [{ kind: "utterance", actorThreadId: "thr_a" }] : [])] } });
  const at = "2026-12-23T15:00:00.000Z";
  assert.equal(exchangesToday({ stories: [story("2026-12-23T06:00:00.000Z"), story("2026-12-23T07:00:00.000Z", false),
    story("2026-12-22T15:00:00.000Z")], at, timeZone: "Africa/Addis_Ababa" }), 1);
  assert.equal(DAILY, 2);
});
