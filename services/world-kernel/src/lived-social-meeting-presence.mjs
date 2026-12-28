// Role in Fibre: Co-presence discovery, World-recorded acquaintance admission,
// conversation-occupancy checks, shared-visit boundaries, and ongoing-exchange
// lookup for Thread-to-Thread social meetings.
//
// Where this sits in Fibre:
//   Layer 3 (Encounters, Social & Cultural Life). Supporting presence and
//   provenance module for `lived-social-meeting.mjs`.
//
// Key invariants (for humans & AI):
//   - `recordWorldAcquaintance` is strictly factual and World-recorded: an LLM
//     never supplies a relation or subjective judgment; admission requires an
//     accepted interaction and an actual spoken utterance in the Encounter Story.
//   - Under `boundedVenueDiscovery`, social consideration NEVER advances a
//     Thread's life (`dueLife` returns true -> skipped); the separate LivedNow
//     life engine alone authors situation transitions.
//   - A Thread that spoke in a multi-person conversation within the last
//     `CONVERSATION_ENGAGEMENT_MS` (10 min) is treated as occupied and will not
//     be approached into a second simultaneous private conversation.
//   - `ongoingExchange` only marks continuation eligible when the initiator
//     already spoke earlier during the same proven shared visit — an unsolicited
//     message or gesture alone never creates implied conversational consent.
import { meetingPresenceCompatible } from "./lived-meeting-cognition.mjs";
import { socialVenueVisitSince } from "./world-social-opportunity.mjs";
import { lifeRelationId } from "./situated-life-domain.mjs";
import { hereOf, hereRefOf } from "./place-presence.mjs";

const MEMORY_LIMIT = 6;

// How many of the people present one social consideration can hold at once.
export const COMPANY_LIMIT = 5;

// Conversations do not yet record how long they last in World time; until
// they do, a Thread that spoke in one within this span is still in it.
const CONVERSATION_ENGAGEMENT_MS = 10 * 60_000;

export function rethrowSocialFailure(cause, counterpartyThreadId, salience) {
  if (cause && typeof cause === "object") {
    cause.fibreSocialCounterpartyThreadId = counterpartyThreadId;
    cause.fibreSocialSalience = {
      outcome: salience.outcome,
      anchors: [...salience.anchors],
      sourceReferences: [...salience.sourceReferences],
      bodyAtGate: salience.bodyAtGate ?? null,
    };
  }
  throw cause;
}

// Several salient people: one combined witness of what made them material.
export function companySalience(people) {
  return Object.freeze({
    outcome: "salient",
    anchors: Object.freeze([...new Set(people.flatMap((person) => person.salience.anchors))]),
    sourceReferences: Object.freeze([...new Set(
      people.flatMap((person) => person.salience.sourceReferences),
    )]),
    bodyAtGate: people[0].salience.bodyAtGate ?? null,
  });
}

export function contextFor({ threadId, worldReader, livedNowStore, semanticStateStore, memoryStore }) {
  const thread = worldReader.getThread(threadId, { required: false });
  if (thread === null) throw new TypeError(`Thread ${threadId} was not found`);
  const situation = livedNowStore.getCurrentSituation(threadId);
  if (situation === null) throw new TypeError("social encounter requires LivedNow");
  return Object.freeze({
    thread: structuredClone(thread),
    situation: structuredClone(situation),
    semanticStates: Object.freeze(semanticStateStore.listCurrentState(threadId).map((state) => structuredClone(state))),
    memories: Object.freeze(memoryStore.listCurrentMemories(threadId, {
      inMind: "background",
      limit: MEMORY_LIMIT,
      newestFirst: true,
    }).map((memory) => structuredClone(memory))),
  });
}

function isInsideHere(livedNowStore, here, situation, at = null) {
  if (here === null) return false;
  if (here.kind !== "private") return true;
  if (typeof livedNowStore.isInsidePrivatePlace !== "function") return true;
  return livedNowStore.isInsidePrivatePlace({
    placeRef: here.hereRef,
    ownerThreadId: here.ownerThreadId,
    threadId: situation.threadId,
    at: at ?? situation.establishedAt,
  });
}

export function compatible(left, right, livedNowStore, at = null) {
  const leftHere = left.situation.location?.kind === "place"
    ? hereOf(livedNowStore, left.thread.threadId, left.situation.location.placeRef)
    : null;
  const rightHere = right.situation.location?.kind === "place"
    ? hereOf(livedNowStore, right.thread.threadId, right.situation.location.placeRef)
    : null;
  if (leftHere !== null || rightHere !== null) {
    if (leftHere?.kind === "private" && !isInsideHere(livedNowStore, leftHere, left.situation, at)) return false;
    if (rightHere?.kind === "private" && !isInsideHere(livedNowStore, rightHere, right.situation, at)) return false;
    return meetingPresenceCompatible(left.situation, right.situation, { leftHere, rightHere });
  }
  return meetingPresenceCompatible(left.situation, right.situation, {
    leftWorldPlaces: livedNowStore.listWorldPlaces(left.thread.threadId),
    rightWorldPlaces: livedNowStore.listWorldPlaces(right.thread.threadId),
  });
}

export function recentPersonalExperiences(observerThreadId, percept, experienceStore) {
  return percept.recentEvents.filter((event) => event.kind === "encounter")
    .flatMap((event) => {
      const attention = experienceStore.getThreadEncounterAttention(
        observerThreadId, event.ref,
      );
      if (attention?.outcome !== "noticed"
        || typeof attention.experience?.experienceText !== "string") return [];
      return [{
        experienceId: attention.experience.experienceId,
        encounterRef: event.ref,
        occurredAt: event.occurredAt,
        experienceText: attention.experience.experienceText,
      }];
    });
}

export function observedThread(context) {
  return Object.freeze({
    threadId: context.thread.threadId,
    name: context.thread.identity?.name ?? null,
    birthDate: context.thread.identity?.birthDate ?? null,
    sex: context.thread.identity?.sex ?? null,
    situation: context.situation,
  });
}

// ---------------------------------------------------------------------------
// World-recorded acquaintance admission
// ---------------------------------------------------------------------------

// A consented, actually recorded conversation can establish an acquaintance.
// The LLM neither supplies a relation nor writes a subjective judgment here.
export function recordWorldAcquaintance({
  situatedLifeStore,
  worldReader,
  encounterStory,
  interaction = null,
  initiatorThreadId,
  counterpartyThreadId,
  at,
  venue = null,
}) {
  if (!situatedLifeStore?.recordLifeRelation
    || !situatedLifeStore?.lifeRelationHistory) {
    throw new TypeError("World acquaintance requires situated life relation authority");
  }
  const participants = [initiatorThreadId, counterpartyThreadId];
  if (interaction?.responseDecision !== "accept"
    || typeof interaction.interactionId !== "string"
    || interaction.initiatorThreadId !== initiatorThreadId
    || interaction.recipientThreadId !== counterpartyThreadId
    || interaction.occurredAt !== encounterStory.occurredAt
    || !encounterStory.story?.beats?.some((beat) =>
      beat.kind === "utterance" && beat.actorThreadId === initiatorThreadId)) {
    throw new TypeError("acquaintance requires admitted accepted and spoken contact");
  }
  if (!participants.every((threadId) => encounterStory.threadPresence.some(
    (item) => item.threadId === threadId,
  ))) {
    throw new TypeError("acquaintance requires both participants in admitted Story");
  }
  for (const [threadId, otherId] of [
    [initiatorThreadId, counterpartyThreadId],
    [counterpartyThreadId, initiatorThreadId],
  ]) {
    const relationId = lifeRelationId({
      threadId, relatedThreadId: otherId, relationKind: "social_contact",
    });
    const history = situatedLifeStore.lifeRelationHistory(
      threadId, relationId, { required: false },
    );
    const previous = history.at(-1) ?? null;
    if (previous?.sourceReferences.includes(encounterStory.encounterId)) continue;
    const related = worldReader.getThread(otherId, { required: false });
    if (related === null) throw new TypeError("acquaintance counterpart was not found");
    const revision = (previous?.revision ?? 0) + 1;
    const sourceReferences = [...new Set([
      ...(previous?.sourceReferences ?? []),
      encounterStory.encounterId,
      ...(interaction?.interactionId ? [interaction.interactionId] : []),
    ])];
    const factualRoleRefs = [...new Set([
      ...(previous?.factualRoleRefs ?? []),
      encounterStory.encounterId,
      ...(venue === null ? [] : [venue.ref]),
    ])];
    situatedLifeStore.recordLifeRelation({
      relationId,
      revision,
      ...(previous === null ? {} : { supersedesRevision: previous.revision }),
      threadId,
      relatedParty: {
        partyId: otherId,
        kind: "thread",
        displayName: related.identity?.name ?? otherId,
      },
      relationKind: "social_contact",
      geneticContributionRole: "none",
      factualRoleRefs,
      relationshipFacts: [
        `Met in conversation at ${venue?.displayName ?? "a shared setting"} on ${at.slice(0, 10)}.`,
        `Recorded conversations: ${revision}.`,
        `Last met: ${at}.`,
      ],
      sourceReferences,
      validFrom: previous?.validFrom ?? at,
      validTo: null,
      visibility: "private",
      status: "current",
      provenance: "world_recorded",
      recordedAt: at,
    });
  }
}

// ---------------------------------------------------------------------------
// Store-bound presence, occupancy, and ongoing-exchange helpers
// ---------------------------------------------------------------------------

export function createMeetingPresenceHelpers({
  worldReader,
  livedNow,
  livedNowStore,
  semanticStateStore,
  memoryStore,
  experienceStore,
  boundedVenueDiscovery,
}) {
  function dueLife(threadId, at) {
    if (!boundedVenueDiscovery) return false;
    const obligation = livedNowStore.inspectLivedBoundary(threadId);
    const dueAt = obligation?.dueAt ?? null;
    return (obligation?.failedAttempts ?? 0) > 0
      || (dueAt !== null && Date.parse(dueAt) <= Date.parse(at));
  }

  async function currentContext(threadId, at) {
    if (boundedVenueDiscovery) {
      // Social judgment reads World. A party with unprocessed life is not
      // eligible; the separate life engine alone authors the next situation.
      if (dueLife(threadId, at)) return null;
    } else {
      await livedNow.ensure({ threadId, at });
    }
    return contextFor({
      threadId,
      worldReader,
      livedNowStore,
      semanticStateStore,
      memoryStore,
    });
  }

  // Someone who has just been talking with another person is still in that
  // conversation; they cannot hold a second private one meanwhile.
  function inConversation(threadId, at) {
    if (!boundedVenueDiscovery) return false;
    const instant = Date.parse(at);
    return experienceStore.listEncounterStories(threadId, { limit: 8 }).some((story) => {
      const elapsed = instant - Date.parse(story.occurredAt);
      if (elapsed < 0 || elapsed > CONVERSATION_ENGAGEMENT_MS) return false;
      const speakers = new Set(story.story.beats
        .filter((beat) => beat.kind === "utterance" && beat.actorThreadId !== null)
        .map((beat) => beat.actorThreadId));
      return speakers.has(threadId) && speakers.size > 1;
    });
  }

  // The Thread's own earlier choices this visit toward anyone now in view.
  function priorChoices(threadId, companyIds, visitSince) {
    const seen = new Map();
    for (const counterpartyThreadId of companyIds) {
      for (const choice of experienceStore.socialChoicesThisVisit({
        threadId, counterpartyThreadId, visitSince,
      })) seen.set(`${choice.at}|${choice.towardThreadId ?? ""}`, choice);
    }
    return [...seen.values()].sort((a, b) => a.at.localeCompare(b.at)).slice(-6);
  }

  async function discoverCoPresent(initiator, at, counterpartyThreadId = null, companyThreadIds = null) {
    // Indexed "here" authority finds current people at public venues AND inside
    // private places (with rooms/yard folded to home root and closed doors enforced).
    // Explicit /meet retains its existing general discovery semantics.
    const initiatorHere = boundedVenueDiscovery && initiator.situation.location?.kind === "place"
      ? hereOf(livedNowStore, initiator.thread.threadId, initiator.situation.location.placeRef)
      : null;
    const venue = initiatorHere !== null && isInsideHere(livedNowStore, initiatorHere, initiator.situation, at)
      ? initiatorHere.hereRef
      : null;
    // An arrival actually noticed by someone earns consideration of that
    // specific other person, not an arbitrary first person at the venue.
    // Confirm actual present place again: observation does not grant contact.
    const target = counterpartyThreadId === null ? null
      : livedNowStore.getCurrentSituation(counterpartyThreadId);
    const targetHere = target?.location?.kind === "place"
      ? hereOf(livedNowStore, counterpartyThreadId, target.location.placeRef)
      : null;
    const targetVenue = targetHere !== null && isInsideHere(livedNowStore, targetHere, target, at)
      ? targetHere.hereRef
      : null;
    const atVenue = (situation) => {
      if (situation === null || situation.wakefulness === "asleep"
        || situation.location?.kind !== "place" || venue === null) return false;
      const h = hereOf(livedNowStore, situation.threadId, situation.location.placeRef);
      return h?.hereRef === venue && isInsideHere(livedNowStore, h, situation, at);
    };
    const situations = companyThreadIds !== null
      // The company present when this chance was earned, still here now.
      ? companyThreadIds.map((threadId) => livedNowStore.getCurrentSituation(threadId)).filter(atVenue)
      : counterpartyThreadId !== null
        ? target !== null && target.wakefulness !== "asleep" && venue !== null && venue === targetVenue
          ? [target] : []
        : boundedVenueDiscovery
          ? venue === null ? [] : livedNowStore.listCurrentVenueSituations({
            venueRef: venue, at, limit: 8, excludeThreadId: initiator.thread.threadId,
          })
          : livedNowStore.listCurrentSituations({ at, livingOnly: true });
    const candidates = situations.filter((situation) =>
      situation.threadId !== initiator.thread.threadId && situation.wakefulness !== "asleep",
    );
    if (boundedVenueDiscovery && counterpartyThreadId === null && candidates.length > 1) {
      // The arriver already noticed this objective scene. Consider captured
      // witnesses before other nearby people, not arbitrary Thread ID order.
      // Noticing the scene does not mean the observer chose to engage anyone.
      const noticed = new Set(experienceStore.listEncounterStories(
        initiator.thread.threadId, { limit: 8 },
      ).filter((story) => Date.parse(story.occurredAt) <= Date.parse(at)
        && Date.parse(at) - Date.parse(story.occurredAt) <= 60 * 60_000
        && story.threadPresence.some((person) => person.threadId === initiator.thread.threadId
          && person.situationId === initiator.situation.situationId)
        && story.story.beats.some((beat) => beat.kind === "action"
          && beat.actorThreadId === initiator.thread.threadId)
        && experienceStore.getThreadEncounterAttention(
          initiator.thread.threadId, story.encounterId,
        )?.outcome === "noticed")
        .flatMap((story) => story.story.beats.filter((beat) => beat.kind === "occurrence")
          .map((beat) => beat.actorThreadId)));
      candidates.sort((a, b) => Number(noticed.has(b.threadId)) - Number(noticed.has(a.threadId)));
    }
    const discovered = [];
    for (const candidateSituation of candidates) {
      const candidateThread = worldReader.getThread(candidateSituation.threadId, { required: false });
      if (candidateThread === null) continue;
      const candidate = Object.freeze({
        thread: structuredClone(candidateThread),
        situation: structuredClone(candidateSituation),
        semanticStates: Object.freeze([]),
        memories: Object.freeze([]),
      });
      if (!compatible(initiator, candidate, livedNowStore, at)) continue;

      // People already talking with someone else are occupied, not company
      // to be approached; a specific person who addressed this Thread stays.
      if (boundedVenueDiscovery && counterpartyThreadId === null
        && inConversation(candidateSituation.threadId, at)) continue;
      const refreshed = await currentContext(candidateSituation.threadId, at);
      if (refreshed !== null && compatible(initiator, refreshed, livedNowStore, at)) {
        discovered.push(refreshed);
        // The Thread considers the people present together, a bounded few.
        if (boundedVenueDiscovery && (counterpartyThreadId !== null
          || discovered.length >= COMPANY_LIMIT)) break;
      }
    }
    return Object.freeze(discovered);
  }

  // A shared visit starts when the second person entered this uninterrupted
  // venue stay. Beyond the bounded situation history we cannot prove the
  // beginning, so decline to create further reply opportunities.
  function sharedVisitSince(left, right, venue) {
    const a = socialVenueVisitSince(livedNowStore, left.situation, venue);
    const b = socialVenueVisitSince(livedNowStore, right.situation, venue);
    return a === null || b === null ? null
      : new Date(Math.max(Date.parse(a), Date.parse(b))).toISOString();
  }

  // One bounded look at actual spoken World Stories. A response alone is
  // never consent; only this Thread's earlier speech makes continuation a
  // possible choice within the same proven shared visit.
  function ongoingExchange({ initiator, counterparty, at, sourceKind, sourceEncounterRef }) {
    if (sourceKind !== "social_act" || sourceEncounterRef === null
      || !experienceStore.isClaimedSpokenSocialOpportunity?.({
        encounterRef: sourceEncounterRef,
        threadId: initiator.thread.threadId,
        counterpartyThreadId: counterparty.thread.threadId,
      })) return null;
    const venue = initiator.situation.location?.kind === "place"
      ? hereRefOf(livedNowStore, initiator.thread.threadId, initiator.situation.location.placeRef)
      : null;
    const since = venue === null ? null : sharedVisitSince(initiator, counterparty, venue);
    if (since === null) return null;
    const first = initiator.thread.threadId;
    const second = counterparty.thread.threadId;
    const pairStory = (story) => story.threadPresence.length === 2
      && [first, second].every((id) => story.threadPresence.some((p) => p.threadId === id))
      && story.story.beats.length === 1 && story.story.beats[0].kind === "utterance"
      && typeof story.story.beats[0].spokenText === "string"
      && story.story.beats[0].spokenText.trim() !== ""
      && [first, second].includes(story.story.beats[0].actorThreadId)
      && Date.parse(story.occurredAt) >= Date.parse(since)
      && Date.parse(story.occurredAt) <= Date.parse(at);
    const source = experienceStore.getEncounterStory(sourceEncounterRef);
    if (!source || !pairStory(source)
      || source.story.beats[0].actorThreadId !== second
      || experienceStore.getThreadEncounterAttention(first, sourceEncounterRef)
        ?.outcome !== "noticed") return null;
    // Only inspect the tiny recent exchange when the incoming act actually
    // qualifies; gestures and unrelated World events cost a single lookup.
    const stories = experienceStore.listEncounterStories(first, { limit: 12 })
      .filter(pairStory).reverse();
    if (!stories.some((story) => story.story.beats[0].actorThreadId === first
      && Date.parse(story.occurredAt) < Date.parse(source.occurredAt))) return null;
    return Object.freeze({
      utterance: source.story.beats[0].spokenText,
      storyRefs: Object.freeze(stories.filter((story) =>
        Date.parse(story.occurredAt) <= Date.parse(source.occurredAt))
        .map((story) => story.encounterId)),
    });
  }

  return Object.freeze({
    dueLife,
    currentContext,
    inConversation,
    priorChoices,
    discoverCoPresent,
    sharedVisitSince,
    ongoingExchange,
  });
}
