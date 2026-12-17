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
const NAMES = { thr_kaleb: "Kaleb Bekele", thr_habiba: "Habiba Ahmed", thr_surafel: "Surafel Tadesse", thr_bontu: "Bontu Gemechu" };

// Gossip as true to life (claude/gossip-dry-run.md): when a Thread's words
// name someone it knows who is not there, World records who told whom of
// whom, and where the teller had it from. Recording only.
test("a known name in someone's words is found; a shared first name, a stranger and a single letter are not", () => {
  const people = [{ threadId: "thr_bontu", name: "Bontu Gemechu" }, { threadId: "thr_surafel", name: "Surafel" }];
  assert.deepEqual(namedIn("Did you hear Bontu's news?", people), ["thr_bontu"]);
  assert.deepEqual(namedIn("surafel was at the museum", people), ["thr_surafel"]);
  assert.deepEqual(namedIn("The coffee was good.", people), []);
  assert.deepEqual(namedIn("Bontuli came by.", people), [], "part of a longer word named someone");
  const twins = [{ threadId: "thr_a", name: "Kaleb Bekele" }, { threadId: "thr_b", name: "Kaleb Tesfaye" }];
  assert.deepEqual(namedIn("Kaleb said so.", twins), [], "a first name two known people share named one of them");
  assert.deepEqual(namedIn("Kaleb Tesfaye said so.", twins), ["thr_b"]);
  assert.deepEqual(namedIn("A said so.", [{ threadId: "thr_x", name: "A" }]), []);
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
    // Kaleb and Habiba have each met Bontu, and Kaleb has met Surafel; Surafel has never met Bontu.
    const met = new Set(["thr_kaleb|thr_bontu", "thr_habiba|thr_bontu", "thr_kaleb|thr_surafel"]);
    story(1, "thr_kaleb", "thr_bontu", "Hello.");
    story(2, "thr_habiba", "thr_bontu", "Hello.");
    story(3, "thr_kaleb", "thr_surafel", "Hello.");
    const store = new Proxy(experiences, { get: (target, key) => key === "hasMetEncounter"
      ? (a, b) => met.has(`${a}|${b}`) || met.has(`${b}|${a}`) : Reflect.get(target, key) });
    const worldReader = { getThread: (id) => ({ identity: { name: NAMES[id] } }) };
    assert.deepEqual([...experiences.listPeopleEncountered("thr_kaleb", { before: at(9) })].sort(), ["thr_bontu", "thr_surafel"]);

    // Kaleb tells Surafel of Bontu; Habiba (unnamed here) is not spoken of.
    const talk = (hour, teller, hearer, text, channel = "spoken") => recordTellings({
      beats: [{ tellerThreadId: teller, text }], present: [teller, hearer], hearersOf: () => [hearer],
      channel, sourceRef: `enc_${hour}`, at: at(hour), worldReader, situatedLifeStore: null, experienceStore: store });
    const first = talk(5, "thr_kaleb", "thr_surafel", "Bontu failed the certification exam, you know.");
    assert.deepEqual(first.map((t) => [t.tellerThreadId, t.hearerThreadId, t.aboutThreadId, t.heardFromThreadId]),
      [["thr_kaleb", "thr_surafel", "thr_bontu", null]], "Kaleb's own telling was not recorded as his own");
    assert.deepEqual(talk(5, "thr_kaleb", "thr_surafel", "Bontu failed the certification exam, you know."), first, "one telling was recorded twice");
    // Surafel, who never met Bontu, passes it on to Habiba in writing, by the name he heard: World knows he had it from Kaleb.
    const second = talk(7, "thr_surafel", "thr_habiba", "Did you hear about Bontu?", "message");
    assert.deepEqual(second.map((t) => [t.tellerThreadId, t.heardFromThreadId, t.priorTellingId, t.channel]),
      [["thr_surafel", "thr_kaleb", first[0].tellingId, "message"]]);
    // A person present is not spoken of behind their back; small talk tells of no one.
    assert.deepEqual(talk(8, "thr_kaleb", "thr_bontu", "Bontu, how are you?"), []);
    assert.deepEqual(talk(8, "thr_habiba", "thr_surafel", "The museum was busy."), []);
    assert.deepEqual(experiences.listHearsayAbout("thr_bontu").map((t) => t.tellerThreadId), ["thr_kaleb", "thr_surafel"]);
    assert.equal(experiences.listHearsayHeard("thr_habiba", { aboutThreadId: "thr_bontu" }).length, 1);
    assert.throws(() => experiences.recordHearsay({ tellerThreadId: "thr_kaleb", hearerThreadId: "thr_bontu", aboutThreadId: "thr_bontu",
      channel: "spoken", words: "x", sourceRef: "enc", at: at(9) }), TypeError);
    experiences.close(); world.close();
    const raw = new DatabaseSync(path);
    assert.throws(() => raw.exec("UPDATE thread_hearsay SET words='changed'"), /append-only/);
    assert.throws(() => raw.exec("DELETE FROM thread_hearsay"), /append-only/);
    raw.close();
  } finally { rmSync(directory, { recursive: true, force: true }); }
});
