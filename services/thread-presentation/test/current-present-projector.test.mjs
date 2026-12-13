import assert from "node:assert/strict";
import test from "node:test";

import {
  THREAD_PUBLIC_PRESENT_VERSION,
  projectCurrentSituationPresent,
} from "../src/current-present-projector.mjs";
import {
  THREAD_PRESENTATION_STREAM_VERSION,
  normalizeThreadPresentationEventInput,
} from "#services/world-kernel/src/thread-presentation-stream-domain.mjs";
import {
  placeEpisodeRevisionRef,
} from "#services/world-kernel/src/situated-life-evidence.mjs";

const THREAD_ID = "thr_public_present_privacy_001";

function placeEpisode() {
  return {
    episodeId: "plce_public_present_cafe_001",
    revision: 1,
    threadId: THREAD_ID,
    episodeKind: "formative_presence",
    place: {
      placeId: "place_public_present_cafe_001",
      displayName: "Harbor café",
      countryCode: "IL",
      region: "Haifa District",
      locality: "Haifa",
      precision: "locality",
    },
    startAt: "2026-09-10T15:00:00Z",
    endAt: null,
    sourceReferences: ["evt_public_place_001"],
    visibility: "public",
    provenance: "thread_history",
    recordedAt: "2026-09-10T15:01:00Z",
  };
}

function relation({ relationId, partyId, displayName, visibility }) {
  return {
    relationId,
    revision: 1,
    threadId: THREAD_ID,
    relatedParty: { partyId, kind: "human_source", displayName },
    relationKind: "sibling",
    geneticContributionRole: "none",
    relationshipFacts: ["A real relationship fact that is not itself projected into the current scene."],
    sourceReferences: [`evt_${relationId}`],
    validFrom: "2020-01-01T00:00:00Z",
    validTo: null,
    visibility,
    provenance: "thread_history",
    recordedAt: "2026-09-10T15:02:00Z",
  };
}

test("A4 public present is a lossy scene, not a serialization of private current life", () => {
  const publicPlace = placeEpisode();
  const publicFriend = relation({
    relationId: "lrel_public_friend_001",
    partyId: "human_public_friend_001",
    displayName: "Ari Vale",
    visibility: "public",
  });
  const privateCaregiver = relation({
    relationId: "lrel_private_caregiver_001",
    partyId: "human_private_caregiver_001",
    displayName: "Maya's mother",
    visibility: "private",
  });

  const situation = {
    situationId: "sit_public_present_privacy_001",
    threadId: THREAD_ID,
    establishedAt: "2026-09-10T15:10:00Z",
    phase: "at_place",
    location: { kind: "place", placeRef: placeEpisodeRevisionRef(publicPlace) },
    mediatedContext: "Private family Zoom room",
    activity: "Sketching the boats moving through the harbor, to settle my mind before the call.",
    outwardActivity: "sketching",
    reason: "A required caregiver plan governs this moment and contains private care context.",
    participantRefs: [publicFriend.relatedParty.partyId, privateCaregiver.relatedParty.partyId],
    evidenceRefs: ["evt_private_world_evidence_001"],
    sourcePlanRefs: ["lplan_personal_private_001", "lplan_care_private_001"],
    resolution: {
      kind: "care_constraint",
      conflict: true,
      observedDivergence: true,
      governingPlanRef: "lplan_care_private_001",
      constrainedPlanRef: "lplan_personal_private_001",
      summary: "Private care-resolution reasoning must remain in the World/current-life view.",
    },
    provenance: "world_enacted",
  };

  const present = projectCurrentSituationPresent({
    currentSituation: situation,
    placeEpisodes: [publicPlace],
    lifeRelations: [publicFriend, privateCaregiver],
  });

  assert.deepEqual(present, {
    presentVersion: THREAD_PUBLIC_PRESENT_VERSION,
    situationId: situation.situationId,
    establishedAt: situation.establishedAt,
    phase: "at_place",
    location: {
      kind: "place",
      place: { displayName: "Harbor café", region: "Haifa District" },
    },
    mediatedContext: null,
    outwardActivity: "sketching",
    reason: null,
    participants: ["Ari Vale"],
    depictionMediaId: `media_present_${situation.situationId}`,
  });

  const publicJson = JSON.stringify(present);
  for (const privateValue of [
    "to settle my mind before the call",
    "Private family Zoom room",
    "required caregiver plan",
    "Maya's mother",
    "evt_private_world_evidence_001",
    "lplan_personal_private_001",
    "lplan_care_private_001",
    "Private care-resolution reasoning",
    "world_enacted",
  ]) {
    assert.equal(publicJson.includes(privateValue), false, `public present leaked ${privateValue}`);
  }

  const event = normalizeThreadPresentationEventInput({
    streamVersion: THREAD_PRESENTATION_STREAM_VERSION,
    eventId: "event_public_present_privacy_001",
    threadId: THREAD_ID,
    channelId: "channel_public_present_privacy_001",
    occurredAt: situation.establishedAt,
    emittedAt: "2026-09-10T15:10:01Z",
    kind: "present.updated",
    provenanceRef: situation.situationId,
    sourceReferences: [situation.situationId],
    payload: present,
  });
  assert.equal(event.payload.reason, null);
  assert.equal(event.payload.mediatedContext, null);
});
test("private residence has a public city, never a published street address",()=>{
  const privateResidence={...placeEpisode(),
    // Even a prior public history label must not override the current private
    // physical-location authority when World has one.
    visibility:"public",
    place:{...placeEpisode().place,
      displayName:"Private third-floor residence at 75 Hidden Street",
    },
  };
  const currentSituation={

      situationId:"sit_private_residence",
      threadId:THREAD_ID,
      establishedAt:"2026-10-14T04:00:00Z",
      phase:"at_place",
      location:{kind:"place",placeRef:placeEpisodeRevisionRef(privateResidence)},
      mediatedContext:null,
      activity:"Reading quietly.",
      wakefulness:"awake",
      reason:"I am resting.",
      participantRefs:[],evidenceRefs:["evt_private_home"],
      sourcePlanRefs:["lplan_home"],
      resolution:{kind:"personal_plan",conflict:false,observedDivergence:false,
        governingPlanRef:"lplan_home",constrainedPlanRef:null,summary:"At home"},
      provenance:"world_enacted",
  };
  const projected=projectCurrentSituationPresent({
    currentSituation,
    placeEpisodes:[privateResidence],
    coarsePlace:{displayName:"Haifa, Israel",region:null},
  });
  assert.equal(projected.location.place.displayName,"Haifa, Israel",
    "World-grounded locality was absent from the public present");
  assert.equal(JSON.stringify(projected).includes("75 Hidden Street"),false,
    "a private residential address appeared in the public present");
  const hidden=projectCurrentSituationPresent({
    currentSituation,placeEpisodes:[privateResidence],coarsePlace:null,
  });
  assert.equal(hidden.location.place,null,
    "hidden residence inherited an older public place disclosure");
});

test("a Thread at a real public venue is shown there by name, and nothing of its intention", () => {
  const present = projectCurrentSituationPresent({
    currentSituation:{ situationId:"sit_public_venue_001", threadId:"thr_public_venue", establishedAt:"2026-11-22T09:00:00Z",
      phase:"at_place", location:{ kind:"place", placeRef:"wpl_library" }, mediatedContext:null,
      activity:"Read, and decide whether to apply to the course", outwardActivity:"reading", reason:"x", participantRefs:[],
      evidenceRefs:["evt_1"], sourcePlanRefs:["lplan_1"], resolution:{ kind:"personal_plan", conflict:false, observedDivergence:false,
        governingPlanRef:"lplan_1", constrainedPlanRef:null, summary:"x" }, provenance:"world_enacted" },
    publicVenue:{ displayName:"Abrehot Library", locality:"Addis Ababa" },
  });
  assert.deepEqual(present.location, { kind:"place", place:{ displayName:"Abrehot Library", region:"Addis Ababa" } });
  assert.equal(present.outwardActivity, "reading");
  assert.equal(JSON.stringify(present).includes("decide whether to apply"), false, "the Thread's intention reached the public present");
});
