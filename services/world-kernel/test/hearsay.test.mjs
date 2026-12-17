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
import { namedIn, recordTellings } from "../src/hearsay.mjs";

const seed = JSON.parse(readFileSync(new URL("../../../fixtures/threads/mina.thread.json", import.meta.url), "utf8"));
const at = (hour) => new Date(Date.UTC(2026, 11, 1, hour)).toISOString();
const NAMES = { thr_yared: "Yared Mesfin", thr_tigist: "Tigist Alemayehu", thr_robel: "Robel Tadele", thr_lidya: "Lidya Worede" };

// Gossip as true to life (claude/gossip-dry-run.md): when a Thread's words
// name someone it knows who is not there, World records who told whom of
// whom, and where the teller had it from. Recording only.
test("a known name in someone's words is found; a shared first name, a stranger and a single letter are not", () => {
  const people = [{ threadId: "thr_lidya", name: "Lidya Worede" }, { threadId: "thr_robel", name: "Robel" }];
  assert.deepEqual(namedIn("Did you hear Lidya's news?", people), ["thr_lidya"]);
  assert.deepEqual(namedIn("robel was at the museum", people), ["thr_robel"]);
  assert.deepEqual(namedIn("The coffee was good.", people), []);
  assert.deepEqual(namedIn("Lidyali came by.", people), [], "part of a longer word named someone");
  const twins = [{ threadId: "thr_a", name: "Yared Mesfin" }, { threadId: "thr_b", name: "Yared Tesfaye" }];
  assert.deepEqual(namedIn("Yared said so.", twins), [], "a first name two known people share named one of them");
  assert.deepEqual(namedIn("Yared Tesfaye said so.", twins), ["thr_b"]);
  assert.deepEqual(namedIn("A said so.", [{ threadId: "thr_x", name: "A" }]), []);
  // A hyphened name is one name, as spoken names are read: its parts are not loose words.
  const karam = [{ threadId: "thr_k", name: "Tariq al-Manṣūrī" }];
  assert.deepEqual(namedIn("Did al-Manṣūrī come by?", karam), ["thr_k"]);
  assert.deepEqual(namedIn("We ate al fresco.", karam), [], "a part of a hyphened name matched a loose word");
});

test("tellings are recorded per hearer and person named, with where the teller had it from; append-only and once", () => {
  const directory = mkdtempSync(join(tmpdir(), "fibre-hearsay-"));
  try {
    const path = join(directory, "world.sqlite");
    const storage = localWorldStateStorage(path);
    installWorldSchemas(storage);
    const world = openWorldStore(storage);
    for (const [id, name] of Object.entries(NAMES)) {
      const thread = structuredClone(seed);
      thread.threadId = id; thread.provenance.lastEventId = `evt_${id}`; thread.identity = { ...thread.identity, name };
      world.seedThread(thread);
    }
    const experiences = openLivedExperienceStore(storage);
    const story = (hour, a, b, text) => experiences.recordEncounterStory({ occurredAt: at(hour),
      threadPresence: [{ threadId: a, situationId: `sit_${a}_${hour}` }, { threadId: b, situationId: `sit_${b}_${hour}` }],
      story: { storyVersion: "encounter-story-v0.1", beats: [{ actorThreadId: a, kind: "utterance", text }] },
      visualization: createEncounterVisualization({ occurredAt: at(hour), story: { storyVersion: "encounter-story-v0.1",
        beats: [{ actorThreadId: a, kind: "utterance", text }] }, scene: "At the café.", sourceReferences: ["wpl_cafe"], depictedThreadRefs: [] }) });
    // Yared and Tigist have each met Lidya, and Yared has met Robel; Robel has never met Lidya.
    const met = new Set(["thr_yared|thr_lidya", "thr_tigist|thr_lidya", "thr_yared|thr_robel"]);
    story(1, "thr_yared", "thr_lidya", "Hello.");
    story(2, "thr_tigist", "thr_lidya", "Hello.");
    story(3, "thr_yared", "thr_robel", "Hello.");
    const store = new Proxy(experiences, { get: (target, key) => key === "hasMetEncounter"
      ? (a, b) => met.has(`${a}|${b}`) || met.has(`${b}|${a}`) : Reflect.get(target, key) });
    const worldReader = { getThread: (id) => ({ identity: { name: NAMES[id] } }) };
    assert.deepEqual([...experiences.listPeopleEncountered("thr_yared", { before: at(9) })].sort(), ["thr_lidya", "thr_robel"]);

    // Yared tells Robel of Lidya; Tigist (unnamed here) is not spoken of.
    const talk = (hour, teller, hearer, text, channel = "spoken") => recordTellings({
      beats: [{ tellerThreadId: teller, text }], present: [teller, hearer], hearersOf: () => [hearer],
      channel, sourceRef: `enc_${hour}`, at: at(hour), worldReader, situatedLifeStore: null, experienceStore: store });
    const first = talk(5, "thr_yared", "thr_robel", "Lidya failed the certification exam, you know.");
    assert.deepEqual(first.map((t) => [t.tellerThreadId, t.hearerThreadId, t.aboutThreadId, t.heardFromThreadId]),
      [["thr_yared", "thr_robel", "thr_lidya", null]], "Yared's own telling was not recorded as his own");
    assert.deepEqual(talk(5, "thr_yared", "thr_robel", "Lidya failed the certification exam, you know."), first, "one telling was recorded twice");
    // Robel, who never met Lidya, passes it on to Tigist in writing, by the name he heard: World knows he had it from Yared.
    const second = talk(7, "thr_robel", "thr_tigist", "Did you hear about Lidya?", "message");
    assert.deepEqual(second.map((t) => [t.tellerThreadId, t.heardFromThreadId, t.priorTellingId, t.channel]),
      [["thr_robel", "thr_yared", first[0].tellingId, "message"]]);
    // A person present is not spoken of behind their back; small talk tells of no one.
    assert.deepEqual(talk(8, "thr_yared", "thr_lidya", "Lidya, how are you?"), []);
    assert.deepEqual(talk(8, "thr_tigist", "thr_robel", "The museum was busy."), []);
    assert.deepEqual(experiences.listHearsayAbout("thr_lidya").map((t) => t.tellerThreadId), ["thr_yared", "thr_robel"]);
    assert.equal(experiences.listHearsayHeard("thr_tigist", { aboutThreadId: "thr_lidya" }).length, 1);
    assert.throws(() => experiences.recordHearsay({ tellerThreadId: "thr_yared", hearerThreadId: "thr_lidya", aboutThreadId: "thr_lidya",
      channel: "spoken", words: "x", sourceRef: "enc", at: at(9) }), TypeError);
    experiences.close(); world.close();
    const raw = new DatabaseSync(path);
    assert.throws(() => raw.exec("UPDATE thread_hearsay SET words='changed'"), /append-only/);
    assert.throws(() => raw.exec("DELETE FROM thread_hearsay"), /append-only/);
    raw.close();
  } finally { rmSync(directory, { recursive: true, force: true }); }
});
