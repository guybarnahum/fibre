// Minimal, opt-in signed returning-visitor witness (K2 / N7.10).
// Presentation issues and verifies a revocable HMAC-SHA256 token scoped to
// `person_<id>`, forwarding only the verified principal to World. World keeps
// routing identity strictly separate from autobiographical recognition: a
// Thread remembers a returning visitor only if its own consolidation retained
// a memory or stance — never forced or fabricated.
import { constantTimeEqual } from "#infra/service";

const ENCODER = new TextEncoder();
const PRINCIPAL_PATTERN = /^person_[A-Za-z0-9_-]{8,120}$/u;
const VERSION = "v1";

export function isValidVisitorPrincipal(value) {
  return typeof value === "string" && PRINCIPAL_PATTERN.test(value);
}

function toBase64Url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/gu, "-").replace(/\//gu, "_").replace(/=+$/u, "");
}

function randomHex(byteLength) {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function signPayload(secret, payload) {
  if (typeof secret !== "string" || secret.trim() === "") {
    throw new TypeError("visitor witness signing secret is required");
  }
  const key = await crypto.subtle.importKey(
    "raw",
    ENCODER.encode(`fibre-k2-visitor-witness:${secret}`),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, ENCODER.encode(payload));
  return toBase64Url(new Uint8Array(sig));
}

export async function issueVisitorWitness({
  secret,
  visitorPrincipal = null,
  issuedAt = new Date().toISOString(),
} = {}) {
  const principal = visitorPrincipal === null ? `person_${randomHex(16)}` : visitorPrincipal;
  if (!isValidVisitorPrincipal(principal)) {
    throw new TypeError("visitorPrincipal must match person_<id>");
  }
  const issuedMs = Date.parse(issuedAt);
  if (!Number.isFinite(issuedMs)) throw new TypeError("issuedAt must be a valid ISO timestamp");
  const payload = `${VERSION}.${principal}.${issuedMs}`;
  const signature = await signPayload(secret, payload);
  return Object.freeze({
    visitorPrincipal: principal,
    visitorWitness: `${payload}.${signature}`,
    issuedAt: new Date(issuedMs).toISOString(),
    disclosure: "Sharing a minimal visitor identifier gives a Thread a consistent way to recognize you if you return days later — whether it actually remembers you depends on its own selective memory and is never guaranteed or faked.",
  });
}

export function createVisitorRevocationStore({ maxEntries = 10_000 } = {}) {
  const revoked = new Set();
  return Object.freeze({
    revoke(principal) {
      if (!isValidVisitorPrincipal(principal)) {
        throw new TypeError("visitorPrincipal must match person_<id>");
      }
      if (revoked.size >= maxEntries) {
        const oldest = revoked.values().next().value;
        if (oldest !== undefined) revoked.delete(oldest);
      }
      revoked.add(principal);
      return true;
    },
    isRevoked(principal) {
      return typeof principal === "string" && revoked.has(principal);
    },
    size() {
      return revoked.size;
    },
  });
}

export async function verifyVisitorWitness({ secret, token, isRevoked = null } = {}) {
  if (typeof token !== "string" || token.trim() === "") return null;
  const parts = token.trim().split(".");
  if (parts.length !== 4) return null;
  const [version, principal, issuedMsRaw, signature] = parts;
  if (version !== VERSION || !isValidVisitorPrincipal(principal)) return null;
  if (!/^\d{10,16}$/u.test(issuedMsRaw)) return null;
  const issuedMs = Number(issuedMsRaw);
  if (!Number.isSafeInteger(issuedMs)) return null;
  const expected = await signPayload(secret, `${version}.${principal}.${issuedMsRaw}`);
  if (!constantTimeEqual(signature, expected)) return null;
  if (typeof isRevoked === "function" && await isRevoked(principal) === true) return null;
  return Object.freeze({
    visitorPrincipal: principal,
    issuedAt: new Date(issuedMs).toISOString(),
  });
}
