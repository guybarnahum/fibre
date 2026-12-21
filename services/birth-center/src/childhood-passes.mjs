// Role in Fibre: Birth Center v4 childhood passes (ADR-0053): the model half.
// Given Fibre's facts (civil identity, entry age, the deterministic life
// course of childhood-life-course.mjs), realize a whole childhood:
//   0 household (people who last, home, faith, economy, the era),
//   1 life course (each window's situation, turning points),
//   2 episodes per window (what happened; genome blind, no meaning),
//   3 memories per window (what the adult retains, its meaning, core or not),
//   4 formation at entry (narrative self, object-level interests, skills,
//     tastes, life relations).
// The candidate is provisional: it crosses into the World only through
// admission. Historical cognition never receives the genome or temperament.
import { birthCenterPromptText } from "./genesis-prompt-bundle.mjs";
import { canonicalJson, sha256 } from "./genesis-development-contracts.mjs";
import { REGARD_SEEN, birthDateFor, createLifeCourse, entryAgeFor, householdStrataFor, lifeWindows } from "./childhood-life-course.mjs";
import { localAffordancesFor } from "./childhood-affordances.mjs";

const str = (max) => ({ type: "string", minLength: 1, maxLength: max });
const nstr = (max) => ({ anyOf: [str(max), { type: "null" }] });
const obj = (properties) => ({ type: "object", additionalProperties: false, required: Object.keys(properties), properties });
const arr = (items, max, min = 0) => ({ type: "array", items, minItems: min, maxItems: max });

export const CHILDHOOD_SCHEMAS = Object.freeze({
  household: obj({
    home: obj({ neighbourhood: str(160), dwelling: str(200) }),
    economy: str(300),
    faith: obj({ tradition: str(80), practice: str(200) }),
    languages: arr(str(40), 5, 1),
    schooling: str(240),
    members: arr(obj({ name: str(60), role: str(40), birthYear: { type: "integer", minimum: 1900, maximum: 2030 },
      occupation: str(120), circumstances: str(300), pastime: nstr(120), aliveAtEntry: { type: "boolean" }, livesAt: str(120) }), 12, 2),
    eraEvents: arr(obj({ year: { type: "integer", minimum: 1950, maximum: 2030 }, event: str(160), howMet: str(240) }), 8),
  }),
  lifeCourse: obj({
    windows: arr(obj({ windowId: str(16), situation: str(400) }), 14, 14),
    turningPoints: arr(obj({ windowId: str(16), what: str(300), people: arr(str(60), 6) }), 4, 2),
  }),
  episodes: obj({
    episodes: arr(obj({ structureId: str(80), observableAction: str(800), people: arr(str(60), 6), place: str(120),
      went: { type: "string", enum: ["well", "badly", "mixed"] }, seenBy: { type: "string", enum: Object.keys(REGARD_SEEN) } }), 6, 1),
  }),
  memories: obj({
    memories: arr(obj({ episodeIndex: { type: "integer", minimum: 0, maximum: 5 }, outcome: { type: "string", enum: ["remembered", "not_remembered"] },
      rememberedContent: nstr(400), rememberedMeaning: nstr(240), salience: { type: "string", enum: ["low", "medium", "high"] } }), 6, 1),
  }),
  formation: obj({
    selfModel: str(900),
    interests: arr(obj({ subject: str(80), draw: str(300), evidence: arr(str(16), 6) }), 4, 1),
    skills: arr(obj({ skill: str(80), standing: str(160) }), 6),
    tastes: arr(str(120), 8),
    lifeRelations: arr(obj({ name: str(60), relation: str(40), alive: { type: "boolean" }, where: str(120), standing: str(200) }), 12),
  }),
});

const request = ({ id, input, schema, threadId }) => ({
  systemPrompt: birthCenterPromptText(id), promptRef: `${id}@1`, cacheKey: `childhood_${id}:${threadId}`, latency: "minutes",
  input, responseSchema: schema, clientRequestId: `${id}_${sha256(canonicalJson(input)).slice(0, 40)}`,
});

// One whole childhood for a Thread being re-born (or born) under v4.
// The few memories a life keeps returning to: by salience, at most one per
// window, spread over the years.
export const CORE_MEMORIES = 6;
const SALIENCE = { high: 3, medium: 2, low: 1 };
export function chooseCore(memories) {
  const ranked = [...memories].sort((a, b) => SALIENCE[b.salience] - SALIENCE[a.salience] || a.order - b.order);
  const chosen = new Set(), windows = new Set();
  for (const memory of ranked) {
    if (chosen.size >= CORE_MEMORIES || SALIENCE[memory.salience] < 2) break;
    if (windows.has(memory.windowId)) continue;
    chosen.add(memory.memoryRef); windows.add(memory.windowId);
  }
  return chosen;
}

export async function composeChildhood({ thread, reGenesisAt, seed, modelAdapter, onCall = null, avoidNames = [] }) {
  const civil = { name: thread.identity.name, sex: thread.identity.sex, birthPlace: thread.identity.birthPlace?.displayName ?? thread.identity.birthCity,
    languages: thread.identity.languages ?? [], culture: thread.identity.culture ?? [] };
  const entryAge = entryAgeFor({ threadId: thread.threadId, seed });
  const birthDate = birthDateFor({ civilBirthDate: thread.identity.birthDate, entryAge, reGenesisAt });
  const lifeWindowsAll = lifeWindows(entryAge);
  let step = 0, windowId = null;
  const steps = 3 + 2 * lifeWindowsAll.length;
  const call = async (id, input, schema) => {
    const result = await modelAdapter.invoke(request({ id, input, schema, threadId: thread.threadId }));
    step += 1;
    onCall?.({ id, step, steps, windowId, name: civil.name, provenance: result.provenance ?? null, usage: result.usage ?? result.provenance?.usage ?? null });
    return result.output;
  };
  const facts = { name: civil.name, sex: civil.sex, birthDate, entryAge, birthPlace: civil.birthPlace, languages: civil.languages,
    origins: civil.culture, enteredFibreAt: reGenesisAt };
  const strata = householdStrataFor({ threadId: thread.threadId, seed, name: civil.name, languages: civil.languages });

  const authored = await call("genesis.childhood-household", { facts, household: strata, avoidNames: [...avoidNames] }, CHILDHOOD_SCHEMAS.household);
  // The child is the subject, never a member of its own household.
  const self = civil.name.toLowerCase();
  const household = { ...authored, members: authored.members.filter((m) => m.name.toLowerCase() !== self && !/subject|self\b/iu.test(m.role)) };
  // What is around this child: the pursuits its world makes reachable, and
  // what the people of its household do. Circumstances; the child's
  // leanings choose what it tries, and how it goes decides what lasts.
  const around = [...localAffordancesFor({ threadId: thread.threadId, seed, strata }),
    ...household.members.filter((m) => m.pastime).map((m) => ({ what: `${m.name} (${m.role}): ${m.pastime}`, tags: [] }))];
  const course = createLifeCourse({ threadId: thread.threadId, seed, entryAge, urgeProjection: thread.genome?.urgeProjection ?? [], around });
  const windows = lifeWindowsAll.map(({ windowId, minAge, maxAge }) => ({ windowId, ages: `${Math.floor(minAge)}–${Math.floor(maxAge)}`,
    years: `${Number(birthDate.slice(0, 4)) + Math.floor(minAge)}–${Number(birthDate.slice(0, 4)) + Math.floor(maxAge)}` }));
  const lifeCourse = await call("genesis.childhood-life-course", { facts, household, windows }, CHILDHOOD_SCHEMAS.lifeCourse);

  const episodes = [], memories = [];
  const pursuitHistory = [];
  for (const lifeWindow of lifeWindowsAll) {
    const window = course.next(lifeWindow);
    windowId = window.windowId;
    const situation = lifeCourse.windows.find((w) => w.windowId === window.windowId)?.situation ?? "";
    const taken = window.taken.map((t) => ({ structureId: t.structureId, abstractSituation: t.abstractSituation,
      ...(t.pursuit ? { pursuit: t.pursuit.what, [t.pursuit.startsNow ? "startsPursuit" : "continuesPursuit"]: true } : {}) }));
    const realized = await call("genesis.childhood-episodes", { facts, household: { members: household.members, home: household.home },
      window: { windowId: window.windowId, ages: `${Math.floor(window.minAge)}–${Math.floor(window.maxAge)}`, situation },
      taken, pursuitHistory: pursuitHistory.slice(-4), recentEpisodes: episodes.slice(-4).map((e) => e.observableAction) }, CHILDHOOD_SCHEMAS.episodes);
    const windowEpisodes = realized.episodes.slice(0, taken.length).map((episode, index) => {
      const t = window.taken[index];
      const item = { episodeId: `ep_${window.windowId}_${index + 1}`, windowId: window.windowId, structureRef: t.structureId,
        domain: t.domain, observableAction: episode.observableAction, people: episode.people, place: episode.place,
        went: episode.went, seenBy: episode.seenBy, pursuit: t.pursuit?.what ?? null, ...(t.pursuit ? { pursuitRef: t.pursuit.pursuitRef } : {}) };
      if (t.pursuit) pursuitHistory.push({ windowId: window.windowId, pursuit: t.pursuit.what, what: item.observableAction.slice(0, 160) });
      return item;
    });
    episodes.push(...windowEpisodes);
    // How each pursuit went, and how others met it, reaches the Body, which
    // answers whether the child comes back to it.
    course.settle(window, windowEpisodes.filter((e) => e.pursuitRef).map((e) => ({ pursuitRef: e.pursuitRef,
      progress: e.went === "well" ? 1 : e.went === "badly" ? -1 : 0, regard: REGARD_SEEN[e.seenBy] ?? null })));
    const formed = await call("genesis.childhood-memories", { facts: { name: civil.name, entryAge },
      episodes: windowEpisodes.map((e, index) => ({ episodeIndex: index, observableAction: e.observableAction })) }, CHILDHOOD_SCHEMAS.memories);
    for (const m of formed.memories) {
      const episode = windowEpisodes[m.episodeIndex];
      if (!episode || m.outcome !== "remembered" || !m.rememberedContent) continue;
      memories.push({ memoryRef: `mem_${episode.episodeId}`, episodeRef: episode.episodeId, windowId: window.windowId, order: memories.length,
        rememberedContent: m.rememberedContent, rememberedMeaning: m.rememberedMeaning ?? null, salience: m.salience ?? "low", core: false });
    }
  }
  const core = chooseCore(memories);
  for (const memory of memories) if (core.has(memory.memoryRef)) {
    memory.core = true;
    const episode = episodes.find((e) => e.episodeId === memory.episodeRef);
    if (episode) episode.core = true;
  }

  windowId = null;
  const formation = await call("genesis.childhood-formation", { facts, household: { members: household.members, home: household.home,
    faith: household.faith, economy: household.economy },
    memories: memories.map((m) => ({ memoryRef: m.memoryRef, rememberedContent: m.rememberedContent, rememberedMeaning: m.rememberedMeaning, core: m.core })) },
  CHILDHOOD_SCHEMAS.formation);

  return Object.freeze({
    threadId: thread.threadId, reGenesisAt, version: "birth-center-v4",
    civil: { name: civil.name, sex: civil.sex, birthPlace: civil.birthPlace, birthDate },
    entryAge,
    household: { ...household, entryAge, strata },
    lifeCourse: { ...lifeCourse, witnessDigest: course.witnessDigest(), temperament: course.temperament, pursuits: course.pursuits(),
      around: around.map((a) => a.what) },
    episodes, memories, formation,
  });
}
