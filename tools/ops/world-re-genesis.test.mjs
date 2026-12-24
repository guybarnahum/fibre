import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import {
  loadLabReGenesisBatch,
  parseReGenesisOptions,
  shouldAutoReissueFid,
} from "./world-re-genesis.mjs";
import { installedWorldStateStorage } from "#services/world-kernel/test/support/world-state-storage-fixture.mjs";
import { openWorldStore } from "#services/world-kernel/src/persistence.mjs";
import { SymbolicGenomeStore } from "#services/world-kernel/src/symbolic-genome-store.mjs";
import { buildDeNovoSymbolicGenome } from "#services/world-kernel/src/symbolic-genome-domain.mjs";
import { SYNTHETIC_THREAD_ROSTER } from "../test-infra/synthetic-threads.mjs";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const MINA = JSON.parse(readFileSync(path.join(REPO_ROOT, "fixtures/threads/mina.thread.json"), "utf8"));

test("world-re-genesis CLI parses dry-run safely by default and guards live apply", () => {
  const dry = parseReGenesisOptions(["--env", "staging", "--lab", "/tmp/lab"]);
  assert.equal(dry.env, "staging");
  assert.equal(dry.apply, false, "defaults safely to dry-run");

  assert.throws(
    () => parseReGenesisOptions(["--env", "staging", "--lab", "/tmp/lab", "--apply"]),
    /--apply requires --thread/u,
  );
  assert.throws(
    () => parseReGenesisOptions(["--env", "staging", "--url", "http://127.0.0.1:8787", "--lab", "/tmp/lab"]),
    /exactly one of --env or --url/u,
  );

  const single = parseReGenesisOptions([
    "--url", "http://127.0.0.1:8787/", "--lab", "/tmp/lab", "--apply", "--thread", "thr_1",
  ]);
  assert.equal(single.apply, true);
  assert.equal(single.url, "http://127.0.0.1:8787");
  assert.deepEqual(single.threads, ["thr_1"]);

  // Auto FID reissue only runs for canonical 21-29 ages; shifted ages hold for Age Anchor + Photo Correction.
  assert.equal(shouldAutoReissueFid({ requestedReissueFid: true, entryAge: 24 }), true);
  assert.equal(shouldAutoReissueFid({ requestedReissueFid: true, entryAge: 29 }), true);
  assert.equal(shouldAutoReissueFid({ requestedReissueFid: true, entryAge: 19 }), false);
  assert.equal(shouldAutoReissueFid({ requestedReissueFid: true, entryAge: 30 }), false);
  assert.equal(shouldAutoReissueFid({ requestedReissueFid: true, entryAge: 38 }), false);
  assert.equal(shouldAutoReissueFid({ requestedReissueFid: false, entryAge: 24 }), false);
});

test("loadLabReGenesisBatch loads candidates, resolves missing genomeDigests from lab copy, and filters by --thread", () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "fibre-regen-cli-"));
  try {
    const dbPath = path.join(dir, "world-genesis-lab-copy.sqlite");
    const storage = installedWorldStateStorage(dbPath);
    const ws = openWorldStore(storage);
    const gs = new SymbolicGenomeStore(storage);
    let digestA;
    try {
      const tA = structuredClone(MINA);
      tA.threadId = "thr_cli_a";
      tA.identity = { ...tA.identity, name: SYNTHETIC_THREAD_ROSTER[0].name };
      ws.seedThread(tA);
      const gA = buildDeNovoSymbolicGenome({
        threadId: "thr_cli_a",
        genesisId: "genesis_thr_cli_a",
        values: ["craft focus", "steady memory"],
        createdAt: "2026-11-01T00:00:00.000Z",
      });
      gs.recordGenome(gA);
      digestA = gA.genomeDigest;
    } finally {
      gs.close();
      ws.close();
    }

    writeFileSync(path.join(dir, "report.json"), JSON.stringify({
      reGenesisAt: "2026-12-22T00:00:00.000Z",
      cohort: [
        { threadId: "thr_cli_a", name: SYNTHETIC_THREAD_ROSTER[0].name, genomeDigest: null },
        { threadId: "thr_cli_b", name: SYNTHETIC_THREAD_ROSTER[1].name, genomeDigest: `sha256:${"b".repeat(64)}` },
      ],
    }));
    writeFileSync(path.join(dir, "candidates.json"), JSON.stringify([
      { threadId: "thr_cli_a", reGenesisAt: "2026-12-22T00:00:00.000Z", civil: { name: SYNTHETIC_THREAD_ROSTER[0].name } },
      { threadId: "thr_cli_b", reGenesisAt: "2026-12-22T00:00:00.000Z", civil: { name: SYNTHETIC_THREAD_ROSTER[1].name } },
    ]));

    const all = loadLabReGenesisBatch({ labDir: dir });
    assert.equal(all.entries.length, 2);
    assert.equal(all.entries[0].expectedGenomeDigest, digestA, "falls back to lab SQLite symbolic_genomes");
    assert.equal(all.entries[1].expectedGenomeDigest, `sha256:${"b".repeat(64)}`);

    const filtered = loadLabReGenesisBatch({
      labDir: dir,
      threads: [SYNTHETIC_THREAD_ROSTER[1].name.split(" ")[0]],
      expectedReGenesisAt: "2026-12-22T00:00:00.000Z",
    });
    assert.equal(filtered.entries.length, 1);
    assert.equal(filtered.entries[0].threadId, "thr_cli_b");
    assert.equal(filtered.entries[0].reGenesisAt, "2026-12-22T00:00:00.000Z");

    assert.throws(
      () => loadLabReGenesisBatch({ labDir: dir, expectedReGenesisAt: "2026-12-23T06:00:00.000Z" }),
      /REGENESIS_AT_MISMATCH/u,
      "--re-genesis-at checks rather than overrides candidate.reGenesisAt",
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
