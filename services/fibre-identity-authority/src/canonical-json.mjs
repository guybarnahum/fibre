// Role in Fibre: Shared canonical JSON normalization and SHA-256 digest helpers
// for Fibre Identity Authority (FIN/FID) cryptographic records and proofs.
import { createHash } from "node:crypto";

export function canonical(value) {
  if (value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map(canonical);
  return Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonical(value[key])]));
}

export function canonicalJson(value) {
  return JSON.stringify(canonical(value));
}

export function sha256Hex(value) {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

export function sha256Digest(value) {
  return `sha256:${createHash("sha256").update(value).digest("hex")}`;
}
