// Table rows, top summary cards, life scoreboard, and current-location map for Admin Threads & Stillborn views.
import { appearanceCoverageTopSummary } from "./appearance-coverage-ui.js";
import { bindCopyAction } from "./copy-action.js";
import { threadLifeDescription, threadLifeStatus } from "./thread-life-status.mjs";
import { faIcon } from "./fa-icons.js";
import { createThreadEditButton } from "./thread-edit-menu.js";
import {
  createThreadIdentityViewer,
  createThreadLocation,
  createThreadPortrait,
  currentThreadPlace,
} from "./thread-person-ui.js";
import {
  groupThreadsByCurrentLocation,
  mountWorldMap,
  renderWorldCountMarkers,
  threadMapState,
} from "./world-map-ui.js";
import {
  activeBirthStageCounts,
  birthGeographyRepairs,
  elapsedText,
  healthKind,
  human,
  physicalOriginsText,
  reconciliationLabel,
  when,
} from "./thread-population-model.mjs";

const $ = (selector) => document.querySelector(selector);

export function threadIdCopyButton(threadId) {
  const control = document.createElement("button");
  control.type = "button";
  control.className = "thread-id-copy";
  bindCopyAction(control, {
    value:threadId,
    label:threadId.slice(0, 16) + "…",
    tooltip:`Copy full Thread ID: ${threadId}`,
    copiedLabel:"Copied",
    copiedTooltip:`Copied Thread ID: ${threadId}`,
    failedLabel:"Copy failed",
    failedTooltip:`Could not copy Thread ID: ${threadId}`,
    iconOnly:false,
    preventDefault:true,
    stopPropagation:true,
  });
  return control;
}

export function badge(value, kind = "started") {
  const node = document.createElement("span");
  node.className = `status status-${kind}`;
  node.textContent = human(value);
  return node;
}

function threadBirthplaceCell(identity) {
  const cell = document.createElement("td");
  cell.className = "thread-population-birthplace";
  const location = createThreadLocation(identity?.birthLocation, {
    fallback:identity?.birthPlace ?? null,
    className:"thread-population-birthplace-value",
    showText:false,
  });
  cell.title = location.title;
  if (!location.textContent) cell.textContent = "—";
  else cell.append(location);
  return cell;
}

function threadCurrentPlaceCell(location, operatorCurrentPlace, unlocatedPlace = null) {
  const cell = document.createElement("td");
  cell.className = "thread-population-current-place";
  const publicPlace = currentThreadPlace(location);
  const privatePlace = publicPlace === null && operatorCurrentPlace?.locality
    ? operatorCurrentPlace : null;
  if (publicPlace === null && privatePlace === null && unlocatedPlace !== null) {
    cell.textContent = "Unlocated";
    cell.title = `Enacted place · ${unlocatedPlace.name ?? unlocatedPlace.placeRef} · geography unknown`;
    return cell;
  }
  const label = createThreadLocation(publicPlace ?? privatePlace, {
    className:"thread-population-current-place-value",
    showText:false,
  });
  if (!label.textContent) cell.textContent = "—";
  else cell.append(label);
  if (privatePlace) cell.title = operatorCurrentPlace.specificPlace ?? "World-attested current place";
  else if (location?.establishedAt) cell.title = "Last enacted · " + when(location.establishedAt);
  return cell;
}

function actionCell(thread) {
  const cell = document.createElement("td");
  cell.className = "thread-population-actions";
  if (thread.admitted !== true) {
    cell.textContent = thread.admitted === false ? "Activity only" : "Unavailable";
    return cell;
  }
  cell.append(createThreadEditButton({
    threadId:thread.threadId,
    name:thread.identity?.name ?? null,
    iconOnly:true,
    onComplete:(spec, result) => {
      const label = thread.identity?.name ?? "Unnamed Thread";
      $("#chain-summary").textContent = spec.kind === "fid"
        && result?.state === "derivation_requested"
        ? `FIN Card reissue started for ${label} · official photo is being prepared.`
        : `${spec.label} completed for ${label}.`;
    },
  }));
  return cell;
}

export function threadRow(thread) {
  const tr = document.createElement("tr");
  tr.dataset.threadId = thread.threadId;
  const identity = thread.identity ?? {};
  if (thread.admitted === false) tr.className = "thread-population-activity-only";

  const portraitCell = document.createElement("td");
  portraitCell.className = "thread-population-portrait-cell";
  const portrait = thread.admitted === true
    ? createThreadPortrait({
      threadId:thread.threadId,
      name:identity.name,
      url:thread.portraitUrl ?? null,
      className:"thread-population-portrait",
      link:false,
    })
    : createThreadPortrait({ name:null, className:"thread-population-portrait", link:false });
  const life = thread.lifeContinuity;
  const lifeState = life === null ? "unknown" : threadLifeStatus(life);
  portrait.dataset.lifeStatus = lifeState;
  portrait.title = threadLifeDescription(lifeState, life ?? {});
  portraitCell.append(portrait);

  const person = document.createElement("td");
  const personLayout = document.createElement("div");
  personLayout.className = "thread-population-person";
  const personText = document.createElement("div");
  const link = document.createElement("button");
  link.type = "button";
  link.className = "thread-population-name thread-link";
  link.dataset.threadId = thread.threadId;
  link.textContent = thread.admitted === true
    ? identity.name ?? "Unnamed Thread"
    : thread.admitted === false ? "Activity-only ID" : "Unresolved ID";
  link.title = `Inspect ${link.textContent}`;
  const ids = document.createElement("small");
  ids.className = "thread-population-identifiers mono";
  const identityMeta = [identity.fibreIdentityNumber, identity.lifecycleStatus].filter(Boolean);
  if (identityMeta.length > 0) ids.append(document.createTextNode(`${identityMeta.join(" · ")} · `));
  ids.append(threadIdCopyButton(thread.threadId));
  personText.append(link, ids);
  personLayout.append(personText);
  person.append(personLayout);

  const ethnicity = document.createElement("td");
  ethnicity.className = "thread-population-ethnicity";
  ethnicity.textContent = physicalOriginsText(thread);
  ethnicity.title = ethnicity.textContent === "—"
    ? "No durable parental physical-origin evidence is recorded for this Thread."
    : ethnicity.textContent;
  const birthplace = threadBirthplaceCell(identity);
  const currentPlace = threadCurrentPlaceCell(thread.currentLocation, thread.operatorCurrentPlace, thread.unlocatedPlace);
  const sex = document.createElement("td");
  const recordedSex = typeof identity.sex === "string" ? identity.sex.toLowerCase() : null;
  sex.title = identity.sex ? human(identity.sex) : "Sex unknown";
  if (recordedSex === "male" || recordedSex === "female") {
    const marker = document.createElement("span");
    marker.className = "thread-population-sex";
    marker.setAttribute("role", "img");
    marker.setAttribute("aria-label", recordedSex);
    marker.title = recordedSex;
    marker.append(faIcon(recordedSex === "male" ? "mars" : "venus"));
    sex.append(marker);
  } else sex.textContent = "—";
  const birthDate = document.createElement("td");
  birthDate.textContent = identity.birthDate ?? "—";
  const health = document.createElement("td");
  health.append(badge(thread.admitted === false ? "not admitted" : thread.health, healthKind(thread.health)));
  const reconciliation = document.createElement("td");
  const reconciliationState = reconciliationLabel(thread.reconciliation);
  if (reconciliationState === "—") {
    reconciliation.append(document.createTextNode("—"));
  } else {
    const reconciliationBadge = badge(
      reconciliationState,
      thread.reconciliation?.state === "dead_letter" ? "failed" : thread.reconciliation?.state === "complete" ? "succeeded" : "retrying",
    );
    if (thread.reconciliation?.state === "pending") reconciliationBadge.classList.add("thread-pending-throb");
    reconciliation.append(reconciliationBadge);
  }
  if (thread.reconciliation?.lastError?.message) reconciliation.title = thread.reconciliation.lastError.message;
  const lastActivity = document.createElement("td");
  lastActivity.className = "time";
  lastActivity.textContent = when(thread.lastActivityAt);
  lastActivity.title = lastActivity.textContent;

  tr.append(portraitCell, person, ethnicity, birthplace, currentPlace, sex, birthDate, health, reconciliation, lastActivity, actionCell(thread));
  return tr;
}

export function stillbornRow(thread) {
  const tr = document.createElement("tr");
  tr.className = "stillborn-row";

  const identifier = document.createElement("td");
  identifier.className = "mono stillborn-thread-identifier";
  identifier.append(threadIdCopyButton(thread.threadId));

  const lastActivity = document.createElement("td");
  lastActivity.className = "time";
  lastActivity.textContent = when(thread.lastActivityAt);

  const health = document.createElement("td");
  health.append(badge("unrecoverable", "failed"));

  const meaning = document.createElement("td");
  meaning.className = "stillborn-reason";
  meaning.textContent = thread.failureMessage
    ? `${human(thread.failureCode ?? "Birth failure")} · ${thread.failureMessage} · World confirmed no Thread was admitted.`
    : thread.admitted === false
      ? "Observed in Activity, but World never admitted a recoverable Thread state."
      : "World diagnosis marked this Thread unrecoverable.";

  const action = document.createElement("td");
  action.className = "thread-population-actions";
  const raw = document.createElement("button");
  raw.type = "button";
  raw.className = "secondary";
  raw.textContent = "View Raw";
  raw.addEventListener("click", () => {
    const params = new URLSearchParams();
    params.set("kind", "thread");
    params.set("value", thread.threadId);
    params.set("mode", "raw");
    location.assign(`${location.pathname}?${params}`);
  });
  action.append(raw);
  if (thread.requestId) {
    const inspect = document.createElement("a");
    inspect.className = "button-link secondary";
    inspect.href = "/life?birth=" + encodeURIComponent(thread.requestId);
    inspect.textContent = "Inspect birth →";
    action.append(inspect);
  }

  tr.append(identifier, lastActivity, health, meaning, action);
  return tr;
}

export function renderActivitySummaryLabels() {
  $("#metric-label-records").textContent = "Records";
  $("#metric-context-records").textContent = "on this page";
  $("#metric-label-failures").textContent = "Failures";
  $("#metric-context-failures").textContent = "on this page";
  $("#metric-label-retries").textContent = "Retrying";
  $("#metric-context-retries").textContent = "on this page";
  $("#metric-view-context").textContent = "cursor-paged Activity";
}

export function renderThreadsTopSummary(summary = null) {
  $("#metric-label-records").textContent = "Threads";
  $("#metric-context-records").textContent = "admitted population";
  $("#metric-records").textContent = summary?.total ?? "—";
  $("#metric-label-failures").textContent = "Needs attention";
  $("#metric-context-failures").textContent = "authoritative health";
  $("#metric-failures").textContent = summary?.attention ?? "—";
  $("#metric-label-retries").textContent = "Dead letter";
  $("#metric-context-retries").textContent = "reconciliation";
  $("#metric-retries").textContent = summary?.deadLetter ?? "—";
  $("#metric-view").textContent = "Threads";
  $("#metric-view-context").textContent = "population / World health";
}

export function renderBirthCenterTopSummary(pendingBirthSnapshot = []) {
  const counts = activeBirthStageCounts(pendingBirthSnapshot);
  $("#metric-label-records").textContent = "Pending";
  $("#metric-context-records").textContent = "active births";
  $("#metric-records").textContent = counts.genesis + counts.developing + counts.emerging;
  $("#metric-label-failures").textContent = "Genesis";
  $("#metric-context-failures").textContent = "authoring";
  $("#metric-failures").textContent = counts.genesis;
  $("#metric-label-retries").textContent = "Developing";
  $("#metric-context-retries").textContent = "prior life";
  $("#metric-retries").textContent = counts.developing;
  $("#metric-view").textContent = "Birth Center";
  $("#metric-view-context").textContent = `${counts.emerging} emerging`;
}

export function renderAppearanceTopSummary(payload = null) {
  const summary = appearanceCoverageTopSummary(payload);
  $("#metric-label-records").textContent = "Coverage holes";
  $("#metric-context-records").textContent = "current Thread demand";
  $("#metric-records").textContent = summary.holes;
  $("#metric-label-failures").textContent = "Recalibrate";
  $("#metric-context-failures").textContent = "affected existing Threads";
  $("#metric-failures").textContent = summary.migrations;
  $("#metric-label-retries").textContent = "Lineages";
  $("#metric-context-retries").textContent = "parental evidence";
  $("#metric-retries").textContent = summary.lineages;
  $("#metric-view").textContent = "Appearance";
  $("#metric-view-context").textContent = "Population Lab / coverage";
}

export function renderStillbornTopSummary(summary = null, fallbackCount = 0) {
  $("#metric-label-records").textContent = "Stillborn";
  $("#metric-context-records").textContent = "unrecoverable observed IDs";
  $("#metric-records").textContent = summary?.stillborn ?? fallbackCount ?? "—";
  $("#metric-label-failures").textContent = "World admission";
  $("#metric-context-failures").textContent = "no recoverable person state";
  $("#metric-failures").textContent = "0";
  $("#metric-label-retries").textContent = "Repair path";
  $("#metric-context-retries").textContent = "parked / observational";
  $("#metric-retries").textContent = "—";
  $("#metric-view").textContent = "Stillborn";
  $("#metric-view-context").textContent = "unrecoverable / Activity evidence";
}

export function renderLifeScoreboard(summary = null) {
  const life = summary?.life ?? null;
  $("#thread-life-scheduled").textContent = life?.scheduled ?? "—";
  $("#thread-life-blocked").textContent = life?.blocked ?? "—";
  $("#thread-life-expired").textContent = life?.expired ?? "—";
  const count = summary?.total ?? null;
  $("#thread-life-scoreboard-context").textContent = count === null
    ? "Current World status · not a wakefulness count"
    : `${count} admitted Threads · current World status`;
  $("#thread-life-scoreboard-note").textContent = count === null
    ? "Population not available; no health status inferred."
    : life.other > 0
      ? `${life.other} additional Thread${life.other === 1 ? "" : "s"} have unarmed, overdue, unestablished or unknown continuity.`
      : "Scheduled means a current Flight Plan and a non-overdue wake. Blocked and expired lives remain visible.";
}

export function renderSummary(summary) {
  renderLifeScoreboard(summary);
  const values = {
    "thread-stat-total":summary.total,
    "thread-stat-activity-only":summary.stillborn,
    "thread-stat-female":summary.female,
    "thread-stat-male":summary.male,
    "thread-stat-unknown":summary.unknownSex,
    "thread-stat-attention":summary.attention,
    "thread-stat-dead":summary.deadLetter,
  };
  for (const [id, value] of Object.entries(values)) $(`#${id}`).textContent = value ?? 0;
  renderThreadsTopSummary(summary);
}

export function createThreadPopulationMapController({
  shell,
  mapNode,
  summaryNode,
  repairButton,
  getPopulation,
  onReloadPopulation,
}) {
  const markers = mountWorldMap(mapNode).markers;
  let popover = null;
  let closeTimer = null;

  function clearPopoverClose() {
    if (closeTimer !== null) window.clearTimeout(closeTimer);
    closeTimer = null;
  }

  function hidePopover() {
    clearPopoverClose();
    if (popover) popover.hidden = true;
  }

  function schedulePopoverClose() {
    clearPopoverClose();
    closeTimer = window.setTimeout(hidePopover, 2000);
  }

  function ensurePopover() {
    if (popover) return popover;
    popover = document.createElement("div");
    popover.className = "thread-map-popover";
    popover.hidden = true;
    popover.addEventListener("pointerenter", clearPopoverClose);
    popover.addEventListener("pointerleave", schedulePopoverClose);
    shell.append(popover);
    return popover;
  }

  function showPopover(location, marker) {
    clearPopoverClose();
    const box = ensurePopover();
    const heading = document.createElement("div");
    heading.className = "thread-map-popover-head";
    const title = document.createElement("strong");
    title.append(createThreadLocation(location.place));
    const count = document.createElement("span");
    count.textContent = [
      location.activeCount > 0 ? `${location.activeCount} active` : null,
      location.frozenSituatedCount > 0 ? `${location.frozenSituatedCount} frozen · situated` : null,
      location.transitionCount > 0 ? `${location.transitionCount} transitioning` : null,
      location.awaitingLivedNowCount > 0 ? `${location.awaitingLivedNowCount} awaiting LivedNow` : null,
    ].filter(Boolean).join(" · ") || `${location.count} Thread${location.count === 1 ? "" : "s"}`;
    heading.append(title, count);

    const population = getPopulation();
    const faces = document.createElement("div");
    faces.className = "thread-map-faces";
    for (const threadId of location.threadIds) {
      const thread = population.find((candidate) => candidate.threadId === threadId);
      if (!thread) continue;
      const state = threadMapState(thread);
      const situatedAt = (thread.operatorCurrentPlace ?? thread.currentLocation)?.establishedAt
        ? " · situation " + elapsedText((thread.operatorCurrentPlace ?? thread.currentLocation).establishedAt)
        : "";
      const stateLabel = state.kind === "active"
        ? "active"
        : state.kind === "frozen_situated"
          ? "frozen · situated"
          : state.kind === "awaiting_lived_now"
            ? "frozen · awaiting LivedNow"
            : state.kind === "active_unsituated"
              ? "active · situation missing"
              : state.lifecycle;
      faces.append(createThreadIdentityViewer({
        threadId,
        name:thread.identity?.name ?? threadId,
        url:thread.portraitUrl ?? null,
        compact:true,
        className:"thread-map-person map-state-" + state.kind,
        title:stateLabel + situatedAt,
      }));
    }

    box.replaceChildren(heading, faces);
    box.hidden = false;
    const markerRect = marker.getBoundingClientRect();
    const shellRect = shell.getBoundingClientRect();
    const rect = box.getBoundingClientRect();
    const gap = 8;
    let left = markerRect.left - shellRect.left + markerRect.width / 2 - rect.width / 2;
    left = Math.max(8, Math.min(left, shell.clientWidth - rect.width - 8));
    let top = markerRect.bottom - shellRect.top + gap;
    if (markerRect.bottom + gap + rect.height > window.innerHeight - 8) {
      top = markerRect.top - shellRect.top - rect.height - gap;
    }
    box.style.left = `${Math.round(left)}px`;
    box.style.top = `${Math.round(top)}px`;
  }

  function renderRepairControl() {
    const repairs = birthGeographyRepairs(getPopulation());
    repairButton.hidden = repairs.length === 0;
    repairButton.disabled = false;
    repairButton.textContent = repairs.length === 0
      ? ""
      : `Repair ${repairs.length} map location${repairs.length === 1 ? "" : "s"}`;
    repairButton.title = repairs.length === 0
      ? ""
      : "Restore malformed birth geography only where World already resolved one unambiguous canonical place.";
  }

  async function repairBatch() {
    const repairs = birthGeographyRepairs(getPopulation());
    if (repairs.length === 0) return;
    repairButton.disabled = true;
    let repaired = 0;
    let failed = 0;
    const batch = Date.now().toString(36);
    for (let index = 0; index < repairs.length; index += 1) {
      const { thread, action } = repairs[index];
      try {
        const response = await fetch(`/api/threads/${encodeURIComponent(thread.threadId)}/repair`, {
          method:"POST",
          headers:{ Accept:"application/json", "content-type":"application/json" },
          body:JSON.stringify({
            action:"identity",
            operationKey:`admin_birth_geography_${batch}_${index + 1}`,
            ...(action.fixed ?? {}),
          }),
        });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        repaired += 1;
      } catch {
        failed += 1;
      }
    }
    await onReloadPopulation();
    $("#chain-summary").textContent = failed === 0
      ? `Repaired ${repaired} malformed birth location${repaired === 1 ? "" : "s"}.`
      : `Repaired ${repaired} birth locations · ${failed} still need attention.`;
  }

  function render() {
    const population = getPopulation();
    const grouped = groupThreadsByCurrentLocation(population);
    hidePopover();
    const rendered = renderWorldCountMarkers(markers, grouped.locations);
    for (const { marker, location } of rendered) {
      marker.classList.add("interactive");
      marker.addEventListener("pointerenter", () => showPopover(location, marker));
      marker.addEventListener("pointerleave", schedulePopoverClose);
    }
    if (population.length === 0) {
      summaryNode.textContent = "No admitted Threads.";
      renderRepairControl();
      return;
    }
    const places = grouped.locations.length;
    const living = population.length - grouped.retired;
    summaryNode.textContent =
      `${living} living Thread${living === 1 ? "" : "s"} · ${grouped.mapped} mapped in ${places} area${places === 1 ? "" : "s"}`
      + (grouped.active > 0 ? ` · ${grouped.active} active` : "")
      + (grouped.frozenSituated > 0 ? ` · ${grouped.frozenSituated} frozen + situated` : "")
      + (grouped.transitioning > 0 ? ` · ${grouped.transitioning} transitioning` : "")
      + (grouped.awaitingLivedNow > 0 ? ` · ${grouped.awaitingLivedNow} awaiting LivedNow` : "")
      + (grouped.activeUnsituated > 0 ? ` · ${grouped.activeUnsituated} active without situation` : "")
      + (grouped.unmapped > 0 ? ` · ${grouped.unmapped} unmapped` : "");
    renderRepairControl();
  }

  repairButton.addEventListener("click", () => void repairBatch());

  return { render };
}
