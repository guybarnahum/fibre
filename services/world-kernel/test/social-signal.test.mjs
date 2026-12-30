import assert from "node:assert/strict";
import test from "node:test";
import { liveTurnSocialBody } from "../src/interoceptive-cognition.mjs";
import { compactLiveSelfEvidence } from "../src/lived-social-encounter-cognition.mjs";
import { exposureCost } from "../src/social-body.mjs";

test("social_energy base effort drains familiar talks while strangers still cost more than twice as much", () => {
  const friend = exposureCost({ knowing: 0.95, staleness: 0, trust: 0.95 });
  const stranger = exposureCost({ knowing: 0, staleness: 0, trust: 0 });
  assert.ok(friend >= 0.02, "a turn with a close friend must still carry conversational effort (ADR-0036)");
  assert.ok(stranger > friend * 2, "a stranger must still drain more than twice as much as a close friend");
});

test("liveTurnSocialBody suppresses static praise, stale lift on dull turns, and conflicting share lines, capping to top 4 pressure-first signals", () => {
  const flooded = [
    "Talking is tiring you; you would rather wind this down soon.",
    "Time alone would restore you.",
    "You feel at ease with your place among these people.",
    "People value you more than you expected.",
    "You have had enough of friendly greetings for now; a change of scene would be welcome.",
    "Something has lifted you; you want to tell someone about it.",
    "It is \"Antiquities of the Jews\" on your mind: Jews, History - Ancient.",
    "Life out in the world has lit you up lately.",
    "Getting deeper into something you know is deeply satisfying right now.",
  ];
  const filtered = liveTurnSocialBody(flooded, { dull: true, spokenSoFar: 4 });
  assert.ok(filtered.length <= 4, `expected <= 4 lines, got ${filtered.length}`);
  assert.ok(filtered.includes("Talking is tiring you; you would rather wind this down soon."));
  assert.ok(filtered.includes("Time alone would restore you."));
  assert.ok(filtered.includes("You have had enough of friendly greetings for now; a change of scene would be welcome."));
  assert.ok(!filtered.some((line) => /feel at ease with your place/u.test(line)), "static PLACE.calm must not flood live turns");
  assert.ok(!filtered.some((line) => /Life out in the world has lit you up|Getting deeper into/u.test(line)), "stale lift/mastery must not contradict dull turns");
  assert.ok(!filtered.some((line) => /want to tell someone|on your mind:/u.test(line)), "self:share must stay quiet once tired or mid-talk");

  // Fresh opening turn (not tired, not dull, spokenSoFar=0) keeps self:share intact.
  const opening = liveTurnSocialBody([
    "You feel at ease with your place among these people.",
    "Something has lifted you; you want to tell someone about it.",
    "It is \"The Blue Cross\" on your mind: mystery, detective.",
  ], { dull: false, spokenSoFar: 0 });
  assert.equal(opening.length, 2);
  assert.ok(opening[0].includes("want to tell someone"));
});

test("compactLiveSelfEvidence trims multi-paragraph interest/livelihood blocks cleanly while preserving memories and states verbatim", () => {
  const longInterest = "Interest — How reflection shapes meaning: I am fascinated by how stories turn on small clues. "
    + "Over several weeks I have returned again and again to detailed comparisons of archival headings and historical notes. ".repeat(8);
  const compact = compactLiveSelfEvidence({ kind: "interest", text: longInterest });
  assert.ok(compact.text.length <= 260, `expected <= 260 chars, got ${compact.text.length}`);
  assert.ok(compact.text.endsWith("."), "should end cleanly at a sentence boundary");

  const memory = "Learned from Tigist: she pointed out that Alice's courtroom refuses plain evidence. ".repeat(5).trim();
  const keptMemory = compactLiveSelfEvidence({ kind: "memory", text: memory });
  assert.equal(keptMemory.text, memory, "memories must remain verbatim");
});

test("curiosity about the person reaches a tired live turn: it outranks wanting company and what was read", () => {
  const lines = [
    "Talking is tiring you; you would rather wind this down soon.",
    "Livelier company would revive you more than quiet would.",
    "You have had enough of this for now; a change of scene would be welcome.",
    "Little has happened for you out in the world lately; you are hungry to be out among people.",
    "They are still new to you; you want to hear what has been happening in their life.",
  ];
  const kept = liveTurnSocialBody(lines, { spokenSoFar: 3 });
  assert.equal(kept.length, 4);
  assert.ok(kept.includes("They are still new to you; you want to hear what has been happening in their life."), "curiosity was dropped");
  assert.ok(!kept.includes("Little has happened for you out in the world lately; you are hungry to be out among people."));
  const catchingUp = liveTurnSocialBody([...lines.slice(0, 4), "It has been a long time since you were with them; you want to hear what has happened in their life."], { spokenSoFar: 3 });
  assert.ok(catchingUp.some((line) => /what has happened in their life/u.test(line)));
});
