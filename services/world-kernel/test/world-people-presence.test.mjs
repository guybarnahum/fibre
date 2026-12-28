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
import { doorsForEntity, ENTITY_KINDS, NON_MET_DOORS, normalizeEntity } from "../src/encounters.mjs";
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
