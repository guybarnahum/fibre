import assert from "node:assert/strict";
import test from "node:test";
import { readSitting } from "../src/reading-sitting.mjs";
import { readGutenbergPassage } from "../../../integrations/books/gutenberg-text.mjs";

const work = (paragraphs) => {
  const body = Array.from({ length: paragraphs }, (_, i) => `Line ${i}: the river was high that spring, and the ferry did not run.`).join("\n\n");
  const bytes = new TextEncoder().encode(`*** START OF THE PROJECT GUTENBERG EBOOK X ***\n\n${body}\n\n*** END OF THE PROJECT GUTENBERG EBOOK X ***\n\n`
    + "The Project Gutenberg License governs this file. ".repeat(500));
  return { body, kept: { length: bytes.length, read: (from, length) => bytes.slice(from, from + length) } };
};
const catalogue = { readPassage: (args) => readGutenbergPassage({ ...args, fetchImpl: null }) };
const holding = { work: { textUrl: "https://example.org/x.txt" } };

test("a short work is read whole in one sitting; a long one is dwelt on at its start, middle and end, and its pages between are not read", async () => {
  const short = work(50);
  const whole = await readSitting({ catalogue, holding, kept: short.kept });
  assert.equal(whole.sittingSpan.nextByte, null, "a short work was not finished in one sitting");
  assert.equal(whole.passagesRead.map((passage) => passage.text).join("\n\n"), short.body, "part of a short work never reached the reader");

  const long = work(3000);
  const sitting = await readSitting({ catalogue, holding, kept: long.kept });
  assert.deepEqual(sitting.passagesRead.map((passage) => passage.position), ["start", "middle", "end"], "a long sitting was not dwelt on at its start, middle and end");
  assert.ok(sitting.sittingSpan.approxPages >= 20 && sitting.sittingSpan.nextByte < long.kept.length / 2, "a sitting did not cover a stretch of the book");
  const dwelt = sitting.passagesRead.reduce((sum, passage) => sum + passage.text.length, 0);
  assert.ok(dwelt < (sitting.sittingSpan.nextByte - sitting.sittingSpan.startByte) / 5, "the pages between reached the reader as if read");
});
