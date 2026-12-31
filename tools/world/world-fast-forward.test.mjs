import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { DatabaseSync } from "node:sqlite";
import { join } from "node:path";
import { localWorldStateStorage } from "#services/world-kernel/test/support/world-state-storage-fixture.mjs";
import { installWorldSchemas } from "#services/world-kernel/src/world-schema-installation.mjs";
import { openWorldStore } from "#services/world-kernel/src/persistence.mjs";
import { openLivedNowStore } from "#services/world-kernel/src/lived-now-store.mjs";
import { openLivedExperienceStore } from "#services/world-kernel/src/lived-experience-store.mjs";
import { openSituatedLifeStore } from "#services/world-kernel/src/situated-life-store.mjs";
import { establishReGenesisStartingSituation } from "#services/world-kernel/src/childhood-places.mjs";
import { resolveWorldPlace } from "#services/world-kernel/src/live-world-geography.mjs";
import { livedPlanId } from "#services/world-kernel/src/lived-now.mjs";
import { createLivedWorldProcesses } from "#services/world-kernel/src/lived-world-processes.mjs";
import { createThreadJournalBook } from "#services/world-kernel/src/thread-journal-book.mjs";
import { createWorldReconciliationProcess, createWorldReconciliationRuntime } from "#services/world-kernel/src/world-reconciliation-process.mjs";
import { fastForward, virtualAlarmDriver, worldClock } from "./world-time.mjs";
import { traceWallClock } from "./wall-clock-trace.mjs";
import { readWorldRun } from "./world-run-readout.mjs";

const seed = JSON.parse(readFileSync(new URL("../../fixtures/threads/mina.thread.json", import.meta.url), "utf8"));
// Tucson civil time, a day long past, so World time cannot be mistaken for the wall's.
const at = (time) => { const [h, m] = time.split(":").map(Number); return new Date(Date.UTC(2026, 9, 22, h + 7, m)).toISOString(); };

// A rehearsed World lives by the deployed wiring, in World time: a planned day
// is enacted at its planned moments, hours apart, in moments of computation.
test("a rehearsed World lives its planned day at the planned moments, in World time", async () => {
  const directory = mkdtempSync(join(tmpdir(), "fibre-fast-forward-"));
  try {
    const path = join(directory, "world.sqlite");
    const storage = localWorldStateStorage(path);
    const wallClock = traceWallClock({ roots: ["services/world-kernel/src/"] });
    try {
      installWorldSchemas(storage, { installedAt: at("08:00") });
      const world = openWorldStore(storage), lived = openLivedNowStore(storage);
      const threadId = seed.threadId;
      world.seedThread(structuredClone(seed));
      const place = (identity, name, number) => lived.admitPublicPlace({
        venueIdentity: identity, displayName: name, streetAddress: `${number} Example Street`,
        locality: "Tucson", country: "United States", countryCode: "US", lat: 32.222, long: -110.975,
        timeZone: "America/Phoenix", evidenceRef: "https://example.org/fast-forward", affordances: ["Reading"],
      });
      const room = place("fixture:ff-room", "Tucson community room", 1), library = place("fixture:ff-library", "Tucson reading library", 2);
      const stop = (from, to, ref, activity, travel) => ({ startAt: at(from), endAt: at(to), physicalPlaceRef: ref, mediatedContext: null,
        activity, purpose: "Spend the day reading.", outwardActivity: "reading", wakefulness: "awake", companionRefs: [], travelFromPrevious: travel });
      lived.recordPlan({ planId: livedPlanId({ threadId, kind: "personal", authoredAt: at("08:00") }), kind: "personal",
        subjectThreadId: threadId, owner: { partyId: threadId, kind: "thread" },
        authoredAt: at("08:00"), horizonStart: at("08:00"), horizonEnd: at("20:00"),
        stops: [stop("08:00", "10:00", room.ref, "Read at home.", null), stop("10:15", "13:00", library.ref, "Read in the library.", "Walk over."),
          stop("13:15", "20:00", room.ref, "Read at home again.", "Walk back.")],
        sourceReferences: [world.listEvents(threadId)[0].eventId, room.ref, library.ref],
        cognition: { provider: "fixture", modelId: "fast-forward", providerRequestId: null } });

      const clock = worldClock(at("08:00")), alarm = virtualAlarmDriver();
      const reconciliationProcess = createWorldReconciliationProcess({});
      const runtime = createWorldReconciliationRuntime({ infraDriver: alarm, process: reconciliationProcess, now: clock.ms, storage, intervalMs: 5_000 });
      // A Body that answers only for itself; the World's other minds are absent.
      const mind = { provider: "fixture", modelId: "fixture", configuration: {}, invoke: async (call) => {
        if (call.input?.interoception) return { output: { states: [] }, provenance: { provider: "fixture", modelId: "fixture" } };
        throw new Error("no mind for this in the test");
      }, streamExpression: async function* () { throw new Error("no voice in the test"); } };
      // Each new present of the life goes to its viewers; a presentation
      // failure is logged and never stops the life (ADR-0051).
      const published = [], logged = [];
      const processes = createLivedWorldProcesses({
        worldStorage: storage, worldStore: world, reconciliationRuntime: runtime, reconciliationProcess,
        reasoningFor: () => mind, journalBook: () => createThreadJournalBook({ storage, experienceStore: openLivedExperienceStore(storage) }),
        onPresentEnacted: async (situation) => {
          published.push(situation.establishedAt);
          if (published.length === 1) throw new Error("presentation unreachable");
        },
        log: (line) => logged.push(line),
        now: clock.iso, clock: clock.ms,
      }).all();
      await processes.livedNowFor({ modelAdapter: mind }).ensure({ threadId, at: at("08:00") });
      const result = await fastForward({ runtime, alarm, clock, endMs: Date.parse(at("19:00")) });

      assert.deepEqual(wallClock.sites(), [], "rehearsed World read the wall clock instead of World time");

      const run = readWorldRun({ path, from: at("07:59"), to: at("19:00") });
      const day = run.living.find((thread) => thread.threadId === threadId);
      assert.ok(day.places >= 2 && day.moments >= 3, `the planned day was not lived (${day.moments} moments in ${day.places} places)`);
      assert.equal(lived.getCurrentSituation(threadId).location.placeRef, room.ref, "the Thread did not come home as planned");
      const establishedAt = lived.listRecentSituations(threadId).map((situation) => situation.establishedAt);
      assert.ok(establishedAt.includes(at("10:15")), "arriving at the library was not lived at its planned moment");
      assert.ok(establishedAt.every((value) => value >= at("08:00") && value <= at("19:00")),
        "a moment was lived at wall-clock time, not World time");
      assert.ok(result.passes < 200, "the World needed a pass for every second, not for each moment");
      assert.deepEqual([...new Set(published)].sort(), [...new Set(establishedAt)].sort(),
        "a moment of the life was not published to its viewers, or something not lived was");
      assert.ok(logged.some((line) => line.includes('"present-publication-failed"')), "a failed publication was not logged");
      // Going somewhere is how a Thread comes to know it, so it can go back
      // (learning-place gap, Nov 29); a Thread that went before arriving taught
      // it learns the venues it was enacted at, at once.
      const known = () => lived.listKnownPublicPlaces(threadId).map((place) => place.ref).sort();
      assert.deepEqual(known(), [library.ref, room.ref].sort(), "arriving at a venue did not make it known");
      const raw = new DatabaseSync(path); raw.prepare("DELETE FROM thread_known_places").run(); raw.close();
      assert.equal(lived.learnVisitedPublicPlaces(threadId), 2, "the venues it went to were not learned from its own moments");
      assert.deepEqual(known(), [library.ref, room.ref].sort(), "a venue it went to stayed unknown");
      world.close(); lived.close();
    } finally {
      wallClock.restore();
    }
  } finally { rmSync(directory, { recursive: true, force: true }); }
});

// A rehearsal never fetches a book, and its libraries never empty: a section
// staging never listed is filled from the books the library already keeps.
test("a rehearsal's libraries offer only kept books, by topic, and never fetch", async () => {
  const directory = mkdtempSync(join(tmpdir(), "fibre-kept-catalogue-"));
  try {
    const path = join(directory, "world.sqlite");
    const storage = localWorldStateStorage(path);
    installWorldSchemas(storage);
    const lived = openLivedNowStore(storage), experience = openLivedExperienceStore(storage);
    const venue = lived.admitPublicPlace({ venueIdentity: "fixture:kept-library", displayName: "Kept library", streetAddress: "1 Example Street",
      locality: "Tucson", country: "United States", countryCode: "US", lat: 32.2, long: -110.9, timeZone: "America/Phoenix",
      evidenceRef: "https://example.org/kept", affordances: ["Reading"] });
    const work = (id, subject) => ({ source: "gutenberg", sourceId: String(id), title: `Book ${id}`, authors: [], subjects: [subject],
      bookshelves: [], languages: ["en"], textUrl: `https://example.org/${id}.txt`, evidenceRef: `https://example.org/${id}` });
    experience.recordVenueHoldings({ venueRef: venue.physicalVenue?.ref ?? venue.ref, section: "display:week-1",
      works: [work(1, "History of Ethiopia"), work(2, "Astronomy"), work(3, "Poetry")], at: at("08:00") });
    for (const id of [1, 2]) experience.keepBookText({ workRef: `gutenberg:${id}`, bytes: new TextEncoder().encode(`Book ${id} text`), fetchedFrom: "mirror", at: at("08:00") });
    experience.close(); lived.close();
    const { keptCatalogue } = await import("./world-fast-forward.mjs");
    const catalogue = keptCatalogue(path, () => { throw new Error("fetched"); });
    assert.deepEqual((await catalogue.listWorks({ page: 1 })).map((w) => w.sourceId).sort(), ["1", "2"], "a book the library does not keep was offered");
    assert.deepEqual((await catalogue.listWorks({ page: 1, topic: "astronomy" })).map((w) => w.sourceId), ["2"], "a shelf's topic was ignored");
    assert.equal(catalogue.readPassage({ kept: null }), null, "a book with no kept copy was fetched");
  } finally { rmSync(directory, { recursive: true, force: true }); }
});

// A run given the Library offers its modern works by kind beside the kept
// books; books stay books, and a run without it is unchanged.
test("a rehearsal's catalogue asks the Library only for modern kinds and the kept books for the rest", async () => {
  const { rehearsalCatalogue } = await import("./world-fast-forward.mjs");
  const asked = [];
  const books = { listWorks: async (query) => { asked.push(["books", query.kind ?? null]); return []; },
    readPassage: (query) => (asked.push(["books-read", query.sourceId]), null) };
  const library = { stats: () => ({ worksByKind: { article: 60, news: 20 } }),
    listWorks: async (query) => { asked.push(["library", query.kind]); return []; },
    readPassage: async (query) => (asked.push(["library-read", query.sourceId]), null) };
  assert.equal(rehearsalCatalogue(books, null), books, "a run without the Library changed its catalogue");
  const catalogue = rehearsalCatalogue(books, library);
  assert.deepEqual(catalogue.kinds, ["book", "article", "news"], "the run did not know which kinds the Library holds");
  await catalogue.listWorks({ page: 1, topic: "science" });
  await catalogue.listWorks({ page: 1, kind: "news" });
  await catalogue.readPassage({ sourceId: "1342", textUrl: "https://example.org/1342.txt" });
  await catalogue.readPassage({ sourceId: "Teff", textUrl: null });
  assert.deepEqual(asked, [["books", null], ["library", "news"], ["books-read", "1342"], ["library-read", "Teff"]],
    "a modern work was asked of the books, or a book of the Library");
});

test("world:fast-forward --only and --wake-all resolve Thread names to exact wake/rest sets", async () => {
  const { options, resolveThreadSelection } = await import("./world-fast-forward.mjs");
  const threads = [
    { threadId: "thr_habiba", name: "Tigist Alemayehu" },
    { threadId: "thr_kaleb", name: "Dawit Lemma" },
    { threadId: "thr_hassan", name: "Yared Mesfin" },
  ];
  const parsed = options(["--days", "5", "--only", "Tigist,Dawit", "--max-cost", "2"]);
  assert.deepEqual(parsed.only, ["Tigist", "Dawit"]);
  const pair = resolveThreadSelection({ threads, only: parsed.only });
  assert.deepEqual(pair.toWake, ["thr_habiba", "thr_kaleb"]);
  assert.deepEqual(pair.toRest, ["thr_hassan"]);

  const wakeParsed = options(["--days", "3", "--wake-all", "--rest", "Yared"]);
  const woke = resolveThreadSelection({ threads, rest: wakeParsed.rest, wakeAll: wakeParsed.wakeAll });
  assert.deepEqual(woke.toWake, ["thr_habiba", "thr_kaleb"]);
  assert.deepEqual(woke.toRest, ["thr_hassan"]);

  assert.throws(() => options(["--only", "Tigist", "--wake-all"]), /--only cannot be combined/u);
  assert.throws(() => resolveThreadSelection({ threads, only: ["Nobody"] }), /unknown Thread selector/u);
});

test("world:fast-forward accepts childhood-lab working copies via --lab or --snapshot and merges partial --policy overlays", async () => {
  const { options, resolveFastForwardSource, resolveOrganismPolicy } = await import("./world-fast-forward.mjs");
  const dir = mkdtempSync(join(tmpdir(), "fibre-ff-lab-"));
  try {
    const sqlitePath = join(dir, "world-genesis-lab-copy.sqlite");
    writeFileSync(sqlitePath, "");
    writeFileSync(join(dir, "report.json"), JSON.stringify({
      reGenesisAt: "2026-12-22T00:00:00.000Z",
      cohort: [{ threadId: "thr_addis_1", name: "Nathan" }, { threadId: "thr_addis_2", name: "Habiba" }],
    }));

    const parsed = options(["--lab", dir, "--days", "7", "--label", "arm-b", "--living-loop-decisions"]);
    assert.equal(parsed.lab, dir);
    assert.equal(parsed.livingLoopDecisions, true);
    assert.throws(() => options(["--lab", dir, "--snapshot", sqlitePath]), /--lab cannot be combined/u);

    for (const args of [{ lab: dir }, { snapshot: dir }, { snapshot: sqlitePath }]) {
      const resolved = await resolveFastForwardSource(args);
      assert.equal(resolved.snapshot, sqlitePath);
      assert.equal(resolved.meta.at, "2026-12-22T00:00:00.000Z");
      assert.deepEqual(resolved.meta.cohortIds, ["thr_addis_1", "thr_addis_2"]);
    }

    const base = { version: "1", inheritedSpread: 1, plasticity: 0, plasticityHalfLifeDays: 30,
      enabledFamilies: ["exploration", "provocation"], characterFormation: { enabled: true, minSalientResponses: 2 },
      satisfactionByGain: true };
    const merged = resolveOrganismPolicy({ basePolicy: JSON.stringify(base), overridePolicy: '{"livingLoopDecisions":true}' });
    assert.equal(merged.livingLoopDecisions, true);
    assert.equal(merged.satisfactionByGain, true, "partial --policy must preserve deployed base fields");
    assert.deepEqual(merged.enabledFamilies, ["exploration", "provocation"]);

    const viaFlag = resolveOrganismPolicy({ basePolicy: base, livingLoopDecisions: true });
    assert.equal(viaFlag.livingLoopDecisions, true);
    assert.equal(viaFlag.satisfactionByGain, true);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("ensureLabCohortStartingSituations hydrates unlocated childhood homes and advances pre-epoch frontiers idempotently", async () => {
  const { ensureLabCohortStartingSituations } = await import("./world-fast-forward.mjs");
  const dir = mkdtempSync(join(tmpdir(), "fibre-ff-lab-anchor-"));
  try {
    const dbPath = join(dir, "world.sqlite");
    const storage = localWorldStateStorage(dbPath);
    installWorldSchemas(storage);
    const worldStore = openWorldStore(storage);
    const experienceStore = openLivedExperienceStore(storage);
    const livedNowStore = openLivedNowStore(storage);
    const rawDb = new DatabaseSync(dbPath);
    try {
      const thread = structuredClone(seed);
      thread.threadId = "thr_ff_lab_anchor_1";
      worldStore.seedThread(thread);
      const anchorEventId = worldStore.listEvents(thread.threadId)[0].eventId;
      // Seed an Addis public venue so IANA time zone resolves from World truth.
      livedNowStore.admitPublicPlace({
        venueIdentity: "fixture:addis-museum",
        displayName: "National Museum of Ethiopia",
        streetAddress: "King George VI St",
        locality: "Addis Ababa",
        country: "Ethiopia",
        countryCode: "ET",
        lat: 9.038,
        long: 38.762,
        timeZone: "Africa/Addis_Ababa",
        evidenceRef: "https://example.org/museum",
        affordances: ["Viewing exhibits"],
      });
      // Simulate a pre-fix lab copy where childhood home was admitted with geography=null.
      const unlocatedHome = resolveWorldPlace(rawDb, {
        threadId: thread.threadId,
        name: "Courtyard house in Piassa",
        city: "Addis Ababa",
        country: "Ethiopia",
        kind: "place",
        geography: null,
      });
      assert.equal(unlocatedHome.countryCode, null);
      experienceStore.recordLivelihood({
        threadId: thread.threadId,
        livelihood: {
          now: "Settling into Addis Ababa.",
          rhythm: "Early mornings.",
          hopes: "Good craft.",
          worries: "Steady work.",
          openQuestions: [],
          place: unlocatedHome.ref,
          placeRef: unlocatedHome.ref,
        },
        evidenceRefs: [anchorEventId],
        formedBy: "formative_reflection",
        sourceRef: "pilot_v4_livelihood",
        asOf: "2026-12-22T00:00:00.002Z",
      });
    } finally {
      rawDb.close();
      livedNowStore.close();
      experienceStore.close();
      worldStore.close();
    }

    const first = ensureLabCohortStartingSituations({
      storage,
      databasePath: dbPath,
      cohortIds: ["thr_ff_lab_anchor_1"],
      reGenesisAt: "2026-12-22T00:00:00.000Z",
      openWorldStore,
      openLivedExperienceStore,
      openLivedNowStore,
      openSituatedLifeStore,
      establishReGenesisStartingSituation,
    });
    assert.equal(first.createdCount, 1);
    assert.equal(first.anchored.length, 1);

    const checkStore = openLivedNowStore(storage);
    try {
      const sit = checkStore.getCurrentSituation("thr_ff_lab_anchor_1");
      assert.ok(sit !== null && Date.parse(sit.establishedAt) >= Date.parse("2026-12-22T00:00:00.000Z"));
      const hydrated = checkStore.getWorldPlace("thr_ff_lab_anchor_1", sit.location.placeRef);
      assert.equal(hydrated.countryCode, "ET");
      assert.equal(hydrated.timeZone, "Africa/Addis_Ababa");
      assert.equal(checkStore.currentLocationTimeZone("thr_ff_lab_anchor_1"), "Africa/Addis_Ababa");
    } finally {
      checkStore.close();
    }

    const repeat = ensureLabCohortStartingSituations({
      storage,
      databasePath: dbPath,
      cohortIds: ["thr_ff_lab_anchor_1"],
      reGenesisAt: "2026-12-22T00:00:00.000Z",
      openWorldStore,
      openLivedExperienceStore,
      openLivedNowStore,
      openSituatedLifeStore,
      establishReGenesisStartingSituation,
    });
    assert.equal(repeat.createdCount, 0, "repeat anchor is idempotent");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("options and resolveCheckpointDay parse --model, --checkpoint-day, --no-checkpoint, --max-day1-cost, and --expect-day1", async () => {
  const { options, resolveCheckpointDay } = await import("./world-fast-forward.mjs");
  const multi = options(["--days", "5", "--model", "openai:gpt-5.6-terra", "--max-day1-cost", "0.45", "--expect-day1", "proposals>=1", "--expect-day1", "liveTurns>=4"]);
  assert.equal(multi.model, "openai:gpt-5.6-terra");
  assert.equal(multi.maxDay1Cost, 0.45);
  assert.deepEqual(multi.expectDay1, ["proposals>=1", "liveTurns>=4"]);
  assert.equal(resolveCheckpointDay(multi), 1, "multi-day runs default to a day-1 checkpoint");

  const oneDay = options(["--days", "1"]);
  assert.equal(resolveCheckpointDay(oneDay), 0, "single-day runs do not set a mid-run checkpoint");

  const disabled = options(["--days", "5", "--no-checkpoint"]);
  assert.equal(resolveCheckpointDay(disabled), 0);

  const customDay = options(["--days", "5", "--checkpoint-day", "2"]);
  assert.equal(resolveCheckpointDay(customDay), 2);

  assert.throws(() => options(["--days", "3", "--checkpoint-day", "3"]), /less than --days/u);
  assert.throws(() => options(["--days", "3", "--expect-day1", "bogus>=1"]), /unknown --expect-day1 metric/u);
});
