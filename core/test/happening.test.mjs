import assert from "node:assert/strict";
import test from "node:test";
import {
  CHANNELS, EMPATHY_FLOOR, ENMITY_TURN, HAPPENINGS, HAPPENING_WORDS, attitudeFor, feltForOther, feltForSelf,
  happeningOutcome, normalizeHappening, slightOf, vividness,
} from "../src/happening.mjs";

const AT = "2026-12-18T10:00:00.000Z";

// ADR-0052: one happening, whatever the channel; channels differ only in vividness.
test("vividness eases their-shoes damping by channel: reading and hearsay as today, the met nearer, a recall fainter with age", () => {
  assert.equal(vividness("read"), 0);
  assert.equal(vividness("told_about"), 0);
  assert.ok(vividness("met") > vividness("seen") && vividness("seen") > vividness("read"));
  assert.ok(vividness("recalled", 0) < 0 && vividness("recalled", 90) < vividness("recalled", 1));
  assert.ok(vividness("recalled", 3650) > -1 - 1e-9);
  for (const channel of CHANNELS) assert.ok(vividness(channel) >= -1 && vividness(channel) <= 1, channel);
  assert.throws(() => vividness("dreamed"));
});

test("who is felt for: an empathy floor; dislike turns standing and success at once, harm only past the enmity turn point", () => {
  assert.equal(attitudeFor("safety_threat", 0.04), EMPATHY_FLOOR);
  assert.equal(attitudeFor("safety_threat", 0.7), 0.7);
  assert.equal(attitudeFor("attachment_proximity", ENMITY_TURN.species), 0);
  assert.ok(attitudeFor("trust", -0.2) > 0 && attitudeFor("trust", -0.2) < EMPATHY_FLOOR);
  assert.ok(Math.abs(attitudeFor("safety_threat", -0.9, { turnAt: -0.3 }) - -0.6) < 1e-12);
  assert.equal(attitudeFor("standing", -0.1), -0.1);
  assert.equal(attitudeFor("mastery_itch", -0.4), -0.4);
  assert.throws(() => attitudeFor("standing", 2));
});

test("every happening's outcome lies in [-1, 1] or is null for words felt by nothing; perceived regard matches -lift sign, a tone reads as itself", () => {
  for (const word of HAPPENING_WORDS) {
    const entry = HAPPENINGS[word];
    const v = happeningOutcome({ happened: word });
    const movesNothing = entry.other === null && entry.self === null && entry.trust === null;
    if (movesNothing) assert.equal(v, null, `${word} moves nothing and must yield null`);
    else assert.ok(typeof v === "number" && v >= -1 && v <= 1, word);
  }
  assert.equal(happeningOutcome({ happened: "offered" }), null);
  assert.equal(happeningOutcome({ happened: "unknown_word" }), null);
  assert.equal(happeningOutcome({ happened: "ordinary" }), 0);
  assert.equal(happeningOutcome({ happened: "credited" }), 0.22);
  assert.equal(happeningOutcome({ happened: "gave_way" }), 0.22);
  assert.equal(happeningOutcome({ happened: "talked_over" }), -1);
  assert.equal(happeningOutcome({ happened: "time_together", tone: -0.3 }), -0.3);
  assert.ok(happeningOutcome({ happened: "flattered" }) > 0);
  assert.ok(happeningOutcome({ happened: "guilted" }) < 0);
  assert.ok(happeningOutcome({ happened: "closed" }) < happeningOutcome({ happened: "declined" }));
});

test("a happening is one shape, with a durable source", () => {
  const h = normalizeHappening({ at: AT, channel: "met", subject: "self", by: "thread:thr_a", happened: "pressed_after_no", source: "encounter:enc_1" });
  assert.ok(Object.isFrozen(h));
  assert.throws(() => normalizeHappening({ ...h, source: "" }), /source/u);
  assert.throws(() => normalizeHappening({ ...h, subject: "Hassan" }), /subject/u);
  assert.throws(() => normalizeHappening({ ...h, happened: "was_sad" }), /unknown happening/u);
  assert.throws(() => normalizeHappening({ ...h, channel: "dreamed" }), /channel/u);
});

test("what happens to another is felt in their shoes; to the Thread itself, by each consumer", () => {
  const danger = feltForOther({ at: AT, channel: "met", subject: "human:person_visitor01", by: "thread:thr_b", happened: "in_danger",
    source: "encounter:enc_2" }, { attitude: 0.04 });
  assert.deepEqual([danger.family, danger.size, danger.vividness, danger.doerRef], ["safety_threat", -0.7, 0.5, "thread:thr_b"]);
  assert.equal(feltForOther({ at: AT, channel: "read", subject: "self", happened: "in_danger", source: "sitting:s1" }, { attitude: 1 }), null);

  const pushed = feltForSelf({ at: AT, channel: "met", subject: "self", by: "human:person_visitor01", happened: "pressed_after_no", source: "encounter:enc_3" });
  assert.deepEqual(pushed.map((item) => item.consumer).sort(), ["provocation", "trust"]);
  const guilted = feltForSelf({ at: AT, channel: "met", subject: "self", by: "human:person_visitor01", happened: "guilted", source: "encounter:enc_3" });
  assert.deepEqual(guilted.find((item) => item.consumer === "remorse"), { consumer: "remorse", kind: "guilted", pressure: 0.4,
    by: "human:person_visitor01", at: AT, source: "encounter:enc_3" });
  const corrected = feltForSelf({ at: AT, channel: "met", subject: "self", by: "thread:thr_b", happened: "corrected", witnesses: 2, source: "regard:r1" });
  assert.equal(corrected.find((item) => item.consumer === "trust").kind, "slighted_publicly");
  assert.equal(slightOf("credited"), null);
  assert.equal(slightOf("left_out"), "slighted_publicly");
});

test("the proposed words are marked, and none is a synonym of a word that exists", () => {
  const proposed = HAPPENING_WORDS.filter((word) => HAPPENINGS[word].proposed);
  assert.deepEqual(proposed.sort(), ["alone", "flattered", "guilted", "harmed", "held_close", "pressed_after_no", "threatened"]);
  assert.ok(!HAPPENINGS.let_down && !HAPPENINGS.kept_faith);
});
