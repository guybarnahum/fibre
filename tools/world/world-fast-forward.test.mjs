import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { localWorldStateStorage } from "../../services/world-kernel/test/support/world-state-storage-fixture.mjs";
import { installWorldSchemas } from "../../services/world-kernel/src/world-schema-installation.mjs";
import { openWorldStore } from "../../services/world-kernel/src/persistence.mjs";
import { openLivedNowStore } from "../../services/world-kernel/src/lived-now-store.mjs";
import { openLivedExperienceStore } from "../../services/world-kernel/src/lived-experience-store.mjs";
import { livedPlanId } from "../../services/world-kernel/src/lived-now.mjs";
import { createLivedWorldProcesses } from "../../services/world-kernel/src/lived-world-processes.mjs";
import { createThreadJournalBook } from "../../services/world-kernel/src/thread-journal-book.mjs";
import { createWorldReconciliationProcess, createWorldReconciliationRuntime } from "../../services/world-kernel/src/world-reconciliation-process.mjs";
import { fastForward, virtualAlarmDriver, worldClock } from "./world-time.mjs";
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
    installWorldSchemas(storage);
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
    const processes = createLivedWorldProcesses({
      worldStorage: storage, worldStore: world, reconciliationRuntime: runtime, reconciliationProcess,
      reasoningFor: () => mind, journalBook: () => createThreadJournalBook({ storage, experienceStore: openLivedExperienceStore(storage) }),
      now: clock.iso, clock: clock.ms,
    }).all();
    await processes.livedNowFor({ modelAdapter: mind }).ensure({ threadId, at: at("08:00") });
    const result = await fastForward({ runtime, alarm, clock, endMs: Date.parse(at("19:00")) });

    const run = readWorldRun({ path, from: at("07:59"), to: at("19:00") });
    const day = run.living.find((thread) => thread.threadId === threadId);
    assert.ok(day.places >= 2 && day.moments >= 3, `the planned day was not lived (${day.moments} moments in ${day.places} places)`);
    assert.equal(lived.getCurrentSituation(threadId).location.placeRef, room.ref, "the Thread did not come home as planned");
    const establishedAt = lived.listRecentSituations(threadId).map((situation) => situation.establishedAt);
    assert.ok(establishedAt.includes(at("10:15")), "arriving at the library was not lived at its planned moment");
    assert.ok(establishedAt.every((value) => value >= at("08:00") && value <= at("19:00")),
      "a moment was lived at wall-clock time, not World time");
    assert.ok(result.passes < 200, "the World needed a pass for every second, not for each moment");
    world.close(); lived.close();
  } finally { rmSync(directory, { recursive: true, force: true }); }
});
