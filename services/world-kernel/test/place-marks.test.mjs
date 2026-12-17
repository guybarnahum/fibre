import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";

import { installedWorldStateStorage } from "./support/world-state-storage-fixture.mjs";
import { openLivedExperienceStore } from "../src/lived-experience-store.mjs";
import { markAge, markFrom, marksStanding, scheduleNow, sinceLastHere } from "../src/place-marks.mjs";

// The unobserved World (ADR-0051): nothing is simulated while no one is
// there; a place keeps the marks happenings left, and on arrival it is caught
// up at $0 from its own schedule and the marks still standing.
const ADDIS = "Africa/Addis_Ababa";
const UNITY = { openingHours: [{ days: [0, 2, 3, 4, 5, 6], from: "09:00", to: "16:00" }],
  programs: [{ what: "guided tours", days: [0, 2, 3, 4, 5, 6], from: "09:00", to: "16:00" }] };
const FENDIKA = { openingHours: [{ days: [0, 1, 2, 3, 4, 5, 6], from: "19:00", to: "03:00" }],
  programs: [{ what: "azmari singers", days: [0, 1, 2, 3, 4, 5, 6], from: "21:00", to: "03:00" }] };
const mark = (markId, leftAt, lasts) => ({ markId, mark: markId, leftAt, lasts });

test("a mark stands as long as it lasts, then is gone, newest first and bounded", () => {
  const at = "2026-12-18T12:00:00.000Z";
  const marks = [mark("puddles", "2026-12-18T08:00:00.000Z", "hours"), mark("old puddles", "2026-12-18T05:00:00.000Z", "hours"),
    mark("branch down", "2026-12-16T12:00:00.000Z", "days"), mark("poster", "2026-12-01T12:00:00.000Z", "weeks"),
    mark("future", "2026-12-18T13:00:00.000Z", "weeks")];
  assert.deepEqual(marksStanding(marks, at).map((m) => m.markId), ["puddles", "branch down", "poster"]);
  assert.equal(marksStanding(Array.from({ length: 9 }, (_, i) => mark(`m${i}`, at, "days")), at).length, 6);
  assert.equal(markAge("2026-12-18T08:00:00.000Z", at), "about 4 hours ago");
  assert.equal(markAge("2026-12-16T12:00:00.000Z", at), "about 2 days ago");
  assert.deepEqual(markFrom({ leavesMark: " a branch across the path ", markLasts: "days" }), { text: "a branch across the path", lasts: "days" });
  assert.equal(markFrom({ leavesMark: null, markLasts: null }), null);
  assert.equal(markFrom({ leavesMark: "something", markLasts: "forever" }), null);
});

test("a place's own schedule says what is on now and what has just ended, in its own clock", () => {
  // Monday 11:00 in Addis: Unity Park is closed and its tours are not on.
  assert.deepEqual(scheduleNow(UNITY, "2026-12-21T08:00:00.000Z", ADDIS), { openNow: false });
  // Tuesday 11:00: open, tours on.
  assert.deepEqual(scheduleNow(UNITY, "2026-12-22T08:00:00.000Z", ADDIS), { openNow: true, onNow: ["guided tours"] });
  // Friday 23:00 at Fendika: the azmari night is on.
  assert.deepEqual(scheduleNow(FENDIKA, "2026-12-18T20:00:00.000Z", ADDIS), { openNow: true, onNow: ["azmari singers"] });
  // Saturday 09:00: closed, and last night's azmari ended about 6 hours ago.
  assert.deepEqual(scheduleNow(FENDIKA, "2026-12-19T06:00:00.000Z", ADDIS),
    { openNow: false, justEnded: [{ what: "azmari singers", ended: "about 6 hours ago" }] });
  assert.equal(scheduleNow(null, "2026-12-19T06:00:00.000Z", ADDIS), null);
  assert.equal(scheduleNow({}, "2026-12-19T06:00:00.000Z", ADDIS), null);
});

test("marks are kept with the place, append-only, and read with when anyone was last there", () => {
  const directory = mkdtempSync(join(tmpdir(), "fibre-place-marks-"));
  try {
    const path = join(directory, "world.sqlite");
    const store = openLivedExperienceStore(installedWorldStateStorage(path));
    const at = "2026-12-18T12:00:00.000Z";
    assert.equal(store.placeLastSeenAt("venue_forest", { before: at }), null);
    assert.deepEqual(sinceLastHere({ lastSeenAt: null, marks: [], at }), { lastSeen: "no one has been seen here before", marks: [] });
    const left = store.recordPlaceMark({ placeRef: "venue_forest", mark: "a eucalyptus branch across the lower path",
      lasts: "days", leftAt: "2026-12-16T12:00:00.000Z", sourceRef: "enc_wind" });
    assert.deepEqual(store.recordPlaceMark({ placeRef: "venue_forest", mark: "a eucalyptus branch across the lower path",
      lasts: "days", leftAt: "2026-12-16T12:00:00.000Z", sourceRef: "enc_wind" }), left, "one mark was kept twice");
    store.recordPlaceMark({ placeRef: "venue_forest", mark: "puddles", lasts: "hours", leftAt: "2026-12-10T12:00:00.000Z", sourceRef: "enc_rain" });
    store.recordPlaceMark({ placeRef: "venue_cafe", mark: "a new poster", lasts: "weeks", leftAt: "2026-12-17T12:00:00.000Z", sourceRef: "enc_poster" });
    // Someone walked there two days ago (the World's last occasion at the place).
    const seen = new DatabaseSync(path);
    seen.exec("PRAGMA foreign_keys=OFF");
    seen.prepare("INSERT INTO world_ambience_records(thread_id,at,place_ref,situation_id,ambience_json) VALUES (?,?,?,?,?)")
      .run("thr_walker", "2026-12-16T12:00:00.000Z", "venue_forest", "sit_walk", "{}");
    seen.close();
    const caughtUp = sinceLastHere({ lastSeenAt: store.placeLastSeenAt("venue_forest", { before: at }),
      marks: store.listPlaceMarks("venue_forest", { at }), at });
    assert.deepEqual(caughtUp, { lastSeen: "about 2 days ago", marks: [{ mark: "a eucalyptus branch across the lower path", left: "about 2 days ago" }] },
      "the forest was not found as it was left, or an old faded mark or another place's mark came with it");
    assert.throws(() => store.recordPlaceMark({ placeRef: "venue_forest", mark: "x", lasts: "forever", leftAt: at, sourceRef: "s" }), TypeError);
    store.close();
    const raw = new DatabaseSync(path);
    assert.throws(() => raw.exec("UPDATE world_place_marks SET mark='changed'"), /append-only/);
    assert.throws(() => raw.exec("DELETE FROM world_place_marks"), /append-only/);
    raw.close();
  } finally { rmSync(directory, { recursive: true, force: true }); }
});
