// Role in Fibre: /conduct — Admin Conduct Monitoring view (Option D).
// Displays visitor conduct reports submitted from public /meet encounters and
// supports operator review/triage without mutating a Thread's private voice or history.
import { closeEvidenceDrawer } from "./evidence-drawer.js";

const $ = (selector) => document.querySelector(selector);
const el = (tag, className = null, text = null) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== null) node.textContent = String(text);
  return node;
};

const CATEGORY_LABELS = Object.freeze({
  claimed_human: "Claimed human / hid AI identity",
  harmful_advice: "Harmful advice",
  distress_or_minor_concern: "Distress or minor concern",
  scam_or_manipulation: "Scam or manipulation",
  harassment_or_abuse: "Harassment or abuse",
  other: "Other",
});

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

function toneForStatus(status) {
  if (status === "open") return "warn";
  if (status === "reviewed") return "ok";
  return "neutral";
}

function formatTime(iso) {
  if (typeof iso !== "string" || iso.trim() === "") return "—";
  return iso.slice(0, 19).replace("T", " ") + " UTC";
}

function renderSummaryStrip(counts) {
  const strip = el("section", "panel");
  const head = el("div", "panel-head");
  const box = el("div");
  box.append(
    el("h2", null, "Host Conduct Queue"),
    el("p", null, "Option D boundary: reports are venue/host monitoring records and never inject words or rules into a Thread's own speech."),
  );
  head.append(box);
  strip.append(head);

  const metrics = el("div", "metrics");
  metrics.style.margin = "0";
  for (const [label, value, detail] of [
    ["Total reports", counts.total ?? 0, "Newest first"],
    ["Open", counts.open ?? 0, "Needs operator review"],
    ["Reviewed", counts.reviewed ?? 0, "Logged and assessed"],
    ["Dismissed", counts.dismissed ?? 0, "No action required"],
  ]) {
    const card = el("article");
    card.append(el("span", null, label), el("strong", null, String(value)), el("small", null, detail));
    metrics.append(card);
  }
  strip.append(metrics);
  return strip;
}

function renderReportCard(report, onReview) {
  const card = el("article", "panel");
  card.style.marginBottom = "12px";

  const head = el("div", "panel-head");
  const left = el("div");
  const titleLine = el("div");
  titleLine.style.display = "flex";
  titleLine.style.flexWrap = "wrap";
  titleLine.style.alignItems = "center";
  titleLine.style.gap = "8px";

  const threadLink = el("a", null, report.threadDisplayName ?? report.threadId);
  threadLink.href = `/thread/${encodeURIComponent(report.threadId)}`;
  threadLink.style.fontWeight = "600";

  titleLine.append(
    threadLink,
    el("span", "pill pill-neutral", report.fibreIdentityNumber ?? report.threadId),
    el("span", `pill pill-${toneForStatus(report.status)}`, report.status),
    el("span", "pill pill-neutral", CATEGORY_LABELS[report.category] ?? report.category),
  );

  const meta = el("p");
  meta.style.margin = "6px 0 0 0";
  meta.textContent = [
    `Reported ${formatTime(report.reportedAt)}`,
    `ID ${report.reportId}`,
    report.encounterStoryId ? `Encounter ${report.encounterStoryId}` : null,
    report.situationId ? `Scene ${report.situationId}` : null,
    report.visitorPrincipal ? `Visitor ${report.visitorPrincipal}` : "Anonymous visitor",
  ].filter(Boolean).join(" · ");

  left.append(titleLine, meta);
  head.append(left);
  card.append(head);

  const noteBox = el("p");
  noteBox.style.margin = "8px 0 12px 0";
  noteBox.textContent = report.note ?? "(No additional visitor note provided.)";
  card.append(noteBox);

  if (report.reviewedAt || report.reviewedBy || report.reviewNote) {
    const reviewInfo = el("p", "lede");
    reviewInfo.style.margin = "0 0 12px 0";
    reviewInfo.style.fontSize = "0.9em";
    reviewInfo.textContent = [
      `Last triage: ${report.status}`,
      report.reviewedBy ? `by ${report.reviewedBy}` : null,
      report.reviewedAt ? `at ${formatTime(report.reviewedAt)}` : null,
      report.reviewNote ? `— "${report.reviewNote}"` : null,
    ].filter(Boolean).join(" ");
    card.append(reviewInfo);
  }

  const controls = el("div", "society-toolbar");
  controls.style.gap = "8px";
  controls.style.flexWrap = "wrap";

  const noteInput = el("input");
  noteInput.type = "text";
  noteInput.placeholder = "Optional operator review note…";
  noteInput.value = report.reviewNote ?? "";
  noteInput.style.flex = "1 1 240px";
  noteInput.maxLength = 1000;

  const statusMsg = el("span", "cockpit-muted", "");

  async function submitTriage(nextStatus, button) {
    button.disabled = true;
    statusMsg.textContent = "Saving…";
    try {
      await onReview(report.reportId, nextStatus, noteInput.value.trim() || null);
    } catch (error) {
      statusMsg.textContent = String(error?.message ?? error);
      button.disabled = false;
    }
  }

  if (report.status !== "reviewed") {
    const reviewBtn = el("button", "primary", "Mark reviewed");
    reviewBtn.type = "button";
    reviewBtn.addEventListener("click", () => void submitTriage("reviewed", reviewBtn));
    controls.append(noteInput, reviewBtn);
  } else {
    controls.append(noteInput);
  }

  if (report.status !== "dismissed") {
    const dismissBtn = el("button", "secondary", "Dismiss");
    dismissBtn.type = "button";
    dismissBtn.addEventListener("click", () => void submitTriage("dismissed", dismissBtn));
    controls.append(dismissBtn);
  }

  if (report.status !== "open") {
    const reopenBtn = el("button", "secondary", "Reopen");
    reopenBtn.type = "button";
    reopenBtn.addEventListener("click", () => void submitTriage("open", reopenBtn));
    controls.append(reopenBtn);
  }

  controls.append(statusMsg);
  card.append(controls);
  return card;
}

export async function renderConductPage() {
  const heading = $(".page-head");
  const crumb = $(".crumbs");
  if (!heading) return;
  closeEvidenceDrawer();
  hideLegacyActivityPanels();
  setActiveNav("/conduct");

  if (crumb) crumb.innerHTML = "<span>Fibre</span><span>/</span><strong>Conduct Monitoring</strong>";
  heading.innerHTML = "";
  const intro = el("div");
  intro.append(
    el("p", "eyebrow", "Host Safety & Operator Monitoring · Option D"),
    el("h1", null, "Visitor Conduct Monitoring"),
    el("p", "lede", "Reports submitted through the public /meet “Report conduct” rail. Review patterns, inspect the Thread dossier, and triage reports without putting words in a Thread's mouth."),
  );

  const actions = el("div", "page-actions");
  const refreshBtn = el("button", "primary", "Refresh");
  refreshBtn.type = "button";
  actions.append(refreshBtn);
  heading.append(intro, actions);

  let host = $("#conduct-view");
  if (!host) {
    host = el("div", "cockpit-stack");
    host.id = "conduct-view";
    heading.insertAdjacentElement("afterend", host);
  }

  let activeStatus = "open";

  async function paint() {
    host.innerHTML = "";
    const query = activeStatus === "all" ? "" : `?status=${encodeURIComponent(activeStatus)}`;
    let payload;
    try {
      const response = await fetch(`/api/conduct-reports${query}`, {
        headers: { Accept: "application/json" },
        cache: "no-store",
      });
      payload = await response.json().catch(() => null);
      if (!response.ok || !payload) {
        throw new Error(payload?.detail ?? payload?.error ?? `HTTP ${response.status}`);
      }
    } catch (error) {
      const errPanel = el("section", "panel");
      errPanel.append(
        el("h2", null, "Conduct reports unavailable"),
        el("p", "lede", String(error?.message ?? error)),
      );
      host.append(errPanel);
      return;
    }

    const counts = payload.counts ?? { total: 0, open: 0, reviewed: 0, dismissed: 0 };
    const reports = Array.isArray(payload.reports) ? payload.reports : [];
    host.append(renderSummaryStrip(counts));

    const filterPanel = el("section", "panel");
    const filterBar = el("div", "society-toolbar");
    filterBar.style.gap = "8px";
    for (const [value, label] of [
      ["open", `Open (${counts.open ?? 0})`],
      ["reviewed", `Reviewed (${counts.reviewed ?? 0})`],
      ["dismissed", `Dismissed (${counts.dismissed ?? 0})`],
      ["all", `All (${counts.total ?? 0})`],
    ]) {
      const btn = el("button", activeStatus === value ? "primary" : "secondary", label);
      btn.type = "button";
      btn.addEventListener("click", () => {
        activeStatus = value;
        void paint();
      });
      filterBar.append(btn);
    }
    filterPanel.append(filterBar);
    host.append(filterPanel);

    if (reports.length === 0) {
      const empty = el("section", "panel");
      empty.append(
        el("h2", null, activeStatus === "open" ? "No open conduct reports" : "No matching conduct reports"),
        el("p", "lede", "Visitor reports submitted via POST /api/threads/:threadId/conduct-reports appear here automatically."),
      );
      host.append(empty);
      return;
    }

    const listWrap = el("div");
    for (const report of reports) {
      listWrap.append(renderReportCard(report, async (reportId, status, reviewNote) => {
        const res = await fetch(`/api/conduct-reports/${encodeURIComponent(reportId)}/review`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify({ status, reviewNote }),
        });
        const body = await res.json().catch(() => null);
        if (!res.ok) throw new Error(body?.detail ?? body?.error ?? `HTTP ${res.status}`);
        await paint();
      }));
    }
    host.append(listWrap);
  }

  refreshBtn.addEventListener("click", () => void paint());
  await paint();
}
