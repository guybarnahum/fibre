import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { openWorldStore } from "#services/world-kernel/src/persistence.mjs";
import { installedWorldStateStorage } from "#services/world-kernel/test/support/world-state-storage-fixture.mjs";
import { createFastForwardEconomy } from "./fast-forward-economy.mjs";
import { formatScorecardReport, scoreWorldRun } from "../validation/goal-score.mjs";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const MINA = JSON.parse(readFileSync(path.join(REPO_ROOT, "fixtures/threads/mina.thread.json"), "utf8"));
const SAMPLE_SCHEDULE = JSON.parse(
  readFileSync(path.join(REPO_ROOT, "fixtures/work-market/sample-rehearsal-offers.json"), "utf8"),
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
