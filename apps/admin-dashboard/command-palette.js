// Global Cmd+K / Ctrl+K Command & Thread Jumper (lazy Thread fetch on first open).
import { BASELINE_GOAL_SCORECARD } from "./goal-scorecard-model.mjs";

const NAV_COMMANDS = Object.freeze([
  { group: "Cockpit", title: "Overview · Mission Cockpit", subtitle: "G0–G5 North Star & Live World Pulse", href: "/" },
  { group: "Cockpit", title: "Goal Scorecard (G0–G5)", subtitle: "Interactive -1.00..+1.00 KPI tree & goal:score loader", href: "/goals" },
  { group: "Cockpit", title: "Society View · Day in the City", subtitle: "Cohort Swimlane, N×N Social Matrix, Divergence Radar", href: "/society" },
  { group: "Cockpit", title: "Economy & Banking Inspector", subtitle: "Work Market contracts, Banking ledger & 3-way Payments reconciliation", href: "/economy" },
  { group: "Cockpit", title: "Geography · World Events", subtitle: "OSM venue map, shared presence & venue timelines", href: "/world-events" },
  { group: "Threads", title: "Population Directory", subtitle: "All admitted Threads, locations & continuity", href: "/activity?mode=threads" },
  { group: "Threads", title: "Life & Causes", subtitle: "Individual recorded history, choices & origins", href: "/life" },
  { group: "Lab", title: "Rehearsal Lab (A/B & rho)", subtitle: "Offline world:fast-forward dumbbell & G5.1 scatter", href: "/lab/rehearsals" },
  { group: "Lab", title: "Libraries · World Media Catalogue", subtitle: "Browse open-licence articles, screenings, plays, essays & licence audit", href: "/library" },
  { group: "Lab", title: "Model Quality & Certifications", subtitle: "Blind review & G5.3 cognitive job status", href: "/model-quality" },
  { group: "Operate", title: "Conduct Monitoring", subtitle: "Public /meet visitor conduct reports & operator review (Option D)", href: "/conduct" },
  { group: "Operate", title: "AI Providers & Live Failover", subtitle: "Pause depleted vendors & switch certified service ports without redeploying", href: "/providers" },
  { group: "Operate", title: "Birth Center", subtitle: "Initiate births, pending pipeline & stillborn", href: "/activity?mode=birth-center" },
  { group: "Operate", title: "Appearance Calibration Lab", subtitle: "Population Lab ancestry coverage & visual compare", href: "/appearance" },
  { group: "Operate", title: "Raw Activity Log", subtitle: "Cursor-paged service telemetry & errors", href: "/activity" },
]);

const GOAL_COMMANDS = BASELINE_GOAL_SCORECARD.leaves.map((leaf) => ({
  group: `Goal · ${leaf.parent}`,
  title: `${leaf.id} · ${leaf.name}`,
  subtitle: leaf.gap,
  href: `/goals?pillar=${encodeURIComponent(leaf.parent)}`,
}));

let threadCommands = null;
let loadingThreads = false;

function el(tag, className = null, text = null) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== null) node.textContent = String(text);
  return node;
}

async function ensureThreads(onReady) {
  if (threadCommands !== null || loadingThreads) return;
  loadingThreads = true;
  try {
    const res = await fetch("/api/threads/population", { headers: { Accept: "application/json" }, cache: "no-store" });
    if (!res.ok) return;
    const payload = await res.json();
    const list = Array.isArray(payload?.threads) ? payload.threads : [];
    threadCommands = list
      .filter((t) => typeof t?.threadId === "string")
      .map((t) => ({
        group: "Living Thread",
        title: t.displayName ?? t.name ?? t.identity?.displayName ?? t.threadId,
        subtitle: `${t.currentLocation?.displayName ?? "Dossier"} · ${t.threadId}`,
        href: `/thread/${encodeURIComponent(t.threadId)}`,
      }));
    onReady();
  } catch {
    threadCommands = [];
  } finally {
    loadingThreads = false;
  }
}

function initCommandPalette() {
  const dialog = document.querySelector("#command-palette-dialog");
  const input = document.querySelector("#command-palette-input");
  const results = document.querySelector("#command-palette-results");
  const openBtn = document.querySelector("#command-palette-button");
  const closeBtn = document.querySelector("#command-palette-close");
  if (!dialog || !input || !results) return;

  let filtered = [];
  let activeIndex = 0;

  function allItems() {
    return [...(threadCommands ?? []), ...NAV_COMMANDS, ...GOAL_COMMANDS];
  }

  function renderResults() {
    const q = input.value.trim().toLowerCase();
    filtered = allItems().filter((item) => {
      if (!q) return true;
      return `${item.group} ${item.title} ${item.subtitle}`.toLowerCase().includes(q);
    }).slice(0, 14);
    activeIndex = Math.min(activeIndex, Math.max(0, filtered.length - 1));

    results.replaceChildren();
    if (filtered.length === 0) {
      results.append(el("p", "cockpit-muted cockpit-pad", "No matching Threads, Goals, or Views."));
      return;
    }
    filtered.forEach((item, index) => {
      const btn = el("button", `cmd-item${index === activeIndex ? " is-active" : ""}`);
      btn.type = "button";
      const left = el("div", "cmd-item-copy");
      left.append(el("strong", null, item.title), el("span", null, item.subtitle));
      btn.append(left, el("span", "cmd-item-group", item.group));
      btn.addEventListener("mouseenter", () => { activeIndex = index; });
      btn.addEventListener("click", () => {
        dialog.close();
        location.assign(item.href);
      });
      results.append(btn);
    });
  }

  function open() {
    if (!dialog.open) dialog.showModal();
    input.value = "";
    activeIndex = 0;
    renderResults();
    input.focus();
    void ensureThreads(renderResults);
  }

  if (openBtn) openBtn.addEventListener("click", open);
  if (closeBtn) closeBtn.addEventListener("click", () => dialog.close());
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) dialog.close();
  });

  input.addEventListener("input", () => { activeIndex = 0; renderResults(); });
  input.addEventListener("keydown", (event) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      activeIndex = Math.min(filtered.length - 1, activeIndex + 1);
      renderResults();
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      activeIndex = Math.max(0, activeIndex - 1);
      renderResults();
    } else if (event.key === "Enter" && filtered[activeIndex]) {
      event.preventDefault();
      dialog.close();
      location.assign(filtered[activeIndex].href);
    }
  });

  document.addEventListener("keydown", (event) => {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
      event.preventDefault();
      if (dialog.open) dialog.close();
      else open();
    }
  });
}

initCommandPalette();
