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
import { listKnownWorldPlaces } from "../src/live-world-geography.mjs";
import { admitChildhoodPlaces } from "../src/childhood-places.mjs";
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
