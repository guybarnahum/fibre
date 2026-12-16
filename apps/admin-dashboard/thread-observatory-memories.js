// Autobiographical memories timeline and paginated private Journal book for Thread Observatory.
import { packJournalPages, threadJournalPresentationModel } from "./thread-journal-presentation.mjs";
import { human, memoryAgeLabel, memoryMoment } from "./thread-observatory-model.mjs";
import { disclosure, el, section } from "./thread-observatory-dom.js";

function memoryCard(memory, birthDate) {
  const card = el("article", "thread-memory-card");
  const head = el("div", "thread-memory-head");
  head.append(
    el("strong", null, memoryAgeLabel(memory, birthDate)),
    el("span", null, [memory.retentionState, memory.accessibility].filter(Boolean).map(human).join(" · ")),
  );
  card.append(head);
  if (memory.rememberedContent) card.append(el("p", "thread-memory-content", memory.rememberedContent));
  if (memory.rememberedMeaning) {
    const meaning = el("blockquote", "thread-memory-meaning");
    meaning.append(el("span", null, "What it means"), el("p", null, memory.rememberedMeaning));
    card.append(meaning);
  }
  if (Array.isArray(memory.uncertainty) && memory.uncertainty.length) {
    card.append(el("p", "thread-memory-uncertainty", `Uncertainty · ${memory.uncertainty.join(" · ")}`));
  }
  const foot = el("div", "thread-memory-foot");
  foot.append(
    el("span", null, `Salience ${Number.isFinite(memory.salience) ? Math.round(memory.salience * 100) + "%" : "—"}`),
    el("span", null, `Confidence ${Number.isFinite(memory.confidence) ? Math.round(memory.confidence * 100) + "%" : "—"}`),
    el("span", "mono", memory.memoryId ?? "memory"),
  );
  card.append(foot);
  return card;
}

export function memoriesSection(memories, birthDate, memoryError = null) {
  const records = Array.isArray(memories) ? memories : [];
  const wrap = section("Memories", records.length ? `${records.length} current autobiographical ${records.length === 1 ? "memory" : "memories"}` : null);
  wrap.id = "thread-memories";
  if (memoryError) {
    wrap.append(el("p", "thread-empty-note", `Memory view unavailable · ${memoryError}`));
    return wrap;
  }
  if (!records.length) {
    wrap.append(el("p", "thread-empty-note", "No current autobiographical memories are recorded."));
    return wrap;
  }

  const ordered = [...records].sort((left, right) => {
    const leftTime = Date.parse(memoryMoment(left) ?? "");
    const rightTime = Date.parse(memoryMoment(right) ?? "");
    if (!Number.isFinite(leftTime) && !Number.isFinite(rightTime)) return String(left.memoryId ?? "").localeCompare(String(right.memoryId ?? ""));
    if (!Number.isFinite(leftTime)) return 1;
    if (!Number.isFinite(rightTime)) return -1;
    return leftTime - rightTime;
  });

  const timeline = el("div", "thread-memory-timeline");
  timeline.setAttribute("aria-label", "Autobiographical memory timeline");
  const track = el("div", "thread-memory-track");
  track.setAttribute("role", "tablist");
  const detail = el("div", "thread-memory-selected");
  detail.setAttribute("role", "tabpanel");
  detail.tabIndex = 0;
  detail.title = "Click the left or right side to browse memories";
  const markers = [];
  let selectedIndex = -1;

  const selectMemory = (index, direction = null) => {
    if (index < 0 || index >= ordered.length || index === selectedIndex) return;
    const movement = direction ?? (selectedIndex < 0 ? null : index > selectedIndex ? "right" : "left");
    markers.forEach((marker, markerIndex) => {
      const selected = markerIndex === index;
      marker.classList.toggle("active", selected);
      marker.setAttribute("aria-selected", selected ? "true" : "false");
      marker.tabIndex = selected ? 0 : -1;
    });
    const card = memoryCard(ordered[index], birthDate);
    if (movement) card.classList.add(movement === "right" ? "slide-from-right" : "slide-from-left");
    detail.replaceChildren(card);
    selectedIndex = index;
    detail.dataset.hasPrevious = index > 0 ? "true" : "false";
    detail.dataset.hasNext = index < ordered.length - 1 ? "true" : "false";
  };

  detail.addEventListener("click", (event) => {
    if (ordered.length < 2 || selectedIndex < 0) return;
    const bounds = detail.getBoundingClientRect();
    const goRight = event.clientX >= bounds.left + bounds.width / 2;
    selectMemory(selectedIndex + (goRight ? 1 : -1), goRight ? "right" : "left");
  });
  detail.addEventListener("keydown", (event) => {
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      selectMemory(selectedIndex - 1, "left");
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      selectMemory(selectedIndex + 1, "right");
    }
  });

  ordered.forEach((memory, index) => {
    const marker = el("button", "thread-memory-marker");
    marker.type = "button";
    marker.setAttribute("role", "tab");
    marker.setAttribute("aria-selected", "false");
    marker.tabIndex = -1;
    marker.title = memory.rememberedContent ?? memory.memoryId ?? "Memory";
    marker.append(
      el("span", "thread-memory-dot"),
      el("span", "thread-memory-age", memoryAgeLabel(memory, birthDate)),
    );
    marker.addEventListener("click", () => selectMemory(index));
    markers.push(marker);
    track.append(marker);
  });

  timeline.append(track);
  wrap.append(timeline, detail);
  const requestedMemoryId = new URLSearchParams(globalThis.location?.search ?? "").get("memory");
  const requestedIndex = requestedMemoryId === null ? -1
    : ordered.findIndex((memory) => memory.memoryId === requestedMemoryId);
  selectMemory(requestedIndex >= 0 ? requestedIndex : ordered.length - 1);
  return wrap;
}

function appendJournalBlocks(host, lines) {
  let paragraph = [];
  let list = null;
  const flushParagraph = () => {
    const text = paragraph.join(" ").trim();
    paragraph = [];
    if (text) host.append(el("p", "thread-journal-prose", text));
  };
  const flushList = () => {
    if (list !== null) {
      host.append(list);
      list = null;
    }
  };
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) {
      flushParagraph();
      flushList();
      continue;
    }
    if (line.startsWith("> ")) {
      flushParagraph();
      flushList();
      host.append(el("blockquote", "thread-journal-quote", line.slice(2)));
      continue;
    }
    if (/^#{3,6}\s/u.test(line)) {
      flushParagraph();
      flushList();
      host.append(el("h5", "thread-journal-subhead", line.replace(/^#{3,6}\s+/u, "")));
      continue;
    }
    if (/^[-*]\s/u.test(line)) {
      flushParagraph();
      if (list === null) list = el("ul", "thread-journal-list");
      list.append(el("li", null, line.slice(2)));
      continue;
    }
    flushList();
    paragraph.push(line);
  }
  flushParagraph();
  flushList();
}

export function journalSection(journal, journalError = null, authorityEntries = []) {
  const model = threadJournalPresentationModel(journal, authorityEntries);
  const { profile, entries, authorityCount } = model;
  const wrap = section(
    "Journal",
    profile
      ? `${entries.length} private ${entries.length === 1 ? "entry" : "entries"} · ${authorityCount} World ${authorityCount === 1 ? "record" : "records"} · not memory`
      : null,
  );
  wrap.classList.add("thread-journal-section");
  wrap.id = "thread-journal";
  if (journalError) {
    wrap.append(el("p", "thread-empty-note", `Journal unavailable · ${journalError}`));
    return wrap;
  }
  if (journal === null || profile === null) {
    wrap.append(el(
      "p",
      "thread-empty-note",
      authorityCount > 0
        ? "World journal authority exists; no private book projection is available yet."
        : "This Thread has not started a journal yet.",
    ));
    if (authorityCount > 0) wrap.append(disclosure("World journal-entry authority", model.authorityEntries));
    return wrap;
  }

  const book = el("div", `thread-journal-book journal-${profile.presentationStyle ?? "classic"}`);
  const cover = el("header", "thread-journal-cover");
  cover.append(
    el("p", "thread-journal-kicker", "Private journal"),
    el("h4", null, profile.title),
    el("p", "thread-journal-aesthetic", profile.aestheticNote),
  );
  book.append(cover);

  const viewport = el("div", "thread-journal-viewport");
  const pages = el("div", "thread-journal-pages");
  const measure = el("div", "thread-journal-measure");
  const articles = entries.map((entry) => {
    const article = el("article", "thread-journal-entry");
    const time = el("time", "thread-journal-date");
    const date = new Date(entry.heading.replace(" · ", "T"));
    time.textContent = Number.isNaN(date.getTime())
      ? entry.heading
      : new Intl.DateTimeFormat(undefined, {
        weekday:"short", month:"short", day:"numeric", year:"numeric",
        hour:"numeric", minute:"2-digit",
      }).format(date);
    if (!Number.isNaN(date.getTime())) time.dateTime = date.toISOString();
    article.append(time);
    appendJournalBlocks(article, entry.lines);
    return article;
  });
  viewport.append(pages);
  if (articles.length === 0) {
    pages.append(el("p", "thread-empty-note", "The journal exists, but it has no entries yet."));
    book.append(viewport);
  } else {
    // One page can contain several complete reflections; an oversized one scrolls.
    const pager = el("nav", "thread-journal-pager");
    pager.setAttribute("aria-label", "Journal pages");
    const indicator = el("span", "thread-journal-page-count");
    indicator.setAttribute("aria-live", "polite");
    let groups = [];
    let current = 0;
    let initialized = false;
    const button = (label, description, destination) => {
      const control = el("button", "thread-journal-page-button", label);
      control.type = "button";
      control.title = description;
      control.setAttribute("aria-label", description);
      control.addEventListener("click", () => {
        current = destination();
        showPage();
      });
      pager.append(control);
      return control;
    };
    const first = button("«", "First page", () => 0);
    const previous = button("‹", "Previous page", () => current - 1);
    pager.append(indicator);
    const next = button("›", "Next page", () => current + 1);
    const last = button("»", "Last page", () => groups.length - 1);
    function showPage() {
      const count = groups.length;
      current = Math.max(0, Math.min(count - 1, current));
      pages.replaceChildren(...groups[current].map((index) => articles[index]));
      viewport.scrollTop = 0;
      indicator.textContent = `Page ${current + 1} of ${count}`;
      first.disabled = previous.disabled = current === 0;
      next.disabled = last.disabled = current === count - 1;
    }
    function repaginate() {
      if (!viewport.isConnected || viewport.clientHeight === 0) return;
      const wasLast = initialized && current === groups.length - 1;
      const selected = groups[current]?.[0] ?? articles.length - 1;
      measure.style.width = `${viewport.clientWidth}px`;
      measure.replaceChildren(...articles);
      const heights = articles.map((article) => article.getBoundingClientRect().height);
      groups = packJournalPages(heights, viewport.clientHeight);
      current = !initialized || wasLast ? groups.length - 1
        : Math.max(0, groups.findIndex((group) => group.includes(selected)));
      initialized = true;
      showPage();
    }
    measure.append(...articles);
    book.append(pager, viewport, measure);
    if (typeof ResizeObserver === "function") {
      new ResizeObserver(repaginate).observe(viewport);
    } else {
      window.addEventListener("resize", repaginate);
    }
    requestAnimationFrame(repaginate);
  }
  wrap.append(
    book,
    el("p", "thread-journal-note", "This book presents the Thread's admitted private reflections, not World history or autobiographical memory."),
  );
  if (authorityCount > 0) wrap.append(disclosure("World journal-entry authority", model.authorityEntries));
  return wrap;
}
