import assert from "node:assert/strict";
import test from "node:test";
import { HAPPENINGS, SLIGHT_SEVERITY, TONES } from "#core/src/happening.mjs";
import { HAPPENED } from "../src/vicarious.mjs";
import { STRUCK_TONE } from "../src/encounters.mjs";
import { REGARD_ACTS } from "../src/perceived-regard.mjs";
import {
  BEARS_ON, FELT_WITH, LIFT, PUBLIC_ACTS, SAFE_ACTS, SEVERITY, SPECIES_WEIGHTS, VALUED_BY,
} from "../src/social-body.mjs";
import { STING } from "../src/lived-now-regulation.mjs";
import { RELATIONAL_ACTS } from "../src/relationship-doors.mjs";

// ADR-0052 P2: core's one vocabulary carries every number today's per-feeder
// tables hold, unchanged, until P3 rewrites the feeders on it and retires them.
test("core's happenings equal today's per-feeder tables word for word", () => {
  for (const [word, mapping] of Object.entries(HAPPENED)) assert.deepEqual(HAPPENINGS[word].other, [...mapping], word);
  for (const word of [...REGARD_ACTS, "ordinary"]) {
    const self = HAPPENINGS[word].self;
    assert.equal(self.lift, LIFT[word] ?? 0, `${word} lift`);
    assert.equal(self.bearsOn ?? null, BEARS_ON[word] ?? null, `${word} bears on`);
    assert.equal(self.public === true, PUBLIC_ACTS.includes(word), `${word} public`);
    assert.equal(self.valued ?? 0, VALUED_BY[word] ?? 0, `${word} valued`);
    assert.equal(self.sting ?? null, STING[word] ?? null, `${word} sting`);
  }
  for (const [kind, severity] of Object.entries(SEVERITY)) {
    if (SLIGHT_SEVERITY[kind] !== undefined) assert.equal(SLIGHT_SEVERITY[kind], severity, kind);
    else assert.equal(HAPPENINGS[kind].trust.harm, severity, kind);
  }
  for (const kind of SAFE_ACTS) assert.equal(HAPPENINGS[kind].trust.safe, SPECIES_WEIGHTS[kind], kind);
  for (const kind of RELATIONAL_ACTS) assert.ok(HAPPENINGS[kind], `relational act ${kind}`);
  assert.deepEqual({ ...TONES.talk }, { ...FELT_WITH });
  assert.deepEqual({ ...TONES.struck }, { ...STRUCK_TONE });
  // Only these are new beyond today's tables: the proposed words, and their
  // shoes for a promise kept or broken.
  for (const [word, item] of Object.entries(HAPPENINGS)) {
    if (item.other && !HAPPENED[word]) assert.ok(item.proposed || item.otherProposed, `${word} is felt for others without a proposal`);
  }
});
