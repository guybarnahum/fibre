// Pure human-friendly reference resolver for Fibre Admin Dashboard.
// Turns opaque 68-character hashes (wpl_..., per:plce_..., sit_..., mem_...,
// sst_..., lrel_..., thr_...) into readable names, short handles, and links
// using data already loaded in the browser (zero extra DO reads).

const GENESIS_PLACE_LABELS = Object.freeze({
  home: "Home",
  school: "School",
  transit: "Transit setting",
  learning: "Learning place",
  commerce: "Shops / commerce",
});

const KIND_LABELS = Object.freeze({
  thr: "Thread",
  wpl: "Public venue",
  plce: "Personal place",
  sit: "Situation",
  mem: "Memory",
  enc: "Encounter",
  sst: "State",
  lrel: "Relation",
  ias: "Assessment",
  social: "Social cue",
  exp: "Experience",
  plan: "Flight Plan",
  jrn: "Journal",
  evt: "Event",
  act: "Act",
  reg: "Regard",
  req: "Request",
  gen: "Genesis",
});

function cleanText(value, maxLen = 64) {
  if (typeof value !== "string") return null;
  const trimmed = value.replace(/\s+/gu, " ").trim();
  if (!trimmed) return null;
  return trimmed.length > maxLen ? `${trimmed.slice(0, maxLen - 1)}…` : trimmed;
}

function readableGenesisPlace(name, sourcePlaceId = null) {
  const match = String(sourcePlaceId ?? "").match(/^genesis:(home|school|transit|learning|commerce):/u);
  if (match && GENESIS_PLACE_LABELS[match[1]]) return GENESIS_PLACE_LABELS[match[1]];
  return cleanText(name, 56);
}

export function refKind(ref) {
  const raw = String(ref ?? "").trim();
  if (!raw) return "ref";
  if (raw.startsWith("per:plce_")) return "plce";
  const prefix = raw.match(/^([a-zA-Z]+)[_:]/u)?.[1]?.toLowerCase() ?? "ref";
  return prefix;
}

// Compact human-scannable handle for when an ID must appear in the UI.
// Preserves full prefix + 6 hex chars (e.g. wpl_a41bd2, plce_567d8b).
export function shortHandle(ref) {
  const raw = String(ref ?? "").trim();
  if (!raw) return "—";
  if (raw.startsWith("per:plce_")) {
    const core = raw.slice(4).split(":")[0];
    return core.length > 12 ? `${core.slice(0, 11)}…` : core;
  }
  const match = raw.match(/^([a-zA-Z]+_)([a-zA-Z0-9]{7,})$/u);
  if (match) return `${match[1]}${match[2].slice(0, 6)}…`;
  if (raw.length > 18) return `${raw.slice(0, 10)}…${raw.slice(-4)}`;
  return raw;
}

function shortClock(iso) {
  const ms = Date.parse(iso ?? "");
  if (!Number.isFinite(ms)) return null;
  return new Date(ms).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

// Index every entity already present in the current Observatory / Population payloads.
export function buildRefCatalog({
  threadId = null,
  threadName = null,
  livedNow = null,
  memories = [],
  encounterStories = [],
  semanticStates = [],
  lifeRelations = [],
  populationThreads = [],
  knownThreadName = null,
} = {}) {
  const threads = new Map();
  const places = new Map();
  const situations = new Map();
  const memoriesById = new Map();
  const encounters = new Map();
  const states = new Map();
  const relations = new Map();

  if (typeof threadId === "string" && threadName) threads.set(threadId, threadName);
  for (const item of Array.isArray(populationThreads) ? populationThreads : []) {
    const id = item?.threadId;
    const name = item?.displayName ?? item?.name ?? item?.identity?.displayName ?? item?.world?.thread?.identity?.name ?? null;
    if (typeof id === "string" && name) threads.set(id, name);
  }

  for (const place of Array.isArray(livedNow?.worldPlaces) ? livedNow.worldPlaces : []) {
    if (typeof place?.ref !== "string") continue;
    const label = place.physicalVenue?.displayName
      ?? readableGenesisPlace(place.displayName ?? place.name, place.sourcePlaceId)
      ?? shortHandle(place.ref);
    places.set(place.ref, {
      label,
      detail: [place.locality, place.country].filter(Boolean).join(", ") || null,
      isPublic: place.ref.startsWith("wpl_") || Boolean(place.physicalVenue),
    });
  }
  for (const ep of Array.isArray(livedNow?.placeEpisodes) ? livedNow.placeEpisodes : []) {
    if (typeof ep?.episodeId !== "string") continue;
    const ref = `per:${ep.episodeId}:${ep.revision ?? 1}`;
    const label = readableGenesisPlace(
      ep.place?.displayName ?? ep.place?.name ?? ep.episodeKind,
      ep.provenance === "genesis_created" ? ep.place?.placeId : null,
    ) ?? shortHandle(ref);
    places.set(ref, {
      label,
      detail: ep.episodeKind ? `Personal ${ep.episodeKind}` : "Personal place",
      isPublic: false,
    });
  }
  if (livedNow?.currentLocation?.placeRef && livedNow.currentLocation.displayName) {
    places.set(livedNow.currentLocation.placeRef, {
      label: livedNow.currentLocation.displayName,
      detail: [livedNow.currentLocation.locality, livedNow.currentLocation.country].filter(Boolean).join(", ") || null,
      isPublic: String(livedNow.currentLocation.placeRef).startsWith("wpl_"),
    });
  }
  if (livedNow?.privatePlace?.placeRef && livedNow.privatePlace.displayName) {
    places.set(livedNow.privatePlace.placeRef, {
      label: livedNow.privatePlace.displayName,
      detail: "Private place",
      isPublic: false,
    });
  }

  for (const sit of [livedNow?.currentSituation, ...(Array.isArray(livedNow?.recentSituations) ? livedNow.recentSituations : [])]) {
    if (typeof sit?.situationId !== "string") continue;
    const placeRef = sit.location?.kind === "place" ? sit.location.placeRef : null;
    const placeLabel = placeRef ? (places.get(placeRef)?.label ?? null) : null;
    const title = placeLabel
      ?? cleanText(sit.activity, 42)
      ?? (sit.phase === "in_transit" ? "In transit" : "Situation");
    const clock = shortClock(sit.establishedAt);
    situations.set(sit.situationId, {
      label: clock ? `${title} · ${clock}` : title,
      detail: [sit.activity, placeLabel, clock].filter(Boolean).join(" · "),
    });
  }

  for (const mem of Array.isArray(memories) ? memories : []) {
    if (typeof mem?.memoryId !== "string") continue;
    const snippet = cleanText(mem.rememberedContent ?? mem.rememberedMeaning, 52) ?? shortHandle(mem.memoryId);
    memoriesById.set(mem.memoryId, {
      label: snippet,
      detail: cleanText(mem.rememberedMeaning ?? mem.rememberedContent, 160),
    });
  }

  for (const story of Array.isArray(encounterStories) ? encounterStories : []) {
    if (typeof story?.encounterId !== "string") continue;
    const first = (story.story?.beats ?? []).find((b) => typeof b?.text === "string" && b.text.trim())?.text ?? null;
    const clock = shortClock(story.occurredAt);
    const snippet = cleanText(first, 48) ?? (clock ? `Encounter · ${clock}` : shortHandle(story.encounterId));
    encounters.set(story.encounterId, {
      label: snippet,
      detail: [clock, cleanText(first, 140)].filter(Boolean).join(" — "),
    });
  }

  for (const st of Array.isArray(semanticStates) ? semanticStates : []) {
    if (typeof st?.stateId !== "string") continue;
    const tag = [st.domain, st.dimension].filter(Boolean).join("/");
    const text = cleanText(st.state ?? st.stateText, 46);
    states.set(st.stateId, {
      label: tag && text ? `${tag}: ${text}` : (text ?? tag ?? shortHandle(st.stateId)),
      detail: cleanText(st.state ?? st.stateText, 180),
    });
  }

  for (const rel of Array.isArray(lifeRelations) ? lifeRelations : []) {
    if (typeof rel?.relationId !== "string") continue;
    const partyId = rel.relatedParty?.partyId ?? null;
    const partyName = rel.relatedParty?.displayName
      ?? (partyId ? (threads.get(partyId) ?? knownThreadName?.(partyId) ?? null) : null)
      ?? cleanText(rel.relatedParty?.label ?? rel.summary, 40)
      ?? (partyId ? shortHandle(partyId) : shortHandle(rel.relationId));
    const kind = rel.relationKind ? String(rel.relationKind).replaceAll("_", " ") : "relation";
    relations.set(rel.relationId, {
      label: `${partyName} (${kind})`,
      detail: cleanText(rel.summary ?? rel.description, 160),
      partyThreadId: typeof partyId === "string" && partyId.startsWith("thr_") ? partyId : null,
    });
  }

  return Object.freeze({
    threadId,
    threads,
    places,
    situations,
    memoriesById,
    encounters,
    states,
    relations,
    knownThreadName: typeof knownThreadName === "function" ? knownThreadName : null,
  });
}

export function resolveThreadName(threadId, catalog = null) {
  if (!threadId) return "Unknown";
  if (threadId === "Visitor" || threadId === "World") return threadId;
  const fromCatalog = catalog?.threads?.get(threadId) ?? catalog?.knownThreadName?.(threadId) ?? null;
  return fromCatalog ?? shortHandle(threadId);
}

// Describe any Fibre reference handle as a human-friendly chip model.
export function describeRef(ref, catalog = null, { currentThreadId = null } = {}) {
  const raw = String(ref ?? "").trim();
  const kind = refKind(raw);
  const kindLabel = KIND_LABELS[kind] ?? "Ref";
  const short = shortHandle(raw);
  const ownerThread = currentThreadId ?? catalog?.threadId ?? null;

  if (kind === "thr") {
    const name = catalog?.threads?.get(raw) ?? catalog?.knownThreadName?.(raw) ?? null;
    return Object.freeze({
      ref: raw, short, kind, kindLabel,
      label: name ?? short,
      resolved: name !== null,
      detail: name ? `${name} (${raw})` : raw,
      href: `/thread/${encodeURIComponent(raw)}`,
      momentKind: null, momentId: null,
    });
  }

  if (kind === "wpl" || kind === "plce") {
    const found = catalog?.places?.get(raw) ?? null;
    return Object.freeze({
      ref: raw, short, kind, kindLabel,
      label: found?.label ?? `${kindLabel} ${short}`,
      resolved: found !== null,
      detail: [found?.label, found?.detail, raw].filter(Boolean).join(" · "),
      href: kind === "wpl" ? "/world-events" : (ownerThread ? `/thread/${encodeURIComponent(ownerThread)}` : null),
      momentKind: null, momentId: null,
    });
  }

  if (kind === "mem") {
    const found = catalog?.memoriesById?.get(raw) ?? null;
    return Object.freeze({
      ref: raw, short, kind, kindLabel,
      label: found?.label ?? `Memory ${short}`,
      resolved: found !== null,
      detail: [found?.detail, raw].filter(Boolean).join(" · "),
      href: ownerThread ? `/life?thread=${encodeURIComponent(ownerThread)}&view=history&moment=memory:${encodeURIComponent(raw)}` : null,
      momentKind: "memory", momentId: raw,
    });
  }

  if (kind === "sit") {
    const found = catalog?.situations?.get(raw) ?? null;
    return Object.freeze({
      ref: raw, short, kind, kindLabel,
      label: found?.label ?? `Situation ${short}`,
      resolved: found !== null,
      detail: [found?.detail, raw].filter(Boolean).join(" · "),
      href: ownerThread ? `/life?thread=${encodeURIComponent(ownerThread)}&view=history&moment=scene:${encodeURIComponent(raw)}` : null,
      momentKind: "scene", momentId: raw,
    });
  }

  if (kind === "enc") {
    const found = catalog?.encounters?.get(raw) ?? null;
    return Object.freeze({
      ref: raw, short, kind, kindLabel,
      label: found?.label ?? `Encounter ${short}`,
      resolved: found !== null,
      detail: [found?.detail, raw].filter(Boolean).join(" · "),
      href: ownerThread ? `/life?thread=${encodeURIComponent(ownerThread)}&view=history&moment=encounter:${encodeURIComponent(raw)}` : null,
      momentKind: "encounter", momentId: raw,
    });
  }

  if (kind === "sst") {
    const found = catalog?.states?.get(raw) ?? null;
    return Object.freeze({
      ref: raw, short, kind, kindLabel,
      label: found?.label ?? `State ${short}`,
      resolved: found !== null,
      detail: [found?.detail, raw].filter(Boolean).join(" · "),
      href: ownerThread ? `/thread/${encodeURIComponent(ownerThread)}` : null,
      momentKind: null, momentId: null,
    });
  }

  if (kind === "lrel") {
    const found = catalog?.relations?.get(raw) ?? null;
    return Object.freeze({
      ref: raw, short, kind, kindLabel,
      label: found?.label ?? `Relation ${short}`,
      resolved: found !== null,
      detail: [found?.detail, raw].filter(Boolean).join(" · "),
      href: found?.partyThreadId
        ? `/thread/${encodeURIComponent(found.partyThreadId)}`
        : (ownerThread ? `/thread/${encodeURIComponent(ownerThread)}` : null),
      momentKind: null, momentId: null,
    });
  }

  return Object.freeze({
    ref: raw, short, kind, kindLabel,
    label: `${kindLabel} ${short}`,
    resolved: false,
    detail: raw,
    href: null,
    momentKind: null, momentId: null,
  });
}
