// Pure SVG bipolar score bar (-1.00 .. 0.00 .. +1.00) and honest evidence pills.
// Zero inline CSS (strict Admin CSP compatible).
import { bipolarBarGeometry, formatScore } from "./goal-scorecard-model.mjs";

const SVG_NS = "http://www.w3.org/2000/svg";
let patternCounter = 0;

function svgEl(tag, attrs = {}) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
  return node;
}

export function renderBipolarBar(score, { width = 128, height = 14, rehearsal = false } = {}) {
  const geom = bipolarBarGeometry(score, { width, height });
  const box = svgEl("svg", {
    viewBox: `0 0 ${geom.width} ${geom.height}`,
    width: geom.width,
    height: geom.height,
    class: `score-bar-svg is-${geom.tone}${rehearsal ? " is-rehearsal" : ""}`,
    role: "img",
    "aria-label": `Score ${formatScore(score)} on -1.00 to +1.00 scale${rehearsal ? " (rehearsal capped at 50%)" : ""}`,
  });

  if (rehearsal && geom.tone === "pos") {
    const id = `r-hatch-${++patternCounter}`;
    const defs = svgEl("defs");
    const pattern = svgEl("pattern", { id, width: 6, height: 6, patternUnits: "userSpaceOnUse", patternTransform: "rotate(45)" });
    pattern.append(
      svgEl("rect", { width: 6, height: 6, class: "score-bar-hatch-bg" }),
      svgEl("line", { x1: 0, y1: 0, x2: 0, y2: 6, class: "score-bar-hatch-line" }),
    );
    defs.append(pattern);
    box.append(defs);
    box.append(svgEl("rect", { x: 0, y: 2, width: geom.width, height: geom.height - 4, rx: 3, class: "score-bar-track" }));
    box.append(svgEl("rect", { x: geom.barX, y: 2, width: Math.max(2, geom.barWidth), height: geom.height - 4, rx: 2, fill: `url(#${id})`, class: "score-bar-fill-rehearsal" }));
  } else {
    box.append(svgEl("rect", { x: 0, y: 2, width: geom.width, height: geom.height - 4, rx: 3, class: "score-bar-track" }));
    if (geom.tone === "zero") {
      box.append(svgEl("circle", { cx: geom.mid, cy: geom.height / 2, r: 3, class: "score-bar-zero-dot" }));
    } else {
      box.append(svgEl("rect", { x: geom.barX, y: 2, width: Math.max(2, geom.barWidth), height: geom.height - 4, rx: 2, class: `score-bar-fill is-${geom.tone}` }));
    }
  }
  box.append(svgEl("line", { x1: geom.mid, x2: geom.mid, y1: 0, y2: geom.height, class: "score-bar-midline" }));
  return box;
}

export function evidencePill(kind, { rehearsal = false } = {}) {
  const wrap = document.createElement("span");
  wrap.className = "evidence-pills";
  const pill = document.createElement("span");
  pill.className = `evidence-pill is-${kind}`;
  pill.textContent = kind === "structural" ? "structural" : kind === "behavioral" ? "behavioral" : "untested";
  wrap.append(pill);
  if (rehearsal) {
    const r = document.createElement("span");
    r.className = "evidence-pill is-rehearsal";
    r.textContent = "(R) 50% cap";
    r.title = "Rehearsal evidence only: positive score capped at 50% until confirmed on staging within 14 days.";
    wrap.append(r);
  }
  return wrap;
}
