// Remote Fibre Library Service client (ADR-0042 Slice L-2).
// Pure, runtime-agnostic (zero Node built-ins): works identically over a
// Cloudflare Workers service binding (`env.LIBRARY`) and over HTTPS (`baseUrl`).
// Strictly Thread-blind: never accepts or transmits Thread IDs or personalization.
import {
  MAX_PASSAGE_CHARS,
  SHELF_ADMITTED_KINDS,
  sliceEditionPassage,
} from "./passage-slice.mjs";
import { VENUE_SHELF_IDS } from "./venue-shelves.mjs";

const INTERNAL_ORIGIN = "https://library.internal";

function normalizeBaseUrl(baseUrl) {
  if (typeof baseUrl !== "string" || !baseUrl.trim()) return INTERNAL_ORIGIN;
  return baseUrl.trim().replace(/\/+$/u, "");
}

function createTransport({ fetcher = null, baseUrl = null, fetchImpl = globalThis.fetch, timeoutMs = 8_000 } = {}) {
  const origin = fetcher ? INTERNAL_ORIGIN : normalizeBaseUrl(baseUrl);
  if (!fetcher && (!baseUrl || !String(baseUrl).trim())) {
    throw new TypeError("createRemoteLibraryCatalogue requires either a service-binding fetcher or baseUrl");
  }
  if (!fetcher && typeof fetchImpl !== "function") {
    throw new TypeError("fetch implementation is required when baseUrl is used");
  }

  return async function request(pathAndQuery) {
    const url = `${origin}${pathAndQuery}`;
    if (fetcher) {
      return fetcher.fetch(new Request(url, {
        method: "GET",
        headers: { Accept: "application/json, text/plain" },
      }));
    }
    const controller = typeof AbortController === "function" && timeoutMs > 0 ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
    try {
      return await fetchImpl(url, {
        method: "GET",
        headers: { Accept: "application/json, text/plain" },
        ...(controller ? { signal: controller.signal } : {}),
      });
    } finally {
      if (timer !== null) clearTimeout(timer);
    }
  };
}

// Hydrate a fibre-library-v1 work payload into the exact World catalogue shape
// expected by scene-glance.mjs and lived-experience-store.mjs (1-to-1 parity
// with hydrateWorkRow in library-store.mjs).
export function hydrateRemoteWork(row) {
  const topics = Array.isArray(row.topics) ? row.topics : [];
  const leads = Array.isArray(row.leads) ? row.leads : [];
  const language = typeof row.language === "string" && row.language.trim() ? row.language.trim() : "en";
  const authorName = (typeof row.byline === "string" && row.byline.trim())
    || (row.source === "wikipedia" ? "Wikipedia contributors" : "Unknown");
  return Object.freeze({
    // World catalogue contract (matches recordVenueHoldings and bookItem unchanged)
    source: row.source,
    sourceId: String(row.sourceId ?? ""),
    title: row.title,
    authors: Object.freeze([Object.freeze({ name: authorName })]),
    languages: Object.freeze([language]),
    subjects: Object.freeze(topics.slice(0, 6)),
    textUrl: null,
    evidenceRef: row.url,
    // Modern Library work metadata (ADR-0042)
    kind: row.kind,
    publishedAt: row.publishedAt ?? null,
    license: row.license,
    attribution: row.attribution,
    editionId: row.editionId ?? null,
    leads: Object.freeze(leads.map((lead) => Object.freeze({
      title: String(lead?.title ?? ""),
      ref: typeof lead?.ref === "string" && lead.ref.trim() ? lead.ref.trim() : null,
    }))),
    // Canonical fields
    ref: row.ref,
    form: row.form ?? "text",
    byline: row.byline ?? null,
    language,
    fetchedAt: row.fetchedAt ?? null,
    url: row.url,
    topics: Object.freeze(topics),
  });
}

async function readJsonOrThrow(response, context) {
  if (!response.ok) {
    let detail = "";
    try { detail = (await response.text()).slice(0, 200); } catch { /* Body unreadable; HTTP status thrown below. */ }
    throw new Error(`Library ${context} failed (${response.status})${detail ? `: ${detail}` : ""}`);
  }
  return response.json();
}

export function createRemoteLibraryCatalogue({
  fetcher = null,
  baseUrl = null,
  fetchImpl = globalThis.fetch,
  kinds = null,
  includeScreenings = false,
  timeoutMs = 8_000,
} = {}) {
  const send = createTransport({ fetcher, baseUrl, fetchImpl, timeoutMs });
  const configuredKinds = Array.isArray(kinds) ? kinds : SHELF_ADMITTED_KINDS;
  const exposedKinds = Object.freeze(
    includeScreenings
      ? [...new Set(configuredKinds)]
      : [...new Set(configuredKinds)].filter((k) => k !== "screening"),
  );

  // Small in-memory resolution cache (editionIds are immutable content hashes).
  const resolvedEditionIds = new Map();

  async function resolveEditionId({ editionId = null, workRef = null, source = null, sourceId = null, textUrl = null } = {}) {
    if (typeof editionId === "string" && editionId.trim()) return editionId.trim();
    const cacheKey = workRef
      ? `ref:${workRef}`
      : source && sourceId !== null && sourceId !== undefined
        ? `src:${source}:${sourceId}`
        : sourceId !== null && sourceId !== undefined
          ? `sid:${sourceId}`
          : textUrl
            ? `url:${textUrl}`
            : null;
    if (!cacheKey) return null;
    if (resolvedEditionIds.has(cacheKey)) return resolvedEditionIds.get(cacheKey);

    const qs = new URLSearchParams();
    if (workRef) qs.set("workRef", String(workRef));
    else if (source && sourceId !== null && sourceId !== undefined) {
      qs.set("source", String(source));
      qs.set("sourceId", String(sourceId));
    } else if (sourceId !== null && sourceId !== undefined) {
      qs.set("sourceId", String(sourceId));
    } else if (textUrl) {
      qs.set("url", String(textUrl));
    }

    const res = await send(`/editions/resolve?${qs.toString()}`);
    if (res.status === 404) return null;
    const payload = await readJsonOrThrow(res, "GET /editions/resolve");
    if (typeof payload?.editionId !== "string" || !payload.editionId) return null;
    resolvedEditionIds.set(cacheKey, payload.editionId);
    return payload.editionId;
  }

  return Object.freeze({
    kinds: exposedKinds,
    shelves: VENUE_SHELF_IDS,

    async listWorks({
      language = "en",
      page = 1,
      topic = null,
      kind = null,
      kinds: kindsArg = null,
      shelf = null,
      before = null,
      since = null,
    } = {}) {
      if (!includeScreenings && kind === "screening") return [];
      const qs = new URLSearchParams();
      if (typeof language === "string" && language.trim()) qs.set("language", language.trim());
      if (Number.isFinite(Number(page)) && Number(page) > 0) qs.set("page", String(Math.floor(Number(page))));
      if (typeof topic === "string" && topic.trim()) qs.set("topic", topic.trim());
      if (typeof kind === "string" && kind.trim()) qs.set("kind", kind.trim());
      if (Array.isArray(kindsArg) && kindsArg.length > 0) qs.set("kinds", kindsArg.join(","));
      else if (typeof kindsArg === "string" && kindsArg.trim()) qs.set("kinds", kindsArg.trim());
      if (typeof shelf === "string" && shelf.trim()) qs.set("shelf", shelf.trim());
      if (!includeScreenings) qs.set("excludeKind", "screening");
      if (typeof before === "string" && before.trim()) qs.set("before", before.trim());
      if (typeof since === "string" && since.trim()) qs.set("since", since.trim());

      const payload = await readJsonOrThrow(await send(`/works?${qs.toString()}`), "GET /works");
      const rows = Array.isArray(payload?.works) ? payload.works : [];
      const admitted = includeScreenings ? rows : rows.filter((row) => row?.kind !== "screening");
      return admitted.map(hydrateRemoteWork);
    },

    async listShelves({ language = "en", before = null } = {}) {
      const qs = new URLSearchParams();
      if (typeof language === "string" && language.trim()) qs.set("language", language.trim());
      if (typeof before === "string" && before.trim()) qs.set("before", before.trim());
      const suffix = qs.toString() ? `?${qs.toString()}` : "";
      const payload = await readJsonOrThrow(await send(`/shelves${suffix}`), "GET /shelves");
      return Object.freeze(Array.isArray(payload?.shelves) ? payload.shelves : []);
    },

    async fetchText({ editionId = null, workRef = null, source = null, sourceId = null, textUrl = null } = {}) {
      const resolved = await resolveEditionId({ editionId, workRef, source, sourceId, textUrl });
      if (!resolved) {
        throw new Error(`library edition not held for ${workRef ?? sourceId ?? editionId ?? textUrl ?? "query"}`);
      }
      const res = await send(`/editions/${encodeURIComponent(resolved)}/text`);
      if (res.status === 404) {
        throw new Error(`library edition text missing for ${resolved}`);
      }
      if (!res.ok) {
        throw new Error(`Library GET /editions/${resolved}/text failed (${res.status})`);
      }
      const bytes = new Uint8Array(await res.arrayBuffer());
      return Object.freeze({
        bytes,
        fetchedFrom: `library:${resolved}`,
        editionId: resolved,
      });
    },

    async readPassage({
      editionId = null,
      workRef = null,
      source = null,
      sourceId = null,
      textUrl = null,
      fromByte = null,
      maxChars = MAX_PASSAGE_CHARS,
      kept = null,
    } = {}) {
      if (kept !== null && typeof kept?.read === "function") {
        const from = fromByte ?? 0;
        const boundedMax = Math.max(1, Math.min(MAX_PASSAGE_CHARS, Number(maxChars) || MAX_PASSAGE_CHARS));
        const bytes = kept.read(from, boundedMax * 4);
        const sliced = sliceEditionPassage({
          bytes,
          bodyStart: 0,
          bodyEnd: bytes.length,
          fromByte: from,
          maxChars: boundedMax,
          baseOffset: from,
          totalLength: typeof kept.length === "number" ? kept.length : null,
        });
        return Object.freeze({ text: sliced.text, startByte: sliced.startByte, nextByte: sliced.nextByte });
      }

      const resolved = await resolveEditionId({ editionId, workRef, source, sourceId, textUrl });
      if (!resolved) return null;

      const qs = new URLSearchParams();
      if (fromByte !== null && fromByte !== undefined) qs.set("from", String(fromByte));
      if (maxChars !== null && maxChars !== undefined) {
        qs.set("maxChars", String(Math.max(1, Math.min(MAX_PASSAGE_CHARS, Number(maxChars) || MAX_PASSAGE_CHARS))));
      }
      const suffix = qs.toString() ? `?${qs.toString()}` : "";
      const res = await send(`/editions/${encodeURIComponent(resolved)}/passage${suffix}`);
      if (res.status === 404) return null;
      const payload = await readJsonOrThrow(res, `GET /editions/${resolved}/passage`);
      return Object.freeze({
        text: String(payload.text ?? ""),
        startByte: Number(payload.startByte ?? 0),
        nextByte: payload.nextByte === null || payload.nextByte === undefined ? null : Number(payload.nextByte),
        digest: payload.digest ?? null,
        editionId: payload.editionId ?? resolved,
      });
    },

    async getWork(ref) {
      if (typeof ref !== "string" || !ref.trim()) return null;
      const res = await send(`/works/by-ref?ref=${encodeURIComponent(ref.trim())}`);
      if (res.status === 404) return null;
      const payload = await readJsonOrThrow(res, "GET /works/by-ref");
      return payload?.work ? hydrateRemoteWork(payload.work) : null;
    },

    async getEdition(editionId) {
      if (typeof editionId !== "string" || !editionId.trim()) return null;
      const res = await send(`/editions/${encodeURIComponent(editionId.trim())}`);
      if (res.status === 404) return null;
      return readJsonOrThrow(res, `GET /editions/${editionId}`);
    },

    async health() {
      return readJsonOrThrow(await send("/health"), "GET /health");
    },
  });
}

// Compose classic public-domain books (e.g. Gutenberg) with the standalone
// Library service (modern open-licence kinds). Matches rehearsalCatalogue's
// routing contract while also supporting fetchText.
export function composeWorldCatalogue({ books, library = null } = {}) {
  if (!library) return books;
  const libKinds = Array.isArray(library.kinds) ? library.kinds : [];
  const kinds = Object.freeze(["book", ...libKinds.filter((k) => k !== "book")]);
  const isModernQuery = (query = {}) => Boolean(query.shelf)
    || Boolean(query.kinds)
    || (typeof query.kind === "string" && query.kind !== "book");
  const routesToLibrary = (query = {}) => Boolean(query.editionId)
    || (query.textUrl === null || query.textUrl === undefined);

  return Object.freeze({
    kinds,
    shelves: library.shelves ?? VENUE_SHELF_IDS,
    listWorks: (query = {}) => (isModernQuery(query) ? library.listWorks(query) : books.listWorks(query)),
    ...(typeof library.listShelves === "function" ? { listShelves: (query = {}) => library.listShelves(query) } : {}),
    fetchText: (query = {}) => (routesToLibrary(query) && typeof library.fetchText === "function"
      ? library.fetchText(query)
      : books.fetchText(query)),
    readPassage: (query = {}) => (routesToLibrary(query)
      ? library.readPassage(query)
      : books.readPassage(query)),
  });
}
