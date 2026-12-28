// Role in Fibre: Pure wider-world news verification, regional fallback
// selection, and ingestion into `world_city_news` (Slice W1). Never invents
// country or world news: enforces fail-closed open-licence & attribution checks
// on real Library reporting (e.g. Global Voices CC BY 3.0), resolves sparse
// country feeds narrowest-to-broadest from data/world/regions.json, and maps
// structured topics to IDENTITY_CONCERNS at $0 model cost. Cloudflare DO safe
// (no filesystem, network, or wall-clock reads).
import regionsData from "#data/world/regions.json" with { type: "json" };
import { IDENTITY_CONCERNS, MAX_IDENTITY_CONCERNS } from "./identity-provenance-domain.mjs";
import {
  WORLD_NEWS_LOCALITY,
  countryNewsLocality,
  isOpenNewsLicense,
} from "./lived-experience-city-news-store.mjs";
import { assertIsoTimestamp } from "./persistence-common.mjs";

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
const HTTPS_URL_RX = /^https:\/\/[^\s]+$/iu;
const HOUSEKEEPING_TITLE_RX = /^(?:support|donate\s+to|join|subscribe\s+to)\s+global\s+voices\b/iu;
const RESTRICTIVE_LICENSE_RULES = Object.freeze([
  { reason: "all rights reserved notice", rx: /all\s+rights\s+reserved/iu },
  { reason: "reprinted/republished with permission (partner content)", rx: /(?:reprinted|republished)\s+(?:here\s+)?with\s+permission/iu },
  { reason: "content-sharing or partnership agreement without open licence", rx: /content[- ](?:sharing|partnership)\s+agreement/iu },
  { reason: "syndicated partner content", rx: /syndicated\s+(?:from|by)/iu },
  { reason: "non-commercial or no-derivatives Creative Commons restriction", rx: /cc[\s-]*by[\s-]*(?:nc|nd)\b|non-?commercial|no-?derivatives/iu },
  { reason: "originally published elsewhere without CC BY attestation", rx: /(?:originally|first)\s+(?:published|appeared)\s+(?:on|in|by)\b/iu, allowIfExplicitCc: true },
]);
const EXPLICIT_OPEN_CC_RX = /\b(?:cc[\s-]*by(?:[\s-]*sa)?(?:\s*\d\.\d)?|cc0|creative\s+commons\s+attribution(?!\s*-?\s*(?:noncommercial|noderivatives)))\b/iu;
const BOILERPLATE_LEAD_RX = /^(?:editor['’]?s\s+note|this\s+(?:post|story|article)\s+(?:was\s+)?(?:written|originally|first)|read\s+more\s*:|originally\s+published\s+)/iu;

const cleanWhitespace = (text) => String(text ?? "").trim().replace(/\s+/gu, " ");
const normKey = (text) => cleanWhitespace(text).toLowerCase();

export function regionInfoForCountry(countryCode) {
  if (typeof countryCode !== "string" || !countryCode.trim()) return null;
  const code = countryCode.trim().toUpperCase();
  const entry = regionsData.countries?.[code] ?? null;
  if (!entry) return null;
  return Object.freeze({
    countryCode: code,
    country: entry.country,
    regions: Object.freeze([...(entry.regions ?? [])]),
  });
}

export function concernsForNewsTopics(topics) {
  const map = regionsData.topicConcerns ?? {};
  const maxConcerns = Math.min(2, MAX_IDENTITY_CONCERNS);
  const found = [];
  for (const topic of topics ?? []) {
    const concern = map[normKey(topic)] ?? null;
    if (concern && IDENTITY_CONCERNS.includes(concern) && !found.includes(concern)) {
      found.push(concern);
      if (found.length >= maxConcerns) break;
    }
  }
  return Object.freeze(found);
}

// Fail-closed open-licence and attribution check on a Library news work.
// Mirrors integrations/library/global-voices.mjs without crossing the service
// -> integration boundary so both offline loaders and DO ingestion share one rule.
export function verifyWiderWorldWork(work) {
  if (!work || typeof work !== "object") {
    return Object.freeze({ admitted: false, reason: "missing work record" });
  }
  const ref = cleanWhitespace(work.ref);
  const title = cleanWhitespace(work.title);
  const publishedAt = typeof work.publishedAt === "string" ? work.publishedAt.trim() : "";
  const license = cleanWhitespace(work.license);
  const attribution = cleanWhitespace(work.attribution);
  const url = cleanWhitespace(work.url);
  if (!ref || !title) {
    return Object.freeze({ admitted: false, reason: "missing work ref or title" });
  }
  if (!Number.isFinite(Date.parse(publishedAt))) {
    return Object.freeze({ admitted: false, reason: "missing or invalid publishedAt" });
  }
  if (work.kind && work.kind !== "news") {
    return Object.freeze({ admitted: false, reason: `work kind "${work.kind}" is not news` });
  }
  if (!isOpenNewsLicense(license)) {
    return Object.freeze({ admitted: false, reason: `unadmitted licence: ${license || "missing"}` });
  }
  if (!attribution) {
    return Object.freeze({ admitted: false, reason: "missing attribution" });
  }
  if (!HTTPS_URL_RX.test(url)) {
    return Object.freeze({ admitted: false, reason: "missing or non-https url" });
  }
  const topics = Array.isArray(work.topics) ? work.topics : [];
  if (HOUSEKEEPING_TITLE_RX.test(title) || topics.some((t) => normKey(t) === "announcements")) {
    return Object.freeze({ admitted: false, reason: "editorial announcement or fundraising post" });
  }
  const body = `${work.summary ?? ""}\n${work.text ?? ""}`;
  const hasExplicitOpenCc = EXPLICIT_OPEN_CC_RX.test(body);
  for (const rule of RESTRICTIVE_LICENSE_RULES) {
    if (!rule.rx.test(body)) continue;
    if (rule.allowIfExplicitCc && hasExplicitOpenCc && !/cc[\s-]*by[\s-]*(?:nc|nd)/iu.test(body)) continue;
    return Object.freeze({ admitted: false, reason: rule.reason });
  }
  return Object.freeze({ admitted: true, license, attribution, url });
}

// $0 lead-paragraph summary extractor for real news works (<= 380 chars).
export function summarizeArticleText(text, { title = "", maxChars = 380 } = {}) {
  const cap = Math.max(80, Math.min(400, maxChars));
  const titleKey = normKey(title);
  const paragraphs = String(text ?? "")
    .split(/\n\n+/u)
    .map((p) => cleanWhitespace(p))
    .filter((p) => p.length >= 30 && normKey(p) !== titleKey);
  const firstIdx = paragraphs.findIndex((p) => !BOILERPLATE_LEAD_RX.test(p));
  const idx = firstIdx >= 0 ? firstIdx : 0;
  let lead = paragraphs[idx] ?? cleanWhitespace(title);
  if (lead.length < 120 && idx + 1 < paragraphs.length) {
    lead = `${lead} ${paragraphs[idx + 1]}`;
  }
  if (lead.length <= cap) return lead;
  const slice = lead.slice(0, cap - 1);
  const sentenceEnd = Math.max(slice.lastIndexOf(". "), slice.lastIndexOf("? "), slice.lastIndexOf("! "));
  if (sentenceEnd >= Math.floor(cap * 0.55)) {
    return slice.slice(0, sentenceEnd + 1).trim();
  }
  const wordEnd = slice.lastIndexOf(" ");
  return `${(wordEnd >= Math.floor(cap * 0.5) ? slice.slice(0, wordEnd) : slice).trim()}…`;
}

// Select real, open-licence country/regional (narrowest-to-broadest fallback,
// 14d default) and world (7d default) reporting from Library works.
// Chronological guard: never admits works published after `at`.
// When `allowStaleAnchor` is true (offline rehearsals using a frozen Library
// bundle older than the simulation clock), anchors lookback windows at
// min(at, latestEligiblePublishedAt) while preserving true publishedAt dates.
export function selectWiderWorldWorks({
  works = [],
  countryCode = null,
  at,
  countryLookbackDays = 14,
  worldLookbackDays = 7,
  maxCountry = 2,
  maxWorld = 2,
  allowStaleAnchor = false,
} = {}) {
  assertIsoTimestamp("wider-world news at", at);
  const atMs = Date.parse(at);
  const eligible = [];
  const rejected = [];

  for (const work of works ?? []) {
    const check = verifyWiderWorldWork(work);
    if (!check.admitted) {
      rejected.push(Object.freeze({ ref: work?.ref ?? null, title: work?.title ?? null, reason: check.reason }));
      continue;
    }
    const pubMs = Date.parse(work.publishedAt);
    if (pubMs > atMs) {
      rejected.push(Object.freeze({ ref: work.ref, title: work.title, reason: "published after current world time" }));
      continue;
    }
    eligible.push({ work, check, pubMs });
  }

  eligible.sort((a, b) => b.pubMs - a.pubMs || String(b.work.ref).localeCompare(String(a.work.ref)));
  const latestPubMs = eligible.length > 0 ? eligible[0].pubMs : atMs;
  const anchorMs = allowStaleAnchor && eligible.length > 0 ? Math.min(atMs, latestPubMs) : atMs;

  const countrySelected = [];
  const pickedRefs = new Set();
  const regionInfo = regionInfoForCountry(countryCode);

  if (regionInfo !== null && maxCountry > 0) {
    const countryCutoffMs = anchorMs - Math.max(1, countryLookbackDays) * DAY_MS;
    const countryPool = eligible.filter((entry) => entry.pubMs >= countryCutoffMs);
    const tiers = [regionInfo.country, ...regionInfo.regions];

    for (const tier of tiers) {
      if (countrySelected.length >= maxCountry) break;
      const tierKey = normKey(tier);
      for (const entry of countryPool) {
        if (countrySelected.length >= maxCountry) break;
        if (pickedRefs.has(entry.work.ref)) continue;
        const topicKeys = (entry.work.topics ?? []).map(normKey);
        if (!topicKeys.includes(tierKey)) continue;
        pickedRefs.add(entry.work.ref);
        countrySelected.push(Object.freeze({
          work: entry.work,
          check: entry.check,
          scope: "country",
          locality: countryNewsLocality(regionInfo.countryCode),
          matchedRegion: tier,
        }));
      }
    }
  }

  const worldSelected = [];
  if (maxWorld > 0) {
    const worldCutoffMs = anchorMs - Math.max(1, worldLookbackDays) * DAY_MS;
    for (const entry of eligible) {
      if (worldSelected.length >= maxWorld) break;
      if (entry.pubMs < worldCutoffMs || pickedRefs.has(entry.work.ref)) continue;
      pickedRefs.add(entry.work.ref);
      worldSelected.push(Object.freeze({
        work: entry.work,
        check: entry.check,
        scope: "world",
        locality: WORLD_NEWS_LOCALITY,
        matchedRegion: "world",
      }));
    }
  }

  return Object.freeze({
    country: Object.freeze(countrySelected),
    world: Object.freeze(worldSelected),
    rejected: Object.freeze(rejected),
    anchorAt: new Date(anchorMs).toISOString(),
    staleAnchored: anchorMs < atMs,
  });
}

// Publish selected real open-licence country/regional and world works into
// `world_city_news` via experienceStore.publishCityNews (idempotent, $0).
export function ingestWiderWorldWorks({
  experienceStore,
  works = [],
  countryCode = null,
  at,
  shelfHours = 72,
  countryLookbackDays = 14,
  worldLookbackDays = 7,
  maxCountry = 2,
  maxWorld = 2,
  allowStaleAnchor = false,
} = {}) {
  if (typeof experienceStore?.publishCityNews !== "function") {
    throw new TypeError("ingestWiderWorldWorks requires experienceStore.publishCityNews");
  }
  assertIsoTimestamp("wider-world news at", at);
  const selection = selectWiderWorldWorks({
    works,
    countryCode,
    at,
    countryLookbackDays,
    worldLookbackDays,
    maxCountry,
    maxWorld,
    allowStaleAnchor,
  });
  const expiresAt = new Date(Date.parse(at) + Math.max(1, shelfHours) * HOUR_MS).toISOString();

  const publishEntry = (entry) => {
    const summary = entry.work.summary
      ? cleanWhitespace(entry.work.summary).slice(0, 400)
      : summarizeArticleText(entry.work.text ?? "", { title: entry.work.title });
    const concerns = concernsForNewsTopics(entry.work.topics);
    const res = experienceStore.publishCityNews({
      locality: entry.locality,
      scope: entry.scope,
      publishedAt: entry.work.publishedAt,
      expiresAt,
      headline: entry.work.title,
      summary,
      concerns,
      sourceKind: "live_feed",
      sourceRef: entry.work.ref,
      attribution: entry.check.attribution,
      license: entry.check.license,
      url: entry.check.url,
    });
    return Object.freeze({
      ...res,
      ref: entry.work.ref,
      locality: entry.locality,
      matchedRegion: entry.matchedRegion,
      headline: entry.work.title,
      publishedAt: entry.work.publishedAt,
      concerns,
    });
  };

  const countryPublished = selection.country.map(publishEntry);
  const worldPublished = selection.world.map(publishEntry);
  const insertedCount = [...countryPublished, ...worldPublished].filter((item) => item.inserted).length;

  return Object.freeze({
    countryPublished: Object.freeze(countryPublished),
    worldPublished: Object.freeze(worldPublished),
    insertedCount,
    totalSelected: countryPublished.length + worldPublished.length,
    rejected: selection.rejected,
    anchorAt: selection.anchorAt,
    staleAnchored: selection.staleAnchored,
  });
}
