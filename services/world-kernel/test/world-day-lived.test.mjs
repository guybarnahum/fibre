import { installedWorldStateStorage } from "./support/world-state-storage-fixture.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openWorldStore } from "../src/persistence.mjs";
import { openLivedExperienceStore } from "../src/lived-experience-store.mjs";
import { createWorldDayLived } from "../src/world-day-lived.mjs";
import { createEncounterVisualization } from "../src/lived-encounter-visualization.mjs";

// A Thread's own day, lived back as it falls asleep
// (docs/operations/lived-at-home-and-alone-design.md, C).
const seed = JSON.parse(readFileSync(new URL("../../../fixtures/threads/mina.thread.json", import.meta.url), "utf8"));
const THREAD = "thr_day_lived";
const ADDIS = "Africa/Addis_Ababa";
const sit = (id, at, placeRef, activity, wakefulness = "awake") => ({ threadId:THREAD, situationId:id, establishedAt:at,
  location:{ kind:"place", placeRef }, activity, wakefulness });
// Wednesday in Addis: table tennis 08:30–10:30, a café until 10:50, home
// 13:00–21:30, then sleep. The café stretch is short; the morning at home
// already left an Experience (a neighbour knocked).
const DAY = [
  sit("sit_wake", "2026-12-23T03:00:00.000Z", "wpl_home", "Wake, wash and help with the morning cooking."),
  sit("sit_tt", "2026-12-23T05:30:00.000Z", "wpl_club", "Practise table tennis, working on a loose grip."),
  sit("sit_cafe", "2026-12-23T07:30:00.000Z", "wpl_cafe", "Something to drink."),
  sit("sit_home", "2026-12-23T07:50:00.000Z", "wpl_home", "Help at home and share the evening with the family."),
  sit("sit_sleep", "2026-12-23T18:30:00.000Z", "wpl_home", "Sleep.", "asleep"),
];
const livedNowStore = {
  getSituation:(id) => DAY.find((item) => item.situationId === id) ?? null,
  getPreviousSituation:(threadId, before) => [...DAY].reverse().find((item) => item.establishedAt < before) ?? null,
  getWorldPlace:(threadId, ref) => ({ wpl_home:{ displayName:"the family's two rooms in Kirkos", timeZone:ADDIS },
    wpl_club:{ displayName:"the youth centre in Kirkos", timeZone:ADDIS }, wpl_cafe:{ displayName:"a café", timeZone:ADDIS } })[ref] ?? null,
  getPrivatePlace:(threadId, ref) => ref === "wpl_home" ? { timeZone:ADDIS } : null,
  listHousehold:() => [{ relationId:"lrel_mother", relationKind:"social_parent",
    relatedParty:{ partyId:"person_hh_mother", displayName:"Aster Kidane" },
    relationshipFacts:["role: mother", "occupation: homemaker", "alive_at_entry: yes", "lived_with_child: yes"] }],
};

test("falling asleep, the day's unrecorded stretches come back as one Experience of its own, from World's facts only", async () => {
  const directory = mkdtempSync(join(tmpdir(), "fibre-day-lived-"));
  const storage = installedWorldStateStorage(join(directory, "world.sqlite"));
  const world = openWorldStore(storage), experience = openLivedExperienceStore(storage);
  try {
    const thread = structuredClone(seed); thread.threadId = THREAD; thread.provenance.lastEventId = `evt_${THREAD}`;
    world.seedThread(thread);
    // The morning at home already has an Experience.
    const knock = experience.recordEncounterStory({ occurredAt:"2026-12-23T04:00:00.000Z",
      threadPresence:[{ threadId:THREAD, situationId:"sit_wake" }],
      story:{ storyVersion:"encounter-story-v0.1", beats:[{ actorThreadId:null, kind:"occurrence", text:"A neighbour knocks." }] },
      visualization:createEncounterVisualization({ occurredAt:"2026-12-23T04:00:00.000Z",
        story:{ beats:[{ text:"A neighbour knocks." }] }, scene:"At home." }) });
    experience.recordThreadEncounterAttention({ threadId:THREAD, encounterRef:knock.encounterId, situationId:"sit_wake",
      occurredAt:knock.occurredAt, outcome:"noticed", experienceText:"I heard the knock." });

    assert.equal(experience.enqueueDayLived({ threadId:THREAD, situationId:"sit_sleep", dueAt:"2026-12-23T18:30:00.000Z" }).inserted, true);
    const asked = [];
    const process = createWorldDayLived({ experienceStore:experience, livedNowStore, worldReader:world,
      now:() => "2026-12-23T18:31:00.000Z", bodyAt:() => ["You miss company; it has been a while."],
      modelAdapter:{ async invoke(request) { asked.push(request.input);
        return { output:{ experienceText:"Practice went better than I feared; at home Mother and I cooked." }, provenance:{ provider:"fixture", modelId:"fixture" } }; } } });
    const run = await process.runOnce();
    assert.equal(run.noticed, 1, JSON.stringify(run.results));
    const beats = asked[0].encounterStory.story.beats;
    assert.deepEqual(beats.map((beat) => beat.kind), ["stretch", "stretch"], "the short café and the morning already lived were lived back");
    assert.match(beats[0].text, /^08:30–10:30, the youth centre in Kirkos: Practise table tennis/u);
    assert.match(beats[1].text, /At home with you: Aster Kidane \(your mother\)\./u);
    assert.match(beats[1].text, /How you felt then: You miss company/u);
    assert.equal(experience.listDueDayLived({ at:"2026-12-24T00:00:00.000Z" }).length, 0, "the day was not taken off the list");
    assert.equal(experience.listUnclaimedExperienceConsolidationCandidates({ limit:8 }).length >= 1, true, "the day is not reflected on");
  } finally { experience.close(); world.close(); rmSync(directory, { recursive:true, force:true }); }
});
