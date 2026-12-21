import test from "node:test";
import assert from "node:assert/strict";

import {
  OBSERVATORY_HOUSEHOLD_PERSONS_CONTRACT,
  PUBLIC_HOUSEHOLD_PERSONS_CONTRACT,
  projectObservatoryHouseholdPersons,
  projectPublicHouseholdPersons,
} from "../src/index.mjs";

function relationFixture(overrides = {}) {
  return {
    relationId: "lrel_0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
    revision: 1,
    threadId: "thr_person_proj_001",
    relatedParty: {
      partyId: "person_hh_111111111111111111111111",
      kind: "synthetic_ancestor",
      displayName: "Almaz Tadesse",
    },
    relationKind: "social_parent",
    geneticContributionRole: "none",
    factualRoleRefs: ["household_role:mother"],
    relationshipFacts: [
      "role: mother",
      "born: 1968",
      "occupation: tailor",
      "alive_at_entry: yes",
      "lives_at: Piassa",
      "circumstances: private medical worry",
    ],
    sourceReferences: ["evt_genesis_001"],
    validFrom: null,
    validTo: null,
    visibility: "public",
    status: "current",
    provenance: "genesis_created",
    recordedAt: "2026-12-21T12:00:00.000Z",
    ...overrides,
  };
}

test("household persons projector enforces ADR-0040 disclosure publicly, excludes retracted and live Threads, and preserves full Observatory inspection", () => {
  const publicMother = relationFixture();
  const privateBrother = relationFixture({
    relationId: "lrel_2222222222222222222222222222222222222222222222222222222222222222",
    relatedParty: {
      partyId: "person_hh_222222222222222222222222",
      kind: "unknown",
      displayName: "Dawit Bekele",
    },
    relationKind: "sibling",
    factualRoleRefs: ["household_role:younger_brother"],
    relationshipFacts: ["role: younger brother", "occupation: mechanic", "alive_at_entry: yes"],
    visibility: "private",
  });
  const retractedAunt = relationFixture({
    relationId: "lrel_3333333333333333333333333333333333333333333333333333333333333333",
    relatedParty: {
      partyId: "person_hh_333333333333333333333333",
      kind: "synthetic_ancestor",
      displayName: "Tigist",
    },
    relationKind: "ancestor",
    visibility: "public",
    status: "retracted",
  });
  const liveThreadFriend = relationFixture({
    relationId: "lrel_4444444444444444444444444444444444444444444444444444444444444444",
    relatedParty: {
      partyId: "thr_other_live_thread_002",
      kind: "thread",
      displayName: "Live Peer Thread",
    },
    relationKind: "social_contact",
    factualRoleRefs: ["friend"],
    visibility: "public",
  });

  const lifeRelations = [publicMother, privateBrother, retractedAunt, liveThreadFriend];

  // Public projection: ONLY public, current, non-live household persons, with private facts stripped
  const pub = projectPublicHouseholdPersons({ lifeRelations });
  assert.equal(pub.contract, PUBLIC_HOUSEHOLD_PERSONS_CONTRACT);
  assert.equal(pub.persons.length, 1);
  assert.equal(pub.persons[0].displayName, "Almaz Tadesse");
  assert.equal(pub.persons[0].householdRole, "mother");
  assert.equal(pub.persons[0].personStatus, "non_live_household_person");
  assert.equal(pub.persons[0].isLiveThread, false);
  assert.equal("occupation" in pub.persons[0], false, "private circumstances/facts must not leak publicly");

  // Observatory projection: includes public + private current household persons, excludes retracted & live Threads
  const obs = projectObservatoryHouseholdPersons({ lifeRelations });
  assert.equal(obs.contract, OBSERVATORY_HOUSEHOLD_PERSONS_CONTRACT);
  assert.equal(obs.persons.length, 2);
  assert.equal(obs.persons[0].occupation, "tailor");
  assert.equal(obs.persons[0].bornYear, 1968);
  assert.equal(obs.persons[0].aliveAtEntry, true);
  assert.equal(obs.persons[1].displayName, "Dawit Bekele");
  assert.equal(obs.persons[1].visibility, "private");
  assert.equal(obs.persons[1].householdRole, "younger brother");
});
