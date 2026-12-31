import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { installedWorldStateStorage } from "./support/world-state-storage-fixture.mjs";
import { openWorldStore } from "../src/persistence.mjs";
import { openLivedExperienceStore } from "../src/lived-experience-store.mjs";
import { admitEncounterAttention } from "../src/lived-encounter-attention.mjs";

const MINA = JSON.parse(readFileSync(new URL("../../../fixtures/threads/mina.thread.json", import.meta.url), "utf8"));

const at = "2026-12-22T14:00:00.000Z";
const situation = Object.freeze({
  situationId: "sit_occasion_body",
  establishedAt: "2026-12-22T13:00:00.000Z",
  provenance: "world_enacted",
  wakefulness: "awake",
  activity: "Walking down a busy street.",
  location: { kind: "place", placeRef: "wpl_occasion_street" },
});
const story = Object.freeze({
  encounterId: "enc_occasion_body",
  occurredAt: at,
  story: { setting: "A busy street.", beats: [{ kind: "action", text: "A cart loses its load across the road." }] },
});

// An occasion admitted through the store as the World admits one, with the
// attention record kept in the test (no encounter story table needed).
function world(name) {
  const dir = mkdtempSync(join(tmpdir(), `fibre-occasion-${name}-`));
  const storage = installedWorldStateStorage(join(dir, "world.sqlite"));
  const worldStore = openWorldStore(storage);
  const real = openLivedExperienceStore(storage);
  const thread = structuredClone(MINA);
  thread.threadId = `thr_occasion_${name}`;
  thread.provenance.lastEventId = `evt_occasion_${name}`;
  worldStore.seedThread(thread);
  const experienceStore = new Proxy(real, {
    get(target, prop) {
      if (prop === "getThreadEncounterAttention") return () => null;
      if (prop === "recordThreadEncounterAttention") return (candidate) => ({ ...candidate,
        experience: candidate.outcome === "noticed" ? { experienceId: `exp_occasion_${name}`, threadId: candidate.threadId } : null });
      if (prop === "queueThreadExperienceConsolidation") return () => ({ threadId: thread.threadId });
      const value = target[prop];
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
  const here = { ...situation, threadId: thread.threadId };
  const livedNowStore = {
    getSituation: () => structuredClone(here),
    getSituationAt: () => structuredClone(here),
    getPreviousSituation: () => null,
    listRecentSituations: () => [structuredClone(here)],
    threadLifeRests: () => false,
    getWorldPlace: () => ({ affordances: [], physicalVenue: { ref: "venue_occasion_street", displayName: "A street" } }),
  };
  const close = () => { real.close(); worldStore.close(); rmSync(dir, { recursive: true, force: true }); };
  return { thread, here, real, experienceStore, livedNowStore, close };
}

const shaken = {
  provider: "fixture", modelId: "fixture-attention",
  async invoke({ input }) {
    return {
      output: { outcome: "noticed", experienceText: "The cart came apart right beside me.", passedReason: null,
        safety: { happened: "in_danger", by: "none", account: "A cart's load nearly struck me." }, newToMe: "new" },
      provenance: { provider: "fixture", modelId: "fixture-attention", seenBody: input.body },
    };
  },
};

test("an occasion in the World is met by the Thread's own Body and what it did to the Body is kept for development", async () => {
  const lived = world("lived");
  try {
    let seenBody = null;
    const adapter = { ...shaken, async invoke(call) { seenBody = call.input.body; return shaken.invoke(call); } };
    const attention = await admitEncounterAttention({
      thread: lived.thread, situation: lived.here, encounterStory: story,
      experienceStore: lived.experienceStore, modelAdapter: adapter,
      livedNowStore: lived.livedNowStore, memoryStore: null,
    });
    assert.equal(attention.outcome, "noticed");
    assert.ok(Array.isArray(seenBody), "the appraisal was given the Body in words");
    const ledger = lived.real.listFeltLedger(lived.thread.threadId);
    assert.ok(ledger.some((row) => row.family === "safety_threat" && row.channel === "lived"),
      "a danger lived in the World moves the safety urge, and that is kept");
    assert.ok(ledger.every((row) => row.sourceRef === "exp_occasion_lived"));
    const readings = lived.real.listEngagementReadings(lived.thread.threadId, { since: "2026-12-21T00:00:00.000Z", until: "2026-12-23T00:00:00.000Z" });
    assert.deepEqual(readings.map((item) => [item.reading, item.sourceKind]), [["new", "occasion"]],
      "how new the occasion was to it is kept, as a place's own newness when no one was in it");
  } finally {
    lived.close();
  }

  const quiet = world("quiet");
  try {
    const calm = { provider: "fixture", modelId: "fixture-attention", async invoke() {
      return { output: { outcome: "noticed", experienceText: "A cart went by.", passedReason: null, safety: null },
        provenance: { provider: "fixture", modelId: "fixture-attention" } };
    } };
    await admitEncounterAttention({
      thread: quiet.thread, situation: quiet.here, encounterStory: story,
      experienceStore: quiet.experienceStore, modelAdapter: calm,
      livedNowStore: quiet.livedNowStore, memoryStore: null,
    });
    assert.equal(quiet.real.listFeltLedger(quiet.thread.threadId).length, 0,
      "an occasion that did nothing to it keeps nothing, not what it carried in from earlier");
  } finally {
    quiet.close();
  }

  const unread = world("unread");
  try {
    await admitEncounterAttention({
      thread: unread.thread, situation: unread.here, encounterStory: story,
      experienceStore: unread.experienceStore, modelAdapter: shaken,
    });
    assert.equal(unread.real.listFeltLedger(unread.thread.threadId).length, 0,
      "where the World cannot read the Body here, nothing is kept");
  } finally {
    unread.close();
  }
});

test("a moment of the world that delighted the Thread lifts its mood and weighs as much as it moved it", async () => {
  const w = world("delight");
  try {
    let stamped = null;
    const experienceStore = new Proxy(w.experienceStore, { get(target, prop) {
      if (prop === "recordThreadEncounterAttention") return (candidate) => { stamped = candidate.feltIntensity ?? null;
        return target.recordThreadEncounterAttention(candidate); };
      return target[prop];
    } });
    const delighted = { provider: "fixture", modelId: "fixture-attention", async invoke() {
      return { output: { outcome: "noticed", experienceText: "Music spilled out of the café and I stopped to listen.", passedReason: null,
        safety: null, newToMe: "nothing_new", moment: "delighted" }, provenance: { provider: "fixture", modelId: "fixture-attention" } };
    } };
    await admitEncounterAttention({ thread: w.thread, situation: w.here, encounterStory: story,
      experienceStore, modelAdapter: delighted, livedNowStore: w.livedNowStore, memoryStore: null });
    const kept = w.real.listMoments(w.thread.threadId, null, { since: "2026-12-21T00:00:00.000Z", before: "2026-12-23T00:00:00.000Z" });
    assert.deepEqual(kept.map((item) => [item.subject, item.happened]), [["self", "delighted"]]);
    assert.equal(
      w.real.listLiveHappenings(w.thread.threadId, null, { since: "2026-12-21T00:00:00.000Z", before: "2026-12-23T00:00:00.000Z" }).length,
      0,
      "occasion moments live under reading='moment' and never crowd reading='live'",
    );
    assert.ok(stamped > 0, `a delighting moment is not weightless: ${stamped}`);
  } finally {
    w.close();
  }
});

test("what touches it is read with its own interests in view", async () => {
  const w = world("interests");
  try {
    let seen = null;
    const interest = { interestId:"int_1", subject:"bees", draw:"The hum of a hive draws me.", selfImage:"Someone who keeps bees.",
      openQuestions:["Why do they swarm?"], standing:null };
    const experienceStore = new Proxy(w.experienceStore, { get(target, prop) {
      if (prop === "listCurrentInterests") return () => [interest];
      return target[prop];
    } });
    const reading = { provider:"fixture", modelId:"fixture-attention", async invoke(request) {
      seen = request.input;
      return { output:{ outcome:"not_noticed", experienceText:null, passedReason:"Busy.", safety:null, newToMe:null, moment:null },
        provenance:{ provider:"fixture", modelId:"fixture-attention" } };
    } };
    await admitEncounterAttention({ thread:w.thread, situation:w.here, encounterStory:story,
      experienceStore, modelAdapter:reading, livedNowStore:w.livedNowStore, memoryStore:null });
    assert.equal(seen.interests.length, 1);
    assert.match(seen.interests[0], /bees/u);
  } finally {
    w.close();
  }
});
