import assert from "node:assert/strict";
import test from "node:test";
import { askingQuestions, carryStory, feltFor, OPEN_PER_STORY, storyInMind } from "./model-closure-probe.mjs";

// A reader carries its questions about a story from sitting to sitting: an
// answer settles one, a few stay open at once (the oldest forgotten), and an
// accepted answer can come apart, so the question is held again.
test("a reader's questions about a story are carried between sittings: answered, crowded out, or reopened when an answer comes apart", () => {
  const schema = { type: "object", additionalProperties: false, required: ["experienceText"], properties: { experienceText: { type: "string" } } };
  assert.ok(askingQuestions("Read.", schema).schema.required.includes("questions"), "the reader was not asked about its questions");
  const ask = (question) => ({ question, about: ["the cat"] });
  let story = carryStory({ open: [], settled: [] }, { questions: { answered: [], opened: [ask("Will the cat get out?"), ask("Who set the trap?")], cameApart: [] } }, 0);
  story = carryStory(story, { questions: { answered: [{ index: 1, answer: "The miller.", how: "worked_out" }], opened: [ask("Why?")], cameApart: [] } }, 1);
  assert.deepEqual(story.open.map((q) => q.question), ["Will the cat get out?", "Why?"], "an answered question stayed open");
  assert.equal(story.events.find((e) => e.kind === "answered")?.heldFor, 1, "how long a question was held was not kept");
  story = carryStory(story, { questions: { answered: [], opened: [ask("Is the miller lying?")], cameApart: [0] } }, 2);
  assert.ok(story.open.some((q) => q.question === "Who set the trap?") && story.settled.length === 0, "an answer that came apart did not reopen its question");
  assert.ok(story.open.length <= OPEN_PER_STORY && story.events.some((e) => e.kind === "forgotten"), "more questions were held than a mind keeps");
  assert.deepEqual(storyInMind({ open: [], settled: [] }), {}, "a reader with nothing in doubt was shown questions");
  const cooled = carryStory(story, { questions: { answered: [], opened: [], goneCold: [0], cameApart: [] } }, 3);
  assert.ok(cooled.open.length === story.open.length - 1 && cooled.events.some((e) => e.kind === "gone_cold"), "a question it stopped caring about was still carried");
  const burning = askingQuestions("Read.", schema, "shoes").schema;
  assert.ok(burning.properties.questions.properties.opened.maxItems === 1 && burning.required.includes("people"),
    "the true-to-life arm let many questions open, or did not follow the people in the pages");
  assert.deepEqual(feltFor([{ who: "the cat", happened: "in_danger", struck: "admire" }, { who: "the rat", happened: "in_danger", struck: "dislike" }]),
    ["You are afraid for the cat.", "You are not sorry to see the rat brought low."], "a reader's attitude did not set how another's danger was felt");
});

test("each arm asks only its own way, even of a reading prompt that already asks for questions and people", async () => {
  const { askingQuestions } = await import("./model-closure-probe.mjs");
  const schema = { type:"object", properties:{ experienceText:{ type:"string" }, questions:{ type:"object" }, people:{ type:"array" } },
    required:["experienceText", "people", "questions"] };
  const prompt = "Read.\nstory.openQuestions, when present, are its own.\nSet questions.answered: theirs.\nSet people: theirs.\nSet keepReading: true.";
  for (const arm of ["first", "burning", "shoes"]) {
    const asked = askingQuestions(prompt, schema, arm);
    assert.equal(new Set(asked.schema.required).size, asked.schema.required.length, `the ${arm} arm asked for a field twice`);
    assert.ok(!asked.systemPrompt.includes("theirs"), `the ${arm} arm kept the prompt's own asking`);
    assert.ok(asked.systemPrompt.includes("Set keepReading"), `the ${arm} arm dropped the rest of the prompt`);
  }
});
