import assert from "node:assert/strict";
import test from "node:test";
import { wearinessLevel } from "../src/engagement.mjs";
import { createRepeatedGroundNaming, repeatedGround } from "../src/repeated-ground.mjs";
import { decodeMeaning, unit } from "../src/meaning-vectors.mjs";
import { feltSocialBody } from "../src/interoceptive-cognition.mjs";

// Body-drives plan C1 and C5 (Guy, November 25): a feeling must point at
// something to move a Thread, and it must move to say anything.
const AT = "2026-11-25T18:00:00.000Z";
const hoursBefore = (hours) => new Date(Date.parse(AT) - hours * 3_600_000).toISOString();

test("a dull talk is felt once, by its freshest moment and how it ended, so weariness moves", () => {
  const talk = (hours, readings) => readings.map((reading, turn) =>
    ({ reading, sourceKind:"turn", sourceRef:`live:thr_a:${hoursBefore(hours)}:${turn}`, at:hoursBefore(hours) }));
  const store = (readings) => ({ listEngagementReadings:() => readings, listLearning:() => [] });
  const dull = wearinessLevel({ experienceStore:store(talk(1, Array(10).fill("nothing_new"))), threadId:"thr_a", at:AT }).level;
  assert.ok(dull > 0.2 && dull < 0.5, `one dull talk of ten turns ${dull}: it should weary, never fill`);
  const endedFresh = wearinessLevel({ experienceStore:store(talk(1, [...Array(9).fill("nothing_new"), "new"])),
    threadId:"thr_a", at:AT }).level;
  assert.ok(endedFresh < dull, "a talk that ended on something new wearied as much as a dull one");
  const day = talk(10, Array(8).fill("nothing_new")).concat(talk(6, Array(8).fill("nothing_new")), talk(2, Array(8).fill("nothing_new")));
  const evening = wearinessLevel({ experienceStore:store(day), threadId:"thr_a", at:AT }).level;
  assert.ok(evening < 0.9, `three dull talks pinned weariness at ${evening}`);
});

// Three exchanges on one ground, one elsewhere.
const ground = unit([1, 0.2, 0, 0]), near = unit([1, 0.3, 0.1, 0]), close = unit([0.9, 0.1, 0.2, 0]), other = unit([0, 0, 1, 0.3]);
const exchanges = [["x1", near, "Where does the text itself say it was providence?"], ["x2", ground, "Sequence alone does not prove a cause."],
  ["x3", close, "We should mark where the narrator adds the cause."], ["x4", other, "The market was busy this morning."]];
function world(named = null) {
  let kept = named;
  return {
    listRecentExchangeTexts:() => exchanges.map(([ref, , text], i) => ({ ref, text, at:hoursBefore(i + 1) })),
    exchangeMeanings:(refs) => new Map(exchanges.filter(([ref]) => refs.includes(ref)).map(([ref, vector]) => [ref, { vector }])),
    getRepeatedGround:() => kept,
    recordRepeatedGround:({ at, centreRef, vector, name }) => { kept = { at, centreRef, vector:decodeMeaning(vector), name }; },
  };
}

test("World finds the ground a Thread keeps coming back to, and the Thread names it in its own words, once", async () => {
  const store = world();
  const found = repeatedGround({ experienceStore:store, threadId:"thr_a", at:AT });
  assert.equal(found.texts.length, 3, "the cluster was not the three exchanges on one ground");
  assert.ok(!found.texts.some((text) => text.includes("market")), "an exchange elsewhere was counted as the same ground");
  const asked = [];
  const modelAdapter = { async invoke(request) { asked.push(request.input); return { output:{ ground:"weighing what texts really support" } }; } };
  const naming = createRepeatedGroundNaming({ experienceStore:store, modelAdapter });
  assert.equal((await naming.refresh({ threadId:"thr_a", at:AT })).name, "weighing what texts really support");
  assert.deepEqual(asked[0], { ownWords:found.texts }, "the Thread named it from anything but its own words");
  await naming.refresh({ threadId:"thr_a", at:hoursBefore(-1) });
  assert.equal(asked.length, 1, "an unchanged ground was named again");
});

test("having had enough says of what, once the Thread has named it", () => {
  const frame = { drives:[{ family:"exploration", targetRef:"self:weariness", pressure:0.6, felt:true, inheritedDirection:"ideas" }] };
  assert.deepEqual(feltSocialBody({ ...frame, repeatedGround:"weighing what texts really support" }),
    ["You have had enough of weighing what texts really support for now; something new to think about would be welcome."]);
  assert.deepEqual(feltSocialBody(frame), ["You have had enough of this for now; something new to think about would be welcome."]);
});

test("fullness reaches the things in front of it: each book on offer, the book in its hands, and talk on that ground", async () => {
  const { booksFelt } = await import("../src/world-arrival-perception.mjs");
  const { feltInReading } = await import("../src/interoceptive-cognition.mjs");
  const { createExchangeMeaning } = await import("../src/exchange-meaning.mjs");
  const store = world({ at:hoursBefore(1), centreRef:"x2", vector:ground, name:"weighing what texts really support" });
  const weary = { repeatedGround:"weighing what texts really support",
    drives:[{ family:"exploration", targetRef:"self:weariness", pressure:0.6, felt:true, inheritedDirection:"ideas" }] };
  const texts = { "Josephus": near, "Robinson Crusoe": close, "A Book of Birds": other };
  const meaning = { measure:async (items) => new Map(items.map((item) => [item.ref, texts[item.text.split(" by ")[0]]])) };
  const items = Object.keys(texts).map((title, i) => ({ kind:"book", ref:`h${i}`, title, by:"someone", about:[] }));
  const felt = await booksFelt({ frame:weary, items, threadId:"thr_a", at:AT, experienceStore:store, meaning });
  assert.match(felt.get("h0"), /^More of weighing what texts really support/u, "the book nearest that ground was not felt as more of it");
  assert.match(felt.get("h2"), /^Something other than weighing/u, "a book on other ground was not felt as other");
  const farTexts = { "A Book of Birds": other, "Cooking at Home": unit([0, 0.1, 1, 0.2]) };
  const farMeaning = { measure:async (list) => new Map(list.map((item) => [item.ref, farTexts[item.text.split(" by ")[0]]])) };
  const farItems = Object.keys(farTexts).map((title, i) => ({ kind:"book", ref:`f${i}`, title, by:"someone", about:[] }));
  const far = await booksFelt({ frame:weary, items:farItems, threadId:"thr_a", at:AT, experienceStore:store, meaning:farMeaning });
  assert.ok(![...far.values()].some((line) => line.startsWith("More of")), "a table of books all far from that ground was split into more and other");
  const rested = { ...weary, drives:[] };
  assert.equal((await booksFelt({ frame:rested, items, threadId:"thr_a", at:AT, experienceStore:store, meaning })).size, 0,
    "books were felt as too much of something with no weariness felt");
  assert.match(feltInReading(weary), /fill of weighing what texts really support/u, "the book in its hands did not carry the fullness");

  const embedder = { async embed(texts) { return { modelId:"test", vectors:texts.map((text) => text.includes("market") ? other : near) }; } };
  const meanings = new Map();
  const talkStore = { ...store, exchangeMeanings:(refs) => new Map(refs.filter((ref) => meanings.has(ref)).map((ref) => [ref, meanings.get(ref)])),
    recordExchangeMeanings:(items) => items.forEach((item) => meanings.set(item.ref, { vector:decodeMeaning(item.vector) })) };
  const talk = createExchangeMeaning({ embedder, experienceStore:talkStore });
  const said = await talk.conversationGround({ threadId:"thr_a", at:AT, utterances:["Where does the text say it?"],
    earlier:[{ ref:"x9", at:hoursBefore(3), text:"An earlier talk about texts." }],
    ground:{ name:"weighing what texts really support", vector:ground } });
  assert.match(said, /This talk keeps coming back to weighing what texts really support\./u, "talk on that ground did not say so");
});

test("the day's plan feels its places: where it has been again and again, and where it has not, only when it has had enough", async () => {
  const { feltOnPlaces } = await import("../src/interoceptive-cognition.mjs");
  const weary = { drives:[{ family:"exploration", targetRef:"self:weariness", pressure:0.5, felt:true, inheritedDirection:"places" }] };
  const visits = new Map([["wpl_library", 5], ["wpl_park", 1]]);
  const felt = feltOnPlaces(weary, { places:["wpl_library", "wpl_park", "wpl_market"], visits });
  assert.equal(felt.get("wpl_library"), "You have been here again and again lately.");
  assert.equal(felt.get("wpl_market"), "Somewhere you have not been lately.");
  assert.equal(felt.has("wpl_park"), false, "a place visited once was felt as either");
  assert.equal(feltOnPlaces({ drives:[] }, { places:["wpl_library"], visits }).size, 0, "places were felt with no weariness");
});

test("a name is forgotten at the next reflection once the Thread no longer keeps coming back to it (reviews, Nov 25 and 26)", async () => {
  const { namedGround } = await import("../src/repeated-ground.mjs");
  const named = { at:hoursBefore(2), centreRef:"x2", vector:ground, name:"talk of rents and prices" };
  const scattered = [unit([0, 1, 0, 0]), unit([0, 0, 1, 0]), unit([0, 0, 0, 1]), unit([1, 0, 0, 0])];
  let kept = named;
  const movedOn = { ...world(named), getRepeatedGround:() => kept, forgetRepeatedGround:() => { kept = null; },
    exchangeMeanings:(refs) => new Map(refs.map((ref, i) => [ref, { vector:scattered[i % 4] }])) };
  assert.equal(namedGround({ experienceStore:movedOn, threadId:"thr_a", at:AT })?.name, "talk of rents and prices");
  const modelAdapter = { async invoke() { throw new Error("nothing to name"); } };
  await createRepeatedGroundNaming({ experienceStore:movedOn, modelAdapter }).refresh({ threadId:"thr_a", at:AT });
  assert.equal(namedGround({ experienceStore:movedOn, threadId:"thr_a", at:AT }), null,
    "a Thread that moved on was still told it had had enough of its old ground");
});
