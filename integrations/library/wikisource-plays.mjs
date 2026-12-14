// Wikisource plays adapter (ADR-0042 L-4): fetches public-domain dramatic works
// (one-act plays & acts with dialogue and stage directions) via the official
// Wikisource MediaWiki Action API, from fixed Thread-blind seeds.
const WIKISOURCE_API = "https://en.wikisource.org/w/api.php";
const USER_AGENT = "FibreWorldLibrary/1.0 (https://insidefibre.com; offline open-licence library)";
const ATTEMPTS = 2;
const RETRY_AFTER_MS = 1_500;
const REQUEST_GAP_MS = 250;

// Curated fixed Thread-blind public-domain plays on English Wikisource (pre-1929).
// Each carries its real historical year so publishedAt <= World now without clock leaks.
export const FIXED_WIKISOURCE_PLAYS = Object.freeze([
  Object.freeze({ page: "A Doll's House/Act I", title: "A Doll's House (Act I)", byline: "Henrik Ibsen", publishedAt: "1879-01-01T00:00:00Z", topics: ["drama", "family", "autonomy", "society"] }),
  Object.freeze({ page: "A Doll's House/Act II", title: "A Doll's House (Act II)", byline: "Henrik Ibsen", publishedAt: "1879-01-01T00:00:00Z", topics: ["drama", "family", "autonomy", "conflict"] }),
  Object.freeze({ page: "An Enemy of the People (Ibsen)/Act I", title: "An Enemy of the People (Act I)", byline: "Henrik Ibsen", publishedAt: "1882-01-01T00:00:00Z", topics: ["drama", "public health", "civic truth", "conflict"] }),
  Object.freeze({ page: "An Enemy of the People (Ibsen)/Act IV", title: "An Enemy of the People (Act IV)", byline: "Henrik Ibsen", publishedAt: "1882-01-01T00:00:00Z", topics: ["drama", "crowd", "civic truth", "speech"] }),
  Object.freeze({ page: "The Importance of Being Earnest/Act I", title: "The Importance of Being Earnest (Act I)", byline: "Oscar Wilde", publishedAt: "1895-01-01T00:00:00Z", topics: ["drama", "comedy", "wit", "social satire"] }),
  Object.freeze({ page: "The Importance of Being Earnest/Act II", title: "The Importance of Being Earnest (Act II)", byline: "Oscar Wilde", publishedAt: "1895-01-01T00:00:00Z", topics: ["drama", "comedy", "wit", "identity"] }),
  Object.freeze({ page: "Pygmalion/Act I", title: "Pygmalion (Act I)", byline: "George Bernard Shaw", publishedAt: "1913-01-01T00:00:00Z", topics: ["drama", "language", "class", "comedy"] }),
  Object.freeze({ page: "Pygmalion/Act II", title: "Pygmalion (Act II)", byline: "George Bernard Shaw", publishedAt: "1913-01-01T00:00:00Z", topics: ["drama", "language", "craft", "class"] }),
  Object.freeze({ page: "The Proposal (Anton Chekhov)", title: "The Proposal", byline: "Anton Chekhov", publishedAt: "1888-01-01T00:00:00Z", topics: ["drama", "comedy", "argument", "one-act play"] }),
  Object.freeze({ page: "The Cherry Orchard/Act I", title: "The Cherry Orchard (Act I)", byline: "Anton Chekhov", publishedAt: "1904-01-01T00:00:00Z", topics: ["drama", "memory", "change", "society"] }),
]);

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const busy = (status) => status === 429 || status >= 500;

export function wikisourceRef(pageId) {
  return `wikisource:${String(pageId).trim()}`;
}

export function wikisourcePlayApiUrl(page) {
  const params = new URLSearchParams({
    action: "query",
    format: "json",
    formatversion: "2",
    redirects: "1",
    titles: page,
    prop: "extracts|info",
    explaintext: "1",
    exsectionformat: "plain",
    inprop: "url",
  });
  return `${WIKISOURCE_API}?${params.toString()}`;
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
      lastError = `wikisource HTTP ${response.status}`;
      await response.body?.cancel?.().catch?.(() => {});
      if (!busy(response.status)) break;
    } catch (error) {
      lastError = String(error?.message ?? error);
    }
    if (attempt < ATTEMPTS) await pause(RETRY_AFTER_MS);
  }
  return { status: lastStatus, bytes: 0, data: null, error: lastError ?? "wikisource unavailable" };
}

export async function fetchWikisourcePlay(spec, {
  fetchImpl = globalThis.fetch,
  now = () => new Date().toISOString(),
} = {}) {
  const url = wikisourcePlayApiUrl(spec.page);
  const fetchedAt = now();
  const res = await fetchJson(url, { fetchImpl });
  if (!res.data) {
    return { ok: false, log: { at: fetchedAt, source: "wikisource", url, status: res.status, bytes: 0, note: res.error } };
  }
  const page = (res.data?.query?.pages ?? [])[0];
  const plainText = typeof page?.extract === "string"
    ? page.extract.replace(/\r\n/gu, "\n").replace(/\n{3,}/gu, "\n\n").trim()
    : "";
  if (!page || page.missing || !page.pageid || plainText.length < 600) {
    return {
      ok: false,
      log: { at: fetchedAt, source: "wikisource", url, status: res.status, bytes: res.bytes, note: `missing or short play text: ${spec.page}` },
    };
  }
  const canonicalUrl = typeof page.fullurl === "string" && page.fullurl.startsWith("https://")
    ? page.fullurl
    : `https://en.wikisource.org/wiki/${encodeURIComponent(page.title.replaceAll(" ", "_"))}`;
  const work = Object.freeze({
    ref: wikisourceRef(page.pageid),
    source: "wikisource",
    sourceId: String(page.pageid),
    form: "text",
    kind: "play",
    title: spec.title ?? page.title,
    byline: spec.byline ?? "Wikisource",
    language: "en",
    publishedAt: spec.publishedAt ?? null,
    fetchedAt,
    license: "Public Domain",
    attribution: `${spec.byline ?? "Public domain author"}, "${spec.title ?? page.title}" via Wikisource (Public Domain)`,
    url: canonicalUrl,
    topics: [...(spec.topics ?? ["drama", "play"])],
    leads: [],
  });
  return {
    ok: true,
    work,
    plainText,
    log: { at: fetchedAt, source: "wikisource", url, status: res.status, bytes: res.bytes, note: `admitted ${work.ref}` },
  };
}

export async function fillWikisourcePlays({
  store,
  plays = FIXED_WIKISOURCE_PLAYS,
  maxPlays = 10,
  gapMs = REQUEST_GAP_MS,
  fetchImpl = globalThis.fetch,
  now = () => new Date().toISOString(),
  onProgress = null,
} = {}) {
  const admitted = [];
  const skipped = [];
  const target = Math.min(plays.length, maxPlays);
  for (let i = 0; i < plays.length && admitted.length < maxPlays; i += 1) {
    const spec = plays[i];
    const result = await fetchWikisourcePlay(spec, { fetchImpl, now });
    store.recordFetchLog(result.log);
    if (!result.ok) {
      skipped.push({ page: spec.page, reason: result.log.note });
    } else {
      const stored = store.recordWorkAndEdition(result.work, result.plainText);
      admitted.push({ ...stored, title: result.work.title, byline: result.work.byline });
    }
    onProgress?.({ done: i + 1, total: target, admitted: admitted.length, title: spec.title ?? spec.page, ok: result.ok });
    if (gapMs > 0 && i + 1 < plays.length && admitted.length < maxPlays) await pause(gapMs);
  }
  return Object.freeze({ admitted, skipped });
}

export { WIKISOURCE_API };
