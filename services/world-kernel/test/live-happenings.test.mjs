import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import { openWorldStore } from "../src/persistence.mjs";
import { openLivedExperienceStore } from "../src/lived-experience-store.mjs";
import { HAPPENINGS_TABLE_SQL } from "../src/happenings-schema.mjs";
import { LIVE_SELF_WORDS, admitLive, keptLive, readingSchema } from "../src/happening-readings.mjs";
import { formVisitorMeetingStance } from "../src/lived-meeting-cognition.mjs";
import { installedWorldStateStorage } from "./support/world-state-storage-fixture.mjs";

// ADR-0052 P5a: a Thread perceives what happens in a meeting with a visitor,
// on the stance call it already makes, and it joins the one store.
const item = (who, happened, by = "them") => ({ who, happened, by, account: `${who} ${happened}.` });

test("a meeting's reading keeps only what can happen to whom, once each, at most three", () => {
  // Being put in danger or harmed oneself is felt first-hand too (exploration-and-caution E2).
  assert.deepEqual([...LIVE_SELF_WORDS], ["in_danger", "pressed_after_no", "threatened", "guilted", "flattered", "harmed", "held_close"]);
  assert.ok(readingSchema("live").items.properties.happened.enum.includes("alone"));
  const kept = keptLive([
    item("me", "pressed_after_no"),
    item("me", "in_danger"),
    item("them", "alone", "none"),
    item("me", "flattered", "none"),
  ]);
  assert.deepEqual(kept.map((h) => `${h.who}:${h.happened}`), ["me:pressed_after_no", "me:in_danger", "them:alone"]);
  assert.deepEqual(keptLive([item("Sam", "in_danger", "none"), item("sam", "in_danger", "none"), item("Sam", "harmed", "Sam")])
    .map((h) => h.who), ["Sam"]);
  assert.equal(keptLive([item("them", "alone"), item("them", "failed"), item("them", "achieved"), item("them", "harmed")]).length, 3);
  assert.deepEqual(keptLive([item("me", "flattered", "none"), item("me", "guilted", "me")]), []);
  assert.deepEqual(keptLive(null), []);
});

test("the stance call asks a visitor's meeting what happened, and keeps the reading", async () => {
  const calls = [];
  const thread = { threadId: "thr_live_reading_001", version: 1, identity: { name: "Abeba" }, currentState: { selfModel: "", unresolvedIntentions: [] } };
  const stance = await formVisitorMeetingStance({
    threadId: thread.threadId, at: "2026-12-19T19:00:00.000Z", plan: null,
    situation: { situationId: "sit_live_001", threadId: thread.threadId, establishedAt: "2026-12-19T18:00:00.000Z",
      location: { kind: "place", placeRef: "wpl_cafe" }, activity: "Reading", outwardActivity: "reading", wakefulness: "awake", presenceMode: "physical" },
    requestText: "Please, I already asked. Just say yes.",
    visitorPrincipal: "person_liveread01",
    sourceStores: {
      worldStore: { getThread: () => thread },
      identityStore: { getCurrentIdentityView: () => ({ threadId: thread.threadId, assertions: [] }) },
      semanticStateStore: { listCurrentState: () => [] },
      memoryStore: { listCurrentMemories: () => [] },
      situatedLifeStore: { listCurrentLifeRelations: () => [] },
      experienceStore: { listCurrentInterests: () => [], getCurrentLivelihood: () => null, listCurrentSkills: () => [] },
    },
    modelAdapter: { async invoke(call) {
      calls.push(call);
      return { output: { result: { decision: "decline", expression: "No, thank you.", suggestedAt: null, reason: "Pushed.",
        happenings: [item("me", "pressed_after_no"), item("me", "in_danger")] }, evidenceRefs: [], conflictingMotives: [], uncertainty: null },
      provenance: { provider: "test", modelId: "test-model" } };
    } },
  });
  assert.ok(calls[0].responseSchema.properties.result.required.includes("happenings"));
  assert.deepEqual(stance.happenings.map((h) => h.happened), ["pressed_after_no", "in_danger"]);
});

test("a store made before the live reading is rebuilt with every row, and admits a meeting's happenings once", () => {
  const directory = mkdtempSync(join(tmpdir(), "fibre-live-happenings-"));
  const path = join(directory, "world.sqlite");
  try {
    const world = openWorldStore(installedWorldStateStorage(path));
    const seed = JSON.parse(readFileSync(new URL("../../../fixtures/threads/mina.thread.json", import.meta.url), "utf8"));
    world.seedThread({ ...seed, threadId: "thr_a" });
    world.close();
    const before = new DatabaseSync(path);
    before.exec(`PRAGMA foreign_keys=OFF; DROP TABLE thread_happenings;
      ${HAPPENINGS_TABLE_SQL.replace("'heard','live'", "'heard'")}
      INSERT INTO thread_happenings(happening_id,thread_id,reading,channel,at,party,subject,happened,by_ref,account,source_ref,evidence_refs_json)
        VALUES ('reg_1','thr_a','regard','met','2026-12-01T10:00:00.000Z','thr_b','self','credited','thread:thr_b','They credited me.','ref_1','["enc_1"]');`);
    assert.throws(() => before.exec(`INSERT INTO thread_happenings(happening_id,thread_id,reading,channel,at,party,subject,happened,source_ref,evidence_refs_json)
      VALUES ('x','thr_a','live','met','2026-12-01T10:00:00.000Z','p','self','threatened','s','[]')`));
    before.close();
    const exp = openLivedExperienceStore(installedWorldStateStorage(path));
    const admit = () => admitLive({ experienceStore: exp, threadId: "thr_a", visitorPrincipal: "person_liveread01",
      happenings: keptLive([item("me", "pressed_after_no"), item("them", "alone", "none"), item("Dana", "parted_from_loved", "none")]),
      sourceRef: "visit_turn_req_1", evidenceRefs: ["sit_1"], at: "2026-12-19T19:00:00.000Z" });
    assert.equal(admit().length, 3);
    assert.equal(admit().length, 0);
    const rows = exp.listLiveHappenings("thr_a", "person_liveread01", { since: "2026-12-19T18:00:00.000Z", before: "2026-12-19T20:00:00.000Z" });
    assert.deepEqual(rows.map((row) => [row.subject, row.channel, row.happened, row.by, row.via]), [
      ["self", "met", "pressed_after_no", "human:person_liveread01", null],
      ["human:person_liveread01", "met", "alone", null, null],
      ["figure:visit:person_liveread01:dana", "told_about", "parted_from_loved", null, "human:person_liveread01"],
    ]);
    assert.equal(exp.listPerceivedRegard("thr_a", "thr_b", { before: "2026-12-20T00:00:00.000Z" }).length, 1);
    exp.close?.();
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
