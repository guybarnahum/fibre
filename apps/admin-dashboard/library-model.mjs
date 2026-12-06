// Pure model for /library — Fibre World Library(ies) Explorer (ADR-0042).
// Handles both offline exported bundles (fibre-library-catalog-v0.1) and
// live Cloudflare Library Worker catalog responses identically.

export const KIND_ORDER = Object.freeze([
  "screening", "article", "discussion", "news", "essay", "play", "abstract", "book", "transcript",
]);

export const KIND_LABELS = Object.freeze({
  screening: "Screenings",
  article: "Articles",
  discussion: "Discussions",
  news: "News",
  essay: "Essays",
  play: "Plays",
  abstract: "Abstracts",
  book: "Books",
  transcript: "Transcripts",
});

const OPEN_LICENSE_RX = /^(?:public\s+domain|cc0(?:\s*1\.0)?|cc[\s-]*by(?:[\s-]*sa)?(?:\s*\d\.\d)?(?:\s+(?:unported|international|generic))?)$/iu;

export function normalizeLibraryCatalog(raw) {
  if (!raw || typeof raw !== "object") throw new TypeError("Library catalog must be a JSON object");
  const rawWorks = Array.isArray(raw.works) ? raw.works : null;
  if (!rawWorks) throw new TypeError("Library catalog must contain a works array");

  const worksByKind = {};
  const worksBySource = {};
  const licenses = {};
  let totalBytes = 0;

  const works = rawWorks.map((entry) => {
    const kind = String(entry.kind ?? "article");
    const source = String(entry.source ?? "unknown");
    const license = String(entry.license ?? "Unknown");
    const size = Number(entry.size ?? 0);
    worksByKind[kind] = (worksByKind[kind] ?? 0) + 1;
    worksBySource[source] = (worksBySource[source] ?? 0) + 1;
    licenses[license] = (licenses[license] ?? 0) + 1;
    totalBytes += size;

    const topics = Array.isArray(entry.topics) ? entry.topics.map(String).filter(Boolean) : [];
    const leads = (Array.isArray(entry.leads) ? entry.leads : []).map((lead) => Object.freeze({
      title: String(lead?.title ?? ""),
      ref: typeof lead?.ref === "string" && lead.ref.trim() ? lead.ref.trim() : null,
    })).filter((l) => l.title);

    return Object.freeze({
      ref: String(entry.ref ?? `${source}:${entry.sourceId ?? entry.title}`),
      source,
      sourceId: String(entry.sourceId ?? ""),
      form: String(entry.form ?? "text"),
      kind,
      title: String(entry.title ?? "Untitled work"),
      byline: entry.byline ? String(entry.byline) : null,
      language: String(entry.language ?? "en"),
      publishedAt: entry.publishedAt ? String(entry.publishedAt) : null,
      fetchedAt: entry.fetchedAt ? String(entry.fetchedAt) : null,
      license,
      openLicense: OPEN_LICENSE_RX.test(license.trim()),
      attribution: String(entry.attribution ?? ""),
      url: entry.url ? String(entry.url) : null,
      topics: Object.freeze(topics),
      leads: Object.freeze(leads),
      editionId: entry.editionId ? String(entry.editionId) : null,
      digest: entry.digest ? String(entry.digest) : null,
      size,
      previewText: typeof entry.previewText === "string" ? entry.previewText : "",
      truncated: Boolean(entry.truncated),
    });
  });

  const recentFetches = (Array.isArray(raw.recentFetches) ? raw.recentFetches : []).map((f) => Object.freeze({
    at: String(f.at ?? ""),
    source: String(f.source ?? ""),
    url: String(f.url ?? ""),
    status: Number(f.status ?? 0),
    bytes: Number(f.bytes ?? 0),
    note: String(f.note ?? ""),
    rejected: String(f.note ?? "").startsWith("rejected:"),
  }));

  const stats = Object.freeze({
    totalWorks: works.length,
    totalEditions: Number(raw.stats?.totalEditions ?? works.filter((w) => w.editionId).length),
    totalBytes: Number(raw.stats?.totalBytes ?? totalBytes),
    fetchLogEntries: Number(raw.stats?.fetchLogEntries ?? recentFetches.length),
    rejectedFetches: Number(raw.stats?.rejectedFetches ?? recentFetches.filter((f) => f.rejected).length),
    worksByKind: Object.freeze(worksByKind),
    worksBySource: Object.freeze(worksBySource),
    licenses: Object.freeze(licenses),
  });

  return Object.freeze({
    contract: String(raw.contract ?? "fibre-library-catalog-v0.1"),
    libraryId: String(raw.libraryId ?? raw.id ?? "library"),
    name: String(raw.name ?? "Fibre Library"),
    storageKind: String(raw.storageKind ?? "local-sqlite"),
    exportedAt: raw.exportedAt ?? raw.asOf ?? null,
    stats,
    works: Object.freeze(works),
    recentFetches: Object.freeze(recentFetches),
  });
}

export function summarizeLibraryHealth(catalog) {
  const total = catalog.works.length;
  const openCount = catalog.works.filter((w) => w.openLicense).length;
  const screenings = catalog.stats.worksByKind.screening ?? 0;
  const kindCount = Object.keys(catalog.stats.worksByKind).length;
  const sourceCount = Object.keys(catalog.stats.worksBySource).length;
  const totalMb = Math.round((catalog.stats.totalBytes / (1024 * 1024)) * 100) / 100;
  return Object.freeze({
    totalWorks: total,
    kindCount,
    sourceCount,
    screenings,
    totalMb,
    openLicencePct: total > 0 ? Math.round((1000 * openCount) / total) / 10 : 100,
    rejectedFetches: catalog.stats.rejectedFetches,
  });
}

export function filterLibraryWorks(catalog, {
  kind = "all",
  source = "all",
  query = "",
  sort = "title",
} = {}) {
  const needle = String(query ?? "").trim().toLowerCase();
  const filtered = catalog.works.filter((w) => {
    if (kind && kind !== "all" && w.kind !== kind) return false;
    if (source && source !== "all" && w.source !== source) return false;
    if (!needle) return true;
    return w.title.toLowerCase().includes(needle)
      || (w.byline && w.byline.toLowerCase().includes(needle))
      || w.topics.some((t) => t.toLowerCase().includes(needle))
      || w.ref.toLowerCase().includes(needle)
      || w.previewText.toLowerCase().includes(needle);
  });

  if (sort === "newest") {
    return filtered.sort((a, b) => String(b.publishedAt ?? "").localeCompare(String(a.publishedAt ?? "")) || a.title.localeCompare(b.title));
  }
  if (sort === "size_desc") {
    return filtered.sort((a, b) => b.size - a.size || a.title.localeCompare(b.title));
  }
  if (sort === "size_asc") {
    return filtered.sort((a, b) => a.size - b.size || a.title.localeCompare(b.title));
  }
  return filtered.sort((a, b) => a.title.localeCompare(b.title));
}
