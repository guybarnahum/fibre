// Role in Fibre: Operator CLI for Gate G3/G5 per-Thread re-genesis against
// World Kernel's private `POST /internal/threads/:threadId/re-genesis` route.
// Safe by default (`--dry-run`): writes nothing unless `--apply` is passed.
// Sends one resting Thread's candidate at a time over the private operator
// channel and reports planned/applied counts, age-anchor status, and continuity.
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";

import { normalizeCloudflareEnvironment } from "../deployment/cloudflare-operator.mjs";
import { topology } from "../validation/encounter-autonomy-probe.mjs";
import { createProgress } from "../shared/progress.mjs";
import { readNeighbourhoodPlacesForCandidate } from "../world/load-neighbourhood-places.mjs";

const USAGE = `usage: node --env-file-if-exists=.env tools/ops/world-re-genesis.mjs --env <staging|production>|--url <worldBaseUrl> --lab <labDir> [--dry-run | --apply (--thread <id|name> | --all)] [--re-genesis-at <iso>] [--reissue-fid] [--no-project-presentation] [--json]`;

export function parseReGenesisOptions(argv) {
  const o = {
    env: null,
    url: null,
    lab: null,
    apply: false,
    all: false,
    threads: [],
    reGenesisAt: null,
    reissueFid: false,
    projectPresentation: true,
    json: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--dry-run") { o.apply = false; continue; }
    if (arg === "--apply") { o.apply = true; continue; }
    if (arg === "--all") { o.all = true; continue; }
    if (arg === "--reissue-fid") { o.reissueFid = true; continue; }
    if (arg === "--no-project-presentation") { o.projectPresentation = false; continue; }
    if (arg === "--json") { o.json = true; continue; }
    if (arg === "--env") o.env = normalizeCloudflareEnvironment(argv[++i]);
    else if (arg === "--url") o.url = String(argv[++i] ?? "").replace(/\/+$/u, "");
    else if (arg === "--lab") o.lab = resolve(String(argv[++i] ?? ""));
    else if (arg === "--thread") {
      o.threads.push(...String(argv[++i] ?? "").split(",").map((s) => s.trim()).filter(Boolean));
    } else if (arg === "--re-genesis-at") o.reGenesisAt = String(argv[++i] ?? "");
    else throw new TypeError(USAGE);
  }
  if ((o.env === null && !o.url) || (o.env !== null && o.url)) {
    throw new TypeError("specify exactly one of --env or --url\n" + USAGE);
  }
  if (!o.lab) throw new TypeError("--lab <labDir> is required\n" + USAGE);
  if (o.apply && !o.all && o.threads.length === 0) {
    throw new TypeError("--apply requires --thread <id|name> (one at a time) or explicit --all");
  }
  if (o.reGenesisAt !== null && !Number.isFinite(Date.parse(o.reGenesisAt))) {
    throw new TypeError(`--re-genesis-at must be an ISO-8601 UTC timestamp (got ${o.reGenesisAt})`);
  }
  return Object.freeze(o);
}

function readGenomeDigestsFromLabCopy(sqlitePath, threadIds) {
  const map = new Map();
  if (!existsSync(sqlitePath)) return map;
  const db = new DatabaseSync(sqlitePath, { readOnly: true });
  try {
    const stmt = db.prepare(`
      SELECT genome_digest
      FROM symbolic_genomes
      WHERE owner_kind='thread' AND owner_id=?
      ORDER BY created_at DESC, genome_id DESC
      LIMIT 1
    `);
    for (const threadId of threadIds) {
      const row = stmt.get(threadId);
      if (typeof row?.genome_digest === "string" && row.genome_digest) {
        map.set(threadId, row.genome_digest);
      }
    }
  } finally {
    db.close();
  }
  return map;
}

export function loadLabReGenesisBatch({ labDir, threads = [], expectedReGenesisAt = null } = {}) {
  const reportPath = join(labDir, "report.json");
  const candidatesPath = join(labDir, "candidates.json");
  if (!existsSync(reportPath)) throw new Error(`missing ${reportPath}`);
  if (!existsSync(candidatesPath)) throw new Error(`missing ${candidatesPath}`);
  const report = JSON.parse(readFileSync(reportPath, "utf8"));
  const rawCandidates = JSON.parse(readFileSync(candidatesPath, "utf8"));
  const list = Array.isArray(rawCandidates) ? rawCandidates : Object.values(rawCandidates);
  const cohortById = new Map((report.cohort ?? []).map((c) => [c.threadId, c]));
  const missingGenomeIds = list
    .map((c) => c.threadId)
    .filter((id) => !cohortById.get(id)?.genomeDigest);
  const fallbackGenomes = missingGenomeIds.length > 0
    ? readGenomeDigestsFromLabCopy(join(labDir, "world-genesis-lab-copy.sqlite"), missingGenomeIds)
    : new Map();

  let entries = list.map((candidate) => {
    const threadId = candidate.threadId;
    const cohort = cohortById.get(threadId) ?? null;
    const name = candidate.civil?.name ?? cohort?.name ?? threadId;
    const expectedGenomeDigest = candidate.civil?.genomeDigest
      ?? candidate.genomeDigest
      ?? cohort?.genomeDigest
      ?? fallbackGenomes.get(threadId)
      ?? null;
    const candidateReGenesisAt = candidate.reGenesisAt ?? report.reGenesisAt;
    if (
      expectedReGenesisAt !== null
      && Date.parse(candidateReGenesisAt) !== Date.parse(expectedReGenesisAt)
    ) {
      throw new Error(
        `REGENESIS_AT_MISMATCH for ${name} (${threadId}): --re-genesis-at ${expectedReGenesisAt} does not match candidate.reGenesisAt ${candidateReGenesisAt}`,
      );
    }
    return Object.freeze({
      threadId,
      name,
      reGenesisAt: candidateReGenesisAt,
      expectedGenomeDigest,
      candidate,
    });
  });

  if (threads.length > 0) {
    const needles = threads.map((s) => s.toLowerCase());
    entries = entries.filter((entry) =>
      needles.some((needle) =>
        entry.threadId.toLowerCase() === needle
        || entry.name.toLowerCase() === needle
        || entry.name.toLowerCase().split(/\s+/u)[0] === needle),
    );
    if (entries.length === 0) {
      throw new Error(`no lab candidates matched --thread ${threads.join(",")}`);
    }
  }
  return Object.freeze({
    labDir,
    reportReGenesisAt: report.reGenesisAt ?? null,
    entries: Object.freeze(entries),
  });
}

const CANONICAL_PORTRAIT_AGE = 25;
const AGE_ANCHOR_TOLERANCE_YEARS = 4;

// Plain FIA reissue reuses the existing ~25yo official ID photo when the
// canonical portrait is unchanged. Only auto-reissue FID during re-genesis when
// the Thread's entry age stays within 21-29; shifted ages (<=20 or >=30) must
// go through Admin Dashboard Age Anchor + FID Photo Correction -> Approve first.
export function shouldAutoReissueFid({ requestedReissueFid, entryAge } = {}) {
  if (!requestedReissueFid) return false;
  const age = Math.trunc(Number(entryAge));
  if (!Number.isSafeInteger(age) || age < 18 || age > 45) return false;
  return Math.abs(age - CANONICAL_PORTRAIT_AGE) <= AGE_ANCHOR_TOLERANCE_YEARS;
}

function summarizeEntryResult(entry, status, body, { heldFidForAgeAnchor = false } = {}) {
  const shortId = entry.threadId.replace(/^(thr_[0-9a-f]{7})[0-9a-f]+$/u, "$1");
  if (status !== 200 || body?.ok !== true) {
    const code = body?.error?.code ?? `HTTP_${status}`;
    const msg = body?.error?.message ?? JSON.stringify(body);
    return `  REFUSED  ${entry.name} (${shortId}) · ${code}: ${msg}`;
  }
  if (body.mode === "dry_run") {
    const r = body.planned.retract;
    const a = body.planned.admit;
    const anchor = body.ageAnchor?.required
      ? `anchor@${body.ageAnchor.targetAgeYears} (Admin Age Anchor + FID Photo Correction)`
      : "no-anchor (FID auto-reissue OK)";
    return `  DRY-RUN  ${entry.name} (${shortId}) · retract mem=${r.memories} rel=${r.lifeRelations} pl=${r.placeEpisodes} int=${r.interests} body=${r.readings + r.engagementReadings + r.perceivedRegard + r.liveHappenings} · admit dob=${a.priorBirthDate}->${a.birthDate} mem=${a.memoriesAdmitted}(core=${a.coreMemoriesAdmitted}) id=${a.identificationsAdmitted} views=${a.viewsAdmitted ?? 0} ledger=${a.feltLedgerRowsAdmitted} · ${anchor} · wrote=false`;
  }
  const r = body.retracted.retracted;
  const a = body.admitted;
  const anchor = body.ageAnchor?.required
    ? `anchor@${body.ageAnchor.targetAgeYears}${heldFidForAgeAnchor ? " (FID held for Age Anchor + Photo Correction)" : ""}`
    : body.fidReissue?.complete
      ? `fid=rev${body.fidReissue.credential?.revision ?? "?"}`
      : "no-anchor";
  const tag = body.idempotentReplay ? "REPLAY  " : "APPLIED ";
  return `  ${tag} ${entry.name} (${shortId}) · retracted mem=${r.memories} pl=${r.placeEpisodes} epoch=${r.lifeEpoch} · admitted dob=${a.birthDate} mem=${a.memoriesAdmitted} id=${a.identificationsAdmitted} views=${a.viewsAdmitted ?? 0} ledger=${a.feltLedgerRowsAdmitted} · start=${a.startingPlaceRef ? "home" : "none"} · ${anchor} · verify=${body.verification?.ok === true ? "OK" : "FAIL"}`;
}

async function main(argv) {
  const o = parseReGenesisOptions(argv);
  const token = process.env.FIBRE_PRIVATE_TOKEN;
  if (!token) throw new Error("FIBRE_PRIVATE_TOKEN is required");
  const baseUrl = o.url ?? topology(o.env).worldBaseUrl;
  const batch = loadLabReGenesisBatch({
    labDir: o.lab,
    threads: o.threads,
    expectedReGenesisAt: o.reGenesisAt,
  });

  const mode = o.apply ? "apply" : "dry-run";
  const progress = createProgress();
  const results = [];
  let failed = 0;

  try {
    for (let i = 0; i < batch.entries.length; i += 1) {
      const entry = batch.entries[i];
      const entryAge = entry.candidate?.entryAge ?? entry.candidate?.lifeCourse?.entryAge ?? entry.candidate?.household?.entryAge ?? null;
      const autoReissueFid = shouldAutoReissueFid({ requestedReissueFid: o.reissueFid, entryAge });
      const heldFidForAgeAnchor = o.reissueFid && !autoReissueFid;
      progress.update(`Thread ${i + 1}/${batch.entries.length} ${entry.name} · ${mode}`);
      const neighbourhoodPlaces = readNeighbourhoodPlacesForCandidate(entry.candidate);
      const response = await fetch(
        `${baseUrl}/internal/threads/${encodeURIComponent(entry.threadId)}/re-genesis`,
        {
          method: "POST",
          headers: {
            Accept: "application/json",
            "Content-Type": "application/json",
            "x-fibre-private-token": token,
          },
          body: JSON.stringify({
            candidate: entry.candidate,
            reGenesisAt: entry.reGenesisAt,
            expectedGenomeDigest: entry.expectedGenomeDigest,
            dryRun: !o.apply,
            projectPresentation: o.projectPresentation,
            reissueFid: autoReissueFid,
            ...(neighbourhoodPlaces !== null ? { neighbourhoodPlaces } : {}),
          }),
          signal: AbortSignal.timeout(60_000),
        },
      );
      const body = await response.json().catch(() => null);
      const ok = response.status === 200 && body?.ok === true;
      if (!ok) failed += 1;
      results.push({ threadId: entry.threadId, name: entry.name, status: response.status, ok, heldFidForAgeAnchor, body });
      progress.note(summarizeEntryResult(entry, response.status, body, { heldFidForAgeAnchor }));
      // On live apply, fail fast on first error so remaining Threads are never touched half-way.
      if (o.apply && !ok) break;
    }
  } finally {
    progress.done();
  }

  if (o.json) {
    process.stdout.write(`${JSON.stringify({ mode, baseUrl, labDir: o.lab, count: results.length, failed, results }, null, 2)}\n`);
  } else {
    process.stdout.write(`re-genesis ${mode} (${o.env ?? baseUrl}): ${results.length - failed}/${results.length} OK, ${failed} refused/failed\n`);
  }
  if (failed > 0) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main(process.argv.slice(2)).catch((error) => {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  });
}
