import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";

import { checkPlanTravel } from "../src/lived-plan-cognition.mjs";
import { FOLD_MS, MOVE_MS, moveWithin, partOf } from "../src/place-containment.mjs";
import { openWorldStore } from "../src/persistence.mjs";
import { openSituatedLifeStore } from "../src/situated-life-store.mjs";
import { openLivedNowStore } from "../src/lived-now-store.mjs";
import { livedPlanId, livedSituationId, plannedPositionAt } from "../src/lived-now.mjs";
import { admitChildhoodPlaces, establishReGenesisStartingSituation } from "../src/childhood-places.mjs";
import { installedWorldStateStorage } from "./support/world-state-storage-fixture.mjs";
import { SYNTHETIC_THREAD_ROSTER } from "../../../tools/test-infra/synthetic-threads.mjs";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const MINA = JSON.parse(readFileSync(path.join(REPO_ROOT, "fixtures/threads/mina.thread.json"), "utf8"));

// Places hold places: a walk inside one takes real time, set by the
// smallest place holding both ends; across town it is a journey.
const PLACES = {
  wpl_city:{ displayName:"Addis Ababa" },
  wpl_kirkos:{ displayName:"Kirkos", parentRef:"wpl_city" },
  wpl_home:{ displayName:"the family's two rooms in Kirkos", parentRef:"wpl_kirkos" },
  wpl_yard:{ displayName:"the shared cooking yard", parentRef:"wpl_home" },
  wpl_room:{ displayName:"the back room", parentRef:"wpl_home" },
  wpl_cafe:{ displayName:"a café", parentRef:"wpl_kirkos", physicalVenue:{ ref:"wpl_cafe", displayName:"a café" } },
  wpl_museum:{ displayName:"the National Museum", parentRef:"wpl_city", physicalVenue:{ ref:"wpl_museum", displayName:"the National Museum" } },
  wpl_egypt:{ displayName:"the Egypt room", parentRef:"wpl_museum" },
  wpl_cafeteria:{ displayName:"the cafeteria", parentRef:"wpl_museum" },
  wpl_station:{ displayName:"the station", parentRef:"wpl_city", scale:"complex" },
  wpl_hall:{ displayName:"the ticket hall", parentRef:"wpl_station" },
  wpl_platform:{ displayName:"platform 4", parentRef:"wpl_station" },
};
const livedNowStore = {
  getWorldPlace:(threadId, ref) => PLACES[ref] ?? null,
  getPrivatePlace:(threadId, ref) => ref === "wpl_home" ? { timeZone:"Africa/Addis_Ababa" } : null,
};
const move = (fromRef, toRef) => moveWithin({ threadId:"thr_x", fromRef, toRef, livedNowStore });

test("a walk inside a place takes time by how large the place is; between places it is a journey", () => {
  assert.equal(move("wpl_room", "wpl_yard").ms, MOVE_MS.dwelling, "room to yard is a walk within home");
  assert.equal(move("wpl_home", "wpl_yard").containerRef, "wpl_home");
  assert.equal(move("wpl_cafeteria", "wpl_egypt").ms, MOVE_MS.building, "a museum's galleries are a walk within it");
  assert.ok(move("wpl_hall", "wpl_platform").ms >= FOLD_MS, "a large station takes long enough to be lived");
  assert.equal(move("wpl_home", "wpl_cafe"), null, "home to a café in the same area is a journey");
  assert.equal(partOf({ threadId:"thr_x", ref:"wpl_yard", livedNowStore }), "your home");
  assert.equal(partOf({ threadId:"thr_x", ref:"wpl_egypt", livedNowStore }), "the National Museum");
  assert.equal(partOf({ threadId:"thr_x", ref:"wpl_home", livedNowStore }), null);
});

test("a plan may go from a room to the yard without a gap; to a café it must leave time to get there", () => {
  const stop = (ref, startAt, endAt, travel = null) => ({ physicalPlaceRef:ref, startAt, endAt, travelFromPrevious:travel });
  const home = checkPlanTravel({ threadId:"thr_x", livedNowStore, stops:[
    stop("wpl_room", "2026-12-24T04:00:00.000Z", "2026-12-24T05:00:00.000Z"),
    stop("wpl_yard", "2026-12-24T05:00:00.000Z", "2026-12-24T06:00:00.000Z")] });
  assert.equal(home[1].travelFromPrevious, "A few steps within home.");
  assert.throws(() => checkPlanTravel({ threadId:"thr_x", livedNowStore, stops:[
    stop("wpl_home", "2026-12-24T04:00:00.000Z", "2026-12-24T05:00:00.000Z"),
    stop("wpl_cafe", "2026-12-24T05:00:00.000Z", "2026-12-24T06:00:00.000Z", "Walk there.")] }), /without elapsed transit time/u);
  assert.throws(() => checkPlanTravel({ threadId:"thr_x", livedNowStore, stops:[
    stop("wpl_hall", "2026-12-24T04:00:00.000Z", "2026-12-24T05:00:00.000Z"),
    stop("wpl_platform", "2026-12-24T05:00:00.000Z", "2026-12-24T06:00:00.000Z")] }), /without elapsed transit time/u,
    "a walk long enough to be lived needs its own time");
});

test("per-plan placeChain cache avoids repeat place lookups while returning identical containment results", () => {
  let worldReads = 0;
  let privateReads = 0;
  const counted = {
    getWorldPlace(threadId, ref) {
      worldReads += 1;
      return PLACES[ref] ?? null;
    },
    getPrivatePlace(threadId, ref) {
      privateReads += 1;
      return ref === "wpl_home" ? { timeZone: "Africa/Addis_Ababa" } : null;
    },
  };
  const cache = new Map();
  const stop = (ref, startAt, endAt) => ({ physicalPlaceRef: ref, startAt, endAt, travelFromPrevious: null });

  assert.equal(partOf({ threadId: "thr_x", ref: "wpl_room", livedNowStore: counted, cache }), "your home");
  assert.equal(partOf({ threadId: "thr_x", ref: "wpl_yard", livedNowStore: counted, cache }), "your home");
  const checked = checkPlanTravel({
    threadId: "thr_x",
    livedNowStore: counted,
    cache,
    stops: [
      stop("wpl_room", "2026-12-24T04:00:00.000Z", "2026-12-24T05:00:00.000Z"),
      stop("wpl_yard", "2026-12-24T05:00:00.000Z", "2026-12-24T06:00:00.000Z"),
      stop("wpl_home", "2026-12-24T06:00:00.000Z", "2026-12-24T07:00:00.000Z"),
      stop("wpl_room", "2026-12-24T07:00:00.000Z", "2026-12-24T08:00:00.000Z"),
    ],
  });
  assert.equal(checked[1].travelFromPrevious, "A few steps within home.");
  assert.equal(checked[2].travelFromPrevious, "A few steps within home.");
  assert.equal(checked[3].travelFromPrevious, "A few steps within home.");
  // Only the 5 distinct refs in the chain (room, yard, home, kirkos, city) should be read once each.
  assert.equal(worldReads, 5, "each place in the chain is read once per plan cache");
  // wpl_home has no explicit scale, so getPrivatePlace is consulted once when resolving it and cached.
  assert.ok(privateReads <= 5, "private-place checks are memoized per node in the plan cache");
});

test("admitted home scale and public venue parts carry scale and parentRef through SQLite LivedNowStore", () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "fibre-place-containment-"));
  const dbPath = path.join(dir, "world.sqlite");
  const storage = installedWorldStateStorage(dbPath);
  const worldStore = openWorldStore(storage);
  const situatedLifeStore = openSituatedLifeStore(storage);
  const store = openLivedNowStore(storage);
  const db = new DatabaseSync(dbPath);

  try {
    const thread = structuredClone(MINA);
    thread.threadId = "thr_containment_sqlite_01";
    thread.identity = { ...thread.identity, name: SYNTHETIC_THREAD_ROSTER[5].name };
    worldStore.seedThread(thread);
    const anchorEventId = worldStore.listEvents(thread.threadId)[0].eventId;

    const museum = store.admitPublicPlace({
      venueIdentity: "fixture:addis-national-museum",
      displayName: "National Museum of Ethiopia",
      streetAddress: "King George VI Street, Addis Ababa",
      locality: "Addis Ababa",
      country: "Ethiopia",
      countryCode: "ET",
      lat: 9.0384,
      long: 38.7621,
      timeZone: "Africa/Addis_Ababa",
      evidenceRef: "https://example.org/national-museum",
      affordances: ["Exhibitions", "History"],
      scale: "building",
    });
    const museumCafe = store.admitPublicPlace({
      venueIdentity: "fixture:addis-national-museum:cafeteria",
      displayName: "Museum Cafeteria",
      streetAddress: "King George VI Street, Addis Ababa",
      locality: "Addis Ababa",
      country: "Ethiopia",
      countryCode: "ET",
      lat: 9.0384,
      long: 38.7621,
      timeZone: "Africa/Addis_Ababa",
      evidenceRef: "https://example.org/national-museum#cafeteria",
      affordances: ["Coffee", "Sitting"],
      parentRef: museum.ref,
    });
    const museumGallery = store.admitPublicPlace({
      venueIdentity: "fixture:addis-national-museum:ethnographic-gallery",
      displayName: "Ethnographic Gallery",
      streetAddress: "King George VI Street, Addis Ababa",
      locality: "Addis Ababa",
      country: "Ethiopia",
      countryCode: "ET",
      lat: 9.0384,
      long: 38.7621,
      timeZone: "Africa/Addis_Ababa",
      evidenceRef: "https://example.org/national-museum#gallery",
      affordances: ["Exhibitions"],
      parentRef: museum.ref,
    });

    const merkato = store.admitPublicPlace({
      venueIdentity: "fixture:addis-merkato",
      displayName: "Addis Merkato",
      streetAddress: "Addis Ketema, Addis Ababa",
      locality: "Addis Ababa",
      country: "Ethiopia",
      countryCode: "ET",
      lat: 9.0319,
      long: 38.738,
      timeZone: "Africa/Addis_Ababa",
      evidenceRef: "https://example.org/merkato",
      affordances: ["Trade", "Market stalls"],
      scale: "complex",
    });
    const spiceSection = store.admitPublicPlace({
      venueIdentity: "fixture:addis-merkato:spices",
      displayName: "Merkato Spice Stalls",
      streetAddress: "Addis Ketema, Addis Ababa",
      locality: "Addis Ababa",
      country: "Ethiopia",
      countryCode: "ET",
      lat: 9.0319,
      long: 38.738,
      timeZone: "Africa/Addis_Ababa",
      evidenceRef: "https://example.org/merkato#spices",
      affordances: ["Food shopping"],
      parentRef: merkato.ref,
    });
    const metalSection = store.admitPublicPlace({
      venueIdentity: "fixture:addis-merkato:metalwork",
      displayName: "Merkato Metalwork Yard",
      streetAddress: "Addis Ketema, Addis Ababa",
      locality: "Addis Ababa",
      country: "Ethiopia",
      countryCode: "ET",
      lat: 9.0319,
      long: 38.738,
      timeZone: "Africa/Addis_Ababa",
      evidenceRef: "https://example.org/merkato#metalwork",
      affordances: ["Repair", "Trade"],
      parentRef: merkato.ref,
    });

    // Public venue parts walk within building (3 min, folds) and complex (6 min, needs gap).
    assert.deepEqual(
      moveWithin({ threadId: thread.threadId, fromRef: museumCafe.ref, toRef: museumGallery.ref, livedNowStore: store }),
      { containerRef: museum.ref, scale: "building", ms: MOVE_MS.building },
    );
    assert.equal(partOf({ threadId: thread.threadId, ref: museumGallery.ref, livedNowStore: store }), "National Museum of Ethiopia");
    const stop = (ref, startAt, endAt, travel = null) => ({ physicalPlaceRef: ref, startAt, endAt, travelFromPrevious: travel });
    const foldedMuseum = checkPlanTravel({
      threadId: thread.threadId,
      livedNowStore: store,
      stops: [
        stop(museumCafe.ref, "2026-12-24T09:00:00.000Z", "2026-12-24T09:30:00.000Z"),
        stop(museumGallery.ref, "2026-12-24T09:30:00.000Z", "2026-12-24T10:30:00.000Z"),
      ],
    });
    assert.equal(foldedMuseum[1].travelFromPrevious, "A short walk within the same place.");

    assert.deepEqual(
      moveWithin({ threadId: thread.threadId, fromRef: spiceSection.ref, toRef: metalSection.ref, livedNowStore: store }),
      { containerRef: merkato.ref, scale: "complex", ms: MOVE_MS.complex },
    );
    assert.throws(
      () => checkPlanTravel({
        threadId: thread.threadId,
        livedNowStore: store,
        stops: [
          stop(spiceSection.ref, "2026-12-24T09:00:00.000Z", "2026-12-24T09:30:00.000Z"),
          stop(metalSection.ref, "2026-12-24T09:30:00.000Z", "2026-12-24T10:30:00.000Z"),
        ],
      }),
      /without elapsed transit time/u,
    );

    // Childhood home with structured scale:"compound" and an atHome:true yard.
    const admitted = admitChildhoodPlaces({
      database: db,
      situatedLifeStore,
      threadId: thread.threadId,
      birthPlace: { city: "Addis Ababa", country: "Ethiopia" },
      household: {
        home: {
          neighbourhoodName: "Kirkos",
          shortLabel: "the family's two rooms in Kirkos",
          scale: "compound",
        },
      },
      episodes: [
        { place: "the shared compound yard", atHome: true },
        { place: "the shared compound yard", atHome: true },
      ],
      sourceReferences: [anchorEventId],
      recordedAt: "2026-12-22T00:00:00.002Z",
    });
    establishReGenesisStartingSituation({
      livedNowStore: store,
      database: db,
      threadId: thread.threadId,
      homePlaceRef: admitted.home.ref,
      anchorEventId,
      startAt: "2026-12-22T00:00:00.003Z",
      earliestEpochAt: "2026-12-22T00:00:00.000Z",
    });

    const yard = admitted.recurringPlaces[0];
    assert.equal(admitted.home.scale, "compound");
    assert.equal(yard.parentRef, admitted.home.ref);
    assert.deepEqual(
      moveWithin({ threadId: thread.threadId, fromRef: admitted.home.ref, toRef: yard.ref, livedNowStore: store }),
      { containerRef: admitted.home.ref, scale: "compound", ms: MOVE_MS.compound },
    );
    assert.equal(partOf({ threadId: thread.threadId, ref: yard.ref, livedNowStore: store }), "your home");

    // Persistence (LivedNowStore.recordPlan) shares walkFolds with checkPlanTravel:
    // accepts folded walks within a compound home and a building venue without a gap,
    // and still rejects zero-gap moves inside a complex or across separate venues.
    const recordPersonalPlan = (label, stops) => store.recordPlan({
      planId: livedPlanId({ subjectThreadId: thread.threadId, kind: "personal", authoredAt: "2026-12-22T06:00:00.000Z", label }),
      kind: "personal",
      subjectThreadId: thread.threadId,
      owner: { partyId: thread.threadId, kind: "thread" },
      authoredAt: "2026-12-22T06:00:00.000Z",
      horizonStart: stops[0].startAt,
      horizonEnd: stops.at(-1).endAt,
      sourceReferences: [anchorEventId, ...new Set(stops.map((s) => s.physicalPlaceRef))],
      cognition: { provider: "fixture", modelId: "containment-test", providerRequestId: null },
      stops: stops.map((s) => ({
        physicalPlaceRef: s.physicalPlaceRef,
        mediatedContext: null,
        startAt: s.startAt,
        endAt: s.endAt,
        activity: "Ordinary activity",
        outwardActivity: "at home",
        wakefulness: "awake",
        purpose: "Ordinary routine.",
        companionRefs: [],
        travelFromPrevious: s.travelFromPrevious ?? null,
      })),
    });

    const homePlan = recordPersonalPlan("folded-compound-home", [
      { physicalPlaceRef: admitted.home.ref, startAt: "2026-12-22T06:00:00.000Z", endAt: "2026-12-22T07:00:00.000Z" },
      { physicalPlaceRef: yard.ref, startAt: "2026-12-22T07:00:00.000Z", endAt: "2026-12-22T08:00:00.000Z", travelFromPrevious: "A short walk within the same place." },
    ]);
    assert.equal(homePlan.stops.length, 2, "recordPlan persists folded walk inside compound home");
    const plannedYard = plannedPositionAt(homePlan, "2026-12-22T07:00:00.000Z");
    assert.equal(plannedYard.kind, "at_place");
    assert.equal(plannedYard.location.placeRef, yard.ref, "folded walk plans directly at yard without transit gap");
    const enactedYard = store.enactCurrentSituation({
      situationId: livedSituationId({ threadId: thread.threadId, at: "2026-12-22T07:00:00.000Z", governingPlanRef: homePlan.planId }),
      threadId: thread.threadId,
      establishedAt: "2026-12-22T07:00:00.000Z",
      observation: {
        phase: plannedYard.kind,
        location: plannedYard.location,
        mediatedContext: null,
        activity: plannedYard.activity,
        outwardActivity: plannedYard.outwardActivity,
        wakefulness: plannedYard.wakefulness,
        reason: plannedYard.reason,
        participantRefs: [],
        evidenceRefs: [anchorEventId, yard.ref],
      },
    });
    assert.equal(enactedYard.location.placeRef, yard.ref, "folded walk enacts directly at yard without transit gap");

    const museumPlan = recordPersonalPlan("folded-museum-building", [
      { physicalPlaceRef: museumCafe.ref, startAt: "2026-12-22T09:00:00.000Z", endAt: "2026-12-22T09:30:00.000Z" },
      { physicalPlaceRef: museumGallery.ref, startAt: "2026-12-22T09:30:00.000Z", endAt: "2026-12-22T10:30:00.000Z", travelFromPrevious: "A short walk within the same place." },
    ]);
    assert.equal(museumPlan.stops.length, 2, "recordPlan persists folded walk inside building venue");

    assert.throws(
      () => recordPersonalPlan("unfolded-complex-gap", [
        { physicalPlaceRef: spiceSection.ref, startAt: "2026-12-22T11:00:00.000Z", endAt: "2026-12-22T11:30:00.000Z" },
        { physicalPlaceRef: metalSection.ref, startAt: "2026-12-22T11:30:00.000Z", endAt: "2026-12-22T12:00:00.000Z", travelFromPrevious: "Walk across Merkato." },
      ]),
      /requires elapsed transit time/u,
      "recordPlan still requires transit gap inside a complex",
    );
    assert.throws(
      () => recordPersonalPlan("unfolded-journey-gap", [
        { physicalPlaceRef: admitted.home.ref, startAt: "2026-12-22T13:00:00.000Z", endAt: "2026-12-22T13:30:00.000Z" },
        { physicalPlaceRef: museum.ref, startAt: "2026-12-22T13:30:00.000Z", endAt: "2026-12-22T14:30:00.000Z", travelFromPrevious: "Minibus to Arat Kilo." },
      ]),
      /requires elapsed transit time/u,
      "recordPlan still requires transit gap between separate venues",
    );

    // Rejects unknown scale or unadmitted public parentRef.
    assert.throws(
      () => store.admitPublicPlace({
        venueIdentity: "fixture:bad-scale",
        displayName: "Bad Scale Place",
        streetAddress: "1 Main St",
        locality: "Addis Ababa",
        country: "Ethiopia",
        countryCode: "ET",
        lat: 9.03,
        long: 38.76,
        timeZone: "Africa/Addis_Ababa",
        evidenceRef: "https://example.org/bad-scale",
        affordances: ["Sitting"],
        scale: "city",
      }),
      /scale must be dwelling, compound, building, or complex/u,
    );
    assert.throws(
      () => store.admitPublicPlace({
        venueIdentity: "fixture:bad-parent",
        displayName: "Orphan Part",
        streetAddress: "1 Main St",
        locality: "Addis Ababa",
        country: "Ethiopia",
        countryCode: "ET",
        lat: 9.03,
        long: 38.76,
        timeZone: "Africa/Addis_Ababa",
        evidenceRef: "https://example.org/bad-parent",
        affordances: ["Sitting"],
        parentRef: "wpl_missing_parent_000000000000",
      }),
      /parentRef must name an admitted public venue/u,
    );
  } finally {
    db.close();
    store.close();
    situatedLifeStore.close?.();
    worldStore.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
