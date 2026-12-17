// Role in Fibre: Verifies shared synthetic Thread fixtures and guards code/tests
// against reintroducing live staging Thread IDs or full names.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import {
  SYNTHETIC_THREAD_ROSTER,
  syntheticThread,
  syntheticThreadId,
} from "./synthetic-threads.mjs";

const REPO_ROOT = resolve(fileURLToPath(new URL("../..", import.meta.url)));

test("synthetic Thread roster produces valid deterministic synthetic IDs and distinct names", () => {
  assert.equal(SYNTHETIC_THREAD_ROSTER.length, 8);
  assert.equal(new Set(SYNTHETIC_THREAD_ROSTER.map((t) => t.threadId)).size, 8);
  assert.equal(new Set(SYNTHETIC_THREAD_ROSTER.map((t) => t.name)).size, 8);
  for (const member of SYNTHETIC_THREAD_ROSTER) {
    assert.match(member.threadId, /^thr_0{38}\d{2}$/u);
    assert.ok(member.name.startsWith(member.givenName));
  }
  assert.equal(syntheticThreadId(42), "thr_0000000000000000000000000000000000000042");
  assert.equal(syntheticThread(0).threadId, SYNTHETIC_THREAD_ROSTER[0].threadId);
});

test("code and test files contain no hardcoded live staging Thread IDs or full names", () => {
  const tracked = execFileSync("git", ["ls-files", "*.mjs", "*.js", "*.ts"], { cwd: REPO_ROOT, encoding: "utf8" })
    .trim()
    .split("\n")
    .filter(Boolean);

  const EXEMPT = new Set([
    "tools/dry-run/cohort.test.mjs",
    "tools/test-infra/synthetic-threads.test.mjs",
    // Generated directly from docs/validation/goal-tree-scorecard.md evidence text.
    "apps/admin-dashboard/generated/goal-scorecard.mjs",
  ]);

  const forbidden = [
    /\bthr_(?:4d134059fa4e966706315b134e23d2d1af5d5d0b|0d3f276016a51d102e04976ba1b8a206055f8f52|f174ab75a7424d0e6ec3bb24c8bda128214ec803)\b/u,
    /\b(?:Kaleb Bekele|Surafel Gebremariam|Habiba Duguma|Hassan Mamo|Bontu Jaalala|Kadir Hundessa|Nathan Tesfahun|Mikias Kebede|Emily Grace Nguyen|Joanna Lewandowski|Tasneem Jundī|Karam al-Rifāʿī|Sara Mizrahi|Aaron Kelly|Luka Mzechabuki|Luka Beridze|Amelia Shah)\b/u,
  ];

  const violations = [];
  for (const rel of tracked) {
    if (EXEMPT.has(rel)) continue;
    const text = readFileSync(resolve(REPO_ROOT, rel), "utf8");
    for (const pattern of forbidden) {
      const match = pattern.exec(text);
      if (match) violations.push(`${rel}: ${match[0]}`);
    }
  }
  assert.deepEqual(
    violations,
    [],
    `use tools/test-infra/synthetic-threads.mjs or tools/dry-run/cohort.mjs instead of live staging Threads: ${violations.join("; ")}`,
  );
});
