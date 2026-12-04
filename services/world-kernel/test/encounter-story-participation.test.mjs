import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";

import { localWorldStateStorage } from "./support/world-state-storage-fixture.mjs";
import { installWorldSchemas } from "../src/world-schema-installation.mjs";
import { openWorldStore } from "../src/persistence.mjs";
import { openLivedExperienceStore } from "../src/lived-experience-store.mjs";
import { createEncounterVisualization } from "../src/lived-encounter-visualization.mjs";

const seed = JSON.parse(readFileSync(new URL("../../../fixtures/threads/mina.thread.json", import.meta.url), "utf8"));
const at = (minute) => new Date(Date.UTC(2026, 11, 1, 9, minute)).toISOString();

// K5 (Dec 4): what each Thread did in a Story is counted once, when it is
// recorded, and once for the Stories recorded before; how well a person is
// known, and whether they gave their name, read the counts and never unpack
// every shared Story again. The counts must say exactly what the Stories say.
test("what each Thread did in a Story is counted once, the same at recording and for earlier Stories", () => {
  const directory = mkdtempSync(join(tmpdir(), "fibre-participation-"));
  try {
    const path = join(directory, "world.sqlite");
    const storage = localWorldStateStorage(path);
    installWorldSchemas(storage);
    const world = openWorldStore(storage);
    for (const id of ["thr_part_a", "thr_part_b"]) {
      const thread = structuredClone(seed);
      thread.threadId = id; thread.provenance.lastEventId = `evt_${id}`;
      world.seedThread(thread);
    }
    world.close();
    const experiences = openLivedExperienceStore(storage);
    const story = (minute, beats) => experiences.recordEncounterStory({ occurredAt: at(minute),
      threadPresence: [{ threadId: "thr_part_a", situationId: `sit_a_${minute}` }, { threadId: "thr_part_b", situationId: `sit_b_${minute}` }],
      story: { storyVersion: "encounter-story-v0.1", beats },
      visualization: createEncounterVisualization({ occurredAt: at(minute), story: { storyVersion: "encounter-story-v0.1", beats },
        scene: "At the reading room.", sourceReferences: ["wpl_room"], depictedThreadRefs: [] }) });
    story(1, [{ actorThreadId: "thr_part_a", kind: "utterance", text: "Hello, I am Ada.", disclosesSpeakerName: true, disclosedName: "Ada" },
      { actorThreadId: "thr_part_b", kind: "utterance", text: "Hello." },
      { actorThreadId: "thr_part_a", kind: "utterance", text: "The map—", completion: "interrupted" },
      { actorThreadId: "thr_part_b", kind: "utterance", text: "Wait, look." }]);
    story(2, [{ actorThreadId: "thr_part_b", kind: "utterance", text: "Still here?" }]);
    story(3, [{ actorThreadId: null, kind: "occurrence", text: "Rain begins." }]);
    const knownAs = () => experiences.listSharedContact("thr_part_b", "thr_part_a", { before: at(9) });
    const recorded = knownAs();
    assert.deepEqual(recorded.map((item) => [item.kind, item.turns, item.interrupted?.them ?? null]),
      [["conversation", 4, 1]], "a conversation's turns and interruptions were not counted as its Story says");
    experiences.close();

    // The Stories recorded before the counts existed are counted once, the same way.
    const raw = new DatabaseSync(path);
    const before = raw.prepare("SELECT * FROM encounter_story_participation ORDER BY encounter_ref,thread_id").all();
    raw.exec("DROP TABLE encounter_story_participation");
    raw.close();
    installWorldSchemas(storage);
    const again = new DatabaseSync(path, { readOnly: true });
    assert.deepEqual(again.prepare("SELECT * FROM encounter_story_participation ORDER BY encounter_ref,thread_id").all(), before,
      "earlier Stories were counted differently from new ones");
    again.close();
    const reopened = openLivedExperienceStore(storage);
    assert.deepEqual(reopened.listSharedContact("thr_part_b", "thr_part_a", { before: at(9) }), recorded,
      "how well a person is known changed when earlier Stories were counted");
    reopened.close();
  } finally { rmSync(directory, { recursive: true, force: true }); }
});
