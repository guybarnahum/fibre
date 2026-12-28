import assert from "node:assert/strict";
import test from "node:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";

import { openWorldStore } from "../src/persistence.mjs";
import { openLivedNowStore } from "../src/lived-now-store.mjs";
import { openLivedExperienceStore } from "../src/lived-experience-store.mjs";
import { openSituatedLifeStore } from "../src/situated-life-store.mjs";
import { admitChildhoodPlaces } from "../src/childhood-places.mjs";
import { admitChildhoodHouseholdRelations } from "../src/childhood-household-relations.mjs";
import { resolveWorldPlace } from "../src/live-world-geography.mjs";
import { admitNeighbourhoodCommonPlaces } from "../src/neighbourhood-places.mjs";
import {
  admitHouseholdWorldPeople,
  NEIGHBOURHOOD_PEOPLE_SCHEMA,
  windowsWithinOpeningHours,
} from "../src/world-people-store.mjs";
import { householdHomeWith } from "../src/household-presence.mjs";
import { createBodyReadCache } from "../src/body-read-cache.mjs";
import {
  doorsForEntity,
  encountersOf,
  ENTITY_KINDS,
  isWorldPersonEntity,
  NON_MET_DOORS,
  normalizeEntity,
} from "../src/encounters.mjs";
import { createEncounterVisualization } from "../src/lived-encounter-visualization.mjs";
import { retractThreadForPilotReGenesis } from "../src/thread-re-genesis-retraction.mjs";
import { bondOf, regardOfOther } from "../src/social-body.mjs";
import { peopleHere } from "../src/world-people-perception.mjs";
import { readableHeardEntity } from "../src/happenings.mjs";
import { livedPlanId, livedSituationId } from "../src/lived-now.mjs";
import { installedWorldStateStorage } from "./support/world-state-storage-fixture.mjs";
import { SYNTHETIC_THREAD_ROSTER } from "../../../tools/test-infra/synthetic-threads.mjs";
import { readNeighbourhoodPlacesForCandidate } from "../../../tools/world/load-neighbourhood-places.mjs";
import {
  admitNeighbourhoodPeopleRecord,
  ensureCohortHouseholdWorldPeople,
  loadNeighbourhoodPeopleIntoDatabase,
} from "../../../tools/world/load-world-people.mjs";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const MINA = JSON.parse(readFileSync(path.join(REPO_ROOT, "fixtures/threads/mina.thread.json"), "utf8"));
const AT = "2026-12-22T09:00:00.000Z";
const ADDIS_GEO = Object.freeze({
  locality: "Addis Ababa",
  country: "Ethiopia",
  countryCode: "ET",
  lat: 9.03,
  long: 38.74,
  timeZone: "Africa/Addis_Ababa",
  evidenceRef: "fixture:addis-city",
});

function seedThread(worldStore, threadId, name) {
  const thread = structuredClone(MINA);
  thread.threadId = threadId;
  thread.identity.name = name;
  thread.provenance.lastEventId = `evt_${threadId}`;
  worldStore.seedThread(thread);
  return worldStore.getThread(threadId);
}

function enactAtPlace(livedNow, thread, placeRef, { startAt, endAt, activity = "At home." }) {
  const planId = livedPlanId({ subjectThreadId: thread.threadId, kind: "personal", authoredAt: startAt });
  livedNow.recordPlan({
    planId,
    kind: "personal",
    subjectThreadId: thread.threadId,
    owner: { partyId: thread.threadId, kind: "thread" },
    authoredAt: startAt,
    horizonStart: startAt,
    horizonEnd: endAt,
    sourceReferences: [thread.provenance.lastEventId, placeRef],
    cognition: { provider: "fixture", modelId: "world-people-test", providerRequestId: null },
    stops: [{
      startAt,
      endAt,
      physicalPlaceRef: placeRef,
      mediatedContext: null,
      activity,
      outwardActivity: "at home",
      wakefulness: "awake",
      purpose: "Stay.",
      companionRefs: [],
      travelFromPrevious: null,
    }],
  });
  return livedNow.enactCurrentSituation({
    situationId: livedSituationId({ threadId: thread.threadId, at: startAt }),
    threadId: thread.threadId,
    establishedAt: startAt,
    observation: {
      phase: "at_place",
      location: { kind: "place", placeRef },
      mediatedContext: null,
      activity,
      outwardActivity: "at home",
      wakefulness: "awake",
      reason: "Stay.",
      participantRefs: [],
      evidenceRefs: [thread.provenance.lastEventId, placeRef],
    },
  });
}

test("world_person entity namespace, household World people admission (authored and derived-backfill), unified presentAtHere with door privacy, and dated facts", () => {
  // 1. Entity namespace & opaque-ID safety.
  assert.ok(ENTITY_KINDS.includes("world_person"));
  const wp = normalizeEntity("world_person:person_hh_0123456789abcdef01234567");
  assert.equal(wp.kind, "world_person");
  assert.equal(wp.personId, "person_hh_0123456789abcdef01234567");
  assert.deepEqual(doorsForEntity({ experienceStore: null, threadId: "thr_x", entity: wp.ref, at: AT }), NON_MET_DOORS);
  assert.equal(readableHeardEntity("world_person:person_hh_0123456789abcdef01234567"), "someone you heard about");
  assert.equal(readableHeardEntity("person_pl_0123456789abcdef01234567"), "someone you heard about");

  const dir = mkdtempSync(path.join(os.tmpdir(), "fibre-world-people-"));
  const dbPath = path.join(dir, "world.sqlite");
  const storage = installedWorldStateStorage(dbPath);
  const worldStore = openWorldStore(storage);
  const livedNow = openLivedNowStore(storage);
  const experience = openLivedExperienceStore(storage);
  const situatedLife = openSituatedLifeStore(storage);
  const db = new DatabaseSync(dbPath);

  try {
    resolveWorldPlace(db, { name: "Addis Ababa", country: "Ethiopia", kind: "city", geography: ADDIS_GEO });
    const host = seedThread(worldStore, "thr_wp_host", SYNTHETIC_THREAD_ROSTER[0].name);
    const guest = seedThread(worldStore, "thr_wp_guest", SYNTHETIC_THREAD_ROSTER[1].name);

    const household = {
      strata: { subCity: "Kirkos" },
      home: {
        subCityName: "Kirkos",
        neighbourhoodName: "Kazanchis",
        shortLabel: "the compound house in Kazanchis",
        scale: "compound",
      },
      members: [
        {
          name: "Alemnesh Tadesse",
          role: "mother",
          birthYear: 1974,
          occupation: "homemaker",
          aliveAtEntry: true,
          livesAtHome: true,
          dailySchedule: "home",
          manner: "quiet, quick to put the kettle on",
          presenceWindows: [{ days: [0, 1, 2, 3, 4, 5, 6], from: "06:00", to: "22:30" }],
          holds: [{ claim: "A neighbour's business is not ours to repeat in the street.", concerns: ["respect_and_standing", "family_and_care"] }],
        },
        {
          name: "Girma Tadesse",
          role: "older brother",
          birthYear: 1998,
          occupation: "auto mechanic",
          aliveAtEntry: true,
          livesAtHome: true,
          dailySchedule: "works",
          // No authored presenceWindows -> stamped derived-backfill!
          holds: [{ claim: "Work pays only when you guard your own tools.", concerns: ["work_and_craft", "money_and_property"] }],
        },
        {
          name: "Selamawit Tadesse",
          role: "older sister",
          birthYear: 1995,
          occupation: "nurse",
          aliveAtEntry: true,
          livesAtHome: false,
        },
      ],
    };

    const places = admitChildhoodPlaces({
      database: db,
      situatedLifeStore: situatedLife,
      experienceStore: experience,
      threadId: host.threadId,
      birthPlace: "Addis Ababa, Ethiopia",
      household,
      sourceReferences: [host.provenance.lastEventId],
      recordedAt: AT,
    });
    const rels = admitChildhoodHouseholdRelations({
      situatedLifeStore: situatedLife,
      threadId: host.threadId,
      household,
      sourceReferences: [host.provenance.lastEventId],
      recordedAt: AT,
    });
    const admitted = admitHouseholdWorldPeople({
      database: db,
      threadId: host.threadId,
      homePlaceRef: places.home.ref,
      household,
      householdRelations: rels,
      sourceReferences: [host.provenance.lastEventId],
      recordedAt: AT,
    });

    // Only living at-home members are admitted (Selamawit lives away -> excluded).
    assert.equal(admitted.people.length, 2);
    const mother = admitted.people.find((p) => p.displayName === "Alemnesh Tadesse");
    const brother = admitted.people.find((p) => p.displayName === "Girma Tadesse");
    assert.equal(mother.presenceSource, "authored");
    assert.equal(brother.presenceSource, "derived-backfill");
    assert.equal(mother.holds.length, 1);
    assert.ok(mother.sourceRelationId, "linked to childhood life_relation_records");
    assert.equal(mother.entityRef, `world_person:${mother.personId}`);

    // Regard recorded for household person_hh_* maps to world_person:*, not human:*.
    experience.recordPerceivedRegard({
      regardId: "reg_wp_1",
      threadId: host.threadId,
      personThreadId: mother.personId,
      act: "credited",
      actorThreadId: mother.personId,
      account: "Mother praised the repaired latch.",
      evidenceRefs: [host.provenance.lastEventId],
      sourceRef: host.provenance.lastEventId,
      asOf: "2026-12-22T10:00:00.000Z",
    });
    const storedRow = db.prepare("SELECT by_ref FROM thread_happenings WHERE happening_id='reg_wp_1'").get();
    assert.equal(storedRow?.by_ref, `world_person:${mother.personId}`, "household regard uses world_person: namespace");

    // Dated append-only World facts attach to present World people.
    livedNow.appendWorldPersonFact({
      personId: mother.personId,
      at: "2026-12-22T08:00:00.000Z",
      fact: "Knee has been stiff since the morning walk from market.",
      sourceRef: "wp_turn_1",
      recordedAt: "2026-12-22T08:00:00.000Z",
    });

    // Enact Host at home and attest private home; evaluate presentAtHere at 20:00 local (17:00 UTC, Tuesday Dec 22).
    const hostSit = enactAtPlace(livedNow, host, places.home.ref, {
      startAt: "2026-12-22T16:30:00.000Z",
      endAt: "2026-12-22T19:00:00.000Z",
    });
    livedNow.admitPrivatePlace({
      threadId: host.threadId,
      placeRef: places.home.ref,
      specificPlace: "the compound house in Kazanchis",
      streetAddress: "14 Kazanchis Lane",
      locality: "Addis Ababa",
      country: "Ethiopia",
      countryCode: "ET",
      lat: 9.015,
      long: 38.768,
      timeZone: "Africa/Addis_Ababa",
      evidenceRef: host.provenance.lastEventId,
      publicGranularity: "city",
    });

    const eveningAt = "2026-12-22T17:00:00.000Z"; // 20:00 Addis time (UTC+3)
    const cache = createBodyReadCache();
    const evening = livedNow.presentAtHere({
      hereRef: places.home.ref,
      at: eveningAt,
      viewerThreadId: host.threadId,
      cache,
    });
    assert.equal(evening.threads.length, 1);
    assert.equal(evening.worldPeople.length, 2, "both mother (authored) and brother (evening derived-backfill) are home at 20:00 local");
    const motherHere = evening.worldPeople.find((p) => p.personId === mother.personId);
    assert.equal(motherHere.sourceRelationId, mother.sourceRelationId);
    assert.equal(motherHere.sourcePartyId, mother.personId);
    assert.equal(motherHere.recentFacts.length, 1);
    assert.ok(cache.placePeople.has(places.home.ref), "world_people reads cached in BodyReadCache.placePeople");

    // householdHomeWith reads from world_people and returns matching person/relation refs.
    const homeWith = householdHomeWith({
      threadId: host.threadId,
      situation: hostSit,
      at: eveningAt,
      livedNowStore: livedNow,
      cache,
    });
    assert.equal(homeWith.length, 2);
    assert.ok(homeWith.some((m) => m.entityRef === mother.entityRef && m.relationRef === mother.sourceRelationId));

    // Privacy + N1 door: guest standing outside a closed door sees 0 household World people;
    // once Host opens the door, guest sees both Host and household World people!
    livedNow.learnPrivatePlace({
      threadId: guest.threadId,
      placeRef: places.home.ref,
      learnedHow: "told",
      learnedFromThreadId: host.threadId,
      sourceRef: "enc_told_1",
      learnedAt: "2026-12-22T16:00:00.000Z",
    });
    const guestSit = enactAtPlace(livedNow, guest, places.home.ref, {
      startAt: "2026-12-22T16:50:00.000Z",
      endAt: "2026-12-22T18:30:00.000Z",
    });
    const guestOutside = livedNow.presentAtHere({
      hereRef: places.home.ref,
      at: eveningAt,
      viewerThreadId: guest.threadId,
    });
    assert.equal(guestOutside.worldPeople.length, 0, "visitor at a closed door cannot see private household World people");

    livedNow.recordPrivateDoorDecision({
      placeRef: places.home.ref,
      visitorThreadId: guest.threadId,
      visitorSituationId: guestSit.situationId,
      visitSince: guestSit.establishedAt,
      outcome: "opened",
      decidedByKind: "host",
      decidedByRef: host.threadId,
      decidedAt: "2026-12-22T16:55:00.000Z",
    });
    const guestInside = livedNow.presentAtHere({
      hereRef: places.home.ref,
      at: eveningAt,
      viewerThreadId: guest.threadId,
    });
    assert.equal(guestInside.threads.length, 2, "admitted guest sees both Threads inside");
    assert.equal(guestInside.worldPeople.length, 2, "admitted guest sees household World people inside");

    // Re-genesis epoch hides prior-epoch household World people without deleting rows.
    experience.recordLifeEpoch({
      threadId: host.threadId,
      startedAt: "2026-12-23T00:00:00.000Z",
      reason: "pilot_re_genesis",
      recordedAt: "2026-12-23T00:00:00.000Z",
    });
    assert.equal(
      livedNow.listWorldPeopleAtHere({ hereRef: places.home.ref, viewerThreadId: host.threadId }).length,
      0,
      "pre-epoch household World people are clamped after re-genesis",
    );
  } finally {
    db.close();
    situatedLife.close();
    experience.close();
    livedNow.close();
    worldStore.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("sibling neighbourhood people loader validates openingHours, backfill reads lab candidates, and structured neighbourhood guards hold", () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "fibre-world-people-loader-"));
  const dbPath = path.join(dir, "world.sqlite");
  const storage = installedWorldStateStorage(dbPath);
  const worldStore = openWorldStore(storage);
  const livedNow = openLivedNowStore(storage);
  const experience = openLivedExperienceStore(storage);
  const situatedLife = openSituatedLifeStore(storage);
  const db = new DatabaseSync(dbPath);

  try {
    resolveWorldPlace(db, { name: "Addis Ababa", country: "Ethiopia", kind: "city", geography: ADDIS_GEO });
    const visitor = seedThread(worldStore, "thr_wpl_v1", SYNTHETIC_THREAD_ROSTER[2].name);

    const placeRecord = {
      schema: "fibre.neighbourhood-places.v1",
      neighbourhood: "Kazanchis",
      subCity: "Kirkos",
      locality: "Addis Ababa",
      country: "Ethiopia",
      countryCode: "ET",
      mapPrecision: "neighbourhood",
      evidence: "fixture:kazanchis",
      places: [{
        displayName: "Kazanchis buna corner",
        kind: "coffee house",
        neighbourhood: "Kazanchis",
        description: "Low wooden benches beside a charcoal brazier.",
        affordances: ["drink coffee", "talk with neighbours"],
        openingHours: [{ days: [0, 1, 2, 3, 4, 5, 6], from: "07:00", to: "20:00" }],
        properName: false,
        evidenceRef: null,
      }],
    };

    // N0 review #2: missing recordedAt fails closed (no literal "2026-01-01" fallback).
    assert.throws(
      () => admitNeighbourhoodCommonPlaces({ database: db, record: placeRecord }),
      /requires recordedAt/u,
    );

    // N0 review #1: readNeighbourhoodPlacesForCandidate uses structured fields only.
    assert.equal(
      readNeighbourhoodPlacesForCandidate({
        civil: { birthPlace: "UnknownTown, UnknownCountry" },
        household: { home: { neighbourhood: "A long prose sentence about Kazanchis." } },
      }, { root: dir }),
      null,
    );

    const admittedPlaces = admitNeighbourhoodCommonPlaces({
      database: db,
      record: placeRecord,
      threadIds: [visitor.threadId],
      recordedAt: AT,
    });
    const bunaVenueRef = admittedPlaces.commonPlaces[0].physicalVenue.ref;

    // Opening-hours check rejects a regular scheduled past closing time.
    assert.equal(
      windowsWithinOpeningHours(
        [{ days: [1, 2, 3], from: "08:00", to: "19:00" }],
        [{ days: [0, 1, 2, 3, 4, 5, 6], from: "07:00", to: "20:00" }],
      ),
      true,
    );
    assert.equal(
      windowsWithinOpeningHours(
        [{ days: [1], from: "19:00", to: "22:00" }],
        [{ days: [0, 1, 2, 3, 4, 5, 6], from: "07:00", to: "20:00" }],
      ),
      false,
    );
    assert.throws(
      () => admitNeighbourhoodPeopleRecord({
        database: db,
        recordedAt: AT,
        record: {
          schema: NEIGHBOURHOOD_PEOPLE_SCHEMA,
          neighbourhood: "Kazanchis",
          subCity: "Kirkos",
          locality: "Addis Ababa",
          country: "Ethiopia",
          countryCode: "ET",
          evidence: "fixture:kazanchis-people",
          people: [{
            placeDisplayName: "Kazanchis buna corner",
            displayName: "Late Regular",
            role: "customer",
            presenceWindows: [{ days: [1], from: "20:30", to: "22:00" }],
          }],
        },
      }),
      /outside .* openingHours/u,
    );

    // Valid sibling `<neighbourhood>.people.json` loads idempotently and appears in `presentAtHere`.
    const peopleDir = path.join(dir, "data/world/places/addis-ababa/kirkos");
    mkdirSync(peopleDir, { recursive: true });
    writeFileSync(
      path.join(peopleDir, "kazanchis.people.json"),
      JSON.stringify({
        schema: NEIGHBOURHOOD_PEOPLE_SCHEMA,
        neighbourhood: "Kazanchis",
        subCity: "Kirkos",
        locality: "Addis Ababa",
        country: "Ethiopia",
        countryCode: "ET",
        evidence: "fixture:kazanchis-people",
        people: [{
          placeDisplayName: "Kazanchis buna corner",
          displayName: "Tigist Bekele",
          role: "coffee roaster",
          manner: "brisk with the jebena, remembers everyone's sugar",
          presenceWindows: [{ days: [1, 2, 3, 4, 5, 6], from: "07:30", to: "18:00" }],
          holds: [{ claim: "Good beans need patience, not gas.", concerns: ["work_and_craft"] }],
        }],
      }, null, 2),
    );
    const loaded = loadNeighbourhoodPeopleIntoDatabase({ database: db, root: dir, recordedAt: AT });
    assert.equal(loaded.length, 1);
    assert.equal(loaded[0].peopleCount, 1);

    // Tuesday 10:00 Addis time (07:00 UTC) -> Tigist is present at buna corner!
    const morning = livedNow.presentAtHere({
      hereRef: bunaVenueRef,
      at: "2026-12-22T07:00:00.000Z",
      viewerThreadId: visitor.threadId,
    });
    assert.equal(morning.worldPeople.length, 1);
    assert.equal(morning.worldPeople[0].displayName, "Tigist Bekele");
    assert.equal(morning.worldPeople[0].visibility, "public");
    assert.equal(morning.worldPeople[0].presenceSource, "authored");

    // Tuesday 21:00 Addis time (18:00 UTC) -> Tigist has gone home.
    const late = livedNow.presentAtHere({
      hereRef: bunaVenueRef,
      at: "2026-12-22T18:00:00.000Z",
      viewerThreadId: visitor.threadId,
    });
    assert.equal(late.worldPeople.length, 0);

    // $0 lab backfill admits household World people from candidates.json.
    const labDir = path.join(dir, "lab");
    mkdirSync(labDir, { recursive: true });
    admitChildhoodPlaces({
      database: db,
      situatedLifeStore: situatedLife,
      experienceStore: experience,
      threadId: visitor.threadId,
      birthPlace: "Addis Ababa, Ethiopia",
      household: {
        strata: { subCity: "Kirkos" },
        home: { subCityName: "Kirkos", neighbourhoodName: "Kazanchis", shortLabel: "the rooms in Kazanchis", scale: "dwelling" },
      },
      sourceReferences: [visitor.provenance.lastEventId],
      recordedAt: AT,
    });
    writeFileSync(
      path.join(labDir, "candidates.json"),
      JSON.stringify([{
        threadId: visitor.threadId,
        household: {
          members: [{
            name: "Berhanu Alemu",
            role: "grandfather",
            birthYear: 1948,
            occupation: "retired clerk",
            aliveAtEntry: true,
            livesAtHome: true,
            dailySchedule: "home",
            holds: [{ claim: "The old municipal register never lost a page.", concerns: ["honesty_and_truth"] }],
          }],
        },
      }]),
    );
    const backfilled = ensureCohortHouseholdWorldPeople({
      database: db,
      situatedLifeStore: situatedLife,
      labDir,
      threadIds: [visitor.threadId],
      root: dir,
      recordedAt: AT,
    });
    assert.equal(backfilled.households.length, 1);
    assert.equal(backfilled.households[0].peopleTotal, 1);
    assert.equal(backfilled.households[0].created, 1);
  } finally {
    db.close();
    situatedLife.close();
    experience.close();
    livedNow.close();
    worldStore.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("world_person encountersOf, normalized perceived regard, listPresentWorldPeople limit/timeZone fallback, and epoch-clamped listRecentOccurrenceStories work end to end", () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "fibre-world-people-encounters-"));
  const dbPath = path.join(dir, "world.sqlite");
  const storage = installedWorldStateStorage(dbPath);
  const worldStore = openWorldStore(storage);
  const livedNow = openLivedNowStore(storage);
  const experience = openLivedExperienceStore(storage);
  const situatedLife = openSituatedLifeStore(storage);
  const db = new DatabaseSync(dbPath);

  try {
    const thread = seedThread(worldStore, "thr_wpl_enc1", SYNTHETIC_THREAD_ROSTER[3].name);
    resolveWorldPlace(db, { name: "Addis Ababa", country: "Ethiopia", kind: "city", geography: ADDIS_GEO });

    // Admit home + 3 household members to prove limit and timeZone: null fallback.
    const admitted = admitChildhoodPlaces({
      database: db,
      situatedLifeStore: situatedLife,
      experienceStore: experience,
      threadId: thread.threadId,
      birthPlace: "Addis Ababa, Ethiopia",
      household: {
        strata: { subCity: "Kirkos" },
        home: { subCityName: "Kirkos", neighbourhoodName: "Kazanchis", shortLabel: "the rooms in Kazanchis", scale: "dwelling" },
      },
      sourceReferences: [thread.provenance.lastEventId],
      recordedAt: AT,
    });
    const hh = admitHouseholdWorldPeople({
      database: db,
      threadId: thread.threadId,
      homePlaceRef: admitted.home.ref,
      household: {
        members: [
          { name: "Almaz Tadesse", role: "mother", aliveAtEntry: true, livesAtHome: true, dailySchedule: "home" },
          { name: "Dawit Bekele", role: "uncle", aliveAtEntry: true, livesAtHome: true, dailySchedule: "home" },
          { name: "Rahel Girma", role: "aunt", aliveAtEntry: true, livesAtHome: true, dailySchedule: "home" },
        ],
      },
      sourceReferences: [thread.provenance.lastEventId],
      recordedAt: AT,
    });
    assert.equal(hh.people.length, 3);
    const almaz = hh.people.find((p) => p.displayName === "Almaz Tadesse");
    assert.ok(almaz);
    assert.equal(isWorldPersonEntity(almaz.entityRef), true);
    assert.equal(isWorldPersonEntity("thread:thr_123"), false);

    // 1. listPresentWorldPeople falls back to resolveHereTimeZone when timeZone is null, and respects limit.
    const cache = createBodyReadCache();
    const capped = livedNow.listPresentWorldPeople({
      hereRef: admitted.home.ref,
      at: "2026-12-22T10:00:00.000Z",
      timeZone: null,
      viewerThreadId: thread.threadId,
      limit: 2,
      cache,
    });
    assert.equal(capped.length, 2);
    assert.equal(cache.placePeople.get(`tz\0${admitted.home.ref}`), "Africa/Addis_Ababa");

    // Establish a situation so stories & attention can be recorded.
    const sit = enactAtPlace(livedNow, thread, admitted.home.ref, {
      startAt: AT,
      endAt: "2026-12-22T20:00:00.000Z",
      activity: "Resting at home.",
    });
    const sitId = sit.situationId;

    const recordFeaturingStory = (occurredAt, text, noticed) => {
      const story = {
        storyVersion: "encounter-story-v0.1",
        beats: [{ actorThreadId: null, kind: "occurrence", text, featuring: [almaz.entityRef] }],
      };
      const enc = experience.recordEncounterStory({
        occurredAt,
        threadPresence: [{ threadId: thread.threadId, situationId: sitId }],
        story,
        visualization: createEncounterVisualization({
          occurredAt,
          scene: "At home.",
          story,
          sourceReferences: [sitId],
          depictedThreadRefs: [],
        }),
      });
      if (noticed) {
        experience.recordThreadEncounterAttention({
          threadId: thread.threadId,
          encounterRef: enc.encounterId,
          situationId: sitId,
          occurredAt,
          outcome: "noticed",
          experienceText: `Noticed: ${text}`,
        });
      }
      return enc;
    };

    // Pre-epoch story (before re-genesis at 2026-12-22T09:00:00.000Z) vs post-epoch noticed + unnoticed stories.
    recordFeaturingStory("2026-12-21T10:00:00.000Z", "Pre-epoch morning scene with Almaz.", true);
    retractThreadForPilotReGenesis({
      storage,
      threadId: thread.threadId,
      retractedAt: "2026-12-22T00:00:00.000Z",
    });
    const postNoticed = recordFeaturingStory("2026-12-22T11:00:00.000Z", "Almaz set the kettle beside the charcoal.", true);
    recordFeaturingStory("2026-12-22T12:00:00.000Z", "Almaz stepped across the yard unnoticed.", false);

    // 2. listRecentOccurrenceStories clamps at threadLifeEpoch and supports noticedOnly.
    const allPost = experience.listRecentOccurrenceStories(thread.threadId, {
      since: "2026-12-10T00:00:00.000Z",
      until: "2026-12-22T18:00:00.000Z",
      limit: 24,
    });
    assert.equal(allPost.length, 2, "pre-epoch story must be clamped out");
    const noticedPost = experience.listRecentOccurrenceStories(thread.threadId, {
      since: "2026-12-10T00:00:00.000Z",
      until: "2026-12-22T18:00:00.000Z",
      limit: 24,
      noticedOnly: true,
    });
    assert.equal(noticedPost.length, 1);
    assert.equal(noticedPost[0].encounterId, postNoticed.encounterId);

    // 3. Perceived regard normalizes bare person_hh_* and canonical world_person:* keys identically.
    experience.recordPerceivedRegard({
      regardId: "reg_wp_bare",
      threadId: thread.threadId,
      personThreadId: almaz.personId,
      act: "credited",
      actorThreadId: almaz.personId,
      account: "Almaz spoke warmly of my careful work.",
      evidenceRefs: ["exp_wp_1"],
      sourceRef: postNoticed.encounterId,
      asOf: "2026-12-22T11:30:00.000Z",
    });
    experience.recordPerceivedRegard({
      regardId: "reg_wp_prefixed",
      threadId: thread.threadId,
      personThreadId: almaz.entityRef,
      act: "corrected",
      actorThreadId: almaz.entityRef,
      account: "Almaz corrected how I stacked the plates.",
      evidenceRefs: ["exp_wp_2"],
      sourceRef: "exp_wp_2",
      asOf: "2026-12-22T13:00:00.000Z",
    });
    const byPrefixed = experience.listPerceivedRegard(thread.threadId, almaz.entityRef, { before: "2026-12-22T18:00:00.000Z" });
    const byBare = experience.listPerceivedRegard(thread.threadId, almaz.personId, { before: "2026-12-22T18:00:00.000Z" });
    assert.equal(byPrefixed.length, 2);
    assert.equal(byBare.length, 2);
    assert.ok(byPrefixed.every((r) => r.personThreadId === almaz.entityRef && r.actorThreadId === almaz.entityRef));

    // Hearsay about a World person also joins encountersOf cleanly.
    experience.recordHeardEncounter({
      threadId: thread.threadId,
      entity: almaz.entityRef,
      tellerThreadId: "thr_teller",
      at: "2026-12-22T14:00:00.000Z",
      tone: 0.4,
      happened: "helped",
      sourceRef: "story_heard_wp_1",
    });

    // 4. encountersOf returns witnessed + met + told_about chronologically without crowding listLiveHappenings.
    const encs = encountersOf({
      experienceStore: experience,
      livedNowStore: livedNow,
      threadId: thread.threadId,
      entity: almaz.entityRef,
      at: "2026-12-22T18:00:00.000Z",
    });
    assert.deepEqual(
      encs.map((e) => e.channel),
      ["witnessed", "met", "met", "told_about"],
    );
    assert.equal(experience.listLiveHappenings(thread.threadId, null, {
      since: "2026-12-22T00:00:00.000Z",
      before: "2026-12-22T18:00:00.000Z",
    }).length, 0, "sightings and regard must not crowd reading='live' happenings");
  } finally {
    db.close();
    situatedLife.close();
    experience.close();
    livedNow.close();
    worldStore.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("admitted household childhoodHistory gives real day-1 regard, trust, warmth, and bond through regardOfOther and continues into adult life", () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "fibre-world-people-childhood-"));
  const dbPath = path.join(dir, "world.sqlite");
  const storage = installedWorldStateStorage(dbPath);
  const worldStore = openWorldStore(storage);
  const livedNow = openLivedNowStore(storage);
  const experience = openLivedExperienceStore(storage);
  const situatedLife = openSituatedLifeStore(storage);
  const db = new DatabaseSync(dbPath);

  try {
    const thread = seedThread(worldStore, "thr_wpl_ch1", SYNTHETIC_THREAD_ROSTER[4].name);
    resolveWorldPlace(db, { name: "Addis Ababa", country: "Ethiopia", kind: "city", geography: ADDIS_GEO });
    const home = admitChildhoodPlaces({
      database: db,
      situatedLifeStore: situatedLife,
      experienceStore: experience,
      threadId: thread.threadId,
      birthPlace: "Addis Ababa, Ethiopia",
      household: {
        strata: { subCity: "Kirkos" },
        home: { subCityName: "Kirkos", neighbourhoodName: "Kazanchis", shortLabel: "the rooms in Kazanchis", scale: "dwelling" },
      },
      sourceReferences: [thread.provenance.lastEventId],
      recordedAt: AT,
    }).home;

    // 1. First admit without childhoodHistory (older lab state), then backfill via ensureCohortHouseholdWorldPeople.
    const labDir = path.join(dir, "lab");
    mkdirSync(labDir, { recursive: true });
    const warmHistory = {
      stays: [{ from: "2002-05-06T12:00:00.000Z", to: "2026-12-22T00:00:00.000Z" }],
      met: [{ at: "2026-12-10T14:00:00.000Z", turns: 5 }],
      regard: [
        { at: "2026-10-01T12:00:00.000Z", act: "credited", by: "them", witnesses: 1 },
        { at: "2026-11-15T12:00:00.000Z", act: "asked_advice", by: "them", witnesses: 0 },
        { at: "2026-12-15T12:00:00.000Z", act: "gave_way", by: "them", witnesses: 2 },
      ],
      acts: [
        { at: "2026-11-20T12:00:00.000Z", act: "kept", by: "them", door: "care" },
      ],
    };
    const strainedHistory = {
      stays: [{ from: "2002-05-06T12:00:00.000Z", to: "2026-12-22T00:00:00.000Z" }],
      met: [{ at: "2026-12-10T14:00:00.000Z", turns: 5 }],
      regard: [
        { at: "2026-10-01T12:00:00.000Z", act: "overlooked", by: "them", witnesses: 1 },
        { at: "2026-11-15T12:00:00.000Z", act: "corrected_publicly", by: "them", witnesses: 2 },
        { at: "2026-12-15T12:00:00.000Z", act: "left_out", by: "them", witnesses: 1 },
      ],
      acts: [],
    };

    const initial = admitHouseholdWorldPeople({
      database: db,
      threadId: thread.threadId,
      homePlaceRef: home.ref,
      household: {
        members: [
          { name: "Aster Kebede", role: "mother", aliveAtEntry: true, livesAtHome: true, dailySchedule: "home" },
          { name: "Girma Kebede", role: "uncle", aliveAtEntry: true, livesAtHome: true, dailySchedule: "home" },
        ],
      },
      sourceReferences: [home.ref],
      recordedAt: AT,
    });
    assert.equal(initial.created, 2);
    const mother = initial.people.find((p) => p.displayName === "Aster Kebede");
    const uncle = initial.people.find((p) => p.displayName === "Girma Kebede");
    assert.equal(experience.getWorldPersonChildhoodHistory(thread.threadId, mother.entityRef), null);

    // Backfill candidates.json now carries childhoodHistory -> updates existing rows cleanly and idempotently.
    writeFileSync(
      path.join(labDir, "candidates.json"),
      JSON.stringify([{
        threadId: thread.threadId,
        household: {
          members: [
            { name: "Aster Kebede", role: "mother", aliveAtEntry: true, livesAtHome: true, dailySchedule: "home", childhoodHistory: warmHistory },
            { name: "Girma Kebede", role: "uncle", aliveAtEntry: true, livesAtHome: true, dailySchedule: "home", childhoodHistory: strainedHistory },
          ],
        },
      }]),
    );
    const upgraded = ensureCohortHouseholdWorldPeople({
      database: db,
      situatedLifeStore: situatedLife,
      labDir,
      threadIds: [thread.threadId],
      root: dir,
      recordedAt: AT,
    });
    assert.equal(upgraded.households[0].updated, 2, "backfill upgrades existing rows with childhoodHistory");
    const repeat = ensureCohortHouseholdWorldPeople({
      database: db,
      situatedLifeStore: situatedLife,
      labDir,
      threadIds: [thread.threadId],
      root: dir,
      recordedAt: AT,
    });
    assert.equal(repeat.households[0].updated, 0, "second backfill is an exact no-op");

    // 2. encountersOf expands 24-year stay capped at 104 weekly contacts (depth: 3) + met (depth: 5).
    const day1 = "2026-12-22T10:00:00.000Z";
    const motherEncs = encountersOf({
      experienceStore: experience,
      livedNowStore: livedNow,
      threadId: thread.threadId,
      entity: mother.entityRef,
      at: day1,
    });
    const stayContacts = motherEncs.filter((e) => e.channel === "met" && e.depth === 3);
    const metContacts = motherEncs.filter((e) => e.channel === "met" && e.depth === 5);
    assert.equal(stayContacts.length, 104, "24-year childhood stay caps cleanly at 104 weekly contacts");
    assert.equal(metContacts.length, 1);

    // 3. childhoodRegardOf & childhoodActsOf match listPerceivedRegard / listPairActs shapes.
    const chRegard = experience.childhoodRegardOf(thread.threadId, mother.entityRef, { before: day1 });
    assert.equal(chRegard.length, 3);
    assert.equal(chRegard[0].personThreadId, mother.entityRef);
    assert.equal(chRegard[0].actorThreadId, mother.entityRef);
    assert.equal(chRegard[0].act, "credited");
    assert.equal(chRegard[0].asOf, "2026-10-01T12:00:00.000Z");
    assert.equal(chRegard[0].witnesses, 1);
    const chActs = experience.childhoodActsOf(thread.threadId, mother.entityRef, { before: day1 });
    assert.equal(chActs.length, 1);
    assert.equal(chActs[0].kind, "kept");
    assert.equal(chActs[0].door, "care");

    // 4. Day-1 regardOfOther + bondOf diverges sharply between warm mother and strained uncle (zero adult encounters yet).
    const homeDoors = ["time", "place", "care"];
    const warmRegard = regardOfOther({
      experienceStore: experience,
      livedNowStore: livedNow,
      threadId: thread.threadId,
      other: mother.entityRef,
      at: day1,
    });
    const strainedRegard = regardOfOther({
      experienceStore: experience,
      livedNowStore: livedNow,
      threadId: thread.threadId,
      other: uncle.entityRef,
      at: day1,
    });
    const warmBond = bondOf({ regard: warmRegard, doors: homeDoors });
    const strainedBond = bondOf({ regard: strainedRegard, doors: homeDoors });
    assert.ok(warmRegard.knowing > 0.8, `expected strong day-1 knowing, got ${warmRegard.knowing}`);
    assert.ok(warmRegard.trust > strainedRegard.trust, `warm trust (${warmRegard.trust}) must exceed strained (${strainedRegard.trust})`);
    assert.ok(warmRegard.warmth > strainedRegard.warmth, `warm warmth (${warmRegard.warmth}) must exceed strained (${strainedRegard.warmth})`);
    assert.ok(warmBond > strainedBond && warmBond > 0.5, `warm bond (${warmBond}) must exceed strained (${strainedBond})`);

    // 5. Adult evening stretch beat featuring mother + adult perceived regard continue the same record seamlessly.
    const sit = enactAtPlace(livedNow, thread, home.ref, {
      startAt: AT,
      endAt: "2026-12-22T22:00:00.000Z",
      activity: "Evening at home.",
    });
    const eveningStory = {
      storyVersion: "encounter-story-v0.1",
      beats: [{ actorThreadId: thread.threadId, kind: "stretch", text: "Evening at home with Aster.", featuring: [mother.entityRef] }],
    };
    const evening = experience.recordEncounterStory({
      occurredAt: "2026-12-22T21:00:00.000Z",
      threadPresence: [{ threadId: thread.threadId, situationId: sit.situationId }],
      story: eveningStory,
      visualization: createEncounterVisualization({
        occurredAt: "2026-12-22T21:00:00.000Z",
        scene: "At home in the evening.",
        story: eveningStory,
        sourceReferences: [sit.situationId],
        depictedThreadRefs: [],
      }),
    });
    experience.recordThreadEncounterAttention({
      threadId: thread.threadId,
      encounterRef: evening.encounterId,
      situationId: sit.situationId,
      occurredAt: "2026-12-22T21:00:00.000Z",
      outcome: "noticed",
      experienceText: "Spent the evening quietly at home with Aster.",
    });
    const day2Encs = encountersOf({
      experienceStore: experience,
      livedNowStore: livedNow,
      threadId: thread.threadId,
      entity: mother.entityRef,
      at: "2026-12-23T08:00:00.000Z",
    });
    assert.ok(day2Encs.some((e) => e.channel === "witnessed" && e.encounterRef === evening.encounterId));

    // Epoch retraction after admission clamps childhood history cleanly.
    retractThreadForPilotReGenesis({
      storage,
      threadId: thread.threadId,
      retractedAt: "2026-12-24T00:00:00.000Z",
    });
    assert.equal(experience.childhoodRegardOf(thread.threadId, mother.entityRef, { before: "2026-12-24T01:00:00.000Z" }).length, 0);
  } finally {
    db.close();
    situatedLife.close();
    experience.close();
    livedNow.close();
    worldStore.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("learnWorldPersonName is append-only, epoch-clamped, re-learnable after re-genesis, and joined onto listPresentWorldPeople as nameKnownToViewer", () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "fibre-world-people-names-"));
  const dbPath = path.join(dir, "world.sqlite");
  const storage = installedWorldStateStorage(dbPath);
  const worldStore = openWorldStore(storage);
  const livedNow = openLivedNowStore(storage);
  const experience = openLivedExperienceStore(storage);
  const situatedLife = openSituatedLifeStore(storage);
  const db = new DatabaseSync(dbPath);

  try {
    const tA = seedThread(worldStore, "thr_name_a", SYNTHETIC_THREAD_ROSTER[0].name);
    const tB = seedThread(worldStore, "thr_name_b", SYNTHETIC_THREAD_ROSTER[1].name);
    resolveWorldPlace(db, { name: "Addis Ababa", country: "Ethiopia", kind: "city", geography: ADDIS_GEO });

    const admittedPlaces = admitNeighbourhoodCommonPlaces({
      database: db,
      recordedAt: AT,
      threadIds: [tA.threadId, tB.threadId],
      record: {
        schema: "fibre.neighbourhood-places.v1",
        neighbourhood: "Kazanchis",
        subCity: "Kirkos",
        locality: "Addis Ababa",
        country: "Ethiopia",
        countryCode: "ET",
        mapPrecision: "neighbourhood",
        evidence: "fixture:kazanchis-names",
        places: [{
          displayName: "Kazanchis corner tea stall",
          kind: "tea stall",
          neighbourhood: "Kazanchis",
          description: "Tin counter under an awning.",
          affordances: ["drink tea", "chat"],
          openingHours: [{ days: [0, 1, 2, 3, 4, 5, 6], from: "07:00", to: "20:00" }],
          properName: false,
          evidenceRef: null,
        }],
      },
    });
    const stallVenueRef = admittedPlaces.commonPlaces[0].physicalVenue.ref;
    const [regular] = admitNeighbourhoodPeopleRecord({
      database: db,
      recordedAt: AT,
      record: {
        schema: NEIGHBOURHOOD_PEOPLE_SCHEMA,
        neighbourhood: "Kazanchis",
        subCity: "Kirkos",
        locality: "Addis Ababa",
        country: "Ethiopia",
        countryCode: "ET",
        evidence: "fixture:kazanchis-tea-regular",
        people: [{
          placeDisplayName: "Kazanchis corner tea stall",
          displayName: "Meseret Abebe",
          role: "tea seller",
          manner: "quick with change, listens more than she speaks",
          presenceWindows: [{ days: [0, 1, 2, 3, 4, 5, 6], from: "07:00", to: "19:00" }],
        }],
      },
    });

    const morningBefore = "2026-12-22T07:00:00.000Z";
    const learnedAt = "2026-12-22T08:30:00.000Z";
    const morningAfter = "2026-12-22T09:00:00.000Z";

    // 1. Before learning, regular is unnamed to both Threads.
    const beforeA = livedNow.listPresentWorldPeople({ hereRef: stallVenueRef, at: morningBefore, viewerThreadId: tA.threadId });
    assert.equal(beforeA.length, 1);
    assert.equal(beforeA[0].nameKnownToViewer, false);
    const seenBefore = peopleHere({ livedNowStore: livedNow, viewerThreadId: tA.threadId, hereRef: stallVenueRef, at: morningBefore, timeZone: "Africa/Addis_Ababa" });
    assert.equal(seenBefore.input[0].name, undefined);

    // 2. Learning name is idempotent within a life epoch and append-only.
    const first = livedNow.learnWorldPersonName({
      threadId: tA.threadId,
      entityRef: regular.entityRef,
      learnedAt,
      sourceRef: "enc_talk_1",
    });
    assert.equal(first.inserted, true);
    assert.equal(first.personId, regular.personId);
    const repeat = livedNow.learnWorldPersonName({
      threadId: tA.threadId,
      entityRef: regular.entityRef,
      learnedAt: "2026-12-22T08:45:00.000Z",
      sourceRef: "enc_talk_2",
    });
    assert.equal(repeat.inserted, false, "second learning in same life epoch is an idempotent no-op");
    assert.throws(
      () => db.prepare("DELETE FROM thread_known_world_person_names WHERE thread_id=?").run(tA.threadId),
      /append-only/u,
    );
    assert.throws(
      () => db.prepare("UPDATE thread_known_world_person_names SET source_ref='tampered' WHERE thread_id=?").run(tA.threadId),
      /append-only/u,
    );

    // 3. Joined onto listPresentWorldPeople (both uncached and cached) only for tA at >= learnedAt.
    assert.equal(livedNow.listPresentWorldPeople({ hereRef: stallVenueRef, at: morningBefore, viewerThreadId: tA.threadId })[0].nameKnownToViewer, false);
    assert.equal(livedNow.listPresentWorldPeople({ hereRef: stallVenueRef, at: morningAfter, viewerThreadId: tA.threadId })[0].nameKnownToViewer, true);
    assert.equal(livedNow.listPresentWorldPeople({ hereRef: stallVenueRef, at: morningAfter, viewerThreadId: tB.threadId })[0].nameKnownToViewer, false);
    const cache = createBodyReadCache();
    assert.equal(livedNow.listPresentWorldPeople({ hereRef: stallVenueRef, at: morningAfter, viewerThreadId: tA.threadId, cache })[0].nameKnownToViewer, true);
    assert.equal(livedNow.listPresentWorldPeople({ hereRef: stallVenueRef, at: morningAfter, viewerThreadId: tB.threadId, cache })[0].nameKnownToViewer, false);

    // peopleHere shows the learned name in solo scenes, and still hides it in shared scenes.
    const soloSeen = peopleHere({ livedNowStore: livedNow, viewerThreadId: tA.threadId, hereRef: stallVenueRef, at: morningAfter, timeZone: "Africa/Addis_Ababa" });
    assert.equal(soloSeen.input[0].name, "Meseret Abebe");
    const sharedSeen = peopleHere({ livedNowStore: livedNow, viewerThreadId: tA.threadId, hereRef: stallVenueRef, at: morningAfter, timeZone: "Africa/Addis_Ababa", shared: true });
    assert.equal(sharedSeen.input[0].name, undefined);

    // 4. Rehearsal backfill preserves names learned during the run and leaves others empty.
    ensureCohortHouseholdWorldPeople({
      database: db,
      situatedLifeStore: situatedLife,
      threadIds: [tA.threadId, tB.threadId],
      root: dir,
      recordedAt: AT,
    });
    assert.equal(livedNow.listPresentWorldPeople({ hereRef: stallVenueRef, at: morningAfter, viewerThreadId: tA.threadId })[0].nameKnownToViewer, true);
    assert.equal(livedNow.listPresentWorldPeople({ hereRef: stallVenueRef, at: morningAfter, viewerThreadId: tB.threadId })[0].nameKnownToViewer, false);

    // 5. Re-genesis clamps pre-epoch learned names without deleting rows, and allows re-learning in the new epoch.
    retractThreadForPilotReGenesis({
      storage,
      threadId: tA.threadId,
      retractedAt: "2026-12-23T00:00:00.000Z",
    });
    const nextDay = "2026-12-23T08:00:00.000Z";
    assert.equal(livedNow.listPresentWorldPeople({ hereRef: stallVenueRef, at: nextDay, viewerThreadId: tA.threadId })[0].nameKnownToViewer, false);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM thread_known_world_person_names WHERE thread_id=?").get(tA.threadId).n, 1, "prior life row preserved append-only");
    const relearned = livedNow.learnWorldPersonName({
      threadId: tA.threadId,
      entityRef: regular.entityRef,
      learnedAt: "2026-12-23T08:15:00.000Z",
      sourceRef: "enc_talk_new_life",
    });
    assert.equal(relearned.inserted, true, "same regular can be re-learned in a new life epoch");
    assert.equal(livedNow.listPresentWorldPeople({ hereRef: stallVenueRef, at: "2026-12-23T09:00:00.000Z", viewerThreadId: tA.threadId })[0].nameKnownToViewer, true);
  } finally {
    db.close();
    situatedLife.close();
    experience.close();
    livedNow.close();
    worldStore.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("childhood felt tones and adult recordWorldPersonTone move warmth and bond in regardOfOther without crowding live happenings", () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "fibre-world-people-warmth-"));
  const dbPath = path.join(dir, "world.sqlite");
  const storage = installedWorldStateStorage(dbPath);
  const worldStore = openWorldStore(storage);
  const livedNow = openLivedNowStore(storage);
  const experience = openLivedExperienceStore(storage);
  const situatedLife = openSituatedLifeStore(storage);
  const db = new DatabaseSync(dbPath);

  try {
    const thread = seedThread(worldStore, "thr_warm_1", SYNTHETIC_THREAD_ROSTER[5].name);
    resolveWorldPlace(db, { name: "Addis Ababa", country: "Ethiopia", kind: "city", geography: ADDIS_GEO });
    const home = admitChildhoodPlaces({
      database: db,
      situatedLifeStore: situatedLife,
      experienceStore: experience,
      threadId: thread.threadId,
      birthPlace: "Addis Ababa, Ethiopia",
      household: {
        strata: { subCity: "Kirkos" },
        home: { subCityName: "Kirkos", neighbourhoodName: "Kazanchis", shortLabel: "the rooms in Kazanchis", scale: "dwelling" },
      },
      sourceReferences: [thread.provenance.lastEventId],
      recordedAt: AT,
    }).home;

    const stay = [{ from: "2002-05-06T12:00:00.000Z", to: "2026-12-22T00:00:00.000Z" }];
    const hh = admitHouseholdWorldPeople({
      database: db,
      threadId: thread.threadId,
      homePlaceRef: home.ref,
      household: {
        members: [
          {
            name: "Selamawit Bekele",
            role: "mother",
            aliveAtEntry: true,
            livesAtHome: true,
            dailySchedule: "home",
            childhoodHistory: {
              stays: stay,
              met: [],
              regard: [],
              acts: [],
              felt: [
                { at: "2020-04-10T12:00:00.000Z", struck: "admire" },
                { at: "2024-09-12T12:00:00.000Z", struck: "admire" },
              ],
            },
          },
          {
            name: "Tewodros Bekele",
            role: "brother",
            aliveAtEntry: true,
            livesAtHome: true,
            dailySchedule: "home",
            childhoodHistory: { stays: stay, met: [], regard: [], acts: [], felt: [] },
          },
          {
            name: "Yonas Bekele",
            role: "uncle",
            aliveAtEntry: true,
            livesAtHome: true,
            dailySchedule: "home",
            childhoodHistory: {
              stays: stay,
              met: [],
              regard: [],
              acts: [],
              felt: [
                { at: "2020-04-10T12:00:00.000Z", struck: "dislike" },
                { at: "2024-09-12T12:00:00.000Z", struck: "dislike" },
              ],
            },
          },
        ],
      },
      sourceReferences: [home.ref],
      recordedAt: AT,
    });
    const mother = hh.people.find((p) => p.displayName === "Selamawit Bekele");
    const brother = hh.people.find((p) => p.displayName === "Tewodros Bekele");
    const uncle = hh.people.find((p) => p.displayName === "Yonas Bekele");
    const day1 = "2026-12-22T12:00:00.000Z";
    const homeDoors = ["time", "place", "care"];

    const mReg = regardOfOther({ experienceStore: experience, livedNowStore: livedNow, threadId: thread.threadId, other: mother.entityRef, at: day1 });
    const bReg = regardOfOther({ experienceStore: experience, livedNowStore: livedNow, threadId: thread.threadId, other: brother.entityRef, at: day1 });
    const uReg = regardOfOther({ experienceStore: experience, livedNowStore: livedNow, threadId: thread.threadId, other: uncle.entityRef, at: day1 });
    assert.ok(mReg.warmth > bReg.warmth && bReg.warmth > uReg.warmth, `expected admire (${mReg.warmth}) > neutral (${bReg.warmth}) > dislike (${uReg.warmth})`);
    assert.ok(bondOf({ regard: mReg, doors: homeDoors }) > bondOf({ regard: bReg, doors: homeDoors }));
    assert.ok(bondOf({ regard: bReg, doors: homeDoors }) > bondOf({ regard: uReg, doors: homeDoors }));

    // Adult talk tone via recordWorldPersonTone moves brother warmer and is append-only & separate from reading='live'.
    const tone1 = experience.recordWorldPersonTone({
      threadId: thread.threadId,
      entityRef: brother.entityRef,
      at: "2026-12-22T15:00:00.000Z",
      struck: "admire",
      sourceRef: "enc_talk_bro_1",
    });
    assert.equal(tone1.inserted, true);
    assert.equal(experience.recordWorldPersonTone({
      threadId: thread.threadId,
      entityRef: brother.entityRef,
      at: "2026-12-22T15:00:00.000Z",
      struck: "admire",
      sourceRef: "enc_talk_bro_1",
    }).inserted, false, "idempotent on identical (threadId, personId, at, sourceRef)");
    assert.throws(
      () => db.prepare("DELETE FROM thread_world_person_tones WHERE thread_id=?").run(thread.threadId),
      /append-only/u,
    );

    const bAfter = regardOfOther({ experienceStore: experience, livedNowStore: livedNow, threadId: thread.threadId, other: brother.entityRef, at: "2026-12-22T18:00:00.000Z" });
    assert.ok(bAfter.warmth > bReg.warmth, `adult admire talk must raise brother warmth (${bReg.warmth} -> ${bAfter.warmth})`);
    assert.equal(experience.listLiveHappenings(thread.threadId, null, {
      since: "2026-12-22T00:00:00.000Z",
      before: "2026-12-22T23:59:59.000Z",
    }).length, 0, "adult world-person tones must not enter thread_happenings reading='live'");

    // Re-genesis clamps adult world-person tones without deleting rows.
    retractThreadForPilotReGenesis({
      storage,
      threadId: thread.threadId,
      retractedAt: "2026-12-23T00:00:00.000Z",
    });
    assert.equal(experience.listWorldPersonTones(thread.threadId, brother.entityRef, { before: "2026-12-23T12:00:00.000Z" }).length, 0);
  } finally {
    db.close();
    situatedLife.close();
    experience.close();
    livedNow.close();
    worldStore.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
