// /society — God's-View Society Observatory:
// 1. "Day in the City" Cohort Swimlane (works live from /api/world-events + /api/threads/population
//    AND offline from loaded society-overview / world:fast-forward JSON bundles)
// 2. N x N Directed Social Matrix (G4.1 / G4.2) with mirrored asymmetry highlight
// 3. Divergence & Craft Radar (G3.1 - G3.3)
import {
  normalizeSocietyBundle,
  pairAsymmetry,
  societyFromWorldOverview,
  sortLanes,
} from "./society-model.mjs";
import { closeEvidenceDrawer, openEvidenceDrawer } from "./evidence-drawer.js";

const SVG_NS = "http://www.w3.org/2000/svg";
const BUNDLE_STORAGE_KEY = "fibre-admin-loaded-society-bundle";

const $ = (selector) => document.querySelector(selector);
const el = (tag, className = null, text = null) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== null) node.textContent = String(text);
  return node;
};
const svgEl = (tag, attrs = {}) => {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
  return node;
};

function hideLegacyActivityPanels() {
  for (const selector of [".metrics", ".filters-panel", ".activity-view-panel", ".activity-pager", "#appearance-view"]) {
    const node = $(selector);
    if (node) node.hidden = true;
  }
}

export function saveLoadedSocietyBundle(raw) {
  try { sessionStorage.setItem(BUNDLE_STORAGE_KEY, JSON.stringify(raw)); } catch {}
}

function readStoredSocietyBundle() {
  try {
    const raw = sessionStorage.getItem(BUNDLE_STORAGE_KEY);
    return raw ? normalizeSocietyBundle(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

function shortTime(ms) {
  if (!Number.isFinite(ms)) return "—";
  return new Date(ms).toISOString().slice(11, 16) + " UTC";
}

function renderSwimlane(model, { sortBy }) {
  const wrap = el("section", "panel society-swimlane-panel");
  const lanes = sortLanes(model.lanes, sortBy);
  const head = el("div", "panel-head");
  const titleWrap = el("div");
  titleWrap.append(
    el("h2", null, `Day in the City · Cohort Swimlane (${lanes.length} Threads · ${model.encounters.length} multi-actor encounters)`),
    el("p", null, `${model.label}${model.truncated ? " · bounded 240-record sample" : ""} · Click any stay block, marker, or vertical encounter arc to inspect.`),
  );

  const legend = el("div", "swimlane-legend");
  for (const [cls, label] of [
    ["bucket-home", "Home"],
    ["bucket-quiet", "Quiet public"],
    ["bucket-moderate", "Moderate"],
    ["bucket-busy", "Busy / crowded"],
    ["bucket-public", "Verified public"],
    ["arc-warm", "Encounter arc"],
  ]) {
    const item = el("span", "swimlane-legend-item");
    item.append(el("span", `swimlane-swatch ${cls}`), el("span", null, label));
    legend.append(item);
  }
  head.append(titleWrap, legend);
  wrap.append(head);

  if (lanes.length === 0) {
    wrap.append(el("p", "cockpit-muted cockpit-pad", "No Threads or enacted stays in this window."));
    return wrap;
  }

  const labelW = 176;
  const chartW = 860;
  const rightPad = 24;
  const headerH = 32;
  const rowH = 44;
  const totalW = labelW + chartW + rightPad;
  const totalH = headerH + lanes.length * rowH + 16;
  const span = Math.max(1, model.toMs - model.fromMs);
  const xOf = (ms) => labelW + Math.max(0, Math.min(chartW, ((ms - model.fromMs) / span) * chartW));
  const laneY = new Map(lanes.map((lane, index) => [lane.threadId, headerH + index * rowH + rowH / 2]));
  const nameById = new Map(lanes.map((lane) => [lane.threadId, lane.name]));

  const scroll = el("div", "swimlane-scroll");
  const box = svgEl("svg", {
    viewBox: `0 0 ${totalW} ${totalH}`,
    width: totalW,
    height: totalH,
    class: "swimlane-svg",
    role: "img",
    "aria-label": "Cohort swimlane timeline of enacted places and encounters",
  });

  // Time grid lines (6 ticks across window)
  const ticks = 6;
  for (let i = 0; i <= ticks; i += 1) {
    const frac = i / ticks;
    const x = Math.round((labelW + frac * chartW) * 10) / 10;
    const ms = model.fromMs + frac * span;
    box.append(
      svgEl("line", { x1: x, x2: x, y1: headerH - 6, y2: totalH - 8, class: "swimlane-grid-line" }),
      (() => {
        const label = svgEl("text", { x, y: 18, class: "swimlane-time-label", "text-anchor": "middle" });
        label.textContent = new Date(ms).toISOString().slice(11, 16);
        return label;
      })(),
    );
  }

  // Thread lanes + venue blocks + punctual markers
  for (let i = 0; i < lanes.length; i += 1) {
    const lane = lanes[i];
    const yTop = headerH + i * rowH;
    const yMid = yTop + rowH / 2;

    if (i % 2 === 1) {
      box.append(svgEl("rect", { x: 0, y: yTop, width: totalW, height: rowH, class: "swimlane-row-alt" }));
    }
    box.append(svgEl("line", { x1: labelW, x2: labelW + chartW, y1: yMid, y2: yMid, class: "swimlane-rail" }));

    const labelLink = svgEl("a", { href: `/thread/${encodeURIComponent(lane.threadId)}`, class: "swimlane-lane-link" });
    const nameText = svgEl("text", { x: 12, y: yMid - 2, class: "swimlane-lane-name" });
    nameText.textContent = lane.name.length > 20 ? `${lane.name.slice(0, 19)}…` : lane.name;
    const subText = svgEl("text", { x: 12, y: yMid + 12, class: "swimlane-lane-sub" });
    subText.textContent = lane.sensoryPress !== null
      ? `sens ${lane.sensoryPress.toFixed(2)}${lane.orientation ? ` · ${lane.orientation}` : ""}`
      : `${lane.blocks.length} stays · ${lane.encounterCount} talks`;
    labelLink.append(nameText, subText);
    box.append(labelLink);

    for (const block of lane.blocks) {
      const x1 = xOf(block.startMs);
      const x2 = xOf(block.endMs);
      const w = Math.max(6, x2 - x1);
      const rect = svgEl("rect", {
        x: Math.round(x1 * 10) / 10,
        y: yMid - 12,
        width: Math.round(w * 10) / 10,
        height: 24,
        rx: 5,
        class: `swimlane-block bucket-${block.bucket}`,
      });
      const tip = svgEl("title");
      tip.textContent = `${lane.name} @ ${block.placeName} (${shortTime(block.startMs)} – ${shortTime(block.endMs)})`;
      rect.append(tip);
      rect.addEventListener("click", () => {
        const sections = [
          {
            heading: "Enacted stay",
            rows: [
              ["Thread", lane.name],
              ["Venue", block.placeName],
              ["Ambience bucket", block.bucket],
              ["From", shortTime(block.startMs)],
              ["To", shortTime(block.endMs)],
            ],
          },
        ];
        if (block.ambience) sections.push({ heading: "Recorded ambience", text: typeof block.ambience === "string" ? block.ambience : JSON.stringify(block.ambience) });
        if (block.bodyBefore) {
          sections.push({
            heading: "Pre-decision Body (1s before)",
            rows: Object.entries(block.bodyBefore).map(([k, v]) => [k, typeof v === "number" ? v.toFixed(2) : String(v)]),
          });
        }
        openEvidenceDrawer({
          eyebrow: "Cohort Swimlane · Verified Stay",
          title: `${lane.name} at ${block.placeName}`,
          sections,
          links: [
            { label: "Open Thread Dossier ->", href: `/thread/${encodeURIComponent(lane.threadId)}` },
            { label: "Inspect Life & Causes ->", href: `/life?thread=${encodeURIComponent(lane.threadId)}` },
          ],
          json: block,
        });
      });
      box.append(rect);

      if (w >= 54) {
        const label = svgEl("text", { x: x1 + 6, y: yMid + 3, class: "swimlane-block-label" });
        const maxChars = Math.max(4, Math.floor((w - 10) / 6.2));
        label.textContent = block.placeName.length > maxChars ? `${block.placeName.slice(0, maxChars - 1)}…` : block.placeName;
        box.append(label);
      }
    }

    for (const marker of lane.markers) {
      const mx = Math.round(xOf(marker.atMs) * 10) / 10;
      const isStressor = marker.kind === "stressor" || marker.copingAction !== null;
      const dot = svgEl("circle", {
        cx: mx,
        cy: yMid,
        r: isStressor ? 5 : 3.5,
        class: `swimlane-marker is-${isStressor ? "stressor" : marker.kind}`,
      });
      const tip = svgEl("title");
      tip.textContent = `${shortTime(marker.atMs)} · ${marker.label}${marker.copingAction ? ` -> ${marker.copingAction}` : ""}`;
      dot.append(tip);
      dot.addEventListener("click", () => {
        const rows = [
          ["Thread", lane.name],
          ["Time", shortTime(marker.atMs)],
          ["Kind", marker.kind],
          ["Place", marker.placeName || "—"],
        ];
        if (marker.copingAction) rows.push(["G5.2 coping action (12h)", marker.copingAction]);
        openEvidenceDrawer({
          eyebrow: isStressor ? "Stressor & G5.2 Coping" : "Recorded World Moment",
          title: marker.label,
          sections: [{ heading: "Moment details", rows }],
          links: [{ label: "Open Thread Dossier ->", href: `/thread/${encodeURIComponent(lane.threadId)}` }],
          json: marker.raw ?? marker,
        });
      });
      box.append(dot);
    }
  }

  // Vertical connecting arcs for multi-actor encounters
  for (const enc of model.encounters) {
    const ys = enc.participants.map((id) => laneY.get(id)).filter((y) => y !== undefined);
    if (ys.length < 2) continue;
    const x = Math.round(xOf(enc.atMs) * 10) / 10;
    const yMin = Math.min(...ys);
    const yMax = Math.max(...ys);
    const group = svgEl("g", { class: `swimlane-arc is-${enc.tone ?? "unscored"}` });
    const line = svgEl("line", { x1: x, x2: x, y1: yMin, y2: yMax, class: "swimlane-arc-line" });
    const tip = svgEl("title");
    const who = enc.participants.map((id) => nameById.get(id) ?? id).join(" <-> ");
    tip.textContent = `${shortTime(enc.atMs)} · ${who} @ ${enc.placeName}${enc.turns ? ` (${enc.turns} turns)` : ""}${enc.tone ? ` · ${enc.tone}` : " · tone unscored"}`;
    group.append(tip, line);
    for (const y of ys) {
      group.append(svgEl("circle", { cx: x, cy: y, r: 4, class: "swimlane-arc-node" }));
    }
    group.addEventListener("click", () => {
      const frictionText = enc.tone === null
        ? "Unscored (no live-turn friction judge run)"
        : enc.scoredTurns
          ? `${enc.tone} (${enc.frictionTurns ?? 0}/${enc.scoredTurns} scored turns)`
          : enc.tone;
      openEvidenceDrawer({
        eyebrow: `Encounter Arc · ${enc.tone ?? "unscored"}`,
        title: `${who}`,
        subtitle: `${shortTime(enc.atMs)} · ${enc.placeName}`,
        sections: [
          {
            heading: "Encounter evidence",
            rows: [
              ["Venue", enc.placeName],
              ["Participants", who],
              ["Turns", enc.turns ?? "—"],
              ["Friction / tone", frictionText],
            ],
          },
          { heading: "Summary", text: enc.summary },
        ],
        links: enc.participants.slice(0, 2).map((id) => ({
          label: `Open ${nameById.get(id) ?? id} ->`,
          href: `/thread/${encodeURIComponent(id)}`,
        })),
        json: enc.raw ?? enc,
      });
    });
    box.append(group);
  }

  // Interactive hover hairline
  const hairline = svgEl("line", { x1: labelW, x2: labelW, y1: headerH - 6, y2: totalH - 8, class: "swimlane-hairline" });
  const hoverLabel = svgEl("text", { x: labelW, y: 12, class: "swimlane-hover-time", "text-anchor": "middle" });
  box.append(hairline, hoverLabel);

  box.addEventListener("mousemove", (event) => {
    const rect = box.getBoundingClientRect();
    if (!rect.width) return;
    const svgX = ((event.clientX - rect.left) / rect.width) * totalW;
    if (svgX < labelW || svgX > labelW + chartW) {
      hairline.classList.remove("is-visible");
      hoverLabel.textContent = "";
      return;
    }
    const ms = model.fromMs + ((svgX - labelW) / chartW) * span;
    hairline.setAttribute("x1", svgX.toFixed(1));
    hairline.setAttribute("x2", svgX.toFixed(1));
    hairline.classList.add("is-visible");
    hoverLabel.setAttribute("x", svgX.toFixed(1));
    hoverLabel.textContent = shortTime(ms);
  });
  box.addEventListener("mouseleave", () => {
    hairline.classList.remove("is-visible");
    hoverLabel.textContent = "";
  });

  scroll.append(box);
  wrap.append(scroll);
  return wrap;
}

function renderSocialMatrixTab(model, { metric, onMetricChange }) {
  const wrap = el("section", "panel");
  const head = el("div", "panel-head");
  const titleWrap = el("div");
  titleWrap.append(
    el("h2", null, "Directed Social & Regard Matrix (G4.1 · G4.2)"),
    el("p", null, "Row = observer (A), Column = target (B). Hover any pair to highlight its mirror (B -> A) and expose asymmetry."),
  );
  head.append(titleWrap);

  if (!model.socialMatrix) {
    wrap.append(
      head,
      el("div", "cockpit-empty-card",
        "No directed social matrix data available in this view yet. Once World Kernel exposes /internal/society/overview (or when you click \"Load Society / Rehearsal JSON…\" above), the N×N warmth, trust, hurt, approach, and teaching matrix appears here."),
    );
    return wrap;
  }

  const metrics = [
    ["warmth", "Warmth"],
    ["trust", "Trust"],
    ["hurt", "Hurt"],
    ["approaches", "Approaches"],
    ["frictionPct", "Friction %"],
    ["teaching", "Teaching"],
  ];
  const switcher = el("div", "cockpit-filter-bar compact");
  for (const [key, label] of metrics) {
    const btn = el("button", metric === key ? "primary" : "secondary", label);
    btn.type = "button";
    btn.addEventListener("click", () => onMetricChange(key));
    switcher.append(btn);
  }
  head.append(switcher);
  wrap.append(head);

  const ids = model.lanes.map((l) => l.threadId);
  const names = new Map(model.lanes.map((l) => [l.threadId, l.name]));
  const asymBar = el("div", "matrix-asymmetry-bar", "Hover any cell (A -> B) to compare with (B -> A).");
  wrap.append(asymBar);

  const tableWrap = el("div", "table-wrap");
  const table = el("table", "social-matrix-table");
  const thead = el("thead");
  const hrow = el("tr");
  hrow.append(el("th", null, "Observer \\ Target"));
  for (const colId of ids) hrow.append(el("th", null, names.get(colId) ?? colId));
  thead.append(hrow);
  const tbody = el("tbody");

  const cellNodes = new Map();
  for (const rowId of ids) {
    const tr = el("tr");
    tr.append(el("th", null, names.get(rowId) ?? rowId));
    for (const colId of ids) {
      const td = el("td", rowId === colId ? "matrix-cell is-diag" : "matrix-cell");
      if (rowId === colId) {
        td.textContent = "—";
      } else {
        const val = model.socialMatrix.cells?.[rowId]?.[colId]?.[metric];
        if (typeof val === "number") {
          td.textContent = metric === "approaches" || metric === "teaching" ? String(val) : val.toFixed(2);
          if (val > 0.35) td.classList.add("is-high-pos");
          else if (val < -0.15 || (metric === "hurt" && val > 0.25)) td.classList.add("is-high-neg");
        } else {
          td.textContent = "·";
        }
        cellNodes.set(`${rowId}:${colId}`, td);
        td.addEventListener("mouseenter", () => {
          const mirror = cellNodes.get(`${colId}:${rowId}`);
          td.classList.add("is-hover");
          if (mirror) mirror.classList.add("is-mirror");
          const asym = pairAsymmetry(model.socialMatrix, rowId, colId, metric);
          asymBar.textContent = `${names.get(rowId)} -> ${names.get(colId)}: ${asym.forwardValue ?? "—"}  |  ${names.get(colId)} -> ${names.get(rowId)}: ${asym.reverseValue ?? "—"}${asym.ratio && Number.isFinite(asym.ratio) ? `  ·  Asymmetry ${asym.ratio}x` : ""}`;
        });
        td.addEventListener("mouseleave", () => {
          const mirror = cellNodes.get(`${colId}:${rowId}`);
          td.classList.remove("is-hover");
          if (mirror) mirror.classList.remove("is-mirror");
        });
        td.addEventListener("click", () => {
          const asym = pairAsymmetry(model.socialMatrix, rowId, colId, metric);
          openEvidenceDrawer({
            eyebrow: "Directed Social Pair (G4.1)",
            title: `${names.get(rowId)} <-> ${names.get(colId)}`,
            sections: [
              {
                heading: `Metric: ${metric}`,
                rows: [
                  [`${names.get(rowId)} -> ${names.get(colId)}`, asym.forwardValue ?? "—"],
                  [`${names.get(colId)} -> ${names.get(rowId)}`, asym.reverseValue ?? "—"],
                  ["Asymmetry ratio", asym.ratio === Infinity ? "One-sided" : asym.ratio ? `${asym.ratio}x` : "—"],
                ],
              },
            ],
            links: [
              { label: `Open ${names.get(rowId)} ->`, href: `/thread/${encodeURIComponent(rowId)}` },
              { label: `Open ${names.get(colId)} ->`, href: `/thread/${encodeURIComponent(colId)}` },
            ],
            json: asym,
          });
        });
      }
      tr.append(td);
    }
    tbody.append(tr);
  }
  table.append(thead, tbody);
  tableWrap.append(table);
  wrap.append(tableWrap);
  return wrap;
}

function renderDivergenceTab(model) {
  const wrap = el("section", "panel");
  const head = el("div", "panel-head");
  const titleWrap = el("div");
  titleWrap.append(
    el("h2", null, "Divergence, Wide Media & Craft Radar (G3.1 · G3.2 · G3.3)"),
    el("p", null, "Tracks monoculture escape (lens_share <= 0.30), real-place livelihood grounding, distinct bge-m3 clusters, and reflection churn (5–25%)."),
  );
  head.append(titleWrap);
  wrap.append(head);

  const hasMetrics = model.divergence || model.lanes.some((l) => l.lensShare !== null || l.livelihood !== null);
  if (!hasMetrics) {
    wrap.append(
      el("div", "cockpit-empty-card",
        "Cohort divergence metrics (livelihood clusters, Interest Jaccard, modern domains) appear live via GET /api/society/overview; heavy embedding metrics (lens_share, reflection churn) load from a local society-overview or world:fast-forward JSON bundle."),
    );
    return wrap;
  }

  if (model.divergence) {
    const strip = el("div", "pulse-kpis cockpit-pad");
    for (const [label, value] of [
      ["Cohort lens_share", model.divergence.lensShare !== undefined ? model.divergence.lensShare.toFixed(2) : "—"],
      ["Livelihood clusters", model.divergence.livelihoodClusters !== undefined ? `${model.divergence.livelihoodClusters} / ${model.lanes.length}` : "—"],
      ["Mean Interest Jaccard", model.divergence.interestJaccard !== undefined ? model.divergence.interestJaccard.toFixed(2) : "—"],
      ["Avg Modern Domains", model.divergence.modernDomainsAvg !== undefined ? model.divergence.modernDomainsAvg.toFixed(1) : "—"],
    ]) {
      const box = el("div", "pulse-kpi");
      box.append(el("span", null, label), el("strong", null, value));
      strip.append(box);
    }
    wrap.append(strip);
  }

  const tableWrap = el("div", "table-wrap");
  const table = el("table", "goal-table");
  const thead = el("thead");
  const hrow = el("tr");
  for (const col of ["Thread", "Named Ground", "Lens Share", "Declared Livelihood", "Visited (7d)", "Modern Domains", "Reflection Churn"]) {
    hrow.append(el("th", null, col));
  }
  thead.append(hrow);
  const tbody = el("tbody");
  for (const lane of model.lanes) {
    const tr = el("tr");
    tr.append(
      el("td", null, lane.name),
      el("td", null, lane.namedGround ?? "—"),
      el("td", "mono", lane.lensShare !== null ? lane.lensShare.toFixed(2) : "—"),
      el("td", null, lane.livelihood ?? "—"),
      el("td", null, lane.livelihoodVisited7d === null ? "—" : lane.livelihoodVisited7d ? "Yes" : "No"),
      el("td", null, lane.modernDomains.length ? lane.modernDomains.join(", ") : "—"),
      el("td", "mono", lane.reflectionChurn !== null ? `${Math.round(lane.reflectionChurn * 100)}%` : "—"),
    );
    tr.addEventListener("click", () => { location.assign(`/thread/${encodeURIComponent(lane.threadId)}`); });
    tbody.append(tr);
  }
  table.append(thead, tbody);
  tableWrap.append(table);
  wrap.append(tableWrap);
  return wrap;
}

export function renderSocietyPage() {
  const heading = $(".page-head");
  const crumb = $(".crumbs");
  if (!heading) return;
  closeEvidenceDrawer();
  document.title = "Fibre Admin · Society View";
  hideLegacyActivityPanels();
  if (crumb) crumb.lastElementChild.textContent = "Society View";
  for (const link of document.querySelectorAll(".nav-item")) {
    link.classList.toggle("active", link.getAttribute("href") === "/society");
  }

  const params = new URLSearchParams(location.search);
  let activeTab = ["swimlane", "social", "divergence"].includes(params.get("tab")) ? params.get("tab") : "swimlane";
  let hours = Number(params.get("hours")) || 24;
  let sortBy = "encounters";
  let matrixMetric = "warmth";
  let loadedBundle = readStoredSocietyBundle();
  let sourceMode = loadedBundle && params.get("source") === "bundle" ? "bundle" : "live";
  let liveModel = null;
  let errorMsg = null;

  heading.replaceChildren();
  const intro = el("div");
  intro.append(
    el("p", "eyebrow", "God's-View · Macro Society"),
    el("h1", null, "Society Observatory"),
    el("p", "lede", "See all living Threads moving through the city together, their asymmetric relationships, and whether distinct niches are forming."),
  );

  const actions = el("div", "page-actions");
  const windowSel = el("select");
  windowSel.setAttribute("aria-label", "Society window");
  for (const h of [24, 72, 168]) {
    const opt = el("option", null, h === 24 ? "24 hours" : `${h / 24} days`);
    opt.value = String(h);
    if (h === hours) opt.selected = true;
    windowSel.append(opt);
  }
  const loadLabel = el("label", "secondary file-button", "Load Society / Rehearsal JSON…");
  const loadInput = el("input");
  loadInput.type = "file";
  loadInput.accept = ".json,application/json";
  loadInput.hidden = true;
  loadLabel.append(loadInput);

  const liveBtn = el("button", "secondary", "Live Staging");
  liveBtn.type = "button";

  actions.append(windowSel, liveBtn, loadLabel);
  heading.append(intro, actions);

  const surface = el("section", "cockpit-surface");
  heading.after(surface);

  function currentModel() {
    return sourceMode === "bundle" && loadedBundle ? loadedBundle : liveModel;
  }

  function render() {
    surface.replaceChildren();
    liveBtn.className = sourceMode === "live" ? "primary" : "secondary";

    const model = currentModel();
    if (sourceMode === "bundle" && loadedBundle) {
      const banner = el("div", "rehearsal-mode-banner");
      banner.append(
        el("strong", null, loadedBundle.mode === "rehearsal" ? "REHEARSAL BUNDLE MODE (R)" : "LOADED BUNDLE MODE"),
        el("span", null, `${loadedBundle.label} · local browser JSON, zero staging DO reads`),
      );
      surface.append(banner);
    }

    if (errorMsg) surface.append(el("p", "cockpit-error", errorMsg));

    // Sub-tabs + sort control
    const bar = el("div", "society-toolbar");
    const tabs = el("div", "cockpit-filter-bar");
    for (const [key, label] of [
      ["swimlane", "Day in the City (Swimlane)"],
      ["social", "Social Matrix (G4)"],
      ["divergence", "Divergence & Craft (G3)"],
    ]) {
      const btn = el("button", activeTab === key ? "primary" : "secondary", label);
      btn.type = "button";
      btn.addEventListener("click", () => { activeTab = key; render(); });
      tabs.append(btn);
    }
    bar.append(tabs);

    if (activeTab === "swimlane") {
      const sortLabel = el("label", "society-sort");
      sortLabel.append(el("span", null, "Sort lanes"));
      const sel = el("select");
      for (const [k, label] of [["encounters", "Activity"], ["sensory", "Sensory sensitivity"], ["orientation", "Orientation"], ["name", "Name"]]) {
        const opt = el("option", null, label);
        opt.value = k;
        if (k === sortBy) opt.selected = true;
        sel.append(opt);
      }
      sel.addEventListener("change", () => { sortBy = sel.value; render(); });
      sortLabel.append(sel);
      bar.append(sortLabel);
    }
    surface.append(bar);

    if (!model) {
      surface.append(el("section", "panel cockpit-pad", "Loading bounded live World overview…"));
      return;
    }

    if (activeTab === "swimlane") surface.append(renderSwimlane(model, { sortBy }));
    else if (activeTab === "social") {
      surface.append(renderSocialMatrixTab(model, {
        metric: matrixMetric,
        onMetricChange: (next) => { matrixMetric = next; render(); },
      }));
    } else surface.append(renderDivergenceTab(model));
  }

  async function fetchLive() {
    errorMsg = null;
    liveModel = null;
    render();
    try {
      const overviewRes = await fetch(`/api/society/overview?hours=${encodeURIComponent(hours)}`, {
        headers: { Accept: "application/json" },
        cache: "no-store",
      });
      if (overviewRes.ok) {
        const overview = await overviewRes.json().catch(() => null);
        if (overview && Array.isArray(overview.lanes)) {
          liveModel = normalizeSocietyBundle({ ...overview, mode: "live" });
          render();
          return;
        }
      }
      const [popRes, evRes] = await Promise.all([
        fetch("/api/threads/population", { headers: { Accept: "application/json" }, cache: "no-store" }),
        fetch(`/api/world-events?hours=${encodeURIComponent(hours)}`, { headers: { Accept: "application/json" }, cache: "no-store" }),
      ]);
      const population = popRes.ok ? await popRes.json().catch(() => null) : null;
      const worldEvents = evRes.ok ? await evRes.json().catch(() => null) : null;
      if (!population && !worldEvents) throw new Error("Live World overview unavailable");
      liveModel = societyFromWorldOverview({ worldEvents, population, hours });
    } catch (error) {
      errorMsg = `Live staging fetch failed: ${error.message}. Load a local society/rehearsal JSON bundle to inspect offline.`;
      liveModel = societyFromWorldOverview({ hours });
    }
    render();
  }

  windowSel.addEventListener("change", () => {
    hours = Number(windowSel.value) || 24;
    sourceMode = "live";
    void fetchLive();
  });

  liveBtn.addEventListener("click", () => {
    sourceMode = "live";
    if (!liveModel) void fetchLive();
    else render();
  });

  loadInput.addEventListener("change", async () => {
    const [file] = loadInput.files ?? [];
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text());
      loadedBundle = normalizeSocietyBundle(parsed);
      saveLoadedSocietyBundle(parsed);
      sourceMode = "bundle";
      if (loadedBundle.lanes.some((l) => l.sensoryPress !== null)) sortBy = "sensory";
      errorMsg = null;
      render();
    } catch (error) {
      errorMsg = `Could not open ${file.name}: ${error.message}`;
      render();
    }
    loadInput.value = "";
  });

  if (sourceMode === "bundle" && loadedBundle) render();
  else void fetchLive();
}
