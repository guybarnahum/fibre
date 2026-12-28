import assert from "node:assert/strict";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import { cohortCountryCodesFromWorld } from "./load-wider-world-news.mjs";

test("a cohort's countries are the cities its Threads know, resolved through Fibre's locality data", () => {
  const db = new DatabaseSync(":memory:");
  db.exec(`CREATE TABLE world_places(place_ref TEXT PRIMARY KEY, record_json TEXT, record_digest TEXT);
    CREATE TABLE thread_known_places(thread_id TEXT, place_ref TEXT);
    CREATE TABLE world_public_places(place_ref TEXT, country_code TEXT);`);
  const city = (ref, locality, country) => db.prepare("INSERT INTO world_places VALUES (?,?,?)")
    .run(ref, JSON.stringify({ placeKind: "city", locality, country }), "sha256:x");
  city("wpl_addis", "Addis Ababa", "Ethiopia");
  city("wpl_tbilisi", "Tbilisi", "Georgia");
  db.prepare("INSERT INTO thread_known_places VALUES ('thr_a','wpl_addis'),('thr_b','wpl_tbilisi')").run();
  db.prepare("INSERT INTO world_public_places VALUES ('venue_x','CN')").run();
  assert.deepEqual(cohortCountryCodesFromWorld(db, { threadIds: ["thr_a"] }), ["ET"]);
  assert.deepEqual(cohortCountryCodesFromWorld(db), ["ET", "GE"]);
});
