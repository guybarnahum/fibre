import assert from "node:assert/strict";
import test from "node:test";
import { favouritesOf, liveTurn } from "./world-social-friction.mjs";

const capture = (text, body = []) => ({ capture: JSON.stringify({ input: { thread: { threadId: "thr_a" },
  currentSituation: { since: "2026-12-01T08:00:00.000Z" },
  liveInteraction: { body, opportunity: { sourceActorId: "thr_b", heardText: "The map is wrong." } } }, output: { text } }) });

// G4.1 reads each live turn as the Thread took it: what it did, toward whom,
// and how tired of talk its Body felt when it did.
test("a live turn is read as the Thread took it: speaking or silent, and how tired", () => {
  const spoke = liveTurn(capture("some_new held_ground SAY: No, the river is east of it.", ["Talking is tiring you; it takes effort now."]));
  assert.deepEqual([spoke.spoke, spoke.said, spoke.tired, spoke.otherId, spoke.before],
    [true, "No, the river is east of it.", 2, "thr_b", "The map is wrong."], "a spoken turn was misread");
  const silent = liveTurn(capture("nothing_new ordinary SILENT", ["You have had enough of this for now; someone new would be welcome."]));
  assert.deepEqual([silent.spoke, silent.tired], [false, 0], "a silent turn, or wanting something new, was read as speech or as tired of talk");
});

// Favourites: twice as often toward the most-sought person as toward the
// rest; too few approaches to tell are left out.
test("favourites are a Thread seeking one person at least twice as often as the rest", () => {
  const sought = new Map([["thr_a", new Map([["thr_b", 4], ["thr_c", 1], ["thr_d", 1]])],
    ["thr_e", new Map([["thr_b", 2], ["thr_c", 2]])], ["thr_f", new Map([["thr_b", 1]])]]);
  const { rows, share } = favouritesOf(sought);
  assert.deepEqual(rows.map((row) => row.threadId), ["thr_a", "thr_e"], "a Thread with too few approaches was judged");
  assert.equal(share, 0.5, "only the Thread with a favourite should count");
});
