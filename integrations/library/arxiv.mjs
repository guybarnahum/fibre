// arXiv metadata & abstracts adapter (ADR-0042 L-4): fetches CC0 1.0 scientific
// and technical abstracts via the official arXiv Atom API from fixed Thread-blind
// categories. Metadata and abstracts are attested CC0 by arXiv's Terms of Use.
import { decodeHtmlEntities } from "./global-voices.mjs";

const ARXIV_API = "https://export.arxiv.org/api/query";
const USER_AGENT = "FibreWorldLibrary/1.0 (https://insidefibre.com; offline open-licence library)";
const ATTEMPTS = 2;
const RETRY_AFTER_MS = 3_000;

export const DEFAULT_ARXIV_CATEGORIES = Object.freeze([
  Object.freeze({ code: "cs.AI", label: "artificial intelligence" }),
  Object.freeze({ code: "cs.HC", label: "human-computer interaction" }),
  Object.freeze({ code: "q-bio.PE", label: "ecology & evolution" }),
  Object.freeze({ code: "econ.GN", label: "economics" }),
  Object.freeze({ code: "astro-ph.EP", label: "planetary science" }),
  Object.freeze({ code: "physics.soc-ph", label: "social systems" }),
]);

const CATEGORY_LABEL = new Map(DEFAULT_ARXIV_CATEGORIES.map((c) => [c.code, c.label]));
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const busy = (status) => status === 429 || status >= 500;

export function arxivRef(arxivId) {
  return `arxiv:${String(arxivId).trim()}`;
}

export function arxivQueryUrl({ categories = DEFAULT_ARXIV_CATEGORIES.map((c) => c.code), maxResults = 18 } = {}) {
  const query = categories.map((code) => `cat:${code}`).join(" OR ");
  const params = new URLSearchParams({
    search_query: query,
    sortBy: "submittedDate",
    sortOrder: "descending",
    start: "0",
    max_results: String(Math.max(1, Math.min(50, Number(maxResults) || 18))),
  });
  return `${ARXIV_API}?${params.toString()}`;
}

function tagText(xml, tag) {
  const match = new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)<\\/${tag}>`, "iu").exec(xml);
  return match ? decodeHtmlEntities(match[1]).replace(/\s+/gu, " ").trim() : "";
}

export function parseArxivAtom(xml, { fetchedAt }) {
  const entries = [];
  const rx = /<entry>([\s\S]*?)<\/entry>/giu;
  for (const match of String(xml ?? "").matchAll(rx)) {
    const block = match[1];
    const url = tagText(block, "id");
    const idMatch = /\/abs\/([^\s/]+)$/iu.exec(url);
    const sourceId = idMatch ? idMatch[1].replace(/v\d+$/u, "") : "";
    const title = tagText(block, "title");
    const summary = tagText(block, "summary");
    const publishedAt = tagText(block, "published") || null;
    if (!sourceId || !url || !title || summary.length < 80) continue;

    const authors = [...block.matchAll(/<author>\s*<name>([\s\S]*?)<\/name>[\s\S]*?<\/author>/giu)]
      .map((m) => decodeHtmlEntities(m[1]).replace(/\s+/gu, " ").trim())
      .filter(Boolean);
    const byline = authors.length === 0
      ? "arXiv authors"
      : (authors.length <= 3 ? authors.join(", ") : `${authors[0]}, ${authors[1]} et al.`);

    const catCodes = [...block.matchAll(/<category\b[^>]*term=["']([^"']+)["']/giu)].map((m) => m[1].trim());
    const topics = [...new Set(catCodes.map((code) => CATEGORY_LABEL.get(code) ?? code))].slice(0, 6);
    const canonicalUrl = url.replace(/^http:\/\//iu, "https://");
    const plainText = `${title}\nBy ${byline}\n\n${summary}`;

    entries.push({
      work: Object.freeze({
        ref: arxivRef(sourceId),
        source: "arxiv",
        sourceId,
        form: "text",
        kind: "abstract",
        title,
        byline,
        language: "en",
        publishedAt,
        fetchedAt,
        license: "CC0 1.0",
        attribution: `${byline}, arXiv:${sourceId} metadata & abstract (CC0 1.0)`,
        url: canonicalUrl,
        topics,
        leads: [],
      }),
      plainText,
    });
  }
  return entries;
}

export async function fillArxivAbstracts({
  store,
  categories = DEFAULT_ARXIV_CATEGORIES.map((c) => c.code),
  maxAbstracts = 18,
  fetchImpl = globalThis.fetch,
  now = () => new Date().toISOString(),
} = {}) {
  const url = arxivQueryUrl({ categories, maxResults: maxAbstracts });
  const fetchedAt = now();
  let xml = null;
  let status = 0;
  let errorNote = null;

  for (let attempt = 1; attempt <= ATTEMPTS; attempt += 1) {
    try {
      const response = await fetchImpl(url, {
        headers: { "User-Agent": USER_AGENT, Accept: "application/atom+xml, application/xml, text/xml" },
        redirect: "follow",
        signal: AbortSignal.timeout(25_000),
      });
      status = response.status;
      if (response.ok) {
        xml = await response.text();
        break;
      }
      errorNote = `arxiv HTTP ${response.status}`;
      await response.body?.cancel?.().catch?.(() => {});
      if (!busy(response.status)) break;
    } catch (error) {
      errorNote = String(error?.message ?? error);
    }
    if (attempt < ATTEMPTS) await pause(RETRY_AFTER_MS);
  }

  if (!xml) {
    store.recordFetchLog({ at: fetchedAt, source: "arxiv", url, status, bytes: 0, note: errorNote ?? "arxiv unavailable" });
    return Object.freeze({ admitted: [] });
  }

  const parsed = parseArxivAtom(xml, { fetchedAt }).slice(0, maxAbstracts);
  store.recordFetchLog({
    at: fetchedAt,
    source: "arxiv",
    url,
    status,
    bytes: Buffer.byteLength(xml, "utf8"),
    note: `fetched ${parsed.length} abstracts`,
  });

  const admitted = [];
  for (const item of parsed) {
    const stored = store.recordWorkAndEdition(item.work, item.plainText);
    admitted.push({ ...stored, title: item.work.title, publishedAt: item.work.publishedAt });
  }
  return Object.freeze({ admitted });
}

export { ARXIV_API };
