// Stack Exchange source adapter (ADR-0042 L-4): fetches CC BY-SA multi-perspective
// discussions (question + top competing answers) via the official Stack Exchange v2.3
// API from fixed Thread-blind art, story, philosophy, and craft communities.
import { isAdmittedOpenLicense } from "./library-store.mjs";
import { decodeHtmlEntities, stripHtmlToPlainText } from "./global-voices.mjs";

const SE_API = "https://api.stackexchange.com/2.3";
const USER_AGENT = "FibreWorldLibrary/1.0 (https://insidefibre.com; offline open-licence library)";
const ATTEMPTS = 2;
const RETRY_AFTER_MS = 1_500;
const REQUEST_GAP_MS = 400;

export const DEFAULT_STACK_EXCHANGE_SITES = Object.freeze([
  // Art, story, opinion & meaning ("just to keep up with" & spark taste/debate)
  Object.freeze({ site: "scifi", label: "Science Fiction & Fantasy", theme: "science fiction", count: 3 }),
  Object.freeze({ site: "movies", label: "Movies & TV", theme: "cinema", count: 3 }),
  Object.freeze({ site: "literature", label: "Literature", theme: "literature", count: 3 }),
  Object.freeze({ site: "philosophy", label: "Philosophy", theme: "philosophy", count: 2 }),
  Object.freeze({ site: "worldbuilding", label: "Worldbuilding", theme: "worldbuilding", count: 2 }),
  Object.freeze({ site: "music", label: "Music Practice & Theory", theme: "music", count: 3 }),
  // Lighter everyday culture, warmth, leisure & city life (mood & social range)
  Object.freeze({ site: "coffee", label: "Coffee", theme: "coffee", count: 3 }),
  Object.freeze({ site: "cooking", label: "Seasoned Advice", theme: "cooking", count: 3 }),
  Object.freeze({ site: "travel", label: "Travel", theme: "travel", count: 3 }),
  Object.freeze({ site: "sports", label: "Sports", theme: "sports", count: 3 }),
  Object.freeze({ site: "fitness", label: "Physical Fitness", theme: "running", count: 2 }),
  Object.freeze({ site: "boardgames", label: "Board & Card Games", theme: "games", count: 3 }),
  Object.freeze({ site: "chess", label: "Chess", theme: "chess", count: 2 }),
  Object.freeze({ site: "gardening", label: "Gardening & Landscaping", theme: "gardening", count: 3 }),
  Object.freeze({ site: "pets", label: "Pets & Animals", theme: "animals", count: 2 }),
  Object.freeze({ site: "bicycles", label: "Bicycles", theme: "bicycles", count: 3 }),
  Object.freeze({ site: "outdoors", label: "The Great Outdoors", theme: "outdoors", count: 3 }),
  Object.freeze({ site: "astronomy", label: "Astronomy", theme: "astronomy", count: 2 }),
  Object.freeze({ site: "biology", label: "Biology", theme: "botany", count: 2 }),
  Object.freeze({ site: "history", label: "History", theme: "history", count: 2 }),
  // Practical craft, trade, analysis & skill building
  Object.freeze({ site: "writing", label: "Writing", theme: "writing craft", count: 2 }),
  Object.freeze({ site: "photography", label: "Photography", theme: "photography", count: 2 }),
  Object.freeze({ site: "crafts", label: "Arts & Crafts", theme: "textiles", count: 3 }),
  Object.freeze({ site: "ux", label: "User Experience", theme: "design", count: 2 }),
  Object.freeze({ site: "softwareengineering", label: "Software Engineering", theme: "software craft", count: 2 }),
  Object.freeze({ site: "stats", label: "Cross Validated", theme: "statistics", count: 2 }),
  Object.freeze({ site: "economics", label: "Economics", theme: "economics", count: 2 }),
  Object.freeze({ site: "graphicdesign", label: "Graphic Design", theme: "graphic design", count: 2 }),
  Object.freeze({ site: "linguistics", label: "Linguistics", theme: "linguistics", count: 2 }),
  Object.freeze({ site: "pm", label: "Project Management", theme: "project management", count: 2 }),
  Object.freeze({ site: "woodworking", label: "Woodworking", theme: "woodworking", count: 2 }),
  Object.freeze({ site: "electronics", label: "Electrical Engineering", theme: "electronics", count: 2 }),
  Object.freeze({ site: "ham", label: "Amateur Radio", theme: "radio", count: 2 }),
  Object.freeze({ site: "sound", label: "Sound Design", theme: "sound", count: 2 }),
  Object.freeze({ site: "mechanics", label: "Motor Vehicle Maintenance & Repair", theme: "mechanics", count: 2 }),
  Object.freeze({ site: "diy", label: "Home Improvement & Practical Repair", theme: "repair", count: 2 }),
]);

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const busy = (status) => status === 429 || status >= 500;

export function stackExchangeRef(site, questionId) {
  return `stackexchange:${site}-${String(questionId).trim()}`;
}

export function stackExchangeQuestionsUrl({ site, pagesize = 6, sort = "votes" }) {
  const params = new URLSearchParams({
    order: "desc",
    sort,
    site,
    pagesize: String(Math.max(1, Math.min(30, Number(pagesize) || 6))),
    filter: "withbody",
  });
  return `${SE_API}/questions?${params.toString()}`;
}

export function stackExchangeAnswersUrl({ site, questionIds }) {
  const ids = questionIds.map((id) => String(id).trim()).filter(Boolean).join(";");
  const params = new URLSearchParams({
    order: "desc",
    sort: "votes",
    site,
    pagesize: "100",
    filter: "withbody",
  });
  return `${SE_API}/questions/${ids}/answers?${params.toString()}`;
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
      lastError = `stackexchange HTTP ${response.status}`;
      await response.body?.cancel?.().catch?.(() => {});
      if (!busy(response.status)) break;
    } catch (error) {
      lastError = String(error?.message ?? error);
    }
    if (attempt < ATTEMPTS) await pause(RETRY_AFTER_MS);
  }
  return { status: lastStatus, bytes: 0, data: null, error: lastError ?? "stackexchange unavailable" };
}

function isoFromEpoch(seconds) {
  const n = Number(seconds);
  return Number.isFinite(n) && n > 0 ? new Date(n * 1000).toISOString() : null;
}

// Assemble one clean plain UTF-8 multi-perspective discussion edition from a
// Stack Exchange question and its top competing open-licensed answers.
export function normalizeStackExchangeDiscussion({ site, label, theme, question, answers = [], fetchedAt, maxAnswers = 3 }) {
  const license = String(question?.content_license ?? "").trim();
  const url = String(question?.link ?? "").trim();
  const id = question?.question_id;
  if (!id || !url) return { admitted: false, reason: "incomplete question", url: url || SE_API };
  if (!isAdmittedOpenLicense(license)) {
    return { admitted: false, reason: `unadmitted licence: ${license || "missing"}`, url };
  }

  const title = decodeHtmlEntities(question.title ?? "").trim();
  const questionBody = stripHtmlToPlainText(question.body ?? "");
  const asker = decodeHtmlEntities(question.owner?.display_name ?? "Community member").trim() || "Community member";
  if (!title || questionBody.length < 40) {
    return { admitted: false, reason: "empty question text", url };
  }

  const openAnswers = answers
    .filter((a) => isAdmittedOpenLicense(String(a?.content_license ?? license)))
    .sort((a, b) => Number(b.score ?? 0) - Number(a.score ?? 0))
    .slice(0, maxAnswers)
    .map((a) => ({
      author: decodeHtmlEntities(a.owner?.display_name ?? "Community contributor").trim() || "Community contributor",
      body: stripHtmlToPlainText(a.body ?? ""),
      creationDate: Number(a.creation_date ?? 0),
    }))
    .filter((a) => a.body.length >= 60);

  if (openAnswers.length === 0) {
    return { admitted: false, reason: "no open-licensed substantive answers", url };
  }

  const sections = [
    `[${label}] ${title}`,
    `Question (by ${asker}):\n${questionBody}`,
    ...openAnswers.map((ans, idx) => `Perspective ${idx + 1} (by ${ans.author}):\n${ans.body}`),
  ];
  const plainText = sections.join("\n\n").trim();

  // Published timestamp is the latest included post so no future answer leaks before World now.
  const latestEpoch = Math.max(
    Number(question.creation_date ?? 0),
    ...openAnswers.map((a) => a.creationDate),
  );
  const contributors = [...new Set([asker, ...openAnswers.map((a) => a.author)])];
  const byline = contributors.length <= 2
    ? contributors.join(" & ")
    : `${contributors[0]}, ${contributors[1]} & ${label} contributors`;
  const tags = Array.isArray(question.tags) ? question.tags.map((t) => String(t).replaceAll("-", " ").trim()).filter(Boolean) : [];
  const topics = [...new Set([theme, ...tags])];

  const work = Object.freeze({
    ref: stackExchangeRef(site, id),
    source: "stackexchange",
    sourceId: `${site}-${id}`,
    form: "text",
    kind: "discussion",
    title,
    byline,
    language: "en",
    publishedAt: isoFromEpoch(latestEpoch),
    fetchedAt,
    license,
    attribution: `${byline} on ${label} Stack Exchange (${license})`,
    url,
    topics,
    leads: [],
  });
  return { admitted: true, work, plainText };
}

export async function fillStackExchange({
  store,
  sites = DEFAULT_STACK_EXCHANGE_SITES,
  maxDiscussions = 96,
  gapMs = REQUEST_GAP_MS,
  fetchImpl = globalThis.fetch,
  now = () => new Date().toISOString(),
  onProgress = null,
} = {}) {
  const admitted = [];
  const rejected = [];

  for (let i = 0; i < sites.length && admitted.length < maxDiscussions; i += 1) {
    const spec = sites[i];
    const remaining = maxDiscussions - admitted.length;
    const wanted = Math.min(remaining, spec.count ?? 3);
    const qUrl = stackExchangeQuestionsUrl({ site: spec.site, pagesize: Math.min(20, wanted * 3) });
    const fetchedAt = now();
    const qRes = await fetchJson(qUrl, { fetchImpl });
    if (!Array.isArray(qRes.data?.items)) {
      store.recordFetchLog({ at: fetchedAt, source: "stackexchange", url: qUrl, status: qRes.status, bytes: 0, note: qRes.error ?? "invalid questions payload" });
      onProgress?.({ done: i + 1, total: sites.length, site: spec.site, admitted: admitted.length, maxDiscussions, ok: false });
      continue;
    }
    store.recordFetchLog({ at: fetchedAt, source: "stackexchange", url: qUrl, status: qRes.status, bytes: qRes.bytes, note: `fetched ${qRes.data.items.length} ${spec.site} questions` });
    if (Number(qRes.data.backoff) > 0 && gapMs > 0) await pause(Number(qRes.data.backoff) * 1000);

    const candidates = qRes.data.items.filter((q) => Number(q.answer_count ?? 0) >= 2).slice(0, wanted * 2);
    if (candidates.length === 0) {
      onProgress?.({ done: i + 1, total: sites.length, site: spec.site, admitted: admitted.length, maxDiscussions, ok: true });
      continue;
    }

    if (gapMs > 0) await pause(gapMs);
    const aUrl = stackExchangeAnswersUrl({ site: spec.site, questionIds: candidates.map((q) => q.question_id) });
    const aRes = await fetchJson(aUrl, { fetchImpl });
    if (!Array.isArray(aRes.data?.items)) {
      store.recordFetchLog({ at: now(), source: "stackexchange", url: aUrl, status: aRes.status, bytes: 0, note: aRes.error ?? "invalid answers payload" });
      onProgress?.({ done: i + 1, total: sites.length, site: spec.site, admitted: admitted.length, maxDiscussions, ok: false });
      continue;
    }
    store.recordFetchLog({ at: now(), source: "stackexchange", url: aUrl, status: aRes.status, bytes: aRes.bytes, note: `fetched ${aRes.data.items.length} ${spec.site} answers` });

    const byQuestion = new Map();
    for (const ans of aRes.data.items) {
      const list = byQuestion.get(ans.question_id) ?? [];
      list.push(ans);
      byQuestion.set(ans.question_id, list);
    }

    let siteAdmitted = 0;
    for (const question of candidates) {
      if (siteAdmitted >= wanted || admitted.length >= maxDiscussions) break;
      const outcome = normalizeStackExchangeDiscussion({
        site: spec.site,
        label: spec.label,
        theme: spec.theme,
        question,
        answers: byQuestion.get(question.question_id) ?? [],
        fetchedAt,
      });
      if (!outcome.admitted) {
        rejected.push({ url: outcome.url, reason: outcome.reason });
        store.recordFetchLog({ at: fetchedAt, source: "stackexchange", url: outcome.url, status: 200, bytes: 0, note: `rejected: ${outcome.reason}` });
        continue;
      }
      const stored = store.recordWorkAndEdition(outcome.work, outcome.plainText);
      admitted.push({ ...stored, site: spec.site, title: outcome.work.title });
      siteAdmitted += 1;
    }
    onProgress?.({ done: i + 1, total: sites.length, site: spec.site, admitted: admitted.length, maxDiscussions, ok: true });
    if (Number(aRes.data.backoff) > 0 && gapMs > 0) await pause(Number(aRes.data.backoff) * 1000);
    else if (gapMs > 0 && i + 1 < sites.length && admitted.length < maxDiscussions) await pause(gapMs);
  }

  return Object.freeze({ admitted, rejected });
}

export { SE_API };
