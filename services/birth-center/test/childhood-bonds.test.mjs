import assert from "node:assert/strict";
import test from "node:test";
import { createChildhoodSocialLife } from "../src/childhood-bonds.mjs";
import { livedMoment } from "../src/childhood-body.mjs";
import { DEFAULT_ORGANISM_POLICY } from "#core/src/organism-policy.mjs";

// ADR-0036, ADR-0053: the people of a childhood are held by the World's own
// social Body over the child's lived record; a loss is felt through the
// regulation core as the bond and the attachment locus make it.
const policy = { ...DEFAULT_ORGANISM_POLICY, theirShoesAttitude: true, satisfactionByGain: true };
const genome = { urgeProjection: [{ family: "attachment_proximity", kind: "directional", orientation: "familiar_person",
  positions: { feltThreshold: 0.2, gain: 0.5, persistence: 0 } }] };
const members = [{ name: "Almaz Bekele", birthYear: 1970, livedWithChild: true }, { name: "Tesfaye Wolde", birthYear: 1960, livedWithChild: false }];
function childhood() {
  const life = createChildhoodSocialLife({ members, birthDate: "1995-03-01", genome, organismPolicy: policy });
  return (at, episodeRef, happenings, present) => livedMoment({ at, episodeRef, happenings, present, genome, organismPolicy: policy,
    social: life.live({ at, episodeRef, present, happenings }) });
}

test("a parent the child lived with is bonded by the years; their death is felt, and missed in the years after", () => {
  const live = childhood();
  live("2003-05-01T12:00:00Z", "ep_1", [], ["Almaz Bekele"]);
  // The episode of a death often names the one who died (a deathbed); they are lost all the same.
  const death = live("2005-05-01T12:00:00Z", "ep_2", [{ happened: "lost_someone", to: "self", by: "Almaz Bekele" }], ["Almaz Bekele"]);
  assert.ok(death.intensity > 0.5, `${death.intensity}`);
  assert.ok(death.felt.some((line) => line.startsWith("Almaz Bekele: ") && /[Mm]iss/u.test(line)), death.felt.join(" | "));
  const later = live("2008-05-01T12:00:00Z", "ep_3", [], ["Tesfaye Wolde"]);
  assert.ok(later.felt.some((line) => line.startsWith("Almaz Bekele: ") && /[Mm]iss/u.test(line)), "the loss was not still missed");
  assert.ok(later.intensity < death.intensity, "missing someone not in a moment weighed it as if it were the loss");
});

test("someone barely known is barely missed: the bond is lived, not given", () => {
  const live = childhood();
  live("2003-05-01T12:00:00Z", "ep_1", [], ["Tesfaye Wolde"]);
  const loss = live("2006-05-01T12:00:00Z", "ep_2", [{ happened: "lost_someone", to: "self", by: "Tesfaye Wolde" }], []);
  assert.ok(!loss.felt.some((line) => line.startsWith("Tesfaye Wolde: ") && /ache/u.test(line)), loss.felt.join(" | "));
});

test("one who left and came back is met with the joy of reunion", () => {
  const live = childhood();
  live("2001-05-01T12:00:00Z", "ep_1", [{ happened: "parted_from_loved", to: "self", by: "Almaz Bekele" }], []);
  const back = live("2004-05-01T12:00:00Z", "ep_2", [{ happened: "reunited_with_loved", to: "self", by: "Almaz Bekele" }], ["Almaz Bekele"]);
  assert.ok(back.frame.drives.some((d) => d.family === "attachment_proximity" && d.attained), JSON.stringify(back.felt));
  assert.ok(back.intensity > 0.3);
});

test("each person of the childhood leaves its lived record for the World to keep: years together, moments, regard and acts, never a bond", () => {
  const life = createChildhoodSocialLife({ members, birthDate: "1995-03-01", genome, organismPolicy: policy });
  life.live({ at: "2003-05-01T12:00:00Z", episodeRef: "ep_1", present: ["Almaz Bekele"],
    happenings: [{ happened: "credited", to: "self", by: "Almaz Bekele", struck: "admire" }, { happened: "kept", to: "Almaz Bekele", by: "self" }] });
  const record = life.historyOf("Almaz Bekele", { until: "2026-12-22T00:00:00.000Z" });
  assert.deepEqual(record.stays, [{ from: "1995-03-01T12:00:00.000Z", to: "2026-12-22T00:00:00.000Z" }]);
  assert.deepEqual(record.met, [{ at: "2003-05-01T12:00:00Z", turns: 5 }]);
  assert.deepEqual(record.regard.map((r) => [r.act, r.by]), [["credited", "them"]]);
  assert.deepEqual(record.acts.map((a) => [a.act, a.by]), [["kept", "self"]]);
  assert.deepEqual(record.felt, [{ at: "2003-05-01T12:00:00Z", struck: "admire" }], "how time with her struck the child is kept");
  assert.ok(!("bond" in record) && !("trust" in record), "only what was lived, nothing the Body derives");
  assert.equal(life.historyOf("Nobody", { until: "2026-12-22T00:00:00.000Z" }), null);
});
