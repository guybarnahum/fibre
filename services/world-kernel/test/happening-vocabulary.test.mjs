import assert from "node:assert/strict";
import test from "node:test";
import { HAPPENINGS, SLIGHTS, TONES, TRUST_KINDS } from "#core/src/happening.mjs";
import { REGARD_WORDS as REGARD_ACTS } from "../src/happening-readings.mjs";
import { RELATIONAL_ACTS } from "../src/relationship-doors.mjs";

// ADR-0052: core's one vocabulary carries every number the per-feeder tables
// held, unchanged. The tables retired at P3 are kept here as they were, so a
// change to a size is a decision, never an accident.
const RETIRED = Object.freeze({
  other: { credited: ["standing", 0.5], asked_advice: ["standing", 0.4], corrected: ["standing", -0.4], overlooked: ["standing", -0.4],
    humiliated_publicly: ["standing", -0.8], left_out: ["standing", -0.6], lost_someone: ["attachment_proximity", -0.8],
    parted_from_loved: ["attachment_proximity", -0.5], reunited_with_loved: ["attachment_proximity", 0.6],
    in_danger: ["safety_threat", -0.7], safe_again: ["safety_threat", 0.7], achieved: ["mastery_itch", 0.5], failed: ["mastery_itch", -0.5] },
  memoryJoy: 0.15,
  lift: { talked_over: 1, corrected_publicly: 1, left_out: 1, corrected: 0.5, overlooked: 0.5,
    held_ground: 0.5, ordinary: 0, gave_way: -1, credited: -0.5, asked_advice: -0.5 },
  bearsOn: { talked_over: "deference", held_ground: "deference", gave_way: "deference", corrected: "competence",
    corrected_publicly: "competence", asked_advice: "competence", left_out: "belonging", overlooked: "recognition", credited: "recognition" },
  public: ["corrected_publicly", "left_out"],
  valued: { credited: 0.3, asked_advice: 0.3 },
  sting: { corrected_publicly: "public_correction", left_out: "exclusion" },
  severity: { declined: 1, slighted: 1, broken: 2, slighted_publicly: 2, closed: 4 },
  speciesTrust: { accepted: 1, kept: 1, opened: 1, repaired: 1, taught: 0.5, received_teaching: 0.3,
    declined: 1, broken: 2, closed: 2, slighted: 1, slighted_publicly: 2 },
  talk: { new: 1, some_new: 0.5, nothing_new: -0.3 },
  struck: { admire: 1, ordinary: 0.1, dislike: -1 },
});

test("core's happenings carry every number the per-feeder tables held", () => {
  for (const [word, mapping] of Object.entries(RETIRED.other)) assert.deepEqual(HAPPENINGS[word].other, mapping, word);
  assert.equal(HAPPENINGS.reminded_of.self.joy, RETIRED.memoryJoy);
  for (const word of [...REGARD_ACTS, "ordinary"]) {
    const self = HAPPENINGS[word].self;
    assert.equal(self.lift, RETIRED.lift[word], `${word} lift`);
    assert.equal(self.bearsOn ?? undefined, RETIRED.bearsOn[word], `${word} bears on`);
    assert.equal(self.public === true, RETIRED.public.includes(word), `${word} public`);
    assert.equal(self.valued, RETIRED.valued[word], `${word} valued`);
    assert.equal(self.sting, RETIRED.sting[word], `${word} sting`);
  }
  for (const [kind, severity] of Object.entries(RETIRED.severity)) assert.equal(TRUST_KINDS[kind].harm, severity, kind);
  for (const [kind, weight] of Object.entries(RETIRED.speciesTrust)) assert.equal(TRUST_KINDS[kind].safe ?? TRUST_KINDS[kind].weight, weight, kind);
  assert.deepEqual(Object.keys(TRUST_KINDS).sort(), Object.keys(RETIRED.speciesTrust).sort());
  assert.deepEqual(Object.keys(SLIGHTS).sort(), ["slighted", "slighted_publicly"]);
  for (const kind of RELATIONAL_ACTS) assert.ok(HAPPENINGS[kind], `relational act ${kind}`);
  assert.deepEqual({ ...TONES.talk }, RETIRED.talk);
  assert.deepEqual({ ...TONES.struck }, RETIRED.struck);
  for (const [word, item] of Object.entries(HAPPENINGS)) {
    if (item.other && !RETIRED.other[word]) assert.ok(item.proposed || item.otherProposed, `${word} is felt for others without a proposal`);
  }
});
