import assert from "node:assert/strict";
import test from "node:test";
import { evaluateIntrinsicRegulation } from "#core/src/intrinsic-regulation.mjs";
import { DEFAULT_ORGANISM_POLICY } from "#core/src/organism-policy.mjs";
import { likedOf, regardOf } from "../src/social-body.mjs";
import { feltTowardPeople, liveTurnSocialBody } from "../src/interoceptive-cognition.mjs";

const AT = "2026-12-30T12:00:00.000Z";
const hoursAgo = (hours) => new Date(Date.parse(AT) - hours * 3_600_000).toISOString();
const frame = ({ liked, unmet = null, gain = 0 }) => evaluateIntrinsicRegulation({
  perceptFrame:{ asOf:AT, evidenceRefs:["sit_now"], liked,
    ...(unmet === null ? {} : { contact:{ observedUnmetHours:unmet, evidenceRefs:["sit_alone"] } }) },
  runtimeBaselines:{}, urgeProjection:[{ family:"social_contact", orientation:"familiar_person",
    positions:{ gain, feltThreshold:0, persistence:0 } }], organismPolicy:DEFAULT_ORGANISM_POLICY,
});
const toward = (value, ref = "thr_friend") => value.drives.find((item) => item.liked && item.targetRef === `person:${ref}`);

test("liking gives the want for company an object: apart, it is felt toward them, in proportion to how good time with them was", () => {
  const apart = (warmth, unmet) => toward(frame({ liked:[{ personRef:"thr_friend", warmth, present:false, evidenceRefs:["sit_f"] }], unmet }));
  const connection = frame({ liked:[], unmet:12 }).drives.find((item) => item.targetRef === "self:connection");
  assert.ok(Math.abs(apart(0.3, 12).pressure - connection.pressure) < 1e-9, "a fully liked person did not carry the whole want for company");
  assert.ok(apart(0.15, 12).pressure < apart(0.3, 12).pressure && apart(0.15, 12).pressure > 0, "liking did not scale the pull");
  assert.equal(apart(0.3, 0).pressure, 0, "someone liked was wanted though it had had company enough");
  assert.equal(toward(frame({ liked:[{ personRef:"thr_friend", warmth:0.3, present:false, evidenceRefs:["sit_f"] }] })).pressure, 0,
    "with no want for company measured, someone liked pulled anyway");
  const strong = toward(frame({ liked:[{ personRef:"thr_friend", warmth:0.3, present:false, evidenceRefs:["sit_f"] }], unmet:12, gain:0.8 }));
  assert.ok(Math.abs(strong.pressure / apart(0.3, 12).pressure - 2 ** 0.8) < 1e-3, "the social_contact gain was not applied, or applied twice");
});

test("with someone it likes, it is glad of them rather than wanting them", () => {
  const glad = toward(frame({ liked:[{ personRef:"thr_friend", warmth:0.3, present:true, evidenceRefs:["sit_f"] }], unmet:12 }));
  assert.ok(glad.attained && glad.pressure === 0 && glad.progressError > 0, "being with someone liked was felt as wanting them");
  const lines = feltTowardPeople({ drives:[glad] }).get("thr_friend") ?? [];
  assert.deepEqual(lines, ["Being with them is good for you; you would gladly see more of them."]);
  const fond = toward(frame({ liked:[{ personRef:"thr_friend", warmth:0.15, present:true, evidenceRefs:["sit_f"] }], unmet:12 }));
  assert.deepEqual(feltTowardPeople({ drives:[fond] }).get("thr_friend"), ["Being with them is good for you."]);
  assert.ok(liveTurnSocialBody(["Talking is tiring you; you would rather wind this down soon.", "Time alone would restore you.",
    "You have had enough of this for now; something else would be welcome.", "You are a little guarded with them.", lines[0]])
    .includes(lines[0]), "gladness of them was lost to unease in a live turn");
  const apart = toward(frame({ liked:[{ personRef:"thr_friend", warmth:0.3, present:false, evidenceRefs:["sit_f"] }], unmet:20 }));
  assert.match((feltTowardPeople({ drives:[apart] }).get("thr_friend") ?? []).join(" "), /see them again/u);
});

test("moments lived with someone there warm it toward them; someone who hurt it is not liked while it smarts", () => {
  const store = (shared) => ({ listSharedContact:() => [{ at:hoursAgo(30), kind:"conversation", turns:2 }], listPairActs:() => [],
    listPerceivedRegard:() => [], listEngagementReadings:() => [], listLiveHappenings:() => [], listMoments:() => [],
    listSharedMoments:() => shared.map((happened, i) => ({ happeningId:`m${i}`, at:hoursAgo(24 - i), party:"world", channel:"witnessed",
      subject:"self", happened, sourceRef:`enc_${i}` })) });
  const regard = (shared) => regardOf({ experienceStore:store(shared), threadId:"thr_self", otherThreadId:"thr_friend", at:AT });
  assert.ok(regard(["delighted", "moved"]).warmth > 0.2 && regard([]).warmth === 0, "a moment lived together did not warm it");
  assert.ok(regard(["irritated"]).warmth < 0, "an irritating moment together warmed it");
  const person = { threadId:"thr_friend", evidenceRef:"sit_f" };
  assert.equal(likedOf([{ person, regard:{ warmth:0.3, hurt:0 } }]).liked[0].warmth, 0.3);
  assert.deepEqual(likedOf([{ person, regard:{ warmth:0.3, hurt:0.25 } }]), {}, "someone who still hurts it was liked");
  assert.deepEqual(likedOf([{ person, regard:{ warmth:0.05, hurt:0 } }]), {}, "a faint warmth was taken for liking");
});

test("liking is carried, not a moment's doing; someone liked here is still worth noticing", async () => {
  const { feltIntensity } = await import("#core/src/felt-intensity.mjs");
  const { evaluateSalience } = await import("../src/salience-gate.mjs");
  const glad = frame({ liked:[{ personRef:"thr_friend", warmth:0.3, present:true, evidenceRefs:["sit_f"] }], unmet:12 });
  const apart = frame({ liked:[{ personRef:"thr_friend", warmth:0.3, present:false, evidenceRefs:["sit_f"] }], unmet:12 });
  assert.equal(feltIntensity({ drives:glad.drives.filter((item) => item.liked) }), 0, "gladness of a friend weighed a quiet moment");
  assert.equal(feltIntensity({ drives:apart.drives.filter((item) => item.liked) }), 0, "wanting a friend weighed an unrelated moment");
  const drive = { ...toward(glad), pressing:false };
  assert.equal(drive.attained, true);
  const situatedPercept = { observerThreadId:"thr_self", setting:{ mode:"physical", participantRefs:[] }, recentEvents:[],
    sourceReferences:["sit_self"] };
  const result = evaluateSalience({ opportunity:{ kind:"actor_presence", subjectRefs:["thr_friend"] }, situatedPercept,
    regulationFrame:{ asOf:AT, drives:[drive] } });
  assert.ok(result.anchors.includes("felt_toward_person"), "someone liked, here, was not salient");
});

test("planning: where it has itself seen someone it would like to see again is felt on that place", async () => {
  const { feltOnPlaces } = await import("../src/places-felt.mjs");
  const { whereSeenAgain } = await import("../src/wanted-people.mjs");
  const experienceStore = { listObservedPublicPlacesOf:(threadId, ids) => new Map(ids.map((id) => [id,
    id === "thr_a" ? [{ placeRef:"wpl_cafe", count:2 }, { placeRef:"wpl_museum", count:1 }] : [{ placeRef:"wpl_cafe", count:1 }]])) };
  const seenAgain = whereSeenAgain({ experienceStore, threadId:"thr_self", wanted:new Map([["thr_a", 0.3], ["thr_b", 0.2]]), at:AT });
  assert.deepEqual([...seenAgain], [["wpl_cafe", 2], ["wpl_museum", 1]]);
  assert.equal(whereSeenAgain({ experienceStore, threadId:"thr_self", wanted:new Map(), at:AT }).size, 0, "no one wanted, yet places were felt");
  const felt = feltOnPlaces({ drives:[] }, { places:["wpl_cafe", "wpl_museum", "wpl_home"], seenAgain });
  assert.match(felt.get("wpl_cafe"), /People you would like to see again have been here/u);
  assert.match(felt.get("wpl_museum"), /Someone you would like to see again has been here/u);
  assert.equal(felt.has("wpl_home"), false);
});


test("whom it would like to see again is looked for among its warm candidates, never among everyone it passed", async () => {
  const { wantedPeople } = await import("../src/wanted-people.mjs");
  let passedBy = 0, asked = null;
  const experienceStore = { listWarmCandidateThreads:(threadId, options) => { asked = options; return []; },
    listSeenSince:() => { passedBy += 1; return ["thr_stranger"]; } };
  const wanted = wantedPeople({ thread:{ threadId:"thr_self" }, livedNowStore:{}, experienceStore,
    currentSituation:{ situationId:"sit_1" }, at:AT });
  assert.equal(wanted.size, 0);
  assert.equal(passedBy, 0, "strangers seen in passing were read though warm candidates were at hand");
  assert.equal(asked.before, AT, "candidates were not bounded by the moment of planning");
});
