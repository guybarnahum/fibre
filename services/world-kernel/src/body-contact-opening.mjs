// Role in Fibre: Body-led opening for apart contact decisions.
// Reads the regulation frame World already computes at lived boundaries (zero
// new LLM calls) and opens a bounded contact decision when a Thread feels a
// pressing social_contact liked pull toward a routable Thread who is not
// co-present. The decision itself remains the Thread's own via contact.decision.
import { civilMoment, instantOfLocal, isTimeZone } from "#core/src/civil-time.mjs";
import { bodyTowardPeople, createBodyReadCache } from "./lived-now-regulation.mjs";
import { hereRefOf } from "./place-presence.mjs";

const SEEN_DAYS = 7;
const CANDIDATE_LIMIT = 12;
const PEOPLE_PER_FRAME = 4;
const TWO_HOURS_MS = 2 * 3_600_000;
const MAX_BODY_OPENINGS_PER_THREAD_DAY = 2;
const MAX_BODY_OPENINGS_PER_PAIR_DAY = 1;

const CONTACTABLE_RELATION_KINDS = new Set([
  "biological_parent",
  "adoptive_parent",
  "social_parent",
  "child",
  "sibling",
  "sponsor",
  "social_contact",
]);

function simulatedDayWindow(at, timeZone) {
  if (typeof timeZone === "string" && isTimeZone(timeZone)) {
    const date = civilMoment(at, timeZone).date;
    const start = instantOfLocal(`${date}T00:00`, timeZone);
    if (start !== null) return { dayKey: date, dayStartIso: start };
  }
  const date = String(at).slice(0, 10);
  return { dayKey: date, dayStartIso: `${date}T00:00:00.000Z` };
}

function coPresentThreadIds({ livedNowStore, situation, at }) {
  if (situation?.location?.kind !== "place") return new Set();
  const hereRef = hereRefOf(livedNowStore, situation.threadId, situation.location.placeRef);
  if (hereRef === null || typeof livedNowStore.listCurrentVenueSituations !== "function") return new Set();
  return new Set(
    livedNowStore.listCurrentVenueSituations({
      venueRef: hereRef,
      at,
      limit: 16,
      excludeThreadId: situation.threadId,
    }).map((item) => item.threadId),
  );
}

function hadRecentContact({ experienceStore, contactStore, threadId, otherThreadId, at }) {
  const cutoffMs = Date.parse(at) - TWO_HOURS_MS;
  const contacts = experienceStore.listSharedContact?.(threadId, otherThreadId, { before: at }) ?? [];
  if (contacts.some((item) => Date.parse(item.at) > cutoffMs)) return true;
  const lastMsg = contactStore.lastMessageBetween?.({ threadId, otherThreadId, before: at }) ?? null;
  if (lastMsg !== null && Date.parse(lastMsg) > cutoffMs) return true;
  return false;
}

// Inspect an enacted lived boundary for a pressing apart liked pull
// (`social_contact` `person:<id>`, `liked: true`, `!attained`, `felt !== false`,
// `pressing === true`). Never invokes a model; only opens a durable contact
// attempt subject to strict daily, proposal/appointment, sleep, co-presence,
// and 2-hour cooldown bounds.
export function maybeOpenBodyLedContact({
  thread,
  situation,
  regulationFrame = null,
  livedNowStore,
  experienceStore,
  contactStore,
  situatedLifeStore,
  worldReader,
  at = situation?.establishedAt,
} = {}) {
  if (!thread || !situation || !at) return null;
  if (situation.wakefulness === "asleep") return null;
  if (typeof contactStore?.openBodyAttempt !== "function") return null;

  // Gate strictly on the already-computed regulation frame when provided: if
  // self:connection is not felt at this boundary, pull = want * share cannot
  // press and we do zero extra DB reads.
  if (regulationFrame !== null) {
    const conn = (regulationFrame.drives ?? []).find((item) => item.targetRef === "self:connection");
    if (!conn || conn.felt === false || !(conn.pressure > 0)) return null;
  }

  const threadId = thread.threadId;
  const timeZone = livedNowStore.currentLocationTimeZone?.(threadId) ?? null;
  const { dayKey, dayStartIso } = simulatedDayWindow(at, timeZone);

  if ((contactStore.countBodyAttemptsSince?.({ threadId, since: dayStartIso }) ?? 0) >= MAX_BODY_OPENINGS_PER_THREAD_DAY) {
    return null;
  }

  const since = new Date(Date.parse(at) - SEEN_DAYS * 86_400_000).toISOString();
  const warmIds = typeof experienceStore?.listWarmCandidateThreads === "function"
    ? experienceStore.listWarmCandidateThreads(threadId, { since, before: at, limit: CANDIDATE_LIMIT })
    : [];
  if (warmIds.length === 0) return null;

  const routable = new Map();
  for (const relation of situatedLifeStore?.listCurrentLifeRelations?.(threadId) ?? []) {
    if (!CONTACTABLE_RELATION_KINDS.has(relation.relationKind)) continue;
    if (relation.relatedParty?.kind !== "thread") continue;
    const partyId = relation.relatedParty.partyId;
    if (partyId === threadId) continue;
    const target = worldReader?.getThread?.(partyId, { required: false }) ?? null;
    if (target === null || target.status === "retired") continue;
    routable.set(partyId, relation.relationId);
  }
  if (routable.size === 0) return null;

  const coPresent = coPresentThreadIds({ livedNowStore, situation, at });
  const upcomingAppointments = (experienceStore.listAppointments?.(threadId, { from: at, limit: 12 }) ?? [])
    .filter((item) => item.outcome === null && Date.parse(item.startsAt) > Date.parse(at));

  const eligible = [];
  for (const partnerId of warmIds) {
    if (!routable.has(partnerId)) continue;
    if (coPresent.has(partnerId)) continue;
    if ((contactStore.countBodyAttemptsSince?.({ threadId, partnerThreadId: partnerId, since: dayStartIso }) ?? 0) >= MAX_BODY_OPENINGS_PER_PAIR_DAY) {
      continue;
    }
    if (experienceStore.hasOpenProposalBetween?.({ threadId, otherThreadId: partnerId, at }) === true) {
      continue;
    }
    if (upcomingAppointments.some((item) => item.proposerThreadId === partnerId || item.partnerThreadId === partnerId)) {
      continue;
    }
    if (hadRecentContact({ experienceStore, contactStore, threadId, otherThreadId: partnerId, at })) {
      continue;
    }
    eligible.push({ threadId: partnerId, present: false, evidenceRef: routable.get(partnerId) ?? partnerId });
  }
  if (eligible.length === 0) return null;

  const readCache = createBodyReadCache();
  const pressing = [];
  for (let i = 0; i < eligible.length; i += PEOPLE_PER_FRAME) {
    const frame = bodyTowardPeople({
      thread,
      people: eligible.slice(i, i + PEOPLE_PER_FRAME),
      experienceStore,
      livedNowStore,
      asOf: at,
      currentSituation: situation,
      readCache,
    });
    for (const drive of frame?.drives ?? []) {
      if (drive.family !== "social_contact" || drive.liked !== true || drive.attained === true) continue;
      if (drive.felt === false || drive.pressing !== true) continue;
      if (typeof drive.targetRef !== "string" || !drive.targetRef.startsWith("person:")) continue;
      pressing.push({
        partnerThreadId: drive.targetRef.slice("person:".length),
        pressure: Number(drive.pressure ?? 0),
      });
    }
  }
  if (pressing.length === 0) return null;

  pressing.sort((a, b) => b.pressure - a.pressure || a.partnerThreadId.localeCompare(b.partnerThreadId));
  const chosen = pressing[0];
  const triggerRef = `body_pull:${threadId}:${chosen.partnerThreadId}:${dayKey}`;
  const attempt = contactStore.openBodyAttempt({
    threadId,
    partnerThreadId: chosen.partnerThreadId,
    triggerRef,
    startedAt: at,
  });
  return Object.freeze({
    opened: attempt.inserted === true,
    attempt,
    partnerThreadId: chosen.partnerThreadId,
    pressure: chosen.pressure,
  });
}
