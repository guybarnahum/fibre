import assert from "node:assert/strict";
import test from "node:test";

import { URGE_FAMILY_BY_NAME } from "#core/src/inherited-urges.mjs";
import { DEFAULT_ORGANISM_POLICY } from "#core/src/organism-policy.mjs";
import { ambienceOnPlaces, configureWorldOrganismPolicy, livedRegulationForLivedHistory } from "../src/lived-now-regulation.mjs";
import { feltSocialBody } from "../src/interoceptive-cognition.mjs";

// Ambience (dry run Nov 29): a Thread planning its day feels how each place
// it could go pressed its senses at each part of the day, when it was last
// there then, through the regulation core and by the direction it inherited.
const SELF = "thr_ambience_self";
const thread = (orientation) => ({ threadId:SELF, genome:{ runtimeBaselines:{}, urgeProjection:[{ family:"sensory_load",
  kind:"directional", orientation, positions:URGE_FAMILY_BY_NAME.get("sensory_load").variants.find((v) => v.orientation === orientation).positions }] } });
// Addis Ababa is UTC+3: 06:00Z is the morning there, 12:00Z the afternoon.
const library = [
  { at:"2026-11-29T12:00:00.000Z", placeRef:"venue_library", situationId:"sit_afternoon", sound:"lively", crowding:"busy", light:"bright", warmth:"mild" },
  { at:"2026-11-29T06:00:00.000Z", placeRef:"venue_library", situationId:"sit_morning", sound:"quiet", crowding:"some", light:"bright", warmth:"mild" },
];
const felt = (orientation, { loud = false } = {}) => ambienceOnPlaces({ thread:thread(orientation), placeRefs:["wpl_library"],
  asOf:"2026-11-30T05:00:00.000Z", timeZone:"Africa/Addis_Ababa",
  // World keeps a venue's ambience under its physical venue, not the plan's place.
  livedNowStore:{ getWorldPlace:(threadId, ref) => ref === "wpl_library" ? { ref, physicalVenue:{ ref:"venue_library" } } : null },
  experienceStore:{
    listAmbience:() => loud ? [{ at:"2026-11-30T02:00:00.000Z", placeRef:"wpl_market", situationId:"sit_market", sound:"loud", crowding:"crowded", light:"bright", warmth:"mild" }] : [],
    listAmbienceAt:(threadId, placeRef) => placeRef === "venue_library" ? library : [],
  } }).get("wpl_library") ?? null;

test("a place is felt ahead of going as it last pressed this Body at each part of the day", () => {
  assert.equal(felt("quiet"), null, "a place was felt while ambience is not felt");
  configureWorldOrganismPolicy({ ...DEFAULT_ORGANISM_POLICY, enabledFamilies:[...DEFAULT_ORGANISM_POLICY.enabledFamilies, "sensory_load"] });
  try {
    assert.match(felt("quiet"), /too loud for you in the afternoon/u, "a lively afternoon did not press a Body that seeks quiet");
    assert.doesNotMatch(felt("quiet"), /morning/u, "a quiet morning pressed a Body that seeks quiet");
    assert.equal(felt("dimness"), null, "a lively room pressed a Body that turns only from glare");
    assert.match(felt("quiet", { loud:true }), /calm in the morning/u, "a calm morning was not felt as relief after a loud night");
  } finally { configureWorldOrganismPolicy(DEFAULT_ORGANISM_POLICY); }
});

// And where it is: the room World described on this stay reaches its Body's
// words, by the direction it inherited.
test("the room it is in reaches the Body's words by the direction it inherited", () => {
  const situation = { threadId:SELF, situationId:"sit_now", establishedAt:"2026-11-30T11:00:00.000Z" };
  const words = (orientation) => feltSocialBody(livedRegulationForLivedHistory({ thread:thread(orientation),
    livedNowStore:{ getPreviousSituation:() => null }, currentSituation:situation, asOf:"2026-11-30T12:00:00.000Z",
    experienceStore:{ listSocialInteractions:() => [], listAcceptedHumanMeetings:() => [], listReciprocalConversations:() => [],
      listSocialExposures:() => [], listEngagementReadings:() => [],
      listAmbience:() => [{ at:"2026-11-30T11:00:00.000Z", placeRef:"wpl_cafe", situationId:"sit_now",
        sound:"lively", crowding:"some", light:"bright", warmth:"mild" }] } }));
  configureWorldOrganismPolicy({ ...DEFAULT_ORGANISM_POLICY, enabledFamilies:[...DEFAULT_ORGANISM_POLICY.enabledFamilies, "sensory_load"] });
  try {
    assert.ok(words("quiet").some((line) => /noise/u.test(line)), "a lively room did not reach the words of a Body that seeks quiet");
    assert.ok(!words("dimness").some((line) => /noise|light/u.test(line)), "a lively room pressed a Body that turns only from glare");
  } finally { configureWorldOrganismPolicy(DEFAULT_ORGANISM_POLICY); }
});
