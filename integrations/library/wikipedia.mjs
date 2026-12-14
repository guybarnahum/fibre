// Wikipedia source adapter (ADR-0042 L-3): fetches CC BY-SA 4.0 encyclopaedic
// articles via the official MediaWiki Action API, from fixed Thread-blind seeds
// plus bounded link closure (depth 1-2). Never queries by Thread interests.
const WIKIPEDIA_API = "https://en.wikipedia.org/w/api.php";
const USER_AGENT = "FibreWorldLibrary/1.0 (https://insidefibre.com; offline open-licence library)";
const ATTEMPTS = 2;
const RETRY_AFTER_MS = 1_500;
const REQUEST_GAP_MS = 250;

const MAINTENANCE_CATEGORY_RX = /^(?:all\s+articles|articles\s+(?:with|needing|containing|lacking|that|to\s+be|sourced|unsourced)|cs1|webarchive|short\s+description|commons\s+category|wikipedia\s+|use\s+(?:dmy|mdy|american|british)|pages\s+(?:using|with)|accuracy\s+disputes|coordinates\s+on\s+wikidata|infobox|official\s+website|good\s+articles|featured\s+articles|harv\s+and\s+sfn)/iu;

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const busy = (status) => status === 429 || status >= 500;

export function wikipediaRef(pageId) {
  return `wikipedia:${String(pageId).trim()}`;
}

export function cleanWikipediaCategories(categories = []) {
  const out = [];
  const seen = new Set();
  for (const item of categories) {
    const raw = typeof item === "string" ? item : String(item?.title ?? "");
    const stripped = raw.replace(/^Category:/iu, "").trim();
    if (!stripped || MAINTENANCE_CATEGORY_RX.test(stripped)) continue;
    const key = stripped.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(stripped);
  }
  return out;
}

export function cleanWikipediaLeads(links = [], { selfTitle = "" } = {}) {
  const selfKey = selfTitle.trim().toLowerCase();
  const out = [];
  const seen = new Set();
  for (const item of links) {
    if (item && typeof item === "object" && item.ns !== undefined && item.ns !== 0) continue;
    const title = (typeof item === "string" ? item : String(item?.title ?? "")).trim();
    if (!title || title.includes(":")) continue;
    const key = title.toLowerCase();
    if (key === selfKey || seen.has(key)) continue;
    seen.add(key);
    out.push({ title, ref: null });
  }
  return out;
}

async function fetchJson(url, { fetchImpl = globalThis.fetch } = {}) {
  let lastError = null;
  let lastStatus = 0;
  for (let attempt = 1; attempt <= ATTEMPTS; attempt += 1) {
    try {
      const response = await fetchImpl(url, {
        headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
        redirect: "follow",
        signal: AbortSignal.timeout(20_000),
      });
      lastStatus = response.status;
      if (response.ok) {
        const text = await response.text();
        return { status: response.status, bytes: Buffer.byteLength(text, "utf8"), data: JSON.parse(text) };
      }
      lastError = `wikipedia HTTP ${response.status}`;
      await response.body?.cancel?.().catch?.(() => {});
      if (!busy(response.status)) break;
    } catch (error) {
      lastError = String(error?.message ?? error);
    }
    if (attempt < ATTEMPTS) await pause(RETRY_AFTER_MS);
  }
  return { status: lastStatus, bytes: 0, data: null, error: lastError ?? "wikipedia unavailable" };
}

export function wikipediaArticleApiUrl(title, { language = "en", maxLinks = 25 } = {}) {
  const host = `https://${language}.wikipedia.org/w/api.php`;
  const params = new URLSearchParams({
    action: "query",
    format: "json",
    formatversion: "2",
    redirects: "1",
    titles: title,
    prop: "extracts|categories|links|revisions|info",
    explaintext: "1",
    exsectionformat: "plain",
    clshow: "!hidden",
    cllimit: "20",
    plnamespace: "0",
    pllimit: String(Math.max(1, Math.min(50, maxLinks))),
    rvprop: "timestamp",
    inprop: "url",
  });
  return `${host}?${params.toString()}`;
}

export async function fetchWikipediaArticle(title, {
  language = "en",
  maxLinks = 25,
  fetchImpl = globalThis.fetch,
  now = () => new Date().toISOString(),
} = {}) {
  const url = wikipediaArticleApiUrl(title, { language, maxLinks });
  const fetchedAt = now();
  const res = await fetchJson(url, { fetchImpl });
  if (!res.data) {
    return {
      ok: false,
      log: { at: fetchedAt, source: "wikipedia", url, status: res.status, bytes: 0, note: res.error },
    };
  }
  const page = (res.data?.query?.pages ?? [])[0];
  if (!page || page.missing || !page.pageid || typeof page.extract !== "string" || !page.extract.trim()) {
    return {
      ok: false,
      log: { at: fetchedAt, source: "wikipedia", url, status: res.status, bytes: res.bytes, note: `missing or empty article: ${title}` },
    };
  }
  const plainText = page.extract.replace(/\r\n/gu, "\n").trim();
  const canonicalUrl = typeof page.fullurl === "string" && page.fullurl.startsWith("https://")
    ? page.fullurl
    : `https://${language}.wikipedia.org/wiki/${encodeURIComponent(page.title.replaceAll(" ", "_"))}`;
  const publishedAt = page.revisions?.[0]?.timestamp ?? null;
  const topics = cleanWikipediaCategories(page.categories ?? []);
  const leads = cleanWikipediaLeads(page.links ?? [], { selfTitle: page.title });
  const work = Object.freeze({
    ref: wikipediaRef(page.pageid),
    source: "wikipedia",
    sourceId: String(page.pageid),
    form: "text",
    kind: "article",
    title: page.title,
    byline: "Wikipedia contributors",
    language,
    publishedAt,
    fetchedAt,
    license: "CC BY-SA 4.0",
    attribution: `Wikipedia contributors, "${page.title}" (CC BY-SA 4.0)`,
    url: canonicalUrl,
    topics,
    leads,
  });
  return {
    ok: true,
    work,
    plainText,
    log: { at: fetchedAt, source: "wikipedia", url, status: res.status, bytes: res.bytes, note: `admitted ${work.ref}` },
  };
}

// Fill the Library store from fixed Thread-blind Wikipedia seed titles, expanding
// outbound article links up to bounded depth (1-2) and maxArticles, then resolving
// leads_json = [{ title, ref | null }] against the held store.
export async function fillWikipediaFromSeeds({
  store,
  seeds,
  language = "en",
  depth = 1,
  maxLinksPerSeed = 4,
  maxArticles = 60,
  gapMs = REQUEST_GAP_MS,
  fetchImpl = globalThis.fetch,
  now = () => new Date().toISOString(),
  onProgress = null,
} = {}) {
  const maxDepth = Math.max(0, Math.min(2, Number(depth) || 0));
  const queue = seeds.map((title) => ({ title: String(title).trim(), level: 0 })).filter((item) => item.title);
  const visited = new Set();
  const admitted = [];
  const skipped = [];

  while (queue.length > 0 && admitted.length < maxArticles) {
    const { title, level } = queue.shift();
    const key = title.toLowerCase();
    if (visited.has(key)) continue;
    visited.add(key);

    const result = await fetchWikipediaArticle(title, { language, maxLinks: Math.max(12, maxLinksPerSeed * 3), fetchImpl, now });
    store.recordFetchLog(result.log);
    if (!result.ok) {
      skipped.push({ title, reason: result.log.note });
    } else {
      visited.add(result.work.title.toLowerCase());
      const stored = store.recordWorkAndEdition(result.work, result.plainText);
      admitted.push({ ...stored, title: result.work.title, level });
      if (level < maxDepth) {
        for (const lead of result.work.leads.slice(0, maxLinksPerSeed)) {
          if (!visited.has(lead.title.toLowerCase())) {
            queue.push({ title: lead.title, level: level + 1 });
          }
        }
      }
    }
    onProgress?.({
      done: admitted.length,
      total: maxArticles,
      attempted: admitted.length + skipped.length,
      title: result.ok ? result.work.title : title,
      ok: result.ok,
    });
    if (gapMs > 0 && queue.length > 0 && admitted.length < maxArticles) {
      await pause(gapMs);
    }
  }

  const leadResolution = store.resolveStoredLeads();
  return Object.freeze({ admitted, skipped, leadResolution });
}

export { WIKIPEDIA_API };
