import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";

import { openWorldStore } from "../src/persistence.mjs";
import { openSituatedLifeStore } from "../src/situated-life-store.mjs";
import { openLivedExperienceStore } from "../src/lived-experience-store.mjs";
import { openLivedNowStore } from "../src/lived-now-store.mjs";
import { homeOf, householdHomeWith, householdOf } from "../src/household-presence.mjs";
import { listKnownWorldPlaces } from "../src/live-world-geography.mjs";
import {
  admitChildhoodPlaces,
  conciseHomeName,
  conciseNeighbourhoodName,
  establishReGenesisStartingSituation,
  isHomeSubspace,
  recurringChildhoodPlaces,
} from "../src/childhood-places.mjs";
import {
  admitChildhoodHouseholdRelations,
  relationKindForHouseholdRole,
} from "../src/childhood-household-relations.mjs";
import { installedWorldStateStorage } from "./support/world-state-storage-fixture.mjs";
import { SYNTHETIC_THREAD_ROSTER } from "../../../tools/test-infra/synthetic-threads.mjs";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const MINA = JSON.parse(readFileSync(path.join(REPO_ROOT, "fixtures/threads/mina.thread.json"), "utf8"));

test("ADR-0053 childhood home, neighbourhood, and recurring places become real World places with place episodes and ADR-0051 marks", () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "fibre-childhood-places-"));
  const worldPath = path.join(dir, "world.sqlite");
  const storage = installedWorldStateStorage(worldPath);
  const worldStore = openWorldStore(storage);
  const situatedLifeStore = openSituatedLifeStore(storage);
  const experienceStore = openLivedExperienceStore(storage);
  const db = new DatabaseSync(worldPath);

  try {
    const thread = structuredClone(MINA);
    thread.threadId = "thr_childhood_places_01";
    thread.identity = { ...thread.identity, name: SYNTHETIC_THREAD_ROSTER[0].name };
    worldStore.seedThread(thread);
    const anchorEventId = worldStore.listEvents(thread.threadId)[0].eventId;

    const admitted = admitChildhoodPlaces({
      database: db,
      situatedLifeStore,
      experienceStore,
      threadId: thread.threadId,
      birthPlace: { city: "Addis Ababa", country: "Ethiopia" },
      household: {
        home: {
          neighbourhood: "Piassa",
          dwelling: "Courtyard stone house behind the tailors' lane",
        },
      },
      episodes: [
        { place: "Uncle's woodworking bench" },
        { place: "Uncle's woodworking bench" },
        { place: "Dirt football pitch behind St. George" },
        { place: "Dirt football pitch behind St. George" },
        { place: "One-off roadside bus stop" },
      ],
      marks: [
        { place: "home", mark: "Initials carved quietly under the courtyard wooden bench", lasts: "weeks" },
      ],
      sourceReferences: [anchorEventId],
      recordedAt: "2026-12-21T12:00:00.000Z",
    });

    assert.match(admitted.city.ref, /^wpl_/u);
    assert.equal(admitted.city.countryCode, "ET", "city resolves canonical locality geography");
    assert.equal(admitted.home.countryCode, "ET", "home inherits city locality geography for City Guide discovery");
    assert.ok(Number.isFinite(admitted.home.lat) && Number.isFinite(admitted.home.long));
    assert.equal(admitted.neighbourhood.parentRef, admitted.city.ref);
    assert.equal(admitted.home.parentRef, admitted.neighbourhood.ref);
    assert.equal(admitted.recurringPlaces.length, 2, "only places recurring >=2 episodes are admitted");
    assert.ok(admitted.recurringPlaces.every((p) => p.parentRef === admitted.neighbourhood.ref));

    const known = listKnownWorldPlaces(db, thread.threadId);
    const knownRefs = new Set(known.map((p) => p.ref));
    assert.ok(knownRefs.has(admitted.neighbourhood.ref));
    assert.ok(knownRefs.has(admitted.home.ref));
    for (const p of admitted.recurringPlaces) assert.ok(knownRefs.has(p.ref));

    const currentEpisodes = situatedLifeStore.listCurrentPlaceEpisodes(thread.threadId);
    assert.ok(currentEpisodes.some((e) => e.place.placeId === admitted.home.ref && e.visibility === "private"));
    assert.ok(currentEpisodes.some((e) => e.place.placeId === admitted.neighbourhood.ref && e.visibility === "restricted"));

    const marks = experienceStore.listPlaceMarks(admitted.home.ref, { at: "2026-12-22T12:00:00.000Z" });
    assert.equal(marks.length, 1);
    assert.match(marks[0].mark, /courtyard wooden bench/u);

    // Idempotent re-admission creates zero duplicate place episodes
    const second = admitChildhoodPlaces({
      database: db,
      situatedLifeStore,
      experienceStore,
      threadId: thread.threadId,
      birthPlace: { city: "Addis Ababa", country: "Ethiopia" },
      household: {
        home: {
          neighbourhood: "Piassa",
          dwelling: "Courtyard stone house behind the tailors' lane",
        },
      },
      episodes: [
        { place: "Uncle's woodworking bench" },
        { place: "Uncle's woodworking bench" },
      ],
      sourceReferences: [anchorEventId],
      recordedAt: "2026-12-21T12:00:00.000Z",
    });
    assert.equal(second.home.ref, admitted.home.ref);
    assert.equal(situatedLifeStore.listCurrentPlaceEpisodes(thread.threadId).length, currentEpisodes.length);
  } finally {
    db.close();
    experienceStore.close?.();
    situatedLifeStore.close?.();
    worldStore.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("ADR-0053 childhood household members are admitted as named non-live life relations and bare role labels are rejected", () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "fibre-childhood-hh-"));
  const worldPath = path.join(dir, "world.sqlite");
  const storage = installedWorldStateStorage(worldPath);
  const worldStore = openWorldStore(storage);
  const situatedLifeStore = openSituatedLifeStore(storage);

  try {
    const thread = structuredClone(MINA);
    thread.threadId = "thr_childhood_hh_01";
    thread.identity = { ...thread.identity, name: SYNTHETIC_THREAD_ROSTER[1].name };
    worldStore.seedThread(thread);
    const anchorEventId = worldStore.listEvents(thread.threadId)[0].eventId;

    assert.equal(relationKindForHouseholdRole("mother"), "social_parent");
    assert.equal(relationKindForHouseholdRole("older sister"), "sibling");
    assert.equal(relationKindForHouseholdRole("maternal grandmother"), "ancestor");
    assert.equal(relationKindForHouseholdRole("childhood neighbour"), "social_contact");

    const admitted = admitChildhoodHouseholdRelations({
      situatedLifeStore,
      threadId: thread.threadId,
      household: {
        members: [
          {
            name: "Almaz Tadesse",
            role: "mother",
            birthYear: 1968,
            occupation: "tailor",
            circumstances: "runs a small shop in Piassa",
            aliveAtEntry: true,
            livedWithChild: true,
            livesAt: "Piassa, Addis Ababa",
          },
          {
            name: "Dawit Bekele",
            role: "younger brother",
            birthYear: 1999,
            occupation: "mechanic apprentice",
            circumstances: "repairs motorbikes",
            aliveAtEntry: true,
            livesAt: "Piassa, Addis Ababa",
          },
        ],
      },
      formationRelations: [
        { name: "Almaz Tadesse", relation: "mother", alive: true, where: "Piassa", standing: "warm and steady" },
      ],
      sourceReferences: [anchorEventId],
      recordedAt: "2026-12-21T12:00:00.000Z",
    });

    assert.equal(admitted.length, 2);
    assert.equal(admitted[0].relatedParty.displayName, "Almaz Tadesse");
    assert.equal(admitted[0].relationKind, "social_parent");
    assert.equal(admitted[0].geneticContributionRole, "none", "household caregiver is never a genome source");
    assert.ok(admitted[0].factualRoleRefs.includes("household_role:mother"));
    assert.ok(admitted[0].relationshipFacts.some((f) => f.includes("occupation: tailor")));
    assert.equal(admitted[1].relatedParty.displayName, "Dawit Bekele");
    assert.equal(admitted[1].relationKind, "sibling");
    // Who of the household is home reads these relations back (lived-at-home design, A).
    const lived = openLivedNowStore(storage);
    assert.deepEqual(householdOf(lived.listHousehold(thread.threadId)).map((m) => [m.name, m.day]), [["Almaz Tadesse", "works"]],
      "only those who lived with the child are its household");
    lived.close?.();

    // Rejects bare generic role labels instead of personal names
    assert.throws(
      () => admitChildhoodHouseholdRelations({
        situatedLifeStore,
        threadId: thread.threadId,
        household: { members: [{ name: "Mother", role: "mother", aliveAtEntry: true }] },
        sourceReferences: [anchorEventId],
        recordedAt: "2026-12-21T12:00:00.000Z",
      }),
      /real personal name/u,
    );
  } finally {
    situatedLifeStore.close?.();
    worldStore.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("establishReGenesisStartingSituation advances frontier and wake boundary to admitted home append-only and idempotently", () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "fibre-childhood-start-"));
  const worldPath = path.join(dir, "world.sqlite");
  const storage = installedWorldStateStorage(worldPath);
  const worldStore = openWorldStore(storage);
  const situatedLifeStore = openSituatedLifeStore(storage);
  const livedNowStore = openLivedNowStore(storage);
  const db = new DatabaseSync(worldPath);

  try {
    // Seed one local Addis Ababa public venue so IANA time zone resolves from World truth.
    livedNowStore.admitPublicPlace({
      venueIdentity: "fixture:addis-library",
      displayName: "Abrehot Library",
      streetAddress: "1 King George VI St",
      locality: "Addis Ababa",
      country: "Ethiopia",
      countryCode: "ET",
      lat: 9.03,
      long: 38.76,
      timeZone: "Africa/Addis_Ababa",
      evidenceRef: "https://example.org/abrehot",
      affordances: ["Reading"],
    });

    const thread = structuredClone(MINA);
    thread.threadId = "thr_childhood_start_01";
    thread.identity = { ...thread.identity, name: SYNTHETIC_THREAD_ROSTER[2].name };
    worldStore.seedThread(thread);
    const anchorEventId = worldStore.listEvents(thread.threadId)[0].eventId;

    const admitted = admitChildhoodPlaces({
      database: db,
      situatedLifeStore,
      threadId: thread.threadId,
      birthPlace: { city: "Addis Ababa", country: "Ethiopia" },
      household: { home: { neighbourhood: "Bole", dwelling: "Two-room compound house in Bole" } },
      sourceReferences: [anchorEventId],
      recordedAt: "2026-12-22T00:00:00.002Z",
    });
    assert.equal(admitted.home.timeZone, "Africa/Addis_Ababa");

    const first = establishReGenesisStartingSituation({
      livedNowStore,
      database: db,
      threadId: thread.threadId,
      homePlaceRef: admitted.home.ref,
      anchorEventId,
      startAt: "2026-12-22T00:00:00.003Z",
      earliestEpochAt: "2026-12-22T00:00:00.000Z",
    });
    assert.equal(first.created, true);
    assert.equal(first.placeRef, admitted.home.ref);
    assert.equal(first.nextBoundaryDueAt, "2026-12-22T00:01:00.004Z");

    const current = livedNowStore.getCurrentSituation(thread.threadId);
    assert.equal(current?.situationId, first.situationId);
    assert.equal(current?.location?.placeRef, admitted.home.ref);
    assert.equal(livedNowStore.currentLocationTimeZone(thread.threadId), "Africa/Addis_Ababa");
    assert.equal(livedNowStore.coarseCurrentPlace(thread.threadId, admitted.home.ref)?.displayName, "Addis Ababa, Ethiopia");
    const boundary = livedNowStore.inspectLivedBoundary(thread.threadId);
    assert.equal(boundary?.situationId, first.situationId);
    assert.equal(boundary?.dueAt, "2026-12-22T00:01:00.004Z");

    const repeat = establishReGenesisStartingSituation({
      livedNowStore,
      database: db,
      threadId: thread.threadId,
      homePlaceRef: admitted.home.ref,
      anchorEventId,
      startAt: "2026-12-22T00:00:00.005Z",
      earliestEpochAt: "2026-12-22T00:00:00.000Z",
    });
    assert.equal(repeat.created, false);
    assert.equal(repeat.situationId, first.situationId);
    assert.equal(livedNowStore.listPlans(thread.threadId, { kind: "personal" }).length, 1);
  } finally {
    db.close();
    livedNowStore.close();
    situatedLifeStore.close?.();
    worldStore.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("childhood place naming condenses long dwelling and neighbourhood prose and deduplicates generic home echoes", () => {
  assert.equal(
    conciseNeighbourhoodName("A long-established Addis Ababa family in Akaki Kality, near minibus routes and workshops.", "Addis Ababa"),
    "Akaki Kality",
  );
  assert.equal(
    conciseNeighbourhoodName("A long-established Gulele neighbourhood on Addis Ababa's northern slopes.", "Addis Ababa"),
    "Gulele",
  );
  assert.equal(
    conciseNeighbourhoodName("A rented compound near Kazanchis in Kirkos, among workshops and kiosks.", "Addis Ababa"),
    "Kazanchis, Kirkos",
  );
  assert.equal(conciseNeighbourhoodName("Piassa", "Addis Ababa"), "Piassa");

  assert.equal(
    conciseHomeName("The family rents a modest two-room compound house with a corrugated roof and shared tap.", "Akaki Kality"),
    "Home in Akaki Kality",
  );
  assert.equal(
    conciseHomeName("The family rents a modest two-bedroom condominium flat with reliable electricity and a balcony.", "Kirkos"),
    "Home flat in Kirkos",
  );
  assert.equal(
    conciseHomeName("Courtyard stone house behind the tailors' lane", "Piassa"),
    "Courtyard stone house behind the tailors' lane",
  );

  const recurring = recurringChildhoodPlaces({
    episodes: [
      { place: "the family home in Kirkos" },
      { place: "the family home in Kirkos" },
      { place: "the family compound house in Lideta" },
      { place: "the family compound house in Lideta" },
      { place: "The grandparents' two rented rooms near Kazanchis" },
      { place: "The grandparents' two rented rooms near Kazanchis" },
      { place: "The shared cooking yard at the family home in Kirkos" },
      { place: "The shared cooking yard at the family home in Kirkos" },
      { place: "The youth centre in Kirkos" },
      { place: "The youth centre in Kirkos" },
    ],
    excludeNames: ["Addis Ababa", "Kirkos", "Home in Kirkos"],
  });
  assert.deepEqual(
    recurring.map((r) => [r.name, r.partOfHome]),
    [
      ["The shared cooking yard at the family home in Kirkos", true],
      ["The youth centre in Kirkos", false],
    ],
  );

  // Positive home sub-spaces
  assert.equal(isHomeSubspace("the shared yard of the family compound in Lideta"), true);
  assert.equal(isHomeSubspace("the sitting room of the family flat in Kirkos"), true);
  assert.equal(isHomeSubspace("the household table in the Lideta compound"), true);
  assert.equal(isHomeSubspace("The compound gate near Kazanchis"), true);

  // Negative: outside, named other owners, or multi-place venues stay neighbourhood places
  assert.equal(isHomeSubspace("a café near the Lideta compound"), false);
  assert.equal(isHomeSubspace("The lane outside the family compound in Gulele"), false);
  assert.equal(isHomeSubspace("Almaz Desta's compound in Akaki Kality"), false);
  assert.equal(isHomeSubspace("the mechanic's garage and the family home in Akaki Kality"), false);
  assert.equal(isHomeSubspace("The youth centre in Kirkos"), false);
});

test("home sub-spaces are admitted as children of home.ref so household presence treats them as home", () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "fibre-childhood-home-subspace-"));
  const worldPath = path.join(dir, "world.sqlite");
  const storage = installedWorldStateStorage(worldPath);
  const worldStore = openWorldStore(storage);
  const situatedLifeStore = openSituatedLifeStore(storage);
  const livedNowStore = openLivedNowStore(storage);
  const db = new DatabaseSync(worldPath);

  try {
    livedNowStore.admitPublicPlace({
      venueIdentity: "fixture:addis-abrehot-sub",
      displayName: "Abrehot Library",
      streetAddress: "1 King George VI St",
      locality: "Addis Ababa",
      country: "Ethiopia",
      countryCode: "ET",
      lat: 9.03,
      long: 38.76,
      timeZone: "Africa/Addis_Ababa",
      evidenceRef: "https://example.org/abrehot",
      affordances: ["Reading"],
    });

    const thread = structuredClone(MINA);
    thread.threadId = "thr_childhood_subspace_01";
    thread.identity = { ...thread.identity, name: SYNTHETIC_THREAD_ROSTER[3].name };
    worldStore.seedThread(thread);
    const anchorEventId = worldStore.listEvents(thread.threadId)[0].eventId;

    const admitted = admitChildhoodPlaces({
      database: db,
      situatedLifeStore,
      threadId: thread.threadId,
      birthPlace: { city: "Addis Ababa", country: "Ethiopia" },
      household: {
        home: {
          neighbourhood: "Kirkos",
          dwelling: "The family rents two rooms in an ageing compound house, sharing a water tap, latrine and cooking yard.",
        },
      },
      episodes: [
        { place: "The shared cooking yard at the family home in Kirkos" },
        { place: "The shared cooking yard at the family home in Kirkos" },
        { place: "The youth centre in Kirkos" },
        { place: "The youth centre in Kirkos" },
      ],
      sourceReferences: [anchorEventId],
      recordedAt: "2026-12-22T00:00:00.002Z",
    });

    admitChildhoodHouseholdRelations({
      situatedLifeStore,
      threadId: thread.threadId,
      household: {
        members: [
          {
            name: "Eyerusalem Tadesse",
            role: "mother",
            birthYear: 1972,
            occupation: "homemaker",
            aliveAtEntry: true,
            livedWithChild: true,
            livesAt: "The family home in Kirkos, Addis Ababa",
          },
          {
            name: "Samuel Kebede",
            role: "older brother",
            birthYear: 1995,
            occupation: "homemaker",
            aliveAtEntry: true,
            livedWithChild: true,
            livesAt: "Kolfe Keranio, Addis Ababa",
          },
        ],
      },
      sourceReferences: [anchorEventId],
      recordedAt: "2026-12-22T00:00:00.002Z",
    });

    establishReGenesisStartingSituation({
      livedNowStore,
      database: db,
      threadId: thread.threadId,
      homePlaceRef: admitted.home.ref,
      anchorEventId,
      startAt: "2026-12-22T00:00:00.003Z",
      earliestEpochAt: "2026-12-22T00:00:00.000Z",
    });

    const yard = admitted.recurringPlaces.find((p) => /cooking yard/iu.test(p.displayName));
    const youthCentre = admitted.recurringPlaces.find((p) => /youth centre/iu.test(p.displayName));
    assert.ok(yard, "cooking yard admitted");
    assert.ok(youthCentre, "youth centre admitted");
    assert.equal(yard.parentRef, admitted.home.ref, "home sub-space is parented under home.ref");
    assert.equal(youthCentre.parentRef, admitted.neighbourhood.ref, "neighbourhood venue stays under neighbourhood.ref");

    assert.equal(homeOf({ threadId: thread.threadId, placeRef: yard.ref, livedNowStore })?.ref, admitted.home.ref);
    assert.equal(homeOf({ threadId: thread.threadId, placeRef: youthCentre.ref, livedNowStore }), null);

    const presentAtYard = householdHomeWith({
      threadId: thread.threadId,
      situation: { location: { kind: "place", placeRef: yard.ref }, wakefulness: "awake" },
      at: "2026-12-22T10:00:00.000Z",
      livedNowStore,
    });
    assert.deepEqual(
      presentAtYard.map((m) => m.name),
      ["Eyerusalem Tadesse"],
      "home sub-space sees household members living at home and excludes moved-out siblings",
    );
  } finally {
    db.close();
    livedNowStore.close();
    situatedLifeStore.close?.();
    worldStore.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("structured Birth Center household and episode fields bypass prose regexes on admission", () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "fibre-childhood-structured-"));
  const worldPath = path.join(dir, "world.sqlite");
  const storage = installedWorldStateStorage(worldPath);
  const worldStore = openWorldStore(storage);
  const situatedLifeStore = openSituatedLifeStore(storage);
  const livedNowStore = openLivedNowStore(storage);
  const db = new DatabaseSync(worldPath);

  try {
    livedNowStore.admitPublicPlace({
      venueIdentity: "fixture:addis-abrehot-struct",
      displayName: "Abrehot Library",
      streetAddress: "1 King George VI St",
      locality: "Addis Ababa",
      country: "Ethiopia",
      countryCode: "ET",
      lat: 9.03,
      long: 38.76,
      timeZone: "Africa/Addis_Ababa",
      evidenceRef: "https://example.org/abrehot",
      affordances: ["Reading"],
    });

    const thread = structuredClone(MINA);
    thread.threadId = "thr_childhood_structured_01";
    thread.identity = { ...thread.identity, name: SYNTHETIC_THREAD_ROSTER[4].name };
    worldStore.seedThread(thread);
    const anchorEventId = worldStore.listEvents(thread.threadId)[0].eventId;

    const admitted = admitChildhoodPlaces({
      database: db,
      situatedLifeStore,
      threadId: thread.threadId,
      birthPlace: { city: "Addis Ababa", country: "Ethiopia" },
      household: {
        home: {
          neighbourhood: "A long descriptive sentence that would otherwise be regex-trimmed.",
          neighbourhoodName: "Kazanchis",
          dwelling: "A long dwelling description about shared taps and corrugated iron.",
          shortLabel: "The blue-door flat",
        },
      },
      episodes: [
        // No home keywords in the name, yet explicit atHome: true parents it under home.ref
        { place: "By the tin charcoal stove", atHome: true },
        { place: "By the tin charcoal stove", atHome: true },
        // Mentions "compound" and "yard", yet explicit atHome: false keeps it outside home
        { place: "The church compound yard", atHome: false },
        { place: "The church compound yard", atHome: false },
      ],
      sourceReferences: [anchorEventId],
      recordedAt: "2026-12-22T00:00:00.002Z",
    });

    assert.equal(admitted.neighbourhood.displayName, "Kazanchis");
    assert.equal(admitted.home.displayName, "The blue-door flat");

    const stove = admitted.recurringPlaces.find((p) => p.displayName === "By the tin charcoal stove");
    const churchYard = admitted.recurringPlaces.find((p) => p.displayName === "The church compound yard");
    assert.ok(stove);
    assert.ok(churchYard);
    assert.equal(stove.parentRef, admitted.home.ref, "explicit atHome:true parents under home.ref without regexes");
    assert.equal(churchYard.parentRef, admitted.neighbourhood.ref, "explicit atHome:false stays under neighbourhood.ref");

    const rels = admitChildhoodHouseholdRelations({
      situatedLifeStore,
      threadId: thread.threadId,
      household: {
        members: [
          {
            name: "Alemayehu Getachew",
            role: "uncle who raised me",
            relationKind: "social_parent",
            occupation: "pharmacist",
            aliveAtEntry: true,
            livedWithChild: true,
            livesAtHome: true,
            dailySchedule: "works",
            livesAt: "Kazanchis, Addis Ababa",
          },
          {
            name: "Saba Tadesse",
            role: "mother",
            relationKind: "biological_parent",
            occupation: "homemaker",
            aliveAtEntry: true,
            livedWithChild: true,
            livesAtHome: false,
            dailySchedule: "home",
            livesAt: "Bole, Addis Ababa",
          },
        ],
      },
      sourceReferences: [anchorEventId],
      recordedAt: "2026-12-22T00:00:00.002Z",
    });

    assert.equal(rels[0].relationKind, "social_parent", "structured relationKind overrides role heuristic");
    assert.ok(rels[0].relationshipFacts.includes("lives_at_home: yes"));
    assert.ok(rels[0].relationshipFacts.includes("daily_schedule: works"));
    assert.equal(rels[1].relationKind, "social_parent", "disallowed biological_parent falls back safely to non-genetic kind");
    assert.equal(rels[1].geneticContributionRole, "none");
    assert.ok(rels[1].relationshipFacts.includes("lives_at_home: no"));
    assert.ok(rels[1].relationshipFacts.includes("daily_schedule: home"));
  } finally {
    db.close();
    livedNowStore.close();
    situatedLifeStore.close?.();
    worldStore.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
