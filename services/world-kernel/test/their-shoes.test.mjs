import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { URGE_FAMILY_BY_NAME } from "#core/src/inherited-urges.mjs";
import { DEFAULT_ORGANISM_POLICY } from "#core/src/organism-policy.mjs";
import { evaluateIntrinsicRegulation } from "#core/src/intrinsic-regulation.mjs";
import { installedWorldStateStorage } from "./support/world-state-storage-fixture.mjs";
import { openWorldStore } from "../src/persistence.mjs";
import { openLivedExperienceStore } from "../src/lived-experience-store.mjs";
import { feltForOthers, feltSocialBody } from "../src/interoceptive-cognition.mjs";
import { othersInMind } from "../src/vicarious.mjs";
import { regardOfOther } from "../src/social-body.mjs";

// In their shoes (ADR-0043, row 1: books).
const AT = "2026-11-10T12:00:00.000Z";
const later = (hours, at = AT) => new Date(Date.parse(at) + hours * 3_600_000).toISOString();
const locus = (variantId) => {
  const family = URGE_FAMILY_BY_NAME.get(variantId.replace(/_\d+$/u, ""));
  const variant = family.variants.find((item) => item.variantId === variantId);
  return { family:family.family, kind:family.kind, orientation:variant.orientation, positions:variant.positions };
};
const feel = ({ others, genes = [], policy = DEFAULT_ORGANISM_POLICY, names = {} }) => {
  const frame = evaluateIntrinsicRegulation({ perceptFrame:{ asOf:AT, evidenceRefs:["sitting:test"], others },
    urgeProjection:genes.map(locus), organismPolicy:policy });
  return { ...frame, otherNames:names };
};
const other = (changes) => ({ otherRef:"story:w:jonathan", family:"safety_threat", size:-0.7, attitude:1,
  situation:"in_danger", open:true, evidenceRefs:["sitting:test"], ...changes });
const vicarious = (frame) => frame.drives.filter((item) => item.vicarious);

test("what happens to someone else is felt through the reader's own family and genes, damped, and signed by its attitude toward them", () => {
  const [liked] = vicarious(feel({ others:[other({})] }));
  assert.equal(liked.family, "safety_threat");
  assert.equal(liked.targetRef, "other:story:w:jonathan");
  assert.equal(liked.pressure, 0.35, "a liked one's danger was not felt at half its size");
  assert.ok(liked.progressError < 0 && liked.attained === false, "a liked one's danger was not felt as bad, or was felt as a need met");
  const [disliked] = vicarious(feel({ others:[other({ attitude:-1 })] }));
  assert.ok(disliked.progressError > 0, "the sign did not turn for someone disliked");
  assert.equal(vicarious(feel({ others:[other({ attitude:0 })] }))[0].pressure, 0, "someone it has no feeling for moved it");
  const near = vicarious(feel({ others:[other({ family:"mastery_itch", size:-0.5 })], genes:["mastery_itch_01"] }))[0];
  const far = vicarious(feel({ others:[other({ family:"mastery_itch", size:-0.5 })], genes:["mastery_itch_02"] }))[0];
  assert.notEqual(near.pressure, far.pressure, "two Bodies felt someone's failure alike: the genes did not speak");
  const off = feel({ others:[other({})], policy:{ ...DEFAULT_ORGANISM_POLICY,
    enabledFamilies:DEFAULT_ORGANISM_POLICY.enabledFamilies.filter((family) => family !== "safety_threat") } });
  assert.equal(vicarious(off).length, 0, "a family the species does not feel was felt for someone else");
  assert.throws(() => feel({ others:[other({ family:"closure" })] }), /not felt for others/);
});

test("the felt words name whom it feels for and how, the sign turning with attitude, two at most", () => {
  const names = { "other:story:w:jonathan":{ who:"Jonathan", title:"Ben-Hur" }, "other:story:w:messala":{ who:"Messala" },
    "other:story:w:esther":{ who:"Esther" } };
  const lines = (others) => feltForOthers(feel({ others, names }));
  assert.deepEqual(lines([other({})]), ['You are afraid for Jonathan in "Ben-Hur".']);
  assert.deepEqual(lines([other({ otherRef:"story:w:messala", attitude:-1, family:"standing", size:-0.8, situation:"humiliated_publicly", open:false })]),
    ["You are not sorry to see Messala brought low."]);
  assert.deepEqual(lines([other({ otherRef:"story:w:messala", attitude:-1, family:"mastery_itch", size:0.5, situation:"achieved", open:false })]),
    ["It galls you that Messala prospers."]);
  assert.deepEqual(lines([other({ otherRef:"story:w:esther", family:"attachment_proximity", size:-0.8, situation:"lost_someone", open:false })]),
    ["Your heart goes out to Esther."]);
  assert.equal(lines([other({}), other({ otherRef:"story:w:messala", attitude:-1 }), other({ otherRef:"story:w:esther" })]).length, 2);
  assert.ok(feltSocialBody(feel({ others:[other({})], names })).includes('You are afraid for Jonathan in "Ben-Hur".'),
    "what it feels for others is not among how its Body feels");
});

const seed = JSON.parse(readFileSync(new URL("../../../fixtures/threads/mina.thread.json", import.meta.url), "utf8"));
function storeWithReader() {
  const dir = mkdtempSync(join(tmpdir(), "fibre-their-shoes-"));
  const storage = installedWorldStateStorage(join(dir, "world.sqlite"));
  const world = openWorldStore(storage);
  const thread = structuredClone(seed);
  thread.threadId = "thr_reader"; thread.provenance.lastEventId = "evt_reader";
  world.seedThread(thread);
  const store = openLivedExperienceStore(storage);
  return { store, close:() => { store.close?.(); world.close?.(); rmSync(dir, { recursive:true, force:true }); } };
}
const sitting = (store, hours, people, workRef = "gutenberg:1") => store.recordStoryPeople({ threadId:"thr_reader", workRef,
  sittingId:`sit_${hours}_${workRef}`, at:later(hours), people:people.map(([who, happened, struck]) => ({ who, wants:"", fears:"", happened, struck })) });
const inMind = (store, hours, persistence = 0) => othersInMind({ experienceStore:store, threadId:"thr_reader", at:later(hours),
  attachmentLocus:{ persistence } });

test("someone met in the pages is known and warmed to as anyone is: knowing from each sitting they appear in, warmth from how they struck it", () => {
  const { store, close } = storeWithReader();
  try {
    sitting(store, 0, [["Jonathan", "nothing_much", "admire"], ["Messala", "nothing_much", "dislike"]]);
    sitting(store, 24, [["jonathan ", "credited", "admire"]]);
    const regard = (who, hours) => regardOfOther({ experienceStore:store, threadId:"thr_reader", other:{ kind:"story", workRef:"gutenberg:1", who }, at:later(hours) });
    assert.ok(regard("Jonathan", 25).warmth > regard("Jonathan", 1).warmth, "admiring someone again did not warm it further");
    assert.ok(regard("Jonathan", 25).knowing > regard("Jonathan", 1).knowing, "meeting someone again in the pages did not make them better known");
    assert.ok(regard("Messala", 25).warmth < 0, "someone disliked was not regarded coolly");
    assert.equal(regard("Esther", 25).knowing, 0, "someone never read of was known");
  } finally { close(); }
});

test("a liked one left in danger stays on its mind for a week, then eases, until a later sitting settles their fate", () => {
  const { store, close } = storeWithReader();
  try {
    for (const hours of [0, 24, 48]) sitting(store, hours, [["Jonathan", hours === 48 ? "in_danger" : "nothing_much", "admire"]]);
    const fate = (hours, persistence) => inMind(store, hours, persistence).find((item) => item.open)?.size ?? 0;
    assert.ok(fate(50) < -0.6, "someone liked, just left in danger, was not on its mind");
    assert.equal(fate(48 + 24 * 6), fate(50), "a fate left open eased within the first week");
    assert.ok(fate(48 + 24 * 40) > fate(48 + 24 * 6) / 2 && fate(48 + 24 * 40) < -0.01, "a fate left open was let go too soon, or not at all");
    assert.ok(fate(48 + 24 * 40) > fate(48 + 24 * 40, 0.8), "a Body that holds on long let go as soon as one that lets go");
    sitting(store, 72, [["Jonathan", "nothing_much", "admire"]]);
    assert.ok(fate(73) < 0, "reading of them again without news settled their fate");
    sitting(store, 96, [["Jonathan", "safe_again", "admire"]]);
    const settled = inMind(store, 97);
    assert.ok(!settled.some((item) => item.open), "reading them safe again left their fate open");
    assert.equal(settled[0].situation, "safe_again");
    assert.ok(settled[0].size > 0.5, "their safety was not felt fresh");
    assert.ok(inMind(store, 97 + 24).length === 0, "what happened a day ago was still felt as just now");
  } finally { close(); }
});

test("only what just happened is felt fresh, the strongest first, and no more than four at once", () => {
  const { store, close } = storeWithReader();
  try {
    sitting(store, 0, [["A", "nothing_much", "admire"], ["B", "achieved", "ordinary"], ["C", "lost_someone", "admire"]]);
    sitting(store, 1, [["D", "failed", "dislike"], ["E", "credited", "admire"], ["F", "left_out", "admire"]], "gutenberg:2");
    const felt = inMind(store, 2);
    assert.equal(felt.length, 4);
    assert.ok(!felt.some((item) => item.who === "A"), "nothing happening to someone was felt");
    const weights = felt.map((item) => Math.abs(item.size * item.attitude));
    assert.deepEqual(weights, [...weights].sort((a, b) => b - a), "the others in mind were not the strongest first");
    assert.ok(felt.some((item) => item.workRef === "gutenberg:2" && item.who === "D" && item.attitude < 0), "one disliked in another book was not in mind");
  } finally { close(); }
});
