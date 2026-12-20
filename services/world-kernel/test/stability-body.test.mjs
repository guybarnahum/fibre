import assert from "node:assert/strict";
import test from "node:test";

import { DAY_MS } from "#core/src/body-level.mjs";
import { URGE_FAMILY_BY_NAME } from "#core/src/inherited-urges.mjs";
import { evaluateIntrinsicRegulation, thermalExposure } from "#core/src/intrinsic-regulation.mjs";
import { DEFAULT_ORGANISM_POLICY, normalizeOrganismPolicy } from "#core/src/organism-policy.mjs";
import { feltStabilityOf, feltTowardPeople } from "../src/interoceptive-cognition.mjs";
import { ambienceEnvironment } from "../src/lived-now-regulation.mjs";
import {
  STABILITY_SPECIES,
  ambienceFitOf,
  commitmentStabilityOf,
  placeStabilityOf,
  selectStabilityTargets,
  stabilityFromHappenings,
  stabilityFromOutcomes,
  stabilityPercept,
} from "../src/stability-body.mjs";

const AT = "2026-12-18T12:00:00.000Z";
const AT_MS = Date.parse(AT);
const daysAgo = (days) => new Date(AT_MS - days * DAY_MS).toISOString();
const STABILITY_POLICY = normalizeOrganismPolicy({
  ...DEFAULT_ORGANISM_POLICY,
  enabledFamilies: [...DEFAULT_ORGANISM_POLICY.enabledFamilies, "stability"],
});

function stabilityProjection(orientation, gainPreference = "high") {
  const variants = URGE_FAMILY_BY_NAME.get("stability").variants.filter((v) => v.orientation === orientation);
  const picked = variants.slice().sort((a, b) => (gainPreference === "high"
    ? b.positions.gain - a.positions.gain
    : a.positions.gain - b.positions.gain))[0];
  return [{ family: "stability", kind: "directional", orientation: picked.orientation, positions: picked.positions }];
}

test("stabilityFromOutcomes separates steady, consistently hostile, reformed, and hot-and-cold histories without leaking expected", () => {
  const steadyWarm = stabilityFromOutcomes({
    at: AT,
    outcomes: [12, 9, 6, 3].map((d, i) => ({ at: daysAgo(d), value: 0.75, evidenceRef: `ev:warm:${i}` })),
  });
  const steadyHostile = stabilityFromOutcomes({
    at: AT,
    outcomes: [12, 9, 6, 3].map((d, i) => ({ at: daysAgo(d), value: -0.75, evidenceRef: `ev:cold:${i}` })),
  });
  const hotCold = stabilityFromOutcomes({
    at: AT,
    outcomes: [
      { at: daysAgo(12), value: 0.8, evidenceRef: "ev:hc:0" },
      { at: daysAgo(9), value: -0.8, evidenceRef: "ev:hc:1" },
      { at: daysAgo(6), value: 0.8, evidenceRef: "ev:hc:2" },
      { at: daysAgo(3), value: -0.8, evidenceRef: "ev:hc:3" },
      { at: new Date(AT_MS + DAY_MS).toISOString(), value: 0.9, evidenceRef: "ev:future" },
    ],
  });

  assert.equal("expected" in steadyWarm, false, "running expectation stays internal to World");
  assert.equal(steadyWarm.instability, 0, "a steady warm history has zero instability");
  assert.equal(steadyHostile.instability, 0, "a predictably hostile history has zero instability (trust, not stability)");
  assert.equal(hotCold.observations, 4, "future observations after `at` are excluded");
  assert.ok(!hotCold.evidenceRefs.includes("ev:future"), "future evidence is not cited");
  assert.ok(hotCold.instability > 0.35, `hot-and-cold swings build high instability (${hotCold.instability})`);

  // One breach followed by weeks of steadiness settles far below repeated swings,
  // and higher inherited persistence slows recovery.
  const reformed = [
    { at: daysAgo(50), value: 0.7, evidenceRef: "ev:r:0" },
    { at: daysAgo(45), value: -0.8, evidenceRef: "ev:r:1" },
    { at: daysAgo(35), value: 0.7, evidenceRef: "ev:r:2" },
    { at: daysAgo(25), value: 0.7, evidenceRef: "ev:r:3" },
    { at: daysAgo(15), value: 0.7, evidenceRef: "ev:r:4" },
    { at: daysAgo(5), value: 0.7, evidenceRef: "ev:r:5" },
  ];
  const yoyo = [
    { at: daysAgo(50), value: 0.7, evidenceRef: "ev:y:0" },
    { at: daysAgo(40), value: -0.8, evidenceRef: "ev:y:1" },
    { at: daysAgo(30), value: 0.7, evidenceRef: "ev:y:2" },
    { at: daysAgo(20), value: -0.8, evidenceRef: "ev:y:3" },
    { at: daysAgo(10), value: 0.7, evidenceRef: "ev:y:4" },
    { at: daysAgo(2), value: -0.8, evidenceRef: "ev:y:5" },
  ];
  const lowPersist = stabilityFromOutcomes({ outcomes: reformed, at: AT, persistence: -0.5 });
  const highPersist = stabilityFromOutcomes({ outcomes: reformed, at: AT, persistence: 0.7 });
  const repeatSwings = stabilityFromOutcomes({ outcomes: yoyo, at: AT, persistence: 0 });
  assert.ok(lowPersist.instability < highPersist.instability, "inherited persistence stretches how slowly uncertainty settles");
  assert.ok(highPersist.instability < repeatSwings.instability, "repeated swings remain more unstable than one past breach");
});

test("stabilityFromHappenings counts only direct first-hand channels, skips non-moving nulls, and keeps ordinary conduct steady", () => {
  const happenings = [
    { at: daysAgo(10), channel: "met", subject: "self", by: "thread:p1", happened: "credited", source: "reg:1" },
    { at: daysAgo(9), channel: "met", subject: "self", by: "thread:p1", happened: "offered", source: "led:0" },
    { at: daysAgo(9), channel: "told_about", subject: "self", by: "thread:p1", happened: "broken", source: "hear:1" },
    { at: daysAgo(8), channel: "read", subject: "self", by: "thread:p1", happened: "humiliated_publicly", source: "read:1" },
    { at: daysAgo(7), channel: "recalled", subject: "self", by: "thread:p1", happened: "broken", source: "mem:1" },
    { at: daysAgo(6), channel: "met", subject: "self", by: "thread:p1", happened: "corrected_publicly", source: "reg:2" },
    { at: daysAgo(3), channel: "messaged", subject: "self", by: "thread:p1", happened: "credited", source: "reg:3" },
    { at: daysAgo(1), channel: "witnessed", subject: "self", by: "thread:p1", happened: "broken", source: "act:4" },
  ];
  const result = stabilityFromHappenings({ happenings, at: AT });
  assert.equal(result.observations, 4, "hearsay, reading, recalled memory, and non-moving offered never count toward stability");
  assert.deepEqual(result.evidenceRefs, ["reg:1", "reg:2", "reg:3", "act:4"]);
  assert.ok(result.instability > 0.30, "direct credited <-> slight/broken swings register instability");

  const friendly = [
    { at: daysAgo(12), channel: "met", subject: "self", by: "thread:f1", happened: "credited", source: "reg:f1" },
    { at: daysAgo(10), channel: "met", subject: "self", by: "thread:f1", happened: "offered", source: "led:f0" },
    { at: daysAgo(9), channel: "met", subject: "self", by: "thread:f1", happened: "ordinary", source: "reg:f2" },
    { at: daysAgo(7), channel: "met", subject: "self", by: "thread:f1", happened: "gave_way", source: "reg:f3" },
    { at: daysAgo(5), channel: "met", subject: "self", by: "thread:f1", happened: "accepted", source: "led:f4" },
    { at: daysAgo(3), channel: "met", subject: "self", by: "thread:f1", happened: "ordinary", source: "reg:f5" },
    { at: daysAgo(1), channel: "met", subject: "self", by: "thread:f1", happened: "credited", source: "reg:f6" },
  ];
  const steady = stabilityFromHappenings({ happenings: friendly, at: AT });
  assert.equal(steady.observations, 6, "ordinary counts as a real observation while offered is skipped");
  assert.ok(
    steady.instability <= STABILITY_SPECIES.steadyCeiling,
    `ordinary friendly mix stays within steady ceiling (${steady.instability})`,
  );
});

test("placeStabilityOf reuses core sensory/thermal exposure so venue volatility is felt strictly through this Body's directions", () => {
  assert.equal(thermalExposure({ temperatureC: 34 }, "warmth"), 0, "warmth-seeking Body is not strained by heat");
  assert.ok(thermalExposure({ temperatureC: 34 }, "cooling") > 0.5, "cooling-seeking Body is strained by heat");
  assert.ok(ambienceFitOf(ambienceEnvironment({ sound: "quiet", crowding: "few", light: "soft", warmth: "mild" }), { sensoryOrientation: "quiet" }) === 1);
  assert.ok(ambienceFitOf(ambienceEnvironment({ sound: "loud", crowding: "crowded", light: "soft", warmth: "mild" }), { sensoryOrientation: "quiet" }) < 0.3);
  assert.equal(ambienceFitOf(ambienceEnvironment({ sound: "lively", crowding: "some", light: "soft", warmth: "mild" }), { sensoryOrientation: "dimness" }), 1);

  const volatileRecords = [
    { at: daysAgo(1), placeRef: "venue_cafe", situationId: "sit_5", sound: "loud", crowding: "crowded", light: "soft", warmth: "mild" },
    { at: daysAgo(3), placeRef: "venue_cafe", situationId: "sit_4", sound: "quiet", crowding: "few", light: "soft", warmth: "mild" },
    { at: daysAgo(5), placeRef: "venue_cafe", situationId: "sit_3", sound: "loud", crowding: "crowded", light: "soft", warmth: "mild" },
    { at: daysAgo(7), placeRef: "venue_cafe", situationId: "sit_2", sound: "quiet", crowding: "few", light: "soft", warmth: "mild" },
    { at: daysAgo(9), placeRef: "venue_cafe", situationId: "sit_1", sound: "loud", crowding: "crowded", light: "soft", warmth: "mild" },
  ];
  const diurnalHomeRecords = [
    { at: daysAgo(1), placeRef: "per:home", situationId: "sit_h5", sound: "quiet", crowding: "alone", light: "dim", warmth: "cool" },
    { at: daysAgo(2), placeRef: "per:home", situationId: "sit_h4", sound: "quiet", crowding: "alone", light: "soft", warmth: "mild" },
    { at: daysAgo(3), placeRef: "per:home", situationId: "sit_h3", sound: "quiet", crowding: "alone", light: "dim", warmth: "cool" },
    { at: daysAgo(4), placeRef: "per:home", situationId: "sit_h2", sound: "quiet", crowding: "alone", light: "soft", warmth: "mild" },
    { at: daysAgo(5), placeRef: "per:home", situationId: "sit_h1", sound: "quiet", crowding: "alone", light: "dim", warmth: "cool" },
  ];
  let requestedSince = null;
  const experienceStore = {
    listAmbienceAt(threadId, placeRef, opts) {
      requestedSince = opts.since;
      if (placeRef === "venue_cafe") return volatileRecords;
      if (placeRef === "per:home") return diurnalHomeRecords;
      return [];
    },
  };
  const livedNowStore = {
    getWorldPlace: (_tid, ref) => (ref === "wpl_cafe" ? { ref, physicalVenue: { ref: "venue_cafe" } } : null),
  };

  const quietBody = placeStabilityOf({
    experienceStore,
    livedNowStore,
    threadId: "thr_self",
    placeRef: "wpl_cafe",
    at: AT,
    sensoryOrientation: "quiet",
    toEnvironment: ambienceEnvironment,
  });
  const steadyHome = placeStabilityOf({
    experienceStore,
    livedNowStore,
    threadId: "thr_self",
    placeRef: "per:home",
    at: AT,
    sensoryOrientation: "quiet",
    toEnvironment: ambienceEnvironment,
  });

  assert.ok(Date.parse(AT) - Date.parse(requestedSince) >= 89 * DAY_MS, "place stability reads the 90-day ambience window");
  assert.equal(quietBody.targetKind, "place");
  assert.equal(quietBody.targetRef, "wpl_cafe");
  assert.equal(quietBody.observations, 5);
  assert.ok(
    quietBody.instability > STABILITY_SPECIES.steadyCeiling,
    `quiet-seeking Body feels quiet/loud café above steady ceiling (${quietBody.instability})`,
  );
  assert.ok(
    steadyHome.instability <= STABILITY_SPECIES.steadyCeiling,
    `routine cool/mild diurnal home stays steady (${steadyHome.instability})`,
  );

  // Feed both percepts straight through core regulation + interoceptive words.
  const projection = stabilityProjection("places", "high");
  const quietFrame = evaluateIntrinsicRegulation({
    perceptFrame: { asOf: AT, evidenceRefs: ["sit_5"], stability: selectStabilityTargets([quietBody]) },
    urgeProjection: projection,
    organismPolicy: STABILITY_POLICY,
  });
  const homeFrame = evaluateIntrinsicRegulation({
    perceptFrame: { asOf: AT, evidenceRefs: ["sit_h5"], stability: selectStabilityTargets([steadyHome]) },
    urgeProjection: projection,
    organismPolicy: STABILITY_POLICY,
  });

  const quietDrive = quietFrame.drives.find((d) => d.family === "stability");
  const homeDrive = homeFrame.drives.find((d) => d.family === "stability");
  assert.equal(quietDrive.felt, true);
  assert.equal(quietDrive.attained, false);
  assert.equal(homeDrive.attained, true);
  assert.match(
    feltStabilityOf(quietFrame, "place").get("wpl_cafe") ?? "",
    /go either way|hit or miss|swings too much/u,
    "unstable venue reaches felt stability words",
  );
  assert.equal(
    feltStabilityOf(homeFrame, "place").get("per:home"),
    "You know what that place will be like.",
    "steady diurnal place reaches quiet-certainty felt words",
  );
  assert.equal(feltTowardPeople(homeFrame, { names: {} }).size, 0, "place stability never leaks into person felt lines");
});

test("selectStabilityTargets omits unknown (<3 obs), deduplicates, prioritizes instability, and caps at 4", () => {
  const picked = selectStabilityTargets([
    { targetKind: "person", targetRef: "stranger", instability: 0.9, observations: 2, evidenceRefs: ["e:1", "e:2"] },
    { targetKind: "place", targetRef: "steady_lib", instability: 0.05, observations: 8, evidenceRefs: ["e:3"] },
    { targetKind: "person", targetRef: "flatterer", instability: 0.62, observations: 5, evidenceRefs: ["e:4"] },
    { targetKind: "person", targetRef: "flatterer", instability: 0.50, observations: 3, evidenceRefs: ["e:4b"] },
    { targetKind: "place", targetRef: "volatile_cafe", instability: 0.44, observations: 4, evidenceRefs: ["e:5"] },
    { targetKind: "commitment", targetRef: "flaky_buyer", instability: 0.71, observations: 4, evidenceRefs: ["e:6"] },
    { targetKind: "person", targetRef: "yoyo", instability: 0.55, observations: 6, evidenceRefs: ["e:7"] },
  ]);
  assert.equal(picked.length, 4);
  assert.deepEqual(
    picked.map((item) => `${item.targetKind}:${item.targetRef}`),
    ["commitment:flaky_buyer", "person:flatterer", "person:yoyo", "place:volatile_cafe"],
  );
});

test("commitmentStabilityOf separates steady and flaky buyers and ignores self-only missed appointments", () => {
  const steadyBuyer = commitmentStabilityOf({
    targetRef: "org:steady_press",
    at: AT,
    workOutcomes: [14, 10, 6, 2].map((d, i) => ({
      outcomeId: `out_s_${i}`,
      verdict: "accepted",
      recordedAt: daysAgo(d),
    })),
  });
  const flakyBuyer = commitmentStabilityOf({
    targetRef: "org:flaky_press",
    at: AT,
    workOutcomes: [
      { outcomeId: "out_f_0", verdict: "accepted", recordedAt: daysAgo(12) },
      { outcomeId: "out_f_1", verdict: "rejected", recordedAt: daysAgo(9) },
      { outcomeId: "out_f_2", verdict: "accepted", recordedAt: daysAgo(6) },
      { outcomeId: "out_f_3", verdict: "disputed", recordedAt: daysAgo(2) },
    ],
  });
  assert.equal(steadyBuyer.targetKind, "commitment");
  assert.equal(steadyBuyer.instability, 0);
  assert.equal(steadyBuyer.observations, 4);
  assert.ok(flakyBuyer.instability > 0.45, `flaky buyer verdicts register high instability (${flakyBuyer.instability})`);

  // Self-only appointment absence must not penalize the counterparty's dependability.
  const partnerReliability = commitmentStabilityOf({
    targetRef: "thr_partner",
    threadId: "thr_self",
    counterpartyThreadId: "thr_partner",
    at: AT,
    appointments: [
      { appointmentId: "appt_1", proposerThreadId: "thr_self", partnerThreadId: "thr_partner", outcome: "kept", absent: [], settledAt: daysAgo(15) },
      { appointmentId: "appt_2", proposerThreadId: "thr_self", partnerThreadId: "thr_partner", outcome: "broken", absent: ["thr_self"], settledAt: daysAgo(10) },
      { appointmentId: "appt_3", proposerThreadId: "thr_self", partnerThreadId: "thr_partner", outcome: "kept", absent: [], settledAt: daysAgo(6) },
      { appointmentId: "appt_4", proposerThreadId: "thr_self", partnerThreadId: "thr_partner", outcome: "kept", absent: [], settledAt: daysAgo(2) },
    ],
  });
  assert.equal(partnerReliability.observations, 3, "self-only missed appointment is excluded");
  assert.equal(partnerReliability.instability, 0, "counterparty who kept every attended plan reads steady");

  // Feed through stabilityPercept -> core regulation -> commitment felt words.
  const percept = stabilityPercept({
    threadId: "thr_self",
    at: AT,
    commitments: [
      {
        targetRef: "org:steady_press",
        workOutcomes: [14, 10, 6, 2].map((d, i) => ({ outcomeId: `out_s_${i}`, verdict: "accepted", recordedAt: daysAgo(d) })),
      },
      {
        targetRef: "org:flaky_press",
        workOutcomes: [
          { outcomeId: "out_f_0", verdict: "accepted", recordedAt: daysAgo(12) },
          { outcomeId: "out_f_1", verdict: "rejected", recordedAt: daysAgo(9) },
          { outcomeId: "out_f_2", verdict: "accepted", recordedAt: daysAgo(6) },
          { outcomeId: "out_f_3", verdict: "disputed", recordedAt: daysAgo(2) },
        ],
      },
    ],
  });
  const frame = evaluateIntrinsicRegulation({
    perceptFrame: { asOf: AT, evidenceRefs: ["offer:1"], stability: percept },
    urgeProjection: stabilityProjection("commitments", "high"),
    organismPolicy: STABILITY_POLICY,
  });
  const felt = feltStabilityOf(frame, "commitment");
  assert.equal(felt.get("org:steady_press"), "You feel you can count on this holding up.");
  assert.match(felt.get("org:flaky_press") ?? "", /unsure|cannot count on/u);
});
