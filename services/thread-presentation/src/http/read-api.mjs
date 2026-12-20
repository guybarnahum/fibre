// Role in Fibre: Thread Presentation service module for read api (createPresentationReadApi).
// Projects privacy-bounded public Thread profiles, media, and visitor seams.
import {
  PublicPresentationAssetIntegrityError,
  createPublicPresentationAssetResolver,
  threadPresentationChannelId,
} from "#services/thread-presentation/src/index.mjs";
import {
  matchesThreadDirectoryEntry,
  publicThreadDirectoryEntry,
} from "#services/thread-presentation/src/thread-directory.mjs";
import {
  MAX_FIN_CARD_PNG_BYTES,
  formatFinCardVerificationResult,
  formatPublicThreadCv,
  parseFinVerificationBody,
  parseVerificationQuery,
  verifyExactFin,
  verifyPublicThreads,
} from "../public-verification-registry.mjs";
import { normalizeThreadPresentationEvent } from "fibre/world-kernel/thread-presentation-contracts";
import { normalizePublicWhereabouts, publicPresentPayload } from "../current-present-projector.mjs";

// A present event as the public may read it (see publicPresentPayload): never
// more of where the Thread was than the public knows now (ADR-0040).
function publicEvent(event, publicWhereabouts = null) {
  return event?.kind === "present.updated"
    ? { ...event, payload: publicPresentPayload(event.payload, publicWhereabouts) } : event;
}
const whereaboutsOf = (channelRecord) => normalizePublicWhereabouts(channelRecord?.publicWhereabouts ?? null);
const PUBLIC_WHEREABOUTS_HEADER = "x-fibre-public-whereabouts";

const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,255}$/;
const PRESENTATION_CHANNEL_PREFIX = "presentation:";
const CURRENT_PRESENT_CATALOG_PREFIX = "current-present:";
const DISCOVERY_SCAN_PAGE_SIZE = 100;
const DIRECTORY_SCAN_LIMIT = 5000;

function assertId(name, value) {
  if (typeof value !== "string" || !ID_PATTERN.test(value)) throw new TypeError(`${name} is invalid`);
  return value;
}

function json(value, { status = 200, headers = {} } = {}) {
  return Response.json(value, { status, headers });
}

function allowedOrigin(request, viewerOrigin) {
  const origin = request.headers.get("Origin");
  if (origin === null) return null;
  if (viewerOrigin === null || viewerOrigin === undefined || origin !== viewerOrigin) return false;
  return origin;
}

function corsHeaders(request, viewerOrigin) {
  const origin = allowedOrigin(request, viewerOrigin);
  if (origin === false || origin === null) return {};
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "GET, HEAD, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Accept",
    "Vary": "Origin",
  };
}

async function requirePublicChannel(infra, threadId) {
  const channelId = threadPresentationChannelId(threadId);
  const record = await infra.catalog.get(channelId);
  if (record === null
    || record.threadId !== threadId
    || record.publiclyVisible !== true) {
    return null;
  }
  return { channelId, record };
}

function presentFromProjection(record, channelId, threadId, publicWhereabouts = null) {
  if (record === null
    || record === undefined
    || !Number.isSafeInteger(record.sequence)
    || record.sequence < 1) return null;
  try {
    const event = normalizeThreadPresentationEvent(record.event);
    if (event.kind !== "present.updated"
      || event.threadId !== threadId
      || event.channelId !== channelId
      || event.sequence !== record.sequence) {
      return null;
    }
    return publicEvent(event, publicWhereabouts);
  } catch {
    return null;
  }
}

async function currentPublicPresent(infra, channelId, threadId, channelRecord = null) {
  const projected = presentFromProjection(channelRecord?.currentPresent, channelId, threadId, whereaboutsOf(channelRecord));
  if (projected !== null) return projected;

  const legacy = await infra.catalog.get(`${CURRENT_PRESENT_CATALOG_PREFIX}${channelId}`);
  if (legacy === null
    || legacy.kind !== "current_public_present"
    || legacy.publiclyVisible !== true
    || legacy.threadId !== threadId
    || legacy.channelId !== channelId) return null;
  return presentFromProjection(legacy, channelId, threadId, whereaboutsOf(channelRecord));
}

function publicIdentityCredentialAllowed(snapshot) {
  const card = snapshot?.presentation?.identityCard ?? null;
  return card === null || card.visibility === "public";
}

function route(pathname) {
  if (pathname === "/api/verify") return { kind: "verify" };
  if (pathname === "/api/verify/fin") return { kind: "verify_fin" };
  if (pathname === "/api/verify/fin-card") return { kind: "verify_fin_card" };
  if (pathname === "/api/threads/search") return { kind: "search" };
  if (pathname === "/api/threads") return { kind: "threads" };
  const asset = pathname.match(/^\/api\/assets\/([^/]+)$/);
  if (asset) return { kind: "asset", objectRef: decodeURIComponent(asset[1]) };
  const snapshot = pathname.match(/^\/api\/threads\/([^/]+)\/snapshot$/);
  if (snapshot) return { kind: "snapshot", threadId: decodeURIComponent(snapshot[1]) };
  const threadCv = pathname.match(/^\/api\/threads\/([^/]+)\/cv$/);
  if (threadCv) return { kind: "thread_cv", threadId: decodeURIComponent(threadCv[1]) };
  const events = pathname.match(/^\/api\/threads\/([^/]+)\/events$/);
  if (events) return { kind: "events", threadId: decodeURIComponent(events[1]) };
  const stream = pathname.match(/^\/api\/threads\/([^/]+)\/stream$/);
  if (stream) return { kind: "stream", threadId: decodeURIComponent(stream[1]) };
  const media = pathname.match(/^\/api\/threads\/([^/]+)\/media\/([^/]+)$/);
  if (media) return {
    kind: "media",
    threadId: decodeURIComponent(media[1]),
    objectRef: decodeURIComponent(media[2]),
  };
  return null;
}

function discoveryPage(url) {
  const limitText = url.searchParams.get("limit") ?? "50";
  if (!/^\d+$/.test(limitText)) throw new TypeError("discovery limit is invalid");
  const limit = Number(limitText);
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 200) throw new TypeError("discovery limit is invalid");
  const cursor = url.searchParams.get("cursor");
  if (cursor !== null) assertId("discovery cursor", cursor);
  return { limit, cursor };
}

function boundedParameter(url, name, maxLength) {
  const value = url.searchParams.get(name);
  if (value === null || value.trim() === "") return null;
  if (value.length > maxLength) throw new TypeError(`${name} is too long`);
  return value.trim();
}

function directoryRequest(url) {
  const allowed = new Set(["q", "fin", "language", "limit"]);
  for (const key of url.searchParams.keys()) {
    if (!allowed.has(key)) throw new TypeError(`unsupported Thread directory parameter ${key}`);
  }
  const limitText = url.searchParams.get("limit") ?? "50";
  const limit = Number(limitText);
  if (!/^\d+$/.test(limitText) || !Number.isSafeInteger(limit) || limit < 1 || limit > 200) {
    throw new TypeError("Thread directory limit is invalid");
  }
  return {
    query: boundedParameter(url, "q", 240),
    fin: boundedParameter(url, "fin", 64),
    language: boundedParameter(url, "language", 80),
    limit,
  };
}

function projectedIdentityAllowed(value) {
  const directory = value?.publicDirectory;
  if (directory === null || typeof directory !== "object") return null;
  const visibility = directory.identityCardVisibility;
  return visibility === null || visibility === "public";
}

function publicDirectoryEntry({ key, value, current = null }) {
  if (value?.publiclyVisible !== true || value?.channelId !== key) return null;
  try {
    assertId("discovery threadId", value.threadId);
  } catch {
    return null;
  }
  if (threadPresentationChannelId(value.threadId) !== key) return null;

  const projectedAllowed = projectedIdentityAllowed(value);
  if (projectedAllowed === false) return null;
  if (projectedAllowed === true) return publicThreadDirectoryEntry({ catalogRecord:value });

  if (current === null
    || current.pointer.threadId !== value.threadId
    || !publicIdentityCredentialAllowed(current.snapshot)) return null;
  return publicThreadDirectoryEntry({ current, catalogRecord:value });
}

function publicDiscoveryEntry({ key, value, current = null, currentPresent = null }) {
  const directory = publicDirectoryEntry({ key, value, current });
  if (directory === null) return null;
  return Object.freeze({
    threadId: directory.threadId,
    lifecycleStatus: directory.lifecycleStatus,
    displayName: directory.displayName,
    fibreIdentityNumber: directory.fibreIdentityNumber,
    birthPlace: directory.birthPlace,
    portraitThumbnailObjectRef: directory.portraitThumbnailObjectRef,
    snapshotVersion: directory.snapshotVersion,
    snapshotDigest: directory.snapshotDigest,
    currentPresent,
  });
}

async function discoverPublicThreads({ infra, presentationServer, url }) {
  const { limit, cursor } = discoveryPage(url);
  const threads = [];
  let after = cursor;

  while (threads.length < limit) {
    const page = await infra.catalog.list({
      prefix: PRESENTATION_CHANNEL_PREFIX,
      after,
      limit: DISCOVERY_SCAN_PAGE_SIZE,
    });
    if (page.entries.length === 0) return { threads, nextCursor: null };

    for (const { key, value } of page.entries) {
      after = key;
      const projected = projectedIdentityAllowed(value);
      const current = projected === null ? await presentationServer.getSnapshot(key) : null;
      const currentPresent = await currentPublicPresent(infra, key, value.threadId, value);
      const entry = publicDiscoveryEntry({ key, value, current, currentPresent });
      if (entry !== null) threads.push(entry);
      if (threads.length === limit) {
        const moreCatalogEntries = key !== page.entries.at(-1).key || page.nextCursor !== null;
        return { threads, nextCursor: moreCatalogEntries ? key : null };
      }
    }

    if (page.nextCursor === null) return { threads, nextCursor: null };
    after = page.nextCursor;
  }

  return { threads, nextCursor: after };
}

async function scanPublicDirectory({ infra, presentationServer }) {
  const threads = [];
  let after = null;
  let scanned = 0;
  while (scanned < DIRECTORY_SCAN_LIMIT) {
    const page = await infra.catalog.list({
      prefix: PRESENTATION_CHANNEL_PREFIX,
      after,
      limit: DISCOVERY_SCAN_PAGE_SIZE,
    });
    if (page.entries.length === 0) break;
    for (const { key, value } of page.entries) {
      scanned += 1;
      const current = projectedIdentityAllowed(value) === null
        ? await presentationServer.getSnapshot(key)
        : null;
      const entry = publicDirectoryEntry({ key, value, current });
      if (entry !== null) threads.push(entry);
      if (scanned >= DIRECTORY_SCAN_LIMIT) break;
    }
    if (page.nextCursor === null || scanned >= DIRECTORY_SCAN_LIMIT) break;
    after = page.nextCursor;
  }
  return threads;
}

async function searchPublicDirectory({ infra, presentationServer, url }) {
  const request = directoryRequest(url);
  const threads = (await scanPublicDirectory({ infra, presentationServer }))
    .filter((entry) => matchesThreadDirectoryEntry(entry, request))
    .slice(0, request.limit);
  return { threads };
}

export function createPresentationReadApi({
  infra,
  presentationServer,
  openStream,
  viewerOrigin = null,
  finCardVerifier = null,
  workCvProvider = null,
  onPresentViewed = null,
}) {
  if (!infra?.catalog || !infra?.objects || typeof infra.catalog.list !== "function") {
    throw new TypeError("presentation read API requires infra catalog and objects ports");
  }
  if (!presentationServer || typeof presentationServer.getSnapshot !== "function" || typeof presentationServer.readEvents !== "function") {
    throw new TypeError("presentation read API requires PresentationServer read methods");
  }
  if (typeof openStream !== "function") throw new TypeError("presentation read API requires openStream");

  const assetResolver = createPublicPresentationAssetResolver({
    infra,
    presentationReader: presentationServer,
  });

  async function serveAsset(objectRef, cors, { expectedThreadId = null } = {}) {
    const resolved = await assetResolver.resolve(objectRef, { expectedThreadId });
    if (resolved === null) return json({ error: "not_found" }, { status: 404, headers: cors });
    return new Response(resolved.bytes, {
      status: 200,
      headers: {
        ...cors,
        "Content-Type": resolved.mediaType,
        "Content-Length": String(resolved.bytes.byteLength ?? resolved.bytes.length),
        "Cache-Control": "public, max-age=31536000, immutable",
        "ETag": `\"${resolved.digest}\"`,
        "X-Fibre-Provenance": resolved.provenanceClass,
      },
    });
  }

  return Object.freeze({
    async fetch(request) {
      const url = new URL(request.url);
      const cors = corsHeaders(request, viewerOrigin);
      if (request.headers.get("Origin") !== null && allowedOrigin(request, viewerOrigin) === false) {
        return json({ error: "origin_not_allowed" }, { status: 403 });
      }
      if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
      if (!["GET", "HEAD", "POST"].includes(request.method)) return json({ error: "method_not_allowed" }, { status: 405, headers: cors });
      if (url.pathname === "/healthz") {
        if (request.method === "POST") return json({ error: "method_not_allowed" }, { status: 405, headers: cors });
        return request.method === "HEAD"
          ? new Response(null, { status:200, headers:cors })
          : json({ ok: true }, { headers: cors });
      }

      const matched = route(url.pathname);
      if (matched === null) return json({ error: "not_found" }, { status: 404, headers: cors });
      const isPostVerify = matched.kind === "verify_fin" || matched.kind === "verify_fin_card";
      if (isPostVerify && request.method !== "POST") {
        return json({ error: "method_not_allowed" }, { status: 405, headers: cors });
      }
      if (!isPostVerify && request.method === "POST") {
        return json({ error: "method_not_allowed" }, { status: 405, headers: cors });
      }
      if (request.method === "HEAD" && matched.kind !== "snapshot") {
        return json({ error: "method_not_allowed" }, { status: 405, headers: cors });
      }
      try {
        if (matched.kind === "verify_fin") {
          let body;
          try { body = await request.json(); }
          catch { return json({ error: "invalid_json" }, { status: 400, headers: { ...cors, "Cache-Control": "no-store" } }); }
          const { fin } = parseFinVerificationBody(body);
          const entries = await scanPublicDirectory({ infra, presentationServer });
          const base = verifyExactFin(entries, fin);
          if (base.verified && typeof workCvProvider === "function") {
            const matchedEntry = entries.find((item) =>
              typeof item.fibreIdentityNumber === "string"
              && item.fibreIdentityNumber.trim().toUpperCase() === fin,
            );
            let workCv = null;
            if (matchedEntry) {
              try { workCv = await workCvProvider(matchedEntry.threadId); }
              catch { /* Best-effort CV enrichment: civil FIN verification must stay available if Work Market is unreachable. */ }
            }
            return json(verifyExactFin(entries, fin, { workCv }), {
              headers: { ...cors, "Cache-Control": "no-store" },
            });
          }
          return json(base, {
            headers: { ...cors, "Cache-Control": "no-store" },
          });
        }
        if (matched.kind === "thread_cv") {
          assertId("threadId", matched.threadId);
          if (typeof workCvProvider !== "function") {
            return json({ error: "work_cv_unavailable" }, { status: 503, headers: { ...cors, "Cache-Control": "no-store" } });
          }
          const entries = await scanPublicDirectory({ infra, presentationServer });
          const entry = entries.find((item) => item.threadId === matched.threadId) ?? null;
          if (entry === null) {
            return json({ error: "not_found" }, { status: 404, headers: { ...cors, "Cache-Control": "no-store" } });
          }
          const workCv = await workCvProvider(entry.threadId);
          const formatted = formatPublicThreadCv({ entry, workCv });
          if (formatted === null) {
            return json({ error: "work_cv_unavailable" }, { status: 503, headers: { ...cors, "Cache-Control": "no-store" } });
          }
          return json(formatted, { headers: { ...cors, "Cache-Control": "no-store" } });
        }
        if (matched.kind === "verify_fin_card") {
          if (typeof finCardVerifier !== "function") {
            return json({ error: "fin_card_verifier_unavailable" }, { status: 503, headers: { ...cors, "Cache-Control": "no-store" } });
          }
          const contentType = String(request.headers.get("Content-Type") ?? "").split(";")[0].trim().toLowerCase();
          if (contentType !== "image/png") {
            return json({ error: "unsupported_media_type" }, { status: 415, headers: { ...cors, "Cache-Control": "no-store" } });
          }
          const declaredLen = Number(request.headers.get("Content-Length") ?? "0");
          if (Number.isFinite(declaredLen) && declaredLen > MAX_FIN_CARD_PNG_BYTES) {
            return json({ error: "payload_too_large" }, { status: 413, headers: { ...cors, "Cache-Control": "no-store" } });
          }
          const pngBytes = new Uint8Array(await request.arrayBuffer());
          if (pngBytes.byteLength === 0) {
            return json({ error: "empty_png_body" }, { status: 400, headers: { ...cors, "Cache-Control": "no-store" } });
          }
          if (pngBytes.byteLength > MAX_FIN_CARD_PNG_BYTES) {
            return json({ error: "payload_too_large" }, { status: 413, headers: { ...cors, "Cache-Control": "no-store" } });
          }
          const sideParam = url.searchParams.get("side");
          if (sideParam !== null && sideParam !== "" && sideParam !== "front" && sideParam !== "back") {
            return json({ error: "invalid_side" }, { status: 400, headers: { ...cors, "Cache-Control": "no-store" } });
          }
          const fiaResult = await finCardVerifier({
            pngBytes,
            side: sideParam === "front" || sideParam === "back" ? sideParam : null,
          });
          const entries = fiaResult?.verified === true
            ? await scanPublicDirectory({ infra, presentationServer })
            : [];
          let workCv = null;
          if (fiaResult?.verified === true && typeof workCvProvider === "function") {
            const rawFin = fiaResult.assertion?.identity?.fin ?? fiaResult.assertion?.fin ?? null;
            const normFin = typeof rawFin === "string" ? rawFin.trim().toUpperCase() : null;
            const matchedEntry = normFin === null
              ? null
              : entries.find((item) =>
                typeof item.fibreIdentityNumber === "string"
                && item.fibreIdentityNumber.trim().toUpperCase() === normFin,
              ) ?? null;
            if (matchedEntry !== null) {
              try { workCv = await workCvProvider(matchedEntry.threadId); }
              catch { /* Best-effort CV enrichment: civil FIN Card verification stays available if Work Market is unreachable. */ }
            }
          }
          return json(formatFinCardVerificationResult({ fiaResult, entries, workCv }), {
            headers: { ...cors, "Cache-Control": "no-store" },
          });
        }
        if (matched.kind === "verify") {
          const query = parseVerificationQuery(url);
          const entries = await scanPublicDirectory({ infra, presentationServer });
          return json(verifyPublicThreads(entries, query), {
            headers: { ...cors, "Cache-Control": "no-cache" },
          });
        }
        if (matched.kind === "threads") {
          return json(await discoverPublicThreads({ infra, presentationServer, url }), {
            headers: { ...cors, "Cache-Control": "no-cache" },
          });
        }
        if (matched.kind === "search") {
          return json(await searchPublicDirectory({ infra, presentationServer, url }), {
            headers: { ...cors, "Cache-Control": "no-cache" },
          });
        }
        if (matched.kind === "asset") {
          assertId("objectRef", matched.objectRef);
          return await serveAsset(matched.objectRef, cors);
        }

        assertId("threadId", matched.threadId);
        if (matched.kind === "media") {
          assertId("objectRef", matched.objectRef);
          return await serveAsset(matched.objectRef, cors, { expectedThreadId: matched.threadId });
        }

        const publicChannel = await requirePublicChannel(infra, matched.threadId);
        if (publicChannel === null) return json({ error: "not_found" }, { status: 404, headers: cors });
        const { channelId } = publicChannel;

        if (matched.kind === "snapshot") {
          if (request.method === "HEAD") {
            const projectedAllowed = projectedIdentityAllowed(publicChannel.record);
            if (projectedAllowed === false) return new Response(null, { status:404, headers:cors });
            let snapshotDigest = publicChannel.record?.latestSnapshotDigest ?? null;
            if (projectedAllowed === null || typeof snapshotDigest !== "string" || snapshotDigest === "") {
              const result = await presentationServer.getSnapshot(channelId);
              if (result === null || result.pointer.threadId !== matched.threadId || !publicIdentityCredentialAllowed(result.snapshot)) {
                return new Response(null, { status:404, headers:cors });
              }
              snapshotDigest = result.pointer.snapshotDigest;
            }
            return new Response(null, {
              status:200,
              headers:{
                ...cors,
                "Cache-Control":"no-cache",
                "ETag":`"${snapshotDigest}"`,
                "X-Fibre-Snapshot-Digest":snapshotDigest,
              },
            });
          }
          const result = await presentationServer.getSnapshot(channelId);
          if (result === null || result.pointer.threadId !== matched.threadId || !publicIdentityCredentialAllowed(result.snapshot)) {
            return json({ error: "not_found" }, { status: 404, headers: cors });
          }
          const currentPresent = await currentPublicPresent(infra, channelId, matched.threadId, publicChannel.record);
          if (currentPresent !== null && typeof onPresentViewed === "function") {
            const logFailure = (error) => console.warn(JSON.stringify({
              event: "present-depiction-on-view-failed",
              surface: "snapshot",
              threadId: matched.threadId,
              message: error instanceof Error ? error.message : String(error),
            }));
            try {
              const pending = onPresentViewed({ threadId: matched.threadId, present: currentPresent.payload });
              if (pending && typeof pending.catch === "function") pending.catch(logFailure);
            } catch (error) { logFailure(error); }
          }
          return json({ ...result, currentPresent }, {
            headers: {
              ...cors,
              "Cache-Control": "no-cache",
              "ETag": `"${result.pointer.snapshotDigest}:present-${currentPresent?.sequence ?? 0}"`,
            },
          });
        }

        if (matched.kind === "events") {
          const afterText = url.searchParams.get("after") ?? "0";
          const limitText = url.searchParams.get("limit") ?? "100";
          if (!/^\d+$/.test(afterText) || !/^\d+$/.test(limitText)) {
            return json({ error: "invalid_cursor" }, { status: 400, headers: cors });
          }
          const after = Number(afterText);
          const limit = Number(limitText);
          if (!Number.isSafeInteger(after) || after < 0 || !Number.isSafeInteger(limit) || limit < 1 || limit > 1000) {
            return json({ error: "invalid_cursor" }, { status: 400, headers: cors });
          }
          const whereabouts = whereaboutsOf(publicChannel.record);
          const events = (await presentationServer.readEvents({ channelId, after, limit }))
            .map((event) => publicEvent(event, whereabouts));
          const head = await presentationServer.getHead(channelId);
          return json({ channelId, after, head: head.sequence, events }, { headers: { ...cors, "Cache-Control": "no-store" } });
        }

        if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
          return json({ error: "websocket_required" }, { status: 426, headers: cors });
        }
        // The channel replays history within what the public knows now; the
        // header is always set here, never taken from the caller.
        const streamRequest = new Request(request);
        const whereabouts = whereaboutsOf(publicChannel.record);
        if (whereabouts === null) streamRequest.headers.delete(PUBLIC_WHEREABOUTS_HEADER);
        else streamRequest.headers.set(PUBLIC_WHEREABOUTS_HEADER, JSON.stringify(whereabouts));
        return openStream({ channelId, request: streamRequest });
      } catch (error) {
        if (error instanceof PublicPresentationAssetIntegrityError) {
          return json({ error: "media_integrity_failure" }, { status: 503, headers: cors });
        }
        if (error instanceof TypeError) return json({ error: "invalid_request" }, { status: 400, headers: cors });
        throw error;
      }
    },
  });
}

const channelIdForThread = threadPresentationChannelId;
export { channelIdForThread };
