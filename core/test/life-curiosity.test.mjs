import assert from "node:assert/strict";
import test from "node:test";
import { evaluateIntrinsicRegulation } from "../src/intrinsic-regulation.mjs";
import { DEFAULT_ORGANISM_POLICY } from "../src/organism-policy.mjs";

// Met often, yet little known of their life (talk-life probe, Dec 23).
const gene = (family, orientation) => ({ family, kind: "directional", orientation, positions: { gain: 0, feltThreshold: 0, persistence: 0 } });
const toward = (urgeProjection, lifeUnknown) => evaluateIntrinsicRegulation({
  perceptFrame: { asOf: "2026-12-24T10:00:00.000Z", evidenceRefs: ["enc"],
    exploration: { unfamiliarPeople: [{ personRef: "thr_friend", unfamiliarity: 0.05, staleness: 0, lifeUnknown, evidenceRefs: ["enc"] }] } },
  urgeProjection, organismPolicy: DEFAULT_ORGANISM_POLICY }).drives.find((d) => d.family === "exploration" && d.targetRef === "person:thr_friend");

test("someone met often whose life is unknown draws curiosity; what eases it is what they told, not time together", () => {
  const close = [gene("exploration", "places"), gene("social_contact", "closeness")];
  const unknown = toward(close, 0.9), known = toward(close, 0.1);
  assert.equal(unknown.knowLittle, true);
  assert.equal(unknown.drawnToLife, true, "a Body that seeks closeness wants to know their life");
  assert.ok(unknown.pressure > known.pressure, "their life told did not ease it");
  assert.equal(known.knowLittle, undefined);
});

test("by genes: a Body that seeks people or closeness feels it as wanting to know their life; one that seeks company or places does not", () => {
  assert.equal(toward([gene("exploration", "people"), gene("social_contact", "ambient_company")], 0.9).drawnToLife, true);
  assert.equal(toward([gene("exploration", "places"), gene("social_contact", "familiar_person")], 0.9).drawnToLife, true);
  assert.equal(toward([gene("exploration", "places"), gene("social_contact", "ambient_company")], 0.9).drawnToLife, undefined);
});
