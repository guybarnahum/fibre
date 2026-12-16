// Role in Fibre: /providers — Admin AI Provider Control & Live Certified Failover view.
// Displays provider catalog posture, 1-click vendor pause/resume, per-service certified routing overrides, and audited operator history.
import { closeEvidenceDrawer } from "./evidence-drawer.js";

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

function setActiveNav(href) {
  for (const link of document.querySelectorAll(".nav-item")) {
    link.classList.toggle("active", link.getAttribute("href") === href);
  }
}

function formatTime(iso) {
  if (typeof iso !== "string" || iso.trim() === "") return "—";
  return iso.slice(0, 19).replace("T", " ") + " UTC";
}

function renderSummaryStrip(view) {
  const strip = el("section", "panel");
  const head = el("div", "panel-head");
  const box = el("div");
  box.append(
    el("h2", null, "Portable AI Provider Control"),
    el("p", null, "Overrides apply live without redeploying Workers. World Kernel and Birth Center enforce model:quality certification and refuse uncertified targets; Birth Center never falls back to a backup model."),
  );
  head.append(box);
  strip.append(head);

  const s = view.summary ?? {};
  const metrics = el("div", "metrics");
  metrics.style.margin = "0";
  for (const [label, value, detail] of [
    ["Services", s.services ?? 0, `Environment: ${view.environment ?? "—"}`],
    ["AI ports", s.ports ?? 0, "From integrations.yaml + overlay"],
    ["Paused vendors", s.pausedProviders ?? 0, s.pausedProviders > 0 ? "Routing to backups" : "All vendors active"],
    ["Live overrides", s.activeOverrides ?? 0, s.activeFallbacks > 0 ? `${s.activeFallbacks} active fallback(s)` : "No active fallbacks"],
  ]) {
    const card = el("article");
    card.append(el("span", null, label), el("strong", null, String(value)), el("small", null, detail));
    metrics.append(card);
  }
  strip.append(metrics);
  return strip;
}

function renderVendorPausePanel(providers, onTogglePause) {
  const panel = el("section", "panel");
  panel.style.marginTop = "14px";
  const head = el("div", "panel-head");
  const box = el("div");
  box.append(
    el("h2", null, "Vendor Pause Controls"),
    el("p", null, "Pause a depleted or degraded vendor (e.g. OpenAI credits exhausted) so ports with a backup skip directly to secondary without waiting on retries."),
  );
  head.append(box);
  panel.append(head);

  const grid = el("div");
  grid.style.display = "grid";
  grid.style.gridTemplateColumns = "repeat(auto-fit, minmax(230px, 1fr))";
  grid.style.gap = "12px";

  for (const vendor of providers ?? []) {
    const card = el("article");
    card.style.border = "1px solid var(--border, #2a3140)";
    card.style.borderRadius = "10px";
    card.style.padding = "12px";
    card.style.display = "flex";
    card.style.flexDirection = "column";
    card.style.gap = "8px";

    const top = el("div");
    top.style.display = "flex";
    top.style.justifyContent = "space-between";
    top.style.alignItems = "center";
    top.append(
      el("strong", null, vendor.provider),
      el("span", `badge ${vendor.paused ? "warn" : "ok"}`, vendor.paused ? "Paused" : "Active"),
    );

    const meta = el("div", "meta", `${vendor.integrationCount} profile(s) · ${(vendor.kinds ?? []).join(", ")}`);
    meta.style.fontSize = "12px";
    meta.style.opacity = "0.8";

    const reasonText = vendor.paused
      ? `Paused ${formatTime(vendor.pausedAt)}${vendor.pausedBy ? ` by ${vendor.pausedBy}` : ""}${vendor.reason ? ` — ${vendor.reason}` : ""}`
      : vendor.activeFallbackCount > 0
        ? `${vendor.activeFallbackCount} port(s) currently failing over from ${vendor.provider}`
        : "Serving normally";
    const statusLine = el("div", null, reasonText);
    statusLine.style.fontSize = "12px";

    const actions = el("div");
    actions.style.display = "flex";
    actions.style.gap = "8px";
    actions.style.marginTop = "auto";

    const button = el("button", vendor.paused ? "primary" : "secondary", vendor.paused ? `Resume ${vendor.provider}` : `Pause ${vendor.provider}`);
    button.type = "button";
    button.addEventListener("click", async () => {
      const reason = vendor.paused
        ? "Resumed from Admin Providers console"
        : window.prompt(`Reason for pausing ${vendor.provider} (optional):`, "Provider credits/outage") ?? "";
      button.disabled = true;
      try {
        await onTogglePause(vendor.provider, !vendor.paused, reason);
      } finally {
        button.disabled = false;
      }
    });
    actions.append(button);

    card.append(top, meta, statusLine, actions);
    grid.append(card);
  }

  panel.append(grid);
  return panel;
}

function renderServicesPanel(services, onOverridePort) {
  const panel = el("section", "panel");
  panel.style.marginTop = "14px";
  const head = el("div", "panel-head");
  const box = el("div");
  box.append(
    el("h2", null, "Service Ports & Certified Routing"),
    el("p", null, "Select an integration profile for any port or reset to its manifest default. Uncertified World Kernel reasoning candidates remain locked until they pass model:quality."),
  );
  head.append(box);
  panel.append(head);

  const wrap = el("div", "table-wrap");
  const table = el("table");
  const thead = el("thead");
  const headRow = el("tr");
  for (const label of ["Service / Port", "Kind", "Effective Target", "Backup / Status", "Switch Target"]) {
    headRow.append(el("th", null, label));
  }
  thead.append(headRow);
  table.append(thead);

  const tbody = el("tbody");
  for (const service of services ?? []) {
    for (const port of service.ports ?? []) {
      const tr = el("tr");

      const idCell = el("td");
      idCell.append(
        el("strong", null, `${service.serviceId}`),
        el("div", null, port.port),
      );
      idCell.lastChild.style.fontSize = "12px";
      idCell.lastChild.style.opacity = "0.8";

      const kindCell = el("td", null, port.kind);

      const effectiveCell = el("td");
      const effTitle = el("div");
      effTitle.append(el("strong", null, port.effectiveIntegrationId));
      if (port.overridden) {
        const tag = el("span", "badge warn", "Override");
        tag.style.marginLeft = "6px";
        effTitle.append(tag);
      }
      const effMeta = el("div", null, `${port.effectiveProvider} · ${port.effectiveModel ?? "—"}`);
      effMeta.style.fontSize = "12px";
      effMeta.style.opacity = "0.85";
      effectiveCell.append(effTitle, effMeta);
      if (port.overridden) {
        const defLine = el("div", null, `Default: ${port.defaultIntegrationId}`);
        defLine.style.fontSize = "11px";
        defLine.style.opacity = "0.7";
        effectiveCell.append(defLine);
      }

      const statusCell = el("td");
      if (port.fallbackActive) {
        statusCell.append(el("span", "badge warn", port.primaryPaused ? "Paused -> Backup" : "Fallback active"));
        if (port.fallbackDetail) {
          const detail = el("div", null, port.fallbackDetail);
          detail.style.fontSize = "11px";
          detail.style.marginTop = "4px";
          statusCell.append(detail);
        }
      } else {
        statusCell.append(el("span", "badge ok", "Primary"));
      }
      if (port.secondaryIntegrationId) {
        const sec = el("div", null, `Backup: ${port.secondaryProvider} · ${port.secondaryModel ?? port.secondaryIntegrationId}`);
        sec.style.fontSize = "11px";
        sec.style.opacity = "0.75";
        sec.style.marginTop = "4px";
        statusCell.append(sec);
      }

      const controlCell = el("td");
      const rowControls = el("div");
      rowControls.style.display = "flex";
      rowControls.style.flexWrap = "wrap";
      rowControls.style.gap = "6px";
      rowControls.style.alignItems = "center";

      const select = el("select");
      select.setAttribute("aria-label", `Target integration for ${service.serviceId} ${port.port}`);
      for (const candidate of port.candidates ?? []) {
        const opt = document.createElement("option");
        opt.value = candidate.integrationId;
        const lockLabel = candidate.selectable ? "" : " [locked: uncertified]";
        const defaultLabel = candidate.isDefault ? " (default)" : "";
        opt.textContent = `${candidate.integrationId} (${candidate.provider} · ${candidate.model ?? "—"})${defaultLabel}${lockLabel}`;
        opt.disabled = !candidate.selectable;
        if (!candidate.selectable) opt.title = candidate.reason ?? "Uncertified for this prompt version";
        if (candidate.integrationId === port.effectiveIntegrationId) opt.selected = true;
        select.append(opt);
      }

      const applyBtn = el("button", "secondary", "Apply");
      applyBtn.type = "button";
      const selectableCount = (port.candidates ?? []).filter((candidate) => candidate.selectable).length;
      applyBtn.disabled = selectableCount <= 1 && !port.overridden;
      applyBtn.addEventListener("click", async () => {
        applyBtn.disabled = true;
        try {
          await onOverridePort(service.serviceId, port.port, select.value);
        } finally {
          applyBtn.disabled = false;
        }
      });

      rowControls.append(select, applyBtn);
      if (port.overridden) {
        const resetBtn = el("button", "secondary", "Reset");
        resetBtn.type = "button";
        resetBtn.addEventListener("click", async () => {
          resetBtn.disabled = true;
          try {
            await onOverridePort(service.serviceId, port.port, null);
          } finally {
            resetBtn.disabled = false;
          }
        });
        rowControls.append(resetBtn);
      }
      controlCell.append(rowControls);

      tr.append(idCell, kindCell, effectiveCell, statusCell, controlCell);
      tbody.append(tr);
    }
  }

  table.append(tbody);
  wrap.append(table);
  panel.append(wrap);
  return panel;
}

function renderAuditPanel(audit) {
  const panel = el("section", "panel");
  panel.style.marginTop = "14px";
  const head = el("div", "panel-head");
  const box = el("div");
  box.append(
    el("h2", null, "Operator Audit Log"),
    el("p", null, "Recent live provider pause and routing override actions."),
  );
  head.append(box);
  panel.append(head);

  if (!audit || audit.length === 0) {
    panel.append(el("p", "lede", "No live provider overrides recorded yet. All ports are running manifest defaults."));
    return panel;
  }

  const wrap = el("div", "table-wrap");
  const table = el("table");
  const thead = el("thead");
  const headRow = el("tr");
  for (const label of ["Time", "Operator", "Action", "Target", "Detail"]) {
    headRow.append(el("th", null, label));
  }
  thead.append(headRow);
  table.append(thead);

  const tbody = el("tbody");
  for (const entry of audit) {
    const tr = el("tr");
    tr.append(
      el("td", null, formatTime(entry.at)),
      el("td", null, entry.actor ?? "operator"),
      el("td", null, entry.action ?? "update"),
      el("td", null, entry.target ?? "—"),
      el("td", null, entry.detail ?? "—"),
    );
    tbody.append(tr);
  }
  table.append(tbody);
  wrap.append(table);
  panel.append(wrap);
  return panel;
}

export async function renderProvidersPage() {
  closeEvidenceDrawer();
  hideLegacyActivityPanels();
  setActiveNav("/providers");

  const crumbs = $(".crumbs");
  if (crumbs) crumbs.innerHTML = "<span>Fibre</span><span>/</span><strong>Providers</strong>";

  const pageHead = $(".page-head");
  if (pageHead) {
    pageHead.innerHTML = "";
    const left = el("div");
    left.append(
      el("p", "eyebrow", "Operate · Portable Routing"),
      el("h1", null, "AI Providers"),
      el("p", "lede", "Pause depleted vendors or switch certified service ports live across Cloudflare, AWS, or local deployments without redeploying."),
    );
    const actions = el("div", "page-actions");
    const refreshBtn = el("button", "primary", "Refresh");
    refreshBtn.type = "button";
    refreshBtn.addEventListener("click", () => { void load(); });
    actions.append(refreshBtn);
    pageHead.append(left, actions);
  }

  let host = $("#providers-view");
  if (!host) {
    host = el("section");
    host.id = "providers-view";
    $(".main")?.append(host);
  }
  host.hidden = false;

  let noticeBanner = null;
  function showNotice(message, isError = false) {
    if (!noticeBanner) return;
    noticeBanner.textContent = message;
    noticeBanner.style.display = message ? "block" : "none";
    noticeBanner.style.borderColor = isError ? "#c0392b" : "#2f7a57";
  }

  async function renderView(view) {
    host.innerHTML = "";
    noticeBanner = el("div", "panel");
    noticeBanner.style.display = "none";
    noticeBanner.style.marginBottom = "12px";
    host.append(noticeBanner);

    const handleTogglePause = async (provider, paused, reason) => {
      const response = await fetch("/api/providers/pause", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ provider, paused, reason }),
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok) {
        showNotice(payload?.detail ?? `Failed to update ${provider} (${response.status})`, true);
        return;
      }
      await renderView(payload.view);
      showNotice(`${provider} ${paused ? "paused" : "resumed"}.`);
    };

    const handleOverridePort = async (serviceId, port, integrationId) => {
      const response = await fetch("/api/providers/override", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ serviceId, port, integrationId }),
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok) {
        showNotice(payload?.detail ?? `Override rejected (${response.status})`, true);
        return;
      }
      await renderView(payload.view);
      showNotice(integrationId === null
        ? `Reset ${serviceId}.${port} to manifest default.`
        : `Updated ${serviceId}.${port} to ${integrationId}.`);
    };

    host.append(
      renderSummaryStrip(view),
      renderVendorPausePanel(view.providers, handleTogglePause),
      renderServicesPanel(view.services, handleOverridePort),
      renderAuditPanel(view.audit),
    );
  }

  async function load() {
    host.innerHTML = "<section class=\"panel\"><p class=\"lede\">Loading provider routing posture…</p></section>";
    try {
      const response = await fetch("/api/providers", {
        credentials: "same-origin",
        headers: { Accept: "application/json" },
      });
      if (!response.ok) {
        const body = await response.json().catch(() => null);
        throw new Error(body?.detail ?? `Provider control API returned HTTP ${response.status}`);
      }
      await renderView(await response.json());
    } catch (error) {
      host.innerHTML = "";
      const errPanel = el("section", "panel");
      errPanel.append(
        el("h2", null, "Providers console unavailable"),
        el("p", "lede", error instanceof Error ? error.message : String(error)),
      );
      host.append(errPanel);
    }
  }

  await load();
}
