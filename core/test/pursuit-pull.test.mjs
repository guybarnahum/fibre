import assert from "node:assert/strict";
import test from "node:test";
import { pursuitPull } from "../src/intrinsic-regulation.mjs";

// ADR-0053: whether a child comes back to a pursuit is its Body's answer to
// how it went, through its inherited leanings.
const genes = ({ mastery = 0, persistence = 0, standing = 0, exploration = 0 }) => [
  { family: "mastery_itch", positions: { gain: mastery, persistence } }, { family: "standing", positions: { gain: standing } },
  { family: "exploration", positions: { gain: exploration } }];
const rough = [{ progress: -1, regard: "overlooked" }, { progress: 1, regard: null }, { progress: -1, regard: "corrected_publicly" }];

test("progress and praise pull a child back; setbacks and mockery push it away, less for a persistent child", () => {
  assert.ok(pursuitPull({ outcomes: [{ progress: 1, regard: "credited" }] }) > 0);
  assert.ok(pursuitPull({ outcomes: [{ progress: -1, regard: "corrected_publicly" }] }) < 0);
  assert.ok(pursuitPull({ outcomes: rough, urgeProjection: genes({ mastery: 0.8, persistence: 0.8 }) })
    > pursuitPull({ outcomes: rough, urgeProjection: genes({ mastery: -0.5, persistence: -0.5, standing: 0.5 }) }));
});

test("an explorer's pull fades with repeats; the same history pulls a steady child longer", () => {
  const steady = Array.from({ length: 4 }, () => ({ progress: 0, regard: null }));
  assert.ok(pursuitPull({ outcomes: steady, urgeProjection: genes({ exploration: 0.9 }) }) < pursuitPull({ outcomes: steady, urgeProjection: genes({}) }));
});
