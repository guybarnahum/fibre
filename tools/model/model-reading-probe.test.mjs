import assert from "node:assert/strict";
import test from "node:test";
import { askingTaken, progressOf, withProgress } from "./model-reading-probe.mjs";

// The probe asks one more thing of a recorded reading, or tells it one more
// fact; the reading itself and the rest of its answer are left as they were.
test("a recorded reading is asked how the book takes it, or told how far in it is, and nothing else changes", () => {
  const schema = { type: "object", additionalProperties: false, required: ["experienceText", "keepReading"],
    properties: { experienceText: { type: "string" }, keepReading: { type: "boolean" } } };
  const asked = askingTaken("Read.", schema);
  assert.deepEqual(asked.schema.properties.taken.enum, ["drawn_in", "going_on", "put_off"], "the reader was not asked how the book takes it");
  assert.deepEqual(schema.required, ["experienceText", "keepReading"], "the recorded schema itself was changed");
  assert.match(progressOf({ nextByte: 32_282, totalBytes: 3_067_150 }), /very long work of about 1534 pages; about 1% of the way in/u,
    "a very long book barely begun was not told as such");
  const input = { book: { title: "Antiquities" }, reading: { passage: "…" } };
  assert.deepEqual(withProgress(input, "x").book, { title: "Antiquities", progress: "x" }, "progress was not added to the book");
  assert.equal(input.book.progress, undefined, "the recorded reading itself was changed");
});
