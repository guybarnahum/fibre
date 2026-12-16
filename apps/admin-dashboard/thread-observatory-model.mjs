// Pure data model for Admin Dashboard's Thread Observatory
// (identity merge, current enacted place, memory age, debug snapshot, FID publication).
// Zero DOM dependencies; safe to import in both browser ES modules and Node tests.
import { buildEncounterEpisodes, buildThreadWorldEvents } from "./thread-encounter-model.mjs";

function clean(value) {
  return typeof value === "string" && value.trim() !== "" ? value.trim() : null;
}

export function human(value) {
  return String(value ?? "").replace(/([a-z0-9])([A-Z])/gu, "$1 $2").replace(/[_-]+/gu, " ");
}

export function sentence(value) {
  const text = String(value ?? "").trim();
  if (!text) return "";
  return `${text[0].toUpperCase()}${text.slice(1)}${/[.!?]$/u.test(text) ? "" : "."}`;
}

export function prettyDate(value) {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat([], { month:"short", day:"numeric", year:"numeric" }).format(date);
}

export function firstText(...values) {
  return values.find((value) => typeof value === "string" && value.trim() !== "")?.trim() ?? null;
}

export function utcDateParts(value) {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return Object.freeze({
    year:date.getUTCFullYear(),
    month:date.getUTCMonth(),
    day:date.getUTCDate(),
  });
}

export function ageMonths(birthValue, momentValue) {
  const birth = utcDateParts(birthValue);
  const moment = utcDateParts(momentValue);
  if (birth === null || moment === null) return null;
  let months = (moment.year - birth.year) * 12 + (moment.month - birth.month);
  if (moment.day < birth.day) months -= 1;
  return months < 0 ? null : months;
}

export function memoryMoment(memory) {
  return firstText(memory?.subjectPeriod?.startAt, memory?.subjectPeriod?.endAt, memory?.recordedAt);
}

export function memoryAgeLabel(memory, birthDate) {
  if (utcDateParts(birthDate) === null) return "Age — · birth date missing";
  if (utcDateParts(memoryMoment(memory)) === null) return "Age — · memory date missing";
  const months = ageMonths(birthDate, memoryMoment(memory));
  if (months === null) return "Age —";
  const years = Math.floor(months / 12);
  const remainder = months % 12;
  if (years === 0) return `Age ${remainder}m`;
  return remainder === 0 ? `Age ${years}` : `Age ${years}y ${remainder}m`;
}

export function locationParts(value) {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    const city = clean(value.city ?? value.locality);
    const country = clean(value.country);
    const explicitCode = clean(value.countryCode)?.toUpperCase() ?? null;
    const countryCode = explicitCode ?? (/^[A-Za-z]{2}$/u.test(country ?? "") ? country.toUpperCase() : null);
    const displayName = clean(value.displayName) ?? ([city, country].filter(Boolean).join(", ") || null);
    if (city || country) return { city, country, displayName, countryCode };
    return locationParts(displayName);
  }
  const text = clean(value);
  if (text === null) return { city:null, country:null, displayName:null, countryCode:null };
  if (text.includes("/")) {
    const [country, ...cityParts] = text.split("/");
    const city = cityParts.join("/").trim();
    return { city:clean(city), country:clean(country), displayName:[clean(city), clean(country)].filter(Boolean).join(", "), countryCode:null };
  }
  const comma = text.lastIndexOf(",");
  if (comma > 0) {
    const city = clean(text.slice(0, comma));
    const country = clean(text.slice(comma + 1));
    return { city, country, displayName:text, countryCode:null };
  }
  return { city:null, country:null, displayName:text, countryCode:null };
}

// The public/Admin population projection is deliberately city-granular.
// Never display a private address, precise coordinate or invented residence.
export function currentThreadPlace(location) {
  if (!location || !["place", "transit"].includes(location.kind)) return null;
  const city = clean(location.locality);
  const country = clean(location.country);
  if (location.kind === "transit" && (!city || city === "In transit" || !country)) {
    return { city:null, country:null, countryCode:null, displayName:"In transit" };
  }
  if (!city || !country) return null;
  const displayName = [city, country].join(", ");
  return {
    city,
    country,
    countryCode:clean(location.countryCode)?.toUpperCase() ?? null,
    displayName:location.kind === "transit" ? "In transit · " + displayName : displayName,
  };
}

export function threadLocationText(location, fallback = null) {
  const parts = locationParts(location ?? fallback);
  return parts.displayName ?? "—";
}

export function readableGenesisPlace(name, sourcePlaceId = null) {
  const id = sourcePlaceId ?? name;
  const match = /^place_(?:modern_[0-9a-f]{12}|[a-z0-9_-]+_[0-9a-f]{12})_(home|school|transit|learning|commerce)$/u.exec(id ?? "");
  return match ? {
    home:"Home", school:"School", transit:"Transit setting",
    learning:"Learning place", commerce:"Shops / commerce",
  }[match[1]] : name;
}

export function threadSituationPlace(situation, livedNow = null) {
  const location = situation?.location;
  if (!location) return null;
  const name = (ref) => {
    const shared = (livedNow?.worldPlaces ?? []).find((place) => place.ref === ref);
    const episode = (livedNow?.placeEpisodes ?? []).find((place) =>
      `per:${place.episodeId}:${place.revision}` === ref);
    if (shared?.physicalVenue?.displayName) return shared.physicalVenue.displayName;
    return readableGenesisPlace(
      shared?.displayName ?? episode?.place?.displayName ?? ref,
      shared?.sourcePlaceId ?? (episode?.provenance === "genesis_created"
        ? episode.place?.placeId : null),
    );
  };
  if (location.kind === "place") {
    return {
      kind:"place",
      placeRef:location.placeRef,
      name:name(location.placeRef),
    };
  }
  if (location.kind === "transit") {
    return {
      kind:"transit",
      fromPlaceRef:location.fromPlaceRef,
      toPlaceRef:location.toPlaceRef,
      name:`In transit · ${name(location.fromPlaceRef)} → ${name(location.toPlaceRef)}`,
    };
  }
  return null;
}

export function situationLabel(situation, livedNow = null) {
  const activity = situation?.activity ?? null;
  const place = threadSituationPlace(situation, livedNow);
  return [activity, place?.name].filter(Boolean).join(" · ") || "World scene";
}

export function threadName(identity) {
  return firstText(identity?.displayName, identity?.world?.thread?.identity?.name);
}

export function threadSex(identity) {
  return firstText(identity?.sex, identity?.world?.thread?.identity?.sex);
}

export function mergeObservatoryWorldIdentity(identity = {}, deepWorld = null) {
  const thread = deepWorld?.thread;
  const authoritative = thread?.identity;
  if (!authoritative || typeof authoritative !== "object") {
    return Object.freeze({
      ...identity,
      world:deepWorld ?? identity.world ?? null,
    });
  }

  const worldName = firstText(authoritative.name);
  const finishedWorldName = worldName !== null
    && !["fibre thread", "fiber thread"].includes(worldName.toLocaleLowerCase("en-US"))
    ? worldName
    : null;
  const identityVersion = Number.isFinite(identity.version) ? identity.version : null;
  const deepWorldVersion = Number.isFinite(thread.version) ? thread.version : null;
  const deepWorldIsNewer = deepWorldVersion !== null
    && (identityVersion === null || deepWorldVersion > identityVersion);

  if (!deepWorldIsNewer) {
    return Object.freeze({
      ...identity,
      displayName:firstText(identity.displayName, finishedWorldName),
      sex:firstText(identity.sex, authoritative.sex),
      birthDate:firstText(identity.birthDate, authoritative.birthDate),
      birthPlace:firstText(identity.birthPlace, authoritative.birthCity),
      culture:Object.freeze(Array.isArray(identity.culture) ? [...identity.culture] : [...(authoritative.culture ?? [])]),
      languages:Object.freeze(Array.isArray(identity.languages) ? [...identity.languages] : [...(authoritative.languages ?? [])]),
      originOrientation:firstText(identity.originOrientation, authoritative.originOrientation),
      summary:firstText(identity.summary, authoritative.selfDescription),
      lifecycleStatus:firstText(identity.lifecycleStatus, thread.status),
      world:deepWorld,
    });
  }

  return Object.freeze({
    ...identity,
    displayName:finishedWorldName ?? identity.displayName ?? null,
    sex:firstText(authoritative.sex, identity.sex),
    birthDate:firstText(authoritative.birthDate, identity.birthDate),
    birthPlace:firstText(authoritative.birthCity, identity.birthPlace),
    culture:Object.freeze(Array.isArray(authoritative.culture) ? [...authoritative.culture] : [...(identity.culture ?? [])]),
    languages:Object.freeze(Array.isArray(authoritative.languages) ? [...authoritative.languages] : [...(identity.languages ?? [])]),
    originOrientation:firstText(authoritative.originOrientation, identity.originOrientation),
    summary:firstText(authoritative.selfDescription, identity.summary),
    lifecycleStatus:firstText(thread.status, identity.lifecycleStatus),
    version:deepWorldVersion,
    world:deepWorld,
  });
}

export function portraitThumbnailAsset(identity) {
  return (identity?.assets ?? []).find((asset) => asset?.role === "portrait_thumbnail" && asset?.url) ?? null;
}

export function portraitAsset(identity) {
  const assets = Array.isArray(identity?.assets) ? identity.assets : [];
  return assets.find((asset) => asset?.role === "canonical_portrait" && asset?.url)
    ?? assets.find((asset) => asset?.role === "official_id_photo" && asset?.url)
    ?? assets.find((asset) => asset?.url && String(asset.mediaType ?? "").startsWith("image/"))
    ?? null;
}

export function valueOrNone(value, none = "None recorded") {
  return Array.isArray(value) ? (value.length ? value.join(" · ") : none) : (value ?? none);
}

export function scalar(value) {
  if (value === null || value === undefined) return "—";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return null;
}

export function firstGenome(identity) {
  return Array.isArray(identity?.world?.symbolicGenomes) ? identity.world.symbolicGenomes[0] ?? null : null;
}

export function loci(identity) {
  return Array.isArray(firstGenome(identity)?.loci) ? firstGenome(identity).loci : [];
}

export function currentVisualSpecification(identity) {
  const embodiment = (identity?.world?.embodiments ?? []).find((entry) => (
    entry?.kind === "portrait" && entry?.visibility === "public"
  ));
  return embodiment?.specification
    ?? identity?.world?.thread?.identity?.canonicalVisualIdentity?.specification
    ?? identity?.world?.thread?.identity?.canonicalVisualIdentity
    ?? null;
}

export function phenotype(identity) {
  return currentVisualSpecification(identity)?.subject?.description ?? null;
}

export function appearanceRule(identity) {
  return currentVisualSpecification(identity)?.description ?? null;
}

export function worldCanonicalAsset(identity) {
  return (identity.assets ?? []).find((asset) => (
    asset?.source === "world_embodiment"
    && asset?.role === "canonical_portrait"
    && String(asset.mediaType ?? "").startsWith("image/")
  )) ?? null;
}

export function lifeEvidence(livedNow) {
  return {
    currentAt:livedNow?.currentSituation?.establishedAt ?? null,
    planHorizonEnd:livedNow?.currentPersonalPlan?.horizonEnd ?? null,
    nextAutonomousBoundary:livedNow?.nextAutonomousBoundary ?? null,
  };
}

export function observatoryCurrentPlace(livedNow) {
  const situation = livedNow?.currentSituation;
  const privatePlace = livedNow?.privatelyKnownCurrentPlace;
  const atPrivatePlace = situation?.location?.kind === "place"
    && privatePlace?.placeRef === situation.location.placeRef;
  const operatorPlace = livedNow?.operatorCurrentPlace;
  const located = currentThreadPlace(atPrivatePlace
    ? { ...privatePlace, kind:"place" } : operatorPlace ?? livedNow?.currentLocation);
  if (located === null) {
    const unresolved = situation?.location?.kind === "place"
      ? (livedNow?.worldPlaces ?? []).find((place) => place.ref === situation.location.placeRef)
      : null;
    return situation?.location?.kind === "transit"
      ? "In transit · location unresolved"
      : unresolved ? `Unlocated · ${unresolved.displayName}`
        : situation ? "Location unresolved" : "Not established";
  }
  const city = threadLocationText(located);
  if (atPrivatePlace || operatorPlace) {
    const currentRef = situation?.location?.kind === "place"
      ? situation.location.placeRef : null;
    const worldPlace = (livedNow?.worldPlaces ?? []).find((place) => place.ref === currentRef);
    const episode = (livedNow?.placeEpisodes ?? []).find((place) =>
      `per:${place.episodeId}:${place.revision}` === currentRef);
    const original = (atPrivatePlace ? privatePlace : operatorPlace)?.specificPlace?.trim();
    const description = atPrivatePlace ? original
      : worldPlace?.physicalVenue?.displayName ?? readableGenesisPlace(
        original,
        worldPlace?.sourcePlaceId ?? (episode?.provenance === "genesis_created"
          ? episode.place?.placeId : null),
      );
    return description && description !== city ? description + " · " + city : city;
  }
  const publicVenue = situation?.location?.kind === "place"
    ? (livedNow?.worldPlaces ?? []).find((place) =>
      place.ref === situation.location.placeRef
      && place.authority === "world-public-place-v1") ?? null
    : null;
  if (publicVenue?.displayName) return publicVenue.displayName + " · " + city;
  const enacted = threadSituationPlace(situation, livedNow);
  const setting = enacted?.kind === "place"
    && enacted.name !== enacted.placeRef ? enacted.name : null;
  return setting && setting !== city ? setting + " · " + city : city;
}

export function threadWorldClock(livedNow, now = new Date()) {
  const situation = livedNow?.currentSituation;
  const zone = livedNow?.worldContext?.timeZone;
  if (situation?.phase !== "at_place" || situation.location?.kind !== "place"
    || typeof zone !== "string") return null;
  try {
    const time = new Intl.DateTimeFormat(undefined, {
      timeZone:zone, year:"numeric", month:"short", day:"numeric",
      hour:"numeric", minute:"2-digit", timeZoneName:"short",
    }).format(now);
    return `${time} · ${zone}`;
  } catch { return null; }
}

export function identityWithFidPublication(identity, result) {
  const snapshot = result?.presentation?.publication?.snapshot ?? null;
  if (!snapshot?.presentation || !Array.isArray(snapshot?.media?.assets)) return identity;

  const publishedAssets = snapshot.media.assets
    .filter((asset) => asset?.status === "ready" && typeof asset.locator === "string" && asset.locator !== "")
    .map((asset) => ({
      ...asset,
      objectRef:asset.locator,
      url:`/api/thread-assets/${encodeURIComponent(asset.locator)}`,
      source:"current_public_presentation",
      deliveryStatus:"published",
    }));
  const preserved = (Array.isArray(identity?.assets) ? identity.assets : [])
    .filter((asset) => asset?.source !== "current_public_presentation");

  return Object.freeze({
    ...identity,
    assets:Object.freeze([...publishedAssets, ...preserved]),
    presentation:structuredClone(snapshot),
  });
}

export function threadObservatoryDebugSnapshot({
  threadId, identity, livedNow = null, encounterStories = [],
  experienceConsolidation = null, experienceJournalEntries = [],
  memories = [], semanticStates = [], lifeRelations = [],
  encounterError = null, memoryError = null,
} = {}) {
  const current = livedNow?.currentSituation ?? null;
  const episodes = buildEncounterEpisodes({
    encounterStories, experienceConsolidation, experienceJournalEntries,
    memories, semanticStates, lifeRelations,
  });
  return {
    threadId,
    name:threadName(identity),
    current:current === null ? null : {
      situationId:current.situationId,
      establishedAt:current.establishedAt,
      activity:current.activity,
      wakefulness:current.wakefulness ?? "unknown",
      meetingPlace:threadSituationPlace(current, livedNow),
      currentPlace:observatoryCurrentPlace(livedNow),
      timeZone:livedNow?.worldContext?.timeZone ?? null,
    },
    worldEvents:buildThreadWorldEvents({ livedNow, encounterStories })
      .slice(0, 16).map((event) => ({
        kind:event.kind,
        at:event.occurredAt,
        ...(event.kind === "scene" ? {
          situationId:event.situationId,
          activity:event.activity,
          place:threadSituationPlace({ location:event.location }, livedNow),
        } : {
          encounterId:event.encounterId,
          text:event.text,
          attention:event.attention,
          passedReason:event.passedReason ?? null,
        }),
      })),
    encounterEpisodes:episodes.slice(0, 5).map((episode) => ({
      startedAt:episode.startedAt,
      meetingPlace:threadSituationPlace(episode.stories[0]?.situation, livedNow),
      conversation:episode.stories.flatMap((story) => (story.story?.beats ?? [])
        .filter((beat) => beat.kind === "utterance" || beat.kind === "occurrence")
        .map((beat) => ({
          speaker:beat.actorThreadId === null ? "Visitor" : beat.actorThreadId === threadId ? "Thread" : beat.actorThreadId,
          text:beat.text,
        }))).slice(0, 28),
      experiences:episode.experiences.map((e) => e.experienceText).filter(Boolean).slice(0, 12),
      consolidation:episode.consolidation.status,
      afterthoughts:episode.afterthoughts.slice(0, 6),
      journalEntries:episode.journals.map((entry) => entry.entryText ?? entry.text)
        .filter(Boolean).slice(0, 8),
      memories:episode.memories.map((memory) => ({
        content:memory.rememberedContent ?? null,
        meaning:memory.rememberedMeaning ?? null,
      })).slice(0, 6),
      memoryOutcomes:episode.consolidation.records
        .map((record) => record.complete?.payload?.memoryOutcome ?? record.decision?.payload?.memory?.outcome)
        .filter(Boolean),
    })),
    latestWorldJournalEntries:[...experienceJournalEntries]
      .sort((a, b) => String(b.writtenAt ?? "").localeCompare(String(a.writtenAt ?? "")))
      .slice(0, 6).map((entry) => ({ writtenAt:entry.writtenAt, text:entry.entryText })),
    currentMemories:[...memories].slice(0, 6)
      .map((memory) => ({ content:memory.rememberedContent, meaning:memory.rememberedMeaning })),
    ...(encounterError ? { encounterError } : {}),
    ...(memoryError ? { memoryError } : {}),
  };
}
