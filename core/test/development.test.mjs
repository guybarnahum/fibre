import assert from "node:assert/strict";
import test from "node:test";
import { DEVELOPMENT_SPECIES, consolidatedShare, developmentFrom, feltLedgerRows } from "../src/development.mjs";
import { evaluateIntrinsicRegulation } from "../src/intrinsic-regulation.mjs";
import { DEFAULT_ORGANISM_POLICY, normalizeOrganismPolicy } from "../src/organism-policy.mjs";

const plastic = (plasticity) => normalizeOrganismPolicy({ ...DEFAULT_ORGANISM_POLICY, plasticity });
const row = (at, family, strength, over = {}) => ({ at, family, triggerKind: null, targetKind: "self", valence: "pressed", strength, channel: "lived", sourceRef: `ep_${at}`, ...over });
const days = (from, n) => new Date(Date.parse(from) + n * 86_400_000).toISOString();

test("the felt ledger keeps the drives that clearly moved the Body, lived or recalled, never imagined", () => {
  const frame = { drives: [
    { family: "standing", targetRef: "person:figure:tolosa", pressure: 0.7, felt: true },
    { family: "safety_threat", targetRef: "self:urge:safety_threat:danger", triggerKind: "danger", pressure: 0.5, felt: true },
    { family: "mastery_itch", targetRef: "self:competence", attained: true, progressError: 0.4, pressure: 0, felt: true },
    { family: "trust", targetRef: "person:figure:hiwot", pressure: 0.3, felt: true },
    { family: "exploration", targetRef: "world:place", pressure: 0.1, felt: true },
    { family: "mood", targetRef: "self:mood", pressure: 0.9, felt: true },
    { family: "social_contact", targetRef: "self:share", pressure: 0.95, felt: true },
  ] };
  const rows = feltLedgerRows(frame, { at: "2001-01-01T12:00:00.000Z", sourceRef: "ep_1" });
  assert.deepEqual(rows.map((r) => [r.family, r.valence, r.strength]), [["standing", "pressed", 0.7], ["safety_threat", "pressed", 0.5], ["mastery_itch", "satisfied", 0.4]]);
  assert.equal(rows[0].targetKind, "person");
  assert.equal(rows[1].triggerKind, "danger");
  assert.equal(feltLedgerRows(frame, { at: "2001-01-01T12:00:00.000Z", sourceRef: "ep_1", channel: "recalled" })[0].channel, "recalled");
  assert.throws(() => feltLedgerRows(frame, { at: "2001-01-01T12:00:00.000Z", sourceRef: "ep_1", channel: "imagined" }), /never imagined/u);
});

test("with plasticity 0 nothing develops, and the Body is felt exactly as inherited", () => {
  const ledger = Array.from({ length: 40 }, (_, i) => row(days("2010-01-01T12:00:00.000Z", i), "standing", 0.9));
  assert.deepEqual(developmentFrom({ ledger, at: "2011-01-01T12:00:00.000Z", birthDate: "2004-01-01", policy: DEFAULT_ORGANISM_POLICY }), {});
  const explorer = [{ family: "exploration", kind: "directional", orientation: "places", positions: { feltThreshold: 0, gain: 0, persistence: 0 } }];
  const feel = (development) => evaluateIntrinsicRegulation({ perceptFrame: { asOf: "2001-01-01T12:00:00.000Z", evidenceRefs: ["ep"], exploration: { novelty: 0.3 } },
    urgeProjection: explorer, organismPolicy: DEFAULT_ORGANISM_POLICY, development });
  assert.deepEqual(feel(null), feel({}));
  // A developed locus is felt sooner or later than the inherited one; the genome is untouched.
  assert.equal(feel(null).drives.find((d) => d.targetRef === "world:novelty").pressing, true);
  assert.equal(feel({ exploration: { gain: 0, feltThreshold: -0.5, persistence: -0.5 } }).drives.find((d) => d.targetRef === "world:novelty").pressing, false);
  // Sensitized, the same moment is felt more strongly.
  const hunger = (development) => feel(development).drives.find((d) => d.targetRef === "world:novelty").pressure;
  assert.ok(hunger({ exploration: { gain: 0.3, feltThreshold: 0.3, persistence: 0.3 } }) > hunger(null));
  assert.equal(explorer[0].positions.feltThreshold, 0);
});

test("strong moves sensitize, frequent mild ones dull, and both stay within the species bound", () => {
  const at = "2030-01-01T12:00:00.000Z", born = "1990-01-01";
  const strong = Array.from({ length: 30 }, (_, i) => row(days("2029-11-01T12:00:00.000Z", i), "standing", 0.9));
  const mild = Array.from({ length: 60 }, (_, i) => row(days("2029-11-01T12:00:00.000Z", i), "safety_threat", 0.25));
  const developed = developmentFrom({ ledger: [...strong, ...mild], at, birthDate: born, policy: plastic(1) });
  assert.ok(developed.standing.feltThreshold > 0 && developed.standing.persistence > 0, "strong pressure did not sensitize");
  assert.ok(developed.safety_threat.feltThreshold < 0, "mild pressure did not habituate");
  const flood = Array.from({ length: 2000 }, (_, i) => row(days("2029-01-01T12:00:00.000Z", i / 6), "standing", 1));
  const most = developmentFrom({ ledger: flood, at, birthDate: born, policy: plastic(1) }).standing.feltThreshold;
  assert.ok(most <= DEVELOPMENT_SPECIES.margin && most > 0.45, `a flood moved the locus by ${most}`);
  assert.ok(developmentFrom({ ledger: flood, at, birthDate: born, policy: plastic(0.2) }).standing.feltThreshold <= 0.2 * DEVELOPMENT_SPECIES.margin);
  // A joy that lit it up grows the appetite, as a hurt that cut deep makes the next cut deeper.
  const joys = Array.from({ length: 10 }, (_, i) => row(days("2029-12-01T12:00:00.000Z", i), "exploration", 0.9, { valence: "satisfied" }));
  const appetite = developmentFrom({ ledger: joys, at, birthDate: born, policy: plastic(1) }).exploration;
  assert.ok(appetite.gain > 0 && appetite.gain === appetite.feltThreshold && appetite.gain === appetite.persistence);
  // Mild joys do not dull it (reward adaptation is a later phase).
  assert.deepEqual(developmentFrom({ ledger: joys.map((r) => ({ ...r, strength: 0.25 })), at, birthDate: born, policy: plastic(1) }), {});
  // Moments after now and imagined ones do not develop the Body.
  assert.deepEqual(developmentFrom({ ledger: [row("2031-01-01T12:00:00.000Z", "trust", 0.9),
    row("2029-12-01T12:00:00.000Z", "trust", 0.9, { channel: "imagined" })], at, birthDate: born, policy: plastic(1) }), {});
});

test("what a child lives stays with it; the same moment lived as an adult fades within the year (sensitive periods)", () => {
  assert.equal(consolidatedShare(8), 1);
  assert.equal(consolidatedShare(30), DEVELOPMENT_SPECIES.adultShare);
  assert.ok(consolidatedShare(18) < 1 && consolidatedShare(18) > DEVELOPMENT_SPECIES.adultShare);
  const hard = (from) => Array.from({ length: 20 }, (_, i) => row(days(from, i * 3), "safety_threat", 0.95));
  const policy = plastic(1);
  const child = developmentFrom({ ledger: hard("2002-01-01T12:00:00.000Z"), at: "2003-01-01T12:00:00.000Z", birthDate: "1994-01-01", policy }).safety_threat.feltThreshold;
  const childLater = developmentFrom({ ledger: hard("2002-01-01T12:00:00.000Z"), at: "2022-01-01T12:00:00.000Z", birthDate: "1994-01-01", policy }).safety_threat.feltThreshold;
  const adult = developmentFrom({ ledger: hard("2002-01-01T12:00:00.000Z"), at: "2003-01-01T12:00:00.000Z", birthDate: "1972-01-01", policy }).safety_threat.feltThreshold;
  const adultLater = developmentFrom({ ledger: hard("2002-01-01T12:00:00.000Z"), at: "2022-01-01T12:00:00.000Z", birthDate: "1972-01-01", policy })?.safety_threat?.feltThreshold ?? 0;
  assert.ok(childLater > 0.5 * child, `twenty years on, a childhood kept ${childLater} of ${child}`);
  assert.ok(adult < child, "an adult was shaped as much as a child");
  assert.ok(adultLater < 0.3 * childLater, `twenty years on, the adult kept ${adultLater} against the child's ${childLater}`);
});

test("a betrayal teaches wariness; a stranger's ordinary guard does not, and what a moment only carried in is not kept again", () => {
  const drive = (extra) => ({ family: "trust", targetRef: "person:p1", pressure: 0.4, felt: true, ...extra });
  const at = "2026-12-24T18:00:00.000Z";
  const stranger = feltLedgerRows({ drives: [drive({ pressure: 0.25 })] }, { at, sourceRef: "s1" });
  assert.equal(stranger.length, 0, "guarded with someone new is the Body at rest");
  const hurt = feltLedgerRows({ drives: [drive({ hurt: 0.6 })] }, { at, sourceRef: "s2" });
  assert.equal(hurt.length, 1);
  assert.ok(hurt[0].strength > DEVELOPMENT_SPECIES.pivot, "on trust's own scale a betrayal sensitizes, never dulls");
  const fear = { family: "safety_threat", targetRef: "self:safety", pressure: 0.6, felt: true };
  const carried = feltLedgerRows({ drives: [fear] }, { at, sourceRef: "s3", before: { drives: [{ ...fear, pressure: 0.62 }] } });
  assert.equal(carried.length, 0, "a fear carried in from yesterday is not this moment's");
  const sharper = feltLedgerRows({ drives: [fear] }, { at, sourceRef: "s4", before: { drives: [{ ...fear, pressure: 0.3 }] } });
  assert.equal(sharper.length, 1, "a fear this moment sharpened is kept");
});
