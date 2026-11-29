// A copy of the whole World, rebuilt locally as one SQLite file, for
// rehearsing it (world:fast-forward). The World's alarm is paused while it is
// read, so the copy is of one moment, and woken again however the copy ends.
// Thread-private: it goes only to .fibre/snapshots/, never anywhere else.
//
//   npm run world:snapshot -- --env staging
import { mkdir, rename, rm, stat, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { normalizeCloudflareEnvironment } from "../deployment/cloudflare-operator.mjs";
import { readWorldSchemaDigest } from "../deployment/world-schema-digest.mjs";
import { topology } from "../validation/encounter-autonomy-probe.mjs";
import { localWorldStateStorage } from "../shared/local-world-state.mjs";
import { installWorldSchemas } from "../../services/world-kernel/src/world-schema-installation.mjs";

const REPO_ROOT = resolve(new URL("../..", import.meta.url).pathname);
const USAGE = "usage: world:snapshot -- --env staging";
// The hourly watchdog at :05 revives a stopped World alarm; a copy must not straddle it.
const QUIET_MINUTES = (minute) => minute >= 8 && minute <= 50;

function options(argv) {
  const config = { env: null };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--env") config.env = normalizeCloudflareEnvironment(argv[++i]);
    else throw new TypeError(USAGE);
  }
  if (config.env === null) throw new TypeError(USAGE);
  return config;
}

// The tables of a World installed locally from this checkout, and how each
// pages: by rowid, or by offset for the few without one; a kept book's
// megabyte chunks two to a page.
export function snapshotTables(path) {
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    return db.prepare(`SELECT name,sql FROM sqlite_master WHERE type='table'
      AND name NOT LIKE 'sqlite_%' ORDER BY name`).all()
      .map(({ name, sql }) => ({ name, rowid: !/\bWITHOUT\s+ROWID\b/iu.test(sql ?? ""),
        limit: /\bBLOB\b/iu.test(sql ?? "") ? 2 : 1000 }));
  } finally { db.close(); }
}

// Rebuilds rows read from the World into a freshly installed local World of
// the same schema: guards are lifted while the copy goes in, then restored.
export function rebuildWorld(path, pages) {
  const db = new DatabaseSync(path);
  try {
    db.exec("PRAGMA foreign_keys=OFF");
    const triggers = db.prepare("SELECT name,sql FROM sqlite_master WHERE type='trigger' AND sql IS NOT NULL").all();
    for (const { name } of triggers) db.exec(`DROP TRIGGER "${name.replaceAll('"', '""')}"`);
    const cleared = new Set(), counts = {};
    db.exec("BEGIN");
    for (const { table, columns, rows } of pages) {
      const quoted = `"${table.replaceAll('"', '""')}"`;
      if (!cleared.has(table)) { db.exec(`DELETE FROM ${quoted}`); cleared.add(table); counts[table] = 0; }
      if (rows.length === 0) continue;
      const insert = db.prepare(`INSERT INTO ${quoted} (${columns.map((c) => `"${c.replaceAll('"', '""')}"`).join(",")})
        VALUES (${columns.map(() => "?").join(",")})`);
      for (const row of rows) insert.run(...row.map((value) => value?.$bytes === undefined ? value : Buffer.from(value.$bytes, "base64")));
      counts[table] += rows.length;
    }
    db.exec("COMMIT");
    for (const { sql } of triggers) db.exec(sql);
    const dangling = db.prepare("PRAGMA foreign_key_check").all().length;
    // Everything into the one file, so a copy of it is the whole World
    // (review, Nov 27): no write may wait in a -wal beside it.
    db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
    const mode = db.prepare("PRAGMA journal_mode=DELETE").get().journal_mode;
    if (mode !== "delete") throw new Error(`the copy is still open elsewhere (journal ${mode}); nothing was renamed`);
    return { counts, dangling };
  } finally { db.close(); }
}

async function main(argv) {
  const args = options(argv);
  const token = process.env.FIBRE_PRIVATE_TOKEN;
  if (!token) throw new Error("FIBRE_PRIVATE_TOKEN is required");
  const minute = new Date().getUTCMinutes();
  if (!QUIET_MINUTES(minute)) throw new Error(`start between :08 and :50 past the hour (the World's hourly watchdog runs at :05); it is :${String(minute).padStart(2, "0")}`);
  const base = topology(args.env).worldBaseUrl;
  const headers = { "x-fibre-private-token": token };
  const call = async (path, init = {}) => {
    const response = await fetch(new URL(path, base), { ...init, headers, signal: AbortSignal.timeout(120_000) });
    const payload = await response.json().catch(() => null);
    if (!response.ok || payload === null) throw new Error(`${path} failed HTTP ${response.status}: ${JSON.stringify(payload?.error ?? payload ?? "")}`);
    return payload;
  };
  const listing = await call("/internal/world/snapshot");
  const local = await readWorldSchemaDigest({ repoRoot: REPO_ROOT });
  if (listing.schemaDigest !== local) throw new Error(`the deployed World schema (${String(listing.schemaDigest).slice(0, 7)}) differs from this checkout's (${local.slice(0, 7)}): check out the deployed commit first`);
  const path = join(REPO_ROOT, ".fibre", "snapshots", `world-${args.env}-copying.sqlite`);
  await mkdir(dirname(path), { recursive: true });
  for (const suffix of ["", "-wal", "-shm"]) await rm(path + suffix, { force: true });
  installWorldSchemas(localWorldStateStorage(path, { driverId: "sqlite-world-snapshot" }), { schemaDigest: local });
  const tables = snapshotTables(path);

  await call("/internal/reconciliation/stop", { method: "POST" });
  let at, pages = [], rows = 0;
  try {
    at = new Date().toISOString();
    for (const { name, rowid, limit } of tables) {
      let cursor = rowid ? {} : { offset: 0 };
      for (;;) {
        const query = new URLSearchParams({ table: name, limit: String(limit),
          ...(cursor.after !== undefined ? { after: String(cursor.after) } : {}),
          ...(cursor.offset !== undefined ? { offset: String(cursor.offset) } : {}) });
        const page = await call(`/internal/world/snapshot?${query}`);
        pages.push(page);
        rows += page.rows.length;
        if (page.next === null) break;
        cursor = page.next;
      }
      process.stdout.write(`\r  copied ${rows} rows · ${name.padEnd(48)}`);
    }
  } finally {
    process.stdout.write("\n");
    // However the copy ends, the World is woken; if that fails, say so loudly.
    await call("/internal/reconciliation/wake", { method: "POST" }).catch((error) => {
      throw new Error(`${error.message}. THE WORLD IS PAUSED: wake it now (the hourly watchdog at :05 also retries)`);
    });
  }

  const stamp = at.replaceAll(":", "-");
  const { counts, dangling } = rebuildWorld(path, pages);
  const final = join(REPO_ROOT, ".fibre", "snapshots", `world-${args.env}-${stamp}.sqlite`);
  await rename(path, final);
  const meta = { env: args.env, at, gitSha: listing.gitSha, schemaDigest: local, rows, tables: counts, dangling };
  await writeFile(`${final}.json`, JSON.stringify(meta, null, 2));
  const size = (await stat(final)).size;
  console.log(`World ${args.env} at ${at} (${String(listing.gitSha).slice(0, 7)}): ${rows} rows in ${Object.keys(counts).length} tables, ${(size / 1e6).toFixed(1)} MB`);
  if (dangling > 0) console.log(`  ${dangling} references point at rows the copy does not hold: the copy may not be of one moment`);
  console.log(`snapshot: .fibre/snapshots/world-${args.env}-${stamp}.sqlite`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch((error) => { process.stderr.write(`World snapshot: ${error.message}\n`); process.exitCode = 1; });
}
