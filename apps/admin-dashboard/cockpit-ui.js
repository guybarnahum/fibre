// / — Mission Cockpit: Fibre's default Admin landing page.
// Combines the G0-G5 Goal Tree KPI strip with a live bounded World Pulse
// (using existing /api/threads/population + /api/world-events?hours=24, zero N+1 reads).
import { formatScore } from "./goal-scorecard-model.mjs";
import { loadStoredGoalScorecard, openGoalLeafDrawer } from "./goals-ui.js";
import { societyFromWorldOverview } from "./society-model.mjs";
import { closeEvidenceDrawer } from "./evidence-drawer.js";
import { evidencePill, renderBipolarBar } from "./score-bar.js";

const $ = (selector) => document.querySelector(selector);
const el = (tag, className = null, text = null) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== null) node.textContent = String(text);
  return node;
};

function hideLegacyActivityPanels() {
  for (const selector of [".metrics", ".filters-panel", ".activity-view-panel", ".activity-pager", "#appearance-view"]) {
    const node = $(selector);
    if (node) node.hidden = true;
  }
}

export function renderCockpitPage() {
  const heading = $(".page-head");
  const crumb = $(".crumbs");
  if (!heading) return;
  closeEvidenceDrawer();
  document.title = "Fibre Admin · Mission Cockpit";
  hideLegacyActivityPanels();
  if (crumb) crumb.lastElementChild.textContent = "Overview";
  for (const link of document.querySelectorAll(".nav-item")) {
    link.classList.toggle("active", link.getAttribute("href") === "/");
  }

  const scorecard = loadStoredGoalScorecard();
  const g0 = scorecard.northStar;

  heading.replaceChildren();
  const intro = el("div");
  intro.append(
    el("p", "eyebrow", "God's-View & KPI Cockpit"),
    el("h1", null, "Fibre Mission Cockpit"),
    el("p", "lede", "North Star progress (G0–G5), live society pulse, and active falsification watch—backed by bounded World reads."),
  );
  const actions = el("div", "page-actions");
  const openGoals = el("a", "button-link secondary", "Goal Scorecard");
  openGoals.href = "/goals";
  const openSociety = el("a", "button-link primary", "Open Society View ->");
  openSociety.href = "/society";
  actions.append(openGoals, openSociety);
  heading.append(intro, actions);

  const surface = el("section", "cockpit-surface");
  heading.after(surface);

  // 1. North Star G0 Banner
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
  const heroStats = el("div", "g0-hero-stats");
  for (const [label, value, sub] of [
    ["Min Leaf", `${formatScore(g0.minLeafScore)} (${g0.minLeafId ?? "—"})`, "Primary bottleneck"],
    ["Tested", `${g0.tested} / ${g0.total}`, `${g0.behavioralTested} behavioral`],
    ["At +1.00", `${g0.atTarget} / ${g0.total}`, "Live staging proven"],
    ["Active Push", `${scorecard.leaves.filter((l) => l.activePush).length} leaves`, "Nov 26 – Dec 5"],
  ]) {
    const stat = el("div", "g0-stat");
    stat.append(el("span", null, label), el("strong", null, value), el("small", null, sub));
    heroStats.append(stat);
  }
  hero.append(heroMain, heroStats);
  surface.append(hero);

  // 2. Five Pillar Cards (G1-G5)
  const pillarGrid = el("section", "pillar-grid");
  for (const pillar of scorecard.pillars) {
    const card = el("a", "panel pillar-card");
    card.href = `/goals?pillar=${encodeURIComponent(pillar.id)}`;
    const top = el("div", "pillar-card-top");
    top.append(el("span", "pillar-id", `${pillar.id} · ${pillar.short}`));
    top.append(el("strong", `score-value is-${pillar.mean > 0 ? "pos" : pillar.mean < 0 ? "neg" : "zero"}`, formatScore(pillar.mean)));
    card.append(top);
    card.append(renderBipolarBar(pillar.mean, { width: 180, height: 14, rehearsal: pillar.rehearsalCount > 0 }));
    const meta = el("div", "pillar-card-meta");
    meta.append(el("span", null, `${pillar.tested}/${pillar.total} tested · min ${formatScore(pillar.minLeafScore)}`));
    if (pillar.structuralOnly) meta.append(evidencePill("structural"));
    else if (pillar.tested === 0) meta.append(evidencePill("untested"));
    else meta.append(evidencePill("behavioral", { rehearsal: pillar.rehearsalCount > 0 }));
    card.append(meta);
    pillarGrid.append(card);
  }
  surface.append(pillarGrid);

  // 3. Lower Two-Column Split: Live World Pulse + Active Falsifiers Watchlist
  const split = el("section", "cockpit-split");
  const pulsePanel = el("section", "panel");
  const pulseHead = el("div", "panel-head");
  const pulseTitle = el("div");
  pulseTitle.append(el("h2", null, "Live World Pulse"), el("p", null, "Bounded 24h read of living Threads, venues, and admitted encounters."));
  const pulseLink = el("a", "button-link secondary", "Society Swimlane ->");
  pulseLink.href = "/society";
  pulseHead.append(pulseTitle, pulseLink);
  const pulseBody = el("div", "cockpit-panel-body");
  pulseBody.append(el("p", "cockpit-muted", "Reading bounded World snapshot…"));
  pulsePanel.append(pulseHead, pulseBody);

  const watchPanel = el("section", "panel");
  const watchHead = el("div", "panel-head");
  const watchTitle = el("div");
  watchTitle.append(el("h2", null, "Bottlenecks & Active Push Watch"), el("p", null, "Failing leaves (< 0) and active validation gates — click any row to inspect."));
  const labLink = el("a", "button-link secondary", "Rehearsal Lab ->");
  labLink.href = "/lab/rehearsals";
  watchHead.append(watchTitle, labLink);
  const watchBody = el("div", "cockpit-panel-body");

  const watchlist = [...scorecard.leaves]
    .filter((leaf) => leaf.score < 0 || leaf.activePush)
    .sort((a, b) => a.score - b.score || a.id.localeCompare(b.id));
  const watchListEl = el("div", "watchlist");
  for (const leaf of watchlist) {
    const row = el("button", "watchlist-row");
    row.type = "button";
    const left = el("div", "watchlist-copy");
    left.append(el("strong", null, `${leaf.id} · ${leaf.name}`), el("span", null, leaf.gap));
    const right = el("div", "watchlist-score");
    right.append(
      el("strong", `mono score-value is-${leaf.score > 0 ? "pos" : leaf.score < 0 ? "neg" : "zero"}`, formatScore(leaf.score)),
      evidencePill(leaf.evidenceKind, { rehearsal: leaf.rehearsal }),
    );
    row.append(left, right);
    row.addEventListener("click", () => openGoalLeafDrawer(leaf));
    watchListEl.append(row);
  }
  watchBody.append(watchListEl);
  watchPanel.append(watchHead, watchBody);

  split.append(pulsePanel, watchPanel);
  surface.append(split);

  // Hydrate Live World Pulse asynchronously using existing bounded endpoints.
  void (async () => {
    try {
      const [popRes, evRes] = await Promise.all([
        fetch("/api/threads/population", { headers: { Accept: "application/json" }, cache: "no-store" }),
        fetch("/api/world-events?hours=24", { headers: { Accept: "application/json" }, cache: "no-store" }),
      ]);
      const population = popRes.ok ? await popRes.json().catch(() => null) : null;
      const worldEvents = evRes.ok ? await evRes.json().catch(() => null) : null;
      if (!population && !worldEvents) throw new Error("World endpoints unavailable");

      const model = societyFromWorldOverview({ worldEvents, population, hours: 24 });
      pulseBody.replaceChildren();

      // Continuity summary
      const threads = Array.isArray(population?.threads) ? population.threads : [];
      const scheduled = threads.filter((t) => (t.lifeContinuity?.status ?? t.lifeStatus) === "continuing" || t.lifeContinuity?.state === "scheduled").length;
      const blocked = threads.filter((t) => (t.lifeContinuity?.status ?? t.lifeStatus) === "blocked" || t.lifeContinuity?.state === "blocked").length;

      const kpis = el("div", "pulse-kpis");
      for (const [label, value] of [
        ["Living Threads", String(threads.length || model.lanes.length)],
        ["Active Venues (24h)", String(model.venues.filter((v) => v.stayCount > 0).length)],
        ["Verified Stays", String(model.lanes.reduce((sum, l) => sum + l.blocks.length, 0))],
        ["Multi-Actor Encounters", String(model.encounters.length)],
        ["Scheduled / Blocked", `${scheduled} / ${blocked}`],
      ]) {
        const box = el("div", "pulse-kpi");
        box.append(el("span", null, label), el("strong", null, value));
        kpis.append(box);
      }
      pulseBody.append(kpis);

      // Active venues
      if (model.venues.length) {
        const venueBox = el("div", "pulse-venues");
        venueBox.append(el("h3", null, "Venues in last 24h"));
        const chips = el("div", "pulse-venue-chips");
        for (const venue of model.venues.slice(0, 8)) {
          const chip = el("a", "venue-chip");
          chip.href = "/world-events";
          chip.append(
            el("strong", null, venue.name),
            el("span", null, `${venue.stayCount} stays · ${venue.overlapCount} overlaps`),
          );
          chips.append(chip);
        }
        venueBox.append(chips);
        pulseBody.append(venueBox);
      }

      // Quick Thread links
      if (model.lanes.length) {
        const peopleBox = el("div", "pulse-people");
        peopleBox.append(el("h3", null, "Living cohort"));
        const chips = el("div", "pulse-people-chips");
        for (const lane of model.lanes.slice(0, 12)) {
          const chip = el("a", "person-chip");
          chip.href = `/thread/${encodeURIComponent(lane.threadId)}`;
          chip.append(
            el("strong", null, lane.name),
            el("span", null, `${lane.currentPlace ?? "Location attested in Dossier"} · ${lane.blocks.length} stays`),
          );
          chips.append(chip);
        }
        peopleBox.append(chips);
        pulseBody.append(peopleBox);
      }

      if (model.truncated) {
        pulseBody.append(el("p", "cockpit-muted", "Note: World overview hit its 240-record source cap; counts reflect the bounded sample."));
      }
    } catch (error) {
      pulseBody.replaceChildren(
        el("p", "cockpit-muted", `Live World pulse unavailable (${error.message}). You can still inspect Goals, Society bundles, and Rehearsal runs locally.`),
      );
    }
  })();
}
