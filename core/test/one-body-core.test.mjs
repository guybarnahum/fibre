import assert from "node:assert/strict";
import test from "node:test";
import { URGE_FAMILIES } from "../src/inherited-urges.mjs";
import { DEFAULT_ORGANISM_POLICY, normalizeOrganismPolicy } from "../src/organism-policy.mjs";
import { evaluateIntrinsicRegulation } from "../src/intrinsic-regulation.mjs";
import { feltForOther, normalizeHappening } from "../src/happening.mjs";

const AT = "2026-12-18T12:00:00.000Z";
const policyWith = (extraFamilies = [], extra = {}) => ({
  ...DEFAULT_ORGANISM_POLICY,
  enabledFamilies: [...new Set([...DEFAULT_ORGANISM_POLICY.enabledFamilies, ...extraFamilies])],
  ...extra,
});
const locus = (family, orientation, positions) => ({ family, orientation, positions });

test("vicarious trust carries doerRef and vividness scales damping while vividness=0 stays exact", () => {
  const h = normalizeHappening({
    at: AT, channel: "told_about", subject: "thread:thr_friend", happened: "broken",
    by: "human:person_x", source: "ev_hearsay_1",
  });
  const baseOther = feltForOther(h, { attitude: 0.8 });
  assert.equal(baseOther.family, "trust");
  assert.equal(baseOther.doerRef, "human:person_x");
  assert.equal(baseOther.vividness, 0);

  const frameAt = (vividness, closeToHome = 0) => evaluateIntrinsicRegulation({
    perceptFrame: {
      asOf: AT, evidenceRefs: ["ev_hearsay_1"],
      others: [{ ...baseOther, vividness, closeToHome }],
    },
    organismPolicy: DEFAULT_ORGANISM_POLICY,
  });
  const read = frameAt(0).drives.find((d) => d.vicarious);
  const met = frameAt(0.5).drives.find((d) => d.vicarious);
  const recalled = frameAt(-0.5).drives.find((d) => d.vicarious);
  assert.equal(read.family, "trust");
  assert.equal(read.doerRef, "human:person_x");
  assert.equal(read.pressure, 0.2, "vividness=0 reproduces 0.5 * 0.8 * 0.5 = 0.2 exactly");
  assert.equal(met.pressure, 0.3, "vividness=+0.5 eases damping from 0.5 to 0.75");
  assert.equal(recalled.pressure, 0.1, "vividness=-0.5 damps by half");
});

test("theirShoesAttitude switch stays off by default and applies empathy floor + genetic turnAt when on", () => {
  const other = {
    otherRef: "human:stranger", family: "safety_threat", size: -0.7, attitude: 0.04,
    situation: "in_danger", evidenceRefs: ["ev_1"],
  };
  const off = evaluateIntrinsicRegulation({
    perceptFrame: { asOf: AT, evidenceRefs: ["ev_1"], others: [other] },
    organismPolicy: DEFAULT_ORGANISM_POLICY,
  }).drives.find((d) => d.vicarious);
  assert.equal(off.attitude, 0.04, "default policy keeps raw attitude for P3 equality");

  const on = evaluateIntrinsicRegulation({
    perceptFrame: { asOf: AT, evidenceRefs: ["ev_1"], others: [other] },
    organismPolicy: policyWith([], { theirShoesAttitude: true }),
  }).drives.find((d) => d.vicarious);
  assert.equal(on.attitude, 0.3, "empathy floor lifts stranger in danger to 0.3");
  assert.ok(on.pressure > off.pressure * 5);

  const disliked = { ...other, otherRef: "human:rival", attitude: -0.5 };
  const confront = evaluateIntrinsicRegulation({
    perceptFrame: { asOf: AT, evidenceRefs: ["ev_1"], others: [disliked] },
    organismPolicy: policyWith([], { theirShoesAttitude: true }),
    urgeProjection: [locus("provocation", "confront", { gain: 0.92, feltThreshold: -0.85, persistence: 0.4 })],
  }).drives.find((d) => d.vicarious);
  const appease = evaluateIntrinsicRegulation({
    perceptFrame: { asOf: AT, evidenceRefs: ["ev_1"], others: [disliked] },
    organismPolicy: policyWith([], { theirShoesAttitude: true }),
    urgeProjection: [locus("provocation", "appease", { gain: -0.35, feltThreshold: 0.3, persistence: -0.55 })],
  }).drives.find((d) => d.vicarious);
  assert.ok(confront.progressError > 0, "confront Body turns to dark satisfaction past its higher turnAt");
  assert.ok(appease.progressError < 0, "appease Body still holds cooled compassion at attitude -0.5");
});

test("provocation drives inherit orientation and remorse guilted triggers across all remorse genomes", () => {
  const confront = evaluateIntrinsicRegulation({
    perceptFrame: {
      asOf: AT, evidenceRefs: ["ev_push"],
      provocation: [{ personRef: "human_1", intensity: 0.5, kind: "pressed_after_no", evidenceRefs: ["ev_push"] }],
      urgeTriggers: [{ family: "remorse", kind: "guilted", pressure: 0.4, personRef: "human_1", evidenceRefs: ["ev_push"] }],
    },
    organismPolicy: policyWith(["provocation", "remorse"]),
    urgeProjection: [
      locus("provocation", "confront", { gain: 0.5, feltThreshold: -0.2, persistence: 0 }),
      locus("remorse", "broken_faith", { gain: 0.4, feltThreshold: -0.2, persistence: 0 }),
    ],
  });
  const prov = confront.drives.find((d) => d.family === "provocation");
  const rem = confront.drives.find((d) => d.family === "remorse");
  assert.equal(prov.inheritedDirection, "confront");
  assert.equal(prov.targetRef, "person:human_1");
  assert.equal(prov.felt, true);
  assert.equal(rem.triggerKind, "guilted");
  assert.equal(rem.felt, true, "guilted is shaped by remorse genome regardless of remorse orientation");
  assert.ok(rem.pressure > 0.4, "remorse gain shaped guilted pressure");
});

test("stability stays gated off by default, silences unknown (<3 obs), tilts by orientation, and attains when steady", () => {
  const perceptFrame = {
    asOf: AT, evidenceRefs: ["ev_stab"],
    stability: [
      { targetKind: "person", targetRef: "stranger", instability: 0.8, observations: 2, evidenceRefs: ["ev_stab"] },
      { targetKind: "person", targetRef: "flatterer", instability: 0.5, observations: 5, evidenceRefs: ["ev_stab"] },
      { targetKind: "place", targetRef: "volatile_cafe", instability: 0.5, observations: 5, evidenceRefs: ["ev_stab"] },
      { targetKind: "person", targetRef: "steady_friend", instability: 0.1, observations: 5, evidenceRefs: ["ev_stab"] },
    ],
  };
  const gatedOff = evaluateIntrinsicRegulation({ perceptFrame, organismPolicy: DEFAULT_ORGANISM_POLICY });
  assert.equal(gatedOff.drives.filter((d) => d.family === "stability").length, 0, "stability stays off in default policy");

  const enabled = evaluateIntrinsicRegulation({
    perceptFrame,
    organismPolicy: policyWith(["stability"]),
    urgeProjection: [locus("stability", "people", { gain: 0, feltThreshold: 0, persistence: 0 })],
  });
  const byRef = new Map(enabled.drives.filter((d) => d.family === "stability").map((d) => [d.targetRef, d]));
  assert.equal(byRef.get("person:stranger").pressure, 0, "unknown (<3 obs) emits zero pressure");
  assert.equal(byRef.get("person:stranger").felt, false);
  assert.ok(byRef.get("person:flatterer").pressure > byRef.get("place:volatile_cafe").pressure,
    "people orientation tilts person instability above place instability");
  assert.equal(byRef.get("person:steady_friend").attained, true);
  assert.equal(byRef.get("person:steady_friend").pressure, 0);
  assert.equal(byRef.get("person:steady_friend").felt, true);
  assert.equal(URGE_FAMILIES.find((f) => f.family === "stability").variants.length, 10);
  assert.equal(normalizeOrganismPolicy(DEFAULT_ORGANISM_POLICY).theirShoesAttitude, undefined);
});
