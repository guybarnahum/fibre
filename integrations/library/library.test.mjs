import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { libraryCatalogue, MAX_PASSAGE_CHARS, openLibraryStore } from "./library-store.mjs";
import { fillWikipediaFromSeeds } from "./wikipedia.mjs";
import { fillGlobalVoices, stripHtmlToPlainText, verifyGlobalVoicesPostLicense } from "./global-voices.mjs";

function tempDbPath() {
  const dir = mkdtempSync(join(tmpdir(), "fibre-library-test-"));
  return { dir, path: join(dir, "library.sqlite") };
}

test("Library store enforces D1 STRICT schema, immutable editions, open licences, and byte-bounded passages", async () => {
  const { dir, path } = tempDbPath();
  try {
    const store = openLibraryStore(path);
    const body = `${"Solar microgrids distribute power reliably across districts. ".repeat(35)}\n\nSecond section about local storage batteries and maintenance schedules.`;
    const stored = store.recordWorkAndEdition({
      ref: "wikipedia:101",
      source: "wikipedia",
      sourceId: "101",
      form: "text",
      kind: "article",
      title: "Microgrid",
      byline: "Wikipedia contributors",
      language: "en",
      publishedAt: "2026-12-01T10:00:00Z",
      fetchedAt: "2026-12-05T12:00:00Z",
      license: "CC BY-SA 4.0",
      attribution: 'Wikipedia contributors, "Microgrid" (CC BY-SA 4.0)',
      url: "https://en.wikipedia.org/wiki/Microgrid",
      topics: ["Electrical engineering", "Distributed generation"],
      leads: [{ title: "Geothermal power", ref: null }, { title: "Unheld topic", ref: null }],
    }, body);

    assert.ok(stored.editionId.startsWith("ed_"), "editionId must be content-addressed");

    // Immutability trigger must reject any UPDATE on editions.
    assert.throws(
      () => store.db.prepare("UPDATE editions SET size = 0 WHERE edition_id = ?").run(stored.editionId),
      /editions are immutable/u,
      "editions_no_update trigger must prevent mutating an admitted edition",
    );

    // Open-licence gate must reject non-open works.
    assert.throws(
      () => store.recordWorkAndEdition({
        ref: "press:999",
        source: "press",
        sourceId: "999",
        form: "text",
        kind: "news",
        title: "Paywalled Story",
        language: "en",
        fetchedAt: "2026-12-05T12:00:00Z",
        license: "All Rights Reserved",
        attribution: "Example Corp",
        url: "https://example.com/story",
      }, "Protected text."),
      /open-licence admission rule/u,
      "copyrighted work must fail open-licence admission",
    );

    // Future-dated news item tests the World before: now time gate.
    store.recordWorkAndEdition({
      ref: "global-voices:202",
      source: "global-voices",
      sourceId: "202",
      form: "text",
      kind: "news",
      title: "Addis transit expansion opens new station",
      byline: "Hana Tesfaye",
      language: "en",
      publishedAt: "2026-12-04T09:00:00Z",
      fetchedAt: "2026-12-05T12:00:00Z",
      license: "CC BY 3.0",
      attribution: "Hana Tesfaye, Global Voices (CC BY 3.0)",
      url: "https://globalvoices.org/2026/12/04/addis-transit/",
      topics: ["Ethiopia", "Transport"],
      leads: [],
    }, "Commuters in Addis Ababa welcomed the opening of a new feeder bus transfer hub connecting eastern neighborhoods to the light rail line.");

    store.close();

    // Offline read-only libraryCatalogue enforces before (zero clock leaks) and kind.
    const cat = libraryCatalogue(path);
    try {
      const dec2 = await cat.listWorks({ before: "2026-12-02T00:00:00Z" });
      assert.deepEqual(dec2.map((w) => w.ref), ["wikipedia:101"], "works published after World now must stay hidden");

      const dec5News = await cat.listWorks({ before: "2026-12-05T00:00:00Z", kind: "news" });
      assert.deepEqual(dec5News.map((w) => w.ref), ["global-voices:202"], "news becomes visible once publishedAt <= before");
      assert.equal(dec5News[0].language, "en");

      // Paginate passages by byte offset, bounded at <= 1,500 chars, ending cleanly at nextByte = null.
      const p1 = await cat.readPassage({ editionId: stored.editionId, fromByte: null, maxChars: MAX_PASSAGE_CHARS });
      assert.ok(p1.text.length > 0 && p1.text.length <= MAX_PASSAGE_CHARS, "first passage must stay within 1,500 chars");
      assert.ok(Number.isSafeInteger(p1.nextByte) && p1.nextByte > p1.startByte, "long work must advance byte cursor");
      assert.equal(p1.digest.length, 64, "passage must carry SHA-256 digest");

      const p2 = await cat.readPassage({ editionId: stored.editionId, fromByte: p1.nextByte, maxChars: MAX_PASSAGE_CHARS });
      assert.match(p2.text, /Second section about local storage batteries/);
      assert.equal(p2.nextByte, null, "final passage must terminate with nextByte = null");
    } finally {
      cat.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("Wikipedia adapter fills from fixed Thread-blind seeds with depth-1 link closure and local lead resolution", async () => {
  const pages = new Map([
    ["Microgrid", {
      pageid: 10,
      title: "Microgrid",
      fullurl: "https://en.wikipedia.org/wiki/Microgrid",
      extract: "A microgrid is a localized group of electricity sources and loads that normally operates connected to and synchronous with the traditional wide area synchronous grid.",
      categories: [
        { title: "Category:Electrical power distribution" },
        { title: "Category:Articles with short description" },
        { title: "Category:CS1 maint: archived copy as title" },
      ],
      links: [
        { ns: 0, title: "Geothermal power" },
        { ns: 0, title: "Not fetched article" },
        { ns: 14, title: "Category:Energy" },
      ],
      revisions: [{ timestamp: "2026-11-28T08:00:00Z" }],
    }],
    ["Geothermal power", {
      pageid: 20,
      title: "Geothermal power",
      fullurl: "https://en.wikipedia.org/wiki/Geothermal_power",
      extract: "Geothermal power is electrical power generated from geothermal energy in volcanic rift zones such as the East African Rift.",
      categories: [{ title: "Category:Geothermal power" }],
      links: [{ ns: 0, title: "Microgrid" }],
      revisions: [{ timestamp: "2026-11-29T08:00:00Z" }],
    }],
  ]);

  const fakeFetch = async (url) => {
    const title = new URL(url).searchParams.get("titles");
    const page = pages.get(title);
    const body = JSON.stringify({ query: { pages: [page ?? { missing: true, title }] } });
    return new Response(body, { status: 200, headers: { "Content-Type": "application/json" } });
  };

  const store = openLibraryStore(":memory:");
  try {
    const res = await fillWikipediaFromSeeds({
      store,
      seeds: ["Microgrid"],
      depth: 1,
      maxLinksPerSeed: 1,
      maxArticles: 10,
      gapMs: 0,
      fetchImpl: fakeFetch,
      now: () => "2026-12-05T12:00:00Z",
    });
    assert.equal(res.admitted.length, 2, "seed + depth-1 linked article must both be admitted");
    const micro = store.getWork("wikipedia:10");
    assert.deepEqual(micro.topics, ["Electrical power distribution"], "maintenance categories must be filtered out");
    assert.deepEqual(micro.leads, [
      { title: "Geothermal power", ref: "wikipedia:20" },
      { title: "Not fetched article", ref: null },
    ], "held leads must resolve to work_ref while unheld leads remain null");
    assert.equal(store.stats().fetchLogEntries, 2, "every API fetch must be recorded in fetch_log");
  } finally {
    store.close();
  }
});

test("Global Voices adapter strips images/HTML and rejects partner posts lacking open CC BY terms", async () => {
  const posts = [
    {
      id: 501,
      link: "https://globalvoices.org/2026/12/01/addis-radio-community/",
      date_gmt: "2026-12-01T14:30:00",
      title: { rendered: "Community radio &amp; local storytelling in Addis Ababa" },
      content: {
        rendered: '<figure><img src="https://globalvoices.org/photo.jpg" alt="Studio"/><figcaption>Photo</figcaption></figure><p>Independent community radio producers across Addis Ababa are launching neighborhood science and craft shows that invite listeners to compare practical solutions in water conservation and local transit.</p>',
      },
      _embedded: {
        author: [{ name: "Selamawit Bekele" }],
        "wp:term": [[{ name: "Ethiopia" }, { name: "Media" }]],
      },
    },
    {
      id: 502,
      link: "https://globalvoices.org/2026/12/02/partner-repub/",
      date_gmt: "2026-12-02T10:00:00",
      title: { rendered: "Partner story republished with permission" },
      content: {
        rendered: "<p>This article was originally published on Partner News Daily and is republished here with permission under a content-sharing agreement. All rights reserved by the original publisher.</p><p>Detailed reporting follows on regional infrastructure budgets.</p>",
      },
      _embedded: { author: [{ name: "Partner Desk" }], "wp:term": [[{ name: "Economy" }]] },
    },
    {
      id: 503,
      link: "https://globalvoices.org/2026/12/03/nc-restricted/",
      date_gmt: "2026-12-03T10:00:00",
      title: { rendered: "Non-commercial partner essay" },
      content: {
        rendered: "<p>Shared under CC BY-NC 4.0 from an external partner publication discussing urban transit policy in East Africa and long-term commuter behavior.</p>",
      },
      _embedded: { author: [{ name: "External Writer" }], "wp:term": [[{ name: "Transit" }]] },
    },
  ];

  assert.equal(stripHtmlToPlainText('<figure><img src="x.jpg"/><figcaption>cap</figcaption></figure><p>Hello &amp; world</p>'), "Hello & world");
  assert.equal(verifyGlobalVoicesPostLicense({
    url: "https://globalvoices.org/2026/12/01/ok/",
    plainText: "Original Global Voices reporting.",
  }).admitted, true);

  const fakeFetch = async () => new Response(JSON.stringify(posts), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });

  const store = openLibraryStore(":memory:");
  try {
    const res = await fillGlobalVoices({
      store,
      pages: [1],
      maxPosts: 10,
      gapMs: 0,
      fetchImpl: fakeFetch,
      now: () => "2026-12-05T12:00:00Z",
    });
    assert.equal(res.admitted.length, 1, "only open CC BY 3.0 post may be admitted");
    assert.equal(res.rejected.length, 2, "partner-restricted and CC BY-NC posts must be rejected fail-closed");

    const work = store.getWork("global-voices:501");
    assert.equal(work.kind, "news");
    assert.equal(work.license, "CC BY 3.0");
    assert.deepEqual(work.topics, ["Ethiopia", "Media"]);
    const passage = store.readEditionPassage({ workRef: "global-voices:501" });
    assert.ok(!passage.text.includes("<img") && !passage.text.includes("Photo"), "edition text must strip figures and images");
    assert.match(passage.text, /Independent community radio producers/);

    const rejectedLogs = store.db.prepare("SELECT note FROM fetch_log WHERE note LIKE 'rejected:%'").all();
    assert.equal(rejectedLogs.length, 2, "every rejected post must be audited in fetch_log");
  } finally {
    store.close();
  }
});
