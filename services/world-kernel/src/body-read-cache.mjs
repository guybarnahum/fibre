// Role in Fibre: World Kernel pass-scoped Body read memoizer (createBodyReadCache, cachedExperienceStore).
// Eliminates redundant regard, engagement-reading, and social-exposure SQLite reads within one synchronous
// regulation evaluation without caching across writes or altering any Body calculation.

const SIMPLE_CACHE_METHODS = new Set([
  "latestLifeEpoch",
  "listSharedContact",
  "listPerceivedRegard",
  "listPairActs",
  "listPairTeaching",
  "heardEncounters",
  "listOpenDoors",
  "listRecentPerceivedRegard",
  "listSocialExposures",
  "listThreadReadings",
  "getThreadReading",
  "listLearning",
  "storyPeopleRead",
  "questionsAnswered",
  "heldQuestions",
  "readingContacts",
  "listRecentFirsts",
]);

function stableKey(args) {
  return JSON.stringify(args);
}

export function createBodyReadCache() {
  return {
    regard: new Map(),
    doors: new Map(),
    self: new Map(),
    missing: new Map(),
    storeResults: new WeakMap(),
    engagementRanges: new WeakMap(),
    storeProxies: new WeakMap(),
    // Where a Thread's home is from each place, its household, and present World people.
    homes: new Map(),
    household: new Map(),
    placePeople: new Map(),
    // Daily developmental offsets (E3) and 7-day firsts by flavour (E1).
    development: new Map(),
    firsts: new Map(),
  };
}

function memoizedEngagementReadings(store, cache, threadId, options = {}) {
  const { since, until, limit = 48 } = options;
  let byThreadUntil = cache.engagementRanges.get(store);
  if (byThreadUntil === undefined) {
    byThreadUntil = new Map();
    cache.engagementRanges.set(store, byThreadUntil);
  }
  const bucketKey = `${threadId}\0${until}`;
  let entries = byThreadUntil.get(bucketKey);
  if (entries === undefined) {
    entries = [];
    byThreadUntil.set(bucketKey, entries);
  }
  // `listEngagementReadings` returns `WHERE thread_id=? AND at>=? AND at<? ORDER BY at DESC LIMIT ?`.
  // Any cached call with `cached.since <= since` and `cached.limit >= limit` already contains the exact
  // newest rows in `[since, until)` unless a full-limit page ended on an exact-timestamp tie at `since`.
  for (const cached of entries) {
    if (cached.since <= since && cached.limit >= limit) {
      const boundaryExactTie = cached.rows.length === cached.limit
        && cached.rows.at(-1)?.at === since;
      if (!boundaryExactTie) {
        const filtered = cached.since === since
          ? cached.rows
          : cached.rows.filter((row) => row.at >= since);
        return Object.freeze(filtered.length > limit ? filtered.slice(0, limit) : [...filtered]);
      }
    }
  }
  const rows = store.listEngagementReadings(threadId, options);
  if (Array.isArray(rows)) {
    entries.push({ since, limit, rows });
  }
  return rows;
}

export function cachedExperienceStore(experienceStore, cache) {
  if (!experienceStore || typeof experienceStore !== "object" || !cache) return experienceStore;
  const existing = cache.storeProxies.get(experienceStore);
  if (existing !== undefined) return existing;

  let methodMaps = cache.storeResults.get(experienceStore);
  if (methodMaps === undefined) {
    methodMaps = new Map();
    cache.storeResults.set(experienceStore, methodMaps);
  }

  const proxy = new Proxy(experienceStore, {
    get(target, prop, receiver) {
      const value = Reflect.get(target, prop, target);
      if (typeof value !== "function") return value;
      if (prop === "listEngagementReadings") {
        return (threadId, options) => memoizedEngagementReadings(target, cache, threadId, options);
      }
      if (prop === "getDevelopmentOffsets" || prop === "listRecentFirstsByFlavour") {
        return (threadId, options = {}) => value.call(target, threadId, { ...options, cache: options?.cache ?? cache });
      }
      if (SIMPLE_CACHE_METHODS.has(prop)) {
        return (...args) => {
          let calls = methodMaps.get(prop);
          if (calls === undefined) {
            calls = new Map();
            methodMaps.set(prop, calls);
          }
          const key = stableKey(args);
          if (calls.has(key)) return calls.get(key);
          const result = value.apply(target, args);
          calls.set(key, result);
          return result;
        };
      }
      return value.bind(target);
    },
  });

  cache.storeProxies.set(experienceStore, proxy);
  return proxy;
}
