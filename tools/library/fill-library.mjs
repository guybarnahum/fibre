// Pre-fill the offline Library store (.fibre/library/library.sqlite) from fixed,
// Thread-blind open-licence sources (ADR-0042 L-3): Wikipedia (CC BY-SA 4.0)
// seed articles + bounded link closure, and Global Voices (CC BY 3.0) news with
// per-post licence verification. Rehearsals read this store offline and never fetch.
//
//   npm run library:fill -- [--db .fibre/library/library.sqlite] [--depth 1]
//     [--max-articles 60] [--max-news 30] [--no-wikipedia] [--no-news]
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { openLibraryStore } from "../../integrations/library/library-store.mjs";
import { fillWikipediaFromSeeds } from "../../integrations/library/wikipedia.mjs";
import { fillGlobalVoices } from "../../integrations/library/global-voices.mjs";

const ROOT = resolve(new URL("../..", import.meta.url).pathname);
const DEFAULT_DB = join(ROOT, ".fibre", "library", "library.sqlite");
const USAGE = "usage: library:fill -- [--db <path>] [--depth 1] [--max-articles 60] [--max-news 30] [--no-wikipedia] [--no-news]";

// Fixed, Thread-blind modern-world seed articles across diverse ordinary domains.
// Never derived from any Thread's interests, memories, or requests (ADR-0042).
export const FIXED_WIKIPEDIA_SEEDS = Object.freeze([
  // Cities, transport & infrastructure
  "Addis Ababa Light Rail",
  "Bus rapid transit",
  "Urban heat island",
  "Geothermal power",
  "Microgrid",
  // Agriculture, food & ecology
  "Coffee production in Ethiopia",
  "Teff",
  "Agroforestry",
  "Desalination",
  "Coral reef restoration",
  // Computing, engineering & craft
  "Distributed ledger",
  "Open-source hardware",
  "Bridge engineering",
  "Typography",
  "Acoustics",
  // Medicine, biology & earth sciences
  "mRNA vaccine",
  "Circadian rhythm",
  "East African Rift",
  "Mycorrhiza",
  // Economics, trade & public life
  "Mobile money",
  "Cooperative",
  "Public library",
  "Community radio",
  // Arts, design & sport
  "Ethio-jazz",
  "Street photography",
  "Vernacular architecture",
  "Long-distance running",
]);

function parseArgs(argv) {
  const opts = {
    db: DEFAULT_DB,
    depth: 1,
    maxArticles: 60,
    maxNews: 30,
    wikipedia: true,
    news: true,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--db") opts.db = resolve(argv[++i]);
    else if (arg.startsWith("--db=")) opts.db = resolve(arg.slice(5));
    else if (arg === "--depth") opts.depth = Number(argv[++i]);
    else if (arg.startsWith("--depth=")) opts.depth = Number(arg.slice(8));
    else if (arg === "--max-articles") opts.maxArticles = Number(argv[++i]);
    else if (arg.startsWith("--max-articles=")) opts.maxArticles = Number(arg.slice(15));
    else if (arg === "--max-news") opts.maxNews = Number(argv[++i]);
    else if (arg.startsWith("--max-news=")) opts.maxNews = Number(arg.slice(11));
    else if (arg === "--no-wikipedia") opts.wikipedia = false;
    else if (arg === "--no-news") opts.news = false;
    else throw new TypeError(USAGE);
  }
  if (!Number.isInteger(opts.depth) || opts.depth < 0 || opts.depth > 2) throw new TypeError("--depth must be 0, 1, or 2");
  if (!(opts.maxArticles > 0) || !(opts.maxNews > 0)) throw new TypeError(USAGE);
  return opts;
}

async function main(argv) {
  const opts = parseArgs(argv);
  const store = openLibraryStore(opts.db);
  try {
    console.log(`Library store: ${opts.db}`);
    if (opts.wikipedia) {
      const wiki = await fillWikipediaFromSeeds({
        store,
        seeds: FIXED_WIKIPEDIA_SEEDS,
        depth: opts.depth,
        maxLinksPerSeed: 3,
        maxArticles: opts.maxArticles,
      });
      console.log(`Wikipedia (CC BY-SA 4.0): admitted=${wiki.admitted.length}, skipped=${wiki.skipped.length}, leads resolved=${wiki.leadResolution.resolved}, unheld=${wiki.leadResolution.unheld}`);
    }
    if (opts.news) {
      const gv = await fillGlobalVoices({
        store,
        pages: [1, 2, 3],
        perPage: 20,
        maxPosts: opts.maxNews,
      });
      console.log(`Global Voices (CC BY 3.0): admitted=${gv.admitted.length}, rejected=${gv.rejected.length}`);
      for (const r of gv.rejected.slice(0, 5)) console.log(`  rejected: ${r.reason} (${r.url})`);
    }
    const s = store.stats();
    console.log(`Store totals: ${s.totalWorks} works (${JSON.stringify(s.worksByKind)}), ${s.totalEditions} editions (${(s.totalEditionBytes / 1024).toFixed(1)} KiB), ${s.fetchLogEntries} fetch_log rows`);
  } finally {
    store.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch((error) => {
    process.stderr.write(`Library fill: ${error?.message ?? error}\n`);
    process.exitCode = 1;
  });
}
