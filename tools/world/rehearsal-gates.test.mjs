import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

import { openLivedExperienceStore } from "#services/world-kernel/src/lived-experience-store.mjs";
import { openLivedNowStore } from "#services/world-kernel/src/lived-now-store.mjs";
import { installedWorldStateStorage } from "#services/world-kernel/test/support/world-state-storage-fixture.mjs";
import {
  cacheStatsFromCalls,
  collectCheckpointMetrics,
  evaluateCheckpointGate,
  evaluateSmokeGate,
  formatGateReport,
  parseExpectations,
  selectSmokeCohort,
} from "./rehearsal-gates.mjs";

function makeThread(threadId, social, exploration) {
  return {
    threadId,
    genome: {
      urgeProjection: [
        { family: "social_contact", orientation: social },
        { family: "exploration", orientation: exploration },
      ],
    },
  };
}

function baseMetrics(overrides = {}) {
  return {
    from: "2026-12-22T00:00:00.000Z",
    to: "2026-12-23T00:00:00.000Z",
    elapsedDays: 1,
    awakeThreads: 8,
    threadDays: 8,
    cost: 2.8,
    costPerThreadDay: 0.35,
    failures: 0,
    bodyFaults: 0,
    wallClockReads: 0,
    jobs: {
      "experience.livelihood-formation": { calls: 8, cost: 0.12 },
      "interior.flight-plan": { calls: 16, cost: 0.45 },
      "experience.consolidation": { calls: 32, cost: 0.4 },
      "body.interoception": { calls: 48, cost: 0.15 },
      "social.live-turn": { calls: 12, cost: 0.18 },
    },
    cacheStats: {
      "world.happening": { calls: 40, inputTokens: 100000, cachedInputTokens: 78000, hitRate: 0.78 },
      "interior.flight-plan": { calls: 16, inputTokens: 110000, cachedInputTokens: 38000, hitRate: 0.345 },
    },
    plansByThread: {
      thr_a: 2, thr_b: 2, thr_c: 2, thr_d: 2,
      thr_e: 2, thr_f: 2, thr_g: 2, thr_h: 2,
    },
    situationsByThread: {
      thr_a: 6, thr_b: 5, thr_c: 5, thr_d: 4,
      thr_e: 6, thr_f: 5, thr_g: 4, thr_h: 5,
    },
    hasLivelihoodTable: true,
    livelihoodsFormed: 8,
    measuredExperiences: 40,
    meanFelt: 0.18,
    proposals: 0,
    agreed: 0,
    kept: 0,
    liveTurns: 12,
    pairsMet: 4,
    warmPairs: 3,
    toldAbout: 2,
    friendLearned: 1,
    friendVisited: 0,
    occasionMoments: 18,
    talkMoments: 6,
    sharedMoments: 5,
    bids: 0,
    contracts: 0,
    accepted: 0,
    ...overrides,
  };
}

test("selectSmokeCohort deterministically maximizes distinct social_contact and exploration orientations without using names", () => {
  const cohort = [
    makeThread("thr_1", "familiar_person", "places"),
    makeThread("thr_2", "familiar_person", "places"),
    makeThread("thr_3", "company", "people"),
    makeThread("thr_4", "solitude", "ideas"),
    makeThread("thr_5", "quiet_company", "making"),
    makeThread("thr_6", "company", "places"),
  ];
  const a = selectSmokeCohort(cohort, { maxCount: 4 });
  const b = selectSmokeCohort([...cohort].reverse(), { maxCount: 4 });
  assert.deepEqual(a, b, "selection must be deterministic regardless of input ordering");
  assert.equal(a.selectedIds.length, 4);
  assert.equal(a.restedIds.length, 2);
  // All 4 distinct social orientations should be represented before duplicating familiar_person/places.
  const socials = new Set(a.orientations.map((line) => line.split(",")[0]));
  assert.equal(socials.size, 4, `expected 4 distinct social orientations, got ${a.orientations.join(" | ")}`);
  assert.equal(a.orientations.every((line) => line.includes("social_contact=") && line.includes("exploration=")), true);
});

test("smoke gate treats low prompt cache hit rates as warnings while halting on structural failures and runaway job loops", () => {
  const lowCache = evaluateSmokeGate(baseMetrics({
    cacheStats: {
      "world.happening": { calls: 20, inputTokens: 40000, cachedInputTokens: 2000, hitRate: 0.05 },
      "interior.flight-plan": { calls: 10, inputTokens: 60000, cachedInputTokens: 0, hitRate: 0 },
    },
  }));
  assert.equal(lowCache.verdict, "pass", "low cache hits on smoke model must warn, never halt");
  assert.equal(lowCache.warnings.length, 2);
  assert.match(formatGateReport("Smoke", lowCache), /\[WARN\]/);

  const runaway = evaluateSmokeGate(baseMetrics({
    bodyFaults: 1,
    wallClockReads: 2,
    jobs: {
      "experience.livelihood-formation": { calls: 40, cost: 0.8 },
      "interior.flight-plan": { calls: 16, cost: 0.4 },
      "experience.consolidation": { calls: 30, cost: 0.3 },
      "body.interoception": { calls: 40, cost: 0.1 },
    },
    plansByThread: { thr_a: 2, thr_b: 0, thr_c: 2, thr_d: 2 },
  }));
  assert.equal(runaway.verdict, "fail");
  assert.ok(runaway.failed.some((line) => line.startsWith("bodyFaults:")));
  assert.ok(runaway.failed.some((line) => line.startsWith("wallClockReads:")));
  assert.ok(runaway.failed.some((line) => line.startsWith("allThreadsPlanned:")));
  assert.ok(runaway.failed.some((line) => line.startsWith("runaway:experience.livelihood-formation:")));

  // Sub-day 8h x 2-Thread smoke allows once-at-startup livelihood/plan calls
  // without false-halting, while still catching genuine runaway loops.
  const subDayHealthy = evaluateSmokeGate(baseMetrics({
    elapsedDays: 0.33,
    awakeThreads: 2,
    threadDays: 0.67,
    plansByThread: { thr_1: 1, thr_2: 1 },
    situationsByThread: { thr_1: 4, thr_2: 5 },
    jobs: {
      "experience.livelihood-formation": { calls: 2, cost: 0.02 },
      "interior.flight-plan": { calls: 4, cost: 0.06 },
      "experience.consolidation": { calls: 6, cost: 0.05 },
      "body.interoception": { calls: 12, cost: 0.02 },
    },
  }));
  assert.equal(subDayHealthy.verdict, "pass", "healthy 8h smoke startup calls must not false-halt");

  const subDayRunaway = evaluateSmokeGate(baseMetrics({
    elapsedDays: 0.33,
    awakeThreads: 2,
    threadDays: 0.67,
    plansByThread: { thr_1: 1, thr_2: 1 },
    situationsByThread: { thr_1: 4, thr_2: 5 },
    jobs: {
      "experience.livelihood-formation": { calls: 6, cost: 0.08 },
    },
  }));
  assert.equal(subDayRunaway.verdict, "fail");
  assert.ok(subDayRunaway.failed.some((line) => line.startsWith("runaway:experience.livelihood-formation:")));
});

test("checkpoint gate halts on cache collapse, cost overrun, dead Body, missing pairs, or failing additive --expect-day1 checks", () => {
  const healthy = evaluateCheckpointGate(baseMetrics(), { day: 1, maxDay1Cost: 0.42 });
  assert.equal(healthy.verdict, "pass");
  assert.equal(healthy.failed.length, 0);
  const renderedHealthy = formatGateReport("Day-1 checkpoint", healthy);
  assert.match(renderedHealthy, /cost=\$0\.35\/Td · meanFelt=0\.18 · livelihoods=8\/8 · pairsMet=4 · liveTurns=12 · proposals=0/u);

  // Cache collapse is a hard halt on Layer 2 (real model).
  const badCache = evaluateCheckpointGate(baseMetrics({
    cacheStats: {
      "world.happening": { calls: 30, inputTokens: 60000, cachedInputTokens: 6000, hitRate: 0.1 },
      "interior.flight-plan": { calls: 12, inputTokens: 80000, cachedInputTokens: 4000, hitRate: 0.05 },
    },
  }));
  assert.equal(badCache.verdict, "fail");
  assert.ok(badCache.failed.some((line) => line.startsWith("cache:world.happening:")));
  assert.ok(badCache.failed.some((line) => line.startsWith("cache:interior.flight-plan:")));

  // Cost overrun + zero felt intensity + missing livelihoods + zero pairs met all halt.
  const broken = evaluateCheckpointGate(baseMetrics({
    costPerThreadDay: 0.55,
    meanFelt: 0,
    livelihoodsFormed: 5,
    pairsMet: 0,
  }), { day: 1, maxDay1Cost: 0.42 });
  assert.equal(broken.verdict, "fail");
  assert.ok(broken.failed.some((line) => line.startsWith("costPerThreadDay:")));
  assert.ok(broken.failed.some((line) => line.startsWith("meanFelt:")));
  assert.ok(broken.failed.some((line) => line.startsWith("livelihoods:")));
  assert.ok(broken.failed.some((line) => line.startsWith("pairsMet:")));

  // Additive --expect-day1 checks stay opt-in and halt when unmet.
  const expectations = parseExpectations(["proposals>=1", "liveTurns>=10"]);
  const unmet = evaluateCheckpointGate(baseMetrics({ proposals: 0, liveTurns: 12 }), { expectations });
  assert.equal(unmet.verdict, "fail");
  assert.deepEqual(unmet.failed.map((line) => line.split(":")[0] + ":" + line.split(":")[1]), ["expect:proposals>=1"]);

  const met = evaluateCheckpointGate(baseMetrics({ proposals: 2, liveTurns: 12 }), { expectations });
  assert.equal(met.verdict, "pass");
});

test("parseExpectations validates syntax and rejects unknown metrics cleanly", () => {
  const parsed = parseExpectations(["proposals>=1", "costPerThreadDay<=0.38", "meanFelt>0.05", "agreed=2"]);
  assert.equal(parsed.length, 4);
  assert.equal(parsed[3].op, "==");
  assert.throws(() => parseExpectations(["unknownMetric>=1"]), /unknown --expect-day1 metric/u);
  assert.throws(() => parseExpectations(["proposals >="]), /invalid --expect-day1 expression/u);
});

test("cacheStatsFromCalls and collectCheckpointMetrics read SQLite plans, situations, livelihoods, and felt intensity accurately", () => {
  const stats = cacheStatsFromCalls([
    { prompt: "world.happening@11", inputTokens: 2000, cachedInputTokens: 0 },
    { prompt: "world.happening@11", inputTokens: 2000, cachedInputTokens: 1600 },
    { prompt: "interior.flight-plan@15", inputTokens: 6000, cachedInputTokens: 2400 },
  ]);
  assert.equal(stats["world.happening"].calls, 2);
  assert.equal(stats["world.happening"].hitRate, 0.4);
  assert.equal(stats["interior.flight-plan"].hitRate, 0.4);

  const dir = mkdtempSync(join(tmpdir(), "fibre-rehearsal-gates-"));
  const sqlitePath = join(dir, "world.sqlite");
  try {
    // Use the real World SQLite schema so table/column drift cannot pass vacuously.
    const storage = installedWorldStateStorage(sqlitePath);
    const lived = openLivedNowStore(storage);
    const experience = openLivedExperienceStore(storage);
    lived.close?.();
    experience.close?.();
    storage.close?.();

    const db = new DatabaseSync(sqlitePath);
    const insThread = db.prepare(`INSERT INTO threads (thread_id, version, status, state_json, state_hash, last_event_id, created_at, updated_at)
      VALUES (?,?,?,?,?,?,?,?)`);
    insThread.run("thr_syn_1", 1, "active", '{"threadId":"thr_syn_1","identity":{"name":"Dawit Lemma"},"genome":{"urgeProjection":[]}}',
      "sha256:t1", "evt_1", "2026-12-01T00:00:00.000Z", "2026-12-01T00:00:00.000Z");
    insThread.run("thr_syn_2", 1, "active", '{"threadId":"thr_syn_2","identity":{"name":"Selamawit Desta"},"genome":{"urgeProjection":[]}}',
      "sha256:t2", "evt_2", "2026-12-01T00:00:00.000Z", "2026-12-01T00:00:00.000Z");
    db.prepare(`INSERT INTO lived_now_plans (plan_id, subject_thread_id, plan_kind, owner_party_id, authored_at, record_json, record_digest)
      VALUES (?,?,?,?,?,?,?)`).run("pl_1", "thr_syn_1", "personal", "thr_syn_1", "2026-12-22T06:00:00.000Z", "{}", "sha256:pl1");
    db.prepare(`INSERT INTO current_situation_records (situation_id, thread_id, established_at, record_json, record_digest)
      VALUES (?,?,?,?,?)`).run("sit_1", "thr_syn_1", "2026-12-22T06:00:00.000Z", "{}", "sha256:sit1");
    db.prepare(`INSERT INTO thread_livelihood (thread_id, revision, livelihood_json, evidence_refs_json, formed_by, source_ref, as_of)
      VALUES (?,?,?,?,?,?,?)`).run("thr_syn_1", 1, "{}", "[]", "formative_reflection", "src_1", "2026-12-22T08:00:00.000Z");
    db.prepare(`INSERT INTO encounter_story_records (encounter_id, occurred_at, story_json, visualization_prompt, visualization_prompt_digest, visualization_source_refs_json, depicted_thread_refs_json, record_digest)
      VALUES (?,?,?,?,?,?,?,?)`).run("enc_1", "2026-12-22T09:00:00.000Z", '{"beats":[]}', "p", "sha256:p", "[]", "[]", "sha256:e1");
    db.prepare("INSERT INTO encounter_story_thread_presence (encounter_ref, thread_id, situation_id) VALUES (?,?,?)").run("enc_1", "thr_syn_1", "sit_1");
    db.prepare("INSERT INTO encounter_story_thread_presence (encounter_ref, thread_id, situation_id) VALUES (?,?,?)").run("enc_1", "thr_syn_2", "sit_2");
    db.prepare(`INSERT INTO thread_encounter_experiences (experience_id, thread_id, encounter_ref, situation_id, occurred_at, experience_text, record_digest, felt_intensity)
      VALUES (?,?,?,?,?,?,?,?)`).run("exp_1", "thr_syn_1", "enc_1", "sit_1", "2026-12-22T09:00:00.000Z", "Met a friend.", "sha256:exp1", 0.32);
    db.close();

    const collected = collectCheckpointMetrics({
      sqlitePath,
      from: "2026-12-22T00:00:00.000Z",
      to: "2026-12-23T00:00:00.000Z",
      living: [{ threadId: "thr_syn_1", name: "Dawit Lemma" }, { threadId: "thr_syn_2", name: "Selamawit Desta" }],
      jobs: { "interior.flight-plan": { calls: 2, cost: 0.06 } },
      cost: 0.5,
      failures: 0,
      bodyFaults: 0,
      wallClockReads: [],
      modelCalls: [{ prompt: "interior.flight-plan@15", inputTokens: 5000, cachedInputTokens: 2000 }],
    });
    assert.equal(collected.plansByThread.thr_syn_1, 1);
    assert.equal(collected.situationsByThread.thr_syn_1, 1);
    assert.equal(collected.livelihoodsFormed, 1);
    assert.equal(collected.meanFelt, 0.32);
    assert.equal(collected.pairsMet, 1);
    assert.equal(collected.costPerThreadDay, 0.25);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
