// Pure, runtime-agnostic Venue Shelf profiles & Living Newsstand ordering
// (ADR-0042): Thread-blind, zero Node built-ins — shared identically by the
// local offline Library store, the Cloudflare Library Worker, and remote clients.
//
// Each shelf defines what kinds of works naturally live in a physical place
// (a café table, a museum reading corner, a public library, a living newsstand,
// or a fiction/story shelf) without ever personalizing to any Thread.

const DAY_MS = 86_400_000;

export const VENUE_SHELF_PROFILES = Object.freeze({
  library: Object.freeze({
    id: "library",
    label: "Public Library",
    description: "Broad reading room: books, short stories, plays, reference articles, essays, science abstracts, and the newsstand.",
    kinds: Object.freeze(["book", "story", "play", "article", "essay", "abstract", "news"]),
    preferTopics: Object.freeze([]),
    freshDays: null,
  }),
  cafe: Object.freeze({
    id: "cafe",
    label: "Coffee House & Café Table",
    description: "Single-sitting reading for a lively café: newspapers, short stories, essays, and everyday culture discussions.",
    kinds: Object.freeze(["news", "story", "essay", "discussion"]),
    preferTopics: Object.freeze([
      "coffee", "food", "cooking", "music", "cinema", "humor", "comedy",
      "travel", "sports", "sport", "art", "culture", "short story",
      "mystery", "detective", "games", "bicycles", "gardening", "outdoors",
    ]),
    freshDays: null,
  }),
  museum: Object.freeze({
    id: "museum",
    label: "Museum & Cultural Gallery",
    description: "Cultural history, visual arts, drama, biographies, and narrative stories suited to a museum.",
    kinds: Object.freeze(["essay", "play", "story", "article"]),
    preferTopics: Object.freeze([
      "history", "art", "culture", "architecture", "drama", "literature",
      "cinema", "music", "biography", "society", "heritage", "archaeology",
    ]),
    freshDays: null,
  }),
  newsstand: Object.freeze({
    id: "newsstand",
    label: "Living Newsstand",
    description: "Fresh open-licence world news and cultural dispatches ordered newest first before World now.",
    kinds: Object.freeze(["news"]),
    preferTopics: Object.freeze([]),
    freshDays: 45,
  }),
  fiction: Object.freeze({
    id: "fiction",
    label: "Stories & Stage Plays",
    description: "Complete narrative fiction and dramatic works with characters, stakes, mysteries, and endings.",
    kinds: Object.freeze(["story", "play"]),
    preferTopics: Object.freeze([]),
    freshDays: null,
  }),
  workshop: Object.freeze({
    id: "workshop",
    label: "Craft, Trade & Applied Workshop",
    description: "Practical craft, trade skills, editing, translation, archival work, statistics, economics, design, and engineering.",
    kinds: Object.freeze(["discussion", "article", "abstract", "essay"]),
    preferTopics: Object.freeze([
      "craft", "writing craft", "software craft", "design", "graphic design", "typography",
      "statistics", "analysis", "economics", "markets", "linguistics", "translation",
      "archival", "bookbinding", "copy editing", "bookkeeping", "cartography",
      "project management", "woodworking", "electronics", "repair", "engineering", "photography",
    ]),
    freshDays: null,
  }),
  regional: Object.freeze({
    id: "regional",
    label: "Africa & Global Voices",
    description: "Ethiopian, African, Middle Eastern, Asian, and Latin American reporting, stories, fables, and heritage.",
    kinds: Object.freeze(["news", "story", "article", "essay"]),
    preferTopics: Object.freeze([
      "ethiopia", "addis ababa", "africa", "east africa", "sub-saharan", "kenya", "nigeria",
      "swahili", "timbuktu", "aksum", "lalibela", "ge'ez", "tizita", "azmari", "merkato",
      "middle east", "arabian", "south asia", "india", "bengal", "east asia", "japan", "china",
      "latin america", "andean", "folktale", "fable", "heritage",
    ]),
    freshDays: null,
  }),
});

export const VENUE_SHELF_IDS = Object.freeze(Object.keys(VENUE_SHELF_PROFILES));

export function resolveVenueShelf(name) {
  if (typeof name !== "string" || !name.trim()) return null;
  const key = name.trim().toLowerCase();
  return VENUE_SHELF_PROFILES[key] ?? null;
}

// Parse a comma-separated or array list of kind filters into a normalized Set.
export function parseKindsFilter(kinds) {
  if (!kinds) return null;
  const raw = Array.isArray(kinds) ? kinds : String(kinds).split(",");
  const list = [...new Set(raw.map((k) => String(k ?? "").trim().toLowerCase()).filter(Boolean))];
  return list.length > 0 ? list : null;
}

function rowSearchText(row) {
  const topics = Array.isArray(row.topics)
    ? row.topics.join(" ")
    : typeof row.topics_json === "string"
      ? row.topics_json
      : "";
  return `${row.title ?? ""} ${topics}`.toLowerCase();
}

export function shelfTopicScore(row, shelf) {
  if (!shelf || !Array.isArray(shelf.preferTopics) || shelf.preferTopics.length === 0) return 0;
  const haystack = rowSearchText(row);
  let hits = 0;
  for (const term of shelf.preferTopics) {
    if (haystack.includes(term)) hits += 1;
  }
  return hits;
}

// Filter and rank raw work rows (D1 or SQLite shape) for a venue shelf profile
// and optional recency window, preserving deterministic Thread-blind ordering.
export function applyVenueShelfRanking(rows, { shelf = null, before = null } = {}) {
  if (!Array.isArray(rows) || rows.length === 0) return [];
  const profile = typeof shelf === "string" ? resolveVenueShelf(shelf) : shelf;
  if (!profile) return rows;

  const allowedKinds = new Set(profile.kinds);
  const matching = rows.filter((row) => allowedKinds.has(row.kind));
  if (matching.length === 0) return [];

  const pubOf = (row) => String(row.published_at ?? row.publishedAt ?? "");
  const refOf = (row) => String(row.ref ?? "");

  // Living newsstand: when a freshness window is configured and fresh items
  // exist relative to `before` (or newest item), surface fresh issues first
  // while keeping older archive items behind them as fallback.
  let freshFloorMs = null;
  if (Number.isFinite(profile.freshDays) && profile.freshDays > 0) {
    const anchorMs = before && Number.isFinite(Date.parse(before))
      ? Date.parse(before)
      : Math.max(...matching.map((r) => Date.parse(pubOf(r))).filter(Number.isFinite), 0);
    if (anchorMs > 0) freshFloorMs = anchorMs - profile.freshDays * DAY_MS;
  }

  return [...matching].sort((a, b) => {
    if (freshFloorMs !== null) {
      const aFresh = Date.parse(pubOf(a)) >= freshFloorMs ? 1 : 0;
      const bFresh = Date.parse(pubOf(b)) >= freshFloorMs ? 1 : 0;
      if (aFresh !== bFresh) return bFresh - aFresh;
    }
    if (profile.preferTopics.length > 0) {
      const aScore = shelfTopicScore(a, profile);
      const bScore = shelfTopicScore(b, profile);
      if (aScore !== bScore) return bScore - aScore;
    }
    const pubCmp = pubOf(b).localeCompare(pubOf(a));
    if (pubCmp !== 0) return pubCmp;
    return refOf(a).localeCompare(refOf(b));
  });
}
