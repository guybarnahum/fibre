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
import { openLibraryStore } from "#integrations/library/library-store.mjs";
import { fillWikipediaFromSeeds } from "#integrations/library/wikipedia.mjs";
import { fillGlobalVoicesNewsstand } from "#integrations/library/global-voices.mjs";
import { fillStackExchange } from "#integrations/library/stack-exchange.mjs";
import { fillWikisourcePlays } from "#integrations/library/wikisource-plays.mjs";
import { fillWikisourceStories } from "#integrations/library/wikisource-stories.mjs";
import { fillPublicDomainReviewEssays } from "#integrations/library/public-domain-review.mjs";
import { fillArxivAbstracts } from "#integrations/library/arxiv.mjs";
import { FIXED_ART_WORKS } from "#integrations/library/art-seeds.mjs";
import { fillGroundedScreenings } from "#integrations/library/art-screening.mjs";
import { reasoningIntegrationFor, selectReasoningIntegration } from "#infra/deployments/routing/integration-selection.mjs";

const ROOT = resolve(new URL("../..", import.meta.url).pathname);
const DEFAULT_DB = join(ROOT, ".fibre", "library", "library.sqlite");
const DEFAULT_SCREENING_MODEL = "google:gemini-3.6-flash";
const USAGE = "usage: library:fill -- [--db <path>] [--depth 1] [--max-articles 80] [--max-art-works 72] [--max-news 25] [--max-culture-news 20] [--max-regional-news 20] [--max-discussions 64] [--max-plays 10] [--max-stories 38] [--max-essays 12] [--max-abstracts 18] [--news-only] [--stories-only] [--culture-only] [--screenings] [--max-screenings 72] [--screening-model google:gemini-3.6-flash] [--screening-concurrency 4] [--force-screenings] [--no-wikipedia] [--no-art-works] [--no-news] [--no-discussions] [--no-plays] [--no-stories] [--no-essays] [--no-abstracts]";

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
  // Practical craft, trade & applied knowledge (G1 / G3.3)
  "Copy editing",
  "Archival science",
  "Translation",
  "Double-entry bookkeeping",
  "Cartography",
  "Bookbinding",
  "Statistical inference",
  "Project management",
  "Technical writing",
  "Woodworking",
  "Solar photovoltaic system",
  "Water purification",
  // Ethiopian, African & Global South heritage & voices
  "Ge'ez script",
  "Kebra Nagast",
  "Tizita",
  "Azmari",
  "Addis Mercato",
  "Lalibela",
  "Kingdom of Aksum",
  "Timbuktu Manuscripts",
  "Swahili coast",
  "Great Zimbabwe",
  "African literature",
  "Andean textiles",
]);

function parseArgs(argv) {
  const opts = {
    db: DEFAULT_DB,
    depth: 1,
    maxArticles: 80,
    maxArtWorks: FIXED_ART_WORKS.length,
    maxNews: 25,
    maxCultureNews: 20,
    maxRegionalNews: 20,
    maxDiscussions: 64,
    maxPlays: 10,
    maxStories: 38,
    maxEssays: 12,
    maxAbstracts: 18,
    maxScreenings: FIXED_ART_WORKS.length,
    screeningModel: DEFAULT_SCREENING_MODEL,
    screeningConcurrency: 4,
    forceScreenings: false,
    wikipedia: true,
    artWorks: true,
    news: true,
    discussions: true,
    plays: true,
    stories: true,
    essays: true,
    abstracts: true,
    screenings: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--db") opts.db = resolve(argv[++i]);
    else if (arg.startsWith("--db=")) opts.db = resolve(arg.slice(5));
    else if (arg === "--depth") opts.depth = Number(argv[++i]);
    else if (arg.startsWith("--depth=")) opts.depth = Number(arg.slice(8));
    else if (arg === "--max-articles") opts.maxArticles = Number(argv[++i]);
    else if (arg.startsWith("--max-articles=")) opts.maxArticles = Number(arg.slice(15));
    else if (arg === "--max-art-works") opts.maxArtWorks = Number(argv[++i]);
    else if (arg.startsWith("--max-art-works=")) opts.maxArtWorks = Number(arg.slice(16));
    else if (arg === "--max-news") opts.maxNews = Number(argv[++i]);
    else if (arg.startsWith("--max-news=")) opts.maxNews = Number(arg.slice(11));
    else if (arg === "--max-culture-news") opts.maxCultureNews = Number(argv[++i]);
    else if (arg.startsWith("--max-culture-news=")) opts.maxCultureNews = Number(arg.slice(19));
    else if (arg === "--max-regional-news") opts.maxRegionalNews = Number(argv[++i]);
    else if (arg.startsWith("--max-regional-news=")) opts.maxRegionalNews = Number(arg.slice(20));
    else if (arg === "--max-discussions") opts.maxDiscussions = Number(argv[++i]);
    else if (arg.startsWith("--max-discussions=")) opts.maxDiscussions = Number(arg.slice(18));
    else if (arg === "--max-plays") opts.maxPlays = Number(argv[++i]);
    else if (arg.startsWith("--max-plays=")) opts.maxPlays = Number(arg.slice(12));
    else if (arg === "--max-stories") opts.maxStories = Number(argv[++i]);
    else if (arg.startsWith("--max-stories=")) opts.maxStories = Number(arg.slice(14));
    else if (arg === "--max-essays") opts.maxEssays = Number(argv[++i]);
    else if (arg.startsWith("--max-essays=")) opts.maxEssays = Number(arg.slice(13));
    else if (arg === "--max-abstracts") opts.maxAbstracts = Number(argv[++i]);
    else if (arg.startsWith("--max-abstracts=")) opts.maxAbstracts = Number(arg.slice(16));
    else if (arg === "--news-only") {
      opts.wikipedia = false; opts.artWorks = false; opts.discussions = false;
      opts.plays = false; opts.stories = false; opts.essays = false; opts.abstracts = false;
      opts.news = true;
    } else if (arg === "--stories-only") {
      opts.wikipedia = false; opts.artWorks = false; opts.news = false; opts.discussions = false;
      opts.plays = false; opts.essays = false; opts.abstracts = false;
      opts.stories = true;
    } else if (arg === "--culture-only") {
      opts.wikipedia = false; opts.artWorks = false; opts.plays = false; opts.essays = false; opts.abstracts = false;
      opts.news = true; opts.discussions = true; opts.stories = true;
    }
    else if (arg === "--screenings") opts.screenings = true;
    else if (arg === "--max-screenings") { opts.screenings = true; opts.maxScreenings = Number(argv[++i]); }
    else if (arg.startsWith("--max-screenings=")) { opts.screenings = true; opts.maxScreenings = Number(arg.slice(17)); }
    else if (arg === "--screening-model") opts.screeningModel = argv[++i];
    else if (arg.startsWith("--screening-model=")) opts.screeningModel = arg.slice(18);
    else if (arg === "--screening-concurrency") opts.screeningConcurrency = Number(argv[++i]);
    else if (arg.startsWith("--screening-concurrency=")) opts.screeningConcurrency = Number(arg.slice(24));
    else if (arg === "--force-screenings") opts.forceScreenings = true;
    else if (arg === "--no-wikipedia") opts.wikipedia = false;
    else if (arg === "--no-art-works") opts.artWorks = false;
    else if (arg === "--no-news") opts.news = false;
    else if (arg === "--no-discussions") opts.discussions = false;
    else if (arg === "--no-plays") opts.plays = false;
    else if (arg === "--no-stories") opts.stories = false;
    else if (arg === "--no-essays") opts.essays = false;
    else if (arg === "--no-abstracts") opts.abstracts = false;
    else throw new TypeError(USAGE);
  }
  if (!Number.isInteger(opts.depth) || opts.depth < 0 || opts.depth > 2) throw new TypeError("--depth must be 0, 1, or 2");
  if (!(opts.maxArticles > 0) || !(opts.maxArtWorks > 0) || !(opts.maxNews > 0) || opts.maxCultureNews < 0 || opts.maxRegionalNews < 0 || !(opts.maxDiscussions > 0) || !(opts.maxPlays > 0) || !(opts.maxStories > 0) || !(opts.maxEssays > 0) || !(opts.maxAbstracts > 0) || !(opts.maxScreenings > 0)) {
    throw new TypeError(USAGE);
  }
  return opts;
}

function createScreeningAdapter(spec) {
  const idx = String(spec ?? "").indexOf(":");
  if (idx <= 0 || idx === spec.length - 1) {
    throw new TypeError(`--screening-model must be <provider>:<model>, got ${spec}`);
  }
  const provider = spec.slice(0, idx);
  const model = spec.slice(idx + 1);
  return selectReasoningIntegration(reasoningIntegrationFor(provider, model, { maxOutputTokens: 6000 }), {
    environment: process.env,
  });
}

const CLEAR_LINE = "\r\u001b[2K";

function elapsedSeconds(sinceMs) {
  return `${((Date.now() - sinceMs) / 1000).toFixed(1)}s`;
}

function createFillProgress() {
  const interactive = process.stdout.isTTY === true;
  let transientVisible = false;
  let lastNonTtyAt = 0;

  const clear = () => {
    if (!interactive || !transientVisible) return;
    process.stdout.write(CLEAR_LINE);
    transientVisible = false;
  };

  const update = (text, { force = false } = {}) => {
    if (!interactive) {
      const now = Date.now();
      if (!force && now - lastNonTtyAt < 5_000) return;
      lastNonTtyAt = now;
      process.stdout.write(`  ${text}\n`);
      return;
    }
    const maxWidth = Number.isSafeInteger(process.stdout.columns) && process.stdout.columns > 4
      ? process.stdout.columns - 2
      : 110;
    const raw = `  ${text}`;
    const glyphs = [...raw];
    const visible = glyphs.length > maxWidth ? `${glyphs.slice(0, maxWidth - 1).join("")}…` : raw;
    process.stdout.write(`${CLEAR_LINE}${visible}`);
    transientVisible = true;
  };

  const finishLine = (text) => {
    clear();
    process.stdout.write(`${text}\n`);
  };

  return { clear, update, finishLine };
}

async function main(argv) {
  const opts = parseArgs(argv);
  const store = openLibraryStore(opts.db);
  const progress = createFillProgress();
  const runStartedAt = Date.now();
  const totalSteps = [
    opts.wikipedia, opts.artWorks, opts.news, opts.discussions,
    opts.plays, opts.stories, opts.essays, opts.abstracts, opts.screenings,
  ].filter(Boolean).length;
  let step = 0;
  const nextStep = (name, startDetail) => {
    step += 1;
    const startedAt = Date.now();
    const tag = `[${step}/${totalSteps}] ${name}`;
    progress.update(`${tag} · ${startDetail}`, { force: true });
    return {
      tag,
      startedAt,
      tick: (detail) => progress.update(`${tag} · ${detail} (${elapsedSeconds(startedAt)})`),
      done: (summary) => progress.finishLine(`${tag}: ${summary} (${elapsedSeconds(startedAt)})`),
    };
  };

  try {
    console.log(`Library store: ${opts.db}`);
    if (opts.wikipedia) {
      const s = nextStep("Wikipedia", `fetching up to ${opts.maxArticles} articles...`);
      const wiki = await fillWikipediaFromSeeds({
        store,
        seeds: FIXED_WIKIPEDIA_SEEDS,
        depth: opts.depth,
        maxLinksPerSeed: 3,
        maxArticles: opts.maxArticles,
        onProgress: ({ done, total, title, ok }) => s.tick(`${done}/${total} · ${ok ? title : `skip ${title}`}`),
      });
      s.done(`admitted=${wiki.admitted.length}, skipped=${wiki.skipped.length}, leads resolved=${wiki.leadResolution.resolved}, unheld=${wiki.leadResolution.unheld}`);
    }
    if (opts.artWorks) {
      const s = nextStep("Wikipedia Art Canon", `fetching up to ${opts.maxArtWorks} films & books...`);
      const art = await fillWikipediaFromSeeds({
        store,
        seeds: FIXED_ART_WORKS.slice(0, opts.maxArtWorks).map((w) => w.title),
        depth: 0,
        maxLinksPerSeed: 0,
        maxArticles: opts.maxArtWorks,
        onProgress: ({ done, total, title, ok }) => s.tick(`${done}/${total} · ${ok ? title : `skip ${title}`}`),
      });
      s.done(`admitted=${art.admitted.length}, skipped=${art.skipped.length}`);
      for (const sk of art.skipped.slice(0, 10)) console.log(`  skipped: ${sk.title} (${sk.reason})`);
    }
    if (opts.news) {
      const s = nextStep("Global Voices Newsstand", `fetching general(${opts.maxNews}) + culture(${opts.maxCultureNews}) + regional(${opts.maxRegionalNews})...`);
      const gv = await fillGlobalVoicesNewsstand({
        store,
        maxGeneral: opts.maxNews,
        maxCulture: opts.maxCultureNews,
        maxRegional: opts.maxRegionalNews,
        perPage: 20,
        onProgress: ({ stage, done, total, title }) => s.tick(`${stage} ${done}/${total}${title ? ` · ${title}` : ""}`),
      });
      s.done(`admitted=${gv.admitted.length} (general=${gv.generalCount}, culture=${gv.cultureCount}, regional=${gv.regionalCount}), rejected=${gv.rejected.length}`);
      for (const r of gv.rejected.slice(0, 5)) console.log(`  rejected: ${r.reason} (${r.url})`);
    }
    if (opts.discussions) {
      const s = nextStep("Stack Exchange", `fetching up to ${opts.maxDiscussions} discussions...`);
      const se = await fillStackExchange({
        store,
        maxDiscussions: opts.maxDiscussions,
        onProgress: ({ done, total, site, admitted, maxDiscussions }) => s.tick(`site ${done}/${total} (${site}) · ${admitted}/${maxDiscussions} admitted`),
      });
      s.done(`admitted=${se.admitted.length}, rejected=${se.rejected.length}`);
    }
    if (opts.plays) {
      const s = nextStep("Wikisource Plays", `fetching up to ${opts.maxPlays} plays...`);
      const pl = await fillWikisourcePlays({
        store,
        maxPlays: opts.maxPlays,
        onProgress: ({ done, total, admitted, title, ok }) => s.tick(`${done}/${total} (admitted ${admitted}) · ${ok ? title : `skip ${title}`}`),
      });
      s.done(`admitted=${pl.admitted.length}, skipped=${pl.skipped.length}`);
    }
    if (opts.stories) {
      const s = nextStep("Wikisource Stories", `fetching up to ${opts.maxStories} stories...`);
      const st = await fillWikisourceStories({
        store,
        maxStories: opts.maxStories,
        onProgress: ({ done, total, admitted, title, ok }) => s.tick(`${done}/${total} (admitted ${admitted}) · ${ok ? title : `skip ${title}`}`),
      });
      s.done(`admitted=${st.admitted.length}, skipped=${st.skipped.length}`);
      for (const sk of st.skipped.slice(0, 10)) console.log(`  skipped: ${sk.page} (${sk.reason})`);
    }
    if (opts.essays) {
      const s = nextStep("Public Domain Review", `fetching up to ${opts.maxEssays} essays...`);
      const es = await fillPublicDomainReviewEssays({
        store,
        maxEssays: opts.maxEssays,
        onProgress: ({ done, total, title, ok }) => s.tick(`${done}/${total} · ${ok ? title : `reject ${title}`}`),
      });
      s.done(`admitted=${es.admitted.length}, rejected=${es.rejected.length}`);
    }
    if (opts.abstracts) {
      const s = nextStep("arXiv Abstracts", `fetching ${opts.maxAbstracts} abstracts...`);
      const ax = await fillArxivAbstracts({ store, maxAbstracts: opts.maxAbstracts });
      s.done(`admitted=${ax.admitted.length}`);
    }
    if (opts.screenings) {
      const s = nextStep(`Grounded Screenings (${opts.screeningModel})`, `generating up to ${opts.maxScreenings} screenings...`);
      const modelAdapter = createScreeningAdapter(opts.screeningModel);
      const sc = await fillGroundedScreenings({
        store,
        artWorks: FIXED_ART_WORKS,
        modelAdapter,
        maxScreenings: opts.maxScreenings,
        concurrency: opts.screeningConcurrency,
        force: opts.forceScreenings,
        onProgress: ({ done, total, title, ok }) => s.tick(`${done}/${total} · ${ok ? "OK" : "FAIL"} ${title}`),
      });
      s.done(`admitted=${sc.admitted.length}, failed=${sc.failed.length}, alreadyHeld=${sc.skippedExisting}`);
      for (const f of sc.failed.slice(0, 5)) console.log(`  failed: ${f.title} (${f.reason})`);
    }
    const stats = store.stats();
    progress.finishLine(`Store totals (${elapsedSeconds(runStartedAt)}): ${stats.totalWorks} works (${JSON.stringify(stats.worksByKind)}), ${stats.totalEditions} editions (${(stats.totalEditionBytes / 1024).toFixed(1)} KiB), ${stats.fetchLogEntries} fetch_log rows`);
  } finally {
    progress.clear();
    store.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch((error) => {
    process.stderr.write(`Library fill: ${error?.message ?? error}\n`);
    process.exitCode = 1;
  });
}
