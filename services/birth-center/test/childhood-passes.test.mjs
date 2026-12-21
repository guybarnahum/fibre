import assert from "node:assert/strict";
import test from "node:test";
import { composeChildhood } from "../src/childhood-passes.mjs";
import { birthDateFor, entryAgeFor, householdStrataFor, lifeWindows, planLifeCourse, temperamentOf } from "../src/childhood-life-course.mjs";
import { chooseCore } from "../src/childhood-passes.mjs";
import { fakeAdapter } from "../../../tools/population-lab/childhood-lab.mjs";

// ADR-0053: Fibre fixes the facts of a childhood; the model realizes them,
// never seeing the genome.
const genes = [{ family: "exploration", positions: { gain: 0.6 } }, { family: "social_contact", positions: { gain: -0.4 } },
  { family: "mastery_itch", positions: { gain: 0.5 } }];
const thread = { threadId: "thr_childhood_test", identity: { name: "Selam Tadesse", sex: "female", birthDate: "2004-03-09",
  birthPlace: { displayName: "Addis Ababa, Ethiopia" }, languages: ["Amharic", "English"], culture: ["Addis Ababa"] },
  genome: { urgeProjection: genes } };

test("the life course is Fibre's: entry age in the stratum, 14 windows, offers across domains, taken by temperament, witnessed", () => {
  const age = entryAgeFor({ threadId: "thr_a", seed: "s" });
  assert.ok(age >= 18 && age <= 45);
  assert.equal(birthDateFor({ civilBirthDate: "2004-08-20", entryAge: 37, reGenesisAt: "2026-12-21T00:00:00Z" }), "1989-08-20");
  assert.equal(birthDateFor({ civilBirthDate: "2004-12-30", entryAge: 30, reGenesisAt: "2026-12-21T00:00:00Z" }), "1995-12-30");
  assert.equal(lifeWindows(40).length, 14);
  const plan = planLifeCourse({ threadId: "thr_a", seed: "s", entryAge: 30, urgeProjection: genes });
  assert.ok(plan.windows.every((w) => w.taken.length === 4 && w.offered.length === 9));
  assert.deepEqual(plan, planLifeCourse({ threadId: "thr_a", seed: "s", entryAge: 30, urgeProjection: genes }), "not deterministic");
  assert.ok(temperamentOf(genes).pursuit > 1 && temperamentOf(genes).friendship < 1);
  // Temperament shifts what a life takes up, over many lives.
  const share = (urgeProjection, domain) => {
    let n = 0, all = 0;
    for (let i = 0; i < 40; i += 1) for (const w of planLifeCourse({ threadId: `thr_${i}`, seed: "s", entryAge: 30, urgeProjection }).windows) {
      for (const t of w.taken) { all += 1; if (t.domain === domain) n += 1; }
    }
    return n / all;
  };
  assert.ok(share([{ family: "social_contact", positions: { gain: 0.9 } }], "friendship") > share([{ family: "social_contact", positions: { gain: -0.9 } }], "friendship"));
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
  assert.equal(candidate.episodes.length, 56);
  assert.ok(candidate.episodes.every((e) => e.domain && e.structureRef));
  assert.ok(candidate.household.members.length >= 2);
  assert.equal(candidate.civil.birthDate.slice(5), "03-09");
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
  const cohort = Array.from({ length: 16 }, (_, i) => householdStrataFor({ threadId: `thr_${i}`, seed: "s", name: "Chaltu Gemechu", languages: ["Oromo"] }));
  for (const key of ["faith", "class", "structure", "subCity"]) assert.ok(new Set(cohort.map((h) => h[key])).size >= 3, `${key} did not spread`);
  assert.ok(cohort.every((h) => h.parentsOccupations.father !== h.parentsOccupations.mother));
});

test("a life keeps at most six core memories, the most salient, one per window", () => {
  const memories = Array.from({ length: 30 }, (_, i) => ({ memoryRef: `m${i}`, windowId: `w${i % 10}`, order: i,
    salience: i % 3 === 0 ? "high" : i % 3 === 1 ? "medium" : "low" }));
  const core = chooseCore(memories);
  assert.equal(core.size, 6);
  const windows = memories.filter((m) => core.has(m.memoryRef)).map((m) => m.windowId);
  assert.equal(new Set(windows).size, 6);
  assert.equal(chooseCore(memories.map((m) => ({ ...m, salience: "low" }))).size, 0);
});

// Passions are not assigned: the world offers particular things, the child's
// leanings choose what it tries, and how it goes, through the Body, decides
// whether it comes back.
test("each childhood has its own world of particular pursuits, reachable by its faith and class", async () => {
  const { localAffordancesFor } = await import("../src/childhood-affordances.mjs");
  const strata = (faith, klass) => ({ faith, class: klass });
  const a = localAffordancesFor({ threadId: "thr_a", seed: "s", strata: strata("Muslim", "poor") }).map((x) => x.what);
  const b = localAffordancesFor({ threadId: "thr_b", seed: "s", strata: strata("Ethiopian Orthodox", "comfortable") }).map((x) => x.what);
  assert.equal(a.length, 10);
  assert.ok(a.filter((w) => b.includes(w)).length < 8, "two childhoods had the same world");
  assert.ok(!a.some((w) => /piano|zema|gospel|telescope/u.test(w)), "a poor Muslim household reached a piano, zema, gospel or a telescope");
});

test("what a child tries follows its leanings; whether it comes back follows how it went, through the Body", async () => {
  const { CHILDHOOD_AFFORDANCES, affordanceTried } = await import("../src/childhood-affordances.mjs");
  const { createLifeCourse } = await import("../src/childhood-life-course.mjs");
  const tries = (leanings) => {
    const kinds = { making: 0, social: 0 };
    for (let i = 0; i < 200; i += 1) {
      const tried = affordanceTried({ around: CHILDHOOD_AFFORDANCES, leanings, seed: `s${i}` });
      for (const tag of tried.tags) if (tag in kinds) kinds[tag] += 1;
    }
    return kinds;
  };
  assert.ok(tries({ mastery_itch: 0.9, social_contact: -0.9 }).making > tries({ mastery_itch: -0.9, social_contact: 0.9 }).making);
  const genes = (mastery, standing) => [{ family: "mastery_itch", positions: { gain: mastery, persistence: mastery } }, { family: "standing", positions: { gain: standing } }];
  const lasts = (urgeProjection, outcome) => {
    const course = createLifeCourse({ threadId: "thr_p", seed: "s", entryAge: 30, urgeProjection,
      around: [{ what: "a carpenter's workshop two doors down", tags: ["making"] }] });
    let pursuit = null;
    for (const window of course.windows) {
      const planned = course.next(window);
      const p = planned.taken.find((t) => t.pursuit)?.pursuit;
      if (p) pursuit = p;
      course.settle(window, p ? [{ pursuitRef: p.pursuitRef, ...outcome }] : []);
      if (pursuit && !course.pursuits().find((x) => x.pursuitRef === pursuit.pursuitRef).continuing) return false;
    }
    return pursuit !== null;
  };
  assert.equal(lasts(genes(0.5, 0), { progress: 1, regard: "credited" }), true, "a pursuit that went well and was praised did not last");
  assert.equal(lasts(genes(-0.5, 0.8), { progress: -1, regard: "corrected_publicly" }), false, "a pursuit that went badly and was mocked lasted for a child who cares how it stands");
});
