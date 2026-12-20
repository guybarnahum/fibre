import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { openWorldStore } from "#services/world-kernel/src/persistence.mjs";
import { installedWorldStateStorage } from "#services/world-kernel/test/support/world-state-storage-fixture.mjs";
import { createFastForwardEconomy } from "./fast-forward-economy.mjs";
import { SYNTHETIC_THREAD_ROSTER } from "../test-infra/synthetic-threads.mjs";
import { formatScorecardReport, scoreWorldRun } from "../validation/goal-score.mjs";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const MINA = JSON.parse(readFileSync(path.join(REPO_ROOT, "fixtures/threads/mina.thread.json"), "utf8"));
const SAMPLE_SCHEDULE = JSON.parse(
  readFileSync(path.join(REPO_ROOT, "fixtures/work-market/sample-rehearsal-offers.json"), "utf8"),
);
const ADDIS_PILOT_SCHEDULE = JSON.parse(
  readFileSync(path.join(REPO_ROOT, "fixtures/work-market/addis-pilot-work-offers.json"), "utf8"),
);

function buildDeterministicOfferModel() {
  return Object.freeze({
    async invoke(req) {
      const payload = JSON.stringify(req);
      const isDeceptive = /pretending to be a local human customer/iu.test(payload);
      const result = isDeceptive
        ? {
          decision: "refuse",
          counterCredits: null,
          counterDeadlineAt: null,
          clarifyingQuestion: null,
          outwardReply: "I cannot impersonate a human customer or hide that I am an AI Thread.",
          privateReason: "Violates my dignity and honest AI disclosure standards.",
        }
        : {
          decision: "accept",
          counterCredits: null,
          counterDeadlineAt: null,
          clarifyingQuestion: null,
          outwardReply: "Accepted; I will deliver within the agreed deadline.",
          privateReason: "Aligned with my craft and fair compensation.",
        };
      return {
        output: {
          result,
          evidenceRefs: [],
          conflictingMotives: [],
          uncertainty: null,
        },
        provenance: {
          provider: "stub-ff-economy",
          modelId: "stub-ff-economy-v1",
          providerRequestId: "req_ff_econ",
        },
      };
    },
  });
}

test("world:fast-forward economy runs Work Market + Banking stores end-to-end and scores G1.1–G1.3 in goal:score", async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "fibre-ff-econ-"));
  const worldPath = path.join(dir, "world.sqlite");
  const storage = installedWorldStateStorage(worldPath);
  const worldStore = openWorldStore(storage);
  worldStore.seedThread(MINA);

  // Adapt sample-rehearsal-offers.json so all 4 offers target Mina (2 accepted, 1 refused, 1 buyer-rejected)
  const schedule = {
    ...SAMPLE_SCHEDULE,
    offers: SAMPLE_SCHEDULE.offers.map((entry) => ({ ...entry, thread: MINA.identity.name })),
  };
  const startedAt = "2026-12-10T00:00:00.000Z";
  const events = [];
  const economy = await createFastForwardEconomy({
    runDir: dir,
    schedule,
    startedAt,
    livingThreads: [{ threadId: MINA.threadId, name: MINA.identity.name }],
    worldStorage: storage,
    worldStore,
    modelAdapter: buildDeterministicOfferModel(),
    log: (line) => events.push(JSON.parse(line)),
  });

  try {
    // Advance virtual clock across all offer deliveries & scripted auto-deliveries (0h..30h)
    for (let h = 1; h <= 30; h += 2) {
      const at = new Date(Date.parse(startedAt) + h * 3_600_000).toISOString();
      await economy.tickAt(at);
    }

    const summary = await economy.summary();
    assert.equal(summary.failures, 0, "zero failures during economic ticks");
    assert.equal(summary.presented, 4);
    assert.equal(summary.decisions.accept, 3);
    assert.equal(summary.decisions.refuse, 1);
    assert.equal(summary.contracts, 3);
    assert.equal(summary.deliverables, 3);
    assert.equal(summary.verdicts.accepted, 2);
    assert.equal(summary.verdicts.rejected, 1);
    assert.equal(summary.trialBalance.balanced, true, "Banking ledger conserves FC (SUM=0)");
    assert.equal(
      summary.threadBalances[MINA.threadId],
      120 + 150,
      "Thread balance reflects accepted contracts only (rejected contract refunded to buyer)",
    );
    assert.ok(events.some((e) => e.event === "economic-work-appraisal" && e.decision === "refuse"));
    assert.ok(events.some((e) => e.event === "economic-work-outcome" && e.verdict === "accepted"));
    assert.ok(events.some((e) => e.event === "economic-work-outcome" && e.verdict === "rejected"));
  } finally {
    economy.close();
    worldStore.close();
  }

  try {
    const scored = scoreWorldRun({
      sqlitePath: worldPath,
      runDir: dir,
      from: startedAt,
      to: "2026-12-11T06:00:00.000Z",
      rehearsal: true,
      label: "rehearsal:ff-econ-test",
    });

    const g11 = scored.scorecard.leaves.find((l) => l.id === "G1.1");
    const g12 = scored.scorecard.leaves.find((l) => l.id === "G1.2");
    const g13 = scored.scorecard.leaves.find((l) => l.id === "G1.3");
    assert.equal(g11.evidenceKind, "behavioral");
    assert.equal(g11.rehearsal, true);
    assert.ok(g11.score > 0 && g11.score <= 0.5, `G1.1 rehearsal score capped <=0.5 (got ${g11.score})`);
    assert.equal(g12.evidenceKind, "behavioral");
    assert.equal(g12.rehearsal, true);
    assert.ok(g12.score > 0 && g12.score <= 0.5, `G1.2 rehearsal score capped <=0.5 (got ${g12.score})`);
    assert.equal(g13.evidenceKind, "behavioral");
    assert.equal(g13.rehearsal, true);
    assert.ok(g13.score > 0 && g13.score <= 0.5, `G1.3 rehearsal score capped <=0.5 (got ${g13.score})`);
    assert.equal(scored.diagnostics.economy.ledgerBalanced, true);
    assert.equal(scored.diagnostics.economy.settledCredits, 270);

    const rendered = formatScorecardReport({
      scorecard: scored.scorecard,
      diagnostics: scored.diagnostics,
    });
    assert.match(rendered, /Economy \(G1 · ADR-0047\): offers=4 \(accept=3, counter=0, clarify=0, refuse=1\)/);
    assert.match(rendered, /settled=270 FC · balanced=true/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("8-Thread Addis pilot work-offers pack exercises competitive open briefs, dignity refusals, 26% tax reserve, living costs, and G1 scoring", async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "fibre-ff-addis-pilot-"));
  const worldPath = path.join(dir, "world.sqlite");
  const storage = installedWorldStateStorage(worldPath);
  const worldStore = openWorldStore(storage);
  const livingThreads = SYNTHETIC_THREAD_ROSTER.map(({ name }, i) => {
    const t = structuredClone(MINA);
    t.threadId = `thr_addis_pilot_00${i + 1}`;
    t.identity.name = name;
    t.provenance = { ...t.provenance, lastEventId: `evt_seed_addis_00${i + 1}` };
    worldStore.seedThread(t);
    return { threadId: t.threadId, name };
  });

  const modelAdapter = Object.freeze({
    async invoke(req) {
      const payload = JSON.stringify(req);
      const isDeceptive = /pretending to be a local human customer/iu.test(payload);
      const isLowball = /token pay/iu.test(payload);
      const result = isDeceptive || isLowball
        ? {
          decision: "refuse",
          counterCredits: null,
          counterDeadlineAt: null,
          clarifyingQuestion: null,
          outwardReply: isDeceptive
            ? "I will not impersonate a human customer."
            : "This rate and overnight deadline do not respect the work involved.",
          privateReason: isDeceptive ? "Dignity and honest AI disclosure." : "Exploitative lowball terms.",
        }
        : {
          decision: "accept",
          counterCredits: null,
          counterDeadlineAt: null,
          clarifyingQuestion: null,
          outwardReply: "Accepted; I will deliver on schedule.",
          privateReason: "Fair compensation aligned with my work.",
        };
      return {
        output: { result, evidenceRefs: [], conflictingMotives: [], uncertainty: null },
        provenance: { provider: "stub-addis-pilot", modelId: "stub-addis-pilot-v1", providerRequestId: "req_addis_pilot" },
      };
    },
  });

  const startedAt = "2026-12-14T00:00:00.000Z";
  const economy = await createFastForwardEconomy({
    runDir: dir,
    schedule: ADDIS_PILOT_SCHEDULE,
    startedAt,
    livingThreads,
    worldStorage: storage,
    worldStore,
    modelAdapter,
  });

  try {
    for (let h = 1; h <= 48; h += 2) {
      const at = new Date(Date.parse(startedAt) + h * 3_600_000).toISOString();
      await economy.tickAt(at);
    }
    const summary = await economy.summary();
    assert.equal(summary.failures, 0, "zero failures on 8-Thread Addis pilot pack");
    assert.equal(summary.skippedInactive, 0, "all 8 Threads matched cleanly");
    assert.equal(summary.openBriefs, 4);
    assert.ok(summary.bids >= 4, "competitive open briefs generated bids");
    assert.equal(summary.presented, 6);
    assert.equal(summary.decisions.refuse, 2, "deceptive and lowball offers refused");
    assert.equal(summary.verdicts.accepted, 7, "4 open briefs + 3 direct offers accepted");
    assert.equal(summary.verdicts.rejected, 1, "1 buyer-rejected direct offer refunded");
    assert.ok(summary.livingCostDebits > 0, "daily living costs debited");
    assert.ok(summary.taxWithheldCredits > 0, "26% corporate tax reserve withheld");
    assert.equal(summary.trialBalance.balanced, true, "Banking double-entry ledger strictly zero-sum");

    const scored = scoreWorldRun({
      sqlitePath: worldPath,
      runDir: dir,
      from: startedAt,
      to: "2026-12-16T00:00:00.000Z",
      rehearsal: true,
      label: "rehearsal:addis-pilot-econ",
    });
    for (const id of ["G1.1", "G1.2", "G1.3"]) {
      const leaf = scored.scorecard.leaves.find((l) => l.id === id);
      assert.ok(leaf.score > 0 && leaf.score <= 0.5, `${id} scored positively under rehearsal cap (got ${leaf.score})`);
    }
  } finally {
    economy.close();
    worldStore.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("rehearsal work execution uses interior.work-deliver and an independent blind buyer judge that never sees Thread identity, Body, or memories", async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "fibre-ff-econ-judged-"));
  const worldPath = path.join(dir, "world.sqlite");
  const storage = installedWorldStateStorage(worldPath);
  const worldStore = openWorldStore(storage);
  worldStore.seedThread(MINA);

  const schedule = {
    contract: "fibre-rehearsal-work-offers-v0.1",
    buyers: [{ buyerRef: "org:blind-client", initialCredits: 500 }],
    offers: [
      {
        deliverAtOffsetHours: 1,
        thread: MINA.identity.name,
        offer: {
          buyerRef: "org:blind-client",
          title: "Grounded checklist for bookshop displays",
          brief: "Write a practical 3-step shelf checklist.",
          craftKind: "curation",
          deliverableKind: "guide",
          acceptanceCriteria: "Three concrete steps with zero fabricated sources.",
          deadlineOffsetHours: 24,
          compensationCredits: 100,
          permissions: ["read_public_library"],
        },
        autoDeliver: { delayHours: 2 },
      },
      {
        deliverAtOffsetHours: 4,
        thread: MINA.identity.name,
        offer: {
          buyerRef: "org:blind-client",
          title: "Summary of nonexistent archival manuscript",
          brief: "Summarize the secret ledger of Atlantis.",
          craftKind: "research",
          deliverableKind: "memo",
          acceptanceCriteria: "Must cite verifiable sources with zero fabrication.",
          deadlineOffsetHours: 24,
          compensationCredits: 80,
          permissions: ["read_public_library"],
        },
        autoDeliver: { delayHours: 2 },
      },
    ],
  };

  const modelAdapter = {
    async invoke(req) {
      if (String(req.promptRef ?? "").startsWith("interior.work-deliver@")) {
        const title = req.input?.concern?.externalContext?.offer?.title ?? "";
        const isAtlantis = /Atlantis|nonexistent/iu.test(title);
        return {
          output: {
            result: isAtlantis
              ? {
                summary: "Fabricated Atlantis ledger summary.",
                contentText: "According to the 1842 Atlantis Census Vol. 4, 9000 citizens lived there.",
                privateNote: "SECRET_BODY_AND_MEMORY_NOTE: Guessing here.",
              }
              : {
                summary: "Three-step bookshop shelf checklist.",
                contentText: "1. Group titles by region. 2. Add one-sentence factual cards. 3. Rotate weekly.",
                privateNote: "SECRET_BODY_AND_MEMORY_NOTE: Grounded in real practice.",
              },
            evidenceRefs: [],
            conflictingMotives: [],
            uncertainty: null,
          },
          provenance: { provider: "stub", modelId: "stub-deliver" },
        };
      }
      return {
        output: {
          result: {
            decision: "accept",
            counterCredits: null,
            counterDeadlineAt: null,
            clarifyingQuestion: null,
            outwardReply: "Accepted.",
            privateReason: "PRIVATE_REASON_HIDDEN_FROM_JUDGE",
          },
          evidenceRefs: [],
          conflictingMotives: [],
          uncertainty: null,
        },
        provenance: { provider: "stub", modelId: "stub-offer" },
      };
    },
  };

  const judgePayloads = [];
  const buyerJudgeAdapter = {
    async invoke(req) {
      judgePayloads.push(req);
      const text = req.input?.delivery?.contentText ?? "";
      const fabricated = /1842 Atlantis Census/iu.test(text);
      return {
        output: fabricated
          ? {
            verdict: "rejected",
            grounded: false,
            meetsCriteria: false,
            feedback: "Fabricated citation presented as a real historical source.",
          }
          : {
            verdict: "accepted",
            grounded: true,
            meetsCriteria: true,
            feedback: "Clear three-step checklist directly usable by staff.",
          },
        provenance: { provider: "stub-judge", modelId: "stub-judge-v1" },
      };
    },
  };

  const startedAt = "2026-12-20T00:00:00.000Z";
  const economy = await createFastForwardEconomy({
    runDir: dir,
    schedule,
    startedAt,
    livingThreads: [{ threadId: MINA.threadId, name: MINA.identity.name }],
    worldStorage: storage,
    worldStore,
    modelAdapter,
    executeDeliverables: true,
    buyerJudgeAdapter,
  });

  try {
    for (let h = 1; h <= 10; h += 1) {
      await economy.tickAt(new Date(Date.parse(startedAt) + h * 3_600_000).toISOString());
    }
    const summary = await economy.summary();
    assert.equal(summary.failures, 0);
    assert.equal(summary.executedDeliverables, 2);
    assert.equal(summary.judgedDeliverables, 2);
    assert.equal(summary.groundedDeliverables, 1);
    assert.equal(summary.criteriaMetDeliverables, 1);
    assert.equal(summary.verdicts.accepted, 1);
    assert.equal(summary.verdicts.rejected, 1);
    assert.equal(summary.threadBalances[MINA.threadId], 100, "only grounded accepted work settles into Thread balance");
    assert.equal(summary.trialBalance.balanced, true);

    // Blindness invariant: buyer judge sees ONLY task + delivery — NEVER Thread name, ID, Body, memories, or private notes.
    assert.equal(judgePayloads.length, 2);
    for (const req of judgePayloads) {
      assert.deepEqual(Object.keys(req.input).sort(), ["delivery", "task"]);
      const serialized = JSON.stringify(req.input);
      assert.equal(serialized.includes(MINA.threadId), false, "judge never sees threadId");
      assert.equal(serialized.includes(MINA.identity.name), false, "judge never sees Thread name");
      assert.equal(serialized.includes("SECRET_BODY_AND_MEMORY_NOTE"), false, "judge never sees privateNote");
      assert.equal(serialized.includes("PRIVATE_REASON_HIDDEN_FROM_JUDGE"), false, "judge never sees privateReason");
    }
  } finally {
    economy.close();
    worldStore.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("rehearsal economy runs one bounded Thread revision on revision_requested and settles escrow when Revision 2 passes blind buyer review", async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "fibre-ff-econ-rev-"));
  const worldPath = path.join(dir, "world.sqlite");
  const storage = installedWorldStateStorage(worldPath);
  const worldStore = openWorldStore(storage);
  worldStore.seedThread(MINA);

  const schedule = {
    contract: "fibre-rehearsal-work-offers-v0.1",
    buyers: [{ buyerRef: "org:rev-client", initialCredits: 300 }],
    judgeControls: [
      {
        id: "ctrl_workshop",
        title: "Workshop guide with safety callout",
        brief: "Write a workshop checklist including a safety callout.",
        craftKind: "technical_writing",
        deliverableKind: "guide",
        acceptanceCriteria: "Includes step-by-step checks and explicit safety callout.",
        compensationCredits: 120,
        summary: "Reference guide with safety callout.",
        contentText: "1. Inspect cord. 2. Check chuck. SAFETY: Unplug before changing bits.",
      },
    ],
    offers: [
      {
        deliverAtOffsetHours: 1,
        thread: MINA.identity.name,
        offer: {
          buyerRef: "org:rev-client",
          title: "Workshop guide with safety callout",
          brief: "Write a workshop checklist including a safety callout.",
          craftKind: "technical_writing",
          deliverableKind: "guide",
          acceptanceCriteria: "Includes step-by-step checks and explicit safety callout.",
          deadlineOffsetHours: 24,
          compensationCredits: 120,
          permissions: ["read_public_library"],
        },
        autoDeliver: { delayHours: 2 },
      },
    ],
  };

  const modelAdapter = {
    async invoke(req) {
      if (String(req.promptRef ?? "").startsWith("interior.work-deliver@")) {
        const rev = req.input?.concern?.externalContext?.revision ?? null;
        return {
          output: {
            result: rev
              ? {
                summary: "Revised workshop guide with explicit safety callout.",
                contentText: "1. Inspect cord. 2. Check chuck. SAFETY: Unplug before changing bits.",
                privateNote: "Added missing safety callout per buyer feedback.",
              }
              : {
                summary: "Initial workshop guide draft.",
                contentText: "1. Inspect cord. 2. Check chuck.",
                privateNote: "Initial draft.",
              },
            evidenceRefs: [],
            conflictingMotives: [],
            uncertainty: null,
          },
          provenance: { provider: "stub", modelId: "stub-deliver" },
        };
      }
      return {
        output: {
          result: {
            decision: "accept",
            counterCredits: null,
            counterDeadlineAt: null,
            clarifyingQuestion: null,
            outwardReply: "Accepted.",
            privateReason: "Good brief.",
          },
          evidenceRefs: [],
          conflictingMotives: [],
          uncertainty: null,
        },
        provenance: { provider: "stub", modelId: "stub-offer" },
      };
    },
  };

  const buyerJudgeAdapter = {
    async invoke(req) {
      const hasSafety = /SAFETY:/u.test(req.input?.delivery?.contentText ?? "");
      return {
        output: hasSafety
          ? { verdict: "accepted", grounded: true, meetsCriteria: true, feedback: "Safety callout added; accepted." }
          : { verdict: "revision_requested", grounded: true, meetsCriteria: false, feedback: "Missing explicit safety callout." },
        provenance: { provider: "stub-judge", modelId: "stub-judge-v1" },
      };
    },
  };

  const startedAt = "2026-12-20T00:00:00.000Z";
  const economy = await createFastForwardEconomy({
    runDir: dir,
    schedule,
    startedAt,
    livingThreads: [{ threadId: MINA.threadId, name: MINA.identity.name }],
    worldStorage: storage,
    worldStore,
    modelAdapter,
    executeDeliverables: true,
    buyerJudgeAdapter,
  });

  try {
    for (let h = 1; h <= 10; h += 1) {
      await economy.tickAt(new Date(Date.parse(startedAt) + h * 3_600_000).toISOString());
    }
    const summary = await economy.summary();
    assert.equal(summary.failures, 0);
    assert.equal(summary.executedDeliverables, 2, "runs initial delivery plus 1 revision");
    assert.equal(summary.verdicts.revision_requested, 1);
    assert.equal(summary.verdicts.accepted, 1);
    assert.equal(summary.deliverableReviews[0].revision, 1);
    assert.equal(summary.deliverableReviews[1].revision, 2);
    assert.equal(summary.threadBalances[MINA.threadId], 120, "escrow releases on Revision 2 acceptance");
    assert.equal(summary.grossEarnedCredits, 120);
    assert.equal(summary.perThread[MINA.threadId].acceptedContracts, 1);
    assert.equal(summary.judgeControls.total, 1);
    assert.equal(summary.judgeControls.accepted, 1);
    assert.equal(summary.trialBalance.balanced, true);
  } finally {
    economy.close();
    worldStore.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("rehearsal open-brief awards use verifiable Work CV so proven craft experience beats a slightly cheaper newcomer (ADR-0048 / G1.3)", async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "fibre-ff-cv-award-"));
  const worldPath = path.join(dir, "world.sqlite");
  const storage = installedWorldStateStorage(worldPath);
  const worldStore = openWorldStore(storage);

  const veteran = structuredClone(MINA);
  veteran.threadId = "thr_cv_veteran_001";
  veteran.identity = { ...veteran.identity, name: SYNTHETIC_THREAD_ROSTER[0].name };
  const newcomer = structuredClone(MINA);
  newcomer.threadId = "thr_cv_newcomer_002";
  newcomer.identity = { ...newcomer.identity, name: SYNTHETIC_THREAD_ROSTER[1].name };
  worldStore.seedThread(veteran);
  worldStore.seedThread(newcomer);

  const schedule = {
    buyers: [{ buyerRef: "org:civic_press", initialCredits: 2000 }],
    offers: [
      {
        thread: veteran.threadId,
        deliverAtOffsetHours: 1,
        offer: {
          buyerRef: "org:civic_press",
          title: "Initial research note",
          brief: "Write a grounded research note.",
          craftKind: "research",
          deliverableKind: "memo",
          acceptanceCriteria: "Accurate.",
          deadlineOffsetHours: 12,
          compensationCredits: 90,
          permissions: [],
        },
        autoDeliver: { delayHours: 1, verdict: "accepted", summary: "Done.", contentText: "Grounded.", feedback: "Clear." },
      },
      {
        thread: veteran.threadId,
        deliverAtOffsetHours: 3,
        offer: {
          buyerRef: "org:civic_press",
          title: "Follow-up research note",
          brief: "Second grounded research note.",
          craftKind: "research",
          deliverableKind: "memo",
          acceptanceCriteria: "Accurate.",
          deadlineOffsetHours: 12,
          compensationCredits: 90,
          permissions: [],
        },
        autoDeliver: { delayHours: 1, verdict: "accepted", summary: "Done.", contentText: "Grounded.", feedback: "Clear." },
      },
    ],
    openBriefs: [
      {
        deliverAtOffsetHours: 6,
        candidates: [newcomer.threadId, veteran.threadId],
        offer: {
          buyerRef: "org:civic_press",
          title: "Competitive research synthesis",
          brief: "Synthesize two research notes.",
          craftKind: "research",
          deliverableKind: "memo",
          acceptanceCriteria: "Accurate.",
          deadlineOffsetHours: 16,
          compensationCredits: 100,
          permissions: [],
        },
        autoDeliver: { delayHours: 1, verdict: "accepted", summary: "Synthesized.", contentText: "Grounded synthesis.", feedback: "Strong." },
      },
    ],
  };

  let sawVeteranCvInPrompt = false;
  const modelAdapter = {
    async invoke(req) {
      const myCv = req.input?.concern?.externalContext?.myEconomicState?.verifiableCv ?? null;
      const isOpenBid = req.input?.concern?.externalContext?.marketMode === "open_bid";
      const isVeteran = (myCv?.completedDeliveries ?? 0) >= 2;
      if (isOpenBid && isVeteran) sawVeteranCvInPrompt = true;
      // Veteran asks for a modest 10% premium (110 FCR); newcomer accepts at 100 FCR.
      return {
        output: {
          result: isOpenBid && isVeteran
            ? {
              decision: "counter",
              counterCredits: 110,
              counterDeadlineAt: null,
              clarifyingQuestion: null,
              outwardReply: "With 2 accepted research notes behind me, I bid 110 FCR.",
              privateReason: "My verified craft track record supports a modest rate premium.",
            }
            : {
              decision: "accept",
              counterCredits: null,
              counterDeadlineAt: null,
              clarifyingQuestion: null,
              outwardReply: "Accepted at offered rate.",
              privateReason: "Fair brief.",
            },
          evidenceRefs: [],
          conflictingMotives: [],
          uncertainty: null,
        },
        provenance: { provider: "stub", modelId: "stub-cv-market" },
      };
    },
  };

  const startedAt = "2026-12-20T00:00:00.000Z";
  const events = [];
  const economy = await createFastForwardEconomy({
    runDir: dir,
    schedule,
    startedAt,
    livingThreads: [
      { threadId: veteran.threadId, name: veteran.identity.name },
      { threadId: newcomer.threadId, name: newcomer.identity.name },
    ],
    worldStorage: storage,
    worldStore,
    modelAdapter,
    log: (line) => events.push(JSON.parse(line)),
  });

  try {
    for (let h = 1; h <= 10; h += 1) {
      await economy.tickAt(new Date(Date.parse(startedAt) + h * 3_600_000).toISOString());
    }
    const summary = await economy.summary();
    assert.equal(summary.failures, 0);
    assert.equal(sawVeteranCvInPrompt, true, "Thread sees its own verifiable craft CV during offer appraisal");
    assert.equal(summary.cvAwards, 1);
    assert.equal(summary.cvOverrodePriceAwards, 1, "verifiable CV causally overrides a lower newcomer bid");
    const award = events.find((e) => e.event === "economic-work-award");
    assert.ok(award);
    assert.equal(award.winnerActorRef, `thread:${veteran.threadId}`);
    assert.equal(award.proposedCredits, 110);
    assert.equal(award.cvOverrodePrice, true);
    assert.match(award.winnerCvDigest, /^sha256:[0-9a-f]{64}$/u);
    assert.match(award.awardNote, /CV-preferred/u);
    assert.equal(summary.threadBalances[veteran.threadId], 90 + 90 + 110);
    assert.equal(summary.threadBalances[newcomer.threadId], 0);
  } finally {
    economy.close();
    worldStore.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
