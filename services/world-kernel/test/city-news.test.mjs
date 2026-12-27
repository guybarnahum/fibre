import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";

import { openWorldStore } from "../src/persistence.mjs";
import { openAutobiographicalMemoryStore } from "../src/autobiographical-memory-store.mjs";
import { openSemanticStateStore } from "../src/semantic-state-store.mjs";
import { openLivedExperienceStore } from "../src/lived-experience-store.mjs";
import { openLivedNowStore } from "../src/lived-now-store.mjs";
import { openSituatedLifeStore } from "../src/situated-life-store.mjs";
import { happeningsOf } from "../src/happenings.mjs";
import { heardLatelyForTalk, mentionsCityNews, recordSharedCityNewsSpread } from "../src/city-news-spread.mjs";
import { takeLiveSocialTurn } from "../src/lived-social-encounter-cognition.mjs";
import { createWorldDayLived } from "../src/world-day-lived.mjs";
import { createWorldEnvironmentOpportunity } from "../src/world-environment-opportunity.mjs";
import { admitChildhoodPlaces, establishReGenesisStartingSituation } from "../src/childhood-places.mjs";
import { admitChildhoodHouseholdRelations } from "../src/childhood-household-relations.mjs";
import { livedPlanId, livedSituationId } from "../src/lived-now.mjs";
import { retractThreadForPilotReGenesis } from "../src/thread-re-genesis-retraction.mjs";
import { installedWorldStateStorage } from "./support/world-state-storage-fixture.mjs";
import { SYNTHETIC_THREAD_ROSTER } from "../../../tools/test-infra/synthetic-threads.mjs";
import { seedRehearsalCityNews } from "../../../tools/world/world-fast-forward.mjs";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const MINA = JSON.parse(readFileSync(path.join(REPO_ROOT, "fixtures/threads/mina.thread.json"), "utf8"));
const SAMPLE_NEWS = JSON.parse(readFileSync(path.join(REPO_ROOT, "fixtures/city-news/addis-sample-city-news.json"), "utf8"));

function seedThread(worldStore, threadId, name) {
  const thread = structuredClone(MINA);
  thread.threadId = threadId;
  thread.identity = { ...thread.identity, name };
  worldStore.seedThread(thread);
  return worldStore.getThread(threadId);
}

test("world_city_news and thread_heard_news are append-only, enforce civic guardrails, bridge to told_about happenings, and clamp at life epoch", async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "fibre-city-news-"));
  const dbPath = path.join(dir, "world.sqlite");
  const storage = installedWorldStateStorage(dbPath);
  const worldStore = openWorldStore(storage);
  const experience = openLivedExperienceStore(storage);
  const raw = new DatabaseSync(dbPath);

  try {
    const tA = seedThread(worldStore, "thr_news_a", SYNTHETIC_THREAD_ROSTER[0].name);
    const tB = seedThread(worldStore, "thr_news_b", SYNTHETIC_THREAD_ROSTER[1].name);

    // 1. Rehearsal fixture seeds cleanly and idempotently.
    const startedAt = "2026-12-22T00:00:00.000Z";
    assert.equal(seedRehearsalCityNews({ experienceStore: experience, items: SAMPLE_NEWS, startedAt }), 4);
    assert.equal(seedRehearsalCityNews({ experienceStore: experience, items: SAMPLE_NEWS, startedAt }), 0, "idempotent publish");

    // 2. Real-feed labelling and happening validation.
    const realItem = experience.publishCityNews({
      locality: "Addis Ababa",
      publishedAt: "2026-12-22T06:00:00.000Z",
      expiresAt: "2026-12-24T06:00:00.000Z",
      headline: "Regional bus terminal renovations began along the southern ring road",
      summary: "Commuters are using temporary bays while resurfacing runs this week.",
      concerns: ["work_and_craft", "not_a_real_concern"],
      sourceKind: "live_feed",
      sourceRef: "https://example.org/global-voices/bus-terminal",
    });
    assert.equal(realItem.isReal, true, "live_feed items are marked real");
    const activeDay0 = experience.listActiveCityNews("Addis Ababa", { at: "2026-12-22T10:00:00.000Z" });
    assert.equal(activeDay0.length, 3, "day-0 items + live_feed active; day-1 items not yet published");
    assert.equal(activeDay0.find((n) => n.newsId === realItem.newsId)?.isReal, true);
    assert.deepEqual(activeDay0.find((n) => n.newsId === realItem.newsId)?.concerns, ["work_and_craft"]);
    assert.equal(activeDay0.find((n) => n.sourceKind === "world_bulletin")?.isReal, false);

    assert.throws(
      () => experience.publishCityNews({
        locality: "Addis Ababa",
        publishedAt: "2026-12-22T06:00:00.000Z",
        expiresAt: "2026-12-23T06:00:00.000Z",
        headline: "Invented happening word rejected",
        summary: "Summary.",
        sourceKind: "world_bulletin",
        sourceRef: "bulletin:bad",
        subjectName: "someone",
        happened: "made_up_feeling",
      }),
      /other-bearing core happening/u,
    );

    // 3. 14-day anti-repeat history query for N2.
    const recent14d = experience.listRecentCityNews("Addis Ababa", {
      since: "2026-12-08T00:00:00.000Z",
      until: "2026-12-23T12:00:00.000Z",
    });
    assert.equal(recent14d.length, 5);

    // 4. Situated hearing records { what, where, from, when } and bridges person-affected items
    // into thread_happenings via told_about (One Body Path, ADR-0052).
    const stallNews = activeDay0.find((n) => n.headline.includes("Merkato"));
    const fareNews = activeDay0.find((n) => n.headline.includes("minibus"));
    assert.ok(stallNews && fareNews);

    const heard1 = experience.recordHeardCityNews({
      threadId: tA.threadId,
      newsId: stallNews.newsId,
      heardAt: "2026-12-22T09:00:00.000Z",
      what: stallNews.headline,
      where: "Tomoca Coffee (Piassa)",
      from: "overheard at Tomoca Coffee (Piassa)",
      sourceRef: "story_tomoca_1",
      subjectName: stallNews.subjectName,
      happened: stallNews.happened,
    });
    assert.equal(heard1.inserted, true);
    assert.match(heard1.happeningId ?? "", /^heard_/u, "person-affected civic item bridges to thread_happenings");

    // Verify it reaches happeningsOf as channel:"told_about" with readable entity name (no opaque IDs).
    const haps = happeningsOf({
      experienceStore: experience,
      threadId: tA.threadId,
      since: "2026-12-22T00:00:00.000Z",
      until: "2026-12-22T12:00:00.000Z",
    });
    assert.equal(haps.length, 1);
    assert.equal(haps[0].channel, "told_about");
    assert.equal(haps[0].happened, "left_out");
    assert.equal(haps[0].subjectName, "roadside vendors outside merkato");

    // Impersonal civic item injects NO synthetic Body happening.
    const heard2 = experience.recordHeardCityNews({
      threadId: tA.threadId,
      newsId: fareNews.newsId,
      heardAt: "2026-12-22T10:30:00.000Z",
      what: fareNews.headline,
      where: "the minibus to Kirkos",
      from: "the minibus radio",
      sourceRef: "story_minibus_1",
    });
    assert.equal(heard2.inserted, true);
    assert.equal(heard2.happeningId, null, "impersonal fare news injects no artificial happening");

    // Unheard list excludes already-heard items for tA, still returns all for tB.
    assert.equal(experience.listUnheardCityNews(tA.threadId, "Addis Ababa", { at: "2026-12-22T11:00:00.000Z", limit: 6 }).length, 1);
    assert.equal(experience.listUnheardCityNews(tB.threadId, "Addis Ababa", { at: "2026-12-22T11:00:00.000Z", limit: 6 }).length, 3);

    // 5. heardLatelyForTalk returns at most 2 items within 48 h, strictly { what, where, from, when } (no newsId),
    // and reaches buildLiveSocialTurnInput cleanly.
    const heardLately = heardLatelyForTalk({ experienceStore: experience, threadId: tA.threadId, at: "2026-12-22T12:00:00.000Z" });
    assert.equal(heardLately.length, 2);
    assert.deepEqual(Object.keys(heardLately[0]).sort(), ["from", "what", "when", "where"]);
    assert.equal(heardLately[0].from, "the minibus radio");
    assert.equal(heardLately[1].where, "Tomoca Coffee (Piassa)");

    let capturedLiveInput = null;
    await takeLiveSocialTurn({
      thread: tA,
      situation: { establishedAt: "2026-12-22T12:00:00.000Z", activity: "Coffee", outwardActivity: "having coffee", wakefulness: "awake" },
      perspective: {
        developedSelfEvidence: [],
        placeName: "Tomoca Coffee",
        counterparts: [{ threadId: tB.threadId, knownName: null, appearance: "a neighbour" }],
        heardLately,
      },
      story: { storyVersion: "encounter-story-v0.1", beats: [{ actorThreadId: tB.threadId, kind: "utterance", text: "Hello." }] },
      liveEncounter: { heardSoFar: () => [], perceivedWorldEvents: () => [] },
      opportunity: { kind: "opening" },
      modelAdapter: {
        async *streamExpression(req) {
          capturedLiveInput = req.input;
          yield "new ordinary\nSILENT";
        },
      },
    });
    assert.equal(capturedLiveInput.heardLately.length, 2);
    assert.ok(!JSON.stringify(capturedLiveInput.heardLately).includes("cnews_"), "no opaque newsId leaks into live-turn input");

    // Expired (>48 h old) items drop out of heardLately automatically.
    assert.equal(heardLatelyForTalk({ experienceStore: experience, threadId: tA.threadId, at: "2026-12-25T12:00:00.000Z" }).length, 0);

    // 6. Passing civic news on in live talk records a hearing for the listener with the speaker as `from`.
    assert.equal(mentionsCityNews("Did you see they cleared the roadside stalls outside Merkato this morning?", stallNews.headline), true);
    assert.equal(mentionsCityNews("The coffee here is strong today.", stallNews.headline), false);

    const spread = recordSharedCityNewsSpread({
      beats: [{ actorThreadId: tA.threadId, text: "Did you hear they cleared the roadside stalls outside Merkato at dawn?" }],
      participantIds: [tA.threadId, tB.threadId],
      placeName: "Tomoca Coffee (Piassa)",
      at: "2026-12-22T12:15:00.000Z",
      sourceRef: "story_talk_1",
      worldReader: worldStore,
      situatedLifeStore: null,
      experienceStore: experience,
    });
    assert.equal(spread.length, 1);
    assert.equal(spread[0].hearerId, tB.threadId);
    assert.equal(spread[0].from, "someone you spoke with", "undisclosed name stays anonymous per ADR-0029");
    const bHeard = experience.listHeardCityNews(tB.threadId, { at: "2026-12-22T13:00:00.000Z" });
    assert.equal(bHeard.length, 1);
    assert.equal(bHeard[0].from, "someone you spoke with");
    assert.equal(bHeard[0].where, "Tomoca Coffee (Piassa)");

    // 7. Append-only triggers block UPDATE/DELETE on both tables.
    assert.throws(() => raw.prepare("UPDATE world_city_news SET headline='tampered'").run(), /append-only/u);
    assert.throws(() => raw.prepare("DELETE FROM world_city_news").run(), /append-only/u);
    assert.throws(() => raw.prepare("UPDATE thread_heard_news SET what='tampered'").run(), /append-only/u);
    assert.throws(() => raw.prepare("DELETE FROM thread_heard_news").run(), /append-only/u);

    // 8. Re-genesis life-epoch clamping hides pre-epoch hearings without deleting rows.
    const retracted = retractThreadForPilotReGenesis({
      storage,
      threadId: tA.threadId,
      retractedAt: "2026-12-23T00:00:00.000Z",
    });
    assert.equal(retracted.retracted.heardCityNews, 2);
    assert.equal(retracted.remainingCurrent.heardCityNews, 0);
    assert.equal(experience.listHeardCityNews(tA.threadId, { at: "2026-12-23T01:00:00.000Z" }).length, 0);
    assert.equal(raw.prepare("SELECT COUNT(*) AS n FROM thread_heard_news WHERE thread_id=?").get(tA.threadId).n, 2, "rows preserved append-only");
  } finally {
    raw.close();
    experience.close();
    worldStore.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("world-day-lived delivers one unheard civic item at home when a working household member is present, and none when alone", async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "fibre-day-lived-news-"));
  const dbPath = path.join(dir, "world.sqlite");
  const storage = installedWorldStateStorage(dbPath);
  const worldStore = openWorldStore(storage);
  const livedNow = openLivedNowStore(storage);
  const situatedLife = openSituatedLifeStore(storage);
  const experience = openLivedExperienceStore(storage);
  const placeDb = new DatabaseSync(dbPath);

  try {
    const t = seedThread(worldStore, "thr_home_news", SYNTHETIC_THREAD_ROSTER[2].name);
    const seedEvent = worldStore.listEvents(t.threadId)[0].eventId;
    livedNow.admitPublicPlace({
      venueIdentity: "fixture:addis-tomoca",
      displayName: "Tomoca Coffee",
      streetAddress: "Wavel St, Addis Ababa",
      locality: "Addis Ababa",
      country: "Ethiopia",
      countryCode: "ET",
      lat: 9.03,
      long: 38.75,
      timeZone: "Africa/Addis_Ababa",
      evidenceRef: "https://example.org/tomoca",
      affordances: ["Coffee"],
    });
    const admitted = admitChildhoodPlaces({
      database: placeDb,
      situatedLifeStore: situatedLife,
      threadId: t.threadId,
      birthPlace: { city: "Addis Ababa", country: "Ethiopia" },
      household: {
        home: {
          neighbourhoodName: "Kirkos",
          shortLabel: "the family rooms in Kirkos",
          scale: "dwelling",
        },
      },
      episodes: [],
      sourceReferences: [seedEvent],
      recordedAt: "2026-12-22T00:00:00.000Z",
    });
    const home = admitted.home;
    establishReGenesisStartingSituation({
      livedNowStore: livedNow,
      database: placeDb,
      threadId: t.threadId,
      homePlaceRef: home.ref,
      anchorEventId: seedEvent,
      startAt: "2026-12-22T00:00:00.001Z",
      earliestEpochAt: "2026-12-22T00:00:00.000Z",
    });
    admitChildhoodHouseholdRelations({
      situatedLifeStore: situatedLife,
      threadId: t.threadId,
      household: {
        home: { neighbourhoodName: "Kirkos", shortLabel: "the family rooms in Kirkos" },
        members: [
          {
            name: "Selam",
            role: "sister",
            relationKind: "sibling",
            occupation: "shop clerk",
            aliveAtEntry: true,
            livedWithChild: true,
            livesAtHome: true,
            dailySchedule: "works",
          },
        ],
      },
      sourceReferences: [seedEvent],
      recordedAt: "2026-12-22T00:00:00.000Z",
    });

    experience.publishCityNews({
      locality: "Addis Ababa",
      publishedAt: "2026-12-22T06:00:00.000Z",
      expiresAt: "2026-12-24T06:00:00.000Z",
      headline: "Blue-and-white minibus fares crept up five birr on Kirkos lines",
      summary: "Drivers cited fuel and spare parts.",
      concerns: ["money_and_property"],
      sourceKind: "world_bulletin",
      sourceRef: "bulletin:addis:fares",
    });

    livedNow.recordPlan({
      planId: livedPlanId({ subjectThreadId: t.threadId, kind: "personal", authoredAt: "2026-12-22T14:00:00.000Z" }),
      kind: "personal",
      subjectThreadId: t.threadId,
      owner: { partyId: t.threadId, kind: "thread" },
      authoredAt: "2026-12-22T14:00:00.000Z",
      horizonStart: "2026-12-22T15:00:00.000Z",
      horizonEnd: "2026-12-23T03:00:00.000Z",
      sourceReferences: [seedEvent, home.ref],
      cognition: { provider: "fixture", modelId: "city-news-test", providerRequestId: null },
      stops: [
        {
          physicalPlaceRef: home.ref,
          mediatedContext: null,
          startAt: "2026-12-22T15:00:00.000Z",
          endAt: "2026-12-22T18:00:00.000Z",
          activity: "Dinner at home.",
          outwardActivity: "at home",
          wakefulness: "awake",
          purpose: "Evening at home.",
          companionRefs: [],
          travelFromPrevious: null,
        },
        {
          physicalPlaceRef: home.ref,
          mediatedContext: null,
          startAt: "2026-12-22T18:00:00.000Z",
          endAt: "2026-12-23T03:00:00.000Z",
          activity: "Sleeping.",
          outwardActivity: "sleeping",
          wakefulness: "asleep",
          purpose: "Night.",
          companionRefs: [],
          travelFromPrevious: null,
        },
      ],
    });

    // Evening stretch at home (18:00–21:00 Addis = 15:00–18:00 UTC) when Selam is back from work, then sleep at 18:00 UTC.
    const evening = livedNow.enactCurrentSituation({
      threadId: t.threadId,
      situationId: livedSituationId({ threadId: t.threadId, at: "2026-12-22T15:00:00.000Z" }),
      establishedAt: "2026-12-22T15:00:00.000Z",
      observation: {
        phase: "at_place",
        location: { kind: "place", placeRef: home.ref },
        mediatedContext: null,
        activity: "Dinner at home.",
        outwardActivity: "at home",
        wakefulness: "awake",
        reason: "Evening at home.",
        participantRefs: [],
        evidenceRefs: [seedEvent, home.ref],
      },
    });
    const sleep = livedNow.enactCurrentSituation({
      threadId: t.threadId,
      situationId: livedSituationId({ threadId: t.threadId, at: "2026-12-22T18:00:00.000Z" }),
      establishedAt: "2026-12-22T18:00:00.000Z",
      observation: {
        phase: "at_place",
        location: { kind: "place", placeRef: home.ref },
        mediatedContext: null,
        activity: "Sleeping.",
        outwardActivity: "sleeping",
        wakefulness: "asleep",
        reason: "Night.",
        participantRefs: [],
        evidenceRefs: [seedEvent, home.ref],
      },
    });
    experience.enqueueDayLived({ threadId: t.threadId, situationId: sleep.situationId, dueAt: sleep.establishedAt });

    let capturedStoryText = "";
    const dayLived = createWorldDayLived({
      experienceStore: experience,
      livedNowStore: livedNow,
      worldReader: worldStore,
      modelAdapter: {
        async invoke(req) {
          capturedStoryText = JSON.stringify(req.input);
          return {
            output: { experienceText: "A quiet evening at home listening to Selam talk about the minibus fares." },
            provenance: { provider: "stub", modelId: "stub", providerRequestId: "req_1" },
          };
        },
      },
      now: () => "2026-12-22T18:05:00.000Z",
      bodyAt: () => [],
    });

    const run = await dayLived.runOnce();
    assert.equal(run.results[0]?.outcome, "lived");
    assert.ok(capturedStoryText.includes("minibus fares"), "stretch story includes civic item brought home by working household member");
    const heard = experience.listHeardCityNews(t.threadId, { at: "2026-12-22T19:00:00.000Z" });
    assert.equal(heard.length, 1);
    assert.equal(heard[0].from, "Selam (your sister)");
    assert.equal(heard[0].where, "the family rooms in Kirkos");
    assert.ok(evening.situationId);
  } finally {
    placeDb.close();
    experience.close();
    situatedLife.close();
    livedNow.close();
    worldStore.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("world.happening records heard city news strictly from structured heardAroundHere boolean, never prose matching", async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "fibre-city-news-opp-"));
  const storage = installedWorldStateStorage(path.join(dir, "world.sqlite"));
  const worldStore = openWorldStore(storage);
  const livedNow = openLivedNowStore(storage);
  const situatedLife = openSituatedLifeStore(storage);
  const experience = openLivedExperienceStore(storage);
  const memory = openAutobiographicalMemoryStore(storage);
  const semantic = openSemanticStateStore(storage);
  try {
    const t = seedThread(worldStore, "thr_cnews_opp_1", SYNTHETIC_THREAD_ROSTER[3].name);
    const cafe = livedNow.admitPublicPlace({
      venueIdentity: "tomoca-piassa",
      displayName: "Tomoca Coffee (Piassa)",
      streetAddress: "Wavel Street, Piassa",
      locality: "Addis Ababa",
      country: "Ethiopia",
      countryCode: "ET",
      lat: 9.033,
      long: 38.751,
      timeZone: "Africa/Addis_Ababa",
      evidenceRef: "fixture:tomoca",
      affordances: ["coffee", "conversation"],
    });
    experience.publishCityNews({
      locality: "Addis Ababa",
      publishedAt: "2026-12-22T06:00:00.000Z",
      expiresAt: "2026-12-24T06:00:00.000Z",
      headline: "Minibus fares between Piassa and Kirkos rose by five birr this morning",
      summary: "Drivers cite fuel queue delays along the Piassa-Kirkos corridor.",
      concerns: ["money_and_property"],
      sourceKind: "world_bulletin",
      sourceRef: "city_bulletin:2026-12-22:fares",
    });

    const seedEvent = t.provenance.lastEventId;
    const enactAt = (at) => {
      const endAt = new Date(Date.parse(at) + 3 * 3600_000).toISOString();
      const dueAt = new Date(Date.parse(at) + 10 * 60_000).toISOString();
      const planId = livedPlanId({ subjectThreadId: t.threadId, kind: "personal", authoredAt: at });
      livedNow.recordPlan({
        planId,
        kind: "personal",
        subjectThreadId: t.threadId,
        owner: { partyId: t.threadId, kind: "thread" },
        authoredAt: at,
        horizonStart: at,
        horizonEnd: endAt,
        sourceReferences: [seedEvent, cafe.ref],
        cognition: { provider: "fixture", modelId: "city-news-test", providerRequestId: null },
        stops: [{
          startAt: at,
          endAt,
          physicalPlaceRef: cafe.ref,
          mediatedContext: null,
          activity: "Drinking coffee at Tomoca.",
          outwardActivity: "drinking coffee",
          wakefulness: "awake",
          purpose: "Take a break.",
          companionRefs: [],
          travelFromPrevious: null,
        }],
      });
      const sit = livedNow.enactCurrentSituation({
        situationId: livedSituationId({ threadId: t.threadId, at }),
        threadId: t.threadId,
        establishedAt: at,
        observation: {
          phase: "at_place",
          location: { kind: "place", placeRef: cafe.ref },
          mediatedContext: null,
          activity: "Drinking coffee at Tomoca.",
          outwardActivity: "drinking coffee",
          wakefulness: "awake",
          reason: "Take a break.",
          participantRefs: [],
          evidenceRefs: [seedEvent, cafe.ref],
        },
      });
      experience.enqueueEnvironmentalOpportunity({
        threadId: t.threadId,
        situationId: sit.situationId,
        dueAt,
        kind: "stay",
      });
      return dueAt;
    };

    // 1. heardAroundHere: false -> records nothing even if occurrenceText echoes headline words.
    const due1 = enactAt("2026-12-22T09:00:00.000Z", "false");
    const runWith = (heardFlag, occurrenceText, nowAt) => createWorldEnvironmentOpportunity({
      experienceStore: experience,
      livedNowStore: livedNow,
      worldReader: worldStore,
      situatedLifeStore: situatedLife,
      memoryStore: memory,
      semanticStateStore: semantic,
      modelAdapter: {
        async invoke(req) {
          if (req.clientRequestId?.startsWith("world-initial-opportunity_")) {
            return {
              output: {
                likelihood: 1,
                occurrenceText,
                potentialObserverThreadIds: [t.threadId],
                ambience: { texture: "Busy espresso counter.", sound: "lively", crowding: "busy", light: "soft", warmth: "warm" },
                leavesMark: null,
                markLasts: null,
                heardAroundHere: heardFlag,
              },
              provenance: { provider: "stub", modelId: "stub" },
            };
          }
          return {
            output: { outcome: "noticed", experienceText: "I heard chatter by the counter.", passedReason: null },
            provenance: { provider: "stub", modelId: "stub" },
          };
        },
      },
      now: () => nowAt,
    }).runOnce();

    await runWith(false, "Two men argue over minibus fares between Piassa and Kirkos.", due1);
    assert.equal(experience.listHeardCityNews(t.threadId, { at: due1 }).length, 0,
      "heardAroundHere: false must never record city news via prose word-matching");

    // 2. heardAroundHere: true -> records hearing even when occurrenceText paraphrases completely.
    const due2 = enactAt("2026-12-22T12:00:00.000Z", "true");
    await runWith(true, "The radio behind the bar announces a small morning hike on the downtown commuter lines.", due2);
    const heard = experience.listHeardCityNews(t.threadId, { at: due2 });
    assert.equal(heard.length, 1, "heardAroundHere: true records situated hearing without prose matching");
    assert.equal(heard[0].from, "overheard at Tomoca Coffee (Piassa)");
  } finally {
    semantic.close();
    memory.close();
    experience.close();
    situatedLife.close();
    livedNow.close();
    worldStore.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
