// Role in Fibre: Co-present Thread-to-Thread social encounter orchestrator
// (`createSocialMeetingService`). Coordinates presence discovery, Body-driven
// salience, social initiation, embodied invitee consent (ADR-0046), and
// dispatch into small social acts or full live conversations.
//
// Where this sits in Fibre:
//   Layer 3 (Encounters, Social & Cultural Life). Companion modules:
//     - `lived-social-meeting-presence.mjs` : co-presence discovery, occupancy,
//       shared-visit windows, ongoing exchanges, and `recordWorldAcquaintance`
//     - `lived-social-meeting-enact.mjs`    : small social acts, live talk loop
//       with Body/knowledge/regard feedback, appointments, and consolidation
//     - `lived-meeting-cognition.mjs`       : initiation & invitee consent prompts
//
// Key invariants (for humans & AI):
//   - Consent is strictly bilateral and revocable: an invitee evaluates the
//     request through its own Body (`inviteeBody` via `livedRegulationForLivedHistory`)
//     and personal plan (`formMeetingStance`), and may refuse without obligation.
//   - A Thread facing several co-present people considers up to `COMPANY_LIMIT`
//     salient people together and itself chooses whom (if anyone) to approach.
//   - `sourceKind === "intention"` (`cameOverToSay`) marks the chosen target
//     salient (`own_intention` anchor) so deliberate approach is never dropped
//     into background noise.
import {
  formSocialEncounterRequest,
  formMeetingStance,
} from "./lived-meeting-cognition.mjs";
import { assertExpressionModelAdapter } from "./guardian-model-adapter.mjs";
import {
  assertExactKeys,
  assertId,
  assertIsoTimestamp,
  assertPlainObject,
} from "./persistence-common.mjs";
import { projectSituatedPercept } from "./situated-percept.mjs";
import { evaluateSalience } from "./salience-gate.mjs";
import { livedRegulationForLivedHistory } from "./lived-now-regulation.mjs";
import { feltSocialBody, projectInteroception } from "./interoceptive-cognition.mjs";
import { createExchangeMeaning } from "./exchange-meaning.mjs";
import {
  COMPANY_LIMIT,
  companySalience,
  compatible,
  createMeetingPresenceHelpers,
  observedThread,
  recentPersonalExperiences,
  recordWorldAcquaintance,
  rethrowSocialFailure,
} from "./lived-social-meeting-presence.mjs";
import {
  enactSmallSocialAct,
  formAcceptedEncounter,
} from "./lived-social-meeting-enact.mjs";

export { recordWorldAcquaintance };

function requireMethod(name, value, method) {
  if (value === null || typeof value !== "object" || typeof value[method] !== "function") {
    throw new TypeError(`${name}.${method} is required`);
  }
}

export function createSocialMeetingService({
  worldReader,
  livedNow,
  livedNowStore,
  identityStore,
  situatedLifeStore,
  semanticStateStore,
  memoryStore,
  experienceStore,
  embodimentStore = null,
  modelAdapter,
  liveEncounterRegistry = null,
  onExperienceQueued = null,
  onConversationEnded = null,
  boundedVenueDiscovery = false,
  // Meaning (S5b repair): without an embedder, repetition is by shared words.
  embedder = null,
  log = null,
}) {
  requireMethod("worldReader", worldReader, "getThread");
  requireMethod("livedNow", livedNow, "ensure");
  requireMethod("livedNowStore", livedNowStore, "getCurrentSituation");
  requireMethod("livedNowStore", livedNowStore, "getPreviousSituation");
  requireMethod("livedNowStore", livedNowStore, "listCurrentSituations");
  if (boundedVenueDiscovery) {
    requireMethod("livedNowStore", livedNowStore, "getWorldPlace");
    requireMethod("livedNowStore", livedNowStore, "listCurrentVenueSituations");
    requireMethod("livedNowStore", livedNowStore, "inspectLivedBoundary");
  }
  requireMethod("livedNowStore", livedNowStore, "listWorldPlaces");
  requireMethod("livedNowStore", livedNowStore, "latestPlan");
  const meaning = createExchangeMeaning({ embedder, experienceStore, log });
  requireMethod("identityStore", identityStore, "getCurrentIdentityView");
  requireMethod("situatedLifeStore", situatedLifeStore, "listCurrentLifeRelations");
  requireMethod("situatedLifeStore", situatedLifeStore, "listCurrentPlaceEpisodes");
  requireMethod("semanticStateStore", semanticStateStore, "listCurrentState");
  requireMethod("memoryStore", memoryStore, "listCurrentMemories");
  requireMethod("experienceStore", experienceStore, "recordEncounterStory");
  requireMethod("experienceStore", experienceStore, "listEncounterStories");
  requireMethod("experienceStore", experienceStore, "recordSocialInteraction");
  requireMethod("experienceStore", experienceStore, "enqueueObservedSocialOpportunity");
  requireMethod("experienceStore", experienceStore, "listSocialInteractions");
  requireMethod("experienceStore", experienceStore, "getThreadEncounterAttention");
  requireMethod("experienceStore", experienceStore, "recordThreadEncounterAttention");
  requireMethod("experienceStore", experienceStore, "queueThreadExperienceConsolidation");
  // Fail at composition, not silently mid-conversation: live speech streams
  // through this adapter and requires its provenance metadata.
  assertExpressionModelAdapter(modelAdapter);
  if (liveEncounterRegistry !== null && (
    typeof liveEncounterRegistry.register !== "function"
    || typeof liveEncounterRegistry.publishAfterthoughts !== "function"
  )) {
    throw new TypeError("social meeting liveEncounterRegistry must be null or expose register() and publishAfterthoughts()");
  }
  if (onConversationEnded !== null && typeof onConversationEnded !== "function") {
    throw new TypeError("social meeting onConversationEnded must be a function or null");
  }
  if (onExperienceQueued !== null && typeof onExperienceQueued !== "function") {
    throw new TypeError("social meeting onExperienceQueued must be a function or null");
  }

  const presence = createMeetingPresenceHelpers({
    worldReader,
    livedNow,
    livedNowStore,
    semanticStateStore,
    memoryStore,
    experienceStore,
    boundedVenueDiscovery,
  });

  const enactDeps = {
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
    log,
  };

  return Object.freeze({
    async meet(input) {
      assertPlainObject("social meeting input", input);
      const counterpartyThreadId = input.counterpartyThreadId ?? null;
      const companyThreadIds = input.companyThreadIds ?? null;
      const visitSince = input.reconsiderationVisitSince ?? null;
      const sourceKind = input.sourceKind ?? null;
      const sourceEncounterRef = input.sourceEncounterRef ?? null;
      // Going over to someone here, with what was on its mind (presence).
      const cameOverToSay = sourceKind === "intention" ? input.cameOverToSay : null;
      if (sourceKind === "intention" && (!Array.isArray(cameOverToSay) || cameOverToSay.length === 0)) {
        throw new TypeError("going over carries what the Thread had on its mind");
      }
      assertExactKeys(
        "social meeting input",
        input,
        sourceKind === "intention"
          ? ["initiatorThreadId", "at", "counterpartyThreadId", "sourceKind", "cameOverToSay"]
          : sourceKind !== null
            ? ["initiatorThreadId", "at", "counterpartyThreadId", "sourceKind", "sourceEncounterRef"]
            : visitSince !== null
              ? ["initiatorThreadId", "at",
                companyThreadIds !== null ? "companyThreadIds" : "counterpartyThreadId",
                "reconsiderationVisitSince"]
              : counterpartyThreadId === null
                ? ["initiatorThreadId", "at"]
                : ["initiatorThreadId", "at", "counterpartyThreadId"],
      );
      if (visitSince !== null) assertIsoTimestamp("social revisit start", visitSince);
      if (companyThreadIds !== null) {
        if (!boundedVenueDiscovery || !Array.isArray(companyThreadIds) || companyThreadIds.length === 0) {
          throw new TypeError("a social company is the people present at a venue");
        }
        for (const threadId of companyThreadIds) {
          assertId("social company member", threadId);
          if (threadId === input.initiatorThreadId) {
            throw new TypeError("a Thread cannot socially meet itself");
          }
        }
      }
      assertId("social meeting initiatorThreadId", input.initiatorThreadId);
      assertIsoTimestamp("social meeting at", input.at);
      if (counterpartyThreadId !== null) {
        assertId("observed counterparty", counterpartyThreadId);
        if (counterpartyThreadId === input.initiatorThreadId) {
          throw new TypeError("a Thread cannot socially meet itself");
        }
      }

      const initiator = await presence.currentContext(input.initiatorThreadId, input.at);
      if (initiator === null) {
        return Object.freeze({
          outcome: "not_met",
          discoveredThreadIds: Object.freeze([]),
          attempts: Object.freeze([]),
          encounterCount: 0,
        });
      }
      const discovered = await presence.discoverCoPresent(
        initiator, input.at, counterpartyThreadId, companyThreadIds,
      );
      const perceived = projectSituatedPercept({
        observerThreadId: initiator.thread.threadId,
        situation: initiator.situation,
        at: input.at,
        observedThreads: discovered.map(observedThread),
        situatedLifeStore,
        livedNowStore,
        embodimentStore,
        experienceStore,
      });
      const opportunities = perceived.opportunities.filter((opportunity) =>
        opportunity.kind === "actor_presence" && opportunity.actorKind === "thread",
      );
      const discoveredById = new Map(discovered.map((context) => [
        context.thread.threadId,
        context,
      ]));

      // The Body takes in who is here: anyone hardly known is a pull for a
      // Body inherited to seek new people (ADR-0036, curiosity).
      const regulationFrame = livedRegulationForLivedHistory({
        thread: initiator.thread,
        livedNowStore,
        currentSituation: initiator.situation,
        experienceStore,
        memoryStore,
        asOf: boundedVenueDiscovery ? input.at : initiator.situation.establishedAt,
        perceivedPeople: opportunities.flatMap((opportunity) => {
          const person = discoveredById.get(opportunity.actorRef);
          return person === undefined ? [] : [{ threadId: person.thread.threadId, evidenceRef: person.situation.situationId }];
        }),
      });

      const attemptByActor = new Map();
      const accepted = [];
      // Facing a whole scene, the Thread considers the salient people
      // together and itself chooses whom, if anyone, to engage.
      const scene = boundedVenueDiscovery && counterpartyThreadId === null;
      const initiatorTalking = presence.inConversation(initiator.thread.threadId, input.at);

      // Step 1: Body-grounded salience gating over each co-present Thread
      const salient = [];
      for (const opportunity of opportunities) {
        const counterparty = discoveredById.get(opportunity.actorRef);
        if (counterparty === undefined) continue;
        const situatedPercept = projectSituatedPercept({
          observerThreadId: initiator.thread.threadId,
          situation: initiator.situation,
          at: input.at,
          observedThreads: [observedThread(counterparty)],
          situatedLifeStore,
          livedNowStore,
          embodimentStore,
          experienceStore,
        });
        const actorOpportunity = situatedPercept.opportunities[0];
        const gate = evaluateSalience({
          opportunity: actorOpportunity,
          situatedPercept,
          regulationFrame,
        });
        // A person it chose to go over to is not in the background.
        const salience = sourceKind === "intention" && counterparty.thread.threadId === counterpartyThreadId
          ? Object.freeze({ ...gate, outcome: "salient", anchors: Object.freeze([...gate.anchors, "own_intention"]) })
          : gate;

        if (salience.outcome === "background") {
          attemptByActor.set(counterparty.thread.threadId, Object.freeze({
            counterpartyThreadId: counterparty.thread.threadId,
            outcome: "background",
            salience,
            initiation: null,
            request: null,
            stance: null,
            encounterStory: null,
            aftermath: null,
          }));
          continue;
        }
        salient.push(Object.freeze({ counterparty, situatedPercept, salience }));
      }

      // Step 2: Social initiation & embodied invitee consent (ADR-0046)
      const considerations = scene && salient.length > 1
        ? [salient.slice(0, COMPANY_LIMIT)] : salient.map((person) => [person]);
      for (const consideration of considerations) {
        const single = consideration.length === 1 ? consideration[0] : null;
        const company = consideration.map((person) => person.counterparty);
        const companyIds = company.map((person) => person.thread.threadId);
        let salience = single?.salience ?? companySalience(consideration);
        try {
          // An observed arrival or small act is a new opportunity inside
          // the same shared visit; the observer owns their earlier choices.
          // Explicit reconsideration already supplies its witnessed start.
          const venue = boundedVenueDiscovery && counterpartyThreadId !== null
            && initiator.situation.location?.kind === "place"
            ? livedNowStore.getWorldPlace(
              initiator.thread.threadId, initiator.situation.location.placeRef, { required: false },
            )?.physicalVenue?.ref ?? null : null;
          const decisionVisitSince = visitSince ?? (venue === null || single === null ? null
            : presence.sharedVisitSince(initiator, single.counterparty, venue));
          // Neither person may already be in a conversation with someone else.
          const conversationAvailable = !initiatorTalking
            && !(single !== null && presence.inConversation(single.counterparty.thread.threadId, input.at));
          const continuation = single === null || !conversationAvailable ? null : presence.ongoingExchange({
            initiator,
            counterparty: single.counterparty,
            at: input.at,
            sourceKind,
            sourceEncounterRef,
          });
          const situatedPercept = single?.situatedPercept ?? projectSituatedPercept({
            observerThreadId: initiator.thread.threadId,
            situation: initiator.situation,
            at: input.at,
            observedThreads: company.map(observedThread),
            situatedLifeStore,
            livedNowStore,
            embodimentStore,
            experienceStore,
          });
          const initiation = await formSocialEncounterRequest({
            threadId: initiator.thread.threadId,
            at: input.at,
            recentPersonalExperiences: recentPersonalExperiences(
              initiator.thread.threadId, situatedPercept, experienceStore,
            ),
            priorSocialChoicesThisVisit: decisionVisitSince === null ? []
              : presence.priorChoices(initiator.thread.threadId, companyIds, decisionVisitSince),
            plan: livedNowStore.latestPlan(initiator.thread.threadId, "personal", { at: input.at }),
            situatedPercept,
            interoception: regulationFrame === null ? null : projectInteroception(regulationFrame),
            sourceStores: {
              worldStore: worldReader,
              identityStore,
              semanticStateStore,
              memoryStore,
              situatedLifeStore,
              experienceStore,
            },
            modelAdapter,
            continuationEligible: continuation !== null,
            conversationAvailable,
            cameOverToSay,
          });
          const chosen = initiation.towardThreadId === null ? null
            : consideration.find((person) =>
              person.counterparty.thread.threadId === initiation.towardThreadId);
          const counterparty = chosen?.counterparty ?? null;
          salience = chosen?.salience ?? salience;
          // Whom this Thread had in view, so its later choices remember all of it.
          const considered = single === null ? { consideredThreadIds: Object.freeze(companyIds) } : {};
          const record = (attempt) => attemptByActor.set(
            counterparty?.thread.threadId ?? companyIds[0],
            Object.freeze({ ...attempt, ...considered }),
          );

          if (initiation.act === "none") {
            record({
              counterpartyThreadId: single?.counterparty.thread.threadId ?? null,
              outcome: "not_initiated",
              salience,
              initiation,
              request: null,
              stance: null,
              encounterStory: null,
              aftermath: null,
            });
            continue;
          }

          if (initiation.act === "continue_conversation") {
            const request = Object.freeze({
              initiatorThreadId: counterparty.thread.threadId,
              text: continuation.utterance,
            });
            const stance = Object.freeze({
              decision: "accept",
              expression: initiation.expression,
              suggestedAt: null,
              reason: initiation.reason,
              cognition: initiation.cognition,
            });
            record(await formAcceptedEncounter(enactDeps, {
              initiator,
              counterparty,
              witnesses: [],
              at: input.at,
              salience,
              initiation,
              request,
              stance,
              interaction: null,
              continuation,
            }));
            continue;
          }

          if (initiation.act !== "invite_conversation") {
            record(await enactSmallSocialAct(enactDeps, {
              initiator, counterparty, at: input.at, salience, initiation,
            }));
            continue;
          }

          const request = Object.freeze({
            initiatorThreadId: initiator.thread.threadId,
            text: initiation.expression,
          });
          const inviteePercept = projectSituatedPercept({
            observerThreadId: counterparty.thread.threadId,
            situation: counterparty.situation,
            at: input.at,
            observedThreads: [observedThread(initiator)],
            situatedLifeStore,
            livedNowStore,
            embodimentStore,
            experienceStore,
          });
          const inviteeBody = feltSocialBody(livedRegulationForLivedHistory({
            thread: counterparty.thread,
            livedNowStore,
            currentSituation: counterparty.situation,
            experienceStore,
            memoryStore,
            asOf: input.at,
            perceivedPeople: [{ threadId: initiator.thread.threadId, evidenceRef: initiator.situation.situationId }],
          }));
          const stance = await formMeetingStance({
            threadId: counterparty.thread.threadId,
            at: input.at,
            plan: livedNowStore.latestPlan(counterparty.thread.threadId, "personal", { at: input.at }),
            request,
            situatedPercept: inviteePercept,
            body: inviteeBody,
            sourceStores: {
              worldStore: worldReader,
              identityStore,
              semanticStateStore,
              memoryStore,
              situatedLifeStore,
              experienceStore,
            },
            modelAdapter,
          });

          const interaction = experienceStore.recordSocialInteraction({
            occurredAt: input.at,
            initiatorThreadId: initiator.thread.threadId,
            recipientThreadId: counterparty.thread.threadId,
            initiatorSituationId: initiator.situation.situationId,
            recipientSituationId: counterparty.situation.situationId,
            requestText: request.text,
            responseDecision: stance.decision,
            responseExpression: stance.expression,
            suggestedAt: stance.suggestedAt,
          });

          if (stance.decision !== "accept") {
            record({
              counterpartyThreadId: counterparty.thread.threadId,
              outcome: "not_met",
              salience,
              initiation,
              request,
              stance,
              encounterStory: null,
              aftermath: null,
            });
            continue;
          }

          accepted.push(Object.freeze({
            counterparty,
            salience,
            initiation,
            request,
            stance,
            interaction,
            considered,
          }));
        } catch (cause) {
          rethrowSocialFailure(cause, single?.counterparty.thread.threadId ?? null, salience);
        }
      }

      // Step 3: Enact accepted conversations with compatible co-present witnesses
      for (const pending of accepted) {
        const witnesses = discovered.filter((context) =>
          context.thread.threadId !== pending.counterparty.thread.threadId
          && compatible(pending.counterparty, context, livedNowStore),
        );
        try {
          attemptByActor.set(
            pending.counterparty.thread.threadId,
            {
              ...pending.considered,
              ...await formAcceptedEncounter(enactDeps, {
                initiator,
                counterparty: pending.counterparty,
                witnesses,
                at: input.at,
                salience: pending.salience,
                initiation: pending.initiation,
                request: pending.request,
                stance: pending.stance,
                interaction: pending.interaction,
              }),
            },
          );
        } catch (cause) {
          rethrowSocialFailure(cause, pending.counterparty.thread.threadId, pending.salience);
        }
      }

      // The Thread's own decision leads; people who stayed background follow.
      const attempts = opportunities
        .map((opportunity) => attemptByActor.get(opportunity.actorRef))
        .filter((attempt) => attempt !== undefined)
        .sort((a, b) => Number(a.outcome === "background") - Number(b.outcome === "background"));
      const encounterCount = attempts.filter((attempt) => attempt.outcome === "met").length;
      return Object.freeze({
        outcome: encounterCount > 0 ? "met" : "not_met",
        discoveredThreadIds: Object.freeze(discovered.map((context) => context.thread.threadId)),
        attempts: Object.freeze(attempts),
        encounterCount,
      });
    },
  });
}
