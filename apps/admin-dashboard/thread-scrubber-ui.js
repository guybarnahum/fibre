// Synchronized Life & Body Scrubber for the Unified Thread Dossier (/thread/:id).
// Clicking any recorded moment drops a vertical hairline across every Body/Knowing/Ambience
// sparkline and displays the closest pre-decision atMoments snapshot (1s before choice).
import {
  AMBIENCE_STATES,
  BODY_STATES,
  LEARNING_STATES,
  presentStates,
  sparkPoints,
} from "./thread-body-model.mjs";
import { recordedLifeMoments } from "./life-causes-model.mjs";
import { knownThreadLabel } from "./thread-label-cache.js";
import { shortHandle } from "./ref-display.mjs";

const SVG_NS = "http://www.w3.org/2000/svg";
const SPARK_W = 240;
const SPARK_H = 42;

function el(tag, className = null, text = null) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== null) node.textContent = String(text);
  return node;
}
function svgEl(tag, attrs = {}) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
  return node;
}
const fixed = (v) => (v === null || v === undefined ? "—" : Number(v).toFixed(2));
const hhmm = (at) => {
  const ms = Date.parse(at ?? "");
  return Number.isFinite(ms) ? new Date(ms).toISOString().slice(11, 16) : "—";
};

function findClosestSnapshot(atMoments, targetIso) {
  const targetMs = Date.parse(targetIso ?? "");
  if (!Number.isFinite(targetMs) || !Array.isArray(atMoments) || atMoments.length === 0) return null;
  let best = null;
  let bestDiff = Infinity;
  for (const snap of atMoments) {
    const ms = Date.parse(snap?.at ?? "");
    if (!Number.isFinite(ms)) continue;
    const diff = Math.abs(targetMs - ms);
    if (diff < bestDiff) {
      bestDiff = diff;
      best = snap;
    }
  }
  return bestDiff <= 15 * 60_000 ? best : null;
}

export function createLifeBodyScrubberPanel(threadId) {
  const host = el("section", "thread-scrubber");
  const head = el("div", "thread-person-section-head");
  head.append(
    el("h3", null, "Synchronized Life & Body Scrubber"),
    el("span", null, "On demand · click any moment to align Body curves & inspect 1s-before choice state"),
  );
  const bodyWrap = el("div", "scrubber-body");
  bodyWrap.append(el("p", "cockpit-muted", "Open this tab to load the Thread's recorded moments and 24h Body curves."));
  host.append(head, bodyWrap);

  let loaded = false;

  async function loadOnce() {
    if (loaded) return;
    loaded = true;
    bodyWrap.replaceChildren(el("p", "thread-loading", "Loading synchronized Life & Body timeline…"));
    try {
      const [obsRes, bodyRes] = await Promise.all([
        fetch(`/api/threads/${encodeURIComponent(threadId)}/observatory`, { headers: { Accept: "application/json" }, cache: "no-store" }),
        fetch(`/api/threads/${encodeURIComponent(threadId)}/observatory?view=body`, { headers: { Accept: "application/json" }, cache: "no-store" }),
      ]);
      const obsPayload = await obsRes.json().catch(() => null);
      const bodyPayload = await bodyRes.json().catch(() => null);
      if (!obsRes.ok || !obsPayload?.observatory) throw new Error(obsPayload?.error?.code ?? `Observatory HTTP ${obsRes.status}`);
      if (!bodyRes.ok || !bodyPayload?.observatory?.body) throw new Error(bodyPayload?.error?.code ?? `Body HTTP ${bodyRes.status}`);

      renderScrubber(bodyWrap, {
        threadId,
        observatory: obsPayload.observatory,
        body: bodyPayload.observatory.body,
      });
    } catch (error) {
      loaded = false;
      bodyWrap.replaceChildren(el("p", "thread-empty-note", `Could not load Life & Body scrubber: ${error.message}`));
    }
  }

  return { element: host, loadOnce };
}

function renderScrubber(container, { threadId, observatory, body }) {
  const series = Array.isArray(body.series) ? body.series : [];
  const fromIso = series[0]?.at;
  const toIso = series.at(-1)?.at;
  const fromMs = Date.parse(fromIso ?? "");
  const toMs = Date.parse(toIso ?? "");
  const span = Number.isFinite(fromMs) && Number.isFinite(toMs) && toMs > fromMs ? toMs - fromMs : 1;

  const states = [
    ...BODY_STATES.slice(0, 4),
    ...presentStates(LEARNING_STATES, series).slice(0, 2),
    ...presentStates(AMBIENCE_STATES, series).slice(0, 2),
  ];

  const moments = recordedLifeMoments({
    livedNow: observatory.livedNow,
    memories: observatory.memories ?? [],
    encounterStories: observatory.encounterStories ?? [],
    socialOpportunities: observatory.socialOpportunities ?? [],
    socialInteractions: observatory.socialInteractions ?? [],
    threadId,
  }).slice(0, 60);

  const hairlines = [];
  const curvesGrid = el("div", "scrubber-curves");
  for (const state of states) {
    const values = series.map((pt) => pt[state.key]);
    const card = el("div", "thread-body-card");
    const box = svgEl("svg", { viewBox: `0 0 ${SPARK_W} ${SPARK_H}`, width: SPARK_W, height: SPARK_H, class: "thread-body-spark", role: "img" });
    if (state.range[0] < 0) box.append(svgEl("line", { x1: 0, x2: SPARK_W, y1: SPARK_H / 2, y2: SPARK_H / 2, class: "thread-body-zero" }));
    if (state.baselineKey) {
      const baseVals = series.map((pt) => pt[state.baselineKey] ?? null);
      box.append(svgEl("polyline", { points: sparkPoints(baseVals, { range: state.range, width: SPARK_W, height: SPARK_H }), class: "thread-body-base" }));
    }
    box.append(svgEl("polyline", { points: sparkPoints(values, { range: state.range, width: SPARK_W, height: SPARK_H }), class: "thread-body-line" }));
    const line = svgEl("line", { x1: 0, x2: 0, y1: 0, y2: SPARK_H, class: "scrubber-hairline" });
    hairlines.push(line);
    box.append(line);
    card.append(el("span", "thread-person-label", state.label), el("strong", null, fixed(values.at(-1))), box);
    curvesGrid.append(card);
  }

  const split = el("div", "scrubber-split");
  const listCol = el("div", "scrubber-timeline");
  const detailCol = el("div", "scrubber-detail");
  detailCol.append(el("p", "cockpit-muted", "Select any moment on the left to align all Body curves and inspect the pre-decision Body state."));

  const names = new Map((body.people ?? []).map((p) => [p.threadId, p.name ?? knownThreadLabel(p.threadId)?.name ?? shortHandle(p.threadId)]));
  const nameOf = (id) => {
    if (!id) return "World";
    if (id === "Visitor" || id === "World") return id;
    return names.get(id) ?? knownThreadLabel(id)?.name ?? shortHandle(id);
  };
  const buttons = [];

  function selectMoment(moment, btn) {
    for (const b of buttons) b.classList.toggle("is-selected", b === btn);
    const ms = Date.parse(moment.at ?? "");
    const inRange = Number.isFinite(ms) && Number.isFinite(fromMs) && ms >= fromMs && ms <= toMs;
    const x = inRange ? (((ms - fromMs) / span) * SPARK_W).toFixed(1) : "0";
    for (const line of hairlines) {
      line.setAttribute("x1", x);
      line.setAttribute("x2", x);
      line.classList.toggle("is-visible", inRange);
    }

    detailCol.replaceChildren();
    detailCol.append(
      el("p", "eyebrow", `${moment.kind.replaceAll("_", " ")} · ${hhmm(moment.at)} UTC`),
      el("h4", null, moment.title ?? "Recorded moment"),
    );

    const snap = findClosestSnapshot(body.atMoments, moment.at);
    const snapSection = el("div", "scrubber-box");
    snapSection.append(el("strong", null, snap ? `Pre-decision Body (at ${hhmm(snap.at)} UTC · ~1s before)` : "Pre-decision Body snapshot"));
    if (snap) {
      const kv = el("div", "drawer-kv");
      for (const [k, v] of [
        ["Mood", fixed(snap.mood)],
        ["Frustration", fixed(snap.frustration)],
        ["Battery (talk)", fixed(snap.battery)],
        ["Weariness", fixed(snap.weariness)],
        ["Novelty / Competence", `${fixed(snap.novelty)} / ${fixed(snap.competence)}`],
        ...(snap.sensoryLoad !== undefined ? [["Sensory load", fixed(snap.sensoryLoad)]] : []),
      ]) {
        const row = el("div", "drawer-kv-row");
        row.append(el("span", null, k), el("strong", null, v));
        kv.append(row);
      }
      snapSection.append(kv);
      const topPeople = Object.entries(snap.people ?? {})
        .filter(([, vals]) => typeof vals?.warmth === "number")
        .sort((a, b) => Math.abs(b[1].warmth) - Math.abs(a[1].warmth))
        .slice(0, 3);
      if (topPeople.length) {
        const ul = el("ul", "drawer-list");
        for (const [pid, vals] of topPeople) {
          ul.append(el("li", null, `${nameOf(pid)}: warmth ${fixed(vals.warmth)}, trust ${fixed(vals.trust)}, hurt ${fixed(vals.hurt)}`));
        }
        snapSection.append(ul);
      }
    } else {
      snapSection.append(el("p", "cockpit-muted", inRange
        ? "No pre-decision atMoments snapshot within 15 min of this moment (hairline still marks its position on the 24h Body curves above)."
        : "Moment falls outside the 24h Body curve window."));
    }
    detailCol.append(snapSection);

    if (moment.planned) {
      const planBox = el("div", "scrubber-box");
      planBox.append(
        el("strong", null, "Linked Flight Plan"),
        el("p", "drawer-copy", `${moment.planned.activity ?? "Activity"}${moment.planned.purpose ? ` — ${moment.planned.purpose}` : ""}`),
      );
      detailCol.append(planBox);
    }
    if (moment.experienceText) {
      const expBox = el("div", "scrubber-box");
      expBox.append(el("strong", null, "Subjective Experience"), el("p", "drawer-copy", moment.experienceText));
      detailCol.append(expBox);
    }
    if (Array.isArray(moment.dialogue) && moment.dialogue.length) {
      const dlgBox = el("div", "scrubber-box");
      dlgBox.append(el("strong", null, `Recorded dialogue (${moment.dialogue.length} beats)`));
      const ul = el("ul", "drawer-list");
      for (const beat of moment.dialogue.slice(0, 8)) {
        ul.append(el("li", null, `${nameOf(beat.speaker)}: ${beat.text}`));
      }
      dlgBox.append(ul);
      detailCol.append(dlgBox);
    }
  }

  for (const moment of moments) {
    const btn = el("button", "scrubber-moment-btn");
    btn.type = "button";
    btn.append(
      el("span", "mono scrubber-time", `${String(moment.at).slice(5, 16).replace("T", " ")}`),
      el("strong", null, moment.title ?? moment.kind),
      el("span", "scrubber-kind", moment.kind.replaceAll("_", " ")),
    );
    btn.addEventListener("click", () => selectMoment(moment, btn));
    buttons.push(btn);
    listCol.append(btn);
  }

  if (moments.length === 0) listCol.append(el("p", "cockpit-muted", "No recorded moments in the bounded Observatory snapshot."));
  split.append(listCol, detailCol);
  container.replaceChildren(curvesGrid, split);
  if (buttons[0]) selectMoment(moments[0], buttons[0]);
}
