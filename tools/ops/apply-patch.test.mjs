import assert from "node:assert/strict";
import test from "node:test";
import { appliedIn, options, patchDigest, patchFile, patchMessage } from "./apply-patch.mjs";

const PATCH = `Fibre-Patch-Message: Places hold places
Fibre-Patch-Message: A walk inside one takes real time.
Fibre-Patch-Trailer: Co-Authored-By: Someone <x@example.com>
diff --git a/a.txt b/a.txt
--- a/a.txt
+++ b/a.txt
@@ -1 +1 @@
-old
+new
`;

test("a patch is named clearly, carries its own message, and is known by its diff alone", () => {
  assert.equal(patchFile("place-walk", "/repo").name, "place-walk");
  assert.equal(patchFile("place-walk.patch", "/repo").file, "/repo/.fibre/patches/place-walk.patch");
  assert.deepEqual(patchMessage(PATCH), { message:["Places hold places", "A walk inside one takes real time."],
    trailers:["Co-Authored-By: Someone <x@example.com>"] });
  assert.equal(patchDigest(PATCH), patchDigest(PATCH.replace("Places hold places", "Another subject")), "a new message made it another patch");
  assert.throws(() => options([]), /usage/u);
  assert.equal(options(["x", "--no-push"]).push, false);
});

test("a patch already applied is found by the digest in its commit", () => {
  const digest = patchDigest(PATCH);
  const log = `\x1eabc1234\tPlaces hold places\n\nFibre-Patch: place-walk\nFibre-Patch-Digest: ${digest}\n\x1edef5678\tOther\n`;
  assert.equal(appliedIn(log, digest), "abc1234");
  assert.equal(appliedIn(log, "sha256:0000000000000000"), null);
});

test("applied or not is decided by main's committed tree: someone's uncommitted copy of the change never makes a patch look applied", async () => {
  const { heldByCommittedTree } = await import("./apply-patch.mjs");
  const { mkdtempSync, writeFileSync, rmSync } = await import("node:fs");
  const { execFileSync } = await import("node:child_process");
  const { join } = await import("node:path");
  const { tmpdir } = await import("node:os");
  const repo = mkdtempSync(join(tmpdir(), "fibre-apply-patch-"));
  const git = (...args) => execFileSync("git", args, { cwd: repo, stdio: "ignore" });
  try {
    git("init", "-q");
    git("config", "user.email", "t@example.com");
    git("config", "user.name", "t");
    writeFileSync(join(repo, "a.txt"), "old\n");
    git("add", "a.txt");
    git("commit", "-q", "-m", "start");
    const file = join(repo, "change.patch");
    writeFileSync(file, PATCH);
    assert.equal(heldByCommittedTree(file, repo), false);
    writeFileSync(join(repo, "a.txt"), "new\n");
    assert.equal(heldByCommittedTree(file, repo), false, "an uncommitted copy made the patch look applied");
    git("add", "a.txt");
    assert.equal(heldByCommittedTree(file, repo), false, "a staged copy made the patch look applied");
    git("commit", "-q", "-m", "change");
    assert.equal(heldByCommittedTree(file, repo), true);
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});
