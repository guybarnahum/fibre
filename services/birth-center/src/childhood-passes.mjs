// Role in Fibre: Birth Center v4 childhood passes (ADR-0053): the model half.
// Given Fibre's facts (civil identity, entry age, the deterministic life
// course of childhood-life-course.mjs), realize a whole childhood:
//   0 household (people who last, home, faith, economy, the era),
//   1 life course (each window's situation, turning points),
//   2 episodes per window: what the child did among what its world offered,
//     and what happened in it, in core's vocabulary; each is then lived by
//     the child's own Body (childhood-body.mjs), whose words come back as
//     what the child carries into the next years,
//   3 memories per window, in the words of the adult remembering, as clear as
//     the Body was moved (the weight is the Body's, never the model's),
//   4 formation at entry (narrative self, object-level interests, skills,
//     tastes, life relations, and the identifications its self-image rests
//     on, each citing the memories that moved it).
// The candidate is provisional: it crosses into the World only through
// admission. Historical cognition never receives the genome; it receives the
// Body's words, as a Thread's cognition does in the present.
import { birthCenterPromptText } from "./genesis-prompt-bundle.mjs";
import { resolveLocalityGeography } from "#core/src/locality-geography.mjs";
import { canonicalJson, sha256 } from "./genesis-development-contracts.mjs";
import { CHILDHOOD_LIFE_COURSE_VERSION, befallsFor, birthDateFor, entryAgeFor, householdStrataFor, lifeWindows, offersFor } from "./childhood-life-course.mjs";
import { householdPastimesFor, householdWorkFor, localAffordancesFor } from "./childhood-affordances.mjs";
import { CHILDHOOD_HAPPENINGS, CHILDHOOD_HAPPENING_WORDS, bodyBetween, doingKey, livedMoment } from "./childhood-body.mjs";
import { createChildhoodSocialLife } from "./childhood-bonds.mjs";
import { DEFAULT_ORGANISM_POLICY } from "#core/src/organism-policy.mjs";
import { developmentFrom } from "#core/src/development.mjs";

const str = (max) => ({ type: "string", minLength: 1, maxLength: max });
const nstr = (max) => ({ anyOf: [str(max), { type: "null" }] });
const obj = (properties) => ({ type: "object", additionalProperties: false, required: Object.keys(properties), properties });
const arr = (items, max, min = 0) => ({ type: "array", items, minItems: min, maxItems: max });
export const EPISODES_PER_WINDOW = 4;
// Where a self-image comes from (identity domain self_authored_identity): a
// person in its life, a story or lesson, how it was raised, its own deeds.
export const IDENTIFICATION_PROVENANCE = Object.freeze(["relational", "intellectual_formation", "upbringing_cultural", "historical_experienced"]);
export const IDENTIFICATIONS_KEPT = 5;
// What a self-image is about, so a decision hears only the ones that bear on
// it (Living Loop design §4.1; Q3, Dec 22: given all of them, the choosing
// call stretched "I don't talk over others" into honesty about a wallet).
export const IDENTIFICATION_CONCERNS = Object.freeze(["money_and_property", "honesty_and_truth", "promises_and_loyalty", "work_and_craft",
  "family_and_care", "respect_and_standing", "faith_and_belonging", "fear_and_safety", "others_in_need"]);

// What takes a household member out of the house by day, and what they are
// to the child, as facts beside the prose (household-presence.mjs reads them).
export const DAILY_SCHEDULES = Object.freeze(["home", "works", "studies"]);
export const HOUSEHOLD_RELATION_KINDS = Object.freeze(["social_parent", "sibling", "ancestor", "child", "social_contact"]);

// Caps are ceilings, not targets: about twice what the prompts ask for, so a
// cut-off is rare and caught (qualityOf).
// When a member is at home and awake, as their own life makes it (data World
// reads for who is home; no role → hours rule in code). Venue-schedule shape.
const CLOCK = { type: "string", pattern: "^([01]\\d|2[0-3]):[0-5]\\d$" };
const HOME_WINDOW = obj({ days: arr({ type: "integer", minimum: 0, maximum: 6 }, 7, 1), from: CLOCK, to: CLOCK });

export const CHILDHOOD_SCHEMAS = Object.freeze({
  household: obj({
    // Prose for the reader beside the facts World reads (Gemini's audit, Dec
    // 24): never parse what Fibre itself wrote.
    home: obj({ neighbourhood: str(320), dwelling: str(400), shortLabel: str(60), subCityName: nstr(60), neighbourhoodName: str(60),
      scale: { type: "string", enum: ["dwelling", "compound"] } }),
    economy: str(600),
    faith: obj({ tradition: str(80), practice: str(400) }),
    languages: arr(str(40), 5, 1),
    schooling: str(480),
    members: arr(obj({ name: str(60), role: str(60), birthYear: { type: "integer", minimum: 1900, maximum: 2030 },
      occupation: str(200), circumstances: str(500), pastime: nstr(200), livedWithChild: { type: "boolean" }, aliveAtEntry: { type: "boolean" },
      livesAt: str(200), livesAtHome: { type: "boolean" }, dailySchedule: { type: "string", enum: [...DAILY_SCHEDULES] },
      presenceWindows: arr(HOME_WINDOW, 7),
      relationKind: { type: "string", enum: [...HOUSEHOLD_RELATION_KINDS] },
      holds: arr(obj({ claim: str(240), concerns: arr({ type: "string", enum: [...IDENTIFICATION_CONCERNS] }, 2, 1) }), 3) }), 12, 2),
    eraEvents: arr(obj({ year: { type: "integer", minimum: 1950, maximum: 2030 }, event: str(300), howMet: str(400) }), 8),
  }),
  lifeCourse: obj({
    windows: arr(obj({ windowId: str(16), situation: str(700) }), 14, 14),
    turningPoints: arr(obj({ windowId: str(16), what: str(500), people: arr(str(60), 6) }), 4, 2),
  }),
  episodes: obj({
    episodes: arr(obj({ structureId: nstr(80), befallId: nstr(60), doing: str(120), observableAction: str(1000), people: arr(str(60), 6), place: str(200), atHome: { type: "boolean" },
      happenings: arr(obj({ happened: { type: "string", enum: [...CHILDHOOD_HAPPENING_WORDS] }, to: str(60), by: nstr(60),
        struck: { anyOf: [{ type: "string", enum: ["admire", "ordinary", "dislike"] }, { type: "null" }] } }), 6) }), EPISODES_PER_WINDOW, 1),
  }),
  memories: obj({
    memories: arr(obj({ episodeIndex: { type: "integer", minimum: 0, maximum: EPISODES_PER_WINDOW - 1 },
      rememberedContent: str(800), rememberedMeaning: nstr(400) }), EPISODES_PER_WINDOW, 1),
  }),
  formation: obj({
    selfModel: str(1600),
    interests: arr(obj({ subject: str(120), draw: str(500), evidence: arr(str(40), 6, 1) }), 4, 1),
    skills: arr(obj({ skill: str(120), standing: str(300) }), 6),
    tastes: arr(str(200), 8),
    lifeRelations: arr(obj({ name: str(60), relation: str(60), alive: { type: "boolean" }, where: str(200), standing: str(400) }), 12),
    identifications: arr(obj({ claim: str(300), figure: nstr(80), stance: { anyOf: [{ type: "string", enum: ["like", "not_like"] }, { type: "null" }] },
      provenanceKind: { type: "string", enum: [...IDENTIFICATION_PROVENANCE] },
      concerns: arr({ type: "string", enum: [...IDENTIFICATION_CONCERNS] }, 2, 1), sourceMemoryRefs: arr(str(40), 4, 1) }), 8),
    views: arr(obj({ claim: str(300), provenanceKind: { type: "string", enum: [...IDENTIFICATION_PROVENANCE] },
      from: nstr(80), stance: { anyOf: [{ type: "string", enum: ["shares", "turns_from"] }, { type: "null" }] },
      concerns: arr({ type: "string", enum: [...IDENTIFICATION_CONCERNS] }, 2, 1), sourceMemoryRefs: arr(str(40), 4, 1) }), 4),
  }),
});

const request = ({ id, input, schema, threadId }) => ({
  systemPrompt: birthCenterPromptText(id), promptRef: `${id}@1`, cacheKey: `childhood_${id}:${threadId}`, latency: "minutes",
  input, responseSchema: schema, clientRequestId: `${id}_${sha256(canonicalJson(input)).slice(0, 40)}`,
});

// A text cut off at its cap, or a stray token of another script (seen at
// cut-offs, Dec 21), is recorded; a stray script at the very end is trimmed.
const FOREIGN = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/u;
export function qualityOf(output, schema, quality = { truncated: [], foreignScript: [] }, at = "") {
  const node = schema.anyOf ? schema.anyOf.find((s) => s.type !== "null") : schema;
  if (typeof output === "string") {
    let text = output;
    if (FOREIGN.test(text)) {
      quality.foreignScript.push(at);
      text = text.replace(/[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]+[?？]?$/u, "").trimEnd();
    }
    if (node?.maxLength && output.length >= node.maxLength) quality.truncated.push(at);
    return text || output;
  }
  if (Array.isArray(output)) return output.map((item, index) => qualityOf(item, node.items, quality, `${at}[${index}]`));
  if (output && typeof output === "object" && node?.properties) {
    return Object.fromEntries(Object.entries(output).map(([key, value]) => [key, node.properties[key] ? qualityOf(value, node.properties[key], quality, `${at}.${key}`) : value]));
  }
  return output;
}

// The few memories a life keeps returning to: those that moved the Body most,
// at most one per window, spread over the years.
export const CORE_MEMORIES = 6;
const CORE_FROM = 0.3;
export function chooseCore(memories) {
  const ranked = [...memories].sort((a, b) => b.salience - a.salience || a.order - b.order);
  const chosen = new Set(), windows = new Set();
  for (const memory of ranked) {
    if (chosen.size >= CORE_MEMORIES || memory.salience < CORE_FROM) break;
    if (windows.has(memory.windowId)) continue;
    chosen.add(memory.memoryRef); windows.add(memory.windowId);
  }
  return chosen;
}
// How clearly it is remembered, by how much the Body was moved: words for the
// remembering cognition, never a weight it chooses.
// Moved: at least as much as a memory held clearly.
const MOVED = 0.3;
const round3 = (value) => Math.round(value * 1000) / 1000;
export const clarityOf = (intensity) => (intensity >= 0.75 ? "vivid" : intensity >= 0.3 ? "clear" : "faint");

// A self-image rests on what was lived and moved it (Living Loop design
// §4.10, I9): each cites memories that exist, at least one held clearly; one
// measured against a person or a figure from a story names someone a cited
// memory that moved it holds. What does not rest on its life is dropped, never rewritten; with none
// left the Mind is silent at entry rather than written for it.
const plain = (text) => String(text ?? "").toLowerCase().normalize("NFKD").replace(/[^\p{L}\p{N} ]+/gu, " ").replace(/\s+/gu, " ").trim();
// A view (docs/operations/views-design.md) rests on its life the same way: on
// memories that exist, one at least that moved it. One taken from a person,
// shared or turned from, names whose it is, and a memory that moved the child
// holds that person, as a self-image measured against someone does.
const STANCE_AS_FIGURE = Object.freeze({ shares: "like", turns_from: "not_like" });
export function groundedViews(views, lived) {
  return groundedIdentifications(views.map((view) => ({ ...view, figure: view.from ?? null,
    stance: view.from ? STANCE_AS_FIGURE[view.stance] ?? null : null, viewStance: view.stance ?? null })), lived)
    .filter((view) => !view.figure || view.stance !== null)
    .map(({ figure, stance: _stance, viewStance, ...view }) => ({ ...view, from: figure ?? null, stance: figure ? viewStance : null }));
}
export function groundedIdentifications(identifications, { memories, episodes }) {
  const memoryOf = new Map(memories.map((m) => [m.memoryRef, m]));
  const episodeOf = new Map(episodes.map((e) => [e.episodeId, e]));
  const told = (memory) => {
    const episode = episodeOf.get(memory.episodeRef);
    return plain([memory.rememberedContent, memory.rememberedMeaning, episode?.observableAction, ...(episode?.people ?? []),
      ...(episode?.happenings ?? []).flatMap((h) => [h.to, h.by])].join(" "));
  };
  const seen = new Set();
  return identifications.map((item) => ({ ...item, sourceMemoryRefs: [...new Set(item.sourceMemoryRefs)].filter((ref) => memoryOf.has(ref)) }))
    .filter((item) => item.sourceMemoryRefs.some((ref) => memoryOf.get(ref).salience >= MOVED))
    .filter((item) => {
      if (!item.figure) return item.stance === null || item.stance === undefined;
      const name = plain(item.figure);
      const first = name.split(" ").find((word) => word.length >= 3) ?? name;
      return name.length > 0 && item.sourceMemoryRefs.filter((ref) => memoryOf.get(ref).salience >= MOVED).some((ref) => {
        const text = ` ${told(memoryOf.get(ref))} `;
        return text.includes(` ${name} `) || text.includes(` ${first} `);
      });
    })
    .filter((item) => {
      const key = plain(item.claim);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .map((item) => ({ ...item, stance: item.figure ? item.stance ?? "like" : null }))
    .slice(0, IDENTIFICATIONS_KEPT);
}

const YEAR_MS = 365.2425 * 86_400_000;
const momentAt = (birthDate, age) => new Date(Date.parse(`${birthDate}T12:00:00Z`) + age * YEAR_MS).toISOString();

// One whole childhood for a Thread being re-born (or born) under v4.
// `dealt`: what earlier childhoods of this cohort were given (around,
// pastimes, work), counted, so a cohort spreads (childhood-affordances.mjs).
export async function composeChildhood({ thread, reGenesisAt, seed, modelAdapter, onCall = null, avoidNames = [],
  organismPolicy = DEFAULT_ORGANISM_POLICY, dealt = {} }) {
  const civil = { name: thread.identity.name, sex: thread.identity.sex, birthPlace: thread.identity.birthPlace?.displayName ?? thread.identity.birthCity,
    languages: thread.identity.languages ?? [], culture: thread.identity.culture ?? [] };
  const genome = { urgeProjection: thread.genome?.urgeProjection ?? null, runtimeBaselines: thread.genome?.runtimeBaselines ?? {} };
  const entryAge = entryAgeFor({ threadId: thread.threadId, seed });
  const birthDate = birthDateFor({ threadId: thread.threadId, seed, entryAge, reGenesisAt });
  const lifeWindowsAll = lifeWindows(entryAge);
  const quality = { truncated: [], foreignScript: [], unrealizedBefalls: [] };
  let step = 0, windowId = null;
  const steps = 3 + 2 * lifeWindowsAll.length;
  const call = async (id, input, schema) => {
    const result = await modelAdapter.invoke(request({ id, input, schema, threadId: thread.threadId }));
    step += 1;
    onCall?.({ id, step, steps, windowId, name: civil.name, provenance: result.provenance ?? null, usage: result.usage ?? result.provenance?.usage ?? null });
    return qualityOf(result.output, schema, quality, id.replace("genesis.childhood-", ""));
  };
  const facts = { name: civil.name, sex: civil.sex, birthDate, entryAge, birthPlace: civil.birthPlace, languages: civil.languages,
    origins: civil.culture, enteredFibreAt: reGenesisAt };
  const city = resolveLocalityGeography(civil.birthPlace ?? "");
  const strata = householdStrataFor({ threadId: thread.threadId, seed, name: civil.name, languages: civil.languages,
    ...(city === null ? {} : { cityKey: `${city.countryCode}/${city.city}` }) });

  const pastimesInHousehold = householdPastimesFor({ threadId: thread.threadId, seed, strata, dealt: dealt.pastimes ?? null });
  const otherWork = householdWorkFor({ threadId: thread.threadId, seed, strata, dealt: dealt.work ?? null });
  const authored = await call("genesis.childhood-household", { facts, household: strata, pastimes: pastimesInHousehold, otherWork,
    avoidNames: [...avoidNames] }, CHILDHOOD_SCHEMAS.household);
  // The child is the subject, never a member of its own household.
  const self = civil.name.toLowerCase();
  // The sub-city is Fibre's fact when the city's data fixed one; the model
  // names it only where the city has none in data.
  const home = { ...authored.home, subCityName: strata.subCity ?? authored.home.subCityName ?? null };
  const household = { ...authored, home, members: authored.members.filter((m) => m.name.toLowerCase() !== self && !/subject|self\b/iu.test(m.role)) };
  // What is around this child: the pursuits its world makes reachable, and
  // what the people of its household do. Circumstances, not passions.
  const around = localAffordancesFor({ threadId: thread.threadId, seed, strata, dealt: dealt.around ?? null }).map((a) => a.what);
  const pastimes = household.members.filter((m) => m.pastime).map((m) => ({ name: m.name, role: m.role, pastime: m.pastime }));
  const windows = lifeWindowsAll.map(({ windowId: id, minAge, maxAge }) => ({ windowId: id, ages: `${Math.floor(minAge)}–${Math.floor(maxAge)}`,
    years: `${Number(birthDate.slice(0, 4)) + Math.floor(minAge)}–${Number(birthDate.slice(0, 4)) + Math.floor(maxAge)}` }));
  const lifeCourse = await call("genesis.childhood-life-course", { facts, household, windows }, CHILDHOOD_SCHEMAS.lifeCourse);

  // The people of this childhood as its Body comes to hold them (the shared social Body).
  const social = createChildhoodSocialLife({ members: household.members, birthDate, genome, organismPolicy });
  const episodes = [], memories = [], offeredByWindow = [], befallsByWindow = [];
  // What moved the Body, moment by moment; later years are felt by the Body
  // these years made (development; nothing changes at plasticity 0).
  const feltLedger = [];
  const developedAt = (at) => {
    const offsets = developmentFrom({ ledger: feltLedger, at, birthDate, policy: organismPolicy });
    return Object.keys(offsets).length === 0 ? null : offsets;
  };
  const doings = new Map();
  for (const lifeWindow of lifeWindowsAll) {
    windowId = lifeWindow.windowId;
    const offered = offersFor({ threadId: thread.threadId, seed, window: lifeWindow });
    offeredByWindow.push({ windowId, offered: offered.map((o) => o.structureId) });
    // What befalls it in these years, whether it chooses or not (Fibre's fact).
    const befalls = befallsFor({ threadId: thread.threadId, seed, window: lifeWindow, strata });
    const situation = lifeCourse.windows.find((w) => w.windowId === windowId)?.situation ?? "";
    const windowAt = momentAt(birthDate, lifeWindow.minAge);
    const bodyNow = bodyBetween({ at: windowAt, genome, organismPolicy, development: developedAt(windowAt) });
    const realized = await call("genesis.childhood-episodes", { facts, household: { members: household.members, home: household.home },
      window: { windowId, ages: `${Math.floor(lifeWindow.minAge)}–${Math.floor(lifeWindow.maxAge)}`, situation },
      offered: offered.map(({ structureId, abstractSituation }) => ({ structureId, abstractSituation })),
      befalls: befalls.map(({ befallId, abstractSituation, who, happeningWords }) => ({ befallId, abstractSituation, who, happeningWords })), around, pastimes,
      bodyNow, lived: episodes.slice(-8).map((e) => ({ windowId: e.windowId, doing: e.doing, what: e.observableAction.slice(0, 240), felt: e.felt })),
      doneBefore: [...doings.values()].map((d) => d.doing), happeningWords: CHILDHOOD_HAPPENINGS }, CHILDHOOD_SCHEMAS.episodes);
    const span = lifeWindow.maxAge - lifeWindow.minAge;
    const windowEpisodes = realized.episodes.map((episode, index, all) => {
      const episodeId = `ep_${windowId}_${index + 1}`;
      const key = doingKey(episode.doing);
      const firstTime = !doings.has(key);
      const deeper = !firstTime && episode.happenings.some((h) => h.happened === "achieved" && h.to === "self");
      const at = momentAt(birthDate, lifeWindow.minAge + ((index + 0.5) / all.length) * span);
      const held = social.live({ at, episodeRef: episodeId, present: episode.people, happenings: episode.happenings });
      const lived = livedMoment({ at, episodeRef: episodeId, happenings: episode.happenings, present: episode.people,
        firstTime, deeper, genome, organismPolicy, social: held, development: developedAt(at) });
      feltLedger.push(...lived.ledger);
      if (!doings.has(key)) doings.set(key, { doing: episode.doing, times: [] });
      doings.get(key).times.push({ windowId, episodeId, intensity: lived.intensity, felt: lived.felt });
      const offer = offered.find((o) => o.structureId === episode.structureId) ?? null;
      const befall = befalls.find((b) => b.befallId === episode.befallId) ?? null;
      return { episodeId, windowId, at, structureRef: offer?.structureId ?? null, domain: offer?.domain ?? null,
        befallRef: befall?.befallId ?? null, befallKind: befall?.kind ?? null, doing: episode.doing,
        observableAction: episode.observableAction, people: episode.people, place: episode.place, atHome: episode.atHome === true,
        happenings: episode.happenings, firstTime, deeper, felt: lived.felt, intensity: lived.intensity };
    });
    episodes.push(...windowEpisodes);
    // Each befall is lived as one of the episodes, in its own happening words;
    // one left out or softened away is recorded, never filled in by Fibre.
    befallsByWindow.push({ windowId, befalls: befalls.map((b) => {
      const lived = windowEpisodes.find((e) => e.befallRef === b.befallId);
      return { befallId: b.befallId, kind: b.kind, episodeRef: lived?.episodeId ?? null,
        asDrawn: Boolean(lived?.happenings.some((h) => b.happeningWords.includes(h.happened))) };
    }) });
    for (const b of befallsByWindow.at(-1).befalls) if (!b.asDrawn) quality.unrealizedBefalls.push(b.befallId);
    const formed = await call("genesis.childhood-memories", { facts: { name: civil.name, entryAge },
      episodes: windowEpisodes.map((e, index) => ({ episodeIndex: index, observableAction: e.observableAction, felt: e.felt,
        clarity: clarityOf(e.intensity) })) }, CHILDHOOD_SCHEMAS.memories);
    for (const m of formed.memories) {
      const episode = windowEpisodes[m.episodeIndex];
      if (!episode || memories.some((x) => x.episodeRef === episode.episodeId)) continue;
      memories.push({ memoryRef: `mem_${episode.episodeId}`, episodeRef: episode.episodeId, windowId, order: memories.length,
        rememberedContent: m.rememberedContent, rememberedMeaning: m.rememberedMeaning ?? null,
        salience: episode.intensity, clarity: clarityOf(episode.intensity), felt: episode.felt, core: false });
    }
  }
  const core = chooseCore(memories);
  for (const memory of memories) if (core.has(memory.memoryRef)) {
    memory.core = true;
    const episode = episodes.find((e) => e.episodeId === memory.episodeRef);
    if (episode) episode.core = true;
  }

  // What it kept coming back to and that kept moving it: each thing done
  // more than once whose returns moved the Body (after the first time, whose
  // lift is newness), with how those times felt in its own Body's words.
  // Something it came back to that left it cold is habit, not love (lab run
  // 4: formation named football from returns felt at 0.1).
  const kept = [...doings.values()].filter((d) => d.times.length >= 2)
    .map((d) => ({ doing: d.doing, times: d.times.length, windows: [...new Set(d.times.map((t) => t.windowId))],
      felt: [...new Set(d.times.slice(1).flatMap((t) => t.felt))].slice(0, 6),
      movedAgain: round3(d.times.slice(1).reduce((sum, t) => sum + t.intensity, 0) / (d.times.length - 1)) }))
    .filter((d) => d.movedAgain >= MOVED)
    .sort((a, b) => b.movedAgain - a.movedAgain || b.times - a.times);
  windowId = null;
  const formed = await call("genesis.childhood-formation", { facts, household: { members: household.members, home: household.home,
    faith: household.faith, economy: household.economy }, kept,
    memories: memories.map((m) => {
      const episode = episodes.find((e) => e.episodeId === m.episodeRef);
      return { memoryRef: m.memoryRef, rememberedContent: m.rememberedContent, rememberedMeaning: m.rememberedMeaning,
        clarity: m.clarity, felt: m.felt, core: m.core, people: episode?.people ?? [],
        struck: (episode?.happenings ?? []).filter((h) => h.struck && h.to && h.to !== "self").map((h) => ({ name: h.to, struck: h.struck })) };
    }) },
  CHILDHOOD_SCHEMAS.formation);
  // An interest rests on what was lived and moved it: each cites memories
  // that exist, and at least one held clearly (the Body was moved).
  const salienceOf = new Map(memories.map((m) => [m.memoryRef, m.salience]));
  const formation = { ...formed, interests: formed.interests.map((i) => ({ ...i, evidence: i.evidence.filter((ref) => salienceOf.has(ref)) }))
    .filter((i) => i.evidence.some((ref) => salienceOf.get(ref) >= MOVED)),
  identifications: groundedIdentifications(formed.identifications ?? [], { memories, episodes }),
  views: groundedViews(formed.views ?? [], { memories, episodes }) };

  const witnessDigest = `sha256:${sha256(canonicalJson({ version: CHILDHOOD_LIFE_COURSE_VERSION, threadId: thread.threadId, seed, entryAge,
    around, offered: offeredByWindow, befalls: befallsByWindow.map((w) => [w.windowId, w.befalls.map((b) => b.befallId)]),
    lived: episodes.map((e) => [e.episodeId, doingKey(e.doing), e.firstTime, e.deeper, e.intensity]) }))}`;
  return Object.freeze({
    threadId: thread.threadId, reGenesisAt, version: "birth-center-v4",
    civil: { name: civil.name, sex: civil.sex, birthPlace: civil.birthPlace, birthDate },
    entryAge,
    // Each member carries the lived record of the childhood with them
    // (childhoodHistory), so the World's Body knows them on day one.
    household: { ...household, entryAge, strata, offered: { pastimes: pastimesInHousehold, work: otherWork },
      members: household.members.map((member) => ({ ...member, childhoodHistory: social.historyOf(member.name, { until: reGenesisAt }) })) },
    lifeCourse: { ...lifeCourse, witnessDigest, offered: offeredByWindow, befalls: befallsByWindow, around, kept },
    episodes, memories, formation, feltLedger, quality,
  });
}
