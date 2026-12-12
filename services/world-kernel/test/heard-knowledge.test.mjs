import assert from "node:assert/strict";
import test from "node:test";
import { learnedFromTelling } from "../src/knowledge.mjs";

// Learning from someone (ADR-0041 W3): what a Thread knows, told to one who
// did not and took it as new, is theirs now, from them; by what was said.
const AT = "2026-12-11T12:00:00.000Z";
const daysAgo = (d) => new Date(Date.parse(AT) - d * 86_400_000).toISOString();
const WORKS = {
  "gutenberg:2848": { title:"Antiquities of the Jews", author:"Flavius Josephus" },
  "globalvoices:9": { title:"Albania's coastline under pressure", author:"A correspondent" },
};
function store(known) {
  const events = Object.entries(known).flatMap(([threadId, list]) => list.map(([key, at, sourceRef = "gutenberg:2848"]) =>
    ({ threadId, key, subject:key[0].toUpperCase() + key.slice(1), at, sourceRef, sourceKind:sourceRef.startsWith("thread:") ? "heard" : "book" })));
  return {
    events,
    subjectsHeld:(threadId, { until }) => new Map(events.filter((e) => e.threadId === threadId && e.at < until).map((e) => [e.key, { subject:e.subject, lastAt:e.at }])),
    knowledgeSources:(threadId, { until }) => events.filter((e) => e.threadId === threadId && e.at < until).sort((a, b) => b.at.localeCompare(a.at)),
    getThreadReading:(threadId, workRef) => WORKS[workRef] ? { title:WORKS[workRef].title, holdingRef:workRef } : null,
    getVenueHolding:(ref) => ({ work:{ authors:[{ name:WORKS[ref].author }] } }),
    recordKnowledge:({ threadId, subjects, sourceKind, sourceRef, at }) => {
      for (const { key, subject } of subjects) if (!events.some((e) => e.threadId === threadId && e.key === key && e.sourceRef === sourceRef && e.at === at))
        events.push({ threadId, key, subject, at, sourceKind, sourceRef });
    },
  };
}
const heard = (s, threadId) => s.events.filter((e) => e.threadId === threadId && e.sourceKind === "heard").map((e) => [e.key, e.sourceRef]);
const tell = (s, text, { hearer = "thr_habiba", teller = "thr_kaleb", reading = "new", meaning = null, at = AT } = {}) =>
  learnedFromTelling({ experienceStore:s, meaning, hearerThreadId:hearer, tellerThreadId:teller, reading, text, at });

test("what was said about a work the teller read, taken as new by one who did not know it, is learned from the teller; small talk and unspoken reading pass nothing", async () => {
  const s = store({ thr_kaleb:[["jews", daysAgo(30)], ["history", daysAgo(30)], ["albania", daysAgo(1), "globalvoices:9"]], thr_habiba:[["history", daysAgo(50)]] });
  assert.equal(await tell(s, "The coffee at Tomoca was lovely this morning."), null, "small talk passed on what the teller had been reading");
  await tell(s, "I'm testing whether Josephus's headings are warranted by the prose beneath them.");
  assert.deepEqual(heard(s, "thr_habiba"), [["jews", "thread:thr_kaleb"]], "what was told was not learned from the teller, or more than was told was");
  await tell(s, "Josephus again: the headings run ahead of the prose.", { reading:"some_new" });
  assert.equal(heard(s, "thr_habiba").length, 1, "one telling was kept twice");
  assert.equal(await tell(s, "Josephus, of course.", { hearer:"thr_nathan", reading:"nothing_new" }), null, "something heard as nothing new was learned");
});

test("by meaning where it is measured: words that never name the work still carry what it is about", async () => {
  const s = store({ thr_kaleb:[["jews", daysAgo(3)]] });
  const meaning = { measured:true, measure:async (items) => new Map(items.map((item) => [item.ref,
    item.ref.startsWith("told:") ? (item.text.includes("ancient") ? [1, 0] : [0, 1]) : [1, 0]])) };
  assert.equal(await tell(s, "The weather turned cold today.", { meaning }), null, "words far from what the teller knows taught it");
  await tell(s, "There is an ancient chronicle of a people I keep thinking about.", { meaning });
  assert.deepEqual(heard(s, "thr_habiba"), [["jews", "thread:thr_kaleb"]], "words near in meaning to what the teller knows taught nothing");
});

test("what was heard can be passed on in turn, book to Thread to Thread", async () => {
  const s = store({ thr_kaleb:[["jews", daysAgo(2)]] });
  await tell(s, "Josephus wrote a whole history of the Jews.", { at:daysAgo(1) });
  await tell(s, "Kaleb told me about the history of the Jews.", { hearer:"thr_hassan", teller:"thr_habiba" });
  assert.deepEqual(heard(s, "thr_hassan"), [["jews", "thread:thr_habiba"]], "heard knowledge was not passed on");
});
