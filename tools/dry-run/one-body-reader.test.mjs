import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { openLivedExperienceStore } from "#services/world-kernel/src/lived-experience-store.mjs";
import { openWorldStore } from "#services/world-kernel/src/persistence.mjs";
import { installedWorldStateStorage } from "#services/world-kernel/test/support/world-state-storage-fixture.mjs";
import { happeningOutcome, readerDryRun } from "./one-body-reader.mjs";

const SEED = JSON.parse(readFileSync(new URL("../../fixtures/threads/mina.thread.json", import.meta.url), "utf8"));

// ADR-0052 P1b: every record that tells the Body what happened becomes one
// happening, and gives back exactly what today's store gives the Body.
test("the reader turns story people, teaching and perceived regard into happenings that give back what the store gives", async () => {
  const dir = mkdtempSync(join(tmpdir(), "fibre-one-body-reader-"));
  const path = join(dir, "world.sqlite");
  try {
    const storage = installedWorldStateStorage(path);
    const world = openWorldStore(storage);
    const exp = openLivedExperienceStore(storage);
    const self = structuredClone(SEED); self.threadId = "thr_reader_self"; self.provenance.lastEventId = "evt_reader_self";
    const other = structuredClone(SEED); other.threadId = "thr_reader_other"; other.identity.name = "Dawit Lemma"; other.provenance.lastEventId = "evt_reader_other";
    world.seedThread(self); world.seedThread(other);
    exp.recordStoryPeople({ threadId: self.threadId, workRef: "book:exodus", sittingId: "sit_r1", at: "2026-12-01T10:00:00.000Z",
      people: [{ who: "Moses", wants: "lead", fears: "pharaoh", happened: "in_danger", struck: "admire" },
        { who: "Pharaoh", wants: "power", fears: "plague", happened: "failed", struck: "dislike" }] });
    exp.recordKnowledge({ threadId: self.threadId, learning: "discovery", subjects: [{ key: "salt", subject: "salt trade" }],
      sourceKind: "heard", sourceRef: `thread:${other.threadId}`, at: "2026-12-02T10:00:00.000Z" });
    exp.recordPerceivedRegard({ regardId: "regard_reader_1", threadId: self.threadId, personThreadId: other.threadId, act: "credited",
      actorThreadId: other.threadId, account: "They said my idea was good.", evidenceRefs: ["exp_reader_1"], sourceRef: "cons_reader_1",
      asOf: "2026-12-03T10:00:00.000Z" });
    const result = await readerDryRun({ snapshot: path, stores: { experienceStore: exp } });
    for (const name of ["storyPeople", "teaching", "regard"]) {
      const source = result.sources[name];
      assert.ok(source.happenings > 0, name);
      assert.equal(source.equal, source.checked, `${name}: ${JSON.stringify(source.differences)}`);
      assert.equal(source.notFound, 0, name);
    }
    assert.equal(result.outcome.outOfRange, 0);
    assert.equal(result.outcome.noSource, 0);
    assert.equal(result.outcome.signMismatch, 0);
    exp.close?.(); world.close?.();
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("a happening's outcome is ADR-0050's: regard as −LIFT, talk tone, harm and safety, a story person's lot", () => {
  assert.equal(happeningOutcome({ happened: "credited" }), 0.22);
  assert.equal(happeningOutcome({ happened: "offered" }), null);
  assert.equal(happeningOutcome({ happened: "talked_over" }), -1);
  assert.equal(happeningOutcome({ happened: "time_together", tone: -0.3 }), -0.3);
  assert.ok(happeningOutcome({ happened: "broken" }) < 0 && happeningOutcome({ happened: "kept" }) > 0);
  assert.equal(happeningOutcome({ happened: "in_danger" }), -0.7);
});
