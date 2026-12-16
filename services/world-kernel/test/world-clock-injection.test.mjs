import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

// World time comes from the World's own clock, passed in (`now`, `at`, `clock`),
// so a rehearsal at its virtual time lives the same life staging would. A
// default to the real clock is silently right on staging and silently wrong in
// a rehearsal whenever a caller forgets the time (repository audit, Dec 16, A6).
// These are the reads of the real clock in World runtime code today. None may
// be added; when one is removed, lower its count here so it cannot come back.
const KNOWN_REAL_CLOCK_READS = Object.freeze({
  "appointments.mjs": 1,
  "canonical-visual-identity-repair.mjs": 1,
  "contact-write-api.mjs": 1,
  "genesis-first-life-process.mjs": 1,
  "genesis-first-life-store.mjs": 1,
  "genesis-presentation-outbox-store.mjs": 2,
  "genesis-sex-migration-store.mjs": 1,
  "genesis-store.mjs": 1,
  "http-server.mjs": 1,
  "inside-fibre-visitor-meeting-write-api.mjs": 1,
  "inside-fibre-work-write-api.mjs": 1,
  "live-world-place.mjs": 1,
  "lived-commons-write-api.mjs": 1,
  "lived-environmental-encounter-write-api.mjs": 1,
  "lived-experience-consolidation.mjs": 2,
  "lived-now-boundary.mjs": 1,
  "lived-now-store-queries.mjs": 1,
  "lived-now-store-schema.mjs": 1,
  "lived-now-write-api.mjs": 1,
  "lived-social-meeting-write-api.mjs": 1,
  "obligation-store.mjs": 1,
  "presentation-asset-completion-service.mjs": 1,
  "presentation-asset-demand-service.mjs": 1,
  "public-society.mjs": 1,
  "public-visitor-encounter-write-api.mjs": 1,
  "public-visitor-encounter.mjs": 1,
  "relationship-inspection.mjs": 1,
  "semantic-state-store.mjs": 1,
  "society-overview.mjs": 2,
  "thread-contact-perception.mjs": 1,
  "thread-contact-process.mjs": 1,
  "thread-genome-expression-api.mjs": 1,
  "thread-genome-expression-store.mjs": 1,
  "thread-health-projection-service.mjs": 1,
  "thread-health-projection-store.mjs": 1,
  "thread-identity-update-store.mjs": 1,
  "thread-life-rest-write-api.mjs": 1,
  "thread-physical-genome-migration-store.mjs": 1,
  "thread-visual-publication-reconciler.mjs": 1,
  "thread-visual-publication-workset-store.mjs": 5,
  "world-arrival-perception.mjs": 1,
  "world-environment-evolution.mjs": 1,
  "world-environment-opportunity.mjs": 1,
  "world-event-observatory.mjs": 1,
  "world-reconciliation-process.mjs": 3,
  "world-schema-installation.mjs": 1,
  "world-social-opportunity.mjs": 1,
});

const root = fileURLToPath(new URL("../../..", import.meta.url));
const READ = /Date\.now\b|new Date\(\)/g;

function realClockReads() {
  const files = execFileSync("git", ["ls-files", "services/world-kernel/src"], { cwd: root, encoding: "utf8" })
    .split("\n").filter((file) => file.endsWith(".mjs") && !file.includes("/generated/"));
  const found = {};
  for (const file of files) {
    const count = readFileSync(`${root}/${file}`, "utf8").split("\n")
      .filter((line) => !/^\s*\/\//.test(line))
      .reduce((sum, line) => sum + (line.match(READ) ?? []).length, 0);
    if (count > 0) found[file.replace("services/world-kernel/src/", "")] = count;
  }
  return found;
}

test("World runtime code reads the real clock no more than it did; new code takes time passed in", () => {
  const found = realClockReads();
  const added = Object.entries(found).filter(([file, count]) => count > (KNOWN_REAL_CLOCK_READS[file] ?? 0))
    .map(([file, count]) => `${file}: ${count} (known ${KNOWN_REAL_CLOCK_READS[file] ?? 0})`);
  assert.deepEqual(added, [], "take the time from the caller (now/at/clock) instead of the real clock");
});

test("a removed real-clock read is lowered here, so it cannot return", () => {
  const found = realClockReads();
  const stale = Object.entries(KNOWN_REAL_CLOCK_READS).filter(([file, count]) => (found[file] ?? 0) < count)
    .map(([file, count]) => `${file}: now ${found[file] ?? 0}, listed ${count}`);
  assert.deepEqual(stale, [], "lower or remove these entries");
});
