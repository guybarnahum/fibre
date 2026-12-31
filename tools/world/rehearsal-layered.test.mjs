import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

import {
  buildSmokeArgv,
  runLayeredSmokeIfNeeded,
  smokeLabelFor,
  splitLayeredArgs,
} from "./rehearsal-layered.mjs";
import { options, resolveThreadSelection } from "./world-fast-forward.mjs";

function seedSnapshotDb(dir, threads) {
  const sqlitePath = join(dir, "snapshot.sqlite");
  const db = new DatabaseSync(sqlitePath);
  db.exec(`
    CREATE TABLE threads (thread_id TEXT PRIMARY KEY, status TEXT, state_json TEXT);
    CREATE TABLE thread_life_rest (thread_id TEXT PRIMARY KEY);
  `);
  for (const t of threads) {
    db.prepare("INSERT INTO threads VALUES (?,?,?)").run(
      t.threadId,
      "active",
      JSON.stringify({
        identity: { name: t.name },
        genome: {
          urgeProjection: [
            { family: "social_contact", orientation: t.social },
            { family: "exploration", orientation: t.exploration },
          ],
        },
      }),
    );
  }
  db.close();
  return sqlitePath;
}

test("splitLayeredArgs separates layered flags and --raw appends --no-checkpoint", () => {
  const res = splitLayeredArgs([
    "--days", "5", "--label", "gate-run", "--max-cost", "15",
    "--smoke-model", "openai:gpt-5.6-luna", "--smoke-hours", "12", "--smoke-threads", "3", "--smoke-max-cost", "0.75",
  ]);
  assert.equal(res.layered.smokeModel, "openai:gpt-5.6-luna");
  assert.equal(res.layered.smokeHours, 12);
  assert.equal(res.layered.smokeThreads, 3);
  assert.equal(res.layered.smokeMaxCost, 0.75);
  assert.deepEqual(res.forwardArgv, ["--days", "5", "--label", "gate-run", "--max-cost", "15"]);

  const raw = splitLayeredArgs(["--days", "5", "--raw"]);
  assert.equal(raw.layered.raw, true);
  assert.ok(raw.forwardArgv.includes("--no-checkpoint"));

  assert.throws(() => splitLayeredArgs(["--smoke-only", "--raw"]), /cannot be combined/u);
});

test("smokeLabelFor keeps -smoke suffix within the 40-char label limit", () => {
  assert.equal(smokeLabelFor("gate-run"), "gate-run-smoke");
  assert.equal(smokeLabelFor("gate-run-smoke"), "gate-run-smoke");
  const long = smokeLabelFor("a-very-long-rehearsal-label-name-that-exceeds-cap");
  assert.ok(long.endsWith("-smoke") && long.length <= 40, `unexpected smoke label: ${long}`);
});

test("runLayeredSmokeIfNeeded halts before full run when smoke fails, proceeds when smoke passes, and prints orientations not names", async () => {
  const dir = mkdtempSync(join(tmpdir(), "fibre-layered-test-"));
  try {
    const sqlitePath = seedSnapshotDb(dir, [
      { threadId: "thr_s1", name: "Dawit Lemma", social: "company", exploration: "places" },
      { threadId: "thr_s2", name: "Selamawit Desta", social: "familiar_person", exploration: "people" },
      { threadId: "thr_s3", name: "Binyam Tadesse", social: "solitude", exploration: "ideas" },
      { threadId: "thr_s4", name: "Meron Girma", social: "quiet_company", exploration: "making" },
      { threadId: "thr_s5", name: "Yosef Bekele", social: "company", exploration: "places" },
    ]);
    const fakeResolve = async () => ({ snapshot: sqlitePath, meta: { env: "test", cohortIds: [] } });

    const { layered, forwardArgv } = splitLayeredArgs([
      "--days", "5", "--label", "gate-two", "--max-cost", "15",
      "--living-loop-decisions", "--expect-day1", "proposals>=1",
    ]);
    const parsed = options(forwardArgv);

    // 1. Failing smoke halts and never allows full run to proceed.
    let capturedArgv = null;
    const logs = [];
    const failOutcome = await runLayeredSmokeIfNeeded({
      layered,
      forwardArgv,
      parsed,
      resolveFastForwardSource: fakeResolve,
      resolveThreadSelection,
      runChild: async (argv) => { capturedArgv = argv; return { code: 1, signal: null }; },
      log: (line) => logs.push(line),
    });
    assert.equal(failOutcome.proceed, false);
    assert.equal(failOutcome.exitCode, 1);
    assert.ok(capturedArgv.includes("--days") && capturedArgv[capturedArgv.indexOf("--days") + 1] === "0.3333");
    assert.equal(capturedArgv[capturedArgv.indexOf("--label") + 1], "gate-two-smoke");
    assert.equal(capturedArgv[capturedArgv.indexOf("--model") + 1], "openai:gpt-5.6-terra");
    assert.equal(capturedArgv[capturedArgv.indexOf("--max-cost") + 1], "0.5");
    assert.ok(capturedArgv.includes("--smoke-pass"));
    assert.ok(capturedArgv.includes("--no-checkpoint"));
    assert.equal(capturedArgv.includes("--expect-day1"), false, "smoke must not enforce Day-1 behavioral expectations");
    assert.equal(capturedArgv[capturedArgv.indexOf("--only") + 1].split(",").length, 2);
    assert.ok(logs.some((line) => line.includes("8h · 2 Threads")));
    assert.ok(logs.some((line) => line.includes("orientations:")));
    assert.equal(logs.join("\n").includes("Dawit Lemma"), false, "smoke summary must print orientations, not Thread names");

    // 2. Passing smoke allows full run to proceed.
    const passOutcome = await runLayeredSmokeIfNeeded({
      layered,
      forwardArgv,
      parsed,
      resolveFastForwardSource: fakeResolve,
      resolveThreadSelection,
      runChild: async () => ({ code: 0, signal: null }),
      log: () => {},
    });
    assert.equal(passOutcome.proceed, true);
    assert.equal(passOutcome.exitCode, 0);

    // 3. --smoke-only stops cleanly after passing smoke.
    const onlySplit = splitLayeredArgs(["--days", "5", "--label", "gate-two", "--smoke-only"]);
    const onlyOutcome = await runLayeredSmokeIfNeeded({
      layered: onlySplit.layered,
      forwardArgv: onlySplit.forwardArgv,
      parsed: options(onlySplit.forwardArgv),
      resolveFastForwardSource: fakeResolve,
      resolveThreadSelection,
      runChild: async () => ({ code: 0, signal: null }),
      log: () => {},
    });
    assert.equal(onlyOutcome.proceed, false);
    assert.equal(onlyOutcome.exitCode, 0);

    // 4. --skip-smoke and --raw skip Layer 1 entirely.
    let childRan = false;
    const rawSplit = splitLayeredArgs(["--days", "5", "--label", "gate-two", "--raw"]);
    const rawOutcome = await runLayeredSmokeIfNeeded({
      layered: rawSplit.layered,
      forwardArgv: rawSplit.forwardArgv,
      parsed: options(rawSplit.forwardArgv),
      resolveFastForwardSource: fakeResolve,
      resolveThreadSelection,
      runChild: async () => { childRan = true; return { code: 0, signal: null }; },
      log: () => {},
    });
    assert.equal(childRan, false);
    assert.equal(rawOutcome.proceed, true);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("buildSmokeArgv preserves --lab, --library, and --living-loop-decisions while replacing cap, days, model, and label", () => {
  const argv = ["--lab", ".fibre/genesis-lab/x", "--days", "5", "--library", "lib.sqlite", "--living-loop-decisions", "--label", "m1-check", "--max-cost", "15", "--rest", "thr_a"];
  const smoke = buildSmokeArgv({
    forwardArgv: argv,
    parsed: options(argv),
    selectedIds: ["thr_1", "thr_2"],
    smokeModel: "openai:gpt-5.6-terra",
    smokeMaxCost: 1,
  });
  assert.ok(smoke.includes("--lab") && smoke.includes("lib.sqlite") && smoke.includes("--living-loop-decisions"));
  assert.equal(smoke.includes("--rest"), false);
  assert.equal(smoke[smoke.indexOf("--max-cost") + 1], "1");
  assert.equal(smoke[smoke.indexOf("--only") + 1], "thr_1,thr_2");
});
