// Public Thread Observatory orchestrator: fetches bounded Thread state and composes
// the profile, FID, memory/journal, social, and debug sections.
import { renderVisualAgeAnchors } from "./visual-age-anchors.js";
import { bodySection } from "./thread-body-ui.js";
import {
  firstText,
  identityWithFidPublication,
  mergeObservatoryWorldIdentity,
  observatoryCurrentPlace,
  portraitAsset,
  portraitThumbnailAsset,
  threadName,
  threadObservatoryDebugSnapshot,
  threadSituationPlace,
} from "./thread-observatory-model.mjs";
import { disclosure, el, observatoryCopyAction, section } from "./thread-observatory-dom.js";
import {
  appearanceSection,
  dnaSection,
  identitySection,
  mediaSection,
  nowSection,
  renderThreadPersonHero,
  whoSection,
} from "./thread-observatory-profile.js";
import { reissueFidCard, renderFidSection, resumeFidReissue } from "./thread-observatory-fid.js";
import { journalSection, memoriesSection } from "./thread-observatory-memories.js";
import {
  encounterEpisodeSection,
  laterContactSection,
  lifeRecordLinks,
  socialAnalyticsSection,
  worldEventsSection,
} from "./thread-observatory-social.js";

export {
  identityWithFidPublication,
  mergeObservatoryWorldIdentity,
  observatoryCurrentPlace,
  portraitAsset,
  portraitThumbnailAsset,
  reissueFidCard,
  renderFidSection,
  renderThreadPersonHero,
  resumeFidReissue,
  threadName,
  threadObservatoryDebugSnapshot,
  threadSituationPlace,
};

export async function fetchThreadObservatory(threadId, { currentOnly = false } = {}) {
  const identityResponse = await fetch(`/api/threads/${encodeURIComponent(threadId)}/identity`, { headers:{ Accept:"application/json" }, cache:"no-store" });
  const payload = await identityResponse.json().catch(() => null);
  if (!identityResponse.ok) {
    const error = new Error(payload?.detail ?? payload?.error ?? `HTTP ${identityResponse.status}`);
    error.payload = payload;
    error.status = identityResponse.status;
    throw error;
  }

  let memories = [];
  let memoryError = null;
  let encounterStories = [];
  let livedNow = null;
  let encounterError = null;
  let experienceJournalEntries = [];
  let socialInteractions = [];
  let socialOpportunities = [];
  let experienceConsolidation = Object.freeze({ queued:Object.freeze([]), consolidations:Object.freeze([]) });
  let contactOutreach = Object.freeze({ attempts:Object.freeze([]), sent:Object.freeze([]) });
  let semanticStates = [];
  let lifeRelations = [];
  let journal = null;
  let journalError = null;
  let deepWorld = null;
  try {
    const response = await fetch(`/api/threads/${encodeURIComponent(threadId)}/observatory${currentOnly ? "?view=current" : ""}`, { headers:{ Accept:"application/json" }, cache:"no-store" });
    const observatoryPayload = await response.json().catch(() => null);
    if (!response.ok) throw new Error(observatoryPayload?.detail ?? observatoryPayload?.error?.detail ?? observatoryPayload?.error?.code ?? observatoryPayload?.error ?? `HTTP ${response.status}`);
    const observatory = observatoryPayload?.observatory ?? null;
    if (!observatory || observatory.threadId !== threadId) throw new Error("World Observatory returned mismatched Thread");
    memories = Array.isArray(observatory.memories) ? observatory.memories : [];
    encounterStories = Array.isArray(observatory.encounterStories) ? observatory.encounterStories : [];
    livedNow = observatory.livedNow ?? null;
    socialInteractions = Array.isArray(observatory.socialInteractions) ? observatory.socialInteractions : [];
    socialOpportunities = Array.isArray(observatory.socialOpportunities)
      ? observatory.socialOpportunities : [];
    experienceJournalEntries = Array.isArray(observatory.experienceJournalEntries)
      ? observatory.experienceJournalEntries
      : [];
    experienceConsolidation = observatory.experienceConsolidation
      && typeof observatory.experienceConsolidation === "object"
      ? structuredClone(observatory.experienceConsolidation)
      : { queued:[], consolidations:[] };
    contactOutreach = observatory.contactOutreach
      && typeof observatory.contactOutreach === "object"
      ? structuredClone(observatory.contactOutreach)
      : { attempts:[], sent:[] };
    semanticStates = Array.isArray(observatory.semanticStates) ? observatory.semanticStates : [];
    lifeRelations = Array.isArray(observatory.lifeRelations) ? observatory.lifeRelations : [];
    deepWorld = {
      thread:observatory.thread ?? null,
      civilRegistration:observatory.civilRegistration ?? null,
      embodiments:Array.isArray(observatory.embodiments) ? observatory.embodiments : [],
      symbolicGenomes:Array.isArray(observatory.symbolicGenomes) ? observatory.symbolicGenomes : [],
    };
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    memoryError = detail;
    encounterError = detail;
  }
  if (!currentOnly) {
    try {
      const response = await fetch(`/api/threads/${encodeURIComponent(threadId)}/journal`, { headers:{ Accept:"application/json" }, cache:"no-store" });
      const journalPayload = await response.json().catch(() => null);
      if (!response.ok) throw new Error(journalPayload?.detail ?? journalPayload?.error ?? `HTTP ${response.status}`);
      journal = journalPayload?.journal ?? null;
    } catch (error) {
      journalError = error instanceof Error ? error.message : String(error);
    }
  }

  const identity = mergeObservatoryWorldIdentity(payload.identity ?? {}, deepWorld);
  return Object.freeze({
    ...payload,
    identity,
    memories:Object.freeze(memories),
    memoryError,
    encounterStories:Object.freeze(encounterStories),
    livedNow,
    socialInteractions:Object.freeze(socialInteractions),
    socialOpportunities:Object.freeze(socialOpportunities),
    encounterError,
    experienceJournalEntries:Object.freeze(experienceJournalEntries),
    experienceConsolidation:Object.freeze({
      queued:Object.freeze([...(experienceConsolidation.queued ?? [])]),
      consolidations:Object.freeze([...(experienceConsolidation.consolidations ?? [])]),
    }),
    contactOutreach:Object.freeze({
      attempts:Object.freeze([...(contactOutreach.attempts ?? [])]),
      sent:Object.freeze([...(contactOutreach.sent ?? [])]),
    }),
    semanticStates:Object.freeze([...semanticStates]),
    lifeRelations:Object.freeze([...lifeRelations]),
    journal,
    journalError,
  });
}

export function renderThreadObservatory({
  identity,
  threadId,
  memories = [],
  memoryError = null,
  encounterStories = [],
  livedNow = null,
  socialInteractions = [],
  encounterError = null,
  experienceJournalEntries = [],
  experienceConsolidation = null,
  contactOutreach = null,
  semanticStates = [],
  lifeRelations = [],
  journal = null,
  journalError = null,
  deferredHistory = false,
} = {}) {
  const view = el("div", "thread-person-view");
  view.append(
    observatoryCopyAction({
      identity, threadId, memories, memoryError, livedNow, encounterStories,
      encounterError, experienceConsolidation, experienceJournalEntries, semanticStates, lifeRelations,
    }),
    renderThreadPersonHero(identity, threadId, livedNow),
    ...(!deferredHistory ? [lifeRecordLinks()] : []),
    identitySection(identity, threadId, livedNow),
    renderFidSection(identity, threadId),
    nowSection(identity, livedNow),
    bodySection(threadId),
  );
  let deferredPlaceholder = null;
  if (deferredHistory) {
    const placeholder = section("Lived history", "On demand");
    placeholder.dataset.observatoryHistory = "deferred";
    placeholder.classList.add("thread-history-link");
    const link = el("a", "button-link secondary", "Explore Life & Causes →");
    link.href = "/life?thread=" + encodeURIComponent(threadId);
    placeholder.append(
      el("p", "thread-empty-note", "View World events, encounters, Journal and Memories in the dedicated Life & Causes workspace. History loads only when requested."),
      link,
    );
    deferredPlaceholder = placeholder;
  } else {
    view.append(renderThreadLifeHistory({
      identity, threadId, memories, memoryError, encounterStories, livedNow,
      socialInteractions, encounterError, experienceJournalEntries,
      experienceConsolidation, contactOutreach, semanticStates, lifeRelations,
      journal, journalError,
    }));
  }
  const who = whoSection(identity); if (who) view.append(who);
  const appearance = appearanceSection(identity); if (appearance) view.append(appearance);
  view.append(renderVisualAgeAnchors({ threadId, threadName:threadName(identity) }));
  const media = mediaSection(identity); if (media) view.append(media);
  if (!deferredHistory) { const dna = dnaSection(identity); if (dna) view.append(dna); }

  const records = el("section", "thread-records");
  records.append(el("h3", null, "Records"));
  if (identity.world?.civilRegistration) records.append(disclosure("Civil identity & World registration", identity.world.civilRegistration));
  if ((identity.world?.embodiments ?? []).length) records.append(disclosure("Current embodiments", identity.world.embodiments));
  if (identity.world?.thread?.provenance) {
    records.append(disclosure("Technical provenance", {
      threadId:identity.world.thread.threadId,
      status:identity.world.thread.status,
      version:identity.world.thread.version,
      provenance:identity.world.thread.provenance,
    }));
  }
  if (identity.presentation) records.append(disclosure("Current public Presentation", identity.presentation));
  view.append(records);
  if (deferredPlaceholder !== null) view.append(deferredPlaceholder);
  return view;
}

// Existing detailed presentations have one owner. Thread pages link here;
// Life & Causes requests them intentionally after a bounded history read.
export function renderThreadLifeHistory({
  identity = {}, threadId, memories = [], memoryError = null, encounterStories = [],
  livedNow = null, socialInteractions = [], encounterError = null,
  experienceJournalEntries = [], experienceConsolidation = null,
  contactOutreach = null, semanticStates = [], lifeRelations = [],
  journal = null, journalError = null,
} = {}) {
  const view = el("div", "thread-life-history");
  view.append(
    worldEventsSection({ livedNow, encounterStories, encounterError }),
    encounterEpisodeSection({
      identity, threadId, encounterStories, encounterError, livedNow,
      experienceConsolidation, experienceJournalEntries, memories,
      semanticStates, lifeRelations,
    }),
    memoriesSection(memories, firstText(
      identity.birthDate,
      identity.world?.thread?.identity?.birthDate,
    ), memoryError),
    journalSection(journal, journalError, [
      ...experienceJournalEntries,
      ...((experienceConsolidation?.consolidations ?? [])
        .map((item) => item.journal).filter(Boolean)),
    ]),
    socialAnalyticsSection({
      threadId, encounterStories, socialInteractions, experienceConsolidation,
      experienceJournalEntries, memories, semanticStates, lifeRelations,
    }),
    laterContactSection(contactOutreach),
  );
  return view;
}
