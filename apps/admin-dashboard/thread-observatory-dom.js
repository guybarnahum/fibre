// Shared DOM primitives for Thread Observatory sections (CSP-safe, zero inline handlers).
import { useThumbnailFallback } from "./portrait-preview.js";
import { bindCopyAction } from "./copy-action.js";
import { human, scalar, threadObservatoryDebugSnapshot } from "./thread-observatory-model.mjs";

export function el(tag, className = null, text = null) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== null) node.textContent = text;
  return node;
}

export function dataTree(value) {
  const simple = scalar(value);
  if (simple !== null) {
    return el("span", typeof value === "string" && (value.startsWith("thr_") || value.includes("sha256:")) ? "mono" : null, simple);
  }
  if (Array.isArray(value)) {
    if (value.length === 0) return el("span", null, "None");
    const list = el("div", "thread-data-list");
    value.forEach((item, index) => {
      const row = el("div", "thread-data-row");
      const val = el("div", "thread-data-value");
      val.append(dataTree(item));
      row.append(el("span", "thread-data-key mono", `[${index}]`), val);
      list.append(row);
    });
    return list;
  }
  const entries = Object.entries(value ?? {});
  if (entries.length === 0) return el("span", null, "None");
  const list = el("div", "thread-data-list");
  for (const [keyName, item] of entries) {
    const row = el("div", "thread-data-row");
    const val = el("div", "thread-data-value");
    val.append(dataTree(item));
    row.append(el("span", "thread-data-key", human(keyName)), val);
    list.append(row);
  }
  return list;
}

export function disclosure(label, value, { open = false, prose = false } = {}) {
  const details = el("details", "thread-data-section");
  details.open = open;
  const summary = el("summary", "thread-data-summary");
  summary.append(el("span", null, label));
  const copy = el("button", "thread-copy-button");
  copy.type = "button";
  bindCopyAction(copy, {
    value,
    label:`Copy ${label}`,
    tooltip:`Copy ${label}`,
    copiedLabel:`Copied ${label}`,
    failedLabel:`Copy ${label} failed`,
    iconOnly:true,
    preventDefault:true,
    stopPropagation:true,
  });
  summary.append(copy);
  details.append(summary);
  const content = el("div", "thread-data-content");
  if (prose && typeof value === "string") content.append(el("p", "thread-data-prose", value));
  else content.append(dataTree(value));
  details.append(content);
  return details;
}

export function fact(label, value, { mono = false, long = false, wide = false } = {}) {
  const item = el("div", `thread-person-fact${long ? " long" : ""}${wide ? " wide" : ""}`);
  item.append(el("span", "thread-person-label", label), el("strong", mono ? "mono" : null, value ?? "—"));
  return item;
}

export function section(titleText, subtitle = null) {
  const wrap = el("section", "thread-person-section");
  const head = el("div", "thread-person-section-head");
  head.append(el("h3", null, titleText));
  if (subtitle) head.append(el("span", null, subtitle));
  wrap.append(head);
  return wrap;
}

export function imageButton(asset, alt, className = "thread-asset-preview", previewUrl = asset.url, threadId = null) {
  const button = el("button", `${className} thread-image-button`);
  button.type = "button";
  button.dataset.lightboxSrc = asset.url;
  button.dataset.lightboxAlt = alt;
  const image = el("img");
  image.src = previewUrl;
  if (previewUrl !== asset.url || asset.role === "portrait_thumbnail") {
    useThumbnailFallback(image, {
      threadId,
      thumbnailUrl:previewUrl,
      fallbackUrl:previewUrl === asset.url ? null : asset.url,
      context:"observatory",
    });
  }
  image.loading = "lazy";
  image.alt = alt;
  button.append(image);
  return button;
}

export function observatoryCopyAction({
  identity, threadId, memories, memoryError, livedNow, encounterStories,
  experienceConsolidation, experienceJournalEntries, semanticStates, lifeRelations, encounterError,
}) {
  const actions = el("div", "thread-observatory-actions");
  const button = el("button", "secondary thread-observatory-copy");
  button.type = "button";
  bindCopyAction(button, {
    value:() => threadObservatoryDebugSnapshot({
      identity, threadId, memories, memoryError, livedNow, encounterStories,
      experienceConsolidation, experienceJournalEntries, semanticStates, lifeRelations, encounterError,
    }),
    label:"Copy debug snapshot",
    tooltip:"Copy debug snapshot",
    copiedLabel:"Copied debug snapshot",
    failedLabel:"Copy debug snapshot failed",
    iconOnly:true,
  });
  actions.append(button);
  return actions;
}
