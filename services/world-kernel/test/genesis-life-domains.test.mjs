import assert from "node:assert/strict";
import test from "node:test";
import { GENESIS_EVENT_STRUCTURE_POOL_V3 } from "../src/genesis-event-structure-pool.mjs";
import { GENESIS_EVENT_STRUCTURE_POOL_V4, LIFE_DOMAINS, eventStructurePoolV4Digest, normalizeEventStructurePoolV4,
  sampleEventStructuresV4 } from "../src/genesis-life-structures.mjs";
import { offersOf } from "../../../tools/dry-run/genesis-offers.mjs";

// ADR-0053: a whole life is offered, not a script of reasoning tests.
test("pool v4 keeps every v3 structure, names a life domain for each, and adds a whole life", () => {
  const entries = normalizeEventStructurePoolV4();
  for (const item of GENESIS_EVENT_STRUCTURE_POOL_V3) assert.ok(entries.some((e) => e.structure.structureId === item.structure.structureId));
  assert.ok(entries.every((e) => LIFE_DOMAINS.includes(e.domain)));
  for (const domain of LIFE_DOMAINS) assert.ok(entries.some((e) => e.domain === domain), `no structure opens ${domain}`);
  assert.ok(entries.some((e) => e.structure.developmentalRange.maxAge >= 45), "an adult life of 45 is not offered");
  assert.match(eventStructurePoolV4Digest(), /^sha256:[0-9a-f]{64}$/u);
});

test("a window's offer spreads across domains, holds at most one reasoning scene, and is deterministic", () => {
  for (const [minAge, maxAge] of [[6, 7.1], [12, 13.1], [30, 32.8]]) {
    const offer = sampleEventStructuresV4(undefined, { minAge, maxAge }, { seed: `t:${minAge}`, count: 9 });
    assert.equal(offer.length, 9);
    assert.ok(offer.filter((e) => e.domain === "reasoning").length <= 1);
    const counts = new Map(); for (const e of offer) counts.set(e.domain, (counts.get(e.domain) ?? 0) + 1);
    assert.ok(Math.max(...counts.values()) <= 2, "one domain filled the window");
    assert.deepEqual(offer.map((e) => e.structure.structureId),
      sampleEventStructuresV4(undefined, { minAge, maxAge }, { seed: `t:${minAge}`, count: 9 }).map((e) => e.structure.structureId));
  }
});

test("over a cohort, claim and argument scenes fall from over a third of offers to under a tenth", () => {
  const v3 = offersOf({ births: 16, version: "v3" }), v4 = offersOf({ births: 16, varied: true, version: "v4" });
  assert.ok(v3.reasoningShare > 30, `v3 reasoning ${v3.reasoningShare}%`);
  assert.ok(v4.reasoningShare < 10, `v4 reasoning ${v4.reasoningShare}%`);
  assert.ok(v4.domainsPerLife.min >= 15);
});
