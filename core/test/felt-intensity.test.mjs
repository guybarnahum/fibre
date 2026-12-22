import assert from "node:assert/strict";
import test from "node:test";
import { feltIntensity, movingDrives } from "../src/felt-intensity.mjs";

// One measure of how strongly a moment moved the Body, for childhood and
// adult memory alike: what the Body carries between moments does not count.
const d = (item) => ({ felt: true, pressure: 0, attained: false, progressError: 0, ...item });

test("a moment weighs as its strongest felt drive: a satisfaction or a pressure", () => {
  assert.equal(feltIntensity({ drives: [d({ family: "standing_flare", targetRef: "person:a", pressure: 0.7 }),
    d({ family: "exploration", targetRef: "world:novelty", attained: true, progressError: 0.4 })] }), 0.7);
  assert.equal(feltIntensity({ drives: [d({ family: "standing", targetRef: "person:a", pressure: 0.9, felt: false })] }), 0);
});

test("the Body between moments does not count: hunger, weariness, mood, the talk battery, missing someone absent, steadiness", () => {
  const frame = { drives: [d({ family: "exploration", targetRef: "world:novelty", pressure: 0.5 }),
    d({ family: "mood", targetRef: "self:mood", pressure: 0.7 }), d({ family: "social_energy", targetRef: "self:social-energy", pressure: 0.9 }),
    d({ family: "social_contact", targetRef: "self:connection", pressure: 0.6 }),
    d({ family: "exploration", targetRef: "self:weariness", pressure: 0.6 }),
    d({ family: "attachment_proximity", targetRef: "person:far", pressure: 0.8 }),
    d({ family: "stability", targetRef: "place:market", attained: true, progressError: 0.9 }),
    d({ family: "stability", targetRef: "person:far", pressure: 0.6 })] };
  assert.equal(feltIntensity(frame), 0);
  assert.equal(feltIntensity(frame, { concerned: new Set(["far"]) }), 0.8);
  assert.deepEqual(movingDrives(frame, { concerned: new Set(["far"]) }).map((x) => x.family), ["attachment_proximity", "stability"]);
});
