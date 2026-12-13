// @ts-check
// Role in Fibre: Shared pure value types, actor-ref validation, and canonical
// SHA-256 content digest contracts for Fibre's economic World services
// (Work Market, Banking, Payments) and Thread-side offer appraisal (ADR-0047).
import { createHash } from "node:crypto";

/**
 * @typedef {"accept" | "counter" | "clarify" | "refuse"} WorkDecision
 * @typedef {"accepted" | "revision_requested" | "rejected" | "disputed"} BuyerVerdict
 * @typedef {"thread" | "human" | "org" | "system"} BankOwnerKind
 *
 * @typedef {Readonly<{
 *   offerId: string,
 *   offerDigest: string,
 *   buyerRef: string,
 *   title: string,
 *   brief: string,
 *   craftKind: string,
 *   deliverableKind: string,
 *   acceptanceCriteria: string,
 *   deadlineAt: string,
 *   compensationCredits: number,
 *   permissions: readonly string[],
 * }>} NormalizedWorkOffer
 */

/** @type {readonly WorkDecision[]} */
export const WORK_DECISIONS = Object.freeze(["accept", "counter", "clarify", "refuse"]);
/** @type {readonly BuyerVerdict[]} */
export const BUYER_VERDICTS = Object.freeze(["accepted", "revision_requested", "rejected", "disputed"]);
/** @type {readonly BankOwnerKind[]} */
export const BANK_OWNER_KINDS = Object.freeze(["thread", "human", "org", "system"]);

const ACTOR_REF_PATTERN = /^(?:thread|human|org|system):[A-Za-z0-9._:-]{2,128}$/u;
const EXTERNAL_ACTOR_REF_PATTERN = /^(?:thread|human|org):[A-Za-z0-9._:-]{2,128}$/u;
const ISO_UTC_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?Z$/u;

/** @param {unknown} value @returns {string} */
export function canonicalJson(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((item) => canonicalJson(item)).join(",")}]`;
  const obj = /** @type {Record<string, unknown>} */ (value);
  const keys = Object.keys(obj).filter((key) => obj[key] !== undefined).sort();
  return `{${keys.map((key) => `${JSON.stringify(key)}:${canonicalJson(obj[key])}`).join(",")}}`;
}

/** @param {string} text @returns {string} */
export function sha256Hex(text) {
  return createHash("sha256").update(String(text)).digest("hex");
}

/** @param {unknown} value @returns {string} */
export function sha256Digest(value) {
  return `sha256:${sha256Hex(canonicalJson(value))}`;
}

/** @param {string} label @param {unknown} value @returns {Record<string, unknown>} */
export function assertPlainObject(label, value) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new TypeError(`${label} must be a plain object`);
  }
  return /** @type {Record<string, unknown>} */ (value);
}

/** @param {string} label @param {unknown} value @returns {string} */
export function assertNonEmptyString(label, value) {
  if (typeof value !== "string" || value.trim() === "") {
    throw new TypeError(`${label} must be a non-empty string`);
  }
  return value.trim();
}

/** @param {string} label @param {unknown} value @returns {string} */
export function assertIsoTimestamp(label, value) {
  if (typeof value !== "string" || !ISO_UTC_PATTERN.test(value) || Number.isNaN(Date.parse(value))) {
    throw new TypeError(`${label} must be an ISO-8601 UTC timestamp`);
  }
  return value;
}

/** @param {string} label @param {unknown} value @returns {number} */
export function assertPositiveInt(label, value) {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 1) {
    throw new TypeError(`${label} must be a positive integer`);
  }
  return value;
}

/** @param {string} label @param {unknown} value @returns {number} */
export function assertNonNegativeInt(label, value) {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) {
    throw new TypeError(`${label} must be a non-negative integer`);
  }
  return value;
}

/** @param {string} label @param {unknown} value @param {{ allowSystem?: boolean }} [options] @returns {string} */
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

/** @param {string} actorRef @returns {BankOwnerKind} */
export function actorKindOf(actorRef) {
  return /** @type {BankOwnerKind} */ (assertActorRef("actorRef", actorRef, { allowSystem: true }).split(":")[0]);
}

/** @param {string} threadId @returns {string} */
export function threadActorRef(threadId) {
  const trimmed = assertNonEmptyString("threadId", threadId);
  return trimmed.startsWith("thread:") ? trimmed : `thread:${trimmed}`;
}

/** @param {Record<string, unknown>} candidate @returns {NormalizedWorkOffer} */
export function normalizeWorkOffer(candidate) {
  const raw = assertPlainObject("work offer", candidate);
  const buyerRef = assertActorRef("work offer.buyerRef", raw.buyerRef);
  const title = assertNonEmptyString("work offer.title", raw.title);
  const brief = assertNonEmptyString("work offer.brief", raw.brief);
  const craftKind = assertNonEmptyString("work offer.craftKind", raw.craftKind);
  const deliverableKind = assertNonEmptyString("work offer.deliverableKind", raw.deliverableKind);
  const acceptanceCriteria = assertNonEmptyString("work offer.acceptanceCriteria", raw.acceptanceCriteria);
  const deadlineAt = assertIsoTimestamp("work offer.deadlineAt", raw.deadlineAt);
  const compensationCredits = assertPositiveInt("work offer.compensationCredits", raw.compensationCredits);
  const permissions = raw.permissions ?? [];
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
  if (raw.offerId !== undefined && raw.offerId !== offerId) {
    throw new TypeError("work offer.offerId does not match material offer fields");
  }
  if (raw.offerDigest !== undefined && raw.offerDigest !== offerDigest) {
    throw new TypeError("work offer.offerDigest does not match material offer fields");
  }
  return Object.freeze({ offerId, offerDigest, ...material });
}
