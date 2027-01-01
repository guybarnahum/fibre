// Encounters are encounters (ADR-0045, U1): one entity address space, one
// encounter shape over existing bounded stores, and one recognition projection
// across Threads, works, story figures, and places.
//
// U1 is strictly behavior-preserving: existing tables remain authoritative,
// reads keep their existing LIMIT bounds (G5.3), ADR-0029 name epistemology
// holds untouched, and interpersonal safety/wariness remains scoped to direct
// agent interaction (thread:, human:). U2 plugs subjective figure links,
// hearsay (told_about), close-to-home damping, and place familiarity into this
// same boundary without duplicating per-channel code.
import { DAY_MS, fade } from "#core/src/body-level.mjs";
import { knownPersonName } from "./world-observable-person.mjs";
import { TONES } from "#core/src/happening.mjs";

export const ENTITY_KINDS = Object.freeze(["thread", "human", "world_person", "work", "figure", "place"]);
export const ENTITY_CHANNELS = Object.freeze(["met", "messaged", "witnessed", "read", "watched", "heard_of", "told_about"]);
const WORLD_PERSON_ENTITY_RX = /^world_person:[A-Za-z0-9][A-Za-z0-9._:-]{0,200}$/u;
export const isWorldPersonEntity = (ref) => typeof ref === "string" && WORLD_PERSON_ENTITY_RX.test(ref);
// Every channel other than `met` opens only the conversation door (0.2 bond
// ceiling; ADR-0045 §3, dry-run:encounters: 0% vs 45% figures outranking friends).
export const NON_MET_DOORS = Object.freeze(["conversation"]);
// Subjective links not borne out fade with a 30-day half-life (ADR-0045 §5, U0).
export const LINK_HALF_LIFE_DAYS = 30;
// Hearsay adds half-depth knowing and faint tone, unweighted by teller trust (U0).
export const HEARSAY_DEPTH = 0.5;
// How the doings of someone in a story struck the reader, as a tone of time
// with them (core/src/happening.mjs).
const STRUCK = TONES.struck;
// Historical work recognition phrases (distinct from active `yours` pulls; ADR-0045 §4).
export const READ_BEFORE_TEXT = Object.freeze({
  finished: "You have read this through already.",
  set_aside: "You began this once and put it aside.",
});
const WORK_PULL_FAMILIES = Object.freeze(["mastery_itch", "attachment_proximity", "closure"]);

export const figureKey = (who) => String(who ?? "").trim().replace(/\s+/gu, " ").toLowerCase();
export const figureLinkStrength = (confirmedAt, at) => {
  return Math.round(fade(1, Date.parse(at) - Date.parse(confirmedAt), LINK_HALF_LIFE_DAYS * DAY_MS) * 1e6) / 1e6;
};

// Canonical typed entity ref: thread:<id> | human:<id> | world_person:<id> |
// work:<ref> | figure:<workRef>:<whoKey> | place:<ref>. Accepts canonical
// strings or legacy descriptor objects.
export function normalizeEntity(input) {
  if (typeof input === "string") {
    const trimmed = input.trim();
    if (trimmed.startsWith("thread:")) {
      const threadId = trimmed.slice(7);
      return Object.freeze({ kind: "thread", ref: trimmed, threadId });
    }
    if (trimmed.startsWith("human:")) {
      const humanId = trimmed.slice(6);
      return Object.freeze({ kind: "human", ref: trimmed, humanId });
    }
    if (trimmed.startsWith("world_person:")) {
      const personId = trimmed.slice(13);
      return Object.freeze({ kind: "world_person", ref: trimmed, personId });
    }
    if (trimmed.startsWith("work:")) {
      const workRef = trimmed.slice(5);
      return Object.freeze({ kind: "work", ref: trimmed, workRef });
    }
    if (trimmed.startsWith("figure:")) {
      const rest = trimmed.slice(7);
      const split = rest.lastIndexOf(":");
      if (split > 0) {
        const workRef = rest.slice(0, split);
        const who = rest.slice(split + 1);
        return Object.freeze({ kind: "figure", ref: `figure:${workRef}:${figureKey(who)}`, workRef, who, whoKey: figureKey(who) });
      }
      return Object.freeze({ kind: "figure", ref: `figure:${figureKey(rest)}`, workRef: null, who: rest, whoKey: figureKey(rest) });
    }
    if (trimmed.startsWith("place:")) {
      const placeRef = trimmed.slice(6);
      return Object.freeze({ kind: "place", ref: trimmed, placeRef });
    }
    throw new TypeError(`unknown entity ref: ${input}`);
  }
  if (input && typeof input === "object") {
    if (input.kind === "thread") {
      return Object.freeze({ kind: "thread", ref: `thread:${input.threadId}`, threadId: input.threadId });
    }
    if (input.kind === "human") {
      return Object.freeze({ kind: "human", ref: `human:${input.humanId}`, humanId: input.humanId });
    }
    if (input.kind === "world_person") {
      return Object.freeze({ kind: "world_person", ref: `world_person:${input.personId}`, personId: input.personId });
    }
    if (input.kind === "work") {
      return Object.freeze({ kind: "work", ref: `work:${input.workRef}`, workRef: input.workRef });
    }
    if (input.kind === "story" || input.kind === "figure") {
      const key = figureKey(input.whoKey ?? input.who);
      const ref = input.workRef ? `figure:${input.workRef}:${key}` : `figure:${key}`;
      return Object.freeze({ kind: "figure", ref, workRef: input.workRef ?? null, who: input.who ?? key, whoKey: key });
    }
    if (input.kind === "place") {
      return Object.freeze({ kind: "place", ref: `place:${input.placeRef}`, placeRef: input.placeRef });
    }
  }
  throw new TypeError("entity must be a canonical entity ref or descriptor");
}

export function entityRefOf(input) {
  return normalizeEntity(input).ref;
}

// Doors open for an entity by channel (ADR-0045 §3): only direct meetings open
// interpersonal doors beyond conversation.
export function doorsForEntity({ experienceStore, threadId, entity, at }) {
  const target = normalizeEntity(entity);
  if (target.kind === "thread") {
    return Object.freeze(experienceStore?.listOpenDoors?.(threadId, target.threadId, { before: at }) ?? []);
  }
  return NON_MET_DOORS;
}

function mapStoryAppearances(entityRef, rows, weight = 1) {
  return rows.map((item) => Object.freeze({
    entity: entityRef,
    channel: "read",
    at: item.at,
    depth: 1,
    ...(weight < 1 ? { weight: Math.round(weight * 1e6) / 1e6 } : {}),
    ...(STRUCK[item.struck] !== undefined ? { tone: (Math.round(STRUCK[item.struck] * weight * 1e6) / 1e6) || 0 } : {}),
    ...(item.happened ? { happened: item.happened } : {}),
  }));
}

function mapHeard(entityRef, rows) {
  return rows.map((item) => Object.freeze({
    entity: entityRef,
    channel: "told_about",
    at: item.at,
    depth: HEARSAY_DEPTH,
    tone: item.tone,
    ...(item.happened && item.happened !== "nothing_much" ? { happened: item.happened } : {}),
    tellerThreadId: item.tellerThreadId,
    ...(item.disclosureRef ? { disclosureRef: item.disclosureRef } : {}),
  }));
}

// One read-only encounter projection over existing bounded tables (ADR-0045 §2):
// each entry carries { entity, channel, at, depth, tone?, happened? }.
export function encountersOf({ experienceStore, livedNowStore = null, threadId, entity, at }) {
  const target = normalizeEntity(entity);
  if (target.kind === "place") {
    if (!livedNowStore) return Object.freeze([]);
    const visits = (livedNowStore.listRecentSituations?.(threadId, { limit: 32 }) ?? [])
      .filter((situation) => situation?.location?.placeRef === target.placeRef
        && (!at || Date.parse(situation.establishedAt) < Date.parse(at)))
      .sort((a, b) => Date.parse(a.establishedAt) - Date.parse(b.establishedAt));
    return Object.freeze(visits.map((situation) => Object.freeze({
      entity: target.ref,
      channel: "witnessed",
      at: situation.establishedAt,
      depth: 1,
    })));
  }
  if (!experienceStore) return Object.freeze([]);
  if (target.kind === "thread") {
    const readContacts = experienceStore.listSharedContact ?? experienceStore.listSocialContacts;
    const contacts = readContacts?.call(experienceStore, threadId, target.threadId, { before: at }) ?? [];
    const direct = contacts.map((contact) => Object.freeze({
      entity: target.ref,
      channel: contact.kind === "message" ? "messaged" : "met",
      at: contact.at,
      depth: contact.turns,
    }));
    const heard = at ? mapHeard(target.ref, experienceStore.heardEncounters?.(threadId, { entity: target.ref, until: at, limit: 24 }) ?? []) : [];
    return Object.freeze([...direct, ...heard].sort((a, b) => Date.parse(a.at) - Date.parse(b.at)));
  }
  if (target.kind === "human") {
    const visits = experienceStore.listHumanEncounters?.(threadId, target.humanId, { before: at ?? null, limit: 24 }) ?? [];
    const direct = visits.map((visit) => Object.freeze({
      entity: target.ref,
      channel: "met",
      at: visit.occurredAt,
      depth: 1,
      encounterRef: visit.encounterRef,
      ...(visit.experienceRef ? { experienceRef: visit.experienceRef } : {}),
    }));
    const heard = at ? mapHeard(target.ref, experienceStore.heardEncounters?.(threadId, { entity: target.ref, until: at, limit: 16 }) ?? []) : [];
    return Object.freeze([...direct, ...heard].sort((a, b) => Date.parse(a.at) - Date.parse(b.at)));
  }
  if (target.kind === "world_person") {
    const childhood = [];
    const history = at
      ? experienceStore.getWorldPersonChildhoodHistory?.(threadId, target.ref) ?? null
      : null;
    if (history !== null) {
      const atMs = Date.parse(at);
      const weekMs = 7 * DAY_MS;
      const capMs = 104 * weekMs;
      for (const stay of history.stays ?? []) {
        const startMs = Date.parse(stay.from);
        const endMs = Math.min(Date.parse(stay.to), atMs);
        if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) continue;
        const windowStart = Math.max(startMs, endMs - capMs);
        for (let t = windowStart; t < endMs; t += weekMs) {
          childhood.push(Object.freeze({
            entity: target.ref,
            channel: "met",
            at: new Date(t).toISOString(),
            depth: 3,
          }));
        }
      }
      for (const moment of history.met ?? []) {
        const metMs = Date.parse(moment.at);
        if (!Number.isFinite(metMs) || metMs >= atMs) continue;
        childhood.push(Object.freeze({
          entity: target.ref,
          channel: "met",
          at: moment.at,
          depth: moment.turns,
        }));
      }
      for (const feeling of history.felt ?? []) {
        const feltMs = Date.parse(feeling.at);
        const tone = STRUCK[feeling.struck];
        if (!Number.isFinite(feltMs) || feltMs >= atMs || tone === undefined) continue;
        childhood.push(Object.freeze({
          entity: target.ref,
          channel: "met",
          at: feeling.at,
          depth: 1,
          tone,
        }));
      }
    }
    const adultTones = at
      ? (experienceStore.listWorldPersonTones?.(threadId, target.ref, { before: at, limit: 48 }) ?? []).map((row) => Object.freeze({
        entity: target.ref,
        channel: "met",
        at: row.at,
        depth: 1,
        tone: row.tone,
        source: row.sourceRef,
      }))
      : [];
    const regardRows = at
      ? experienceStore.listPerceivedRegard?.(threadId, target.ref, { before: at, limit: 48 }) ?? []
      : [];
    const direct = regardRows.map((row) => Object.freeze({
      entity: target.ref,
      channel: "met",
      at: row.asOf,
      depth: 1,
      source: row.sourceRef,
    }));
    const stories = at
      ? experienceStore.listRecentOccurrenceStories?.(threadId, { until: at, limit: 48, noticedOnly: true }) ?? []
      : [];
    const seen = [];
    for (const story of stories) {
      const hasPerson = (story?.story?.beats ?? []).some((beat) =>
        Array.isArray(beat?.featuring) && beat.featuring.includes(target.ref));
      if (!hasPerson) continue;
      seen.push(Object.freeze({
        entity: target.ref,
        channel: "witnessed",
        at: story.occurredAt,
        depth: 1,
        encounterRef: story.encounterId,
      }));
    }
    const heard = at ? mapHeard(target.ref, experienceStore.heardEncounters?.(threadId, { entity: target.ref, until: at, limit: 16 }) ?? []) : [];
    return Object.freeze([...childhood, ...adultTones, ...direct, ...seen, ...heard].sort((a, b) => Date.parse(a.at) - Date.parse(b.at)));
  }
  if (target.kind === "work") {
    const sittings = experienceStore.readingContacts?.(threadId, target.workRef, { before: at }) ?? [];
    return Object.freeze(sittings.map((sitting) => Object.freeze({
      entity: target.ref,
      channel: "read",
      at: sitting.at,
      depth: sitting.passages,
    })));
  }
  if (target.kind === "figure" && target.workRef !== null) {
    const seen = mapStoryAppearances(target.ref,
      experienceStore.storyAppearances?.(threadId, target.workRef, target.who, { before: at }) ?? []);
    const linked = [];
    // Follow Thread-authored subjective links outward (alias -> canonical target)
    // and inward (aliases -> this canonical target), weighted by 30-day fade.
    const seenKeys = new Set([`${target.workRef}\u0000${target.whoKey}`]);
    for (const link of experienceStore.figureLinksFrom?.(threadId, target.workRef, target.who, { before: at }) ?? []) {
      const strength = figureLinkStrength(link.confirmedAt, at);
      if (strength < 0.02) continue;
      let resolved;
      try { resolved = normalizeEntity(link.targetEntity); } catch { continue; }
      if (resolved.kind === "figure" && resolved.workRef !== null) {
        const key = `${resolved.workRef}\u0000${resolved.whoKey}`;
        if (!seenKeys.has(key)) {
          seenKeys.add(key);
          linked.push(...mapStoryAppearances(target.ref,
            experienceStore.storyAppearances?.(threadId, resolved.workRef, resolved.who, { before: at }) ?? [], strength));
        }
      }
      if (at) {
        for (const item of experienceStore.heardEncounters?.(threadId, { entity: link.targetEntity, until: at, limit: 16 }) ?? []) {
          linked.push(...mapHeard(target.ref, [{ ...item, tone: (Math.round(item.tone * strength * 1e6) / 1e6) || 0 }]));
        }
      }
    }
    for (const link of experienceStore.figureLinksTo?.(threadId, target.ref, { before: at }) ?? []) {
      const strength = figureLinkStrength(link.confirmedAt, at);
      if (strength < 0.02) continue;
      const key = `${link.aliasWorkRef}\u0000${link.aliasWhoKey}`;
      if (seenKeys.has(key)) continue;
      seenKeys.add(key);
      linked.push(...mapStoryAppearances(target.ref,
        experienceStore.storyAppearances?.(threadId, link.aliasWorkRef, link.aliasWhoKey, { before: at }) ?? [], strength));
    }
    const heard = at ? mapHeard(target.ref, experienceStore.heardEncounters?.(threadId, { entity: target.ref, until: at, limit: 16 }) ?? []) : [];
    return Object.freeze([...seen, ...linked, ...heard].sort((a, b) => Date.parse(a.at) - Date.parse(b.at)));
  }
  return Object.freeze([]);
}

function workDriveFelt(frame, workRef, families = WORK_PULL_FAMILIES) {
  return (frame?.drives ?? []).some((item) => item.targetRef === `work:${workRef}`
    && families.includes(item.family) && item.felt !== false && item.pressure > 0 && !item.attained);
}

// One recognition projection across Threads, works, figures, and places
// (ADR-0045 §4), preserving ADR-0029 name epistemology and active-vs-historical
// work state separation.
export function recognitionOf({
  threadId,
  entity,
  at,
  worldReader = null,
  situatedLifeStore = null,
  experienceStore = null,
  livedNowStore = null,
  memoryStore = null,
  frame = null,
  reading = undefined,
}) {
  const target = normalizeEntity(entity);
  if (target.kind === "thread") {
    const name = worldReader?.getThread?.(target.threadId, { required: false })?.identity?.name ?? null;
    const knownAs = worldReader ? knownPersonName({
      observerThreadId: threadId,
      threadId: target.threadId,
      at,
      name,
      situatedLifeStore,
      experienceStore,
    }) : null;
    // ADR-0029: hearsay never grants visual face-to-name recognition (`knownAs`).
    const heardOf = at ? (experienceStore?.heardEncounters?.(threadId, { entity: target.ref, until: at, limit: 1 })?.length ?? 0) > 0 : false;
    return Object.freeze({ entity: target.ref, kind: "thread", recognized: knownAs !== null, knownAs, ...(heardOf ? { heardOf: true } : {}) });
  }
  if (target.kind === "human") {
    // N7.10: World routing identity (`person_<id>`) never equals
    // autobiographical recognition. A returning human is recognized only when
    // the Thread's own consolidation retained an accessible memory citing one
    // of their shared encounter or experience refs.
    const encounters = encountersOf({ experienceStore, threadId, entity: target, at });
    const sharedRefs = new Set();
    for (const item of encounters) {
      if (item.encounterRef) sharedRefs.add(item.encounterRef);
      if (item.experienceRef) sharedRefs.add(item.experienceRef);
    }
    const retainedMemoryIds = sharedRefs.size === 0 || !memoryStore
      ? []
      : (memoryStore.listCurrentMemories?.(threadId, { inMind: "deliberate" }) ?? [])
        .filter((memory) => memory.accessibility !== "inaccessible"
          && memory.retentionState !== "unavailable"
          && (memory.eventRefs ?? []).some((ref) => sharedRefs.has(ref)))
        .map((memory) => memory.memoryId);
    return Object.freeze({
      entity: target.ref,
      kind: "human",
      recognized: retainedMemoryIds.length > 0,
      encounterCount: encounters.length,
      retainedMemoryIds: Object.freeze(retainedMemoryIds),
    });
  }
  if (target.kind === "work") {
    const held = reading !== undefined ? reading : (experienceStore?.getThreadReading?.(threadId, target.workRef) ?? null);
    const status = held?.status ?? null;
    const readBefore = READ_BEFORE_TEXT[status] ?? null;
    let yours = null;
    if (frame !== null && status !== null) {
      if (status === "reading" && workDriveFelt(frame, target.workRef)) {
        yours = "reading";
      } else if (status === "set_aside" && workDriveFelt(frame, target.workRef, ["closure"])) {
        yours = "You put this aside, but something in it still puzzles you.";
      } else if (status === "finished" && workDriveFelt(frame, target.workRef, ["attachment_proximity"])) {
        yours = "You finished this a while ago, and it has been coming back to you.";
      }
    }
    return Object.freeze({ entity: target.ref, kind: "work", recognized: status !== null, status, readBefore, yours });
  }
  if (target.kind === "figure") {
    const encounters = encountersOf({ experienceStore, threadId, entity: target, at });
    return Object.freeze({ entity: target.ref, kind: "figure", recognized: encounters.length > 0, count: encounters.length });
  }
  if (target.kind === "place") {
    const place = livedNowStore?.getWorldPlace?.(threadId, target.placeRef, { required: false }) ?? null;
    const name = place?.physicalVenue?.displayName ?? place?.displayName ?? null;
    return Object.freeze({ entity: target.ref, kind: "place", recognized: place !== null, name });
  }
  return Object.freeze({ entity: target.ref, kind: target.kind, recognized: false });
}
