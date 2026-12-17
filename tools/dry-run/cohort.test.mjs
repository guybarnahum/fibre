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
      CREATE TABLE world_public_places (
        place_ref TEXT PRIMARY KEY,
        locality TEXT NOT NULL
      ) STRICT;
      CREATE TABLE current_situation_records (
        situation_id TEXT PRIMARY KEY,
        thread_id TEXT NOT NULL,
        established_at TEXT NOT NULL,
        record_json TEXT NOT NULL
      ) STRICT;
    `);
    const sample = syntheticCohort({ count: 4, seed: "snap-seed" });
    db.prepare("INSERT INTO world_public_places VALUES (?, ?)").run("wpl_addis_lib", "Addis Ababa");
    db.prepare("INSERT INTO world_public_places VALUES (?, ?)").run("wpl_lisbon_cafe", "Lisbon");
    // Thread 1: awake, born in Lisbon but actually lived in Addis Ababa in Dec (tests lived city + late backfill).
    db.prepare("INSERT INTO threads VALUES (?, ?, ?, ?)").run(
      "thr_alpha",
      "frozen",
      JSON.stringify({
        identity: { name: "Alpha Person", birthPlace: { city: "Lisbon" } },
        genome: { urgeProjection: sample[0].urgeProjection.slice(0, 5) },
      }),
      "2026-10-01T00:00:00.000Z",
    );
    db.prepare("INSERT INTO symbolic_genomes VALUES (?, 'thread', ?, ?)").run(
      "gen_alpha",
      "thr_alpha",
      sample[0].genomeDigest,
    );
    db.prepare("INSERT INTO current_situation_records VALUES (?, ?, ?, ?)").run(
      "sit_alpha_1",
      "thr_alpha",
      "2026-12-05T10:00:00.000Z",
      JSON.stringify({ phase: "at_place", location: { kind: "place", placeRef: "wpl_addis_lib" } }),
    );
    // Thread 2: resting since Dec 7, lived in Addis Ababa in Dec (included by --lived-since even though resting).
    db.prepare("INSERT INTO threads VALUES (?, ?, ?, ?)").run(
      "thr_beta",
      "frozen",
      JSON.stringify({
        identity: { name: "Beta Person", birthPlace: { city: "Addis Ababa" } },
        genome: { urgeProjection: sample[1].urgeProjection },
      }),
      "2026-10-02T00:00:00.000Z",
    );
    db.prepare("INSERT INTO thread_life_rest VALUES (?, ?)").run("thr_beta", "2026-12-07T18:00:00.000Z");
    db.prepare("INSERT INTO current_situation_records VALUES (?, ?, ?, ?)").run(
      "sit_beta_1",
      "thr_beta",
      "2026-12-06T12:00:00.000Z",
      JSON.stringify({ phase: "at_place", location: { kind: "place", placeRef: "wpl_addis_lib" } }),
    );
    // Thread 3: born in Addis Ababa, only lived in Oct (outside Nov-Dec window).
    db.prepare("INSERT INTO threads VALUES (?, ?, ?, ?)").run(
      "thr_gamma",
      "frozen",
      JSON.stringify({
        identity: { name: "Gamma Person", birthPlace: { city: "Addis Ababa" } },
        genome: { urgeProjection: sample[2].urgeProjection },
      }),
      "2026-10-03T00:00:00.000Z",
    );
    db.prepare("INSERT INTO current_situation_records VALUES (?, ?, ?, ?)").run(
      "sit_gamma_1",
      "thr_gamma",
      "2026-10-29T12:00:00.000Z",
      JSON.stringify({ phase: "at_place", location: { kind: "place", placeRef: "wpl_addis_lib" } }),
    );
    // Thread 4: retired (must be excluded).
    db.prepare("INSERT INTO threads VALUES (?, ?, ?, ?)").run(
      "thr_retired",
      "retired",
      JSON.stringify({ identity: { name: "Retired" }, genome: { urgeProjection: sample[3].urgeProjection } }),
      "2026-10-04T00:00:00.000Z",
    );
    db.close();

    const all = snapshotCohort(dbPath);
    assert.equal(all.length, 3);
    assert.equal(all[0].id, "thr_alpha");
    assert.equal(all[0].city, "Addis Ababa", "lived city overrides birth city");
    assert.equal(all[0].birthCity, "Lisbon");
    assert.equal(all[0].genomeDigest, sample[0].genomeDigest);
    assert.equal(all[0].urgeProjection.length, URGE_FAMILIES.length, "late-expressed families backfilled");
    assert.equal(all[0].resting, false);
    assert.equal(all[1].resting, true);

    const awakeOnly = loadDryRunCohort({ argv: ["--snapshot", dbPath, "--awake"] });
    assert.equal(awakeOnly.source, "snapshot");
    assert.equal(awakeOnly.threads.length, 2);

    // Window filter: includes resting Thread 2 that lived in Dec, excludes Thread 3 that stopped in Oct.
    const decAddis = loadDryRunCohort({
      argv: ["--snapshot", dbPath, "--lived-since", "2026-11-10", "--lived-until", "2026-12-12", "--city", "Addis Ababa"],
      calibratedFor: 8,
      quiet: true,
    });
    assert.deepEqual(decAddis.threads.map((m) => m.id), ["thr_alpha", "thr_beta"]);
    assert.match(decAddis.warning ?? "", /cohort has 2 Threads, but this dry run is calibrated for 8/u);

    const exact = loadDryRunCohort({
      argv: ["--snapshot", dbPath, "--lived-since", "2026-11-10"],
      calibratedFor: 2,
      quiet: true,
    });
    assert.equal(exact.warning, null);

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
