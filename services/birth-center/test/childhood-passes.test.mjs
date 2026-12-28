import assert from "node:assert/strict";
import test from "node:test";
import { composeChildhood } from "../src/childhood-passes.mjs";
import { BEFALLS, befallsFor, birthDateFor, entryAgeFor, householdStrataFor, lifeWindows, offersFor } from "../src/childhood-life-course.mjs";
import { CHILDHOOD_SCHEMAS, chooseCore, clarityOf, groundedIdentifications, qualityOf } from "../src/childhood-passes.mjs";
import { fakeAdapter } from "../../../tools/population-lab/childhood-lab.mjs";

// ADR-0053: Fibre fixes the facts of a childhood; the model realizes them,
// never seeing the genome.
const genes = [{ family: "exploration", positions: { gain: 0.6 } }, { family: "social_contact", positions: { gain: -0.4 } },
  { family: "mastery_itch", positions: { gain: 0.5 } }];
const thread = { threadId: "thr_childhood_test", identity: { name: "Selam Tadesse", sex: "female", birthDate: "2004-03-09",
  birthPlace: { displayName: "Addis Ababa, Ethiopia" }, languages: ["Amharic", "English"], culture: ["Addis Ababa"] },
  genome: { urgeProjection: genes } };

test("the life course is Fibre's: entry age in the stratum, a new birthday, 14 windows, offers across domains, witnessed", () => {
  const age = entryAgeFor({ threadId: "thr_a", seed: "s" });
  assert.ok(age >= 18 && age <= 45);
  const at = "2026-12-21T00:00:00Z";
  const date = birthDateFor({ threadId: "thr_a", seed: "s", entryAge: 37, reGenesisAt: at });
  assert.equal(date, birthDateFor({ threadId: "thr_a", seed: "s", entryAge: 37, reGenesisAt: at }), "not deterministic");
  const hadBirthday = date.slice(5) <= "12-21";
  assert.equal(Number(date.slice(0, 4)), 2026 - 37 - (hadBirthday ? 0 : 1));
  // A clean start is a new life: birthdays spread over the year.
  const days = new Set(Array.from({ length: 88 }, (_, i) => birthDateFor({ threadId: `thr_${i}`, seed: "s", entryAge: 30, reGenesisAt: at }).slice(5)));
  assert.ok(days.size >= 70, `88 lives shared ${88 - days.size} birthdays`);
  assert.equal(lifeWindows(40).length, 14);
  const offers = lifeWindows(30).map((window) => offersFor({ threadId: "thr_a", seed: "s", window }));
  assert.ok(offers.every((o) => o.length === 8 && o.every((x) => x.domain && x.abstractSituation)));
  assert.ok(new Set(offers.flat().map((o) => o.domain)).size >= 12, "offers did not span the domains of life");
  assert.deepEqual(offers[3], offersFor({ threadId: "thr_a", seed: "s", window: lifeWindows(30)[3] }), "not deterministic");
});

test("a whole childhood is composed through the passes, and no pass sees the genome", async () => {
  const seen = [];
  const fake = fakeAdapter();
  const candidate = await composeChildhood({ thread, reGenesisAt: "2026-12-21T12:00:00.000Z", seed: "lab",
    modelAdapter: { async invoke(request) { seen.push(request); return fake.invoke(request); } } });
  assert.deepEqual([...new Set(seen.map((r) => r.promptRef.split("@")[0]))], ["genesis.childhood-household", "genesis.childhood-life-course",
    "genesis.childhood-episodes", "genesis.childhood-memories", "genesis.childhood-formation"]);
  assert.equal(seen.length, 1 + 1 + 14 * 2 + 1);
  for (const request of seen) assert.doesNotMatch(JSON.stringify(request.input), /urgeProjection|temperament|"gain"|"positions"|feltThreshold/u, "a pass saw the genome");
  // What befalls the child is Fibre's, lived as one of the window's episodes.
  const drawn = candidate.lifeCourse.befalls.flatMap((w) => w.befalls);
  assert.ok(drawn.length > 0 && drawn.every((b) => b.asDrawn && b.episodeRef));
  assert.deepEqual(candidate.quality.unrealizedBefalls, []);
  assert.equal(candidate.episodes.length, 28 + drawn.length);
  assert.ok(seen.filter((r) => r.promptRef.startsWith("genesis.childhood-episodes")).some((r) => r.input.befalls.length > 0));
  const from = Date.parse(`${Number(candidate.civil.birthDate.slice(0, 4)) + 6}-01-01`);
  assert.ok(candidate.episodes.every((e) => (e.befallRef || (e.domain && e.structureRef)) && Date.parse(e.at) > from && e.at < candidate.reGenesisAt));
  assert.ok(candidate.episodes.every((e) => typeof e.atHome === "boolean"), "each realized episode preserves its boolean atHome fact");
  // A harm someone did it is felt by its own Body, toward that person.
  const harmed = candidate.episodes.filter((e) => e.befallRef && e.happenings.some((h) => h.by === "Getu the older boy" && h.happened !== "achieved"));
  assert.ok(harmed.length === 0 || harmed.some((e) => e.intensity > 0), "a harm done to the child left its Body unmoved");
  // Each episode was lived by the child's Body: its words come back, and the
  // memory's weight is how strongly it was moved, never the model's.
  const praised = candidate.episodes.filter((e) => e.happenings.some((h) => h.happened === "credited"));
  assert.ok(praised.length > 0 && praised.every((e) => e.intensity > 0 && e.felt.some((line) => /took notice/u.test(line))));
  assert.ok(candidate.memories.every((m) => m.salience === candidate.episodes.find((e) => e.episodeId === m.episodeRef).intensity));
  assert.ok(seen.filter((r) => r.promptRef.startsWith("genesis.childhood-memories")).every((r) => r.input.episodes.every((e) => e.clarity && Array.isArray(e.felt))));
  // What it did before, and how it felt, reaches its next years.
  const later = seen.filter((r) => r.promptRef.startsWith("genesis.childhood-episodes"))[3].input;
  assert.ok(later.lived.length > 0 && later.lived.every((e) => Array.isArray(e.felt)) && later.doneBefore.includes("kicking a ball (fake)"));
  assert.ok(candidate.lifeCourse.kept.some((k) => k.doing === "kicking a ball (fake)" && k.times === 14));
  assert.ok(candidate.episodes.filter((e) => e.doing === "kicking a ball (fake)").slice(1).every((e) => e.deeper && !e.firstTime));
  assert.deepEqual(candidate.quality, { truncated: [], foreignScript: [], unrealizedBefalls: [] });
  // What it loves rests on returns that kept moving it, and memories held clearly.
  assert.ok(candidate.lifeCourse.kept.every((k) => k.movedAgain >= 0.3));
  assert.ok(candidate.formation.interests.every((i) => i.evidence.some((ref) => candidate.memories.find((m) => m.memoryRef === ref).salience >= 0.3)));
  // Its self-image rests on memories that moved it, and names only people
  // those memories hold; one the memories never name is dropped.
  const selves = candidate.formation.identifications;
  assert.deepEqual(selves.map((i) => [i.figure, i.stance]), [["Abebe the coach", "like"], [null, null]]);
  assert.ok(selves.every((i) => i.concerns.length >= 1), "a self-image lost what it is about");
  assert.ok(selves.every((i) => i.sourceMemoryRefs.some((ref) => candidate.memories.find((m) => m.memoryRef === ref).salience >= 0.3)));
  // What it holds true about the world rests on its life too; one resting on
  // no memory it has is dropped.
  // One taken from a person names whose it is, and a memory that moved the
  // child holds that person; one from someone no memory holds is dropped.
  assert.deepEqual(candidate.formation.views.map((v) => [v.claim, v.provenanceKind, v.from, v.stance, v.concerns]),
    [["A family that borrows never gets free (fake)", "upbringing_cultural", null, null, ["money_and_property"]],
      ["Only a coach can see a game whole (fake)", "relational", "Abebe the coach", "shares", ["work_and_craft"]]]);
  assert.ok(!("figure" in candidate.formation.views[0]), "a view kept the self-image's word for whose it is");
  assert.ok(seen.find((r) => r.promptRef.startsWith("genesis.childhood-household")).responseSchema.properties.members.items.properties.holds,
    "household members cannot hold views");
  const formationInput = seen.at(-1).input;
  assert.ok(formationInput.memories.some((m) => m.people.includes("Abebe the coach")), "formation did not see who was there");
  assert.equal(seen[0].input.pastimes.length, 6, "the household pass did not receive Fibre's pastimes");
  assert.ok(candidate.household.members.length >= 2);
  assert.ok(candidate.household.members.every((m) => m.name !== "Selam Tadesse"), "the child is a member of its own household");
  assert.ok(candidate.memories.filter((m) => m.core).length <= 6);
  assert.deepEqual(seen[0].input.household, candidate.household.strata, "the household pass did not receive Fibre's strata");
  assert.equal(candidate.entryAge, Number(candidate.reGenesisAt.slice(0, 4)) - Number(candidate.civil.birthDate.slice(0, 4)) - (candidate.reGenesisAt.slice(5, 10) < "03-09" ? 1 : 0));
});

test("Fibre fixes each household's strata, consistent with the given name, and spread across a cohort", () => {
  const muslim = householdStrataFor({ threadId: "thr_h", seed: "s", name: "Hawa Kedir", languages: ["Oromo"] });
  assert.ok(["Muslim", "Ethiopian Orthodox", "Protestant (P'ente)"].includes(muslim.faith));
  let muslims = 0;
  for (let i = 0; i < 40; i += 1) if (householdStrataFor({ threadId: `thr_${i}`, seed: "s", name: "Ibrahim Seid" }).faith === "Muslim") muslims += 1;
  assert.ok(muslims >= 28, `an Ibrahim was Muslim in ${muslims}/40 households`);
  const cohort = Array.from({ length: 16 }, (_, i) => householdStrataFor({ threadId: `thr_${i}`, seed: "s", name: "Chaltu Gemechu", languages: ["Oromo"], cityKey: "ET/Addis Ababa" }));
  // A city's sub-cities come from its data; a city with none fixes none.
  assert.equal(householdStrataFor({ threadId: "thr_x", seed: "s", name: "Nino Beridze", cityKey: "GE/Tbilisi" }).subCity, null);
  for (const key of ["faith", "class", "structure", "subCity"]) assert.ok(new Set(cohort.map((h) => h[key])).size >= 3, `${key} did not spread`);
  assert.ok(cohort.every((h) => h.parentsOccupations.father !== h.parentsOccupations.mother));
});

test("a life keeps at most six core memories, those that moved the Body most, one per window", () => {
  const memories = Array.from({ length: 30 }, (_, i) => ({ memoryRef: `m${i}`, windowId: `w${i % 10}`, order: i, salience: (i % 7) / 7 }));
  const core = chooseCore(memories);
  assert.equal(core.size, 6);
  const windows = memories.filter((m) => core.has(m.memoryRef)).map((m) => m.windowId);
  assert.equal(new Set(windows).size, 6);
  assert.ok(memories.filter((m) => core.has(m.memoryRef)).every((m) => m.salience >= 0.3));
  assert.equal(chooseCore(memories.map((m) => ({ ...m, salience: 0.1 }))).size, 0);
  assert.deepEqual([0.9, 0.5, 0.1].map(clarityOf), ["vivid", "clear", "faint"]);
});

test("a text cut off at its cap, or a stray token of another script, is caught and the stray token trimmed", () => {
  const schema = { type: "object", properties: { home: { type: "string", maxLength: 12 }, note: { type: "string", maxLength: 40 },
    name: { type: "string", maxLength: 40 } } };
  const quality = { truncated: [], foreignScript: [] };
  const out = qualityOf({ home: "a small yard", note: "The nearby streets hold small维修?", name: "ቤተልሔም" }, schema, quality, "household");
  assert.deepEqual(quality, { truncated: ["household.home"], foreignScript: ["household.note"] });
  assert.equal(out.note, "The nearby streets hold small");
  assert.equal(out.name, "ቤተልሔም", "Ethiopic script is not foreign here");
});

test("each household's grown-ups have their own spare-time things, by its faith and class, spread across a cohort", async () => {
  const { householdPastimesFor } = await import("../src/childhood-affordances.mjs");
  const poorMuslim = householdPastimesFor({ threadId: "thr_a", seed: "s", strata: { faith: "Muslim", class: "poor" } });
  assert.equal(poorMuslim.length, 6);
  assert.ok(!poorMuslim.some((p) => /choir|gospel|qene|tella|Bible|camera|bicycle|car engine/u.test(p)));
  const football = Array.from({ length: 40 }, (_, i) => householdPastimesFor({ threadId: `thr_${i}`, seed: "s", strata: { faith: "Ethiopian Orthodox", class: "working" } }))
    .filter((list) => list.some((p) => /football|English league/u.test(p))).length;
  assert.ok(football < 20, `football reached ${football}/40 households`);
});

test("each childhood has its own world of particular pursuits, reachable by its faith and class", async () => {
  const { localAffordancesFor } = await import("../src/childhood-affordances.mjs");
  const strata = (faith, klass) => ({ faith, class: klass });
  const a = localAffordancesFor({ threadId: "thr_a", seed: "s", strata: strata("Muslim", "poor") }).map((x) => x.what);
  const b = localAffordancesFor({ threadId: "thr_b", seed: "s", strata: strata("Ethiopian Orthodox", "comfortable") }).map((x) => x.what);
  assert.equal(a.length, 10);
  assert.ok(a.filter((w) => b.includes(w)).length < 8, "two childhoods had the same world");
  assert.ok(!a.some((w) => /piano|zema|gospel|telescope/u.test(w)), "a poor Muslim household reached a piano, zema, gospel or a telescope");
});

test("a self-image rests on a memory that moved it and names someone that memory holds, or the Mind stays silent", () => {
  const episodes = [
    { episodeId: "ep_1", people: ["Tolosa"], observableAction: "Tolosa counted the money twice at the stall", happenings: [] },
    { episodeId: "ep_2", people: ["Hiwot"], observableAction: "a quiet afternoon", happenings: [{ happened: "credited", to: "self", by: "Hiwot", struck: null }] },
  ];
  const memories = [
    { memoryRef: "mem_1", episodeRef: "ep_1", salience: 0.6, rememberedContent: "My uncle at the stall", rememberedMeaning: null },
    { memoryRef: "mem_2", episodeRef: "ep_2", salience: 0.1, rememberedContent: "Hiwot praised my drawing", rememberedMeaning: "the story of Abebe stayed with me" },
  ];
  const item = (over) => ({ claim: "I look after my own first", figure: "Tolosa", stance: "like", provenanceKind: "relational", sourceMemoryRefs: ["mem_1"], ...over });
  const kept = groundedIdentifications([
    item(),
    item({ claim: "I am like Hiwot", figure: "Hiwot", sourceMemoryRefs: ["mem_2"] }), // only a faint memory
    item({ claim: "I am like Abebe in the story", figure: "Abebe", provenanceKind: "intellectual_formation", sourceMemoryRefs: ["mem_2", "mem_1"] }), // named only in a faint memory
    item({ claim: "I am not like Getachew", figure: "Getachew", stance: "not_like" }), // no memory names him
    item({ claim: "I don't give up", figure: null, stance: null, provenanceKind: "historical_experienced" }),
    item({ claim: "I look after my own first.", figure: "Tolosa" }), // the same claim again
    item({ claim: "I belong to no one", figure: null, stance: null, sourceMemoryRefs: ["mem_9"] }), // cites nothing that exists
  ], { memories, episodes });
  assert.deepEqual(kept.map((i) => i.claim), ["I look after my own first", "I don't give up"]);
  assert.deepEqual(groundedIdentifications([item({ sourceMemoryRefs: ["mem_2"] })], { memories, episodes }), []);
});

test("what befalls a child is Fibre's fact: by age, more often in a poorer or strained household, rarely nothing for long", () => {
  const lives = (strata) => Array.from({ length: 120 }, (_, i) => lifeWindows(30).flatMap((window) => befallsFor({ threadId: `thr_${i}`, seed: "s", window, strata })));
  const poor = lives({ class: "poor", structure: "single mother" }), comfortable = lives({ class: "comfortable", structure: "two parents" });
  const mean = (all) => all.reduce((n, life) => n + life.length, 0) / all.length;
  assert.ok(mean(poor) > mean(comfortable) * 1.3, `poor ${mean(poor)} vs comfortable ${mean(comfortable)}`);
  assert.ok(mean(comfortable) >= 4 && mean(poor) <= 14, "a childhood without hardship, or one made of nothing else");
  assert.ok(poor.filter((life) => life.length === 0).length === 0, "a whole childhood with nothing hard in it");
  // By age: no schoolyard tormentor at 30, no unrequited longing at 7.
  const early = befallsFor({ threadId: "thr_age", seed: "s", window: { windowId: "w", minAge: 6, maxAge: 7.5 } });
  assert.ok(early.every((b) => BEFALLS.find((x) => x.kind === b.kind).ages[0] <= 7.5));
  const kinds = new Set(poor.flat().map((b) => b.kind));
  assert.equal(kinds.size, BEFALLS.length, "some kind of hardship never befell anyone");
  assert.deepEqual(befallsFor({ threadId: "thr_1", seed: "s", window: lifeWindows(30)[2], strata: { class: "poor" } }),
    befallsFor({ threadId: "thr_1", seed: "s", window: lifeWindows(30)[2], strata: { class: "poor" } }), "not deterministic");
});

test("each household member's hours at home are authored as data, in the venue-schedule shape, never derived from a role in code", () => {
  const member = CHILDHOOD_SCHEMAS.household.properties.members.items;
  assert.ok(member.required.includes("presenceWindows"));
  const window = member.properties.presenceWindows.items;
  assert.deepEqual(window.required, ["days", "from", "to"]);
  assert.ok(new RegExp(window.properties.from.pattern, "u").test("05:30"));
  assert.ok(!new RegExp(window.properties.to.pattern, "u").test("25:00"));
});
