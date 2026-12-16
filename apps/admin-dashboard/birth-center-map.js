// Birth Center world map, pipeline markers, city proximity hover, GeoNames search, and location selection.
import { setWaitingContent } from "./fa-icons.js";
import { countryFlag, rememberPendingBirth, threadBirthplaceText } from "./thread-label-cache.js";
import { createThreadIdentityViewer, createThreadLocation } from "./thread-person-ui.js";
import { WORLD_MAP_BOUNDS } from "./world-map-data.js";
import {
  SVG_NS,
  catalogPlaceForLocation,
  mountWorldMap,
  renderWorldCountMarkers,
  worldMapPoint,
} from "./world-map-ui.js";
import { birthStage } from "./thread-population-model.mjs";

export function createBirthCenterMapController({
  birthMap,
  birthMapShell,
  birthLocation,
  birthMapSelection,
  birthSearchResults,
  birthRandomLocation,
  birthSubmit,
  getSelectedBirthCount,
  getPendingBirths,
}) {
  const birthMapParts = mountWorldMap(birthMap, { selection:true });
  const birthCityMarkers = document.createElementNS(SVG_NS, "g");
  const birthCompletedMarkers = document.createElementNS(SVG_NS, "g");
  const birthPipelineMarkers = document.createElementNS(SVG_NS, "g");
  birthMapParts.markers.append(birthCityMarkers, birthCompletedMarkers, birthPipelineMarkers);
  const birthMapMarker = birthMapParts.selectionMarker;

  let birthplaces = null;
  let selectedBirthplace = null;
  let birthSearchSequence = 0;
  let birthCityEntries = [];
  let birthHoverFrame = null;
  let birthHoverCoordinates = null;
  let birthMapPopover = null;
  let birthMapPopoverCloseTimer = null;

  function schedulePopoverClose() {
    if (birthMapPopoverCloseTimer !== null) clearTimeout(birthMapPopoverCloseTimer);
    birthMapPopoverCloseTimer = window.setTimeout(() => {
      if (birthMapPopover) birthMapPopover.hidden = true;
      birthMapPopoverCloseTimer = null;
    }, 1100);
  }

  function mapCoordinates(event) {
    const rect = birthMap.getBoundingClientRect();
    const x = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
    const y = Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height));
    return {
      long:(x * 360) - 180,
      lat:WORLD_MAP_BOUNDS.maxLat - (y * (WORLD_MAP_BOUNDS.maxLat - WORLD_MAP_BOUNDS.minLat)),
    };
  }

  function birthplaceForBirth(birth) {
    const canonical = birth?.requestedLocation;
    if (
      canonical && typeof canonical === "object"
      && Number.isFinite(Number(canonical.lat))
      && Number.isFinite(Number(canonical.long))
    ) {
      return {
        place:`${canonical.country}/${canonical.city}`,
        country:canonical.country,
        city:canonical.city,
        lat:Number(canonical.lat),
        long:Number(canonical.long),
      };
    }
    return catalogPlaceForLocation(birthplaces, birth?.location);
  }

  function showBirthMapPopover(location, marker) {
    if (birthMapPopoverCloseTimer !== null) clearTimeout(birthMapPopoverCloseTimer);
    birthMapPopoverCloseTimer = null;
    const popover = birthMapPopover ?? document.createElement("div");
    if (!birthMapPopover) {
      popover.className = "thread-map-popover thread-birth-map-popover";
      popover.addEventListener("pointerenter", () => {
        if (birthMapPopoverCloseTimer !== null) clearTimeout(birthMapPopoverCloseTimer);
        birthMapPopoverCloseTimer = null;
      });
      popover.addEventListener("pointerleave", schedulePopoverClose);
      birthMapShell.append(popover);
      birthMapPopover = popover;
    }
    const heading = document.createElement("div");
    heading.className = "thread-map-popover-head";
    const title = document.createElement("strong");
    title.append(createThreadLocation(location.place));
    const count = document.createElement("span");
    count.textContent = location.count + " in-world birth" + (location.count === 1 ? "" : "s");
    heading.append(title, count);
    const faces = document.createElement("div");
    faces.className = "thread-map-faces";
    for (const birth of location.births) {
      faces.append(createThreadIdentityViewer({
        threadId:birth.threadId,
        name:birth.name ?? birth.threadId,
        compact:true,
        className:"thread-map-person",
        title:"Born here · in World",
      }));
    }
    popover.replaceChildren(heading, faces);
    popover.hidden = false;
    const rect = marker.getBoundingClientRect();
    const shell = birthMapShell.getBoundingClientRect();
    const width = popover.getBoundingClientRect().width;
    const left = Math.max(
      8,
      Math.min(rect.left - shell.left + rect.width / 2 - width / 2, birthMapShell.clientWidth - width - 8),
    );
    popover.style.left = Math.round(left) + "px";
    popover.style.top = Math.round(rect.bottom - shell.top + 8) + "px";
  }

  function renderPipelineMarkers() {
    birthPipelineMarkers.replaceChildren();
    birthCompletedMarkers.replaceChildren();
    if (!Array.isArray(birthplaces)) return;
    birthMapPopover?.remove();
    birthMapPopover = null;
    if (birthMapPopoverCloseTimer !== null) clearTimeout(birthMapPopoverCloseTimer);
    birthMapPopoverCloseTimer = null;
    const visible = getPendingBirths();
    const groups = new Map();
    for (const birth of visible) {
      const place = birthplaceForBirth(birth);
      if (place === null) continue;
      if (!groups.has(place.place)) groups.set(place.place, []);
      groups.get(place.place).push({ birth, place });
    }
    const inWorld = [];
    for (const entries of groups.values()) {
      const completed = entries.filter(({ birth }) => birthStage(birth) === "in-world" && birth.threadId);
      if (completed.length) {
        const place = completed[0].place;
        inWorld.push({
          place,
          count:completed.length,
          activeCount:0,
          frozenSituatedCount:0,
          transitionCount:0,
          awaitingLivedNowCount:0,
          births:completed.map(({ birth }) => birth),
        });
      }
      const inProgress = entries.filter(({ birth }) => birthStage(birth) !== "in-world" || !birth.threadId);
      inProgress.forEach(({ birth, place }, index) => {
        const point = worldMapPoint(place.lat, place.long);
        const count = inProgress.length;
        const angle = count === 1 ? 0 : (Math.PI * 2 * index) / count;
        const spread = count === 1 ? 0 : Math.min(13, 4 + count);
        const stage = birthStage(birth);
        const circle = document.createElementNS(SVG_NS, "circle");
        circle.setAttribute("cx", (point.x + Math.cos(angle) * spread).toFixed(1));
        circle.setAttribute("cy", (point.y + Math.sin(angle) * spread).toFixed(1));
        circle.setAttribute("r", ({ genesis:5, developing:6.5, emerging:8, "in-world":9, unpresented:9 })[stage] ?? 5);
        circle.classList.add("thread-birth-stage-marker", `stage-${stage}`);
        if (["in-world", "unpresented", "stillborn", "failed"].includes(stage)) circle.classList.add("completed");
        circle.style.animationDelay = `${-(index % 5) * 180}ms`;
        const title = document.createElementNS(SVG_NS, "title");
        const known = birth.threadId ? rememberPendingBirth(birth) : null;
        const birthplace = threadBirthplaceText(known) ?? [place.city, place.country].filter(Boolean).join(", ");
        const flag = countryFlag(known?.birthLocation?.countryCode);
        title.textContent = [birth.name, [flag, birthplace].filter(Boolean).join(" "), stage, birth.threadId].filter(Boolean).join(" · ");
        circle.append(title);
        if (index === 0) {
          const city = document.createElementNS(SVG_NS, "text");
          city.classList.add("thread-birth-pipeline-label");
          city.setAttribute("x", String(point.x + 12));
          city.setAttribute("y", String(point.y - 6));
          city.textContent = place.city;
          birthPipelineMarkers.append(city);
        }
        const canonical = birth.requestedLocation;
        if (canonical?.country && canonical?.city
          && Number.isFinite(Number(canonical.lat)) && Number.isFinite(Number(canonical.long))) {
          circle.classList.add("selectable");
          circle.addEventListener("click", (event) => {
            event.stopPropagation();
            const displayName = canonical.displayName ?? canonical.city + ", " + canonical.country;
            setBirthLocation(displayName, {
              country:canonical.country,
              city:canonical.city,
              displayName,
              lat:Number(canonical.lat),
              long:Number(canonical.long),
            });
          });
        }
        birthPipelineMarkers.append(circle);
      });
    }
    // Threads and Birth Center share the same grouped World marker and
    // on-demand portrait viewer. No extra population fetch or birth polling.
    const rendered = renderWorldCountMarkers(birthCompletedMarkers, inWorld);
    for (const { marker, location } of rendered) {
      marker.classList.add("interactive", "thread-birth-completed");
      marker.setAttribute("tabindex", "0");
      marker.setAttribute("role", "button");
      marker.setAttribute(
        "aria-label",
        location.count + " in-world birth" + (location.count === 1 ? "" : "s") + " in " + location.place.city,
      );
      marker.addEventListener("pointerenter", () => showBirthMapPopover(location, marker));
      marker.addEventListener("pointerleave", schedulePopoverClose);
      marker.addEventListener("click", (event) => {
        event.stopPropagation();
        showBirthMapPopover(location, marker);
      });
      marker.addEventListener("keydown", (event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          showBirthMapPopover(location, marker);
        }
      });
    }
  }

  function updateCityProximity(coordinates) {
    const radians = Math.PI / 180;
    const maxLatitudeDelta = 300 / 69;
    const hoverCos = coordinates ? Math.cos(coordinates.lat * radians) : 0;
    for (const { place, marker } of birthCityEntries) {
      let nearby = false;
      if (coordinates && Math.abs(place.lat - coordinates.lat) <= maxLatitudeDelta) {
        const dLat = (place.lat - coordinates.lat) * radians;
        const dLong = (place.long - coordinates.long) * radians;
        const a = Math.sin(dLat / 2) ** 2 + hoverCos
          * Math.cos(place.lat * radians) * Math.sin(dLong / 2) ** 2;
        nearby = 3959 * 2 * Math.asin(Math.min(1, Math.sqrt(a))) <= 300;
      }
      marker.style.display = nearby ? "" : "none";
    }
  }

  function renderCityMarkers() {
    birthCityMarkers.replaceChildren();
    birthCityEntries = [];
    for (const place of birthplaces ?? []) {
      const point = worldMapPoint(place.lat, place.long);
      const marker = document.createElementNS(SVG_NS, "g");
      marker.classList.add("thread-birth-city-marker");
      if (place.tier === "anchor") marker.classList.add("anchor");
      marker.style.display = "none";
      const circle = document.createElementNS(SVG_NS, "circle");
      circle.setAttribute("cx", point.x.toFixed(1));
      circle.setAttribute("cy", point.y.toFixed(1));
      circle.setAttribute("r", place.tier === "anchor" ? "4" : "2.6");
      const label = document.createElementNS(SVG_NS, "text");
      label.setAttribute("x", String(point.x + 7));
      label.setAttribute("y", String(point.y - 5));
      label.textContent = place.city;
      const title = document.createElementNS(SVG_NS, "title");
      title.textContent = place.city + ", " + place.country + " · Select birthplace";
      marker.append(circle, label, title);
      marker.addEventListener("click", (event) => {
        event.stopPropagation();
        const displayName = place.city + ", " + place.country;
        setBirthLocation(displayName, {
          country:place.country,
          city:place.city,
          displayName,
          lat:place.lat,
          long:place.long,
        });
      });
      birthCityMarkers.append(marker);
      birthCityEntries.push({ place, marker });
    }
  }

  function renderSelectionMarker(place) {
    if (place === null) {
      birthMapMarker.setAttribute("hidden", "");
      birthMapMarker.removeAttribute("cx");
      birthMapMarker.removeAttribute("cy");
      return;
    }
    const point = worldMapPoint(place.lat, place.long);
    birthMapMarker.setAttribute("cx", point.x.toFixed(1));
    birthMapMarker.setAttribute("cy", point.y.toFixed(1));
    birthMapMarker.removeAttribute("hidden");
  }

  function syncBirthMode() {
    const value = birthLocation.value.trim();
    const random = value === "";
    birthRandomLocation.classList.toggle("selected", random);
    birthMapSelection.textContent = random
      ? "Random Location"
      : selectedBirthplace?.displayName === value
        ? selectedBirthplace.displayName
        : value;
    renderSelectionMarker(random ? null : selectedBirthplace?.displayName === value ? selectedBirthplace : null);
    renderPipelineMarkers();
    const count = getSelectedBirthCount();
    birthSubmit.textContent = count === 1 ? "Birth Thread" : `Birth ${count} Threads`;
  }

  function setBirthLocation(value, place = null) {
    birthLocation.value = value ?? "";
    selectedBirthplace = place;
    birthSearchResults.hidden = true;
    syncBirthMode();
  }

  async function renderBirthSearch() {
    const query = birthLocation.value.trim();
    selectedBirthplace = null;
    syncBirthMode();
    birthSearchResults.replaceChildren();
    if (query.length < 2) {
      birthSearchResults.hidden = true;
      return;
    }

    birthSearchResults.hidden = false;
    setWaitingContent(birthSearchResults, "Searching places");
    const sequence = ++birthSearchSequence;
    const response = await fetch(`/api/threads/births/place-search?q=${encodeURIComponent(query)}`, {
      headers:{ Accept:"application/json" },
      cache:"no-store",
    }).catch(() => null);
    if (sequence !== birthSearchSequence || response === null) return;
    const payload = await response.json().catch(() => null);
    if (!response.ok || payload?.ok !== true || !Array.isArray(payload.places)) {
      birthSearchResults.hidden = true;
      return;
    }

    for (const place of payload.places) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "thread-birth-search-result";
      const copy = document.createElement("span");
      const name = document.createElement("strong");
      name.textContent = place.city;
      const meta = document.createElement("small");
      meta.textContent = place.country;
      copy.append(name, meta);
      button.append(copy);
      button.addEventListener("click", () => setBirthLocation(place.displayName, place));
      birthSearchResults.append(button);
    }
    birthSearchResults.hidden = payload.places.length === 0;
  }

  async function loadBirthplaces() {
    if (birthplaces !== null) return birthplaces;
    const response = await fetch("/api/threads/births/places", {
      headers:{ Accept:"application/json" },
      cache:"no-store",
    });
    const payload = await response.json().catch(() => null);
    if (!response.ok || payload?.ok !== true || !Array.isArray(payload.places)) {
      throw new Error(payload?.detail ?? payload?.error ?? `HTTP ${response.status}`);
    }
    birthplaces = payload.places;
    renderCityMarkers();
    renderPipelineMarkers();
    return birthplaces;
  }

  async function chooseFromMap(event) {
    const coordinates = mapCoordinates(event);
    const response = await fetch(
      `/api/threads/births/place-search?lat=${encodeURIComponent(coordinates.lat)}&long=${encodeURIComponent(coordinates.long)}`,
      { headers:{ Accept:"application/json" }, cache:"no-store" },
    ).catch(() => null);
    if (response === null) return;
    const payload = await response.json().catch(() => null);
    const place = payload?.ok === true && Array.isArray(payload.places) ? payload.places[0] ?? null : null;
    if (place !== null) setBirthLocation(place.displayName, place);
  }

  birthLocation.addEventListener("input", renderBirthSearch);
  birthRandomLocation.addEventListener("click", () => setBirthLocation("", null));
  birthMap.addEventListener("click", chooseFromMap);
  birthMap.addEventListener("pointermove", (event) => {
    birthHoverCoordinates = mapCoordinates(event);
    if (birthHoverFrame !== null) return;
    birthHoverFrame = requestAnimationFrame(() => {
      birthHoverFrame = null;
      updateCityProximity(birthHoverCoordinates);
    });
  });
  birthMap.addEventListener("pointerleave", () => {
    birthHoverCoordinates = null;
    if (birthHoverFrame !== null) cancelAnimationFrame(birthHoverFrame);
    birthHoverFrame = null;
    updateCityProximity(null);
    schedulePopoverClose();
  });
  birthMap.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    const rect = birthMap.getBoundingClientRect();
    void chooseFromMap({ clientX:rect.left + rect.width / 2, clientY:rect.top + rect.height / 2 });
  });

  return {
    getSelectedBirthplace:() => selectedBirthplace,
    loadBirthplaces,
    renderPipelineMarkers,
    syncBirthMode,
  };
}
