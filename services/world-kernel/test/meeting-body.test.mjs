import assert from "node:assert/strict";
import test from "node:test";

import { URGE_FAMILY_BY_NAME } from "#core/src/inherited-urges.mjs";
import { DEFAULT_ORGANISM_POLICY } from "#core/src/organism-policy.mjs";
import { configureWorldOrganismPolicy, livedRegulationForLivedHistory } from "../src/lived-now-regulation.mjs";
import { feltForOthers, feltSocialBody, feltTowardPeople } from "../src/interoceptive-cognition.mjs";
import { meetingPercept } from "../src/meeting-body.mjs";

// ADR-0052 P5a: what a meeting with a visitor did, as the Thread read it,
// felt on its next turn through the one Body path: pushing by its own
// provocation genes, guilt as a tug of remorse, the visitor's lot and the
// lot of those they spoke of in their shoes.
const SELF = "thr_meeting_body_self";
const VISITOR = "human:person_meetbody01";
const row = (minute, subject, happened, by, extra = {}) => ({ happeningId:`h_${minute}_${happened}`, party:"person_meetbody01",
  channel:subject.startsWith("figure:") ? "told_about" : "met", at:`2026-12-19T19:${String(minute).padStart(2, "0")}:00.000Z`,
  subject, subjectName:null, happened, by, via:null, account:"It happened.", sourceRef:"visit_turn_1", ...extra });
const store = (rows) => ({
  listLiveHappenings:(threadId, party, { since, before }) => rows.filter((r) => r.at >= since && r.at < before),
  storyPeopleRead:() => [], heardEncounters:() => [],
  // As the store does: a reading is of a work.
  getThreadReading:(threadId, workRef) => { if (!workRef) throw new TypeError("reading work is required"); return null; },
  listSocialInteractions:() => [], listAcceptedHumanMeetings:() => [], listReciprocalConversations:() => [],
  listSocialExposures:() => [], listEngagementReadings:() => [], listAmbience:() => [],
});
const gene = (family, orientation) => ({ family, kind:URGE_FAMILY_BY_NAME.get(family).kind, orientation,
  positions:URGE_FAMILY_BY_NAME.get(family).variants.find((v) => v.orientation === orientation).positions });
const thread = (orientation) => ({ threadId:SELF, genome:{ runtimeBaselines:{}, urgeProjection:[gene("provocation", orientation)] } });
const body = (rows, orientation = "confront") => livedRegulationForLivedHistory({ thread:thread(orientation),
  livedNowStore:{ getPreviousSituation:() => null }, experienceStore:store(rows),
  currentSituation:{ threadId:SELF, situationId:"sit_now", establishedAt:"2026-12-19T19:00:00.000Z" }, asOf:"2026-12-19T19:10:00.000Z" });
const P5A = { ...DEFAULT_ORGANISM_POLICY, enabledFamilies:[...DEFAULT_ORGANISM_POLICY.enabledFamilies, "provocation", "remorse"], theirShoesAttitude:true };
const withP5a = (run) => { configureWorldOrganismPolicy(P5A); try { return run(); } finally { configureWorldOrganismPolicy(DEFAULT_ORGANISM_POLICY); } };

test("pushes by one person build over a visit and fade; guilt tugs at remorse", () => {
  const pushed = [row(1, "self", "pressed_after_no", VISITOR), row(4, "self", "guilted", VISITOR), row(7, "self", "pressed_after_no", VISITOR)];
  const now = meetingPercept({ experienceStore:store(pushed), threadId:SELF, at:"2026-12-19T19:10:00.000Z" });
  assert.equal(now.provocation.length, 1);
  assert.equal(now.provocation[0].personRef, VISITOR);
  assert.equal(now.provocation[0].kind, "pressed_after_no");
  assert.ok(now.provocation[0].intensity > 0.5 && now.provocation[0].intensity <= 1);
  assert.deepEqual(now.urgeTriggers.map((t) => [t.family, t.kind, t.personRef]), [["remorse", "guilted", VISITOR]]);
  const once = meetingPercept({ experienceStore:store(pushed.slice(0, 1)), threadId:SELF, at:"2026-12-19T19:10:00.000Z" });
  assert.ok(once.provocation[0].intensity < now.provocation[0].intensity, "pushes did not build");
  const later = meetingPercept({ experienceStore:store(pushed), threadId:SELF, at:"2026-12-19T22:10:00.000Z" });
  assert.ok(later.provocation[0].intensity < now.provocation[0].intensity / 4, "pushing did not fade");
  const persistent = meetingPercept({ experienceStore:store(pushed), threadId:SELF, at:"2026-12-19T22:10:00.000Z", provocationPersistence:1 });
  assert.ok(persistent.provocation[0].intensity > later.provocation[0].intensity, "persistence did not hold it longer");
  assert.deepEqual(meetingPercept({ experienceStore:store([row(1, VISITOR, "in_danger", null)]), threadId:SELF, at:"2026-12-19T19:10:00.000Z" }),
    { provocation:[], urgeTriggers:[] });
});

test("a pushed Thread feels it toward the visitor the way its genes lean, only with P5a's policy", () => {
  const pushed = [row(1, "self", "pressed_after_no", VISITOR), row(5, "self", "threatened", VISITOR)];
  assert.equal(feltTowardPeople(body(pushed)).get(VISITOR), undefined, "today's policy felt a push");
  withP5a(() => {
    assert.ok(feltTowardPeople(body(pushed, "confront")).get(VISITOR).some((line) => /push back/u.test(line)));
    assert.ok(feltTowardPeople(body(pushed, "withdraw")).get(VISITOR).some((line) => /distance/u.test(line)));
  });
});

test("a stranger met in danger, and a friend they spoke of left alone, are felt in their shoes", () => {
  const told = [row(2, VISITOR, "in_danger", null), row(3, "figure:visit:person_meetbody01:dana", "alone", null, { subjectName:"Dana" })];
  withP5a(() => {
    const frame = body(told);
    const lines = feltForOthers(frame);
    assert.ok(lines.some((line) => /the person you met/u.test(line)), `no line for the visitor: ${lines}`);
    const forVisitor = frame.drives.find((d) => d.vicarious && d.targetRef === `other:${VISITOR}`);
    assert.ok(forVisitor.pressure > 0);
    assert.ok(frame.drives.some((d) => d.vicarious && d.targetRef === "other:figure:visit:person_meetbody01:dana"));
    assert.ok(feltSocialBody(frame).length > 0);
  });
});
