// Role in Fibre: Enacts admitted small social acts (acknowledgments/greetings)
// and accepted live Thread-to-Thread conversations with live Body feedback,
// peer-taught knowledge (ADR-0041), perceived regard (ADR-0037), appointments,
// acquaintance recording, and private participant/witness experience aftermath.
//
// Where this sits in Fibre:
//   Layer 3 (Encounters, Social & Cultural Life). Called by
//   `lived-social-meeting.mjs` once social initiation (and invitee consent for
//   full conversations) has succeeded.
//
// Organism chain inside `formAcceptedEncounter` (for humans & AI):
//   1. Re-verify co-presence (`sceneMoved` check) so nobody talks across moved scenes.
//   2. Build each speaker's live callbacks:
//        - `feltBody`  : social Body battery, standing, weariness, interruptions
//        - `onReading` : engagement readings + `learnedFromTelling` (peer teaching)
//        - `onHeard`   : ADR-0037 perceived regard (`corrected_publicly` w/ witnesses)
//        - `sameGround`: meaning-based repeated-ground detection
//   3. Stream turns via `runThreadLiveSocialEncounter`, then persist one
//      immutable Encounter Story and supersede pending pair social opportunities.
//   4. Best-effort appointment extraction (`admitMeetingProposal`), factual
//      acquaintance update (`recordWorldAcquaintance`), and private experience
//      formation + consolidation queuing for both speakers and any witnesses.
import { feltIntensity } from "#core/src/felt-intensity.mjs";
import { feltLedgerRows } from "#core/src/development.mjs";
import { runThreadLiveSocialEncounter } from "./lived-social-live-encounter.mjs";
import { appraiseEncounterAttention, admitEncounterAttention, recognitionFor } from "./lived-encounter-attention.mjs";
import { queueThreadExperienceConsolidation } from "./lived-experience-consolidation-queue.mjs";
import { formThreadEncounterExperience } from "./lived-thread-experience-cognition.mjs";
import { createEncounterVisualization } from "./lived-encounter-visualization.mjs";
import { canonicalJson, sha256 } from "./persistence-common.mjs";
import { livedRegulationForLivedHistory, socialBodyBeforeTalk, socialBodyInConversation } from "./lived-now-regulation.mjs";
import { feltSocialBody } from "./interoceptive-cognition.mjs";
import { observablePerson } from "./world-observable-person.mjs";
import { selectDevelopedSelfEvidence } from "./interior-cognition.mjs";
import { admitMeetingProposal, meetingContextFor } from "./appointments.mjs";
import { admitPlacesNamed } from "./places-named.mjs";
import { hereOf, hereRefOf } from "./place-presence.mjs";
import { bookInHand } from "./scene-glance.mjs";
import { recentExchanges } from "./engagement.mjs";
import { namedGround } from "./repeated-ground.mjs";
import { learnedFromTelling } from "./knowledge.mjs";
import { recordTellings } from "./hearsay.mjs";
import { recordMoment } from "./happenings.mjs";
import { heardLatelyForTalk, recordSharedCityNewsSpread } from "./city-news-spread.mjs";
import {
  compatible,
  contextFor,
  observedThread,
  recordWorldAcquaintance,
} from "./lived-social-meeting-presence.mjs";

// ---------------------------------------------------------------------------
// Small non-conversational social act (nod, glance, brief greeting)
// ---------------------------------------------------------------------------

export async function enactSmallSocialAct(deps, { initiator, counterparty, at, salience, initiation }) {
  const {
    worldReader,
    livedNowStore,
    situatedLifeStore,
    semanticStateStore,
    memoryStore,
    experienceStore,
    embodimentStore,
    modelAdapter,
    onExperienceQueued,
    boundedVenueDiscovery,
    presence,
  } = deps;

  const currentLeft = contextFor({
    threadId: initiator.thread.threadId,
    worldReader,
    livedNowStore,
    semanticStateStore,
    memoryStore,
  });
  const currentRight = contextFor({
    threadId: counterparty.thread.threadId,
    worldReader,
    livedNowStore,
    semanticStateStore,
    memoryStore,
  });
  if ((boundedVenueDiscovery && (presence.dueLife(initiator.thread.threadId, at)
    || presence.dueLife(counterparty.thread.threadId, at)))
    || currentLeft.situation.situationId !== initiator.situation.situationId
    || currentRight.situation.situationId !== counterparty.situation.situationId
    || !compatible(currentLeft, currentRight, livedNowStore)) {
    return Object.freeze({
      counterpartyThreadId: counterparty.thread.threadId,
      outcome: "scene_changed",
      salience,
      initiation,
      request: null,
      stance: null,
      encounterStory: null,
      aftermath: null,
    });
  }

  const place = currentLeft.situation.location?.kind === "place"
    ? livedNowStore.getWorldPlace(currentLeft.thread.threadId,
      currentLeft.situation.location.placeRef, { required: false }) : null;
  const here = currentLeft.situation.location?.kind === "place"
    ? hereOf(livedNowStore, currentLeft.thread.threadId, currentLeft.situation.location.placeRef) : null;
  const venue = here?.hereRef ?? place?.physicalVenue?.ref ?? null;
  const gesture = initiation.act === "acknowledge";
  const description = observablePerson({
    threadId: currentLeft.thread.threadId,
    situation: currentLeft.situation,
    name: currentLeft.thread.identity?.name ?? null,
    birthDate: currentLeft.thread.identity?.birthDate ?? null,
    sex: currentLeft.thread.identity?.sex ?? null,
    at,
    embodimentStore,
  }).observableDescription;
  const described = description[0].toUpperCase() + description.slice(1);
  const story = {
    storyVersion: "encounter-story-v0.1",
    beats: [{
      actorThreadId: currentLeft.thread.threadId,
      kind: gesture ? "action" : "utterance",
      // The cognition result is the observable act, not a conditional
      // intention attributed to the actor by a narrative wrapper.
      text: gesture
        ? `${described} ${initiation.expression[0].toLowerCase()}${initiation.expression.slice(1)}`
        : `${described} says: "${initiation.expression}"`,
      ...(gesture ? {} : { spokenText: initiation.expression }),
      ...(initiation.disclosedName ? {
        disclosesSpeakerName: true, disclosedName: initiation.disclosedName,
      } : {}),
    }],
  };

  const encounterStory = experienceStore.recordEncounterStory({
    occurredAt: at,
    threadPresence: [currentLeft, currentRight].map((person) => ({
      threadId: person.thread.threadId, situationId: person.situation.situationId,
    })).sort((a, b) => a.threadId.localeCompare(b.threadId)),
    story,
    visualization: createEncounterVisualization({
      occurredAt: at,
      story,
      scene: place?.physicalVenue?.displayName
        ? `At ${place.physicalVenue.displayName}.`
        : currentLeft.situation.mediatedContext
          ? `During ${currentLeft.situation.mediatedContext}.`
          : "Within the shared observed situation.",
      sourceReferences: [
        currentLeft.situation.situationId,
        currentRight.situation.situationId,
        ...(venue === null ? [] : [venue]),
      ],
      depictedThreadRefs: [],
    }),
  });

  const own = experienceStore.recordThreadEncounterAttention({
    threadId: currentLeft.thread.threadId,
    encounterRef: encounterStory.encounterId,
    situationId: currentLeft.situation.situationId,
    occurredAt: at,
    outcome: "noticed",
    experienceText: initiation.experienceText,
  });
  await queueThreadExperienceConsolidation({
    experienceStore,
    experienceRecord: own.experience,
    queuedAt: at,
    onQueued: onExperienceQueued,
  });

  const attention = await admitEncounterAttention({
    thread: currentRight.thread,
    situation: currentRight.situation,
    encounterStory,
    semanticStates: currentRight.semanticStates,
    memories: currentRight.memories,
    experienceStore,
    modelAdapter,
    onExperienceQueued,
    worldReader,
    situatedLifeStore,
  });
  if (attention.outcome === "noticed" && venue !== null) {
    const since = presence.sharedVisitSince(currentLeft, currentRight, venue, at);
    if (since !== null) {
      experienceStore.enqueueObservedSocialOpportunity({
        encounterRef: encounterStory.encounterId,
        threadId: currentRight.thread.threadId,
        situationId: currentRight.situation.situationId,
        counterpartyThreadId: currentLeft.thread.threadId,
        venueRef: venue,
        dueAt: at,
        sourceKind: "social_act",
        visitSince: since,
      });
    }
  }

  return Object.freeze({
    counterpartyThreadId: counterparty.thread.threadId,
    outcome: "acted",
    salience,
    initiation,
    request: null,
    stance: null,
    encounterStory,
    aftermath: null,
  });
}

// ---------------------------------------------------------------------------
// Accepted live conversation + aftermath (Story, acquaintance, consolidation)
// ---------------------------------------------------------------------------

export async function formAcceptedEncounter(deps, {
  initiator,
  counterparty,
  witnesses,
  at,
  salience,
  initiation,
  request,
  stance,
  interaction,
  continuation = null,
}) {
  const {
    worldReader,
    livedNowStore,
    identityStore,
    situatedLifeStore,
    semanticStateStore,
    memoryStore,
    experienceStore,
    embodimentStore,
    modelAdapter,
    liveEncounterRegistry,
    onExperienceQueued,
    onConversationEnded,
    boundedVenueDiscovery,
    meaning,
    presence,
    log = null,
  } = deps;

  const latestInitiator = contextFor({
    threadId: initiator.thread.threadId,
    worldReader,
    livedNowStore,
    semanticStateStore,
    memoryStore,
  });
  const latestCounterparty = contextFor({
    threadId: counterparty.thread.threadId,
    worldReader,
    livedNowStore,
    semanticStateStore,
    memoryStore,
  });
  const sceneMoved = (boundedVenueDiscovery && (presence.dueLife(initiator.thread.threadId, at)
    || presence.dueLife(counterparty.thread.threadId, at)))
    || latestInitiator.situation.situationId !== initiator.situation.situationId
    || latestCounterparty.situation.situationId !== counterparty.situation.situationId
    || !compatible(latestInitiator, latestCounterparty, livedNowStore);
  if (sceneMoved) {
    return Object.freeze({
      counterpartyThreadId: counterparty.thread.threadId,
      outcome: "scene_changed",
      salience,
      initiation,
      request,
      stance,
      encounterStory: null,
      live: null,
      aftermath: null,
    });
  }

  // The book a participant has in hand here, which anyone can see.
  const inHand = (participant) => {
    const venueRef = participant.situation.location?.kind === "place"
      ? hereRefOf(livedNowStore, participant.thread.threadId, participant.situation.location.placeRef) : null;
    const book = bookInHand({
      experienceStore,
      threadId: participant.thread.threadId,
      venueRef,
      at,
    });
    return book === null ? null : `"${book.title}" by ${book.by}`;
  };

  // Each participant speaks from its own developed self, oriented toward the
  // person in front of it, and perceives that person only as it can.
  const personAsPerceivedBy = (observer, other) => {
    const person = observablePerson({
      ...observedThread(other),
      observerThreadId: observer.thread.threadId,
      at,
      embodimentStore,
      situatedLifeStore,
      experienceStore,
    });
    const noticed = experienceStore.listNoticedSharedHistory?.(
      observer.thread.threadId, other.thread.threadId, { before: at, limit: 2 },
    ) ?? [];
    // What they have told it of their own life before (thread_told_of_life):
    // what the next meeting can pick up from.
    const told = experienceStore.listToldOfLife?.(observer.thread.threadId, other.thread.threadId, { before: at, limit: 3 }) ?? [];
    return Object.freeze({
      threadId: other.thread.threadId,
      name: person.name,
      appearance: person.observableDescription,
      noticedBefore: noticed.map((item) => ({ occurredAt: item.occurredAt, experiencedAs: item.experienceText })),
      ...(told.length === 0 ? {} : { toldYouBefore: told.map((item) => item.what) }),
      ...(inHand(other) === null ? {} : { reading: inHand(other) }),
    });
  };

  // The social Body in this talk: where the battery stood when it began,
  // how known the other is, and each turn spoken or heard since.
  const feltFrameFor = (self, other, heard) => {
    const { start, regard, self: standing, weariness, learning, mood, ground } = socialBodyBeforeTalk({
      thread: self.thread,
      otherThreadId: other.thread.threadId,
      experienceStore,
      asOf: at,
    });
    const person = { threadId: other.thread.threadId, evidenceRef: other.situation.situationId };
    // How much of their own life they had told it before this talk.
    const toldOfLife = experienceStore.countToldOfLife?.(self.thread.threadId, other.thread.threadId, { before: at }) ?? 0;
    return (story) => socialBodyInConversation({
      thread: self.thread,
      start,
      regard,
      asOf: at,
      other: person,
      turns: story.beats.filter((beat) => beat.kind === "utterance").length,
      self: standing,
      weariness,
      learning,
      mood,
      ground,
      heardNow: heard,
      toldOfLife,
      // Cut off by the other in this very talk.
      talkedOverNow: story.beats.filter((beat) => beat.actorThreadId === self.thread.threadId
        && beat.completion === "interrupted").length,
    });
  };

  // How the talk holds each participant, in its own reading, turn by turn;
  // and whether it goes over ground it has covered lately (S5b). What the
  // other just said, when it was new to it, may be something it learns from them.
  const readingsFor = (self, other) => {
    let turn = 0;
    return async (reading, story = null) => {
      experienceStore.recordEngagementReading?.({
        threadId: self.thread.threadId,
        reading,
        sourceKind: "turn",
        sourceRef: `live:${self.thread.threadId}:${at}:${turn++}`,
        at,
      });
      const said = (story?.beats ?? [])
        .filter((beat) => beat.kind === "utterance" && beat.actorThreadId === other.thread.threadId)
        .at(-1)?.text;
      if (said) {
        await learnedFromTelling({
          experienceStore,
          meaning,
          hearerThreadId: self.thread.threadId,
          tellerThreadId: other.thread.threadId,
          reading,
          text: said,
          at,
        }).catch((error) => log?.(JSON.stringify({
          event: "heard-knowledge-failed", at, hearerThreadId: self.thread.threadId,
          tellerThreadId: other.thread.threadId, message: String(error?.message ?? error).slice(0, 200),
        })));
      }
    };
  };

  // How the other's last words or gesture treated each participant, in its
  // own reading, turn by turn (ADR-0037 C3b): its perception, recorded at
  // once and felt from its next turn. A correction with others present is
  // a public one.
  const heardFor = (self, other, heard) => {
    let turn = 0;
    return (reading) => {
      const act = reading === "corrected" && witnesses.length > 0 ? "corrected_publicly" : reading;
      const sourceRef = `heard:${self.thread.threadId}:${at}:${turn++}`;
      heard.push(Object.freeze({ act, witnesses: witnesses.length }));
      experienceStore.recordPerceivedRegard?.({
        regardId: `reg_${sha256(canonicalJson({ threadId: self.thread.threadId, sourceRef })).slice(0, 32)}`,
        threadId: self.thread.threadId,
        personThreadId: other.thread.threadId,
        act,
        actorThreadId: other.thread.threadId,
        account: "How I took what they had just said or done.",
        evidenceRefs: [self.situation.situationId],
        sourceRef,
        asOf: at,
      });
    };
  };

  // How what was just said or done touched each participant, in its own
  // reading, turn by turn (the world's moments, Dec 30): kept as its own
  // happening with the person it was talking to, which its mood and its
  // sense of them take.
  const momentFor = (self, other) => {
    let turn = 0;
    return (moment) => recordMoment({
      experienceStore,
      threadId: self.thread.threadId,
      party: other.thread.threadId,
      moment,
      channel: "met",
      at,
      sourceRef: `moment:${self.thread.threadId}:${at}:${turn++}`,
      evidenceRef: self.situation.situationId,
      account: "How what was said touched me.",
    });
  };

  // Whether the talk goes over ground this Thread covered lately, or back
  // over its own first turns: World's fact, by meaning where measured.
  const sameGroundFor = (self) => {
    let earlier = null;
    return (story) => {
      earlier ??= recentExchanges({ experienceStore, threadId: self.thread.threadId, at });
      return meaning.conversationGround({
        threadId: self.thread.threadId,
        at,
        earlier,
        ground: namedGround({ experienceStore, threadId: self.thread.threadId, at }),
        utterances: story.beats.filter((beat) => beat.kind === "utterance").map((beat) => beat.text),
      });
    };
  };

  const speakerFacing = (self, other, heard = []) => {
    const feltFrame = feltFrameFor(self, other, heard);
    return Object.freeze({
      ...self,
      otherThreadId: other.thread.threadId,
      feltFrame,
      feltBody: (story) => feltSocialBody(feltFrame(story)),
      onReading: readingsFor(self, other),
      onHeard: heardFor(self, other, heard),
      onMoment: momentFor(self, other),
      sameGround: sameGroundFor(self),
      perspective: Object.freeze({
        developedSelfEvidence: selectDevelopedSelfEvidence({
          threadId: self.thread.threadId,
          at,
          focusPartyId: other.thread.threadId,
          talk: true,
          sourceStores: {
            worldStore: worldReader,
            identityStore,
            semanticStateStore,
            memoryStore,
            situatedLifeStore,
            experienceStore,
          },
        }),
        placeName: self.situation.location?.kind === "place"
          ? livedNowStore.getWorldPlace?.(self.thread.threadId, self.situation.location.placeRef,
            { required: false })?.displayName ?? null : null,
        counterparts: Object.freeze([personAsPerceivedBy(self, other)]),
        bookInHand: inHand(self),
        heardLately: heardLatelyForTalk({ experienceStore, threadId: self.thread.threadId, at }),
        whenAndWhere: meetingContextFor({ livedNowStore, situatedLifeStore, experienceStore, threadId: self.thread.threadId, otherThreadId: other.thread.threadId, at }),
      }),
    });
  };

  const participantContexts = [
    speakerFacing(latestInitiator, latestCounterparty),
    speakerFacing(latestCounterparty, latestInitiator),
  ];
  const allContexts = [...participantContexts, ...witnesses];
  const liveResult = await runThreadLiveSocialEncounter({
    initiator: participantContexts[continuation === null ? 0 : 1],
    counterparty: participantContexts[continuation === null ? 1 : 0],
    request,
    stance,
    modelAdapter,
    liveEncounterRegistry,
  });

  // How the conversation ended (by quiet, a turn limit, a changed scene),
  // for operators; no words.
  onConversationEnded?.(Object.freeze({
    endedBy: liveResult.live.endedBy,
    opportunities: liveResult.live.opportunityAppraisals,
    contributions: liveResult.live.contributionCount,
  }));

  const story = initiation.disclosedName ? {
    ...liveResult.story,
    beats: liveResult.story.beats.map((beat) =>
      beat.actorThreadId === initiator.thread.threadId
      && beat.kind === "utterance"
      && beat.text === (continuation === null ? request.text : stance.expression)
        ? { ...beat, disclosesSpeakerName: true, disclosedName: initiation.disclosedName }
        : beat),
  } : liveResult.story;

  const threadPresence = allContexts.map((context) => ({
    threadId: context.thread.threadId,
    situationId: context.situation.situationId,
  }));
  const depictedThreadRefs = [...new Set(
    story.beats.map((beat) => beat.actorThreadId).filter((threadId) => threadId !== null),
  )];
  const encounterStory = experienceStore.recordEncounterStory({
    occurredAt: at,
    threadPresence,
    story,
    visualization: createEncounterVisualization({
      occurredAt: at,
      story,
      scene: "A small social encounter among people whose independent World-owned current situations establish compatible presence.",
      sourceReferences: [...threadPresence.map((entry) => entry.situationId), ...(continuation?.storyRefs ?? [])],
      depictedThreadRefs,
    }),
  });

  // Who told whom of someone not there, as World fact (gossip). Recording
  // only; a failure here never touches the conversation.
  const participantIds = participantContexts.map((context) => context.thread.threadId);
  try {
    recordTellings({
      beats: story.beats.filter((beat) => beat.kind === "utterance" && beat.actorThreadId)
        .map((beat) => ({ tellerThreadId: beat.actorThreadId, text: beat.text })),
      present: allContexts.map((context) => context.thread.threadId),
      hearersOf: (teller) => participantIds.filter((threadId) => threadId !== teller),
      channel: "spoken", sourceRef: encounterStory.encounterId, at,
      worldReader, situatedLifeStore, experienceStore,
    });
  } catch (error) {
    log?.(JSON.stringify({ event: "hearsay-record-failed", at, encounterRef: encounterStory.encounterId,
      message: String(error?.message ?? error).slice(0, 200) }));
  }
  // Civic news a speaker passed on in live talk: record a hearing for listeners
  // with the speaker as `from` (Slice N1). Recording only; never touches talk.
  try {
    const meetingPlace = participantContexts[0]?.perspective?.placeName ?? null;
    recordSharedCityNewsSpread({
      beats: story.beats.filter((beat) => beat.kind === "utterance" && beat.actorThreadId),
      participantIds,
      placeName: meetingPlace,
      at,
      sourceRef: encounterStory.encounterId,
      worldReader,
      situatedLifeStore,
      experienceStore,
    });
  } catch (error) {
    log?.(JSON.stringify({ event: "city-news-spread-failed", at, encounterRef: encounterStory.encounterId,
      message: String(error?.message ?? error).slice(0, 200) }));
  }

  experienceStore.supersedePairSocialOpportunities?.({
    threadIds: [initiator.thread.threadId, counterparty.thread.threadId],
    at,
    encounterRef: encounterStory.encounterId,
  });

  // A proposal to meet again: the other is told where, whatever it answered,
  // and an agreed one becomes an appointment. A failure here loses only the
  // appointment, never the conversation.
  if (typeof experienceStore.recordAppointment === "function"
    && typeof livedNowStore.learnPublicPlace === "function") {
    try {
      const meeting = await admitMeetingProposal({
        encounterStory,
        threads: [latestInitiator.thread, latestCounterparty.thread],
        livedNowStore,
        situatedLifeStore,
        experienceStore,
        modelAdapter,
        at,
      });
      if (meeting !== null) {
        console.log(JSON.stringify({
          event: "live-social-meeting-proposal",
          outcome: meeting.outcome,
          startsAt: meeting.startsAt ?? null,
        }));
      }
    } catch (error) {
      console.warn(JSON.stringify({
        event: "live-social-meeting-proposal",
        outcome: "failed",
        message: String(error?.message ?? error).slice(0, 160),
      }));
    }
  }

  // Places each named in its own words that the other did not know (M1: a
  // venue learned from a friend). A failure loses only the learning.
  try {
    const learned = await admitPlacesNamed({ encounterStory, threads: [latestInitiator.thread, latestCounterparty.thread],
      livedNowStore, modelAdapter, at });
    if (learned.length > 0) console.log(JSON.stringify({ event: "live-social-places-learned", learned: learned.length }));
  } catch (error) {
    console.warn(JSON.stringify({ event: "live-social-places-learned", outcome: "failed",
      message: String(error?.message ?? error).slice(0, 160) }));
  }

  const place = latestInitiator.situation.location?.kind === "place"
    ? livedNowStore.getWorldPlace?.(
      initiator.thread.threadId, latestInitiator.situation.location.placeRef, { required: false },
    ) ?? null : null;
  const latestHere = latestInitiator.situation.location?.kind === "place"
    ? hereOf(livedNowStore, initiator.thread.threadId, latestInitiator.situation.location.placeRef) : null;
  const acquaintanceVenue = place?.physicalVenue
    ?? (latestHere?.kind === "private" ? { ref: latestHere.hereRef, displayName: "a private home" } : null);
  if (continuation === null) {
    recordWorldAcquaintance({
      situatedLifeStore,
      worldReader,
      encounterStory,
      interaction,
      initiatorThreadId: initiator.thread.threadId,
      counterpartyThreadId: counterparty.thread.threadId,
      at,
      venue: acquaintanceVenue,
    });
  }

  // Private post-encounter experience for participants and co-present witnesses.
  const aftermath = {};
  for (const context of participantContexts) {
    const frame = typeof context.feltFrame === "function" ? context.feltFrame(encounterStory.story) : null;
    const experienceText = await formThreadEncounterExperience({
      thread: context.thread,
      situation: context.situation,
      encounterStory,
      others: context.perspective.counterparts,
      semanticStates: context.semanticStates,
      memories: context.memories,
      body: frame === null ? [] : feltSocialBody(frame),
      modelAdapter,
    });
    const concerned = new Set(context.otherThreadId ? [context.otherThreadId] : []);
    const stamped = frame === null ? null : feltIntensity(frame, { concerned });
    const attention = experienceStore.recordThreadEncounterAttention({
      threadId: context.thread.threadId,
      encounterRef: encounterStory.encounterId,
      situationId: context.situation.situationId,
      occurredAt: encounterStory.occurredAt,
      outcome: "noticed",
      experienceText,
      ...(stamped === null ? {} : { feltIntensity: stamped }),
    });
    if (frame !== null && typeof experienceStore.appendFeltLedgerRows === "function") {
      const ledgerRows = feltLedgerRows(frame, {
        at: encounterStory.occurredAt,
        channel: "lived",
        sourceRef: attention.experience?.experienceId ?? encounterStory.encounterId,
        concerned,
      });
      if (ledgerRows.length > 0) {
        experienceStore.appendFeltLedgerRows(context.thread.threadId, ledgerRows, {
          recordedAt: encounterStory.occurredAt,
        });
      }
    }
    await queueThreadExperienceConsolidation({
      experienceStore,
      experienceRecord: attention.experience,
      queuedAt: encounterStory.occurredAt,
      onQueued: onExperienceQueued,
    });
    aftermath[context.thread.threadId] = null;
  }

  for (const context of witnesses) {
    const existing = experienceStore.getThreadEncounterAttention(
      context.thread.threadId,
      encounterStory.encounterId,
    );
    if (existing !== null) {
      if (existing.outcome === "noticed") {
        await queueThreadExperienceConsolidation({
          experienceStore,
          experienceRecord: existing.experience,
          queuedAt: existing.occurredAt,
          onQueued: onExperienceQueued,
        });
      }
      aftermath[context.thread.threadId] = null;
      continue;
    }

    const witnessFrame = typeof livedNowStore.listRecentSituations === "function"
      ? livedRegulationForLivedHistory({
        thread: context.thread,
        livedNowStore,
        currentSituation: context.situation,
        experienceStore,
        memoryStore,
        perceivedPeople: participantContexts.map((p) => ({
          threadId: p.thread.threadId,
          present: true,
          evidenceRef: p.situation.situationId,
        })),
        asOf: encounterStory.occurredAt,
      })
      : null;
    const appraisal = await appraiseEncounterAttention({
      thread: context.thread,
      situation: context.situation,
      encounterStory,
      semanticStates: context.semanticStates,
      memories: context.memories,
      body: witnessFrame === null ? [] : feltSocialBody(witnessFrame),
      knownAs: recognitionFor({
        thread: context.thread,
        worldReader,
        situatedLifeStore,
        experienceStore,
        at: encounterStory.occurredAt,
      }),
      modelAdapter,
    });
    const witnessConcerned = new Set(participantContexts.map((p) => p.thread.threadId));
    const witnessStamped = appraisal.outcome === "noticed" && witnessFrame !== null
      ? feltIntensity(witnessFrame, { concerned: witnessConcerned })
      : null;
    const attention = experienceStore.recordThreadEncounterAttention({
      threadId: context.thread.threadId,
      encounterRef: encounterStory.encounterId,
      situationId: context.situation.situationId,
      occurredAt: encounterStory.occurredAt,
      outcome: appraisal.outcome,
      experienceText: appraisal.experienceText,
      passedReason: appraisal.passedReason,
      ...(witnessStamped === null ? {} : { feltIntensity: witnessStamped }),
    });
    if (attention.outcome === "noticed") {
      if (witnessFrame !== null && typeof experienceStore.appendFeltLedgerRows === "function") {
        const ledgerRows = feltLedgerRows(witnessFrame, {
          at: encounterStory.occurredAt,
          channel: "lived",
          sourceRef: attention.experience?.experienceId ?? encounterStory.encounterId,
          concerned: witnessConcerned,
        });
        if (ledgerRows.length > 0) {
          experienceStore.appendFeltLedgerRows(context.thread.threadId, ledgerRows, {
            recordedAt: encounterStory.occurredAt,
          });
        }
      }
      await queueThreadExperienceConsolidation({
        experienceStore,
        experienceRecord: attention.experience,
        queuedAt: encounterStory.occurredAt,
        onQueued: onExperienceQueued,
      });
    }
    aftermath[context.thread.threadId] = null;
  }

  return Object.freeze({
    counterpartyThreadId: counterparty.thread.threadId,
    outcome: "met",
    salience,
    initiation,
    request,
    stance,
    encounterStory,
    live: liveResult.live,
    aftermath: Object.freeze(aftermath),
  });
}
