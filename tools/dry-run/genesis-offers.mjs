// Dry run (ADR-0053): what a childhood is offered, v3 against v4. For a cohort
// of births (seeded like the development plan: 14 windows from age 6 to the
// entry age, 9 offers each), the share of offers in each domain of life, the
// share of claim and argument scenes, and how many domains a life is offered.
// $0: no model call; offers only, not what a life makes of them.
//
//   node tools/dry-run/genesis-offers.mjs [--births 88]
import { pathToFileURL } from "node:url";
import { sampleEventStructuresV3 } from "#services/world-kernel/src/genesis-event-structure-pool.mjs";
import { GENESIS_EVENT_STRUCTURE_POOL_V4, LIFE_DOMAINS, sampleEventStructuresV4 } from "#services/world-kernel/src/genesis-life-structures.mjs";

const WINDOWS = 14, START = 6;
const DOMAIN = new Map(GENESIS_EVENT_STRUCTURE_POOL_V4.map((item) => [item.structure.structureId, item.domain]));
export const windowsFor = (entryAge) => Array.from({ length: WINDOWS }, (_, i) => ({
  minAge: Number((START + (i * (entryAge - START)) / WINDOWS).toFixed(4)),
  maxAge: Number((START + ((i + 1) * (entryAge - START)) / WINDOWS - 0.0001).toFixed(4)),
}));
// Ages drawn from the stratum, as the design proposes (18–45).
export const entryAgeFor = (index, varied) => varied ? 18 + ((index * 7919) % 28) : 22;

export function offersOf({ births = 88, varied = false, version }) {
  const lives = [];
  for (let b = 0; b < births; b += 1) {
    const entryAge = version === "v3" ? 22 : entryAgeFor(b, varied);
    const offers = windowsFor(entryAge).flatMap((range, w) => {
      const seed = `dryrun:birth_${b}:structures:window_${w}`;
      const picked = version === "v3" ? sampleEventStructuresV3(undefined, range, { seed, count: 9 })
        : sampleEventStructuresV4(undefined, range, { seed, count: 9 });
      return picked.map((item) => DOMAIN.get(item.structure.structureId));
    });
    lives.push({ entryAge, offers });
  }
  const all = lives.flatMap((life) => life.offers);
  const share = Object.fromEntries(LIFE_DOMAINS.map((d) => [d, Math.round(1000 * all.filter((x) => x === d).length / all.length) / 10]));
  const domainsPerLife = lives.map((life) => new Set(life.offers).size);
  return { births, offers: all.length, reasoningShare: share.reasoning, share,
    domainsPerLife: { min: Math.min(...domainsPerLife), mean: Math.round(10 * domainsPerLife.reduce((a, b) => a + b, 0) / births) / 10 } };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const argv = process.argv.slice(2);
  const births = Number(argv[argv.indexOf("--births") + 1] || 88) || 88;
  const v3 = offersOf({ births, version: "v3" });
  const v4 = offersOf({ births, version: "v4" });
  const v4varied = offersOf({ births, varied: true, version: "v4" });
  const row = (label, r) => `${label.padEnd(22)} reasoning ${String(r.reasoningShare).padStart(5)}%  domains per life ${r.domainsPerLife.mean} (min ${r.domainsPerLife.min})`;
  console.log(`Genesis offers dry run (ADR-0053): ${births} births × 14 windows × 9 offers\n`);
  console.log(row("v3 (entry 22)", v3)); console.log(row("v4 (entry 22)", v4)); console.log(row("v4 (entry 18–45)", v4varied));
  console.log("\nshare of offers by domain, v3 → v4:");
  for (const d of LIFE_DOMAINS) console.log(`  ${d.padEnd(20)} ${String(v3.share[d]).padStart(5)}% → ${String(v4.share[d]).padStart(5)}%`);
}
