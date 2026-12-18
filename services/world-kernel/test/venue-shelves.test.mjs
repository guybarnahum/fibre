import assert from "node:assert/strict";
import test from "node:test";
import { normalizeShelves, SHELF_PROFILES, shelvesOf } from "../src/venue-shelves.mjs";
import { holdsBooks } from "../src/scene-glance.mjs";

// What a venue keeps to read is a World fact on the place (Dec 17 audit C3),
// one of the Library's shelf profiles, never guessed from its affordances.
test("a venue's shelves are the Library's profiles, and what it keeps is its own fact", () => {
  assert.ok(SHELF_PROFILES.library.where && SHELF_PROFILES.cafe.where, "a shelf profile has no place to be met");
  assert.deepEqual(normalizeShelves(["cafe"]), ["cafe"]);
  for (const bad of [[], ["cafe", "cafe"], ["bookshop"], "cafe"]) assert.throws(() => normalizeShelves(bad), TypeError, JSON.stringify(bad));
  const venue = { ref: "venue_x" };
  // A café that also lists reading keeps its rack, not a library.
  assert.deepEqual(shelvesOf({ physicalVenue: venue, affordances: ["Coffee", "Reading"], discovery: { shelves: ["cafe"] } }), ["cafe"]);
  // A library whose affordances never say "Reading" still holds books by its fact.
  assert.equal(holdsBooks({ physicalVenue: venue, affordances: ["Reading halls"], discovery: { shelves: ["library"] } }), true);
  // A place that keeps nothing to read, by its fact, holds none whatever its affordances.
  assert.equal(holdsBooks({ physicalVenue: venue, affordances: ["Reading"], discovery: { shelves: [] } }), false);
  assert.equal(holdsBooks({ affordances: ["Reading"], discovery: { shelves: ["library"] } }), false, "a place with no physical venue held books");
});

test("a venue not yet carrying the fact keeps the old reading, logged so it can be retired", () => {
  const logged = [];
  const log = (line) => logged.push(JSON.parse(line));
  assert.deepEqual(shelvesOf({ physicalVenue: { ref: "venue_y" }, affordances: ["Coffee", "Reading"] }, { log }), ["library", "cafe"]);
  assert.deepEqual(shelvesOf({ physicalVenue: { ref: "venue_z" }, affordances: ["Reading"] }, { log }), ["library", "fiction"]);
  assert.deepEqual(shelvesOf({ physicalVenue: { ref: "venue_w" }, affordances: ["Coffee"] }, { log }), []);
  assert.deepEqual(logged.map((item) => [item.event, item.venueRef]), [["venue-shelves-fallback", "venue_y"], ["venue-shelves-fallback", "venue_z"]]);
});
