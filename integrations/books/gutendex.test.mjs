import assert from "node:assert/strict";
import test from "node:test";
import { cleanCatalogueTitle, publicDomainWork } from "./gutendex.mjs";

test("only a work the catalogue attests as public domain, with its text, becomes a work", () => {
  const entry = { id: 205, title: "Walden, and On The Duty Of Civil Disobedience", copyright: false,
    authors: [{ name: "Thoreau, Henry David", birth_year: 1817, death_year: 1862 }], languages: ["en"],
    subjects: ["Solitude", "Nature"], bookshelves: ["Category: Philosophy"],
    formats: { "text/plain; charset=us-ascii": "https://www.gutenberg.org/ebooks/205.txt.utf-8" } };
  const work = publicDomainWork(entry);
  assert.deepEqual([work.sourceId, work.authors[0].name, work.subjects.at(-1)], ["205", "Henry David Thoreau", "Philosophy"],
    "the catalogue's own identity, author and subjects were not kept");
  assert.equal(publicDomainWork({ ...entry, copyright: true }), null, "an in-copyright work became readable");
  assert.equal(publicDomainWork({ ...entry, formats: {} }), null, "a work without its text became readable");
});

test("cleanCatalogueTitle strips MARC subfield delimiters without disturbing ordinary dollar signs", () => {
  assert.equal(
    cleanCatalogueTitle("Maugis, ye sorcerer : $b from ye ancient French : a wonderful tale"),
    "Maugis, ye sorcerer: from ye ancient French : a wonderful tale",
  );
  assert.equal(
    cleanCatalogueTitle("Black Beauty : $b The autobiography of a horse / $c Anna Sewell"),
    "Black Beauty: The autobiography of a horse — Anna Sewell",
  );
  assert.equal(cleanCatalogueTitle("$Libra cryptocurrency scandal"), "$Libra cryptocurrency scandal");
  assert.equal(cleanCatalogueTitle("Costs $50 a year"), "Costs $50 a year");
});
