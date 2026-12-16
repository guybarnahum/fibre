import assert from "node:assert/strict";
import { test } from "node:test";
import { ARMS, byThread, live, measure, weigh } from "./gossip.mjs";

const opts = { days: 42, seeds: 8 };
const proposed = measure(ARMS["as proposed"], opts);

test("about half of talks carry something of someone absent, mostly ordinary or good news", () => {
  assert.ok(proposed.talksWithTelling > 0.3 && proposed.talksWithTelling < 0.7, `${proposed.talksWithTelling}`);
  assert.ok(proposed.troubleShare + proposed.confidenceShare < 0.12);
});

test("their shoes holds the tongue about a friend's trouble more than about someone disliked; without it, more is told and found out", () => {
  assert.ok(proposed.troubleToldFriend < proposed.troubleToldDisliked);
  const noShoes = measure(ARMS["ablate: no their shoes"], opts);
  assert.ok(noShoes.troubleToldFriend > 1.5 * proposed.troubleToldFriend);
  assert.ok(noShoes.tracedPerWeek > 1.5 * proposed.tracedPerWeek);
});

test("being found out makes a Thread tell less of that kind after, and more lastingly when it is remembered", () => {
  // Being found out is rare (about one in three weeks across all eight), so this needs many seeds.
  const many = { days: 42, seeds: 60 };
  const found = measure(ARMS["as proposed"], many), remorseOnly = measure(ARMS["ablate: remorse only (found out not remembered)"], many);
  assert.ok(found.riskyAfterFoundOut < 0.85, `${found.riskyAfterFoundOut}`);
  assert.ok(remorseOnly.riskyAfterFoundOut > found.riskyAfterFoundOut + 0.1);
});

test("genes make Threads tell differently, beyond whom they meet", () => {
  const withGenes = byThread({}, opts), without = byThread({ genes: false }, opts);
  const lift = Object.keys(withGenes).map((n) => withGenes[n] / without[n]);
  assert.ok(Math.max(...lift) / Math.min(...lift) >= 1.5);
  assert.ok(withGenes.Kaleb > withGenes.Nathan);
});

test("each remorse orientation weighs its own harm", () => {
  const confidence = { private: true, valence: "good" };
  const trouble = { private: false, valence: "trouble" };
  const ctx = (item) => ({ item, about: "Bontu", listener: "Hassan", warmth: 0, remorseNow: 0 });
  // Habiba (broken_faith) weighs a confidence; Kaleb (harshness) weighs a trouble told, not a confidence of good news.
  assert.ok(weigh("Habiba", ctx(confidence)).risk > weigh("Habiba", ctx({ private: false, valence: "good" })).risk);
  assert.ok(weigh("Kaleb", ctx(trouble)).risk > 0);
  assert.ok(weigh("Kaleb", ctx(trouble)).risk > weigh("Kaleb", ctx({ private: true, valence: "good" })).risk);
});

test("a run is fixed by its seed", () => {
  assert.deepEqual(live({ days: 14, seed: 5 }).t.tellings, live({ days: 14, seed: 5 }).t.tellings);
});
