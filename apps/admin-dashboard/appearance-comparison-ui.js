import { populationLabExperimentName } from "./population-lab-experiment-name.js";
import { populationLabExperimentAdmitted } from "./population-lab-adoption.js";
import { decorateActionButton } from "./fa-icons.js";
import {
  comparisonDelta,
  comparisonImageUrl,
  comparisonNumber,
  eyeAlignmentAvailability,
  numericalExperimentReportUrl,
  reviewStatus,
  visualComparisonSampleSize,
} from "./appearance-coverage-model.mjs";
import { createVisualActionButton, el, experimentStatusPill } from "./appearance-dom-ui.js";
import { createAppearanceEyeAlignmentController } from "./appearance-eye-alignment-ui.js";

export function createAppearanceComparisonController({
  elements,
  getExperimentById,
  getCurrentCalibrationAdoptions,
  loadAppearanceExperiments,
  openExperimentReport,
  decideVisualReview,
  reopenVisualReview,
  freezeCalibrationCandidate,
  approveCalibrationCandidate,
  admitCalibration,
  rerunRejectedExperiment,
}) {
  const {
    compareDialog,
    compareTitle,
    compareChanges,
    compareActions,
    compareClose,
    compareNumericalButton,
    compareVisualButton,
    compareVisualRole,
    compareGeometryButton,
    comparePortraitButton,
    compareRevealButton,
    compareSideBySideButton,
    compareNumericalBody,
    compareVisualBody,
    compareParameterMatrix,
    compareHealthMatrix,
    compareBaselineReport,
    compareShadowReport,
  } = elements;

  let comparisonState = null;
  let comparisonView = "numerical";
  let comparisonVisualRole = "geometry";
  let comparisonVisualMode = "reveal";

  function scrollCompareSampleIntoView(ordinal) {
    requestAnimationFrame(() => {
      compareVisualBody?.querySelector(`[data-compare-sample="${ordinal}"]`)?.scrollIntoView({ block: "start" });
    });
  }

  const eyeAlignment = createAppearanceEyeAlignmentController({
    getComparisonState: () => comparisonState,
    getVisualRole: () => comparisonVisualRole,
    onVisualChange: () => renderVisualComparison(),
    scrollSampleIntoView: scrollCompareSampleIntoView,
    setSampleErrorTitle(ordinal, message) {
      const sample = compareVisualBody?.querySelector(`[data-compare-sample="${ordinal}"]`);
      if (sample) sample.title = message;
    },
  });

  function comparisonChangeNode(change) {
    const node = el("span", "appearance-compare-change");
    const before = Number.isFinite(change?.before) ? String(change.before) : "current";
    const after = Number.isFinite(change?.after) ? String(change.after) : "—";
    node.append(
      el("strong", null, change?.parameter ?? "parameter"),
      document.createTextNode(` ${before} → ${after}`),
    );
    if (Number.isFinite(change?.baselineMean) && Number.isFinite(change?.shadowMean)) {
      node.append(el("em", null, ` · mean ${change.baselineMean.toFixed(3)} → ${change.shadowMean.toFixed(3)}`));
    }
    return node;
  }

  function comparisonMatrixRow({ label, before, after, integer = false, forceDifferent = false, delta = true }) {
    const row = el("div", "appearance-compare-matrix-row");
    const change = comparisonDelta(before, after, { integer });
    const different = forceDifferent || change.different;
    const labelNode = el("div", "appearance-compare-matrix-label", label);
    const beforeNode = el("div", "appearance-compare-matrix-value", comparisonNumber(before, { integer }));
    const afterNode = el(
      "div",
      `appearance-compare-matrix-value ${different ? "is-different" : ""}`,
      comparisonNumber(after, { integer }),
    );
    const deltaNode = el(
      "div",
      `appearance-compare-matrix-delta ${different ? "is-different" : ""}`,
      delta ? change.text : "—",
    );
    row.append(labelNode, beforeNode, afterNode, deltaNode);
    return row;
  }

  function comparisonDistributionCell({ center, mean, sd, p05, p95, highlight = false } = {}) {
    return el(
      "div",
      `appearance-compare-distribution ${highlight ? "is-different" : ""}`,
      `center ${comparisonNumber(center)}`
      + ` · μ ${comparisonNumber(mean)}`
      + ` · σ ${comparisonNumber(sd)}`
      + ` · p05 ${comparisonNumber(p05)}`
      + ` · p95 ${comparisonNumber(p95)}`,
    );
  }

  function comparisonDistributionDelta(change) {
    const center = comparisonDelta(change.before, change.after);
    const mean = comparisonDelta(change.baselineMean, change.shadowMean);
    const spread = comparisonDelta(change.baselineSd, change.shadowSd);
    return el(
      "div",
      "appearance-compare-distribution-delta is-different",
      `center ${center.text} · μ ${mean.text} · σ ${spread.text}`,
    );
  }

  function comparisonDistributionRow(change) {
    const row = el("div", "appearance-compare-matrix-row appearance-compare-distribution-row");
    row.append(
      el("div", "appearance-compare-matrix-label", change.parameter),
      comparisonDistributionCell({
        center: change.before,
        mean: change.baselineMean,
        sd: change.baselineSd,
        p05: change.baselineP05,
        p95: change.baselineP95,
      }),
      comparisonDistributionCell({
        center: change.after,
        mean: change.shadowMean,
        sd: change.shadowSd,
        p05: change.shadowP05,
        p95: change.shadowP95,
        highlight: true,
      }),
      comparisonDistributionDelta(change),
    );
    return row;
  }

  function comparisonMatrixTextRow({ label, before, after, different = true }) {
    const row = el("div", "appearance-compare-matrix-row");
    row.append(
      el("div", "appearance-compare-matrix-label", label),
      el("div", "appearance-compare-matrix-value", before ?? "—"),
      el("div", `appearance-compare-matrix-value ${different ? "is-different" : ""}`, after ?? "—"),
      el("div", `appearance-compare-matrix-delta ${different ? "is-different" : ""}`, different ? "changed" : "—"),
    );
    return row;
  }

  function comparisonMatrixHeader(baseline, shadow) {
    const row = el("div", "appearance-compare-matrix-row appearance-compare-matrix-columns");
    row.append(
      el("div", "appearance-compare-matrix-label", "Metric"),
      el("div", "appearance-compare-matrix-value", "Baseline"),
      el("div", "appearance-compare-matrix-value", "Refinement"),
      el("div", "appearance-compare-matrix-delta", "Δ"),
    );
    row.children[1].title = baseline ? populationLabExperimentName(baseline) : "Baseline";
    row.children[2].title = shadow ? populationLabExperimentName(shadow) : "Refinement";
    return row;
  }

  function renderNumericalComparison() {
    if (!comparisonState) return;
    const baseline = getExperimentById(comparisonState.baselineExperimentId);
    const shadow = getExperimentById(comparisonState.shadowExperimentId);

    if (compareParameterMatrix) {
      compareParameterMatrix.replaceChildren(comparisonMatrixHeader(baseline, shadow));
      for (const change of comparisonState.changes ?? []) {
        if (change.kind === "variation") {
          compareParameterMatrix.append(comparisonMatrixTextRow({
            label: change.parameter,
            before: "baseline",
            after: comparisonNumber(change.after),
          }));
          continue;
        }
        compareParameterMatrix.append(comparisonDistributionRow(change));
      }
    }

    if (compareHealthMatrix) {
      compareHealthMatrix.replaceChildren(comparisonMatrixHeader(baseline, shadow));
      for (const metric of comparisonState.health ?? []) {
        compareHealthMatrix.append(comparisonMatrixRow({
          label: metric.metric,
          before: metric.baseline,
          after: metric.shadow,
          integer: metric.integer === true,
        }));
      }
    }
  }

  function comparisonReveal({ beforeSrc, afterSrc, ordinal }) {
    const reveal = el("div", "appearance-compare-reveal");
    reveal.style.setProperty("--reveal", "50%");

    const before = document.createElement("img");
    before.className = "appearance-compare-reveal-before";
    before.src = beforeSrc;
    before.alt = `Before Sample ${ordinal} ${comparisonVisualRole}`;
    before.loading = "lazy";

    const afterLayer = el("div", "appearance-compare-reveal-after");
    const after = document.createElement("img");
    after.src = afterSrc;
    after.alt = `After Sample ${ordinal} ${comparisonVisualRole}`;
    after.loading = "lazy";
    afterLayer.append(after);

    eyeAlignment.applyRevealAlignment(reveal, before, after, ordinal);

    const divider = el("div", "appearance-compare-reveal-divider");
    divider.append(el("span", "appearance-compare-reveal-handle", "↔"));

    const beforeLabel = el("span", "appearance-compare-reveal-label is-before", "Before");
    const afterLabel = el("span", "appearance-compare-reveal-label is-after", "After");

    const slider = document.createElement("input");
    slider.className = "appearance-compare-reveal-range";
    slider.type = "range";
    slider.min = "0";
    slider.max = "100";
    slider.value = "50";
    slider.step = "1";
    slider.setAttribute("aria-label", `Reveal refinement for Sample ${ordinal}`);
    slider.addEventListener("input", () => {
      reveal.style.setProperty("--reveal", `${slider.value}%`);
    });

    reveal.append(before, afterLayer, divider, beforeLabel, afterLabel, slider);
    return reveal;
  }

  function renderVisualComparison() {
    if (!compareVisualBody || !comparisonState) return;
    const baseline = getExperimentById(comparisonState.baselineExperimentId);
    const shadow = getExperimentById(comparisonState.shadowExperimentId);
    const sampleSize = visualComparisonSampleSize(comparisonState, baseline, shadow);
    compareVisualBody.replaceChildren();

    if (sampleSize === 0) {
      compareVisualBody.append(el(
        "div",
        "appearance-compare-visual-empty",
        comparisonState.sameCohort !== true
          ? "Visual comparison is unavailable because baseline and refinement are not the same deterministic cohort."
          : "Generate matching visual evidence for both baseline and refinement before comparing images.",
      ));
      return;
    }

    for (let ordinal = 1; ordinal <= sampleSize; ordinal += 1) {
      const sample = el("article", "appearance-compare-visual-sample");
      sample.dataset.compareSample = String(ordinal);
      const head = el("div", "appearance-compare-visual-sample-head");
      const headCopy = el("div", "appearance-compare-visual-sample-copy");
      headCopy.append(
        el("strong", null, `Sample ${ordinal} of ${sampleSize}`),
        el("span", null, `${comparisonVisualRole === "geometry" ? "Geometry" : "Portrait"} · same deterministic cohort person`),
      );
      head.append(headCopy);

      const beforeSrc = comparisonImageUrl(baseline.experimentId, ordinal, comparisonVisualRole);
      const afterSrc = comparisonImageUrl(shadow.experimentId, ordinal, comparisonVisualRole);
      const editing = eyeAlignment.isEditing(ordinal);
      const alignment = eyeAlignment.getAlignment(ordinal);

      if (comparisonVisualMode === "reveal") {
        const actions = el("div", "appearance-compare-visual-sample-actions");
        if (editing) {
          actions.append(el("span", "appearance-eye-align-status", "Aligning eyes"));
        } else {
          const availability = eyeAlignmentAvailability(comparisonState);
          if (alignment) actions.append(el("span", "appearance-eye-align-status", "Aligned"));
          const align = el("button", "secondary", alignment ? "Re-align eyes" : "Align eyes");
          align.type = "button";
          align.disabled = !availability.allowed;
          align.title = availability.reason ?? "Match eye midpoint, scale, and tilt for visual inspection only";
          align.addEventListener("click", () => eyeAlignment.start(ordinal));
          actions.append(align);
          if (alignment) {
            const reset = el("button", "secondary", "Reset");
            reset.type = "button";
            reset.addEventListener("click", () => void eyeAlignment.reset(ordinal));
            actions.append(reset);
          }
        }
        head.append(actions);
        sample.append(
          head,
          editing
            ? eyeAlignment.renderEditorNode({ beforeSrc, afterSrc, ordinal })
            : comparisonReveal({ beforeSrc, afterSrc, ordinal }),
        );
      } else {
        const pair = el("div", "appearance-compare-visual-pair");
        for (const [label, src] of [["Before", beforeSrc], ["After", afterSrc]]) {
          const figure = document.createElement("figure");
          if (label === "After") figure.classList.add("is-refinement");
          const caption = el("figcaption", null);
          caption.append(
            el("span", null, label),
            el("strong", null, comparisonVisualRole === "geometry" ? "Geometry" : "Portrait"),
          );
          const image = document.createElement("img");
          image.src = src;
          image.alt = `${label} Sample ${ordinal} ${comparisonVisualRole}`;
          image.loading = "lazy";
          image.dataset.lightboxSrc = src;
          image.dataset.lightboxAlt = image.alt;
          figure.append(caption, image);
          pair.append(figure);
        }
        sample.append(head, pair);
      }
      compareVisualBody.append(sample);
    }
  }

  function setComparisonView(view) {
    comparisonView = view === "visual" ? "visual" : "numerical";
    const visual = comparisonView === "visual";
    if (compareNumericalBody) compareNumericalBody.hidden = visual;
    if (compareVisualBody) compareVisualBody.hidden = !visual;
    if (compareVisualRole) compareVisualRole.hidden = !visual;
    compareNumericalButton?.classList.toggle("is-active", !visual);
    compareVisualButton?.classList.toggle("is-active", visual);
    if (visual) {
      renderVisualComparison();
      compareVisualBody?.scrollTo({ top: 0, behavior: "instant" });
    } else renderNumericalComparison();
  }

  function setComparisonVisualRole(role) {
    eyeAlignment.clearEditor();
    comparisonVisualRole = role === "portrait" ? "portrait" : "geometry";
    compareGeometryButton?.classList.toggle("is-active", comparisonVisualRole === "geometry");
    comparePortraitButton?.classList.toggle("is-active", comparisonVisualRole === "portrait");
    if (comparisonView === "visual") {
      renderVisualComparison();
      compareVisualBody?.scrollTo({ top: 0, behavior: "instant" });
    }
  }

  function setComparisonVisualMode(mode) {
    eyeAlignment.clearEditor();
    comparisonVisualMode = mode === "side-by-side" ? "side-by-side" : "reveal";
    compareRevealButton?.classList.toggle("is-active", comparisonVisualMode === "reveal");
    compareSideBySideButton?.classList.toggle("is-active", comparisonVisualMode === "side-by-side");
    if (comparisonView === "visual") {
      renderVisualComparison();
      compareVisualBody?.scrollTo({ top: 0, behavior: "instant" });
    }
  }

  function refreshComparisonViewAvailability() {
    if (!comparisonState) return;
    const baseline = getExperimentById(comparisonState.baselineExperimentId);
    const shadow = getExperimentById(comparisonState.shadowExperimentId);
    const ready = visualComparisonSampleSize(comparisonState, baseline, shadow) > 0;
    if (compareVisualButton) {
      compareVisualButton.disabled = !ready;
      compareVisualButton.title = ready
        ? "Compare the same deterministic samples before and after refinement"
        : "Visual comparison requires completed matching visuals for baseline and refinement";
    }
    if (!ready && comparisonView === "visual") setComparisonView("numerical");
    else if (comparisonView === "visual") renderVisualComparison();
  }

  function renderComparisonActions(experiment) {
    if (!compareActions) return;
    compareActions.replaceChildren();
    if (!experiment) return;

    const visualButton = createVisualActionButton(experiment, { onReloadExperiments: loadAppearanceExperiments });
    if (visualButton) compareActions.append(visualButton);

    if (experiment.visual?.status === "completed") {
      const review = el("button", "secondary");
      review.type = "button";
      const decision = experiment.review?.decision ?? null;
      const label = !decision ? "Score visuals" : decision === "open" ? "Edit scoring" : "View review";
      decorateActionButton(review, {
        icon: "image",
        label,
        tooltip: decision === "open"
          ? "Edit saved visual scores and notes"
          : decision
            ? "View the locked visual review"
            : "Score visual fidelity before accepting or rejecting",
      });
      review.addEventListener("click", () => openExperimentReport(experiment));
      compareActions.append(review);
    }

    const reviewState = reviewStatus(experiment.review);
    if (reviewState) compareActions.append(experimentStatusPill(reviewState));

    const decision = experiment.review?.decision ?? null;
    const candidateFrozen = Boolean(experiment.artifacts?.calibrationCandidate?.objectRef);

    if (decision === "open" && !candidateFrozen) {
      const accept = el("button", "primary");
      accept.type = "button";
      decorateActionButton(accept, {
        label: "Accept",
        tooltip: "Accept this scored review and lock scoring until Reopen",
      });
      accept.addEventListener("click", () => void decideVisualReview(experiment, "supports_candidate", accept));

      const reject = el("button", "secondary");
      reject.type = "button";
      decorateActionButton(reject, {
        label: "Reject",
        tooltip: "Reject this scored review and lock scoring until Reopen",
      });
      reject.addEventListener("click", () => void decideVisualReview(experiment, "reject", reject));
      compareActions.append(accept, reject);
    }

    if (["supports_candidate", "reject", "inconclusive"].includes(decision) && !candidateFrozen) {
      const reopen = el("button", "secondary");
      reopen.type = "button";
      decorateActionButton(reopen, {
        icon: "rotate",
        label: "Reopen",
        tooltip: "Unlock scoring and notes for this review",
      });
      reopen.addEventListener("click", () => void reopenVisualReview(experiment, reopen));
      compareActions.append(reopen);
    }

    if (experiment.status === "completed" && decision === "supports_candidate" && !candidateFrozen) {
      const freeze = el("button", "primary");
      freeze.type = "button";
      decorateActionButton(freeze, {
        icon: "wrench",
        label: "Freeze candidate",
        tooltip: "Freeze the accepted review and refinement as immutable candidate evidence",
      });
      freeze.addEventListener("click", () => void freezeCalibrationCandidate(experiment, freeze));
      compareActions.append(freeze);
    }

    if (candidateFrozen) {
      compareActions.append(experimentStatusPill({ label: "Candidate Frozen", tone: "good", active: false }));
    }

    if (candidateFrozen && !experiment.artifacts?.calibrationApproval?.objectRef) {
      const approve = el("button", "primary appearance-approval-action");
      approve.type = "button";
      decorateActionButton(approve, {
        label: "Approve",
        tooltip: "Review projected impact and approve candidate evidence",
      });
      approve.addEventListener("click", () => void approveCalibrationCandidate(experiment, approve));
      compareActions.append(approve);
    }

    if (experiment.artifacts?.calibrationApproval?.objectRef) {
      compareActions.append(experimentStatusPill({ label: "Approved", tone: "good", active: false }));
      const adoption = getCurrentCalibrationAdoptions().find((item) => item.experimentId === experiment.experimentId) ?? null;
      if (populationLabExperimentAdmitted(adoption)) {
        compareActions.append(experimentStatusPill({
          label: `Admitted @${adoption.toVersion}`,
          tone: "good",
          active: false,
        }));
      } else if (adoption?.superseded) {
        compareActions.append(experimentStatusPill({
          label: `Superseded @${adoption.currentVersion}`,
          tone: "",
          active: false,
        }));
      } else {
        const admit = el("button", "primary");
        admit.type = "button";
        decorateActionButton(admit, {
          label: "Admit",
          tooltip: "Admit this approved calibration as the next immutable runtime version",
        });
        admit.addEventListener("click", () => void admitCalibration(experiment, admit));
        compareActions.append(admit);
      }
    }

    if (decision === "reject") {
      const rerun = el("button", "secondary");
      rerun.type = "button";
      decorateActionButton(rerun, {
        icon: "rotate",
        label: "Run another experiment",
        tooltip: "Keep this rejected evidence and launch another deterministic run",
      });
      rerun.addEventListener("click", () => void rerunRejectedExperiment(experiment, rerun));
      compareActions.append(rerun);
    }
  }

  function refreshOpenComparison() {
    if (!compareDialog?.open || !comparisonState) return;
    const experiment = getExperimentById(comparisonState.shadowExperimentId);
    if (experiment) renderComparisonActions(experiment);
    refreshComparisonViewAvailability();
  }

  async function openExperimentComparison(experiment) {
    if (!compareDialog || !experiment?.experimentId) return;
    const response = await fetch(
      `/api/appearance/experiments/${encodeURIComponent(experiment.experimentId)}/compare`,
      { headers: { Accept: "application/json" }, cache: "no-store" },
    );
    const payload = await response.json().catch(() => null);
    if (!response.ok || !payload?.comparison) {
      throw new Error(payload?.detail ?? payload?.error ?? (`HTTP ${response.status}`));
    }
    const comparison = payload.comparison;
    comparisonState = comparison;
    eyeAlignment.load(comparison.comparisonAlignments);
    const baseline = getExperimentById(comparison.baselineExperimentId);
    const shadow = getExperimentById(comparison.shadowExperimentId) ?? experiment;

    if (compareTitle) compareTitle.textContent =
      `${baseline ? populationLabExperimentName(baseline) : `${comparison.referencePopulation} baseline`} → ${populationLabExperimentName(shadow)}`;
    if (compareChanges) {
      compareChanges.replaceChildren();
      for (const change of comparison.changes ?? []) compareChanges.append(comparisonChangeNode(change));
    }
    renderNumericalComparison();
    if (compareBaselineReport) compareBaselineReport.onclick = () => window.open(
      numericalExperimentReportUrl(comparison.baselineExperimentId),
      "_blank",
      "noopener",
    );
    if (compareShadowReport) compareShadowReport.onclick = () => window.open(
      numericalExperimentReportUrl(comparison.shadowExperimentId),
      "_blank",
      "noopener",
    );
    comparisonView = "numerical";
    comparisonVisualRole = "geometry";
    comparisonVisualMode = "reveal";
    setComparisonVisualRole("geometry");
    setComparisonVisualMode("reveal");
    setComparisonView("numerical");
    renderComparisonActions(shadow);
    refreshComparisonViewAvailability();
    if (!compareDialog.open) compareDialog.showModal();
  }

  function bindDialogEvents() {
    compareNumericalButton?.addEventListener("click", () => setComparisonView("numerical"));
    compareVisualButton?.addEventListener("click", () => setComparisonView("visual"));
    compareGeometryButton?.addEventListener("click", () => setComparisonVisualRole("geometry"));
    comparePortraitButton?.addEventListener("click", () => setComparisonVisualRole("portrait"));
    compareRevealButton?.addEventListener("click", () => setComparisonVisualMode("reveal"));
    compareSideBySideButton?.addEventListener("click", () => setComparisonVisualMode("side-by-side"));
    compareClose?.addEventListener("click", () => compareDialog?.close());
    compareDialog?.addEventListener("click", (event) => {
      if (event.target === compareDialog) compareDialog.close();
    });
    compareDialog?.addEventListener("close", () => {
      comparisonState = null;
      comparisonView = "numerical";
      comparisonVisualRole = "geometry";
      comparisonVisualMode = "reveal";
      eyeAlignment.clearAll();
      compareActions?.replaceChildren();
      compareChanges?.replaceChildren();
      compareParameterMatrix?.replaceChildren();
      compareHealthMatrix?.replaceChildren();
      compareVisualBody?.replaceChildren();
      if (compareBaselineReport) compareBaselineReport.onclick = null;
      if (compareShadowReport) compareShadowReport.onclick = null;
      if (compareNumericalBody) compareNumericalBody.hidden = false;
      if (compareVisualBody) compareVisualBody.hidden = true;
      if (compareVisualRole) compareVisualRole.hidden = true;
    });
  }

  bindDialogEvents();

  return Object.freeze({
    openExperimentComparison,
    refreshOpenComparison,
  });
}
