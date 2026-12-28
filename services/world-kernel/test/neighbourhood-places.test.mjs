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
import {
  listDiscoverableWorldPublicPlaces,
  resolveWorldPlace,
  worldPlaceRef,
} from "../src/live-world-geography.mjs";
import {
  admitNeighbourhoodCommonPlaces,
  upgradeThreadNeighbourhoodToShared,
} from "../src/neighbourhood-places.mjs";
import { journeyBy, locatedEnd, waysOfGoing } from "../src/journeys.mjs";
import { createJourneyTables, journeyFacts } from "../src/journey-store.mjs";
import { walkFolds } from "../src/place-containment.mjs";
import { livedPlanId, livedSituationId } from "../src/lived-now.mjs";
import { retractThreadForPilotReGenesis } from "../src/thread-re-genesis-retraction.mjs";
import { installedWorldStateStorage } from "./support/world-state-storage-fixture.mjs";
import { SYNTHETIC_THREAD_ROSTER } from "../../../tools/test-infra/synthetic-threads.mjs";
import {
  ensureCohortNeighbourhoodPlaces,
  listNeighbourhoodPlacesFiles,
  loadNeighbourhoodPlacesIntoDatabase,
  neighbourhoodPlacesFilePath,
  readNeighbourhoodPlacesFile,
  readNeighbourhoodPlacesForCandidate,
} from "../../../tools/world/load-neighbourhood-places.mjs";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const MINA = JSON.parse(readFileSync(path.join(REPO_ROOT, "fixtures/threads/mina.thread.json"), "utf8"));
const AT = "2026-12-22T09:00:00.000Z";
const ADDIS_CITY_GEO = Object.freeze({
  locality: "Addis Ababa",
  country: "Ethiopia",
  countryCode: "ET",
  lat: 9.03,
  long: 38.74,
  timeZone: "Africa/Addis_Ababa",
  evidenceRef: "fixture:addis-city",
});
const NAIROBI_CITY_GEO = Object.freeze({
  locality: "Nairobi",
  country: "Kenya",
  countryCode: "KE",
  lat: -1.2864,
  long: 36.8172,
  timeZone: "Africa/Nairobi",
  evidenceRef: "fixture:nairobi-city",
});

function seedAddisCity(db) {
  return resolveWorldPlace(db, {
    name: "Addis Ababa",
    country: "Ethiopia",
    kind: "city",
    geography: ADDIS_CITY_GEO,
  });
}

function seedNairobiCity(db) {
  return resolveWorldPlace(db, {
    name: "Nairobi",
    country: "Kenya",
    kind: "city",
    geography: NAIROBI_CITY_GEO,
  });
}

function writeFixtureNeighbourhoodFiles(rootDir) {
  const daily = (from, to) => [{ days: [0, 1, 2, 3, 4, 5, 6], from, to }];

  // Top-level city venue JSON should be ignored by neighbourhood loader.
  mkdirSync(path.join(rootDir, "data/world/places"), { recursive: true });
  writeFileSync(
    path.join(rootDir, "data/world/places/addis-ababa-museum.json"),
    JSON.stringify({ schema: "fibre.public-place.v1", displayName: "National Museum of Ethiopia" }, null, 2),
  );

  // Three-scale files: data/world/places/<city>/<sub-city>/<neighbourhood>.json
  const kirkosDir = path.join(rootDir, "data/world/places/addis-ababa/kirkos");
  const lidetaDir = path.join(rootDir, "data/world/places/addis-ababa/lideta");
  const nairobiDir = path.join(rootDir, "data/world/places/nairobi");
  mkdirSync(kirkosDir, { recursive: true });
  mkdirSync(lidetaDir, { recursive: true });
  mkdirSync(nairobiDir, { recursive: true });

  const kazanchis = {
    schema: "fibre.neighbourhood-places.v1",
    neighbourhood: "Kazanchis",
    subCity: "Kirkos",
    locality: "Addis Ababa",
    country: "Ethiopia",
    countryCode: "ET",
    mapPrecision: "neighbourhood",
    evidence: "fixture:2026-12-28:kazanchis",
    places: [
      {
        displayName: "Kazanchis morning market",
        kind: "open-air market",
        neighbourhood: "Kazanchis",
        description: "Produce and spice stalls tucked off the Kazanchis side street where neighbours shop before work.",
        affordances: ["shop for produce", "exchange greetings with neighbours"],
        openingHours: daily("06:30", "19:00"),
        properName: false,
        evidenceRef: null,
      },
      {
        displayName: "Kazanchis buna corner",
        kind: "coffee house",
        neighbourhood: "Kazanchis",
        description: "Low wooden benches beside a charcoal brazier where residents pause for roasted coffee.",
        affordances: ["drink coffee", "talk with neighbours"],
        openingHours: daily("07:00", "20:00"),
        properName: false,
        evidenceRef: null,
      },
    ],
  };

  const teklehaimanot = {
    schema: "fibre.neighbourhood-places.v1",
    neighbourhood: "Teklehaimanot",
    subCity: "Lideta",
    locality: "Addis Ababa",
    country: "Ethiopia",
    countryCode: "ET",
    mapPrecision: "neighbourhood",
    evidence: "fixture:2026-12-28:teklehaimanot",
    places: [
      {
        displayName: "Teklehaimanot grain stalls",
        kind: "neighbourhood market",
        neighbourhood: "Teklehaimanot",
        description: "Teff, lentils and flour sacks weighed out along the Lideta side road.",
        affordances: ["buy groceries", "meet neighbours"],
        openingHours: daily("07:00", "18:30"),
        properName: false,
        evidenceRef: null,
      },
      {
        displayName: "Teklehaimanot tea room",
        kind: "tea house",
        neighbourhood: "Teklehaimanot",
        description: "A narrow room with spiced tea, fresh bread and a radio behind the counter.",
        affordances: ["have tea", "sit and listen to the radio"],
        openingHours: daily("07:00", "20:00"),
        properName: false,
        evidenceRef: null,
      },
    ],
  };

  // Two-scale file (subCity: null): data/world/places/<city>/<neighbourhood>.json
  const kilimani = {
    schema: "fibre.neighbourhood-places.v1",
    neighbourhood: "Kilimani",
    subCity: null,
    locality: "Nairobi",
    country: "Kenya",
    countryCode: "KE",
    mapPrecision: "neighbourhood",
    evidence: "fixture:2026-12-28:kilimani",
    places: [
      {
        displayName: "Kilimani roadside greengrocer",
        kind: "produce stall",
        neighbourhood: "Kilimani",
        description: "A shaded row of sukuma wiki, tomatoes and fruit baskets along a Kilimani lane.",
        affordances: ["buy vegetables", "chat with neighbours"],
        openingHours: daily("07:00", "19:30"),
        properName: false,
        evidenceRef: null,
      },
    ],
  };

  writeFileSync(path.join(kirkosDir, "kazanchis.json"), JSON.stringify(kazanchis, null, 2));
  writeFileSync(path.join(lidetaDir, "teklehaimanot.json"), JSON.stringify(teklehaimanot, null, 2));
  writeFileSync(path.join(nairobiDir, "kilimani.json"), JSON.stringify(kilimani, null, 2));
  return { kazanchis, teklehaimanot, kilimani };
}

function seedThread(worldStore, threadId, name) {
  const thread = structuredClone(MINA);
  thread.threadId = threadId;
  thread.identity.name = name;
  thread.provenance.lastEventId = `evt_${threadId}`;
  worldStore.seedThread(thread);
  return worldStore.getThread(threadId);
}

test("three-scale locality unifies shared sub-cities and neighbourhoods, teaches unlisted common places with physicalVenue, supports co-presence, and routes local walks", async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "fibre-n0-hood-"));
  const dbPath = path.join(dir, "world.sqlite");
  const storage = installedWorldStateStorage(dbPath);
  const worldStore = openWorldStore(storage);
  const livedNow = openLivedNowStore(storage);
  const experience = openLivedExperienceStore(storage);
  const situatedLife = openSituatedLifeStore(storage);
  const db = new DatabaseSync(dbPath);

  try {
    // Seed shared city places carrying timeZone (neighbourhood JSONs carry no timeZone).
    seedAddisCity(db);
    seedNairobiCity(db);

    const kazanchisThreads = [
      seedThread(worldStore, "thr_n0_k1", SYNTHETIC_THREAD_ROSTER[0].name),
      seedThread(worldStore, "thr_n0_k2", SYNTHETIC_THREAD_ROSTER[1].name),
      seedThread(worldStore, "thr_n0_k3", SYNTHETIC_THREAD_ROSTER[2].name),
    ];
    const tekleThreads = [
      seedThread(worldStore, "thr_n0_l1", SYNTHETIC_THREAD_ROSTER[3].name),
      seedThread(worldStore, "thr_n0_l2", SYNTHETIC_THREAD_ROSTER[4].name),
    ];
    const nairobiThread = seedThread(worldStore, "thr_n0_n1", SYNTHETIC_THREAD_ROSTER[5].name);

    writeFixtureNeighbourhoodFiles(dir);
    const kazanchisData = readNeighbourhoodPlacesFile({
      root: dir,
      locality: "Addis Ababa",
      subCity: "Kirkos",
      neighbourhood: "Kazanchis",
    });
    const tekleData = readNeighbourhoodPlacesFile({
      root: dir,
      locality: "Addis Ababa",
      subCity: "Lideta",
      neighbourhood: "Teklehaimanot",
    });
    const kilimaniData = readNeighbourhoodPlacesFile({
      root: dir,
      locality: "Nairobi",
      subCity: null,
      neighbourhood: "Kilimani",
    });
    assert.ok(kazanchisData && tekleData && kilimaniData, "three-scale and two-scale fixture files load");

    // Admit childhood places for all 3 Kazanchis neighbours (first supplies data; others inherit admitted places).
    const kazanchisAdmitted = kazanchisThreads.map((t, i) => admitChildhoodPlaces({
      database: db,
      situatedLifeStore: situatedLife,
      experienceStore: experience,
      threadId: t.threadId,
      birthPlace: "Addis Ababa, Ethiopia",
      household: {
        strata: { subCity: "Kirkos" },
        home: {
          subCityName: "Kirkos",
          neighbourhoodName: "Kazanchis",
          shortLabel: `the family rooms #${i + 1} in Kazanchis`,
          scale: "compound",
        },
      },
      episodes: [
        { place: "a café in Kazanchis", atHome: false },
        { place: "a café in Kazanchis", atHome: false },
      ],
      neighbourhoodPlaces: i === 0 ? kazanchisData : null,
      sourceReferences: [t.provenance.lastEventId],
      recordedAt: AT,
    }));

    const tekleAdmitted = tekleThreads.map((t, i) => admitChildhoodPlaces({
      database: db,
      situatedLifeStore: situatedLife,
      experienceStore: experience,
      threadId: t.threadId,
      birthPlace: "Addis Ababa, Ethiopia",
      household: {
        strata: { subCity: "Lideta" },
        home: {
          subCityName: "Lideta",
          neighbourhoodName: "Teklehaimanot",
          shortLabel: `the flat #${i + 1} in Teklehaimanot`,
          scale: "dwelling",
        },
      },
      neighbourhoodPlaces: tekleData,
      sourceReferences: [t.provenance.lastEventId],
      recordedAt: AT,
    }));

    // City with subCityName: null parents neighbourhood directly to city.
    const kilimaniAdmitted = admitChildhoodPlaces({
      database: db,
      situatedLifeStore: situatedLife,
      experienceStore: experience,
      threadId: nairobiThread.threadId,
      birthPlace: "Nairobi, Kenya",
      household: {
        home: {
          subCityName: null,
          neighbourhoodName: "Kilimani",
          shortLabel: "the garden flat in Kilimani",
          scale: "dwelling",
        },
      },
      neighbourhoodPlaces: kilimaniData,
      sourceReferences: [nairobiThread.provenance.lastEventId],
      recordedAt: AT,
    });

    // 1. Chain is city -> sub_city -> neighbourhood -> home (private); subCityName: null skips sub_city.
    const kazSubCityRefs = new Set(kazanchisAdmitted.map((r) => r.subCity.ref));
    const kazHoodRefs = new Set(kazanchisAdmitted.map((r) => r.neighbourhood.ref));
    const tekSubCityRefs = new Set(tekleAdmitted.map((r) => r.subCity.ref));
    const tekHoodRefs = new Set(tekleAdmitted.map((r) => r.neighbourhood.ref));
    assert.equal(kazSubCityRefs.size, 1, "Kirkos x3 must share one sub_city ref");
    assert.equal(kazHoodRefs.size, 1, "Kazanchis x3 must share one neighbourhood ref");
    assert.equal(tekSubCityRefs.size, 1, "Lideta x2 must share one sub_city ref");
    assert.equal(tekHoodRefs.size, 1, "Teklehaimanot x2 must share one neighbourhood ref");

    assert.equal(kazanchisAdmitted[0].subCity.placeKind, "sub_city");
    assert.equal(kazanchisAdmitted[0].subCity.ownerThreadId, undefined, "shared sub_city has no ownerThreadId");
    assert.equal(kazanchisAdmitted[0].subCity.parentRef, kazanchisAdmitted[0].city.ref);

    assert.equal(kazanchisAdmitted[0].neighbourhood.placeKind, "neighbourhood");
    assert.equal(kazanchisAdmitted[0].neighbourhood.subCity, "Kirkos");
    assert.equal(kazanchisAdmitted[0].neighbourhood.ownerThreadId, undefined, "shared neighbourhood has no ownerThreadId");
    assert.equal(kazanchisAdmitted[0].neighbourhood.parentRef, kazanchisAdmitted[0].subCity.ref);
    assert.equal(kazanchisAdmitted[0].home.parentRef, kazanchisAdmitted[0].neighbourhood.ref);
    assert.equal(
      kazanchisAdmitted[0].neighbourhood.ref,
      worldPlaceRef({ name: "Kazanchis", subCity: "Kirkos", city: "Addis Ababa", country: "Ethiopia", kind: "neighbourhood" }),
    );
    // Neighbourhood ref is keyed by city + sub-city + neighbourhood (same name in different sub-cities differs).
    assert.notEqual(
      worldPlaceRef({ name: "Market Quarter", subCity: "Kirkos", city: "Addis Ababa", country: "Ethiopia", kind: "neighbourhood" }),
      worldPlaceRef({ name: "Market Quarter", subCity: "Lideta", city: "Addis Ababa", country: "Ethiopia", kind: "neighbourhood" }),
      "same neighbourhood name in different sub-cities must have distinct refs",
    );

    // Where subCityName is null, neighbourhood parents directly to city.
    assert.equal(kilimaniAdmitted.subCity, null);
    assert.equal(kilimaniAdmitted.neighbourhood.parentRef, kilimaniAdmitted.city.ref);
    assert.equal(kilimaniAdmitted.home.parentRef, kilimaniAdmitted.neighbourhood.ref);

    // Homes and personal childhood corners stay private per Thread.
    assert.notEqual(kazanchisAdmitted[0].home.ref, kazanchisAdmitted[1].home.ref, "homes stay private");
    assert.equal(kazanchisAdmitted[0].home.ownerThreadId, kazanchisThreads[0].threadId);
    assert.notEqual(
      kazanchisAdmitted[0].recurringPlaces[0].ref,
      kazanchisAdmitted[1].recurringPlaces[0].ref,
      "personal childhood corners stay private",
    );

    // 2. Residents learn their neighbourhood's common places; unlisted places stay out of City Guide.
    const k1Public = livedNow.listKnownPublicPlaces(kazanchisThreads[0].threadId);
    const k2Public = livedNow.listKnownPublicPlaces(kazanchisThreads[1].threadId);
    const l1Public = livedNow.listKnownPublicPlaces(tekleThreads[0].threadId);
    const n1Public = livedNow.listKnownPublicPlaces(nairobiThread.threadId);
    assert.equal(k1Public.length, kazanchisData.places.length);
    assert.equal(k2Public.length, kazanchisData.places.length, "second Kazanchis resident learns already-admitted common places");
    assert.equal(l1Public.length, tekleData.places.length);
    assert.equal(n1Public.length, kilimaniData.places.length);
    assert.ok(k1Public.every((p) => p.physicalVenue?.ref && p.parentRef === kazanchisAdmitted[0].neighbourhood.ref && p.mapPrecision === "neighbourhood"));
    assert.ok(k1Public.every((p) => p.discovery?.listed === false));
    assert.equal(
      listDiscoverableWorldPublicPlaces(db, { locality: "Addis Ababa", countryCode: "ET", at: AT }).length,
      0,
      "unlisted neighbourhood common places must not leak into city-wide City Guide",
    );

    // 3. Two Kazanchis neighbours enacted at Kazanchis morning market are co-present via physicalVenue.
    const market = k1Public.find((p) => p.displayName === "Kazanchis morning market");
    assert.ok(market?.physicalVenue?.ref, "Kazanchis morning market carries physicalVenue");
    for (const t of kazanchisThreads.slice(0, 2)) {
      const planId = livedPlanId({ subjectThreadId: t.threadId, kind: "personal", authoredAt: AT });
      livedNow.recordPlan({
        planId,
        kind: "personal",
        subjectThreadId: t.threadId,
        owner: { partyId: t.threadId, kind: "thread" },
        authoredAt: AT,
        horizonStart: AT,
        horizonEnd: "2026-12-22T12:00:00.000Z",
        sourceReferences: [t.provenance.lastEventId, market.ref],
        cognition: { provider: "fixture", modelId: "n0-test", providerRequestId: null },
        stops: [{
          startAt: AT,
          endAt: "2026-12-22T12:00:00.000Z",
          physicalPlaceRef: market.ref,
          mediatedContext: null,
          activity: "Buying vegetables at Kazanchis morning market.",
          outwardActivity: "shopping at the market",
          wakefulness: "awake",
          purpose: "Errand.",
          companionRefs: [],
          travelFromPrevious: null,
        }],
      });
      livedNow.enactCurrentSituation({
        situationId: livedSituationId({ threadId: t.threadId, at: AT }),
        threadId: t.threadId,
        establishedAt: AT,
        observation: {
          phase: "at_place",
          location: { kind: "place", placeRef: market.ref },
          mediatedContext: null,
          activity: "Buying vegetables at Kazanchis morning market.",
          outwardActivity: "shopping at the market",
          wakefulness: "awake",
          reason: "Errand.",
          participantRefs: [],
          evidenceRefs: [t.provenance.lastEventId, market.ref],
        },
      });
    }
    const coPresent = livedNow.listCurrentVenueSituations({
      venueRef: market.physicalVenue.ref,
      at: "2026-12-22T09:30:00.000Z",
      excludeThreadId: kazanchisThreads[0].threadId,
    });
    assert.deepEqual(
      coPresent.map((s) => s.threadId),
      [kazanchisThreads[1].threadId],
      "Kazanchis neighbours at a neighbourhood common place are co-present via physicalVenue",
    );

    // 4. Journeys: locatedEnd stops at Kazanchis (with sub-city in geocodable address),
    //    home -> market is a local walk (0 routing calls), and Kazanchis -> Teklehaimanot caches once.
    const journeyDb = new DatabaseSync(":memory:");
    createJourneyTables(journeyDb);
    const facts = journeyFacts(journeyDb);
    const addisWays = waysOfGoing({ countryCode: "ET", locality: "Addis Ababa" });
    const footWay = addisWays.ways.find((w) => w.name === "on foot");
    const busWay = addisWays.ways.find((w) => w.name === "minibus taxi");
    assert.equal(
      walkFolds({
        threadId: kazanchisThreads[0].threadId,
        fromRef: kazanchisAdmitted[0].home.ref,
        toRef: market.ref,
        availableMs: 0,
        livedNowStore: livedNow,
      }),
      null,
      "home to neighbourhood market does not fold as an inside-home walk",
    );
    const marketEnd = locatedEnd({
      threadId: kazanchisThreads[0].threadId,
      ref: market.ref,
      livedNowStore: livedNow,
      facts,
    });
    assert.equal(marketEnd?.ref, kazanchisAdmitted[0].neighbourhood.ref);
    assert.equal(marketEnd?.address, "Kazanchis, Kirkos, Addis Ababa, Ethiopia");

    const localWalk = await journeyBy({
      threadId: kazanchisThreads[0].threadId,
      fromRef: kazanchisAdmitted[0].home.ref,
      toRef: market.ref,
      way: footWay,
      city: addisWays,
      at: AT,
      livedNowStore: livedNow,
      facts,
      route: async () => { throw new Error("intra-neighbourhood walk must not call routing API"); },
    });
    assert.equal(localWalk?.near, true);
    assert.equal(localWalk?.ms, addisWays.aroundNeighbourhood.footMinutes * 60_000);

    const tekleMarket = l1Public.find((p) => p.displayName === "Teklehaimanot grain stalls");
    let routeCalls = 0;
    const stubRoute = async () => {
      routeCalls += 1;
      return {
        ms: 14 * 60_000,
        distanceM: 3800,
        from: { lat: 9.015, long: 38.768 },
        to: { lat: 9.019, long: 38.742 },
        source: { provider: "stub-routes", travelMode: "DRIVE" },
      };
    };
    const trip1 = await journeyBy({
      threadId: kazanchisThreads[0].threadId,
      fromRef: market.ref,
      toRef: tekleMarket.ref,
      way: busWay,
      city: addisWays,
      at: AT,
      livedNowStore: livedNow,
      facts,
      route: stubRoute,
    });
    const trip2 = await journeyBy({
      threadId: kazanchisThreads[1].threadId,
      fromRef: kazanchisAdmitted[1].home.ref,
      toRef: tekleMarket.ref,
      way: busWay,
      city: addisWays,
      at: AT,
      livedNowStore: livedNow,
      facts,
      route: stubRoute,
    });
    assert.equal(routeCalls, 1, "shared neighbourhood refs let neighbour #2 reuse cached Kazanchis->Teklehaimanot route");
    assert.equal(trip1?.ms, trip2?.ms);
    journeyDb.close();

    // 5. Retracting one Kazanchis neighbour preserves shared sub_city and neighbourhood for others.
    retractThreadForPilotReGenesis({
      storage,
      threadId: kazanchisThreads[0].threadId,
      retractedAt: "2026-12-23T00:00:00.000Z",
    });
    assert.equal(
      livedNow.getWorldPlace(kazanchisThreads[1].threadId, kazanchisAdmitted[1].subCity.ref)?.placeKind,
      "sub_city",
      "retracting one neighbour preserves shared sub_city for others",
    );
    assert.equal(
      livedNow.getWorldPlace(kazanchisThreads[1].threadId, kazanchisAdmitted[1].neighbourhood.ref)?.placeKind,
      "neighbourhood",
      "retracting one neighbour preserves shared neighbourhood for others",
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

test("neighbourhood common-place loader discovers three-scale and two-scale data files idempotently and upgrades legacy per-Thread neighbourhoods", () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "fibre-n0-loader-"));
  const dbPath = path.join(dir, "world.sqlite");
  const storage = installedWorldStateStorage(dbPath);
  const worldStore = openWorldStore(storage);
  const livedNow = openLivedNowStore(storage);
  const db = new DatabaseSync(dbPath);

  try {
    writeFixtureNeighbourhoodFiles(dir);

    // Path conventions match tools/world/author-neighbourhood-places.mjs.
    assert.equal(
      neighbourhoodPlacesFilePath({ root: dir, locality: "Addis Ababa", subCity: "Kirkos", neighbourhood: "Kazanchis" }),
      path.join(dir, "data/world/places/addis-ababa/kirkos/kazanchis.json"),
    );
    assert.equal(
      neighbourhoodPlacesFilePath({ root: dir, locality: "Nairobi", subCity: null, neighbourhood: "Kilimani" }),
      path.join(dir, "data/world/places/nairobi/kilimani.json"),
    );

    // Candidate lookup uses home.subCityName / strata.subCity + home.neighbourhoodName.
    const fromCandidate = readNeighbourhoodPlacesForCandidate({
      civil: { birthPlace: "Addis Ababa, Ethiopia" },
      household: {
        strata: { subCity: "Kirkos" },
        home: { subCityName: "Kirkos", neighbourhoodName: "Kazanchis" },
      },
    }, { root: dir });
    assert.equal(fromCandidate?.neighbourhood, "Kazanchis");
    assert.equal(fromCandidate?.subCity, "Kirkos");

    // 0. Discovery finds both 3-scale and 2-scale files, ignores top-level city venues, and fails closed without city timeZone.
    const files = listNeighbourhoodPlacesFiles({ root: dir });
    assert.equal(files.length, 3, "discovers all 3-scale and 2-scale neighbourhood files while ignoring city venues");
    assert.throws(
      () => admitNeighbourhoodCommonPlaces({ database: db, record: files[0].record, recordedAt: AT }),
      /require a city timeZone/u,
      "neighbourhood admission refuses to invent a timeZone when the city place lacks one",
    );

    // 1. Once city places carry timeZone, all files load and replay idempotently.
    seedAddisCity(db);
    seedNairobiCity(db);
    const first = loadNeighbourhoodPlacesIntoDatabase({ database: db, root: dir, recordedAt: AT });
    const second = loadNeighbourhoodPlacesIntoDatabase({ database: db, root: dir, recordedAt: AT });
    assert.equal(first.length, files.length);
    assert.deepEqual(
      first.map((x) => [x.subCity, x.neighbourhood, x.neighbourhoodRef, x.commonPlacesCount]),
      second.map((x) => [x.subCity, x.neighbourhood, x.neighbourhoodRef, x.commonPlacesCount]),
      "loader is strictly idempotent",
    );
    const kazEntry = first.find((x) => x.neighbourhood === "Kazanchis");
    const kilEntry = first.find((x) => x.neighbourhood === "Kilimani");
    assert.equal(kazEntry?.subCity, "Kirkos");
    assert.ok(kazEntry?.subCityRef?.startsWith("wpl_"));
    assert.equal(kilEntry?.subCity, null);
    assert.equal(kilEntry?.subCityRef, null);

    // 2. Legacy pre-N0 lab copy with per-Thread `kind: "place"` neighbourhoods upgrades cleanly to shared ref.
    const tA = seedThread(worldStore, "thr_n0_legacy_a", SYNTHETIC_THREAD_ROSTER[5].name);
    const tB = seedThread(worldStore, "thr_n0_legacy_b", SYNTHETIC_THREAD_ROSTER[6].name);
    const homeRefs = [];
    for (const [idx, t] of [tA, tB].entries()) {
      const city = resolveWorldPlace(db, { threadId: t.threadId, name: "Nairobi", country: "Kenya", kind: "city", geography: NAIROBI_CITY_GEO });
      const oldHood = resolveWorldPlace(db, { threadId: t.threadId, name: "Kilimani", city: "Nairobi", country: "Kenya", kind: "place", geography: NAIROBI_CITY_GEO, parentRef: city.ref });
      const home = resolveWorldPlace(db, { threadId: t.threadId, name: `family rooms ${idx + 1} in Kilimani`, city: "Nairobi", country: "Kenya", kind: "place", geography: NAIROBI_CITY_GEO, parentRef: oldHood.ref });
      homeRefs.push(home.ref);
    }

    const upgraded = ensureCohortNeighbourhoodPlaces({
      database: db,
      livedNowStore: livedNow,
      threadIds: [tA.threadId, tB.threadId],
      root: dir,
      recordedAt: AT,
    });
    assert.equal(upgraded.length, 2);
    assert.equal(upgraded[0].neighbourhoodRef, upgraded[1].neighbourhoodRef, "upgraded neighbours share one Kilimani ref");
    assert.ok(upgraded[0].upgraded && upgraded[1].upgraded);
    assert.equal(upgraded[0].commonPlacesLearned, 1);
    assert.equal(upgraded[1].commonPlacesLearned, 1);
    assert.equal(
      livedNow.getWorldPlace(tA.threadId, homeRefs[0]).parentRef,
      upgraded[0].neighbourhoodRef,
      "home reparented under shared Kilimani neighbourhood",
    );
    assert.equal(
      livedNow.getWorldPlace(tB.threadId, homeRefs[1]).parentRef,
      upgraded[1].neighbourhoodRef,
      "second home reparented under shared Kilimani neighbourhood",
    );

    const again = upgradeThreadNeighbourhoodToShared({ database: db, livedNowStore: livedNow, threadId: tA.threadId });
    assert.equal(again.upgraded, false);
    assert.equal(again.neighbourhood.ref, upgraded[0].neighbourhoodRef);

    // 3. A pre-N0 Addis lab never admitted the sub-city: given it from the lab's
    // candidates, the upgraded neighbourhood is the very ref its authored
    // three-scale common places hang under, and its residents learn them.
    const tC = seedThread(worldStore, "thr_n0_legacy_c", SYNTHETIC_THREAD_ROSTER[3].name);
    const tD = seedThread(worldStore, "thr_n0_legacy_d", SYNTHETIC_THREAD_ROSTER[4].name);
    for (const t of [tC, tD]) {
      const city = resolveWorldPlace(db, { threadId: t.threadId, name: "Addis Ababa", country: "Ethiopia", kind: "city", geography: ADDIS_CITY_GEO });
      const oldHood = resolveWorldPlace(db, { threadId: t.threadId, name: "Kazanchis", city: "Addis Ababa", country: "Ethiopia", kind: "place", geography: ADDIS_CITY_GEO, parentRef: city.ref });
      resolveWorldPlace(db, { threadId: t.threadId, name: `the family's rooms in Kazanchis ${t.threadId}`, city: "Addis Ababa", country: "Ethiopia", kind: "place", geography: ADDIS_CITY_GEO, parentRef: oldHood.ref });
    }
    const addis = ensureCohortNeighbourhoodPlaces({ database: db, livedNowStore: livedNow, threadIds: [tC.threadId, tD.threadId], root: dir, recordedAt: AT,
      subCities: new Map([[tC.threadId, "Kirkos"], [tD.threadId, "Kirkos"]]) });
    assert.deepEqual(addis.map((x) => x.neighbourhoodRef), [kazEntry.neighbourhoodRef, kazEntry.neighbourhoodRef]);
    assert.ok(addis.every((x) => x.subCity === "Kirkos" && x.commonPlacesLearned === kazEntry.commonPlacesCount));
    // Its private pre-N0 copy is kept but no longer among the places it knows
    // to go to: one Kazanchis, the one its neighbours share.
    const kazanchises = livedNow.listKnownPlaces(tC.threadId, { limit: 64 }).filter((place) => place.displayName === "Kazanchis");
    assert.deepEqual(kazanchises.map((place) => place.ref), [kazEntry.neighbourhoodRef]);
  } finally {
    db.close();
    livedNow.close();
    worldStore.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
