import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync, readdirSync } from "node:fs";
import { CHILDHOOD_HAPPENING_WORDS, livedMoment } from "../src/childhood-body.mjs";
import { HAPPENINGS } from "#core/src/happening.mjs";
import { DEFAULT_ORGANISM_POLICY } from "#core/src/organism-policy.mjs";

// ADR-0052, ADR-0053: a childhood is felt by the child's own Body, through
// the same percepts, core and words as a Thread's present.
const policy = { ...DEFAULT_ORGANISM_POLICY, enabledFamilies: [...DEFAULT_ORGANISM_POLICY.enabledFamilies], theirShoesAttitude: true };
const standing = (gain) => ({ urgeProjection: [{ family: "standing_flare", kind: "triggered", orientation: "public_correction",
  positions: { feltThreshold: 0.3, gain, persistence: 0 } }, { family: "standing", kind: "directional", orientation: "competence",
  positions: { feltThreshold: 0.3, gain, persistence: 0 } }] });
const at = "2001-05-04T12:00:00.000Z";

test("childhood speaks core's one vocabulary", () => {
  assert.ok(CHILDHOOD_HAPPENING_WORDS.every((word) => HAPPENINGS[word]));
});

test("the same moment is felt by each Body as its genes make it: a sting, through the regulation core", () => {
  const moment = (genome) => livedMoment({ at, episodeRef: "ep_1", genome, organismPolicy: policy, present: ["Almaz", "Tigist", "Lemlem"],
    happenings: [{ happened: "corrected_publicly", to: "self", by: "Almaz" }] });
  const touchy = moment(standing(0.9)), easy = moment(standing(-0.9));
  assert.ok(touchy.felt.some((line) => line === "Almaz: Being corrected by them in front of others stung."), touchy.felt.join(" | "));
  assert.ok(touchy.intensity > 0.5);
  assert.ok(easy.intensity < touchy.intensity, `${easy.intensity} !< ${touchy.intensity}`);
});

test("something new lifts it; doing it well again goes deeper; regard is felt toward the one who showed it", () => {
  const first = livedMoment({ at, episodeRef: "ep_1", firstTime: true, organismPolicy: policy });
  assert.ok(first.felt.some((line) => /Something new you came across has lifted you|Discovering something new/u.test(line)));
  const again = livedMoment({ at, episodeRef: "ep_2", deeper: true, organismPolicy: policy,
    happenings: [{ happened: "achieved", to: "self", by: "self" }, { happened: "credited", to: "self", by: "Yared" }] });
  assert.ok(again.felt.some((line) => /deeper into something you know|Going further in what you know/u.test(line)), again.felt.join(" | "));
  assert.ok(again.felt.includes("Yared: It warms you that they took notice of what you bring."));
  const nothing = livedMoment({ at, episodeRef: "ep_3", organismPolicy: policy });
  assert.equal(nothing.intensity, 0);
});

test("what befalls someone it loves is felt in their shoes", () => {
  const moment = livedMoment({ at, episodeRef: "ep_1", organismPolicy: policy,
    happenings: [{ happened: "lost_someone", to: "Abebech", struck: "admire" }] });
  assert.ok(moment.felt.includes("Your heart goes out to Abebech."), moment.felt.join(" | "));
  assert.ok(moment.intensity > 0);
});

test("no childhood module reads a gene or maps a temperament: genes reach childhood only through the regulation core", () => {
  const dir = new URL("../src/", import.meta.url);
  for (const file of readdirSync(dir).filter((f) => f.startsWith("childhood-"))) {
    const text = readFileSync(new URL(file, dir), "utf8");
    assert.doesNotMatch(text, /\.positions|\.gain\b|feltThreshold|inheritedLeanings|pursuitPull|temperament|AFFINITY/u, `${file} reads genes or maps a temperament`);
  }
});
