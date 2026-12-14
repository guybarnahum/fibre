// Sync the local offline Library SQLite store (.fibre/library/library.sqlite)
// to the deployed Cloudflare Library service (D1 manifest + R2 immutable blobs).
// Idempotent: queries /internal/sync/held and uploads only missing editions.
// Zero media content ever enters Git.
//
//   npm run library:sync -- --env staging [--db .fibre/library/library.sqlite] [--file .env] [--concurrency 6]
import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

import { openLibraryStore } from "#integrations/library/library-store.mjs";
import {
  normalizeCloudflareEnvironment,
  parseOperatorEnv,
  repoRootFrom,
} from "../deployment/cloudflare-operator.mjs";

const USAGE = "usage: library:sync -- --env <staging|production> [--db .fibre/library/library.sqlite] [--url <workerUrl>] [--file .env] [--concurrency 6] [--force]";

function parseArgs(argv) {
  const opts = { env: null, db: null, url: null, file: null, concurrency: 6, force: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--env") opts.env = argv[++i];
    else if (arg.startsWith("--env=")) opts.env = arg.slice(6);
    else if (arg === "--db") opts.db = argv[++i];
    else if (arg.startsWith("--db=")) opts.db = arg.slice(5);
    else if (arg === "--url") opts.url = argv[++i];
    else if (arg.startsWith("--url=")) opts.url = arg.slice(6);
    else if (arg === "--file") opts.file = argv[++i];
    else if (arg.startsWith("--file=")) opts.file = arg.slice(7);
    else if (arg === "--concurrency") opts.concurrency = Number(argv[++i]);
    else if (arg.startsWith("--concurrency=")) opts.concurrency = Number(arg.slice(14));
    else if (arg === "--force") opts.force = true;
    else throw new TypeError(USAGE);
  }
  if (!opts.env) throw new TypeError(USAGE);
  return { ...opts, environment: normalizeCloudflareEnvironment(opts.env) };
}

async function resolveWorkerUrl(repoRoot, environment, explicitUrl) {
  if (explicitUrl) return explicitUrl.replace(/\/+$/u, "");
  const evidencePath = resolve(repoRoot, ".fibre", "cloudflare", environment, "library-deployment.json");
  const evidence = JSON.parse(await readFile(evidencePath, "utf8"));
  if (!evidence.workerUrl) throw new Error(`missing workerUrl in ${evidencePath}; run npm run library:deploy -- --env ${environment} first`);
  return String(evidence.workerUrl).replace(/\/+$/u, "");
}

async function main(argv) {
  const opts = parseArgs(argv);
  const repoRoot = repoRootFrom(import.meta.url);
  const fileVars = opts.file ? parseOperatorEnv(await readFile(resolve(repoRoot, opts.file), "utf8")) : {};
  const env = { ...process.env, ...fileVars };
  const token = String(env.FIBRE_PRIVATE_TOKEN ?? "").trim();
  if (!token) throw new Error("FIBRE_PRIVATE_TOKEN is required (pass --file .env)");

  const baseUrl = await resolveWorkerUrl(repoRoot, opts.environment, opts.url);
  const dbPath = resolve(opts.db ?? join(repoRoot, ".fibre", "library", "library.sqlite"));
  const headers = { Authorization: `Bearer ${token}`, "Content-Type": "application/json", Accept: "application/json" };

  const heldRes = await fetch(`${baseUrl}/internal/sync/held`, {
    headers,
    signal: AbortSignal.timeout(20_000),
  });
  if (!heldRes.ok) throw new Error(`remote /internal/sync/held returned HTTP ${heldRes.status}`);
  const heldSet = new Set(opts.force ? [] : ((await heldRes.json()).editions ?? []));

  const store = openLibraryStore(dbPath, { readOnly: true });
  try {
    const rows = store.db.prepare(`
      SELECT w.ref, w.source, w.source_id, w.form, w.kind, w.title, w.byline,
             w.language, w.published_at, w.fetched_at, w.license, w.attribution,
             w.url, w.topics_json, w.leads_json, w.edition_id,
             e.body_start, e.body_end, e.bytes
      FROM works w
      JOIN editions e ON e.edition_id = w.edition_id
      ORDER BY w.kind ASC, w.ref ASC
    `).all();

    const toUpload = rows.filter((r) => !heldSet.has(r.edition_id));
    console.log(`Library sync -> ${baseUrl}: total=${rows.length}, alreadyHeld=${rows.length - toUpload.length}, uploading=${toUpload.length}`);

    let cursor = 0;
    let uploaded = 0;
    let failed = 0;

    async function worker() {
      while (cursor < toUpload.length) {
        const idx = cursor;
        cursor += 1;
        const row = toUpload[idx];
        const payload = {
          work: {
            ref: row.ref,
            source: row.source,
            sourceId: row.source_id,
            form: row.form,
            kind: row.kind,
            title: row.title,
            byline: row.byline ?? null,
            language: row.language,
            publishedAt: row.published_at ?? null,
            fetchedAt: row.fetched_at,
            license: row.license,
            attribution: row.attribution,
            url: row.url,
            topics: JSON.parse(row.topics_json || "[]"),
            leads: JSON.parse(row.leads_json || "[]"),
          },
          text: Buffer.from(row.bytes).toString("utf8"),
          bodyStart: Number(row.body_start ?? 0),
          bodyEnd: Number(row.body_end ?? row.bytes.byteLength),
        };
        const res = await fetch(`${baseUrl}/internal/sync/edition`, {
          method: "POST",
          headers,
          body: JSON.stringify(payload),
          signal: AbortSignal.timeout(30_000),
        });
        if (!res.ok) {
          failed += 1;
          console.error(`  FAIL ${row.ref}: HTTP ${res.status} ${await res.text()}`);
        } else {
          uploaded += 1;
          if (uploaded === toUpload.length || uploaded % 25 === 0) {
            console.log(`  synced ${uploaded}/${toUpload.length}: ${row.title}`);
          }
        }
      }
    }

    const workers = Array.from({ length: Math.max(1, Math.min(opts.concurrency, toUpload.length || 1)) }, () => worker());
    await Promise.all(workers);

    const recentLogs = store.db.prepare(
      "SELECT at, source, url, status, bytes, note FROM fetch_log ORDER BY rowid DESC LIMIT 60",
    ).all();
    if (recentLogs.length > 0 && toUpload.length > 0) {
      await fetch(`${baseUrl}/internal/sync/fetch-log`, {
        method: "POST",
        headers,
        body: JSON.stringify({ entries: recentLogs }),
        signal: AbortSignal.timeout(20_000),
      });
    }

    const healthRes = await fetch(`${baseUrl}/health`, { signal: AbortSignal.timeout(15_000) });
    if (!healthRes.ok) throw new Error(`remote /health returned HTTP ${healthRes.status}`);
    const health = await healthRes.json().catch(() => ({}));
    console.log(`SYNC COMPLETE uploaded=${uploaded} failed=${failed} remoteWorks=${health.works} remoteEditions=${health.editions}`);
    if (failed > 0) process.exitCode = 1;
  } finally {
    store.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch((error) => {
    process.stderr.write(`Library sync failed: ${error?.message ?? error}\n`);
    process.exitCode = 1;
  });
}
