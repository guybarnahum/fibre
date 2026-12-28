import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { installedWorldStateStorage } from "#services/world-kernel/test/support/world-state-storage-fixture.mjs";
import { openLivedExperienceStore } from "#services/world-kernel/src/lived-experience-store.mjs";
import { libraryCatalogue, MAX_PASSAGE_CHARS, openLibraryStore } from "./library-store.mjs";
import { fillWikipediaFromSeeds } from "./wikipedia.mjs";
import { fillGlobalVoices, fillGlobalVoicesNewsstand, GLOBAL_VOICES_REGIONAL_SLUGS, stripHtmlToPlainText, verifyGlobalVoicesPostLicense } from "./global-voices.mjs";
import { DEFAULT_STACK_EXCHANGE_SITES, fillStackExchange } from "./stack-exchange.mjs";
import { fillWikisourcePlays } from "./wikisource-plays.mjs";
import { fillWikisourceStories, FIXED_WIKISOURCE_STORIES } from "./wikisource-stories.mjs";
import { fillArxivAbstracts } from "./arxiv.mjs";
import { fillPublicDomainReviewEssays } from "./public-domain-review.mjs";
import { FIXED_ART_WORKS } from "./art-seeds.mjs";
import { fillGroundedScreenings } from "./art-screening.mjs";
import { VENUE_SHELF_PROFILES, shelfTopicScore } from "./venue-shelves.mjs";

function tempDir() {
  return mkdtempSync(join(tmpdir(), "fibre-library-test-"));
}

test("Library store enforces D1 STRICT schema, immutable editions, open licences, before time gate, and zero network in libraryCatalogue", async () => {
  const dir = tempDir();
  const path = join(dir, "library.sqlite");
  const originalFetch = globalThis.fetch;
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
      topics: ["Electrical engineering", "Distributed generation", "Control theory", "Grids", "Renewables", "Storage", "Seventh category truncated"],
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

    // Undated work is never excluded by before; future-dated news is excluded until publishedAt <= before.
    store.recordWorkAndEdition({
      ref: "wikipedia:102",
      source: "wikipedia",
      sourceId: "102",
      form: "text",
      kind: "article",
      title: "Geothermal power",
      byline: "Wikipedia contributors",
      language: "en",
      publishedAt: null,
      fetchedAt: "2026-12-05T12:00:00Z",
      license: "CC BY-SA 4.0",
      attribution: 'Wikipedia contributors, "Geothermal power" (CC BY-SA 4.0)',
      url: "https://en.wikipedia.org/wiki/Geothermal_power",
      topics: ["Geothermal energy"],
      leads: [],
    }, "Geothermal power draws heat from the Earth's interior.");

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

    store.resolveStoredLeads();
    store.close();

    // Inject a fetch that throws: libraryCatalogue must perform zero network calls.
    globalThis.fetch = async () => {
      throw new Error("libraryCatalogue must never call the network");
    };

    const cat = libraryCatalogue(path);
    try {
      assert.deepEqual([...cat.kinds].sort(), ["article", "news"], "libraryCatalogue.kinds must list held kinds");
      const dec2 = await cat.listWorks({ language: "en", before: "2026-12-02T00:00:00Z" });
      assert.deepEqual(dec2.map((w) => w.ref).sort(), ["wikipedia:101", "wikipedia:102"], "later-dated work must be excluded while undated work stays visible");

      const micro = dec2.find((w) => w.ref === "wikipedia:101");
      assert.equal(micro.textUrl, null, "modern works expose textUrl: null");
      assert.equal(micro.evidenceRef, "https://en.wikipedia.org/wiki/Microgrid");
      assert.deepEqual(micro.authors, [{ name: "Wikipedia contributors" }]);
      assert.deepEqual(micro.languages, ["en"]);
      assert.equal(micro.subjects.length, 6, "subjects must be bounded to <= 6 source categories");
      assert.deepEqual(micro.leads, [
        { title: "Geothermal power", ref: "wikipedia:102" },
        { title: "Unheld topic", ref: null },
      ], "held lead resolves to work ref; unheld lead stays null");

      const dec5News = await cat.listWorks({ language: "en", before: "2026-12-05T00:00:00Z", kind: "news" });
      assert.deepEqual(dec5News.map((w) => w.ref), ["global-voices:202"]);
      assert.deepEqual(dec5News[0].authors, [{ name: "Hana Tesfaye" }]);

      // Round-trip unchanged through World's recordVenueHoldings -> keepBookText(fetchText) -> readPassage(kept).
      const worldDbPath = join(dir, "world.sqlite");
      const experienceStore = openLivedExperienceStore(installedWorldStateStorage(worldDbPath));
      try {
        const holdings = experienceStore.recordVenueHoldings({
          venueRef: "venue_abrehot_library",
          section: "reference:modern",
          works: dec2,
          at: "2026-12-02T00:00:00Z",
        });
        const heldMicro = holdings.find((h) => `${h.work.source}:${h.work.sourceId}` === "wikipedia:101");
        assert.ok(heldMicro, "modern work must record cleanly via recordVenueHoldings");

        const fetched = await cat.fetchText({ sourceId: heldMicro.work.sourceId, textUrl: heldMicro.work.textUrl });
        assert.equal(fetched.fetchedFrom, `library:${stored.editionId}`);
        assert.ok(fetched.bytes instanceof Uint8Array && fetched.bytes.length > 0);

        const kept = experienceStore.keepBookText({
          workRef: `${heldMicro.work.source}:${heldMicro.work.sourceId}`,
          bytes: fetched.bytes,
          fetchedFrom: fetched.fetchedFrom,
          at: "2026-12-02T00:01:00Z",
        });

        const p1 = await cat.readPassage({
          sourceId: heldMicro.work.sourceId,
          textUrl: heldMicro.work.textUrl,
          fromByte: null,
          maxChars: MAX_PASSAGE_CHARS,
          kept,
        });
        assert.ok(p1.text.length > 0 && p1.text.length <= MAX_PASSAGE_CHARS, "first passage from kept copy must stay <= 1,500 chars");
        assert.ok(Number.isSafeInteger(p1.nextByte) && p1.nextByte > p1.startByte);

        const p2 = await cat.readPassage({
          sourceId: heldMicro.work.sourceId,
          textUrl: heldMicro.work.textUrl,
          fromByte: p1.nextByte,
          maxChars: MAX_PASSAGE_CHARS,
          kept,
        });
        assert.match(p2.text, /Second section about local storage batteries/);
        assert.equal(p2.nextByte, null, "final passage must end with nextByte: null");

        // Also reads cleanly straight from the offline store when kept is null.
        const direct = await cat.readPassage({
          sourceId: heldMicro.work.sourceId,
          textUrl: heldMicro.work.textUrl,
          fromByte: p1.nextByte,
          maxChars: MAX_PASSAGE_CHARS,
          kept: null,
        });
        assert.equal(direct.text, p2.text, "store passage and kept passage must match identically");
      } finally {
        experienceStore.close?.();
      }
    } finally {
      cat.close();
    }
  } finally {
    globalThis.fetch = originalFetch;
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
        rendered: '<figure><img src="https://globalvoices.org/photo.jpg" alt="Studio"/><figcaption>Photo</figcaption></figure><div class="wp-caption"><p class="wp-caption-text">Caption text</p></div><p>Screenshot from Regional Broadcast Livestream 2026 opening. Fair use.</p><p>Studio desk in Addis Ababa. Photo by Global Voices (CC BY 3.0).</p><p>Independent community radio producers across Addis Ababa are launching neighborhood science and craft shows that invite listeners to compare practical solutions in water conservation and local transit rather than posting photos on social media.</p>',
      },
      _embedded: {
        author: [{ name: "Selamawit Bekele" }],
        "wp:term": [[{ name: "English" }, { name: "Feature" }, { name: "WORLD" }, { name: "Ethiopia" }, { name: "Media" }, { name: "Weblog" }]],
      },
    },
    {
      id: 504,
      link: "https://globalvoices.org/2026/12/04/support-gv/",
      date_gmt: "2026-12-04T10:00:00",
      title: { rendered: "Support Global Voices’ December Spotlight: Digital communities" },
      content: {
        rendered: "<p>Please consider supporting our December fundraising campaign so our global volunteer community can continue publishing stories from every region around the world.</p>",
      },
      _embedded: { author: [{ name: "Global Voices" }], "wp:term": [[{ name: "Announcements" }, { name: "Weblog" }]] },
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
  assert.equal(verifyGlobalVoicesPostLicense({
    url: "https://globalvoices.org/2026/12/13/partner/",
    plainText: "This article was originally published on Partner Press and is republished on Global Voices under a content partnership agreement.",
  }).admitted, false, "content partnership agreement republications must fail closed");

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
    assert.equal(res.rejected.length, 3, "partner-restricted, CC BY-NC, and fundraising announcement posts must be rejected");

    const work = store.getWork("global-voices:501");
    assert.equal(work.kind, "news");
    assert.equal(work.license, "CC BY 3.0");
    assert.deepEqual(work.authors, [{ name: "Selamawit Bekele" }]);
    assert.deepEqual(work.subjects, ["Ethiopia", "Media"]);
    const passage = store.readEditionPassage({ workRef: "global-voices:501" });
    assert.ok(
      !passage.text.includes("<img") && !passage.text.includes("Photo by Global Voices") && !passage.text.includes("Fair use") && !passage.text.includes("Caption text"),
      "edition text must strip figures, captions, image credits, and images",
    );
    assert.match(passage.text, /Independent community radio producers.*posting photos on social media/);

    const rejectedLogs = store.db.prepare("SELECT note FROM fetch_log WHERE note LIKE 'rejected:%'").all();
    assert.equal(rejectedLogs.length, 3, "every rejected post must be audited in fetch_log");
  } finally {
    store.close();
  }
});

test("Stack Exchange adapter builds multi-perspective CC BY-SA discussions and rejects unattested licences", async () => {
  const questions = {
    items: [
      {
        question_id: 701,
        title: "Why does Deckard hesitate at the end of Blade Runner?",
        body: "<p>Throughout the film Deckard hunts replicants, yet in the final scene on the rooftop his posture changes completely. What drives that shift?</p>",
        link: "https://scifi.stackexchange.com/questions/701/deckard-blade-runner",
        creation_date: 1700000000,
        answer_count: 2,
        content_license: "CC BY-SA 4.0",
        tags: ["blade-runner", "interpretation"],
        owner: { display_name: "Amina" },
      },
      {
        question_id: 702,
        title: "Question without open licence",
        body: "<p>This synthetic entry lacks a Creative Commons licence and must fail admission cleanly.</p>",
        link: "https://scifi.stackexchange.com/questions/702/no-license",
        creation_date: 1700000000,
        answer_count: 2,
        content_license: "Proprietary",
        tags: ["test"],
        owner: { display_name: "Unknown" },
      },
    ],
  };
  const answers = {
    items: [
      {
        question_id: 701,
        score: 42,
        creation_date: 1700010000,
        content_license: "CC BY-SA 4.0",
        owner: { display_name: "Tomas" },
        body: "<p>Roy Batty spares him precisely when vengeance would be easiest, forcing Deckard to confront his own fragile assumptions about personhood.</p>",
      },
      {
        question_id: 701,
        score: 28,
        creation_date: 1700020000,
        content_license: "CC BY-SA 4.0",
        owner: { display_name: "Leila" },
        body: "<p>A contrasting view: Deckard is exhausted and shaken by doubt about his own memories, so his hesitation is self-preservation as much as empathy.</p>",
      },
    ],
  };

  const fakeFetch = async (url) => {
    const body = url.includes("/answers") ? answers : questions;
    return new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
  };

  const store = openLibraryStore(":memory:");
  try {
    const res = await fillStackExchange({
      store,
      sites: [{ site: "scifi", label: "Science Fiction & Fantasy", theme: "science fiction", count: 3 }],
      maxDiscussions: 5,
      gapMs: 0,
      fetchImpl: fakeFetch,
      now: () => "2026-12-05T15:00:00Z",
    });
    assert.equal(res.admitted.length, 1);
    assert.equal(res.rejected.length, 1);
    const work = store.getWork("stackexchange:scifi-701");
    assert.equal(work.kind, "discussion");
    assert.equal(work.license, "CC BY-SA 4.0");
    assert.equal(work.publishedAt, new Date(1700020000 * 1000).toISOString(), "publishedAt must reflect latest included answer to prevent clock leaks");
    assert.ok(work.subjects.includes("science fiction") && work.subjects.includes("blade runner"));
    const passage = store.readEditionPassage({ workRef: "stackexchange:scifi-701" });
    assert.match(passage.text, /Perspective 1 \(by Tomas\)/);
    assert.match(passage.text, /Perspective 2 \(by Leila\)/);
  } finally {
    store.close();
  }
});

test("Wikisource plays and arXiv adapters admit Public Domain drama and CC0 scientific abstracts", async () => {
  const playText = `SCENE: The kitchen in the now abandoned farmhouse of John Wright.\n\n${"MRS. HALE: I'd hate to have men coming into my kitchen, snooping around and criticising. ".repeat(12)}`;
  const wikiFetch = async () => new Response(JSON.stringify({
    query: {
      pages: [{
        pageid: 901,
        title: "Trifles",
        fullurl: "https://en.wikisource.org/wiki/Trifles",
        extract: playText,
      }],
    },
  }), { status: 200, headers: { "Content-Type": "application/json" } });

  const arxivXml = `<?xml version="1.0" encoding="UTF-8"?>
  <feed xmlns="http://www.w3.org/2005/Atom">
    <entry>
      <id>http://arxiv.org/abs/2612.01234v1</id>
      <published>2026-12-03T18:00:00Z</published>
      <title>Adaptive Microgrid Coordination Under Variable Solar Supply</title>
      <summary>We study decentralized energy sharing across neighborhood microgrids where local households balance storage reserves against sudden weather shifts without central command.</summary>
      <author><name>Dawit Mengistu</name></author>
      <author><name>Sara Alemayehu</name></author>
      <category term="cs.AI" />
      <category term="econ.GN" />
    </entry>
  </feed>`;
  const arxivFetch = async () => new Response(arxivXml, { status: 200, headers: { "Content-Type": "application/atom+xml" } });

  const store = openLibraryStore(":memory:");
  try {
    const plays = await fillWikisourcePlays({
      store,
      plays: [{ page: "Trifles", title: "Trifles", byline: "Susan Glaspell", publishedAt: "1916-01-01T00:00:00Z", topics: ["drama", "ethics"] }],
      maxPlays: 5,
      gapMs: 0,
      fetchImpl: wikiFetch,
      now: () => "2026-12-05T15:00:00Z",
    });
    assert.equal(plays.admitted.length, 1);
    const play = store.getWork("wikisource:901");
    assert.equal(play.kind, "play");
    assert.equal(play.license, "Public Domain");
    assert.equal(play.publishedAt, "1916-01-01T00:00:00Z");

    const abstracts = await fillArxivAbstracts({
      store,
      maxAbstracts: 5,
      fetchImpl: arxivFetch,
      now: () => "2026-12-05T15:00:00Z",
    });
    assert.equal(abstracts.admitted.length, 1);
    const abs = store.getWork("arxiv:2612.01234");
    assert.equal(abs.kind, "abstract");
    assert.equal(abs.license, "CC0 1.0");
    assert.deepEqual(abs.authors, [{ name: "Dawit Mengistu, Sara Alemayehu" }]);
    assert.ok(abs.subjects.includes("artificial intelligence") && abs.subjects.includes("economics"));
  } finally {
    store.close();
  }
});

test("Public Domain Review adapter admits attested CC BY-SA essays stripped of captions and rejects unattested pages", async () => {
  const rss = `<?xml version="1.0" encoding="UTF-8"?>
  <rss version="2.0"><channel>
    <item>
      <title><![CDATA[The Architecture of Echoes &amp; Glass]]></title>
      <link>https://publicdomainreview.org/essay/architecture-of-echoes</link>
      <pubDate>Thu, 20 Nov 2026 10:00:00 GMT</pubDate>
    </item>
    <item>
      <title><![CDATA[Collection entry not an essay]]></title>
      <link>https://publicdomainreview.org/collection/skip-me</link>
      <pubDate>Thu, 20 Nov 2026 10:00:00 GMT</pubDate>
    </item>
    <item>
      <title><![CDATA[Unlicensed Essay Candidate]]></title>
      <link>https://publicdomainreview.org/essay/unlicensed-essay</link>
      <pubDate>Fri, 21 Nov 2026 10:00:00 GMT</pubDate>
    </item>
  </channel></rss>`;

  const goodEssayHtml = `<html><head><title>The Architecture of Echoes</title></head><body>
    <header><p>Site navigation text that must be stripped cleanly from the essay edition.</p></header>
    <main>
      <div>By <a href="/contributor/elena-vargas">Elena Vargas</a></div>
      <figure><img src="/img.jpg"/><figcaption>Fig. 1. Acoustic chamber — Source.</figcaption></figure>
      <p>Photograph of the domed reading room in 1894 — Source (Sailko, CC BY-SA 3.0).</p>
      <p>Acoustic engineers of the late nineteenth century treated rooms not as silent boxes but as instruments whose plaster curves could either clarify a human voice or bury it beneath competing reflections across the hall.</p>
      <p>When civic architects traded heavy timber ceilings for iron and glass domes, musicians and lecturers suddenly had to argue over what a public gathering should sound like, debating whether resonance heightened awe or simply rewarded whoever shouted loudest.</p>
      <p>The Public Domain Review receives a small percentage commission from Bookshop.org purchases.</p>
      <p>The text of this essay is published under a CC BY-SA license, see here for details.</p>
      <p>Enjoyed this piece? We need your help to keep publishing.</p>
      <p>Our latest content, your inbox, every fortnight</p>
      <a href="/tag/architecture">Architecture</a>
      <a href="/tag/sound">Sound</a>
    </main>
    <footer><a href="https://creativecommons.org/licenses/by-sa/4.0/">CC BY-SA 4.0</a></footer>
  </body></html>`;

  const unattestedHtml = `<html><body><main>
    <p>${"This candidate essay page has plenty of text about historical cinema and painted lanterns but omits any Creative Commons licence link anywhere in the HTML. ".repeat(5)}</p>
  </main></body></html>`;

  const fakeFetch = async (url) => {
    if (url.endsWith("/rss.xml")) return new Response(rss, { status: 200, headers: { "Content-Type": "application/xml" } });
    if (url.endsWith("/architecture-of-echoes")) return new Response(goodEssayHtml, { status: 200, headers: { "Content-Type": "text/html" } });
    return new Response(unattestedHtml, { status: 200, headers: { "Content-Type": "text/html" } });
  };

  const store = openLibraryStore(":memory:");
  try {
    const res = await fillPublicDomainReviewEssays({
      store,
      maxEssays: 5,
      gapMs: 0,
      fetchImpl: fakeFetch,
      now: () => "2026-12-06T12:00:00Z",
    });
    assert.equal(res.admitted.length, 1, "only CC BY-SA attested essay may be admitted");
    assert.equal(res.rejected.length, 1, "unattested essay page must be rejected fail-closed");

    const work = store.getWork("public-domain-review:architecture-of-echoes");
    assert.equal(work.kind, "essay");
    assert.equal(work.license, "CC BY-SA 4.0");
    assert.deepEqual(work.authors, [{ name: "Elena Vargas" }]);
    assert.equal(work.publishedAt, "2026-11-20T10:00:00.000Z");
    assert.ok(work.subjects.includes("Architecture") && work.subjects.includes("Sound"));

    const passage = store.readEditionPassage({ workRef: "public-domain-review:architecture-of-echoes" });
    assert.match(passage.text, /Acoustic engineers of the late nineteenth century/);
    assert.match(passage.text, /musicians and lecturers suddenly had to argue/);
    assert.ok(!passage.text.includes("Site navigation text"), "header chrome must be stripped");
    assert.ok(!passage.text.includes("— Source"), "image source captions must be stripped");
    assert.ok(!passage.text.includes("Bookshop.org") && !passage.text.includes("Enjoyed this piece"), "PDR bookshop and donation boilerplate must be stripped");
  } finally {
    store.close();
  }
});

test("Grounded art screening derives CC BY-SA screening editions strictly from held Wikipedia works with provenance and idempotency", async () => {
  assert.ok(FIXED_ART_WORKS.length >= 50 && FIXED_ART_WORKS.length <= 100, "art canon should span 50-100 works");
  const store = openLibraryStore(":memory:");
  try {
    const wikiText = [
      "Parasite is a 2019 South Korean film directed by Bong Joon-ho.",
      "",
      "Plot",
      "The Kim family lives in a cramped semi-basement apartment in Seoul, folding pizza boxes and stealing Wi-Fi from a neighbor above street level. When Ki-woo's friend Min-hyuk asks him to take over tutoring Da-hye, the daughter of the wealthy Park family, Ki-woo enters a sunlit modernist house designed by a famous architect. Step by step, Ki-woo, his sister Ki-jung, his father Ki-taek, and his mother Chung-sook replace the Parks' existing staff without revealing they are related. One rain-soaked night while the Parks are away camping, the dismissed housekeeper Moon-gwang rings the doorbell and reveals a hidden concrete bunker beneath the basement.",
      "",
      "See also",
      "List of South Korean films",
    ].join("\n");

    const wikiStored = store.recordWorkAndEdition({
      ref: "wikipedia:60602424",
      source: "wikipedia",
      sourceId: "60602424",
      form: "text",
      kind: "article",
      title: "Parasite (2019 film)",
      byline: "Wikipedia contributors",
      language: "en",
      publishedAt: "2026-12-01T10:00:00Z",
      fetchedAt: "2026-12-06T12:00:00Z",
      license: "CC BY-SA 4.0",
      attribution: 'Wikipedia contributors, "Parasite (2019 film)" (CC BY-SA 4.0)',
      url: "https://en.wikipedia.org/wiki/Parasite_(2019_film)",
      topics: ["2019 films", "South Korean films"],
      leads: [],
    }, wikiText);

    const calls = [];
    const fakeAdapter = {
      modelId: "gemini-test",
      async invoke(req) {
        calls.push(req);
        assert.ok(!req.input.sourceText.includes("List of South Korean films"), "See also tail must be stripped before grounding");
        return {
          provenance: { modelId: "gemini-test", usage: { inputTokens: 300, outputTokens: 250 } },
          output: {
            settingAndAtmosphere: "Rain hammers the narrow alleys around a damp semi-basement flat in Seoul, where street-level windows look out onto passersby's shoes, before cutting to a quiet glass-and-concrete house perched behind a walled garden.",
            charactersInTension: [
              "Ki-woo wants a foothold out of the basement and walks into the Park house carrying forged credentials.",
              "Moon-gwang returns in the pouring rain, desperate to reach the cellar door before the family comes home.",
            ],
            scenes: [
              "Ki-woo sits across from Mrs. Park in the bright living room, testing how much confidence it takes to pass as an elite tutor while his sister waits outside.",
              "One by one, the Kims quietly displace the Parks' chauffeur and housekeeper, pretending to be strangers whenever their employers enter the room.",
              "During a torrential downpour while the Parks are away, Moon-gwang pushes open a heavy shelf in the basement to reveal a narrow staircase descending into a hidden bunker.",
            ],
            closingMoment: "Water floods the hillside steps back down toward the Kims' neighborhood as the two households collide inside the sunlit lawn above.",
          },
        };
      },
    };

    const first = await fillGroundedScreenings({
      store,
      artWorks: [{ title: "Parasite (2019 film)", medium: "film" }],
      modelAdapter: fakeAdapter,
      now: () => "2026-12-06T13:00:00Z",
    });
    assert.equal(first.admitted.length, 1);
    assert.equal(first.failed.length, 0);
    assert.equal(calls.length, 1);

    const screening = store.getWork("library-screening:wikipedia-60602424");
    assert.equal(screening.kind, "screening");
    assert.equal(screening.title, "Parasite (Film Screening)");
    assert.equal(screening.license, "CC BY-SA 4.0");
    assert.ok(screening.attribution.includes(wikiStored.editionId), "attribution must cite exact source editionId");
    assert.ok(screening.attribution.includes("gemini-test"), "attribution must cite modelId");
    assert.deepEqual(screening.leads, [{ title: "Parasite (2019 film)", ref: "wikipedia:60602424" }]);

    const passage = store.readEditionPassage({ workRef: "library-screening:wikipedia-60602424" });
    assert.match(passage.text, /Parasite \(Film Screening\)/);
    assert.match(passage.text, /People in tension:/);

    // Second run must skip existing screening without calling the model again.
    const second = await fillGroundedScreenings({
      store,
      artWorks: [{ title: "Parasite (2019 film)", medium: "film" }],
      modelAdapter: fakeAdapter,
      now: () => "2026-12-06T13:05:00Z",
    });
    assert.equal(second.admitted.length, 0);
    assert.equal(calls.length, 1, "already-held screenings must be skipped idempotently");
  } finally {
    store.close();
  }
});

test("Wikisource stories adapter admits complete public-domain short fiction with characters & endings", async () => {
  const dir = tempDir();
  const store = openLibraryStore(join(dir, "stories.sqlite"));
  try {
    assert.ok(FIXED_WIKISOURCE_STORIES.length >= 24, "should carry a broad narrative fiction catalogue");
    const longStory = `<div class="wst-header">Header chrome</div><p>${"To Sherlock Holmes she is always the woman. ".repeat(45)}</p>`;
    const fakeFetch = async (url) => {
      if (url.includes("Missing")) {
        return new Response(JSON.stringify({ error: { code: "missingtitle", info: "The page you specified doesn't exist." } }), { status: 200 });
      }
      return new Response(JSON.stringify({
        parse: {
          pageid: 99123,
          title: "The Strand Magazine/Volume 2/Issue 7/A Scandal in Bohemia",
          text: longStory,
        },
      }), { status: 200 });
    };
    const res = await fillWikisourceStories({
      store,
      stories: [
        FIXED_WIKISOURCE_STORIES[0],
        { page: "Missing Story", title: "Missing Story", byline: "Nobody", publishedAt: "1900-01-01T00:00:00Z", topics: ["short story"] },
      ],
      gapMs: 0,
      fetchImpl: fakeFetch,
      now: () => "2026-12-10T18:00:00Z",
    });
    assert.equal(res.admitted.length, 1);
    assert.equal(res.skipped.length, 1);
    const stored = store.getWork("wikisource:99123");
    assert.equal(stored.kind, "story");
    assert.equal(stored.title, "A Scandal in Bohemia");
    assert.equal(stored.license, "Public Domain");
    assert.ok(stored.topics.includes("mystery") && stored.topics.includes("short story"));
  } finally {
    store.close();
  }
});

test("Living Newsstand mixes general & lighter culture Global Voices feeds, everyday Stack Exchange sites, and Venue-Matched Shelves", async () => {
  const dir = tempDir();
  const dbPath = join(dir, "shelves.sqlite");
  const store = openLibraryStore(dbPath);
  try {
    // Everyday lighter culture sites must be part of the default Stack Exchange pool.
    const seSites = new Set(DEFAULT_STACK_EXCHANGE_SITES.map((s) => s.site));
    for (const expected of ["coffee", "cooking", "travel", "sports", "boardgames", "gardening", "bicycles", "outdoors"]) {
      assert.ok(seSites.has(expected), `expected lighter culture site ${expected} in DEFAULT_STACK_EXCHANGE_SITES`);
    }

    const fakeFetch = async (url) => {
      if (url.includes("/wp-json/wp/v2/categories")) {
        return new Response(JSON.stringify([{ id: 42, slug: "arts-culture" }, { id: 77, slug: "food" }]), { status: 200 });
      }
      if (url.includes("categories=42%2C77") || url.includes("categories=42,77")) {
        return new Response(JSON.stringify([{
          id: 702,
          date_gmt: "2026-12-09T10:00:00",
          link: "https://globalvoices.org/2026/12/09/coffee-music/",
          title: { rendered: "How neighborhood coffee roasters revived vinyl jazz nights" },
          content: { rendered: `<p>${"Small roasters and musicians are turning weekday mornings into lively listening rooms across the city. ".repeat(3)}</p>` },
          _embedded: { author: [{ name: "Mekdes" }], "wp:term": [[{ name: "Arts & Culture" }, { name: "Music" }, { name: "Feature" }]] },
        }]), { status: 200 });
      }
      return new Response(JSON.stringify([{
        id: 701,
        date_gmt: "2026-10-01T10:00:00",
        link: "https://globalvoices.org/2026/10/01/older-dispatch/",
        title: { rendered: "Regional transit corridor expands commuter rail" },
        content: { rendered: `<p>${"Engineers completed two new commuter stations connecting eastern suburbs with central districts. ".repeat(3)}</p>` },
        _embedded: { author: [{ name: "Samuel" }], "wp:term": [[{ name: "Governance" }, { name: "English" }]] },
      }]), { status: 200 });
    };

    const newsstand = await fillGlobalVoicesNewsstand({
      store,
      maxGeneral: 5,
      maxCulture: 5,
      gapMs: 0,
      fetchImpl: fakeFetch,
      now: () => "2026-12-10T18:00:00Z",
    });
    assert.equal(newsstand.generalCount, 1);
    assert.equal(newsstand.cultureCount, 1);
    assert.equal(newsstand.admitted.length, 2);

    // Add a short story, a museum essay, and a heavy abstract to verify venue shelf matching.
    store.recordWorkAndEdition({
      ref: "wikisource:55", source: "wikisource", sourceId: "55", form: "text", kind: "story",
      title: "The Open Window", byline: "Saki", language: "en", publishedAt: "1911-11-18T00:00:00Z",
      fetchedAt: "2026-12-10T18:00:00Z", license: "Public Domain", attribution: "Saki (Public Domain)",
      url: "https://en.wikisource.org/wiki/The_Open_Window", topics: ["short story", "humor", "comedy"], leads: [],
    }, "My aunt will be down presently, Mr. Nuttel, said a very self-possessed young lady of fifteen. ".repeat(12));
    store.recordWorkAndEdition({
      ref: "public-domain-review:88", source: "public-domain-review", sourceId: "88", form: "text", kind: "essay",
      title: "Ancient Stone Churches and Painted Ceilings", byline: "Curator", language: "en", publishedAt: "2026-11-10T00:00:00Z",
      fetchedAt: "2026-12-10T18:00:00Z", license: "CC BY-SA 4.0", attribution: "PDR (CC BY-SA 4.0)",
      url: "https://publicdomainreview.org/essay/churches", topics: ["history", "architecture", "art"], leads: [],
    }, "Centuries of carved stone and painted murals reveal how local guilds shaped sacred civic spaces. ".repeat(12));
    store.recordWorkAndEdition({
      ref: "arxiv:2612.0001", source: "arxiv", sourceId: "2612.0001", form: "text", kind: "abstract",
      title: "Tensor Kernel Quantization", byline: "Researcher", language: "en", publishedAt: "2026-12-08T00:00:00Z",
      fetchedAt: "2026-12-10T18:00:00Z", license: "CC0 1.0", attribution: "arXiv (CC0 1.0)",
      url: "https://arxiv.org/abs/2612.0001", topics: ["cs.LG", "artificial intelligence"], leads: [],
    }, "We propose a quantized kernel schedule for matrix multiplication on low-precision accelerators. ".repeat(12));

    // Café shelf excludes heavy science abstracts and elevates coffee/music/humor single-sitting reads.
    const cafe = store.listWorks({ shelf: "cafe", before: "2026-12-10T18:00:00Z" });
    assert.ok(cafe.every((w) => w.kind !== "abstract"), "cafe shelf must exclude dense science abstracts");
    assert.ok(["global-voices:702", "wikisource:55"].includes(cafe[0].ref), "cafe shelf should rank coffee/music/humor first");

    // Museum shelf ranks history/architecture/art essay ahead of unrelated items and excludes news/abstracts.
    const museum = store.listWorks({ shelf: "museum", before: "2026-12-10T18:00:00Z" });
    assert.equal(museum[0].ref, "public-domain-review:88");
    assert.ok(museum.every((w) => w.kind !== "news" && w.kind !== "abstract"));

    // Living newsstand puts fresh Dec 9 dispatch ahead of older Oct 1 dispatch and respects before.
    const news = store.listWorks({ shelf: "newsstand", before: "2026-12-10T18:00:00Z" });
    assert.deepEqual(news.map((w) => w.ref), ["global-voices:702", "global-voices:701"]);
    const newsEarly = store.listWorks({ shelf: "newsstand", before: "2026-11-01T00:00:00Z" });
    assert.deepEqual(newsEarly.map((w) => w.ref), ["global-voices:701"]);

    // Fiction shelf carries stories/plays only.
    const fiction = store.listWorks({ shelf: "fiction", before: "2026-12-10T18:00:00Z" });
    assert.deepEqual(fiction.map((w) => w.ref), ["wikisource:55"]);

    const shelves = store.listShelves({ before: "2026-12-10T18:00:00Z" });
    assert.ok(shelves.some((s) => s.id === "cafe" && s.totalWorks === 4));
    assert.ok(shelves.some((s) => s.id === "newsstand" && s.totalWorks === 2));
  } finally {
    store.close();
  }
});

test("Library store rolls back recordWorkAndEdition atomically if edition insert fails", () => {
  const store = openLibraryStore(":memory:");
  try {
    // Inject a fault trigger on editions INSERT to prove the preceding works INSERT rolls back cleanly.
    store.db.exec(`
      CREATE TRIGGER fail_edition_insert
      BEFORE INSERT ON editions
      BEGIN
        SELECT RAISE(ABORT, 'simulated disk fault on edition');
      END;
    `);
    assert.throws(
      () => store.recordWorkAndEdition({
        ref: "wikisource:atomic-1",
        source: "wikisource",
        sourceId: "atomic-1",
        form: "text",
        kind: "story",
        title: "Atomic Rollback Story",
        byline: "Tester",
        language: "en",
        publishedAt: "2026-12-10T00:00:00Z",
        fetchedAt: "2026-12-10T18:00:00Z",
        license: "Public Domain",
        attribution: "Public Domain",
        url: "https://en.wikisource.org/wiki/Atomic",
        topics: ["test"],
        leads: [],
      }, "A complete story that should never leave an unlinked work row on disk failure."),
      /simulated disk fault on edition/u,
    );
    assert.equal(store.getWork("wikisource:atomic-1"), null, "works row must roll back when edition insert fails");
    assert.equal(store.stats().totalWorks, 0);
  } finally {
    store.close();
  }
});

test("Practical craft & regional global voices shelves, Stack Exchange trade pool, non-Western stories, and regional Global Voices newsstand", async () => {
  // 1. Practical craft & trade Stack Exchange sites must be part of the default pool.
  const seSites = new Set(DEFAULT_STACK_EXCHANGE_SITES.map((s) => s.site));
  for (const expected of ["stats", "economics", "graphicdesign", "linguistics", "pm", "woodworking", "electronics", "diy"]) {
    assert.ok(seSites.has(expected), `expected craft/trade site ${expected} in DEFAULT_STACK_EXCHANGE_SITES`);
  }

  // 2. Wikisource story catalogue spans beyond Western public domain (African, Middle Eastern, South & East Asian).
  assert.ok(FIXED_WIKISOURCE_STORIES.length >= 36, "expected expanded global public-domain story catalogue");
  const allTopics = new Set(FIXED_WIKISOURCE_STORIES.flatMap((s) => s.topics.map((t) => t.toLowerCase())));
  for (const regionTopic of ["africa", "middle east", "india", "japan", "china"]) {
    assert.ok(allTopics.has(regionTopic), `expected non-Western story coverage for topic "${regionTopic}"`);
  }

  // 3. Venue shelf profiles include workshop and regional shelves.
  assert.ok(VENUE_SHELF_PROFILES.workshop, "workshop shelf must be defined");
  assert.ok(VENUE_SHELF_PROFILES.regional, "regional shelf must be defined");

  // 4. Regional Global Voices pass resolves regionalSlugs, deduplicates against general/culture, and rejects restricted posts.
  const store = openLibraryStore(":memory:");
  try {
    const fakeFetch = async (url) => {
      if (url.includes("/wp-json/wp/v2/categories")) {
        const slugParam = new URL(url).searchParams.get("slug") ?? "";
        if (slugParam.includes("ethiopia") || slugParam.includes("sub-saharan-africa")) {
          return new Response(JSON.stringify([{ id: 301, slug: "ethiopia" }, { id: 302, slug: "sub-saharan-africa" }]), { status: 200 });
        }
        return new Response(JSON.stringify([{ id: 42, slug: "arts-culture" }]), { status: 200 });
      }
      if (url.includes("categories=301")) {
        return new Response(JSON.stringify([
          {
            id: 801,
            date_gmt: "2026-12-11T09:00:00",
            link: "https://globalvoices.org/2026/12/11/addis-bookbinders/",
            title: { rendered: "Addis Ababa bookbinders and calligraphers revive Ge'ez craft" },
            content: { rendered: `<p>${"Independent workshops near Piassa and Merkato are training young artisans in sewn bindings and archival paper restoration. ".repeat(3)}</p>` },
            _embedded: { author: [{ name: "Selamawit" }], "wp:term": [[{ name: "Ethiopia" }, { name: "Sub-Saharan Africa" }]] },
          },
          {
            // Duplicate of general dispatch 800 — must deduplicate cleanly.
            id: 800,
            date_gmt: "2026-12-10T09:00:00",
            link: "https://globalvoices.org/2026/12/10/regional-markets/",
            title: { rendered: "East African cooperative markets adopt solar cold storage" },
            content: { rendered: `<p>${"Smallholder cooperatives along the Rift Valley are cutting spoilage with shared microgrid cooling sheds. ".repeat(3)}</p>` },
            _embedded: { author: [{ name: "Dawit" }], "wp:term": [[{ name: "East Africa" }, { name: "Economics" }]] },
          },
          {
            // Partner post with All Rights Reserved notice — must be rejected by open-licence gate.
            id: 802,
            date_gmt: "2026-12-11T10:00:00",
            link: "https://globalvoices.org/2026/12/11/partner-restricted/",
            title: { rendered: "Syndicated business report" },
            content: { rendered: `<p>${"All rights reserved. Republished by permission from a commercial wire partner across the region. ".repeat(3)}</p>` },
            _embedded: { author: [{ name: "Wire Partner" }], "wp:term": [[{ name: "Kenya" }]] },
          },
        ]), { status: 200 });
      }
      if (url.includes("categories=42")) {
        return new Response(JSON.stringify([]), { status: 200 });
      }
      return new Response(JSON.stringify([{
        id: 800,
        date_gmt: "2026-12-10T09:00:00",
        link: "https://globalvoices.org/2026/12/10/regional-markets/",
        title: { rendered: "East African cooperative markets adopt solar cold storage" },
        content: { rendered: `<p>${"Smallholder cooperatives along the Rift Valley are cutting spoilage with shared microgrid cooling sheds. ".repeat(3)}</p>` },
        _embedded: { author: [{ name: "Dawit" }], "wp:term": [[{ name: "East Africa" }, { name: "Economics" }]] },
      }]), { status: 200 });
    };

    assert.ok(GLOBAL_VOICES_REGIONAL_SLUGS.includes("ethiopia"));
    const progressEvents = [];
    const res = await fillGlobalVoicesNewsstand({
      store,
      maxGeneral: 5,
      maxCulture: 5,
      maxRegional: 5,
      gapMs: 0,
      fetchImpl: fakeFetch,
      now: () => "2026-12-12T00:00:00Z",
      onProgress: (ev) => progressEvents.push(ev),
    });
    assert.equal(res.generalCount, 1);
    assert.equal(res.regionalCount, 2, "regional pass admits both open posts before cross-pass deduplication");
    assert.equal(res.admitted.length, 2, "cross-pass deduplication must yield 2 unique admitted works");
    assert.equal(res.rejected.length, 1, "restricted partner post must be rejected");
    assert.ok(progressEvents.some((e) => e.stage === "general") && progressEvents.some((e) => e.stage === "regional"), "newsstand must emit stage progress events");

    // Seed practical craft discussion + science abstract + African fable to test workshop & regional shelf ranking.
    store.recordWorkAndEdition({
      ref: "stackexchange:economics:10", source: "stackexchange", sourceId: "economics:10", form: "text", kind: "discussion",
      title: "How do small cooperatives price seasonal cold-storage contracts?", byline: "Stack Exchange contributors", language: "en",
      publishedAt: "2026-12-09T00:00:00Z", fetchedAt: "2026-12-12T00:00:00Z", license: "CC BY-SA 4.0",
      attribution: "Stack Exchange (CC BY-SA 4.0)", url: "https://economics.stackexchange.com/q/10",
      topics: ["economics", "markets", "bookkeeping", "craft"], leads: [],
    }, "Pricing seasonal storage requires separating fixed capital recovery from variable electricity cost per crate. ".repeat(6));
    store.recordWorkAndEdition({
      ref: "wikisource:fable-1", source: "wikisource", sourceId: "fable-1", form: "text", kind: "story",
      title: "The Lion and the Jackal", byline: "James A. Honey", language: "en",
      publishedAt: "1910-01-01T00:00:00Z", fetchedAt: "2026-12-12T00:00:00Z", license: "Public Domain",
      attribution: "James A. Honey (Public Domain)", url: "https://en.wikisource.org/wiki/South-African_Folk-Tales/The_Lion_and_the_Jackal",
      topics: ["short story", "folktale", "africa", "fable"], leads: [],
    }, "Once the lion and the jackal agreed to hunt together across the dry plain, and the jackal watched carefully. ".repeat(6));
    store.recordWorkAndEdition({
      ref: "arxiv:2612.0099", source: "arxiv", sourceId: "2612.0099", form: "text", kind: "abstract",
      title: "Quantum Spin Lattice Bounds", byline: "Physicist", language: "en",
      publishedAt: "2026-12-08T00:00:00Z", fetchedAt: "2026-12-12T00:00:00Z", license: "CC0 1.0",
      attribution: "arXiv (CC0 1.0)", url: "https://arxiv.org/abs/2612.0099",
      topics: ["quant-ph"], leads: [],
    }, "We prove tighter spectral gap bounds for finite quantum spin lattices on irregular graphs. ".repeat(6));

    // Workshop shelf elevates practical craft/economics discussions and excludes news/stories.
    const workshop = store.listWorks({ shelf: "workshop", before: "2026-12-12T00:00:00Z" });
    assert.equal(workshop[0].ref, "stackexchange:economics:10");
    assert.ok(workshop.every((w) => w.kind !== "news" && w.kind !== "story"), "workshop shelf must exclude news and fiction stories");

    // Regional shelf elevates Ethiopian/African news & folktales and excludes dense science abstracts and discussions.
    const regional = store.listWorks({ shelf: "regional", before: "2026-12-12T00:00:00Z" });
    assert.ok(regional.every((w) => w.kind !== "abstract" && w.kind !== "discussion"), "regional shelf must exclude abstracts and discussions");
    assert.ok(regional.map((w) => w.ref).includes("global-voices:801") && regional.map((w) => w.ref).includes("wikisource:fable-1"));
  } finally {
    store.close();
  }
});

test("Thread-blind Library breadth covers everyday sports, games, textiles, radio, nature, and Ethiopian heritage without duplicate sites", () => {
  const sites = DEFAULT_STACK_EXCHANGE_SITES.map((s) => s.site);
  assert.equal(new Set(sites).size, sites.length, "DEFAULT_STACK_EXCHANGE_SITES must not contain duplicates");
  for (const expected of ["chess", "astronomy", "pets", "fitness", "crafts", "mechanics", "ham", "sound", "biology", "history"]) {
    assert.ok(sites.includes(expected), `expected everyday Stack Exchange community "${expected}"`);
  }
  assert.ok(shelfTopicScore({ title: "Krar and Masenqo Tuning", topics: ["music", "ethiopian"] }, VENUE_SHELF_PROFILES.regional) >= 2);
  assert.ok(shelfTopicScore({ title: "Endgame Strategy in Chess", topics: ["chess", "games"] }, VENUE_SHELF_PROFILES.cafe) >= 2);
  assert.ok(shelfTopicScore({ title: "Hand-Weaving and Amateur Radio Soldering", topics: ["textiles", "radio"] }, VENUE_SHELF_PROFILES.workshop) >= 2);
  assert.ok(shelfTopicScore({ title: "Qene Poetry and Highland Botany", topics: ["poetry", "botany"] }, VENUE_SHELF_PROFILES.museum) >= 2);
});
