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
import { knownPersonName } from "./world-observable-person.mjs";

export const ENTITY_KINDS = Object.freeze(["thread", "human", "work", "figure", "place"]);
export const ENTITY_CHANNELS = Object.freeze(["met", "messaged", "witnessed", "read", "watched", "heard_of", "told_about"]);
// Every channel other than `met` opens only the conversation door (0.2 bond
// ceiling; ADR-0045 §3, dry-run:encounters: 0% vs 45% figures outranking friends).
export const NON_MET_DOORS = Object.freeze(["conversation"]);
// How the doings of someone in a story struck the reader, as a tone of time with them.
export const STRUCK_TONE = Object.freeze({ admire: 1, ordinary: 0.1, dislike: -1 });
// Historical work recognition phrases (distinct from active `yours` pulls; ADR-0045 §4).
export const READ_BEFORE_TEXT = Object.freeze({
  finished: "You have read this through already.",
  set_aside: "You began this once and put it aside.",
});
const WORK_PULL_FAMILIES = Object.freeze(["mastery_itch", "attachment_proximity", "closure"]);

export const figureKey = (who) => String(who ?? "").trim().replace(/\s+/gu, " ").toLowerCase();

// Canonical typed entity ref: thread:<id> | human:<id> | work:<ref> |
// figure:<workRef>:<whoKey> | place:<ref>. Accepts canonical strings or legacy
// descriptor objects ({kind:"thread"|"work"|"story"|"figure"|"place", ...}).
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

// One read-only encounter projection over existing bounded tables (ADR-0045 §2):
// each entry carries { entity, channel, at, depth, tone?, happened? }.
export function encountersOf({ experienceStore, threadId, entity, at }) {
  const target = normalizeEntity(entity);
  if (!experienceStore) return Object.freeze([]);
  if (target.kind === "thread") {
    const contacts = experienceStore.listSocialContacts?.(threadId, target.threadId, { before: at }) ?? [];
    return Object.freeze(contacts.map((contact) => Object.freeze({
      entity: target.ref,
      channel: contact.kind === "message" ? "messaged" : "met",
      at: contact.at,
      depth: contact.turns,
    })));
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
    const seen = experienceStore.storyAppearances?.(threadId, target.workRef, target.who, { before: at }) ?? [];
    return Object.freeze(seen.map((item) => Object.freeze({
      entity: target.ref,
      channel: "read",
      at: item.at,
      depth: 1,
      ...(STRUCK_TONE[item.struck] !== undefined ? { tone: STRUCK_TONE[item.struck] } : {}),
      ...(item.happened ? { happened: item.happened } : {}),
    })));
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
    return Object.freeze({ entity: target.ref, kind: "thread", recognized: knownAs !== null, knownAs });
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
