import assert from "node:assert/strict";
import test from "node:test";

import { URGE_FAMILY_BY_NAME } from "#core/src/inherited-urges.mjs";
import { dayOf, homeOf, householdOf, membersHomeAt } from "../src/household-presence.mjs";
import { socialContactEvidenceForLivedHistory } from "../src/lived-now-regulation.mjs";

// Who of a Thread's household is home, and family as company
// (docs/operations/lived-at-home-and-alone-design.md, A and B).
const ADDIS = "Africa/Addis_Ababa";
const relation = (name, facts) => ({ relationId:`lrel_${name}`, relationKind:"social_parent",
  relatedParty:{ partyId:`person_hh_${name}`, displayName:name, kind:"synthetic_ancestor" },
  relationshipFacts:[`role: ${facts.role}`, `occupation: ${facts.occupation}`, `alive_at_entry: ${facts.alive ?? "yes"}`,
    `lived_with_child: ${facts.lived ?? "yes"}`] });
const RELATIONS = [
  relation("Almaz", { role:"mother", occupation:"homemaker" }),
  relation("Tesfaye", { role:"father", occupation:"daily labourer" }),
  relation("Hanna", { role:"younger sister", occupation:"student" }),
  relation("Dawit", { role:"father, living separately", occupation:"driver", lived:"no" }),
  relation("Abebe", { role:"grandfather", occupation:"retired", alive:"no" }),
];

test("the household now: those alive at entry who lived with it, each with what takes them out by day", () => {
  assert.equal(dayOf("student and occasional domestic worker"), "works");
  assert.equal(dayOf("retired municipal labourer"), "home", "a past job is not a day out");
  assert.equal(dayOf("pharmacist"), "works", "any trade is a day out");
  assert.equal(dayOf("hairdresser"), "works");
  assert.equal(dayOf("secondary school student"), "studies");
  const stated = { ...relation("Selam", { role:"aunt", occupation:"pharmacist", lived:"no" }) };
  stated.relationshipFacts = [...stated.relationshipFacts, "lives_at_home: yes", "daily_schedule: home"];
  assert.deepEqual(householdOf([stated]).map((m) => [m.name, m.day]), [["Selam", "home"]], "the facts Genesis states come first");
  const members = householdOf(RELATIONS);
  assert.deepEqual(members.map((m) => [m.name, m.day]), [["Almaz", "home"], ["Tesfaye", "works"], ["Hanna", "studies"]]);
  assert.deepEqual(householdOf([{ relationId:"lrel_v3", relatedParty:{ partyId:"person_x" }, relationshipFacts:["Lives in the household."] }]), [],
    "relations without the childhood facts are left out");
});

test("one who grew up here but lives in another area of the city now is not home; a part of home is home", () => {
  const at = (name, livesAt) => ({ ...relation(name, { role:"sibling", occupation:"student" }),
    relationshipFacts:[...relation(name, { role:"sibling", occupation:"student" }).relationshipFacts, `lives_at: ${livesAt}`] });
  const homeNames = ["The family rents two rooms in a compound", "A long-established Lideta quarter near shops"];
  const here = householdOf([at("Meron", "Lideta, Addis Ababa"), at("Nahom", "Kolfe Keranio, Addis Ababa"),
    at("Sara", "The family home in Lideta, Addis Ababa"), at("Yonas", "Addisu Gebeya area, Gulele")], { homeNames });
  assert.deepEqual(here.map((m) => m.name), ["Meron", "Sara"]);
  const livedNowStore = { getPrivatePlace:(threadId, ref) => ref === "wpl_home" ? { timeZone:ADDIS } : null,
    getWorldPlace:(threadId, ref) => ({ wpl_yard:{ parentRef:"wpl_home" }, wpl_cafe:{ parentRef:"wpl_city" } })[ref] ?? null };
  assert.equal(homeOf({ threadId:"thr_x", placeRef:"wpl_yard", livedNowStore }).ref, "wpl_home", "the shared yard of home is home");
  assert.equal(homeOf({ threadId:"thr_x", placeRef:"wpl_cafe", livedNowStore }), null);
});

test("who is home follows the local hour and day: a weekday morning, an evening, a Sunday", () => {
  const members = householdOf(RELATIONS);
  const home = (at) => membersHomeAt(members, { at, timeZone:ADDIS }).map((m) => m.name);
  assert.deepEqual(home("2026-12-23T07:00:00.000Z"), ["Almaz"], "Wednesday 10:00 in Addis: only the homemaker");
  assert.deepEqual(home("2026-12-23T11:00:00.000Z"), ["Almaz", "Hanna"], "Wednesday 14:00: school is out");
  assert.deepEqual(home("2026-12-23T17:00:00.000Z"), ["Almaz", "Tesfaye", "Hanna"], "Wednesday 20:00: everyone");
  assert.deepEqual(home("2026-12-27T07:00:00.000Z"), ["Almaz", "Tesfaye", "Hanna"], "Sunday 10:00: everyone");
});

const locus = (variantId) => {
  const family = URGE_FAMILY_BY_NAME.get("social_contact");
  const variant = family.variants.find((item) => item.variantId === variantId);
  return { family:family.family, kind:family.kind, orientation:variant.orientation, positions:variant.positions };
};
const SELF = "thr_household_self";
const body = (variantId) => ({ threadId:SELF, genome:{ runtimeBaselines:{}, urgeProjection:[locus(variantId)] } });
const situation = (at, placeRef) => ({ threadId:SELF, situationId:`sit_${at.slice(11, 13)}`, establishedAt:at,
  location:{ kind:"place", placeRef }, wakefulness:"awake" });
// Wednesday: out at a café 11:00–15:00 Addis, then home until 21:00.
const DAY = [situation("2026-12-23T08:00:00.000Z", "wpl_cafe"), situation("2026-12-23T12:00:00.000Z", "wpl_home")];
const unmet = (thread, { household = RELATIONS, asOf = "2026-12-23T18:00:00.000Z" } = {}) => socialContactEvidenceForLivedHistory({
  threadId:SELF, currentSituation:DAY.at(-1), asOf, thread,
  livedNowStore:{
    getPreviousSituation:(threadId, before) => [...DAY].reverse().find((item) => item.establishedAt < before) ?? null,
    getWorldPlace:(threadId, placeRef) => placeRef === "wpl_home" ? { ref:placeRef } : { ref:placeRef, physicalVenue:{ ref:placeRef } },
    getPrivatePlace:(threadId, placeRef) => placeRef === "wpl_home" ? { timeZone:ADDIS } : null,
    listHousehold:() => household,
    listCurrentVenueSituations:() => [],
  },
  experienceStore:{
    listSocialInteractions:() => [], listAcceptedHumanMeetings:() => [], listReciprocalConversations:() => [],
    listSocialExposures:() => [], listOpenDoors:() => [],
  },
});

test("an evening at home with family eases the need for company, as being together does; alone at home it builds", () => {
  const closeness = unmet(body("social_contact_09"));
  assert.equal(closeness.observedUnmetHours, 0, "an evening with family left a Body that wants closeness lonely");
  assert.ok(closeness.evidenceRefs.some((ref) => ref.startsWith("lrel_")), "the household is not in the evidence");
  assert.equal(unmet(body("social_contact_09"), { household:[] }).observedUnmetHours, 10, "alone at home eased it");
  const talk = unmet(body("social_contact_07"));
  assert.equal(talk.observedUnmetHours, 8.5, "a Body that wants talk is eased only while family is there");
  assert.equal(talk.buildRate, 0.75);
});

test("a Body that wants closeness is eased at home as far as it is close to who is there: a mother of a lifetime, not a lodger met once", () => {
  const MOTHER = "world_person:person_hh_mother01";
  const evening = (days) => socialContactEvidenceForLivedHistory({
    threadId:SELF, currentSituation:DAY.at(-1), asOf:"2026-12-23T18:00:00.000Z", thread:body("social_contact_09"),
    livedNowStore:{
      getPreviousSituation:(threadId, before) => [...DAY].reverse().find((item) => item.establishedAt < before) ?? null,
      getWorldPlace:(threadId, placeRef) => placeRef === "wpl_home" ? { ref:placeRef } : { ref:placeRef, physicalVenue:{ ref:placeRef } },
      getPrivatePlace:(threadId, placeRef) => placeRef === "wpl_home" ? { timeZone:ADDIS } : null,
      listHousehold:() => [], listCurrentVenueSituations:() => [],
      listWorldPeopleAtHere:() => [{ personId:"person_hh_mother01" }],
      listPresentWorldPeople:() => [{ personId:"person_hh_mother01", entityRef:MOTHER, displayName:"Almaz", role:"mother", holds:[] }],
    },
    experienceStore:{
      listSocialInteractions:() => [], listAcceptedHumanMeetings:() => [], listReciprocalConversations:() => [],
      listSocialExposures:() => [], listOpenDoors:() => [], listPerceivedRegard:() => [], heardEncounters:() => [],
      // Days lived with her, as the World keeps them (stretches featuring her).
      listRecentOccurrenceStories:() => Array.from({ length:days }, (_, i) => ({ encounterId:`enc_${i}`,
        occurredAt:new Date(Date.parse("2026-12-22T18:00:00.000Z") - i * 86_400_000).toISOString(),
        story:{ beats:[{ kind:"stretch", text:"x", featuring:[MOTHER] }] } })),
    },
  }).observedUnmetHours;
  const close = evening(40), barely = evening(1);
  assert.ok(close < barely, `close ${close} barely ${barely}: closeness eased by bond, not mere presence`);
  assert.ok(barely <= 10 && close > 0, "neither alone, nor fully together by presence alone");
});
