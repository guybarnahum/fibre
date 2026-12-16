import { populationLabExperimentName } from "./population-lab-experiment-name.js";
import { bindCopyAction } from "./copy-action.js";
import { decorateActionButton } from "./fa-icons.js";
import { createThreadLocation } from "./thread-person-ui.js";
import { SVG_NS, mountWorldMap, worldMapPoint } from "./world-map-ui.js";
import {
  actionSpec,
  appearanceCoverageTopSummaryFromSnapshot,
  chainText,
  coverageTone,
  human,
  isRecalibrationCandidate,
} from "./appearance-coverage-model.mjs";
import { el, threadIdentity } from "./appearance-dom-ui.js";
import { createAppearanceReviewController } from "./appearance-review-ui.js";
import { createAppearanceComparisonController } from "./appearance-comparison-ui.js";
import { createAppearanceExperimentsController } from "./appearance-experiments-ui.js";
import { createAppearanceMigrationsController } from "./appearance-migrations-ui.js";

const $ = (selector) => document.querySelector(selector);
const rows = $("#appearance-hole-rows");
const detail = $("#appearance-hole-detail");
const modelRows = $("#appearance-model-rows");
const migrations = $("#appearance-migration-candidates");
const appearanceHelp = $("#appearance-help");
const appearanceHelpDialog = $("#appearance-help-dialog");
const appearanceHelpClose = $("#appearance-help-close");
const mapShell = $(".appearance-coverage-map-shell");
const markers = mountWorldMap($(".appearance-coverage-map")).markers;
const mapSummary = $("#appearance-map-summary");
const scanButton = $("#appearance-scan");
const copyButton = $("#appearance-copy");

let snapshot = null;
let selectedKey = null;
let loadPromise = null;
let mapPopover = null;
let mapPopoverCloseTimer = null;

async function fetchAppearanceCoverage() {
  const response = await fetch("/api/appearance/coverage", {
    headers: { Accept: "application/json" },
    cache: "no-store",
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok) throw new Error(payload?.detail ?? payload?.error ?? `HTTP ${response.status}`);
  return payload;
}

const reviewController = createAppearanceReviewController({
  elements: {
    reportDialog: $("#appearance-report-dialog"),
    reportTitle: $("#appearance-report-title"),
    reportFrame: $("#appearance-report-frame"),
    reportNewTab: $("#appearance-report-new-tab"),
    reportClose: $("#appearance-report-close"),
    reportReview: $("#appearance-report-review"),
    shadowDialog: $("#appearance-shadow-dialog"),
    shadowClose: $("#appearance-shadow-close"),
    shadowImport: $("#appearance-shadow-import"),
    shadowCopy: $("#appearance-shadow-copy"),
    shadowCancel: $("#appearance-shadow-cancel"),
    shadowRun: $("#appearance-shadow-run"),
    shadowContext: $("#appearance-shadow-context"),
    shadowRationale: $("#appearance-shadow-rationale"),
    shadowEvidence: $("#appearance-shadow-evidence"),
    shadowValues: $("#appearance-shadow-values"),
    shadowVariation: $("#appearance-shadow-variation"),
  },
  loadAppearanceExperiments: () => experimentsController.loadAppearanceExperiments(),
  fetchAppearanceCoverage,
  renderAppearanceCoverage: (payload) => renderAppearanceCoverage(payload),
});

const comparisonController = createAppearanceComparisonController({
  elements: {
    compareDialog: $("#appearance-compare-dialog"),
    compareTitle: $("#appearance-compare-title"),
    compareChanges: $("#appearance-compare-changes"),
    compareActions: $("#appearance-compare-actions"),
    compareClose: $("#appearance-compare-close"),
    compareNumericalButton: $("#appearance-compare-numerical"),
    compareVisualButton: $("#appearance-compare-visual"),
    compareVisualRole: $("#appearance-compare-visual-role"),
    compareGeometryButton: $("#appearance-compare-geometry"),
    comparePortraitButton: $("#appearance-compare-portrait"),
    compareRevealButton: $("#appearance-compare-reveal"),
    compareSideBySideButton: $("#appearance-compare-side-by-side"),
    compareNumericalBody: $("#appearance-compare-numerical-body"),
    compareVisualBody: $("#appearance-compare-visual-body"),
    compareParameterMatrix: $("#appearance-compare-parameter-matrix"),
    compareHealthMatrix: $("#appearance-compare-health-matrix"),
    compareBaselineReport: $("#appearance-compare-baseline-report"),
    compareShadowReport: $("#appearance-compare-shadow-report"),
  },
  getExperimentById: (id) => experimentsController.experimentById(id),
  getCurrentCalibrationAdoptions: () => experimentsController.currentCalibrationAdoptions(),
  loadAppearanceExperiments: () => experimentsController.loadAppearanceExperiments(),
  openExperimentReport: (experiment) => reviewController.openExperimentReport(experiment),
  decideVisualReview: (experiment, decision, button) => reviewController.decideVisualReview(experiment, decision, button),
  reopenVisualReview: (experiment, button) => reviewController.reopenVisualReview(experiment, button),
  freezeCalibrationCandidate: (experiment, button) => reviewController.freezeCalibrationCandidate(experiment, button),
  approveCalibrationCandidate: (experiment, button) => reviewController.approveCalibrationCandidate(experiment, button),
  admitCalibration: (experiment, button) => reviewController.admitCalibration(experiment, button),
  rerunRejectedExperiment: (experiment, button) => reviewController.rerunRejectedExperiment(experiment, button),
});

const migrationsController = createAppearanceMigrationsController({
  migrations,
  getSnapshot: () => snapshot,
  getCurrentCalibrationAdoptions: () => experimentsController.currentCalibrationAdoptions(),
  loadAppearanceCoverage: (options) => loadAppearanceCoverage(options),
  renderAppearanceExperiments: () => experimentsController.renderAppearanceExperiments(),
  renderCalibrationAdoptions: () => experimentsController.renderCalibrationAdoptions(),
  renderMap: () => renderMap(),
  setAdoptionFailureTitle: (message) => experimentsController.setAdoptionFailureTitle(message),
});

const experimentsController = createAppearanceExperimentsController({
  elements: {
    experiments: $("#appearance-experiments"),
    experimentRefreshButton: $("#appearance-experiments-refresh"),
    calibrationHistory: $("#appearance-calibration-history"),
    adoptionList: $("#appearance-adoptions"),
  },
  getSnapshot: () => snapshot,
  getPendingCandidates: () => migrationsController.pendingCandidateList(),
  getMigrationBatch: () => migrationsController.getMigrationBatch(),
  scrollToMigrationThread: (threadId) => migrationsController.scrollToMigrationThread(threadId),
  openExperimentComparison: (experiment) => comparisonController.openExperimentComparison(experiment),
  openExperimentReport: (experiment) => reviewController.openExperimentReport(experiment),
  openShadowCalibrationDialog: (experiment) => reviewController.openShadowCalibrationDialog(experiment),
  openHistoricalShadowDialog: (baseline, draft, contextText) =>
    reviewController.openHistoricalShadowDialog(baseline, draft, contextText),
  admitCalibration: (experiment, button) => reviewController.admitCalibration(experiment, button),
  migrateAffectedThreads: (targetIds) => migrationsController.migrateAffectedThreads(targetIds),
  refreshOpenComparison: () => comparisonController.refreshOpenComparison(),
});

export async function loadAppearanceExperiments() {
  return experimentsController.loadAppearanceExperiments();
}

async function launchAppearanceExperiment(hole, button) {
  if (!hole?.referencePopulation) {
    throw new Error("Resolve durable ancestry provenance before running a calibration experiment");
  }
  const spec = { ...actionSpec("experiment", hole), count: 24 };
  button.disabled = true;
  decorateActionButton(button, {
    icon: "rotate",
    label: "Launching experiment",
    tooltip: "Launching Population Lab experiment",
    iconOnly: true,
    spinning: true,
  });
  try {
    const response = await fetch("/api/appearance/experiments", {
      method: "POST",
      headers: { Accept: "application/json", "Content-Type": "application/json" },
      body: JSON.stringify(spec),
    });
    const payload = await response.json().catch(() => null);
    if (!response.ok) throw new Error(payload?.detail ?? payload?.error ?? (`HTTP ${response.status}`));
    detail.querySelector(".appearance-prepared-action")?.remove();
    const panel = el("div", "appearance-prepared-action");
    const queuedExperiment = {
      ...(payload?.experiment ?? {}),
      referencePopulation: payload?.experiment?.referencePopulation ?? hole.referencePopulation,
    };
    panel.append(
      el("strong", null, `${populationLabExperimentName(queuedExperiment)} queued`),
      el("p", null, "The controlled physical cohort is running asynchronously. Status updates automatically; open the report when complete."),
      el("pre", "appearance-action-json", JSON.stringify({
        experimentId: payload?.experiment?.experimentId ?? null,
        status: payload?.experiment?.status ?? payload?.workflow?.status ?? "queued",
        referencePopulation: hole.referencePopulation,
        count: 24,
      }, null, 2)),
    );
    detail.append(panel);
    await loadAppearanceExperiments();
  } finally {
    button.disabled = false;
    decorateActionButton(button, {
      icon: "wrench",
      label: "Run experiment",
      tooltip: "Run a bounded controlled physical cohort for this coverage hole",
    });
  }
}

function renderPreparedAction(kind, hole) {
  detail.querySelector(".appearance-prepared-action")?.remove();
  const panel = el("div", "appearance-prepared-action");
  panel.append(el("strong", null, "Research request prepared"));
  panel.append(el("p", null,
    "This spec is ready for the research adapter. Research may propose calibration evidence but cannot mutate the model.",
  ));
  const spec = actionSpec(kind, hole);
  const pre = el("pre", "appearance-action-json", JSON.stringify(spec, null, 2));
  const copy = el("button", "secondary");
  copy.type = "button";
  bindCopyAction(copy, {
    value: spec,
    label: "Copy JSON",
    tooltip: "Copy action JSON",
    copiedLabel: "Copied",
    failedLabel: "Copy failed",
    iconOnly: false,
  });
  panel.append(copy, pre);
  detail.append(panel);
}

function renderDetail() {
  const hole = snapshot?.holes?.find((item) => item.key === selectedKey) ?? snapshot?.holes?.[0] ?? null;
  if (hole === null) {
    detail.replaceChildren(el("div", "empty", "No coverage holes in the current Thread population."));
    return;
  }
  selectedKey = hole.key;
  detail.replaceChildren();

  const head = el("div", "appearance-hole-detail-head");
  const title = el("div");
  title.append(el("p", "eyebrow", human(hole.coverage)), el("h3", null, hole.referencePopulation ?? "Missing ancestry provenance"));
  const tag = el("span", `thread-health-tag ${coverageTone(hole.coverage)}`, human(hole.coverage));
  head.append(title, tag);

  const facts = el("div", "appearance-hole-facts");
  const fact = (label, value) => {
    const node = el("div");
    node.append(el("span", null, label), el("strong", null, String(value ?? "—")));
    return node;
  };
  facts.append(
    fact("Threads", hole.threadCount),
    fact("Parental sides", hole.sides),
    fact("Weighted demand", hole.weightedSides),
    fact("Version", hole.calibration?.version ?? "—"),
  );

  const chain = el("p", "appearance-calibration-chain", `Calibration: ${chainText(hole.calibration)}`);
  const populations = el("p", "appearance-hole-populations", `Recorded families: ${hole.populations?.join(" · ") || "—"}`);

  const threadViewer = el("div", "appearance-thread-viewers");
  for (const thread of hole.threads ?? []) threadViewer.append(threadIdentity(thread));

  const places = el("div", "appearance-place-list");
  for (const place of (hole.places ?? []).slice(0, 10)) {
    places.append(createThreadLocation(place, {
      className: "appearance-place-chip",
      suffix: ` · ${place.count}`,
    }));
  }

  const actions = el("div", "appearance-hole-actions");

  const experimentButton = el("button", "secondary");
  experimentButton.type = "button";
  experimentButton.disabled = !hole.referencePopulation;
  decorateActionButton(experimentButton, {
    icon: "wrench",
    label: "Run experiment",
    tooltip: hole.referencePopulation
      ? "Run a bounded controlled physical cohort for this coverage hole"
      : "Resolve durable ancestry provenance before running a calibration experiment",
  });
  experimentButton.addEventListener("click", () => void launchAppearanceExperiment(hole, experimentButton).catch((error) => {
    detail.querySelector(".appearance-prepared-action")?.remove();
    const panel = el("div", "appearance-prepared-action");
    panel.append(
      el("strong", null, "Experiment launch failed"),
      el("p", null, error instanceof Error ? error.message : String(error)),
    );
    detail.append(panel);
  }));
  actions.append(experimentButton);

  const researchButton = el("button", "secondary");
  researchButton.type = "button";
  decorateActionButton(researchButton, {
    icon: "file-export",
    label: "Prepare research",
    tooltip: "Prepare an evidence-research request for this coverage hole",
  });
  researchButton.addEventListener("click", () => {
    researchButton.disabled = true;
    decorateActionButton(researchButton, {
      icon: "rotate",
      label: "Preparing research",
      tooltip: "Preparing research specification",
      iconOnly: true,
      spinning: true,
    });
    requestAnimationFrame(() => {
      renderPreparedAction("research", hole);
      researchButton.disabled = false;
      decorateActionButton(researchButton, {
        icon: "file-export",
        label: "Prepare research",
        tooltip: "Prepare an evidence-research request for this coverage hole",
      });
    });
  });
  actions.append(researchButton);

  detail.append(head, facts, chain, populations, threadViewer, places, actions);
}

function renderHoles() {
  rows.replaceChildren();
  for (const hole of snapshot?.holes ?? []) {
    const tr = document.createElement("tr");
    tr.classList.toggle("selected", hole.key === selectedKey);
    tr.tabIndex = 0;
    const ref = el("td", "appearance-hole-reference", hole.referencePopulation ?? "Missing provenance");
    const state = el("td", "appearance-hole-coverage");
    state.append(el("span", `thread-health-tag ${coverageTone(hole.coverage)}`, human(hole.coverage)));
    const threads = el("td", "appearance-hole-number", hole.threadCount);
    const sides = el("td", "appearance-hole-number", hole.sides);
    const priority = el("td", "appearance-hole-number", hole.priority);
    tr.append(ref, state, threads, sides, priority);
    const select = () => {
      selectedKey = hole.key;
      renderHoles();
      renderDetail();
    };
    tr.addEventListener("click", select);
    tr.addEventListener("keydown", (event) => {
      if (event.key !== "Enter" && event.key !== " ") return;
      event.preventDefault();
      select();
    });
    rows.append(tr);
  }
}

function renderModel() {
  modelRows.replaceChildren();
  for (const item of snapshot?.model ?? []) {
    const tr = document.createElement("tr");
    tr.append(
      el("td", "mono", item.id),
      el("td", null, item.version),
      el("td", "mono", item.parent ?? "—"),
      el("td", null, item.status),
      el("td", null, item.ownAxes?.length ?? 0),
      el("td", "mono", item.populationIds?.join(", ") || "—"),
    );
    modelRows.append(tr);
  }
}

function clearMapPopoverClose() {
  if (mapPopoverCloseTimer !== null) window.clearTimeout(mapPopoverCloseTimer);
  mapPopoverCloseTimer = null;
}

function hideMapPopover() {
  clearMapPopoverClose();
  if (mapPopover) mapPopover.hidden = true;
}

function scheduleMapPopoverClose() {
  clearMapPopoverClose();
  mapPopoverCloseTimer = window.setTimeout(hideMapPopover, 2000);
}

function ensureMapPopover() {
  if (mapPopover) return mapPopover;
  mapPopover = el("div", "appearance-map-popover");
  mapPopover.hidden = true;
  mapPopover.addEventListener("pointerenter", clearMapPopoverClose);
  mapPopover.addEventListener("pointerleave", scheduleMapPopoverClose);
  mapShell?.append(mapPopover);
  return mapPopover;
}

function showMapPopover(hole, place, marker) {
  clearMapPopoverClose();
  const popover = ensureMapPopover();
  const head = el("div", "appearance-map-popover-head");
  const placeLabel = el("strong");
  placeLabel.append(createThreadLocation(place));
  head.append(
    placeLabel,
    el("span", null, `${String(place.threadIds?.length ?? 0)} Thread${(place.threadIds?.length ?? 0) === 1 ? "" : "s"}`),
  );
  const threadById = new Map((hole.threads ?? []).map((thread) => [thread.threadId, thread]));
  const people = el("div", "appearance-map-people");
  for (const threadId of place.threadIds ?? []) {
    people.append(threadIdentity(threadById.get(threadId) ?? { threadId, threadName: threadId }, { compact: true }));
  }
  popover.replaceChildren(head, people);
  popover.hidden = false;

  const markerRect = marker.getBoundingClientRect();
  const shellRect = mapShell.getBoundingClientRect();
  const width = Math.min(320, Math.max(190, popover.offsetWidth || 220));
  const left = Math.max(8, Math.min(shellRect.width - width - 8, markerRect.left - shellRect.left + markerRect.width / 2 - width / 2));
  const top = Math.max(8, markerRect.bottom - shellRect.top + 8);
  popover.style.left = `${left}px`;
  popover.style.top = `${top}px`;
}

function renderMap() {
  if (!markers) return;
  markers.replaceChildren();
  hideMapPopover();
  let points = 0;
  for (const hole of snapshot?.holes ?? []) {
    const activeThreadIds = new Set(
      (hole.threads ?? [])
        .filter((thread) => thread.active === true)
        .map((thread) => thread.threadId),
    );
    for (const place of hole.places ?? []) {
      if (!Number.isFinite(Number(place.lat)) || !Number.isFinite(Number(place.long))) continue;
      const point = worldMapPoint(Number(place.lat), Number(place.long));
      const circle = document.createElementNS(SVG_NS, "circle");
      circle.setAttribute("cx", point.x.toFixed(1));
      circle.setAttribute("cy", point.y.toFixed(1));
      circle.setAttribute("r", String(Math.min(12, 4 + Math.sqrt(place.count ?? 1) * 2)));
      circle.classList.add("appearance-hole-marker", `coverage-${hole.coverage}`);
      if ((place.threadIds ?? []).some((threadId) =>
        migrationsController.isThreadPendingOrBusy(threadId) || activeThreadIds.has(threadId),
      )) circle.classList.add("active");
      circle.setAttribute("tabindex", "0");
      circle.setAttribute("role", "button");
      circle.setAttribute("aria-label", `${hole.referencePopulation ?? "Missing provenance"} at ${place.displayName ?? place.city ?? "represented place"}`);
      const select = () => {
        selectedKey = hole.key;
        renderHoles();
        renderDetail();
        showMapPopover(hole, place, circle);
      };
      circle.addEventListener("pointerenter", () => showMapPopover(hole, place, circle));
      circle.addEventListener("pointerleave", scheduleMapPopoverClose);
      circle.addEventListener("click", select);
      circle.addEventListener("keydown", (event) => {
        if (event.key !== "Enter" && event.key !== " ") return;
        event.preventDefault();
        select();
      });
      markers.append(circle);
      points += 1;
    }
  }
  mapSummary.textContent = points === 0
    ? "No geocoded coverage holes in the current scan."
    : `${points} represented hole location${points === 1 ? "" : "s"} · geography shows demand context, never inferred ancestry.`;
}

export function renderAppearanceCoverage(payload) {
  snapshot = payload;
  if (!selectedKey || !(payload.holes ?? []).some((hole) => hole.key === selectedKey)) {
    selectedKey = payload.holes?.[0]?.key ?? null;
  }
  $("#appearance-stat-threads").textContent = payload.threadCount ?? 0;
  $("#appearance-stat-lineages").textContent = payload.lineageCount ?? 0;
  $("#appearance-stat-holes").textContent = payload.holes?.length ?? 0;
  $("#appearance-stat-migrations").textContent = (payload.migrationCandidates ?? []).filter(isRecalibrationCandidate).length;
  $("#appearance-stat-fallback").textContent = (payload.coverage?.fallback ?? 0) + (payload.coverage?.missing ?? 0);
  if (copyButton) copyButton.disabled = false;
  renderHoles();
  renderDetail();
  renderModel();
  migrationsController.renderMigrations();
  experimentsController.renderCalibrationAdoptions();
  renderMap();
}

export function appearanceCoverageTopSummary(payload = snapshot) {
  return appearanceCoverageTopSummaryFromSnapshot(payload);
}

function setScanBusy(busy) {
  scanButton.disabled = busy;
  if (busy) {
    decorateActionButton(scanButton, {
      icon: "rotate",
      label: "Scanning appearance coverage",
      tooltip: "Scanning appearance coverage",
      iconOnly: true,
      spinning: true,
    });
    return;
  }
  decorateActionButton(scanButton, {
    label: "Scan coverage",
    tooltip: "Scan current Thread ancestry demand and appearance calibration coverage",
  });
}

export async function loadAppearanceCoverage({ quiet = false } = {}) {
  if (loadPromise) return loadPromise;
  loadPromise = (async () => {
    if (!quiet) setScanBusy(true);
    try {
      const payload = await fetchAppearanceCoverage();
      renderAppearanceCoverage(payload);
      void loadAppearanceExperiments().catch((error) => {
        console.warn("Appearance experiments refresh failed", error);
      });
      return payload;
    } finally {
      if (!quiet) setScanBusy(false);
    }
  })();
  try {
    return await loadPromise;
  } finally {
    loadPromise = null;
  }
}

appearanceHelp?.addEventListener("click", () => {
  if (appearanceHelpDialog && !appearanceHelpDialog.open) appearanceHelpDialog.showModal();
});
appearanceHelpClose?.addEventListener("click", () => appearanceHelpDialog?.close());
appearanceHelpDialog?.addEventListener("click", (event) => {
  if (event.target === appearanceHelpDialog) appearanceHelpDialog.close();
});

if (copyButton) bindCopyAction(copyButton, {
  value: () => snapshot ?? {},
  label: "Copy coverage",
  tooltip: "Copy appearance coverage JSON",
  copiedLabel: "Coverage copied",
  failedLabel: "Copy coverage failed",
  iconOnly: true,
});
scanButton?.addEventListener("click", () => void loadAppearanceCoverage());
