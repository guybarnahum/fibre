// Pre-fill the offline Library store (.fibre/library/library.sqlite) from fixed,
// Thread-blind open-licence sources (ADR-0042 L-3/L-4):
//   - Wikipedia (CC BY-SA 4.0, kind: "article") — fixed modern seeds + link closure
//   - Global Voices (CC BY 3.0, kind: "news") — per-post open-licence verified news
//   - Stack Exchange (CC BY-SA 4.0, kind: "discussion") — multi-perspective debates on
//     sci-fi, movies, literature, philosophy, worldbuilding, music & practical crafts
//   - Wikisource (Public Domain, kind: "play") — stage plays & dramatic dialogue
//   - arXiv (CC0 1.0, kind: "abstract") — modern science & engineering abstracts
// Rehearsals read this store offline and never fetch.
//
//   npm run library:fill -- [--db .fibre/library/library.sqlite] [--depth 1]
//     [--max-articles 60] [--max-news 30] [--max-discussions 30] [--max-plays 10]
//     [--max-abstracts 18] [--no-wikipedia] [--no-news] [--no-discussions]
//     [--no-plays] [--no-abstracts]
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { openLibraryStore } from "../../integrations/library/library-store.mjs";
import { fillWikipediaFromSeeds } from "../../integrations/library/wikipedia.mjs";
import { fillGlobalVoices } from "../../integrations/library/global-voices.mjs";
import { fillStackExchange } from "../../integrations/library/stack-exchange.mjs";
import { fillWikisourcePlays } from "../../integrations/library/wikisource-plays.mjs";
import { fillPublicDomainReviewEssays } from "../../integrations/library/public-domain-review.mjs";
import { fillArxivAbstracts } from "../../integrations/library/arxiv.mjs";

const ROOT = resolve(new URL("../..", import.meta.url).pathname);
const DEFAULT_DB = join(ROOT, ".fibre", "library", "library.sqlite");
const USAGE = "usage: library:fill -- [--db <path>] [--depth 1] [--max-articles 60] [--max-news 30] [--max-discussions 30] [--max-plays 10] [--max-essays 12] [--max-abstracts 18] [--no-wikipedia] [--no-news] [--no-discussions] [--no-plays] [--no-essays] [--no-abstracts]";

// Fixed, Thread-blind modern-world seed articles spanning art, cinema, music,
// craft, food, cities, science, economics, and sport (ADR-0042).
export const FIXED_WIKIPEDIA_SEEDS = Object.freeze([
  // Arts, cinema, music, design & storytelling
  "Ethio-jazz",
  "Street photography",
  "Film editing",
  "Animation",
  "Science fiction",
  "Improvisational theatre",
  "Typography",
  "Vernacular architecture",
  "Ceramic art",
  "Go (game)",
  // Food, ecology & living systems
  "Coffee production in Ethiopia",
  "Fermentation in food processing",
  "Teff",
  "Agroforestry",
  "Coral reef restoration",
  "Mycorrhiza",
  // Cities, transport & engineering
  "Addis Ababa Light Rail",
  "Bus rapid transit",
  "Urban heat island",
  "Geothermal power",
  "Microgrid",
  "Open-source hardware",
  "Acoustics",
  // Science, health, economics & public life
  "mRNA vaccine",
  "Circadian rhythm",
  "East African Rift",
  "Mobile money",
  "Cooperative",
  "Community radio",
  "Long-distance running",
]);

function parseArgs(argv) {
  const opts = {
    db: DEFAULT_DB,
    depth: 1,
    maxArticles: 60,
    maxNews: 30,
    maxDiscussions: 30,
    maxPlays: 10,
    maxEssays: 12,
    maxAbstracts: 18,
    wikipedia: true,
    news: true,
    discussions: true,
    plays: true,
    essays: true,
    abstracts: true,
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
    else if (arg === "--max-discussions") opts.maxDiscussions = Number(argv[++i]);
    else if (arg.startsWith("--max-discussions=")) opts.maxDiscussions = Number(arg.slice(18));
    else if (arg === "--max-plays") opts.maxPlays = Number(argv[++i]);
    else if (arg.startsWith("--max-plays=")) opts.maxPlays = Number(arg.slice(12));
    else if (arg === "--max-essays") opts.maxEssays = Number(argv[++i]);
    else if (arg.startsWith("--max-essays=")) opts.maxEssays = Number(arg.slice(13));
    else if (arg === "--max-abstracts") opts.maxAbstracts = Number(argv[++i]);
    else if (arg.startsWith("--max-abstracts=")) opts.maxAbstracts = Number(arg.slice(16));
    else if (arg === "--no-wikipedia") opts.wikipedia = false;
    else if (arg === "--no-news") opts.news = false;
    else if (arg === "--no-discussions") opts.discussions = false;
    else if (arg === "--no-plays") opts.plays = false;
    else if (arg === "--no-essays") opts.essays = false;
    else if (arg === "--no-abstracts") opts.abstracts = false;
    else throw new TypeError(USAGE);
  }
  if (!Number.isInteger(opts.depth) || opts.depth < 0 || opts.depth > 2) throw new TypeError("--depth must be 0, 1, or 2");
  if (!(opts.maxArticles > 0) || !(opts.maxNews > 0) || !(opts.maxDiscussions > 0) || !(opts.maxPlays > 0) || !(opts.maxEssays > 0) || !(opts.maxAbstracts > 0)) {
    throw new TypeError(USAGE);
  }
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
      console.log(`Wikipedia (CC BY-SA 4.0, article): admitted=${wiki.admitted.length}, skipped=${wiki.skipped.length}, leads resolved=${wiki.leadResolution.resolved}, unheld=${wiki.leadResolution.unheld}`);
    }
    if (opts.news) {
      const gv = await fillGlobalVoices({
        store,
        pages: [1, 2, 3],
        perPage: 20,
        maxPosts: opts.maxNews,
      });
      console.log(`Global Voices (CC BY 3.0, news): admitted=${gv.admitted.length}, rejected=${gv.rejected.length}`);
      for (const r of gv.rejected.slice(0, 5)) console.log(`  rejected: ${r.reason} (${r.url})`);
    }
    if (opts.discussions) {
      const se = await fillStackExchange({ store, maxDiscussions: opts.maxDiscussions });
      console.log(`Stack Exchange (CC BY-SA, discussion): admitted=${se.admitted.length}, rejected=${se.rejected.length}`);
    }
    if (opts.plays) {
      const pl = await fillWikisourcePlays({ store, maxPlays: opts.maxPlays });
      console.log(`Wikisource (Public Domain, play): admitted=${pl.admitted.length}, skipped=${pl.skipped.length}`);
    }
    if (opts.essays) {
      const es = await fillPublicDomainReviewEssays({ store, maxEssays: opts.maxEssays });
      console.log(`Public Domain Review (CC BY-SA, essay): admitted=${es.admitted.length}, rejected=${es.rejected.length}`);
    }
    if (opts.abstracts) {
      const ax = await fillArxivAbstracts({ store, maxAbstracts: opts.maxAbstracts });
      console.log(`arXiv (CC0 1.0, abstract): admitted=${ax.admitted.length}`);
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
