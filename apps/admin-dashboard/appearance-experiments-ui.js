import { populationLabExperimentName } from "./population-lab-experiment-name.js";
import { populationLabExperimentParentId, populationLabExperimentRows } from "./population-lab-experiment-tree.js";
import {
  populationLabCalibrationHistoryGroups,
  populationLabHistoricalExperimentIds,
  populationLabHistoryDraft,
  populationLabHistoryShadowDraft,
} from "./population-lab-history.js";
import {
  populationLabAdoptions,
  populationLabExperimentAdmitted,
} from "./population-lab-adoption.js";
import { bindCopyAction } from "./copy-action.js";
import { decorateActionButton, setRefreshButtonState } from "./fa-icons.js";
import {
  adoptionEvidence,
  adoptionLabel,
  adoptionTone,
  experimentStatus,
  experimentSummary,
  historyChanges,
  reviewStatus,
  visualProgress,
  visualStatus,
} from "./appearance-coverage-model.mjs";
import { createVisualActionButton, el, experimentStatusPill } from "./appearance-dom-ui.js";

export function createAppearanceExperimentsController({
  elements,
  getSnapshot,
  getPendingCandidates,
  getMigrationBatch,
  scrollToMigrationThread,
  openExperimentComparison,
  openExperimentReport,
  openShadowCalibrationDialog,
  openHistoricalShadowDialog,
  admitCalibration,
  migrateAffectedThreads,
  refreshOpenComparison,
}) {
  const {
    experiments,
    experimentRefreshButton,
    calibrationHistory,
    adoptionList,
  } = elements;

  let experimentLoadPromise = null;
  let experimentSnapshot = [];

  function experimentById(experimentId) {
    return experimentSnapshot.find((experiment) => experiment.experimentId === experimentId) ?? null;
  }

  function currentCalibrationAdoptions() {
    const snapshot = getSnapshot();
    return populationLabAdoptions(experimentSnapshot, {
      model: snapshot?.model ?? [],
      migrationCandidates: getPendingCandidates(),
    });
  }

  function threadLabel(threadId) {
    const snapshot = getSnapshot();
    const lineage = (snapshot?.lineages ?? []).find((item) => item?.threadId === threadId);
    return lineage?.threadName ?? threadId;
  }

  function adoptionStep(label, { done = false, active = false, detail = "" } = {}) {
    const node = el("div", `appearance-adoption-step${done ? " is-done" : ""}${active ? " is-active" : ""}`);
    node.append(
      el("span", "appearance-adoption-step-mark", done ? "✓" : active ? "•" : "○"),
      el("strong", null, label),
    );
    if (detail) node.append(el("em", null, detail));
    return node;
  }

  function renderCalibrationAdoptions() {
    if (!adoptionList) return;
    adoptionList.replaceChildren();
    const states = currentCalibrationAdoptions();
    if (states.length === 0) {
      adoptionList.append(el("div", "empty", "Approve a reviewed refinement to begin adoption."));
      return;
    }

    const migrationBatch = getMigrationBatch();

    for (const adoption of states) {
      const experiment = experimentById(adoption.experimentId);
      if (!experiment) continue;

      const card = el("article", "appearance-adoption-card");
      card.dataset.adoptionState = adoption.state;

      const head = el("div", "appearance-adoption-head");
      const title = el("div", "appearance-adoption-title");
      title.append(
        el("strong", null, adoption.referencePopulation),
        el("span", null, `@${adoption.fromVersion} → @${adoption.toVersion}`),
      );
      head.append(
        title,
        experimentStatusPill({
          label: adoptionLabel(adoption.state),
          tone: adoptionTone(adoption.state),
          active: adoption.state === "affected" && Boolean(migrationBatch),
        }),
      );

      const steps = el("div", "appearance-adoption-steps");
      steps.append(
        adoptionStep("Approved", { done: true, detail: "human authority" }),
        adoptionStep("Admitted", {
          done: adoption.admitted,
          active: !adoption.admitted,
          detail: adoption.admitted
            ? `@${adoption.currentVersion}${adoption.superseded ? " current" : " live"}`
            : `registry @${adoption.currentVersion ?? "—"}`,
        }),
        adoptionStep("Affected", {
          done: adoption.admitted && adoption.remainingThreadCount === 0,
          active: adoption.state === "affected",
          detail: adoption.admitted
            ? `${adoption.remainingThreadCount} remaining / ${adoption.projectedThreadCount} projected`
            : `${adoption.projectedThreadCount} projected`,
        }),
        adoptionStep("Converged", {
          done: adoption.state === "converged",
          active: false,
          detail: adoption.state === "converged"
            ? "World current"
            : adoption.state === "superseded"
              ? "superseded"
              : "pending",
        }),
      );

      const people = el("div", "appearance-adoption-people");
      const projected = adoption.projectedThreadIds ?? [];
      people.append(el("strong", null, "Affected Threads"));
      if (projected.length === 0) {
        people.append(el("span", "appearance-adoption-none", "No existing Thread is projected to require migration."));
      } else {
        const chips = el("div", "appearance-adoption-thread-chips");
        for (const threadId of projected) {
          const chip = el("button", "appearance-adoption-thread-chip", threadLabel(threadId));
          chip.type = "button";
          chip.title = threadId;
          chip.classList.toggle("is-remaining", adoption.remainingThreadIds.includes(threadId));
          chip.addEventListener("click", () => scrollToMigrationThread(threadId));
          chips.append(chip);
        }
        people.append(chips);
      }

      const note = el("p", "appearance-adoption-note");
      if (adoption.state === "admission_required") {
        note.textContent = "Approval is complete. Admit this calibration to append the next runtime-authority version. No code deployment is required.";
      } else if (adoption.state === "affected") {
        note.textContent = "The admitted calibration is live. Only the marked Threads below remain stale against that calibration dependency.";
      } else if (adoption.state === "superseded") {
        note.textContent = "A newer or different admitted calibration is already current. This approval remains evidence and cannot be admitted now.";
      } else {
        note.textContent = "The admitted calibration is live and every projected affected Thread has converged to current World appearance authority.";
      }

      const actions = el("div", "appearance-adoption-actions");
      const compare = el("button", "secondary appearance-compare-action");
      compare.type = "button";
      decorateActionButton(compare, {
        icon: "wrench",
        label: "Compare",
        tooltip: "Review baseline vs refinement evidence",
      });
      compare.addEventListener("click", () => void openExperimentComparison(experiment));
      actions.append(compare);

      if (adoption.state === "admission_required") {
        const admit = el("button", "primary", "Admit");
        admit.type = "button";
        admit.addEventListener("click", () => void admitCalibration(experiment, admit));
        actions.append(admit);
      } else if (adoption.state === "affected") {
        const targetIds = new Set(adoption.remainingThreadIds);
        const inBatch = Boolean(migrationBatch?.threadIds?.some((threadId) => targetIds.has(threadId)));
        const migrate = el("button", "primary");
        migrate.type = "button";
        migrate.disabled = Boolean(migrationBatch);
        decorateActionButton(migrate, {
          icon: inBatch ? "rotate" : "wrench",
          label: inBatch
            ? `Progress ${Math.min(migrationBatch.completed, migrationBatch.total)}/${migrationBatch.total}`
            : `Migrate ${adoption.remainingThreadCount} affected`,
          tooltip: "Migrate only the Threads affected by this deployed calibration",
          spinning: inBatch,
        });
        if (!migrate.disabled) migrate.addEventListener("click", () => void migrateAffectedThreads(targetIds));
        actions.append(migrate);
      } else if (adoption.state === "converged" || adoption.state === "superseded") {
        const copy = el("button", "secondary", "Copy evidence");
        copy.type = "button";
        bindCopyAction(copy, {
          value: () => adoptionEvidence(adoption),
          label: "Copy evidence",
          tooltip: "Copy A5 adoption/convergence evidence",
          copiedLabel: "Evidence copied",
          failedLabel: "Copy failed",
          iconOnly: false,
        });
        actions.append(copy);
      }

      card.append(head, steps, people, note, actions);
      adoptionList.append(card);
    }
  }

  function currentCalibrationHistoryGroups() {
    const snapshot = getSnapshot();
    return populationLabCalibrationHistoryGroups(snapshot?.calibrationHistory ?? [], experimentSnapshot);
  }

  function currentHistoryBaselineExperiment(group) {
    const current = group?.versions?.find((version) => version?.current === true) ?? null;
    if (current === null) return null;
    const experimentId = current.admissionExperimentId ?? current.reportExperimentId ?? null;
    return experimentId ? experimentById(experimentId) : null;
  }

  function openHistoricalShadow(group, version) {
    const baseline = currentHistoryBaselineExperiment(group);
    if (baseline === null) throw new Error("Current admitted calibration evidence is unavailable");
    const draft = populationLabHistoryShadowDraft(group, version);
    if (Object.keys(draft.values).length === 0 && Object.keys(draft.variation).length === 0) {
      throw new Error("Historical baseline is equivalent to the current calibration");
    }
    openHistoricalShadowDialog(
      baseline,
      draft,
      `${group.id} · current @${group.currentVersion} → historical @${version.version} as shadow`,
    );
  }

  function renderCalibrationHistory() {
    if (!calibrationHistory) return;
    calibrationHistory.replaceChildren();
    const groups = currentCalibrationHistoryGroups();
    if (groups.length === 0) {
      calibrationHistory.append(el("div", "empty", "No admitted calibration history yet."));
      return;
    }

    for (const group of groups) {
      const shell = document.createElement("details");
      shell.className = "appearance-history-group";
      shell.open = true;

      const summary = document.createElement("summary");
      const summaryCopy = el("div", "appearance-history-summary-copy");
      summaryCopy.append(
        el("strong", null, group.id),
        el("span", null, `${group.versions.length} baselines · current @${group.currentVersion}`),
      );
      summary.append(summaryCopy);
      shell.append(summary);

      const timeline = el("div", "appearance-history-timeline");
      for (const version of [...group.versions].reverse()) {
        const row = el("article", `appearance-history-row${version.current ? " is-current" : ""}`);
        const markerNode = el("div", "appearance-history-marker", version.current ? "●" : "○");
        const body = el("div", "appearance-history-body");
        const head = el("div", "appearance-history-head");
        const title = el("div", "appearance-history-title");
        title.append(
          el("strong", null, `@${version.version}`),
          version.current
            ? experimentStatusPill({ label: "Current", tone: "good", active: false })
            : version.origin
              ? experimentStatusPill({ label: "Origin", tone: "", active: false })
              : experimentStatusPill({ label: "Admitted", tone: "good", active: false }),
        );
        const approvedAt = version.evidence?.approvedAt;
        if (approvedAt) title.append(el("span", "appearance-history-date", new Date(approvedAt).toLocaleString()));
        head.append(title);

        const actions = el("div", "appearance-history-actions");
        const admissionExperiment = version.admissionExperimentId
          ? experimentById(version.admissionExperimentId)
          : null;
        const reportExperiment = version.reportExperimentId
          ? experimentById(version.reportExperimentId)
          : null;

        if (admissionExperiment) {
          const compare = el("button", "secondary appearance-compare-action");
          compare.type = "button";
          decorateActionButton(compare, {
            icon: "wrench",
            label: "Compare",
            tooltip: "Compare this admitted baseline with the baseline before it",
          });
          compare.addEventListener("click", async () => {
            try {
              await openExperimentComparison(admissionExperiment);
            } catch (error) {
              compare.title = error instanceof Error ? error.message : String(error);
            }
          });
          actions.append(compare);
        }

        if (reportExperiment) {
          const report = el("button", "secondary", "Report");
          report.type = "button";
          report.title = "Open retained Population Lab evidence for this baseline";
          report.addEventListener("click", () => openExperimentReport(reportExperiment));
          actions.append(report);
        }

        if (!version.current) {
          const shadow = el("button", "secondary");
          shadow.type = "button";
          decorateActionButton(shadow, {
            icon: "wrench",
            label: "Try as shadow",
            tooltip: "Use this historical baseline as a proposed new calibration against current authority",
          });
          shadow.addEventListener("click", () => {
            try {
              openHistoricalShadow(group, version);
            } catch (error) {
              shadow.title = error instanceof Error ? error.message : String(error);
            }
          });
          actions.append(shadow);
        }

        const copy = el("button", "secondary");
        copy.type = "button";
        bindCopyAction(copy, {
          value: () => populationLabHistoryDraft(group, version),
          label: "Copy JSON",
          tooltip: "Copy this baseline's local values as a starting point for a refinement",
          copiedLabel: "JSON copied",
          failedLabel: "Copy failed",
          iconOnly: false,
        });
        actions.append(copy);
        head.append(actions);

        const changes = historyChanges(version);
        const changeRow = el("div", "appearance-history-changes");
        if (!version.origin) {
          changeRow.append(el(
            "span",
            "appearance-history-compared",
            `Compared with @${Number(version.version) - 1}`,
          ));
        }
        if (version.origin) {
          const count = Object.keys(version.values ?? {}).length;
          changeRow.append(el(
            "span",
            "appearance-history-origin",
            `Built-in baseline · ${count} local value${count === 1 ? "" : "s"}`,
          ));
        } else if (changes.length === 0) {
          changeRow.append(el("span", "appearance-history-origin", "No local-value delta recorded."));
        } else {
          for (const change of changes) changeRow.append(el("code", null, change));
        }

        const valueDetails = document.createElement("details");
        valueDetails.className = "appearance-history-values";
        const valueSummary = document.createElement("summary");
        valueSummary.textContent = "Values";
        const valuePre = el("pre", "appearance-action-json", JSON.stringify({
          values: version.values ?? {},
          variation: version.variation ?? {},
        }, null, 2));
        valueDetails.append(valueSummary, valuePre);

        body.append(head, changeRow, valueDetails);
        row.append(markerNode, body);
        timeline.append(row);
      }
      shell.append(timeline);
      calibrationHistory.append(shell);
    }
  }

  function renderAppearanceExperiments() {
    if (!experiments) return;
    experiments.replaceChildren();
    if (experimentSnapshot.length === 0) {
      experiments.append(el("div", "empty", "No persisted Population Lab experiments."));
      renderCalibrationHistory();
      renderCalibrationAdoptions();
      return;
    }
    const adoptionByExperiment = new Map(
      currentCalibrationAdoptions().map((adoption) => [adoption.experimentId, adoption]),
    );
    const historyGroups = currentCalibrationHistoryGroups();
    const historicalExperimentIds = populationLabHistoricalExperimentIds(historyGroups);
    const activeExperiments = experimentSnapshot.filter((experiment) => !historicalExperimentIds.has(experiment.experimentId));
    if (activeExperiments.length === 0) {
      experiments.append(el("div", "empty", "No active Population Lab experiments."));
    }
    for (const { experiment, depth } of populationLabExperimentRows(activeExperiments)) {
      const isRefinement = depth > 0 || experiment.experimentKind === "refinement" || experiment.summary?.shadow === true;
      const adoption = adoptionByExperiment.get(experiment.experimentId) ?? null;
      const admitted = populationLabExperimentAdmitted(adoption);
      const row = el("article", [
        "appearance-experiment",
        isRefinement ? "is-refinement" : "",
        admitted ? "is-admitted" : "",
      ].filter(Boolean).join(" "));
      const copy = el("div", "appearance-experiment-copy");
      const head = el("div", "appearance-experiment-head");
      head.append(
        el("strong", null, populationLabExperimentName(experiment)),
        experimentStatusPill(experimentStatus(experiment.status)),
      );
      const visualState = visualStatus(experiment.visual?.status);
      if (visualState) head.append(experimentStatusPill(visualState));
      const reviewedState = reviewStatus(experiment.review);
      if (reviewedState) head.append(experimentStatusPill(reviewedState));
      if (isRefinement) head.append(experimentStatusPill({ label: "Shadow", tone: "warn", active: false }));
      if (experiment.artifacts?.calibrationCandidate?.objectRef) {
        head.append(experimentStatusPill({ label: "Candidate Evidence", tone: "good", active: false }));
      }
      if (experiment.artifacts?.calibrationApproval?.objectRef) {
        head.append(experimentStatusPill({ label: "Approved", tone: "good", active: false }));
      }
      if (admitted) {
        head.append(experimentStatusPill({ label: "Admitted", tone: "good", active: false }));
      }
      const meta = el("span", "appearance-experiment-meta", experimentSummary(experiment));
      meta.title = experiment.experimentId;
      const started = experiment.startedAt ? new Date(experiment.startedAt).toLocaleString() : "";
      if (started) meta.textContent += ` · ${started}`;
      if (experiment.visual?.status) {
        const progress = visualProgress(experiment);
        if (progress) {
          meta.textContent += ` · geometry ${progress.geometry}/${progress.sampleSize} · portraits ${progress.portraits}/${progress.sampleSize}`;
        }
      }
      if (experiment.review?.scores) {
        meta.textContent += ` · review G${experiment.review.scores.geometryFidelity} · I${experiment.review.scores.identityContinuity} · S${experiment.review.scores.surfaceRealism}`;
      }
      if (experiment.approval?.impact) {
        meta.textContent += ` · approval impact ${experiment.approval.impact.threadCount} Thread(s)`;
      }
      copy.append(head, meta);
      if (experiment.error?.message) copy.append(el("span", "appearance-experiment-error", experiment.error.message));
      if (experiment.visual?.error?.message) copy.append(el("span", "appearance-experiment-error", `Visuals: ${experiment.visual.error.message}`));

      const actions = el("div", "appearance-experiment-actions");

      if (isRefinement) {
        const compare = el("button", "secondary appearance-compare-action");
        compare.type = "button";
        compare.disabled = experiment.status !== "completed";
        decorateActionButton(compare, {
          icon: "wrench",
          label: "Compare",
          tooltip: compare.disabled
            ? "Comparison is available when the refinement experiment completes"
            : "Review baseline vs refinement and continue the calibration workflow",
        });
        if (!compare.disabled) compare.addEventListener("click", async () => {
          compare.classList.remove("action-error");
          decorateActionButton(compare, {
            icon: "wrench",
            label: "Compare",
            tooltip: "Review baseline vs refinement and continue the calibration workflow",
          });
          try {
            await openExperimentComparison(experiment);
          } catch (error) {
            compare.classList.add("action-error");
            decorateActionButton(compare, {
              icon: "wrench",
              label: "Compare failed",
              tooltip: error instanceof Error ? error.message : String(error),
            });
          }
        });
        actions.append(compare);
      } else {
        if (experiment.status === "completed") {
          const shadow = el("button", "secondary appearance-refine-action");
          shadow.type = "button";
          decorateActionButton(shadow, {
            icon: "wrench",
            label: "Refine",
            tooltip: "Evaluate explicit calibration changes against the same deterministic cohort",
          });
          shadow.addEventListener("click", () => openShadowCalibrationDialog(experiment));
          actions.append(shadow);
        }
        const visuals = createVisualActionButton(experiment, { onReloadExperiments: loadAppearanceExperiments });
        if (visuals) actions.append(visuals);
        if (experiment.artifacts?.report?.objectRef || experiment.artifacts?.visualReport?.objectRef) {
          const open = el("button", "secondary", "Open report");
          open.type = "button";
          open.title = "Review experiment report inside Admin";
          open.addEventListener("click", () => openExperimentReport(experiment));
          actions.append(open);
        }
      }

      const remove = el("button", "secondary");
      remove.type = "button";
      const terminal = !["queued", "running"].includes(experiment.status)
        && !["queued", "running"].includes(experiment.visual?.status);
      const retained = Boolean(experiment.artifacts?.calibrationApproval?.objectRef);
      const hasRefinements = activeExperiments.some((candidate) =>
        populationLabExperimentParentId(candidate) === experiment.experimentId,
      );
      remove.disabled = !terminal || retained || hasRefinements;
      decorateActionButton(remove, {
        icon: "trash-can",
        label: "Delete experiment",
        tooltip: retained
          ? "Approved calibration evidence is retained"
          : hasRefinements
            ? "Baseline is retained while refinement evidence depends on it"
            : terminal
              ? "Delete this experiment and all stored artifacts"
              : "Experiment can be deleted after it finishes",
        iconOnly: true,
      });
      remove.addEventListener("click", async () => {
        if (!window.confirm(`Delete experiment ${experiment.experimentId} and all of its stored artifacts?`)) return;
        remove.disabled = true;
        row.classList.add("deleting");
        decorateActionButton(remove, {
          icon: "rotate",
          label: "Deleting experiment",
          tooltip: "Deleting experiment artifacts",
          iconOnly: true,
          spinning: true,
        });
        try {
          const response = await fetch(`/api/appearance/experiments/${encodeURIComponent(experiment.experimentId)}`, {
            method: "DELETE",
            headers: { Accept: "application/json" },
          });
          const payload = await response.json().catch(() => null);
          if (!response.ok) throw new Error(payload?.detail ?? payload?.error ?? (`HTTP ${response.status}`));
          await loadAppearanceExperiments();
        } catch (error) {
          row.classList.remove("deleting");
          remove.disabled = false;
          decorateActionButton(remove, {
            icon: "trash-can",
            label: "Delete experiment",
            tooltip: error instanceof Error ? error.message : String(error),
            iconOnly: true,
          });
        }
      });
      actions.append(remove);
      row.append(copy, actions);
      experiments.append(row);
    }
    renderCalibrationHistory();
    renderCalibrationAdoptions();
  }

  async function loadAppearanceExperiments() {
    if (experimentLoadPromise) return experimentLoadPromise;
    experimentLoadPromise = (async () => {
      try {
        const response = await fetch("/api/appearance/experiments", {
          headers: { Accept: "application/json" },
          cache: "no-store",
        });
        const payload = await response.json().catch(() => null);
        if (!response.ok) throw new Error(payload?.detail ?? payload?.error ?? (`HTTP ${response.status}`));
        experimentSnapshot = Array.isArray(payload?.experiments) ? payload.experiments : [];
        renderAppearanceExperiments();
        refreshOpenComparison();
        return experimentSnapshot;
      } catch (error) {
        experimentSnapshot = [];
        if (experiments) {
          experiments.replaceChildren(el("div", "empty", `Experiments unavailable: ${error instanceof Error ? error.message : String(error)}`));
        }
        throw error;
      } finally {
        experimentLoadPromise = null;
      }
    })();
    return experimentLoadPromise;
  }

  function setAdoptionFailureTitle(message) {
    if (adoptionList) adoptionList.title = message;
  }

  if (experimentRefreshButton) setRefreshButtonState(experimentRefreshButton, false, {
    label: "Refresh experiments",
    tooltip: "Refresh Population Lab experiments",
    iconOnly: true,
  });
  experimentRefreshButton?.addEventListener("click", async () => {
    setRefreshButtonState(experimentRefreshButton, true, {
      label: "Refresh experiments",
      tooltip: "Refresh Population Lab experiments",
      busyTooltip: "Refreshing Population Lab experiments",
      iconOnly: true,
    });
    try {
      await loadAppearanceExperiments();
    } finally {
      setRefreshButtonState(experimentRefreshButton, false, {
        label: "Refresh experiments",
        tooltip: "Refresh Population Lab experiments",
        iconOnly: true,
      });
    }
  });

  return Object.freeze({
    experimentById,
    currentCalibrationAdoptions,
    renderAppearanceExperiments,
    renderCalibrationAdoptions,
    loadAppearanceExperiments,
    setAdoptionFailureTitle,
  });
}
