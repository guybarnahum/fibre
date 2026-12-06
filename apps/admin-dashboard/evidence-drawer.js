// Persistent right-side Evidence Drawer: inspect any Goal leaf, Swimlane stay,
// Encounter arc, or Social Matrix pair without leaving the macro view.
import { bindCopyAction } from "./copy-action.js";

function el(tag, className = null, text = null) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== null) node.textContent = String(text);
  return node;
}

let initialized = false;
let currentJson = null;

function ensureDrawer() {
  const drawer = document.querySelector("#evidence-drawer");
  if (!drawer) return null;
  if (!initialized) {
    initialized = true;
    const closeBtn = drawer.querySelector("#evidence-drawer-close");
    if (closeBtn) closeBtn.addEventListener("click", closeEvidenceDrawer);
    const copyBtn = drawer.querySelector("#evidence-drawer-copy");
    if (copyBtn) {
      bindCopyAction(copyBtn, {
        value: () => (currentJson === null ? "" : JSON.stringify(currentJson, null, 2)),
        label: "Copy evidence JSON",
        tooltip: "Copy inspected record as JSON",
        copiedLabel: "Evidence copied",
        failedLabel: "Copy failed",
        iconOnly: true,
      });
    }
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && !drawer.hidden) closeEvidenceDrawer();
    });
  }
  return drawer;
}

export function closeEvidenceDrawer() {
  const drawer = document.querySelector("#evidence-drawer");
  if (!drawer) return;
  drawer.hidden = true;
  document.body.classList.remove("has-evidence-drawer");
}

export function openEvidenceDrawer({ eyebrow = "Evidence", title = "Details", subtitle = null, sections = [], links = [], json = null } = {}) {
  const drawer = ensureDrawer();
  if (!drawer) return;
  currentJson = json;
  const copyBtn = drawer.querySelector("#evidence-drawer-copy");
  if (copyBtn) copyBtn.disabled = json === null;

  const eyebrowNode = drawer.querySelector("#evidence-drawer-eyebrow");
  const titleNode = drawer.querySelector("#evidence-drawer-title");
  const body = drawer.querySelector("#evidence-drawer-body");
  if (eyebrowNode) eyebrowNode.textContent = eyebrow;
  if (titleNode) titleNode.textContent = title;
  if (!body) return;

  body.replaceChildren();
  if (subtitle) body.append(el("p", "drawer-subtitle", subtitle));

  for (const section of sections) {
    const block = el("section", "drawer-section");
    if (section.heading) block.append(el("h3", null, section.heading));
    if (section.text) block.append(el("p", "drawer-copy", section.text));
    if (Array.isArray(section.rows) && section.rows.length) {
      const dl = el("div", "drawer-kv");
      for (const [label, value] of section.rows) {
        const row = el("div", "drawer-kv-row");
        row.append(el("span", null, label), el("strong", null, value ?? "—"));
        dl.append(row);
      }
      block.append(dl);
    }
    if (Array.isArray(section.items) && section.items.length) {
      const ul = el("ul", "drawer-list");
      for (const item of section.items) ul.append(el("li", null, item));
      block.append(ul);
    }
    if (section.node) block.append(section.node);
    body.append(block);
  }

  if (links.length) {
    const nav = el("div", "drawer-links");
    for (const item of links) {
      const a = el("a", "button-link secondary", item.label);
      a.href = item.href;
      if (item.external) {
        a.target = "_blank";
        a.rel = "noopener noreferrer";
      }
      nav.append(a);
    }
    body.append(nav);
  }

  drawer.hidden = false;
  document.body.classList.add("has-evidence-drawer");
}
