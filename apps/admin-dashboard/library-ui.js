// /library — Fibre World Library(ies) Explorer (ADR-0042).
// Inspects one or more Library catalogs (offline library-bundle.json exports or
// future live Cloudflare Library Worker /api/library/catalog) with zero staging DO reads.
import {
  KIND_LABELS,
  KIND_ORDER,
  filterLibraryWorks,
  normalizeLibraryCatalog,
  summarizeLibraryHealth,
} from "./library-model.mjs";
import { closeEvidenceDrawer, openEvidenceDrawer } from "./evidence-drawer.js";

const STORAGE_KEY = "fibre.admin.libraries.v1";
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

function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return "—";
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${bytes} B`;
}

function loadSavedLibraries() {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map(normalizeLibraryCatalog) : [];
  } catch {
    return [];
  }
}

function persistLibraries(libraries) {
  try {
    // Store metadata-heavy catalogs in sessionStorage if they fit comfortably.
    const serialized = JSON.stringify(libraries);
    if (serialized.length < 4_200_000) sessionStorage.setItem(STORAGE_KEY, serialized);
  } catch {
    // Ignore storage quota errors; catalogs remain loaded in memory for this tab.
  }
}

export function renderLibraryPage() {
  const heading = $(".page-head");
  const crumb = $(".crumbs");
  if (!heading) return;
  closeEvidenceDrawer();
  document.title = "Fibre Admin · Libraries";
  hideLegacyActivityPanels();
  if (crumb) crumb.lastElementChild.textContent = "Libraries";
  for (const link of document.querySelectorAll(".nav-item")) {
    link.classList.toggle("active", link.getAttribute("href") === "/library");
  }

  let libraries = loadSavedLibraries();
  let activeLibraryId = libraries[0]?.libraryId ?? null;
  let activeKind = "all";
  let activeSource = "all";
  let sortBy = "title";
  let searchQuery = "";
  let errorMsg = null;

  heading.replaceChildren();
  const intro = el("div");
  intro.append(
    el("p", "eyebrow", "World · Media & Knowledge (ADR-0042)"),
    el("h1", null, "Libraries"),
    el("p", "lede", "Browse Thread-blind open-licence media corpora across local SQLite exports and Cloudflare D1/R2 Library services — with full provenance, grounded screenings, and licence audit logs."),
  );

  const actions = el("div", "page-actions");
  const openLabel = el("label", "primary file-button", "Open Library JSON…");
  const openInput = el("input");
  openInput.type = "file";
  openInput.accept = ".json,application/json";
  openInput.multiple = true;
  openInput.hidden = true;
  openLabel.append(openInput);
  actions.append(openLabel);
  heading.append(intro, actions);

  const surface = el("section", "cockpit-surface");
  heading.after(surface);

  function currentCatalog() {
    return libraries.find((lib) => lib.libraryId === activeLibraryId) ?? libraries[0] ?? null;
  }

  function inspectWork(catalog, work) {
    const byRef = new Map(catalog.works.map((w) => [w.ref, w]));
    const sections = [
      {
        heading: "Provenance & Admission",
        rows: [
          ["Work ref", work.ref],
          ["Edition ID", work.editionId ?? "—"],
          ["Kind", KIND_LABELS[work.kind] ?? work.kind],
          ["Source", work.source],
          ["Licence", work.license],
          ["Published", work.publishedAt ? work.publishedAt.slice(0, 10) : "Undated"],
          ["Size", formatBytes(work.size)],
          ["Byline", work.byline ?? "—"],
        ],
      },
      {
        heading: "Attribution",
        text: work.attribution || "—",
      },
    ];

    if (work.topics.length > 0) {
      sections.push({ heading: "Topics", items: [...work.topics] });
    }

    const heldLeads = work.leads.filter((l) => l.ref && byRef.has(l.ref));
    if (heldLeads.length > 0) {
      const leadBox = el("div", "ref-chips");
      for (const lead of heldLeads.slice(0, 12)) {
        const target = byRef.get(lead.ref);
        const btn = el("button", "ref-chip", `${target.title} (${target.kind})`);
        btn.type = "button";
        btn.addEventListener("click", () => inspectWork(catalog, target));
        leadBox.append(btn);
      }
      sections.push({ heading: "Linked Works in This Library", node: leadBox });
    }

    if (work.previewText) {
      const reader = el("div", "library-reader-text");
      for (const para of work.previewText.split(/\n\n+/u).filter(Boolean)) {
        reader.append(el("p", null, para));
      }
      if (work.truncated) {
        reader.append(el("p", "cockpit-muted", "Showing opening excerpt from catalog bundle; full edition bytes live in the Library store / R2."));
      }
      sections.push({
        heading: work.kind === "screening" ? "Grounded Screening Text" : "Edition Text Preview",
        node: reader,
      });
    } else if (catalog.storageKind === "cloudflare-d1-r2" && work.editionId) {
      const reader = el("div", "library-reader-text");
      reader.append(el("p", "cockpit-muted", "Loading immutable edition from R2…"));
      sections.push({
        heading: work.kind === "screening" ? "Grounded Screening Text (R2)" : "Edition Text (R2)",
        node: reader,
      });
      fetch(`/api/library/editions/${encodeURIComponent(work.editionId)}/text`, { headers: { Accept: "text/plain" } })
        .then((res) => (res.ok ? res.text() : Promise.reject(new Error(`HTTP ${res.status}`))))
        .then((text) => {
          reader.replaceChildren();
          const clipped = text.length > 12_000 ? `${text.slice(0, 12_000).trimEnd()}…` : text;
          for (const para of clipped.split(/\n\n+/u).filter(Boolean)) {
            reader.append(el("p", null, para));
          }
          if (text.length > 12_000) {
            reader.append(el("p", "cockpit-muted", `Showing first 12,000 chars of ${formatBytes(work.size)} edition from R2.`));
          }
        })
        .catch((err) => {
          reader.replaceChildren(el("p", "cockpit-error", `Could not load edition text from R2: ${err.message}`));
        });
    }

    const links = [];
    if (work.url) links.push({ label: "Open Source URL ↗", href: work.url, external: true });

    openEvidenceDrawer({
      eyebrow: `Library Work · ${work.kind}`,
      title: work.title,
      subtitle: `${catalog.name} · ${work.license}`,
      sections,
      links,
      json: { ...work, previewText: work.previewText.slice(0, 400) },
    });
  }

  function render() {
    surface.replaceChildren();
    if (errorMsg) surface.append(el("p", "cockpit-error", errorMsg));

    if (libraries.length === 0) {
      const empty = el("section", "panel cockpit-empty-card");
      empty.append(
        el("h3", null, "Load one or more Library catalog bundles"),
        el("p", null, "Media stays outside Git in .fibre/library/library.sqlite (or Cloudflare D1/R2 in staging). Export locally with npm run library:export, then open .fibre/cockpit-exports/library-bundle.json here. You can load multiple libraries side by side."),
      );
      surface.append(empty);
      return;
    }

    const catalog = currentCatalog();
    activeLibraryId = catalog.libraryId;

    // Multi-library switcher bar
    const libBar = el("div", "library-switcher-bar");
    const tabGroup = el("div", "cockpit-filter-bar");
    for (const lib of libraries) {
      const btn = el("button", lib.libraryId === activeLibraryId ? "primary" : "secondary",
        `${lib.name} (${lib.stats.totalWorks})`);
      btn.type = "button";
      btn.addEventListener("click", () => {
        activeLibraryId = lib.libraryId;
        activeKind = "all";
        activeSource = "all";
        render();
      });
      tabGroup.append(btn);
    }
    const metaRight = el("div", "library-switcher-meta");
    metaRight.append(
      el("span", "evidence-pill is-structural", catalog.storageKind),
      el("span", "cockpit-muted", catalog.exportedAt ? `exported ${catalog.exportedAt.slice(0, 16).replace("T", " ")}Z` : ""),
    );
    const removeBtn = el("button", "secondary", "Unload");
    removeBtn.type = "button";
    removeBtn.addEventListener("click", () => {
      libraries = libraries.filter((l) => l.libraryId !== activeLibraryId);
      activeLibraryId = libraries[0]?.libraryId ?? null;
      persistLibraries(libraries);
      closeEvidenceDrawer();
      render();
    });
    metaRight.append(removeBtn);
    libBar.append(tabGroup, metaRight);
    surface.append(libBar);

    // KPI Summary Strip
    const health = summarizeLibraryHealth(catalog);
    const kpis = el("div", "pulse-kpis");
    for (const [label, value] of [
      ["Total Works", String(health.totalWorks)],
      ["Media Kinds", `${health.kindCount} kinds · ${health.sourceCount} sources`],
      ["Corpus Size", `${health.totalMb.toFixed(2)} MB`],
      ["Grounded Screenings", String(health.screenings)],
      ["Open-Licence Verified", `${health.openLicencePct}%`],
      ["Rejected (Fail-Closed)", String(health.rejectedFetches)],
    ]) {
      const card = el("div", "pulse-kpi");
      card.append(el("span", null, label), el("strong", null, value));
      kpis.append(card);
    }
    surface.append(kpis);

    // Filter & Search Panel
    const catalogPanel = el("section", "panel");
    const panelHead = el("div", "panel-head");
    const headCopy = el("div");
    const filtered = filterLibraryWorks(catalog, {
      kind: activeKind,
      source: activeSource,
      query: searchQuery,
      sort: sortBy,
    });
    headCopy.append(
      el("h2", null, `Catalogue (${filtered.length} of ${catalog.works.length})`),
      el("p", null, "Click any work to read its grounded screening or edition preview, provenance, and linked works."),
    );

    const controls = el("div", "library-controls");
    const searchInput = el("input", "library-search-input");
    searchInput.type = "search";
    searchInput.placeholder = "Search title, author, topic, or text…";
    searchInput.value = searchQuery;
    searchInput.addEventListener("input", () => {
      searchQuery = searchInput.value;
      renderTableOnly();
    });

    const sourceSelect = el("select", "library-select");
    sourceSelect.append(new Option("All sources", "all"));
    for (const [src, count] of Object.entries(catalog.stats.worksBySource).sort((a, b) => b[1] - a[1])) {
      sourceSelect.append(new Option(`${src} (${count})`, src));
    }
    sourceSelect.value = activeSource;
    sourceSelect.addEventListener("change", () => { activeSource = sourceSelect.value; render(); });

    const sortSelect = el("select", "library-select");
    for (const [val, lbl] of [
      ["title", "Sort: Title A–Z"],
      ["newest", "Sort: Newest"],
      ["size_desc", "Sort: Largest"],
      ["size_asc", "Sort: Shortest"],
    ]) {
      sortSelect.append(new Option(lbl, val));
    }
    sortSelect.value = sortBy;
    sortSelect.addEventListener("change", () => { sortBy = sortSelect.value; render(); });

    controls.append(searchInput, sourceSelect, sortSelect);
    panelHead.append(headCopy, controls);

    const body = el("div", "cockpit-panel-body");

    // Kind filter pills
    const kindBar = el("div", "cockpit-filter-bar compact");
    const presentKinds = KIND_ORDER.filter((k) => (catalog.stats.worksByKind[k] ?? 0) > 0);
    for (const k of ["all", ...presentKinds]) {
      const count = k === "all" ? catalog.works.length : catalog.stats.worksByKind[k];
      const lbl = k === "all" ? `All (${count})` : `${KIND_LABELS[k] ?? k} (${count})`;
      const btn = el("button", activeKind === k ? "primary" : "secondary", lbl);
      btn.type = "button";
      btn.addEventListener("click", () => { activeKind = k; render(); });
      kindBar.append(btn);
    }
    body.append(kindBar);

    const tableWrap = el("div", "table-wrap library-table-wrap");
    body.append(tableWrap);
    catalogPanel.append(panelHead, body);
    surface.append(catalogPanel);

    function renderTableOnly() {
      const rows = filterLibraryWorks(catalog, {
        kind: activeKind,
        source: activeSource,
        query: searchQuery,
        sort: sortBy,
      });
      headCopy.firstChild.textContent = `Catalogue (${rows.length} of ${catalog.works.length})`;
      tableWrap.replaceChildren();
      if (rows.length === 0) {
        tableWrap.append(el("p", "cockpit-muted", "No works match the current filters."));
        return;
      }
      const table = el("table", "library-table");
      const thead = el("thead");
      const hr = el("tr");
      for (const h of ["Kind", "Title & Topics", "Source", "Licence", "Size", "Published"]) {
        hr.append(el("th", null, h));
      }
      thead.append(hr);
      const tbody = el("tbody");
      for (const work of rows) {
        const tr = el("tr", "library-work-row");
        const kindCell = el("td");
        kindCell.append(el("span", `evidence-pill library-kind-pill is-kind-${work.kind}`, work.kind));

        const titleCell = el("td", "library-title-cell");
        titleCell.append(el("strong", null, work.title));
        const subParts = [work.byline, work.topics.slice(0, 3).join(" · ")].filter(Boolean);
        if (subParts.length) titleCell.append(el("small", "library-row-sub", subParts.join(" — ")));

        const srcCell = el("td", "library-mono-cell", work.source);
        const licCell = el("td");
        licCell.append(el("span", `evidence-pill ${work.openLicense ? "is-behavioral" : "is-chain-red"}`, work.license));
        const sizeCell = el("td", "library-mono-cell", formatBytes(work.size));
        const pubCell = el("td", "library-mono-cell", work.publishedAt ? work.publishedAt.slice(0, 10) : "—");

        tr.append(kindCell, titleCell, srcCell, licCell, sizeCell, pubCell);
        tr.addEventListener("click", () => inspectWork(catalog, work));
        tbody.append(tr);
      }
      table.append(thead, tbody);
      tableWrap.append(table);
    }

    renderTableOnly();

    // Open-Licence Fetch Audit Log (collapsible)
    if (catalog.recentFetches.length > 0) {
      const auditPanel = el("section", "panel");
      const details = el("details", "library-audit-details");
      details.append(el("summary", "library-audit-summary",
        `Open-Licence Ingest & Rejection Audit (${catalog.recentFetches.length} recent entries · ${health.rejectedFetches} rejected fail-closed)`));
      const auditWrap = el("div", "table-wrap");
      const auditTable = el("table", "chain-coupling-table");
      const ah = el("thead");
      const ahr = el("tr");
      for (const h of ["Time", "Source", "Status", "Note"]) ahr.append(el("th", null, h));
      ah.append(ahr);
      const ab = el("tbody");
      for (const row of catalog.recentFetches.slice(0, 35)) {
        const tr = el("tr", row.rejected ? "is-falsified" : null);
        tr.append(
          el("td", "library-mono-cell", row.at.slice(0, 19).replace("T", " ")),
          el("td", "library-mono-cell", row.source),
          el("td", "library-mono-cell", String(row.status)),
          el("td", null, row.note),
        );
        ab.append(tr);
      }
      auditTable.append(ah, ab);
      auditWrap.append(auditTable);
      details.append(auditWrap);
      auditPanel.append(details);
      surface.append(auditPanel);
    }
  }

  openInput.addEventListener("change", async () => {
    const files = [...(openInput.files ?? [])];
    if (files.length === 0) return;
    try {
      for (const file of files) {
        const normalized = normalizeLibraryCatalog(JSON.parse(await file.text()));
        libraries = [...libraries.filter((l) => l.libraryId !== normalized.libraryId), normalized];
        activeLibraryId = normalized.libraryId;
      }
      persistLibraries(libraries);
      errorMsg = null;
      activeKind = "all";
      activeSource = "all";
      render();
    } catch (error) {
      errorMsg = `Could not open library bundle: ${error.message}`;
      render();
    }
    openInput.value = "";
  });

  // Gracefully auto-discover a live Library service endpoint when deployed (L-1).
  fetch("/api/library/catalog", { headers: { Accept: "application/json" }, cache: "no-store" })
    .then((res) => (res.ok ? res.json() : null))
    .then((payload) => {
      if (!payload || !Array.isArray(payload.works)) return;
      const live = normalizeLibraryCatalog({ ...payload, storageKind: payload.storageKind ?? "cloudflare-d1-r2" });
      libraries = [live, ...libraries.filter((l) => l.libraryId !== live.libraryId)];
      if (!activeLibraryId) activeLibraryId = live.libraryId;
      render();
    })
    .catch(() => {});

  render();
}
