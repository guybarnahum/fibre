import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { constantTimeEqual, jsonNoStore } from "../src/http-common.mjs";
import { localWorldStateStorage } from "./support/world-state-storage-fixture.mjs";
import { installWorldSchemas } from "../src/world-schema-installation.mjs";
import { PORTRAIT_THUMBNAIL_SPEC } from "../../thread-presentation/src/portrait-thumbnail.mjs";
import { cloudflarePortraitThumbnail } from "../../../infra/providers/cloudflare/portrait-thumbnail.mjs";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");

test("provider-neutral services contain no Cloudflare portrait binding and infra adapter preserves spec", async () => {
  const serviceSource = readFileSync(
    path.join(REPO_ROOT, "services/thread-presentation/src/portrait-thumbnail.mjs"),
    "utf8",
  );
  assert.doesNotMatch(serviceSource, /cloudflare|images\.input/i);

  const stubBytes = new Uint8Array([1, 2, 3, 4]);
  const calls = [];
  const images = {
    input(stream) {
      calls.push({ stream });
      return {
        transform(opts) {
          calls.push({ transform: opts });
          return {
            async output(out) {
              calls.push({ output: out });
              return {
                response() {
                  return new Response(stubBytes, { status: 200, headers: { "content-type": "image/jpeg" } });
                },
              };
            },
          };
        },
      };
    },
  };
  const result = await cloudflarePortraitThumbnail(stubBytes, images, PORTRAIT_THUMBNAIL_SPEC);
  assert.ok(result instanceof ArrayBuffer);
  assert.equal(result.byteLength, 4);
  assert.deepEqual(calls[1].transform, {
    width: PORTRAIT_THUMBNAIL_SPEC.width,
    height: PORTRAIT_THUMBNAIL_SPEC.height,
    fit: PORTRAIT_THUMBNAIL_SPEC.fit,
  });
  assert.deepEqual(calls[2].output, {
    format: PORTRAIT_THUMBNAIL_SPEC.format,
    quality: PORTRAIT_THUMBNAIL_SPEC.quality,
    anim: false,
  });
});

test("installWorldSchemas honors explicit installedAt timestamp for deterministic rehearsal", () => {
  const tmpDir = mkdtempSync(path.join(os.tmpdir(), "fibre-hygiene-"));
  const dbPath = path.join(tmpDir, "world.sqlite");
  try {
    const fixedAt = "2026-12-05T00:20:29.179Z";
    installWorldSchemas(localWorldStateStorage(dbPath), {
      deploymentGitSha: "a".repeat(40),
      installedAt: fixedAt,
    });
    const db = new DatabaseSync(dbPath, { readOnly: true });
    try {
      const stamp = db.prepare("SELECT installed_at FROM world_schema_installation WHERE id = 1").get();
      assert.equal(stamp?.installed_at, fixedAt);
    } finally {
      db.close();
    }
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("http-common constantTimeEqual and jsonNoStore enforce boundary contract", async () => {
  assert.equal(constantTimeEqual("secret-token", "secret-token"), true);
  assert.equal(constantTimeEqual("secret-token", "secret-tokeN"), false);
  assert.equal(constantTimeEqual("short", "much-longer"), false);
  assert.equal(constantTimeEqual(null, "secret-token"), false);

  const res = jsonNoStore({ ok: true }, 201);
  assert.equal(res.status, 201);
  assert.equal(res.headers.get("cache-control"), "no-store");
  assert.deepEqual(await res.json(), { ok: true });
});
