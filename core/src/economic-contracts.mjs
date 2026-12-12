// Role in Fibre: Shared pure value types, actor-ref validation, and canonical
// SHA-256 content digest contracts for Fibre's economic World services
// (Work Market, Banking, Payments) and Thread-side offer appraisal (ADR-0047).
import { createHash } from "node:crypto";

export const WORK_DECISIONS = Object.freeze(["accept", "counter", "clarify", "refuse"]);
export const BUYER_VERDICTS = Object.freeze(["accepted", "revision_requested", "rejected", "disputed"]);
export const BANK_OWNER_KINDS = Object.freeze(["thread", "human", "org", "system"]);

const ACTOR_REF_PATTERN = /^(?:thread|human|org|system):[A-Za-z0-9._:-]{2,128}$/u;
const EXTERNAL_ACTOR_REF_PATTERN = /^(?:thread|human|org):[A-Za-z0-9._:-]{2,128}$/u;
const ISO_UTC_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?Z$/u;

export function canonicalJson(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((item) => canonicalJson(item)).join(",")}]`;
  const keys = Object.keys(value).filter((key) => value[key] !== undefined).sort();
  return `{${keys.map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(",")}}`;
}

export function sha256Hex(text) {
  return createHash("sha256").update(String(text)).digest("hex");
}

export function sha256Digest(value) {
  return `sha256:${sha256Hex(canonicalJson(value))}`;
}

export function assertPlainObject(label, value) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new TypeError(`${label} must be a plain object`);
  }
}

export function assertNonEmptyString(label, value) {
  if (typeof value !== "string" || value.trim() === "") {
    throw new TypeError(`${label} must be a non-empty string`);
  }
  return value.trim();
}

export function assertIsoTimestamp(label, value) {
  if (typeof value !== "string" || !ISO_UTC_PATTERN.test(value) || Number.isNaN(Date.parse(value))) {
    throw new TypeError(`${label} must be an ISO-8601 UTC timestamp`);
  }
  return value;
}

export function assertPositiveInt(label, value) {
  if (!Number.isSafeInteger(value) || value < 1) {
    throw new TypeError(`${label} must be a positive integer`);
  }
  return value;
}

export function assertNonNegativeInt(label, value) {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new TypeError(`${label} must be a non-negative integer`);
  }
  return value;
}

export function assertActorRef(label, value, { allowSystem = false } = {}) {
  const trimmed = assertNonEmptyString(label, value);
  const pattern = allowSystem ? ACTOR_REF_PATTERN : EXTERNAL_ACTOR_REF_PATTERN;
  if (!pattern.test(trimmed)) {
    throw new TypeError(
      allowSystem
        ? `${label} must be thread:<id>, human:<id>, org:<id>, or system:<id>`
        : `${label} must be thread:<id>, human:<id>, or org:<id>`,
    );
  }
  return trimmed;
}

export function actorKindOf(actorRef) {
  return assertActorRef("actorRef", actorRef, { allowSystem: true }).split(":")[0];
}

export function threadActorRef(threadId) {
  const trimmed = assertNonEmptyString("threadId", threadId);
  return trimmed.startsWith("thread:") ? trimmed : `thread:${trimmed}`;
}

export function normalizeWorkOffer(candidate) {
  assertPlainObject("work offer", candidate);
  const buyerRef = assertActorRef("work offer.buyerRef", candidate.buyerRef);
  const title = assertNonEmptyString("work offer.title", candidate.title);
  const brief = assertNonEmptyString("work offer.brief", candidate.brief);
  const craftKind = assertNonEmptyString("work offer.craftKind", candidate.craftKind);
  const deliverableKind = assertNonEmptyString("work offer.deliverableKind", candidate.deliverableKind);
  const acceptanceCriteria = assertNonEmptyString("work offer.acceptanceCriteria", candidate.acceptanceCriteria);
  const deadlineAt = assertIsoTimestamp("work offer.deadlineAt", candidate.deadlineAt);
  const compensationCredits = assertPositiveInt("work offer.compensationCredits", candidate.compensationCredits);
  const permissions = candidate.permissions ?? [];
  if (!Array.isArray(permissions) || !permissions.every((p) => typeof p === "string" && p.trim() !== "")) {
    throw new TypeError("work offer.permissions must be an array of non-empty strings");
  }
  const material = Object.freeze({
    buyerRef,
    title,
    brief,
    craftKind,
    deliverableKind,
    acceptanceCriteria,
    deadlineAt,
    compensationCredits,
    permissions: Object.freeze(permissions.map((p) => p.trim())),
  });
  const offerDigest = sha256Digest(material);
  const offerId = `wmo_${offerDigest.slice("sha256:".length, "sha256:".length + 48)}`;
  if (candidate.offerId !== undefined && candidate.offerId !== offerId) {
    throw new TypeError("work offer.offerId does not match material offer fields");
  }
  if (candidate.offerDigest !== undefined && candidate.offerDigest !== offerDigest) {
    throw new TypeError("work offer.offerDigest does not match material offer fields");
  }
  return Object.freeze({ offerId, offerDigest, ...material });
}
