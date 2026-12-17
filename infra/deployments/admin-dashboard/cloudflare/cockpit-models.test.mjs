import test from "node:test";
import assert from "node:assert/strict";

import {
  BASELINE_GOAL_SCORECARD,
  bipolarBarGeometry,
  compareScorecards,
  effectiveLeafScore,
  normalizeGoalScorecard,
} from "#apps/admin-dashboard/goal-scorecard-model.mjs";
import {
  normalizeSocietyBundle,
  pairAsymmetry,
  societyFromWorldOverview,
} from "#apps/admin-dashboard/society-model.mjs";
import {
  normalizeRehearsalReport,
  spearmanRho,
} from "#apps/admin-dashboard/rehearsal-lab-model.mjs";
import {
  formatCredits,
  formatUsdFromCredits,
  normalizeEconomyOverview,
} from "#apps/admin-dashboard/economy-model.mjs";
import {
  AMBIENCE_STATES,
  LEARNING_STATES,
  PERSON_STATES,
  ambienceRows,
  decisionMomentRows,
  presentStates,
} from "#apps/admin-dashboard/thread-body-model.mjs";

test("Goal scorecard preserves -1..+1 roll-ups, structural-only flags, and (R) 50% positive cap", () => {
  const baseline = normalizeGoalScorecard(BASELINE_GOAL_SCORECARD);
  assert.equal(baseline.northStar.total, 15);
  assert.equal(baseline.northStar.tested, 12);
  assert.equal(baseline.northStar.atTarget, 0);
  assert.equal(baseline.northStar.minLeafId, "G3.1");

  const g2 = baseline.pillars.find((p) => p.id === "G2");
  assert.equal(g2.structuralOnly, true, "G2 must remain flagged structural-only until behavioral governance is measured");
  assert.equal(g2.behavioralTested, 0);

  // Rehearsal cap halves positive scores but never softens negative evidence.
  assert.equal(effectiveLeafScore(0.80, { rehearsal: true }), 0.40);
  assert.equal(effectiveLeafScore(-0.55, { rehearsal: true }), -0.55);

  const rehearsal = normalizeGoalScorecard({
    rehearsal: true,
    leaves: [{ id: "G5.1", score: 0.90, evidenceKind: "behavioral" }],
  });
  assert.equal(rehearsal.leaves.length, 15, "Partial leaf updates must overlay onto all 15 canonical leaves");
  assert.equal(rehearsal.leaves.find((l) => l.id === "G5.1").score, 0.45);
  assert.equal(rehearsal.leaves.find((l) => l.id === "G2.1").rehearsal, false, "Untouched leaves must not inherit rehearsal flag");
  const diff = compareScorecards(baseline, rehearsal);
  assert.equal(diff.get("G5.1").delta, 0.40);

  const negGeom = bipolarBarGeometry(-0.50, { width: 120, height: 12 });
  assert.equal(negGeom.tone, "neg");
  assert.equal(negGeom.barX, 30);
  assert.equal(negGeom.barWidth, 30);
});

test("Society model builds truthful live Swimlane stays and detects directed pair asymmetry", () => {
  const overview = {
    asOf: "2026-11-30T18:00:00.000Z",
    hours: 24,
    coverage: { situationsTruncated: false },
    places: [{ placeRef: "wpl_abrehot", name: "Abrehot Library", city: "Addis Ababa" }],
    events: [
      { eventRef: "ev_1", source: "world_enacted", kind: "arrival", actorThreadId: "thr_a", placeRef: "wpl_abrehot", occurredAt: "2026-11-30T12:00:00.000Z" },
      { eventRef: "ev_2", source: "world_enacted", kind: "departure", actorThreadId: "thr_a", placeRef: "wpl_abrehot", occurredAt: "2026-11-30T14:00:00.000Z" },
      { eventRef: "ev_3", source: "encounter_story", actorThreadIds: ["thr_a", "thr_b"], placeRef: "wpl_abrehot", occurredAt: "2026-11-30T13:00:00.000Z", summary: "Debated reading" },
    ],
  };
  const live = societyFromWorldOverview({
    worldEvents: overview,
    population: { threads: [{ threadId: "thr_a", displayName: "Abel" }, { threadId: "thr_b", displayName: "Selamawit" }] },
    hours: 24,
  });
  assert.equal(live.lanes.length, 2);
  assert.equal(live.lanes.find((l) => l.threadId === "thr_a").blocks.length, 1);
  assert.equal(live.encounters.length, 1);

  const bundle = normalizeSocietyBundle({
    rehearsal: true,
    lanes: [{ threadId: "thr_a", name: "Abel" }, { threadId: "thr_b", name: "Selamawit" }],
    socialMatrix: {
      cells: {
        thr_a: { thr_b: { warmth: 0.72 } },
        thr_b: { thr_a: { warmth: 0.24 } },
      },
    },
  });
  const asym = pairAsymmetry(bundle.socialMatrix, "thr_a", "thr_b", "warmth");
  assert.equal(asym.ratio, 3);
});

test("Rehearsal Lab model computes Spearman rho and enforces the G5.1 gate", () => {
  assert.equal(spearmanRho([0.99, 0.90, 0.85, 0.30, 0.20], [-8, -6, -5.5, -1, 0.5]), -1);

  const passing = normalizeRehearsalReport({
    id: "ambience-ab-dec3",
    threads: [
      { name: "Selamawit", sensoryDirection: "reduced_motion", sensoryPress: 0.99, control: { busyPublicPct: 40, homePct: 30 }, treatment: { busyPublicPct: 32, homePct: 35 } },
      { name: "Abel", sensoryDirection: "space", sensoryPress: 0.92, control: { busyPublicPct: 38, homePct: 45 }, treatment: { busyPublicPct: 31, homePct: 52 } },
      { name: "Robel", sensoryDirection: "space", sensoryPress: 0.86, control: { busyPublicPct: 35, homePct: 40 }, treatment: { busyPublicPct: 29, homePct: 46 } },
      { name: "Yared", sensoryDirection: "neutral", sensoryPress: 0.22, control: { busyPublicPct: 50, homePct: 20 }, treatment: { busyPublicPct: 51, homePct: 19 } },
      { name: "Mekdes", sensoryDirection: "neutral", sensoryPress: 0.30, control: { busyPublicPct: 45, homePct: 25 }, treatment: { busyPublicPct: 44, homePct: 26 } },
    ],
  });
  assert.equal(passing.verdict, "pass");
  assert.equal(passing.rho, -1);

  const falsified = normalizeRehearsalReport({
    id: "ambience-flat",
    threads: [
      { name: "Selamawit", sensoryDirection: "reduced_motion", sensoryPress: 0.99, control: { busyPublicPct: 40, homePct: 30 }, treatment: { busyPublicPct: 39.5, homePct: 30 } },
      { name: "Abel", sensoryDirection: "space", sensoryPress: 0.92, control: { busyPublicPct: 38, homePct: 75 }, treatment: { busyPublicPct: 37.5, homePct: 76 } },
      { name: "Yared", sensoryDirection: "neutral", sensoryPress: 0.22, control: { busyPublicPct: 50, homePct: 20 }, treatment: { busyPublicPct: 49, homePct: 20 } },
    ],
  });
  assert.equal(falsified.verdict, "falsified");
  assert.equal(falsified.guardrails.homeOk, false);
  assert.equal(falsified.chainAudit, null);
  assert.equal(falsified.chainAuditDelta, null);

  const audited = normalizeRehearsalReport({
    id: "ff-b2a-chain",
    threads: [
      { name: "Selamawit", sensoryDirection: "reduced_motion", sensoryPress: 0.99, control: { busyPublicPct: 40, homePct: 30 }, treatment: { busyPublicPct: 32, homePct: 35 } },
      { name: "Abel", sensoryDirection: "space", sensoryPress: 0.92, control: { busyPublicPct: 38, homePct: 45 }, treatment: { busyPublicPct: 31, homePct: 52 } },
      { name: "Yared", sensoryDirection: "neutral", sensoryPress: 0.22, control: { busyPublicPct: 50, homePct: 20 }, treatment: { busyPublicPct: 51, homePct: 19 } },
    ],
    chainAudit: {
      redCount: 2,
      yellowCount: 1,
      liveTurns: 120,
      glances: 50,
      avgBodyLines: 4.1,
      findings: [{ severity: "RED", classification: "Collapsed", link: "Decisions", message: "held_ground 1/120." }],
      coupling: [{ line: "[any tiredness of talk -> SILENT]", presentN: 30, absentN: 90, quietWithPct: 60, quietWithoutPct: 40, liftPp: 20 }],
    },
    controlChainAudit: { redCount: 5, yellowCount: 2, liveTurns: 110, glances: 45, avgBodyLines: 9.2, findings: [] },
  });
  assert.equal(audited.chainAudit.redCount, 2);
  assert.equal(audited.chainAudit.findings[0].classification, "Collapsed");
  assert.equal(audited.chainAudit.coupling[0].liftPp, 20);
  assert.deepEqual(audited.chainAuditDelta, { redDelta: -3, yellowDelta: -1 });
});

test("Body panel model exposes already-computed learning, ambience, atMoments, and warmth/promise/staleness", () => {
  const keys = PERSON_STATES.map((s) => s.key);
  for (const required of ["warmth", "promise", "staleness"]) {
    assert.ok(keys.includes(required), `PERSON_STATES must include ${required}`);
  }
  const series = [{ at: "2026-11-30T12:00:00.000Z", novelty: 0.4, competence: 0.2, sensoryLoad: 0.65 }];
  assert.deepEqual(presentStates(LEARNING_STATES, series).map((s) => s.key), ["novelty", "competence"]);
  assert.deepEqual(presentStates(AMBIENCE_STATES, series).map((s) => s.key), ["sensoryLoad"]);

  const amb = ambienceRows([{ at: "2026-11-30T12:00:00.000Z", placeName: "Abrehot", crowding: "busy", sound: "quiet" }]);
  assert.equal(amb.length, 1);
  assert.match(amb[0].summary, /crowding: busy/u);

  const decisions = decisionMomentRows(
    [{ at: "2026-11-30T12:00:00.000Z", mood: -0.2, liftFelt: true, people: { thr_b: { warmth: 0.65, hurt: 0.1 } } }],
    [{ threadId: "thr_b", name: "Selamawit" }],
  );
  assert.equal(decisions.length, 1);
  assert.deepEqual(decisions[0].feltFlags, ["lift felt"]);
  assert.match(decisions[0].topPeople[0], /Selamawit/u);
});

import {
  buildRefCatalog,
  describeRef,
  shortHandle,
} from "#apps/admin-dashboard/ref-display.mjs";

test("Human-friendly reference resolver turns opaque hashes into names, short handles, and links", () => {
  assert.equal(shortHandle("wpl_a41bd2fa31ae0a524221cb17c1c4989c9b9bba372e9ea9604c6e2950e757590d"), "wpl_a41bd2…");
  assert.equal(shortHandle("per:plce_567d8b821e5fae752958e06b4df844c6f7ed596fdde89b8fb7ed529b7a8a77ad:1"), "plce_567d8b…");

  const catalog = buildRefCatalog({
    threadId: "thr_kadir",
    threadName: "Abel Girma",
    populationThreads: [{ threadId: "thr_hassan", displayName: "Yared Mesfin" }],
    livedNow: {
      worldPlaces: [{ ref: "wpl_a41bd2fa31ae0a524221cb17c1c4989c9b9bba372e9ea9604c6e2950e757590d", physicalVenue: { displayName: "Abrehot Library" } }],
      placeEpisodes: [{ episodeId: "plce_567d8b821e5fae752958e06b4df844c6f7ed596fdde89b8fb7ed529b7a8a77ad", revision: 1, place: { displayName: "Home" } }],
      recentSituations: [{ situationId: "sit_2d5f862445dd16543ce02f2154c72d1b", activity: "Reading", establishedAt: "2026-12-04T08:00:00.000Z" }],
    },
    memories: [{ memoryId: "mem_97141df38d590a216b3920c461889d2c", rememberedContent: "Talked with Yared about patience" }],
    semanticStates: [{ stateId: "sst_ec583fdf67fb841e80301791b9632d8f", domain: "interest", state: "Careful evidence-checking" }],
    lifeRelations: [{ relationId: "lrel_259655e3785ee334f5e31a33c90f4d1d", relationKind: "friend", relatedParty: { partyId: "thr_hassan" } }],
  });

  const thr = describeRef("thr_hassan", catalog);
  assert.equal(thr.label, "Yared Mesfin");
  assert.equal(thr.href, "/thread/thr_hassan");

  const venue = describeRef("wpl_a41bd2fa31ae0a524221cb17c1c4989c9b9bba372e9ea9604c6e2950e757590d", catalog);
  assert.equal(venue.label, "Abrehot Library");
  assert.equal(venue.href, "/world-events");

  const home = describeRef("per:plce_567d8b821e5fae752958e06b4df844c6f7ed596fdde89b8fb7ed529b7a8a77ad:1", catalog);
  assert.equal(home.label, "Home");

  const mem = describeRef("mem_97141df38d590a216b3920c461889d2c", catalog);
  assert.equal(mem.resolved, true);
  assert.equal(mem.momentKind, "memory");
  assert.match(mem.label, /Yared/u);

  const sst = describeRef("sst_ec583fdf67fb841e80301791b9632d8f", catalog);
  assert.match(sst.label, /interest: Careful/u);

  const lrel = describeRef("lrel_259655e3785ee334f5e31a33c90f4d1d", catalog);
  assert.equal(lrel.label, "Yared Mesfin (friend)");
  assert.equal(lrel.href, "/thread/thr_hassan");

  const unknown = describeRef("ias_7836929141647afdbd13ce396f0d09df5498e4f0450599f430f6e71f7c3b9288", catalog);
  assert.equal(unknown.label, "Assessment ias_783692…");
});

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openLibraryStore } from "#integrations/library/library-store.mjs";
import { buildLibraryCatalogBundle } from "#tools/library/export-library-bundle.mjs";
import {
  filterLibraryWorks,
  normalizeLibraryCatalog,
  summarizeLibraryHealth,
} from "#apps/admin-dashboard/library-model.mjs";

test("Library exporter and /library UI model round-trip multi-kind catalogs, grounded screenings, and licence audits", () => {
  const dir = mkdtempSync(join(tmpdir(), "fibre-library-ui-test-"));
  const dbPath = join(dir, "library.sqlite");
  try {
    const store = openLibraryStore(dbPath);
    const wiki = store.recordWorkAndEdition({
      ref: "wikipedia:56746570",
      source: "wikipedia",
      sourceId: "56746570",
      form: "text",
      kind: "article",
      title: "Parasite (2019 film)",
      byline: "Wikipedia contributors",
      language: "en",
      publishedAt: "2026-12-01T00:00:00Z",
      fetchedAt: "2026-12-06T12:00:00Z",
      license: "CC BY-SA 4.0",
      attribution: 'Wikipedia contributors, "Parasite (2019 film)" (CC BY-SA 4.0)',
      url: "https://en.wikipedia.org/wiki/Parasite_(2019_film)",
      topics: ["2019 films", "South Korean films"],
      leads: [],
    }, "Parasite is a 2019 South Korean thriller film directed by Bong Joon-ho.");
    store.recordWorkAndEdition({
      ref: "library-screening:wikipedia-56746570",
      source: "library-screening",
      sourceId: "wikipedia-56746570",
      form: "text",
      kind: "screening",
      title: "Parasite (Film Screening)",
      byline: "Grounded from Wikipedia (gemini-3.6-flash)",
      language: "en",
      publishedAt: "2026-12-01T00:00:00Z",
      fetchedAt: "2026-12-06T13:00:00Z",
      license: "CC BY-SA 4.0",
      attribution: `Grounded film screening rendered by gemini-3.6-flash from ${wiki.editionId}`,
      url: "https://en.wikipedia.org/wiki/Parasite_(2019_film)",
      topics: ["cinema", "screening"],
      leads: [{ title: "Parasite (2019 film)", ref: "wikipedia:56746570" }],
    }, "Parasite (Film Screening)\n\nRain floods the semi-basement flat in Seoul.");
    store.recordFetchLog({
      at: "2026-12-06T13:01:00Z",
      source: "global-voices",
      url: "https://globalvoices.org/restricted",
      status: 200,
      bytes: 0,
      note: "rejected: partner restriction without open licence",
    });
    store.close();

    const exported = buildLibraryCatalogBundle({ dbPath, name: "Staging Mirror" });
    const catalog = normalizeLibraryCatalog(exported);
    assert.equal(catalog.name, "Staging Mirror");
    assert.equal(catalog.works.length, 2);

    const health = summarizeLibraryHealth(catalog);
    assert.equal(health.totalWorks, 2);
    assert.equal(health.screenings, 1);
    assert.equal(health.openLicencePct, 100);
    assert.equal(health.rejectedFetches, 1);

    const screenings = filterLibraryWorks(catalog, { kind: "screening", query: "Seoul" });
    assert.equal(screenings.length, 1);
    assert.equal(screenings[0].leads[0].ref, "wikipedia:56746570");
    assert.match(screenings[0].previewText, /Rain floods/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("Economy inspector model normalizes live service overview and offline rehearsal JSON exports cleanly", () => {
  assert.equal(formatCredits(12500), "12,500 FCR");
  assert.equal(formatUsdFromCredits(12500), "$125.00");
  assert.equal(formatUsdFromCredits(-350), "-$3.50");

  const empty = normalizeEconomyOverview(null);
  assert.equal(empty.source, "empty");
  assert.equal(empty.banking.balanced, null);

  const live = normalizeEconomyOverview({
    contract: "fibre-admin-economy-overview-v0.1",
    environment: "staging",
    asOf: "2026-12-21T15:00:00.000Z",
    bound: { workMarket: true, banking: true, payments: true },
    workMarket: {
      totals: {
        offers: 4,
        decisions: { accept: 3, counter: 0, clarify: 0, refuse: 1 },
        contracts: 3,
        agreedCredits: 365,
        deliverables: 3,
        verdicts: { accepted: 2, revision_requested: 0, rejected: 1, disputed: 0 },
        settledCredits: 270,
      },
      recentContracts: [{ contractId: "wmc_1", title: "Civic Memo", actorRef: "thread:thr_1", buyerRef: "org:addis", agreedCredits: 120, offerDigest: "sha256:abcd" }],
      recentOutcomes: [],
    },
    banking: {
      trialBalance: { balanced: true, net: 0, postings: 18 },
      escrows: { held: 3, released: 2, refunded: 1 },
      systemBalances: { paymentClearing: -2700, escrow: 0, operatingExpenses: 0, treasury: 0 },
      accounts: [{ accountRef: "thread:thr_1", ownerKind: "thread", currency: "FCR", balance: 270 }],
    },
    payments: {
      ok: true,
      bankDriftCredits: 0,
      processorDriftCredits: 0,
      payments: { creditsMinted: 2700, creditsPaidOut: 0, reversedPayoutCount: 1, disputedIntentCount: 0 },
    },
  });
  assert.equal(live.source, "live");
  assert.equal(live.totals.settledCredits, 270);
  assert.equal(live.totals.decisions.refuse, 1);
  assert.equal(live.banking.balanced, true);
  assert.equal(live.payments.reconciled, true);
  assert.equal(live.payments.reversedPayoutCount, 1);
  assert.equal(live.banking.accounts[0].balance, 270);

  const rehearsal = normalizeEconomyOverview({
    label: "g1-economy-probe",
    diagnostics: {
      economy: {
        offers: 4,
        decisions: { accept: 3, counter: 0, clarify: 0, refuse: 1 },
        contracts: 3,
        deliverables: 3,
        verdicts: { accepted: 2, rejected: 1 },
        settledCredits: 270,
        escrows: { held: 3, released: 2, refunded: 1 },
        ledgerBalanced: true,
        postingCount: 14,
      },
    },
  });
  assert.equal(rehearsal.source, "rehearsal");
  assert.equal(rehearsal.banking.balanced, true);
  assert.equal(rehearsal.totals.contracts, 3);
  assert.equal(rehearsal.totals.settledCredits, 270);
});
