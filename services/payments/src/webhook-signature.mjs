// Role in Fibre: Cryptographic webhook signing and verification (HMAC-SHA256
// with replay-window protection, Stripe-style `t=<sec>,v1=<hex>` header format)
// for the standalone Payments service (fibre-payments-v1, ADR-0047).
import { createHmac, timingSafeEqual } from "node:crypto";

export const WEBHOOK_SIGNATURE_HEADER = "x-fibre-webhook-signature";
export const DEFAULT_WEBHOOK_TOLERANCE_SEC = 300;

export class WebhookSignatureError extends Error {
  constructor(message) {
    super(message);
    this.name = "WebhookSignatureError";
  }
}

function computeHmacHex(secret, timestampSec, rawBody) {
  return createHmac("sha256", secret)
    .update(`${timestampSec}.${rawBody}`, "utf8")
    .digest("hex");
}

function safeHexEqual(leftHex, rightHex) {
  if (typeof leftHex !== "string" || typeof rightHex !== "string" || leftHex.length !== rightHex.length) {
    return false;
  }
  if (!/^[0-9a-f]+$/iu.test(leftHex) || !/^[0-9a-f]+$/iu.test(rightHex)) return false;
  return timingSafeEqual(Buffer.from(leftHex, "hex"), Buffer.from(rightHex, "hex"));
}

export function signWebhookPayload({ secret, rawBody, timestampSec }) {
  if (typeof secret !== "string" || secret.trim() === "") {
    throw new TypeError("webhook secret must be a non-empty string");
  }
  if (typeof rawBody !== "string") {
    throw new TypeError("webhook rawBody must be a string");
  }
  if (!Number.isSafeInteger(timestampSec) || timestampSec <= 0) {
    throw new TypeError("webhook timestampSec must be a positive integer");
  }
  const digest = computeHmacHex(secret, timestampSec, rawBody);
  return `t=${timestampSec},v1=${digest}`;
}

export function parseWebhookSignatureHeader(header) {
  if (typeof header !== "string" || header.trim() === "") {
    throw new WebhookSignatureError("missing webhook signature header");
  }
  let timestampSec = null;
  const signatures = [];
  for (const part of header.split(",")) {
    const [rawKey, rawVal] = part.trim().split("=");
    if (!rawKey || !rawVal) continue;
    if (rawKey === "t") {
      const parsed = Number(rawVal);
      if (Number.isSafeInteger(parsed) && parsed > 0) timestampSec = parsed;
    } else if (rawKey === "v1") {
      signatures.push(rawVal.trim().toLowerCase());
    }
  }
  if (timestampSec === null || signatures.length === 0) {
    throw new WebhookSignatureError("malformed webhook signature header");
  }
  return Object.freeze({ timestampSec, signatures: Object.freeze(signatures) });
}

export function verifyWebhookSignature({
  secret,
  rawBody,
  signatureHeader,
  nowSec = Math.floor(Date.now() / 1000),
  toleranceSec = DEFAULT_WEBHOOK_TOLERANCE_SEC,
}) {
  if (typeof secret !== "string" || secret.trim() === "") {
    throw new WebhookSignatureError("webhook verification secret is not configured");
  }
  if (typeof rawBody !== "string") {
    throw new WebhookSignatureError("webhook rawBody must be a string");
  }
  const { timestampSec, signatures } = parseWebhookSignatureHeader(signatureHeader);
  if (Math.abs(nowSec - timestampSec) > toleranceSec) {
    throw new WebhookSignatureError(
      `webhook timestamp outside replay window (${Math.abs(nowSec - timestampSec)}s > ${toleranceSec}s)`,
    );
  }
  const expected = computeHmacHex(secret, timestampSec, rawBody);
  const matched = signatures.some((candidate) => safeHexEqual(candidate, expected));
  if (!matched) {
    throw new WebhookSignatureError("webhook HMAC signature verification failed");
  }
  return Object.freeze({ verified: true, timestampSec });
}
