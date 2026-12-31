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
  "listLiveHappenings",
  "listMoments",
  "listSharedMoments",
  "listObservedPublicPlacesOf",
  "listWarmCandidateThreads",
  "countToldOfLife",
  "getWorldPersonChildhoodHistory",
  "childhoodRegardOf",
  "childhoodActsOf",
  "listWorldPersonTones",
  "listRecentOccurrenceStories",
  "listLivedExperiences",
]);

const MAX_REUSE_DELTA_MS = 10 * 60_000;

function stableKey(args) {
  return JSON.stringify(args);
}

function normalizeReuseWindow(window) {
  if (!window || typeof window !== "object") return null;
  const fromMs = Date.parse(window.from);
  const toMs = Date.parse(window.to);
  if (!Number.isFinite(fromMs) || !Number.isFinite(toMs)) return null;
  const deltaMs = toMs - fromMs;
  if (deltaMs < 0 || deltaMs > MAX_REUSE_DELTA_MS) return null;
  return { from: window.from, to: window.to, deltaMs };
}

function shiftOptionsWindows(options, reuse) {
  if (!reuse || !options || typeof options !== "object" || Array.isArray(options)) return [];
  if (options.until !== reuse.to && options.before !== reuse.to) return [];
  const base = { ...options };
  if (base.until === reuse.to) base.until = reuse.from;
  if (base.before === reuse.to) base.before = reuse.from;
  if (typeof base.since === "string" && reuse.deltaMs > 0) {
    const sinceMs = Date.parse(base.since);
    if (Number.isFinite(sinceMs)) {
      return [base, { ...base, since: new Date(sinceMs - reuse.deltaMs).toISOString() }];
    }
  }
  return [base];
}

function remapArgsCandidates(args, reuse) {
  if (!reuse) return [];
  let fixedChanged = false;
  let rollingChanged = false;
  const fixed = [];
  const rolling = [];
  for (const arg of args) {
    if (arg === reuse.to) {
      fixedChanged = true;
      rollingChanged = true;
      fixed.push(reuse.from);
      rolling.push(reuse.from);
      continue;
    }
    const variants = shiftOptionsWindows(arg, reuse);
    if (variants.length > 0) {
      fixedChanged = true;
      fixed.push(variants[0]);
      if (variants.length > 1) {
        rollingChanged = true;
        rolling.push(variants[1]);
      } else {
        rolling.push(variants[0]);
      }
      continue;
    }
    fixed.push(arg);
    rolling.push(arg);
  }
  const out = [];
  if (fixedChanged) out.push(fixed);
  if (rollingChanged) out.push(rolling);
  return out;
}

export function createBodyReadCache() {
  return {
    regard: new Map(),
    doors: new Map(),
    self: new Map(),
    missing: new Map(),
    storeResults: new WeakMap(),
    storeMethodMaps: new Set(),
    engagementRanges: new WeakMap(),
    momentRanges: new WeakMap(),
    momentRangeMaps: new Set(),
    storeProxies: new WeakMap(),
    invalidatedMethods: new Set(),
    reuseUnchangedFrom: null,
    // Where a Thread's home is from each place, its household, and present World people.
    homes: new Map(),
    household: new Map(),
    placePeople: new Map(),
    // Daily developmental offsets (E3) and per-pass local time zones (B3).
    development: new Map(),
    timeZones: new Map(),
  };
}

// Selectively drop only the cache slices mutated by a live occasion or talk so
// a post-occasion regulation frame reuses unchanged history (situations,
// household, engagement, readings, learning, development).
// Pass `reuseUnchangedFrom: { from, to }` (<= 10 min) when the post frame
// advances `asOf` (e.g. +1 ms or +60 s) so untouched windowed queries at `to`
// hit the cached results from `from` with 0 extra SQL reads.
export function invalidateBodyReadCache(cache, {
  liveHappenings = false,
  moments = false,
  regard = false,
  tones = false,
  stories = false,
  development = false,
  all = false,
  reuseUnchangedFrom = null,
} = {}) {
  if (!cache || typeof cache !== "object") return cache;
  if (all) {
    cache.regard?.clear();
    cache.doors?.clear();
    cache.self?.clear();
    cache.missing?.clear();
    cache.homes?.clear();
    cache.household?.clear();
    cache.placePeople?.clear();
    cache.development?.clear();
    cache.timeZones?.clear();
    cache.invalidatedMethods?.clear();
    cache.reuseUnchangedFrom = null;
    if (cache.storeMethodMaps instanceof Set) {
      for (const methodMaps of cache.storeMethodMaps) methodMaps.clear();
    }
    if (cache.momentRangeMaps instanceof Set) {
      for (const rangeMap of cache.momentRangeMaps) rangeMap.clear();
    }
    return cache;
  }
  const dropMethods = [];
  if (liveHappenings) dropMethods.push("listLiveHappenings");
  if (moments || liveHappenings) {
    dropMethods.push("listMoments", "listSharedMoments", "listWarmCandidateThreads");
    if (cache.momentRangeMaps instanceof Set) {
      for (const rangeMap of cache.momentRangeMaps) rangeMap.clear();
    }
  }
  if (regard) {
    cache.regard?.clear();
    cache.self?.clear();
    dropMethods.push("listPerceivedRegard", "listRecentPerceivedRegard", "listPairActs", "listOpenDoors", "listWarmCandidateThreads");
  }
  if (tones) {
    cache.regard?.clear();
    dropMethods.push("listWorldPersonTones");
  }
  if (stories) {
    cache.regard?.clear();
    cache.missing?.clear();
    dropMethods.push("listRecentOccurrenceStories", "listSharedContact", "listSocialExposures", "listLivedExperiences", "listSharedMoments", "listObservedPublicPlacesOf", "listWarmCandidateThreads");
  }
  if (development) {
    cache.development?.clear();
  }
  cache.invalidatedMethods = new Set(dropMethods);
  cache.reuseUnchangedFrom = normalizeReuseWindow(reuseUnchangedFrom);
  if (dropMethods.length > 0 && cache.storeMethodMaps instanceof Set) {
    for (const methodMaps of cache.storeMethodMaps) {
      for (const method of dropMethods) methodMaps.delete(method);
    }
  }
  return cache;
}

function memoizedEngagementReadings(store, cache, threadId, options = {}) {
  const reuse = cache.reuseUnchangedFrom;
  if (reuse && !cache.invalidatedMethods?.has("listEngagementReadings")) {
    for (const candidate of shiftOptionsWindows(options, reuse)) {
      const prior = lookupEngagementReadings(store, cache, threadId, candidate);
      if (prior !== undefined) return prior;
    }
  }
  const hit = lookupEngagementReadings(store, cache, threadId, options);
  if (hit !== undefined) return hit;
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
  const rows = store.listEngagementReadings(threadId, options);
  if (Array.isArray(rows)) {
    entries.push({ since, limit, rows });
  }
  return rows;
}

function lookupEngagementReadings(store, cache, threadId, options = {}) {
  const { since, until, limit = 48 } = options;
  const byThreadUntil = cache.engagementRanges.get(store);
  const entries = byThreadUntil?.get(`${threadId}\0${until}`);
  if (!entries) return undefined;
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
  return undefined;
}

function lookupMoments(store, cache, threadId, options = {}) {
  const { since, before, limit = 96 } = options;
  const entries = cache.momentRanges?.get(store)?.get(`${threadId}\0${before}`);
  if (!entries) return undefined;
  // `listMoments` selects `ORDER BY at DESC, happening_id LIMIT ?` and reverses
  // to oldest-first. Any cached call with `cached.since <= since` and
  // `cached.limit >= limit` serves a narrower window unless a full-limit page
  // ended on an exact-timestamp tie at `since` (`rows[0].at === since`).
  for (const cached of entries) {
    if (cached.since <= since && cached.limit >= limit) {
      const boundaryExactTie = cached.rows.length === cached.limit
        && cached.rows[0]?.at === since;
      if (!boundaryExactTie) {
        const filtered = cached.since === since
          ? cached.rows
          : cached.rows.filter((row) => row.at >= since);
        return Object.freeze(filtered.length > limit ? filtered.slice(-limit) : [...filtered]);
      }
    }
  }
  return undefined;
}

function memoizedMoments(store, cache, threadId, options = {}) {
  const reuse = cache.reuseUnchangedFrom;
  if (reuse && !cache.invalidatedMethods?.has("listMoments")) {
    for (const candidate of shiftOptionsWindows(options, reuse)) {
      const prior = lookupMoments(store, cache, threadId, candidate);
      if (prior !== undefined) return prior;
    }
  }
  const hit = lookupMoments(store, cache, threadId, options);
  if (hit !== undefined) return hit;
  const { since, before, limit = 96 } = options;
  let byThreadBefore = cache.momentRanges.get(store);
  if (byThreadBefore === undefined) {
    byThreadBefore = new Map();
    cache.momentRanges.set(store, byThreadBefore);
    cache.momentRangeMaps?.add(byThreadBefore);
  }
  const bucketKey = `${threadId}\0${before}`;
  let entries = byThreadBefore.get(bucketKey);
  if (entries === undefined) {
    entries = [];
    byThreadBefore.set(bucketKey, entries);
  }
  const rows = store.listMoments(threadId, null, options);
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
    cache.storeMethodMaps?.add(methodMaps);
  }

  const proxy = new Proxy(experienceStore, {
    get(target, prop, receiver) {
      const value = Reflect.get(target, prop, target);
      if (typeof value !== "function") return value;
      if (prop === "listEngagementReadings") {
        return (threadId, options) => memoizedEngagementReadings(target, cache, threadId, options);
      }
      if (prop === "listMoments") {
        return (threadId, party, options) => {
          if (party === null) return memoizedMoments(target, cache, threadId, options);
          let calls = methodMaps.get(prop);
          if (calls === undefined) {
            calls = new Map();
            methodMaps.set(prop, calls);
          }
          const args = [threadId, party, options];
          const key = stableKey(args);
          if (calls.has(key)) return calls.get(key);
          const reuse = cache.reuseUnchangedFrom;
          if (reuse && !cache.invalidatedMethods?.has(prop)) {
            for (const candidate of remapArgsCandidates(args, reuse)) {
              const remappedKey = stableKey(candidate);
              if (calls.has(remappedKey)) return calls.get(remappedKey);
            }
          }
          const result = value.apply(target, args);
          calls.set(key, result);
          return result;
        };
      }
      if (prop === "getDevelopmentOffsets") {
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
          const reuse = cache.reuseUnchangedFrom;
          if (reuse && !cache.invalidatedMethods?.has(prop)) {
            for (const candidate of remapArgsCandidates(args, reuse)) {
              const remappedKey = stableKey(candidate);
              if (calls.has(remappedKey)) return calls.get(remappedKey);
            }
          }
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

function cacheBucket(cache, prop) {
  if (!cache || typeof cache !== "object") return null;
  if (!(cache[prop] instanceof Map)) {
    cache[prop] = new Map();
    if (cache.storeMethodMaps instanceof Set) cache.storeMethodMaps.add(cache[prop]);
  }
  return cache[prop];
}

// Pass-scoped memoization for `livedNowStore.listRecentPlaceStays(threadId, { since, before, limit })`.
// Reuses wider cached windows for the same `(threadId, before)` (e.g. a 168 h
// Flight Plan read serves a 72 h livedOutLevel read with 0 extra SQL reads) and
// reuses unchanged stays across short post-occasion `+1 ms`/`+60 s` shifts.
export function cachedRecentPlaceStays(livedNowStore, threadId, options = {}, cache = null) {
  if (typeof livedNowStore?.listRecentPlaceStays !== "function") return [];
  const bucket = cacheBucket(cache, "placeStays");
  if (bucket === null) return livedNowStore.listRecentPlaceStays(threadId, options);
  const { since, before, limit = 96 } = options;
  const reuse = cache.reuseUnchangedFrom;

  const lookup = (candSince, candBefore) => {
    const entries = bucket.get(`${threadId}\0${candBefore}`);
    if (!entries) return undefined;
    for (const cached of entries) {
      if (cached.since <= candSince && cached.limit >= limit) {
        if (cached.since === candSince) return cached.stays;
        // Stay entries carry startAt/endAt; keep stays overlapping `[candSince, candBefore]`.
        const filtered = cached.stays.filter((stay) => (stay.endAt ?? stay.startAt) >= candSince);
        return Object.freeze(filtered.length > limit ? filtered.slice(-limit) : [...filtered]);
      }
    }
    return undefined;
  };

  if (reuse && before === reuse.to) {
    const fromBefore = reuse.from;
    const hitFixed = lookup(since, fromBefore);
    if (hitFixed !== undefined) return hitFixed;
    if (typeof since === "string" && reuse.deltaMs > 0) {
      const sinceMs = Date.parse(since);
      if (Number.isFinite(sinceMs)) {
        const hitRolling = lookup(new Date(sinceMs - reuse.deltaMs).toISOString(), fromBefore);
        if (hitRolling !== undefined) return hitRolling;
      }
    }
  }

  const hit = lookup(since, before);
  if (hit !== undefined) return hit;

  const stays = livedNowStore.listRecentPlaceStays(threadId, options);
  if (Array.isArray(stays)) {
    const key = `${threadId}\0${before}`;
    let entries = bucket.get(key);
    if (entries === undefined) {
      entries = [];
      bucket.set(key, entries);
    }
    entries.push({ since, limit, stays });
  }
  return stays;
}

// Pass-scoped memoization for whether a place ref is "out in the world"
// (public venue or someone else's private place) for `threadId`.
export function cachedPlaceOut(threadId, placeRef, compute, cache = null) {
  const bucket = cacheBucket(cache, "placeOut");
  if (bucket === null) return compute();
  const key = `${threadId}\0${placeRef}`;
  if (bucket.has(key)) return bucket.get(key);
  const value = Boolean(compute());
  bucket.set(key, value);
  return value;
}

// Pass-scoped memoization for anonymous public-venue liveliness aggregates.
export function cachedVenueLiveliness(cache, key, compute) {
  const bucket = cacheBucket(cache, "venueLiveliness");
  if (bucket === null) return compute();
  if (bucket.has(key)) return bucket.get(key);
  const value = compute();
  bucket.set(key, value);
  return value;
}
