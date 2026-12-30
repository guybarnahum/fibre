// Role in Fibre: a Thread and one of the World's people talking (world-people
// design, P3): someone of its household or a regular of a place has just done
// or said something to it (a happening that addressed it), and the Thread
// answers or not, from its own Body and Mind (encounter.world-talk); the World
// person says what they would next in one short line (world.person-reply).
// Hard caps keep it light: at most TURNS Thread turns an exchange and
// DAILY exchanges a Thread-day. What passed between them is read by the
// Thread itself into regard (as with anyone); a name given is learned; the
// exchange is one Encounter Story the Thread lives back like any other.
//
// No behaviour in code: whether the Thread answers, how, and how long it goes
// on are its own; what the World person says is the World's, from their
// record (role, manner, life lately, views only where the talk touches them).
import { HAPPENINGS, HAPPENING_WORDS, TONES } from "#core/src/happening.mjs";
import { feltLedgerRows } from "#core/src/development.mjs";
import { feltIntensity as feltIntensityOf } from "#core/src/felt-intensity.mjs";
import { threadExperienceId } from "./lived-experience-story-normalization.mjs";
import { promptRequest } from "./cognition-prompts.mjs";
import { assertNonEmpty, assertPlainObject, canonicalJson, sha256 } from "./persistence-common.mjs";
import { selectDevelopedSelfEvidence } from "./interior-cognition.mjs";
import { livedRegulationForLivedHistory } from "./lived-now-regulation.mjs";
import { feltSocialBody } from "./interoceptive-cognition.mjs";
import { heardLatelyForTalk } from "./city-news-spread.mjs";
import { createEncounterVisualization } from "./lived-encounter-visualization.mjs";
import { formThreadEncounterExperience } from "./lived-thread-experience-cognition.mjs";
import { queueThreadExperienceConsolidation } from "./lived-experience-consolidation-queue.mjs";
import { recordOwnHurt } from "./lived-encounter-attention.mjs";

export const TURNS = 3;
export const DAILY = 2;
const LINE_MAX = 400;
const REGARD = Object.freeze(HAPPENING_WORDS.filter((word) => HAPPENINGS[word]?.self?.lift !== undefined));
// What they did that threatens it first-hand (E2), read the same way.
const SAFETY = Object.freeze(HAPPENING_WORDS.filter((word) => HAPPENINGS[word]?.self?.safety > 0 && !REGARD.includes(word)));
const READ_WORDS = Object.freeze([...REGARD, ...SAFETY]);
const HAPPENINGS_MAX = 2;
// How being with them struck it, in the Body's own tone words.
const STRUCK = Object.freeze(Object.keys(TONES.struck));

const THREAD_SCHEMA = Object.freeze({
  type: "object", additionalProperties: false, required: ["says", "goesOn", "struck", "happenings"],
  properties: {
    says: { anyOf: [{ type: "string", minLength: 1, maxLength: LINE_MAX }, { type: "null" }] },
    goesOn: { type: "boolean" },
    struck: { type: "string", enum: [...STRUCK] },
    happenings: { type: "array", maxItems: HAPPENINGS_MAX, items: { type: "object", additionalProperties: false,
      required: ["happened", "by", "account"], properties: {
        happened: { type: "string", enum: [...READ_WORDS] }, by: { type: "string", enum: ["me", "them"] },
        account: { type: "string", minLength: 1, maxLength: 300 } } } },
  },
});
const PERSON_SCHEMA = Object.freeze({
  type: "object", additionalProperties: false, required: ["says", "ends", "givesName"],
  properties: { says: { type: "string", minLength: 1, maxLength: LINE_MAX }, ends: { type: "boolean" }, givesName: { type: "boolean" } },
});

const localDay = (at, timeZone) => new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(at));

// How many exchanges this Thread has had with World people on this local day,
// from its own recent stories (no extra store): stories in which it spoke and
// a World person was featured.
export function exchangesToday({ stories, at, timeZone }) {
  const today = localDay(at, timeZone);
  return stories.filter((story) => story !== null && localDay(story.occurredAt, timeZone) === today
    && (story.story?.beats ?? []).some((beat) => beat.kind === "utterance")
    && (story.story?.beats ?? []).some((beat) => (beat.featuring ?? []).length > 0)).length;
}

const threadLine = (output) => {
  assertPlainObject("world talk Thread output", output);
  if (output.says !== null && (typeof output.says !== "string" || output.says.trim() === "")) throw new TypeError("world talk says is invalid");
  if (typeof output.goesOn !== "boolean" || !STRUCK.includes(output.struck) || !Array.isArray(output.happenings) || output.happenings.length > HAPPENINGS_MAX) {
    throw new TypeError("world talk output is invalid");
  }
  for (const item of output.happenings) {
    if (!READ_WORDS.includes(item?.happened) || !["me", "them"].includes(item?.by)) throw new TypeError("world talk happening is invalid");
    assertNonEmpty("world talk happening account", item.account);
  }
  return Object.freeze({ says: output.says === null ? null : output.says.trim().slice(0, LINE_MAX), goesOn: output.goesOn, struck: output.struck,
    happenings: Object.freeze(output.happenings.map((item) => Object.freeze({ happened: item.happened, by: item.by, account: item.account.trim().slice(0, 300) }))) });
};
const personLine = (output) => {
  assertPlainObject("world person reply output", output);
  assertNonEmpty("world person reply says", output.says);
  if (typeof output.ends !== "boolean" || typeof output.givesName !== "boolean") throw new TypeError("world person reply is invalid");
  return Object.freeze({ says: output.says.trim().slice(0, LINE_MAX), ends: output.ends, givesName: output.givesName });
};

// One exchange, opened by what the person did or said (opening.text). Returns
// the beats of its Encounter Story (World lines featuring the person, the
// Thread's utterances), what the Thread read of it, and whether a name was
// given. The caller records the story and lives it back.
export async function talkWithWorldPerson({ thread, person, knownAs, place, localTime, opening, developedSelf = [], body = [],
  heardLately = [], speakingTo = null, modelAdapter }) {
  assertPlainObject("world talk person", person);
  assertNonEmpty("world talk opening", opening?.text);
  const talk = [{ who: "them", said: opening.text }];
  const beats = [{ actorThreadId: null, kind: "occurrence", text: opening.text, featuring: [person.entityRef] }];
  const happenings = [];
  let givesName = false, struck = null;
  for (let turn = 0; turn < TURNS; turn += 1) {
    const threadInput = { them: knownAs, place, localTime, developedSelf, ...(body.length > 0 ? { body } : {}),
      ...(heardLately.length > 0 ? { heardLately } : {}), talkSoFar: talk };
    const mine = threadLine((await modelAdapter.invoke({ ...promptRequest("encounter.world-talk", { threadId: thread.threadId }),
      cacheThrough: "developedSelf", input: threadInput, responseSchema: THREAD_SCHEMA,
      clientRequestId: `world-talk_${sha256(canonicalJson({ threadId: thread.threadId, opening, turn, talk })).slice(0, 48)}` })).output);
    happenings.push(...mine.happenings);
    struck = mine.struck;
    if (mine.says === null) break;
    talk.push({ who: "me", said: mine.says });
    beats.push({ actorThreadId: thread.threadId, kind: "utterance", text: mine.says, spokenText: mine.says });
    if (!mine.goesOn || turn === TURNS - 1) break;
    const theirs = personLine((await modelAdapter.invoke({ ...promptRequest("world.person-reply"),
      input: { person: { name: person.displayName, role: person.role, ...(person.manner ? { manner: person.manner } : {}),
        ...(person.lifeLately?.length ? { lifeLately: person.lifeLately } : {}), ...(person.holds?.length ? { holds: person.holds } : {}) },
      speakingTo, place, localTime, talkSoFar: talk.map(({ who, said }) => ({ who: who === "me" ? "they" : "you", said })) },
      responseSchema: PERSON_SCHEMA,
      clientRequestId: `world-person-reply_${sha256(canonicalJson({ person: person.entityRef, opening, turn, talk })).slice(0, 48)}` })).output);
    givesName ||= theirs.givesName;
    talk.push({ who: "them", said: theirs.says });
    beats.push({ actorThreadId: null, kind: "occurrence", text: theirs.says, featuring: [person.entityRef] });
    if (theirs.ends) break;
  }
  return Object.freeze({ beats: Object.freeze(beats), happenings: Object.freeze(happenings), givesName, struck,
    spoke: beats.some((beat) => beat.kind === "utterance") });
}

// After a happening in which one of the World's people addressed this Thread
// (and it noticed): the exchange, if the day's exchanges allow, recorded as
// one Encounter Story it lives back; what it read of the person goes to its
// regard; a name given is learned (Gemini's store, when present).
export async function liveWorldTalk({ thread, situation, addressedBy, place, localTime, timeZone, at, stores, modelAdapter, onExperienceQueued = null }) {
  const { experienceStore, livedNowStore, worldReader, identityStore = null, semanticStateStore, memoryStore, situatedLifeStore = null } = stores;
  const stories = experienceStore.listRecentOccurrenceStories?.(thread.threadId, { until: at, limit: 24 })
    ?? experienceStore.listEncounterStories?.(thread.threadId, { limit: 24 }) ?? [];
  if (exchangesToday({ stories, at, timeZone }) >= DAILY) return Object.freeze({ outcome: "enough_today" });
  // Who it is, as live talk hears it (the smaller developed self), where the
  // World has the stores for it.
  const developedSelf = identityStore !== null && situatedLifeStore !== null
    ? selectDevelopedSelfEvidence({ threadId: thread.threadId, at, talk: true, sourceStores: { worldStore: worldReader,
      identityStore, semanticStateStore, memoryStore, situatedLifeStore, experienceStore } }).map(({ kind, text }) => ({ kind, text }))
    : [];
  const frame = livedRegulationForLivedHistory({ thread, livedNowStore, currentSituation: situation, experienceStore, memoryStore, asOf: at });
  const body = frame === null ? [] : feltSocialBody(frame);
  const talk = await talkWithWorldPerson({ thread, person: addressedBy.person, knownAs: addressedBy.as, place, localTime,
    opening: { text: addressedBy.opening, at }, developedSelf, body, heardLately: heardLatelyForTalk({ experienceStore, threadId: thread.threadId, at }),
    speakingTo: addressedBy.household ? (thread.identity?.name ?? null) : null, modelAdapter });
  if (!talk.spoke && talk.happenings.length === 0) return Object.freeze({ outcome: "not_answered" });
  const occurredAt = new Date(Date.parse(at) + 60_000).toISOString();
  const story = { storyVersion: "encounter-story-v0.1", beats: talk.beats.map((beat) => ({ ...beat })) };
  const encounterStory = experienceStore.recordEncounterStory({ occurredAt,
    threadPresence: [{ threadId: thread.threadId, situationId: situation.situationId }], story,
    visualization: createEncounterVisualization({ occurredAt, story, scene: `At ${place ?? "a place it knows"}.`,
      sourceReferences: [situation.situationId], depictedThreadRefs: [] }) });
  const experienceText = await formThreadEncounterExperience({ thread, situation, encounterStory, body,
    semanticStates: semanticStateStore?.listCurrentState?.(thread.threadId) ?? [],
    memories: memoryStore?.listCurrentMemories?.(thread.threadId, { inMind: "background", limit: 6, newestFirst: true }) ?? [], modelAdapter });
  // The experience this talk becomes, known before it is kept, so what the
  // talk did is in the Body before its weight is stamped (as occasions are).
  const experienceRef = threadExperienceId({ threadId: thread.threadId, encounterRef: encounterStory.encounterId });
  for (const [index, item] of talk.happenings.entries()) {
    // Threatened or harmed by them: its own hurt, which its safety percept reads.
    if (SAFETY.includes(item.happened)) {
      if (item.by === "them") recordOwnHurt({ experienceStore, threadId: thread.threadId, at: occurredAt, sourceRef: encounterStory.encounterId,
        evidenceRef: experienceRef, hurt: { happened: item.happened, byRef: addressedBy.person.entityRef, account: item.account } });
      continue;
    }
    experienceStore.recordPerceivedRegard?.({
      regardId: `regard_${sha256(canonicalJson({ threadId: thread.threadId, encounter: encounterStory.encounterId, index })).slice(0, 40)}`,
      threadId: thread.threadId, personThreadId: addressedBy.person.entityRef, act: item.happened,
      actorThreadId: item.by === "me" ? thread.threadId : addressedBy.person.entityRef, account: item.account,
      evidenceRefs: [experienceRef], sourceRef: encounterStory.encounterId, asOf: occurredAt });
  }
  // How time with them felt, the Thread's own reading of the exchange: the
  // tone its warmth toward them moves by (as talks between Threads do).
  if (talk.struck !== null) experienceStore.recordWorldPersonTone?.({ threadId: thread.threadId, entityRef: addressedBy.person.entityRef,
    at: occurredAt, struck: talk.struck, sourceRef: encounterStory.encounterId });
  if (talk.givesName) livedNowStore.learnWorldPersonName?.({ threadId: thread.threadId, entityRef: addressedBy.person.entityRef,
    learnedAt: occurredAt, sourceRef: encounterStory.encounterId });
  // What the talk did to its Body: how much it moved it (the experience's
  // weight, where life tends to happen, E4c) and, kept once for its
  // development against the Body it came with, only what the talk moved.
  const concerned = new Set([addressedBy.person.entityRef]);
  const moved = frame !== null && (talk.happenings.length > 0 || (talk.struck !== null && talk.struck !== "ordinary"));
  const after = !moved ? null : livedRegulationForLivedHistory({ thread, livedNowStore, currentSituation: situation, experienceStore, memoryStore,
    asOf: new Date(Date.parse(occurredAt) + 1).toISOString() });
  const intensity = frame === null ? null : Math.max(feltIntensityOf(frame, { concerned }), after === null ? 0 : feltIntensityOf(after, { concerned }));
  const attention = experienceStore.recordThreadEncounterAttention({ threadId: thread.threadId, encounterRef: encounterStory.encounterId,
    situationId: situation.situationId, occurredAt, outcome: "noticed", experienceText, ...(intensity === null ? {} : { feltIntensity: intensity }) });
  const rows = after === null ? [] : feltLedgerRows(after, { at: occurredAt, channel: "lived", before: frame,
    sourceRef: attention.experience?.experienceId ?? experienceRef, concerned });
  if (rows.length > 0) experienceStore.appendFeltLedgerRows?.(thread.threadId, rows, { recordedAt: occurredAt });
  await queueThreadExperienceConsolidation({ experienceStore, experienceRecord: attention.experience, queuedAt: occurredAt, onQueued: onExperienceQueued });
  return Object.freeze({ outcome: "talked", encounterRef: encounterStory.encounterId, turns: talk.beats.filter((b) => b.kind === "utterance").length,
    felt: talk.happenings.length, givesName: talk.givesName });
}
