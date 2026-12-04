// Compact, human-friendly reference chip renderer for Fibre Admin Dashboard.
// Replaces walls of 68-character opaque hashes with named, clickable pills
// (preserving full IDs on hover tooltips; strict Admin CSP safe).
import { describeRef } from "./ref-display.mjs";

function el(tag, className = null, text = null) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== null) node.textContent = String(text);
  return node;
}

export function renderRefChip(ref, catalog = null, { currentThreadId = null, onSelectMoment = null } = {}) {
  const info = describeRef(ref, catalog, { currentThreadId });
  const canJumpInPage = Boolean(onSelectMoment && info.momentKind && info.momentId);
  const tag = canJumpInPage ? "button" : info.href ? "a" : "span";
  const chip = el(tag, `ref-chip ref-kind-${info.kind}${info.resolved ? " is-resolved" : ""}`);
  if (tag === "button") {
    chip.type = "button";
    chip.addEventListener("click", () => onSelectMoment(info.momentKind, info.momentId, info));
  } else if (tag === "a") {
    chip.href = info.href;
  }
  chip.title = info.detail || info.ref;
  chip.append(el("span", "ref-chip-kind", info.kindLabel), el("span", "ref-chip-label", info.label));
  if (!info.resolved && !info.label.includes(info.short)) {
    chip.append(el("span", "ref-chip-short mono", info.short));
  }
  return chip;
}

export function renderRefGroup(label, refs, catalog = null, {
  currentThreadId = null,
  onSelectMoment = null,
  emptyText = "none",
  maxVisible = 8,
} = {}) {
  const list = [...new Set((Array.isArray(refs) ? refs : []).filter((r) => typeof r === "string" && r.trim() !== ""))];
  const wrap = el("div", "ref-group");
  const title = el("span", "ref-group-label", `${label}${list.length ? ` (${list.length})` : ""}`);
  wrap.append(title);

  if (list.length === 0) {
    wrap.append(el("span", "ref-group-empty", emptyText));
    return wrap;
  }

  const chips = el("div", "ref-chips");
  const visible = list.slice(0, maxVisible);
  for (const ref of visible) {
    chips.append(renderRefChip(ref, catalog, { currentThreadId, onSelectMoment }));
  }
  if (list.length > maxVisible) {
    const rest = list.slice(maxVisible);
    const more = el("button", "ref-chip ref-chip-more", `+${rest.length} more`);
    more.type = "button";
    more.addEventListener("click", () => {
      more.remove();
      for (const ref of rest) {
        chips.append(renderRefChip(ref, catalog, { currentThreadId, onSelectMoment }));
      }
    });
    chips.append(more);
  }
  wrap.append(chips);
  return wrap;
}
