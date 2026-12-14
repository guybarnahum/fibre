// The Public Domain Review essays adapter (ADR-0042 L-4): discovers essays via
// the official RSS feed and fetches CC BY-SA 4.0 full-text art, literature,
// cinema, philosophy, and cultural-history essays, verifying each page's CC BY-SA
// attestation fail-closed and stripping all images, captions, and site chrome.
import { decodeHtmlEntities, isImageCaptionOrCredit } from "./global-voices.mjs";

const PDR_RSS_URL = "https://publicdomainreview.org/rss.xml";
const USER_AGENT = "FibreWorldLibrary/1.0 (https://insidefibre.com; offline open-licence library)";
const ATTEMPTS = 2;
const RETRY_AFTER_MS = 1_500;
const REQUEST_GAP_MS = 400;

const CC_BY_SA_URL_RX = /creativecommons\.org\/licenses\/by-sa\/(\d\.\d)/iu;
const PDR_END_OF_ESSAY_RX = /^(?:The text of this essay is published under a|Enjoyed this piece\?|The PDR is a non-profit project|Our latest content, your inbox|We rely on donations from readers|Become a Friend of the PDR|Support The Public Domain Review)/iu;
const PDR_BOILERPLATE_RX = /^(?:The Public Domain Review is registered in the UK|The Public Domain Review receives a small percentage commission|For more recommended books, see all our|Subscribe to our|Sign up for our|Follow us on|Explore more from our|Published under a Creative Commons|Go to the Public Domain Review)/iu;
const PDR_BOOKSHOP_RX = /\bBookshop\.org\b|\bFurther Reading\b.*\bBookshop\b/iu;
const PDR_IMAGE_SOURCE_CAPTION_RX = /\s+[—–-]\s*Source(?:\s*[:(][^\n]{0,140})?\.?$/iu;

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const busy = (status) => status === 429 || status >= 500;

export function publicDomainReviewRef(slug) {
  return `public-domain-review:${String(slug).trim()}`;
}

async function fetchText(url, { accept = "text/html,application/xhtml+xml", fetchImpl = globalThis.fetch } = {}) {
  let lastError = null;
  let lastStatus = 0;
  for (let attempt = 1; attempt <= ATTEMPTS; attempt += 1) {
    try {
      const response = await fetchImpl(url, {
        headers: { "User-Agent": USER_AGENT, Accept: accept },
        redirect: "follow",
        signal: AbortSignal.timeout(20_000),
      });
      lastStatus = response.status;
      if (response.ok) {
        const text = await response.text();
        return { status: response.status, bytes: Buffer.byteLength(text, "utf8"), text };
      }
      lastError = `public-domain-review HTTP ${response.status}`;
      await response.body?.cancel?.().catch?.(() => {});
      if (!busy(response.status)) break;
    } catch (error) {
      lastError = String(error?.message ?? error);
    }
    if (attempt < ATTEMPTS) await pause(RETRY_AFTER_MS);
  }
  return { status: lastStatus, bytes: 0, text: null, error: lastError ?? "public-domain-review unavailable" };
}

function cdataOrText(xml, tag) {
  const match = new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)<\\/${tag}>`, "iu").exec(xml);
  if (!match) return "";
  return decodeHtmlEntities(match[1].replace(/^<!\[CDATA\[([\s\S]*?)\]\]>$/u, "$1")).replace(/\s+/gu, " ").trim();
}

export function parsePublicDomainReviewFeed(xml) {
  const out = [];
  const seen = new Set();
  for (const match of String(xml ?? "").matchAll(/<item>([\s\S]*?)<\/item>/giu)) {
    const block = match[1];
    const url = cdataOrText(block, "link");
    const slugMatch = /^https:\/\/publicdomainreview\.org\/essay\/([a-z0-9-]+)\/?$/iu.exec(url);
    if (!slugMatch) continue;
    const slug = slugMatch[1].toLowerCase();
    if (seen.has(slug)) continue;
    seen.add(slug);
    const title = cdataOrText(block, "title");
    const pubDate = cdataOrText(block, "pubDate");
    const ms = Date.parse(pubDate);
    out.push({
      slug,
      url: `https://publicdomainreview.org/essay/${slug}`,
      title,
      publishedAt: Number.isFinite(ms) ? new Date(ms).toISOString() : null,
    });
  }
  return out;
}

export function extractPublicDomainReviewEssay({ html, slug, url, title, publishedAt, fetchedAt }) {
  const rawHtml = String(html ?? "");
  const licMatch = CC_BY_SA_URL_RX.exec(rawHtml);
  if (!licMatch) {
    return { admitted: false, reason: "missing attested CC BY-SA licence on essay page", url };
  }
  const license = `CC BY-SA ${licMatch[1]}`;

  const bylineMatch = /By\s+<[^>]+>([^<]{2,80})<\/[^>]+>/iu.exec(rawHtml)
    ?? /<meta\b[^>]*name=["']author["'][^>]*content=["']([^"']{2,80})["']/iu.exec(rawHtml);
  const byline = bylineMatch ? decodeHtmlEntities(bylineMatch[1]).trim() : "The Public Domain Review contributors";

  const stripped = rawHtml
    .replace(/<(script|style|noscript|nav|header|footer|aside|figure|figcaption|iframe|svg|form)[\s\S]*?<\/\1>/giu, "\n");
  const paragraphs = [];
  for (const m of stripped.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/giu)) {
    const clean = decodeHtmlEntities(m[1].replace(/<[^>]+>/gu, "")).replace(/\s+/gu, " ").trim();
    if (PDR_END_OF_ESSAY_RX.test(clean)) break;
    if (clean.length < 40) continue;
    if (PDR_BOILERPLATE_RX.test(clean) || PDR_BOOKSHOP_RX.test(clean)) continue;
    if (isImageCaptionOrCredit(clean) || (clean.length <= 500 && PDR_IMAGE_SOURCE_CAPTION_RX.test(clean))) continue;
    paragraphs.push(clean);
  }
  const plainText = paragraphs.join("\n\n").trim();
  if (plainText.length < 400) {
    return { admitted: false, reason: "essay text too short after stripping chrome/captions", url };
  }

  const tagMatches = [...rawHtml.matchAll(/href=["']\/(?:tag|collection|essay)\/([a-z0-9-]+)["'][^>]*>([^<]{2,40})</giu)]
    .map((m) => decodeHtmlEntities(m[2]).trim())
    .filter((t) => t && !/^(?:essays|collections|read more|next|previous|home)$/iu.test(t));
  const topics = [...new Set(["art & culture", "essays", ...tagMatches])].slice(0, 6);

  const work = Object.freeze({
    ref: publicDomainReviewRef(slug),
    source: "public-domain-review",
    sourceId: slug,
    form: "text",
    kind: "essay",
    title: title || slug.replaceAll("-", " "),
    byline,
    language: "en",
    publishedAt,
    fetchedAt,
    license,
    attribution: `${byline}, The Public Domain Review (${license})`,
    url,
    topics,
    leads: [],
  });
  return { admitted: true, work, plainText };
}

export async function fillPublicDomainReviewEssays({
  store,
  maxEssays = 12,
  gapMs = REQUEST_GAP_MS,
  fetchImpl = globalThis.fetch,
  now = () => new Date().toISOString(),
  onProgress = null,
} = {}) {
  const fetchedAt = now();
  const feed = await fetchText(PDR_RSS_URL, { accept: "application/rss+xml, application/xml, text/xml", fetchImpl });
  if (!feed.text) {
    store.recordFetchLog({ at: fetchedAt, source: "public-domain-review", url: PDR_RSS_URL, status: feed.status, bytes: 0, note: feed.error ?? "feed unavailable" });
    return Object.freeze({ admitted: [], rejected: [] });
  }
  const candidates = parsePublicDomainReviewFeed(feed.text);
  store.recordFetchLog({ at: fetchedAt, source: "public-domain-review", url: PDR_RSS_URL, status: feed.status, bytes: feed.bytes, note: `discovered ${candidates.length} essays` });

  const admitted = [];
  const rejected = [];
  for (let i = 0; i < candidates.length && admitted.length < maxEssays; i += 1) {
    const item = candidates[i];
    const pageFetchedAt = now();
    const page = await fetchText(item.url, { fetchImpl });
    if (!page.text) {
      store.recordFetchLog({ at: pageFetchedAt, source: "public-domain-review", url: item.url, status: page.status, bytes: 0, note: page.error ?? "page unavailable" });
      rejected.push({ url: item.url, reason: page.error ?? "page unavailable" });
      onProgress?.({ done: admitted.length, total: maxEssays, attempted: i + 1, title: item.title, ok: false });
      continue;
    }
    const outcome = extractPublicDomainReviewEssay({
      html: page.text,
      slug: item.slug,
      url: item.url,
      title: item.title,
      publishedAt: item.publishedAt,
      fetchedAt: pageFetchedAt,
    });
    if (!outcome.admitted) {
      store.recordFetchLog({ at: pageFetchedAt, source: "public-domain-review", url: item.url, status: page.status, bytes: 0, note: `rejected: ${outcome.reason}` });
      rejected.push({ url: item.url, reason: outcome.reason });
      onProgress?.({ done: admitted.length, total: maxEssays, attempted: i + 1, title: item.title, ok: false });
      continue;
    }
    store.recordFetchLog({ at: pageFetchedAt, source: "public-domain-review", url: item.url, status: page.status, bytes: page.bytes, note: `admitted ${outcome.work.ref}` });
    const stored = store.recordWorkAndEdition(outcome.work, outcome.plainText);
    admitted.push({ ...stored, title: outcome.work.title, byline: outcome.work.byline });
    onProgress?.({ done: admitted.length, total: maxEssays, attempted: i + 1, title: outcome.work.title, ok: true });
    if (gapMs > 0 && i + 1 < candidates.length && admitted.length < maxEssays) await pause(gapMs);
  }
  return Object.freeze({ admitted, rejected });
}

export { PDR_RSS_URL };
