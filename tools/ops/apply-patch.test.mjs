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
