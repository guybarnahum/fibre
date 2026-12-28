import assert from "node:assert/strict";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import { probeWorldPeople } from "./world-people-probe.mjs";

test("a run is read back for the people around a Thread and its news: World people in occasions, repeats, felt regard, home time, news kinds, leaks", () => {
  const db = new DatabaseSync(":memory:");
  db.exec(`CREATE TABLE encounter_story_records(encounter_id TEXT, occurred_at TEXT, story_json TEXT);
    CREATE TABLE thread_encounter_story_timeline(thread_id TEXT, encounter_ref TEXT, occurred_at TEXT);
    CREATE TABLE thread_happenings(thread_id TEXT, reading TEXT, at TEXT, party TEXT, happened TEXT, by_ref TEXT);
    CREATE TABLE thread_heard_news(thread_id TEXT, heard_at TEXT, scope TEXT, is_real INTEGER, attribution TEXT);`);
  const story = (id, at, beats) => {
    db.prepare("INSERT INTO encounter_story_records VALUES (?,?,?)").run(id, at, JSON.stringify({ beats }));
    db.prepare("INSERT INTO thread_encounter_story_timeline VALUES ('thr_a',?,?)").run(id, at);
  };
  story("e1", "2026-12-22T09:00:00Z", [{ kind: "occurrence", actorThreadId: null, text: "The woman at the counter laughs.", featuring: ["world_person:person_pl_a"] }]);
  story("e2", "2026-12-23T09:00:00Z", [{ kind: "occurrence", actorThreadId: null, text: "person_pl_a waves.", featuring: ["world_person:person_pl_a"] }]);
  story("e3", "2026-12-23T22:00:00Z", [{ kind: "stretch", actorThreadId: "thr_a", text: "Home.", featuring: ["world_person:person_hh_m"] }]);
  db.prepare("INSERT INTO thread_happenings VALUES ('thr_a','regard','2026-12-23T09:00:00Z','world_person:person_pl_a','overlooked','world_person:person_pl_a')").run();
  db.prepare("INSERT INTO thread_heard_news VALUES ('thr_a','2026-12-23T10:00:00Z','world',1,'Global Voices')").run();
  const { perThread, regard, heard } = probeWorldPeople(db, { since: "2026-12-22" });
  const t = perThread.get("thr_a");
  assert.deepEqual([t.occasions, t.featured, t.byDay.get("world_person:person_pl_a").size, t.stretchesWithHousehold, t.leaks], [2, 2, 2, 1, 1]);
  assert.equal(regard.length, 1);
  assert.equal(heard[0].scope, "world");
});
