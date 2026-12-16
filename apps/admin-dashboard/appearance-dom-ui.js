import { decorateActionButton, setBlockingButtonState } from "./fa-icons.js";
import { createThreadIdentityViewer } from "./thread-person-ui.js";
import { visualProgress } from "./appearance-coverage-model.mjs";

export function el(tag, className, text = null) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== null) node.textContent = text;
  return node;
}

export function experimentStatusPill(state) {
  return el("span", [
    "thread-health-tag",
    "appearance-experiment-status",
    state.tone,
    state.active ? "is-active" : "",
  ].filter(Boolean).join(" "), state.label);
}

export function threadIdentity(thread, { compact = false } = {}) {
  return createThreadIdentityViewer({
    threadId: thread?.threadId,
    name: thread?.threadName ?? thread?.threadId ?? "Thread",
    compact,
    className: "appearance-thread-viewer",
  });
}

export function createVisualActionButton(experiment, { onReloadExperiments }) {
  const visualActive = ["queued", "running"].includes(experiment.visual?.status);
  const visualRetryable = experiment.visual?.status === "failed" && !experiment.visual?.startedAt;
  if (experiment.status !== "completed" || (!visualActive && experiment.visual && !visualRetryable)) return null;

  const button = el("button", "secondary appearance-visual-action");
  const progress = visualProgress(experiment);
  button.type = "button";
  button.disabled = visualActive;
  decorateActionButton(button, {
    icon: visualActive ? "rotate" : "image",
    label: visualActive
      ? `Progress ${progress?.completed ?? 0}/${progress?.total ?? 8}`
      : visualRetryable ? "Retry visuals" : "Run visuals",
    tooltip: visualActive
      ? `Generating images: ${progress?.completed ?? 0}/${progress?.total ?? 8}`
      : visualRetryable
        ? "Retry the same visual manifest; the prior Workflow never started"
        : "Generate 4 geometry anchors and 4 reference-conditioned portraits",
    spinning: visualActive,
  });
  if (visualActive) return button;

  button.addEventListener("click", async () => {
    if (!window.confirm(visualRetryable
      ? "Retry the same visual fidelity run? The prior Workflow never started, so this will reuse the exact immutable manifest."
      : "Run the 4-person visual fidelity sample? This generates 8 images through Asset Generator.")) return;
    setBlockingButtonState(button, true, {
      label: visualRetryable ? "Retry visuals" : "Run visuals",
      tooltip: "Generate visual fidelity evidence",
      busyLabel: "Queueing",
      busyTooltip: "Queueing visual fidelity experiment",
    });
    try {
      const response = await fetch(`/api/appearance/experiments/${encodeURIComponent(experiment.experimentId)}/visuals`, {
        method: "POST",
        headers: { Accept: "application/json" },
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok) throw new Error(payload?.detail ?? payload?.error ?? (`HTTP ${response.status}`));
      await onReloadExperiments();
    } catch (error) {
      setBlockingButtonState(button, false, {
        label: visualRetryable ? "Retry visuals" : "Run visuals",
        tooltip: error instanceof Error ? error.message : String(error),
        icon: "image",
      });
    }
  });
  return button;
}
