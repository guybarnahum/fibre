import assert from "node:assert/strict";
import { test } from "node:test";
import { locusOrientation, syntheticCohort } from "./cohort.mjs";
import { ARMS, byThread, DEFAULT_COHORT, live, measure, weigh } from "./gossip.mjs";

const opts = { days: 42, seeds: 8 };
const proposed = measure(ARMS["as proposed"], opts);

test("about half of talks carry something of someone absent, mostly ordinary or good news", () => {
  assert.ok(proposed.talksWithTelling > 0.3 && proposed.talksWithTelling < 0.75, `${proposed.talksWithTelling}`);
  assert.ok(proposed.troubleShare + proposed.confidenceShare < 0.14);
});

test("their shoes holds the tongue about a friend's trouble more than about someone disliked; without it, more is told and found out", () => {
  assert.ok(proposed.troubleToldFriend < proposed.troubleToldDisliked);
  const noShoes = measure(ARMS["ablate: no their shoes"], opts);
  assert.ok(noShoes.troubleToldFriend > 1.5 * proposed.troubleToldFriend);
  assert.ok(noShoes.troubleOrConfidenceTracedPerWeek > 1.5 * proposed.troubleOrConfidenceTracedPerWeek);
});

test("being found out makes a Thread tell less of that kind after, and more lastingly when it is remembered", () => {
  const many = { days: 42, seeds: 60 };
  const found = measure(ARMS["as proposed"], many), remorseOnly = measure(ARMS["ablate: remorse only (found out not remembered)"], many);
  assert.ok(found.riskyAfterFoundOut < 0.85, `${found.riskyAfterFoundOut}`);
  assert.ok(remorseOnly.riskyAfterFoundOut > found.riskyAfterFoundOut + 0.1);
});

test("genes make Threads tell differently, beyond whom they meet", () => {
  const withGenes = byThread({}, opts), without = byThread({ genes: false }, opts);
  const lift = Object.keys(withGenes).map((n) => withGenes[n] / without[n]);
  assert.ok(Math.max(...lift) / Math.min(...lift) >= 1.5);
});

test("each remorse orientation weighs its own harm", () => {
  const pool = syntheticCohort({ count: 24, seed: "gossip-remorse-check" });
  const brokenFaith = pool.find((m) => locusOrientation(m, "remorse") === "broken_faith");
  const harshness = pool.find((m) => locusOrientation(m, "remorse") === "harshness");
  const listener = DEFAULT_COHORT[0];
  assert.ok(brokenFaith && harshness, "canonical birth library spans broken_faith and harshness orientations");

  const confidence = { private: true, valence: "good" };
  const trouble = { private: false, valence: "trouble" };
  const ctx = (item) => ({ item, listenerMember: listener, warmth: 0, remorseNow: 0 });
  assert.ok(weigh(brokenFaith, ctx(confidence)).risk > weigh(brokenFaith, ctx({ private: false, valence: "good" })).risk);
  assert.ok(weigh(harshness, ctx(trouble)).risk > 0);
  assert.ok(weigh(harshness, ctx(trouble)).risk > weigh(harshness, ctx(confidence)).risk);
});

test("a run is fixed by its seed", () => {
  assert.deepEqual(live({ days: 14, seed: 5 }).t.tellings, live({ days: 14, seed: 5 }).t.tellings);
});

test("what one learns of someone's conduct travels to those who deal with them, mostly true, and the group comes to trust the unreliable less", () => {
  assert.ok(proposed.conductAboutUnreliable > 0.5, `${proposed.conductAboutUnreliable}`);
  assert.ok(proposed.trustInUnreliableEnd < proposed.trustInOthersEnd - 0.15);
  assert.ok(proposed.misplacedTrustLostShare > 0 && proposed.misplacedTrustLostShare < 0.4, "rumour never misplaced blame, or mostly did");
  const noProtect = measure(ARMS["ablate: no protecting the listener"], opts);
  assert.ok(noProtect.conductShare < proposed.conductShare, "their shoes for the listener did no work in warnings");
  const noSecondHand = measure(ARMS["ablate: no learning at second hand"], opts);
  assert.ok(noSecondHand.trustInUnreliableEnd > proposed.trustInUnreliableEnd, "hearing taught nothing about whom to trust");
});
