import assert from "node:assert/strict";
import test from "node:test";
import { admitPlacesNamed } from "../src/places-named.mjs";

const AT = "2026-12-31T12:00:00.000Z";
const place = (ref, displayName) => ({ ref, displayName });
const world = () => {
  const known = { thr_teller:[place("wpl_cafe", "the corner cafe"), place("wpl_hall", "the music hall")], thr_listener:[place("wpl_cafe", "the corner cafe")] };
  const learned = [];
  return { learned, livedNowStore:{
    listKnownPublicPlaces:(threadId) => known[threadId] ?? [],
    getPublicPlace:(ref) => ({ ref, physicalVenue:{ ref } }),
    getCurrentSituation:() => null,
    learnPublicPlace:(threadId, placeRef, provenance) => { learned.push({ threadId, placeRef, ...provenance }); return true; },
  } };
};
const story = (beats) => ({ encounterId:"enc_talk", story:{ beats } });
const said = (actorThreadId, text) => ({ kind:"utterance", actorThreadId, text });

test("a place a friend named in its own words, and the listener did not know, is learned from them", async () => {
  const { learned, livedNowStore } = world();
  const calls = [];
  const modelAdapter = { async invoke(request) {
    calls.push(request.input);
    return { output:{ named:request.input.places.filter((item) => item.name === "the music hall").map((item) => item.key) } };
  } };
  const out = await admitPlacesNamed({ encounterStory:story([said("thr_teller", "There is music at the hall on Friday."),
    said("thr_listener", "I have never been.")]), threads:[{ threadId:"thr_teller" }, { threadId:"thr_listener" }],
    livedNowStore, modelAdapter, at:AT });
  assert.equal(calls.length, 1, "the listener, who knows nothing the teller does not, was asked too");
  assert.deepEqual(calls[0].spoken, ["There is music at the hall on Friday."], "words not its own reached its understanding");
  assert.deepEqual(calls[0].places.map((item) => item.name), ["the music hall"], "a place the listener knew was offered");
  assert.ok(calls[0].places.every((item) => !String(item.key).startsWith("wpl_")), "World refs reached cognition");
  assert.deepEqual(learned, [{ threadId:"thr_listener", placeRef:"wpl_hall", learnedFromThreadId:"thr_teller", sourceRef:"enc_talk", learnedAt:AT }]);
  assert.deepEqual(out, [{ listenerThreadId:"thr_listener", placeRef:"wpl_hall" }]);
});

test("no words, or nothing to teach, costs no call", async () => {
  const { livedNowStore } = world();
  let calls = 0;
  const modelAdapter = { async invoke() { calls += 1; return { output:{ named:[] } }; } };
  await admitPlacesNamed({ encounterStory:story([said("thr_listener", "Hello.")]),
    threads:[{ threadId:"thr_teller" }, { threadId:"thr_listener" }], livedNowStore, modelAdapter, at:AT });
  assert.equal(calls, 0);
});
