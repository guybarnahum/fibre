// Role in Fibre: Shared city news live-talk projection and Thread-to-Thread
// spread (Slice N1, Dec 26). Projects a Thread's heardLately items as clean
// { what, where, from, when } (no opaque IDs, max 2 items within 48 h) and
// records a situated hearing when a speaker who already heard a civic item
// passes it on to listeners in conversation.
import { nameParts } from "./spoken-name.mjs";
import { knownPersonName } from "./world-observable-person.mjs";

export const HEARD_LATELY_LIMIT = 2;
export const HEARD_LATELY_WINDOW_HOURS = 48;

const STOPWORDS = new Set([
  "about", "after", "again", "against", "along", "around", "before", "between",
  "could", "during", "every", "first", "from", "have", "into", "just", "local",
  "more", "morning", "near", "next", "only", "other", "over", "people", "said",
  "some", "still", "than", "that", "their", "them", "then", "there", "these",
  "they", "this", "through", "today", "under", "very", "week", "were", "what",
  "when", "where", "which", "while", "will", "with", "would", "yesterday",
]);

const contentTokens = (text) => new Set(
  nameParts(text)
    .map((word) => word.toLocaleLowerCase().replace(/['’]s$/u, ""))
    .filter((word) => word.length >= 4 && !STOPWORDS.has(word)),
);

// Clean prompt-ready view of what this Thread heard lately (city, country, or
// world): at most 2 items from the last 48 h, each { what, where, from, when }
// plus scope / real / attribution / url for real open-licence wider-world items.
export function heardLatelyForTalk({ experienceStore, threadId, at }) {
  if (typeof experienceStore?.listHeardCityNews !== "function") return Object.freeze([]);
  const rows = experienceStore.listHeardCityNews(threadId, {
    at,
    windowHours: HEARD_LATELY_WINDOW_HOURS,
    limit: HEARD_LATELY_LIMIT,
  });
  return Object.freeze(rows.map((row) => Object.freeze({
    what: row.what,
    where: row.where,
    from: row.from,
    when: row.when,
    ...(row.scope && row.scope !== "city" ? { scope: row.scope } : {}),
    ...(row.isReal ? { real: true } : {}),
    ...(row.isReal && row.attribution ? { attribution: row.attribution } : {}),
    ...(row.isReal && row.url ? { url: row.url } : {}),
  })));
}

// Whether spoken text genuinely references a civic item the speaker already heard:
// requires at least 2 distinctive content words from the item's headline (or 1 when
// the headline only has 1 content word).
export function mentionsCityNews(spokenText, itemWhat) {
  const spoken = contentTokens(spokenText);
  if (spoken.size === 0) return false;
  const itemWords = contentTokens(itemWhat);
  if (itemWords.size === 0) return false;
  let overlap = 0;
  for (const word of itemWords) {
    if (spoken.has(word)) overlap += 1;
  }
  return overlap >= Math.min(2, itemWords.size);
}

// When a Thread who already heard a civic item brings it up in a live talk,
// record a hearing for each listener with the speaker as `from` (using the
// name the listener actually knows them by, respecting ADR-0029).
export function recordSharedCityNewsSpread({
  beats,
  participantIds,
  placeName = null,
  at,
  sourceRef,
  worldReader,
  situatedLifeStore,
  experienceStore,
}) {
  if (typeof experienceStore?.listHeardCityNews !== "function"
    || typeof experienceStore?.recordHeardCityNews !== "function") return [];
  const recorded = [];
  const heardByTeller = new Map();
  const where = typeof placeName === "string" && placeName.trim() !== ""
    ? placeName.trim()
    : "a conversation";

  for (const beat of beats ?? []) {
    const tellerId = beat?.actorThreadId;
    const text = beat?.text;
    if (!tellerId || typeof text !== "string" || text.trim() === "") continue;
    let items = heardByTeller.get(tellerId);
    if (items === undefined) {
      items = experienceStore.listHeardCityNews(tellerId, {
        at,
        windowHours: HEARD_LATELY_WINDOW_HOURS,
        limit: 4,
      });
      heardByTeller.set(tellerId, items);
    }
    if (items.length === 0) continue;
    const matched = items.filter((item) => mentionsCityNews(text, item.what));
    if (matched.length === 0) continue;

    const tellerFullName = worldReader?.getThread?.(tellerId, { required: false })?.identity?.name ?? null;
    for (const hearerId of participantIds) {
      if (hearerId === tellerId) continue;
      const known = tellerFullName
        ? knownPersonName({
          name: tellerFullName,
          observerThreadId: hearerId,
          threadId: tellerId,
          situatedLifeStore,
          experienceStore,
          at,
        })
        : null;
      const from = known || "someone you spoke with";
      for (const item of matched) {
        const res = experienceStore.recordHeardCityNews({
          threadId: hearerId,
          newsId: item.newsId,
          heardAt: at,
          what: item.what,
          where,
          from,
          sourceRef,
          tellerThreadId: tellerId,
          subjectName: item.subjectName,
          happened: item.happened,
          scope: item.scope ?? "city",
          isReal: item.isReal === true,
          attribution: item.attribution ?? null,
          license: item.license ?? null,
          url: item.url ?? null,
        });
        if (res.inserted) recorded.push({ hearerId, tellerId, newsId: item.newsId, from });
      }
    }
  }
  return recorded;
}
