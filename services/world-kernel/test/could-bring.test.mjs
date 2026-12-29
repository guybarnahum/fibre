import assert from "node:assert/strict";
import test from "node:test";
import { COULD_BRING_FLAVOUR, couldBringAt, doingKey } from "../src/could-bring.mjs";
import { feltOnPlaces } from "../src/interoceptive-cognition.mjs";

// What a place could bring that would be new (E4): a known place can still
// bring people not met, books not read, something on, a thing never done.
const cafe = {
  ref: "wpl_cafe", physicalVenue: { ref: "venue_cafe" }, discovery: { shelves: ["cafe"] },
  affordances: ["drink coffee", "play chess"], timeZone: "Africa/Addis_Ababa",
};
const store = ({ met = null, done = null } = {}) => ({
  hereOf: (threadId, ref) => (ref === "wpl_cafe" ? { kind: "public", hereRef: "venue_cafe", place: cafe } : { kind: "private", hereRef: ref }),
  listWorldPeopleAtHere: () => [{ personId: "p1", visibility: "public" }, { personId: "p2", visibility: "public" }],
  ...(met === null ? {} : { metPeopleKeys: () => new Set(met) }),
  ...(done === null ? {} : { doneDoingKeys: () => new Set(done) }),
});
const at = "2026-12-24T07:00:00.000Z";

test("a known café can still bring people not yet met, unread books and things never done; home brings nothing new", () => {
  const brings = couldBringAt({ threadId: "thr_x", livedNowStore: store({ met: ["world_person:p1"], done: [doingKey("drink coffee")] }),
    placeRefs: ["wpl_cafe", "place.home"], startAt: at });
  assert.deepEqual([...brings.get("wpl_cafe")], ["people_not_met", "books_not_read", "not_done"]);
  assert.equal(brings.has("place.home"), false);
  const allMet = couldBringAt({ threadId: "thr_x", livedNowStore: store({ met: ["world_person:p1", "world_person:p2"],
    done: [doingKey("drink coffee"), doingKey("play chess")] }), placeRefs: ["wpl_cafe"], startAt: at });
  assert.deepEqual([...allMet.get("wpl_cafe")], ["books_not_read"]);
  const unknowable = couldBringAt({ threadId: "thr_x", livedNowStore: store(), placeRefs: ["wpl_cafe"], startAt: at,
    neverBeen: () => true });
  assert.deepEqual([...unknowable.get("wpl_cafe")], ["never_been", "books_not_read"],
    "whom it met and what it did are offered only where the World can tell");
  let seenCache = null;
  const readCache = { placePeople: new Map() };
  couldBringAt({
    threadId: "thr_x",
    livedNowStore: {
      ...store({ met: [] }),
      listWorldPeopleAtHere: ({ cache }) => { seenCache = cache; return [{ personId: "p1", visibility: "public" }]; },
    },
    placeRefs: ["wpl_cafe"],
    startAt: at,
    readCache,
  });
  assert.equal(seenCache, readCache, "couldBringAt forwards readCache.placePeople into listWorldPeopleAtHere");
});

test("the hunger is felt only on places that could answer it, in the Body's own flavour", () => {
  const hungry = (direction) => ({ drives: [{ family: "exploration", targetRef: "world:novelty", pressure: 0.4, felt: true,
    inheritedDirection: direction }] });
  const couldBring = new Map([["wpl_cafe", ["people_not_met", "books_not_read"]], ["wpl_new", ["never_been"]]]);
  const places = ["wpl_cafe", "wpl_new"];
  const forFaces = feltOnPlaces(hungry("people"), { places, couldBring });
  assert.match(forFaces.get("wpl_cafe"), /people there you have not met.*hungry for/u);
  assert.doesNotMatch(forFaces.get("wpl_cafe"), /books/u);
  assert.equal(forFaces.has("wpl_new"), false, "a never-been place is not what a Body hungry for faces wants");
  const forScene = feltOnPlaces(hungry("places"), { places, couldBring });
  assert.equal(forScene.has("wpl_cafe"), false);
  assert.match(forScene.get("wpl_new"), /never been/u);
  assert.equal(feltOnPlaces(hungry(undefined), { places, couldBring }).size, 2, "hungry for anything, all of it is felt");
  const sated = { drives: [{ family: "exploration", targetRef: "world:novelty", pressure: 0, attained: true, felt: true }] };
  assert.equal(feltOnPlaces(sated, { places, couldBring }).size, 0);
  assert.deepEqual(new Set(Object.values(COULD_BRING_FLAVOUR)), new Set(["places", "people", "ideas", "making"]));
});
