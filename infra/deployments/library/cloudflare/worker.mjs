// Fibre Library Service Cloudflare Worker (ADR-0042 Slice L-1):
// Thread-blind media & knowledge service backed by D1 (LIBRARY_CATALOG manifest)
// and R2 via InfraDriver's createCloudflareObjectPort (immutable edition bytes).
// Zero Thread IDs, zero personalization, zero World DO reads.
import { createCloudflareObjectPort } from "#infra/providers/cloudflare";
import { constantTimeEqual } from "#infra/service";
import {
  isAdmittedOpenLicense,
  LIBRARY_FORMS,
  LIBRARY_KINDS,
  MAX_PASSAGE_CHARS,
  sliceEditionPassage,
} from "#integrations/library/passage-slice.mjs";
import {
  applyVenueShelfRanking,
  parseKindsFilter,
  resolveVenueShelf,
  VENUE_SHELF_IDS,
  VENUE_SHELF_PROFILES,
} from "#integrations/library/venue-shelves.mjs";

const PAGE_SIZE = 32;
const EDITION_ROUTE = /^\/editions\/([A-Za-z0-9_-]{8,128})$/u;
const EDITION_TEXT_ROUTE = /^\/editions\/([A-Za-z0-9_-]{8,128})\/text$/u;
const EDITION_PASSAGE_ROUTE = /^\/editions\/([A-Za-z0-9_-]{8,128})\/passage$/u;
const UTF8_ENCODER = new TextEncoder();

function json(status, payload, cacheControl = "no-store") {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": cacheControl,
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
    },
  });
}

async function sha256Hex(bytes) {
  const view = bytes instanceof Uint8Array ? bytes : UTF8_ENCODER.encode(String(bytes ?? ""));
  const hash = await crypto.subtle.digest("SHA-256", view);
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function bearerToken(request) {
  const header = request.headers.get("Authorization") ?? "";
  const match = /^Bearer\s+(.+)$/iu.exec(header.trim());
  return match ? match[1].trim() : null;
}

function authorizeSync(request, env) {
  const expected = typeof env?.FIBRE_PRIVATE_TOKEN === "string" ? env.FIBRE_PRIVATE_TOKEN.trim() : "";
  if (!expected) return json(503, { error: "library_sync_token_not_configured" });
  const supplied = bearerToken(request);
  if (!supplied || !constantTimeEqual(supplied, expected)) return json(401, { error: "unauthorized" });
  return null;
}

function formatWorkRow(row) {
  const topics = JSON.parse(row.topics_json || "[]");
  const leads = JSON.parse(row.leads_json || "[]");
  return {
    ref: row.ref,
    source: row.source,
    sourceId: row.source_id,
    form: row.form,
    kind: row.kind,
    title: row.title,
    byline: row.byline ?? null,
    language: row.language,
    publishedAt: row.published_at ?? null,
    fetchedAt: row.fetched_at,
    license: row.license,
    attribution: row.attribution,
    url: row.url,
    topics,
    leads,
    editionId: row.edition_id ?? null,
    ...(row.size !== undefined ? { size: Number(row.size ?? 0) } : {}),
    ...(row.digest !== undefined ? { digest: row.digest ?? null } : {}),
  };
}

async function handleHealth(env) {
  const worksRow = await env.LIBRARY_CATALOG.prepare("SELECT COUNT(*) AS n FROM works").first();
  const edRow = await env.LIBRARY_CATALOG.prepare("SELECT COUNT(*) AS n FROM editions").first();
  return json(200, {
    ok: true,
    service: "library",
    contract: "fibre-library-v1",
    environment: env.FIBRE_ENVIRONMENT ?? "unknown",
    deploymentGitSha: env.FIBRE_DEPLOYMENT_GIT_SHA ?? null,
    works: Number(worksRow?.n ?? 0),
    editions: Number(edRow?.n ?? 0),
  });
}

async function handleWorksList(url, env) {
  const language = url.searchParams.get("language") || "en";
  const kind = url.searchParams.get("kind") || null;
  const kindsParam = url.searchParams.get("kinds") || null;
  const shelfParam = url.searchParams.get("shelf") || null;
  const excludeKind = url.searchParams.get("excludeKind") || null;
  const topic = url.searchParams.get("topic") || null;
  const before = url.searchParams.get("before") || null;
  const since = url.searchParams.get("since") || null;
  const page = Math.max(1, Number.parseInt(url.searchParams.get("page") ?? "1", 10) || 1);

  const shelfProfile = shelfParam ? resolveVenueShelf(shelfParam) : null;
  if (shelfParam && !shelfProfile) {
    return json(400, { error: "unknown_shelf", availableShelves: VENUE_SHELF_IDS });
  }

  const clauses = ["edition_id IS NOT NULL", "language = ?"];
  const params = [language];
  if (kind) {
    clauses.push("kind = ?");
    params.push(kind);
  }
  const kindList = parseKindsFilter(kindsParam);
  if (kindList) {
    clauses.push(`kind IN (${kindList.map(() => "?").join(", ")})`);
    params.push(...kindList);
  }
  if (excludeKind) {
    clauses.push("kind != ?");
    params.push(excludeKind);
  }
  if (before) {
    clauses.push("(published_at IS NULL OR published_at <= ?)");
    params.push(before);
  }
  if (since) {
    clauses.push("(published_at IS NOT NULL AND published_at >= ?)");
    params.push(since);
  }
  if (topic) {
    clauses.push("(lower(topics_json) LIKE ? OR lower(title) LIKE ?)");
    const needle = `%${topic.trim().toLowerCase()}%`;
    params.push(needle, needle);
  }
  const { results } = await env.LIBRARY_CATALOG.prepare(
    `SELECT * FROM works WHERE ${clauses.join(" AND ")} ORDER BY COALESCE(published_at, '') DESC, ref ASC`,
  ).bind(...params).all();

  let rows = results ?? [];
  if (shelfProfile) {
    rows = applyVenueShelfRanking(rows, { shelf: shelfProfile, before });
  }
  let slice = [];
  if (rows.length > 0) {
    // Rotating pagination matches offline library-store.mjs so multi-week venue
    // queries (e.g. pages 1..8 across 30 news items) never return empty pages.
    const start = ((page - 1) * 7) % rows.length;
    slice = [...rows.slice(start), ...rows.slice(0, start)].slice(0, PAGE_SIZE);
  }

  return json(200, {
    contract: "fibre-library-v1",
    page,
    pageSize: PAGE_SIZE,
    ...(shelfProfile ? { shelf: shelfProfile.id } : {}),
    total: rows.length,
    works: slice.map(formatWorkRow),
  }, "private, max-age=60");
}

async function handleShelves(url, env) {
  const language = url.searchParams.get("language") || "en";
  const before = url.searchParams.get("before") || null;
  const clauses = ["edition_id IS NOT NULL", "language = ?"];
  const params = [language];
  if (before) {
    clauses.push("(published_at IS NULL OR published_at <= ?)");
    params.push(before);
  }
  const { results } = await env.LIBRARY_CATALOG.prepare(
    `SELECT ref, kind, title, topics_json, published_at FROM works WHERE ${clauses.join(" AND ")}`,
  ).bind(...params).all();
  const rows = results ?? [];
  const shelves = VENUE_SHELF_IDS.map((id) => {
    const profile = VENUE_SHELF_PROFILES[id];
    const ranked = applyVenueShelfRanking(rows, { shelf: profile, before });
    return {
      ...profile,
      totalWorks: ranked.length,
    };
  });
  return json(200, {
    contract: "fibre-library-v1",
    shelves,
  }, "private, max-age=60");
}

async function handleWorkByRef(url, env) {
  const ref = (url.searchParams.get("ref") ?? "").trim();
  if (!ref) return json(400, { error: "ref_required" });
  const row = await env.LIBRARY_CATALOG.prepare(`
    SELECT w.*, e.size, e.digest
    FROM works w
    LEFT JOIN editions e ON e.edition_id = w.edition_id
    WHERE w.ref = ?
    LIMIT 1
  `).bind(ref).first();
  if (!row) return json(404, { error: "work_not_found" });
  return json(200, {
    contract: "fibre-library-v1",
    work: formatWorkRow(row),
  }, "public, max-age=300");
}

async function handleCatalog(env) {
  const { results: rows } = await env.LIBRARY_CATALOG.prepare(`
    SELECT w.ref, w.source, w.source_id, w.form, w.kind, w.title, w.byline,
           w.language, w.published_at, w.fetched_at, w.license, w.attribution,
           w.url, w.topics_json, w.leads_json, w.edition_id,
           e.size, e.digest
    FROM works w
    LEFT JOIN editions e ON e.edition_id = w.edition_id
    ORDER BY w.kind ASC, lower(w.title) ASC
  `).all();

  const worksByKind = {};
  const worksBySource = {};
  const licenses = {};
  let totalBytes = 0;
  const works = (rows ?? []).map((row) => {
    worksByKind[row.kind] = (worksByKind[row.kind] ?? 0) + 1;
    worksBySource[row.source] = (worksBySource[row.source] ?? 0) + 1;
    licenses[row.license] = (licenses[row.license] ?? 0) + 1;
    totalBytes += Number(row.size ?? 0);
    return {
      ...formatWorkRow(row),
      previewText: "",
      truncated: false,
    };
  });

  const { results: fetches } = await env.LIBRARY_CATALOG.prepare(
    "SELECT at, source, url, status, bytes, note FROM fetch_log ORDER BY rowid DESC LIMIT 60",
  ).all();
  const rejectedRow = await env.LIBRARY_CATALOG.prepare(
    "SELECT COUNT(*) AS n FROM fetch_log WHERE note LIKE 'rejected:%'",
  ).first();
  const edCountRow = await env.LIBRARY_CATALOG.prepare("SELECT COUNT(*) AS n FROM editions").first();
  const logCountRow = await env.LIBRARY_CATALOG.prepare("SELECT COUNT(*) AS n FROM fetch_log").first();

  const environment = env.FIBRE_ENVIRONMENT ?? "staging";
  return json(200, {
    contract: "fibre-library-catalog-v0.1",
    libraryId: `cloudflare-${environment}`,
    name: `Cloudflare Library (${environment})`,
    storageKind: "cloudflare-d1-r2",
    exportedAt: new Date().toISOString(),
    stats: {
      totalWorks: works.length,
      totalEditions: Number(edCountRow?.n ?? 0),
      totalBytes,
      fetchLogEntries: Number(logCountRow?.n ?? 0),
      rejectedFetches: Number(rejectedRow?.n ?? 0),
      worksByKind,
      worksBySource,
      licenses,
    },
    works,
    recentFetches: (fetches ?? []).map((r) => ({
      at: r.at,
      source: r.source,
      url: r.url,
      status: Number(r.status),
      bytes: Number(r.bytes),
      note: r.note ?? "",
    })),
  });
}

async function loadEditionMeta(env, editionId) {
  return env.LIBRARY_CATALOG.prepare(`
    SELECT e.edition_id, e.work_ref, e.digest, e.size, e.body_start, e.body_end, e.r2_key,
           w.source, w.source_id, w.kind, w.title, w.byline, w.language, w.published_at,
           w.license, w.attribution, w.url
    FROM editions e
    JOIN works w ON w.ref = e.work_ref
    WHERE e.edition_id = ?
    LIMIT 1
  `).bind(editionId).first();
}

function formatEditionMetaPayload(row) {
  return {
    contract: "fibre-library-v1",
    editionId: row.edition_id,
    workRef: row.work_ref,
    digest: row.digest,
    size: Number(row.size),
    bodyStart: Number(row.body_start),
    bodyEnd: Number(row.body_end),
    r2Key: row.r2_key,
    work: {
      ref: row.work_ref,
      source: row.source,
      sourceId: row.source_id,
      kind: row.kind,
      title: row.title,
      byline: row.byline ?? null,
      language: row.language,
      publishedAt: row.published_at ?? null,
      license: row.license,
      attribution: row.attribution,
      url: row.url,
    },
  };
}

async function handleEditionMeta(env, editionId) {
  const row = await loadEditionMeta(env, editionId);
  if (!row) return json(404, { error: "edition_not_found" });
  return json(200, formatEditionMetaPayload(row), "public, max-age=3600");
}

async function handleEditionResolve(url, env) {
  const editionId = (url.searchParams.get("editionId") ?? "").trim();
  const workRef = (url.searchParams.get("workRef") ?? "").trim();
  const source = (url.searchParams.get("source") ?? "").trim();
  const sourceId = (url.searchParams.get("sourceId") ?? "").trim();
  const workUrl = (url.searchParams.get("url") ?? "").trim();

  const baseSelect = `
    SELECT e.edition_id, e.work_ref, e.digest, e.size, e.body_start, e.body_end, e.r2_key,
           w.source, w.source_id, w.kind, w.title, w.byline, w.language, w.published_at,
           w.license, w.attribution, w.url
    FROM editions e
    JOIN works w ON w.edition_id = e.edition_id
  `;

  let row = null;
  if (editionId) {
    row = await loadEditionMeta(env, editionId);
  } else if (workRef) {
    row = await env.LIBRARY_CATALOG.prepare(`${baseSelect} WHERE w.ref = ? LIMIT 1`).bind(workRef).first();
  } else if (source && sourceId) {
    row = await env.LIBRARY_CATALOG.prepare(`${baseSelect} WHERE w.ref = ? LIMIT 1`).bind(`${source}:${sourceId}`).first();
  } else if (sourceId) {
    row = await env.LIBRARY_CATALOG.prepare(`${baseSelect} WHERE w.source_id = ? LIMIT 1`).bind(sourceId).first();
  } else if (workUrl) {
    row = await env.LIBRARY_CATALOG.prepare(`${baseSelect} WHERE w.url = ? LIMIT 1`).bind(workUrl).first();
  } else {
    return json(400, { error: "edition_query_required" });
  }

  if (!row) return json(404, { error: "edition_not_found" });
  return json(200, formatEditionMetaPayload(row), "public, max-age=3600");
}

async function handleEditionText(env, editionId) {
  const row = await loadEditionMeta(env, editionId);
  if (!row) return json(404, { error: "edition_not_found" });
  const objects = createCloudflareObjectPort(env.LIBRARY_OBJECTS);
  const stored = await objects.get(row.edition_id);
  if (!stored) return json(404, { error: "edition_object_missing" });
  const bytes = stored.bytes;
  const start = Math.max(0, Number(row.body_start ?? 0));
  const end = Math.min(bytes.byteLength, Number(row.body_end ?? bytes.byteLength));
  return new Response(bytes.subarray(start, end), {
    status: 200,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "public, max-age=31536000, immutable",
      "ETag": `"${row.digest}"`,
      "X-Content-Type-Options": "nosniff",
    },
  });
}

async function handleEditionPassage(url, env, editionId) {
  const row = await loadEditionMeta(env, editionId);
  if (!row) return json(404, { error: "edition_not_found" });
  const objects = createCloudflareObjectPort(env.LIBRARY_OBJECTS);
  const stored = await objects.get(row.edition_id);
  if (!stored) return json(404, { error: "edition_object_missing" });
  const bytes = stored.bytes;
  const fromParam = url.searchParams.get("from");
  const fromByte = fromParam !== null && fromParam !== "" ? Number(fromParam) : null;
  const maxChars = Math.min(MAX_PASSAGE_CHARS, Math.max(1, Number(url.searchParams.get("maxChars") ?? MAX_PASSAGE_CHARS) || MAX_PASSAGE_CHARS));
  const sliced = sliceEditionPassage({
    bytes,
    bodyStart: Number(row.body_start),
    bodyEnd: Number(row.body_end),
    fromByte,
    maxChars,
  });
  const passageDigest = sliced.text ? `sha256:${await sha256Hex(sliced.text)}` : null;
  return json(200, {
    contract: "fibre-library-v1",
    editionId: row.edition_id,
    workRef: row.work_ref,
    text: sliced.text,
    startByte: sliced.startByte,
    nextByte: sliced.nextByte,
    digest: passageDigest,
  }, "public, max-age=3600");
}

async function handleSyncHeld(request, env) {
  const denied = authorizeSync(request, env);
  if (denied) return denied;
  const { results } = await env.LIBRARY_CATALOG.prepare("SELECT edition_id FROM editions").all();
  return json(200, {
    editions: (results ?? []).map((r) => r.edition_id),
  });
}

async function handleSyncEdition(request, env) {
  const denied = authorizeSync(request, env);
  if (denied) return denied;
  let body;
  try { body = await request.json(); }
  catch { return json(400, { error: "invalid_json" }); }

  const work = body?.work;
  const text = body?.text;
  if (!work || typeof work !== "object" || typeof text !== "string" || !text.trim()) {
    return json(400, { error: "work_and_text_required" });
  }
  if (!LIBRARY_FORMS.includes(work.form) || !LIBRARY_KINDS.includes(work.kind)) {
    return json(400, { error: "unsupported_form_or_kind" });
  }
  if (!isAdmittedOpenLicense(work.license)) {
    return json(422, { error: "license_not_admitted", detail: `licence "${work.license}" fails ADR-0042 open-licence admission rule` });
  }
  if (work.ref !== `${work.source}:${work.sourceId}`) {
    return json(400, { error: "invalid_work_ref" });
  }

  const bytes = UTF8_ENCODER.encode(text);
  const digest = await sha256Hex(bytes);
  const editionId = `ed_${digest}`;
  const r2Key = `objects/${editionId}`;
  const bodyStart = Math.max(0, Number(body.bodyStart ?? 0));
  const bodyEnd = Math.min(bytes.byteLength, Number(body.bodyEnd ?? bytes.byteLength));

  const objects = createCloudflareObjectPort(env.LIBRARY_OBJECTS);
  const storedObject = await objects.putImmutable(editionId, bytes, `sha256:${digest}`, {
    editionId,
    workRef: work.ref,
    license: work.license,
  });

  await env.LIBRARY_CATALOG.prepare(`
    INSERT INTO works (
      ref, source, source_id, form, kind, title, byline, language,
      published_at, fetched_at, license, attribution, url,
      topics_json, leads_json, edition_id
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(ref) DO UPDATE SET
      title = excluded.title,
      byline = excluded.byline,
      published_at = excluded.published_at,
      fetched_at = excluded.fetched_at,
      license = excluded.license,
      attribution = excluded.attribution,
      url = excluded.url,
      topics_json = excluded.topics_json,
      leads_json = excluded.leads_json,
      edition_id = excluded.edition_id
  `).bind(
    work.ref,
    work.source,
    work.sourceId,
    work.form,
    work.kind,
    work.title,
    work.byline ?? null,
    work.language || "en",
    work.publishedAt ?? null,
    work.fetchedAt || new Date().toISOString(),
    work.license,
    work.attribution,
    work.url,
    JSON.stringify(Array.isArray(work.topics) ? work.topics.slice(0, 6) : []),
    JSON.stringify(Array.isArray(work.leads) ? work.leads : []),
    editionId,
  ).run();

  await env.LIBRARY_CATALOG.prepare(`
    INSERT OR IGNORE INTO editions (edition_id, work_ref, digest, size, body_start, body_end, r2_key)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).bind(editionId, work.ref, digest, bytes.byteLength, bodyStart, bodyEnd, r2Key).run();

  return json(200, {
    ok: true,
    ref: work.ref,
    editionId,
    r2Key,
    size: bytes.byteLength,
    uploadedBlob: !storedObject.duplicate,
  });
}

async function handleSyncFetchLog(request, env) {
  const denied = authorizeSync(request, env);
  if (denied) return denied;
  let body;
  try { body = await request.json(); }
  catch { return json(400, { error: "invalid_json" }); }
  const entries = Array.isArray(body?.entries) ? body.entries.slice(0, 200) : [];
  let inserted = 0;
  for (const e of entries) {
    if (!e || typeof e !== "object" || !e.at || !e.source || !e.url) continue;
    await env.LIBRARY_CATALOG.prepare(
      "INSERT INTO fetch_log (at, source, url, status, bytes, note) VALUES (?, ?, ?, ?, ?, ?)",
    ).bind(String(e.at), String(e.source), String(e.url), Number(e.status ?? 0), Number(e.bytes ?? 0), String(e.note ?? "")).run();
    inserted += 1;
  }
  return json(200, { ok: true, inserted });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === "GET" && url.pathname === "/health") return handleHealth(env);
    if (request.method === "GET" && url.pathname === "/works") return handleWorksList(url, env);
    if (request.method === "GET" && url.pathname === "/works/by-ref") return handleWorkByRef(url, env);
    if (request.method === "GET" && url.pathname === "/shelves") return handleShelves(url, env);
    if (request.method === "GET" && url.pathname === "/catalog") return handleCatalog(env);
    if (request.method === "GET" && url.pathname === "/editions/resolve") return handleEditionResolve(url, env);

    const textMatch = EDITION_TEXT_ROUTE.exec(url.pathname);
    if (request.method === "GET" && textMatch) return handleEditionText(env, textMatch[1]);

    const passageMatch = EDITION_PASSAGE_ROUTE.exec(url.pathname);
    if (request.method === "GET" && passageMatch) return handleEditionPassage(url, env, passageMatch[1]);

    const metaMatch = EDITION_ROUTE.exec(url.pathname);
    if (request.method === "GET" && metaMatch) return handleEditionMeta(env, metaMatch[1]);

    if (request.method === "GET" && url.pathname === "/internal/sync/held") return handleSyncHeld(request, env);
    if (request.method === "POST" && url.pathname === "/internal/sync/edition") return handleSyncEdition(request, env);
    if (request.method === "POST" && url.pathname === "/internal/sync/fetch-log") return handleSyncFetchLog(request, env);

    return json(404, { error: "not_found" });
  },
};
