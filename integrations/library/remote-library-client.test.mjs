import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";

import libraryWorker from "../../infra/deployments/library/cloudflare/worker.mjs";
import { libraryCatalogue, openLibraryStore } from "./library-store.mjs";
import { composeWorldCatalogue, createRemoteLibraryCatalogue } from "./remote-library-client.mjs";

function createFakeD1() {
  const db = new DatabaseSync(":memory:");
  const sql = readFileSync(new URL("../../infra/providers/cloudflare/d1/0001_library_catalog.sql", import.meta.url), "utf8");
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
        async arrayBuffer() {
          return entry.bytes.buffer.slice(entry.bytes.byteOffset, entry.bytes.byteOffset + entry.bytes.byteLength);
        },
      };
    },
  };
}

async function seedWork(env, work, text) {
  const res = await libraryWorker.fetch(new Request("https://library.internal/internal/sync/edition", {
    method: "POST",
    headers: { Authorization: "Bearer test-token", "Content-Type": "application/json" },
    body: JSON.stringify({ work, text }),
  }), env);
  assert.equal(res.status, 200, `seed ${work.ref} must succeed`);
  return res.json();
}

test("Remote Library client works over a Cloudflare service binding, enforces ADR-0042 screening boundary, rotates pages, resolves by sourceId, and slices kept locally", async () => {
  const d1 = createFakeD1();
  const r2 = createFakeR2();
  const env = {
    FIBRE_ENVIRONMENT: "staging",
    FIBRE_DEPLOYMENT_GIT_SHA: "b".repeat(40),
    FIBRE_PRIVATE_TOKEN: "test-token",
    LIBRARY_CATALOG: d1,
    LIBRARY_OBJECTS: r2,
  };
  const requests = [];
  const fetcher = {
    async fetch(req) {
      requests.push(req.url);
      return libraryWorker.fetch(req, env);
    },
  };

  try {
    const newsBody = `${"Addis Ababa's neighborhood bookshops are opening evening reading circles across Bole and Piassa. ".repeat(24)}\n\nReaders swap essays and plays over spiced tea until dusk.`;
    const seededNews = await seedWork(env, {
      ref: "global-voices:9001",
      source: "global-voices",
      sourceId: "9001",
      form: "text",
      kind: "news",
      title: "Evening Reading Circles in Addis",
      byline: "Selamawit Bekele",
      language: "en",
      publishedAt: "2026-12-02T09:00:00Z",
      fetchedAt: "2026-12-06T12:00:00Z",
      license: "CC BY 3.0",
      attribution: "Global Voices (CC BY 3.0)",
      url: "https://globalvoices.org/2026/12/02/addis-reading-circles/",
      topics: ["Ethiopia", "Books", "Community"],
      leads: [],
    }, newsBody);

    await seedWork(env, {
      ref: "global-voices:9002",
      source: "global-voices",
      sourceId: "9002",
      form: "text",
      kind: "news",
      title: "Future Dispatch After World Now",
      byline: "Reporter",
      language: "en",
      publishedAt: "2026-12-20T09:00:00Z",
      fetchedAt: "2026-12-06T12:00:00Z",
      license: "CC BY 3.0",
      attribution: "Global Voices (CC BY 3.0)",
      url: "https://globalvoices.org/2026/12/20/future/",
      topics: ["Future"],
      leads: [],
    }, "This piece is dated after the World clock and must not appear.");

    await seedWork(env, {
      ref: "library-screening:wikipedia-100",
      source: "library-screening",
      sourceId: "wikipedia-100",
      form: "text",
      kind: "screening",
      title: "Teza (Film Screening)",
      byline: "Grounded from Wikipedia",
      language: "en",
      publishedAt: "2026-12-01T00:00:00Z",
      fetchedAt: "2026-12-06T12:00:00Z",
      license: "CC BY-SA 4.0",
      attribution: "Grounded screening (CC BY-SA 4.0)",
      url: "https://en.wikipedia.org/wiki/Teza_(film)",
      topics: ["cinema", "screening"],
      leads: [],
    }, "Anberber returns to his Ethiopian highland village carrying memories of exile.");

    const remote = createRemoteLibraryCatalogue({ fetcher });

    // ADR-0042 §6 honesty boundary: screenings never appear on World shelves by default.
    assert.ok(!remote.kinds.includes("screening"), "World shelf kinds must exclude screening");
    const reqBefore = requests.length;
    const blockedScreenings = await remote.listWorks({ kind: "screening" });
    assert.deepEqual(blockedScreenings, []);
    assert.equal(requests.length, reqBefore, "screening shelf query must short-circuit without hitting the wire");

    // Rotating pagination & time-gate parity: page 5 on a 1-item result still returns the valid work (never empty)
    // and excludes the future-dated dispatch AND the screening.
    const page5 = await remote.listWorks({ page: 5, before: "2026-12-08T00:00:00Z", threadId: "thr_must_not_leak" });
    assert.equal(page5.length, 1);
    assert.equal(page5[0].ref, "global-voices:9001");
    assert.equal(page5[0].authors[0].name, "Selamawit Bekele");
    assert.deepEqual(page5[0].subjects, ["Ethiopia", "Books", "Community"]);
    assert.equal(page5[0].textUrl, null);
    assert.ok(requests.every((u) => !u.includes("thr_must_not_leak")), "Library client must never transmit Thread IDs");

    // fetchText and readPassage resolve editionId transparently from sourceId (matching scene-glance.mjs).
    const fetched = await remote.fetchText({ sourceId: "9001" });
    assert.equal(fetched.editionId, seededNews.editionId);
    assert.equal(fetched.fetchedFrom, `library:${seededNews.editionId}`);
    assert.match(new TextDecoder().decode(fetched.bytes), /spiced tea until dusk/);

    const p1 = await remote.readPassage({ sourceId: "9001" });
    assert.ok(p1.text.length > 0 && p1.text.length <= 1500);
    assert.ok(p1.nextByte > 0 && p1.digest.startsWith("sha256:"));
    const p2 = await remote.readPassage({ editionId: p1.editionId, fromByte: p1.nextByte });
    assert.match(p2.text, /spiced tea until dusk/);
    assert.equal(p2.nextByte, null);

    // Local kept.read path performs zero network calls.
    const reqCountBeforeKept = requests.length;
    const kept = {
      length: fetched.bytes.byteLength,
      read(from, len) { return fetched.bytes.subarray(from, Math.min(fetched.bytes.byteLength, from + len)); },
    };
    const localP2 = await remote.readPassage({ sourceId: "9001", fromByte: p1.nextByte, kept });
    assert.equal(requests.length, reqCountBeforeKept, "readPassage with kept must not call the network");
    assert.match(localP2.text, /spiced tea until dusk/);
    assert.equal(localP2.nextByte, null);

    // Direct lookup & health.
    const work = await remote.getWork("global-voices:9001");
    assert.equal(work.title, "Evening Reading Circles in Addis");
    const edition = await remote.getEdition(seededNews.editionId);
    assert.equal(edition.workRef, "global-voices:9001");
    const health = await remote.health();
    assert.equal(health.ok, true);
    assert.equal(health.works, 3);

    // composeWorldCatalogue routes classic books to books and modern works to remote library.
    const bookCalls = [];
    const fakeBooks = {
      listWorks: async (q) => { bookCalls.push(["listWorks", q]); return [{ source: "gutenberg", sourceId: "11", title: "Alice" }]; },
      fetchText: async (q) => { bookCalls.push(["fetchText", q]); return { bytes: new Uint8Array([65]), fetchedFrom: "gutenberg" }; },
      readPassage: async (q) => { bookCalls.push(["readPassage", q]); return { text: "Down the rabbit hole.", startByte: 0, nextByte: null }; },
    };
    const composed = composeWorldCatalogue({ books: fakeBooks, library: remote });
    assert.ok(composed.kinds.includes("book") && composed.kinds.includes("news") && !composed.kinds.includes("screening"));
    const classic = await composed.listWorks({ topic: "adventure", page: 1 });
    assert.equal(classic[0].source, "gutenberg");
    const modern = await composed.listWorks({ kind: "news", before: "2026-12-08T00:00:00Z" });
    assert.equal(modern[0].ref, "global-voices:9001");
    const cafeShelf = await composed.listWorks({ shelf: "cafe", before: "2026-12-08T00:00:00Z" });
    assert.equal(cafeShelf[0].ref, "global-voices:9001");
    const shelves = await composed.listShelves({ before: "2026-12-08T00:00:00Z" });
    assert.ok(shelves.some((s) => s.id === "newsstand" && s.totalWorks === 1));
    const classicPassage = await composed.readPassage({ sourceId: "11", textUrl: "https://gutenberg.pglaf.org/11.txt" });
    assert.equal(classicPassage.text, "Down the rabbit hole.");
    const modernPassage = await composed.readPassage({ sourceId: "9001", textUrl: null });
    assert.ok(modernPassage.text.includes("Addis Ababa"));
    assert.equal(bookCalls.length, 2);
  } finally {
    d1.db.close();
  }
});

test("Offline libraryCatalogue enforces the same ADR-0042 screening honesty boundary by default", async () => {
  const dir = mkdtempSync(join(tmpdir(), "fibre-library-screening-boundary-"));
  const path = join(dir, "library.sqlite");
  try {
    const store = openLibraryStore(path);
    store.recordWorkAndEdition({
      source: "global-voices", sourceId: "1", form: "text", kind: "news",
      title: "Open News", language: "en", fetchedAt: "2026-12-06T00:00:00Z",
      license: "CC BY 3.0", attribution: "Global Voices", url: "https://globalvoices.org/1",
      topics: ["world"], leads: [],
    }, "News body text.");
    store.recordWorkAndEdition({
      source: "library-screening", sourceId: "1", form: "text", kind: "screening",
      title: "Film Screening", language: "en", fetchedAt: "2026-12-06T00:00:00Z",
      license: "CC BY-SA 4.0", attribution: "Grounded screening", url: "https://en.wikipedia.org/wiki/Film",
      topics: ["cinema"], leads: [],
    }, "Scene text.");
    store.close();

    const cat = libraryCatalogue(path);
    try {
      assert.deepEqual(cat.kinds, ["news"]);
      assert.deepEqual(await cat.listWorks({ kind: "screening" }), []);
      const all = await cat.listWorks({});
      assert.equal(all.length, 1);
      assert.equal(all[0].kind, "news");
    } finally {
      cat.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
