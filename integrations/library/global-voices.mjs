// Global Voices source adapter (ADR-0042 L-3): fetches CC BY 3.0 open-licence
// news stories via the official Global Voices WordPress REST API. Text only
// (all HTML/images stripped) with strict per-post licence verification so
// partner content republished under non-open terms is rejected fail-closed.
const GLOBAL_VOICES_API = "https://globalvoices.org/wp-json/wp/v2/posts";
const GLOBAL_VOICES_CATEGORIES_API = "https://globalvoices.org/wp-json/wp/v2/categories";
export const GLOBAL_VOICES_CULTURE_SLUGS = Object.freeze([
  "arts-culture", "food", "sport", "music", "film", "literature", "humor", "travel",
]);
export const GLOBAL_VOICES_REGIONAL_SLUGS = Object.freeze([
  "sub-saharan-africa", "ethiopia", "kenya", "nigeria",
  "south-asia", "east-asia", "latin-america", "middle-east-north-africa",
]);
const USER_AGENT = "FibreWorldLibrary/1.0 (https://insidefibre.com; offline open-licence library)";
const ATTEMPTS = 2;
const RETRY_AFTER_MS = 1_500;
const REQUEST_GAP_MS = 300;

const RESTRICTIVE_LICENSE_PATTERNS = Object.freeze([
  { reason: "all rights reserved notice", rx: /all\s+rights\s+reserved/iu },
  { reason: "reprinted/republished with permission (partner content)", rx: /(?:reprinted|republished)\s+(?:here\s+)?with\s+permission/iu },
  { reason: "content-sharing or partnership agreement without open licence", rx: /content[- ](?:sharing|partnership)\s+agreement/iu },
  { reason: "syndicated partner content", rx: /syndicated\s+(?:from|by)/iu },
  { reason: "non-commercial or no-derivatives Creative Commons restriction", rx: /cc[\s-]*by[\s-]*(?:nc|nd)\b|non-?commercial|no-?derivatives/iu },
  { reason: "originally published elsewhere without CC BY attestation", rx: /(?:originally|first)\s+(?:published|appeared)\s+(?:on|in|by)\b/iu, allowIfExplicitCc: true },
]);
const EXPLICIT_OPEN_CC_RX = /\b(?:cc[\s-]*by(?:[\s-]*sa)?(?:\s*\d\.\d)?|cc0|creative\s+commons\s+attribution(?!\s*-?\s*(?:noncommercial|noderivatives)))\b/iu;

const HTML_ENTITIES = Object.freeze({
  "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'",
  "&apos;": "'", "&nbsp;": " ", "&mdash;": "—", "&ndash;": "–",
  "&lsquo;": "‘", "&rsquo;": "’", "&ldquo;": "“", "&rdquo;": "”", "&hellip;": "…",
});

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const busy = (status) => status === 429 || status >= 500;

export function globalVoicesRef(postId) {
  return `global-voices:${String(postId).trim()}`;
}

export function decodeHtmlEntities(text) {
  return String(text ?? "")
    .replace(/&#x([0-9a-f]+);/giu, (_, hex) => String.fromCodePoint(Number.parseInt(hex, 16)))
    .replace(/&#(\d+);/gu, (_, dec) => String.fromCodePoint(Number.parseInt(dec, 10)))
    .replace(/&(?:amp|lt|gt|quot|#39|apos|nbsp|mdash|ndash|lsquo|rsquo|ldquo|rdquo|hellip);/gu, (m) => HTML_ENTITIES[m] ?? m);
}

const CAPTION_CREDIT_PARAGRAPH_RX = /(?:^|\.\s+|[—–-]\s+)(?:(?:Photo|Image|Screenshot|Illustration|Graphic|Banner|Collage|Poster|Video|Map)\s+(?:by|from|via|of|taken|provided|sent|created|made|courtesy|credit)\b|Credit:\s*|(?:Used\s+with\s+permission|Used\s+under\s+a\s+[^.\n]+License|All\s+images\s+fair\s+use|Fair\s+use|Source:\s*Wikipedia)\.?$|\b(?:Wikimedia\s+Commons|Canva\s+Pro)\b[\s\S]{0,60}$)/iu;

export function isImageCaptionOrCredit(paragraph) {
  const text = String(paragraph ?? "").trim();
  return text.length > 0 && text.length <= 480 && CAPTION_CREDIT_PARAGRAPH_RX.test(text);
}

// Strip all HTML markup, scripts, styles, figures, captions, images, and
// standalone image-credit lines -> plain UTF-8 article text only.
export function stripHtmlToPlainText(html) {
  const withoutMedia = String(html ?? "")
    .replace(/<(script|style|noscript|figure|figcaption|iframe|svg|video|audio|picture)[\s\S]*?<\/\1>/giu, "\n")
    .replace(/<(div|p)\b[^>]*class=["'][^"']*wp-caption[^"']*["'][^>]*>[\s\S]*?<\/\1>/giu, "\n")
    .replace(/<(img|source|video|audio|iframe)\b[^>]*\/?>/giu, "")
    .replace(/<\/(?:p|div|h[1-6]|li|blockquote|section|article|tr)>/giu, "\n\n")
    .replace(/<br\s*\/?>/giu, "\n")
    .replace(/<[^>]+>/gu, "");
  const decoded = decodeHtmlEntities(withoutMedia)
    .replace(/\r\n/gu, "\n")
    .replace(/[ \t]+\n/gu, "\n")
    .replace(/\n{3,}/gu, "\n\n")
    .replace(/[ \t]{2,}/gu, " ")
    .trim();
  return decoded
    .split(/\n\n+/u)
    .map((p) => p.trim())
    .filter((p) => p.length > 0 && !isImageCaptionOrCredit(p))
    .join("\n\n");
}

// Verify each Global Voices post individually before admission.
// Global Voices's own articles are CC BY 3.0, while partner republications may carry
// different terms; fail closed on any partner or restrictive notice.
export function verifyGlobalVoicesPostLicense({ url, plainText, rawHtml = "", explicitLicense = null }) {
  if (typeof url !== "string" || !/^https:\/\/(?:[a-z]{2}\.)?globalvoices\.org\//iu.test(url)) {
    return Object.freeze({ admitted: false, reason: "post URL is outside globalvoices.org" });
  }
  const combined = `${explicitLicense ?? ""}\n${plainText}\n${decodeHtmlEntities(rawHtml).replace(/<[^>]+>/gu, " ")}`;
  const hasExplicitOpenCc = EXPLICIT_OPEN_CC_RX.test(combined);

  for (const rule of RESTRICTIVE_LICENSE_PATTERNS) {
    if (!rule.rx.test(combined)) continue;
    if (rule.allowIfExplicitCc && hasExplicitOpenCc && !/cc[\s-]*by[\s-]*(?:nc|nd)/iu.test(combined)) continue;
    return Object.freeze({ admitted: false, reason: rule.reason });
  }

  const license = typeof explicitLicense === "string" && explicitLicense.trim()
    ? explicitLicense.trim()
    : "CC BY 3.0";
  if (!/^(?:cc0(?:\s*1\.0)?|cc[\s-]*by(?:[\s-]*sa)?(?:\s*\d\.\d)?)$/iu.test(license)) {
    return Object.freeze({ admitted: false, reason: `unadmitted licence string: ${license}` });
  }
  return Object.freeze({ admitted: true, license });
}

function extractInternalLeads(rawHtml, selfUrl) {
  const leads = [];
  const seen = new Set();
  const rx = /<a\b[^>]*href=["'](https:\/\/globalvoices\.org\/\d{4}\/\d{2}\/\d{2}\/[^"'#?]+)["'][^>]*>([\s\S]*?)<\/a>/giu;
  for (const match of String(rawHtml ?? "").matchAll(rx)) {
    const href = match[1].replace(/\/+$/u, "");
    if (selfUrl && href === selfUrl.replace(/\/+$/u, "")) continue;
    const title = stripHtmlToPlainText(match[2]).replace(/\s+/gu, " ").trim();
    if (!title || title.length < 4 || title.length > 140) continue;
    const key = title.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    leads.push({ title, ref: null });
  }
  return leads;
}

const EDITORIAL_META_TOPICS = new Set([
  "announcements", "english", "feature", "featured", "global voices", "gv",
  "news", "post", "special coverage", "uncategorized", "weblog", "world",
]);
const HOUSEKEEPING_TITLE_RX = /^(?:support|donate\s+to|join|subscribe\s+to)\s+global\s+voices\b/iu;

function rawTermNames(post) {
  const out = [];
  const termGroups = post?._embedded?.["wp:term"] ?? [];
  for (const group of termGroups) {
    if (!Array.isArray(group)) continue;
    for (const term of group) {
      const name = decodeHtmlEntities(term?.name ?? "").trim();
      if (name) out.push(name);
    }
  }
  return out;
}

export function isHousekeepingPost({ title, rawTopics = [] }) {
  if (HOUSEKEEPING_TITLE_RX.test(String(title ?? "").trim())) return true;
  return rawTopics.some((t) => String(t ?? "").trim().toLowerCase() === "announcements");
}

function extractTopics(post) {
  const out = [];
  const seen = new Set();
  for (const name of rawTermNames(post)) {
    const key = name.toLowerCase();
    if (EDITORIAL_META_TOPICS.has(key) || seen.has(key)) continue;
    seen.add(key);
    out.push(name);
  }
  return out;
}

function extractByline(post) {
  const authors = post?._embedded?.author ?? [];
  const names = authors
    .map((author) => decodeHtmlEntities(author?.name ?? "").trim())
    .filter(Boolean);
  return names.length > 0 ? names.join(", ") : "Global Voices contributors";
}

function normalizeIsoUtc(dateGmt) {
  if (typeof dateGmt !== "string" || !dateGmt.trim()) return null;
  const iso = dateGmt.endsWith("Z") ? dateGmt : `${dateGmt}Z`;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
}

export function normalizeGlobalVoicesPost(post, { language = "en", fetchedAt }) {
  const id = post?.id;
  const url = typeof post?.link === "string" ? post.link.trim() : "";
  const title = stripHtmlToPlainText(post?.title?.rendered ?? "");
  const rawHtml = String(post?.content?.rendered ?? "");
  const plainText = stripHtmlToPlainText(rawHtml);
  if (!id || !url || !title || plainText.length < 120) {
    return { admitted: false, reason: "incomplete or empty post", url: url || GLOBAL_VOICES_API };
  }
  if (isHousekeepingPost({ title, rawTopics: rawTermNames(post) })) {
    return { admitted: false, reason: "editorial announcement or fundraising post", url };
  }
  const check = verifyGlobalVoicesPostLicense({
    url,
    plainText,
    rawHtml,
    explicitLicense: post?.license ?? null,
  });
  if (!check.admitted) {
    return { admitted: false, reason: check.reason, url };
  }
  const byline = extractByline(post);
  const work = Object.freeze({
    ref: globalVoicesRef(id),
    source: "global-voices",
    sourceId: String(id),
    form: "text",
    kind: "news",
    title,
    byline,
    language,
    publishedAt: normalizeIsoUtc(post.date_gmt ?? post.date ?? null),
    fetchedAt,
    license: check.license,
    attribution: `${byline}, Global Voices (${check.license})`,
    url,
    topics: extractTopics(post),
    leads: extractInternalLeads(rawHtml, url),
  });
  return { admitted: true, work, plainText };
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
      lastError = `global-voices HTTP ${response.status}`;
      await response.body?.cancel?.().catch?.(() => {});
      if (!busy(response.status)) break;
    } catch (error) {
      lastError = String(error?.message ?? error);
    }
    if (attempt < ATTEMPTS) await pause(RETRY_AFTER_MS);
  }
  return { status: lastStatus, bytes: 0, data: null, error: lastError ?? "global-voices unavailable" };
}

export function globalVoicesFeedUrl({ page = 1, perPage = 20, categories = [] } = {}) {
  const params = new URLSearchParams({
    _embed: "author,wp:term",
    page: String(Math.max(1, Number(page) || 1)),
    per_page: String(Math.max(1, Math.min(50, Number(perPage) || 20))),
  });
  if (Array.isArray(categories) && categories.length > 0) {
    params.set("categories", categories.join(","));
  }
  return `${GLOBAL_VOICES_API}?${params.toString()}`;
}

export function globalVoicesCategoriesUrl(slugs = GLOBAL_VOICES_CULTURE_SLUGS) {
  const params = new URLSearchParams({
    per_page: "50",
    slug: slugs.join(","),
  });
  return `${GLOBAL_VOICES_CATEGORIES_API}?${params.toString()}`;
}

export async function resolveGlobalVoicesCategoryIds({
  slugs = GLOBAL_VOICES_CULTURE_SLUGS,
  fetchImpl = globalThis.fetch,
} = {}) {
  const url = globalVoicesCategoriesUrl(slugs);
  const res = await fetchJson(url, { fetchImpl });
  if (!Array.isArray(res.data)) return [];
  return [...new Set(res.data.map((cat) => Number(cat?.id)).filter((id) => Number.isInteger(id) && id > 0))];
}

// Fill the Library store from fixed official Global Voices feed pages (Thread-blind).
export async function fillGlobalVoices({
  store,
  pages = [1, 2],
  perPage = 20,
  maxPosts = 30,
  categories = [],
  language = "en",
  gapMs = REQUEST_GAP_MS,
  fetchImpl = globalThis.fetch,
  now = () => new Date().toISOString(),
  onProgress = null,
} = {}) {
  const admitted = [];
  const rejected = [];
  const seenRefs = new Set();

  for (let i = 0; i < pages.length && admitted.length < maxPosts; i += 1) {
    const url = globalVoicesFeedUrl({ page: pages[i], perPage, categories });
    const fetchedAt = now();
    const res = await fetchJson(url, { fetchImpl });
    if (!Array.isArray(res.data)) {
      store.recordFetchLog({ at: fetchedAt, source: "global-voices", url, status: res.status, bytes: 0, note: res.error ?? "invalid payload" });
      break;
    }
    store.recordFetchLog({ at: fetchedAt, source: "global-voices", url, status: res.status, bytes: res.bytes, note: `fetched ${res.data.length} posts` });

    let pageNew = 0;
    for (const post of res.data) {
      if (admitted.length >= maxPosts) break;
      const outcome = normalizeGlobalVoicesPost(post, { language, fetchedAt });
      if (!outcome.admitted) {
        rejected.push({ url: outcome.url, reason: outcome.reason });
        store.recordFetchLog({ at: fetchedAt, source: "global-voices", url: outcome.url, status: 200, bytes: 0, note: `rejected: ${outcome.reason}` });
        continue;
      }
      if (seenRefs.has(outcome.work.ref)) continue;
      seenRefs.add(outcome.work.ref);
      const stored = store.recordWorkAndEdition(outcome.work, outcome.plainText);
      admitted.push({ ...stored, title: outcome.work.title, publishedAt: outcome.work.publishedAt });
      pageNew += 1;
    }
    onProgress?.({
      page: pages[i],
      done: admitted.length,
      total: maxPosts,
      rejected: rejected.length,
      title: admitted.at(-1)?.title ?? "",
    });
    if (res.data.length < perPage || pageNew === 0) break;
    if (gapMs > 0 && i + 1 < pages.length && admitted.length < maxPosts) {
      await pause(gapMs);
    }
  }

  const leadResolution = store.resolveStoredLeads();
  return Object.freeze({ admitted, rejected, leadResolution });
}

// Living Newsstand refresh: mixes latest general world reporting, lighter
// arts/food/sports/music/humor culture, and dedicated African & Global South
// regional dispatches without personalizing to any Thread.
export async function fillGlobalVoicesNewsstand({
  store,
  maxGeneral = 25,
  maxCulture = 20,
  maxRegional = 20,
  cultureSlugs = GLOBAL_VOICES_CULTURE_SLUGS,
  regionalSlugs = GLOBAL_VOICES_REGIONAL_SLUGS,
  perPage = 20,
  language = "en",
  gapMs = REQUEST_GAP_MS,
  fetchImpl = globalThis.fetch,
  now = () => new Date().toISOString(),
  onProgress = null,
} = {}) {
  const general = await fillGlobalVoices({
    store,
    pages: [1, 2, 3],
    perPage,
    maxPosts: maxGeneral,
    language,
    gapMs,
    fetchImpl,
    now,
    onProgress: onProgress ? (p) => onProgress({ stage: "general", ...p }) : null,
  });
  let culture = Object.freeze({ admitted: [], rejected: [], leadResolution: general.leadResolution });
  if (maxCulture > 0 && cultureSlugs.length > 0) {
    const categoryIds = await resolveGlobalVoicesCategoryIds({ slugs: cultureSlugs, fetchImpl });
    if (categoryIds.length > 0) {
      if (gapMs > 0) await pause(gapMs);
      culture = await fillGlobalVoices({
        store,
        pages: [1, 2],
        perPage,
        maxPosts: maxCulture,
        categories: categoryIds,
        language,
        gapMs,
        fetchImpl,
        now,
        onProgress: onProgress ? (p) => onProgress({ stage: "culture", ...p }) : null,
      });
    }
  }
  let regional = Object.freeze({ admitted: [], rejected: [], leadResolution: culture.leadResolution });
  if (maxRegional > 0 && regionalSlugs.length > 0) {
    const regionalIds = await resolveGlobalVoicesCategoryIds({ slugs: regionalSlugs, fetchImpl });
    if (regionalIds.length > 0) {
      if (gapMs > 0) await pause(gapMs);
      regional = await fillGlobalVoices({
        store,
        pages: [1, 2],
        perPage,
        maxPosts: maxRegional,
        categories: regionalIds,
        language,
        gapMs,
        fetchImpl,
        now,
        onProgress: onProgress ? (p) => onProgress({ stage: "regional", ...p }) : null,
      });
    }
  }
  const seen = new Set();
  const admitted = [];
  for (const item of [...general.admitted, ...culture.admitted, ...regional.admitted]) {
    if (seen.has(item.ref)) continue;
    seen.add(item.ref);
    admitted.push(item);
  }
  return Object.freeze({
    admitted,
    generalCount: general.admitted.length,
    cultureCount: culture.admitted.length,
    regionalCount: regional.admitted.length,
    rejected: [...general.rejected, ...culture.rejected, ...regional.rejected],
    leadResolution: regional.leadResolution,
  });
}

export { GLOBAL_VOICES_API, GLOBAL_VOICES_CATEGORIES_API };
