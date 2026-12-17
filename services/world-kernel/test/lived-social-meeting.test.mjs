import assert from "node:assert/strict";
import test from "node:test";

import { createSocialMeetingService } from "../src/lived-social-meeting.mjs";
import {
  assertOpenAIStrictResponseSchema,projectOpenAIStructuredOutputSchema,
} from "#integrations/ai/reasoning/openai.mjs";
import { placeEpisodeRevisionRef } from "../src/situated-life-evidence.mjs";

const AT = "2026-09-21T18:00:00.000Z";

function thread(threadId, name, selfDescription) {
  return {
    threadId,
    version:1,
    identity:{ name, selfDescription },
    currentState:{ selfModel:selfDescription, unresolvedIntentions:[] },
    genome:{ textualTraits:{ temperament:`${name} has a distinct social rhythm.` } },
  };
}

const mina = thread("thr_n5_mina", "Mina", "I notice small emotional shifts and prefer unforced closeness.");
const noor = thread("thr_n5_noor", "Noor", "I am warm but protective of my quiet and my time.");
const sela = thread("thr_n5_sela", "Sela", "I pay close attention to how people treat each other, even when I stay out of it.");

function placeEpisode(threadId, episodeId, placeId = "place_n5_cafe", provenance = "genesis_created") {
  return {
    episodeId,
    revision:1,
    threadId,
    episodeKind:"formative_presence",
    place:{
      placeId,
      displayName:"The same neighborhood café",
      countryCode:"US",
      region:"AZ",
      locality:"Tucson",
      precision:"locality",
    },
    startAt:"2026-09-01T00:00:00.000Z",
    endAt:null,
    sourceReferences:[`evt_${threadId}_cafe`],
    visibility:"private",
    status:"current",
    provenance,
    recordedAt:"2026-09-01T00:00:00.000Z",
  };
}

function situation(threadId, activity, placeRef, mediatedContext = null, participantRefs = []) {
  return {
    situationId:`sit_${threadId}`,
    threadId,
    establishedAt:AT,
    location:{ kind:"place", placeRef },
    mediatedContext,
    activity,
    outwardActivity:"reading",
    participantRefs:[...participantRefs],
  };
}

function plan(threadId) {
  return { subjectThreadId:threadId, horizonEnd:"2026-09-21T23:00:00.000Z" };
}

function relations(threadId) {
  if (threadId === mina.threadId) {
    return [{
      relationId:"lrel_mina_noor",
      threadId:mina.threadId,
      relatedParty:{ partyId:noor.threadId, displayName:"Noor" },
      relationKind:"social_contact",
      relationshipFacts:["Noor is someone Mina likes and is comfortable being quiet with."],
    }];
  }
  if (threadId === noor.threadId) {
    return [{
      relationId:"lrel_noor_mina",
      threadId:noor.threadId,
      relatedParty:{ partyId:mina.threadId, displayName:"Mina" },
      relationKind:"social_contact",
      relationshipFacts:["Noor likes Mina but sometimes needs space when already absorbed in something."],
    }];
  }
  return [];
}

function fixture({
  initiationFor = () => "invite_conversation",
  minaName=mina.identity.name,
  stanceFor = () => "accept",
  compatible = true,
  rude = false,
  placeProvenance = "genesis_created",
  sharedWorldPlace = true,
  recentSocialInteractions = [],
  priorArrivalExperience = null,
  noticedArrivalWitness = null,
  noorActivity = "Sketching at the same café table.",
  mediatedContext = null,
  plannedCompanions = true,
  plannedCompanionRefs = null,
  withoutLifeRelations = false,
  selaPresent = false,
  sustainedSameness = false,
  observedSolitudeHours = 0,
  inheritedSocialSensitivity = null,
  moveAfterAcceptance = false,
  moveAfterInitiation = false,
  boundedVenueDiscovery = false,
  dueThreadId = null,
  recentConversationBetween = null,
} = {}) {
  const minaCafe = placeEpisode(mina.threadId, "plce_n5_mina_cafe", "place_n5_cafe", placeProvenance);
  const noorCafe = placeEpisode(
    noor.threadId,
    "plce_n5_noor_cafe",
    compatible ? "place_n5_cafe" : "place_n5_elsewhere",
    placeProvenance,
  );
  const selaCafe = placeEpisode(
    sela.threadId,
    "plce_n5_sela_cafe",
    selaPresent ? "place_n5_cafe" : "place_n5_elsewhere_sela",
    placeProvenance,
  );
  const placeEpisodes = new Map([
    [mina.threadId, [minaCafe]],
    [noor.threadId, [noorCafe]],
    [sela.threadId, [selaCafe]],
  ]);
  const worldPlaceFor = (threadId) => {
    if (!sharedWorldPlace) return null;
    if (threadId === mina.threadId) return "wpl_n5_cafe";
    if (threadId === noor.threadId) return compatible ? "wpl_n5_cafe" : "wpl_n5_elsewhere";
    return selaPresent ? "wpl_n5_cafe" : "wpl_n5_elsewhere_sela";
  };
  const situationPlaceRef = (threadId, episode) =>
    worldPlaceFor(threadId) ?? placeEpisodeRevisionRef(episode);
  const situations = new Map([
    [mina.threadId, situation(
      mina.threadId,
      "Reading over coffee.",
      situationPlaceRef(mina.threadId, minaCafe),
      mediatedContext,
      plannedCompanionRefs ?? (plannedCompanions ? [noor.threadId] : []),
    )],
    [noor.threadId, situation(
      noor.threadId,
      noorActivity,
      situationPlaceRef(noor.threadId, noorCafe),
      mediatedContext,
      plannedCompanions ? [mina.threadId] : [],
    )],
    [sela.threadId, situation(
      sela.threadId,
      "Waiting for tea at the next table.",
      situationPlaceRef(sela.threadId, selaCafe),
      selaPresent ? mediatedContext : null,
      [],
    )],
  ]);
  const stories = [];
  const attentions = [];
  const experiences = [];
  // Test prehistory is a previous admitted, observer-owned encounter,
  // not a caller-provided selection at the next social cognition boundary.
  if(priorArrivalExperience!==null){
    const encounterId="story_prior_noor_arrival";
    const earlier="2026-09-21T17:45:00.000Z";
    stories.push({
      encounterId,occurredAt:earlier,
      threadPresence:[
        {threadId:mina.threadId,situationId:"sit_mina_earlier"},
        {threadId:noor.threadId,situationId:"sit_noor_earlier"},
      ],
      story:{storyVersion:"encounter-story-v0.1",
        beats:[{actorThreadId:noor.threadId,kind:"action",
          text:"Noor entered the neighborhood café."}]},
    });
    const experience={
      experienceId:"exp_mina_prior_noor_arrival",
      threadId:mina.threadId,encounterRef:encounterId,
      situationId:"sit_mina_earlier",occurredAt:earlier,
      experienceText:priorArrivalExperience,
    };
    experiences.push(structuredClone(experience));
    attentions.push({
      threadId:mina.threadId,encounterRef:encounterId,situationId:"sit_mina_earlier",
      occurredAt:earlier,outcome:"noticed",experience,
    });
  }
  if(recentConversationBetween!==null){
    // Two people who were just talking with each other, two minutes ago.
    stories.push({
      encounterId:"story_recent_conversation",
      occurredAt:new Date(Date.parse(AT)-2*60_000).toISOString(),
      threadPresence:recentConversationBetween.map(threadId=>({
        threadId,situationId:situations.get(threadId).situationId})),
      story:{storyVersion:"encounter-story-v0.1",beats:recentConversationBetween
        .map(threadId=>({actorThreadId:threadId,kind:"utterance",
          text:"A person says something.",spokenText:"Something."}))},
    });
  }
  if(noticedArrivalWitness!==null){
    const observer=situations.get(mina.threadId);
    const witness=situations.get(noticedArrivalWitness);
    const storyId="story_mina_arrival_with_captured_witness";
    stories.push({
      encounterId:storyId,occurredAt:AT,
      threadPresence:[
        {threadId:mina.threadId,situationId:observer.situationId},
        {threadId:witness.threadId,situationId:witness.situationId},
      ],
      story:{storyVersion:"encounter-story-v0.1",beats:[
        {actorThreadId:mina.threadId,kind:"action",text:"A person arrives."},
        {actorThreadId:witness.threadId,kind:"occurrence",
          text:"A person is already reading."},
      ]},
    });
    const experience={
      experienceId:"exp_mina_noticed_captured_witness",
      threadId:mina.threadId,encounterRef:storyId,
      situationId:observer.situationId,occurredAt:AT,
      experienceText:"I noticed someone reading quietly as I arrived.",
    };
    experiences.push(structuredClone(experience));
    attentions.push({
      threadId:mina.threadId,encounterRef:storyId,
      situationId:observer.situationId,occurredAt:AT,
      outcome:"noticed",experience,
    });
  }
  const initiationNames = [];
  const initiationActs = [];
  const observedCompanies = [];
  const observedAtInitiation=[];
  const liveInputs=[];
  const stanceNames = [];
  const liveTurnNames = [];
  const liveExpressionNames = [];
  const liveTurnCounts = new Map();
  const journals = [];
  const bookWrites = [];
  const memories = [];
  const queued = [];
  const observedSocialOpportunities = [];
  const acquaintanceRelations=[];
  const ensured = [];
  const socialInteractions = structuredClone(recentSocialInteractions);
  let modelCalls = 0;

  const modelAdapter = {
    provider:"fixture",
    modelId:"fixture-social",
    configuration:{transport:"fixture"},
    async invoke(call) {
      modelCalls += 1;
      // Capture the *complete* schema runInteriorCognition sends for both
      // initiation and response, not a reconstructed isolated result shape.
      assert.doesNotThrow(()=>assertOpenAIStrictResponseSchema(
        projectOpenAIStructuredOutputSchema(call.responseSchema),
      ),"social cognition sent an invalid strict response schema");
      if (call.input?.concern?.kind === "social_initiation") {
        const company=call.input.concern.externalContext.situatedPercept.observed.length>1;
        assert.deepEqual(call.responseSchema?.properties?.result?.required,
          ["act","expression","experienceText","reason","introducesSelf",
            ...(company?["towardThreadId"]:[])],
          "initiation must require a boolean introduction choice");
        assert.deepEqual(call.responseSchema?.properties?.result?.properties?.act?.enum
          .filter(act=>act!=="invite_conversation"),
          ["none","acknowledge","greet","remark"],
          "the social mind lost its ordinary range of actions");
        initiationActs.push([...call.responseSchema.properties.result.properties.act.enum]);
        initiationNames.push(call.input.thread.name);
        assert.equal(Object.hasOwn(call.input.thread, "stableTendencies"), false,
          "social initiation must not receive raw genome/persona traits");
        assert.equal(Array.isArray(call.input.developedSelfEvidence), true,
          "social initiation should receive Fibre-selected developed-self evidence");
        const percept = call.input.concern.externalContext.situatedPercept;
        assert.deepEqual(call.input.concern.focusPartyIds??[call.input.concern.focusPartyId],
          percept.observed.map(person=>person.threadId),
          "social cognition focused on someone other than the observed people");
        observedCompanies.push(percept.observed.map(person=>person.threadId));
        assert.equal(percept.setting.place?.displayName, "The same neighborhood café",
          "social cognition should receive the actual setting");
        observedAtInitiation.push(structuredClone(percept.observed[0]));
        assert.doesNotMatch(percept.observed[0].observableDescription,/Currently:|without expecting/u,
          "private planning text became observable");
        assert.notEqual(percept.observed[0].currentActivity,
          situations.get(percept.observed[0].threadId)?.activity,
          "counterparty private activity leaked into cognition");
        const observedThreadId = percept.observed[0]?.threadId;
        assert.equal(
          percept.observed[0]?.currentActivity,
          situations.get(observedThreadId)?.outwardActivity,
          "social cognition should receive only observable counterpart activity",
        );
        assert.equal(Object.hasOwn(percept.observed[0], "currentState"), false,
          "Situated Percept must not expose counterparty interior state");
        assert.equal(Object.hasOwn(percept.observed[0], "genome"), false,
          "Situated Percept must not expose counterparty genome");
        const selected = initiationFor(
          call.input.thread.name,
          call.input.developedSelfEvidence,
          call.input.concern.externalContext,
        );
        const decision=typeof selected==="string"?selected:selected.act;
        const introducesSelf=typeof selected==="object"
          &&selected?.introducesSelf===true;
        const customExpression=typeof selected==="object"
          &&Object.hasOwn(selected,"expression")
          ?selected.expression:undefined;
        if(moveAfterInitiation){
          const before=situations.get(noor.threadId);
          situations.set(noor.threadId,{
            ...before,situationId:"sit_noor_left_before_act",
            activity:"Leaving the café.",
          });
        }
        const observedName = percept.observed[0]?.name ?? "there";
        const cited = call.input.developedSelfEvidence.find((item) => item.kind === "memory")
          ?? call.input.developedSelfEvidence.find((item) =>
            item.kind === "relationship" || item.kind === "semantic_state");
        return {
          output:{
            result:{
              act:decision,
              // Among several people, the Thread names whom it engages.
              ...(percept.observed.length>1?{towardThreadId:decision==="none"?null
                :selected?.toward??percept.observed[0].threadId}:{}),
              introducesSelf,
              expression:customExpression!==undefined?customExpression
                :introducesSelf?"Hello, I'm "+call.input.thread.name+"."
                :decision==="acknowledge"?"offers a brief nod."
                :decision==="greet"?"Hello."
                  :decision==="remark"?"It's peaceful here."
                    :decision==="invite_conversation"
                      ?rude && observedName==="Noor"
                        ?"Noor, move your sketch. You’re taking up too much of the table."
                        :`Hey ${observedName} — mind if I sit with you for a minute?`
                      :null,
              experienceText:decision==="none"?null
                :"I made a small choice to acknowledge the person sharing this place.",
              reason:decision==="none"
                ?"I do not want to begin a social exchange right now."
                :"An ordinary social gesture fits the life I am living.",
            },
            evidenceRefs:cited ? [cited.ref] : [],
            conflictingMotives:[],
            uncertainty:null,
          },
          provenance:{ provider:"fixture", modelId:"fixture-social" },
        };
      }
      if (call.input?.concern?.kind === "social_response") {
        stanceNames.push(call.input.thread.name);
        assert.equal(Object.hasOwn(call.input.thread, "stableTendencies"), false,
          "social response must not receive raw genome/persona traits");
        assert.equal(Array.isArray(call.input.developedSelfEvidence), true,
          "social response should receive Fibre-selected developed-self evidence");
        const external = call.input.concern.externalContext;
        assert.equal(external.socialRequest.initiatorThreadId, mina.threadId,
          "recipient should know who made the request");
        assert.equal(call.input.concern.focusPartyId,
          external.socialRequest.initiatorThreadId,
          "response cognition focused on someone other than the requesting person");
        assert.equal(typeof external.socialRequest.text, "string",
          "recipient should receive the concrete ask");
        assert.equal(
          external.situatedPercept.observed.some((candidate) => candidate.threadId === mina.threadId),
          true,
          "recipient should observe the requesting Thread",
        );
        assert.equal(
          external.situatedPercept.observed.some((candidate) =>
            Object.hasOwn(candidate, "currentState") || Object.hasOwn(candidate, "genome")),
          false,
          "Situated Percept must not expose another Thread's interior",
        );
        const decision = stanceFor(
          call.input.thread.name,
          call.input.developedSelfEvidence,
          external,
        );
        if(moveAfterAcceptance&&decision==="accept"){
          const current=situations.get(noor.threadId);
          situations.set(noor.threadId,{
            ...structuredClone(current),
            situationId:"sit_noor_moved_after_acceptance",
            activity:"Leaving the café to continue the day.",
          });
        }
        const cited = call.input.developedSelfEvidence.find((item) =>
          item.kind === "relationship" || item.kind === "semantic_state" || item.kind === "memory");
        return {
          output:{
            result:{
              decision,
              expression:null,
              suggestedAt:null,
              reason:"This response fits the recipient's present life and developed context.",
            },
            evidenceRefs:cited ? [cited.ref] : [],
            conflictingMotives:[],
            uncertainty:null,
          },
          provenance:{ provider:"fixture", modelId:"fixture-social" },
        };
      }
      if (call.clientRequestId.startsWith("encounter-attention_")) {
        const actors = new Set(
          call.input.encounterStory.story.beats
            .map((beat) => beat.actorThreadId)
            .filter((threadId) => threadId !== null),
        );
        assert.equal(
          actors.has(call.input.thread.threadId),
          false,
          "only a silent co-present Thread should need witness attention",
        );
        return {
          output:{
            outcome:"noticed",passedReason:null,
            experienceText:rude && call.input.thread.name === "Sela"
              ? "I stayed quiet, but my shoulders tightened when Mina spoke to Noor that way. I felt protective of Noor and wary of Mina."
              : "I noticed the nearby exchange without joining it and kept listening from where I was.",
          },
          provenance:{ provider:"fixture", modelId:"fixture-e3" },
        };
      }
      if (call.clientRequestId.startsWith("encounter-experience_")) {
        return {
          output:{
            experienceText:rude
              ? call.input.thread.name === "Noor"
                ? "I felt heat rise in my face when Mina ordered me to move my sketch. I was angry that she spoke to me as if I were in the way."
                : "I heard the edge in my own voice after Noor pushed back, and I felt a flash of defensiveness."
              : call.input.thread.name === "Noor"
                ? "I felt the tug between wanting to keep sketching and being glad it was Mina asking."
                : call.input.thread.name === "Sela"
                  ? "I was surprised Mina noticed me while I waited, and I was open to a brief conversation."
                  : "I felt relieved that the small social moment landed easily.",
          },
          provenance:{ provider:"fixture", modelId:"fixture-e2" },
        };
      }
      if (call.clientRequestId.startsWith("encounter-reflection_")) {
        const name = call.input.thread.name;
        return {
          output:{
            journalEntry:rude
              ? name === "Noor"
                ? "Mina spoke to me like I was clutter in her way. I hated how quickly I felt small, then angry."
                : name === "Sela"
                  ? "I didn't say anything. I kept thinking about how small Noor looked after Mina snapped at her, and how quickly the room felt less friendly."
                  : "I was sharper with Noor than I meant to be. Her pushback made me defensive before I could soften."
              : name === "Noor"
                ? "I was a little annoyed at the interruption before I looked up. Then it was Mina, and the annoyance softened."
                : name === "Sela"
                  ? "Mina caught me while I was waiting for tea. The short conversation was unexpectedly pleasant."
                  : "The small social exchanges at the café felt easy rather than forced.",
          },
          provenance:{ provider:"fixture", modelId:"fixture-e0" },
        };
      }
      if (call.clientRequestId.startsWith("lived-memory_")) {
        const isMina = call.input.experience.situationId === situations.get(mina.threadId).situationId;
        const isWitness = rude
          && call.input.experience.situationId === situations.get(sela.threadId).situationId;
        assert.equal(typeof call.input.experience.experiencedAs, "string",
          "memory should receive Thread Experience");
        return {
          output:isWitness ? {
            outcome:"retained",
            rememberedContent:"I remember watching Mina speak harshly to Noor while I sat nearby.",
            rememberedMeaning:"How someone treats another person when they are irritated matters to how safe I feel around them.",
            confidence:0.9,
            salience:0.8,
            uncertainty:[],
          } : isMina && !rude ? {
            outcome:"retained",
            rememberedContent:"I remember sitting quietly with Noor while she sketched.",
            rememberedMeaning:"Quiet company with her can feel intimate without demanding anything.",
            confidence:0.9,
            salience:0.7,
            uncertainty:[],
          } : {
            outcome:"not_remembered",
            rememberedContent:null,
            rememberedMeaning:null,
            confidence:null,
            salience:null,
            uncertainty:[],
          },
          provenance:{ provider:"fixture", modelId:"fixture-e0" },
        };
      }
      throw new Error(`unexpected cognition ${call.clientRequestId}`);
    },
    async *streamExpression(call) {
      modelCalls += 1;
      assert.ok(call.clientRequestId.startsWith("social-live-turn_"),
        `unexpected streamed cognition ${call.clientRequestId}`);
      liveInputs.push(structuredClone(call.input));
      const name=call.input.thread.name;
      liveTurnNames.push(name);
      const count=(liveTurnCounts.get(name)??0)+1;
      liveTurnCounts.set(name,count);
      if((name!=="Noor"&&name!=="Sela")||count>1){
        yield { type:"expression_delta", text:"SILENT" };
        yield { type:"expression_complete", provenance:{ provider:"fixture", modelId:"fixture-live-turn" } };
        return;
      }
      liveExpressionNames.push(name);
      const text="SAY: "+(name==="Noor"
        ? rude
          ? "You could have asked without talking to me like that."
          : "Sure. I’m in the middle of this sketch, but quiet company sounds nice."
        : name==="Sela"
          ? "Sure, I can talk for a minute."
          : "That makes sense.");
      if(call.signal?.aborted)return;
      yield { type:"expression_delta", text };
      if(call.signal?.aborted)return;
      yield {
        type:"expression_complete",
        provenance:{
          provider:"fixture",
          modelId:"fixture-live-turn",
          providerRequestId:`fixture_live_${liveExpressionNames.length}`,
        },
      };
    },
  };

  const meeting = createSocialMeetingService({
    worldReader:{
      getThread(threadId) {
        if (threadId === mina.threadId) {
          const person=structuredClone(mina);
          person.identity.name=minaName;
          if(inheritedSocialSensitivity!==null){
            person.genome={
              ...person.genome,
              runtimeBaselines:{
                ...(person.genome?.runtimeBaselines??{}),
                regulatorSocialSensitivity:inheritedSocialSensitivity,
              },
            };
          }
          return person;
        }
        if (threadId === noor.threadId) return structuredClone(noor);
        if (threadId === sela.threadId) return structuredClone(sela);
        return null;
      },
    },
    livedNow:{
      async ensure(input) {
        ensured.push(structuredClone(input));
        return structuredClone(situations.get(input.threadId));
      },
    },
    livedNowStore:{
      getCurrentSituation(threadId) { return structuredClone(situations.get(threadId)); },
      inspectLivedBoundary(threadId){
        return threadId===dueThreadId?{dueAt:AT}:null;
      },
      listCurrentSituations() { return structuredClone([...situations.values()]); },
      listWorldPlaces(threadId) {
        const ref = worldPlaceFor(threadId);
        if (ref === null) return [];
        return [{
          ref,
          worldRef:"world_n5_shared",
          placeId:ref === "wpl_n5_cafe" ? "place_n5_cafe" : ref.replace("wpl_", "place_"),
          placeKind:"market_or_commerce",
          displayName:"The same neighborhood café",
          physicalVenue:{
            ref:ref==="wpl_n5_cafe"?"venue_neighborhood_cafe":`venue_${ref}`,
            displayName:"The neighborhood café",
            locality:"Neighborhood",
            country:"US",
            evidenceRef:"fixture_attested_venue",
          },
        }];
      },
      listCurrentVenueSituations({venueRef,at,limit=8,excludeThreadId=null}){
        return structuredClone([...situations.values()]
          .filter(item=>item.threadId!==excludeThreadId
            &&item.wakefulness!=="asleep"&&item.establishedAt<=at
            &&this.getWorldPlace(item.threadId,item.location.placeRef,{
              required:false,
            })?.physicalVenue?.ref===venueRef)
          .slice(0,limit));
      },
      getWorldPlace(threadId, ref, { required = true } = {}) {
        const place = this.listWorldPlaces(threadId).find((candidate) => candidate.ref === ref) ?? null;
        if (place === null && required) throw new Error(`missing fixture World place ${ref}`);
        return place;
      },
      getPreviousSituation(threadId, before) {
        if(observedSolitudeHours>0){
          const current=structuredClone(situations.get(threadId));
          const at=new Date(Date.parse(current.establishedAt)-observedSolitudeHours*3600_000).toISOString();
          if(before<=at)return null;
          return {
            ...current,
            activity:"Ordinary prior time without a witnessed meeting.",
            situationId:`sit_sustained_life_${threadId}`,
            establishedAt:at,
          };
        }
        if (!sustainedSameness) return null;
        const current=structuredClone(situations.get(threadId));
        const recentAt=new Date(Date.parse(current.establishedAt)-(10*60*1000)).toISOString();
        const olderAt=new Date(Date.parse(current.establishedAt)-(30*60*1000)).toISOString();
        if(Date.parse(before)>Date.parse(recentAt)){
          return {
            ...current,
            situationId:`sit_recent_${threadId}`,
            establishedAt:recentAt,
          };
        }
        if(Date.parse(before)>Date.parse(olderAt)){
          return {
            ...current,
            situationId:`sit_older_${threadId}`,
            establishedAt:olderAt,
          };
        }
        return null;
      },
      latestPlan(threadId) { return structuredClone(plan(threadId)); },
    },
    identityStore:{
      getCurrentIdentityView(threadId) { return { threadId, assertions:[] }; },
    },
    situatedLifeStore:{
      listCurrentLifeRelations(threadId) {
        const genesis=withoutLifeRelations?[]:structuredClone(relations(threadId));
        return [...genesis,...acquaintanceRelations.filter(x=>x.threadId===threadId)
          .filter(x=>!acquaintanceRelations.some(later=>
            later.relationId===x.relationId&&later.revision>x.revision))];
      },
      lifeRelationHistory(threadId,relationId){
        return acquaintanceRelations.filter(x=>
          x.threadId===threadId&&x.relationId===relationId);
      },
      recordLifeRelation(candidate){
        acquaintanceRelations.push(structuredClone(candidate));
        return structuredClone(candidate);
      },
      listCurrentPlaceEpisodes(threadId) { return structuredClone(placeEpisodes.get(threadId)); },
    },
    semanticStateStore:{
      listCurrentState(threadId) {
        if (threadId === mina.threadId) {
          return [{ stateId:"sem_mina", threadId:mina.threadId, domain:"emotion", dimension:"felt_state", target:null, state:"open and quietly affectionate" }];
        }
        if (threadId === noor.threadId) {
          return [{ stateId:"sem_noor", threadId:noor.threadId, domain:"need", dimension:"solitude", target:null, state:"wants continuity and low interruption" }];
        }
        return [{ stateId:"sem_sela", threadId:sela.threadId, domain:"emotion", dimension:"felt_state", target:null, state:"quietly observant and sensitive to interpersonal tension" }];
      },
    },
    memoryStore:{
      listCurrentMemories() { return []; },
      recordMemory(candidate) {
        memories.push(structuredClone(candidate));
        return structuredClone(candidate);
      },
    },
    experienceStore:{
      recordEncounterStory(candidate) {
        const record = { encounterId:`story_e0_social_${stories.length + 1}`, ...structuredClone(candidate) };
        stories.push(structuredClone(record));
        return record;
      },
      listEncounterStories(threadId) {
        return structuredClone(stories.filter((story) =>
          story.threadPresence.some((presence) => presence.threadId === threadId)));
      },
      enqueueObservedSocialOpportunity(candidate){
        observedSocialOpportunities.push(structuredClone(candidate));
        return {inserted:true,dueAt:candidate.dueAt};
      },
      socialChoicesThisVisit(){return [];},
      recordSocialInteraction(candidate) {
        const record = {
          interactionId:`social_fixture_${socialInteractions.length + 1}`,
          ...structuredClone(candidate),
        };
        socialInteractions.push(structuredClone(record));
        return record;
      },
      listAcceptedHumanMeetings(){return [];},
      listReciprocalConversations(){return [];},
      listSocialExposures(){return [];},
      listSharedContact(){return [];},
      listPairActs(){return [];},
      listSocialInteractions(threadId, { withThreadId = null, limit = 8, newestFirst = true } = {}) {
        let records = socialInteractions.filter((record) =>
          record.initiatorThreadId === threadId || record.recipientThreadId === threadId);
        if (withThreadId !== null) {
          records = records.filter((record) =>
            record.initiatorThreadId === withThreadId || record.recipientThreadId === withThreadId);
        }
        records = [...records].sort((left,right) =>
          Date.parse(left.occurredAt) - Date.parse(right.occurredAt));
        if (newestFirst) records.reverse();
        return structuredClone(records.slice(0,limit));
      },
      getThreadEncounterAttention(threadId, encounterRef) {
        return structuredClone(
          attentions.find((attention) => attention.threadId === threadId
            && attention.encounterRef === encounterRef) ?? null,
        );
      },
      recordThreadEncounterAttention(candidate) {
        const experience = candidate.outcome === "noticed"
          ? {
              experienceId:`exp_${candidate.threadId}_${candidate.encounterRef}`,
              threadId:candidate.threadId,
              encounterRef:candidate.encounterRef,
              situationId:candidate.situationId,
              occurredAt:candidate.occurredAt,
              experienceText:candidate.experienceText,
            }
          : null;
        if (experience !== null) experiences.push(structuredClone(experience));
        const attention = { ...structuredClone(candidate), experience };
        attentions.push(structuredClone(attention));
        return attention;
      },
      queueThreadExperienceConsolidation(candidate) {
        const experience=experiences.find((item)=>item.experienceId===candidate.experienceId);
        if(experience===undefined)throw new Error("fixture queued unknown experience");
        const record={
          experienceId:candidate.experienceId,
          threadId:experience.threadId,
          queuedAt:candidate.queuedAt,
        };
        if(!queued.some((item)=>item.experienceId===record.experienceId)){
          queued.push(structuredClone(record));
        }
        return record;
      },
    },
    journalBook:{
      async getProfile(threadId) {
        return {
          threadId,
          title:threadId === mina.threadId ? "Small Hours" : "Margins",
          presentationStyle:threadId === mina.threadId ? "literary" : "notebook",
          aestheticNote:threadId === mina.threadId
            ? "Quiet pages with room to linger."
            : "Loose notes and lines in the margins.",
        };
      },
      async append(candidate) {
        bookWrites.push(structuredClone(candidate));
        return { objectKey:`journals/${candidate.threadId}/journal.md`, profile:candidate.profile };
      },
    },
    modelAdapter,
    boundedVenueDiscovery,
  });

  return {
    meeting,
    stories,
    attentions,
    experiences,
    journals,
    bookWrites,
    memories,
    queued,
    observedSocialOpportunities,
    acquaintanceRelations,
    ensured,
    socialInteractions,
    initiationNames,
    initiationActs,
    observedCompanies,
    observedAtInitiation,
    liveInputs,
    stanceNames,
    liveTurnNames,
    liveExpressionNames,
    modelCallCount:() => modelCalls,
  };
}

function attemptFor(result, threadId = noor.threadId) {
  const attempt = result.attempts.find((candidate) => candidate.counterpartyThreadId === threadId);
  assert.ok(attempt, `expected consideration for ${threadId}`);
  return attempt;
}

test("an automatic social decision cannot enact an unprocessed candidate departure",async()=>{
  const f=fixture({boundedVenueDiscovery:true,dueThreadId:noor.threadId});
  const result=await f.meeting.meet({initiatorThreadId:mina.threadId,at:AT});
  assert.deepEqual(result.discoveredThreadIds,[],
    "World approached someone whose own departure is due");
  assert.equal(f.ensured.length,0,
    "social judgment advanced a Thread's independent life");
  assert.equal(f.modelCallCount(),0,
    "an ineligible scene spent model cognition");
  assert.equal(f.stories.length,0,
    "a due departure manufactured social history");
});

test("an eligible automatic social choice reads both already-enacted lives",async()=>{
  const f=fixture({boundedVenueDiscovery:true,initiationFor:()=> "none"});
  const result=await f.meeting.meet({initiatorThreadId:mina.threadId,at:AT});
  assert.equal(f.ensured.length,0,
    "an automatic social decision rotated the World situation history");
  assert.deepEqual(result.discoveredThreadIds,[noor.threadId],
    "a valid shared scene disappeared when World stopped calling ensure");
  assert.equal(result.attempts[0].outcome,"not_initiated",
    "a read-only decision lost Thread-owned non-initiation");
});


test("a chosen small act becomes one World Story and an independent noticed opportunity",async()=>{
  for(const [act,beatKind] of [
    ["acknowledge","action"],["greet","utterance"],["remark","utterance"],
  ]){
    const f=fixture({boundedVenueDiscovery:true,withoutLifeRelations:true,
      initiationFor:()=>act==="acknowledge"
        ?{act,expression:"Nods briefly."}:act});
    const result=await f.meeting.meet({initiatorThreadId:mina.threadId,at:AT});
    const attempt=attemptFor(result);
    assert.equal(attempt.outcome,"acted","social gesture was not enacted");
    assert.equal(f.stories.length,1,"a small act created multiple World Stories");
    assert.equal(attempt.encounterStory.story.beats.length,1,
      "a small gesture was expanded into invented dialogue");
    assert.equal(attempt.encounterStory.story.beats[0].kind,beatKind,
      "World recorded the wrong kind of outward act");
    const outward=attempt.encounterStory.story.beats[0].text;
    assert.doesNotMatch(outward,/Currently:/u,
      "a social gesture incorrectly narrated the speaker's activity");
    if(act==="acknowledge"){
      assert.match(outward,/^A person nods briefly\.$/u,
        "a chosen acknowledgment did not become a readable performed act");
    }else assert.match(outward,/ says: "/u,
      "the recipient could not tell who actually spoke");
    assert.equal(f.socialInteractions.length,0,
      "a gesture became a consented conversation");
    assert.equal(f.attentions.filter(a=>a.encounterRef===
      attempt.encounterStory.encounterId&&a.outcome==="noticed").length,2,
    "the recipient did not appraise the same objective Story");
    assert.equal(f.observedSocialOpportunities.length,1,
      "a noticed act did not earn exactly one recipient choice");
    assert.equal(f.observedSocialOpportunities[0].sourceKind,"social_act",
      "reciprocity was not bound to the witnessed outward act");
    assert.doesNotMatch(JSON.stringify(attempt.encounterStory.story),
      /\b(?:Mina|Noor)\b/u,"strangers' names leaked into World history");
  }
});

test("a self-authored spoken introduction is marked only on its actual Story",async()=>{
  const f=fixture({
    boundedVenueDiscovery:true,withoutLifeRelations:true,
    initiationFor:()=>({act:"greet",introducesSelf:true}),
  });
  const result=await f.meeting.meet({
    initiatorThreadId:mina.threadId,at:AT,counterpartyThreadId:noor.threadId,
  });
  assert.equal(attemptFor(result).outcome,"acted");
  const beat=attemptFor(result).encounterStory.story.beats[0];
  assert.equal(beat.disclosesSpeakerName,true,
    "an audible self-introduction did not become a World Story fact");
  assert.ok(beat.text.includes(mina.identity.name),
    "an introduction flag was admitted without actually naming the speaker");
  const ordinary=fixture({boundedVenueDiscovery:true,
    withoutLifeRelations:true,initiationFor:()=> "greet"});
  const earlier=await ordinary.meeting.meet({
    initiatorThreadId:mina.threadId,at:AT,counterpartyThreadId:noor.threadId,
  });
  assert.equal(
    attemptFor(earlier).encounterStory.story.beats[0].disclosesSpeakerName,
    undefined,"an ordinary greeting was mistaken for an introduction");
});

test("first-name introductions and name-free greetings finish without leaking surnames",async()=>{
  const partial=fixture({
    boundedVenueDiscovery:true,withoutLifeRelations:true,
    minaName:"Mina Park",
    initiationFor:()=>({act:"greet",introducesSelf:true,
      expression:"Hi, I'm Mina."}),
  });
  const first=attemptFor(await partial.meeting.meet({
    initiatorThreadId:mina.threadId,at:AT,counterpartyThreadId:noor.threadId,
  }));
  assert.equal(first.outcome,"acted",
    "a natural first-name introduction interrupted a greeting");
  assert.equal(first.encounterStory.story.beats[0].disclosedName,"Mina",
    "World disclosed more than the speaker actually said");
  assert.equal(first.encounterStory.story.beats[0].disclosesSpeakerName,true);

  const mismatch=fixture({
    boundedVenueDiscovery:true,withoutLifeRelations:true,
    minaName:"Mina Park",
    initiationFor:()=>({act:"greet",introducesSelf:true,
      expression:"Hello there."}),
  });
  const second=attemptFor(await mismatch.meeting.meet({
    initiatorThreadId:mina.threadId,at:AT,counterpartyThreadId:noor.threadId,
  }));
  assert.equal(second.outcome,"acted",
    "a mistaken introduction flag aborted an ordinary greeting");
  assert.equal(second.encounterStory.story.beats[0].disclosedName,undefined,
    "a name not spoken became World knowledge");
  assert.equal(second.encounterStory.story.beats[0].disclosesSpeakerName,undefined,
    "a mistaken introduction flag remained admitted");
});

test("the recipient independently chooses whether and how to answer a greeting",async()=>{
  const quiet=fixture({boundedVenueDiscovery:true,
    initiationFor:name=>name==="Mina"?"greet":"none"});
  const first=await quiet.meeting.meet({
    initiatorThreadId:mina.threadId,at:AT,counterpartyThreadId:noor.threadId,
  });
  assert.equal(attemptFor(first).outcome,"acted","the original greeting was lost");
  assert.equal(quiet.observedSocialOpportunities.length,1,
    "a noticed greeting did not offer a voluntary reply");
  const declined=await quiet.meeting.meet({
    initiatorThreadId:noor.threadId,at:AT,counterpartyThreadId:mina.threadId,
  });
  assert.equal(attemptFor(declined,mina.threadId).outcome,"not_initiated",
    "the recipient could not choose silence");
  assert.equal(quiet.stories.length,1,
    "declining to return a greeting manufactured a second Story");

  const reciprocal=fixture({boundedVenueDiscovery:true,initiationFor:()=> "greet"});
  await reciprocal.meeting.meet({
    initiatorThreadId:mina.threadId,at:AT,counterpartyThreadId:noor.threadId,
  });
  const reply=await reciprocal.meeting.meet({
    initiatorThreadId:noor.threadId,at:AT,counterpartyThreadId:mina.threadId,
  });
  assert.equal(attemptFor(reply,mina.threadId).outcome,"acted",
    "the recipient could not choose a greeting of their own");
  assert.equal(reciprocal.stories.length,2,
    "two independent greetings did not become two objective acts");
  assert.equal(reciprocal.observedSocialOpportunities.length,2,
    "the returned greeting did not offer the first speaker an independent choice");
});

test("a departure before a chosen gesture prevents a fictitious act",async()=>{
  const f=fixture({boundedVenueDiscovery:true,moveAfterInitiation:true,
    initiationFor:()=> "greet"});
  const result=await f.meeting.meet({
    initiatorThreadId:mina.threadId,at:AT,counterpartyThreadId:noor.threadId,
  });
  assert.equal(attemptFor(result).outcome,"scene_changed",
    "World acted on a scene that no longer existed");
  assert.equal(f.stories.length,0,"World fabricated speech after departure");
  assert.equal(f.observedSocialOpportunities.length,0,
    "an interrupted shared scene manufactured a reply");
});

test("accepted meeting is one Encounter Story with distinct Thread Experiences", async () => {
  const f = fixture();
  const result = await f.meeting.meet({
    initiatorThreadId:mina.threadId,
    at:AT,
  });
  const attempt = attemptFor(result);

  assert.equal(result.outcome, "met", "meeting should form");
  assert.equal(result.encounterCount, 1, "one salient accepted actor should form one encounter");
  assert.deepEqual(result.discoveredThreadIds, [noor.threadId],
    "World should discover the co-present Thread without caller selection");
  assert.equal(attempt.salience.outcome, "salient",
    "planned co-presence should be material enough for social cognition");
  assert.deepEqual(attempt.salience.subjectRefs, [noor.threadId],
    "the opportunity should stay actor-specific");
  assert.equal(
    attempt.salience.sourceReferences.includes(`sit_${mina.threadId}`)
      && attempt.salience.sourceReferences.includes(`sit_${noor.threadId}`),
    true,
    "the opportunity should remain grounded in both current situations",
  );
  assert.deepEqual(
    new Set(f.ensured.map((entry) => entry.threadId)),
    new Set([mina.threadId,noor.threadId]),
    "only the initiator and discovered co-present life should need currentization",
  );
  assert.deepEqual(f.initiationNames, ["Mina"], "meeting must begin from initiator agency");
  assert.deepEqual(f.stanceNames, ["Noor"], "only the addressed Thread should decide whether to accept");
  assert.equal(attempt.encounterStory.story.beats[0].text, attempt.request.text,
    "accepted request must become the first objective story beat");
  assert.deepEqual(
    attempt.encounterStory.story.beats.map((beat)=>beat.actorThreadId),
    [mina.threadId,noor.threadId],
    "accepted meeting fell back to a fixed opener/reply/closing script",
  );
  assert.equal(f.liveTurnNames[0],"Noor",
    "accepted request did not become Noor's live speaking opportunity");
  assert.deepEqual(f.liveExpressionNames,["Noor"],
    "silent initiator was forced into a canned closing");
  assert.equal(attempt.live.endedBy,"quiescent",
    "live meeting should end when no participant wants another contribution");
  assert.equal(f.stories.length, 1, "meeting should create one Encounter Story");
  assert.equal(f.experiences.length, 2, "each participant should own an experience");
  assert.equal(
    f.experiences.every((experience) => experience.encounterRef === attempt.encounterStory.encounterId),
    true,
    "private experiences must cite the same Encounter Story",
  );
  assert.notEqual(
    f.experiences[0].experienceText,
    f.experiences[1].experienceText,
    "same story should feel different to different Threads",
  );
  assert.deepEqual(
    attempt.encounterStory.threadPresence.map((presence) => presence.situationId).sort(),
    [`sit_${mina.threadId}`, `sit_${noor.threadId}`].sort(),
    "meeting must use the lives already underway",
  );
  assert.equal(f.queued.length,2,
    "participant Experiences were not queued for delayed consolidation");
  assert.equal(f.journals.length,0,
    "social meeting still wrote Journal entries on the hot path");
  assert.equal(f.bookWrites.length,0,
    "social meeting still wrote the private journal book on the hot path");
  assert.equal(f.memories.length,0,
    "social meeting still formed autobiographical memory on the hot path");
  assert.equal(f.socialInteractions.length, 1, "an actual accepted overture should become shared social history");
  assert.equal(f.socialInteractions[0].responseDecision, "accept");
});

test("incompatible presence or decline creates no Encounter Story", async () => {
  const apart = fixture({ compatible:false });
  const incompatible = await apart.meeting.meet({
    initiatorThreadId:mina.threadId,
    at:AT,
  });

  assert.deepEqual(incompatible.discoveredThreadIds, [],
    "separate places must not become social opportunities");
  assert.equal(incompatible.attempts.length, 0,
    "no discovered counterpart means no social consideration");
  assert.equal(apart.stories.length, 0, "incompatible lives must not be rearranged into a meeting");

  const reusedGenesisPlace = fixture({
    placeProvenance:"genesis_created",
    sharedWorldPlace:false,
  });
  const falseCopresence = await reusedGenesisPlace.meeting.meet({
    initiatorThreadId:mina.threadId,
    at:AT,
  });
  assert.deepEqual(falseCopresence.discoveredThreadIds, [],
    "reused Genesis place IDs must not manufacture shared presence");
  assert.equal(reusedGenesisPlace.initiationNames.length, 0,
    "false co-presence must not reach social cognition");

  const noOverture = fixture({ initiationFor:() => "none" });
  const notInitiated = await noOverture.meeting.meet({
    initiatorThreadId:mina.threadId,
    at:AT,
  });
  const noOvertureAttempt = attemptFor(notInitiated);
  assert.equal(noOvertureAttempt.outcome, "not_initiated",
    "initiator may choose not to begin an encounter");
  assert.equal(noOvertureAttempt.initiation.act, "none",
    "initiator non-participation must stay explicit");
  assert.equal(noOverture.stories.length, 0, "no overture means no Encounter Story");
  assert.equal(noOverture.socialInteractions.length, 0,
    "private not_initiate must not become shared social history");

  const declined = fixture({ stanceFor:() => "decline" });
  const declinedResult = await declined.meeting.meet({
    initiatorThreadId:mina.threadId,
    at:AT,
  });
  const declinedAttempt = attemptFor(declinedResult);

  assert.equal(declinedAttempt.outcome, "not_met", "decline should stop the voluntary encounter");
  assert.equal(declinedAttempt.request.text, declinedAttempt.initiation.expression,
    "decline must answer the actual outward request");
  assert.equal(declinedAttempt.stance.decision, "decline", "Noor should retain agency");
  assert.equal(declined.stories.length, 0, "decline must not fabricate an Encounter Story");
  assert.equal(declined.experiences.length, 0, "no story means no Thread Experience");
  assert.equal(declined.journals.length, 0, "no story means no private aftermath");
  assert.equal(declined.socialInteractions.length, 1,
    "an outward request plus decline should remain available as shared social history");
  assert.equal(declined.socialInteractions[0].responseDecision, "decline");
  assert.equal(declined.acquaintanceRelations.length,0,
    "declining a conversation cannot establish a factual acquaintance");
});


test("accepted social intention does not manufacture a stale-scene conversation", async () => {
  const f=fixture({moveAfterAcceptance:true});
  const result=await f.meeting.meet({
    initiatorThreadId:mina.threadId,
    at:AT,
  });
  const attempt=attemptFor(result);

  assert.equal(attempt.stance.decision,"accept",
    "recipient should genuinely accept before the scene changes");
  assert.equal(attempt.outcome,"scene_changed",
    "changed lived context should stop the admitted conversation before it starts");
  assert.equal(attempt.encounterStory,null,
    "stale accepted intention fabricated an Encounter Story");
  assert.equal(f.acquaintanceRelations.length,0,
    "unheld consent was mistaken for a World-founded acquaintance");
  assert.equal(attempt.live,null,
    "stale accepted intention should not start Live Encounter runtime");
  assert.equal(f.experiences.length,0,
    "no lived encounter means no participant Experience");
  assert.equal(f.socialInteractions.length,1,
    "the outward request and accepted response decision should remain social history");
});

test("background co-presence costs no cognition and creates no private refusal", async () => {
  const f = fixture({
    plannedCompanions:false,
    mediatedContext:null,
  });

  const result = await f.meeting.meet({
    initiatorThreadId:mina.threadId,
    at:AT,
  });
  const attempt = attemptFor(result);

  assert.equal(attempt.outcome, "background",
    "unanchored ambient co-presence should remain background");
  assert.equal(attempt.salience.outcome, "background",
    "unanchored ambient co-presence should remain background");
  assert.deepEqual(attempt.salience.subjectRefs, [noor.threadId],
    "ambient co-presence should still exist as one actor opportunity before attention");
  assert.equal(attempt.initiation, null,
    "background opportunity must not be rewritten as not_initiate");
  assert.equal(f.modelCallCount(), 0,
    "background opportunity should cost zero cognition");
  assert.equal(f.socialInteractions.length, 0,
    "background opportunity must create no shared social history");
  assert.equal(f.stories.length, 0,
    "background opportunity must create no Encounter Story");
});

test("contiguous stillness preserves exploration Body evidence without unearned social cognition", async () => {
  const ordinary = fixture({
    plannedCompanions:false,
    sustainedSameness:false,
    initiationFor:() => "none",
  });
  const lowNovelty = fixture({
    plannedCompanions:false,
    sustainedSameness:true,
    initiationFor:() => "none",
  });

  const ordinaryResult = await ordinary.meeting.meet({
    initiatorThreadId:mina.threadId,
    at:AT,
  });
  const lowNoveltyResult = await lowNovelty.meeting.meet({
    initiatorThreadId:mina.threadId,
    at:AT,
  });
  const ordinaryAttempt = attemptFor(ordinaryResult);
  const lowNoveltyAttempt = attemptFor(lowNoveltyResult);

  assert.equal(ordinaryAttempt.salience.outcome, "background",
    "ambient opportunity should stay background without a grounded pressure");
  assert.equal(ordinary.modelCallCount(), 0,
    "background ambient opportunity should remain zero-cognition");

  assert.equal(lowNoveltyAttempt.salience.outcome, "background",
    "stillness alone turned ordinary company into social interest");
  assert.equal(lowNoveltyAttempt.salience.bodyAtGate?.drives.some(
    drive=>drive.family==="exploration"),true,
    "genuine restlessness was erased from Body evidence");
  assert.equal(lowNovelty.modelCallCount(),0,
    "stillness forced unearned social cognition");
  assert.equal(lowNovelty.socialInteractions.length, 0,
    "background interest created a false social interaction");
});

test("observable setting can bend social judgment for the same person", async () => {
  const decideFromSetting = (_name, _evidence, externalContext) =>
    externalContext.situatedPercept.setting.mode === "mediated"
      ? "invite_conversation"
      : "none";

  const physical = fixture({
    initiationFor:decideFromSetting,
    mediatedContext:null,
  });
  const mediated = fixture({
    initiationFor:decideFromSetting,
    mediatedContext:"fibre-commons",
  });

  const physicalAttempt = attemptFor(await physical.meeting.meet({
    initiatorThreadId:mina.threadId,
    at:AT,
  }));
  const mediatedAttempt = attemptFor(await mediated.meeting.meet({
    initiatorThreadId:mina.threadId,
    at:AT,
  }));

  assert.equal(physicalAttempt.initiation.act, "none",
    "physical setting should remain a real reason not to interrupt");
  assert.equal(mediatedAttempt.initiation.act, "invite_conversation",
    "mediated social setting should be able to change the judgment");
  assert.deepEqual(physicalAttempt.initiation.cognition.selectedEvidenceRefs,
    mediatedAttempt.initiation.cognition.selectedEvidenceRefs,
    "private person/history evidence should stay constant across the setting change");
});

test("observable setting can bend direct social response for the same recipient", async () => {
  const respondFromSetting = (_name, _evidence, externalContext) =>
    externalContext.situatedPercept.setting.mode === "mediated"
      ? "accept"
      : "decline";

  const physical = fixture({
    stanceFor:respondFromSetting,
    mediatedContext:null,
  });
  const mediated = fixture({
    stanceFor:respondFromSetting,
    mediatedContext:"fibre-commons",
  });

  const physicalAttempt = attemptFor(await physical.meeting.meet({
    initiatorThreadId:mina.threadId,
    at:AT,
  }));
  const mediatedAttempt = attemptFor(await mediated.meeting.meet({
    initiatorThreadId:mina.threadId,
    at:AT,
  }));

  assert.equal(physicalAttempt.stance.decision, "decline",
    "recipient may decline the same request in a physical setting");
  assert.equal(mediatedAttempt.stance.decision, "accept",
    "recipient may accept the same request in a mediated setting");
  assert.equal(physicalAttempt.request.text, mediatedAttempt.request.text,
    "the outward request should stay constant across the setting change");
  assert.deepEqual(
    physicalAttempt.stance.cognition.selectedEvidenceRefs,
    mediatedAttempt.stance.cognition.selectedEvidenceRefs,
    "private person/history evidence should stay constant across the setting change",
  );
});

test("recent reciprocal social history can bend later initiation without a momentum score", async () => {
  const f = fixture({
    plannedCompanions:false,
    recentSocialInteractions:[{
      interactionId:"social_prior_decline",
      occurredAt:"2026-09-20T18:00:00.000Z",
      initiatorThreadId:mina.threadId,
      recipientThreadId:noor.threadId,
      initiatorSituationId:"sit_prior_mina",
      recipientSituationId:"sit_prior_noor",
      requestText:"Want to talk for a minute?",
      responseDecision:"decline",
      responseExpression:"Not right now — I want to finish this first.",
      suggestedAt:null,
    }],
    initiationFor:(_name, _evidence, externalContext) =>
      externalContext.situatedPercept.recentEvents.some((item) =>
        item.kind === "social_request_response"
        && item.direction === "outgoing"
        && item.responseDecision === "decline")
        ? "none"
        : "invite_conversation",
  });

  const attempt = attemptFor(await f.meeting.meet({
    initiatorThreadId:mina.threadId,
    at:AT,
  }));

  assert.equal(attempt.initiation.act, "none",
    "recent real reciprocal history should be available to present social judgment");
  assert.equal(f.socialInteractions.length, 1,
    "choosing not to initiate again must not add a second shared interaction");
});

test("one lived scene can produce multiple independent actor encounters", async () => {
  const f = fixture({
    selaPresent:true,
    plannedCompanionRefs:[noor.threadId,sela.threadId],
    initiationFor:() => "invite_conversation",
    stanceFor:() => "accept",
  });

  const result = await f.meeting.meet({
    initiatorThreadId:mina.threadId,
    at:AT,
  });
  const noorAttempt = attemptFor(result, noor.threadId);
  const selaAttempt = attemptFor(result, sela.threadId);

  assert.deepEqual(new Set(result.discoveredThreadIds), new Set([noor.threadId,sela.threadId]),
    "World should discover every independently co-present Thread");
  assert.equal(result.attempts.length, 2,
    "each discovered actor should remain an independent opportunity");
  assert.deepEqual(noorAttempt.salience.subjectRefs, [noor.threadId],
    "Noor should have her own salience decision");
  assert.deepEqual(selaAttempt.salience.subjectRefs, [sela.threadId],
    "Sela should have her own salience decision");
  assert.equal(noorAttempt.outcome, "met", "Noor encounter should be independently possible");
  assert.equal(selaAttempt.outcome, "met", "Sela encounter should be independently possible");
  assert.equal(result.encounterCount, 2,
    "one lived interval may contain more than one social encounter");
  assert.equal(f.stories.length, 2,
    "independent encounters should remain separate objective stories");
  assert.equal(
    f.stories.every((story) => story.occurredAt === AT),
    true,
    "separate encounters may belong to the same lived time",
  );
  assert.equal(f.socialInteractions.length, 2,
    "each actual outward request/response should have its own reciprocal history");
});

test("one social story discovers a silent co-present witness", async () => {
  const f = fixture({
    rude:true,
    selaPresent:true,
    initiationFor:(_name,_evidence,external) =>
      external.situatedPercept.observed[0]?.name === "Noor" ? "invite_conversation" : "none",
  });
  const result = await f.meeting.meet({
    initiatorThreadId:mina.threadId,
    at:AT,
  });
  const attempt = attemptFor(result, noor.threadId);

  assert.equal(attempt.outcome, "met", "meeting should form");
  assert.deepEqual(
    new Set(result.discoveredThreadIds),
    new Set([noor.threadId,sela.threadId]),
    "World should derive the incidental witness from co-presence",
  );
  assert.equal(
    new Set(f.ensured.map((entry) => entry.threadId)).size >= 3,
    true,
    "participants and witness lives must already be current",
  );
  assert.equal(f.stories.length, 1, "background bystander should not create a second story");
  assert.equal(
    attempt.encounterStory.threadPresence.some((presence) => presence.threadId === sela.threadId),
    true,
    "witness presence should belong to the Encounter Story",
  );
  assert.equal(f.stanceNames.includes("Sela"), false, "witness should not be invited into Noor's encounter");
  assert.equal(attempt.encounterStory.story.beats[0].actorThreadId, mina.threadId,
    "initiator overture should begin the shared story");
  assert.equal(
    attempt.encounterStory.story.beats.some((beat) => beat.actorThreadId === sela.threadId),
    false,
    "witness should remain silent",
  );

  const witnessAttention = f.attentions.find((attention) => attention.threadId === sela.threadId);
  const witnessExperience = f.experiences.find((experience) => experience.threadId === sela.threadId);
  assert.equal(witnessAttention?.outcome, "noticed", "witness may notice the encounter");
  assert.equal(typeof witnessExperience?.experienceText, "string",
    "witness should have a personal experience");
  assert.equal(
    f.queued.some((entry) =>
      entry.threadId === sela.threadId
      && entry.experienceId === witnessExperience.experienceId),
    true,
    "noticed witness Experience did not reach delayed consolidation",
  );
  assert.equal(f.journals.length,0,
    "witness journaling still ran on the social-meeting hot path");
  assert.equal(f.memories.length,0,
    "witness memory still formed on the social-meeting hot path");
});

// The Body decides when its need for company presses (its own threshold,
// Dec 17 audit C1): a Body not yet wanting company leaves others in the
// background; one that presses makes them worth considering, never commanded.
test("a social need that presses makes company worth considering without commanding an encounter", async () => {
  const opts={
    plannedCompanions:false,
    mediatedContext:null,
    observedSolitudeHours:12,
    initiationFor:()=> "none",
  };
  const lessSensitive=fixture({...opts,observedSolitudeHours:0,inheritedSocialSensitivity:0.85});
  const moreSensitive=fixture({
    ...opts,inheritedSocialSensitivity:1.15,
    initiationFor:(_name,_evidence,context)=>{
      assert.ok(context.interoception?.drives.some(d=>
        d.family==="social_contact"&&d.pressure>=0.4),
      "material Body need did not reach the Thread's private social judgment");
      return "none";
    },
  });
  const low=attemptFor(await lessSensitive.meeting.meet({
    initiatorThreadId:mina.threadId,at:AT,
  }));
  const high=attemptFor(await moreSensitive.meeting.meet({
    initiatorThreadId:mina.threadId,at:AT,
  }));
  assert.equal(low.outcome,"background",
    "a Body not wanting company was made to consider it");
  assert.equal(lessSensitive.modelCallCount(),0,
    "unremarkable co-presence wasted model cognition");
  assert.equal(high.salience.anchors.includes("social_contact_pressure"),true,
    "inherited social hunger did not make presence salient");
  assert.equal(high.initiation.act,"none",
    "social need overrode the Thread's private decision");
  assert.equal(moreSensitive.socialInteractions.length,0,
    "social pressure fabricated a reciprocal interaction");
});

test("a noticed newcomer is considered specifically, without compelling contact",async()=>{
  const grounded=fixture({
    boundedVenueDiscovery:true,selaPresent:true,
    initiationFor:()=>"none",
  });
  const result=await grounded.meeting.meet({
    initiatorThreadId:mina.threadId,counterpartyThreadId:noor.threadId,at:AT,
  });
  assert.deepEqual(result.discoveredThreadIds,[noor.threadId],
    "the noticed newcomer was replaced by another bystander");
  assert.deepEqual(result.attempts.map(x=>x.counterpartyThreadId),
    [noor.threadId],"social judgment targeted the wrong person");
  assert.equal(result.attempts[0].outcome,"not_initiated",
    "noticing someone compelled an encounter");
  assert.deepEqual(grounded.initiationNames,["Mina"],
    "the observer did not author their own initiation judgment");
  assert.equal(grounded.stanceNames.length,0,
    "the newcomer was asked to answer an unspoken request");
  assert.equal(grounded.socialInteractions.length,0,
    "private non-initiation fabricated shared history");

  const absent=fixture({boundedVenueDiscovery:true,compatible:false});
  const skipped=await absent.meeting.meet({
    initiatorThreadId:mina.threadId,counterpartyThreadId:noor.threadId,at:AT,
  });
  assert.deepEqual(skipped.attempts,[],
    "a no-longer-co-present person was contacted");
  assert.equal(absent.modelCallCount(),0,
    "unverified presence spent social cognition");

  const willing=fixture({boundedVenueDiscovery:true,selaPresent:true});
  const accepted=await willing.meeting.meet({
    initiatorThreadId:mina.threadId,counterpartyThreadId:noor.threadId,at:AT,
  });
  assert.equal(accepted.attempts[0]?.outcome,"met",
    "a voluntary targeted approach could not become a real encounter");
  assert.equal(willing.socialInteractions.length,1,
    "a chosen approach did not become shared reciprocal history");
  assert.equal(willing.stories.length,1,
    "mutual consent did not produce an objective Encounter Story");
});

test("one noticed arrival changes later social judgment through personal Experience",async()=>{
  // Same observer, newcomer, World Story, actual café and private selector.
  // Only the Thread's earlier admitted subjective Experience differs.
  const decide=(_name,_evidence,{situatedPercept,recentPersonalExperiences})=>{
    const history=situatedPercept.recentEvents;
    assert.equal(history.length,1,
      "later social cognition did not retrieve the personally noticed event");
    assert.equal(history[0].beats[0].text,
      "Noor entered the neighborhood café.",
      "the two social judgments did not share the same World truth");
    assert.equal(Object.hasOwn(history[0],"personalExperience"),false,
      "World projected a private feeling as exterior fact");
    assert.equal(recentPersonalExperiences.length,1,
      "own admitted Experience was unavailable to private social judgment");
    assert.equal(recentPersonalExperiences[0].encounterRef,history[0].ref,
      "private lived history lost its objective cause");
    return recentPersonalExperiences[0].experienceText.includes("welcome")
      ?"invite_conversation":"none";
  };
  const curious=fixture({
    plannedCompanions:false,
    priorArrivalExperience:"I felt unexpectedly welcome when Noor arrived.",
    initiationFor:decide,
  });
  const uneasy=fixture({
    plannedCompanions:false,
    priorArrivalExperience:"I felt uneasy and needed quiet when Noor arrived.",
    initiationFor:decide,
  });
  const yes=await curious.meeting.meet({initiatorThreadId:mina.threadId,at:AT});
  const no=await uneasy.meeting.meet({initiatorThreadId:mina.threadId,at:AT});
  assert.equal(yes.attempts[0]?.outcome,"met",
    "a receptive lived experience had no path to chosen contact");
  assert.equal(no.attempts[0]?.outcome,"not_initiated",
    "an uneasy lived experience could not preserve solitude");
  assert.deepEqual(curious.initiationNames,["Mina"]);
  assert.deepEqual(uneasy.initiationNames,["Mina"]);
  assert.equal(curious.socialInteractions.length,1,
    "chosen contact did not become objective social history");
  assert.equal(uneasy.socialInteractions.length,0,
    "an unchosen request was manufactured as social history");
  assert.equal(curious.stories.length,2,
    "chosen encounter did not create a new World Story");
  assert.equal(uneasy.stories.length,1,
    "a refusal to initiate created a new World Story");
});

test("the initiation model sees observed traits, not an unearned stranger's name",async()=>{
  const stranger=fixture({
    plannedCompanions:true,withoutLifeRelations:true,
    initiationFor:()=>"none",
  });
  const known=fixture({
    plannedCompanions:true,initiationFor:()=>"none",
  });
  await stranger.meeting.meet({initiatorThreadId:mina.threadId,at:AT});
  await known.meeting.meet({initiatorThreadId:mina.threadId,at:AT});
  assert.equal(stranger.observedAtInitiation[0]?.name,null,
    "initiation cognition learned a stranger's name from World identity");
  assert.equal(typeof stranger.observedAtInitiation[0]?.observableDescription,"string",
    "initiation cognition lacked a public description of the person");
  assert.equal(known.observedAtInitiation[0]?.name,"Noor",
    "a real life relation could not recover an already-known name");
});

test("an arriving Thread considers its noticed witness before lower-ID bystanders",async()=>{
  const f=fixture({
    boundedVenueDiscovery:true,selaPresent:true,
    plannedCompanions:false,noticedArrivalWitness:sela.threadId,
    initiationFor:()=>"none",
  });
  const result=await f.meeting.meet({
    initiatorThreadId:mina.threadId,at:AT,
  });
  assert.equal(result.discoveredThreadIds[0],sela.threadId,
    "Thread-ID order displaced the actually noticed witness");
  assert.equal(result.attempts.filter(attempt=>attempt.outcome!=="background").length,1,
    "one noticed arrival created multiple social decisions");
  assert.equal(result.attempts[0].outcome,"not_initiated",
    "noticing a witness compelled conversation");
});

test("in conversation a Thread speaks from its own life toward the person in front of it, knowing only names it has learned",async()=>{
  const stranger=fixture({withoutLifeRelations:true});
  const known=fixture();
  await stranger.meeting.meet({initiatorThreadId:mina.threadId,at:AT});
  await known.meeting.meet({initiatorThreadId:mina.threadId,at:AT});
  const noorFacing=(f)=>f.liveInputs.find(input=>input.thread.threadId===noor.threadId);
  assert.ok(noorFacing(stranger)&&noorFacing(known),"Noor never had a chance to speak");
  assert.equal(noorFacing(stranger).counterparties[0].name,null,
    "live speech learned a stranger's name from World identity");
  assert.equal(typeof noorFacing(stranger).counterparties[0].appearance,"string",
    "live speech could not perceive the stranger at all");
  assert.equal(noorFacing(known).counterparties[0].name,"Mina",
    "live speech forgot the name of someone Noor knows");
  assert.match(noorFacing(known).developedSelfEvidence.map(item=>item.text).join("\n"),
    /Noor likes Mina/u,
    "live speech lost Noor's own relationship with the person in front of her");
});

test("among the people present a Thread itself chooses whom, if anyone, to engage",async()=>{
  const company=[noor.threadId,sela.threadId];
  const greeting=fixture({
    boundedVenueDiscovery:true,selaPresent:true,plannedCompanionRefs:company,
    initiationFor:()=>({act:"greet",toward:sela.threadId}),
  });
  const result=await greeting.meeting.meet({initiatorThreadId:mina.threadId,at:AT});
  assert.deepEqual(greeting.observedCompanies.map(ids=>[...ids].sort()),[[...company].sort()],
    "the Thread did not see the people present together in one choice");
  assert.equal(result.attempts[0].counterpartyThreadId,sela.threadId,
    "World, not the Thread, chose whom to greet");
  assert.equal(result.attempts[0].outcome,"acted","the chosen greeting did not happen");

  const silence=fixture({
    boundedVenueDiscovery:true,selaPresent:true,plannedCompanionRefs:company,
    initiationFor:()=>"none",
  });
  const quiet=await silence.meeting.meet({initiatorThreadId:mina.threadId,at:AT});
  assert.equal(quiet.attempts[0].outcome,"not_initiated","choosing no one was not respected");
  assert.equal(quiet.attempts[0].counterpartyThreadId,null,"choosing no one was pinned on someone");
  assert.deepEqual([...quiet.attempts[0].consideredThreadIds].sort(),[...company].sort(),
    "the people this Thread had in view were not kept with its choice");
});

test("someone already in a conversation is not drawn into a second one meanwhile",async()=>{
  const f=fixture({
    boundedVenueDiscovery:true,selaPresent:true,
    plannedCompanionRefs:[noor.threadId,sela.threadId],
    recentConversationBetween:[mina.threadId,sela.threadId],
    initiationFor:()=>"greet",
  });
  await f.meeting.meet({initiatorThreadId:mina.threadId,at:AT});
  assert.deepEqual(f.observedCompanies,[[noor.threadId]],
    "a person mid-conversation was offered as company to approach");
  assert.equal(f.initiationActs[0].includes("invite_conversation"),false,
    "a Thread mid-conversation could start a second conversation");
});
