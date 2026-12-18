import assert from "node:assert/strict";
import { test } from "node:test";
import { HAPPENINGS } from "#core/src/happening.mjs";
import { syntheticCohort } from "./cohort.mjs";
import {
  EMPATHY_FLOOR, PROPOSED, TURN_AT, ablations, attitudeFor, channelEquivalence, prototypeHappenings, turnAtFor, vividness,
} from "./one-body.mjs";

// ADR-0052: the dry run measures core's one vocabulary, and marks what is proposed.
test("the dry run measures core's vocabulary and marks what is proposed", () => {
  const entries = prototypeHappenings();
  assert.deepEqual(Object.keys(entries).sort(), Object.keys(HAPPENINGS).sort());
  for (const [word, item] of Object.entries(HAPPENINGS)) assert.deepEqual(entries[word].other, item.other, word);
  for (const word of Object.keys(PROPOSED)) assert.equal(entries[word].proposed, true, word);
  assert.equal(Object.values(entries).filter((entry) => entry.proposed).length, Object.keys(PROPOSED).length);
});

test("the same happening reaches the same family through every channel; reading and hearsay stay as today", () => {
  const threads = syntheticCohort({ count: 4, seed: "one-body-test" });
  const result = channelEquivalence(threads);
  assert.equal(result.familyChanges, 0);
  assert.deepEqual(result.byChannel.read, result.byChannel.told_about);
  assert.ok(result.byChannel.recalled.meanPressure < result.byChannel.read.meanPressure);
  assert.ok(result.byChannel.met.meanPressure >= result.byChannel.read.meanPressure);
  assert.ok(vividness("recalled", 60) < vividness("recalled", 1));
  assert.equal(result.rankReadVsMet, 1, "vividness eases damping and never clamps");
});

// Decided by Guy, Dec 18: a stranger's harm is felt; dislike turns standing
// and success at once, and harm only past the Thread's own enmity turn point.
test("who is felt for: an empathy floor, cooling with dislike, turning only past the enmity turn point", () => {
  assert.equal(attitudeFor("safety_threat", 0.04), EMPATHY_FLOOR);
  assert.equal(attitudeFor("safety_threat", 0.6), 0.6);
  const turnAt = -0.55;
  assert.ok(Math.abs(attitudeFor("safety_threat", -0.2, { turnAt }) - EMPATHY_FLOOR * (1 - 0.2 / 0.55)) < 1e-12);
  assert.equal(attitudeFor("safety_threat", turnAt, { turnAt }), 0);
  assert.ok(Math.abs(attitudeFor("safety_threat", -0.9, { turnAt }) - (-0.35)) < 1e-12);
  assert.equal(attitudeFor("standing", -0.2), -0.2);
  const threads = syntheticCohort({ count: 8, seed: "one-body-test" });
  for (const member of threads) {
    const at = turnAtFor(member);
    assert.ok(at >= TURN_AT.min && at <= TURN_AT.max);
  }
  assert.equal(turnAtFor(threads[0], { neutral: true }), TURN_AT.neutral);
});

test("without their shoes nothing is felt for another; without genes every Thread feels it alike", () => {
  const result = ablations(syntheticCohort({ count: 4, seed: "one-body-test" }));
  assert.equal(result.noTheirShoes.felt, 0);
  assert.equal(result.noGenes.spread, 0);
  assert.ok(result.asProposed.felt > 0);
});
