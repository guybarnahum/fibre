// Role in Fibre: a Thread's own day, lived back as it falls asleep
// (lived-at-home-and-alone design, C). Time a Thread spent at a place doing
// what it came to do, that no meeting, glance or happening recorded, is
// still its life (ADR-0051, rule 2). At sleep, World writes those stretches
// from its own facts (where, what, when, who of the household was home, how
// the Body felt then), the Thread's experience says how it lived that day,
// and its reflection decides what to keep. One experience and one
// reflection per Thread-day; nothing invented: no event, no one's words.
import { heardProvenance, nextNewsFor } from "./world-news-draw.mjs";
import { resolveLocalityGeography } from "#core/src/locality-geography.mjs";
import { createHouseholdReads, homeOf, householdHomeWith } from "./household-presence.mjs";
import { deployedNow } from "./world-environment-opportunity.mjs";
import { feltSocialBody } from "./interoceptive-cognition.mjs";
import { createEncounterVisualization } from "./lived-encounter-visualization.mjs";
import { queueThreadExperienceConsolidation } from "./lived-experience-consolidation-queue.mjs";
import { livedRegulationForLivedHistory } from "./lived-now-regulation.mjs";
import { formThreadEncounterExperience } from "./lived-thread-experience-cognition.mjs";

export const STRETCH_MIN_MS = 45 * 60_000;
const DAY_MAX_MS = 20 * 3600_000;
const STRETCHES_MAX = 8;
const BODY_LINES = 2;
const MEMORIES = 6;

function localClock(at, timeZone) {
  return new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(at));
}

const named = (member) => member.name ? `${member.name} (your ${member.role})` : `your ${member.role}`;

// The stretches of the day before this sleep: awake, at a place, 45 minutes
// or more, with no Experience of their own. Newest last.
export function unlivedStretches({ threadId, sleep, livedNowStore, livedSituations, notBefore = null }) {
  const stretches = [];
  let next = sleep;
  for (let i = 0; i < 24; i += 1) {
    const prior = livedNowStore.getPreviousSituation(threadId, next.establishedAt);
    if (prior === null || prior.wakefulness === "asleep") break;
    if (notBefore !== null && prior.establishedAt < notBefore) break;
    if (Date.parse(sleep.establishedAt) - Date.parse(prior.establishedAt) > DAY_MAX_MS) break;
    const until = next.establishedAt;
    if (prior.location?.kind === "place" && Date.parse(until) - Date.parse(prior.establishedAt) >= STRETCH_MIN_MS
      && !livedSituations.has(prior.situationId)) {
      stretches.unshift({ situation: prior, from: prior.establishedAt, until });
    }
    next = prior;
  }
  return stretches.slice(-STRETCHES_MAX);
}

// One stretch as World writes it: facts only.
export function stretchBeat({ threadId, stretch, place, household, body, newsTold = null }) {
  const timeZone = place?.timeZone ?? "UTC";
  const where = place?.physicalVenue?.displayName ?? place?.displayName ?? "a place you know";
  const doing = String(stretch.situation.activity ?? stretch.situation.outwardActivity ?? "").trim().replace(/\.$/u, "");
  const parts = [`${localClock(stretch.from, timeZone)}–${localClock(stretch.until, timeZone)}, ${where}${doing ? `: ${doing}` : ""}.`];
  if (household.length > 0) parts.push(`At home with you: ${household.map(named).join(", ")}.`);
  if (newsTold !== null) parts.push(`In conversation at home, ${newsTold.from} mentioned: ${newsTold.headline}. ${newsTold.summary}`
    + (newsTold.attribution ? ` (reported by ${newsTold.attribution})` : ""));
  if (body.length > 0) parts.push(`How you felt then: ${body.slice(0, BODY_LINES).join(" ")}`);
  // Who of its household was there, as World people: lived time together
  // (encountersOf reads it as a day with them, P2b).
  const featuring = [...new Set(household.map((member) => member.entityRef).filter((ref) => typeof ref === "string"))].slice(0, 8);
  return Object.freeze({ actorThreadId: threadId, kind: "stretch", text: parts.join(" ").slice(0, 900),
    ...(featuring.length > 0 ? { featuring } : {}) });
}

export function createWorldDayLived({
  experienceStore, livedNowStore, worldReader, semanticStateStore, memoryStore, modelAdapter,
  // World's own time: a rehearsal passes its clock; deployed, the time the
  // World environment processes share.
  onExperienceQueued = null, now = deployedNow,
  // How the Body felt at a moment of a stretch, in its own felt words.
  bodyAt = ({ thread, situation, at }) => {
    const frame = livedRegulationForLivedHistory({ thread, livedNowStore, currentSituation: situation, experienceStore, memoryStore, asOf: at });
    return frame === null ? [] : feltSocialBody(frame);
  },
} = {}) {
  for (const method of ["listDueDayLived", "nextDayLivedAt", "completeDayLived", "situationsWithExperience",
    "recordEncounterStory", "recordThreadEncounterAttention"]) {
    if (typeof experienceStore?.[method] !== "function") throw new TypeError(`World day lived requires ${method}()`);
  }

  async function live(due) {
    const sleep = livedNowStore.getSituation(due.situationId, { required: false });
    const thread = worldReader.getThread(due.threadId, { required: false });
    if (sleep === null || thread === null || thread.status === "retired") return { outcome: "gone" };
    const notBefore = experienceStore.latestLifeEpoch?.(due.threadId) ?? null;
    const since = new Date(Date.parse(sleep.establishedAt) - DAY_MAX_MS).toISOString();
    const livedSituations = experienceStore.situationsWithExperience(due.threadId, { since, until: sleep.establishedAt });
    const stretches = unlivedStretches({ threadId: due.threadId, sleep, livedNowStore, livedSituations, notBefore });
    if (stretches.length === 0) return { outcome: "nothing_unlived" };

    const household = createHouseholdReads();
    let homeNewsHeard = null;
    const beats = stretches.map((stretch) => {
      const place = livedNowStore.getWorldPlace(due.threadId, stretch.situation.location.placeRef, { required: false });
      const home = [stretch.from, stretch.until].flatMap((at) =>
        householdHomeWith({ threadId: due.threadId, situation: stretch.situation, at, livedNowStore, cache: household }));
      const uniqueHome = [...new Map(home.map((member) => [member.partyId, member])).values()];
      let newsTold = null;
      const locality = place?.locality
        ?? homeOf({ threadId: due.threadId, placeRef: stretch.situation.location.placeRef, livedNowStore })?.private?.locality
        ?? null;
      if (homeNewsHeard === null && uniqueHome.length > 0 && locality
        && typeof experienceStore.listUnheardCityNews === "function") {
        // Household members who go out to work or study bring home what the city is talking about.
        const messenger = uniqueHome.find((m) => m.day === "works" || m.day === "studies") ?? uniqueHome[0];
        // The country the home is in, from Fibre's locality data (a home's
        // World record names its country, not its code).
        const countryCode = place?.physicalVenue?.countryCode ?? place?.countryCode
          ?? resolveLocalityGeography([locality, place?.country].filter(Boolean).join(", "))?.countryCode ?? null;
        const item = nextNewsFor({ experienceStore, threadId: due.threadId, locality, countryCode, at: stretch.until });
        if (item !== null) {
          const from = named(messenger);
          const where = place?.displayName ?? "home";
          newsTold = { from, headline: item.headline, summary: item.summary, ...(item.isReal && item.attribution ? { attribution: item.attribution } : {}) };
          homeNewsHeard = { item, from, where, heardAt: stretch.until };
        }
      }
      return stretchBeat({ threadId: due.threadId, stretch, place,
        household: uniqueHome,
        body: bodyAt({ thread, situation: stretch.situation, at: new Date(Date.parse(stretch.until) - 60_000).toISOString() }),
        newsTold });
    });
    const story = { storyVersion: "encounter-story-v0.1", beats };
    const encounterStory = experienceStore.recordEncounterStory({
      occurredAt: sleep.establishedAt,
      threadPresence: [{ threadId: due.threadId, situationId: sleep.situationId }],
      story,
      visualization: createEncounterVisualization({ occurredAt: sleep.establishedAt, story,
        scene: "A Thread's own day, as it comes back to it at night.",
        sourceReferences: [sleep.situationId, ...stretches.map((stretch) => stretch.situation.situationId)] }),
    });
    if (homeNewsHeard !== null && typeof experienceStore.recordHeardCityNews === "function") {
      experienceStore.recordHeardCityNews({
        threadId: due.threadId,
        newsId: homeNewsHeard.item.newsId,
        heardAt: homeNewsHeard.heardAt,
        what: homeNewsHeard.item.headline,
        where: homeNewsHeard.where,
        from: homeNewsHeard.from,
        sourceRef: encounterStory.encounterId,
        subjectName: homeNewsHeard.item.subjectName ?? null,
        happened: homeNewsHeard.item.happened ?? null,
        ...heardProvenance(homeNewsHeard.item),
      });
    }
    const experienceText = await formThreadEncounterExperience({
      thread, situation: sleep, encounterStory,
      semanticStates: semanticStateStore?.listCurrentState?.(due.threadId) ?? [],
      memories: memoryStore?.listCurrentMemories?.(due.threadId, { inMind: "background", limit: MEMORIES, newestFirst: true }) ?? [],
      modelAdapter,
    });
    const attention = experienceStore.recordThreadEncounterAttention({
      threadId: due.threadId, encounterRef: encounterStory.encounterId, situationId: sleep.situationId,
      occurredAt: encounterStory.occurredAt, outcome: "noticed", experienceText,
    });
    await queueThreadExperienceConsolidation({ experienceStore, experienceRecord: attention.experience,
      queuedAt: attention.occurredAt, onQueued: onExperienceQueued });
    return { outcome: "lived", stretches: stretches.length, encounterRef: encounterStory.encounterId };
  }

  return Object.freeze({
    async runOnce() {
      const at = now();
      const due = experienceStore.listDueDayLived({ at, limit: 2 });
      let failed = 0, noticed = 0;
      const results = [];
      for (const item of due) {
        try {
          const result = await live(item);
          if (result.outcome === "lived") noticed += 1;
          results.push({ situationId: item.situationId, ...result });
        } catch (error) {
          failed += 1;
          results.push({ situationId: item.situationId, outcome: "failed", message: String(error?.message ?? error).slice(0, 200) });
        }
        // A day that cannot be lived back is not retried forever.
        experienceStore.completeDayLived(item.situationId);
      }
      const nextDueAt = experienceStore.nextDayLivedAt();
      return Object.freeze({ attempted: due.length, failed, noticed, nextDueAt,
        hasDue: nextDueAt !== null && Date.parse(nextDueAt) <= Date.parse(at), results: Object.freeze(results) });
    },
  });
}
