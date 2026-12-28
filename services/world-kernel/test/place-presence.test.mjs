import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";

import { openWorldStore } from "../src/persistence.mjs";
import { openLivedNowStore, LivedNowConflictError } from "../src/lived-now-store.mjs";
import { openLivedExperienceStore } from "../src/lived-experience-store.mjs";
import { openSituatedLifeStore } from "../src/situated-life-store.mjs";
import { admitChildhoodPlaces } from "../src/childhood-places.mjs";
import {
  admitWorldPublicPlace,
  learnWorldPublicPlace,
  publicVenueOf,
  resolveWorldPlace,
} from "../src/live-world-geography.mjs";
import { livedPlanId, livedSituationId } from "../src/lived-now.mjs";
import { compatible } from "../src/lived-social-meeting-presence.mjs";
import { projectLivedPresent } from "../src/lived-now-publication-service.mjs";
import { projectPublicSociety } from "../src/public-society.mjs";
import { admitMeetingProposal, createAppointmentProcess } from "../src/appointments.mjs";
import { installedWorldStateStorage } from "./support/world-state-storage-fixture.mjs";
import { SYNTHETIC_THREAD_ROSTER } from "../../../tools/test-infra/synthetic-threads.mjs";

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

function enactAtPlace(livedNow, thread, placeRef, { startAt, endAt, wakefulness = "awake", activity = "Passing time." }) {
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
    cognition: { provider: "fixture", modelId: "place-presence-test", providerRequestId: null },
    stops: [{
      startAt,
      endAt,
      physicalPlaceRef: placeRef,
      mediatedContext: null,
      activity,
      outwardActivity: "passing time",
      wakefulness,
      purpose: "Visit.",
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
      outwardActivity: "passing time",
      wakefulness,
      reason: "Visit.",
      participantRefs: [],
      evidenceRefs: [thread.provenance.lastEventId, placeRef],
    },
  });
}

test("one here key, private home knowledge with provenance, private door co-presence, fresh visit doors, and public privacy", () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "fibre-place-presence-"));
  const dbPath = path.join(dir, "world.sqlite");
  const storage = installedWorldStateStorage(dbPath);
  const worldStore = openWorldStore(storage);
  const livedNow = openLivedNowStore(storage);
  const experience = openLivedExperienceStore(storage);
  const situatedLife = openSituatedLifeStore(storage);
  const db = new DatabaseSync(dbPath);

  try {
    resolveWorldPlace(db, { name: "Addis Ababa", country: "Ethiopia", kind: "city", geography: ADDIS_GEO });
    const host = seedThread(worldStore, "thr_pp_host", SYNTHETIC_THREAD_ROSTER[0].name);
    const guest = seedThread(worldStore, "thr_pp_guest", SYNTHETIC_THREAD_ROSTER[1].name);
    const stranger = seedThread(worldStore, "thr_pp_stranger", SYNTHETIC_THREAD_ROSTER[2].name);

    const hostPlaces = admitChildhoodPlaces({
      database: db,
      situatedLifeStore: situatedLife,
      experienceStore: experience,
      threadId: host.threadId,
      birthPlace: "Addis Ababa, Ethiopia",
      household: {
        strata: { subCity: "Kirkos" },
        home: {
          subCityName: "Kirkos",
          neighbourhoodName: "Kazanchis",
          shortLabel: "the compound house in Kazanchis",
          scale: "compound",
        },
      },
      episodes: [
        { place: "the cooking yard at the family home", atHome: true },
        { place: "the cooking yard at the family home", atHome: true },
      ],
      sourceReferences: [host.provenance.lastEventId],
      recordedAt: AT,
    });
    const hostHome = hostPlaces.home;
    const hostYard = hostPlaces.recurringPlaces[0];
    assert.equal(hostYard.parentRef, hostHome.ref, "yard is a child of home");

    // 1. Home and its yard fold to the exact same "here" key; shared neighbourhood has no "here" key.
    assert.equal(livedNow.hereOf(host.threadId, hostHome.ref)?.hereRef, hostHome.ref);
    assert.equal(livedNow.hereOf(host.threadId, hostYard.ref)?.hereRef, hostHome.ref, "yard folds to home root");
    assert.equal(livedNow.hereOf(host.threadId, hostPlaces.neighbourhood.ref), null, "neighbourhood area is not a single here");

    // 2. Stranger without home knowledge cannot see or plan a stop at Host's home.
    assert.equal(livedNow.getWorldPlace(stranger.threadId, hostHome.ref, { required: false }), null);
    assert.equal(livedNow.hereOf(stranger.threadId, hostHome.ref), null);
    assert.throws(
      () => enactAtPlace(livedNow, stranger, hostHome.ref, { startAt: "2026-12-22T10:00:00.000Z", endAt: "2026-12-22T11:00:00.000Z" }),
      LivedNowConflictError,
      "stranger without home knowledge cannot plan a visit to a private home",
    );

    // 3. Guest learns where Host lives (even if taught the yard, it folds to the home root) with provenance.
    const learned = livedNow.learnPrivatePlace({
      threadId: guest.threadId,
      placeRef: hostYard.ref,
      learnedHow: "told",
      learnedFromThreadId: host.threadId,
      sourceRef: "enc_told_home_1",
      learnedAt: "2026-12-22T09:30:00.000Z",
    });
    assert.equal(learned.placeRef, hostHome.ref, "learned home folds to home root");
    assert.equal(learned.ownerThreadId, host.threadId);
    assert.equal(learned.learnedHow, "told");
    assert.equal(learned.sourceRef, "enc_told_home_1");
    assert.equal(livedNow.listKnownPrivatePlaces(guest.threadId).length, 1);
    assert.equal(livedNow.hereOf(guest.threadId, hostHome.ref)?.hereRef, hostHome.ref);

    // 4. Host attests home while enacted at home, then steps into the cooking yard;
    //    Guest arrives at Host's home door at 10:00.
    enactAtPlace(livedNow, host, hostHome.ref, {
      startAt: "2026-12-22T09:35:00.000Z",
      endAt: "2026-12-22T09:45:00.000Z",
      activity: "Making breakfast at home.",
    });
    livedNow.admitPrivatePlace({
      threadId: host.threadId,
      placeRef: hostHome.ref,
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
    const hostSit = enactAtPlace(livedNow, host, hostYard.ref, {
      startAt: "2026-12-22T09:45:00.000Z",
      endAt: "2026-12-22T12:00:00.000Z",
      activity: "Roasting coffee in the cooking yard.",
    });
    const guestSit = enactAtPlace(livedNow, guest, hostHome.ref, {
      startAt: "2026-12-22T10:00:00.000Z",
      endAt: "2026-12-22T11:30:00.000Z",
      activity: "Knocking at the gate.",
    });

    // Before the door is opened: Guest is outside at the door, NOT co-present inside!
    const knockersBefore = livedNow.listPrivateDoorKnockers({ placeRef: hostHome.ref, at: "2026-12-22T10:05:00.000Z" });
    assert.equal(knockersBefore.length, 1);
    assert.equal(knockersBefore[0].visitorThreadId, guest.threadId);
    assert.equal(
      livedNow.isInsidePrivatePlace({ placeRef: hostHome.ref, threadId: guest.threadId, at: "2026-12-22T10:05:00.000Z" }),
      false,
      "visitor is outside before door is opened",
    );
    const insideBefore = livedNow.listCurrentHereSituations({ venueRef: hostHome.ref, at: "2026-12-22T10:05:00.000Z" });
    assert.deepEqual(insideBefore.map((s) => s.threadId), [host.threadId], "only Host is inside before opening");
    assert.equal(
      compatible({ thread: host, situation: hostSit }, { thread: guest, situation: guestSit }, livedNow, "2026-12-22T10:05:00.000Z"),
      false,
      "host and guest are not meeting-compatible while door is closed",
    );

    // Physics guard: empty house (`decidedByKind: "none"`) cannot open a door.
    assert.throws(
      () => livedNow.recordPrivateDoorDecision({
        placeRef: hostHome.ref,
        visitorThreadId: guest.threadId,
        visitorSituationId: guestSit.situationId,
        visitSince: guestSit.establishedAt,
        outcome: "opened",
        decidedByKind: "none",
        decidedByRef: null,
        decidedAt: "2026-12-22T10:06:00.000Z",
      }),
      /no_answer/u,
    );

    // 5. Host opens the door -> both Host (in yard!) and Guest (at home!) share one "here" inside.
    const opened = livedNow.recordPrivateDoorDecision({
      placeRef: hostHome.ref,
      visitorThreadId: guest.threadId,
      visitorSituationId: guestSit.situationId,
      visitSince: guestSit.establishedAt,
      outcome: "opened",
      decidedByKind: "host",
      decidedByRef: host.threadId,
      decidedAt: "2026-12-22T10:06:00.000Z",
    });
    assert.equal(opened.outcome, "opened");
    assert.equal(livedNow.listPrivateDoorKnockers({ placeRef: hostHome.ref, at: "2026-12-22T10:10:00.000Z" }).length, 0);
    const insideAfter = livedNow.listCurrentHereSituations({ venueRef: hostHome.ref, at: "2026-12-22T10:10:00.000Z" });
    assert.deepEqual(
      insideAfter.map((s) => s.threadId).sort(),
      [guest.threadId, host.threadId].sort(),
      "host in cooking yard and admitted guest at home are co-present under one here key",
    );
    assert.equal(
      compatible({ thread: host, situation: hostSit }, { thread: guest, situation: guestSit }, livedNow, "2026-12-22T10:10:00.000Z"),
      true,
      "host in yard and admitted guest are meeting-compatible once door opens",
    );

    // 6. Privacy: public present & public society NEVER disclose Host's home name, address, or owner.
    assert.equal(publicVenueOf(db, guest.threadId, hostHome.ref), null);
    assert.equal(publicVenueOf(db, host.threadId, hostYard.ref), null);
    const guestPresent = projectLivedPresent({ livedNowStore: livedNow, situatedLifeStore: situatedLife, situation: guestSit });
    assert.equal(guestPresent.location.place?.displayName, "Addis Ababa, Ethiopia", "visitor public present shows coarse city only");
    assert.ok(!JSON.stringify(guestPresent).includes("Kazanchis"), "home neighbourhood/name never leaks into public present");
    assert.ok(!JSON.stringify(guestPresent).includes("14 Kazanchis Lane"), "street address never leaks");
    const society = projectPublicSociety({
      rows: [
        { encounter_id: "enc_home_1", occurred_at: "2026-12-22T10:15:00.000Z", story_json: JSON.stringify({ beats: [{ actorThreadId: host.threadId }, { actorThreadId: guest.threadId }] }), thread_id: host.threadId, situation_json: JSON.stringify(hostSit) },
        { encounter_id: "enc_home_1", occurred_at: "2026-12-22T10:15:00.000Z", story_json: JSON.stringify({ beats: [{ actorThreadId: host.threadId }, { actorThreadId: guest.threadId }] }), thread_id: guest.threadId, situation_json: JSON.stringify(guestSit) },
      ],
      resting: [],
      threadIds: [host.threadId, guest.threadId],
      venueOf: (tid, ref) => publicVenueOf(db, tid, ref),
      now: "2026-12-22T10:20:00.000Z",
    });
    assert.equal(society.meetings.length, 1);
    assert.equal(society.meetings[0].place, null, "public society meeting at a private home never names the home");

    // 7. Leaving and returning on a later visit requires a fresh door decision (zero standing invitations!).
    const cafe = admitWorldPublicPlace(db, {
      venueIdentity: "fixture:addis:cafe",
      displayName: "Corner Coffee",
      streetAddress: "Kazanchis, Addis Ababa",
      locality: "Addis Ababa",
      country: "Ethiopia",
      countryCode: "ET",
      lat: 9.015,
      long: 38.768,
      timeZone: "Africa/Addis_Ababa",
      evidenceRef: "fixture:cafe",
      affordances: ["drink coffee"],
    });
    learnWorldPublicPlace(db, guest.threadId, cafe.ref);
    enactAtPlace(livedNow, guest, cafe.ref, { startAt: "2026-12-22T11:30:00.000Z", endAt: "2026-12-22T13:00:00.000Z" });
    const returnSit = enactAtPlace(livedNow, guest, hostHome.ref, { startAt: "2026-12-22T13:30:00.000Z", endAt: "2026-12-22T14:30:00.000Z" });
    assert.equal(
      livedNow.isInsidePrivatePlace({ placeRef: hostHome.ref, threadId: guest.threadId, at: "2026-12-22T13:35:00.000Z" }),
      false,
      "returning on a new visit must knock again — no standing invitation",
    );
    // Host is away at the cafe -> host CANNOT open the door; household member CAN.
    enactAtPlace(livedNow, host, cafe.ref, { startAt: "2026-12-22T13:00:00.000Z", endAt: "2026-12-22T15:00:00.000Z" });
    assert.throws(
      () => livedNow.recordPrivateDoorDecision({
        placeRef: hostHome.ref,
        visitorThreadId: guest.threadId,
        visitorSituationId: returnSit.situationId,
        visitSince: returnSit.establishedAt,
        outcome: "opened",
        decidedByKind: "host",
        decidedByRef: host.threadId,
        decidedAt: "2026-12-22T13:36:00.000Z",
      }),
      LivedNowConflictError,
      "away host cannot open their home door",
    );
    const byHousehold = livedNow.recordPrivateDoorDecision({
      placeRef: hostHome.ref,
      visitorThreadId: guest.threadId,
      visitorSituationId: returnSit.situationId,
      visitSince: returnSit.establishedAt,
      outcome: "opened",
      decidedByKind: "household",
      decidedByRef: "rel_mother_1",
      decidedAt: "2026-12-22T13:37:00.000Z",
    });
    assert.equal(byHousehold.outcome, "opened");
    assert.equal(
      livedNow.isInsidePrivatePlace({ placeRef: hostHome.ref, threadId: guest.threadId, at: "2026-12-22T13:38:00.000Z" }),
      true,
      "household member inside can open the door while host is away",
    );

    // 8. Re-genesis life-epoch hides pre-epoch home knowledge without deleting append-only rows.
    experience.recordLifeEpoch({
      threadId: guest.threadId,
      startedAt: "2026-12-23T00:00:00.000Z",
      reason: "pilot_re_genesis",
      recordedAt: "2026-12-23T00:00:00.000Z",
    });
    assert.equal(livedNow.getKnownPrivatePlace(guest.threadId, hostHome.ref), null);
    assert.equal(livedNow.getWorldPlace(guest.threadId, hostHome.ref, { required: false }), null);
  } finally {
    db.close();
    situatedLife.close();
    experience.close();
    livedNow.close();
    worldStore.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("private home appointments fold host room/yard presence and listKnownPublicPlaces orders by local neighbourhood and recency over hash order", async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "fibre-place-presence-apt-"));
  const dbPath = path.join(dir, "world.sqlite");
  const storage = installedWorldStateStorage(dbPath);
  const worldStore = openWorldStore(storage);
  const livedNow = openLivedNowStore(storage);
  const experience = openLivedExperienceStore(storage);
  const situatedLife = openSituatedLifeStore(storage);
  const db = new DatabaseSync(dbPath);

  try {
    const city = resolveWorldPlace(db, { name: "Addis Ababa", country: "Ethiopia", kind: "city", geography: ADDIS_GEO });
    const host = seedThread(worldStore, "thr_apt_host", SYNTHETIC_THREAD_ROSTER[3].name);
    const guest = seedThread(worldStore, "thr_apt_guest", SYNTHETIC_THREAD_ROSTER[4].name);

    const hostPlaces = admitChildhoodPlaces({
      database: db,
      situatedLifeStore: situatedLife,
      experienceStore: experience,
      threadId: host.threadId,
      birthPlace: "Addis Ababa, Ethiopia",
      household: {
        strata: { subCity: "Kirkos" },
        home: {
          subCityName: "Kirkos",
          neighbourhoodName: "Kazanchis",
          shortLabel: "the rooms in Kazanchis",
          scale: "compound",
        },
      },
      episodes: [
        { place: "the shared yard at the family home", atHome: true },
        { place: "the shared yard at the family home", atHome: true },
      ],
      sourceReferences: [host.provenance.lastEventId],
      recordedAt: AT,
    });
    const hostHome = hostPlaces.home;
    const hostYard = hostPlaces.recurringPlaces[0];

    // Record a private-home appointment directly on experienceStore (as Track A will via admitMeetingProposal)
    // and verify appointment settlement folds Host's yard presence to Host's home root.
    livedNow.learnPrivatePlace({
      threadId: guest.threadId,
      placeRef: hostHome.ref,
      learnedHow: "proposal",
      learnedFromThreadId: host.threadId,
      sourceRef: "enc_prop_1",
      learnedAt: "2026-12-22T09:00:00.000Z",
    });
    experience.recordAppointment({
      appointmentId: "apt_private_home_1",
      proposerThreadId: host.threadId,
      partnerThreadId: guest.threadId,
      placeRef: hostHome.ref,
      venueRef: hostHome.ref,
      placeName: hostHome.displayName,
      startsAt: "2026-12-22T15:00:00.000Z",
      agreedAt: "2026-12-22T09:00:00.000Z",
      encounterRef: "enc_prop_1",
    });
    enactAtPlace(livedNow, host, hostYard.ref, { startAt: "2026-12-22T14:55:00.000Z", endAt: "2026-12-22T16:00:00.000Z" });
    enactAtPlace(livedNow, guest, hostHome.ref, { startAt: "2026-12-22T15:02:00.000Z", endAt: "2026-12-22T16:00:00.000Z" });

    const process = createAppointmentProcess({
      experienceStore: experience,
      livedNowStore: livedNow,
      worldReader: worldStore,
      situatedLifeStore: situatedLife,
      clock: () => Date.parse("2026-12-22T16:00:00.000Z"),
    });
    const settled = await process.runOnce();
    assert.equal(settled.results.length, 1);
    assert.equal(settled.results[0].outcome, "kept", "host in cooking yard + guest at home keeps the home appointment");
    assert.deepEqual(settled.results[0].absent, []);

    // Verify listKnownPublicPlaces keeps own-neighbourhood and recently visited places ahead of distant ones (>24 venues).
    const otherHood = resolveWorldPlace(db, {
      name: "Bole Medhanialem",
      city: "Addis Ababa",
      country: "Ethiopia",
      kind: "neighbourhood",
      geography: ADDIS_GEO,
      parentRef: city.ref,
    });
    const distantRefs = [];
    for (let i = 0; i < 26; i += 1) {
      const p = admitWorldPublicPlace(db, {
        venueIdentity: `fixture:distant:${String(i).padStart(2, "0")}`,
        displayName: `Distant Shop ${String(i).padStart(2, "0")}`,
        streetAddress: "Bole, Addis Ababa",
        locality: "Addis Ababa",
        country: "Ethiopia",
        countryCode: "ET",
        lat: 9.0,
        long: 38.78,
        timeZone: "Africa/Addis_Ababa",
        evidenceRef: "fixture:distant",
        affordances: ["browse"],
        parentRef: otherHood.ref,
        mapPrecision: "neighbourhood",
      });
      learnWorldPublicPlace(db, host.threadId, p.ref);
      distantRefs.push(p.ref);
    }
    const localPlace = admitWorldPublicPlace(db, {
      venueIdentity: "fixture:local:kazanchis-zzz",
      displayName: "Zzz Kazanchis Corner",
      streetAddress: "Kazanchis, Kirkos, Addis Ababa",
      locality: "Addis Ababa",
      country: "Ethiopia",
      countryCode: "ET",
      lat: 9.015,
      long: 38.768,
      timeZone: "Africa/Addis_Ababa",
      evidenceRef: "fixture:local",
      affordances: ["drink coffee"],
      parentRef: hostPlaces.neighbourhood.ref,
      mapPrecision: "neighbourhood",
    });
    learnWorldPublicPlace(db, host.threadId, localPlace.ref);

    const known = livedNow.listKnownPublicPlaces(host.threadId, { limit: 10 });
    assert.equal(known[0].ref, localPlace.ref, "own neighbourhood place ranks first even among >24 known venues");

    const withRecent = livedNow.listKnownPublicPlaces(host.threadId, {
      limit: 10,
      recentPlaceRefs: [distantRefs[25]],
    });
    assert.equal(withRecent[0].ref, distantRefs[25], "recently visited venue ranks first when recency is supplied");
    assert.equal(withRecent[1].ref, localPlace.ref, "own neighbourhood place follows immediately after recent visit");
  } finally {
    db.close();
    situatedLife.close();
    experience.close();
    livedNow.close();
    worldStore.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
