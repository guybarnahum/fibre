// Role in Fibre: World-side Body level for stability (ADR-0050) — predictability
// and dependability of known people, places, and commitments.
//
// Follows the single Body regulation path:
//   World facts -> bodyLevel sequential prediction error -> perceptFrame.stability
//   -> core/src/intrinsic-regulation.mjs (genome-shaped) -> interoceptive-cognition.
//
// Never reads genome gain or feltThreshold, never stores a manipulation label or
// trust-crossing rule, and never exposes internal running `expected` to core.
import { bodyLevel, DAY_MS, inheritedHalfLife } from "#core/src/body-level.mjs";
import { DIRECT_CHANNELS, happeningOutcome } from "#core/src/happening.mjs";
import { personHappenings } from "./happenings.mjs";
import { sensoryExposure, thermalExposure } from "#core/src/intrinsic-regulation.mjs";

export const STABILITY_SPECIES = Object.freeze({
  expectTrackRate: 0.28,
  noiseFloor: 0.22,
  spikeHalfLifeDays: 8,
  baseHalfLifeDays: 28,
  baseShare: 0.28,
  saturate: 2.80,
  windowDays: 90,
  maxAmbienceReads: 48,
  maxEvidenceRefs: 12,
  maxTargets: 4,
  minKnownObservations: 3,
  minSteadyObservations: 4,
  steadyCeiling: 0.18,
});

const ms = (at) => typeof at === "number" ? at : Date.parse(at);
const clampSigned = (value) => Math.max(-1, Math.min(1, value));
const rounded = (value) => Math.round(value * 1e6) / 1e6;

function recentUniqueRefs(ordered, limit) {
  const seen = new Set();
  const kept = [];
  for (let index = ordered.length - 1; index >= 0 && kept.length < limit; index -= 1) {
    const ref = ordered[index].evidenceRef;
    if (typeof ref !== "string" || ref.trim() === "" || seen.has(ref)) continue;
    seen.add(ref);
    kept.push(ref);
  }
  return Object.freeze(kept.reverse());
}

// Pure Body-level predictability over a chronological sequence of lived
// outcomes `{ at, value: -1..1, evidenceRef? }`. Running expectation advances
// strictly through `bodyLevel`'s `baseline: { track }` rule and stays internal
// to World; instability is the fast spike + slow accumulated volatility
// baseline of sequential prediction errors, stretched by inherited persistence.
export function stabilityFromOutcomes({ outcomes = [], at, persistence = 0, initialExpected = null }) {
  const now = ms(at);
  if (!Number.isFinite(now)) throw new TypeError("stability evaluation requires a valid timestamp");
  const ordered = outcomes
    .map((item, index) => ({ item, index, time: ms(item?.at) }))
    .filter(({ item, time }) => Number.isFinite(time) && time <= now && typeof item?.value === "number" && Number.isFinite(item.value))
    .sort((a, b) => a.time - b.time || a.index - b.index)
    .map(({ item, time }) => ({ at: time, value: clampSigned(item.value), evidenceRef: item.evidenceRef ?? null }));

  if (ordered.length === 0) {
    return Object.freeze({ instability: 0, observations: 0, evidenceRefs: Object.freeze([]) });
  }

  let expected = initialExpected !== null ? clampSigned(initialExpected) : ordered[0].value;
  const surpriseEvents = [];
  for (const item of ordered) {
    const surprise = Math.max(0, Math.abs(item.value - expected) - STABILITY_SPECIES.noiseFloor);
    if (surprise > 0) surpriseEvents.push({ at: item.at, size: surprise });
    expected = bodyLevel({
      at: item.at,
      events: [{ at: item.at, value: item.value }],
      baseline: { track: { start: expected, rate: STABILITY_SPECIES.expectTrackRate } },
      bound: { min: -1, max: 1 },
    }).level;
  }

  const spikeHalfLife = inheritedHalfLife(STABILITY_SPECIES.spikeHalfLifeDays * DAY_MS, persistence);
  const baseHalfLife = inheritedHalfLife(STABILITY_SPECIES.baseHalfLifeDays * DAY_MS, persistence);
  const level = bodyLevel({
    at: now,
    events: surpriseEvents,
    baseline: { accumulate: { share: STABILITY_SPECIES.baseShare, halfLife: baseHalfLife } },
    halfLife: spikeHalfLife,
    bound: { saturate: STABILITY_SPECIES.saturate },
  }).level;

  return Object.freeze({
    instability: rounded(level),
    observations: ordered.length,
    evidenceRefs: recentUniqueRefs(ordered, STABILITY_SPECIES.maxEvidenceRefs),
  });
}

// Stability over normalized happenings (ADR-0052): counts only direct first-hand
// channels (met, messaged, witnessed — never hearsay, books, or recalled memory)
// and reads each outcome through `core/src/happening.mjs`.
export function stabilityFromHappenings({ happenings = [], at, persistence = 0 }) {
  const outcomes = [];
  for (const item of happenings) {
    if (!item || !DIRECT_CHANNELS.includes(item.channel)) continue;
    const value = happeningOutcome(item);
    if (value === null) continue;
    outcomes.push({ at: item.at, value, evidenceRef: item.source ?? null });
  }
  return stabilityFromOutcomes({ outcomes, at, persistence });
}

// Felt ambience fit for this Body in [0, +1] (+1 comfortable, 0 maximal
// strain), reusing the regulation core's [0, 1] sensory and thermal exposure
// scale directly (unstretched) so routine diurnal cool/mild shifts stay within
// ordinary variation while genuinely volatile quiet/loud venues stand out.
export function ambienceFitOf(environment, { sensoryOrientation = null, thermalOrientation = null } = {}) {
  if (environment === null || typeof environment !== "object") return null;
  const sensory = sensoryExposure(environment, sensoryOrientation);
  const thermal = thermalExposure(environment, thermalOrientation);
  if (sensory === null && thermal === null) return null;
  const load = Math.max(sensory ?? 0, thermal ?? 0);
  return rounded(clampSigned(1 - load));
}

// Place stability from recorded `world_ambience_records`: resolves a venue's
// physical ref (matching `ambienceOnPlaces`), maps each stay's ambience to
// this Body's felt fit, and runs the single `stabilityFromOutcomes` Body level.
export function placeStabilityOf({
  experienceStore,
  livedNowStore = null,
  threadId,
  placeRef,
  at,
  sensoryOrientation = null,
  thermalOrientation = null,
  persistence = 0,
  toEnvironment = null,
}) {
  if (typeof experienceStore?.listAmbienceAt !== "function") return null;
  const now = ms(at);
  if (!Number.isFinite(now)) throw new TypeError("place stability requires a valid timestamp");
  const described = livedNowStore?.getWorldPlace?.(threadId, placeRef, { required: false })?.physicalVenue?.ref ?? placeRef;
  const since = new Date(now - STABILITY_SPECIES.windowDays * DAY_MS).toISOString();
  const records = experienceStore.listAmbienceAt(threadId, described, {
    since,
    until: new Date(now).toISOString(),
    limit: STABILITY_SPECIES.maxAmbienceReads,
  });
  const outcomes = [];
  for (const record of records) {
    const environment = typeof toEnvironment === "function" ? toEnvironment(record) : record;
    const fit = ambienceFitOf(environment, { sensoryOrientation, thermalOrientation });
    if (fit === null) continue;
    outcomes.push({ at: record.at, value: fit, evidenceRef: record.situationId ?? null });
  }
  const result = stabilityFromOutcomes({ outcomes, at: now, persistence });
  if (result.observations === 0 || result.evidenceRefs.length === 0) return null;
  return Object.freeze({
    targetKind: "place",
    targetRef: placeRef,
    instability: result.instability,
    observations: result.observations,
    evidenceRefs: result.evidenceRefs,
  });
}

// Select up to 4 known stability targets for `perceptFrame.stability`:
// unknown targets (< 3 observations) are omitted so they never crowd out known
// ones; unstable known targets rank highest by instability, followed by steady
// known targets qualifying for quiet certainty.
export function selectStabilityTargets(entries = [], { max = STABILITY_SPECIES.maxTargets } = {}) {
  const unique = new Map();
  for (const item of entries) {
    if (!item || typeof item !== "object") continue;
    if (item.observations < STABILITY_SPECIES.minKnownObservations) continue;
    if (!Array.isArray(item.evidenceRefs) || item.evidenceRefs.length === 0) continue;
    const key = `${item.targetKind}:${item.targetRef}`;
    const existing = unique.get(key);
    if (!existing || item.observations > existing.observations) unique.set(key, item);
  }
  const isSteady = (item) => item.observations >= STABILITY_SPECIES.minSteadyObservations
    && item.instability <= STABILITY_SPECIES.steadyCeiling;
  return Object.freeze(
    [...unique.values()]
      .sort((a, b) => {
        const aSteady = isSteady(a) ? 1 : 0;
        const bSteady = isSteady(b) ? 1 : 0;
        if (aSteady !== bSteady) return aSteady - bSteady;
        if (!aSteady && b.instability !== a.instability) return b.instability - a.instability;
        if (aSteady && b.observations !== a.observations) return b.observations - a.observations;
        return `${a.targetKind}:${a.targetRef}`.localeCompare(`${b.targetKind}:${b.targetRef}`);
      })
      .slice(0, max),
  );
}

// Person stability (ADR-0050, ADR-0052 P3c): what this person did to this
// Thread, lived first-hand, read through the one reader (happenings.mjs): the
// regard they showed, their relational acts, and teaching. Talk engagement
// readings (`new`/`nothing_new`) measure topic novelty/weariness rather than
// interpersonal conduct and are intentionally excluded so routine chats between
// steady friends do not register as unpredictability. Unknown is not unstable:
// under three observations it stays silent.
export function personStabilityOf({ experienceStore, threadId, otherThreadId, at, persistence = 0 }) {
  if (typeof experienceStore?.listSharedContact !== "function") return null;
  const now = ms(at);
  const before = new Date(now).toISOString();
  const since = new Date(now - STABILITY_SPECIES.windowDays * DAY_MS).toISOString();
  const contacts = experienceStore.listSharedContact(threadId, otherThreadId, { before });
  const person = `thread:${otherThreadId}`;
  const between = personHappenings({ experienceStore, threadId, otherThreadId, at: before, contacts, teachingSince: since });
  const byThem = [...between.regard, ...between.ledger, ...between.learned, ...between.taught]
    .filter((h) => h.subject === "self" && h.by === person && h.at >= since && typeof h.source === "string");
  const result = stabilityFromHappenings({ happenings: byThem, at: now, persistence });
  if (result.observations === 0 || result.evidenceRefs.length === 0) return null;
  return Object.freeze({ targetKind: "person", targetRef: otherThreadId, instability: result.instability,
    observations: result.observations, evidenceRefs: result.evidenceRefs });
}

export const BUYER_VERDICT_OUTCOMES = Object.freeze({
  accepted: 0.8,
  revision_requested: -0.2,
  rejected: -0.8,
  disputed: -1.0,
});

export const APPOINTMENT_OUTCOMES = Object.freeze({
  kept: 0.7,
  broken: -0.8,
});

// Commitment stability (ADR-0050 Phase 3): predictability of a known buyer or
// commitment partner from lived `work_outcomes` verdicts and settled
// `thread_appointment_outcomes`, fed through the single `stabilityFromOutcomes`
// Body level. Self-only appointment absences do not penalize the counterparty.
export function commitmentStabilityOf({
  targetRef,
  workOutcomes = [],
  appointments = [],
  threadId = null,
  counterpartyThreadId = null,
  at,
  persistence = 0,
}) {
  if (typeof targetRef !== "string" || targetRef.trim() === "") return null;
  const now = ms(at);
  if (!Number.isFinite(now)) throw new TypeError("commitment stability requires a valid timestamp");
  const floor = now - STABILITY_SPECIES.windowDays * DAY_MS;
  const outcomes = [];

  for (const item of workOutcomes ?? []) {
    const value = BUYER_VERDICT_OUTCOMES[item?.verdict];
    const when = ms(item?.recordedAt ?? item?.at);
    if (value === undefined || !Number.isFinite(when) || when < floor || when > now) continue;
    const ref = typeof item.outcomeId === "string" && item.outcomeId.trim() !== ""
      ? `outcome:${item.outcomeId}`
      : null;
    outcomes.push({ at: when, value, evidenceRef: ref });
  }

  for (const appt of appointments ?? []) {
    const value = APPOINTMENT_OUTCOMES[appt?.outcome];
    const when = ms(appt?.settledAt);
    if (value === undefined || !Number.isFinite(when) || when < floor || when > now) continue;
    const parties = [appt.proposerThreadId, appt.partnerThreadId].filter(Boolean);
    if (counterpartyThreadId !== null && !parties.includes(counterpartyThreadId)) continue;
    if (appt.outcome === "broken") {
      const absent = Array.isArray(appt.absent) ? appt.absent : [];
      if (counterpartyThreadId !== null && !absent.includes(counterpartyThreadId)) continue;
      if (counterpartyThreadId === null && threadId !== null && absent.length > 0 && absent.every((id) => id === threadId)) continue;
    }
    const ref = typeof appt.appointmentId === "string" && appt.appointmentId.trim() !== ""
      ? `appointment:${appt.appointmentId}`
      : null;
    outcomes.push({ at: when, value, evidenceRef: ref });
  }

  const result = stabilityFromOutcomes({ outcomes, at: now, persistence });
  if (result.observations === 0 || result.evidenceRefs.length === 0) return null;
  return Object.freeze({
    targetKind: "commitment",
    targetRef,
    instability: result.instability,
    observations: result.observations,
    evidenceRefs: result.evidenceRefs,
  });
}

// The stability percept for a moment: the people perceived, the place it is
// in, and any active commitments, at most four known targets (selectStabilityTargets).
export function stabilityPercept({ experienceStore = null, livedNowStore = null, threadId, people = [], placeRef = null,
  commitments = [], at, persistence = 0, sensoryOrientation = null, thermalOrientation = null, toEnvironment = null }) {
  const entries = [];
  if (experienceStore !== null) {
    for (const person of people.slice(0, 4)) {
      if (typeof person?.threadId !== "string" || person.threadId.includes(":") || person.threadId === threadId) continue;
      const item = personStabilityOf({ experienceStore, threadId, otherThreadId: person.threadId, at, persistence });
      if (item !== null) entries.push(item);
    }
    if (typeof placeRef === "string" && placeRef !== "") {
      const place = placeStabilityOf({ experienceStore, livedNowStore, threadId, placeRef, at, sensoryOrientation,
        thermalOrientation, persistence, toEnvironment });
      if (place !== null) entries.push(place);
    }
  }
  for (const commitment of commitments ?? []) {
    if (!commitment || typeof commitment !== "object") continue;
    const item = commitmentStabilityOf({
      targetRef: commitment.targetRef,
      workOutcomes: commitment.workOutcomes,
      appointments: commitment.appointments,
      threadId,
      counterpartyThreadId: commitment.counterpartyThreadId ?? null,
      at,
      persistence,
    });
    if (item !== null) entries.push(item);
  }
  return selectStabilityTargets(entries);
}
