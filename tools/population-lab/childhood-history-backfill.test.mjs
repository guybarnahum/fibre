import assert from "node:assert/strict";
import test from "node:test";
import { withChildhoodHistory } from "./childhood-history-backfill.mjs";

test("a lab drawn before members carried their childhood record gains it, replayed from its own episodes", () => {
  const candidate = { reGenesisAt: "2026-12-22T00:00:00.000Z", civil: { birthDate: "2000-01-10" },
    household: { members: [{ name: "Almaz Bekele", birthYear: 1975, livedWithChild: true }, { name: "Dawit Haile", birthYear: 1950, livedWithChild: false }] },
    episodes: [{ episodeId: "ep_2", at: "2009-01-01T12:00:00Z", people: ["Dawit Haile"], happenings: [] },
      { episodeId: "ep_1", at: "2006-01-01T12:00:00Z", people: ["Almaz Bekele"], happenings: [{ happened: "credited", to: "self", by: "Almaz Bekele" }] }] };
  const done = withChildhoodHistory(candidate);
  const [mother, grandfather] = done.household.members;
  assert.equal(mother.childhoodHistory.stays.length, 1);
  assert.deepEqual(mother.childhoodHistory.regard.map((r) => r.act), ["credited"]);
  assert.deepEqual(grandfather.childhoodHistory.stays, []);
  assert.deepEqual(grandfather.childhoodHistory.met.map((m) => m.at), ["2009-01-01T12:00:00Z"]);
  assert.equal(withChildhoodHistory(done), done, "a member that has its record is left alone");
  const older = { ...done, household: { members: done.household.members.map((m) => ({ ...m, childhoodHistory: { ...m.childhoodHistory, felt: undefined } })) } };
  assert.ok(withChildhoodHistory(older).household.members.every((m) => Array.isArray(m.childhoodHistory.felt)), "a record from before felt is replayed again");
});
