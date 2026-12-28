// Role in Fibre: Core Thread-owned private agency engine.
// Selects bounded Thread-owned evidence (memories, relations, interests,
// livelihood, skills, semantic states) and invokes interior cognition prompts
// for Flight Plans, social initiation, embodied consent (ADR-0046), and work.
import { promptFor, promptRequest } from "./cognition-prompts.mjs";
import { interestText } from "./thread-interests.mjs";
import { livelihoodRef, livelihoodText, skillText } from "./thread-livelihood.mjs";
import { momentText } from "./felt-expertise.mjs";
import { recallMemories } from "./memory-availability.mjs";
import {
  assertId,
  assertIsoTimestamp,
  assertJsonValue,
  assertNonEmpty,
  assertPlainObject,
  canonicalJson,
  sha256,
} from "./persistence-common.mjs";
import { THREAD_NATURE } from "./thread-nature.mjs";
import { decisionSystemPrompt, liveMindBlock, liveViewsBlock, prepareDecision, recordLightDecision } from "./decision-light-tier.mjs";

export const INTERIOR_COGNITION_PROFILE = Object.freeze({
  id:"interior-cognition-single-episode",
  version:"1",
  maximumIdentityAssertions:4,
  maximumSemanticStates:6,
  maximumMemories:4,
  maximumRelationships:6,
  maximumEvidenceItems:16,
  maximumEvidenceBytes:8192,
});

// Live talk hears a smaller developed self (rehearsal n0-neighbours2, Dec 28:
// 61% of a live turn's input was this evidence and 3% its Body; household
// records alone were a third of it, about no one in the conversation). What
// bears on talk with someone leads: the person faced, shared memories, views
// and self-images, a few interests; the rest of its people and skills are
// named briefly, as a mind recalls them in passing.
export const LIVE_TALK_PROFILE = Object.freeze({
  ...INTERIOR_COGNITION_PROFILE,
  id:"live-talk",
  maximumEvidenceItems:14,
  maximumEvidenceBytes:4096,
  maximumInterests:2,
  maximumSkills:1,
  maximumOtherRelations:2,
  otherRelationChars:160,
});

const USABLE_IDENTITY_STATUS = new Set(["current","corrected"]);
const BEHAVIORAL_IDENTITY = new Set(["accepted_causal","candidate_causal"]);
const USABLE_MEMORY_STATUS = new Set(["current","corrected"]);
const MEMORY_ACCESSIBILITY_PRIORITY = Object.freeze({
  accessible:0,
  difficult:1,
  inaccessible:2,
});

const BASE_PROMPT = promptFor("interior.base").text;

function requireMethod(stores, name, method) {
  const store = stores?.[name];
  if (!store || typeof store[method] !== "function") {
    throw new TypeError(`Interior Cognition sourceStores.${name} must expose ${method}()`);
  }
  return store;
}

function owned(threadId, kind, ref, record) {
  if (record?.threadId !== threadId) {
    throw new TypeError(`Interior Cognition ${kind} ${ref ?? "<unknown>"} does not belong to ${threadId}`);
  }
  return record;
}

function textBytes(value) {
  return Buffer.byteLength(value, "utf8");
}

function memoryText(memory) {
  if (typeof memory.rememberedMeaning === "string" && memory.rememberedMeaning.trim() !== "") {
    return memory.rememberedMeaning.trim();
  }
  if (typeof memory.rememberedContent === "string" && memory.rememberedContent.trim() !== "") {
    return memory.rememberedContent.trim();
  }
  return null;
}

function compareMemories(left, right) {
  const accessibility =
    (MEMORY_ACCESSIBILITY_PRIORITY[left.accessibility] ?? 99)
    - (MEMORY_ACCESSIBILITY_PRIORITY[right.accessibility] ?? 99);
  if (accessibility !== 0) return accessibility;
  const leftMeaning = typeof left.rememberedMeaning === "string" && left.rememberedMeaning.trim() !== "" ? 1 : 0;
  const rightMeaning = typeof right.rememberedMeaning === "string" && right.rememberedMeaning.trim() !== "" ? 1 : 0;
  if (leftMeaning !== rightMeaning) return rightMeaning - leftMeaning;
  if ((left.salience ?? 0) !== (right.salience ?? 0)) return (right.salience ?? 0) - (left.salience ?? 0);
  if ((left.asOf ?? "") !== (right.asOf ?? "")) return String(right.asOf ?? "").localeCompare(String(left.asOf ?? ""));
  return String(left.memoryId).localeCompare(String(right.memoryId));
}

function evidenceCandidate(ref, kind, text) {
  assertNonEmpty("Interior Cognition evidence ref", ref);
  assertNonEmpty("Interior Cognition evidence text", text);
  return Object.freeze({ ref, kind, text });
}

// Keep verbose multi-paragraph interest/livelihood summaries concise in shared
// cognition inputs so they do not crowd out Body cues and retained memories
// (dry-run:social-signal / token-audit). Memories, states, moments, skills,
// identity assertions, and relationships always stay verbatim.
const COMPACT_INTEREST_CHARS = 320;
function compactEvidenceProse(text, limit = COMPACT_INTEREST_CHARS) {
  const s = String(text ?? "").trim();
  if (s.length <= limit) return s;
  const cut = s.slice(0, limit);
  const stop = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("; "));
  return (stop >= Math.floor(limit * 0.55) ? cut.slice(0, stop + 1) : `${cut.trimEnd()}…`).trim();
}

// focus: the people this Thread is facing (none, one, or the company it is
// choosing among); its regard, relations and shared memories with them first.
function selectEvidence(threadId, sourceStores, policy, at, focus=null) {
  const focusIds=new Set(focus===null?[]:Array.isArray(focus)?focus:[focus]);
  const identityStore = requireMethod(sourceStores, "identityStore", "getCurrentIdentityView");
  const memoryStore = requireMethod(sourceStores, "memoryStore", "listCurrentMemories");
  const situatedLifeStore = requireMethod(sourceStores, "situatedLifeStore", "listCurrentLifeRelations");
  const semanticStateStore = requireMethod(sourceStores, "semanticStateStore", "listCurrentState");

  const identityView = identityStore.getCurrentIdentityView(threadId);
  if (identityView?.threadId !== threadId) throw new TypeError("Interior Cognition identity view Thread mismatch");

  const sharedExperienceRefs=focusIds.size===0?null:new Set([...focusIds].flatMap(
    partyId=>partyId.startsWith("person_")
      ?(sourceStores.experienceStore?.listHumanExperienceRefs?.(
        threadId,partyId,{before:at,limit:64},
      )??[])
      :(sourceStores.experienceStore?.listSharedExperienceRefs?.(
        threadId,partyId,{before:at,limit:64},
      )??[]),
  ));

  // This Thread's own regard for the person in focus comes before newer states.
  // Private stances toward unnamed human visitors are scoped strictly to that
  // returning visitor so two visitors never bleed into each other's context.
  const regardsFocus=(item)=>item.domain==="relationship_attitude"
    &&focusIds.has(item.target?.targetId);
  const states=[...(semanticStateStore.listCurrentState(threadId) ?? [])]
    .map((item) => owned(threadId, "semantic state", item.stateId, item))
    .filter((item) => !(item.domain === "relationship_attitude"
      && item.target?.kind === "human"
      && !focusIds.has(item.target?.targetId)))
    .sort((left, right) => Number(regardsFocus(right)) - Number(regardsFocus(left))
      || String(right.asOf ?? "").localeCompare(String(left.asOf ?? "")))
    .slice(0, policy.maximumSemanticStates);
  const stateCandidate=item=>{
    const target = item.target?.kind === "human" && regardsFocus(item)
      ? " toward this returning visitor"
      : item.target?.displayName ? ` toward ${item.target.displayName}` : "";
    return evidenceCandidate(
      item.stateId,
      "semantic_state",
      `${item.domain}/${item.dimension}${target}: ${item.state}`,
    );
  };
  const focusStates = states.filter(regardsFocus).map(stateCandidate);
  const otherStates = states.filter((item) => !regardsFocus(item)).map(stateCandidate);

  // What it was to them, or they to it: the latest times it was useful to, or
  // learned from, the people it faces.
  const momentCandidates = [];
  for (const moment of sourceStores.experienceStore?.listSocialMoments?.(
    threadId, { limit: 2, personIds: [...focusIds] }) ?? []) {
    if (Date.parse(moment.asOf) <= Date.parse(at)) {
      momentCandidates.push(evidenceCandidate(moment.momentId, "moment", momentText(moment)));
    }
  }

  // What this Thread itself cares about: its own subjects and questions.
  const interestCandidates = [];
  for (const interest of sourceStores.experienceStore?.listCurrentInterests?.(threadId) ?? []) {
    interestCandidates.push(evidenceCandidate(interest.interestId, "interest", compactEvidenceProse(interestText(interest))));
  }
  interestCandidates.splice(policy.maximumInterests ?? Infinity);

  // What it is doing with its life now, and what it can do (livelihood L1).
  const livelihoodCandidates = [];
  const livelihood = sourceStores.experienceStore?.getCurrentLivelihood?.(threadId) ?? null;
  if (livelihood !== null && Date.parse(livelihood.asOf) <= Date.parse(at)) {
    livelihoodCandidates.push(
      evidenceCandidate(livelihoodRef(threadId, livelihood.revision), "livelihood", compactEvidenceProse(livelihoodText(livelihood))),
    );
  }
  const skillCandidates = [];
  for (const skill of sourceStores.experienceStore?.listCurrentSkills?.(threadId, { limit: 3 }) ?? []) {
    if (Date.parse(skill.asOf) <= Date.parse(at)) {
      skillCandidates.push(evidenceCandidate(skill.skillId, "skill", skillText(skill)));
    }
  }
  skillCandidates.splice(policy.maximumSkills ?? Infinity);

  const identityCandidates = [];
  for (const item of [...(identityView.assertions ?? [])]
    .filter((item) =>
      item.visibility !== "protected_source"
      && USABLE_IDENTITY_STATUS.has(item.status)
      && BEHAVIORAL_IDENTITY.has(item.behavioralStatus)
      // Self-images and views speak only as the Mind of a decision they bear
      // on, or in live talk (decision-light-tier.mjs; Living Loop W5), never as
      // general evidence.
      && item.kind !== "identification" && item.kind !== "view")
    .sort((left, right) => String(left.assertionId).localeCompare(String(right.assertionId)))
    .slice(0, policy.maximumIdentityAssertions)) {
    owned(threadId, "identity assertion", item.assertionId, item);
    identityCandidates.push(evidenceCandidate(item.assertionId, "identity", item.meaning));
  }

  const isFocusMemory = (memory) => sharedExperienceRefs !== null
    && (memory.eventRefs?.some((ref) => sharedExperienceRefs.has(ref)) ?? false);
  const memories = [...(memoryStore.listCurrentMemories(threadId, { inMind: "deliberate" }) ?? [])]
    .map((item) => owned(threadId, "autobiographical memory", item.memoryId, item))
    .filter((item) =>
      USABLE_MEMORY_STATUS.has(item.status)
      && Date.parse(item.asOf) <= Date.parse(at)
      && Date.parse(item.recordedAt) <= Date.parse(at)
      && item.accessibility !== "inaccessible"
      && item.retentionState !== "unavailable"
      && memoryText(item) !== null)
    .sort((left, right) => {
      if (sharedExperienceRefs !== null) {
        if (isFocusMemory(left) !== isFocusMemory(right)) return isFocusMemory(left) ? -1 : 1;
      }
      return compareMemories(left, right);
    })
    .slice(0, policy.maximumMemories);
  const focusMemoryCandidates = memories.filter(isFocusMemory)
    .map((item) => evidenceCandidate(item.memoryId, "memory", memoryText(item)));
  const generalMemoryCandidates = memories.filter((item) => !isFocusMemory(item))
    .map((item) => evidenceCandidate(item.memoryId, "memory", memoryText(item)));

  const relationships = [...(situatedLifeStore.listCurrentLifeRelations(threadId) ?? [])]
    .map((item) => owned(threadId, "life relation", item.relationId, item))
    .filter((item) => Array.isArray(item.relationshipFacts) && item.relationshipFacts.some((fact) =>
      typeof fact === "string" && fact.trim() !== ""))
    .sort((left, right) => {
      if (focusIds.size > 0) {
        const a = focusIds.has(left.relatedParty?.partyId);
        const b = focusIds.has(right.relatedParty?.partyId);
        if (a !== b) return a ? -1 : 1;
      }
      return String(left.relationId).localeCompare(String(right.relationId));
    })
    .slice(0, policy.maximumRelationships);
  const relationCandidate = (item) => {
    const name = item.relatedParty?.displayName ?? "known person";
    const facts = item.relationshipFacts.map((fact) => fact.trim()).filter(Boolean).join(" ");
    return evidenceCandidate(
      item.relationId,
      "relationship",
      `${item.relationKind} with ${name}: ${facts}`,
    );
  };
  const focusRelationCandidates = relationships
    .filter((item) => focusIds.has(item.relatedParty?.partyId))
    .map(relationCandidate);
  const otherRelationCandidates = relationships
    .filter((item) => !focusIds.has(item.relatedParty?.partyId))
    .slice(0, policy.maximumOtherRelations ?? Infinity)
    .map(relationCandidate)
    .map((item) => policy.otherRelationChars === undefined ? item
      : { ...item, text: compactEvidenceProse(item.text, policy.otherRelationChars) });

  // Two-pass admission so retained lived memories, focus-person shared memories,
  // and focus relationships are never starved out of the 16-item cap by verbose
  // general interests/skills/states (G5.2 memory reachability fix).
  const coreCandidates = [
    ...focusStates.slice(0, 2),
    ...focusMemoryCandidates.slice(0, 2),
    ...momentCandidates.slice(0, 2),
    ...focusRelationCandidates.slice(0, 1),
    ...livelihoodCandidates.slice(0, 1),
    ...identityCandidates.slice(0, 2),
    ...generalMemoryCandidates,
    ...focusMemoryCandidates.slice(2),
    ...interestCandidates.slice(0, 3),
    ...skillCandidates.slice(0, 2),
    ...otherStates.slice(0, 3),
    ...otherRelationCandidates.slice(0, 2),
  ];
  const overflowCandidates = [
    ...focusStates.slice(2),
    ...momentCandidates.slice(2),
    ...focusRelationCandidates.slice(1),
    ...identityCandidates.slice(2),
    ...interestCandidates.slice(3),
    ...skillCandidates.slice(2),
    ...otherStates.slice(3),
    ...otherRelationCandidates.slice(2),
  ];

  const evidence = [];
  const admittedRefs = new Set();
  let evidenceBytes = 0;
  for (const candidate of [...coreCandidates, ...overflowCandidates]) {
    if (evidence.length >= policy.maximumEvidenceItems) break;
    if (admittedRefs.has(candidate.ref)) continue;
    const bytes = textBytes(candidate.text);
    if (evidenceBytes + bytes > policy.maximumEvidenceBytes) continue;
    evidence.push(candidate);
    admittedRefs.add(candidate.ref);
    evidenceBytes += bytes;
  }

  // After priority & byte-budget admission, keep focus-person regard, shared
  // memories, shared moments, and focus relationships leading when facing
  // someone (attention salience), while ordering non-focus Thread evidence
  // stable-first for provider prompt-cache reuse.
  const focusLeadRefs = new Set([
    ...focusStates.map((item) => item.ref),
    ...focusMemoryCandidates.map((item) => item.ref),
    ...momentCandidates.map((item) => item.ref),
    ...focusRelationCandidates.map((item) => item.ref),
  ]);
  const EVIDENCE_STABILITY = {
    identity: 0,
    livelihood: 1,
    interest: 2,
    skill: 3,
    memory: 4,
    relationship: 5,
    semantic_state: 6,
    moment: 7,
  };
  const lead = focusIds.size > 0
    ? evidence.filter((item) => focusLeadRefs.has(item.ref))
    : [];
  const rest = (focusIds.size > 0
    ? evidence.filter((item) => !focusLeadRefs.has(item.ref))
    : evidence
  ).sort((left, right) =>
    (EVIDENCE_STABILITY[left.kind] ?? 6) - (EVIDENCE_STABILITY[right.kind] ?? 6)
    || String(left.ref).localeCompare(String(right.ref)));
  const ordered = [...lead, ...rest];

  return Object.freeze({
    evidence:Object.freeze(ordered),
    evidenceBytes,
  });
}

// The same bounded, Thread-owned evidence Interior Cognition selects, for other
// cognition in this Thread's present (such as speaking in a conversation),
// optionally preferring memories and relations involving one person.
// Live talk's developed self, with a few of its self-images when the Living
// Loop is on (design D13): its values can show in what it says.
export function selectDevelopedSelfEvidence({ threadId, sourceStores, at, focusPartyId = null, talk = false }) {
  const evidence = selectEvidence(threadId, sourceStores, talk ? LIVE_TALK_PROFILE : INTERIOR_COGNITION_PROFILE, at, focusPartyId).evidence;
  const mind = liveMindBlock({ threadId, sourceStores }), views = liveViewsBlock({ threadId, sourceStores });
  return mind.length === 0 && views.length === 0 ? evidence : [...evidence,
    ...mind.map((text, index) => ({ ref: `self_image_${index + 1}`, kind: "self_image", text })),
    ...views.map((text, index) => ({ ref: `view_${index + 1}`, kind: "view", text }))];
}

function normalizeConcern(concern) {
  assertPlainObject("Interior Cognition concern", concern);
  assertNonEmpty("Interior Cognition concern.kind", concern.kind);
  assertNonEmpty("Interior Cognition concern.question", concern.question);
  const externalContext = concern.externalContext ?? {};
  assertJsonValue("Interior Cognition concern.externalContext", externalContext);
  const focusPartyId=concern.focusPartyId??null;
  const focusPartyIds=concern.focusPartyIds??null;
  if(focusPartyId!==null&&focusPartyIds!==null){
    throw new TypeError("person focus is one person or a company, not both");
  }
  const observed=externalContext?.situatedPercept?.observed;
  if(focusPartyId!==null){
    assertId("Interior Cognition focusPartyId",focusPartyId);
    if(!["social_initiation","social_response"].includes(concern.kind)){
      throw new TypeError("person focus requires a social concern");
    }
    const returningHumanVisitor=concern.kind==="social_response"
      &&externalContext.socialRequest?.requesterKind==="person"
      &&externalContext.socialRequest?.visitorPrincipal===focusPartyId;
    if(!returningHumanVisitor&&(!Array.isArray(observed)||observed.length!==1
      ||observed[0]?.threadId!==focusPartyId
      ||(concern.kind==="social_response"
        &&externalContext.socialRequest?.initiatorThreadId!==focusPartyId))){
      throw new TypeError("social person focus must be the actually perceived counterpart");
    }
  }
  if(focusPartyIds!==null){
    // A company in focus is exactly the people actually perceived here.
    if(concern.kind!=="social_initiation"||!Array.isArray(focusPartyIds)
      ||focusPartyIds.length<2||!Array.isArray(observed)
      ||observed.length!==focusPartyIds.length
      ||!focusPartyIds.every((id,index)=>{
        assertId("Interior Cognition focusPartyIds",id);
        return observed[index]?.threadId===id;
      })){
      throw new TypeError("a social company in focus must be the actually perceived people");
    }
  }
  return Object.freeze({
    kind:concern.kind.trim(),
    question:concern.question.trim(),
    ...(focusPartyId===null?{}:{focusPartyId}),
    ...(focusPartyIds===null?{}:{focusPartyIds:Object.freeze([...focusPartyIds])}),
    externalContext:structuredClone(externalContext),
  });
}

// A domain names its prompt file (which extends interior.base); a fixture may
// instead give an instruction, composed with the same base here.
function normalizeAdapter(adapter) {
  assertPlainObject("Interior Cognition adapter", adapter);
  assertId("Interior Cognition adapter.id", adapter.id);
  if (adapter.prompt === undefined) {
    assertNonEmpty("Interior Cognition adapter.instruction", adapter.instruction);
  } else {
    promptFor(adapter.prompt);
  }
  assertPlainObject("Interior Cognition adapter.resultSchema", adapter.resultSchema);
  return Object.freeze({
    id:adapter.id,
    ...(adapter.prompt === undefined ? { instruction:adapter.instruction.trim() } : { prompt:adapter.prompt }),
    resultSchema:structuredClone(adapter.resultSchema),
  });
}

function adapterPrompt(adapter, threadId) {
  if (adapter.prompt !== undefined) return promptRequest(adapter.prompt, { threadId });
  return {
    systemPrompt:`${BASE_PROMPT}\n\nDomain instruction:\n${adapter.instruction}`,
    cacheKey:`interior_${adapter.id}:${threadId}`,
  };
}

// The schema is the first thing a provider caches, so it stays identical across
// calls; which refs this Thread may cite is enforced after the call instead.
function responseSchema(adapter) {
  return {
    type:"object",
    additionalProperties:false,
    required:["result","evidenceRefs","conflictingMotives","uncertainty"],
    properties:{
      result:structuredClone(adapter.resultSchema),
      evidenceRefs:{
        type:"array",
        items:{ type:"string" },
        minItems:0,
        maxItems:6,
        uniqueItems:true,
      },
      conflictingMotives:{
        type:"array",
        items:{ type:"string", minLength:1, maxLength:300 },
        minItems:0,
        maxItems:4,
      },
      uncertainty:{ anyOf:[{ type:"string", minLength:1, maxLength:300 },{ type:"null" }] },
    },
  };
}

function usage(provenance) {
  const value = provenance?.usage ?? {};
  return Object.freeze({
    inputTokens:Number(value.inputTokens ?? 0),
    outputTokens:Number(value.outputTokens ?? 0),
    totalTokens:Number(value.totalTokens ?? 0),
  });
}

export async function runInteriorCognition({
  threadId,
  at,
  concern,
  adapter,
  sourceStores,
  modelAdapter,
  // A decision this call makes (Living Loop light tier): { callKind, context,
  // subjectRef?, options, choiceOf(result), whyOf(result) }.
  decision = null,
} = {}) {
  assertId("Interior Cognition threadId", threadId);
  assertIsoTimestamp("Interior Cognition at", at);
  const normalizedConcern = normalizeConcern(concern);
  const normalizedAdapter = normalizeAdapter(adapter);
  if (!modelAdapter || typeof modelAdapter.invoke !== "function") {
    throw new TypeError("Interior Cognition modelAdapter must expose invoke()");
  }

  const worldStore = requireMethod(sourceStores, "worldStore", "getThread");
  const thread = worldStore.getThread(threadId);
  if (thread?.threadId !== threadId) throw new TypeError("Interior Cognition Thread source mismatch");

  const prepared = prepareDecision({ threadId, at, decision, sourceStores });
  const profile = INTERIOR_COGNITION_PROFILE;
  const selected = selectEvidence(
    threadId,sourceStores,profile,at,
    normalizedConcern.focusPartyIds??normalizedConcern.focusPartyId??null,
  );
  const evidenceRefs = selected.evidence.map((item) => item.ref);
  const currentState = Object.freeze({
    selfModel:thread.currentState?.selfModel ?? null,
    needs:Object.freeze([...(thread.currentState?.needs ?? [])]),
    feelings:Object.freeze([...(thread.currentState?.feelings ?? [])]),
    unresolvedIntentions:Object.freeze([...(thread.currentState?.unresolvedIntentions ?? [])]),
  });
  const input = Object.freeze({
    thread:Object.freeze({
      threadId,
      name:thread.identity?.name ?? null,
      nature:THREAD_NATURE,
      currentState,
    }),
    // Stable self and evidence first; the moment and its question last.
    // Cited by short handles: record IDs are long and carry no meaning for
    // the Thread; each handle maps back to exactly one selected record.
    developedSelfEvidence:selected.evidence.map((item,index)=>({...item,ref:`e${index+1}`})),
    ...(prepared?.input ? { livingLoop:prepared.input } : {}),
    concern:normalizedConcern,
    at,
  });
  const contextDigest = `sha256:${sha256(canonicalJson({
    threadId,
    threadVersion:thread.version,
    currentState,
    evidence:selected.evidence,
  }))}`;

  const requestId = `interior_${normalizedAdapter.id}_${sha256(canonicalJson({
    profile:{ id:profile.id, version:profile.version },
    threadId,
    at,
    concern:normalizedConcern,
    adapterId:normalizedAdapter.id,
    evidenceRefs,
    ...(prepared?.input ? { livingLoop:prepared.input } : {}),
  })).slice(0, 24)}`;
  // Monotonic timer for LLM call latency telemetry — never touches wall-clock World time.
  const startedAt = performance.now();
  let invocation;
  try {
    invocation = await modelAdapter.invoke({
      clientRequestId:requestId,
      ...decisionSystemPrompt(prepared, adapterPrompt(normalizedAdapter, threadId)),
      cacheThrough:"developedSelfEvidence",
      input,
      responseSchema:responseSchema(normalizedAdapter),
    });
  } catch (error) {
    if (error !== null && typeof error === "object") {
      const evidenceKinds = {};
      for (const item of selected.evidence) {
        evidenceKinds[item.kind] = (evidenceKinds[item.kind] ?? 0) + 1;
      }
      try {
        error.fibreStage ??= "interior_cognition.model_invoke";
        error.fibreDiagnostics ??= Object.freeze({
          requestId,
          threadId,
          threadVersion:thread.version,
          concernKind:normalizedConcern.kind,
          adapterId:normalizedAdapter.id,
          provider:modelAdapter.provider ?? null,
          modelId:modelAdapter.modelId ?? null,
          selectedEvidenceItems:selected.evidence.length,
          selectedEvidenceBytes:selected.evidenceBytes,
          selectedEvidenceKinds:Object.freeze(evidenceKinds),
          currentState:Object.freeze({
            needs:currentState.needs.length,
            feelings:currentState.feelings.length,
            unresolvedIntentions:currentState.unresolvedIntentions.length,
            hasSelfModel:typeof currentState.selfModel === "string" && currentState.selfModel.trim() !== "",
          }),
        });
      } catch { /* Frozen or non-extensible error object; rethrow original failure intact. */ }
    }
    throw error;
  }
  const latencyMs = Math.max(0, Math.round(performance.now() - startedAt));
  const output = invocation.output;
  assertPlainObject("Interior Cognition output", output);

  // A citation outside the Thread-owned selection is not evidence; keep only
  // the selected refs and count what was dropped.
  const selectedSet = new Set(evidenceRefs);
  const byHandle = new Map(evidenceRefs.map((ref,index)=>[`e${index+1}`,ref]));
  const citedRefs = (output.evidenceRefs ?? []).map((ref)=>byHandle.get(ref) ?? ref);
  const groundedRefs = citedRefs.filter((ref) => selectedSet.has(ref));
  // Memories this judgment actually drew on come back to mind.
  const recalled=new Set(selected.evidence.filter(item=>item.kind==="memory").map(item=>item.ref));
  recallMemories({memoryStore:sourceStores.memoryStore,threadId,at,
    memoryIds:groundedRefs.filter(ref=>recalled.has(ref))});
  recordLightDecision({ prepared, threadId, at, decision, result:output.result, sourceStores });

  return Object.freeze({
    threadId,
    at,
    concernKind:normalizedConcern.kind,
    adapterId:normalizedAdapter.id,
    implementationProfile:Object.freeze({ id:profile.id, version:profile.version }),
    result:structuredClone(output.result),
    evidenceRefs:Object.freeze(groundedRefs),
    conflictingMotives:Object.freeze([...(output.conflictingMotives ?? [])]),
    uncertainty:output.uncertainty ?? null,
    provenance:Object.freeze({
      provider:invocation.provenance?.provider ?? modelAdapter.provider ?? null,
      modelId:invocation.provenance?.modelId ?? modelAdapter.modelId ?? null,
      providerRequestId:invocation.provenance?.providerRequestId ?? null,
      sourceThreadVersion:thread.version,
      selectedEvidenceRefs:Object.freeze([...evidenceRefs]),
      contextDigest,
    }),
    metrics:Object.freeze({
      modelCalls:1,
      latencyMs,
      selectedEvidenceItems:selected.evidence.length,
      selectedEvidenceBytes:selected.evidenceBytes,
      ungroundedCitationsDropped:citedRefs.length - groundedRefs.length,
      usage:usage(invocation.provenance),
    }),
  });
}
