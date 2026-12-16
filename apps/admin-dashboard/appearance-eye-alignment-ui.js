import {
  cssSimilarityMatrix,
  displayedImagePoint,
  eyeSimilarityTransform,
  normalizedImagePoint,
} from "./visual-eye-alignment.js";
import {
  EYE_ALIGNMENT_STEPS,
  eyeAlignmentAvailability,
} from "./appearance-coverage-model.mjs";
import { el } from "./appearance-dom-ui.js";

export function createAppearanceEyeAlignmentController({
  getComparisonState,
  getVisualRole,
  onVisualChange,
  scrollSampleIntoView,
  setSampleErrorTitle,
}) {
  const alignments = new Map();
  let editor = null;

  function alignmentKey(ordinal) {
    return `${getVisualRole()}:${ordinal}`;
  }

  function alignmentUrl(ordinal) {
    const state = getComparisonState();
    if (!state?.shadowExperimentId) throw new Error("shadow comparison is not open");
    return `/api/appearance/experiments/${encodeURIComponent(state.shadowExperimentId)}/alignment/${getVisualRole()}/${String(ordinal).padStart(3, "0")}`;
  }

  async function persistEyeAlignment(ordinal, points) {
    const response = await fetch(alignmentUrl(ordinal), {
      method: "POST",
      headers: { Accept: "application/json", "Content-Type": "application/json" },
      body: JSON.stringify(points),
    });
    const payload = await response.json().catch(() => null);
    if (!response.ok) throw new Error(payload?.detail ?? payload?.error ?? (`HTTP ${response.status}`));
    return payload?.alignment ?? points;
  }

  async function deleteEyeAlignment(ordinal) {
    const response = await fetch(alignmentUrl(ordinal), {
      method: "DELETE",
      headers: { Accept: "application/json" },
    });
    const payload = await response.json().catch(() => null);
    if (!response.ok) throw new Error(payload?.detail ?? payload?.error ?? (`HTTP ${response.status}`));
    return payload;
  }

  function getAlignment(ordinal) {
    if (!eyeAlignmentAvailability(getComparisonState()).allowed) return null;
    return alignments.get(alignmentKey(ordinal)) ?? null;
  }

  function comparisonEyePoint(event, image) {
    const rect = image.getBoundingClientRect();
    return normalizedImagePoint({
      x: event.clientX - rect.left,
      y: event.clientY - rect.top,
      width: rect.width,
      height: rect.height,
      naturalWidth: image.naturalWidth,
      naturalHeight: image.naturalHeight,
    });
  }

  function positionEyeMarker(marker, image, point) {
    if (!marker || !image || !point || !image.complete || image.naturalWidth < 1) return;
    const rect = image.getBoundingClientRect();
    const displayed = displayedImagePoint(point, {
      width: rect.width,
      height: rect.height,
      naturalWidth: image.naturalWidth,
      naturalHeight: image.naturalHeight,
    });
    marker.style.left = `${displayed.x}px`;
    marker.style.top = `${displayed.y}px`;
  }

  function alignmentTransformForReveal(reveal, before, after, alignment) {
    const rect = reveal.getBoundingClientRect();
    if (
      rect.width <= 0 || rect.height <= 0
      || before.naturalWidth < 1 || before.naturalHeight < 1
      || after.naturalWidth < 1 || after.naturalHeight < 1
    ) return null;
    const beforeDimensions = {
      width: rect.width,
      height: rect.height,
      naturalWidth: before.naturalWidth,
      naturalHeight: before.naturalHeight,
    };
    const afterDimensions = {
      width: rect.width,
      height: rect.height,
      naturalWidth: after.naturalWidth,
      naturalHeight: after.naturalHeight,
    };
    return eyeSimilarityTransform({
      beforeLeft: displayedImagePoint(alignment.beforeLeft, beforeDimensions),
      beforeRight: displayedImagePoint(alignment.beforeRight, beforeDimensions),
      afterLeft: displayedImagePoint(alignment.afterLeft, afterDimensions),
      afterRight: displayedImagePoint(alignment.afterRight, afterDimensions),
    });
  }

  function applyRevealAlignment(reveal, before, after, ordinal) {
    const alignment = getAlignment(ordinal);
    if (!alignment) return;
    const applyAlignment = () => {
      const transform = alignmentTransformForReveal(reveal, before, after, alignment);
      if (transform === null) return;
      after.style.transformOrigin = "0 0";
      after.style.transform = cssSimilarityMatrix(transform);
    };
    before.addEventListener("load", applyAlignment);
    after.addEventListener("load", applyAlignment);
    requestAnimationFrame(applyAlignment);
    if (typeof ResizeObserver === "function") {
      const observer = new ResizeObserver(() => {
        if (!reveal.isConnected) {
          observer.disconnect();
          return;
        }
        applyAlignment();
      });
      observer.observe(reveal);
    }
    reveal.classList.add("is-eye-aligned");
  }

  function start(ordinal) {
    if (!eyeAlignmentAvailability(getComparisonState()).allowed) return;
    editor = {
      ordinal,
      role: getVisualRole(),
      step: 0,
      points: {},
      error: null,
    };
    onVisualChange();
    scrollSampleIntoView(ordinal);
  }

  async function reset(ordinal) {
    try {
      await deleteEyeAlignment(ordinal);
      alignments.delete(alignmentKey(ordinal));
      if (editor?.ordinal === ordinal) editor = null;
      onVisualChange();
      scrollSampleIntoView(ordinal);
    } catch (error) {
      setSampleErrorTitle(ordinal, error instanceof Error ? error.message : String(error));
    }
  }

  function cancel(ordinal) {
    if (editor?.ordinal === ordinal) editor = null;
    onVisualChange();
    scrollSampleIntoView(ordinal);
  }

  function editorPanel({ side, src, ordinal }) {
    const session = editor;
    const role = getVisualRole();
    const step = EYE_ALIGNMENT_STEPS[session?.step ?? 0];
    const panel = el("button", `appearance-eye-align-panel${step?.side === side ? " is-active" : ""}`);
    panel.type = "button";
    panel.disabled = step?.side !== side;
    panel.setAttribute("aria-label", step?.side === side ? step.label : (side === "before" ? "Before image" : "After image"));

    const image = document.createElement("img");
    image.src = src;
    image.alt = `${side === "before" ? "Before" : "After"} Sample ${ordinal} ${role}`;
    image.draggable = false;

    const label = el("span", "appearance-eye-align-panel-label", side === "before" ? "Before" : "After");
    const markers = el("div", "appearance-eye-align-markers");
    const prefix = side === "before" ? "before" : "after";
    for (const [key, eye] of [[`${prefix}Left`, "L"], [`${prefix}Right`, "R"]]) {
      const point = session?.points?.[key];
      if (!point) continue;
      const marker = el("span", "appearance-eye-align-marker", eye);
      markers.append(marker);
      const place = () => positionEyeMarker(marker, image, point);
      image.addEventListener("load", place, { once: true });
      requestAnimationFrame(place);
    }

    panel.append(image, markers, label);
    panel.addEventListener("click", async (event) => {
      if (!session || step?.side !== side || image.naturalWidth < 1) return;
      const point = comparisonEyePoint(event, image);
      if (point === null) {
        session.error = "Click inside the rendered face image";
        onVisualChange();
        return;
      }
      session.points[step.key] = point;
      session.error = null;
      if (session.step < EYE_ALIGNMENT_STEPS.length - 1) {
        session.step += 1;
        onVisualChange();
        scrollSampleIntoView(ordinal);
        return;
      }

      try {
        const transform = eyeSimilarityTransform({
          beforeLeft: session.points.beforeLeft,
          beforeRight: session.points.beforeRight,
          afterLeft: session.points.afterLeft,
          afterRight: session.points.afterRight,
        });
        if (transform.scale < 0.6 || transform.scale > 1.65 || Math.abs(transform.rotation) > 0.45) {
          throw new Error("Eye alignment looks implausible; mark the four eye centers again");
        }
        const saved = await persistEyeAlignment(ordinal, session.points);
        alignments.set(alignmentKey(ordinal), Object.freeze({ ...saved }));
        editor = null;
        onVisualChange();
        scrollSampleIntoView(ordinal);
      } catch (error) {
        session.step = 0;
        session.points = {};
        session.error = error instanceof Error ? error.message : String(error);
        onVisualChange();
      }
    });
    return panel;
  }

  function renderEditorNode({ beforeSrc, afterSrc, ordinal }) {
    const session = editor;
    const node = el("div", "appearance-eye-align-editor");
    const instruction = el("div", "appearance-eye-align-instruction");
    instruction.append(
      el("strong", null, EYE_ALIGNMENT_STEPS[session?.step ?? 0]?.label ?? "Align eyes"),
      el("span", null, "Mark eye centers only. Fibre will match eye midpoint, distance, and tilt."),
    );
    if (session?.error) instruction.append(el("em", null, session.error));

    const actions = el("div", "appearance-eye-align-actions");
    const cancelButton = el("button", "secondary", "Cancel");
    cancelButton.type = "button";
    cancelButton.addEventListener("click", () => cancel(ordinal));
    actions.append(cancelButton);
    instruction.append(actions);

    const panels = el("div", "appearance-eye-align-panels");
    panels.append(
      editorPanel({ side: "before", src: beforeSrc, ordinal }),
      editorPanel({ side: "after", src: afterSrc, ordinal }),
    );
    node.append(instruction, panels);
    return node;
  }

  return Object.freeze({
    load(comparisonAlignments) {
      alignments.clear();
      editor = null;
      for (const [key, alignment] of Object.entries(comparisonAlignments ?? {})) {
        if (alignment && typeof alignment === "object") alignments.set(key, Object.freeze({ ...alignment }));
      }
    },
    clearAll() {
      alignments.clear();
      editor = null;
    },
    clearEditor() {
      editor = null;
    },
    isEditing(ordinal) {
      return editor?.ordinal === ordinal && editor?.role === getVisualRole();
    },
    getAlignment,
    applyRevealAlignment,
    start,
    reset,
    renderEditorNode,
  });
}
