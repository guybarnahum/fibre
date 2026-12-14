// Role in Fibre: Thread Presentation conduct report persistence and internal operator API (createConductReportStore, parseConductReportSubmission, createInternalConductReportsApi).
// Stores visitor conduct reports durably in the presentation catalog for Admin monitoring without mutating a Thread's private voice or history (Option D).
import { privateTokenAuthorized } from "#infra/service";

export const CONDUCT_REPORT_CONTRACT = "fibre-conduct-report-v1";
export const CONDUCT_REPORT_PREFIX = "conduct-report:";
const CONDUCT_REPORT_INDEX_PREFIX = "conduct-report-id:";
const MAX_INVERTED_MS = 9_999_999_999_999;
const MAX_NOTE_LENGTH = 1500;
const MAX_REVIEW_NOTE_LENGTH = 1000;
const MAX_SCAN_ENTRIES = 500;
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,255}$/u;

export const CONDUCT_REPORT_CATEGORIES = Object.freeze([
  "claimed_human",
  "harmful_advice",
  "distress_or_minor_concern",
  "scam_or_manipulation",
  "harassment_or_abuse",
  "other",
]);

export const CONDUCT_REPORT_STATUSES = Object.freeze([
  "open",
  "reviewed",
  "dismissed",
]);

const CATEGORY_SET = new Set(CONDUCT_REPORT_CATEGORIES);
const STATUS_SET = new Set(CONDUCT_REPORT_STATUSES);

function assertId(name, value) {
  if (typeof value !== "string" || !ID_PATTERN.test(value)) {
    throw new TypeError(`${name} is invalid`);
  }
  return value;
}

function cleanOptionalText(name, value, maxLength) {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string") throw new TypeError(`${name} must be a string`);
  const trimmed = value.trim();
  if (trimmed.length === 0) return null;
  if (trimmed.length > maxLength) throw new TypeError(`${name} must be at most ${maxLength} characters`);
  return trimmed;
}

function randomHex(byteLength) {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function reportCatalogKey(reportedAt, reportId) {
  const ms = Date.parse(reportedAt);
  if (!Number.isFinite(ms)) throw new TypeError("reportedAt must be a valid ISO timestamp");
  const inverted = String(Math.max(0, MAX_INVERTED_MS - Math.trunc(ms))).padStart(13, "0");
  return `${CONDUCT_REPORT_PREFIX}${inverted}_${reportId}`;
}

export function parseConductReportSubmission(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new TypeError("conduct report body must be an object");
  }
  const allowed = new Set(["category", "note", "encounterStoryId", "situationId", "visitorWitness"]);
  for (const key of Object.keys(body)) {
    if (!allowed.has(key)) throw new TypeError(`unsupported conduct report field ${key}`);
  }
  if (typeof body.category !== "string" || !CATEGORY_SET.has(body.category)) {
    throw new TypeError(`category must be one of: ${CONDUCT_REPORT_CATEGORIES.join(", ")}`);
  }
  const note = cleanOptionalText("note", body.note, MAX_NOTE_LENGTH);
  if (body.category === "other" && note === null) {
    throw new TypeError("note is required when category is other");
  }
  const encounterStoryId = body.encounterStoryId === undefined || body.encounterStoryId === null
    ? null
    : assertId("encounterStoryId", body.encounterStoryId);
  const situationId = body.situationId === undefined || body.situationId === null
    ? null
    : assertId("situationId", body.situationId);
  const visitorWitness = body.visitorWitness === undefined || body.visitorWitness === null
    ? null
    : cleanOptionalText("visitorWitness", body.visitorWitness, 512);
  return Object.freeze({
    category: body.category,
    note,
    encounterStoryId,
    situationId,
    visitorWitness,
  });
}

function normalizeStoredReport(record) {
  return Object.freeze({
    contract: CONDUCT_REPORT_CONTRACT,
    reportId: assertId("reportId", record.reportId),
    reportedAt: new Date(Date.parse(record.reportedAt)).toISOString(),
    threadId: assertId("threadId", record.threadId),
    threadDisplayName: typeof record.threadDisplayName === "string" && record.threadDisplayName.trim() !== ""
      ? record.threadDisplayName.trim()
      : null,
    fibreIdentityNumber: typeof record.fibreIdentityNumber === "string" && record.fibreIdentityNumber.trim() !== ""
      ? record.fibreIdentityNumber.trim()
      : null,
    category: CATEGORY_SET.has(record.category) ? record.category : "other",
    note: typeof record.note === "string" && record.note.trim() !== "" ? record.note.trim() : null,
    encounterStoryId: typeof record.encounterStoryId === "string" && ID_PATTERN.test(record.encounterStoryId)
      ? record.encounterStoryId
      : null,
    situationId: typeof record.situationId === "string" && ID_PATTERN.test(record.situationId)
      ? record.situationId
      : null,
    visitorPrincipal: typeof record.visitorPrincipal === "string" && record.visitorPrincipal.trim() !== ""
      ? record.visitorPrincipal.trim()
      : null,
    status: STATUS_SET.has(record.status) ? record.status : "open",
    reviewedAt: typeof record.reviewedAt === "string" && Number.isFinite(Date.parse(record.reviewedAt))
      ? new Date(Date.parse(record.reviewedAt)).toISOString()
      : null,
    reviewedBy: typeof record.reviewedBy === "string" && record.reviewedBy.trim() !== ""
      ? record.reviewedBy.trim()
      : null,
    reviewNote: typeof record.reviewNote === "string" && record.reviewNote.trim() !== ""
      ? record.reviewNote.trim()
      : null,
    source: typeof record.source === "string" && record.source.trim() !== "" ? record.source.trim() : "public_meet",
  });
}

export function createConductReportStore(catalog) {
  if (!catalog || typeof catalog.upsert !== "function" || typeof catalog.get !== "function" || typeof catalog.list !== "function") {
    throw new TypeError("conduct report store requires an infra.catalog port");
  }

  return Object.freeze({
    async create({
      threadId,
      threadDisplayName = null,
      fibreIdentityNumber = null,
      category,
      note = null,
      encounterStoryId = null,
      situationId = null,
      visitorPrincipal = null,
      reportedAt = new Date().toISOString(),
      source = "public_meet",
    }) {
      assertId("threadId", threadId);
      if (typeof category !== "string" || !CATEGORY_SET.has(category)) {
        throw new TypeError("category is invalid");
      }
      const iso = new Date(Date.parse(reportedAt)).toISOString();
      if (Number.isNaN(Date.parse(iso))) throw new TypeError("reportedAt must be a valid ISO timestamp");
      const reportId = `crep_${randomHex(12)}`;
      const key = reportCatalogKey(iso, reportId);
      const record = normalizeStoredReport({
        reportId,
        reportedAt: iso,
        threadId,
        threadDisplayName,
        fibreIdentityNumber,
        category,
        note: cleanOptionalText("note", note, MAX_NOTE_LENGTH),
        encounterStoryId: encounterStoryId === null ? null : assertId("encounterStoryId", encounterStoryId),
        situationId: situationId === null ? null : assertId("situationId", situationId),
        visitorPrincipal,
        status: "open",
        reviewedAt: null,
        reviewedBy: null,
        reviewNote: null,
        source,
      });
      await catalog.upsert(key, { ...record });
      await catalog.upsert(`${CONDUCT_REPORT_INDEX_PREFIX}${reportId}`, { key });
      return record;
    },

    async get(reportId) {
      assertId("reportId", reportId);
      const pointer = await catalog.get(`${CONDUCT_REPORT_INDEX_PREFIX}${reportId}`);
      if (!pointer || typeof pointer.key !== "string") return null;
      const stored = await catalog.get(pointer.key);
      return stored === null ? null : normalizeStoredReport(stored);
    },

    async list({ status = null, threadId = null, limit = 50 } = {}) {
      if (status !== null && !STATUS_SET.has(status)) {
        throw new TypeError(`status must be one of: ${CONDUCT_REPORT_STATUSES.join(", ")}`);
      }
      if (threadId !== null) assertId("threadId", threadId);
      const safeLimit = Number.isInteger(limit) && limit >= 1 && limit <= 200 ? limit : 50;

      const counts = { total: 0, open: 0, reviewed: 0, dismissed: 0 };
      const reports = [];
      let after = null;
      let scanned = 0;

      while (scanned < MAX_SCAN_ENTRIES) {
        const page = await catalog.list({
          prefix: CONDUCT_REPORT_PREFIX,
          after,
          limit: Math.min(100, MAX_SCAN_ENTRIES - scanned),
        });
        if (page.entries.length === 0) break;
        for (const entry of page.entries) {
          scanned += 1;
          after = entry.key;
          const report = normalizeStoredReport(entry.value);
          if (threadId !== null && report.threadId !== threadId) continue;
          counts.total += 1;
          counts[report.status] += 1;
          if (status !== null && report.status !== status) continue;
          if (reports.length < safeLimit) reports.push(report);
        }
        if (page.nextCursor === null) break;
        after = page.nextCursor;
      }

      return Object.freeze({
        contract: CONDUCT_REPORT_CONTRACT,
        counts: Object.freeze(counts),
        reports: Object.freeze(reports),
      });
    },

    async review(reportId, {
      status,
      reviewNote = null,
      reviewedBy,
      reviewedAt = new Date().toISOString(),
    }) {
      assertId("reportId", reportId);
      if (typeof status !== "string" || !STATUS_SET.has(status)) {
        throw new TypeError(`status must be one of: ${CONDUCT_REPORT_STATUSES.join(", ")}`);
      }
      if (typeof reviewedBy !== "string" || reviewedBy.trim() === "") {
        throw new TypeError("reviewedBy is required");
      }
      const pointer = await catalog.get(`${CONDUCT_REPORT_INDEX_PREFIX}${reportId}`);
      if (!pointer || typeof pointer.key !== "string") return null;
      const existing = await catalog.get(pointer.key);
      if (existing === null) return null;

      const updated = normalizeStoredReport({
        ...existing,
        status,
        reviewedAt: status === "open" ? null : new Date(Date.parse(reviewedAt)).toISOString(),
        reviewedBy: status === "open" ? null : reviewedBy.trim(),
        reviewNote: status === "open" ? null : cleanOptionalText("reviewNote", reviewNote, MAX_REVIEW_NOTE_LENGTH),
      });
      await catalog.upsert(pointer.key, { ...updated });
      return updated;
    },
  });
}

function internalJson(status, payload) {
  return Response.json(payload, {
    status,
    headers: {
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

export function createInternalConductReportsApi({ store, privateToken }) {
  return Object.freeze({
    async fetch(request) {
      const url = new URL(request.url);
      const isList = url.pathname === "/internal/conduct-reports";
      const reviewMatch = /^\/internal\/conduct-reports\/([^/]+)\/review$/u.exec(url.pathname);
      if (!isList && reviewMatch === null) return null;

      if (!privateTokenAuthorized(request, privateToken)) {
        return internalJson(401, { error: "unauthorized" });
      }

      if (isList) {
        if (request.method !== "GET") return internalJson(405, { error: "method_not_allowed" });
        try {
          const status = url.searchParams.get("status");
          const threadId = url.searchParams.get("threadId");
          const rawLimit = url.searchParams.get("limit");
          const limit = rawLimit === null ? 50 : Number.parseInt(rawLimit, 10);
          if (rawLimit !== null && (!Number.isInteger(limit) || limit < 1 || limit > 200)) {
            throw new TypeError("limit must be between 1 and 200");
          }
          const result = await store.list({
            status: status && status !== "all" ? status : null,
            threadId: threadId || null,
            limit,
          });
          return internalJson(200, result);
        } catch (error) {
          return internalJson(error instanceof TypeError ? 400 : 503, {
            error: error instanceof TypeError ? "invalid_conduct_query" : "conduct_reports_unavailable",
            detail: error.message,
          });
        }
      }

      if (request.method !== "POST") return internalJson(405, { error: "method_not_allowed" });
      let body;
      try { body = await request.json(); }
      catch { return internalJson(400, { error: "invalid_conduct_review", detail: "review body must be JSON" }); }
      try {
        const reportId = assertId("reportId", decodeURIComponent(reviewMatch[1]));
        const updated = await store.review(reportId, {
          status: body?.status,
          reviewNote: body?.reviewNote ?? null,
          reviewedBy: body?.reviewedBy,
        });
        if (updated === null) return internalJson(404, { error: "conduct_report_not_found" });
        return internalJson(200, { report: updated });
      } catch (error) {
        return internalJson(error instanceof TypeError ? 400 : 503, {
          error: error instanceof TypeError ? "invalid_conduct_review" : "conduct_reports_unavailable",
          detail: error.message,
        });
      }
    },
  });
}
