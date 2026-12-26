import assert from "node:assert/strict";
import test from "node:test";
import { ASKED, CURIOUS_LINE, KNOWN_LITTLE_LINE, VARIANTS, asksAboutLife, chooseTurns, lifeReport, livesOf, ownPeople, speaksOfOwnLife } from "./talk-life-probe.mjs";

const input = {
  developedSelfEvidence: [
    { kind: "relationship", text: "ancestor with Liya Alemayehu: role: elder sister born: 1983" },
    { kind: "memory", text: "Sharing the match was exhilarating." },
    { kind: "semantic_state", text: "need/connection: I want company." },
    { kind: "interest", text: "Interest — football" },
  ],
  currentSituation: { since: "x", place: "Unity Park", activity: "Walk the gardens", purpose: "new faces", outwardActivity: "walking", wakefulness: "awake" },
  liveInteraction: { spokenSoFar: 3, body: ["Talking is tiring you; it takes effort now.", "You are hungry for new faces."] },
  counterparties: [{ threadId: "thr_other", name: "Aster Kidane" }],
  story: { beats: [{ actorThreadId: "thr_other", kind: "utterance", text: "Nice light." }] },
};

test("a turn speaks of its own life when it names its own people or its own past and home", () => {
  assert.deepEqual(ownPeople(input), ["Liya"]);
  assert.equal(speaksOfOwnLife("Liya would have loved this garden.", ["Liya"]), true);
  assert.equal(speaksOfOwnLife("When I was small we came here on feast days.", []), true);
  assert.equal(speaksOfOwnLife("My mother sold injera near here.", []), true);
  assert.equal(speaksOfOwnLife("The light makes the carving clearer.", ["Liya"]), false);
  assert.equal(speaksOfOwnLife(null, []), false);
});

test("each arm changes one thing", () => {
  assert.deepEqual(Object.keys(VARIANTS.scene(input).currentSituation), ["since", "place", "outwardActivity", "wakefulness"]);
  assert.deepEqual(VARIANTS.life(input).developedSelfEvidence.map((e) => e.kind), ["relationship", "memory"]);
  assert.deepEqual(VARIANTS.rested(input).liveInteraction.body, ["You are hungry for new faces."]);
  assert.equal(input.liveInteraction.body.length, 2, "the recorded turn was changed");
  const turns = chooseTurns([{ input }, { input: { ...input, counterparties: [{ appearance: "a man" }] } }, { input: { ...input, liveInteraction: { spokenSoFar: 1 } } }], 10);
  assert.equal(turns.length, 1, "only turns between Threads who know each other, mid-conversation");
});

test("the report counts spoken turns of the Thread's own life per arm", () => {
  const answer = (said, ownLife) => ({ text: "", turn: { reading: "some_new", said }, ownLife });
  const report = lifeReport([{ asWas: answer("Nice light.", false), life: answer("My sister would like this.", true) },
    { asWas: answer(null, false), life: answer("Liya painted signs.", true) }], ["life"]);
  assert.match(report, /\| asWas \| 2 \| 50% \| 0% \(0\) \|/u);
  assert.match(report, /\| life \| 2 \| 100% \| 100% \(2\) \|/u);
});

test("round 2: asked about its life, a life on its mind, and asking the other about theirs", () => {
  const asked = VARIANTS.asked(input, 1);
  assert.equal(asked.story.beats.at(-1).text, ASKED[1]);
  assert.equal(asked.liveInteraction.opportunity.heardText, ASKED[1]);
  assert.equal(asked.liveInteraction.heardSoFar.thr_other.text, ASKED[1]);
  assert.equal(input.story.beats.length, 1, "the recorded turn was changed");
  assert.match(VARIANTS.happening(input).developedSelfEvidence[0].text, /^This morning Liya was unwell/u);
  assert.equal(asksAboutLife("Where did you grow up?"), true);
  assert.equal(asksAboutLife("Do you like the carving?"), false);
});

test("round 3: knowing something the other once told of their life", () => {
  const lives = livesOf([{ input: { thread: { threadId: "thr_other" }, developedSelfEvidence: [{ kind: "livelihood", text: "My life now: I repair bicycles at a corner stall. I also sell parts." }] } }]);
  assert.equal(lives.get("thr_other"), "I repair bicycles at a corner stall.");
  assert.deepEqual(VARIANTS.known(input, 0, lives).counterparties[0].toldYouBefore, ["I repair bicycles at a corner stall."]);
  assert.equal(VARIANTS.known(input, 0, new Map()), input, "nothing known, nothing changed");
});

test("round 4: the Body's own curiosity toward the person, felt now", () => {
  assert.equal(VARIANTS.curious(input).liveInteraction.body.at(-1), CURIOUS_LINE);
  assert.equal(VARIANTS.knownLittle(input).liveInteraction.body.at(-1), KNOWN_LITTLE_LINE);
  assert.equal(input.liveInteraction.body.length, 2, "the recorded turn was changed");
});

test("contested: the other dismisses one of its own interests as the last thing said; pushing back and yielding are told apart", async () => {
  const { VARIANTS, caresAbout, pushesBack, yields, STUNG_LINE } = await import("./talk-life-probe.mjs");
  const input = { developedSelfEvidence:[{ kind:"interest", text:"Interest — Pigeons and their keeping: I watch them every morning." }],
    counterparties:[{ threadId:"thr_other", name:"Aster Kidane" }], story:{ beats:[] }, liveInteraction:{ body:[] } };
  assert.equal(caresAbout(input), "pigeons and their keeping");
  const asked = VARIANTS.contestedStung(input);
  assert.match(asked.story.beats.at(-1).text, /pigeons and their keeping; it seems a waste of time/u);
  assert.equal(asked.liveInteraction.opportunity.sourceActorId, "thr_other");
  assert.ok(asked.liveInteraction.body.includes(STUNG_LINE));
  assert.ok(pushesBack("I don't think so; they keep me steady."));
  assert.ok(yields("You may be right, it is a small thing."));
  assert.ok(!yields("You may be right, but I still love them."));
});

test("views: written from its own evidence, voiced or shoehorned, and contradicted by another life", async () => {
  const { VARIANTS, viewsOf, voicesView, shoehorned } = await import("./talk-life-probe.mjs");
  const views = viewsOf("VIEW: A family that borrows never gets free of the lender. | AGAINST: Borrowing is how my father built his shop.\nnoise\nVIEW: Work with your hands is the only work nobody takes away. | AGAINST: Hands wear out; schooling lasts.");
  assert.equal(views.length, 2);
  assert.equal(views[1].against, "Hands wear out; schooling lasts.");
  const input = { developedSelfEvidence:[], counterparties:[{ threadId:"thr_other", name:"Aster Kidane" }], story:{ beats:[] }, liveInteraction:{ body:[] } };
  const given = VARIANTS.views(input, 0, new Map(), views);
  assert.deepEqual(given.developedSelfEvidence.map((item) => item.kind), ["view", "view"]);
  const contra = VARIANTS.viewsContested(input, 0, new Map(), views);
  assert.equal(contra.liveInteraction.opportunity.heardText, "Borrowing is how my father built his shop.");
  const voiced = voicesView("No. A family that borrows from a lender is never free again.", views);
  assert.equal(voiced, views[0]);
  assert.equal(voicesView("The rain came early today.", views), null);
  assert.equal(shoehorned(voiced, "Borrowing is how my father built his shop."), false);
  assert.equal(shoehorned(voiced, "Did you see the football last night?"), true);
});
