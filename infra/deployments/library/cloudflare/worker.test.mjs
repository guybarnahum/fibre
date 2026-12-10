import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import worker from "./worker.mjs";

function createFakeD1() {
  const db = new DatabaseSync(":memory:");
  const sql = readFileSync(new URL("../../../providers/cloudflare/d1/0001_library_catalog.sql", import.meta.url), "utf8");
  db.exec(sql);
  return {
    db,
    prepare(query) {
      return {
        bind(...params) {
          return {
            async all() { return { results: db.prepare(query).all(...params) }; },
            async first() { return db.prepare(query).get(...params) ?? null; },
            async run() { db.prepare(query).run(...params); return { success: true }; },
          };
        },
        async all() { return { results: db.prepare(query).all() }; },
        async first() { return db.prepare(query).get() ?? null; },
        async run() { db.prepare(query).run(); return { success: true }; },
      };
    },
  };
}

function createFakeR2() {
  const objects = new Map();
  return {
    objects,
    async head(key) {
      const entry = objects.get(key);
      return entry ? { key, size: entry.bytes.byteLength, customMetadata: entry.customMetadata } : null;
    },
    async put(key, value, options = {}) {
      if (options?.onlyIf?.etagDoesNotMatch === "*" && objects.has(key)) return null;
      const bytes = value instanceof Uint8Array ? new Uint8Array(value) : new TextEncoder().encode(String(value));
      const entry = { bytes, customMetadata: options?.customMetadata ?? {} };
      objects.set(key, entry);
      return { key, size: bytes.byteLength, customMetadata: entry.customMetadata };
    },
    async get(key) {
      const entry = objects.get(key);
      if (!entry) return null;
      return {
        customMetadata: entry.customMetadata,
        async arrayBuffer() { return entry.bytes.buffer.slice(entry.bytes.byteOffset, entry.bytes.byteOffset + entry.bytes.byteLength); },
      };
    },
  };
}

test("Library Cloudflare Worker enforces open-licence sync, stores immutable bytes in R2, serves passages, time-gates /works, and serves /catalog", async () => {
  const d1 = createFakeD1();
  const r2 = createFakeR2();
  const env = {
    FIBRE_ENVIRONMENT: "staging",
    FIBRE_DEPLOYMENT_GIT_SHA: "a".repeat(40),
    FIBRE_PRIVATE_TOKEN: "secret-sync-token",
    LIBRARY_CATALOG: d1,
    LIBRARY_OBJECTS: r2,
  };

  try {
    // Reject unauthenticated sync.
    const unauth = await worker.fetch(new Request("https://library.internal/internal/sync/edition", {
      method: "POST",
      body: JSON.stringify({}),
    }), env);
    assert.equal(unauth.status, 401);

    // Reject non-open licence fail-closed.
    const copyrighted = await worker.fetch(new Request("https://library.internal/internal/sync/edition", {
      method: "POST",
      headers: { Authorization: "Bearer secret-sync-token", "Content-Type": "application/json" },
      body: JSON.stringify({
        work: {
          ref: "press:1", source: "press", sourceId: "1", form: "text", kind: "news",
          title: "Paywalled", language: "en", license: "All Rights Reserved",
          attribution: "Press", url: "https://example.com/1",
        },
        text: "Paywalled text.",
      }),
    }), env);
    assert.equal(copyrighted.status, 422);

    // Admit open-licence grounded screening into D1 + R2.
    const screeningText = `${"Rain floods the narrow Seoul alley outside the semi-basement window. ".repeat(30)}\n\nMorse code flickers from the bunker beneath the garden.`;
    const synced = await worker.fetch(new Request("https://library.internal/internal/sync/edition", {
      method: "POST",
      headers: { Authorization: "Bearer secret-sync-token", "Content-Type": "application/json" },
      body: JSON.stringify({
        work: {
          ref: "library-screening:wikipedia-56746570",
          source: "library-screening",
          sourceId: "wikipedia-56746570",
          form: "text",
          kind: "screening",
          title: "Parasite (Film Screening)",
          byline: "Grounded from Wikipedia (gemini-3.6-flash)",
          language: "en",
          publishedAt: "2026-12-01T10:00:00Z",
          fetchedAt: "2026-12-06T13:00:00Z",
          license: "CC BY-SA 4.0",
          attribution: "Grounded film screening (CC BY-SA 4.0)",
          url: "https://en.wikipedia.org/wiki/Parasite_(2019_film)",
          topics: ["cinema", "screening"],
          leads: [],
        },
        text: screeningText,
      }),
    }), env);
    assert.equal(synced.status, 200);
    const syncBody = await synced.json();
    assert.ok(syncBody.editionId.startsWith("ed_"));
    assert.equal(syncBody.uploadedBlob, true);
    assert.equal(r2.objects.size, 1, "immutable edition bytes must be stored in R2");

    // Re-syncing identical edition skips re-uploading R2 blob.
    const resynced = await worker.fetch(new Request("https://library.internal/internal/sync/edition", {
      method: "POST",
      headers: { Authorization: "Bearer secret-sync-token", "Content-Type": "application/json" },
      body: JSON.stringify({
        work: {
          ref: "library-screening:wikipedia-56746570",
          source: "library-screening",
          sourceId: "wikipedia-56746570",
          form: "text",
          kind: "screening",
          title: "Parasite (Film Screening)",
          language: "en",
          publishedAt: "2026-12-01T10:00:00Z",
          fetchedAt: "2026-12-06T13:00:00Z",
          license: "CC BY-SA 4.0",
          attribution: "Grounded film screening (CC BY-SA 4.0)",
          url: "https://en.wikipedia.org/wiki/Parasite_(2019_film)",
          topics: ["cinema", "screening"],
          leads: [],
        },
        text: screeningText,
      }),
    }), env);
    assert.equal((await resynced.json()).uploadedBlob, false);

    // Time gate excludes future-dated works.
    const beforeRes = await worker.fetch(new Request("https://library.internal/works?kind=screening&before=2026-11-30T00:00:00Z"), env);
    assert.equal((await beforeRes.json()).works.length, 0);

    const afterRes = await worker.fetch(new Request("https://library.internal/works?kind=screening&before=2026-12-02T00:00:00Z"), env);
    assert.equal((await afterRes.json()).works.length, 1);

    // Bounded passage slicing reads straight from R2.
    const p1Res = await worker.fetch(new Request(`https://library.internal/editions/${syncBody.editionId}/passage`), env);
    const p1 = await p1Res.json();
    assert.ok(p1.text.length > 0 && p1.text.length <= 1500);
    assert.ok(p1.nextByte > 0 && p1.digest.startsWith("sha256:"));

    const p2Res = await worker.fetch(new Request(`https://library.internal/editions/${syncBody.editionId}/passage?from=${p1.nextByte}`), env);
    const p2 = await p2Res.json();
    assert.match(p2.text, /Morse code flickers/);
    assert.equal(p2.nextByte, null);

    // Full text endpoint streams immutable text from R2.
    const fullTextRes = await worker.fetch(new Request(`https://library.internal/editions/${syncBody.editionId}/text`), env);
    assert.equal(fullTextRes.status, 200);
    assert.match(await fullTextRes.text(), /Morse code flickers/);

    // /catalog feeds Admin Dashboard /library directly from D1.
    const catalogRes = await worker.fetch(new Request("https://library.internal/catalog"), env);
    const catalog = await catalogRes.json();
    assert.equal(catalog.contract, "fibre-library-catalog-v0.1");
    assert.equal(catalog.storageKind, "cloudflare-d1-r2");
    assert.equal(catalog.works.length, 1);

    // /shelves returns canonical venue shelf profiles and /works rejects unknown shelves cleanly.
    const shelvesRes = await worker.fetch(new Request("https://library.internal/shelves"), env);
    assert.equal(shelvesRes.status, 200);
    const shelvesBody = await shelvesRes.json();
    assert.ok(Array.isArray(shelvesBody.shelves) && shelvesBody.shelves.some((s) => s.id === "cafe"));
    const badShelfRes = await worker.fetch(new Request("https://library.internal/works?shelf=nonexistent"), env);
    assert.equal(badShelfRes.status, 400);

    // /health confirms service and counts.
    const health = await (await worker.fetch(new Request("https://library.internal/health"), env)).json();
    assert.equal(health.ok, true);
    assert.equal(health.service, "library");
    assert.equal(health.works, 1);
    assert.equal(health.editions, 1);
  } finally {
    d1.db.close();
  }
});
