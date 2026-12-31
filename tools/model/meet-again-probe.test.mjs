import assert from "node:assert/strict";
import test from "node:test";
import { VARIANTS, WINDING_WISH, WISH_LINE, chooseTurns, meetReport, otherSide, sameDay, speaksOfAnotherTime, turnOf, winding } from "./meet-again-probe.mjs";

const input = {
  liveInteraction:{ spokenSoFar:3, body:["Talking is tiring you; you would rather wind this down soon.", "Being with them is good for you."] },
  counterparties:[{ threadId:"thr_other" }],
  story:{ beats:[{ actorThreadId:"thr_other", kind:"utterance", text:"Nice light." }] },
};

test("a turn's marker and words are read past its three private readings", () => {
  assert.deepEqual(turnOf("nothing_new ordinary comforted PROPOSE: Shall we meet at the library tomorrow at ten?"),
    { marker:"PROPOSE", said:"Shall we meet at the library tomorrow at ten?" });
  assert.deepEqual(turnOf("none none none PAUSE: a smile"), { marker:"PAUSE", said:null });
  assert.equal(speaksOfAnotherTime(turnOf("some_new ordinary none SAY: See you next week, then.")), true);
  assert.equal(speaksOfAnotherTime(turnOf("some_new ordinary none SAY: The light is lovely.")), false);
});

test("each arm changes one thing, and only warm turns are asked", () => {
  assert.equal(VARIANTS.parting(input).story.beats.at(-1).actorThreadId, "thr_other");
  assert.ok(VARIANTS.partingWish(input).liveInteraction.body.includes(WISH_LINE));
  assert.deepEqual(VARIANTS.rested(input).liveInteraction.body, ["Being with them is good for you."]);
  assert.equal(chooseTurns([{ input }, { input:{ ...input, liveInteraction:{ spokenSoFar:3, body:[] } } }], 10).length, 1);
  assert.match(meetReport([{ asWas:{ turn:turnOf("x y z AGREE: Yes, tomorrow.") } }], []), /\| asWas \| 1 \| 100% \| 0 \| 1 \| 100% \| 0% \| 0 \|/u);
});

test("round 2: the wish replaces gladness only where the talk winds down, and the other hears what it said", () => {
  assert.equal(winding(input), true);
  assert.deepEqual(VARIANTS.windingWish(input).liveInteraction.body, ["Talking is tiring you; you would rather wind this down soon.", WINDING_WISH]);
  const mine = { ...input, thread:{ threadId:"thr_me" } };
  const theirs = { input:{ thread:{ threadId:"thr_other" }, counterparties:[{ threadId:"thr_me" }], story:{ beats:[] }, liveInteraction:{} } };
  assert.equal(otherSide([theirs], mine), theirs.input);
  assert.equal(sameDay(turnOf("a b c PROPOSE: Shall we meet this evening at six?")), true);
  assert.equal(sameDay(turnOf("a b c PROPOSE: Shall we meet on Saturday at ten?")), false);
});
