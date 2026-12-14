import assert from "node:assert/strict";
import test from "node:test";
import { batteryAt, carriesBattery } from "./model-initiation-probe.mjs";

const input = { concern: { externalContext: { interoception: { drives: [
  { family: "social_energy", feltDirection: "solitude", pressure: 0.12, urgency: 0.12 },
  { family: "social_contact", feltDirection: "familiar_person", pressure: 0.4, urgency: 0.4 }] } } } };

// The probe changes one thing in a recorded request: how tired of talk the
// Body is, in the Thread's own inherited way of restoring; the rest stays.
test("a recorded approach is asked again with only its social battery at rest or worn out", () => {
  const worn = batteryAt(input, 0.9).concern.externalContext.interoception.drives;
  assert.deepEqual(worn.map((d) => [d.family, d.feltDirection, d.pressure]), [["social_energy", "solitude", 0.9], ["social_contact", "familiar_person", 0.4]],
    "worn out changed the Thread's way of restoring or another drive");
  assert.equal(carriesBattery(batteryAt(input, 0)), false, "a rested Body still carried tiredness of talk");
  assert.equal(input.concern.externalContext.interoception.drives[0].pressure, 0.12, "the recorded request itself was changed");
});
