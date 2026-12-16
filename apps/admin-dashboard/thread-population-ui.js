// Admin operator mode controller coordinating Threads, Birth Center, Appearance, Stillborn, and Activity views.
import {
  appearanceCoverageTopSummary,
  loadAppearanceCoverage,
  loadAppearanceExperiments,
} from "./appearance-coverage-ui.js";
import { operatorModeFromLocation } from "./operator-route.js";
import {
  populationFilterCount,
  threadMatchesPopulationFilter,
} from "./thread-population-filter.js";
import { watchAdminLive } from "./admin-live.js";
import {
  appearanceExperimentsViewKey,
  invalidateView,
  threadPopulationViewKey,
} from "./view-invalidation.js";
import { setRefreshButtonState, setWaitingContent } from "./fa-icons.js";
import { rememberPopulationThread } from "./thread-label-cache.js";
import {
  forgetThreadPortrait,
  hideThreadPortraitPreview,
  refreshThreadPortraitUrl,
} from "./thread-person-ui.js";
import {
  compareThreads,
  operatorUrl,
  summarizePopulation,
} from "./thread-population-model.mjs";
import {
  createThreadPopulationMapController,
  renderActivitySummaryLabels,
  renderAppearanceTopSummary,
  renderBirthCenterTopSummary,
  renderLifeScoreboard,
  renderStillbornTopSummary,
  renderSummary,
  renderThreadsTopSummary,
  stillbornRow,
  threadRow,
} from "./thread-population-table.js";
import { createBirthCenterController } from "./birth-center-panel.js";

const $ = (selector) => document.querySelector(selector);
const view = $("#threads-view");
const activityViewPanel = $(".activity-view-panel");
const appearanceView = $("#appearance-view");
const rows = $("#thread-population-rows");
const empty = $("#thread-population-empty");
const threadPopulationMapShell = $(".thread-population-map-shell");
const threadPopulationMapSummary = $("#thread-population-map-summary");
const threadPopulationRepairGeography = $("#thread-population-repair-geography");
const threadPopulationFilterMigration = $("#thread-population-filter-migration");
const stillbornView = $("#stillborn-view");
const stillbornRows = $("#stillborn-rows");
const stillbornEmpty = $("#stillborn-empty");
const birthCenterView = $("#birth-center-view");

let active = false;
let populationMode = "threads";
let loading = false;
let priorAutoRefresh = true;
let population = [];
let stillborn = [];
let populationFilter = "all";
let sortState = { key:"lastActivity", direction:"desc" };
let stopPopulationLive = null;
let stopAppearanceExperimentsLive = null;

const threadMap = createThreadPopulationMapController({
  shell:threadPopulationMapShell,
  mapNode:$(".thread-population-map"),
  summaryNode:threadPopulationMapSummary,
  repairButton:threadPopulationRepairGeography,
  getPopulation:() => population,
  onReloadPopulation:() => loadPopulation(),
});

const birthCenter = createBirthCenterController({
  isBirthCenterActive:() => active && populationMode === "birth-center",
  isThreadsActive:() => active && populationMode === "threads",
  onHoldOperatorMode:() => holdOperatorMode(),
  onReloadPopulation:() => loadPopulation(),
});

function renderSortHeaders() {
  for (const control of document.querySelectorAll("[data-thread-sort]")) {
    const label = control.dataset.label ?? control.textContent.replace(/[↑↓↕]\s*$/u, "").trim();
    control.dataset.label = label;
    const current = control.dataset.threadSort === sortState.key;
    control.textContent = `${label} ${current ? (sortState.direction === "asc" ? "↑" : "↓") : "↕"}`;
  }
}

function populationVisible(thread) {
  return threadMatchesPopulationFilter(thread, populationFilter);
}

function visiblePopulation() {
  return population.filter(populationVisible);
}

function renderPopulationFilter() {
  if (!threadPopulationFilterMigration) return;
  const count = populationFilterCount(population, "migration");
  threadPopulationFilterMigration.textContent = `Needs migration · ${count}`;
  const selected = populationFilter === "migration";
  threadPopulationFilterMigration.classList.toggle("selected", selected);
  threadPopulationFilterMigration.setAttribute("aria-pressed", String(selected));
}

function renderPopulation() {
  hideThreadPortraitPreview();
  const ordered = visiblePopulation().sort((left, right) => compareThreads(left, right, sortState.key, sortState.direction));
  rows.replaceChildren(...ordered.map(threadRow));
  empty.hidden = ordered.length !== 0;
  if (ordered.length === 0 && populationFilter === "migration") {
    empty.querySelector("h3").textContent = "No Threads need migration";
    empty.querySelector("p").textContent = "No admitted Thread currently requires migration.";
  } else {
    empty.querySelector("h3").textContent = "No Threads available";
    empty.querySelector("p").textContent = "No Activity-discovered Thread population could be resolved.";
  }
  renderPopulationFilter();
  renderSortHeaders();
}

function renderStillborn() {
  const ordered = [...stillborn].sort((left, right) => {
    const a = Date.parse(left.lastActivityAt ?? "");
    const b = Date.parse(right.lastActivityAt ?? "");
    if (Number.isFinite(a) && Number.isFinite(b) && a !== b) return b - a;
    return left.threadId.localeCompare(right.threadId);
  });
  stillbornRows.replaceChildren(...ordered.map(stillbornRow));
  stillbornEmpty.hidden = ordered.length !== 0;
}

function renderPopulationThread(threadId) {
  const thread = population.find((entry) => entry.threadId === threadId);
  if (!thread) return false;
  hideThreadPortraitPreview();

  const existing = [...rows.children].find((row) => row.dataset.threadId === threadId) ?? null;
  if (!populationVisible(thread)) {
    existing?.remove();
    empty.hidden = visiblePopulation().length !== 0;
    renderPopulationFilter();
    return true;
  }
  const row = threadRow(thread);
  if (existing) existing.replaceWith(row);
  else rows.append(row);

  const ordered = visiblePopulation().sort((left, right) => compareThreads(left, right, sortState.key, sortState.direction));
  const index = ordered.findIndex((entry) => entry.threadId === threadId);
  const nextId = ordered[index + 1]?.threadId ?? null;
  const nextRow = nextId === null
    ? null
    : [...rows.children].find((candidate) => candidate.dataset.threadId === nextId) ?? null;
  if (nextRow) rows.insertBefore(row, nextRow);
  else rows.append(row);

  empty.hidden = visiblePopulation().length !== 0;
  renderPopulationFilter();
  renderSortHeaders();
  return true;
}

async function refreshPopulationThread(threadId, { refreshPortrait = false } = {}) {
  if (!active || populationMode !== "threads" || loading) return;
  const index = population.findIndex((entry) => entry.threadId === threadId);
  if (index < 0) {
    await loadPopulation();
    return;
  }

  const response = await fetch(`/api/threads/${encodeURIComponent(threadId)}/population`, {
    headers:{ Accept:"application/json" },
    cache:"no-store",
  });
  const payload = await response.json().catch(() => null);
  if (response.status === 404) {
    await loadPopulation();
    return;
  }
  if (!response.ok || payload?.thread?.threadId !== threadId) {
    throw new Error(payload?.detail ?? payload?.error ?? `HTTP ${response.status}`);
  }

  const portraitUrl = refreshPortrait
    ? await refreshThreadPortraitUrl(threadId)
    : null;
  const thread = refreshPortrait
    ? Object.freeze({ ...payload.thread, portraitUrl })
    : payload.thread;
  population[index] = thread;
  rememberPopulationThread(thread);
  if (!refreshPortrait) forgetThreadPortrait(threadId);
  renderPopulationThread(threadId);
  renderSummary(summarizePopulation(population, stillborn));
  threadMap.render();
}

function startPopulationLive() {
  if (stopPopulationLive !== null) return;
  stopPopulationLive = watchAdminLive(
    threadPopulationViewKey(),
    async (detail) => {
      if (!active || populationMode !== "threads") return;
      if (detail?.reason === "connected" || detail?.reason === "watch-started") return;
      if (detail?.reason === "reconnected") {
        await loadPopulation();
        return;
      }
      const threadId = detail?.threadId;
      if (typeof threadId !== "string" || threadId === "") {
        await loadPopulation();
        return;
      }
      try {
        await refreshPopulationThread(threadId, {
          refreshPortrait:detail?.aspect === "presentation",
        });
      } catch (error) {
        console.warn("Targeted Thread population refresh failed", error);
      }
    },
    {
      active:() => active && populationMode === "threads",
      reconcileOnSubscribe:false,
    },
  );
}

function stopPopulationLiveWatch() {
  stopPopulationLive?.();
  stopPopulationLive = null;
}

function startAppearanceExperimentsLive() {
  if (stopAppearanceExperimentsLive !== null) return;
  stopAppearanceExperimentsLive = watchAdminLive(
    appearanceExperimentsViewKey(),
    async (detail) => {
      if (!active || populationMode !== "appearance") return;
      if (detail?.reason === "connected" || detail?.reason === "watch-started") return;
      try {
        await loadAppearanceExperiments();
      } catch (error) {
        console.warn("Population Lab experiment live refresh failed", error);
      }
    },
    {
      active:() => active && populationMode === "appearance",
      reconcileOnSubscribe:false,
    },
  );
}

function stopAppearanceExperimentsLiveWatch() {
  stopAppearanceExperimentsLive?.();
  stopAppearanceExperimentsLive = null;
}

function syncOperatorNavigation() {
  const appearanceActive = populationMode === "appearance";
  const title = appearanceActive ? "Appearance"
    : populationMode === "birth-center" ? "Birth Center"
      : populationMode === "stillborn" ? "Unrecoverable"
        : active ? "Threads" : "Activity";
  const navHref = appearanceActive ? "/appearance"
    : populationMode === "birth-center" && active ? "/activity?mode=birth-center"
      : active ? "/activity?mode=threads" : "/activity";
  for (const link of document.querySelectorAll(".sidebar .nav-item")) {
    link.classList.toggle("active", link.getAttribute("href") === navHref);
  }
  document.title = "Fibre Admin · " + title;
  const crumb = document.querySelector(".crumbs strong");
  if (crumb) crumb.textContent = title;

  const pageHead = document.querySelector(".page-head");
  const pageEyebrow = pageHead?.querySelector(".eyebrow");
  const pageTitle = pageHead?.querySelector("h1");
  const pageLede = pageHead?.querySelector(".lede");
  if (pageEyebrow) {
    pageEyebrow.textContent = appearanceActive ? "Population Lab"
      : active ? "World population" : "Operations";
  }
  if (pageTitle) pageTitle.textContent = title;
  if (pageLede) {
    pageLede.textContent = appearanceActive
      ? "Inspect actual Thread ancestry demand, calibration coverage, and targeted migration impact."
      : active && populationMode === "birth-center"
        ? "Initiate and follow Genesis candidates through publication into World."
        : active && populationMode === "threads"
          ? "Admitted people, present life and World-backed maintenance."
          : active ? "Investigate unadmitted or unrecoverable Thread records."
            : "Inspect service operations, failures and retries.";
  }

  for (const selector of [".metrics", ".page-actions"]) {
    const node = document.querySelector(selector);
    if (!node) continue;
    node.hidden = appearanceActive;
    node.style.display = appearanceActive ? "none" : "";
  }
}

function holdOperatorMode() {
  if (!active) return;
  syncOperatorNavigation();
  const appearanceActive = populationMode === "appearance";
  activityViewPanel.hidden = appearanceActive;
  activityViewPanel.style.display = appearanceActive ? "none" : "";
  activityViewPanel.classList.toggle("birth-center-only", populationMode === "birth-center");
  $("#raw-view").hidden = true;
  birthCenterView.hidden = populationMode !== "birth-center";
  view.hidden = populationMode !== "threads";
  appearanceView.hidden = populationMode !== "appearance";
  stillbornView.hidden = populationMode !== "stillborn";
  document.querySelector("#thread-context").hidden = true;
  for (const control of document.querySelectorAll(".view-switch button")) {
    control.classList.toggle("active", control.dataset.mode === populationMode);
  }
  $("#chain-title").textContent = populationMode === "birth-center"
    ? "Birth Center"
    : populationMode === "appearance"
      ? "Appearance"
      : populationMode === "stillborn"
        ? "Stillborn Threads"
        : "Threads";
  if (populationMode === "birth-center") renderBirthCenterTopSummary(birthCenter.getPendingBirths());
  else if (populationMode === "appearance") renderAppearanceTopSummary();
  else if (populationMode === "stillborn") renderStillbornTopSummary(null, stillborn.length);
  else {
    $("#metric-view").textContent = "Threads";
    $("#metric-view-context").textContent = "population / World health";
  }
}

async function loadPopulation() {
  if (!active || ["birth-center", "appearance"].includes(populationMode) || loading) return;
  loading = true;
  holdOperatorMode();
  setRefreshButtonState($("#refresh-button"), true, {
    tooltip:"Refresh Threads",
    busyTooltip:"Refreshing Threads",
  });
  setWaitingContent($("#chain-summary"), "Reading Activity-discovered identities and authoritative World health");
  setWaitingContent(threadPopulationMapSummary, "Loading current World locations");
  const errorPanel = $("#thread-population-error");
  errorPanel.hidden = true;
  try {
    const response = await fetch("/api/threads/population", { headers:{ Accept:"application/json" }, cache:"no-store" });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload?.detail ?? payload?.error ?? `HTTP ${response.status}`);
    if (!Array.isArray(payload?.threads)) throw new Error("World population response lacks Thread records");
    population = payload.threads;
    for (const thread of population) rememberPopulationThread(thread);
    stillborn = payload.stillborn ?? [];
    const currentSummary = summarizePopulation(population, stillborn);
    renderSummary(currentSummary);
    renderPopulation();
    renderStillborn();
    try {
      threadMap.render();
    } catch (error) {
      console.warn("Current World map unavailable; Threads remain visible", error);
      threadPopulationMapSummary.textContent = "Map unavailable · Thread records remain visible";
    }
    $("#environment-pill").textContent = payload.environment ?? "—";
    if (populationMode === "stillborn") {
      renderStillbornTopSummary(payload.summary ?? {}, stillborn.length);
      $("#chain-summary").textContent = `${stillborn.length} unrecoverable Thread ${stillborn.length === 1 ? "identifier" : "identifiers"} parked outside the admitted population${payload.truncated ? ` · first ${payload.limit} observed IDs` : ""}.`;
    } else {
      renderThreadsTopSummary(currentSummary);
      $("#chain-summary").textContent = `${population.length} admitted/recoverable Threads · ${stillborn.length} Stillborn${payload.truncated ? ` · first ${payload.limit} observed IDs` : ""}.`;
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    errorPanel.textContent = `Thread population unavailable: ${message}. The last loaded data, if any, is retained. Use Refresh to retry.`;
    errorPanel.hidden = false;
    if (population.length === 0) {
      renderLifeScoreboard();
      empty.hidden = true;
      rows.replaceChildren();
      threadPopulationMapSummary.textContent = "Current World locations unavailable";
      renderThreadsTopSummary();
    }
    $("#chain-summary").textContent = `Thread population unavailable: ${message}`;
  } finally {
    loading = false;
    holdOperatorMode();
    setRefreshButtonState($("#refresh-button"), false, { tooltip:"Refresh Threads" });
  }
}

function setActivityChrome(hidden) {
  document.querySelector(".filters-panel").hidden = hidden;
  document.querySelector(".activity-pager").hidden = hidden;
  document.querySelector("#thread-context").hidden = true;
  document.querySelector(".auto-refresh").hidden = hidden;
  $("#export-button").hidden = hidden;
}

function enterPopulation(nextMode) {
  const previousMode = populationMode;
  populationMode = nextMode;
  if (active) {
    if (previousMode === "birth-center" && nextMode !== "birth-center") birthCenter.stopPendingPolling();
    if (previousMode === "threads" && nextMode !== "threads") stopPopulationLiveWatch();
    if (previousMode === "appearance" && nextMode !== "appearance") stopAppearanceExperimentsLiveWatch();
    if (nextMode === "threads") startPopulationLive();
    if (nextMode === "appearance") startAppearanceExperimentsLive();
    holdOperatorMode();
    if (populationMode === "birth-center") {
      renderBirthCenterTopSummary(birthCenter.getPendingBirths());
      $("#chain-summary").textContent = birthCenter.summaryText();
      birthCenter.startPendingPolling();
      void birthCenter.loadBirthCenter();
    } else if (populationMode === "appearance") {
      renderAppearanceTopSummary();
      setWaitingContent($("#chain-summary"), "Scanning Thread ancestry demand against current appearance calibration");
      void loadAppearanceCoverage().then((payload) => {
        if (!active || populationMode !== "appearance") return;
        renderAppearanceTopSummary(payload);
        const summary = appearanceCoverageTopSummary(payload);
        $("#chain-summary").textContent = `${summary.holes} coverage holes · ${summary.migrations} Threads need recalibration.`;
      }).catch((error) => {
        $("#chain-summary").textContent = `Appearance coverage unavailable: ${error instanceof Error ? error.message : String(error)}`;
      });
    } else if (populationMode === "stillborn") {
      renderStillbornTopSummary({ stillborn:stillborn.length }, stillborn.length);
      $("#chain-summary").textContent = `${stillborn.length} unrecoverable Thread ${stillborn.length === 1 ? "identifier" : "identifiers"} parked outside the admitted population.`;
      void loadPopulation();
    } else {
      renderThreadsTopSummary(summarizePopulation(population, stillborn));
      $("#chain-summary").textContent = `${population.length} admitted/recoverable Threads · ${stillborn.length} Stillborn.`;
      void loadPopulation();
    }
    history.replaceState(null, "", operatorUrl(populationMode));
    return;
  }
  active = true;
  if (populationMode === "threads") startPopulationLive();
  if (populationMode === "appearance") startAppearanceExperimentsLive();
  priorAutoRefresh = $("#auto-refresh").checked;
  $("#auto-refresh").checked = false;
  $("#auto-refresh").dispatchEvent(new Event("change"));
  setActivityChrome(true);
  if (populationMode === "birth-center") renderBirthCenterTopSummary(birthCenter.getPendingBirths());
  else if (populationMode === "appearance") renderAppearanceTopSummary();
  else if (populationMode === "stillborn") renderStillbornTopSummary(null, stillborn.length);
  else renderThreadsTopSummary();
  holdOperatorMode();
  setWaitingContent($("#chain-summary"), populationMode === "birth-center"
    ? "Loading Birth Center"
    : populationMode === "appearance"
      ? "Scanning appearance coverage"
      : "Loading population");
  history.replaceState(null, "", operatorUrl(populationMode));
  if (populationMode === "birth-center") void birthCenter.loadBirthCenter();
  else if (populationMode === "appearance") {
    void loadAppearanceCoverage().then((payload) => {
      if (!active || populationMode !== "appearance") return;
      renderAppearanceTopSummary(payload);
      const summary = appearanceCoverageTopSummary(payload);
      $("#chain-summary").textContent = `${summary.holes} coverage holes · ${summary.migrations} Threads need recalibration.`;
    }).catch((error) => {
      $("#chain-summary").textContent = `Appearance coverage unavailable: ${error instanceof Error ? error.message : String(error)}`;
    });
  } else void loadPopulation();
}

function exitOperatorMode(nextMode) {
  if (!active) return;
  active = false;
  birthCenter.stopPendingPolling();
  stopPopulationLiveWatch();
  stopAppearanceExperimentsLiveWatch();
  activityViewPanel.hidden = false;
  activityViewPanel.style.display = "";
  activityViewPanel.classList.remove("birth-center-only");
  birthCenterView.hidden = true;
  view.hidden = true;
  appearanceView.hidden = true;
  stillbornView.hidden = true;
  setActivityChrome(false);
  renderActivitySummaryLabels();
  $("#metric-view").textContent = "Raw";
  $("#auto-refresh").checked = priorAutoRefresh;
  $("#auto-refresh").dispatchEvent(new Event("change"));

  const wasOperatorRoute = operatorModeFromLocation(location) !== null;
  if (wasOperatorRoute) {
    history.replaceState(null, "", operatorUrl(nextMode));
    $("#refresh-button").click();
  }
  populationMode = "threads";
  syncOperatorNavigation();
}

function togglePopulationMigrationFilter(domain) {
  populationFilter = populationFilter === domain ? "all" : domain;
  renderPopulation();
  const visible = visiblePopulation().length;
  $("#chain-summary").textContent = populationFilter === "all"
    ? `${population.length} admitted/recoverable Threads · ${stillborn.length} Stillborn.`
    : `${visible} of ${population.length} Threads need ${populationFilter} migration.`;
}

function refreshPopulationAfterThreadChange(event) {
  const threadId = event?.detail?.threadId ?? null;
  if (!active || populationMode !== "threads" || typeof threadId !== "string") return;
  invalidateView(threadPopulationViewKey(), {
    source:"admin",
    reason:"local-change",
    threadId,
    aspect:"thread",
  });
}

$("#view-birth-center").addEventListener("click", () => enterPopulation("birth-center"));
$("#view-threads").addEventListener("click", () => enterPopulation("threads"));
$("#view-stillborn").addEventListener("click", () => enterPopulation("stillborn"));
threadPopulationFilterMigration?.addEventListener("click", () => togglePopulationMigrationFilter("migration"));
$("#view-raw").addEventListener("click", () => exitOperatorMode("raw"));
$("#refresh-button").addEventListener("click", (event) => {
  if (!active) return;
  event.preventDefault();
  event.stopImmediatePropagation();
  if (populationMode === "birth-center") void birthCenter.loadBirthCenter();
  else if (populationMode !== "appearance") void loadPopulation();
}, { capture:true });
for (const control of document.querySelectorAll("[data-thread-sort]")) {
  control.addEventListener("click", () => {
    const key = control.dataset.threadSort;
    sortState = sortState.key === key
      ? { key, direction:sortState.direction === "asc" ? "desc" : "asc" }
      : { key, direction:key === "lastActivity" ? "desc" : "asc" };
    renderPopulation();
  });
}
for (const eventName of [
  "fibre:thread-identity-updated",
  "fibre:fid-card-reissued",
  "fibre:thread-updated",
]) {
  window.addEventListener(eventName, refreshPopulationAfterThreadChange);
}

const initialMode = operatorModeFromLocation(location);
if (initialMode === "birth-center") enterPopulation("birth-center");
if (initialMode === "threads") enterPopulation("threads");
if (initialMode === "appearance") enterPopulation("appearance");
if (initialMode === "stillborn") enterPopulation("stillborn");
