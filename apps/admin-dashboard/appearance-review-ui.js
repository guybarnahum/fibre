import { populationLabExperimentName } from "./population-lab-experiment-name.js";
import { populationLabAdmissionObservation } from "./population-lab-adoption.js";
import { showActionError, showAdminNotice } from "./admin-notices.js";
import { bindPortraitPreview } from "./portrait-preview.js";
import { bindCopyAction } from "./copy-action.js";
import { decorateActionButton, setBlockingButtonState } from "./fa-icons.js";
import { createStarRating, starRatingValue } from "./star-rating.js";
import {
  experimentReportUrl,
  normalizeImportedShadowProposal,
  parseShadowObject,
  reviewStatus,
  visualProgress,
} from "./appearance-coverage-model.mjs";
import { el, experimentStatusPill } from "./appearance-dom-ui.js";

export function createAppearanceReviewController({
  elements,
  loadAppearanceExperiments,
  fetchAppearanceCoverage,
  renderAppearanceCoverage,
}) {
  const {
    reportDialog,
    reportTitle,
    reportFrame,
    reportNewTab,
    reportClose,
    reportReview,
    shadowDialog,
    shadowClose,
    shadowImport,
    shadowCopy,
    shadowCancel,
    shadowRun,
    shadowContext,
    shadowRationale,
    shadowEvidence,
    shadowValues,
    shadowVariation,
  } = elements;

  let shadowBaseExperiment = null;

  function reviewScoreSummary(review) {
    const grid = el("div", "appearance-review-score-summary");
    for (const [label, field] of [
      ["Geometry", "geometryFidelity"],
      ["Identity", "identityContinuity"],
      ["Surface", "surfaceRealism"],
    ]) {
      const item = el("div", null);
      item.append(el("span", null, label), el("strong", null, `${review.scores?.[field] ?? "—"}/5`));
      grid.append(item);
    }
    return grid;
  }

  async function rerunRejectedExperiment(experiment, button) {
    if (!window.confirm("Keep this rejected experiment as evidence and launch a new experiment from the same source and calibration?")) return;
    setBlockingButtonState(button, true, {
      label: "Run another experiment",
      tooltip: "Run another experiment",
      busyLabel: "Launching",
      busyTooltip: "Launching a new experiment from the rejected evidence",
    });
    try {
      const response = await fetch(`/api/appearance/experiments/${encodeURIComponent(experiment.experimentId)}/rerun`, {
        method: "POST",
        headers: { Accept: "application/json" },
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok) throw new Error(payload?.detail ?? payload?.error ?? (`HTTP ${response.status}`));
      await loadAppearanceExperiments();
      const note = el("p", "appearance-review-note-readonly", `New experiment queued · ${payload?.experiment?.experimentId ?? "new experiment"}`);
      reportReview?.append(note);
      setBlockingButtonState(button, false, {
        label: "Run another experiment",
        tooltip: "New experiment queued",
        icon: "rotate",
      });
      button.disabled = true;
    } catch (error) {
      setBlockingButtonState(button, false, {
        label: "Run another experiment",
        tooltip: error instanceof Error ? error.message : String(error),
        icon: "rotate",
      });
    }
  }

  function scrollReportToSample(ordinal) {
    const id = `sample-${String(ordinal).padStart(3, "0")}`;
    const target = reportFrame?.contentDocument?.getElementById(id);
    if (target) {
      target.scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }
    const url = reportFrame?.dataset?.reportUrl;
    if (url) reportFrame.src = `${url}#${id}`;
  }

  function reviewSampleJump(experiment, ordinal) {
    const jump = el("button", "appearance-review-sample-jump");
    jump.type = "button";
    jump.title = `Show Sample ${ordinal} in report`;
    jump.setAttribute("aria-label", `Show Sample ${ordinal} in visual report`);

    const thumb = document.createElement("img");
    thumb.className = "appearance-review-sample-thumb";
    thumb.alt = "";
    thumb.loading = "lazy";
    thumb.src = `/api/appearance/experiments/${encodeURIComponent(experiment.experimentId)}/image/${String(ordinal).padStart(3, "0")}/portrait`;
    bindPortraitPreview(thumb, { url: thumb.src, name: `Sample ${ordinal}` });
    thumb.addEventListener("error", () => thumb.remove(), { once: true });

    jump.append(thumb, el("strong", null, `Sample ${ordinal}`));
    jump.addEventListener("click", () => scrollReportToSample(ordinal));
    return jump;
  }

  function renderSubmittedVisualReview(experiment, review) {
    if (!reportReview) return;
    reportReview.replaceChildren();
    const head = el("div", "appearance-review-head");
    head.append(
      el("h3", null, "Human review"),
      el("p", null, experiment.artifacts?.calibrationCandidate?.objectRef
        ? "Frozen with candidate evidence. Scores and decision are now immutable."
        : "Decision is locked. Reopen from Compare to edit the scores or note."),
    );
    const state = reviewStatus(review);
    if (state) head.append(experimentStatusPill(state));
    reportReview.append(head, reviewScoreSummary(review));

    for (const sample of review.samples ?? []) {
      const row = el("div", "appearance-review-sample");
      row.append(
        reviewSampleJump(experiment, sample.ordinal),
        el("p", "appearance-review-note-readonly",
          `Geometry ${sample.geometryFidelity}/5 · Identity ${sample.identityContinuity}/5 · Surface ${sample.surfaceRealism}/5`),
      );
      if (sample.note) row.append(el("p", "appearance-review-note-readonly", sample.note));
      reportReview.append(row);
    }
    if (review.note) reportReview.append(el("p", "appearance-review-note-readonly", review.note));

    if (review.decision === "supports_candidate") {
      reportReview.append(el("p", "appearance-review-note-readonly",
        "This review can support a calibration candidate. Research/proposed parameter changes and explicit approval are still required before the reference registry changes."));
    } else if (review.decision === "reject") {
      const actions = el("div", "appearance-review-actions");
      const rerun = el("button", "secondary");
      rerun.type = "button";
      decorateActionButton(rerun, {
        icon: "rotate",
        label: "Run another experiment",
        tooltip: "Keep this rejected evidence and launch a new experiment from the same source",
      });
      rerun.addEventListener("click", () => void rerunRejectedExperiment(experiment, rerun));
      actions.append(rerun);
      reportReview.append(actions);
    } else {
      reportReview.append(el("p", "appearance-review-note-readonly",
        "Inconclusive evidence remains attached to this experiment; it does not support promotion or rejection."));
    }
  }

  function renderVisualReviewForm(experiment, saved = null) {
    if (!reportReview) return;
    reportReview.replaceChildren();
    const progress = visualProgress(experiment);
    const sampleSize = progress?.sampleSize ?? 4;
    const savedByOrdinal = new Map((saved?.samples ?? []).map((sample) => [sample.ordinal, sample]));
    const head = el("div", "appearance-review-head");
    head.append(
      el("h3", null, "Score visual fidelity"),
      el("p", null, "Score the A → B transition, not attractiveness or demographic identity. Save scoring here; Accept or Reject the experiment from Compare."),
      experimentStatusPill({ label: "Review Open", tone: "warn", active: false }),
    );
    reportReview.append(head);

    for (let ordinal = 1; ordinal <= sampleSize; ordinal += 1) {
      const prior = savedByOrdinal.get(ordinal) ?? null;
      const sample = el("div", "appearance-review-sample");
      sample.dataset.reviewOrdinal = String(ordinal);
      sample.append(reviewSampleJump(experiment, ordinal));
      const grid = el("div", "appearance-review-grid");
      for (const [label, field] of [
        ["Geometry", "geometryFidelity"],
        ["Identity", "identityContinuity"],
        ["Surface", "surfaceRealism"],
      ]) {
        const fieldLabel = el("div", "appearance-review-rating");
        fieldLabel.append(
          el("span", null, label),
          createStarRating({ name: field, label: `${label} score`, value: prior?.[field] ?? 0 }),
        );
        grid.append(fieldLabel);
      }
      sample.append(grid);
      reportReview.append(sample);
    }

    const note = el("textarea", "appearance-review-note");
    note.placeholder = "Optional review note";
    note.setAttribute("aria-label", "Visual review note");
    note.value = saved?.note ?? "";
    reportReview.append(note);

    const actions = el("div", "appearance-review-actions");
    const submit = el("button", "primary");
    submit.type = "button";
    decorateActionButton(submit, {
      icon: "arrow-up-from-bracket",
      label: "Save scoring",
      tooltip: "Save editable scoring. Accept or Reject from Compare.",
    });
    submit.addEventListener("click", async () => {
      const samples = [...reportReview.querySelectorAll("[data-review-ordinal]")].map((sample) => {
        const value = (field) => starRatingValue(sample.querySelector(`[data-rating-name="${field}"]`));
        return {
          ordinal: Number(sample.dataset.reviewOrdinal),
          geometryFidelity: value("geometryFidelity"),
          identityContinuity: value("identityContinuity"),
          surfaceRealism: value("surfaceRealism"),
        };
      });
      if (samples.some((sample) => (
        !Number.isInteger(sample.geometryFidelity) || sample.geometryFidelity < 1
        || !Number.isInteger(sample.identityContinuity) || sample.identityContinuity < 1
        || !Number.isInteger(sample.surfaceRealism) || sample.surfaceRealism < 1
      ))) {
        submit.title = "Score all samples before saving";
        return;
      }
      setBlockingButtonState(submit, true, {
        label: "Save scoring",
        tooltip: "Save editable scoring",
        icon: "arrow-up-from-bracket",
        busyLabel: "Saving",
        busyTooltip: "Saving review scoring",
      });
      try {
        const response = await fetch(`/api/appearance/experiments/${encodeURIComponent(experiment.experimentId)}/review`, {
          method: "POST",
          headers: { Accept: "application/json", "content-type": "application/json" },
          body: JSON.stringify({ samples, note: note.value.trim() || null }),
        });
        const payload = await response.json().catch(() => null);
        if (!response.ok) throw new Error(payload?.detail ?? payload?.error ?? (`HTTP ${response.status}`));
        renderVisualReviewForm(experiment, payload.review);
        if (reportFrame?.dataset?.reportUrl) reportFrame.src = reportFrame.dataset.reportUrl;
        await loadAppearanceExperiments();
      } catch (error) {
        setBlockingButtonState(submit, false, {
          label: "Save scoring",
          tooltip: error instanceof Error ? error.message : String(error),
          icon: "arrow-up-from-bracket",
        });
      }
    });
    actions.append(submit);
    reportReview.append(actions);
  }

  async function loadVisualReview(experiment) {
    if (!reportReview) return;
    if (experiment.visual?.status !== "completed") {
      reportReview.replaceChildren(el("div", "appearance-review-head"));
      reportReview.firstChild.append(
        el("h3", null, "Human review"),
        el("p", null, "Visual scoring becomes available after all A/B images are generated."),
      );
      return;
    }
    if (!experiment.artifacts?.visualReview?.objectRef) {
      renderVisualReviewForm(experiment);
      return;
    }
    reportReview.replaceChildren(el("p", "appearance-review-note-readonly", "Loading review…"));
    try {
      const response = await fetch(`/api/appearance/experiments/${encodeURIComponent(experiment.experimentId)}/review`, {
        headers: { Accept: "application/json" },
        cache: "no-store",
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok || !payload?.review) throw new Error(payload?.detail ?? payload?.error ?? (`HTTP ${response.status}`));
      if (payload.review.decision === "open") renderVisualReviewForm(experiment, payload.review);
      else renderSubmittedVisualReview(experiment, payload.review);
    } catch (error) {
      reportReview.replaceChildren(el("p", "appearance-experiment-error", `Review unavailable: ${error instanceof Error ? error.message : String(error)}`));
    }
  }

  function openExperimentReport(experiment) {
    if (!reportDialog || !reportFrame) return;
    const url = experimentReportUrl(experiment.experimentId);
    const name = populationLabExperimentName(experiment);
    if (reportTitle) reportTitle.textContent = (experiment.visual?.status === "completed" ? "Visual fidelity · " : "Experiment report · ") + name;
    reportFrame.src = url;
    reportFrame.dataset.reportUrl = url;
    void loadVisualReview(experiment);
    if (!reportDialog.open) reportDialog.showModal();
  }

  function shadowProposalFromForm() {
    const experiment = shadowBaseExperiment;
    const evidence = (shadowEvidence?.value ?? "")
      .split("\n")
      .map((value) => value.trim())
      .filter(Boolean);
    return Object.freeze({
      ...(experiment?.summary?.referencePopulation ? { referencePopulation: experiment.summary.referencePopulation } : {}),
      ...(experiment?.experimentId ? { baseExperimentId: experiment.experimentId } : {}),
      rationale: shadowRationale?.value ?? "",
      evidence,
      values: parseShadowObject(shadowValues?.value, "Value changes"),
      variation: parseShadowObject(shadowVariation?.value, "Variation changes"),
    });
  }

  function applyImportedShadowProposal(raw) {
    const proposal = normalizeImportedShadowProposal(raw, shadowBaseExperiment);
    if (shadowRationale) shadowRationale.value = proposal.rationale;
    if (shadowEvidence) shadowEvidence.value = proposal.evidence.join("\n");
    if (shadowValues) shadowValues.value = JSON.stringify(parseShadowObject(JSON.stringify(proposal.values), "Value changes"), null, 2);
    if (shadowVariation) shadowVariation.value = JSON.stringify(parseShadowObject(JSON.stringify(proposal.variation), "Variation changes"), null, 2);
  }

  async function importShadowProposal() {
    let text = null;
    try {
      if (navigator.clipboard?.readText) text = await navigator.clipboard.readText();
    } catch {
      text = null;
    }
    if (!text) text = window.prompt("Paste calibration refinement JSON") ?? "";
    if (!text.trim()) return;
    try {
      applyImportedShadowProposal(text);
      if (shadowImport) shadowImport.title = "Imported refinement JSON";
    } catch (error) {
      if (shadowImport) shadowImport.title = error instanceof Error ? error.message : String(error);
    }
  }

  function openShadowCalibrationDialog(experiment) {
    if (!shadowDialog) return;
    shadowBaseExperiment = experiment;
    if (shadowContext) shadowContext.textContent = `Baseline ${populationLabExperimentName(experiment)} · ${experiment.experimentId}`;
    if (shadowRationale) shadowRationale.value = "";
    if (shadowEvidence) shadowEvidence.value = "";
    if (shadowValues) shadowValues.value = "{}";
    if (shadowVariation) shadowVariation.value = "{}";
    shadowDialog.showModal();
  }

  function openHistoricalShadowDialog(baseline, draft, contextText) {
    openShadowCalibrationDialog(baseline);
    applyImportedShadowProposal(draft);
    if (shadowContext && contextText) shadowContext.textContent = contextText;
  }

  async function launchShadowCalibration() {
    const experiment = shadowBaseExperiment;
    if (!experiment || !shadowRun) return;
    let proposal;
    try {
      proposal = shadowProposalFromForm();
    } catch (error) {
      shadowRun.title = error instanceof Error ? error.message : String(error);
      return;
    }
    const rationale = proposal.rationale.trim();
    const { evidence, values, variation } = proposal;
    if (rationale === "" || evidence.length === 0) {
      shadowRun.title = "Rationale and at least one evidence reference are required";
      return;
    }

    setBlockingButtonState(shadowRun, true, {
      label: "Run shadow experiment",
      tooltip: "Run shadow calibration experiment",
      busyLabel: "Launching",
      busyTooltip: "Launching same-seed shadow calibration experiment",
    });
    try {
      const response = await fetch(`/api/appearance/experiments/${encodeURIComponent(experiment.experimentId)}/shadow`, {
        method: "POST",
        headers: { Accept: "application/json", "content-type": "application/json" },
        body: JSON.stringify({ values, variation, rationale, evidence }),
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok) throw new Error(payload?.detail ?? payload?.error ?? (`HTTP ${response.status}`));
      shadowDialog?.close();
      await loadAppearanceExperiments();
    } catch (error) {
      setBlockingButtonState(shadowRun, false, {
        label: "Run shadow experiment",
        tooltip: error instanceof Error ? error.message : String(error),
      });
    }
  }

  async function decideVisualReview(experiment, decision, button) {
    const label = decision === "supports_candidate" ? "Accept" : "Reject";
    if (!window.confirm(`${label} this visual review? Scoring will be locked until you Reopen it.`)) return;
    setBlockingButtonState(button, true, {
      label,
      tooltip: `${label} visual review`,
      busyLabel: decision === "supports_candidate" ? "Accepting" : "Rejecting",
      busyTooltip: `${decision === "supports_candidate" ? "Accepting" : "Rejecting"} visual review`,
    });
    try {
      const response = await fetch(
        `/api/appearance/experiments/${encodeURIComponent(experiment.experimentId)}/review/decision`,
        {
          method: "POST",
          headers: { Accept: "application/json", "content-type": "application/json" },
          body: JSON.stringify({ decision }),
        },
      );
      const payload = await response.json().catch(() => null);
      if (!response.ok) throw new Error(payload?.detail ?? payload?.error ?? (`HTTP ${response.status}`));
      if (reportDialog?.open) void loadVisualReview({ ...experiment, review: { ...experiment.review, decision } });
      await loadAppearanceExperiments();
    } catch (error) {
      setBlockingButtonState(button, false, {
        label,
        tooltip: error instanceof Error ? error.message : String(error),
      });
    }
  }

  async function reopenVisualReview(experiment, button) {
    if (!window.confirm("Reopen this review? Scores and notes will become editable again.")) return;
    setBlockingButtonState(button, true, {
      label: "Reopen",
      tooltip: "Unlock scoring and notes",
      busyLabel: "Reopening",
      busyTooltip: "Reopening visual review",
    });
    try {
      const response = await fetch(
        `/api/appearance/experiments/${encodeURIComponent(experiment.experimentId)}/review/reopen`,
        { method: "POST", headers: { Accept: "application/json" } },
      );
      const payload = await response.json().catch(() => null);
      if (!response.ok) throw new Error(payload?.detail ?? payload?.error ?? (`HTTP ${response.status}`));
      await loadAppearanceExperiments();
    } catch (error) {
      setBlockingButtonState(button, false, {
        label: "Reopen",
        tooltip: error instanceof Error ? error.message : String(error),
      });
    }
  }

  async function freezeCalibrationCandidate(experiment, button) {
    setBlockingButtonState(button, true, {
      label: "Freeze candidate",
      tooltip: "Freeze reviewed shadow evidence as a calibration candidate",
      busyLabel: "Freezing",
      busyTooltip: "Writing immutable calibration candidate evidence",
    });
    try {
      const response = await fetch(`/api/appearance/experiments/${encodeURIComponent(experiment.experimentId)}/candidate`, {
        method: "POST",
        headers: { Accept: "application/json" },
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok) throw new Error(payload?.detail ?? payload?.error ?? (`HTTP ${response.status}`));
      await loadAppearanceExperiments();
    } catch (error) {
      setBlockingButtonState(button, false, {
        label: "Freeze candidate",
        tooltip: error instanceof Error ? error.message : String(error),
      });
    }
  }

  async function readCalibrationApprovalState(experiment) {
    const response = await fetch(`/api/appearance/experiments/${encodeURIComponent(experiment.experimentId)}/approval`, {
      headers: { Accept: "application/json" },
      cache: "no-store",
    });
    const payload = await response.json().catch(() => null);
    if (!response.ok) throw new Error(payload?.detail ?? payload?.error ?? (`HTTP ${response.status}`));
    return payload;
  }

  async function approveCalibrationCandidate(experiment, button) {
    setBlockingButtonState(button, true, {
      label: "Approve",
      tooltip: "Review projected impact and approve candidate evidence",
      busyLabel: "Checking",
      busyTooltip: "Reading current World impact",
    });
    try {
      const state = await readCalibrationApprovalState(experiment);
      if (state.approval) {
        await loadAppearanceExperiments();
        return;
      }
      const { candidate, impact } = state;
      const changes = [
        ...(candidate?.proposedCalibration?.values ?? []).map((change) => `${change.locus} ${change.from} → ${change.to}`),
        ...(candidate?.proposedCalibration?.variation ?? []).map((change) => `${change.parameter} ${change.from} → ${change.to}`),
      ];
      const message = [
        `Approve ${candidate.referencePopulation} @${candidate.proposedCalibration.version}?`,
        "",
        changes.join("\n"),
        "",
        `Projected existing impact: ${impact.threadCount} Thread(s), ${impact.lineageCount} lineage side(s).`,
        "",
        "Approval records immutable human authority evidence. Admit is the separate action that makes this the next append-only calibration version.",
      ].join("\n");
      if (!window.confirm(message)) {
        setBlockingButtonState(button, false, {
          label: "Approve",
          tooltip: "Review projected impact and approve candidate evidence",
        });
        return;
      }

      setBlockingButtonState(button, true, {
        label: "Approve",
        tooltip: "Approve candidate evidence",
        busyLabel: "Approving",
        busyTooltip: "Recording immutable calibration approval",
      });
      const response = await fetch(`/api/appearance/experiments/${encodeURIComponent(experiment.experimentId)}/approval`, {
        method: "POST",
        headers: { Accept: "application/json" },
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok) throw new Error(payload?.detail ?? payload?.error ?? (`HTTP ${response.status}`));
      await loadAppearanceExperiments();
    } catch (error) {
      setBlockingButtonState(button, false, {
        label: "Approve",
        tooltip: error instanceof Error ? error.message : String(error),
      });
    }
  }

  async function admitCalibration(experiment, button) {
    setBlockingButtonState(button, true, {
      label: "Admit",
      tooltip: "Admit this approved calibration as the next immutable version",
      busyLabel: "Admitting",
      busyTooltip: "Writing immutable calibration authority",
    });

    let admitted;
    try {
      const response = await fetch(
        `/api/appearance/experiments/${encodeURIComponent(experiment.experimentId)}/admission`,
        { method: "POST", headers: { Accept: "application/json" } },
      );
      const payload = await response.json().catch(() => null);
      if (!response.ok) throw new Error(payload?.detail ?? payload?.error ?? (`HTTP ${response.status}`));
      admitted = payload?.current ?? null;
      if (!admitted?.id || !Number.isSafeInteger(Number(admitted.version))) {
        throw new Error("Admission response did not include current calibration authority");
      }
      showAdminNotice({
        tone: "success",
        title: payload?.duplicate ? "Calibration already admitted" : "Calibration admitted",
        message: `${admitted.id} @${admitted.version} is in the runtime registry. Verifying World…`,
        sticky: false,
      });
    } catch (error) {
      setBlockingButtonState(button, false, {
        label: "Admit",
        tooltip: error instanceof Error ? error.message : String(error),
      });
      showActionError(error, "Calibration admission failed");
      return;
    }

    try {
      const coverage = await fetchAppearanceCoverage();
      renderAppearanceCoverage(coverage);
      const observation = populationLabAdmissionObservation({
        experimentId: experiment.experimentId,
        current: admitted,
        coverage,
      });
      if (!observation.observed) {
        throw new Error(
          `Registry has ${observation.referencePopulation} @${observation.expectedVersion}`
          + `, but World reports @${observation.observedVersion ?? "—"}`
          + (observation.observedExperimentId ? ` from ${observation.observedExperimentId}` : ""),
        );
      }
      await loadAppearanceExperiments();
      showAdminNotice({
        tone: "success",
        title: "Calibration live",
        message: `${admitted.id} @${admitted.version} is current in World.`,
        sticky: false,
      });
    } catch (error) {
      setBlockingButtonState(button, false, {
        label: `Admitted @${admitted.version}`,
        tooltip: error instanceof Error ? error.message : String(error),
      });
      showActionError(error, "Admission recorded; World has not observed it");
    }
  }

  function bindDialogEvents() {
    if (shadowCopy) bindCopyAction(shadowCopy, {
      value: () => shadowProposalFromForm(),
      label: "Copy refinement JSON",
      tooltip: "Copy complete calibration refinement JSON",
      copiedLabel: "Refinement copied",
      failedLabel: "Copy refinement failed",
      iconOnly: true,
    });
    if (shadowImport) decorateActionButton(shadowImport, {
      icon: "arrow-up-from-bracket",
      label: "Import JSON",
      tooltip: "Import calibration refinement JSON from the clipboard",
    });
    shadowImport?.addEventListener("click", () => void importShadowProposal());
    if (shadowRun) decorateActionButton(shadowRun, {
      icon: "wrench",
      label: "Run shadow experiment",
      tooltip: "Run the proposed calibration against the baseline cohort seed",
    });
    shadowRun?.addEventListener("click", () => void launchShadowCalibration());
    shadowClose?.addEventListener("click", () => shadowDialog?.close());
    shadowCancel?.addEventListener("click", () => shadowDialog?.close());
    shadowDialog?.addEventListener("close", () => {
      shadowBaseExperiment = null;
      if (shadowRun) setBlockingButtonState(shadowRun, false, {
        label: "Run shadow experiment",
        tooltip: "Run the proposed calibration against the baseline cohort seed",
        icon: "wrench",
      });
    });

    if (reportNewTab) decorateActionButton(reportNewTab, {
      icon: "arrow-up-from-bracket",
      label: "Open in new tab",
      tooltip: "Open this report in a new tab",
    });
    reportNewTab?.addEventListener("click", () => {
      const url = reportFrame?.dataset?.reportUrl;
      if (url) window.open(url, "_blank", "noopener");
    });
    reportClose?.addEventListener("click", () => reportDialog?.close());
    reportDialog?.addEventListener("click", (event) => {
      if (event.target === reportDialog) reportDialog.close();
    });
    reportDialog?.addEventListener("close", () => {
      reportReview?.replaceChildren();
      if (reportFrame) {
        reportFrame.src = "about:blank";
        delete reportFrame.dataset.reportUrl;
      }
    });
  }

  bindDialogEvents();

  return Object.freeze({
    openExperimentReport,
    openShadowCalibrationDialog,
    openHistoricalShadowDialog,
    rerunRejectedExperiment,
    decideVisualReview,
    reopenVisualReview,
    freezeCalibrationCandidate,
    approveCalibrationCandidate,
    admitCalibration,
  });
}
