import assert from "node:assert/strict";
import test from "node:test";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";

import { openWorldStore } from "../src/persistence.mjs";
import { openLivedExperienceStore } from "../src/lived-experience-store.mjs";
import { openSituatedLifeStore } from "../src/situated-life-store.mjs";
import { createCityNewsTables } from "../src/city-news-schema.mjs";
import { countryNewsLocality, WORLD_NEWS_LOCALITY } from "../src/lived-experience-city-news-store.mjs";
import { heardLatelyForTalk, recordSharedCityNewsSpread } from "../src/city-news-spread.mjs";
import {
  concernsForNewsTopics,
  ingestWiderWorldWorks,
  regionInfoForCountry,
  selectWiderWorldWorks,
  summarizeArticleText,
  verifyWiderWorldWork,
} from "../src/wider-world-news.mjs";
import { retractThreadForPilotReGenesis } from "../src/thread-re-genesis-retraction.mjs";
import { installedWorldStateStorage } from "./support/world-state-storage-fixture.mjs";
import { openLibraryStore } from "../../../integrations/library/library-store.mjs";
import { loadWiderWorldNewsFromLibrary } from "../../../tools/world/load-wider-world-news.mjs";
import { SYNTHETIC_THREAD_ROSTER } from "../../../tools/test-infra/synthetic-threads.mjs";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const MINA = JSON.parse(readFileSync(path.join(REPO_ROOT, "fixtures/threads/mina.thread.json"), "utf8"));

function seedThread(worldStore, threadId, name) {
  const thread = structuredClone(MINA);
  thread.threadId = threadId;
  thread.identity = { ...thread.identity, name };
  worldStore.seedThread(thread);
  return worldStore.getThread(threadId);
}

test("install-only news migration adds scope and open-licence columns to existing legacy tables without losing rows", () => {
  const db = new DatabaseSync(":memory:");
  try {
    db.exec(`
      CREATE TABLE threads (thread_id TEXT PRIMARY KEY) STRICT;
      INSERT INTO threads(thread_id) VALUES ('thr_legacy');
      CREATE TABLE world_city_news (
        locality TEXT NOT NULL CHECK (length(locality) BETWEEN 1 AND 120),
        published_at TEXT NOT NULL,
        news_id TEXT NOT NULL CHECK (length(news_id) BETWEEN 1 AND 120),
        expires_at TEXT NOT NULL,
        headline TEXT NOT NULL CHECK (length(headline) BETWEEN 1 AND 140),
        summary TEXT NOT NULL CHECK (length(summary) BETWEEN 1 AND 400),
        concerns_json TEXT NOT NULL CHECK (json_valid(concerns_json)),
        source_kind TEXT NOT NULL CHECK (source_kind IN ('world_bulletin','live_feed','operator_notice')),
        source_ref TEXT NOT NULL CHECK (length(source_ref) BETWEEN 1 AND 240),
        is_real INTEGER NOT NULL DEFAULT 0 CHECK (is_real IN (0, 1)),
        subject_name TEXT CHECK (subject_name IS NULL OR length(subject_name) BETWEEN 1 AND 120),
        happened TEXT CHECK (happened IS NULL OR length(happened) BETWEEN 1 AND 60),
        PRIMARY KEY (locality, published_at, news_id)
      ) STRICT, WITHOUT ROWID;
      CREATE TABLE thread_heard_news (
        thread_id TEXT NOT NULL,
        news_id TEXT NOT NULL CHECK (length(news_id) BETWEEN 1 AND 120),
        heard_at TEXT NOT NULL,
        what TEXT NOT NULL CHECK (length(what) BETWEEN 1 AND 240),
        heard_where TEXT NOT NULL CHECK (length(heard_where) BETWEEN 1 AND 180),
        heard_from TEXT NOT NULL CHECK (length(heard_from) BETWEEN 1 AND 180),
        source_ref TEXT NOT NULL CHECK (length(source_ref) BETWEEN 1 AND 180),
        recorded_at TEXT NOT NULL,
        subject_name TEXT CHECK (subject_name IS NULL OR length(subject_name) BETWEEN 1 AND 120),
        happened TEXT CHECK (happened IS NULL OR length(happened) BETWEEN 1 AND 60),
        PRIMARY KEY (thread_id, news_id),
        FOREIGN KEY (thread_id) REFERENCES threads(thread_id)
      ) STRICT, WITHOUT ROWID;
      INSERT INTO world_city_news VALUES (
        'Addis Ababa','2026-12-22T06:00:00.000Z','cnews_legacy_1','2026-12-25T06:00:00.000Z',
        'Minibus fares adjusted','Fares shifted by two birr on the ring road.','["money_and_property"]',
        'world_bulletin','world.city-news:2026-12-22',0,NULL,NULL
      );
      INSERT INTO thread_heard_news VALUES (
        'thr_legacy','cnews_legacy_1','2026-12-22T09:00:00.000Z','Minibus fares adjusted',
        'Tomoca Coffee','overheard at Tomoca','story_1','2026-12-22T09:00:00.000Z',NULL,NULL
      );
    `);

    createCityNewsTables(db);
    // Second call must remain idempotent.
    createCityNewsTables(db);

    const newsRow = db.prepare("SELECT scope, attribution, license, url FROM world_city_news WHERE news_id='cnews_legacy_1'").get();
    assert.equal(newsRow.scope, "city");
    assert.equal(newsRow.attribution, null);
    assert.equal(newsRow.license, null);
    assert.equal(newsRow.url, null);

    const heardRow = db.prepare("SELECT scope, is_real, attribution, license, url FROM thread_heard_news WHERE news_id='cnews_legacy_1'").get();
    assert.equal(heardRow.scope, "city");
    assert.equal(heardRow.is_real, 0);
    assert.equal(heardRow.attribution, null);
  } finally {
    db.close();
  }
});

test("wider-world news fails closed on invented items, partner licences, and missing attribution, and falls back narrowest-to-broadest by region", () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "fibre-wider-world-"));
  const dbPath = path.join(dir, "world.sqlite");
  const storage = installedWorldStateStorage(dbPath);
  const worldStore = openWorldStore(storage);
  const experience = openLivedExperienceStore(storage);
  const situated = openSituatedLifeStore(storage);
  const raw = new DatabaseSync(dbPath);

  try {
    const tA = seedThread(worldStore, "thr_wider_a", SYNTHETIC_THREAD_ROSTER[0].name);
    const tB = seedThread(worldStore, "thr_wider_b", SYNTHETIC_THREAD_ROSTER[1].name);

    assert.equal(regionInfoForCountry("ET")?.country, "Ethiopia");
    assert.ok(regionInfoForCountry("ET")?.regions.includes("Sub-Saharan Africa"));
    assert.deepEqual(concernsForNewsTopics(["Health", "Development", "Music"]), ["others_in_need", "money_and_property"]);

    // 1. Fail-closed store guards: country and world news cannot be invented or unattributed.
    assert.throws(() => experience.publishCityNews({
      locality: countryNewsLocality("ET"),
      scope: "country",
      publishedAt: "2026-12-20T08:00:00.000Z",
      expiresAt: "2026-12-23T08:00:00.000Z",
      headline: "Invented national item",
      summary: "Should never be admitted.",
      sourceKind: "world_bulletin",
      sourceRef: "bulletin:fake",
      license: "CC BY 3.0",
      attribution: "Global Voices",
      url: "https://globalvoices.org/2026/12/20/fake/",
    }), /live_feed/u);

    assert.throws(() => experience.publishCityNews({
      locality: WORLD_NEWS_LOCALITY,
      scope: "world",
      publishedAt: "2026-12-20T08:00:00.000Z",
      expiresAt: "2026-12-23T08:00:00.000Z",
      headline: "Unlicensed world item",
      summary: "Missing open licence.",
      sourceKind: "live_feed",
      sourceRef: "global-voices:999",
      license: "CC BY-NC 4.0",
      attribution: "Partner Press",
      url: "https://globalvoices.org/2026/12/20/nc/",
    }), /admitted open licence/u);

    assert.throws(() => experience.publishCityNews({
      locality: WORLD_NEWS_LOCALITY,
      scope: "world",
      publishedAt: "2026-12-20T08:00:00.000Z",
      expiresAt: "2026-12-23T08:00:00.000Z",
      headline: "Unattributed world item",
      summary: "Missing attribution.",
      sourceKind: "live_feed",
      sourceRef: "global-voices:998",
      license: "CC BY 3.0",
      url: "https://globalvoices.org/2026/12/20/no-attr/",
    }), /attribution/u);

    // 2. Work verification fails closed on partner agreement text and housekeeping.
    assert.equal(verifyWiderWorldWork({
      ref: "global-voices:bad-partner",
      kind: "news",
      title: "Partner republication",
      publishedAt: "2026-12-13T10:00:00.000Z",
      license: "CC BY 3.0",
      attribution: "Partner Author, Global Voices (CC BY 3.0)",
      url: "https://globalvoices.org/2026/12/13/partner/",
      topics: ["Sub-Saharan Africa"],
      text: "This story is republished on Global Voices under a content partnership agreement.",
    }).admitted, false);

    // 3. Narrowest-to-broadest fallback + chronological guard + stale anchor check.
    const works = [
      {
        ref: "global-voices:future",
        kind: "news",
        title: "Future story after world clock",
        publishedAt: "2026-12-25T10:00:00.000Z",
        license: "CC BY 3.0",
        attribution: "Reporter, Global Voices (CC BY 3.0)",
        url: "https://globalvoices.org/2026/12/25/future/",
        topics: ["Ethiopia", "Economy"],
        text: "This story lies in the future relative to the World clock and must never leak into the past.",
      },
      {
        ref: "global-voices:ssa-health",
        kind: "news",
        title: "Regional health financing summit meets in Addis Ababa",
        publishedAt: "2026-12-10T12:00:00.000Z",
        license: "CC BY 3.0",
        attribution: "Amina Diallo, Global Voices (CC BY 3.0)",
        url: "https://globalvoices.org/2026/12/10/regional-health-financing/",
        topics: ["Sub-Saharan Africa", "Health", "Development"],
        text: "Editor's note: read our series below.\n\nAfrican public health ministers and researchers gathered in Addis Ababa to examine domestic health budgets and local vaccine manufacturing across the continent.",
      },
      {
        ref: "global-voices:east-africa-grain",
        kind: "news",
        title: "Cross-border grain corridors shift across East Africa",
        publishedAt: "2026-12-08T09:00:00.000Z",
        license: "CC BY 3.0",
        attribution: "Grace Wanjiku, Global Voices (CC BY 3.0)",
        url: "https://globalvoices.org/2026/12/08/east-africa-grain/",
        topics: ["East Africa", "Food", "Trade"],
        text: "Smallholder cooperatives along East African highway routes are adjusting harvest storage after late seasonal rains altered market timings.",
      },
      {
        ref: "global-voices:world-music",
        kind: "news",
        title: "Community radio archives preserve coastal folk recordings in Asia",
        publishedAt: "2026-12-12T15:00:00.000Z",
        license: "CC BY 3.0",
        attribution: "Linh Tran, Global Voices (CC BY 3.0)",
        url: "https://globalvoices.org/2026/12/12/coastal-folk-recordings/",
        topics: ["Southeast Asia", "Music", "Arts & Culture"],
        text: "Volunteer archivists in coastal fishing towns have digitized hundreds of cassette recordings from local radio broadcasts over the past forty years.",
      },
      {
        ref: "global-voices:partner-skip",
        kind: "news",
        title: "Partner article with partnership clause",
        publishedAt: "2026-12-13T11:00:00.000Z",
        license: "CC BY 3.0",
        attribution: "Wire Desk, Global Voices (CC BY 3.0)",
        url: "https://globalvoices.org/2026/12/13/partner-skip/",
        topics: ["Sub-Saharan Africa"],
        text: "This article is republished on Global Voices under a content partnership agreement with an external outlet.",
      },
    ];

    assert.match(summarizeArticleText(works[1].text, { title: works[1].title }), /^African public health ministers/u);

    // On Dec 22 with strict live lookback (allowStaleAnchor: false), world (7d) is empty,
    // while country (14d) still catches Dec 8 & Dec 10!
    const strictSel = selectWiderWorldWorks({ works, countryCode: "ET", at: "2026-12-22T00:00:00.000Z", allowStaleAnchor: false });
    assert.equal(strictSel.staleAnchored, false);
    assert.equal(strictSel.country.length, 2);
    assert.equal(strictSel.country[0].work.ref, "global-voices:east-africa-grain", "narrower East Africa tier ranks ahead of broader Sub-Saharan Africa");
    assert.equal(strictSel.country[1].work.ref, "global-voices:ssa-health");
    assert.equal(strictSel.world.length, 0, "Dec 12 world item is >7d old on Dec 22 under strict live window");
    assert.equal(strictSel.rejected.length, 2, "future post and partner-agreement post are rejected");

    // With allowStaleAnchor: true (offline frozen-bundle rehearsal), world draws relative to Dec 12 tip.
    const ingested = ingestWiderWorldWorks({
      experienceStore: experience,
      works,
      countryCode: "ET",
      at: "2026-12-22T00:00:00.000Z",
      shelfHours: 72,
      allowStaleAnchor: true,
    });
    assert.equal(ingested.staleAnchored, true);
    assert.equal(ingested.insertedCount, 3);
    assert.equal(ingested.countryPublished.length, 2);
    assert.equal(ingested.worldPublished.length, 1);
    assert.equal(ingested.worldPublished[0].ref, "global-voices:world-music");

    // Re-ingesting the same works is idempotent.
    const repeat = ingestWiderWorldWorks({
      experienceStore: experience,
      works,
      countryCode: "ET",
      at: "2026-12-22T00:00:00.000Z",
      shelfHours: 72,
      allowStaleAnchor: true,
    });
    assert.equal(repeat.insertedCount, 0);

    // Also publish one local Addis city bulletin to verify multi-scope queries.
    experience.publishCityNews({
      locality: "Addis Ababa",
      publishedAt: "2026-12-22T06:00:00.000Z",
      expiresAt: "2026-12-24T06:00:00.000Z",
      headline: "Streetlamps repaired along Churchill Avenue",
      summary: "Crews finished replacing bulbs between Piassa and the station.",
      concerns: ["work_and_craft"],
      sourceKind: "world_bulletin",
      sourceRef: "world.city-news:2026-12-22",
    });

    // Legacy single-locality call still returns only Addis city news.
    const cityOnly = experience.listActiveCityNews("Addis Ababa", { at: "2026-12-22T10:00:00.000Z" });
    assert.equal(cityOnly.length, 1);
    assert.equal(cityOnly[0].scope, "city");

    // Multi-scope call returns city + country:ET + world via PK prefix seeks.
    const allScopes = experience.listActiveCityNews("Addis Ababa", {
      at: "2026-12-22T10:00:00.000Z",
      countryCode: "ET",
      limit: 10,
    });
    assert.equal(allScopes.length, 4);
    assert.deepEqual(allScopes.map((i) => i.scope).sort(), ["city", "country", "country", "world"]);
    const worldItem = allScopes.find((i) => i.scope === "world");
    assert.equal(worldItem.isReal, true);
    assert.equal(worldItem.license, "CC BY 3.0");
    assert.equal(worldItem.attribution, "Linh Tran, Global Voices (CC BY 3.0)");
    assert.equal(worldItem.url, "https://globalvoices.org/2026/12/12/coastal-folk-recordings/");

    // Query plan confirms PK index seek (no full table scan).
    const plan = raw.prepare(`
      EXPLAIN QUERY PLAN
      SELECT * FROM world_city_news
      WHERE locality IN (?,?,?) AND scope IN (?,?,?) AND published_at<=? AND expires_at>?
      ORDER BY published_at DESC, news_id DESC LIMIT 6
    `).all("Addis Ababa", "country:ET", "world", "city", "country", "world", "2026-12-22T10:00:00.000Z", "2026-12-22T10:00:00.000Z")
      .map((r) => r.detail)
      .join(" | ");
    assert.match(plan, /SEARCH world_city_news USING PRIMARY KEY/u, `expected PK seek, got: ${plan}`);

    // 4. Hearing a real regional item preserves scope, real, attribution, and URL in talk & spread.
    const regional = experience.listUnheardCityNews(tA.threadId, null, {
      at: "2026-12-22T10:00:00.000Z",
      countryCode: "ET",
      scopes: ["country"],
      limit: 2,
    })[0];
    assert.ok(regional && regional.scope === "country" && regional.isReal === true);

    experience.recordHeardCityNews({
      threadId: tA.threadId,
      newsId: regional.newsId,
      heardAt: "2026-12-22T11:00:00.000Z",
      what: regional.headline,
      where: "at home by the radio",
      from: "on the morning radio",
      sourceRef: "story_radio_1",
      scope: regional.scope,
      isReal: regional.isReal,
      attribution: regional.attribution,
      license: regional.license,
      url: regional.url,
    });

    const heardA = heardLatelyForTalk({ experienceStore: experience, threadId: tA.threadId, at: "2026-12-22T12:00:00.000Z" });
    assert.equal(heardA.length, 1);
    assert.equal(heardA[0].scope, "country");
    assert.equal(heardA[0].real, true);
    assert.equal(heardA[0].attribution, regional.attribution);
    assert.equal(heardA[0].url, regional.url);

    // Passing it on to tB in live talk preserves real attribution & URL.
    const spread = recordSharedCityNewsSpread({
      beats: [{ actorThreadId: tA.threadId, text: `I heard on the radio about ${regional.headline.toLowerCase()}.` }],
      participantIds: [tA.threadId, tB.threadId],
      placeName: "Tomoca Coffee",
      at: "2026-12-22T13:00:00.000Z",
      sourceRef: "enc_spread_wider_1",
      worldReader: worldStore,
      situatedLifeStore: situated,
      experienceStore: experience,
    });
    assert.equal(spread.length, 1);
    const heardB = heardLatelyForTalk({ experienceStore: experience, threadId: tB.threadId, at: "2026-12-22T14:00:00.000Z" });
    assert.equal(heardB.length, 1);
    assert.equal(heardB[0].scope, "country");
    assert.equal(heardB[0].real, true);
    assert.equal(heardB[0].attribution, regional.attribution);
    assert.equal(heardB[0].url, regional.url);

    // Re-genesis epoch clamps pre-epoch wider-world hearings append-only.
    retractThreadForPilotReGenesis({
      storage,
      threadId: tA.threadId,
      retractedAt: "2026-12-23T00:00:00.000Z",
    });
    assert.equal(heardLatelyForTalk({ experienceStore: experience, threadId: tA.threadId, at: "2026-12-23T01:00:00.000Z" }).length, 0);
  } finally {
    raw.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("offline Library loader reads Global Voices CC BY 3.0 works into world_city_news and rejects partner items", () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "fibre-wider-lib-"));
  const worldDbPath = path.join(dir, "world.sqlite");
  const libDbPath = path.join(dir, "library.sqlite");
  const storage = installedWorldStateStorage(worldDbPath);
  const experience = openLivedExperienceStore(storage);
  const lib = openLibraryStore(libDbPath);

  try {
    lib.recordWorkAndEdition({
      ref: "global-voices:7001",
      source: "global-voices",
      sourceId: "7001",
      form: "text",
      kind: "news",
      title: "Addis Ababa hosts continental health budget talks",
      byline: "Selamawit Bekele",
      language: "en",
      publishedAt: "2026-12-10T10:00:00.000Z",
      fetchedAt: "2026-12-11T00:00:00.000Z",
      license: "CC BY 3.0",
      attribution: "Selamawit Bekele, Global Voices (CC BY 3.0)",
      url: "https://globalvoices.org/2026/12/10/addis-health-talks/",
      topics: ["Sub-Saharan Africa", "Health", "Development"],
      leads: [],
    }, "Delegates from twenty African ministries met in Addis Ababa to review clinic budgets and medicine supply chains for rural districts.");

    lib.recordWorkAndEdition({
      ref: "global-voices:7002",
      source: "global-voices",
      sourceId: "7002",
      form: "text",
      kind: "news",
      title: "Partner dispatch under partnership terms",
      byline: "External Partner",
      language: "en",
      publishedAt: "2026-12-12T10:00:00.000Z",
      fetchedAt: "2026-12-13T00:00:00.000Z",
      license: "CC BY 3.0",
      attribution: "External Partner, Global Voices (CC BY 3.0)",
      url: "https://globalvoices.org/2026/12/12/partner-dispatch/",
      topics: ["Sub-Saharan Africa"],
      leads: [],
    }, "This article is republished on Global Voices under a content partnership agreement and cannot be treated as open CC BY.");

    lib.recordWorkAndEdition({
      ref: "global-voices:7003",
      source: "global-voices",
      sourceId: "7003",
      form: "text",
      kind: "news",
      title: "Community kitchens expand neighborhood composting in Lisbon",
      byline: "Maria Costa",
      language: "en",
      publishedAt: "2026-12-11T10:00:00.000Z",
      fetchedAt: "2026-12-12T00:00:00.000Z",
      license: "CC BY 3.0",
      attribution: "Maria Costa, Global Voices (CC BY 3.0)",
      url: "https://globalvoices.org/2026/12/11/lisbon-composting/",
      topics: ["Western Europe", "Environment", "Food"],
      leads: [],
    }, "Neighborhood markets and school cafeterias across Lisbon are pairing up to turn daily food scraps into soil for courtyard gardens.");

    const first = loadWiderWorldNewsFromLibrary({
      experienceStore: experience,
      libraryPath: libDbPath,
      countryCodes: ["ET"],
      at: "2026-12-22T00:00:00.000Z",
      shelfHours: 72,
      allowStaleAnchor: true,
    });
    assert.equal(first.worksScanned, 3);
    assert.equal(first.insertedCount, 2);
    assert.equal(first.countryPublished.length, 1);
    assert.equal(first.countryPublished[0].ref, "global-voices:7001");
    assert.equal(first.worldPublished.length, 1);
    assert.equal(first.worldPublished[0].ref, "global-voices:7003");
    assert.equal(first.rejected.length, 1);
    assert.equal(first.rejected[0].ref, "global-voices:7002");

    // Idempotent second run writes 0 new rows.
    const second = loadWiderWorldNewsFromLibrary({
      experienceStore: experience,
      libraryPath: libDbPath,
      countryCodes: ["ET"],
      at: "2026-12-22T00:00:00.000Z",
      shelfHours: 72,
      allowStaleAnchor: true,
    });
    assert.equal(second.insertedCount, 0);

    // Optional live-bundle check against the local .fibre/library/library.sqlite when present.
    const localLib = path.join(REPO_ROOT, ".fibre/library/library.sqlite");
    if (existsSync(localLib)) {
      const smokeDb = path.join(dir, "smoke-world.sqlite");
      const smokeExp = openLivedExperienceStore(installedWorldStateStorage(smokeDb));
      const realLoad = loadWiderWorldNewsFromLibrary({
        experienceStore: smokeExp,
        libraryPath: localLib,
        countryCodes: ["ET"],
        at: "2026-12-22T00:00:00.000Z",
        shelfHours: 72,
        allowStaleAnchor: true,
      });
      assert.ok(realLoad.countryPublished.length >= 1, "local Global Voices bundle should yield >= 1 regional item for ET");
      assert.ok(realLoad.worldPublished.length >= 1, "local Global Voices bundle should yield >= 1 world item");
      const active = smokeExp.listActiveCityNews(null, {
        at: "2026-12-22T12:00:00.000Z",
        countryCode: "ET",
        scopes: ["country", "world"],
      });
      assert.ok(active.every((item) => item.isReal && item.license === "CC BY 3.0" && item.attribution && item.url?.startsWith("https://")));
    }
  } finally {
    lib.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
