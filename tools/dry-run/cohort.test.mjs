// Role in Fibre: Verifies the universal dry-run cohort loader (synthetic birth
// cohorts, World SQLite snapshot loading, late-expression backfill, and zero
// hardcoded living Threads in dry-run code).
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { URGE_FAMILIES } from "#core/src/inherited-urges.mjs";
import {
  deriveProposedLocus,
  loadDryRunCohort,
  locusAxis,
  locusOrientation,
  projectionFor,
  snapshotCohort,
  spearmanRho,
  syntheticCohort,
} from "./cohort.mjs";

test("syntheticCohort deterministically generates arbitrary-size generic Thread populations from canonical birth urges", () => {
  const first = syntheticCohort({ count: 12, seed: "test-cohort" });
  const repeat = syntheticCohort({ count: 12, seed: "test-cohort" });
  assert.deepEqual(first, repeat);
  assert.equal(first.length, 12);

  for (const member of first) {
    assert.match(member.id, /^sim_thread_\d+$/u);
    assert.match(member.name, /^Thread-\d+$/u);
    assert.match(member.genomeDigest, /^sha256:[0-9a-f]{64}$/u);
    assert.equal(member.urgeProjection.length, URGE_FAMILIES.length);
    for (const family of URGE_FAMILIES) {
      assert.ok(member.loci[family.family], `missing expressed locus for ${family.family}`);
    }
  }

  // Genetic diversity across the cohort (non-identical draws across individuals).
  const trustGains = new Set(first.map((m) => locusAxis(m, "trust", "gain")));
  assert.ok(trustGains.size >= 3, "synthetic cohort spans multiple inherited trust gain alleles");

  // Neutral projection zeroes positions and uses undirected/all orientations.
  const neutral = projectionFor(first[0], ["trust", "remorse"], { neutral: true });
  assert.equal(neutral[0].orientation, "undirected");
  assert.equal(neutral[1].orientation, "all");
  assert.ok(Object.values(neutral[0].positions).every((v) => v === 0));
});

test("snapshotCohort reads living Threads from any World SQLite snapshot and backfills late-expressed families", () => {
  const dir = mkdtempSync(join(tmpdir(), "fibre-cohort-test-"));
  const dbPath = join(dir, "world.sqlite");
  try {
    const db = new DatabaseSync(dbPath);
    db.exec(`
      CREATE TABLE threads (
        thread_id TEXT PRIMARY KEY,
        status TEXT NOT NULL,
        state_json TEXT NOT NULL,
        created_at TEXT NOT NULL
      ) STRICT;
      CREATE TABLE symbolic_genomes (
        genome_id TEXT PRIMARY KEY,
        owner_kind TEXT NOT NULL,
        owner_id TEXT NOT NULL,
        genome_digest TEXT NOT NULL
      ) STRICT;
      CREATE TABLE thread_life_rest (
        thread_id TEXT PRIMARY KEY,
        rested_at TEXT NOT NULL
      ) STRICT;
    `);
    const sample = syntheticCohort({ count: 3, seed: "snap-seed" });
    // Thread 1: awake in City A, partial projection (tests late-expression backfill).
    db.prepare("INSERT INTO threads VALUES (?, ?, ?, ?)").run(
      "thr_alpha",
      "frozen",
      JSON.stringify({
        identity: { name: "Alpha Person", birthPlace: { city: "Addis Ababa" } },
        genome: { urgeProjection: sample[0].urgeProjection.slice(0, 5) },
      }),
      "2026-10-01T00:00:00.000Z",
    );
    db.prepare("INSERT INTO symbolic_genomes VALUES (?, 'thread', ?, ?)").run(
      "gen_alpha",
      "thr_alpha",
      sample[0].genomeDigest,
    );
    // Thread 2: resting in City B.
    db.prepare("INSERT INTO threads VALUES (?, ?, ?, ?)").run(
      "thr_beta",
      "frozen",
      JSON.stringify({
        identity: { name: "Beta Person", birthPlace: { city: "Lisbon" } },
        genome: { urgeProjection: sample[1].urgeProjection },
      }),
      "2026-10-02T00:00:00.000Z",
    );
    db.prepare("INSERT INTO thread_life_rest VALUES (?, ?)").run("thr_beta", "2026-12-01T00:00:00.000Z");
    // Thread 3: retired (must be excluded).
    db.prepare("INSERT INTO threads VALUES (?, ?, ?, ?)").run(
      "thr_retired",
      "retired",
      JSON.stringify({ identity: { name: "Retired" }, genome: { urgeProjection: sample[2].urgeProjection } }),
      "2026-10-03T00:00:00.000Z",
    );
    db.close();

    const all = snapshotCohort(dbPath);
    assert.equal(all.length, 2);
    assert.equal(all[0].id, "thr_alpha");
    assert.equal(all[0].genomeDigest, sample[0].genomeDigest);
    assert.equal(all[0].urgeProjection.length, URGE_FAMILIES.length, "late-expressed families backfilled");
    assert.equal(all[0].resting, false);
    assert.equal(all[1].resting, true);

    const awakeOnly = loadDryRunCohort({ argv: ["--snapshot", dbPath, "--awake"] });
    assert.equal(awakeOnly.source, "snapshot");
    assert.equal(awakeOnly.threads.length, 1);
    assert.equal(awakeOnly.threads[0].id, "thr_alpha");

    const addisOnly = loadDryRunCohort({ argv: ["--snapshot", dbPath, "--city", "addis"] });
    assert.equal(addisOnly.threads.length, 1);
    assert.equal(addisOnly.threads[0].id, "thr_alpha");

    const proposed = deriveProposedLocus(all[0].genomeDigest, "stability", [["people", 0.5, 0, 0], ["places", -0.5, 0, 0]]);
    assert.ok(Array.isArray(proposed) && proposed.length === 4);
    assert.ok(typeof locusOrientation(all[0], "trust") === "string");
    assert.equal(spearmanRho([1, 2, 3, 4], [10, 20, 30, 40]), 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("no dry-run script hardcodes living staging Thread names, genome digests, or static LIVING_ gene tables", () => {
  const dir = dirname(fileURLToPath(import.meta.url));
  const files = readdirSync(dir).filter((f) => f.endsWith(".mjs") && f !== "cohort.test.mjs");
  const forbidden = [
    { label: "staging genome digest", pattern: /sha256:[0-9a-f]{64}/u },
    { label: "static LIVING_ table", pattern: /\bLIVING_(?:GENOME_DIGESTS|GENES|ECONOMIC_GENES|TEACHING_GENES|MOOD_LOCI)\b/u },
    {
      label: "hardcoded staging Thread name",
      pattern: /\b(?:Kaleb|Surafel|Habiba|Hassan|Bontu|Kadir|Nathan|Mikias)\b/u,
    },
  ];
  const violations = [];
  for (const file of files) {
    const text = readFileSync(join(dir, file), "utf8");
    for (const rule of forbidden) {
      if (rule.pattern.test(text)) {
        violations.push(`${file}: ${rule.label}`);
      }
    }
  }
  assert.deepEqual(
    violations,
    [],
    `dry runs must use tools/dry-run/cohort.mjs (synthetic or --snapshot), never hardcoded living Threads: ${violations.join("; ")}`,
  );
});
