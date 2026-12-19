import assert from "node:assert/strict";
import test from "node:test";
import { HAPPENINGS } from "#core/src/happening.mjs";
import { REGARD_WORDS, STORY_WORDS, keptRegard, keptStoryPeople, readingSchema } from "../src/happening-readings.mjs";

// ADR-0052 §4: every reading chooses its words from core's one vocabulary, and
// the schemas a cognition answers in are the ones it has always answered in.
test("each reading asks only core's words, in the schema its cognition has always answered", () => {
  for (const word of [...REGARD_WORDS, ...STORY_WORDS.filter((w) => w !== "nothing_much")]) assert.ok(HAPPENINGS[word], word);
  assert.equal(JSON.stringify(readingSchema("regard")), JSON.stringify({ type: "array", maxItems: 3, items: { type: "object", additionalProperties: false,
    required: ["personRef", "act", "by", "account"], properties: { personRef: { type: "string", minLength: 1 },
      act: { type: "string", enum: ["credited", "overlooked", "asked_advice", "corrected", "corrected_publicly", "talked_over", "gave_way", "held_ground", "left_out"] },
      by: { type: "string", enum: ["them", "me"] }, account: { type: "string", minLength: 1, maxLength: 300 } } } }));
  assert.deepEqual(STORY_WORDS, ["credited", "asked_advice", "corrected", "overlooked", "humiliated_publicly", "left_out", "lost_someone",
    "parted_from_loved", "reunited_with_loved", "in_danger", "safe_again", "achieved", "failed", "nothing_much"]);
  assert.deepEqual(readingSchema("story", { knownFigures: 2 }).items.properties.sameAs.anyOf[0], { type: "integer", minimum: 0, maximum: 1 });
  assert.throws(() => readingSchema("dream"));
});

test("an answer keeps only what it can stand behind", () => {
  assert.deepEqual(keptRegard([{ personRef: "thr_b", act: "credited", by: "them", account: " Took my idea. " },
    { personRef: "thr_b", act: "hugged", by: "them", account: "x" }]), [{ personRef: "thr_b", act: "credited", by: "them", account: "Took my idea." }, null]);
  assert.deepEqual(keptStoryPeople([{ who: "Moses", wants: "lead", fears: "pharaoh", happened: "in_danger", struck: "admire" },
    { who: "moses", wants: "", fears: "", happened: "failed", struck: "dislike" }, { who: "Aaron", happened: "won", struck: "admire" }]).map((p) => p.who), ["Moses"]);
});
