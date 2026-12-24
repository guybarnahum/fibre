// Role in Fibre: Reflection cognition prompt builder and decision validator
// (`experience.consolidation`) extracted from `lived-experience-consolidation.mjs`.
// Orders slow-changing Thread self (`thread`, `priorMemories`, `interests`) before
// `semanticStates` (stable-first) and volatile cluster evidence so consecutive
// consolidations share a maximal prompt-cache prefix.
import { promptRequest } from "./cognition-prompts.mjs";
import { stableSemanticStatesForPrompt } from "./semantic-state.mjs";
import { GIST_SCHEMA, keptGist } from "./memory-gists.mjs";
import {
  INTEREST_CHANGE_LIMIT,
  INTEREST_CHANGE_SCHEMA,
  interestsInReflection,
} from "./thread-interests.mjs";
import { MOMENT_SCHEMA, normalizeMoments } from "./felt-expertise.mjs";
import { keptRegard, readingSchema } from "./happening-readings.mjs";
import { ENGAGEMENT_READINGS, RECORDED_READINGS } from "./engagement.mjs";
import {
  assertFiniteNumber,
  assertNonEmpty,
  assertPlainObject,
  assertStringArray,
  canonicalJson,
  sha256,
} from "./persistence-common.mjs";

const MEMORY_LIMIT = 6;
// The ways one Thread may regard another (registered relationship_attitude
// dimensions). The first-person description, not the aspect, carries meaning.
const STANCE_ASPECTS = Object.freeze([
  "fondness", "trust", "respect", "attachment", "resentment", "guardedness",
]);
const STANCE_LIMIT = 2;
// What the others told of their own lives (talk-life probe, Dec 23): what
// makes someone known beyond their face, and what the next meeting can pick up.
const TOLD_LIMIT = 3;
// Beats carry their place in the story, so what was told can name the beat.
function numberedBeats(story) {
  const copy = structuredClone(story);
  if (Array.isArray(copy?.beats)) copy.beats = copy.beats.map((beat, n) => ({ n, ...beat }));
  return copy;
}
function normalizeTold(told) {
  // Each names the spoken beat it was heard in, which World checks before
  // keeping it (Gemini's review, Dec 24).
  return Object.freeze((Array.isArray(told) ? told : []).slice(0, TOLD_LIMIT)
    .filter((item) => item !== null && typeof item === "object" && typeof item.personRef === "string" && item.personRef.trim()
      && typeof item.experienceId === "string" && Number.isInteger(item.beat) && item.beat >= 0
      && typeof item.what === "string" && item.what.trim())
    .map((item) => Object.freeze({ personRef: item.personRef.trim(), experienceId: item.experienceId,
      beat: item.beat, what: item.what.trim().slice(0, 240) })));
}

function boundedMemories(memories) {
  return [...memories]
    .sort((left, right) => Date.parse(right.asOf) - Date.parse(left.asOf))
    .slice(0, MEMORY_LIMIT)
    // Deterministic canonical order among the selected memories keeps the
    // cached prefix stable when older memories remain in the window.
    .sort((left, right) => String(left.memoryId).localeCompare(String(right.memoryId)))
    .map((memory) => ({
      memoryId: memory.memoryId,
      rememberedContent: memory.rememberedContent ?? null,
      rememberedMeaning: memory.rememberedMeaning ?? null,
      salience: memory.salience,
      accessibility: memory.accessibility,
      asOf: memory.asOf,
    }));
}

function normalizeStances(stances) {
  if (!Array.isArray(stances) || stances.length > STANCE_LIMIT) {
    throw new TypeError(`experience consolidation stances must contain at most ${STANCE_LIMIT} items`);
  }
  return Object.freeze(stances.map((item, index) => {
    assertPlainObject(`experience consolidation stances[${index}]`, item);
    assertNonEmpty(`experience consolidation stances[${index}].personRef`, item.personRef);
    if (!STANCE_ASPECTS.includes(item.aspect)) {
      throw new TypeError("experience consolidation stance aspect is invalid");
    }
    assertNonEmpty(`experience consolidation stances[${index}].regard`, item.regard);
    return Object.freeze({ personRef: item.personRef, aspect: item.aspect, regard: item.regard.trim() });
  }));
}

export function normalizeConsolidationDecision(output) {
  assertPlainObject("experience consolidation decision", output);
  const journalEntry = output.journalEntry ?? null;
  if (journalEntry !== null) assertNonEmpty("experience consolidation journalEntry", journalEntry);
  if (!Array.isArray(output.afterthoughts) || output.afterthoughts.length > 3) {
    throw new TypeError("experience consolidation afterthoughts must contain at most 3 items");
  }
  const afterthoughts = output.afterthoughts.map((item, index) => {
    assertPlainObject(`experience consolidation afterthoughts[${index}]`, item);
    if (!["insight", "question", "intention"].includes(item.kind)) {
      throw new TypeError("experience consolidation afterthought kind is invalid");
    }
    assertNonEmpty(`experience consolidation afterthoughts[${index}].text`, item.text);
    return Object.freeze({ kind: item.kind, text: item.text.trim() });
  });

  const stances = normalizeStances(output.stances ?? []);
  // Decisions recorded before interests existed have none.
  const interests = Object.freeze((Array.isArray(output.interests) ? output.interests : [])
    .slice(0, INTEREST_CHANGE_LIMIT)
    .filter((item) => item !== null && typeof item === "object"
      && ["form", "deepen", "revise", "let_go"].includes(item.change)
      && (item.interestRef === null || typeof item.interestRef === "string"))
    .map((item) => Object.freeze({
      change: item.change,
      interestRef: item.interestRef,
      subject: item.subject,
      draw: item.draw,
      selfImage: item.selfImage,
      openQuestions: Object.freeze(Array.isArray(item.openQuestions) ? [...item.openQuestions] : []),
      standing: item.standing ?? null,
    })));
  const moments = normalizeMoments(output.moments);
  const regard = keptRegard(output.regard);
  // How these experiences held this Thread, in its own reading (S5b);
  // decisions recorded before readings existed have none.
  const engagement = RECORDED_READINGS.includes(output.engagement) ? output.engagement : null;
  // What in them was new to it, in its own words (S5b repair).
  const newToIt = typeof output.newToIt === "string" && output.newToIt.trim() !== ""
    ? output.newToIt.trim().slice(0, 200) : null;
  // Decisions recorded before this existed have none.
  const toldOfTheirLife = normalizeTold(output.toldOfTheirLife);

  assertPlainObject("experience consolidation memory", output.memory);
  const memory = output.memory;
  if (!["not_remembered", "retained"].includes(memory.outcome)) {
    throw new TypeError("experience consolidation memory outcome is invalid");
  }
  assertStringArray("experience consolidation memory uncertainty", memory.uncertainty);
  if (memory.outcome === "not_remembered") {
    return Object.freeze({
      journalEntry,
      afterthoughts: Object.freeze(afterthoughts),
      stances,
      interests,
      moments,
      regard,
      engagement,
      newToIt,
      toldOfTheirLife,
      memory: Object.freeze({
        outcome: "not_remembered",
        rememberedContent: null,
        rememberedMeaning: null,
        gist: null,
        confidence: null,
        uncertainty: Object.freeze([...memory.uncertainty]),
      }),
    });
  }
  // A gist is optional (decisions recorded before gists have none); one too
  // slight to carry the memory, or cut off, is not kept, and the memory is held in full.
  const gist = keptGist(memory.gist);
  assertNonEmpty("experience consolidation rememberedContent", memory.rememberedContent);
  if (memory.rememberedMeaning !== null) {
    assertNonEmpty("experience consolidation rememberedMeaning", memory.rememberedMeaning);
  }
  assertFiniteNumber("experience consolidation confidence", memory.confidence, { minimum: 0 });
  if (memory.confidence > 1) {
    throw new TypeError("experience consolidation memory confidence must be at most 1");
  }
  // How much a memory weighs is the Body's, never this cognition's (the
  // Living Loop; lived-experience-consolidation.mjs): a salience in a decision
  // recorded before Dec 21 is ignored.
  return Object.freeze({
    journalEntry,
    afterthoughts: Object.freeze(afterthoughts),
    stances,
    interests,
    moments,
    regard,
    engagement,
    newToIt,
    toldOfTheirLife,
    memory: Object.freeze({
      outcome: "retained",
      rememberedContent: memory.rememberedContent,
      rememberedMeaning: memory.rememberedMeaning,
      gist,
      confidence: memory.confidence,
      uncertainty: Object.freeze([...memory.uncertainty]),
    }),
  });
}

function decisionRequestId(input) {
  return `experience-consolidation_${sha256(canonicalJson(input))}`;
}

export async function formConsolidationDecision({
  consolidation,
  thread,
  situation,
  experiences,
  encounterStories,
  semanticStates,
  memories,
  people,
  interests,
  moments,
  sameGround = null,
  body = [],
  modelAdapter,
}) {
  const storyById = new Map(encounterStories.map((story) => [story.encounterId, story]));
  // Stable self first (`thread`, `priorMemories`, `interests`), then durable-first
  // `semanticStates`, then volatile cluster evidence, so successive consolidations
  // for one Thread share a maximal prompt-cache prefix.
  const input = {
    thread: {
      threadId: thread.threadId,
      name: thread.identity?.name ?? null,
      selfDescription: thread.identity?.selfDescription ?? "",
      selfModel: thread.currentState?.selfModel ?? "",
      unresolvedIntentions: [...(thread.currentState?.unresolvedIntentions ?? [])],
    },
    priorMemories: boundedMemories(memories),
    interests: interestsInReflection(interests),
    semanticStates: stableSemanticStatesForPrompt(semanticStates),
    recentMoments: moments,
    experiencedSituation: structuredClone(situation),
    experiences: experiences.map((experience) => ({
      experienceId: experience.experienceId,
      occurredAt: experience.occurredAt,
      experiencedAs: experience.experienceText ?? null,
      encounterStory: numberedBeats(storyById.get(experience.encounterRef)?.story ?? null),
    })),
    people: people.map((person) => ({
      personRef: person.personRef,
      name: person.name,
      appearance: person.appearance,
    })),
    // A fact for this Thread's own reading: whether these experiences went
    // over ground it has covered lately.
    ...(sameGround === null ? {} : { sameGround }),
    // How its own Body feels as it looks back (Body-drives plan C3).
    ...(body.length === 0 ? {} : { body: [...body] }),
    consolidation: {
      consolidationId: consolidation.consolidationId,
      startedAt: consolidation.startedAt,
    },
  };

  const invocation = await modelAdapter.invoke({
    ...promptRequest("experience.consolidation", { threadId: thread.threadId }),
    cacheThrough: "interests",
    input,
    responseSchema: {
      type: "object",
      additionalProperties: false,
      required: ["journalEntry", "memory", "afterthoughts", "stances", "interests", "moments", "regard", "engagement", "newToIt", "toldOfTheirLife"],
      properties: {
        journalEntry: { anyOf: [{ type: "string", minLength: 1 }, { type: "null" }] },
        afterthoughts: {
          type: "array",
          maxItems: 3,
          items: {
            type: "object",
            additionalProperties: false,
            required: ["kind", "text"],
            properties: {
              kind: { type: "string", enum: ["insight", "question", "intention"] },
              text: { type: "string", minLength: 1, maxLength: 500 },
            },
          },
        },
        interests: INTEREST_CHANGE_SCHEMA,
        moments: MOMENT_SCHEMA,
        regard: readingSchema("regard"),
        engagement: { anyOf: [{ type: "string", enum: [...ENGAGEMENT_READINGS] }, { type: "null" }] },
        newToIt: { anyOf: [{ type: "string", minLength: 1, maxLength: 200 }, { type: "null" }] },
        toldOfTheirLife: {
          type: "array",
          maxItems: TOLD_LIMIT,
          items: {
            type: "object",
            additionalProperties: false,
            required: ["personRef", "experienceId", "beat", "what"],
            properties: { personRef: { type: "string", minLength: 1 }, experienceId: { type: "string", minLength: 1 },
              beat: { type: "integer", minimum: 0 }, what: { type: "string", minLength: 1, maxLength: 240 } },
          },
        },
        stances: {
          type: "array",
          maxItems: STANCE_LIMIT,
          items: {
            type: "object",
            additionalProperties: false,
            required: ["personRef", "aspect", "regard"],
            properties: {
              personRef: { type: "string", minLength: 1 },
              aspect: { type: "string", enum: [...STANCE_ASPECTS] },
              regard: { type: "string", minLength: 1, maxLength: 400 },
            },
          },
        },
        memory: {
          type: "object",
          additionalProperties: false,
          required: [
            "outcome", "rememberedContent", "rememberedMeaning", "gist",
            "confidence", "uncertainty",
          ],
          properties: {
            outcome: { type: "string", enum: ["not_remembered", "retained"] },
            rememberedContent: { anyOf: [{ type: "string", minLength: 1 }, { type: "null" }] },
            rememberedMeaning: { anyOf: [{ type: "string", minLength: 1 }, { type: "null" }] },
            gist: { anyOf: [GIST_SCHEMA, { type: "null" }] },
            confidence: { anyOf: [{ type: "number", minimum: 0, maximum: 1 }, { type: "null" }] },
            uncertainty: { type: "array", items: { type: "string", minLength: 1 } },
          },
        },
      },
    },
    clientRequestId: decisionRequestId(input),
  });
  return normalizeConsolidationDecision(invocation.output);
}
