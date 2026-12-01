// /goals — Interactive Goal Tree & Acceptance Scorecard (-1.00 .. 0.00 .. +1.00).
// Renders the canonical baseline or any locally loaded npm run goal:score JSON
// (zero staging DO reads; optional side-by-side comparison vs a (R) rehearsal run).
import {
  BASELINE_GOAL_SCORECARD,
  compareScorecards,
  formatScore,
  normalizeGoalScorecard,
} from "./goal-scorecard-model.mjs";
import { closeEvidenceDrawer, openEvidenceDrawer } from "./evidence-drawer.js";
import { evidencePill, renderBipolarBar } from "./score-bar.js";

const STORAGE_KEY = "fibre-admin-loaded-goal-scorecard";

const $ = (selector) => document.querySelector(selector);
const el = (tag, className = null, text = null) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== null) node.textContent = String(text);
  return node;
};

export function loadStoredGoalScorecard() {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (raw) return normalizeGoalScorecard(JSON.parse(raw));
  } catch {}
  return normalizeGoalScorecard(BASELINE_GOAL_SCORECARD);
}

export function saveStoredGoalScorecard(raw) {
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(raw));
  } catch {}
}

function hideLegacyActivityPanels() {
  for (const selector of [".metrics", ".filters-panel", ".activity-view-panel", ".activity-pager", "#appearance-view"]) {
    const node = $(selector);
    if (node) node.hidden = true;
  }
}

function setActiveNav(href) {
  for (const link of document.querySelectorAll(".nav-item")) {
    link.classList.toggle("active", link.getAttribute("href") === href);
  }
}

export function openGoalLeafDrawer(leaf, deltaInfo = null) {
  const rows = [
    ["Score (-1..+1)", `${formatScore(leaf.score)}${leaf.rehearsal ? " (R · 50% capped)" : ""}`],
    ["Evidence class", leaf.evidenceKind],
    ["Active push", leaf.activePush ? "Yes (Nov 26 – Dec 5)" : "Untouched in current push"],
  ];
  if (deltaInfo) {
    rows.push(["Comparison delta", `${formatScore(deltaInfo.before)} -> ${formatScore(deltaInfo.after)} (${formatScore(deltaInfo.delta)})`]);
  }
  const sections = [
    { heading: "Summary", rows },
    { heading: "Observed behaviors that prove it", text: leaf.observed || "—" },
    { heading: "Standardized formula", text: leaf.formula || "—" },
  ];
  if (leaf.validationCheck) sections.push({ heading: "Executable validation check", text: leaf.validationCheck });
  if (leaf.falsificationTrigger) sections.push({ heading: "Falsification trigger (stop / pivot)", text: leaf.falsificationTrigger });
  if (leaf.gap) sections.push({ heading: "Concrete gap to +1.00", text: leaf.gap });
  if (Array.isArray(leaf.subChecks) && leaf.subChecks.length) {
    sections.push({
      heading: "Computed sub-checks",
      items: leaf.subChecks.map((sc) => `${sc.label ?? sc.id}: ${formatScore(sc.score)} (${sc.kind ?? "behavioral"}${sc.detail ? ` — ${sc.detail}` : ""})`),
    });
  }
  const links = leaf.deepLink && leaf.deepLink !== "/goals"
    ? [{ label: "Inspect underlying view ->", href: leaf.deepLink }]
    : [];
  openEvidenceDrawer({
    eyebrow: `Goal Leaf · ${leaf.id} (${leaf.parent})`,
    title: leaf.name,
    subtitle: "Universal scale: -1.00 failing · 0.00 untested · +1.00 proven on live evidence.",
    sections,
    links,
    json: leaf,
  });
}

export function renderGoalsPage() {
  const heading = $(".page-head");
  const crumb = $(".crumbs");
  if (!heading) return;
  closeEvidenceDrawer();
  document.title = "Fibre Admin · Goal Scorecard";
  hideLegacyActivityPanels();
  if (crumb) crumb.lastElementChild.textContent = "Goal Scorecard";
  setActiveNav("/goals");

  let scorecard = loadStoredGoalScorecard();
  let comparison = null;
  const initialPillar = new URLSearchParams(location.search).get("pillar");
  let filter = initialPillar || "all";

  heading.replaceChildren();
  const intro = el("div");
  intro.append(
    el("p", "eyebrow", "Goal-Driven Development · KPIs"),
    el("h1", null, "Goal Scorecard"),
    el("p", "lede", "Every Fibre capability scored on the canonical -1.00 to +1.00 scientific evidence scale. Load npm run goal:score JSON locally with zero staging DO reads."),
  );

  const actions = el("div", "page-actions");
  const loadLabel = el("label", "primary file-button", "Load goal:score JSON…");
  const loadInput = el("input");
  loadInput.type = "file";
  loadInput.accept = ".json,application/json";
  loadInput.hidden = true;
  loadLabel.append(loadInput);

  const cmpLabel = el("label", "secondary file-button", "Compare (R) run…");
  const cmpInput = el("input");
  cmpInput.type = "file";
  cmpInput.accept = ".json,application/json";
  cmpInput.hidden = true;
  cmpLabel.append(cmpInput);

  const resetBtn = el("button", "secondary", "Baseline");
  resetBtn.type = "button";
  resetBtn.title = "Reset to canonical Nov 29 staging baseline";

  actions.append(resetBtn, cmpLabel, loadLabel);
  heading.append(intro, actions);

  const surface = el("section", "cockpit-surface");
  heading.after(surface);

  const notice = el("p", "cockpit-error");
  notice.hidden = true;

  function render() {
    surface.replaceChildren();
    if (!notice.hidden) surface.append(notice);

    const g0 = scorecard.northStar;
    const deltas = compareScorecards(scorecard, comparison);

    if (scorecard.rehearsal) {
      const banner = el("div", "rehearsal-mode-banner");
      banner.append(
        el("strong", null, "REHEARSAL SCORECARD (R)"),
        el("span", null, `Positive leaf scores are capped at 50% until confirmed on staging within 14 days · source: ${scorecard.source} · ${scorecard.asOf}`),
      );
      surface.append(banner);
    }

    // North Star G0 card
    const hero = el("section", "panel g0-hero");
    const heroMain = el("div", "g0-hero-main");
    heroMain.append(
      el("p", "eyebrow", `North Star · G0 · ${scorecard.environment}${scorecard.gitSha ? ` (${scorecard.gitSha.slice(0, 7)})` : ""} · ${scorecard.asOf}`),
      el("h2", null, g0.name),
    );
    const heroMeter = el("div", "g0-hero-meter");
    heroMeter.append(
      renderBipolarBar(g0.mean, { width: 220, height: 18, rehearsal: scorecard.rehearsal }),
      el("strong", `score-value is-${g0.mean > 0 ? "pos" : g0.mean < 0 ? "neg" : "zero"}`, formatScore(g0.mean)),
    );
    heroMain.append(heroMeter);
    if (scorecard.note) heroMain.append(el("p", "cockpit-muted", scorecard.note));

    const heroStats = el("div", "g0-hero-stats");
    for (const [label, value, sub] of [
      ["Min Leaf", `${formatScore(g0.minLeafScore)} (${g0.minLeafId ?? "—"})`, "Surfaces worst bottleneck"],
      ["Tested", `${g0.tested} / ${g0.total}`, `${g0.behavioralTested} behavioral`],
      ["At +1.00", `${g0.atTarget} / ${g0.total}`, "Live target proven"],
      ["Compare", comparison ? `${comparison.source} (${comparison.asOf})` : "None", comparison ? `${deltas.size} leaves diffed` : "Load (R) JSON to diff"],
    ]) {
      const stat = el("div", "g0-stat");
      stat.append(el("span", null, label), el("strong", null, value), el("small", null, sub));
      heroStats.append(stat);
    }
    hero.append(heroMain, heroStats);
    surface.append(hero);

    // Filter bar
    const filterBar = el("div", "cockpit-filter-bar");
    const filters = [
      ["all", `All (${scorecard.leaves.length})`],
      ["active", `Active Push (${scorecard.leaves.filter((l) => l.activePush).length})`],
      ["failing", `Failing < 0 (${scorecard.leaves.filter((l) => l.score < 0).length})`],
      ["behavioral", "Behavioral only"],
      ["untested", "Untested (0.00)"],
      ...scorecard.pillars.map((p) => [p.id, `${p.id} · ${p.short}`]),
    ];
    for (const [key, label] of filters) {
      const btn = el("button", filter === key ? "primary" : "secondary", label);
      btn.type = "button";
      btn.addEventListener("click", () => { filter = key; render(); });
      filterBar.append(btn);
    }
    surface.append(filterBar);

    // Pillar sections & leaf tables
    for (const pillar of scorecard.pillars) {
      if (filter.startsWith("G") && filter !== pillar.id) continue;
      const leaves = pillar.leaves.filter((leaf) => {
        if (filter === "active") return leaf.activePush;
        if (filter === "failing") return leaf.score < 0;
        if (filter === "behavioral") return leaf.evidenceKind === "behavioral";
        if (filter === "untested") return leaf.score === 0;
        return true;
      });
      if (leaves.length === 0) continue;

      const card = el("section", "panel goal-pillar-panel");
      const head = el("div", "panel-head");
      const titleWrap = el("div");
      titleWrap.append(
        el("h2", null, `${pillar.id} · ${pillar.name}`),
        el("p", null, `Mean ${formatScore(pillar.mean)} · Min ${formatScore(pillar.minLeafScore)} (${pillar.minLeafId ?? "—"}) · Tested ${pillar.tested}/${pillar.total}${pillar.structuralOnly ? " · structural only (0 behavioral)" : ""}`),
      );
      const headRight = el("div", "goal-pillar-head-right");
      if (pillar.structuralOnly) headRight.append(evidencePill("structural"));
      headRight.append(renderBipolarBar(pillar.mean, { width: 132, height: 14, rehearsal: pillar.rehearsalCount > 0 }));
      head.append(titleWrap, headRight);

      const wrap = el("div", "table-wrap goal-table-wrap");
      const table = el("table", "goal-table");
      const thead = el("thead");
      const trHead = el("tr");
      for (const col of ["Leaf", "Goal", "Evidence", "Scale (-1..0..+1)", "Score", ...(comparison ? ["Compare"] : []), "Concrete Gap / Status"]) {
        trHead.append(el("th", null, col));
      }
      thead.append(trHead);
      const tbody = el("tbody");

      for (const leaf of leaves) {
        const tr = el("tr");
        if (leaf.falsified) tr.classList.add("is-falsified");
        const idCell = el("td", "mono goal-id-cell");
        idCell.append(el("strong", null, leaf.id));
        if (leaf.activePush) idCell.append(el("span", "active-push-dot", "push"));

        const nameCell = el("td", "goal-name-cell");
        nameCell.append(el("strong", null, leaf.name));

        const evCell = el("td");
        evCell.append(evidencePill(leaf.evidenceKind, { rehearsal: leaf.rehearsal }));

        const barCell = el("td");
        barCell.append(renderBipolarBar(leaf.score, { width: 120, height: 14, rehearsal: leaf.rehearsal }));

        const scoreCell = el("td", `mono score-value is-${leaf.score > 0 ? "pos" : leaf.score < 0 ? "neg" : "zero"}`, formatScore(leaf.score));

        tr.append(idCell, nameCell, evCell, barCell, scoreCell);

        if (comparison) {
          const d = deltas.get(leaf.id);
          const cmpCell = el("td", "mono");
          if (d) {
            cmpCell.textContent = `${formatScore(d.after)} (${formatScore(d.delta)})`;
            cmpCell.classList.add(d.delta > 0 ? "is-pos" : d.delta < 0 ? "is-neg" : "is-zero");
          } else {
            cmpCell.textContent = "—";
          }
          tr.append(cmpCell);
        }

        const gapCell = el("td", "goal-gap-cell", leaf.gap);
        tr.append(gapCell);

        tr.addEventListener("click", () => openGoalLeafDrawer(leaf, deltas.get(leaf.id) ?? null));
        tbody.append(tr);
      }

      table.append(thead, tbody);
      wrap.append(table);
      card.append(head, wrap);
      surface.append(card);
    }
  }

  loadInput.addEventListener("change", async () => {
    const [file] = loadInput.files ?? [];
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text());
      scorecard = normalizeGoalScorecard({ ...parsed, source: parsed.source ?? file.name });
      saveStoredGoalScorecard(parsed);
      notice.hidden = true;
      render();
    } catch (error) {
      notice.textContent = `Could not read ${file.name}: ${error.message}`;
      notice.hidden = false;
      render();
    }
    loadInput.value = "";
  });

  cmpInput.addEventListener("change", async () => {
    const [file] = cmpInput.files ?? [];
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text());
      comparison = normalizeGoalScorecard({ ...parsed, source: parsed.source ?? file.name });
      notice.hidden = true;
      render();
    } catch (error) {
      notice.textContent = `Could not read comparison ${file.name}: ${error.message}`;
      notice.hidden = false;
      render();
    }
    cmpInput.value = "";
  });

  resetBtn.addEventListener("click", () => {
    try { sessionStorage.removeItem(STORAGE_KEY); } catch {}
    scorecard = normalizeGoalScorecard(BASELINE_GOAL_SCORECARD);
    comparison = null;
    notice.hidden = true;
    render();
  });

  render();
}
