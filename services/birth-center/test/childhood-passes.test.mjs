import assert from "node:assert/strict";
import test from "node:test";
import { composeChildhood } from "../src/childhood-passes.mjs";
import { birthDateFor, entryAgeFor, lifeWindows, planLifeCourse, temperamentOf } from "../src/childhood-life-course.mjs";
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
  assert.equal(candidate.entryAge, Number(candidate.reGenesisAt.slice(0, 4)) - Number(candidate.civil.birthDate.slice(0, 4)) - (candidate.reGenesisAt.slice(5, 10) < "03-09" ? 1 : 0));
});
