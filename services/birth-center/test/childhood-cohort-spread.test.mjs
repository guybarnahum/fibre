import assert from "node:assert/strict";
import test from "node:test";
import { householdStrataFor } from "../src/childhood-life-course.mjs";
import { householdPastimesFor, householdWorkFor, localAffordancesFor } from "../src/childhood-affordances.mjs";

// A cohort is drawn as a neighbourhood is (gap 3, Dec 25): what earlier
// childhoods were dealt comes after what none was.
test("a cohort of eight spreads what is around, pastimes and trades: nothing is dealt three times", () => {
  const seed = "2026-12-28T04:00:00.000Z";
  const dealt = { around: new Map(), pastimes: new Map(), work: new Map() };
  const add = (map, items) => items.forEach((item) => map.set(item, (map.get(item) ?? 0) + 1));
  for (let i = 0; i < 8; i += 1) {
    const threadId = `thr_cohort_${i}`, strata = householdStrataFor({ threadId, seed, name: `Aster Kidane ${i}` });
    add(dealt.around, localAffordancesFor({ threadId, seed, strata, dealt: dealt.around }).map((a) => a.what));
    add(dealt.pastimes, householdPastimesFor({ threadId, seed, strata, dealt: dealt.pastimes }));
    add(dealt.work, householdWorkFor({ threadId, seed, strata, dealt: dealt.work }));
  }
  for (const [kind, map] of Object.entries(dealt)) {
    assert.ok(Math.max(...map.values()) <= 2, `${kind} dealt ${Math.max(...map.values())} times in a cohort of eight`);
  }
});
