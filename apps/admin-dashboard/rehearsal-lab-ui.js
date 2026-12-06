// /lab/rehearsals — Offline Rehearsal A/B & Gene-to-Behavior Workbench (G5.1 · G5.3).
// Reads local world:fast-forward A/B JSON in the browser (zero staging DO reads).
import {
  REHEARSAL_METRICS,
  normalizeRehearsalReport,
} from "./rehearsal-lab-model.mjs";
import { saveLoadedSocietyBundle } from "./society-ui.js";
import { closeEvidenceDrawer, openEvidenceDrawer } from "./evidence-drawer.js";

const SVG_NS = "http://www.w3.org/2000/svg";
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

function renderDumbbellChart(report, metricKey) {
  const metric = REHEARSAL_METRICS.find((m) => m.key === metricKey) ?? REHEARSAL_METRICS[0];
  const values = report.threads.flatMap((t) => [t.control[metric.key], t.treatment[metric.key]]).filter((v) => typeof v === "number");
  const maxVal = Math.max(metric.guardrailMax ?? 0, ...values, 10);
  const labelW = 165, chartW = 460, rightW = 90, rowH = 34, topPad = 24;
  const totalW = labelW + chartW + rightW;
  const totalH = topPad + report.threads.length * rowH + 16;
  const xOf = (val) => labelW + (Math.max(0, val) / maxVal) * chartW;

  const box = svgEl("svg", {
    viewBox: `0 0 ${totalW} ${totalH}`,
    width: totalW,
    height: totalH,
    class: "rehearsal-svg",
    role: "img",
    "aria-label": `Control vs treatment dumbbell chart for ${metric.label}`,
  });

  // Grid & guardrail line
  for (const frac of [0, 0.25, 0.5, 0.75, 1]) {
    const x = labelW + frac * chartW;
    box.append(svgEl("line", { x1: x, x2: x, y1: topPad - 6, y2: totalH - 8, class: "swimlane-grid-line" }));
    const lbl = svgEl("text", { x, y: 14, class: "swimlane-time-label", "text-anchor": "middle" });
    lbl.textContent = String(Math.round(frac * maxVal));
    box.append(lbl);
  }
  if (metric.guardrailMax) {
    const gx = xOf(metric.guardrailMax);
    box.append(svgEl("line", { x1: gx, x2: gx, y1: topPad - 6, y2: totalH - 8, class: "scatter-falsify-line" }));
  }

  for (let i = 0; i < report.threads.length; i += 1) {
    const t = report.threads[i];
    const y = topPad + i * rowH + rowH / 2;
    const c = t.control[metric.key];
    const tr = t.treatment[metric.key];
    const d = t.delta[metric.key];

    const name = svgEl("text", { x: 8, y: y + 4, class: "swimlane-lane-name" });
    name.textContent = `${t.name}${t.crowdSensitive ? " *" : ""}`;
    box.append(name);

    if (typeof c === "number" && typeof tr === "number") {
      const cx = xOf(c), tx = xOf(tr);
      const tone = metric.lowerPreferredForSensitive
        ? (t.crowdSensitive ? (d <= -5 ? "pos" : d > -2 ? "neg" : "neutral") : (Math.abs(d) <= 2 ? "pos" : "neutral"))
        : "neutral";
      box.append(
        svgEl("line", { x1: cx, x2: tx, y1: y, y2: y, class: `dumbbell-line is-${tone}` }),
        svgEl("circle", { cx, cy: y, r: 4.5, class: "dumbbell-control" }),
        svgEl("circle", { cx: tx, cy: y, r: 5, class: `dumbbell-treatment is-${tone}` }),
      );
      const deltaTxt = svgEl("text", { x: labelW + chartW + 10, y: y + 4, class: `dumbbell-delta is-${tone}` });
      deltaTxt.textContent = `${d > 0 ? "+" : ""}${d.toFixed(1)} ${metric.unit}`;
      box.append(deltaTxt);
    }
  }
  return box;
}

function renderScatterPlot(report) {
  const points = report.threads.filter((t) => t.sensoryPress !== null && t.delta.busyPublicPct !== null);
  const w = 440, h = 280, padL = 52, padR = 24, padT = 24, padB = 42;
  const plotW = w - padL - padR, plotH = h - padT - padB;
  const maxX = Math.max(1, ...points.map((p) => p.sensoryPress));
  const ys = points.map((p) => p.delta.busyPublicPct);
  const minY = Math.min(-15, ...ys, -6);
  const maxY = Math.max(6, ...ys, 4);
  const xOf = (val) => padL + (val / maxX) * plotW;
  const yOf = (val) => padT + ((maxY - val) / Math.max(1, maxY - minY)) * plotH;

  const box = svgEl("svg", {
    viewBox: `0 0 ${w} ${h}`,
    width: w,
    height: h,
    class: "rehearsal-svg",
    role: "img",
    "aria-label": "Gene-to-behavior scatter plot of sensory press vs busy-public shift",
  });

  // Shaded target zone (shift <= -5 pp) and zero line
  const yZero = yOf(0);
  const yTarget = yOf(-5);
  box.append(
    svgEl("rect", { x: padL, y: yTarget, width: plotW, height: Math.max(0, padT + plotH - yTarget), class: "scatter-target-zone" }),
    svgEl("line", { x1: padL, x2: padL + plotW, y1: yZero, y2: yZero, class: "scatter-zero-line" }),
    svgEl("line", { x1: padL, x2: padL, y1: padT, y2: padT + plotH, class: "swimlane-grid-line" }),
    svgEl("line", { x1: padL, x2: padL + plotW, y1: padT + plotH, y2: padT + plotH, class: "swimlane-grid-line" }),
  );

  for (const val of [minY, -5, 0, maxY]) {
    const y = yOf(val);
    const lbl = svgEl("text", { x: padL - 8, y: y + 3, class: "swimlane-time-label", "text-anchor": "end" });
    lbl.textContent = `${val > 0 ? "+" : ""}${Math.round(val)}`;
    box.append(lbl);
  }

  const xAxisLbl = svgEl("text", { x: padL + plotW / 2, y: h - 10, class: "swimlane-time-label", "text-anchor": "middle" });
  xAxisLbl.textContent = "Core-computed reference-room sensory press (higher = more sensitive)";
  box.append(xAxisLbl);

  for (const p of points) {
    const cx = xOf(p.sensoryPress);
    const cy = yOf(p.delta.busyPublicPct);
    const dot = svgEl("circle", { cx, cy, r: 5.5, class: `scatter-dot ${p.crowdSensitive ? "is-sensitive" : "is-other"}` });
    const tip = svgEl("title");
    tip.textContent = `${p.name}: press ${p.sensoryPress.toFixed(2)}, busy shift ${p.delta.busyPublicPct > 0 ? "+" : ""}${p.delta.busyPublicPct.toFixed(1)} pp`;
    dot.append(tip);
    dot.addEventListener("click", () => {
      openEvidenceDrawer({
        eyebrow: "Rehearsal Thread Result (G5.1)",
        title: p.name,
        sections: [
          {
            heading: "Trait & Shift",
            rows: [
              ["Crowd-sensitive group", p.crowdSensitive ? "Yes" : "No"],
              ["Ambient-company", p.ambientCompany ? "Yes" : "No"],
              ["Reference-room press", p.sensoryPress],
              ["Busy-public shift", `${p.delta.busyPublicPct > 0 ? "+" : ""}${p.delta.busyPublicPct} pp`],
              ["Home share (treatment)", p.treatment.homePct !== undefined ? `${p.treatment.homePct}%` : "—"],
            ],
          },
        ],
        json: p,
      });
    });
    const txt = svgEl("text", { x: cx + 8, y: cy + 3, class: "scatter-label" });
    txt.textContent = p.name;
    box.append(dot, txt);
  }
  return box;
}

function renderChainAuditPanel(report) {
  const ca = report.chainAudit;
  const panel = el("section", "panel");
  const head = el("div", "panel-head");
  const title = el("div");
  title.append(
    el("h2", null, "Runtime Chain Weak-Link Audit"),
    el("p", null, ca
      ? `${ca.liveTurns} live turns · avg ${ca.avgBodyLines.toFixed(1)} Body lines/turn · ${ca.glances} glances (measured on what the model saw via stand-ins).`
      : "No captured model calls were attached to this rehearsal bundle. Re-export with world:cockpit-export on a run containing events.jsonl captures."),
  );
  const badges = el("div", "evidence-pills");
  if (ca) {
    badges.append(
      el("span", `evidence-pill ${ca.redCount > 0 ? "is-chain-red" : "is-behavioral"}`, `${ca.redCount} RED`),
      el("span", `evidence-pill ${ca.yellowCount > 0 ? "is-rehearsal" : "is-structural"}`, `${ca.yellowCount} YELLOW`),
    );
    if (report.chainAuditDelta) {
      const d = report.chainAuditDelta.redDelta;
      const sign = d > 0 ? "+" : "";
      const tone = d < 0 ? "is-behavioral" : d > 0 ? "is-chain-red" : "is-structural";
      badges.append(el("span", `evidence-pill ${tone}`, `vs control: ${sign}${d} RED`));
    }
  }
  head.append(title, badges);
  panel.append(head);

  if (!ca) return panel;

  const body = el("div", "cockpit-panel-body");

  if (ca.findings.length === 0) {
    body.append(el("p", "cockpit-muted", "No weak-link alerts fired across stimulus novelty, Body range, interoception, prompt signal-to-noise, decision collapse, or Felt -> Action lift."));
  } else {
    const list = el("div", "chain-audit-findings");
    for (const f of ca.findings) {
      const row = el("button", `chain-finding-row ${f.severity === "RED" ? "is-red" : "is-yellow"}`);
      row.type = "button";
      const tag = el("span", `chain-sev-badge ${f.severity === "RED" ? "is-red" : "is-yellow"}`, f.severity);
      const meta = el("div", "chain-finding-copy");
      meta.append(
        el("strong", null, `${f.link} · ${f.classification}`),
        el("span", null, f.message),
      );
      row.append(tag, meta);
      row.addEventListener("click", () => {
        openEvidenceDrawer({
          eyebrow: `Runtime Chain Audit (${f.severity})`,
          title: `${f.link} · ${f.classification}`,
          sections: [
            {
              heading: "Weak-Link Finding",
              rows: [
                ["Severity", f.severity],
                ["Classification", f.classification],
                ["Chain link", f.link],
                ["Observation", f.message],
              ],
            },
          ],
          json: f,
        });
      });
      list.append(row);
    }
    body.append(list);
  }

  if (ca.topHexJobs.length > 0) {
    body.append(el("p", "cockpit-error", `Opaque hex IDs >= 10% on what the model saw: ${ca.topHexJobs.map((j) => `${j.job} (${j.opaqueIdPct}%, n=${j.calls})`).join(" · ")}`));
  }

  if (ca.coupling.length > 0) {
    const wrap = el("div", "chain-coupling-wrap");
    wrap.append(el("h3", "chain-subhead", "Felt -> Quiet / Silent Coupling"));
    const table = el("table", "chain-coupling-table");
    const thead = el("thead");
    const hr = el("tr");
    for (const h of ["Felt Body Line", "Quiet when felt", "Quiet when absent", "Lift"]) hr.append(el("th", null, h));
    thead.append(hr);
    const tbody = el("tbody");
    for (const c of ca.coupling) {
      const tr = el("tr");
      const liftClass = c.liftPp <= 0 ? "is-neg" : c.liftPp >= 10 ? "is-pos" : "is-zero";
      tr.append(
        el("td", "chain-coupling-line", c.line),
        el("td", null, `${c.quietWithPct}% (n=${c.presentN})`),
        el("td", null, `${c.quietWithoutPct}% (n=${c.absentN})`),
        el("td", `score-value ${liftClass}`, `${c.liftPp > 0 ? "+" : ""}${c.liftPp} pp`),
      );
      tbody.append(tr);
    }
    table.append(thead, tbody);
    wrap.append(table);
    body.append(wrap);
  }

  panel.append(body);
  return panel;
}

export function renderRehearsalLabPage() {
  const heading = $(".page-head");
  const crumb = $(".crumbs");
  if (!heading) return;
  closeEvidenceDrawer();
  document.title = "Fibre Admin · Rehearsal Lab";
  hideLegacyActivityPanels();
  if (crumb) crumb.lastElementChild.textContent = "Rehearsal Lab";
  for (const link of document.querySelectorAll(".nav-item")) {
    link.classList.toggle("active", link.getAttribute("href") === "/lab/rehearsals");
  }

  let report = null;
  let activeMetric = "busyPublicPct";
  let errorMsg = null;

  heading.replaceChildren();
  const intro = el("div");
  intro.append(
    el("p", "eyebrow", "Lab · World Rehearsal A/B"),
    el("h1", null, "Rehearsal A/B & Gene Workbench"),
    el("p", "lede", "Inspect local world:fast-forward A/B runs, Spearman gene-to-behavior correlation (rho), and G5.1 guardrails—with zero staging DO reads."),
  );

  const actions = el("div", "page-actions");
  const openLabel = el("label", "primary file-button", "Open Rehearsal A/B JSON…");
  const openInput = el("input");
  openInput.type = "file";
  openInput.accept = ".json,application/json";
  openInput.hidden = true;
  openLabel.append(openInput);
  actions.append(openLabel);
  heading.append(intro, actions);

  const surface = el("section", "cockpit-surface");
  heading.after(surface);

  function render() {
    surface.replaceChildren();
    if (errorMsg) surface.append(el("p", "cockpit-error", errorMsg));

    if (!report) {
      const empty = el("section", "panel cockpit-empty-card");
      empty.append(
        el("h3", null, "Load a world:fast-forward A/B summary JSON"),
        el("p", null, "Files stay strictly in this browser. Expects { id, threads: [{ name, sensoryDirection, sensoryPress, control: { busyPublicPct, homePct, hoursAmongPeople }, treatment: { ... } }], guardrails }."),
      );
      surface.append(empty);
      return;
    }

    const banner = el("div", "rehearsal-mode-banner");
    banner.append(
      el("strong", null, `REHEARSAL VERDICT: ${report.verdict.toUpperCase()} (R)`),
      el("span", null, `${report.title} · switch: ${report.treatmentSwitch}${report.days ? ` · ${report.days}d` : ""}${report.costUsd ? ` · $${report.costUsd}` : ""} · Rehearsal gains are capped at 50% until confirmed on staging.`),
    );
    if (report.societyBundle) {
      const jump = el("button", "secondary", "Inspect in Society Swimlane ->");
      jump.type = "button";
      jump.addEventListener("click", () => {
        saveLoadedSocietyBundle({ ...report.societyBundle, rehearsal: true, runId: report.id });
        location.assign("/society?source=bundle");
      });
      banner.append(jump);
    }
    surface.append(banner);

    // Top summary stats
    const stats = el("div", "pulse-kpis");
    const kpiRows = [
      ["Crowd-Sensitive Shift", report.sensitiveMeanShift !== null ? `${report.sensitiveMeanShift > 0 ? "+" : ""}${report.sensitiveMeanShift} pp (bar <= -5)` : "—"],
      ["Other Threads Shift", report.otherMeanShift !== null ? `${report.otherMeanShift > 0 ? "+" : ""}${report.otherMeanShift} pp (bar |x| <= 2)` : "—"],
      ["Spearman rho", report.rho !== null ? `${report.rho.toFixed(2)} (bar <= -0.50)` : "—"],
      ["Max Home Share", `${report.guardrails.maxHomePct}% (${report.guardrails.homeOk ? "OK <= 70%" : "BREACH"})`],
      ["Clock Leaks / Loops", `${report.guardrails.clockLeaks} / ${report.guardrails.collisionLoops}`],
    ];
    if (report.chainAudit) {
      const ca = report.chainAudit;
      const deltaStr = report.chainAuditDelta
        ? ` (${report.chainAuditDelta.redDelta > 0 ? "+" : ""}${report.chainAuditDelta.redDelta} vs ctrl)`
        : "";
      kpiRows.push(["Runtime Chain Audit", `${ca.redCount} RED · ${ca.yellowCount} YEL${deltaStr}`]);
    }
    for (const [label, value] of kpiRows) {
      const card = el("div", "pulse-kpi");
      card.append(el("span", null, label), el("strong", null, value));
      stats.append(card);
    }
    surface.append(stats);

    const split = el("section", "cockpit-split");

    // Dumbbell chart panel
    const dumbPanel = el("section", "panel");
    const dumbHead = el("div", "panel-head");
    const dumbTitle = el("div");
    dumbTitle.append(el("h2", null, "Control vs. Treatment Shift (* crowd-sensitive)"), el("p", null, "Hollow circle = Control · Filled circle = Treatment."));
    const switcher = el("div", "cockpit-filter-bar compact");
    for (const m of REHEARSAL_METRICS) {
      const btn = el("button", activeMetric === m.key ? "primary" : "secondary", m.label.split(" ")[0]);
      btn.type = "button";
      btn.addEventListener("click", () => { activeMetric = m.key; render(); });
      switcher.append(btn);
    }
    dumbHead.append(dumbTitle, switcher);
    const dumbBody = el("div", "cockpit-panel-body swimlane-scroll");
    dumbBody.append(renderDumbbellChart(report, activeMetric));
    dumbPanel.append(dumbHead, dumbBody);

    // Scatter plot panel
    const scatPanel = el("section", "panel");
    const scatHead = el("div", "panel-head");
    const scatTitle = el("div");
    scatTitle.append(el("h2", null, "Gene -> Body -> Behavior (G5.1 Scatter)"), el("p", null, "Shaded band marks >= 5 pp busy-public drop. Click any Thread dot to inspect."));
    scatHead.append(scatTitle);
    const scatBody = el("div", "cockpit-panel-body");
    scatBody.append(renderScatterPlot(report));
    scatPanel.append(scatHead, scatBody);

    split.append(dumbPanel, scatPanel);
    surface.append(split);
    surface.append(renderChainAuditPanel(report));
  }

  openInput.addEventListener("change", async () => {
    const [file] = openInput.files ?? [];
    if (!file) return;
    try {
      report = normalizeRehearsalReport(JSON.parse(await file.text()));
      errorMsg = null;
      render();
    } catch (error) {
      errorMsg = `Could not open ${file.name}: ${error.message}`;
      render();
    }
    openInput.value = "";
  });

  render();
}
