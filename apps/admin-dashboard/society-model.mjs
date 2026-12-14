// Pure data model for the God's-View Society Observatory (/society):
// Cohort Swimlane, Directed Social Matrix, and G3 Divergence & Craft Radar.
// Works over BOTH live bounded /api/world-events + /api/threads/population
// AND local society-overview / world:fast-forward JSON bundles.
import { worldVenueCoPresence } from "./world-events-records.js";

const HOUR_MS = 3_600_000;

function validMs(value) {
  const ms = Date.parse(value ?? "");
  return Number.isFinite(ms) ? ms : null;
}

function classifyAmbienceBucket(text = "") {
  const lower = String(text ?? "").toLowerCase();
  if (lower.includes("home") || lower.includes("private")) return "home";
  if (lower.includes("transit")) return "transit";
  if (lower.includes("crowd") || lower.includes("busy") || lower.includes("lively") || lower.includes("loud")) return "busy";
  if (lower.includes("some") || lower.includes("moderate")) return "moderate";
  if (lower.includes("quiet") || lower.includes("calm") || lower.includes("empty")) return "quiet";
  return "public";
}

function nameFromPopulationRecord(record) {
  return record?.displayName
    ?? record?.name
    ?? record?.identity?.displayName
    ?? record?.world?.thread?.identity?.name
    ?? record?.threadId
    ?? "Thread";
}

// Build a truthful, bounded live Cohort Swimlane from existing /api/world-events
// and /api/threads/population responses (zero extra World Kernel reads).
export function societyFromWorldOverview({ worldEvents = null, population = null, hours = 24 } = {}) {
  const asOfMs = validMs(worldEvents?.asOf) ?? Date.now();
  const windowHours = Number(worldEvents?.hours ?? hours) || 24;
  const fromMs = asOfMs - windowHours * HOUR_MS;
  const placeByRef = new Map((worldEvents?.places ?? []).map((place) => [place.placeRef, place]));
  const threadMeta = new Map();

  for (const item of population?.threads ?? []) {
    if (typeof item?.threadId !== "string") continue;
    threadMeta.set(item.threadId, {
      threadId: item.threadId,
      name: nameFromPopulationRecord(item),
      currentPlace: item.currentLocation?.displayName ?? item.currentPlace ?? null,
      lifeStatus: item.lifeContinuity?.status ?? item.lifeStatus ?? null,
      sensoryPress: null,
      orientation: null,
      livelihood: null,
      blocks: [],
      markers: [],
      encounterCount: 0,
    });
  }

  const ensureLane = (threadId) => {
    if (!threadMeta.has(threadId)) {
      threadMeta.set(threadId, {
        threadId,
        name: threadId,
        currentPlace: null,
        lifeStatus: null,
        sensoryPress: null,
        orientation: null,
        livelihood: null,
        blocks: [],
        markers: [],
        encounterCount: 0,
      });
    }
    return threadMeta.get(threadId);
  };

  // 1. Paired venue stays from worldVenueCoPresence (never guesses open intervals).
  const venueStats = new Map();
  for (const place of worldEvents?.places ?? []) {
    const presence = worldVenueCoPresence(worldEvents, place.placeRef);
    venueStats.set(place.placeRef, {
      placeRef: place.placeRef,
      name: place.name ?? place.placeRef,
      city: place.city ?? null,
      timeZone: place.timeZone ?? null,
      stayCount: presence.stays.length,
      overlapCount: presence.overlaps.length,
      visitors: [...new Set(presence.stays.map((stay) => stay.threadId))],
    });
    for (const stay of presence.stays) {
      const startMs = validMs(stay.enteredAt);
      const endMs = validMs(stay.leftAt);
      if (startMs === null || endMs === null || endMs <= startMs) continue;
      const lane = ensureLane(stay.threadId);
      lane.blocks.push(Object.freeze({
        id: `${stay.arrivalRef}->${stay.departureRef}`,
        startAt: stay.enteredAt,
        endAt: stay.leftAt,
        startMs,
        endMs,
        placeRef: place.placeRef,
        placeName: place.name ?? place.placeRef,
        bucket: classifyAmbienceBucket(place.ambience ?? place.description ?? ""),
        ambience: place.ambience ?? null,
        kind: "verified_stay",
      }));
    }
  }

  // 2. Multi-actor encounters & single-point events from worldEvents.events.
  const encounters = [];
  const events = Array.isArray(worldEvents?.events) ? worldEvents.events : [];
  for (const event of events) {
    const atMs = validMs(event?.occurredAt);
    if (atMs === null) continue;
    const place = event.placeRef ? placeByRef.get(event.placeRef) : null;
    const placeName = place?.name ?? event.placeName ?? event.placeRef ?? "Unmapped place";
    const actors = [...new Set([
      ...(Array.isArray(event.actorThreadIds) ? event.actorThreadIds : []),
      ...(typeof event.actorThreadId === "string" ? [event.actorThreadId] : []),
    ])];
    const witnesses = Array.isArray(event.witnesses) ? event.witnesses.map((w) => w.threadId).filter(Boolean) : [];
    const participants = [...new Set([...actors, ...witnesses])];

    if (event.source === "encounter_story" && participants.length >= 2) {
      for (const id of participants) ensureLane(id).encounterCount += 1;
      encounters.push(Object.freeze({
        id: event.eventRef ?? event.encounterId ?? `enc_${atMs}`,
        at: event.occurredAt,
        atMs,
        participants: Object.freeze(participants),
        actors: Object.freeze(actors),
        placeRef: event.placeRef ?? null,
        placeName,
        summary: event.summary ?? event.title ?? "Admitted encounter",
        tone: typeof event.tone === "string" ? event.tone : (event.friction === true ? "friction" : null),
        turns: event.turns ?? null,
        raw: event,
      }));
      continue;
    }

    // Record individual witnessed happenings or unpaired arrivals as punctual markers.
    for (const id of participants) {
      const lane = ensureLane(id);
      if (event.source === "world_enacted" && ["arrival", "departure"].includes(event.kind)) {
        const covered = lane.blocks.some((b) => atMs >= b.startMs && atMs <= b.endMs);
        if (covered) continue;
      }
      lane.markers.push(Object.freeze({
        id: event.eventRef ?? `evt_${id}_${atMs}`,
        at: event.occurredAt,
        atMs,
        kind: event.source === "world_enacted" ? event.kind : "event",
        placeName,
        label: event.summary ?? `${event.kind ?? "event"} · ${placeName}`,
        copingAction: null,
        raw: event,
      }));
    }
  }

  const lanes = [...threadMeta.values()].map((lane) => Object.freeze({
    ...lane,
    blocks: Object.freeze(lane.blocks.sort((a, b) => a.startMs - b.startMs)),
    markers: Object.freeze(lane.markers.sort((a, b) => a.atMs - b.atMs)),
  }));

  const truncated = Object.entries(worldEvents?.coverage ?? {})
    .some(([key, value]) => key.endsWith("Truncated") && value === true);

  return Object.freeze({
    mode: "live",
    label: `Live Staging · last ${windowHours}h`,
    asOf: new Date(asOfMs).toISOString(),
    fromMs,
    toMs: asOfMs,
    hours: windowHours,
    truncated,
    lanes: Object.freeze(sortLanes(lanes, "encounters")),
    encounters: Object.freeze(encounters.sort((a, b) => a.atMs - b.atMs)),
    venues: Object.freeze([...venueStats.values()].sort((a, b) => b.stayCount - a.stayCount)),
    socialMatrix: null,
    divergence: null,
  });
}

// Normalize an uploaded society-overview or world:fast-forward bundle JSON.
export function normalizeSocietyBundle(raw) {
  if (!raw || typeof raw !== "object") throw new TypeError("Society bundle must be a JSON object");
  const rawLanes = Array.isArray(raw.lanes) ? raw.lanes : Array.isArray(raw.threads) ? raw.threads : [];
  if (rawLanes.length === 0 && !raw.socialMatrix && !raw.divergence) {
    throw new TypeError("Bundle must contain lanes/threads, socialMatrix, or divergence");
  }
  const asOfMs = validMs(raw.asOf ?? raw.to) ?? Date.now();
  const hours = Number(raw.hours ?? 24) || 24;
  const fromMs = validMs(raw.from) ?? (asOfMs - hours * HOUR_MS);

  const lanes = rawLanes.map((entry) => {
    const blocks = (Array.isArray(entry.blocks) ? entry.blocks : []).map((block, index) => {
      const startMs = validMs(block.startAt ?? block.from) ?? fromMs;
      const endMs = validMs(block.endAt ?? block.to) ?? Math.min(asOfMs, startMs + HOUR_MS);
      return Object.freeze({
        id: String(block.id ?? `${entry.threadId ?? entry.name}_b_${index}`),
        startAt: new Date(startMs).toISOString(),
        endAt: new Date(endMs).toISOString(),
        startMs,
        endMs,
        placeRef: block.placeRef ?? null,
        placeName: String(block.placeName ?? block.place ?? "Place"),
        bucket: block.bucket ?? classifyAmbienceBucket(`${block.placeName ?? ""} ${block.ambience ?? ""}`),
        ambience: block.ambience ?? null,
        kind: block.kind ?? "situation",
        bodyBefore: block.bodyBefore ?? null,
      });
    }).sort((a, b) => a.startMs - b.startMs);

    const markers = (Array.isArray(entry.markers) ? entry.markers : []).map((marker, index) => {
      const atMs = validMs(marker.at) ?? fromMs;
      return Object.freeze({
        id: String(marker.id ?? `${entry.threadId ?? entry.name}_m_${index}`),
        at: new Date(atMs).toISOString(),
        atMs,
        kind: marker.kind ?? "event",
        placeName: marker.placeName ?? "",
        label: String(marker.label ?? marker.summary ?? marker.kind ?? "Event"),
        copingAction: marker.copingAction ?? null,
        raw: marker,
      });
    }).sort((a, b) => a.atMs - b.atMs);

    return Object.freeze({
      threadId: String(entry.threadId ?? entry.id ?? entry.name ?? "thr_unknown"),
      name: String(entry.name ?? entry.displayName ?? entry.threadId ?? "Thread"),
      currentPlace: entry.currentPlace ?? blocks.at(-1)?.placeName ?? null,
      lifeStatus: entry.lifeStatus ?? "continuing",
      sensoryPress: typeof entry.sensoryPress === "number" ? entry.sensoryPress : null,
      orientation: entry.orientation ?? null,
      livelihood: entry.livelihood ?? null,
      livelihoodVisited7d: entry.livelihoodVisited7d ?? null,
      lensShare: typeof entry.lensShare === "number" ? entry.lensShare : null,
      namedGround: entry.namedGround ?? null,
      reflectionChurn: typeof entry.reflectionChurn === "number" ? entry.reflectionChurn : null,
      modernDomains: Array.isArray(entry.modernDomains) ? entry.modernDomains : [],
      mediaCounts: entry.mediaCounts ?? null,
      blocks: Object.freeze(blocks),
      markers: Object.freeze(markers),
      encounterCount: Number(entry.encounterCount ?? 0),
    });
  });

  const encounters = (Array.isArray(raw.encounters) ? raw.encounters : []).map((enc, index) => {
    const atMs = validMs(enc.at ?? enc.occurredAt) ?? fromMs;
    return Object.freeze({
      id: String(enc.id ?? enc.encounterId ?? `enc_${index}`),
      at: new Date(atMs).toISOString(),
      atMs,
      participants: Object.freeze(Array.isArray(enc.participants) ? enc.participants : []),
      actors: Object.freeze(Array.isArray(enc.actors) ? enc.actors : enc.participants ?? []),
      placeRef: enc.placeRef ?? null,
      placeName: String(enc.placeName ?? enc.place ?? "Place"),
      summary: String(enc.summary ?? "Encounter"),
      tone: typeof enc.tone === "string" ? enc.tone : (enc.friction === true ? "friction" : null),
      frictionTurns: typeof enc.frictionTurns === "number" ? enc.frictionTurns : null,
      scoredTurns: typeof enc.scoredTurns === "number" ? enc.scoredTurns : null,
      turns: enc.turns ?? null,
      raw: enc,
    });
  }).sort((a, b) => a.atMs - b.atMs);

  return Object.freeze({
    mode: raw.mode === "live" ? "live" : raw.rehearsal ? "rehearsal" : "bundle",
    label: raw.label ?? (raw.mode === "live" ? `Live Staging · last ${hours}h` : raw.rehearsal ? `Rehearsal · ${raw.runId ?? "loaded"}` : "Loaded society bundle"),
    asOf: new Date(asOfMs).toISOString(),
    fromMs,
    toMs: asOfMs,
    hours,
    truncated: Boolean(raw.truncated),
    lanes: Object.freeze(sortLanes(lanes, lanes.some((l) => l.sensoryPress !== null) ? "sensory" : "name")),
    encounters: Object.freeze(encounters),
    venues: Object.freeze(Array.isArray(raw.venues) ? raw.venues : []),
    socialMatrix: raw.socialMatrix ?? null,
    divergence: raw.divergence ?? null,
  });
}

export function sortLanes(lanes, by = "name") {
  const list = [...lanes];
  if (by === "sensory") {
    return list.sort((a, b) => (b.sensoryPress ?? -1) - (a.sensoryPress ?? -1) || a.name.localeCompare(b.name));
  }
  if (by === "orientation") {
    return list.sort((a, b) => String(a.orientation ?? "z").localeCompare(String(b.orientation ?? "z")) || a.name.localeCompare(b.name));
  }
  if (by === "encounters") {
    return list.sort((a, b) => (b.encounterCount + b.blocks.length) - (a.encounterCount + a.blocks.length) || a.name.localeCompare(b.name));
  }
  return list.sort((a, b) => a.name.localeCompare(b.name));
}

// Pairwise asymmetry summary for the N x N Directed Social Matrix.
export function pairAsymmetry(matrix, fromId, toId, metric = "warmth") {
  const forward = matrix?.cells?.[fromId]?.[toId] ?? null;
  const reverse = matrix?.cells?.[toId]?.[fromId] ?? null;
  const a = typeof forward?.[metric] === "number" ? forward[metric] : null;
  const b = typeof reverse?.[metric] === "number" ? reverse[metric] : null;
  let ratio = null;
  if (a !== null && b !== null) {
    const hi = Math.max(Math.abs(a), Math.abs(b));
    const lo = Math.min(Math.abs(a), Math.abs(b));
    ratio = lo > 0.01 ? Math.round((hi / lo) * 10) / 10 : (hi > 0.05 ? Infinity : 1);
  }
  return Object.freeze({
    fromId,
    toId,
    metric,
    forwardValue: a,
    reverseValue: b,
    difference: a !== null && b !== null ? Math.round((a - b) * 100) / 100 : null,
    ratio,
    forward,
    reverse,
  });
}
