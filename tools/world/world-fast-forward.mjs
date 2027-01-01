// Rehearse the World locally, days at a time (Nov 28). A copy of a World
// snapshot (world:snapshot) lives on with the World's own processes, wired
// exactly as deployed (lived-world-processes.mjs), and real models; only
// time is virtual: the World's clock jumps to each moment it asked to wake.
// Each run starts again from the snapshot, so two runs differing in one thing
// (a model for one job, the organism policy, who rests) are two arms of an
// A/B. Evidence is Thread-private and stays in .fibre/fast-forward/; it is a
// rehearsal, never staging evidence.
//
//   npm run world:fast-forward -- [--days 1] [--snapshot <file>] [--label name]
//     [--route social.live-turn=openai:gpt-5.6-terra] [--policy <json>]
//     [--rest thr_a,thr_b] [--library .fibre/library/library.sqlite] [--max-cost 5]
import { copyFile, mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import { createWriteStream } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { traceWallClock } from "./wall-clock-trace.mjs";
import { fastForward, virtualAlarmDriver, worldClock } from "./world-time.mjs";
import { DEFAULT_CHECKPOINT_DAY, DEFAULT_MAX_DAY1_COST, collectCheckpointMetrics, evaluateCheckpointGate, evaluateSmokeGate, formatGateReport, parseExpectations } from "./rehearsal-gates.mjs";
import { runLayeredSmokeIfNeeded, splitLayeredArgs } from "./rehearsal-layered.mjs";

const ROOT = resolve(new URL("../..", import.meta.url).pathname);
const USAGE = "usage: world:fast-forward -- [--days 1] [--snapshot <file> | --lab <dir>] [--label name] [--model provider:model] [--route job=provider:model] [--checkpoint-day N | --no-checkpoint] [--max-day1-cost 0.42] [--expect-day1 metric>=N] [--provider-overrides <url|file> | --assert-no-overrides <url|file>] [--policy <json>] [--living-loop-decisions] [--only <names> | --rest thr_a,thr_b] [--wake-all] [--library <file>] [--work-offers <file>] [--city-news <file>] [--judge <model>] [--max-cost 5] [--max-outage-hours 12]";

export function options(argv) {
  const o = { days: 1, snapshot: null, lab: null, label: "run", model: null, routes: [], checkpointDay: null, noCheckpoint: false, maxDay1Cost: DEFAULT_MAX_DAY1_COST, expectDay1: [], providerOverrides: null, assertNoOverrides: null, policy: null, livingLoopDecisions: false, only: [], rest: [], wakeAll: false, library: null, workOffers: null, cityNews: null, judge: null, maxCost: 5, maxOutageHours: 12 };
  for (let i = 0; i < argv.length; i += 1) {
    const raw = argv[i];
    if (raw === "--wake-all") { o.wakeAll = true; continue; }
    if (raw === "--living-loop-decisions") { o.livingLoopDecisions = true; continue; }
    if (raw === "--no-checkpoint") { o.noCheckpoint = true; continue; }
    const [name, inline] = raw.split(/=(.*)/su, 2), value = inline ?? argv[++i];
    if (name === "--days") o.days = Number(value);
    else if (name === "--snapshot") o.snapshot = value;
    else if (name === "--lab") o.lab = value;
    else if (name === "--label") o.label = value;
    else if (name === "--model") o.model = value;
    else if (name === "--route") { const [job, spec] = String(value).split(/=(.*)/su, 2); o.routes.push({ job, spec }); }
    else if (name === "--checkpoint-day") o.checkpointDay = Number(value);
    else if (name === "--max-day1-cost") o.maxDay1Cost = Number(value);
    else if (name === "--expect-day1") o.expectDay1.push(String(value));
    else if (name === "--provider-overrides") o.providerOverrides = value;
    else if (name === "--assert-no-overrides") o.assertNoOverrides = value;
    else if (name === "--policy") o.policy = value;
    else if (name === "--only") o.only = String(value).split(",").map((s) => s.trim()).filter(Boolean);
    else if (name === "--rest") o.rest = String(value).split(",").map((s) => s.trim()).filter(Boolean);
    else if (name === "--library") o.library = value;
    else if (name === "--work-offers") o.workOffers = value;
    else if (name === "--city-news") o.cityNews = value;
    else if (name === "--judge") o.judge = value;
    else if (name === "--max-cost") o.maxCost = Number(value);
    else if (name === "--max-outage-hours") o.maxOutageHours = Number(value);
    else throw new TypeError(USAGE);
  }
  if (o.snapshot !== null && o.lab !== null) {
    throw new TypeError("--lab cannot be combined with --snapshot");
  }
  if (o.providerOverrides !== null && o.assertNoOverrides !== null) {
    throw new TypeError("--provider-overrides cannot be combined with --assert-no-overrides");
  }
  if (o.only.length > 0 && (o.rest.length > 0 || o.wakeAll)) {
    throw new TypeError("--only cannot be combined with --rest or --wake-all");
  }
  if (o.checkpointDay !== null && (!Number.isFinite(o.checkpointDay) || o.checkpointDay < 0 || o.checkpointDay >= o.days)) {
    throw new TypeError("--checkpoint-day must be >= 0 and less than --days");
  }
  if (!(o.maxDay1Cost > 0)) throw new TypeError("--max-day1-cost must be positive");
  parseExpectations(o.expectDay1);
  if (!(o.days > 0 && o.days <= 14) || !(o.maxCost > 0) || !(o.maxOutageHours >= 0) || !/^[a-z0-9-]{1,40}$/u.test(o.label)
    || o.routes.some(({ job, spec }) => !job || !spec)) throw new TypeError(USAGE);
  return o;
}

export function resolveCheckpointDay(o) {
  if (o.noCheckpoint || o.raw) return 0;
  if (o.checkpointDay !== null && o.checkpointDay !== undefined) return o.checkpointDay;
  return o.days > 1 ? DEFAULT_CHECKPOINT_DAY : 0;
}

// Seed a rehearsal fixture of ordinary civic news items into `world_city_news`
// relative to the rehearsal's start time (Slice N1).
export function seedRehearsalCityNews({ experienceStore, items, startedAt }) {
  const baseMs = Date.parse(startedAt);
  let inserted = 0;
  for (const raw of Array.isArray(items) ? items : []) {
    const publishedAt = typeof raw.publishedAt === "string"
      ? raw.publishedAt
      : new Date(baseMs + Number(raw.dayOffset ?? 0) * 86_400_000).toISOString();
    const expiresAt = typeof raw.expiresAt === "string"
      ? raw.expiresAt
      : new Date(Date.parse(publishedAt) + Number(raw.ttlHours ?? 72) * 3_600_000).toISOString();
    const res = experienceStore.publishCityNews({
      locality: raw.locality,
      scope: raw.scope ?? "city",
      publishedAt,
      expiresAt,
      headline: raw.headline,
      summary: raw.summary,
      concerns: raw.concerns ?? [],
      sourceKind: raw.sourceKind ?? "world_bulletin",
      sourceRef: raw.sourceRef,
      attribution: raw.attribution ?? null,
      license: raw.license ?? null,
      url: raw.url ?? null,
      subjectName: raw.subjectName ?? null,
      happened: raw.happened ?? null,
    });
    if (res.inserted) inserted += 1;
  }
  return inserted;
}

// Merge partial --policy JSON overlays (e.g. '{"livingLoopDecisions":true}')
// or --living-loop-decisions onto wrangler's FIBRE_ORGANISM_POLICY so enabling
// one flag never silently drops deployed Body families.
export function resolveOrganismPolicy({ basePolicy, overridePolicy = null, livingLoopDecisions = false }) {
  const base = typeof basePolicy === "string" ? JSON.parse(basePolicy) : { ...basePolicy };
  let effective = base;
  if (overridePolicy !== null && overridePolicy !== undefined) {
    const parsed = typeof overridePolicy === "string" ? JSON.parse(overridePolicy) : overridePolicy;
    effective = parsed?.version !== undefined ? { ...parsed } : { ...base, ...parsed };
  }
  if (livingLoopDecisions) {
    effective = { ...effective, livingLoopDecisions: true };
  }
  return effective;
}

// Accept either a staging snapshot (.sqlite + .sqlite.json) or a childhood-lab
// run directory / working copy (world-genesis-lab-copy.sqlite + report.json).
export async function resolveFastForwardSource({ snapshot = null, lab = null, newestSnapshotFn = newestSnapshot } = {}) {
  const readJsonIfPresent = async (file) => {
    try { return JSON.parse(await readFile(file, "utf8")); } catch { return null; }
  };
  const fromLabReport = async (labDir, sqlitePath, report) => {
    if (typeof report?.reGenesisAt !== "string" || !Number.isFinite(Date.parse(report.reGenesisAt))) {
      throw new TypeError(`childhood-lab report in ${labDir} has no valid reGenesisAt`);
    }
    const sourceMeta = typeof report.snapshotSource === "string"
      ? await readJsonIfPresent(`${resolve(ROOT, report.snapshotSource)}.json`)
      : null;
    const cohortIds = Array.isArray(report.cohort)
      ? report.cohort.map((c) => c?.threadId).filter((id) => typeof id === "string" && id.length > 0)
      : [];
    return Object.freeze({
      snapshot: sqlitePath,
      meta: Object.freeze({
        env: sourceMeta?.env ? `${sourceMeta.env}/genesis-lab` : "genesis-lab",
        at: report.reGenesisAt,
        gitSha: sourceMeta?.gitSha ?? "genesis-lab",
        labDir,
        cohortIds: Object.freeze(cohortIds),
      }),
    });
  };

  if (lab !== null) {
    const labDir = resolve(lab);
    const report = await readJsonIfPresent(join(labDir, "report.json"));
    if (report === null) throw new TypeError(`childhood-lab report.json not found in ${labDir}`);
    return fromLabReport(labDir, join(labDir, "world-genesis-lab-copy.sqlite"), report);
  }

  const target = snapshot === null ? await newestSnapshotFn() : resolve(snapshot);
  const info = await stat(target).catch(() => null);
  if (info?.isDirectory()) {
    const report = await readJsonIfPresent(join(target, "report.json"));
    if (report === null) throw new TypeError(`snapshot directory ${target} has no report.json`);
    return fromLabReport(target, join(target, "world-genesis-lab-copy.sqlite"), report);
  }
  const sidecar = await readJsonIfPresent(`${target}.json`);
  if (sidecar !== null) {
    return Object.freeze({ snapshot: target, meta: Object.freeze({ ...sidecar, cohortIds: null, labDir: null }) });
  }
  const siblingReport = await readJsonIfPresent(join(dirname(target), "report.json"));
  if (siblingReport !== null) {
    return fromLabReport(dirname(target), target, siblingReport);
  }
  throw new Error(`missing snapshot metadata ${target}.json (and no sibling report.json)`);
}

// Resolve operator-friendly Thread selectors (first name, full name, or thr_... ID)
// into exact { toWake, toRest } lists inside the local rehearsal copy.
export function resolveThreadSelection({ threads, only = [], rest = [], wakeAll = false }) {
  const matchOne = (token) => {
    const needle = String(token ?? "").trim();
    const low = needle.toLowerCase();
    const exactId = threads.find((t) => t.threadId === needle);
    if (exactId) return exactId.threadId;
    const exactName = threads.filter((t) => String(t.name ?? "").trim().toLowerCase() === low);
    if (exactName.length === 1) return exactName[0].threadId;
    const firstName = threads.filter((t) => String(t.name ?? "").trim().toLowerCase().split(/\s+/u)[0] === low);
    if (firstName.length === 1) return firstName[0].threadId;
    const names = threads.map((t) => t.name ?? t.threadId).join(", ");
    throw new TypeError(firstName.length > 1
      ? `ambiguous Thread selector "${needle}" (matches multiple: ${firstName.map((t) => t.name).join(", ")})`
      : `unknown Thread selector "${needle}" (available: ${names})`);
  };
  if (only.length > 0) {
    const keep = new Set(only.map(matchOne));
    return Object.freeze({
      toWake: [...keep],
      toRest: threads.map((t) => t.threadId).filter((id) => !keep.has(id)),
    });
  }
  const restSet = new Set(rest.map(matchOne));
  return Object.freeze({
    toWake: wakeAll ? threads.map((t) => t.threadId).filter((id) => !restSet.has(id)) : [],
    toRest: [...restSet],
  });
}

// The library's own books as a catalogue: a topic gives the kept works whose
// subjects or shelves name it, a page a different turn through them.
export function keptCatalogue(path, readPassage) {
  const db = new DatabaseSync(path, { readOnly: true });
  let works;
  try {
    const kept = new Set(db.prepare("SELECT work_ref FROM library_book_texts").all().map((row) => row.work_ref));
    const seen = new Map();
    for (const { work_json: json } of db.prepare("SELECT work_json FROM venue_holdings").all()) {
      const work = JSON.parse(json), ref = `${work.source}:${work.sourceId}`;
      if (kept.has(ref) && !seen.has(ref)) seen.set(ref, work);
    }
    works = [...seen.values()];
  } finally { db.close(); }
  return Object.freeze({
    listWorks: async ({ page = 1, topic = null } = {}) => {
      const matching = topic === null ? works
        : works.filter((work) => JSON.stringify([work.subjects, work.bookshelves]).toLowerCase().includes(topic));
      if (matching.length === 0) return [];
      const start = ((page - 1) * 7) % matching.length;
      return [...matching.slice(start), ...matching.slice(0, start)].slice(0, 32);
    },
    readPassage: (query) => query.kept === null ? null : readPassage(query),
  });
}

// The kept books and, when a run is given one, the Library's modern works
// (ADR-0042 §6): a modern work is asked for by its kind and has no Gutenberg
// text; everything else is a book. Neither fetches: a rehearsal never does.
export function rehearsalCatalogue(books, library = null) {
  if (library === null) return books;
  const kinds = ["book", ...Object.keys(library.stats().worksByKind).filter((kind) => kind !== "book" && kind !== "screening")];
  const modern = (query = {}) => Boolean(query.shelf) || Boolean(query.kinds) || (typeof query.kind === "string" && query.kind !== "book");
  return Object.freeze({
    kinds: Object.freeze(kinds),
    listWorks: (query = {}) => (modern(query) ? library.listWorks(query) : books.listWorks(query)),
    readPassage: (query) => (query.textUrl === null || query.textUrl === undefined ? library.readPassage(query) : books.readPassage(query)),
  });
}

// Dollars a model call cost at list price, by the model's family name.
export function callCost(PRICES, costOf, call) {
  const model = Object.keys(PRICES).find((name) => String(call.modelId ?? "").startsWith(name));
  return model === undefined ? null : costOf(model, {
    inputTokens: call.inputTokens ?? 0, cachedInputTokens: call.cachedInputTokens ?? 0, outputTokens: call.outputTokens ?? 0,
  }, call.serviceTier);
}

async function newestSnapshot() {
  const dir = join(ROOT, ".fibre", "snapshots");
  const files = (await readdir(dir).catch(() => [])).filter((name) => name.endsWith(".sqlite")).sort();
  if (files.length === 0) throw new Error("no World snapshot in .fibre/snapshots/: run npm run world:snapshot -- --env staging first");
  return join(dir, files.at(-1));
}

// Ensure every cohort Thread in a childhood-lab rehearsal copy starts its new
// life epoch at its admitted v4 home (hydrating any unlocated childhood places
// and advancing pre-epoch frontiers on the local rehearsal copy only).
export function ensureLabCohortStartingSituations({
  storage,
  databasePath,
  cohortIds,
  reGenesisAt,
  openWorldStore,
  openLivedExperienceStore,
  openLivedNowStore,
  openSituatedLifeStore,
  establishReGenesisStartingSituation,
  ensureCohortNeighbourhoodPlaces = null,
  ensureCohortHouseholdWorldPeople = null,
}) {
  const worldStore = openWorldStore(storage);
  const experienceStore = openLivedExperienceStore(storage);
  const livedNowStore = openLivedNowStore(storage);
  const situatedLifeStore = openSituatedLifeStore(storage);
  const db = new DatabaseSync(databasePath);
  const anchored = [];
  let neighbourhoodPlaces = [];
  let worldPeople = null;
  let latestEstablishedAt = reGenesisAt;
  try {
    if (typeof ensureCohortNeighbourhoodPlaces === "function") {
      neighbourhoodPlaces = ensureCohortNeighbourhoodPlaces({
        database: db,
        livedNowStore,
        threadIds: cohortIds,
        recordedAt: reGenesisAt,
      });
    }
    if (typeof ensureCohortHouseholdWorldPeople === "function") {
      worldPeople = ensureCohortHouseholdWorldPeople({
        database: db,
        situatedLifeStore,
        threadIds: cohortIds,
        recordedAt: reGenesisAt,
      });
    }
    for (const threadId of cohortIds) {
      const events = worldStore.listEvents(threadId);
      const anchorEvent = events.findLast((e) => e.eventType !== "IDENTITY_ASSERTION_RECORDED")
        ?? events.at(-1);
      if (!anchorEvent) continue;
      const latestEventAt = events.at(-1)?.occurredAt ?? reGenesisAt;
      const startMs = Math.max(Date.parse(reGenesisAt), Date.parse(latestEventAt) + 1);
      const startAt = new Date(startMs).toISOString();
      const livelihoodRef = experienceStore.getCurrentLivelihood?.(threadId)?.placeRef ?? null;
      const homeEpisodeRef = situatedLifeStore.listCurrentPlaceEpisodes(threadId)
        .find((ep) => ep.episodeKind === "residence" && ep.visibility === "private")?.place?.placeId ?? null;
      const homePlaceRef = livelihoodRef ?? homeEpisodeRef;
      if (!homePlaceRef) continue;
      const res = establishReGenesisStartingSituation({
        livedNowStore,
        database: db,
        threadId,
        homePlaceRef,
        anchorEventId: anchorEvent.eventId,
        startAt,
        earliestEpochAt: reGenesisAt,
      });
      anchored.push({ threadId, ...res });
      if (res.establishedAt && Date.parse(res.establishedAt) > Date.parse(latestEstablishedAt)) {
        latestEstablishedAt = res.establishedAt;
      }
    }
  } finally {
    db.close();
    situatedLifeStore.close?.();
    livedNowStore.close?.();
    experienceStore.close?.();
    worldStore.close();
  }
  return Object.freeze({
    anchored: Object.freeze(anchored),
    neighbourhoodPlaces: Object.freeze(neighbourhoodPlaces),
    worldPeople,
    createdCount: anchored.filter((a) => a.created).length,
    latestEstablishedAt,
  });
}

async function main(argv) {
  const { layered, forwardArgv } = splitLayeredArgs(argv);
  const o = options(forwardArgv);
  const smokeStep = await runLayeredSmokeIfNeeded({ layered, forwardArgv, parsed: o, resolveFastForwardSource, resolveThreadSelection });
  if (!smokeStep.proceed) { process.exitCode = smokeStep.exitCode; return; }
  // Before any World module loads, so none keeps the real Date to itself.
  const trace = traceWallClock({ roots: [`${ROOT}/services/`, `${ROOT}/core/`] });
  const [
    { localWorldStateStorage }, { openWorldStore }, { createWorldReconciliationProcess, createWorldReconciliationRuntime },
    { createLivedWorldProcesses }, { createThreadJournalBook }, { openLivedExperienceStore }, { openThreadLifeRestStore },
    { openLivedNowStore }, { openSituatedLifeStore }, { establishReGenesisStartingSituation },
    { configureWorldOrganismPolicy }, { loadDeploymentManifest, resolveServiceDeployment },
    { meteredReasoningIntegration, routedReasoningIntegration, selectMeaningIntegration, reasoningIntegrationFor },
    { parseModelSpec }, { resolveGeoNamesLocality }, { parseJsonc }, { PRICES, costOf }, { extractWorldFailures, readWorldRun, printWorldRun },
    { readGutenbergPassage }, { installWorldSchemas }, { readWorldSchemaDigest },
    { ensureCohortNeighbourhoodPlaces }, { ensureCohortHouseholdWorldPeople },
    { cohortCountryCodesFromWorld, loadWiderWorldNewsFromLibrary },
  ] = await Promise.all([
    import("../shared/local-world-state.mjs"), import("../../services/world-kernel/src/persistence.mjs"),
    import("../../services/world-kernel/src/world-reconciliation-process.mjs"),
    import("../../services/world-kernel/src/lived-world-processes.mjs"), import("../../services/world-kernel/src/thread-journal-book.mjs"),
    import("../../services/world-kernel/src/lived-experience-store.mjs"), import("../../services/world-kernel/src/thread-life-rest-store.mjs"),
    import("../../services/world-kernel/src/lived-now-store.mjs"), import("../../services/world-kernel/src/situated-life-store.mjs"),
    import("../../services/world-kernel/src/childhood-places.mjs"),
    import("../../services/world-kernel/src/lived-now-regulation.mjs"), import("../deployment/deployment-manifest.mjs"),
    import("../../infra/deployments/routing/integration-selection.mjs"), import("../../infra/deployments/routing/model-certifications.mjs"),
    import("../../integrations/geography/geonames.mjs"), import("../deployment/cloudflare-operator.mjs"),
    import("../model/model-recorded-requests.mjs"), import("./world-run-readout.mjs"),
    import("../../integrations/books/gutenberg-text.mjs"),
    import("../../services/world-kernel/src/world-schema-installation.mjs"), import("../deployment/world-schema-digest.mjs"),
    import("./load-neighbourhood-places.mjs"), import("./load-world-people.mjs"),
    import("./load-wider-world-news.mjs"),
  ]);

  const { snapshot, meta } = await resolveFastForwardSource({ snapshot: o.snapshot, lab: o.lab });
  const stamp = new Date().toISOString().replaceAll(":", "-");
  const dir = join(ROOT, ".fibre", "fast-forward", `${stamp}-${o.label}`);
  await mkdir(dir, { recursive: true });
  const path = join(dir, "world.sqlite");
  await copyFile(snapshot, path);
  // The copy is installed as this checkout would install staging's World at
  // its next deploy, so a snapshot taken before a schema change still
  // rehearses the code that will run (install is idempotent, as at deploy).
  installWorldSchemas(localWorldStateStorage(path, { driverId: "sqlite-world-fast-forward-install" }),
    { schemaDigest: await readWorldSchemaDigest({ repoRoot: ROOT }), installedAt: meta.at });
  const storage = { ...localWorldStateStorage(path, { driverId: "sqlite-world-fast-forward" }), schemaReady: true };
  // The Library's modern works, read from its own store, never fetched.
  const library = o.library === null ? null
    : (await import("../../integrations/library/library-store.mjs")).libraryCatalogue(resolve(o.library));

  // As deployed: the organism policy, GeoNames for where a Thread travels, the models.
  const wrangler = parseJsonc(await readFile(join(ROOT, "infra/deployments/world-kernel/cloudflare/wrangler.jsonc"), "utf8"));
  const vars = wrangler.vars ?? {};
  const effectivePolicy = resolveOrganismPolicy({
    basePolicy: vars.FIBRE_ORGANISM_POLICY,
    overridePolicy: o.policy,
    livingLoopDecisions: o.livingLoopDecisions,
  });
  configureWorldOrganismPolicy(effectivePolicy);
  // Journeys as deployed (open-world plan, O6): Google Maps Routes times each
  // pair once, kept in this World's copy; without a key World times nothing.
  const [{ configureJourneys }, { openJourneyStore }, { journeyBetween }] = await Promise.all([
    import("../../services/world-kernel/src/journeys.mjs"), import("../../services/world-kernel/src/journey-store.mjs"),
    import("../../integrations/geography/google-routes.mjs")]);
  const routesKey = process.env.GOOGLE_MAPS_ROUTES_API_KEY?.trim() || null;
  const journeyFacts = openJourneyStore(storage);
  configureJourneys({ facts: journeyFacts, route: routesKey === null ? null : (ask) => journeyBetween({ ...ask, apiKey: routesKey }) });
  const manifest = await loadDeploymentManifest(join(ROOT, "infra/deployments/environments/cloudflare.yaml"));
  let liveOverrides = null;
  if (o.providerOverrides !== null || o.assertNoOverrides !== null) {
    const {
      assertNoActiveProviderOverrides,
      loadProviderOverridesSource,
    } = await import("../../infra/deployments/routing/live-overrides.mjs");
    liveOverrides = await loadProviderOverridesSource(o.providerOverrides ?? o.assertNoOverrides, {
      privateToken: process.env.FIBRE_PRIVATE_TOKEN ?? null,
      readFileImpl: readFile,
    });
    if (o.assertNoOverrides !== null) {
      assertNoActiveProviderOverrides(liveOverrides, { label: "world:fast-forward" });
    }
  }
  const effectiveService = liveOverrides !== null
    ? (await import("../../infra/deployments/routing/provider-overrides.mjs"))
      .resolveEffectiveServiceDeployment(manifest, "world-kernel", liveOverrides)
    : resolveServiceDeployment(manifest, "world-kernel");
  const integrations = { ...effectiveService.integrations };
  if (o.model !== null) {
    const parsed = parseModelSpec(o.model);
    const override = reasoningIntegrationFor(parsed.provider, parsed.model, { maxOutputTokens: 8000, ...parsed.settings });
    for (const port of ["livedNow", "encounter", "dignityGuardian"]) {
      if (integrations[port]) integrations[port] = override;
    }
  }
  for (const { job, spec } of o.routes) {
    const parsed = parseModelSpec(spec);
    integrations[job] = reasoningIntegrationFor(parsed.provider, parsed.model, { maxOutputTokens: 8000, ...parsed.settings });
  }
  // A rehearsal lives only while its models answer: ask each once before the
  // run, and stop the World if they go away during it (model-availability.mjs).
  const { availabilityWatch, preflightModels, reasoningModels, outageWaiter, waitingThroughOutages, OUTAGE_WAIT } = await import("./model-availability.mjs");
  const { selectReasoningIntegration } = await import("../../infra/deployments/routing/integration-selection.mjs");
  const unreachable = await preflightModels({ integrations, select: selectReasoningIntegration, environment: process.env });
  if (unreachable.length > 0) {
    throw new Error(`models unavailable, rehearsal not started:\n${unreachable.map((item) => `  ${item.label}: ${item.error}`).join("\n")}`);
  }
  console.log(`  models answered: ${reasoningModels(integrations).map((item) => item.label).join(", ")}`);
  const availability = availabilityWatch();

  const events = createWriteStream(join(dir, "events.jsonl"));
  let calls = 0, cost = 0, failures = 0, bodyFaults = 0;
  const jobs = {}, endings = {}, modelCalls = [];
  const log = (line) => {
    const text = typeof line === "string" ? line : JSON.stringify(line);
    events.write(`${text}\n`);
    if (text.startsWith('{"event":"lived-boundary-failed"')) {
      try { if (JSON.parse(text).blocked === true) failures += 1; } catch {}
      return;
    }
    if (!text.startsWith('{"event":"model-call"')) return;
    const call = JSON.parse(text);
    modelCalls.push(call);
    availability.see(call);
    calls += 1;
    const price = callCost(PRICES, costOf, call) ?? 0;
    cost += price;
    const job = String(call.prompt ?? call.kind).split("@")[0];
    jobs[job] ??= { calls: 0, cost: 0 };
    jobs[job].calls += 1;
    jobs[job].cost += price;
  };
  // A Body drive that was not a number, left out and named (body-faults.mjs).
  const { configureBodyFaultSink } = await import("../../services/world-kernel/src/body-faults.mjs");
  configureBodyFaultSink((event) => { bodyFaults += 1; log(event); });
  // A sleeping laptop or a dropped network is waited out, not lived through:
  // the call is asked again when the models answer (model-availability.mjs).
  const outage = outageWaiter({ log, wait: { ...OUTAGE_WAIT, maxWaitMs: o.maxOutageHours * 3_600_000 } });
  const reasoningFor = (port, { lazy = false } = {}) => meteredReasoningIntegration(
    waitingThroughOutages(routedReasoningIntegration(integrations, port, { lazy, environment: process.env }), outage, port),
    { port, log, captureDepths: ["gate", "deep"] });
  const meaning = selectMeaningIntegration(integrations.meaning ?? null, { environment: process.env });
  const embedder = meaning === null ? null : waitingThroughOutages(meaning, outage, "meaning");
  const username = vars.GEONAMES_USERNAME;

  let startIso = meta.at;
  if (meta.labDir !== null && Array.isArray(meta.cohortIds) && meta.cohortIds.length > 0) {
    const labAnchor = ensureLabCohortStartingSituations({
      storage,
      databasePath: path,
      cohortIds: meta.cohortIds,
      reGenesisAt: meta.at,
      openWorldStore,
      openLivedExperienceStore,
      openLivedNowStore,
      openSituatedLifeStore,
      establishReGenesisStartingSituation,
      ensureCohortNeighbourhoodPlaces: (input) => ensureCohortNeighbourhoodPlaces({ ...input, labDir: meta.labDir }),
      ensureCohortHouseholdWorldPeople: (input) => ensureCohortHouseholdWorldPeople({ ...input, labDir: meta.labDir }),
    });
    if (Date.parse(labAnchor.latestEstablishedAt) > Date.parse(startIso)) {
      startIso = labAnchor.latestEstablishedAt;
    }
  }

  const clock = worldClock(startIso), startedAt = clock.iso();
  const endMs = clock.ms() + o.days * 86_400_000;
  const alarm = virtualAlarmDriver();
  const reconciliationProcess = createWorldReconciliationProcess({ onError: (entry) => {
    failures += 1;
    log(JSON.stringify({ event: "world-reconciliation-failed", at: clock.iso(), ...entry }));
  } });
  const runtime = createWorldReconciliationRuntime({ infraDriver: alarm, process: reconciliationProcess,
    now: clock.ms, storage, intervalMs: 5_000 });
  const worldStore = openWorldStore(storage);
  const journalExperienceStore = openLivedExperienceStore(storage);
  if (o.library !== null) {
    // The local storage carries no database handle; read the cohort's
    // countries from the World copy directly, read-only.
    const countryDb = new DatabaseSync(path, { readOnly: true });
    let countryCodes;
    try {
      countryCodes = cohortCountryCodesFromWorld(countryDb, {
        threadIds: Array.isArray(meta.cohortIds) && meta.cohortIds.length > 0 ? meta.cohortIds : null,
      });
    } finally { countryDb.close(); }
    const wider = loadWiderWorldNewsFromLibrary({
      experienceStore: journalExperienceStore,
      libraryPath: resolve(o.library),
      countryCodes,
      at: startedAt,
      shelfHours: Math.max(72, o.days * 24),
      allowStaleAnchor: true,
    });
    if (wider.insertedCount > 0) {
      console.log(`  wider-world news: ${wider.countryPublished.length} regional (${countryCodes.join(",") || "none"}) + ${wider.worldPublished.length} world (CC BY 3.0${wider.staleAnchored ? `, anchored ${wider.anchorAt.slice(0, 10)}` : ""})`);
    }
  }
  const journal = createThreadJournalBook({ storage, experienceStore: journalExperienceStore });
  const processes = createLivedWorldProcesses({
    worldStorage: storage, worldStore, reconciliationRuntime: runtime, reconciliationProcess,
    reasoningFor, meaningEmbedder: () => embedder,
    resolveDestinationGeography: username ? (destination) => resolveGeoNamesLocality({ ...destination, username }) : null,
    // Offline (review, Nov 28): the books the snapshot's libraries keep are
    // read from their own copies, never fetched, and a section staging never
    // listed (a new week's display, a shelf never passed) is filled from those
    // kept books, so a library never empties in a run; nothing new is kept.
    catalogue: rehearsalCatalogue(keptCatalogue(path, readGutenbergPassage), library),
    onConversationEnded: (ending) => {
      log(JSON.stringify({ event: "live-social-encounter-ended", at: clock.iso(), ...ending }));
      const why = ending?.endedBy ?? "ended";
      endings[why] = (endings[why] ?? 0) + 1;
    },
    journalBook: () => journal, log, now: clock.iso, clock: clock.ms,
  }).all();
  let appliedRest = o.rest;
  let appliedWake = [];
  let economy = null;
  let result;
  let economySummary = null;
  let libraryStats = null;
  try {
    const effectiveOnly = o.only.length > 0
      ? o.only
      : (o.rest.length === 0 && !o.wakeAll && Array.isArray(meta.cohortIds) && meta.cohortIds.length > 0
        ? [...meta.cohortIds]
        : []);
    if (effectiveOnly.length > 0 || o.rest.length > 0 || o.wakeAll) {
      const db = new DatabaseSync(path, { readOnly: true });
      let activeThreads;
      try {
        activeThreads = db.prepare("SELECT thread_id, state_json FROM threads WHERE status != 'retired'").all().map((row) => {
          const st = JSON.parse(row.state_json);
          return { threadId: row.thread_id, name: st.identity?.name ?? row.thread_id };
        });
      } finally { db.close(); }
      const selection = resolveThreadSelection({ threads: activeThreads, only: effectiveOnly, rest: o.rest, wakeAll: o.wakeAll });
      appliedRest = selection.toRest;
      appliedWake = selection.toWake;
      const rest = openThreadLifeRestStore(storage);
      try {
        for (const threadId of appliedWake) rest.wake({ threadId, reason: "woken for rehearsal", actor: "operator:fast-forward", at: clock.iso() });
        for (const threadId of appliedRest) rest.rest({ threadId, reason: "rested for a smaller rehearsal", actor: "operator:fast-forward", at: clock.iso() });
      } finally { rest.close?.(); }
    }

    const before = readWorldRun({ path, from: startedAt, to: startedAt });
    console.log(`World ${meta.env} at ${startedAt} (snapshot ${String(meta.gitSha).slice(0, 7)}) · ${o.days} day${o.days === 1 ? "" : "s"} · ${before.living.length} living Threads · livingLoopDecisions=${effectivePolicy.livingLoopDecisions === true ? "on" : "off"}`);
    if (meta.labDir) console.log(`  lab copy: ${meta.labDir}`);
    for (const thread of before.living) console.log(`  ${thread.name} · ${thread.urges}`);
    if (o.model !== null) console.log(`  model override: ${o.model}`);
    for (const { job, spec } of o.routes) console.log(`  ${job} thinks with ${spec}`);
    if (o.policy !== null || o.livingLoopDecisions) console.log("  organism policy overridden");

    if (o.cityNews !== null) {
      const items = JSON.parse(await readFile(resolve(o.cityNews), "utf8"));
      const count = seedRehearsalCityNews({ experienceStore: journalExperienceStore, items, startedAt });
      console.log(`  city-news loaded: ${o.cityNews} (${count} civic items published)`);
    }

    // Optional G1 economic rehearsal harness (Work Market + Banking SQLite stores,
    // real Thread work execution via `interior.work-deliver`, and blind buyer judging).
    if (o.workOffers !== null) {
      const [{ createFastForwardEconomy }, { createBuyerJudgeAdapter }] = await Promise.all([
        import("./fast-forward-economy.mjs"),
        import("./economic-buyer-judge.mjs"),
      ]);
      const schedule = JSON.parse(await readFile(resolve(o.workOffers), "utf8"));
      const buyerJudgeAdapter = createBuyerJudgeAdapter({ model: o.judge, environment: process.env, log });
      economy = await createFastForwardEconomy({
        runDir: dir,
        schedule,
        startedAt,
        livingThreads: before.living,
        worldStorage: storage,
        worldStore,
        modelAdapter: reasoningFor("encounter"),
        executeDeliverables: true,
        buyerJudgeAdapter,
        log,
      });
      console.log(`  work-offers loaded: ${o.workOffers} (${schedule.openBriefs?.length ?? 0} open briefs, ${schedule.offers?.length ?? 0} direct offers · buyer judge ${buyerJudgeAdapter.model})`);
    }

    const checkpointDay = resolveCheckpointDay(o);
    const checkpointMs = checkpointDay > 0 && o.days > checkpointDay
      ? Date.parse(startedAt) + checkpointDay * 86_400_000 : null;
    const expectations = parseExpectations(o.expectDay1);
    let checkpointResult = null;
    let lastHour = null;
    result = await fastForward({ runtime, alarm, clock, endMs,
      shouldStop: () => cost >= o.maxCost ? `spending cap $${o.maxCost} reached`
        : availability.reason !== null ? `models unavailable: ${availability.reason}`
          : checkpointResult?.verdict === "fail" ? `day-${checkpointDay} checkpoint failed: ${checkpointResult.failed.join("; ")}`
            : null,
      onPass: async ({ passes, at }) => {
        if (economy !== null) await economy.tickAt(at);
        // Evaluate the simulated-time checkpoint once World time reaches Hour 24
        // (and after any model-outage wait during this pass has settled).
        if (checkpointMs !== null && checkpointResult === null && Date.parse(at) >= checkpointMs) {
          const cpMetrics = collectCheckpointMetrics({
            sqlitePath: path, from: startedAt, to: at, living: before.living, jobs, cost,
            failures, bodyFaults, wallClockReads: trace.sites(), modelCalls,
            economySummary: economy === null ? null : await economy.summary(),
          });
          checkpointResult = evaluateCheckpointGate(cpMetrics, {
            day: checkpointDay, maxDay1Cost: o.maxDay1Cost, expectations,
          });
          console.log(`\n${formatGateReport(`Day-${checkpointDay} checkpoint`, checkpointResult)}`);
        }
        const hour = at.slice(0, 13);
        if (hour === lastHour) return;
        lastHour = hour;
        const day = Math.floor((Date.parse(at) - Date.parse(startedAt)) / 86_400_000) + 1;
        console.log(JSON.stringify({ event: "world-fast-forward-progress",
          progress: `day ${day} ${at.slice(11, 16)}Z · ${passes} passes · ${calls} model calls · $${cost.toFixed(2)}` }));
      } });
    economySummary = economy === null ? null : await economy.summary();
    libraryStats = library === null ? null : library.stats();
    result = { ...result, checkpoint: checkpointResult };
  } finally {
    economy?.close();
    processes.close();
    journal.close();
    journalExperienceStore.close();
    worldStore.close();
    library?.close?.();
    trace.restore();
    await new Promise((done) => events.end(done));
  }

  const eventLines = (await readFile(join(dir, "events.jsonl"), "utf8")).split("\n");
  const captures = eventLines.filter((line) => line.startsWith('{"event":"model-capture"')).map((line) => JSON.parse(line));
  const worldFailures = extractWorldFailures(eventLines);
  const run = readWorldRun({ path, from: startedAt, to: clock.iso(), captures, modelCalls, worldFailures });
  const days = (clock.ms() - Date.parse(startedAt)) / 86_400_000;
  const judgeCost = jobs["economic.buyer-judge"]?.cost ?? 0;
  const threadOperatingCost = Math.max(0, cost - judgeCost);
  const threadCostPerDay = run.living.length && days > 0 ? threadOperatingCost / (run.living.length * days) : null;
  const solvency = economySummary === null ? null : {
    days,
    totalModelCostUsd: cost,
    buyerJudgeCostUsd: judgeCost,
    threadOperatingCostUsd: threadOperatingCost,
    costPerThreadDayUsd: threadCostPerDay,
    grossEarnedCredits: economySummary.grossEarnedCredits,
    netEarnedCredits: economySummary.netEarnedCredits,
    taxWithheldCredits: economySummary.taxWithheldCredits,
    livingCostDebits: economySummary.livingCostDebits,
    perThread: Object.fromEntries(
      Object.entries(economySummary.perThread ?? {}).map(([id, item]) => [id, {
        ...item,
        estimatedModelCostPerDayUsd: threadCostPerDay,
      }]),
    ),
  };
  const roCheck = new DatabaseSync(path, { readOnly: true });
  let decisionsRecorded = 0;
  try {
    const hasDecisions = roCheck.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='thread_decision_records'").get();
    if (hasDecisions) {
      decisionsRecorded = Number(roCheck.prepare("SELECT COUNT(*) AS n FROM thread_decision_records WHERE at>=?").get(startedAt)?.n ?? 0);
    }
  } finally { roCheck.close(); }
  const smokeGate = layered.smokePass
    ? evaluateSmokeGate(collectCheckpointMetrics({
      sqlitePath: path, from: startedAt, to: clock.iso(), living: run.living, jobs, cost,
      failures, bodyFaults, wallClockReads: trace.sites(), modelCalls, economySummary,
    }))
    : null;
  const report = { snapshot: { at: meta.at, gitSha: meta.gitSha, ...(meta.labDir ? { labDir: meta.labDir } : {}) }, label: o.label, ...(o.model ? { model: o.model } : {}), routes: o.routes, policy: o.policy,
    effectivePolicy, decisionsRecorded,
    ...(result.checkpoint ? { checkpoint: result.checkpoint } : {}),
    ...(smokeGate ? { smoke: smokeGate } : {}),
    library: libraryStats === null ? null : { path: o.library, ...libraryStats },
    economy: economySummary,
    solvency,
    rested: appliedRest, woken: appliedWake, from: startedAt, to: clock.iso(), passes: result.passes, stopped: result.stopped,
    modelCalls: calls, cost, costPerThreadDay: run.living.length && days > 0 ? cost / (run.living.length * days) : null,
    jobs, endings, socialChances: run.socialChances, failures, bodyFaults, threads: run.living, wallClockReads: trace.sites() };
  await writeFile(join(dir, "report.json"), JSON.stringify(report, null, 2));

  console.log(`\n${startedAt.slice(0, 16)}Z → ${clock.iso().slice(0, 16)}Z: ${result.passes} passes, ${calls} model calls, $${cost.toFixed(2)}`
    + `${report.costPerThreadDay === null ? "" : ` ($${report.costPerThreadDay.toFixed(2)} per Thread-day)`}`
    + `${decisionsRecorded > 0 ? ` · ${decisionsRecorded} decisions` : ""}`
    + `${failures ? `, ${failures} World failures (events.jsonl)` : ""}${result.stopped ? ` · stopped: ${result.stopped}` : ""}`
    + `${bodyFaults ? `\n  BODY FAULTS: ${bodyFaults} frames left out a drive that was not a number (events.jsonl "body-drive-fault": Thread, where, drive, inputs)` : ""}`);
  console.log(`  by job: ${Object.entries(jobs).sort(([, a], [, b]) => b.cost - a.cost)
    .map(([job, { calls: n, cost: c }]) => `${job} ${n} ($${c.toFixed(2)})`).join(" · ")}`);
  console.log(`  conversations ended: ${Object.entries(endings).map(([why, n]) => `${why} ${n}`).join(", ") || "none"}`
    + ` · social chances: ${Object.entries(run.socialChances).map(([outcome, n]) => `${outcome} ${n}`).join(", ") || "none"}`);
  if (economySummary !== null) {
    if (Array.isArray(economySummary.deliverableReviews) && economySummary.deliverableReviews.length > 0) {
      await writeFile(
        join(dir, "economic-deliverables.json"),
        JSON.stringify(economySummary.deliverableReviews, null, 2),
      );
    }
    const d = economySummary.decisions;
    const v = economySummary.verdicts;
    const judgedInfo = economySummary.judgedDeliverables > 0
      ? ` · judged=${economySummary.judgedDeliverables} (grounded=${economySummary.groundedDeliverables}/${economySummary.judgedDeliverables}, criteria=${economySummary.criteriaMetDeliverables}/${economySummary.judgedDeliverables})`
      : "";
    console.log(`  economy (G1): openBriefs=${economySummary.openBriefs} bids=${economySummary.bids} offers=${economySummary.presented} (accept=${d.accept}, counter=${d.counter}, clarify=${d.clarify}, refuse=${d.refuse}) · contracts=${economySummary.contracts} · deliverables=${economySummary.deliverables} (executed=${economySummary.executedDeliverables})${judgedInfo} · verdicts accepted=${v.accepted}/revision=${v.revision_requested}/rejected=${v.rejected} · ledger balanced=${economySummary.trialBalance.balanced}`);
    if (economySummary.judgeControls !== null) {
      const jc = economySummary.judgeControls;
      console.log(`  judge controls (blind known-good): ${jc.accepted}/${jc.total} accepted (grounded=${jc.grounded}/${jc.total}, criteria=${jc.criteriaMet}/${jc.total})`);
    }
    const rateStr = threadCostPerDay === null ? "n/a" : `$${threadCostPerDay.toFixed(2)}/Thread-day`;
    console.log(`  solvency: earned=${economySummary.grossEarnedCredits} FCR gross (post-tax ${economySummary.netEarnedCredits} FCR, tax ${economySummary.taxWithheldCredits} FCR, living -${economySummary.livingCostDebits} FCR) · Thread model cost $${threadOperatingCost.toFixed(2)} (${rateStr}; judge $${judgeCost.toFixed(2)})`);
    for (const item of Object.values(economySummary.perThread ?? {})) {
      console.log(`    ${item.name}: earned=${item.grossEarnedCredits} FCR (net ${item.netEarnedCredits}, living -${item.livingCostDebits}, bal ${item.balance} FCR) · contracts=${item.acceptedContracts}/${item.contracts} · cost ~${rateStr}`);
    }
  }
  if (!layered.smokePass) printWorldRun(run, { rehearsal: true });
  if (report.wallClockReads.length > 0) {
    console.log("World code read the wall clock (a timing is harmless; World time from it is a leak):");
    for (const { site, reads } of report.wallClockReads.slice(0, 8)) console.log(`  ${reads}× ${site.replace(`${ROOT}/`, "")}`);
  }
  const journeyCount = new DatabaseSync(path, { readOnly: true });
  try {
    const asked = journeyCount.prepare("SELECT COUNT(*) AS n FROM world_journeys").get().n;
    const placed = journeyCount.prepare("SELECT COUNT(*) AS n FROM world_place_locations").get().n;
    console.log(`journeys: ${asked} routes timed, ${placed} neighbourhoods placed${routesKey === null ? " (no GOOGLE_MAPS_ROUTES_API_KEY: World timed none)" : ""}`);
  } finally { journeyCount.close(); }
  console.log(`evidence: ${dir.replace(`${ROOT}/`, "")}/ (report.json, events.jsonl, world.sqlite)`);
  if (smokeGate !== null) console.log(formatGateReport("Layer 1 Smoke", smokeGate));
  if (availability.reason !== null) {
    console.error(`REHEARSAL ABORTED at ${clock.iso()}: models unavailable (${availability.reason}); what it shows after that is not a life.`);
    process.exitCode = 1;
  } else if (smokeGate?.verdict === "fail") {
    console.error(`LAYER 1 SMOKE FAILED (${clock.iso()}): ${smokeGate.failed.join("; ")}`);
    process.exitCode = 1;
  } else if (result.checkpoint?.verdict === "fail") {
    console.error(`REHEARSAL HALTED at day-${result.checkpoint.day} checkpoint (${clock.iso()}): ${result.checkpoint.failed.join("; ")}`);
    process.exitCode = 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch((error) => { process.stderr.write(`World fast-forward: ${error?.stack ?? error}\n`); process.exitCode = 1; });
}
