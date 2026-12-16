// Birth Center pending-births list, polling, Family & Place inspector, and batch submission controller.
import { setBlockingButtonState, setRefreshButtonState, setWaitingContent } from "./fa-icons.js";
import { countryFlag, rememberPendingBirth, threadBirthplaceText } from "./thread-label-cache.js";
import { createBirthCenterMapController } from "./birth-center-map.js";
import {
  birthCenterSummaryText,
  birthStage,
  computeBirthPollIntervalMs,
  elapsedText,
  human,
  isActiveBirth,
  pendingStatusText,
} from "./thread-population-model.mjs";
import { badge, renderBirthCenterTopSummary, threadIdCopyButton } from "./thread-population-table.js";

const $ = (selector) => document.querySelector(selector);

export function createBirthCenterController({
  isBirthCenterActive,
  isThreadsActive,
  onHoldOperatorMode,
  onReloadPopulation,
}) {
  const birthForm = $("#thread-birth-form");
  const birthLocation = $("#thread-birth-location");
  const birthMap = $("#thread-birth-map");
  const birthMapShell = $(".thread-birth-map-shell");
  const birthMapSelection = $("#thread-birth-map-selection");
  const birthSearchResults = $("#thread-birth-search-results");
  const birthRandomLocation = $("#thread-birth-location-random");
  const birthPending = $("#thread-birth-pending");
  const birthPendingCount = $("#thread-birth-pending-count");
  const birthPendingRefresh = $("#thread-birth-pending-refresh");
  const birthShowCancelled = $("#thread-birth-show-cancelled");
  const birthResult = $("#thread-birth-result");
  const birthSubmit = $("#thread-birth-submit");

  let pendingBirthSnapshot = [];
  let pendingBirthTimer = null;
  let pendingBirthNextCursor = null;
  let birthCenterInitialized = false;
  let birthLoading = false;

  function selectedBirthSex() {
    return birthForm.querySelector('input[name="sex"]:checked')?.value ?? "";
  }

  function selectedBirthCount() {
    const value = Number(birthForm.querySelector('input[name="birth-count"]:checked')?.value ?? 1);
    return [1, 3, 5, 11].includes(value) ? value : 1;
  }

  const mapController = createBirthCenterMapController({
    birthMap,
    birthMapShell,
    birthLocation,
    birthMapSelection,
    birthSearchResults,
    birthRandomLocation,
    birthSubmit,
    getSelectedBirthCount:selectedBirthCount,
    getPendingBirths:() => pendingBirthSnapshot,
  });

  function stopPendingPolling() {
    if (pendingBirthTimer !== null) window.clearTimeout(pendingBirthTimer);
    pendingBirthTimer = null;
  }

  function schedulePendingPoll() {
    stopPendingPolling();
    if (!isBirthCenterActive() || document.hidden) return;
    const interval = computeBirthPollIntervalMs(pendingBirthSnapshot);
    if (interval === null) return;
    pendingBirthTimer = window.setTimeout(async () => {
      pendingBirthTimer = null;
      if (!isBirthCenterActive() || document.hidden) return;
      await loadPendingBirths({ quiet:true });
    }, interval);
  }

  function renderPendingBirths(births) {
    for (const birth of births) rememberPendingBirth(birth);
    pendingBirthSnapshot = births;
    birthPending.replaceChildren();
    birthPendingCount.textContent = births.length === 0 ? "" : String(births.length);
    if (births.length === 0) {
      const empty = document.createElement("span");
      empty.className = "thread-birth-pending-empty";
      empty.textContent = "No lifecycle births on this page.";
      birthPending.append(empty);
    } else {
      for (const birth of births) {
        const row = document.createElement("article");
        row.className = "thread-birth-pending-row";
        row.classList.toggle("stale", birth.stale === true);
        const copy = document.createElement("div");
        copy.className = "thread-birth-pending-copy";
        const known = birth.threadId ? rememberPendingBirth(birth) : null;
        const birthplace = threadBirthplaceText(known) ?? birth.location?.replace("/", ", ") ?? null;
        const flag = countryFlag(known?.birthLocation?.countryCode);
        const heading = document.createElement("strong");
        heading.textContent = birth.name ?? birthplace ?? "Selecting identity…";
        heading.title = [birth.name, birthplace ? "Born " + birthplace : null, birth.threadId].filter(Boolean).join(" · ");
        const meta = document.createElement("span");
        meta.textContent = [
          birthplace && birth.name ? [flag, birthplace].filter(Boolean).join(" ") : null,
          birth.sex ? human(birth.sex) : "Sex not yet established",
          pendingStatusText(birth),
          "started " + elapsedText(birth.createdAt),
          (["in-world", "unpresented", "stillborn", "failed"].includes(birthStage(birth)) ? "last recorded " : "last update ") + elapsedText(birth.updatedAt),
        ].filter(Boolean).join(" · ");
        copy.append(heading, meta);
        if (birth.stale === true) {
          const stale = document.createElement("span");
          stale.className = "thread-birth-stale-reason";
          stale.textContent = `${human(birth.classification ?? "stale")} · ${birth.staleReason ?? "Birth has stopped making progress."}`;
          copy.append(stale);
        }
        if (birth.abandonReason) {
          const reason = document.createElement("span");
          reason.className = "thread-birth-stale-reason";
          reason.textContent = "Abandoned: " + birth.abandonReason;
          copy.append(reason);
        }
        if (birth.error) {
          const failure = document.createElement("span");
          failure.className = "thread-birth-stale-reason";
          failure.textContent = [birth.failureCode, birth.error].filter(Boolean).join(" · ");
          copy.append(failure);
        }
        if (birth.threadId) {
          const id = threadIdCopyButton(birth.threadId);
          id.classList.add("thread-birth-thread-id");
          copy.append(id);
        } else if (birth.requestId) {
          const id = document.createElement("small");
          id.className = "mono";
          id.textContent = birth.requestId;
          copy.append(id);
        }
        const statuses = document.createElement("div");
        statuses.className = "thread-birth-pending-status";
        const stage = birthStage(birth);
        const stageBadge = badge(pendingStatusText(birth));
        stageBadge.classList.add("thread-birth-stage-badge", `stage-${stage}`);
        if (!["in-world", "unpresented", "stillborn", "failed"].includes(stage)) stageBadge.classList.add("thread-pending-throb");
        statuses.append(stageBadge);
        if (birth.stale === true) statuses.append(badge("stale", "failed"));
        if (birth.requestId) {
          const inspect = document.createElement("a");
          inspect.className = "button-link secondary thread-birth-investigate";
          inspect.href = "/life?birth=" + encodeURIComponent(birth.requestId);
          inspect.textContent = "Inspect life →";
          statuses.append(inspect);

          const details = document.createElement("details");
          const summary = document.createElement("summary");
          summary.textContent = "Family & Place";
          details.append(summary);
          const content = document.createElement("div");
          content.className = "thread-birth-family-detail";
          details.append(content);
          let loaded = false;
          details.addEventListener("toggle", async () => {
            if (!details.open || loaded) return;
            loaded = true;
            content.textContent = "Reading pinned birth…";
            try {
              const id = encodeURIComponent(birth.requestId);
              const response = await fetch("/api/threads/births/" + id, { cache:"no-store" });
              const payload = await response.json();
              if (!response.ok || !payload?.birth) throw Error(payload?.detail ?? "Birth unavailable");
              const p = payload.birth.parentage;
              if (p) {
                const siblingText = (p.household?.siblings ?? []).map((item) =>
                  [item.name, item.sex, item.relativeAge, item.gapYears + "y gap"].filter(Boolean).join(" · "));
                const lines = [
                  "Mother: " + [p.mother?.name, p.mother?.originLabel, p.mother?.birthDecade].filter(Boolean).join(" · "),
                  "Father: " + [p.father?.name, p.father?.originLabel, p.father?.birthDecade].filter(Boolean).join(" · "),
                  "Couple: " + (p.mixed ? "mixed origin" : "same origin") + " · mixedParentShare " + p.mixedParentShare,
                  "Child naming: " + (p.childGivenNameTradition?.originLabel ?? "—"),
                  "Caregivers: " + (p.household?.caregivers ?? []).join(", "),
                  "Siblings: " + (siblingText.join("; ") || "none"),
                ];
                content.textContent = lines.join("\n");
              } else content.textContent = "Historical birth: family details unavailable.";
              if (payload.birth.placeVersion) {
                const placeButton = document.createElement("button");
                placeButton.type = "button";
                placeButton.textContent = "View pinned Place";
                placeButton.addEventListener("click", async () => {
                  placeButton.disabled = true;
                  try {
                    const res = await fetch("/api/threads/births/" + id + "/place", { cache:"no-store" });
                    const body = await res.json();
                    if (!res.ok || !body?.place) throw Error(body?.detail ?? "Place unavailable");
                    const authored = body.place.authored;
                    const pre = document.createElement("pre");
                    pre.textContent = JSON.stringify({
                      placeKey:body.place.key,
                      version:body.place.version,
                      originGroups:authored.originGroups,
                      couples:authored.couples,
                      mixedParentShare:authored.mixedParentShare,
                      householdPatterns:authored.householdPatterns,
                    }, null, 2);
                    content.append(pre);
                  } catch (error) {
                    content.append(document.createTextNode(String(error.message ?? error)));
                  }
                });
                content.append(placeButton);
              }
            } catch (error) {
              content.textContent = String(error.message ?? error);
            }
          });
          statuses.append(details);
          if (isActiveBirth(birth)
            || (birth?.status === "failed" && (birth?.failureRetryable === true
              || (birth.failureRetryable === false && !birth.threadId)))) {
            for (const action of ["resume", "abandon"]) {
              if (action === "resume" && !(birth.status === "failed" && birth.failureRetryable !== false)) continue;
              const button = document.createElement("button");
              button.type = "button";
              button.textContent = action === "resume" ? "Resume" : "Abandon";
              button.addEventListener("click", async () => {
                let reason = null;
                if (action === "abandon") {
                  reason = window.prompt("Why abandon this birth?");
                  if (!reason?.trim()) return;
                }
                button.disabled = true;
                try {
                  const response = await fetch(
                    "/api/threads/births/" + encodeURIComponent(birth.requestId) + "/" + action,
                    {
                      method:"POST",
                      headers:{ "Content-Type":"application/json" },
                      body:JSON.stringify(action === "abandon" ? { reason } : {}),
                    },
                  );
                  const payload = await response.json();
                  if (!response.ok) throw Error(payload?.detail ?? payload?.error ?? "Birth action failed");
                  await loadPendingBirths();
                } catch (error) {
                  window.alert(String(error.message ?? error));
                } finally {
                  button.disabled = false;
                }
              });
              statuses.append(button);
            }
          }
        }
        row.append(copy, statuses);
        birthPending.append(row);
      }
    }
    mapController.renderPipelineMarkers();
    if (isBirthCenterActive()) {
      renderBirthCenterTopSummary(pendingBirthSnapshot);
      $("#chain-summary").textContent = birthCenterSummaryText(pendingBirthSnapshot);
    }
  }

  async function loadPendingBirths({ quiet = false, older = false } = {}) {
    if (!quiet) {
      setRefreshButtonState(birthPendingRefresh, true, {
        tooltip:"Refresh births",
        busyTooltip:"Reading Birth Center",
      });
    }
    try {
      const query = new URLSearchParams({ limit:"32" });
      if (birthShowCancelled.checked) query.set("all", "1");
      if (older && pendingBirthNextCursor) query.set("after", pendingBirthNextCursor);
      const response = await fetch("/api/threads/births?" + query, { cache:"no-store" });
      const payload = await response.json();
      if (!response.ok || !Array.isArray(payload?.births)) {
        throw Error(payload?.detail ?? payload?.error ?? "Birth list unavailable");
      }
      pendingBirthNextCursor = payload.nextCursor ?? null;
      renderPendingBirths(older ? [...pendingBirthSnapshot, ...payload.births] : payload.births);
      if (pendingBirthNextCursor) {
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = "Older births";
        button.addEventListener("click", () => void loadPendingBirths({ older:true }));
        birthPending.append(button);
      }
      schedulePendingPoll();
    } catch (error) {
      if (!quiet) birthPending.textContent = "Births unavailable: " + String(error.message ?? error);
    } finally {
      if (!quiet) setRefreshButtonState(birthPendingRefresh, false, { tooltip:"Refresh births" });
    }
  }

  async function loadBirthCenter() {
    if (!isBirthCenterActive() || birthLoading) return;
    birthLoading = true;
    onHoldOperatorMode();
    setRefreshButtonState($("#refresh-button"), true, {
      tooltip:"Refresh Birth Center",
      busyTooltip:"Refreshing Birth Center",
    });
    setWaitingContent($("#chain-summary"), "Reading durable Birth Center progress and birthplace catalog");
    try {
      if (!birthCenterInitialized) {
        mapController.syncBirthMode();
        birthCenterInitialized = true;
      }
      schedulePendingPoll();
      await Promise.all([loadPendingBirths(), mapController.loadBirthplaces()]);
      mapController.renderPipelineMarkers();
      renderBirthCenterTopSummary(pendingBirthSnapshot);
      $("#chain-summary").textContent = birthCenterSummaryText(pendingBirthSnapshot);
    } catch (error) {
      $("#chain-summary").textContent = `Birth Center unavailable: ${error instanceof Error ? error.message : String(error)}`;
    } finally {
      birthLoading = false;
      setRefreshButtonState($("#refresh-button"), false, { tooltip:"Refresh Birth Center" });
    }
  }

  function renderBirthBatchProgress({ total, accepted, failed }) {
    birthResult.classList.toggle("failed", failed > 0);
    birthResult.textContent = failed === 0
      ? `${accepted} of ${total} birth${total === 1 ? "" : "s"} started. Progress appears below.`
      : `${accepted} started · ${failed} failed to start.`;
  }

  async function submitBirth(event) {
    event.preventDefault();
    if (birthSubmit.disabled) return;
    const locationInput = birthLocation.value.trim();
    const selectedBirthplace = mapController.getSelectedBirthplace();
    if (locationInput !== "" && selectedBirthplace?.displayName !== locationInput) {
      birthResult.classList.add("failed");
      birthResult.textContent = "Choose a normalized birthplace from the search results, or use Random Location.";
      return;
    }
    const location = selectedBirthplace ?? null;
    const count = selectedBirthCount();
    const sex = selectedBirthSex();
    const requestedAt = new Date().toISOString();
    const requests = Array.from({ length:count }, () => ({
      requestId:`admin_birth_${crypto.randomUUID().replaceAll("-", "")}`,
      requestedAt,
      place:location === null ? null : location.country + "/" + location.city,
      sex:sex === "" ? null : sex,
    }));

    const submitLabel = count === 1 ? "Birth Thread" : `Birth ${count} Threads`;
    setBlockingButtonState(birthSubmit, true, {
      label:submitLabel,
      tooltip:submitLabel,
      busyLabel:"Starting",
      busyTooltip:"Starting birth request",
    });
    birthResult.classList.remove("failed");
    renderBirthBatchProgress({ total:count, accepted:0, failed:0 });

    let accepted = 0;
    let failed = 0;
    await Promise.all(requests.map(async (request) => {
      try {
        const response = await fetch("/api/threads/births", {
          method:"POST",
          headers:{ Accept:"application/json", "content-type":"application/json" },
          body:JSON.stringify(request),
        });
        const payload = await response.json().catch(() => null);
        if (!response.ok || payload?.ok !== true || !payload.birth) {
          throw new Error(payload?.detail ?? payload?.error ?? `HTTP ${response.status}`);
        }
        accepted += 1;
      } catch {
        failed += 1;
      } finally {
        renderBirthBatchProgress({ total:count, accepted, failed });
      }
    }));

    setBlockingButtonState(birthSubmit, false, {
      label:submitLabel,
      tooltip:submitLabel,
    });
    mapController.syncBirthMode();
    void loadPendingBirths();
    if (isThreadsActive()) void onReloadPopulation();
  }

  document.addEventListener("visibilitychange", () => {
    if (document.hidden) stopPendingPolling();
    else if (isBirthCenterActive() && pendingBirthSnapshot.some(isActiveBirth)) {
      void loadPendingBirths({ quiet:true });
    }
  });
  for (const input of birthForm.querySelectorAll('input[name="birth-count"], input[name="sex"]')) {
    input.addEventListener("change", mapController.syncBirthMode);
  }
  birthPendingRefresh.addEventListener("click", () => void loadPendingBirths());
  birthShowCancelled.addEventListener("change", () => {
    pendingBirthNextCursor = null;
    void loadPendingBirths();
  });
  birthForm.addEventListener("submit", submitBirth);

  return {
    getPendingBirths:() => pendingBirthSnapshot,
    loadBirthCenter,
    startPendingPolling:schedulePendingPoll,
    stopPendingPolling,
    summaryText:() => birthCenterSummaryText(pendingBirthSnapshot),
  };
}
