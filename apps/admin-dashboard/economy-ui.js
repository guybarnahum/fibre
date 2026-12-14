// Role in Fibre: /economy — Admin Economy, Banking & Reconciliation Inspector
// (ADR-0047 / G1). Inspects live Work Market, Banking, and Payments Workers via
// GET /api/economy/overview (zero World Kernel DO reads) OR offline
// world:fast-forward / goal:score JSON exports.
import {
  formatCredits,
  formatUsdFromCredits,
  normalizeEconomyOverview,
} from "./economy-model.mjs";
import { closeEvidenceDrawer } from "./evidence-drawer.js";

const STORAGE_KEY = "fibre-admin-loaded-economy-json";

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

function loadStoredBundle() {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function saveStoredBundle(raw) {
  try {
    if (raw === null) sessionStorage.removeItem(STORAGE_KEY);
    else sessionStorage.setItem(STORAGE_KEY, JSON.stringify(raw));
  } catch {}
}

function statusPill(label, tone) {
  return el("span", `pill pill-${tone}`, label);
}

function threadCvLinkCell(actorRef) {
  const td = el("td");
  const text = String(actorRef ?? "—");
  if (text.startsWith("thread:")) {
    const threadId = text.slice("thread:".length);
    const link = el("a", null, text);
    link.href = `/thread/${encodeURIComponent(threadId)}#work-cv`;
    td.append(link);
  } else {
    td.textContent = text;
  }
  return td;
}

function renderServiceStrip(model) {
  const strip = el("section", "panel");
  const head = el("div", "panel-head");
  const titleBox = el("div");
  titleBox.append(
    el("h2", null, "Orthogonal Economic Services (ADR-0047)"),
    el("p", null, "Zero World Kernel DO reads · Independent Work Market, Banking & Payments stores."),
  );
  head.append(titleBox);
  strip.append(head);

  const row = el("div", "metrics");
  row.style.margin = "0";

  const wmCard = el("article");
  wmCard.append(
    el("span", null, "Work Market (fibre-work-v1)"),
    el("strong", null, model.bound.workMarket ? `${model.totals.contracts} contracts` : "Not bound"),
    el("small", null, model.errors.workMarket ?? (model.bound.workMarket ? `${model.totals.offers} offers · ${model.totals.deliverables} deliverables` : "Run economy:deploy or load rehearsal JSON")),
  );

  const bkCard = el("article");
  const balText = model.banking.balanced === true
    ? "Balanced (SUM=0)"
    : model.banking.balanced === false
      ? `DRIFT (${model.banking.net})`
      : "Not bound";
  bkCard.append(
    el("span", null, "Banking Ledger (fibre-banking-v1)"),
    el("strong", null, balText),
    el("small", null, model.errors.banking ?? `${model.banking.postings} postings · escrows held=${model.banking.escrows.held} rel=${model.banking.escrows.released} ref=${model.banking.escrows.refunded}`),
  );

  const payCard = el("article");
  const payText = model.payments.reconciled === true
    ? "3-Way OK (0 drift)"
    : model.payments.reconciled === false
      ? `DRIFT (${model.payments.bankDriftCredits} FCR)`
      : model.bound.payments ? "Available" : "Not bound";
  payCard.append(
    el("span", null, "Payments & Reconciliation"),
    el("strong", null, payText),
    el("small", null, model.errors.payments ?? `minted=${formatCredits(model.payments.creditsMinted)} · reversed=${model.payments.reversedPayoutCount} · disputes=${model.payments.disputedIntentCount}`),
  );

  const settledCard = el("article");
  settledCard.append(
    el("span", null, "Settled Volume (1 FCR = $0.01)"),
    el("strong", null, formatUsdFromCredits(model.totals.settledCredits)),
    el("small", null, `${formatCredits(model.totals.settledCredits)} · accepted=${model.totals.verdicts.accepted} / rejected=${model.totals.verdicts.rejected}`),
  );

  row.append(wmCard, bkCard, payCard, settledCard);
  strip.append(row);
  return strip;
}

function renderFunnelPanel(model) {
  const panel = el("section", "panel");
  const head = el("div", "panel-head");
  const d = model.totals.decisions;
  const v = model.totals.verdicts;
  head.append(
    el("div", null),
  );
  head.firstChild.append(
    el("h2", null, "Embodied Offer Appraisal & Buyer Outcomes (G1.1–G1.3)"),
    el("p", null, "Public Work Market facts only — private Thread rationales and Body states never cross into Work Market."),
  );
  panel.append(head);

  const summary = el("div", "society-toolbar");
  summary.style.gap = "8px";
  summary.append(
    statusPill(`Offers: ${model.totals.offers}`, "neutral"),
    statusPill(`Accept: ${d.accept}`, d.accept > 0 ? "ok" : "neutral"),
    statusPill(`Counter: ${d.counter}`, "neutral"),
    statusPill(`Clarify: ${d.clarify}`, "neutral"),
    statusPill(`Refuse (dignity): ${d.refuse}`, d.refuse > 0 ? "warn" : "neutral"),
    statusPill(`Buyer Accepted: ${v.accepted}`, v.accepted > 0 ? "ok" : "neutral"),
    statusPill(`Buyer Rejected: ${v.rejected}`, v.rejected > 0 ? "warn" : "neutral"),
  );
  panel.append(summary);

  if (model.recentContracts.length > 0) {
    const table = el("table", "data-table");
    table.style.width = "100%";
    table.style.marginTop = "12px";
    table.innerHTML = "<thead><tr><th>Contract</th><th>Thread</th><th>Buyer</th><th>Agreed</th><th>Offer Digest</th><th>Accepted At</th></tr></thead>";
    const tbody = el("tbody");
    for (const c of model.recentContracts) {
      const tr = el("tr");
      tr.append(
        el("td", null, c.title ?? c.contractId),
        threadCvLinkCell(c.actorRef),
        el("td", null, c.buyerRef ?? "—"),
        el("td", null, `${formatCredits(c.agreedCredits)} (${formatUsdFromCredits(c.agreedCredits)})`),
        el("td", null, String(c.offerDigest ?? "").slice(0, 18)),
        el("td", null, String(c.acceptedAt ?? "—").slice(0, 19).replace("T", " ")),
      );
      tbody.append(tr);
    }
    table.append(tbody);
    panel.append(table);
  }
  return panel;
}

function renderAccountsPanel(model) {
  const panel = el("section", "panel");
  const head = el("div", "panel-head");
  const title = el("div");
  title.append(
    el("h2", null, "Banking Accounts & Thread Balances"),
    el("p", null, "Double-entry Fibre Credit balances across Threads, buyers, and system clearing/escrow accounts."),
  );
  head.append(title);
  panel.append(head);

  if (model.banking.accounts.length === 0) {
    panel.append(el("p", "lede", "No account balances recorded yet. Load a world:fast-forward report.json / goal:score JSON or bind staging Banking."));
    return panel;
  }

  const table = el("table", "data-table");
  table.style.width = "100%";
  table.innerHTML = "<thead><tr><th>Account</th><th>Owner Kind</th><th>Balance (FCR)</th><th>USD Equivalent</th></tr></thead>";
  const tbody = el("tbody");
  for (const acct of model.banking.accounts) {
    const tr = el("tr");
    tr.append(
      acct.ownerKind === "thread" ? threadCvLinkCell(acct.accountRef) : el("td", null, acct.accountRef),
      el("td", null, acct.ownerKind),
      el("td", null, formatCredits(acct.balance)),
      el("td", null, formatUsdFromCredits(acct.balance)),
    );
    tbody.append(tr);
  }
  table.append(tbody);
  panel.append(table);
  return panel;
}

export async function renderEconomyPage() {
  const heading = $(".page-head");
  const crumb = $(".crumbs");
  if (!heading) return;
  closeEvidenceDrawer();
  hideLegacyActivityPanels();
  setActiveNav("/economy");

  if (crumb) crumb.innerHTML = "<span>Fibre</span><span>/</span><strong>Economy &amp; Banking</strong>";
  heading.innerHTML = "";
  const intro = el("div");
  intro.append(
    el("p", "eyebrow", "G1 Economic Participation · ADR-0047"),
    el("h1", null, "Economy & Banking Inspector"),
    el("p", "lede", "Work Market contracts, double-entry Banking balances, and Payments 3-way reconciliation — live via Service Bindings or offline from rehearsal JSON."),
  );

  const actions = el("div", "page-actions");
  const fileInput = el("input");
  fileInput.type = "file";
  fileInput.accept = "application/json,.json";
  fileInput.hidden = true;
  const loadBtn = el("button", "secondary", "Load Rehearsal / goal:score JSON…");
  loadBtn.type = "button";
  const clearBtn = el("button", "secondary", "Live View");
  clearBtn.type = "button";
  const refreshBtn = el("button", "primary", "Refresh");
  refreshBtn.type = "button";
  actions.append(fileInput, loadBtn, clearBtn, refreshBtn);
  heading.append(intro, actions);

  let host = $("#economy-view");
  if (!host) {
    host = el("div", "cockpit-stack");
    host.id = "economy-view";
    heading.insertAdjacentElement("afterend", host);
  }

  async function paint() {
    host.innerHTML = "";
    const stored = loadStoredBundle();
    let model;
    if (stored) {
      model = normalizeEconomyOverview(stored);
      clearBtn.hidden = false;
    } else {
      clearBtn.hidden = true;
      try {
        const res = await fetch("/api/economy/overview", { headers: { Accept: "application/json" }, cache: "no-store" });
        const payload = await res.json();
        model = normalizeEconomyOverview(res.ok ? payload : null);
      } catch {
        model = normalizeEconomyOverview(null);
      }
    }

    const banner = el("div", "society-toolbar");
    banner.append(
      statusPill(`Source: ${model.label}`, model.source === "live" ? "ok" : "neutral"),
      ...(model.asOf ? [el("span", "muted", `As of ${String(model.asOf).slice(0, 19).replace("T", " ")} UTC`)] : []),
    );
    host.append(banner, renderServiceStrip(model), renderFunnelPanel(model), renderAccountsPanel(model));
  }

  loadBtn.addEventListener("click", () => fileInput.click());
  fileInput.addEventListener("change", async () => {
    const file = fileInput.files?.[0];
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text());
      saveStoredBundle(parsed);
      await paint();
    } catch (error) {
      alert(`Could not parse JSON: ${error.message}`);
    } finally {
      fileInput.value = "";
    }
  });
  clearBtn.addEventListener("click", async () => {
    saveStoredBundle(null);
    await paint();
  });
  refreshBtn.addEventListener("click", () => paint());

  await paint();
}
