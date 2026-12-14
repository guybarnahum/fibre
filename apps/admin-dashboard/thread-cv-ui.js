// Role in Fibre: Admin Dashboard Thread Work CV panel (`createThreadWorkCvPanel`,
// ADR-0048). Lazy-loads GET /api/threads/:threadId/cv on tab open (zero World
// Kernel DO reads) to inspect verified experience-age, craft domains, repeat
// buyers, managed subcontracts, and SHA-256 contract receipts.
function node(tag, className = null, text = null) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== null) el.textContent = String(text);
  return el;
}

function pct(rate) {
  return typeof rate === "number" && Number.isFinite(rate) ? `${Math.round(rate * 100)}%` : "—";
}

function shortDigest(digest) {
  if (typeof digest !== "string" || digest === "") return "—";
  return digest.startsWith("sha256:") ? digest.slice(0, 19) : digest.slice(0, 16);
}

function shortTime(iso) {
  if (typeof iso !== "string" || iso === "") return "—";
  return iso.slice(0, 19).replace("T", " ") + " UTC";
}

function makeTable(headers, rows) {
  const wrap = node("div", "table-wrap");
  const table = node("table", "data-table");
  table.style.width = "100%";
  const thead = node("thead");
  const hrow = node("tr");
  for (const label of headers) hrow.append(node("th", null, label));
  thead.append(hrow);
  const tbody = node("tbody");
  for (const cells of rows) {
    const tr = node("tr");
    for (const cell of cells) {
      if (cell && typeof cell === "object" && "className" in cell) {
        tr.append(node("td", cell.className, cell.text));
      } else {
        tr.append(node("td", null, cell));
      }
    }
    tbody.append(tr);
  }
  table.append(thead, tbody);
  wrap.append(table);
  return wrap;
}

export function createThreadWorkCvPanel(threadId) {
  const element = node("section", "thread-person-section thread-cv-section");
  const head = node("div", "thread-person-section-head");
  const titleWrap = node("div");
  titleWrap.append(
    node("h3", null, "Verifiable Work CV (ADR-0048)"),
    node("p", "lede", "Experience-age proven from append-only Work Market contracts, deliverables, and buyer verdicts — zero World Kernel DO reads."),
  );
  const refreshBtn = node("button", "secondary", "Refresh CV");
  refreshBtn.type = "button";
  head.append(titleWrap, refreshBtn);

  const body = node("div", "thread-cv-body");
  body.append(node("p", "cockpit-muted", "Open this tab to load this Thread's verifiable Work Market CV."));
  element.append(head, body);

  let loaded = false;

  async function load() {
    loaded = true;
    body.replaceChildren(node("p", "cockpit-muted", "Loading verifiable Work CV…"));
    let payload = null;
    try {
      const res = await fetch(`/api/threads/${encodeURIComponent(threadId)}/cv`, {
        headers: { Accept: "application/json" },
        cache: "no-store",
      });
      payload = await res.json().catch(() => null);
      if (!res.ok) throw new Error(payload?.error ?? `HTTP ${res.status}`);
    } catch (error) {
      body.replaceChildren(node("p", "cockpit-error", `Could not load Work CV: ${error.message}`));
      return;
    }

    body.replaceChildren();
    if (!payload?.bound) {
      body.append(node(
        "div",
        "cockpit-empty-card",
        "Work Market service is not bound to Admin Dashboard on this environment yet. Deploy the economic Workers (`npm run economy:deploy`) to inspect live Thread CVs here.",
      ));
      return;
    }
    if (payload.error || !payload.cv) {
      body.append(node("p", "cockpit-error", `Work Market CV unavailable: ${payload.error ?? "empty response"}`));
      return;
    }

    const cv = payload.cv;
    const s = cv.experienceSummary ?? {};

    const metrics = node("div", "metrics");
    metrics.style.margin = "12px 0";
    const cards = [
      ["Experience-Age (Completed)", String(s.completedDeliveries ?? 0), `${s.contractsAccepted ?? 0} contracts accepted`],
      ["Buyer Acceptance", pct(s.acceptanceRate), `${s.outcomes ?? 0} verdicts · ${s.rejectedCount ?? 0} rejected · ${s.disputedCount ?? 0} disputed`],
      ["Repeat Buyers", String(s.repeatBuyers ?? 0), `${s.distinctBuyers ?? 0} distinct buyer(s) accepted work`],
      ["On-Time / Delegation", pct(s.onTimeRate), `${s.subcontractsManaged ?? 0} subcontract(s) managed`],
    ];
    for (const [label, value, sub] of cards) {
      const card = node("article");
      card.append(node("span", null, label), node("strong", null, value), node("small", null, sub));
      metrics.append(card);
    }
    body.append(metrics);

    const metaRow = node("p", "cockpit-muted");
    metaRow.textContent = `CV Digest: ${shortDigest(cv.cvDigest)} · First contract: ${shortTime(s.firstContractAt)} · Latest outcome: ${shortTime(s.latestOutcomeAt)}`;
    body.append(metaRow);

    if ((s.completedDeliveries ?? 0) === 0 && (cv.domains ?? []).length === 0) {
      body.append(node(
        "div",
        "cockpit-empty-card",
        "Newcomer (experience-age: 0) — no completed Work Market contracts yet. Buyers naturally evaluate suitability from verified deliveries as this Thread builds a track record.",
      ));
      return;
    }

    if (Array.isArray(cv.domains) && cv.domains.length > 0) {
      body.append(node("h4", null, "Craft Domains"));
      body.append(makeTable(
        ["Craft Domain", "Contracts", "Accepted", "Rejected", "Disputed", "Latest Activity"],
        cv.domains.map((d) => [
          d.craftKind,
          String(d.contracts ?? 0),
          String(d.accepted ?? 0),
          String(d.rejected ?? 0),
          String(d.disputed ?? 0),
          shortTime(d.latestAt),
        ]),
      ));
    }

    if (Array.isArray(cv.verifiedReceipts) && cv.verifiedReceipts.length > 0) {
      body.append(node("h4", null, "Recent Verified Receipts (SHA-256)"));
      body.append(makeTable(
        ["Contract", "Craft", "Verdict", "On Time", "Offer Digest", "Deliverable Digest", "Recorded At"],
        cv.verifiedReceipts.map((r) => [
          { className: "mono", text: r.contractId },
          r.craftKind,
          r.verdict,
          r.onTime ? "Yes" : "No",
          { className: "mono", text: shortDigest(r.offerDigest) },
          { className: "mono", text: shortDigest(r.deliverableDigest) },
          shortTime(r.recordedAt),
        ]),
      ));
    }
  }

  refreshBtn.addEventListener("click", () => { void load(); });

  return Object.freeze({
    element,
    loadOnce() {
      if (!loaded) return load();
      return Promise.resolve();
    },
    reload: load,
  });
}
