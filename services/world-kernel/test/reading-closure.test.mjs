import assert from "node:assert/strict";
import test from "node:test";
import { DEFAULT_ORGANISM_POLICY } from "#core/src/organism-policy.mjs";
import { evaluateIntrinsicRegulation } from "#core/src/intrinsic-regulation.mjs";
import { feltSocialBody } from "../src/interoceptive-cognition.mjs";
import { livedRegulationForLivedHistory } from "../src/lived-now-regulation.mjs";
import { closureOf, contentmentOf } from "../src/reading-closure.mjs";
import { knownBooks, ownBooksFelt, questionsAfter } from "../src/scene-glance.mjs";

// Closure (ADR-0044): burning questions about a work pull toward it and ease
// while it is set down; an answer is the closure urge attained, and good news
// that seeks company; a finished work contents before it is missed.
const AT = "2026-11-24T12:00:00.000Z";
const daysAgo = (days) => new Date(Date.parse(AT) - days * 86_400_000).toISOString();
const closureGene = (variant) => ({ family:"closure", orientation:variant.orientation, positions:variant.positions });
const tasks = closureGene({ orientation:"tasks", positions:{ gain:0.88, feltThreshold:0.77, persistence:-0.62 } });
const decisions = closureGene({ orientation:"decisions", positions:{ gain:-0.54, feltThreshold:0.22, persistence:-0.39 } });
const feel = ({ closure, genes = [], policy = DEFAULT_ORGANISM_POLICY }) => evaluateIntrinsicRegulation({
  perceptFrame:{ asOf:AT, evidenceRefs:["sit_now"], closure }, runtimeBaselines:{}, urgeProjection:genes, organismPolicy:policy });
const pullOn = (frame) => frame.drives.find((item) => item.family === "closure" && item.targetRef === "work:w1") ?? null;

test("a work's open question pulls toward it through this Body's own closure locus, whatever it is most inclined to close; an answer is the urge attained and seeks company", () => {
  const works = [{ workRef:"w1", pull:0.4, evidenceRefs:["question:q1"] }];
  const keen = pullOn(feel({ closure:{ works }, genes:[tasks] })), mild = pullOn(feel({ closure:{ works }, genes:[decisions] }));
  assert.ok(keen.pressure > mild.pressure, "two closure loci felt the same question alike: the genes did not speak");
  assert.equal(keen.inheritedDirection, "tasks");
  const off = feel({ closure:{ works }, genes:[tasks], policy:{ ...DEFAULT_ORGANISM_POLICY,
    enabledFamilies:DEFAULT_ORGANISM_POLICY.enabledFamilies.filter((family) => family !== "closure") } });
  assert.equal(pullOn(off), null, "a family the species does not feel was felt");
  const answered = feel({ closure:{ works:[], understood:0.5, evidenceRefs:["question:q1"] }, genes:[tasks] });
  assert.ok(answered.drives.some((item) => item.family === "closure" && item.targetRef === "self:understanding" && item.attained),
    "an answer was not the closure urge attained");
  assert.ok(answered.drives.find((item) => item.targetRef === "self:share")?.pressure > 0, "the joy of an answer did not seek someone to tell");
  assert.match(feltSocialBody(answered).join(" "), /come clear|real joy/u, "the joy of an answer was not felt in words");
  const named = { ...feel({ closure:{ works }, genes:[tasks] }), bookTitles:{ "work:w1":"Antiquities" }, openQuestions:{ "work:w1":"Why does Josephus trust Moses' account?" } };
  assert.match(feltSocialBody(named).join(" "), /Antiquities.*Why does Josephus trust/u, "the question on its mind was not named");
});

const held = (n) => Array.from({ length:n }, (_, i) => ({ questionId:`q${i}`, question:`Q${i}?`, about:[] }));
test("a sitting answers, lets go cold, opens one at most and forgets the oldest past three; the ending leaves the rest hanging; an index it never held is passed over", () => {
  const after = questionsAfter({ held:held(3), ended:false, questions:{ answered:[{ index:1, answer:"Because.", how:"worked_out" }, { index:7, answer:"x", how:"told" }],
    goneCold:[1, 2], opened:[{ question:"How?", about:["Moses"] }, { question:"Two?", about:[] }] } });
  assert.deepEqual(after.closed.map(({ questionId, event }) => [questionId, event]), [["q1", "answered"], ["q2", "cold"]]);
  assert.deepEqual(after.opened.map((item) => item.question), ["How?"]);
  const full = questionsAfter({ held:held(3), ended:false, questions:{ answered:[], goneCold:[], opened:[{ question:"New?", about:[] }] } });
  assert.deepEqual(full.closed, [{ questionId:"q0", event:"forgotten" }], "a fourth question was held, or not the oldest forgotten");
  const ending = questionsAfter({ held:held(2), ended:true, questions:{ answered:[{ index:0, answer:"So.", how:"told" }], goneCold:[], opened:[{ question:"After?", about:[] }] } });
  assert.deepEqual(ending.closed.map((item) => item.event), ["answered", "hanging"]);
  assert.deepEqual(ending.opened, [], "a question was opened by a story already over");
  assert.deepEqual(questionsAfter({ held:[], ended:false, questions:undefined }), { opened:[], closed:[] });
});

// A store with one work's sittings, its held questions and the answers come lately.
const store = ({ lastSitting = daysAgo(1), questions = 1, answered = [], status = "reading", sittings = 12 } = {}) => ({
  listSocialInteractions:() => [], listAcceptedHumanMeetings:() => [], listReciprocalConversations:() => [], listSocialExposures:() => [],
  listLearning:() => [],
  listThreadReadings:() => [{ workRef:"w1", title:"Antiquities", holdingRef:"hld_1", status, lastReadAt:lastSitting }],
  readingContacts:(threadId, workRef, { before }) => Array.from({ length:sittings }, (_, i) =>
    ({ at:new Date(Date.parse(lastSitting) - i * 86_400_000).toISOString(), passages:3 })).reverse().filter((item) => item.at < before),
  listEngagementReadings:(threadId, { since, until }) => Array.from({ length:sittings }, (_, i) =>
    ({ reading:"new", sourceKind:"sitting", sourceRef:`s${i}`, at:new Date(Date.parse(lastSitting) - i * 86_400_000).toISOString() }))
    .filter((item) => item.at >= since && item.at < until),
  heldQuestions:() => held(questions).map((item) => ({ ...item, workRef:"w1", openedAt:lastSitting })),
  questionsAnswered:() => answered,
});
const pull = (options, persistence = 0) => closureOf({ experienceStore:store(options), threadId:"thr_a", at:AT, closureLocus:{ persistence } }).works[0]?.pull ?? 0;

test("open questions pull more the more they are and the warmer the work, hold a week while it is set down, then ease as missing does", () => {
  assert.ok(pull({ questions:2 }) > pull({ questions:1 }), "two burning questions pulled no more than one");
  assert.ok(pull({ questions:1, sittings:12 }) > pull({ questions:1, sittings:1 }), "a work warmed to pulled no harder than one barely met");
  assert.equal(pull({ lastSitting:daysAgo(6) }), pull({ lastSitting:daysAgo(1) }), "a question eased within the first week");
  const month = pull({ lastSitting:daysAgo(35) });
  assert.ok(month < pull({ lastSitting:daysAgo(6) }) / 1.5 && month > 0, "a question left a month did not ease, or was gone at once");
  assert.ok(pull({ lastSitting:daysAgo(35) }, 0.8) > month, "a Body that holds on long let go as soon as one that lets go");
});

test("an answer lately come is a joy, sweeter worked out than told, and fading over hours", () => {
  const joy = (how, hours) => closureOf({ experienceStore:store({ questions:0, answered:[{ questionId:"q1", workRef:"w1", at:new Date(Date.parse(AT) - hours * 3_600_000).toISOString(), how }] }),
    threadId:"thr_a", at:AT }).understood;
  assert.ok(joy("worked_out", 1) > joy("told", 1), "working an answer out was no sweeter than being told");
  assert.ok(joy("told", 1) > joy("told", 20) * 2, "the joy of an answer did not fade");
  assert.equal(closureOf({ experienceStore:store({ questions:0 }), threadId:"thr_a", at:AT }).understood, 0);
});

const attachment = { family:"attachment_proximity", orientation:"familiar_person", positions:{ gain:0, feltThreshold:0, persistence:0 } };
const frameFor = (options) => livedRegulationForLivedHistory({
  thread:{ threadId:"thr_a", genome:{ runtimeBaselines:{}, urgeProjection:[attachment] } }, livedNowStore:{ getPreviousSituation:() => null },
  currentSituation:{ threadId:"thr_a", situationId:"sit_now", establishedAt:AT }, experienceStore:store(options), asOf:AT });
const missed = (frame) => frame?.drives.find((item) => item.family === "attachment_proximity" && item.targetRef === "work:w1")?.pressure ?? 0;

test("a finished work contents before it is missed: just finished it is hardly missed, and comes back to mind as the contentment fades", () => {
  assert.equal(contentmentOf({ finishedAt:daysAgo(30), at:AT }), 0.5);
  const reading = missed(frameFor({ lastSitting:daysAgo(10), questions:0 }));
  const justFinished = missed(frameFor({ lastSitting:daysAgo(10), questions:0, status:"finished" }));
  const longFinished = missed(frameFor({ lastSitting:daysAgo(40), questions:0, status:"finished" }));
  assert.ok(reading > 0, "a work being read was not missed");
  assert.ok(justFinished < reading * 0.85, "a just-finished work was missed as one still being read");
  assert.ok(longFinished > justFinished, "a finished work never came back to mind as the contentment faded");
});

test("its own books come to its eye only while a pull toward them is felt; one neither felt nor opened for two weeks is let go", () => {
  const recorded = [];
  const own = (status, feltFamily, lastReadAt = daysAgo(3)) => ownBooksFelt({ at:AT,
    experienceStore:{ listThreadReadings:() => [{ workRef:"w1", title:"Antiquities", holdingRef:"hld_1", status, lastReadAt, nextByte:900 }],
      getVenueHolding:() => ({ holdingRef:"hld_1", venueRef:"v1", work:{ title:"Antiquities" } }), recordThreadReading:(item) => recorded.push(item) },
    threadId:"thr_a", frame:{ drives:feltFamily === null ? [] : [{ family:feltFamily, targetRef:"work:w1", felt:true, pressure:0.3, attained:false }] } });
  assert.equal(own("reading", "closure").length, 1, "a book whose question pulled was not in its glance");
  assert.equal(own("reading", null).length, 0, "a book nothing drew it back to was in its glance");
  assert.equal(own("finished", "mastery_itch").length, 0, "a finished book came back to it without being missed");
  assert.match(own("set_aside", "closure")[0]?.yours ?? "", /put this aside/u, "a book put aside whose question still pulled did not come back to its eye");
  assert.equal(own("set_aside", "attachment_proximity").length, 0, "a book put aside came back for missing alone");
  assert.match(own("finished", "attachment_proximity")[0]?.yours ?? "", /finished/u, "a missed finished book did not come back to its eye");
  assert.equal(recorded.length, 0, "a book read three days ago was let go");
  own("reading", null, daysAgo(15));
  assert.deepEqual(recorded.map((item) => [item.status, item.at]), [["set_aside", daysAgo(15)]], "a book neither felt nor opened for two weeks was not let go");
  own("reading", "mastery_itch", daysAgo(15));
  assert.equal(recorded.length, 1, "a book still felt was let go");
});

test("a work it comes upon by chance that it has read through, or begun and put aside, it recognizes in the glance; its own books and new ones are as they were", () => {
  const status = { w1:"finished", w2:"set_aside", w3:"reading" };
  const experienceStore = { getVenueHolding:(ref) => ({ holdingRef:ref, work:{ source:"gutenberg", sourceId:ref } }),
    getThreadReading:(threadId, workRef) => status[workRef.split(":")[1]] ? { status:status[workRef.split(":")[1]] } : null };
  const items = [{ kind:"book", ref:"w1" }, { kind:"book", ref:"w2" }, { kind:"book", ref:"w3", yours:"Yours." }, { kind:"book", ref:"w4" }, { kind:"person", ref:"thr_b" }];
  assert.deepEqual(knownBooks({ items, experienceStore, threadId:"thr_a" }).map((item) => item.readBefore ?? null),
    ["You have read this through already.", "You began this once and put it aside.", null, null, null]);
});
