// Offline read-only exporter turning any local Fibre Library SQLite store
// (.fibre/library/library.sqlite) into a browser-loadable catalog bundle
// (fibre-library-catalog-v0.1) for Admin Dashboard's /library Explorer.
// Zero cloud/DO reads; keeps all media strictly outside Git.
//
//   npm run library:export -- [--db .fibre/library/library.sqlite] [--name "Local Rehearsal Library"] [--out .fibre/cockpit-exports/library-bundle.json]
import { mkdir, writeFile } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { openLibraryStore } from "../../integrations/library/library-store.mjs";

const ROOT = resolve(new URL("../..", import.meta.url).pathname);
const DEFAULT_DB = join(ROOT, ".fibre", "library", "library.sqlite");
const DEFAULT_OUT = join(ROOT, ".fibre", "cockpit-exports", "library-bundle.json");
const DEFAULT_MAX_PREVIEW_CHARS = 3_600;
const USAGE = "usage: library:export -- [--db <path>] [--name <label>] [--out <file>] [--max-preview <chars>]";

export function buildLibraryCatalogBundle({
  dbPath,
  name = null,
  storageKind = "local-sqlite",
  maxPreviewChars = DEFAULT_MAX_PREVIEW_CHARS,
  recentFetchLimit = 60,
  now = () => new Date().toISOString(),
}) {
  const store = openLibraryStore(dbPath, { readOnly: true });
  try {
    const rows = store.db.prepare(`
      SELECT w.ref, w.source, w.source_id, w.form, w.kind, w.title, w.byline,
             w.language, w.published_at, w.fetched_at, w.license, w.attribution,
             w.url, w.topics_json, w.leads_json, w.edition_id,
             e.size, e.digest, e.body_start, e.body_end, e.bytes
      FROM works w
      LEFT JOIN editions e ON e.edition_id = w.edition_id
      ORDER BY w.kind ASC, lower(w.title) ASC
    `).all();

    const worksByKind = {};
    const worksBySource = {};
    const licenses = {};
    let totalBytes = 0;

    const works = rows.map((row) => {
      worksByKind[row.kind] = (worksByKind[row.kind] ?? 0) + 1;
      worksBySource[row.source] = (worksBySource[row.source] ?? 0) + 1;
      licenses[row.license] = (licenses[row.license] ?? 0) + 1;
      const size = Number(row.size ?? 0);
      totalBytes += size;

      let previewText = "";
      let truncated = false;
      if (row.bytes) {
        const buf = Buffer.from(row.bytes);
        const start = Math.max(0, Number(row.body_start ?? 0));
        const end = Math.min(buf.length, Number(row.body_end ?? buf.length));
        const body = buf.subarray(start, end).toString("utf8").trim();
        if (body.length > maxPreviewChars) {
          previewText = `${body.slice(0, maxPreviewChars).trimEnd()}…`;
          truncated = true;
        } else {
          previewText = body;
        }
      }

      return {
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
        editionId: row.edition_id ?? null,
        digest: row.digest ?? null,
        size,
        previewText,
        truncated,
      };
    });

    const stats = store.stats();
    const recentFetches = store.db.prepare(
      "SELECT at, source, url, status, bytes, note FROM fetch_log ORDER BY rowid DESC LIMIT ?",
    ).all(recentFetchLimit).map((r) => ({
      at: r.at,
      source: r.source,
      url: r.url,
      status: Number(r.status),
      bytes: Number(r.bytes),
      note: r.note ?? "",
    }));

    const rejectedCount = Number(
      store.db.prepare("SELECT COUNT(*) AS n FROM fetch_log WHERE note LIKE 'rejected:%'").get()?.n ?? 0,
    );

    const fileBase = basename(String(dbPath), ".sqlite");
    return {
      contract: "fibre-library-catalog-v0.1",
      libraryId: fileBase || "library",
      name: name || (fileBase === "library" ? "Offline Rehearsal Library" : `Library · ${fileBase}`),
      storageKind,
      exportedAt: now(),
      stats: {
        totalWorks: stats.totalWorks,
        totalEditions: stats.totalEditions,
        totalBytes,
        fetchLogEntries: stats.fetchLogEntries,
        rejectedFetches: rejectedCount,
        worksByKind,
        worksBySource,
        licenses,
      },
      works,
      recentFetches,
    };
  } finally {
    store.close();
  }
}

function parseArgs(argv) {
  const opts = { db: DEFAULT_DB, name: null, out: DEFAULT_OUT, maxPreviewChars: DEFAULT_MAX_PREVIEW_CHARS };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--db") opts.db = resolve(argv[++i]);
    else if (arg.startsWith("--db=")) opts.db = resolve(arg.slice(5));
    else if (arg === "--name") opts.name = argv[++i];
    else if (arg.startsWith("--name=")) opts.name = arg.slice(7);
    else if (arg === "--out") opts.out = resolve(argv[++i]);
    else if (arg.startsWith("--out=")) opts.out = resolve(arg.slice(6));
    else if (arg === "--max-preview") opts.maxPreviewChars = Number(argv[++i]);
    else if (arg.startsWith("--max-preview=")) opts.maxPreviewChars = Number(arg.slice(14));
    else throw new TypeError(USAGE);
  }
  if (!(opts.maxPreviewChars > 0)) throw new TypeError(USAGE);
  return opts;
}

async function main(argv) {
  const opts = parseArgs(argv);
  const bundle = buildLibraryCatalogBundle({
    dbPath: opts.db,
    name: opts.name,
    maxPreviewChars: opts.maxPreviewChars,
  });
  await mkdir(dirname(opts.out), { recursive: true });
  await writeFile(opts.out, JSON.stringify(bundle, null, 2));
  console.log(`Exported ${bundle.stats.totalWorks} works (${(bundle.stats.totalBytes / 1024).toFixed(1)} KiB corpus) -> ${opts.out}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch((error) => {
    process.stderr.write(`Library export failed: ${error?.message ?? error}\n`);
    process.exitCode = 1;
  });
}
