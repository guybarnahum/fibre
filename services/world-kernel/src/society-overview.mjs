// Role in Fibre: World Kernel read-side projection for Admin Dashboard Phase 2
// (`GET /internal/society/overview`, `readSocietyOverview`).
// Computes bounded, K5-safe stored-fact Cohort Swimlane, Directed N×N Social
// Matrix using the canonical `regardOf` + `socialBodyLoci` evaluators (ADR-0036/0037),
// and Divergence & Craft Radar (G3.1–G3.3) with zero LLM calls and zero schema inspection.
import { openWorldStateDatabase, threadLifeEpoch } from "./world-state-storage.mjs";
import { readWorldEventOverview } from "./world-event-observatory.mjs";
import { openLivedExperienceInspectionStore } from "./lived-experience-store.mjs";
import { regardOf } from "./social-body.mjs";
import { socialBodyLoci } from "./lived-now-regulation.mjs";

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
const MAX_COHORT = 16;
const PER_THREAD_INTERACTION_LIMIT = 64;
const PER_THREAD_KNOWLEDGE_LIMIT = 64;

function parseJson(value) {
  if (typeof value !== "string" || value === "") return null;
  try { return JSON.parse(value); } catch { return null; }
}

function round2(value) {
  return Math.round(value * 100) / 100;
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

function meanPairwiseJaccard(subjectSets) {
  const populated = subjectSets.filter((set) => set.size > 0);
  if (populated.length < 2) return undefined;
  let total = 0;
  let pairs = 0;
  for (let i = 0; i < populated.length; i += 1) {
    for (let j = i + 1; j < populated.length; j += 1) {
      let inter = 0;
      for (const item of populated[i]) {
        if (populated[j].has(item)) inter += 1;
      }
      const union = populated[i].size + populated[j].size - inter;
      if (union > 0) {
        total += inter / union;
        pairs += 1;
      }
    }
  }
  return pairs > 0 ? round2(total / pairs) : undefined;
}

function extractOrientation(stateJson) {
  const urges = stateJson?.genome?.urgeProjection;
  if (!Array.isArray(urges)) return null;
  const sensory = urges.find((item) => item?.family === "sensory_load");
  const social = urges.find((item) => item?.family === "social_contact");
  const parts = [sensory?.orientation, social?.orientation].filter(Boolean);
  return parts.length > 0 ? parts.join(" · ") : null;
}

// Pair arrival/departure world_enacted events into verified stay blocks per Thread.
function pairStayBlocks(worldEvents) {
  const blocksByThread = new Map();
  const markersByThread = new Map();
  const encounters = [];
  const placeByRef = new Map((worldEvents?.places ?? []).map((p) => [p.placeRef, p]));
  const venueStats = new Map((worldEvents?.places ?? []).map((p) => [p.placeRef, {
    placeRef: p.placeRef,
    name: p.name ?? p.placeRef,
    city: p.city ?? null,
    timeZone: p.timeZone ?? null,
    stayCount: 0,
    overlapCount: 0,
    visitors: new Set(),
  }]));

  const arrivalsByThreadPlace = new Map();
  const sorted = [...(worldEvents?.events ?? [])].sort((a, b) =>
    String(a.occurredAt ?? "").localeCompare(String(b.occurredAt ?? "")),
  );

  for (const event of sorted) {
    const place = event.placeRef ? placeByRef.get(event.placeRef) : null;
    const placeName = place?.name ?? event.placeRef ?? "Place";
    if (event.source === "world_enacted" && event.actorThreadId && event.placeRef) {
      const key = `${event.actorThreadId}::${event.placeRef}`;
      if (event.kind === "arrival") {
        arrivalsByThreadPlace.set(key, event);
        continue;
      }
      if (event.kind === "departure" && arrivalsByThreadPlace.has(key)) {
        const arrival = arrivalsByThreadPlace.get(key);
        arrivalsByThreadPlace.delete(key);
        if (event.occurredAt > arrival.occurredAt) {
          const list = blocksByThread.get(event.actorThreadId) ?? [];
          list.push(Object.freeze({
            id: `${arrival.eventRef}->${event.eventRef}`,
            startAt: arrival.occurredAt,
            endAt: event.occurredAt,
            placeRef: event.placeRef,
            placeName,
            bucket: classifyAmbienceBucket(place?.description ?? ""),
            ambience: place?.description ?? null,
            kind: "verified_stay",
          }));
          blocksByThread.set(event.actorThreadId, list);
          const stat = venueStats.get(event.placeRef);
          if (stat) {
            stat.stayCount += 1;
            stat.visitors.add(event.actorThreadId);
          }
          continue;
        }
      }
    }

    const actors = [...new Set([
      ...(Array.isArray(event.actorThreadIds) ? event.actorThreadIds : []),
      ...(typeof event.actorThreadId === "string" ? [event.actorThreadId] : []),
    ])];
    const witnesses = Array.isArray(event.witnesses) ? event.witnesses.map((w) => w.threadId).filter(Boolean) : [];
    const participants = [...new Set([...actors, ...witnesses])];

    if (event.source === "encounter_story" && participants.length >= 2) {
      encounters.push(Object.freeze({
        id: event.eventRef,
        at: event.occurredAt,
        participants: Object.freeze(participants),
        actors: Object.freeze(actors),
        placeRef: event.placeRef ?? null,
        placeName,
        summary: event.summary ?? "Admitted encounter",
        tone: null,
        turns: null,
      }));
      continue;
    }

    for (const tid of participants) {
      const list = markersByThread.get(tid) ?? [];
      list.push(Object.freeze({
        id: `${event.eventRef}_${tid}`,
        at: event.occurredAt,
        kind: event.source === "world_enacted" ? event.kind : "event",
        placeName,
        label: event.summary ?? `${event.kind ?? "event"} · ${placeName}`,
      }));
      markersByThread.set(tid, list);
    }
  }

  return {
    blocksByThread,
    markersByThread,
    encounters,
    venues: [...venueStats.values()]
      .map((v) => Object.freeze({ ...v, visitors: Object.freeze([...v.visitors]) }))
      .sort((a, b) => b.stayCount - a.stayCount),
  };
}

export function readSocietyOverview(storage, { hours = 24, now = new Date().toISOString() } = {}) {
  const windowHours = Number.isInteger(hours) && hours >= 1 && hours <= 168 ? hours : 24;
  const nowMs = Date.parse(now);
  const asOf = Number.isFinite(nowMs) ? new Date(nowMs).toISOString() : new Date().toISOString();
  const asOfMs = Date.parse(asOf);
  const sinceIso = new Date(asOfMs - windowHours * HOUR_MS).toISOString();
  const sevenDaysAgoIso = new Date(asOfMs - 7 * DAY_MS).toISOString();
  const fourteenDaysAgoIso = new Date(asOfMs - 14 * DAY_MS).toISOString();

  const worldEvents = readWorldEventOverview(storage, { hours: windowHours, now: asOf });
  const { blocksByThread, markersByThread, encounters, venues } = pairStayBlocks(worldEvents);
  const placeNameByRef = new Map((worldEvents.places ?? []).map((p) => [p.placeRef, p.name]));

  const database = openWorldStateDatabase(storage);
  const experience = openLivedExperienceInspectionStore(storage);
  try {
    // 1. Select active living cohort (non-retired, not rested; fallback to top non-retired if all rested).
    let cohortRows = database.prepare(`
      SELECT t.thread_id, t.status, t.state_json, f.place_ref, f.established_at
      FROM current_situation_frontier f
      JOIN threads t ON t.thread_id = f.thread_id AND t.status <> 'retired'
      LEFT JOIN thread_life_rest r ON r.thread_id = t.thread_id
      WHERE r.thread_id IS NULL
      ORDER BY f.established_at DESC, t.thread_id ASC
      LIMIT ?
    `).all(MAX_COHORT);

    if (cohortRows.length === 0) {
      cohortRows = database.prepare(`
        SELECT t.thread_id, t.status, t.state_json, f.place_ref, f.established_at
        FROM current_situation_frontier f
        JOIN threads t ON t.thread_id = f.thread_id AND t.status <> 'retired'
        ORDER BY f.established_at DESC, t.thread_id ASC
        LIMIT ?
      `).all(MAX_COHORT);
    }

    const cohortIds = cohortRows.map((row) => row.thread_id);
    const cohortSet = new Set(cohortIds);

    // Prepared indexed statements (all SEARCH USING INDEX / PRIMARY KEY; zero scans).
    const latestLivelihoodStmt = database.prepare(`
      SELECT livelihood_json
      FROM thread_livelihood
      WHERE thread_id = ? AND as_of >= ?
      ORDER BY revision DESC
      LIMIT 1
    `);
    const recentSituationsStmt = database.prepare(`
      SELECT record_json
      FROM current_situation_records
      WHERE thread_id = ? AND established_at >= ?
      ORDER BY established_at DESC
      LIMIT 64
    `);
    const currentInterestsStmt = database.prepare(`
      SELECT interest_id, revision, status, interest_json
      FROM thread_interests
      WHERE thread_id = ?
      ORDER BY interest_id ASC, revision DESC
      LIMIT 48
    `);
    const knowledgeStmt = database.prepare(`
      SELECT subject, learning, source_kind, source_ref, at
      FROM thread_knowledge_events
      WHERE thread_id = ? AND at >= ? AND at <= ?
      ORDER BY at DESC
      LIMIT ?
    `);
    const interactionsStmt = database.prepare(`
      SELECT recipient_thread_id
      FROM social_interaction_records
      WHERE initiator_thread_id = ? AND occurred_at >= ? AND occurred_at <= ?
      ORDER BY occurred_at DESC
      LIMIT ?
    `);

    const cells = {};
    for (const id of cohortIds) cells[id] = {};

    const ensureCell = (fromId, toId) => {
      if (!cells[fromId]) cells[fromId] = {};
      if (!cells[fromId][toId]) {
        cells[fromId][toId] = {
          warmth: null,
          trust: null,
          hurt: null,
          approaches: 0,
          frictionPct: null,
          teaching: 0,
        };
      }
      return cells[fromId][toId];
    };

    const encounterCountByThread = new Map();
    for (const enc of encounters) {
      for (const tid of enc.participants) {
        encounterCountByThread.set(tid, (encounterCountByThread.get(tid) ?? 0) + 1);
      }
    }

    const livelihoodPlaces = new Set();
    const interestSubjectSets = [];
    let totalModernDomains = 0;
    const lanes = [];

    for (const row of cohortRows) {
      const tid = row.thread_id;
      const state = parseJson(row.state_json);
      const name = state?.identity?.name ?? tid;
      const loci = state ? socialBodyLoci(state) : {};

      // Livelihood + 7d real-place visit check
      const liveRow = latestLivelihoodStmt.get(tid, threadLifeEpoch(database, tid) ?? "");
      const livelihoodObj = parseJson(liveRow?.livelihood_json);
      const livelihoodPlaceRef = livelihoodObj?.placeRef ?? null;
      const livelihoodLabel = livelihoodObj?.placeName
        ?? (livelihoodPlaceRef ? placeNameByRef.get(livelihoodPlaceRef) ?? livelihoodPlaceRef : null)
        ?? livelihoodObj?.work
        ?? null;
      if (livelihoodPlaceRef) livelihoodPlaces.add(livelihoodPlaceRef);
      else if (livelihoodLabel) livelihoodPlaces.add(livelihoodLabel);

      let livelihoodVisited7d = null;
      if (livelihoodPlaceRef) {
        const recentSits = recentSituationsStmt.all(tid, sevenDaysAgoIso);
        livelihoodVisited7d = recentSits.some((s) => {
          const rec = parseJson(s.record_json);
          return rec?.location?.placeRef === livelihoodPlaceRef;
        });
      }

      // Current interests (take highest revision per interest_id)
      const latestInterestById = new Map();
      for (const iRow of currentInterestsStmt.all(tid)) {
        if (!latestInterestById.has(iRow.interest_id)) latestInterestById.set(iRow.interest_id, iRow);
      }
      const interestSubjects = new Set();
      for (const iRow of latestInterestById.values()) {
        if (iRow.status !== "current") continue;
        const obj = parseJson(iRow.interest_json);
        const subject = typeof obj?.subject === "string" ? obj.subject.trim().toLowerCase() : "";
        if (subject) interestSubjects.add(subject);
      }
      interestSubjectSets.push(interestSubjects);

      // Knowledge events: modern domains (14d) + directed peer teaching (7d)
      const kRows = knowledgeStmt.all(tid, fourteenDaysAgoIso, asOf, PER_THREAD_KNOWLEDGE_LIMIT);
      const modernDomains = [];
      const seenDomains = new Set();
      for (const k of kRows) {
        const subject = String(k.subject ?? "").trim();
        if (subject && !seenDomains.has(subject.toLowerCase()) && modernDomains.length < 8) {
          seenDomains.add(subject.toLowerCase());
          modernDomains.push(subject);
        }
        if (k.source_kind === "heard" && k.learning === "discovery" && k.at >= sevenDaysAgoIso) {
          const tellerId = String(k.source_ref ?? "").startsWith("thread:")
            ? String(k.source_ref).slice("thread:".length)
            : null;
          if (tellerId && tellerId !== tid && cohortSet.has(tellerId)) {
            ensureCell(tellerId, tid).teaching += 1;
          }
        }
      }
      totalModernDomains += modernDomains.length;

      // Directed approaches within window
      for (const inter of interactionsStmt.all(tid, sinceIso, asOf, PER_THREAD_INTERACTION_LIMIT)) {
        const target = inter.recipient_thread_id;
        if (!cohortSet.has(target) || target === tid) continue;
        ensureCell(tid, target).approaches += 1;
      }

      // Canonical Body regard (ADR-0036/0037) across active cohort peers
      for (const peerId of cohortIds) {
        if (peerId === tid) continue;
        const seen = regardOf({
          experienceStore: experience,
          threadId: tid,
          otherThreadId: peerId,
          at: asOf,
          trustLocus: loci.trust ?? null,
          standingLocus: loci.standing ?? null,
          attachmentLocus: loci.attachment ?? null,
        });
        if (seen.knowing === 0 && seen.warmth === 0 && seen.hurt === 0
          && (cells[tid][peerId]?.approaches ?? 0) === 0
          && (cells[tid][peerId]?.teaching ?? 0) === 0) {
          continue;
        }
        const cell = ensureCell(tid, peerId);
        cell.warmth = round2(seen.warmth);
        cell.trust = round2(seen.trust);
        cell.hurt = round2(seen.hurt);
      }

      lanes.push(Object.freeze({
        threadId: tid,
        name,
        currentPlace: row.place_ref ? (placeNameByRef.get(row.place_ref) ?? row.place_ref) : null,
        lifeStatus: row.status ?? "continuing",
        sensoryPress: null,
        orientation: extractOrientation(state),
        livelihood: livelihoodLabel,
        livelihoodVisited7d,
        lensShare: null,
        namedGround: null,
        reflectionChurn: null,
        modernDomains: Object.freeze(modernDomains),
        mediaCounts: null,
        blocks: Object.freeze(blocksByThread.get(tid) ?? []),
        markers: Object.freeze(markersByThread.get(tid) ?? []),
        encounterCount: encounterCountByThread.get(tid) ?? 0,
      }));
    }

    const truncated = Object.entries(worldEvents?.coverage ?? {})
      .some(([key, value]) => key.endsWith("Truncated") && value === true);

    return Object.freeze({
      contract: "fibre-society-overview-v1",
      mode: "live",
      rehearsal: false,
      label: `Live Staging · last ${windowHours}h`,
      asOf,
      from: sinceIso,
      hours: windowHours,
      truncated,
      lanes: Object.freeze(lanes),
      encounters: Object.freeze(encounters),
      venues: Object.freeze(venues),
      socialMatrix: Object.freeze({ cells }),
      divergence: Object.freeze({
        livelihoodClusters: livelihoodPlaces.size,
        interestJaccard: meanPairwiseJaccard(interestSubjectSets),
        modernDomainsAvg: lanes.length > 0 ? round2(totalModernDomains / lanes.length) : 0,
      }),
    });
  } finally {
    experience.close?.();
    database.close();
  }
}
